import { normalizeFocusQueue, normalizeTaskWork } from './focusQueue';
import type { ActiveFocusSession } from '../types/focus';

/** Restore only usable clock state. Invalid data is left in storage for recovery. */
export function readActiveSession(raw: string | null): ActiveFocusSession | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (!value || value.schemaVersion !== 1 || typeof value.sessionId !== 'string' ||
        !['pomodoro', 'ultradian', 'flow'].includes(value.mode) ||
        !['focus', 'shortBreak', 'longBreak', 'recovery'].includes(value.phase) ||
        !['idle', 'running', 'paused'].includes(value.status) ||
        !['startedAt', 'lastTickAt', 'elapsedSeconds', 'targetDurationSeconds', 'round'].every(
          key => Number.isFinite(value[key]) && value[key] >= 0
        ) || !Array.isArray(value.distractions) || typeof value.notes !== 'string') return null;
    if (value.focusQueue !== undefined) value.focusQueue = normalizeFocusQueue(value.focusQueue);
    if (value.phaseStartedAt !== undefined && (!Number.isFinite(value.phaseStartedAt) || value.phaseStartedAt < 0)) delete value.phaseStartedAt;
    if (value.taskWork !== undefined) value.taskWork = normalizeTaskWork(value.taskWork);
    if (value.taskRunTotals !== undefined) value.taskRunTotals = value.taskRunTotals && typeof value.taskRunTotals === 'object' && !Array.isArray(value.taskRunTotals) ? Object.fromEntries(Object.entries(value.taskRunTotals).filter(([, seconds]) => typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0)) : {};
    if (value.taskElapsedAtLink !== undefined && (!Number.isFinite(value.taskElapsedAtLink) || value.taskElapsedAtLink < 0)) value.taskElapsedAtLink = 0;
    return value;
  } catch { return null; }
}

/** Wall time survives background throttling and sleep; clock rollback cannot subtract work. */
export function getElapsedSeconds(session: Pick<ActiveFocusSession, 'elapsedSeconds' | 'lastTickAt' | 'status'>, now = Date.now()): number {
  return session.elapsedSeconds + (session.status === 'running' ? Math.max(0, now - session.lastTickAt) / 1000 : 0);
}
