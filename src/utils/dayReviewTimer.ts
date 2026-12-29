import { finalizeHabitWork } from './focusHabitWork';
import { finalizeTaskWork } from './focusQueue';
import { activeFocusIntervals } from './focusIntervals';
import type { ActiveFocusSession, FocusSession } from '../types/focus';

export function blocksDayReview(session: ActiveFocusSession | null): boolean {
  return session?.status === 'running';
}

/** Paused time ends at the pause, excluding the idle wait before day closure. */
export function pausedFocusForDayReview(session: ActiveFocusSession | null, uid: string): FocusSession | undefined {
  if (!session || session.status !== 'paused' || session.phase !== 'focus' || session.elapsedSeconds <= 0) return;
  const durationSeconds = Math.floor(session.elapsedSeconds);
  if (!durationSeconds) return;
  const end = Math.max(session.startedAt + durationSeconds * 1000, session.lastTickAt);
  if (!Number.isFinite(new Date(session.startedAt).getTime()) || !Number.isFinite(new Date(end).getTime())) throw new Error('This paused timer has an invalid date. Review it in Focus before finishing your day.');
  const endedAt = new Date(end).toISOString();
  return {
    schemaVersion: 1, id: `focus_${session.sessionId}_${session.startedAt}`, uid,
    focusRunId: session.sessionId, mode: session.mode, phase: 'focus',
    startedAt: new Date(session.startedAt).toISOString(), endedAt,
    durationSeconds, ...(session.activeIntervals ? { activeIntervals: activeFocusIntervals(session, end) } : {}), targetDurationSeconds: session.targetDurationSeconds,
    completed: false, focusCyclesCompleted: 0, createdAt: endedAt, updatedAt: endedAt,
    taskId: session.taskId ?? null, taskTitle: session.taskTitle ?? null,
    segmentId: session.segmentId ?? null, segmentName: session.segmentName ?? null,
    subject: session.subject ?? null, categoryId: session.categoryId ?? null,
    ...(session.taskWork?.length ? { taskAttributions: finalizeTaskWork(session, durationSeconds) } : {}),
    ...(session.focusHabit || session.habitWork?.length ? { habitAttributions: finalizeHabitWork(session, durationSeconds) } : {}),
    notes: session.notes, distractions: session.distractions,
    ...(session.attributedDayId ? { attributedDayId: session.attributedDayId } : {}),
  };
}

export function samePausedTimer(current: ActiveFocusSession | null, expected: ActiveFocusSession | null): boolean {
  if (!current || !expected) return current === expected;
  return current.status !== 'running' && current.status === expected.status &&
    current.sessionId === expected.sessionId && current.startedAt === expected.startedAt &&
    current.elapsedSeconds === expected.elapsedSeconds && current.phase === expected.phase &&
    current.lastTickAt === expected.lastTickAt && current.taskId === expected.taskId &&
    current.habitElapsedAtLink === expected.habitElapsedAtLink &&
    JSON.stringify(current.focusHabit) === JSON.stringify(expected.focusHabit) &&
    JSON.stringify(current.habitWork) === JSON.stringify(expected.habitWork) &&
    current.categoryId === expected.categoryId && current.notes === expected.notes &&
    JSON.stringify(current.distractions) === JSON.stringify(expected.distractions) &&
    JSON.stringify(current.activeIntervals) === JSON.stringify(expected.activeIntervals);
}

/**
 * Snapshot a running or paused focus session for Day Closure auto-save.
 * For running timers, includes elapsed wall-clock seconds up to `nowMs`.
 */
export function activeFocusForDayReview(
  session: ActiveFocusSession | null,
  uid: string,
  nowMs = Date.now(),
): FocusSession | undefined {
  if (!session || session.phase !== 'focus') return undefined;
  if (session.status === 'paused') return pausedFocusForDayReview(session, uid);
  if (session.status !== 'running') return undefined;
  const deltaSeconds = Math.max(0, (nowMs - session.lastTickAt) / 1000);
  const durationSeconds = Math.floor(session.elapsedSeconds + deltaSeconds);
  if (durationSeconds <= 0) return undefined;
  const end = Math.max(session.startedAt + durationSeconds * 1000, nowMs);
  if (!Number.isFinite(new Date(session.startedAt).getTime()) || !Number.isFinite(new Date(end).getTime())) {
    throw new Error('This active focus timer has an invalid date. Review it in Focus before finishing your day.');
  }
  const endedAt = new Date(end).toISOString();
  return {
    schemaVersion: 1,
    id: `focus_${session.sessionId}_${session.startedAt}`,
    uid,
    focusRunId: session.sessionId,
    mode: session.mode,
    phase: 'focus',
    startedAt: new Date(session.startedAt).toISOString(),
    endedAt,
    durationSeconds,
    ...(session.activeIntervals ? { activeIntervals: activeFocusIntervals(session, end) } : {}),
    targetDurationSeconds: session.targetDurationSeconds,
    completed: false,
    focusCyclesCompleted: 0,
    createdAt: endedAt,
    updatedAt: endedAt,
    taskId: session.taskId ?? null,
    taskTitle: session.taskTitle ?? null,
    segmentId: session.segmentId ?? null,
    segmentName: session.segmentName ?? null,
    subject: session.subject ?? null,
    categoryId: session.categoryId ?? null,
    ...(session.taskWork?.length ? { taskAttributions: finalizeTaskWork(session, durationSeconds) } : {}),
    ...(session.focusHabit || session.habitWork?.length ? { habitAttributions: finalizeHabitWork(session, durationSeconds) } : {}),
    notes: session.notes,
    distractions: session.distractions,
    ...(session.attributedDayId ? { attributedDayId: session.attributedDayId } : {}),
  };
}

/** Match the same focus run across ticks when releasing a running or paused timer during Day Closure. */
export function sameFocusTimerRun(current: ActiveFocusSession | null, expected: ActiveFocusSession | null): boolean {
  if (!current || !expected) return current === expected;
  if (expected.status !== 'running') return samePausedTimer(current, expected);
  return current.sessionId === expected.sessionId &&
    current.startedAt === expected.startedAt &&
    current.phase === expected.phase &&
    current.taskId === expected.taskId;
}

