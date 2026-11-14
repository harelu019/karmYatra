import type { ActiveChill, ChillOptions } from '../types/chill';
import { chillDeadline, validChillDuration } from './chillTime';

export type ChillStartDecision =
  | { kind: 'start' }
  | { kind: 'recover'; session: ActiveChill; error: string }
  | { kind: 'finish-expired'; session: ActiveChill }
  | { kind: 'invalid'; error: string };

/** Resolve persisted ownership before starting, including timers missed by this view. */
export function decideChillStart(uid: string, current: ActiveChill | null, options: ChillOptions, now: number): ChillStartDecision {
  if (!uid) return { kind: 'invalid', error: 'Open a workspace before starting a Break.' };
  if (current) {
    const deadline = chillDeadline(current);
    return deadline !== null && deadline <= now
      ? { kind: 'finish-expired', session: current }
      : { kind: 'recover', session: current, error: 'A Break is already running. Its timer has been restored.' };
  }
  if (options.mode !== 'count-up' && options.mode !== 'countdown') return { kind: 'invalid', error: 'Choose Count up or Countdown before starting a Break.' };
  if (options.mode === 'countdown' && !validChillDuration(options.durationSeconds)) return { kind: 'invalid', error: 'Choose a Break duration between 1 second and 24 hours.' };
  if (options.reminderSeconds !== undefined && !validChillDuration(options.reminderSeconds)) return { kind: 'invalid', error: 'Choose a reminder between 1 second and 24 hours, or turn it off.' };
  return { kind: 'start' };
}
