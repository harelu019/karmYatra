// Holds pure timer transition rules shared by focus UI, persistence, and alert handling.

import type { ActiveFocusSession, FocusSubject, FocusTaskTarget } from '../types/focus';
import { getElapsedSeconds } from './activeFocusSession';
import { activeFocusIntervals } from './focusIntervals';
import { focusTaskFields, rebaseTaskSwitch } from './focusQueue';

export function pauseFocusClock(session: ActiveFocusSession, at: number): ActiveFocusSession {
  if (session.status !== 'running') return session;
  const now = Math.max(at, session.lastTickAt);
  return { ...session, status: 'paused', activeIntervals: activeFocusIntervals(session, now),
    elapsedSeconds: getElapsedSeconds(session, now), lastTickAt: now };
}

export function resumeFocusQueueClock(session: ActiveFocusSession, heldPhase: string, now: number): ActiveFocusSession | null {
  if (session.status !== 'paused' || session.reviewHold || focusPhaseIdentity(session) !== heldPhase) return null;
  return { ...session, status: 'running', lastTickAt: Math.max(now, session.lastTickAt) };
}

export function holdCycleBreakForReview(session: ActiveFocusSession, recordId?: string): ActiveFocusSession {
  if (!recordId || session.phase === 'focus') return session;
  return { ...session, status: 'paused', reviewHold: { recordId, resume: session.status === 'running' } };
}

export function releaseCycleBreakReview(
  session: ActiveFocusSession, pendingRecordIds: ReadonlySet<string>, now: number,
): ActiveFocusSession | null {
  const { reviewHold, ...current } = session;
  if (!reviewHold || pendingRecordIds.has(reviewHold.recordId)) return null;
  return reviewHold.resume && current.status === 'paused'
    ? { ...current, status: 'running', lastTickAt: Math.max(now, current.lastTickAt) }
    : current;
}

export function focusPhaseIdentity(session: ActiveFocusSession): string {
  return `${session.sessionId}:${session.phase}:${session.phaseStartedAt ?? session.startedAt}`;
}

/** Keep phase adjustments local, and never shorten a clock past its elapsed time. */
export function adjustedPhaseTarget(targetSeconds: number, elapsedSeconds: number, deltaSeconds: number): number {
  if (deltaSeconds >= 0) return targetSeconds + deltaSeconds;
  return Math.min(targetSeconds, Math.max(Math.ceil(elapsedSeconds) + 1, targetSeconds + deltaSeconds));
}

export function hasStartedFocus(session: ActiveFocusSession | null): boolean {
  if (!session || session.status === 'idle') return false;
  return session.status === 'running' || session.hasStarted === true || session.elapsedSeconds > 0 ||
    session.phase !== 'focus' || (session.completedFocusCycles ?? 0) > 0 || (session.completedBreakCycles ?? 0) > 0 ||
    Boolean(session.activeIntervals?.length) || Object.values(session.taskRunTotals ?? {}).some(seconds => seconds > 0);
}

export function hasFocusTarget(session: Pick<ActiveFocusSession, 'taskId' | 'focusHabit'> | null | undefined): boolean {
  return Boolean(session?.taskId || session?.focusHabit);
}

/**
 * Unattached focus without a task, habit, or goal is allowed only when
 * `allowUnlinkedFocus` is enabled; breaks never require an attached item.
 */
export function canRunFocusWithoutTarget(
  session: Pick<ActiveFocusSession, 'phase' | 'taskId' | 'focusHabit'> | null | undefined,
  allowUnlinkedFocus: boolean,
): boolean {
  if (session?.phase && session.phase !== 'focus') return true;
  return allowUnlinkedFocus || hasFocusTarget(session);
}

/** Unattached focus always attributes time strictly to Uncategorized. */
export function unlinkedFocusCategoryFields(): { categoryId: null; subject: FocusSubject | null } {
  return { categoryId: null, subject: null };
}

export type ActiveTaskUnavailableReason = 'completed' | 'dropped' | 'removed';

/**
 * Plans the exact state transition when the currently linked task finishes, is
 * dropped, or is removed from the workspace.
 * - On completion (`reason === 'completed'`) with a running focus phase, always pauses
 *   the timer at `now` and pre-selects the next eligible queued task (when present)
 *   so the user chooses when to start it via Resume.
 * - For dropped/removed tasks with another eligible queued item, promotes it seamlessly.
 * - Otherwise clears task fields and resets category to Uncategorized (unless a habit is linked).
 * - If a focus phase was running and unattached focus is disallowed (and no habit is linked),
 *   pauses the timer at `now` and signals the UI to prompt for a new item.
 */
