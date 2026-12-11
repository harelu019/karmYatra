import { addDays, differenceInCalendarDays, endOfWeek, format, startOfWeek } from 'date-fns';
import type { HabitDefinition, HabitHistory } from '../types/habits';
import { parseLocalDateId } from './localDate';
import { isHabitTargetMet } from './habitTargets';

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
  if (!state || state.status === 'skipped') return false;
  if (state.status === 'finished') return true;
  if (state.focusSeconds) return false;
  if (habit.type !== 'checkmark' && typeof state.value === 'number' && Number.isFinite(state.value)) {
    return isHabitTargetMet(habit, state.value);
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
  if (!Number.isFinite(date.getTime())) return false;
  const schedule = habit.schedule ?? { type: 'daily' as const };
  const day = date.getDay();
  if (habit.restDays?.includes(dateId(date)) || habit.allowSkipDays && habit.skipDays?.includes(day)) return false;

  if (schedule.type === 'specific_days') {
    return (schedule.daysOfWeek ?? []).includes(day);
  }

  if (schedule.type === 'interval') {
    // Legacy incomplete schedules remain available; never anchor them to the wall clock.
    if (!schedule.anchorDate) return true;
    const anchor = parseLocalDateId(schedule.anchorDate);
    if (!anchor) return true;
    const period = Number.isInteger(schedule.intervalPeriod) && schedule.intervalPeriod! > 0 ? schedule.intervalPeriod! : 1;
    const elapsed = differenceInCalendarDays(date, anchor);
    return elapsed >= 0 && elapsed % period === 0;
  }

  return true;
}

function weeklyProgress(habit: HabitDefinition, history: HabitHistory, today: Date) {
  const weekStart = startOfWeek(today, { weekStartsOn: 1 });
  const weekEnd = endOfWeek(today, { weekStartsOn: 1 });
  const todayId = dateId(today);
  const target = Math.max(1, habit.schedule?.targetCount ?? 1);
  let completed = 0;
  let remaining = 0;

  for (let day = weekStart; day <= weekEnd; day = addDays(day, 1)) {
    const id = dateId(day);
    const complete = id <= todayId && isComplete(habit, history, id);
    if (complete) completed += 1;
    if (id >= todayId && !complete && !isSkipped(habit, history, id) && isScheduledOnDate(habit, day)) remaining += 1;
  }
  return { target, completed, remaining };
}
export function canStillHitWeeklyTarget(habit: HabitDefinition, history: HabitHistory, today = new Date()): boolean {
  if (habit.schedule?.type !== 'weekly_frequency') return true;
  const { target, completed, remaining } = weeklyProgress(habit, history, today);
  return completed >= target || completed + remaining >= target;
}

export function getWeeklyTargetStatus(
  habit: HabitDefinition,
  history: HabitHistory,
  today = new Date()
): WeeklyTargetStatus {
  const schedule = habit.schedule;
  if (schedule?.type !== 'weekly_frequency') return 'not_applicable';

  const { target, completed, remaining } = weeklyProgress(habit, history, today);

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
    const todayId = dateId(today);
    const currentWeek = dateId(startOfWeek(today, { weekStartsOn: 1 }));
    const canContinue = canStillHitWeeklyTarget(habit, history, today);
    const countCompletions = (cursor: Date) => {
      let completed = 0;
      for (let index = 0; index < 7; index += 1) {
        const id = dateId(addDays(cursor, index));
        if (id <= todayId && isComplete(habit, history, id)) completed += 1;
      }
      return completed;
    };

    for (let weeksBack = 259, cursor = addDays(startOfWeek(today, { weekStartsOn: 1 }), -259 * 7); weeksBack >= 0; weeksBack -= 1, cursor = addDays(cursor, 7)) {
      const completed = countCompletions(cursor);
      const isCurrentWeek = dateId(cursor) === currentWeek;
      // A week in progress cannot break the previous streak before its target
      // becomes unreachable. Future check-ins cannot complete it early.
      if (isCurrentWeek && completed < target && canContinue) continue;

      if (completed >= target) {
        run += 1;
        best = Math.max(best, run);
      } else {
        best = Math.max(best, run);
        if (completed < target) {
          lastBrokenDate = isCurrentWeek ? todayId : dateId(addDays(cursor, 6));
        }
        run = 0;
      }
    }

    current = 0;
    for (let weeksBack = 0, cursor = startOfWeek(today, { weekStartsOn: 1 }); weeksBack < 260; weeksBack += 1, cursor = addDays(cursor, -7)) {
      const completed = countCompletions(cursor);
      if (weeksBack === 0 && completed < target && canContinue) continue;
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
    } else if (offset === 0) {
      // Today is still open. An unfinished today is not a break yet, so it is ignored.
      continue;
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
    if (!isScheduledAndComplete(habit, history, id)) {
      // Today can still be finished later, so an open today keeps yesterday's streak alive.
      if (offset === 0) continue;
      break;
    }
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
  const parsedStart = parseLocalDateId(startDateStr);
  if (!parsedStart) return null;

  // When a baseline exists, its value already accounts for everything through baselineDate
  // (inclusive), so the forward walk begins the day after to avoid double-counting.
  const startDate = tracking.baselineDate
    ? addDays(parsedStart, 1)
    : parsedStart;
  const todayId = dateId(today);
  let backlog = tracking.baselineDate && Number.isFinite(tracking.baselineBacklog) ? tracking.baselineBacklog! : 0;

  for (let cursor = startDate; dateId(cursor) <= todayId; cursor = addDays(cursor, 1)) {
    if (!isScheduledOnDate(habit, cursor)) continue;
    const id = dateId(cursor);

    const skipped = isSkipped(habit, history, id);
    if (skipped && !tracking.countSkippedDays) continue;

    const target = Number.isFinite(habit.targetAtLeast) ? Math.max(0, habit.targetAtLeast!) : 0;
    const state = history[habit.id]?.[id];
    const logged = skipped || !Number.isFinite(state?.value) ? 0 : state!.value!;
    backlog += target - logged;
  }

  return backlog;
}
