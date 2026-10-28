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
    return value;
  } catch { return null; }
}

/** Wall time survives background throttling and sleep; clock rollback cannot subtract work. */
export function getElapsedSeconds(session: Pick<ActiveFocusSession, 'elapsedSeconds' | 'lastTickAt' | 'status'>, now = Date.now()): number {
  return session.elapsedSeconds + (session.status === 'running' ? Math.max(0, now - session.lastTickAt) / 1000 : 0);
}
