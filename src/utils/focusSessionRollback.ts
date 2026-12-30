import type { FocusSession } from '@/types/focus';
import { rollbackOptimisticRecord } from './optimisticRollback';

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
  return rollbackOptimisticRecord(previous, sessionId, failedUpdatedAt, replacedSession, {
    prependRestored: true,
  });
}
