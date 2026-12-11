import type { TimeSegment } from '../types/habits';
import { clockLabel, SCHEDULE_SNAP_MINUTES, type ScheduleGestureKind, type ScheduleSlot } from './schedulePlacement';
import { localNotificationTimestamp } from './taskReminders';

const DAY_MINUTES = 1440;

export function blockMinutes(time: string): number {
  if (time === '24:00') return DAY_MINUTES;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN;
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

export function blockSlot(segment: TimeSegment, dateId: string): ScheduleSlot {
  const start = blockMinutes(segment.startTime);
  const end = blockMinutes(segment.endTime);
  return { dateId, start, end: end + (segment.endsNextDay || end < start ? DAY_MINUTES : 0) };
}

export function placeDailyBlock(slot: ScheduleSlot, kind: ScheduleGestureKind, minute: number, grabOffset = 0): ScheduleSlot {
  const step = SCHEDULE_SNAP_MINUTES;
  const snapped = Math.round((minute - grabOffset) / step) * step;
  const length = slot.end - slot.start;
  const minimum = Math.min(step, length);
  if (kind === 'start') {
    return { ...slot, start: Math.max(0, slot.end - DAY_MINUTES, Math.min(DAY_MINUTES - step, slot.end - minimum, snapped)) };
  }
  if (kind === 'end') {
    return { ...slot, end: Math.max(slot.start + minimum, Math.min(slot.start + DAY_MINUTES, snapped)) };
  }
  const start = Math.max(0, Math.min(DAY_MINUTES - step, snapped));
  return { ...slot, start, end: start + length };
}

export function blockSlotTimes(slot: ScheduleSlot) {
  return { startTime: clockLabel(slot.start), endTime: clockLabel(slot.end % DAY_MINUTES), endsNextDay: slot.end >= DAY_MINUTES };
}

export function currentDailyBlock(now: Date, calendarDateId: string, previousDateId: string,
  segmentsByDate: Record<string, TimeSegment[]>) {
  const minute = now.getHours() * 60 + now.getMinutes();
  for (const dateId of [calendarDateId, previousDateId]) {
    const fromPreviousDay = dateId === previousDateId;
    const onBlockDay = minute + (fromPreviousDay ? DAY_MINUTES : 0);
    let latest: { segment: TimeSegment; start: number } | undefined;
    for (const segment of segmentsByDate[dateId] ?? []) {
      if (segment.isLogged || segment.isDefaultSleep) continue;
      const { start, end } = blockSlot(segment, dateId);
      if (onBlockDay >= start && onBlockDay < end && (!latest || start > latest.start)) {
        latest = { start, segment };
      }
    }
    if (latest) return { segment: latest.segment, dateId, fromPreviousDay };
  }
  return null;
}

export function isScheduledTaskActiveNow(
  task: {
    status: string;
    deletedAt?: string;
    isInbox?: boolean;
    dateId: string;
    scheduledTime?: string;
    estimatedMinutes?: number;
  },
  nowMs: number,
  fallbackDurationMinutes = 30,
): boolean {
  if (task.status !== 'pending' || task.deletedAt || task.isInbox || !task.scheduledTime || !task.dateId) {
    return false;
  }
  const startMs = localNotificationTimestamp(task.dateId, task.scheduledTime);
  if (startMs === null) return false;
  const rawDuration =
    typeof task.estimatedMinutes === 'number' && Number.isFinite(task.estimatedMinutes) && task.estimatedMinutes > 0
      ? task.estimatedMinutes
      : Number.isFinite(fallbackDurationMinutes) && fallbackDurationMinutes > 0
        ? fallbackDurationMinutes
        : 30;
  const durationMinutes = Math.max(1, rawDuration);
  const endMs = startMs + durationMinutes * 60_000;
  return nowMs >= startMs && nowMs < endMs;
}

export function segmentTimelineBounds(segment: TimeSegment, hourHeight: number) {
  const { start, end } = blockSlot(segment, '');
  const dayHeight = 24 * hourHeight;
  const height = Math.max(28, (Math.min(end, DAY_MINUTES) - start) / 60 * hourHeight - 2);
  return { top: Math.min(start / 60 * hourHeight + 1, dayHeight - height), height };
}

