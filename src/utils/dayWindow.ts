import type { FocusInterval } from './focusIntervals';
import type { LuminaSettings } from '@/types/settings';
import { getReviewDayBounds } from './dayReviewSummary';

export type DayWindowSettings = Partial<
  Pick<
    LuminaSettings,
    'dayBoundaryHour' | 'dayStartTime' | 'dayEndTime' | 'sleepBlockEnabled' | 'sleepBlockStart' | 'sleepBlockEnd'
  >
>;

export function parseClockMinutes(value?: string): number | null {
  if (!value || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

export function resolveDayBoundaryTimes(settings: DayWindowSettings): {
  wakeTime: string;
  endTime: string;
  wakeMinutes: number | null;
  endMinutes: number | null;
  active: boolean;
} {
  const wakeTime = settings.sleepBlockEnabled !== false && settings.sleepBlockEnd
    ? settings.sleepBlockEnd
    : (settings.dayStartTime ?? settings.sleepBlockEnd ?? '07:00');
  const endTime = settings.sleepBlockEnabled !== false && settings.sleepBlockStart
    ? settings.sleepBlockStart
    : (settings.dayEndTime ?? settings.sleepBlockStart ?? '23:00');

  const wakeMinutes = parseClockMinutes(wakeTime);
  const endMinutes = parseClockMinutes(endTime);

  const active =
    wakeMinutes !== null &&
    endMinutes !== null &&
    wakeMinutes !== endMinutes &&
    (Boolean(settings.dayStartTime && settings.dayEndTime) || settings.sleepBlockEnabled !== false);

  return { wakeTime, endTime, wakeMinutes, endMinutes, active };
}

export function computeAwakeWindowMinutes(wakeTime?: string, endTime?: string): number | null {
  const wake = parseClockMinutes(wakeTime);
  const end = parseClockMinutes(endTime);
  if (wake === null || end === null || wake === end) return null;
  return (end - wake + 1440) % 1440;
}

export function resolveRestCutouts(
  dayStartMs: number,
  dayEndMs: number,
  settings: DayWindowSettings,
): FocusInterval[] {
  const { wakeMinutes, endMinutes, active } = resolveDayBoundaryTimes(settings);
  if (!active || endMinutes === null || wakeMinutes === null) return [];

  const cutouts: FocusInterval[] = [];
  const first = new Date(dayStartMs);
  first.setHours(0, 0, 0, 0);
  first.setDate(first.getDate() - 1);
  for (let offset = 0; offset < 4; offset++) {
    const date = new Date(first);
    date.setDate(first.getDate() + offset);
    const a = new Date(date);
    a.setHours(Math.floor(endMinutes / 60), endMinutes % 60, 0, 0);
    const b = new Date(date);
    b.setHours(Math.floor(wakeMinutes / 60), wakeMinutes % 60, 0, 0);
    if (wakeMinutes < endMinutes) b.setDate(b.getDate() + 1);
    const start = Math.max(dayStartMs, a.getTime());
    const end = Math.min(dayEndMs, b.getTime());
    if (end > start) cutouts.push({ start, end });
  }
  return cutouts;
}

export function remainingWakingMinutesUntilDayEnd(
  dateId: string,
  settings: DayWindowSettings,
  now: number,
): number | null {
  const { endTime } = resolveDayBoundaryTimes(settings);
  const endMinutes = parseClockMinutes(settings.dayEndTime) ?? (settings.sleepBlockEnabled !== false ? parseClockMinutes(endTime) : null);
  if (endMinutes === null) return null;
  const [dayStart, dayEnd] = getReviewDayBounds(dateId, settings.dayBoundaryHour ?? 4);
  const from = Math.max(dayStart, now);
  if (from >= dayEnd) return 0;

  const cutouts = resolveRestCutouts(dayStart, dayEnd, settings);
  if (cutouts.length > 0) {
    let remaining = dayEnd - from;
    for (const cut of cutouts) {
      const overlap = Math.max(0, Math.min(dayEnd, cut.end) - Math.max(from, cut.start));
      remaining -= overlap;
    }
    return Math.max(0, Math.ceil(remaining / 60_000));
  }

  const date = new Date(dayStart);
  date.setHours(Math.floor(endMinutes / 60), endMinutes % 60, 0, 0);
  let target = date.getTime();
  // Use calendar-day rollover so DST transitions never shift the cutoff by an hour.
  if (target < dayStart) {
    date.setDate(date.getDate() + 1);
    target = date.getTime();
  }
  if (from >= target) return 0;
  return Math.max(0, Math.ceil((target - from) / 60_000));
}

export function formatShortClock(clock: string, timeFormat: '12h' | '24h'): string {
  const mins = parseClockMinutes(clock);
  if (mins === null) return clock;
  const hour24 = Math.floor(mins / 60);
  const minute = mins % 60;
  if (timeFormat === '24h') {
    return `${String(hour24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return minute === 0 ? `${hour12} ${suffix}` : `${hour12}:${String(minute).padStart(2, '0')} ${suffix}`;
}

/**
 * Returns the elapsed waking-hour epoch intervals within a local calendar date (`YYYY-MM-DD`).
 * Future portions of today (`> now`) and sleeping intervals (`resolveRestCutouts`) are excluded.
 */
export function resolveWakingIntervalsForDay(
  dateId: string,
  todayId: string,
  now: number,
  settings: DayWindowSettings,
): Array<{ from: number; to: number }> {
  if (!dateId || dateId > todayId) return [];
  const dayStartDate = new Date(`${dateId}T00:00:00`);
  if (!Number.isFinite(dayStartDate.getTime())) return [];
  const dayStartMs = dayStartDate.getTime();
  const dayEndDate = new Date(dayStartDate);
  dayEndDate.setDate(dayEndDate.getDate() + 1);
  const calendarDayEndMs = dayEndDate.getTime();
  const limitEndMs = dateId === todayId ? Math.min(calendarDayEndMs, now) : calendarDayEndMs;
  if (!Number.isFinite(limitEndMs) || limitEndMs <= dayStartMs) return [];

  const cutouts = resolveRestCutouts(dayStartMs, limitEndMs, settings);
  if (cutouts.length === 0) {
    return [{ from: dayStartMs, to: limitEndMs }];
  }

  const intervals: Array<{ from: number; to: number }> = [];
  let cursor = dayStartMs;
  for (const cutout of cutouts) {
    if (cutout.start > cursor) {
      intervals.push({ from: cursor, to: Math.min(limitEndMs, cutout.start) });
    }
    cursor = Math.max(cursor, cutout.end);
    if (cursor >= limitEndMs) break;
  }
  if (cursor < limitEndMs) {
    intervals.push({ from: cursor, to: limitEndMs });
  }
  return intervals.filter((span) => span.to > span.from);
}

