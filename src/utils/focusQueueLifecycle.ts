import type { SavedFocusQueueSnapshot } from '../types/dayCycle';
import type { ActiveFocusSession, FocusTaskTarget } from '../types/focus';
import { focusTaskFields, normalizeFocusQueue } from './focusQueue';
import { hasFocusTarget, hasStartedFocus, unlinkedFocusCategoryFields } from './focusTimerRules';

/**
 * Captures a durable snapshot of the active focus queue during Day Closure so
 * reopening that day can restore the user's queued tasks cleanly.
 */
export function captureFocusQueueSnapshot(
  session: ActiveFocusSession | null,
  savedAtIso: string,
): SavedFocusQueueSnapshot | null {
  if (!session) return null;
  const focusQueue = normalizeFocusQueue(session.focusQueue);
  if (focusQueue.length === 0) return null;
  return {
    focusQueue,
    taskId: session.taskId ?? null,
    taskTitle: session.taskTitle ?? null,
    segmentId: session.segmentId ?? null,
    segmentName: session.segmentName ?? null,
    categoryId: session.categoryId ?? null,
    focusQueueAtEnd: Boolean(session.focusQueueAtEnd),
    savedAt: savedAtIso,
  };
}

/**
 * Returns a copy of `session` with its focus queue emptied while leaving any
 * ongoing clock or non-queue fields intact.
 */
export function clearFocusQueueFromSession(session: ActiveFocusSession | null): ActiveFocusSession | null {
  if (!session) return null;
  const hasQueue = Array.isArray(session.focusQueue) && session.focusQueue.length > 0;
  if (!hasQueue && !session.focusQueueAtEnd) return session;
  return {
    ...session,
    focusQueue: [],
    focusQueueAtEnd: false,
  };
}

/**
 * Restore a closed day's queue only when the current workspace has no newer
 * queue and no running timer that would be disrupted.
 */
export function shouldRestoreFocusQueue(
  session: ActiveFocusSession | null,
  snapshot: SavedFocusQueueSnapshot | null | undefined,
): boolean {
  if (!snapshot) return false;
  const queue = normalizeFocusQueue(snapshot.focusQueue);
  if (queue.length === 0) return false;
  if (session?.status === 'running') return false;
  if (session && normalizeFocusQueue(session.focusQueue).length > 0) return false;
  return true;
}

/**
 * Builds the paused session state after restoring a saved queue snapshot.
 * If the live session already had a linked task/habit, that active target is kept.
 */
export function applyRestoredFocusQueue(
  session: ActiveFocusSession | null,
  snapshot: SavedFocusQueueSnapshot,
  createFreshSession: () => ActiveFocusSession,
): ActiveFocusSession {
  const focusQueue = normalizeFocusQueue(snapshot.focusQueue);
  const preferred: FocusTaskTarget | undefined = snapshot.taskId
    ? focusQueue.find((item) => item.taskId === snapshot.taskId)
    : undefined;
  const fallbackTarget = preferred ?? (snapshot.focusQueueAtEnd ? undefined : focusQueue[0]);
  const base = session ?? createFreshSession();
  const keepExistingTarget = Boolean(session && hasFocusTarget(session));
  const targetFields = keepExistingTarget
    ? {}
    : fallbackTarget
      ? focusTaskFields(fallbackTarget)
      : { ...focusTaskFields(undefined), ...unlinkedFocusCategoryFields() };

  return {
    ...base,
    ...targetFields,
    focusQueue,
    focusQueueAtEnd: Boolean(snapshot.focusQueueAtEnd && !fallbackTarget),
  };
}

/**
 * On Start Day, permanently clear any lingering queue from a previous day or
 * an unstarted draft session, without disrupting a session already running or
 * already started for the new day.
 */
export function shouldClearQueueOnStartDay(
  session: ActiveFocusSession | null,
  startingDateId: string,
): boolean {
  if (!session) return false;
  if (session.status === 'running') return false;
  const hasQueue = normalizeFocusQueue(session.focusQueue).length > 0 || Boolean(session.focusQueueAtEnd);
  if (!hasQueue) return false;
  if (hasStartedFocus(session) && session.attributedDayId === startingDateId) return false;
  return true;
}

/**
 * Clears the stale previous-day queue from a paused/unstarted session when
 * starting a new day, unlinking a task only when it was part of the cleared
 * unstarted queue draft.
 */
export function applyStartDayQueueClear(
  session: ActiveFocusSession,
  startingDateId: string,
): ActiveFocusSession {
  if (!shouldClearQueueOnStartDay(session, startingDateId)) return session;
  const isUnstartedDraft = !hasStartedFocus(session);
  const cleared: ActiveFocusSession = {
    ...session,
    focusQueue: [],
    focusQueueAtEnd: false,
  };
  if (isUnstartedDraft) {
    return {
      ...cleared,
      ...focusTaskFields(undefined),
      ...unlinkedFocusCategoryFields(),
      attributedDayId: startingDateId,
    };
  }
  return cleared;
}
