import type { HabitDefinition, HabitHistory } from '@/types/habits';
import { isSystemHabit } from './dayScheduleTiming';
import { coerceHabitDefinition } from './habitNormalization';
import { isScheduledOnDate } from './habitSchedule';
import { parseLocalDateId, toLocalDateId } from './localDate';

export type HabitLibraryRecord = HabitDefinition & { deletedAt?: string; deletedOnDate?: string };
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
  const firstDates = new Map<string, string>();
  const collect = (value: unknown, date: string) => {
    const habit = coerceHabitDefinition(value);
    if (!habit) return;
    if (parseLocalDateId(date) && (!firstDates.has(habit.id) || date < firstDates.get(habit.id)!)) firstDates.set(habit.id, date);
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
  return [...found.values()].map(({ habit }) => ({ ...habit, createdOnDate: habit.createdOnDate ?? firstDates.get(habit.id) }));
}

/** Explicit library edits, archives and deletions override older day/template copies. */
export function resolveHabitLibrary(historical: HabitDefinition[], current: HabitDefinition[], definitions: HabitLibraryRecords): HabitDefinition[] {
  const map = new Map(historical.map(habit => [habit.id, habit]));
  for (const habit of current) {
    const prior = map.get(habit.id);
    if (!prior || timestamp(habit.updatedAt) >= timestamp(prior.updatedAt)) map.set(habit.id, { ...habit, createdOnDate: habit.createdOnDate ?? prior?.createdOnDate });
  }
  for (const [id, raw] of Object.entries(definitions)) {
    if (raw?.deletedAt) { map.delete(id); continue; }
    const habit = coerceHabitDefinition(raw);
    if (habit && habit.id === id) map.set(id, { ...habit, createdOnDate: habit.createdOnDate ?? map.get(id)?.createdOnDate });
  }
  return [...map.values()];
}

function timestampDate(value: unknown): string | undefined {
  const milliseconds = timestamp(value);
  return milliseconds ? toLocalDateId(new Date(milliseconds)) : undefined;
}

/** Historical availability keeps saved check-ins reviewable after archiving. */
export function getHabitsScheduledForDate(habits: HabitDefinition[], history: HabitHistory, dateId: string, todayId?: string): HabitDefinition[] {
  const date = parseLocalDateId(dateId);
  if (!date) return [];
  return [...new Map(habits.map(habit => [habit.id, habit])).values()].filter(habit => {
    if (history[habit.id]?.[dateId]) return true;
    const isToday = dateId === todayId;
    const createdOn = habit.createdOnDate ?? timestampDate(habit.createdAt);
    // Today's active library follows recurrence even if a boundary change moved today backward.
    if (!isToday && createdOn && dateId < createdOn) return false;
    const archivedOn = habit.archivedOnDate ?? timestampDate(habit.archivedAt);
    if (habit.archivedAt && (isToday || !archivedOn || dateId >= archivedOn)) return false;
    return isScheduledOnDate(habit, date) && !habit.restDays?.includes(dateId)
      && !(habit.allowSkipDays && habit.skipDays?.includes(date.getDay()));
  });
}

export function getHabitsForDayReview(habits: HabitDefinition[], history: HabitHistory, dateId: string, todayId?: string): HabitDefinition[] {
  return getHabitsScheduledForDate(habits, history, dateId, todayId).filter(habit => !habit.archivedAt);
}

/** Read recurring definitions without creating day plans or moving historical check-ins. */
export function resolveHabitsForDate(library: HabitDefinition[], placements: HabitDefinition[], definitions: HabitLibraryRecords,
  history: HabitHistory, dateId: string, todayId: string): HabitDefinition[] {
  const habits = new Map(library.map(habit => [habit.id, habit]));
  // Older day plans retain the targets/schedule that were actually planned then.
  for (const habit of placements) if (dateId < todayId || !habits.has(habit.id)) {
    const latest = habits.get(habit.id);
    habits.set(habit.id, latest ? { ...habit, createdOnDate: latest.createdOnDate,
      archivedAt: latest.archivedAt, archivedOnDate: latest.archivedOnDate } : habit);
  }
  for (const [id, definition] of Object.entries(definitions)) {
    if (!definition.deletedAt) continue;
    const deletedOn = definition.deletedOnDate ?? timestampDate(definition.deletedAt);
    if (history[id]?.[dateId] || dateId !== todayId && deletedOn && dateId < deletedOn) habits.set(id, habits.get(id) ?? definition);
    else habits.delete(id);
  }
  return getHabitsScheduledForDate([...habits.values()], history, dateId, todayId);
}

export interface HistoricalHabitMeta {
  habit: HabitDefinition;
  lifecycleStatus: 'active' | 'archived' | 'deleted';
  isSystem: boolean;
  deletedAt?: string;
  deletedOnDate?: string;
}

/** Resolve all habits relevant to a past/current date with lifecycle badges (active, archived, deleted). */
export function getHistoricalHabitsForDateWithMeta(
  library: HabitDefinition[],
  placements: HabitDefinition[],
  definitions: HabitLibraryRecords,
  history: HabitHistory,
  dateId: string,
  todayId: string,
): HistoricalHabitMeta[] {
  const resolved = resolveHabitsForDate(library, placements, definitions, history, dateId, todayId);
  return resolved.map((habit) => {
    const defRecord = definitions[habit.id];
    const deletedAt = defRecord?.deletedAt;
    const deletedOnDate = defRecord?.deletedOnDate;
    const lifecycleStatus: HistoricalHabitMeta['lifecycleStatus'] = deletedAt
      ? 'deleted'
      : habit.archivedAt
        ? 'archived'
        : 'active';
    return {
      habit,
      lifecycleStatus,
      isSystem: isSystemHabit(habit),
      ...(deletedAt ? { deletedAt } : {}),
      ...(deletedOnDate ? { deletedOnDate } : {}),
    };
  });
}
