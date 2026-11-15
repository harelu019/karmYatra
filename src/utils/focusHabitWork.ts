import type { ActiveFocusSession, FocusHabitTarget, FocusHabitWork, FocusSession } from '../types/focus';
import type { HabitDefinition, HabitHistory, HabitState } from '../types/habits';
import { getSessionFocusDayId } from './focusTime';

export function focusHabitTarget(habit: HabitDefinition): FocusHabitTarget {
  const minutes = habit.expectedMinutes ?? (habit.type === 'time_based' && habit.targetOperator !== 'at_most' ? habit.targetFocusMinutes : undefined);
  return { habitId: habit.id, name: habit.name, trackMinutes: habit.type === 'time_based',
    ...(minutes && minutes > 0 ? { expectedSeconds: Math.round(minutes * 60) } : {}) };
}

export function normalizeFocusHabitTarget(value: unknown): FocusHabitTarget | null {
  const target = value as Partial<FocusHabitTarget> | null;
  if (!target || typeof target.habitId !== 'string' || !target.habitId || typeof target.name !== 'string' || !target.name) return null;
  const { habitId, name, expectedSeconds } = target;
  return { habitId, name, trackMinutes: target.trackMinutes === true,
    ...(typeof expectedSeconds === 'number' && Number.isFinite(expectedSeconds) && expectedSeconds > 0 ? { expectedSeconds: Math.ceil(expectedSeconds) } : {}) };
}

export function normalizeFocusHabitWork(value: unknown, elapsed = Infinity): FocusHabitWork[] {
  if (!Array.isArray(value)) return [];
  let remaining = elapsed;
  const totals = new Map<string, FocusHabitWork>();
  for (const entry of value) {
    const habit = normalizeFocusHabitTarget(entry);
    if (!habit || !Number.isFinite(entry?.durationSeconds) || entry.durationSeconds <= 0 || remaining <= 0) continue;
    const durationSeconds = Math.min(remaining, entry.durationSeconds);
    remaining -= durationSeconds;
    totals.set(habit.habitId, { ...habit, durationSeconds: (totals.get(habit.habitId)?.durationSeconds ?? 0) + durationSeconds });
  }
  return [...totals.values()];
}

export function finalizeHabitWork(session: ActiveFocusSession, elapsed: number): FocusHabitWork[] {
  if (session.phase !== 'focus') return [];
  const active = session.focusHabit;
  const durationSeconds = Math.max(0, elapsed - (session.habitElapsedAtLink ?? 0));
  return normalizeFocusHabitWork([
    ...(session.habitWork ?? []), ...(active && durationSeconds > 0 ? [{ ...active, durationSeconds }] : []),
  ], elapsed);
}

export function habitCompletionSuggestions(work: readonly FocusHabitWork[] = []) {
  return work.filter(habit => habit.expectedSeconds && habit.durationSeconds >= Math.ceil(habit.expectedSeconds * .9));
}

type HabitCredit = { seconds: number; completedAt?: string };
export type HabitCredits = Record<string, Record<string, HabitCredit>>;

/** A stable focus record contributes its current duration once, including after edits and retries. */
export function focusHabitCredits(sessions: readonly FocusSession[], boundaryHour: number): HabitCredits {
  const credits: HabitCredits = Object.create(null);
  const seen = new Set<string>();
  for (const session of sessions) {
    if (session.phase !== 'focus' || !session.habitAttributions?.length || seen.has(session.id)) continue;
    seen.add(session.id);
    const day = getSessionFocusDayId(session, boundaryHour);
    if (!day) continue;
    for (const work of normalizeFocusHabitWork(session.habitAttributions, session.durationSeconds)) {
      const completed = session.completedHabitIds?.includes(work.habitId) ? session.habitDecisionAt ?? session.endedAt : undefined;
      if (!work.trackMinutes && !completed) continue;
      const dates = credits[work.habitId] ??= Object.create(null);
      const credit = dates[day] ??= { seconds: 0 };
      if (work.trackMinutes) credit.seconds += work.durationSeconds;
      if (completed && (!credit.completedAt || credit.completedAt < completed)) credit.completedAt = completed;
    }
  }
  return credits;
}

const roundMinutes = (minutes: number) => Math.round(minutes * 100) / 100;

export function mergeHabitFocusHistory(history: HabitHistory, credits: HabitCredits): HabitHistory {
  if (!Object.keys(credits).length) return history;
  const merged = { ...history };
  for (const [id, dates] of Object.entries(credits)) {
    const days = merged[id] = { ...history[id] };
    for (const [day, credit] of Object.entries(dates)) {
      const previous = days[day];
      const complete = credit.completedAt && (!previous?.updatedAt || credit.completedAt > previous.updatedAt);
      days[day] = { ...previous, status: complete ? 'finished' : previous?.status ?? 'pending',
        ...(credit.seconds > 0 ? { focusSeconds: credit.seconds, value: Math.max(0, roundMinutes((previous?.value ?? 0) + credit.seconds / 60)) } : {}) };
    }
  }
  return merged;
}

export function manualHabitState(state: HabitState, credit?: HabitCredit): HabitState {
  return { status: state.status,
    ...(state.value === undefined ? {} : { value: roundMinutes(state.value - (credit?.seconds ?? 0) / 60) }),
    updatedAt: new Date().toISOString() };
}
