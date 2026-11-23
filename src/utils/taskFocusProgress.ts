import type { ActiveFocusSession, FocusTaskWork } from '@/types/focus';
import { getElapsedSeconds } from './activeFocusSession';
import { finalizeTaskWork } from './focusQueue';

export function phaseTaskWork(session: ActiveFocusSession | null, now = Date.now(), elapsedOverride?: number): FocusTaskWork[] {
  if (!session || session.phase !== 'focus') return [];
  const raw = elapsedOverride ?? getElapsedSeconds(session, now);
  const elapsed = Math.max(0, Math.floor(session.mode === 'flow' ? raw : Math.min(raw, session.targetDurationSeconds)));
  return finalizeTaskWork(session, elapsed) ?? [{ taskId: session.taskId ?? null, taskTitle: session.taskTitle ?? null, durationSeconds: elapsed }];
}
export function accumulateTaskRun(session: ActiveFocusSession, elapsed: number): Record<string, number> {
  const totals = { ...session.taskRunTotals };
  for (const part of phaseTaskWork(session, session.lastTickAt, elapsed)) {
    if (part.taskId) totals[part.taskId] = (totals[part.taskId] ?? 0) + part.durationSeconds;
  }
  return totals;
}
export function rolloverFocusQueueProgress(session: ActiveFocusSession, queue: readonly { taskId: string }[], elapsed: number): Record<string, number> {
  const phaseWork = session.phase === 'focus'
    ? finalizeTaskWork(session, elapsed) ?? [{ taskId: session.taskId, durationSeconds: elapsed }]
    : [];
  return Object.fromEntries(queue.flatMap(({ taskId }) => {
    const seconds = (session.queuePriorTaskSeconds?.[taskId] ?? 0) + (session.taskRunTotals?.[taskId] ?? 0)
      + phaseWork.reduce((total, part) => total + (part.taskId === taskId ? part.durationSeconds : 0), 0);
    return seconds > 0 ? [[taskId, seconds]] : [];
  }));
}

export function taskRunSeconds(session: ActiveFocusSession | null, taskId: string, now = Date.now()): number {
  return (session?.taskRunTotals?.[taskId] ?? 0) + phaseTaskWork(session, now).filter(part => part.taskId === taskId).reduce((sum, part) => sum + part.durationSeconds, 0);
}
/** An immutable deadline lets both the web worker and native scheduler own delivery. */
export function taskTargetAlarm(session: ActiveFocusSession | null): { id: string; taskId: string; title: string; targetSeconds: number; fireAt: number } | null {
  if (!session || session.status !== 'running' || session.phase !== 'focus' || !session.taskId) return null;
  const target = session.focusQueue?.find(task => task.taskId === session.taskId);
  if (!target?.targetSeconds || !Number.isFinite(target.targetSeconds) || target.targetSeconds <= 0) return null;
  const atTick = taskRunSeconds(session, session.taskId, session.lastTickAt);
  const remaining = Math.max(0, target.targetSeconds - atTick);
  // When a focus block ends first, its next block schedules the remaining target after the break.
  if (session.mode !== 'flow' && remaining > Math.max(0, session.targetDurationSeconds - session.elapsedSeconds)) return null;
  return { id: `focus-task:${session.sessionId}:${session.taskId}:${target.targetSeconds}`, taskId: session.taskId, title: target.taskTitle, targetSeconds: target.targetSeconds, fireAt: session.lastTickAt + remaining * 1000 };
}
