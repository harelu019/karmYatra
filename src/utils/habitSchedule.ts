import { addDays, differenceInCalendarDays, endOfWeek, format, startOfWeek } from 'date-fns';
import type { HabitDefinition, HabitHistory } from '../types/habits';

function dateId(date: Date): string {
  return format(date, 'yyyy-MM-dd');
}

function isComplete(habit: HabitDefinition, history: HabitHistory, date: string): boolean {
  const state = history[habit.id]?.[date];
  if (!state) return false;
  if (state.status === 'finished') return true;
  if (habit.type === 'numerical') {
    const value = state.value ?? 0;
    const min = habit.targetAtLeast ?? 0;
    const max = habit.targetAtMost;
    return value >= min && (max === undefined || value <= max);
  }
  return false;
}

function isSkipped(habit: HabitDefinition, history: HabitHistory, date: string): boolean {
  return history[habit.id]?.[date]?.status === 'skipped';
}

export function isScheduledOnDate(habit: HabitDefinition, date: Date): boolean {
  const schedule = habit.schedule ?? { type: 'daily' as const };
  const day = date.getDay();

  if (schedule.type === 'specific_days') {
    return (schedule.daysOfWeek ?? []).includes(day);
  }

  if (schedule.type === 'interval') {
    const anchor = schedule.anchorDate ? new Date(`${schedule.anchorDate}T00:00:00`) : new Date();
    const period = Math.max(1, schedule.intervalPeriod ?? 1);
    return differenceInCalendarDays(date, anchor) % period === 0;
  }

  return true;
}

export function canStillHitWeeklyTarget(habit: HabitDefinition, history: HabitHistory, today = new Date()): boolean {
  const schedule = habit.schedule;
  if (schedule?.type !== 'weekly_frequency') return true;

  const weekStart = startOfWeek(today, { weekStartsOn: 1 });
  const weekEnd = endOfWeek(today, { weekStartsOn: 1 });
  const target = Math.max(1, schedule.targetCount ?? 1);
  let completed = 0;
  let remaining = 0;

  for (let day = weekStart; day <= weekEnd; day = addDays(day, 1)) {
    const id = dateId(day);
    if (isComplete(habit, history, id)) completed += 1;
    if (day >= today) remaining += 1;
  }

  return completed >= target || completed + remaining >= target;
}

export function calculateScheduledStreak(habit: HabitDefinition, history: HabitHistory, today = new Date()): number {
  const schedule = habit.schedule ?? { type: 'daily' as const };

  if (schedule.type === 'weekly_frequency') {
    if (!canStillHitWeeklyTarget(habit, history, today)) return 0;
    let streak = 0;
    for (let weeksBack = 0, cursor = startOfWeek(today, { weekStartsOn: 1 }); weeksBack < 260; weeksBack += 1, cursor = addDays(cursor, -7)) {
      const target = Math.max(1, schedule.targetCount ?? 1);
      let completed = 0;
      for (let index = 0; index < 7; index += 1) {
        if (isComplete(habit, history, dateId(addDays(cursor, index)))) completed += 1;
      }
      if (completed < target) break;
      streak += 1;
    }
    return streak;
  }

  let streak = 0;
  for (let offset = 0; offset < 730; offset += 1) {
    const day = addDays(today, -offset);
    if (!isScheduledOnDate(habit, day)) continue;
    const id = dateId(day);
    if (isSkipped(habit, history, id)) continue;
    if (!isComplete(habit, history, id)) break;
    streak += 1;
  }

  return streak;
}
