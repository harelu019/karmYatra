import { readLocalDocument, transactLocalDocuments } from './localDatabase';
import { calendarOccurrenceKey, emptyCalendarAlertPreferences, normalizeCalendarReminder, type CalendarAlertPreferences, type CalendarAlertSource, type CalendarReminderOverride } from '@/lib/alerts/sources/calendar';
import type { CalendarEvent } from '@/hooks/useCalendarEvents';

const listeners = new Map<string, Set<() => void>>();
let channel: BroadcastChannel | undefined;
const pathFor = (uid: string) => { if (!uid) throw new Error('Open a workspace before changing reminders.'); return `deviceCalendarAlerts/${encodeURIComponent(uid)}/preferences`; };
export function decodeCalendarAlertPreferences(value: unknown): CalendarAlertPreferences {
  const result = emptyCalendarAlertPreferences();
  if (!value || typeof value !== 'object') return result;
  const candidate = value as CalendarAlertPreferences;
  if (candidate.version !== 1) return result;
  for (const source of ['manual', 'ics', 'google'] as const) result.sources[source] = candidate.sources?.[source] === true;
  for (const source of ['manual', 'ics', 'google'] as const) {
    const enabledAt = candidate.enabledAt?.[source];
    if (typeof enabledAt === 'number' && Number.isFinite(enabledAt) && enabledAt >= 0) (result.enabledAt ??= {})[source] = enabledAt;
  }
  if (candidate.overrides && typeof candidate.overrides === 'object') for (const [key, override] of Object.entries(candidate.overrides)) {
    if (key.length > 4000) continue;
    try { result.overrides[key] = normalizeCalendarReminder(override); } catch { /* Invalid restored overrides cannot arm an alarm. */ }
  }
  return result;
}
export async function readCalendarAlertPreferences(uid: string): Promise<CalendarAlertPreferences> {
  return decodeCalendarAlertPreferences((await readLocalDocument(pathFor(uid)))?.data);
}
export function subscribeCalendarAlertPreferences(uid: string, listener: () => void): () => void {
  const group = listeners.get(uid) ?? new Set(); group.add(listener); listeners.set(uid, group);
  if (!channel && typeof BroadcastChannel !== 'undefined') try {
    channel = new BroadcastChannel('karmyatra:calendar-alert-preferences');
    channel.onmessage = event => { if (typeof event.data === 'string') listeners.get(event.data)?.forEach(notify => notify()); };
  } catch { /* Same-window subscriptions still work. */ }
  return () => { group.delete(listener); if (!group.size) listeners.delete(uid); if (!listeners.size) { channel?.close(); channel = undefined; } };
}
async function update(uid: string, change: (preferences: CalendarAlertPreferences) => void): Promise<void> {
  const path = pathFor(uid);
  await transactLocalDocuments(async read => {
    const preferences = decodeCalendarAlertPreferences((await read(path))?.data); change(preferences);
    return { value: undefined, mutations: [{ path, apply: () => preferences as unknown as Record<string, unknown> }] };
  });
  listeners.get(uid)?.forEach(notify => notify()); channel?.postMessage(uid);
}
export function setCalendarAlertSourceEnabled(uid: string, source: CalendarAlertSource, enabled: boolean): Promise<void> {
  if (!['manual', 'ics', 'google'].includes(source) || typeof enabled !== 'boolean') throw new Error('Choose a valid calendar source.');
  return update(uid, preferences => {
    if (enabled && !preferences.sources[source]) (preferences.enabledAt ??= {})[source] = Date.now();
    preferences.sources[source] = enabled;
  });
}
export function setCalendarEventReminder(uid: string, event: CalendarEvent, reminder: CalendarReminderOverride | null): Promise<void> {
  const normalized = reminder === null ? null : normalizeCalendarReminder(reminder);
  const key = calendarOccurrenceKey(event);
  if (key.length > 4000) throw new Error('This calendar occurrence identifier is too long for a local reminder override.');
  return update(uid, preferences => { if (normalized) preferences.overrides[key] = normalized; else delete preferences.overrides[key]; });
}
