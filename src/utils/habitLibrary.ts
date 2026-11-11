import type { HabitDefinition } from '@/types/habits';
import { coerceHabitDefinition } from './habitNormalization';

export type HabitLibraryRecord = HabitDefinition & { deletedAt?: string };
export type HabitLibraryRecords = Record<string, HabitLibraryRecord>;
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const timestamp = (value: unknown) => {
  if (typeof value === 'string') return Date.parse(value) || 0;
  const raw = record(value);
  return typeof raw.seconds === 'number' ? raw.seconds * 1000 : 0;
};

/** Read definitions from every saved day. Never move logs or rewrite day plans. */
export function collectHistoricalHabits(days: unknown[]): HabitDefinition[] {
  const found = new Map<string, { habit: HabitDefinition; date: string }>();
  const collect = (value: unknown, date: string) => {
    const habit = coerceHabitDefinition(value);
    if (!habit) return;
    const previous = found.get(habit.id);
    if (!previous || timestamp(habit.updatedAt) > timestamp(previous.habit.updatedAt)
      || (timestamp(habit.updatedAt) === timestamp(previous.habit.updatedAt) && date > previous.date)) found.set(habit.id, { habit, date });
  };
  for (const value of days) {
    const day = record(value), date = typeof day.date === 'string' ? day.date : '';
    if (Array.isArray(day.allDayHabits)) day.allDayHabits.forEach(habit => collect(habit, date));
    if (Array.isArray(day.segments)) day.segments.forEach(segment => {
      const habits = record(segment).habits;
      if (Array.isArray(habits)) habits.forEach(habit => collect(habit, date));
    });
  }
  return [...found.values()].map(entry => entry.habit);
}

/** Explicit library edits, archives and deletions override older day/template copies. */
export function resolveHabitLibrary(historical: HabitDefinition[], current: HabitDefinition[], definitions: HabitLibraryRecords): HabitDefinition[] {
  const map = new Map(historical.map(habit => [habit.id, habit]));
  for (const habit of current) {
    const prior = map.get(habit.id);
    if (!prior || timestamp(habit.updatedAt) >= timestamp(prior.updatedAt)) map.set(habit.id, habit);
  }
  for (const [id, raw] of Object.entries(definitions)) {
    if (raw?.deletedAt) { map.delete(id); continue; }
    const habit = coerceHabitDefinition(raw);
    if (habit && habit.id === id) map.set(id, habit);
  }
  return [...map.values()];
}
