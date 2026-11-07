import type { ActiveFocusSession } from '../types/focus';

/** Keep phase adjustments local, and never shorten a clock past its elapsed time. */
export function adjustedPhaseTarget(targetSeconds: number, elapsedSeconds: number, deltaSeconds: number): number {
  if (deltaSeconds >= 0) return targetSeconds + deltaSeconds;
  return Math.min(targetSeconds, Math.max(Math.ceil(elapsedSeconds) + 1, targetSeconds + deltaSeconds));
}

export function canChangeFocusMode(session: ActiveFocusSession | null): boolean {
  return !session || (session.status !== 'running' && session.elapsedSeconds === 0 && session.phase === 'focus' &&
    (session.completedFocusCycles ?? 0) === 0 && (session.completedBreakCycles ?? 0) === 0);
}

/** Attribute a prepared draft to the day focus starts, retaining ongoing run attribution. */
export function focusStartDay(session: ActiveFocusSession | null, currentDay: string): string {
  return canChangeFocusMode(session) ? currentDay : session?.attributedDayId || currentDay;
}

export function shouldStartAmbient(sound: string, soundEnabled: boolean, explicitlyMuted: boolean): boolean {
  return soundEnabled && sound !== 'none' && !explicitlyMuted;
}

export function shouldStartAmbientInitially(sound: string, soundEnabled: boolean, onlyInSession: boolean, session: ActiveFocusSession | null): boolean {
  return shouldStartAmbient(sound, soundEnabled, false) &&
    (!onlyInSession || (session?.status === 'running' && session.phase === 'focus'));
}
