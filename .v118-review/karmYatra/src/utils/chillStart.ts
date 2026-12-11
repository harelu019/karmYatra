import type { ActiveFocusSession } from '../types/focus';
import { END_FOCUS_BEFORE_BREAK, hasStartedFocus } from './focusTimerRules';
import type { ActiveChill, ChillOptions } from '../types/chill';
import { validChillDuration } from './chillTime';

export type ChillStartDecision =
  | { kind: 'start' }
  | { kind: 'recover'; session: ActiveChill; error: string }
  | { kind: 'invalid'; error: string };

/** Resolve persisted ownership before starting, including timers missed by this view. */
export function decideChillStart(uid: string, current: ActiveChill | null, options: ChillOptions): ChillStartDecision {
  if (!uid) return { kind: 'invalid', error: 'Open a workspace before starting a Break.' };
  if (current) return { kind: 'recover', session: current, error: 'A Break is already running. Its timer has been restored.' };
  if (options.mode !== 'count-up' && options.mode !== 'countdown') return { kind: 'invalid', error: 'Choose Count up or Countdown before starting a Break.' };
  if (options.mode === 'countdown' && !validChillDuration(options.durationSeconds)) return { kind: 'invalid', error: 'Choose a Break duration between 1 second and 24 hours.' };
  if (options.reminderSeconds !== undefined && !validChillDuration(options.reminderSeconds)) return { kind: 'invalid', error: 'Choose a reminder between 1 second and 24 hours, or turn it off.' };
  return { kind: 'start' };
}


export function breakStartBlockedReason(
  focus: ActiveFocusSession | null, remoteFocus: ActiveFocusSession | null, remoteBreak: ActiveChill | null,
): string | null {
  if (hasStartedFocus(focus)) return END_FOCUS_BEFORE_BREAK;
  if (remoteFocus) return 'End the focus session on your other device before starting Break.';
  if (remoteBreak) return 'End the Break on your other device before starting another Break.';
  return null;
}
