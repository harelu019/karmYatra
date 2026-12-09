// Holds pure timer transition rules shared by focus UI, persistence, and alert handling.

import type { ActiveFocusSession } from '../types/focus';
import { getElapsedSeconds } from './activeFocusSession';
import { activeFocusIntervals } from './focusIntervals';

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
  session: ActiveFocusSession | null,
  userStartedAudioThisRun: boolean,
): boolean {
  return userStartedAudioThisRun &&
    shouldStartAmbient(sound, soundEnabled, explicitlyMuted) &&
    session?.status === 'running' &&
    session.phase === 'focus';
}
