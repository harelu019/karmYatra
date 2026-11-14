import type { ActiveFocusSession } from '../types/focus';
import type { ChillSession } from '../types/chill';
import { makeChillRecord } from './chillTime';

/** Cycle breaks share the existing break ledger, but only include clock-running intervals. */
export function cycleBreakRecords(session: ActiveFocusSession | null, now = Date.now()): ChillSession[] {
  if (!session || session.phase === 'focus' || !Number.isFinite(now) || !Number.isFinite(session.targetDurationSeconds)) return [];
  const intervals = (session.activeIntervals ?? []).filter(interval =>
    Number.isFinite(interval.start) && Number.isFinite(interval.end) && interval.end > interval.start,
  );
  // Older saved timers did not persist intervals. Keep their accumulated time
  // recoverable without assigning the paused wall-clock gap to the break.
  const recordedSeconds = intervals.reduce((sum, interval) => sum + (interval.end - interval.start) / 1000, 0);
  const legacySeconds = Math.max(0, session.elapsedSeconds - recordedSeconds);
  const ranges = [...intervals];
  if (legacySeconds > 0) ranges.push({ start: session.lastTickAt - legacySeconds * 1000, end: session.lastTickAt });
  if (session.status === 'running' && now > session.lastTickAt) ranges.push({ start: session.lastTickAt, end: now });
  ranges.sort((a, b) => a.start - b.start);

  let remaining = Math.max(0, session.targetDurationSeconds) * 1000;
  let through = -Infinity;
  return ranges.flatMap(interval => {
    const start = Math.max(through, interval.start);
    const end = Math.min(interval.end, start + remaining);
    through = Math.max(through, interval.end);
    if (end <= start) return [];
    remaining -= end - start;
    const id = `cycle_break_${session.sessionId}_${session.phaseStartedAt ?? session.startedAt}_${start}`;
    const record = makeChillRecord(id, start, end, 'timer', '', 'countdown');
    return record ? [record] : [];
  });
}

export function isCurrentCycleBreak(record: ChillSession, session: ActiveFocusSession | null): boolean {
  return Boolean(session && session.phase !== 'focus' && record.id.startsWith(
    `cycle_break_${session.sessionId}_${session.phaseStartedAt ?? session.startedAt}_`,
  ));
}

/** Live intervals replace their saved checkpoints instead of adding duplicate time. */
export function mergeBreakSessions(saved: ChillSession[], session: ActiveFocusSession | null, now = Date.now()): ChillSession[] {
  return [...new Map([...saved, ...cycleBreakRecords(session, now)].map(record => [record.id, record])).values()]
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export function leavesCycleBreak(previous: ActiveFocusSession | null, next: ActiveFocusSession | null): boolean {
  return Boolean(previous && previous.phase !== 'focus' && (!next || next.phase !== previous.phase ||
    next.sessionId !== previous.sessionId || next.phaseStartedAt !== previous.phaseStartedAt ||
    next.startedAt !== previous.startedAt || (previous.status === 'running' && next.status !== 'running')));
}
