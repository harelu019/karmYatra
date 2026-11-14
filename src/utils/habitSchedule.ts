import { addDays, differenceInCalendarDays, endOfWeek, format, startOfWeek } from 'date-fns';
import type { HabitDefinition, HabitHistory } from '../types/habits';

export interface HabitStreakStats {
  current: number;
  best: number;
  lastBrokenDate: string | null;
}

export type WeeklyTargetStatus = 'met' | 'on_track' | 'at_risk' | 'broken' | 'not_applicable';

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

function isScheduledAndComplete(habit: HabitDefinition, history: HabitHistory, date: string): boolean {
  const state = history[habit.id]?.[date];
  if (!state) return false;
  if (state.status === 'skipped') return false;
  return isComplete(habit, history, date);
}

export function isScheduledOnDate(habit: HabitDefinition, date: Date): boolean {
  const schedule = habit.schedule ?? { type: 'daily' as const };
  const day = date.getDay();

  if (schedule.type === 'specific_days') {
    return (schedule.daysOfWeek ?? []).includes(day);
  }

  if (schedule.type === 'interval') {
    // Legacy incomplete schedules remain available; never anchor them to the wall clock.
    if (!schedule.anchorDate) return true;
    const anchor = new Date(`${schedule.anchorDate}T00:00:00`);
    if (!Number.isFinite(anchor.getTime())) return true;
    const period = Math.max(1, schedule.intervalPeriod ?? 1);
    const elapsed = differenceInCalendarDays(date, anchor);
    return elapsed >= 0 && elapsed % period === 0;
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

export function getWeeklyTargetStatus(
  habit: HabitDefinition,
  history: HabitHistory,
  today = new Date()
): WeeklyTargetStatus {
  const schedule = habit.schedule;
  if (schedule?.type !== 'weekly_frequency') return 'not_applicable';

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

  if (completed >= target) return 'met';
  if (completed + remaining < target) return 'broken';
  if (completed + remaining === target) return 'at_risk';
  return 'on_track';
}

export function getHabitStreakStats(habit: HabitDefinition, history: HabitHistory, today = new Date()): HabitStreakStats {
  const schedule = habit.schedule ?? { type: 'daily' as const };

  if (schedule.type === 'weekly_frequency') {
    const target = Math.max(1, schedule.targetCount ?? 1);
    let current = 0;
    let best = 0;
    let lastBrokenDate: string | null = null;
    let run = 0;

    for (let weeksBack = 259, cursor = addDays(startOfWeek(today, { weekStartsOn: 1 }), -259 * 7); weeksBack >= 0; weeksBack -= 1, cursor = addDays(cursor, 7)) {
      let completed = 0;
      for (let index = 0; index < 7; index += 1) {
        if (isComplete(habit, history, dateId(addDays(cursor, index)))) completed += 1;
      }

      if (completed >= target) {
        run += 1;
        best = Math.max(best, run);
      } else {
        best = Math.max(best, run);
        if (completed < target) {
          lastBrokenDate = dateId(addDays(cursor, 6));
        }
        run = 0;
      }
    }

    current = 0;
    for (let weeksBack = 0, cursor = startOfWeek(today, { weekStartsOn: 1 }); weeksBack < 260; weeksBack += 1, cursor = addDays(cursor, -7)) {
      let completed = 0;
      for (let index = 0; index < 7; index += 1) {
        if (isComplete(habit, history, dateId(addDays(cursor, index)))) completed += 1;
      }
      if (completed < target) break;
      current += 1;
    }

    return { current, best, lastBrokenDate };
  }

  let current = 0;
  let best = 0;
  let lastBrokenDate: string | null = null;
  let run = 0;

  for (let offset = 729; offset >= 0; offset -= 1) {
    const day = addDays(today, -offset);
    if (!isScheduledOnDate(habit, day)) continue;
    const id = dateId(day);
    if (isSkipped(habit, history, id)) continue;
    if (isComplete(habit, history, id)) {
      run += 1;
      best = Math.max(best, run);
    } else {
      best = Math.max(best, run);
      lastBrokenDate = id;
      run = 0;
    }
  }

  current = 0;
  for (let offset = 0; offset < 730; offset += 1) {
    const day = addDays(today, -offset);
    if (!isScheduledOnDate(habit, day)) continue;
    const id = dateId(day);
    if (isSkipped(habit, history, id)) continue;
    if (!isScheduledAndComplete(habit, history, id)) break;
    current += 1;
  }

  return { current, best, lastBrokenDate };
}

export function calculateScheduledStreak(habit: HabitDefinition, history: HabitHistory, today = new Date()): number {
  return getHabitStreakStats(habit, history, today).current;
}

/**
 * Deficit-accumulator backlog for numerical habits with backlog tracking on.
 * Walks forward day-by-day from either the baseline rebase point (if one exists)
 * or `enabledSince`, adding `targetAtLeast` as debt on every scheduled day and
 * subtracting whatever value was actually logged that day. Can go negative,
 * meaning the person is ahead of schedule by that many units.
 *
 * Returns null when backlog tracking isn't applicable (not a numerical habit,
 * tracking is off, or there's no start date to walk from yet).
 */
export function getHabitBacklog(habit: HabitDefinition, history: HabitHistory, today = new Date()): number | null {
  if (habit.type !== 'numerical') return null;
  const tracking = habit.backlogTracking;
  if (!tracking?.enabled) return null;

  const startDateStr = tracking.baselineDate ?? tracking.enabledSince;
  if (!startDateStr) return null;

  // When a baseline exists, its value already accounts for everything through baselineDate
  // (inclusive), so the forward walk begins the day after to avoid double-counting.
  const startDate = tracking.baselineDate
    ? addDays(new Date(`${startDateStr}T00:00:00`), 1)
    : new Date(`${startDateStr}T00:00:00`);
  const todayId = dateId(today);
  let backlog = tracking.baselineDate ? tracking.baselineBacklog ?? 0 : 0;

  for (let cursor = startDate; dateId(cursor) <= todayId; cursor = addDays(cursor, 1)) {
    if (!isScheduledOnDate(habit, cursor)) continue;
    const id = dateId(cursor);

    const skipped = isSkipped(habit, history, id);
    if (skipped && !tracking.countSkippedDays) continue;

    const target = Math.max(0, habit.targetAtLeast ?? 0);
    const state = history[habit.id]?.[id];
    const logged = skipped ? 0 : state?.value ?? 0;
    backlog += target - logged;
  }

  return backlog;
}
