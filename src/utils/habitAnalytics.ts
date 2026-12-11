// Pure analytics for habit history. Shared by the tracker, the analytics drawer, and tests.
// Keep this file free of React so every rule can be tested without a DOM.

import { addDays, format, startOfWeek } from 'date-fns';
import type { HabitDefinition, HabitHistory, HabitState } from '../types/habits';
import { getHabitTargetBounds, isHabitTargetMet } from './habitTargets';
import { isScheduledOnDate } from './habitSchedule';

/** The stored state for one day, or pending when nothing is recorded. */
export function getHabitDayState(habit: HabitDefinition, historyLogs: HabitHistory, date: string): HabitState {
  return historyLogs[habit.id]?.[date] ?? { status: 'pending' };
}

/**
 * How much of a habit a day holds, from 0 to 1. Skipped days count as 0.25, finished days as 1.
 * Numeric habits are scored against their target bounds.
 */
export function getHabitDayIntensity(habit: HabitDefinition, state: HabitState): number {
  if (state.status === 'skipped') return 0.25;
  if (state.status === 'finished') return 1;
  if (habit.type === 'checkmark') return 0;

  const value = state.value ?? 0;
  if (isHabitTargetMet(habit, value)) return state.focusSeconds ? 0.95 : 1;
  const { min, max } = getHabitTargetBounds(habit);
  if (min === undefined && max !== undefined) return value === 0 ? 0 : Math.max(0, Math.min(1, max / value));
  const target = min ?? 1;
  if (target <= 0) return value > 0 ? 1 : 0;
  return Math.max(0, Math.min(1, value / target));
}

/** Percent of the given dates that count as fully complete (intensity 1). */
export function habitCompletionPercent(habit: HabitDefinition, historyLogs: HabitHistory, dates: string[]): number {
  if (dates.length === 0) return 0;
  const done = dates.filter((date) => getHabitDayIntensity(habit, getHabitDayState(habit, historyLogs, date)) >= 1).length;
  return Math.round((done / dates.length) * 100);
}

/** The last `days` calendar dates ending today, oldest first. Dates use the local `yyyy-MM-dd` form. */
export function windowDates(todayId: string, days: number): string[] {
  const today = new Date(`${todayId}T12:00:00`);
  return Array.from({ length: days }, (_, index) => format(addDays(today, index - (days - 1)), 'yyyy-MM-dd'));
}

/** Intensity for each date, in the same order as `dates`. */
export function dailyIntensity(habit: HabitDefinition, historyLogs: HabitHistory, dates: string[]): number[] {
  return dates.map((date) => getHabitDayIntensity(habit, getHabitDayState(habit, historyLogs, date)));
}

export interface WeekdayStat {
  /** Monday to Sunday. */
  label: string;
  /** Percent of this weekday's scheduled days that were complete. Null when none were scheduled. */
  percent: number | null;
  scheduledDays: number;
}

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Completion by weekday, counting only days the habit was scheduled. Shows when a habit is strongest. */
export function weekdayCompletion(habit: HabitDefinition, historyLogs: HabitHistory, dates: string[]): WeekdayStat[] {
  const scheduled = WEEKDAY_LABELS.map(() => 0);
  const done = WEEKDAY_LABELS.map(() => 0);
  for (const date of dates) {
    const day = new Date(`${date}T12:00:00`);
    if (!isScheduledOnDate(habit, day)) continue;
    const index = (day.getDay() + 6) % 7; // Monday = 0
    scheduled[index] += 1;
    if (getHabitDayIntensity(habit, getHabitDayState(habit, historyLogs, date)) >= 1) done[index] += 1;
  }
  return WEEKDAY_LABELS.map((label, index) => ({
    label,
    scheduledDays: scheduled[index],
    percent: scheduled[index] === 0 ? null : Math.round((done[index] / scheduled[index]) * 100),
  }));
}

export interface HeatCell {
  date: string;
  intensity: number;
  /** After today, so nothing is recorded yet. */
  future: boolean;
}

/**
 * A calendar grid for the last `weeks` weeks. Each column is a Monday-to-Sunday week, oldest first.
 * Each column has seven cells, with `null` where the week has not started.
 */
export function heatmapWeeks(habit: HabitDefinition, historyLogs: HabitHistory, todayId: string, weeks: number): (HeatCell | null)[][] {
  const today = new Date(`${todayId}T12:00:00`);
  const firstMonday = addDays(startOfWeek(today, { weekStartsOn: 1 }), -7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, weekIndex) =>
    Array.from({ length: 7 }, (_, dayIndex) => {
      const day = addDays(firstMonday, weekIndex * 7 + dayIndex);
      const date = format(day, 'yyyy-MM-dd');
      if (day.getTime() > today.getTime()) return { date, intensity: 0, future: true };
      return {
        date,
        intensity: getHabitDayIntensity(habit, getHabitDayState(habit, historyLogs, date)),
        future: false,
      };
    }),
  );
}

export interface NumericTotals {
  total: number;
  /** Average over days that have a recorded value. */
  average: number;
  recordedDays: number;
}

/** Sum and average of a numeric habit's recorded values across the dates. */
export function numericTotals(habit: HabitDefinition, historyLogs: HabitHistory, dates: string[]): NumericTotals {
  let total = 0;
  let recordedDays = 0;
  for (const date of dates) {
    const value = getHabitDayState(habit, historyLogs, date).value;
    if (value !== undefined && value > 0) {
      total += value;
      recordedDays += 1;
    }
  }
  return { total, average: recordedDays === 0 ? 0 : total / recordedDays, recordedDays };
}
