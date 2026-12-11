import type { Category } from '../types/categories';
import { buildCategoryLookupIndex, resolveCategoryReference } from './categoryResolution';
import { focusIntervalOverlap } from './focusIntervals';
import type { ChillSession } from '../types/chill';
import { totalChillSeconds } from './chillTime';
import type { FocusSession } from '../types/focus';
import type { SegmentTask } from '../types/tasks';
import type { HabitDefinition, HabitHistory } from '../types/habits';
import type { DaySummarySnapshot } from '../types/dayCycle';
import { getHabitsForDayReview } from './habitLibrary';

/** A date id names the local study day beginning at the configured boundary. */
export function getReviewDayBounds(dateId: string, boundaryHour: number): [number, number] {
  const [year, month, day] = dateId.split('-').map(Number);
  const hour = Math.min(23, Math.max(0, Number.isFinite(boundaryHour) ? boundaryHour : 4));
  return [new Date(year, month - 1, day, hour).getTime(), new Date(year, month - 1, day + 1, hour).getTime()];
}

/** Attribute recorded focus by the local clock, never by a stale open-day id.
 * Pauses have no timestamps in saved sessions: crossing sessions are apportioned
 * by elapsed overlap, conserving their recorded duration without inventing focus.
 */
export function focusSecondsWithin(session: FocusSession, start: number, end: number): number {
  if (session.phase !== 'focus' || !Number.isFinite(session.durationSeconds) || session.durationSeconds <= 0) return 0;
  if (session.activeIntervals?.length) {
    const recorded = focusIntervalOverlap(session.activeIntervals, -Infinity, Infinity);
    if (recorded > 0) return session.durationSeconds * focusIntervalOverlap(session.activeIntervals, start, end) / recorded;
  }
  const sessionStart = Date.parse(session.startedAt);
  const sessionEnd = Date.parse(session.endedAt);
  if (!Number.isFinite(sessionStart)) return 0;
  if (!Number.isFinite(sessionEnd) || sessionEnd <= sessionStart) return sessionStart >= start && sessionStart < end ? session.durationSeconds : 0;
  const overlap = Math.max(0, Math.min(end, sessionEnd) - Math.max(start, sessionStart));
  return session.durationSeconds * overlap / (sessionEnd - sessionStart);
}

export function buildDayReviewSummary(input: {
  dateId: string; todayId?: string; dayBoundaryHour: number; sessions: FocusSession[]; tasks: SegmentTask[];
  chillSessions?: ChillSession[]; habits: HabitDefinition[]; history: HabitHistory; priorities: string[]; rating: number;
  ratingScale?: number;
  categories?: readonly Category[];
}): DaySummarySnapshot {
  const [start, end] = getReviewDayBounds(input.dateId, input.dayBoundaryHour);
  const categoryIndex = input.categories ? buildCategoryLookupIndex(input.categories) : null;
  let total = 0, longest = 0, count = 0;
  const categories: Record<string, number> = {};
  const hours = new Array<number>(24).fill(0);
  for (const session of input.sessions) {
    const seconds = focusSecondsWithin(session, start, end);
    if (!seconds) continue;
    total += seconds; longest = Math.max(longest, seconds); count++;
    const categoryKey = categoryIndex
      ? resolveCategoryReference(session, categoryIndex).key
      : (session.categoryId || '__uncategorized__');
    categories[categoryKey] = (categories[categoryKey] || 0) + seconds;
    // Walk actual local hour intervals, including DST changes.
    for (let cursor = start; cursor < end; cursor += 3_600_000) {
      hours[new Date(cursor).getHours()] += focusSecondsWithin(session, cursor, Math.min(end, cursor + 3_600_000));
    }
  }
  const habits = getHabitsForDayReview(input.habits, input.history, input.dateId, input.todayId);
  const priorities = [...new Set(input.priorities)];
  const tasks = input.tasks.filter(task => !('deletedAt' in task && task.deletedAt));
  return {
    totalChillSeconds: totalChillSeconds(input.chillSessions ?? [], start, end),
    totalFocusSeconds: Math.round(total), sessionsCount: count, longestSessionSeconds: Math.round(longest),
    bestFocusHour: total ? hours.indexOf(Math.max(...hours)) : null,
    focusTimePerCategory: Object.fromEntries(Object.entries(categories).map(([id, seconds]) => [id, Math.round(seconds)])),
    tasksPlanned: tasks.length, tasksCompleted: tasks.filter(task => task.status === 'finished').length,
    habitsTotal: habits.length, habitsCompleted: habits.filter(habit => input.history[habit.id]?.[input.dateId]?.status === 'finished').length,
    topPrioritiesTotal: priorities.length,
    topPrioritiesCompleted: tasks.filter(task => task.status === 'finished' && priorities.includes(task.id)).length,
    rating: input.rating,
    ...(input.ratingScale ? { ratingScale: input.ratingScale } : {}),
  };
}
