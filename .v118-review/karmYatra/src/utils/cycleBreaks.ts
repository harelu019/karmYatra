import { mergeFocusIntervals } from './focusIntervals';
import type { ActiveFocusSession } from '../types/focus';
import type { ChillSession } from '../types/chill';
import { makeChillRecord } from './chillTime';

/** Cycle breaks share the existing break ledger, but only include clock-running intervals. */
export function cycleBreakRecords(session: ActiveFocusSession | null, now = Date.now()): ChillSession[] {
  if (!session || session.phase === 'focus' || !Number.isFinite(now) || !Number.isFinite(session.targetDurationSeconds)) return [];
  const intervals = mergeFocusIntervals(session.activeIntervals ?? []);
  // Older saved timers did not persist intervals. Keep their accumulated time
  // recoverable without assigning the paused wall-clock gap to the break.
  const recordedSeconds = intervals.reduce((sum, interval) => sum + (interval.end - interval.start) / 1000, 0);
  const legacySeconds = Math.max(0, session.elapsedSeconds - recordedSeconds);
  const ranges = [...intervals];
  if (legacySeconds > 0) ranges.push({ start: session.lastTickAt - legacySeconds * 1000, end: session.lastTickAt });
  if (session.status === 'running' && now > session.lastTickAt) ranges.push({ start: session.lastTickAt, end: now });
  ranges.sort((a, b) => a.start - b.start);

  const targetMs = Math.max(0, session.targetDurationSeconds) * 1000;
  let remaining = targetMs;
  let through = -Infinity;
  return ranges.flatMap(interval => {
    const start = Math.max(through, interval.start);
    const end = interval.end;
    through = Math.max(through, interval.end);
    if (end - start < 1000) return [];
    const plannedMs = Math.min(end - start, Math.max(0, remaining));
    remaining -= plannedMs;
    const plannedDurationSeconds = targetMs > 0 ? Math.min(Math.floor((end - start) / 1000), Math.round(plannedMs / 1000)) : undefined;
    const id = `cycle_break_${session.sessionId}_${session.phaseStartedAt ?? session.startedAt}_${start}`;
    const record = makeChillRecord(id, start, end, 'timer', '', 'countdown', undefined, undefined, plannedDurationSeconds);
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
