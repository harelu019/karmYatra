import type { FocusSession } from '@/types/focus';

/** Sum only explicitly goal-linked focus work; task work is never inferred as goal time. */
export function getGoalFocusSeconds(sessions: readonly FocusSession[], goalId: string): number {
  return sessions.reduce((total, session) =>
    session.phase === 'focus' && session.goalId === goalId
      ? total + Math.max(0, session.durationSeconds)
      : total, 0);
}
