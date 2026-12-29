import type { FocusSession } from '@/types/focus';

/**
 * Safely rolls back an optimistic focus session write without clobbering a newer
 * local edit or delete that happened concurrently while the write was in flight.
 */
export function rollbackOptimisticFocusSession(
  previous: FocusSession[],
  sessionId: string,
  failedUpdatedAt: string,
  replacedSession: FocusSession | undefined,
): FocusSession[] {
  const current = previous.find((session) => session.id === sessionId);
  // If another edit updated the entry or a delete already removed it, leave state untouched.
  if (!current || current.updatedAt !== failedUpdatedAt) {
    return previous;
  }
  const withoutFailedWrite = previous.filter((session) => session.id !== sessionId);
  return replacedSession ? [replacedSession, ...withoutFailedWrite] : withoutFailedWrite;
}
