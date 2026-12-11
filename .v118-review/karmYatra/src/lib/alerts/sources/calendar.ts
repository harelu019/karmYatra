import {sanitizeAlertPolicies, type AlertPolicyOverride} from '../policy';
import type { CalendarEvent } from '@/hooks/useCalendarEvents';

export type CalendarAlertSource = 'manual' | 'ics' | 'google';
export interface CalendarOccurrenceMetadata {
  /** Original occurrence values, shared by every display segment. */
  sourceStartAt?: string;
  sourceEndAt?: string;
  sourceStartDate?: string;
  sourceEndDate?: string;
  sourceLocalStart?: string;
  sourceLocalEnd?: string;
  sourceTimeZone?: string;
  sourceTimeSemantics?: 'instant' | 'floating' | 'date';
}
export interface CalendarReminderOverride {
  alertPolicy?: AlertPolicyOverride;
  enabled: boolean;
  minutesBefore: number;
  /** Required for all-day reminders; interpreted in the installation's local time. */
  allDayTime?: string;
}
export interface CalendarAlertPreferences {
  version: 1;
  sources: Record<CalendarAlertSource, boolean>;
  overrides: Record<string, CalendarReminderOverride>;
  /** Do not replay old reminders when a source is newly enabled. */
  enabledAt?: Partial<Record<CalendarAlertSource, number>>;
}
export const emptyCalendarAlertPreferences = (): CalendarAlertPreferences => ({ version: 1, sources: { manual: false, ics: false, google: false }, overrides: {} });

export function normalizeCalendarReminder(value: unknown): CalendarReminderOverride {
  if (!value || typeof value !== 'object') throw new Error('Choose valid event reminder settings.');
  const reminder = value as CalendarReminderOverride;
  if (typeof reminder.enabled !== 'boolean' || !Number.isInteger(reminder.minutesBefore) || reminder.minutesBefore < 0 || reminder.minutesBefore > 40_320) throw new Error('Choose a reminder between the event start and 28 days before.');
  if (reminder.allDayTime !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(reminder.allDayTime)) throw new Error('Choose a valid local time for all-day reminders.');
  const alertPolicy = sanitizeAlertPolicies({calendar: reminder.alertPolicy}).calendar;
  return { ...(alertPolicy ? {alertPolicy} : {}), enabled: reminder.enabled, minutesBefore: reminder.minutesBefore, ...(reminder.allDayTime ? { allDayTime: reminder.allDayTime } : {}) };
}

/** JSON tuples preserve provider identifiers without delimiter collisions. */
export function calendarOccurrenceKey(event: Pick<CalendarEvent, 'id' | 'source' | 'sourceCalendarId' | 'sourceEventUid' | 'sourceOccurrenceId'>): string {
  const source = event.source ?? 'manual';
  return JSON.stringify(source === 'manual' ? [source, event.id] : [source, event.sourceCalendarId ?? '', event.sourceEventUid ?? '', event.sourceOccurrenceId ?? event.id]);
}

function localTime(date: string | undefined, time: string): number {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  return Date.parse(`${date}T${time}:00`);
}
export function calendarReminderIssue(event: CalendarEvent): string | null {
  if (event.source === 'ics' || event.source === 'google') {
    const preserved = event.sourceTimeSemantics === 'date'
      ? /^\d{4}-\d{2}-\d{2}$/.test(event.sourceStartDate ?? '')
      : event.sourceTimeSemantics === 'floating'
        ? /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(event.sourceLocalStart ?? '') && Number.isFinite(Date.parse(event.sourceLocalStart ?? ''))
        : event.sourceTimeSemantics === 'instant' && /(?:Z|[+-]\d{2}:\d{2})$/i.test(event.sourceStartAt ?? '') && Number.isFinite(Date.parse(event.sourceStartAt ?? ''));
    if (!preserved) return 'Reimport or resync this calendar before enabling reminders. Its original occurrence time is missing.';
  }
  return null;
}

export interface PlannedCalendarAlert {
  id: string;
  kind: 'calendar-event';
  override?: AlertPolicyOverride;
  title: string;
  body: string;
  route: `/schedule?${string}`;
  fireAt: number;
  eventAt: number;
  sourceKey: string;
  revision: string;
}

function compactId(value: string): string {
  const words = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35];
  for (let index = 0; index < value.length; index++) for (let word = 0; word < words.length; word++) words[word] = Math.imul(words[word] ^ (value.charCodeAt(index) + index + word), 0x01000193 + word * 2);
  return words.map(word => (word >>> 0).toString(16).padStart(8, '0')).join('');
}
export function calendarEventRoute(event: CalendarEvent): `/schedule?${string}` {
  const query = new URLSearchParams({ date: event.dateId });
  if (event.id.length <= 200) query.set('event', event.id);
  return `/schedule?${query.toString()}`;
}

/** No fetching: the globally mounted calendar subscription is the only source of events. */
export function buildCalendarAlertPlan(events: CalendarEvent[], preferences: CalendarAlertPreferences, uid: string): PlannedCalendarAlert[] {
  const occurrences = new Map<string, CalendarEvent>();
  for (const event of events) {
    const key = calendarOccurrenceKey(event);
    const previous = occurrences.get(key);
    if (!previous || `${event.dateId}T${event.startTime}` < `${previous.dateId}T${previous.startTime}`) occurrences.set(key, event);
  }
  const result: PlannedCalendarAlert[] = [];
  for (const [sourceKey, event] of occurrences) {
    if (!preferences.sources[event.source ?? 'manual'] || calendarReminderIssue(event)) continue;
    const override = preferences.overrides[sourceKey];
    // Source opt-in enables a ten-minute default only for timed events.
    const reminder = override ?? { enabled: true, minutesBefore: 10 };
    if (!reminder.enabled || (event.isAllDay && !reminder.allDayTime)) continue;
    const eventAt = event.isAllDay
      ? localTime(event.sourceStartDate ?? event.dateId, reminder.allDayTime!)
      : event.sourceTimeSemantics === 'floating'
        ? Date.parse(event.sourceLocalStart ?? '')
        : event.sourceStartAt ? Date.parse(event.sourceStartAt) : localTime(event.dateId, event.startTime);
    const fireAt = eventAt - reminder.minutesBefore * 60_000;
    if (!Number.isFinite(fireAt)) continue;
    if (fireAt < (preferences.enabledAt?.[event.source ?? 'manual'] ?? -Infinity)) continue;
    const revision = `${eventAt}:${reminder.minutesBefore}:${reminder.allDayTime ?? ''}`;
    result.push({ id: `calendar:${compactId(JSON.stringify([uid, sourceKey, revision]))}`, kind: 'calendar-event', ...(override?.alertPolicy ? {override:override.alertPolicy} : {}),
      title: event.title, body: event.isAllDay ? 'All-day calendar reminder.' : 'Your calendar event is coming up.', route: calendarEventRoute(event), fireAt, eventAt, sourceKey, revision });
  }
  return result;
}
