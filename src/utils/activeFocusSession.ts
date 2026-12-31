import { normalizeFocusHabitTarget, normalizeFocusHabitWork } from './focusHabitWork';
import { mergeFocusIntervals } from './focusIntervals';
import { normalizeFocusQueue, normalizeTaskWork } from './focusQueue';
import type { ActiveFocusSession } from '../types/focus';
import { safeJsonParse } from '@/lib/safeJson';

/** A recoverable draft that does not begin counting until the user starts focus. */
export function createPreparedFocusSession(options: {
  now: number; sessionId: string; durationSeconds: number; subject: string | null; categoryId?: string | null; mode?: ActiveFocusSession['mode'];
  attributedDayId: string; deviceId: string; deviceLabel: string;
}): ActiveFocusSession {
  const { now, sessionId, durationSeconds, subject, categoryId = null, attributedDayId, deviceId, deviceLabel } = options;
  return {
    schemaVersion: 1, sessionId, mode: options.mode ?? 'pomodoro', phase: 'focus', status: 'paused',
    startedAt: now, phaseStartedAt: now, lastTickAt: now, elapsedSeconds: 0,
    targetDurationSeconds: durationSeconds, round: 1, completedFocusCycles: 0, completedBreakCycles: 0,
    taskWork: [], taskElapsedAtLink: 0, taskId: null, taskTitle: null, segmentId: null,
    segmentName: null, categoryId, subject, attributedDayId, notes: '', distractions: [],
    deviceId, deviceLabel, lastHeartbeat: now,
  };
}

/** Restore only usable clock state. Invalid data is left in storage for recovery. */
export function readActiveSession(raw: string | null): ActiveFocusSession | null {
  if (!raw) return null;
  try {
    const value = safeJsonParse<Record<string, unknown> | null>(raw, { fallback: null });
    if (!value || value.schemaVersion !== 1 || typeof value.sessionId !== 'string' ||
        !['pomodoro', 'ultradian', 'flow'].includes(value.mode as string) ||
        !['focus', 'shortBreak', 'longBreak', 'recovery'].includes(value.phase as string) ||
        !['idle', 'running', 'paused'].includes(value.status as string) ||
        !['startedAt', 'lastTickAt', 'elapsedSeconds', 'targetDurationSeconds', 'round'].every(
          key => Number.isFinite(value[key]) && (value[key] as number) >= 0
        ) || !Array.isArray(value.distractions) || typeof value.notes !== 'string') return null;
    if (typeof value.hasStarted !== 'boolean') delete value.hasStarted;
    if (value.activeIntervals !== undefined) {
      if (Array.isArray(value.activeIntervals)) value.activeIntervals = mergeFocusIntervals(value.activeIntervals);
      else delete value.activeIntervals;
    }
    if (value.focusHabit !== undefined) value.focusHabit = normalizeFocusHabitTarget(value.focusHabit);
    if (value.habitWork !== undefined) value.habitWork = normalizeFocusHabitWork(value.habitWork);
    if (value.habitElapsedAtLink !== undefined && (typeof value.habitElapsedAtLink !== 'number' || !Number.isFinite(value.habitElapsedAtLink) || value.habitElapsedAtLink < 0)) value.habitElapsedAtLink = 0;
    if (value.focusQueue !== undefined) value.focusQueue = normalizeFocusQueue(value.focusQueue);
    if (typeof value.focusQueueAtEnd !== 'boolean') delete value.focusQueueAtEnd;
    if (value.reviewHold) {
      const hold = typeof value.reviewHold === 'object' ? value.reviewHold as Record<string, unknown> : null;
      if (value.phase === 'focus' || !hold || typeof hold.recordId !== 'string' || typeof hold.resume !== 'boolean') {
        delete value.reviewHold;
      }
    }
    if (value.phaseStartedAt !== undefined && (typeof value.phaseStartedAt !== 'number' || !Number.isFinite(value.phaseStartedAt) || value.phaseStartedAt < 0)) delete value.phaseStartedAt;
    if (value.taskWork !== undefined) value.taskWork = normalizeTaskWork(value.taskWork);
    for (const key of ['taskRunTotals', 'queuePriorTaskSeconds'] as const) {
      const totals = value[key];
      if (totals === undefined) continue;
      value[key] = totals && typeof totals === 'object' && !Array.isArray(totals)
        ? Object.fromEntries(Object.entries(totals).filter(([, seconds]) =>
          typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0))
        : {};
    }
    if (value.taskElapsedAtLink !== undefined && (typeof value.taskElapsedAtLink !== 'number' || !Number.isFinite(value.taskElapsedAtLink) || value.taskElapsedAtLink < 0)) value.taskElapsedAtLink = 0;
    return value as unknown as ActiveFocusSession;
  } catch { return null; }
}

/** Wall time survives background throttling and sleep; clock rollback cannot subtract work. */
export function getElapsedSeconds(session: Pick<ActiveFocusSession, 'elapsedSeconds' | 'lastTickAt' | 'status'>, now = Date.now()): number {
  return session.elapsedSeconds + (session.status === 'running' ? Math.max(0, now - session.lastTickAt) / 1000 : 0);
}
