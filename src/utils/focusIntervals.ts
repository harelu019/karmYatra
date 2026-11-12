import type { ActiveFocusSession } from '../types/focus';

export interface FocusInterval { start: number; end: number }

export function activeFocusIntervals(session: ActiveFocusSession, end: number): FocusInterval[] | undefined {
  if (!session.activeIntervals) return undefined;
  if (session.status !== 'running' || end <= session.lastTickAt) return session.activeIntervals;
  return [...session.activeIntervals, { start: session.lastTickAt, end }];
}

export function focusIntervalOverlap(intervals: FocusInterval[], start: number, end: number): number {
  return intervals.reduce((seconds, interval) => seconds + Math.max(0, Math.min(interval.end, end) - Math.max(interval.start, start)) / 1000, 0);
}
