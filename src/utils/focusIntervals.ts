import type { ActiveFocusSession } from '../types/focus';

export interface FocusInterval { start: number; end: number }

export function activeFocusIntervals(session: ActiveFocusSession, end: number): FocusInterval[] | undefined {
  if (!session.activeIntervals) return undefined;
  if (session.status !== 'running' || end <= session.lastTickAt) return mergeFocusIntervals(session.activeIntervals);
  return mergeFocusIntervals([...session.activeIntervals, { start: session.lastTickAt, end }]);
}

/** A resumed/checkpointed clock can contain the same range more than once.
 * Treat recorded ranges as time, not independently additive log entries. */
export function mergeFocusIntervals(intervals: FocusInterval[]): FocusInterval[] {
  const ordered = intervals.filter(interval => interval && Number.isFinite(interval.start) && Number.isFinite(interval.end) && interval.end > interval.start)
    .map(interval => ({ start: interval.start, end: interval.end })).sort((a, b) => a.start - b.start);
  const merged: FocusInterval[] = [];
  for (const interval of ordered) {
    const previous = merged.at(-1);
    if (previous && interval.start <= previous.end) previous.end = Math.max(previous.end, interval.end);
    else merged.push(interval);
  }
  return merged;
}

export function focusIntervalOverlap(intervals: FocusInterval[], start: number, end: number): number {
  return mergeFocusIntervals(intervals).reduce((seconds, interval) => seconds + Math.max(0, Math.min(interval.end, end) - Math.max(interval.start, start)) / 1000, 0);
}