export function planActiveTaskUnavailable(
  session: ActiveFocusSession,
  nextTarget: FocusTaskTarget | undefined,
  remainingQueue: FocusTaskTarget[],
  allowUnlinkedFocus: boolean,
  now: number,
  nextSubject: FocusSubject | null = null,
  reason: ActiveTaskUnavailableReason = 'removed',
): {
  nextSession: ActiveFocusSession;
  pausedForTarget: boolean;
  shouldPromptPicker: boolean;
} {
  const safeNow = Math.max(now, session.lastTickAt);
  const clock = session.phase === 'focus'
    ? { ...rebaseTaskSwitch(session, getElapsedSeconds(session, safeNow), safeNow), activeIntervals: activeFocusIntervals(session, safeNow) }
    : {};

  if (nextTarget) {
    const pauseForCompletion = reason === 'completed' && session.phase === 'focus' && session.status === 'running';
    return {
      nextSession: {
        ...session,
        ...clock,
        ...focusTaskFields(nextTarget),
        subject: nextTarget.categoryId ? nextSubject : null,
        status: pauseForCompletion ? 'paused' : session.status,
        focusQueue: remainingQueue,
        focusQueueAtEnd: false,
      },
      pausedForTarget: pauseForCompletion,
      shouldPromptPicker: false,
    };
  }

  const canContinueWithoutTask = session.phase !== 'focus' || Boolean(session.focusHabit) || allowUnlinkedFocus;
  const pausedForTarget = session.phase === 'focus' && session.status === 'running' && !canContinueWithoutTask;

  return {
    nextSession: {
      ...session,
      ...clock,
      ...focusTaskFields(undefined),
      ...(!session.focusHabit ? unlinkedFocusCategoryFields() : {}),
      status: pausedForTarget ? 'paused' : session.status,
      focusQueue: remainingQueue,
      focusQueueAtEnd: true,
    },
    pausedForTarget,
    shouldPromptPicker: pausedForTarget,
  };
}

/**
 * If a running focus session has no linked item and the user turns off
 * `allowUnlinkedFocus`, pause immediately so unattached time stops accruing.
 */
export function pauseUnlinkedFocusIfDisallowed(
  session: ActiveFocusSession | null,
  allowUnlinkedFocus: boolean,
  now: number,
): ActiveFocusSession | null {
  if (!session || session.phase !== 'focus' || session.status !== 'running') return null;
  if (hasFocusTarget(session) || allowUnlinkedFocus) return null;
  return pauseFocusClock(session, now);
}

export const END_FOCUS_BEFORE_BREAK = 'End your focus session before starting a standalone Break.';
export const END_BREAK_BEFORE_FOCUS = 'End Break before starting or resuming Focus or opening Focus Zen.';

/** Paused Focus stays owned until the session is ended or explicitly taken over. */
export function ownsCloudTimer(timer: { status?: string; lastHeartbeat?: number; timerKind?: string }, now: number): boolean {
  if (timer.status === 'paused') return timer.timerKind !== 'chill';
  return timer.status === 'running' && typeof timer.lastHeartbeat === 'number' && now - timer.lastHeartbeat < 90_000;
}

export function canChangeFocusMode(session: ActiveFocusSession | null): boolean {
  return !session || (!hasStartedFocus(session) && session.elapsedSeconds === 0 && session.phase === 'focus' &&
    (session.completedFocusCycles ?? 0) === 0 && (session.completedBreakCycles ?? 0) === 0);
}

/** Attribute a prepared draft to the day focus starts, retaining ongoing run attribution. */
export function focusStartDay(session: ActiveFocusSession | null, currentDay: string): string {
  return canChangeFocusMode(session) ? currentDay : session?.attributedDayId || currentDay;
}

export function shouldStartAmbient(sound: string, soundEnabled: boolean, explicitlyMuted: boolean): boolean {
  return soundEnabled && sound !== 'none' && !explicitlyMuted;
}

/**
 * Timer settings can restart playback after a user has enabled audio once.
 * They must not turn saved preferences into automatic audio on app launch.
 */
export function shouldAutoStartAmbientInFocus(
  sound: string,
  soundEnabled: boolean,
  explicitlyMuted: boolean,
  session: Pick<ActiveFocusSession, 'status' | 'phase'> | null,
  userStartedAudioThisRun: boolean,
): boolean {
  return userStartedAudioThisRun &&
    shouldStartAmbient(sound, soundEnabled, explicitlyMuted) &&
    session?.status === 'running' &&
    session.phase === 'focus';
}
