export const SCHEDULE_SNAP_MINUTES = 5;
const DAY_MINUTES = 24 * 60;
export type ScheduleGestureKind = 'move' | 'start' | 'end';

export interface ScheduleSlot {
  dateId: string;
  start: number;
  end: number;
}

export function scheduleGestureSlot(original: ScheduleSlot, kind: ScheduleGestureKind, dateId: string, minute: number,
  grabOffset = 0, dayEnd = DAY_MINUTES): ScheduleSlot {
  const snapped = Math.round((minute - grabOffset) / SCHEDULE_SNAP_MINUTES) * SCHEDULE_SNAP_MINUTES;
  const minDuration = Math.min(SCHEDULE_SNAP_MINUTES, original.end - original.start);
  if (kind === 'start') return { ...original, start: Math.max(0, Math.min(original.end - minDuration, snapped)) };
  if (kind === 'end') return { ...original, end: Math.max(original.start + minDuration, Math.min(dayEnd, snapped)) };
  const duration = original.end - original.start;
  const start = Math.max(0, Math.min(dayEnd - duration, snapped));
  return { dateId, start, end: start + duration };
}

export function clockLabel(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

export function scheduleMinuteAt(clientY: number, timelineTop: number, hourHeight: number): number {
  return (clientY - timelineTop) / hourHeight * 60;
}
