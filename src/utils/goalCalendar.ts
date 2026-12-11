import { activityDateId } from './activityDay';
import { addMonths, differenceInCalendarDays, differenceInMonths, startOfMonth } from 'date-fns';
import type { Goal } from '@/types/goals';
import type { DayRecord } from '@/types/dayCycle';
import type { PendingDayClosure } from '@/lib/dayClosureIntent';
import { parseLocalDateId, toLocalDateId } from './localDate';
import { isArchivedCommitment } from './commitmentStatus';

/** Closing a review and deliberately crossing a calendar day are separate choices. */
export function hasGoalCalendarCross(record?: Pick<DayRecord, 'status' | 'closureRitual'>): boolean {
  // The stored discriminator remains legacy so older app versions keep recognizing the ritual.
  return record?.status === 'closed' && record.closureRitual?.kind === 'kaalchakra';
}

export function hasPendingGoalCalendarCross(review?: PendingDayClosure): boolean {
  return Boolean(review?.writes.some(write => {
    const ritual = write.patch.closureRitual as DayRecord['closureRitual'];
    return write.collection === 'dayRecords' && write.id === review.dateId && ritual?.kind === 'kaalchakra';
  }));
}

export interface GoalCalendarFieldData {
  showInGoalCalendar?: unknown;
  goalCalendarPinnedAt?: unknown;
  showInKaalchakra?: unknown;
  kaalchakraPinnedAt?: unknown;
}

/** Read both names while older goal documents and device caches are still in use. */
export function normalizeGoalCalendarFields(data: GoalCalendarFieldData) {
  return {
    showInGoalCalendar: typeof data.showInGoalCalendar === 'boolean'
      ? data.showInGoalCalendar
      : data.showInKaalchakra === true,
    goalCalendarPinnedAt: typeof data.goalCalendarPinnedAt === 'string'
      ? data.goalCalendarPinnedAt
      : typeof data.kaalchakraPinnedAt === 'string' ? data.kaalchakraPinnedAt : undefined,
  };
}

export function goalDeadlineId(value?: string): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return parseLocalDateId(value) ? value : null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? toLocalDateId(date) : null;
}

/** Calendar distance never changes when a user marks a day closed. */
export function deadlineDistance(deadline: string | undefined, todayId: string) {
  const targetId = goalDeadlineId(deadline);
  const today = parseLocalDateId(todayId), target = targetId && parseLocalDateId(targetId);
  if (!today || !target) return null;
  const days = differenceInCalendarDays(target, today);
  const months = days > 0 ? differenceInMonths(target, today) : 0;
  const remainder = days > 0 ? differenceInCalendarDays(target, addMonths(today, months)) : 0;
  return { dateId: targetId!, days, months, remainder };
}

export function countdownLabel(goal: Goal, todayId: string): string {
  if (goal.status !== 'active') return goal.status === 'completed' ? 'Completed' : goal.status === 'broken' ? 'Paused commitment' : goal.status === 'archived' ? 'Archived' : 'Wishlist';
  const distance = deadlineDistance(goal.deadline, todayId);
  if (!distance) return 'Choose a deadline';
  if (distance.days === 0) return 'Due today';
  if (distance.days < 0) return `${Math.abs(distance.days)} days overdue`;
  return distance.months ? `${distance.months} ${distance.months === 1 ? 'month' : 'months'}${distance.remainder ? ` · ${distance.remainder} ${distance.remainder === 1 ? 'day' : 'days'}` : ''}` : `${distance.days} ${distance.days === 1 ? 'day' : 'days'}`;
}

export function primaryGoalCalendarGoal(goals: Goal[], todayId: string): Goal | undefined {
  const active = goals.filter(goal => goal.status === 'active' && goalDeadlineId(goal.deadline));
  const pinned = active.filter(goal => goal.goalCalendarPinnedAt).sort((a, b) => b.goalCalendarPinnedAt!.localeCompare(a.goalCalendarPinnedAt!) || a.id.localeCompare(b.id));
  return pinned[0] ?? active.filter(goal => goalDeadlineId(goal.deadline)! >= todayId).sort((a, b) => goalDeadlineId(a.deadline)!.localeCompare(goalDeadlineId(b.deadline)!))[0] ?? active[0];
}

export function getGoalCalendarSelection(goals: Goal[], selection: string, calendarId: string, { excludeArchived = false } = {}) {
  const availableGoals = excludeArchived ? goals.filter(goal => !isArchivedCommitment(goal)) : goals;
  const linkedGoals = availableGoals.filter(goal => goal.showInGoalCalendar);
  const selectedId = linkedGoals.some(goal => goal.id === selection) ? selection : 'all';
  const selectedGoals = selectedId === 'all' ? linkedGoals : linkedGoals.filter(goal => goal.id === selectedId);
  const primary = selectedId === 'all' ? primaryGoalCalendarGoal(linkedGoals, calendarId) : selectedGoals[0];
  return { goals: availableGoals, linkedGoals, selectedGoals, selectedId, primary };
}

export const monthId = (dateId: string) => `${dateId.slice(0, 7)}-01`;
export function monthOffset(from: string, to: string): number {
  return (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
}
export function moveMonth(id: string, offset: number): string {
  const date = parseLocalDateId(id);
  if (!date) throw new Error('Choose a valid calendar date.');
  return toLocalDateId(startOfMonth(addMonths(date, offset)));
}
export function assertTodayRitual(dateId: string, now = new Date(), boundaryHour = 0): void {
  if (!parseLocalDateId(dateId) || dateId !== activityDateId(now, boundaryHour)) throw new Error('The crossing ritual is available for today only. Your reflection is still kept.');
}

export function normalizeEventInput<T extends { title: string; dateId: string; startTime: string; endTime: string; isAllDay?: boolean; goalIds?: string[]; notes?: string }>(input: T): T {
  if (!input.title.trim()) throw new Error('Give this event a title.');
  if (!parseLocalDateId(input.dateId)) throw new Error('Choose a valid date.');
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!input.isAllDay && (!time.test(input.startTime) || (!time.test(input.endTime) && input.endTime !== '24:00') || input.endTime <= input.startTime)) throw new Error('Choose an end time after the start time.');
  return { ...input, title: input.title.trim(), notes: input.notes ?? '', startTime: input.isAllDay ? '00:00' : input.startTime, endTime: input.isAllDay ? '23:59' : input.endTime, goalIds: [...new Set((input.goalIds ?? []).filter(id => typeof id === 'string' && id && !id.includes('/')))] };
}
