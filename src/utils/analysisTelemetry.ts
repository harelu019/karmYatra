import { journalFields, journalRatingOutOfFive } from '@/utils/journalMethods';
import {
  addDays,
  differenceInCalendarDays,
  eachDayOfInterval,
  endOfWeek,
  format,
  startOfWeek,
  subDays,
} from 'date-fns';
import type { Category } from '@/types/categories';
import {
  ARCHIVED_CATEGORY_GROUP_ID,
  ARCHIVED_GROUP_COLOR,
  buildCategoryLookupIndex,
  resolveCategoryReference,
  UNCATEGORIZED_CATEGORY_ID,
  UNCATEGORIZED_COLOR,
} from './categoryResolution';
import type { ChillSession } from '@/types/chill';
import type { DayRecord } from '@/types/dayCycle';
import type { FocusMode, FocusSession } from '@/types/focus';
import type { Goal } from '@/types/goals';
import type { HabitDefinition, HabitHistory } from '@/types/habits';
import type { AnalysisRangePreset } from '@/types/reports';
import type { SegmentTask } from '@/types/tasks';
import type { ReflectionEntry } from '@/hooks/useReflections';
import type { WeeklyReview } from '@/hooks/useWeeklyReview';
import { totalChillSeconds } from './chillTime';
import { focusSecondsWithin, getReviewDayBounds } from './dayReviewSummary';
import type { HabitLibraryRecords } from './habitLibrary';
import { getHabitStreakStats, isScheduledOnDate } from './habitSchedule';
import { getHabitTargetBounds, isHabitTargetMet } from './habitTargets';
import { parseLocalDateId, toLocalDateId } from './localDate';
import { taskTimestamp } from './taskLists';
import { projectRecurringTasks } from './taskRecurrence';

export interface ResolvedAnalysisWindow {
  preset: AnalysisRangePreset;
  startDateId: string;
  endDateId: string;
  dayIds: string[];
  dayCount: number;
  label: string;
  comparisonLabel: string;
  baselineStartDateId: string;
  baselineEndDateId: string;
  baselineDayIds: string[];
}

export interface CategoryAllocation {
  categoryId: string;
  name: string;
  color: string;
  seconds: number;
  minutes: number;
  sharePercent: number;
  sessionsCount: number;
  kind?: 'active' | 'archived_group' | 'archived' | 'uncategorized';
  archivedItems?: CategoryAllocation[];
  sessionIds?: string[];
}

export interface TaskAllocation {
  taskId: string;
  title: string;
  seconds: number;
  minutes: number;
  sessionsCount: number;
  estimatedMinutes?: number;
  status?: SegmentTask['status'];
}

export interface DistractionSummary {
  label: string;
  count: number;
  lastSeenAt: string;
}

export interface HabitPerformanceRow {
  habitId: string;
  name: string;
  icon?: string;
  type: HabitDefinition['type'];
  scheduleType: NonNullable<HabitDefinition['schedule']>['type'];
  scheduled: number;
  completed: number;
  skipped: number;
  adherenceRate: number;
  currentStreak: number;
  bestStreak: number;
}

export interface DailyTelemetryPoint {
  dateId: string;
  shortLabel: string;
  fullLabel: string;
  focusSeconds: number;
  focusMinutes: number;
  chillSeconds: number;
  chillMinutes: number;
  sessionsCount: number;
  avgSessionRating: number | null;
  habitCompleted: number;
  habitScheduled: number;
  habitRate: number | null;
  tasksCompleted: number;
  tasksPlanned: number;
  dayRating: number | null;
  journalWords: number;
  hasReflection: boolean;
}

export interface WeeklyTelemetryCohort {
  weekIndex: number;
  weekLabel: string;
  rangeLabel: string;
  startDateId: string;
  endDateId: string;
  focusSeconds: number;
  focusMinutes: number;
  chillSeconds: number;
  chillMinutes: number;
  sessionsCount: number;
  avgSessionRating: number | null;
  habitCompleted: number;
  habitScheduled: number;
  habitRate: number | null;
  tasksCompleted: number;
  tasksPlanned: number;
  taskRate: number | null;
  reflectionsCount: number;
  avgDayRating: number | null;
}

export interface FocusHeatmapRow {
  dayIndex: number;
  dayLabel: string;
  blocks: number[]; // 6 blocks x 4 hours (minutes focused)
  totalMinutes: number;
}

export interface TelemetryDeltas {
  focusSecondsDelta: number;
  focusPercentChange: number | null;
  chillSecondsDelta: number;
  chillSharePercentDelta: number | null;
  habitRateDelta: number | null;
  taskRateDelta: number | null;
  avgDayRatingDelta: number | null;
  avgSessionRatingDelta: number | null;
}

export interface EstimationExample {
  taskId: string;
  title: string;
  estimatedMinutes: number;
  actualMinutes: number;
  deltaMinutes: number;
}

export interface AnalysisTelemetrySnapshot {
  window: ResolvedAnalysisWindow;
  kpis: {
    focusSeconds: number;
    chillSeconds: number;
    chillSharePercent: number | null;
    sessionsCount: number;
    completedSessionsCount: number;
    sessionCompletionRate: number | null;
    avgSessionRating: number | null;
    ratedSessionsCount: number;
    habitAdherenceRate: number | null;
    habitCompleted: number;
    habitScheduled: number;
    taskCompletionRate: number | null;
    tasksCompleted: number;
    tasksPlanned: number;
    avgDayRating: number | null;
    daysJournaled: number;
  };
  baseline: {
    focusSeconds: number;
    chillSeconds: number;
    chillSharePercent: number | null;
    avgSessionRating: number | null;
    habitAdherenceRate: number | null;
    taskCompletionRate: number | null;
    avgDayRating: number | null;
    samples: {
      focusSessions: number;
      ratedFocusSessions: number;
      habitOpportunities: number;
      plannedTasks: number;
      ratedDays: number;
    };
  };
  deltas: TelemetryDeltas;
  focus: {
    totalSeconds: number;
    sessionsCount: number;
    completedCount: number;
    averageSessionSeconds: number;
    longestSessionSeconds: number;
    modeBreakdown: Record<FocusMode, { seconds: number; minutes: number; count: number; sharePercent: number }>;
    categories: CategoryAllocation[];
    topTasks: TaskAllocation[];
    hourlyMinutes: number[];
    peakHour: number | null;
    peakWindowLabel: string | null;
    bestWeekdayLabel: string | null;
    distractionsTotal: number;
    distractions: DistractionSummary[];
    ratingCounts: Record<1 | 2 | 3 | 4 | 5, number>;
    heatmap: FocusHeatmapRow[];
    maxHeatmapBlockMinutes: number;
  };
  chill: {
    totalSeconds: number;
    sessionsCount: number;
    timerSeconds: number;
    untrackedSeconds: number;
  };
  tasks: {
    planned: number;
    finished: number;
    dropped: number;
    pending: number;
    overduePending: number;
    completionRate: number | null;
    trashedInWindowCount: number;
    trashedTitlesSample: string[];
    movedAwayInWindowCount: number;
    totalReschedulesInWindow: number;
    chronicallyDeferredTasks: Array<{
      taskId: string;
      title: string;
      rescheduleCount: number;
      originalDateId?: string;
      currentDateId?: string;
      status: string;
    }>;
    byPriority: Record<1 | 2 | 3, { planned: number; finished: number }>;
    estimation: {
      calibratedCount: number;
      avgAccuracyRatioPercent: number | null;
      avgDeltaMinutes: number | null;
      overrunCount: number;
      underEstimateCount: number;
      examples: EstimationExample[];
    };
  };
  habits: {
    activeCount: number;
    archivedCount: number;
    deletedHistoricalCount: number;
    scheduledOpportunities: number;
    completedCount: number;
    skippedCount: number;
    adherenceRate: number | null;
    perHabit: HabitPerformanceRow[];
    topHabit: HabitPerformanceRow | null;
    needsAttentionHabit: HabitPerformanceRow | null;
  };
  goals: {
    activeCount: number;
    shortTermCount: number;
    longTermCount: number;
    onTrackCount: number;
    atRiskCount: number;
    completedInWindowCount: number;
    brokenCount: number;
    archivedCount: number;
    checkInsInWindowCount: number;
    checkInWinRate: number | null;
    recentCheckInNotes: Array<{ goalId: string; goalTitle: string; date: string; health: string; note: string }>;
  };
  dayDiscipline: {
    recordedDaysCount: number;
    startedCount: number;
    closedCount: number;
    startOnTimeCount: number;
    startLateCount: number;
    endOnTimeCount: number;
    endLateCount: number;
    avgStartVarianceMinutes: number | null;
    avgEndVarianceMinutes: number | null;
    reopenedCount: number;
    unclosedForgottenCount: number;
  };
  reflections: {
    entriesInWindow: ReflectionEntry[];
    daysJournaled: number;
    cadenceRate: number;
    totalWords: number;
    ratedDaysCount: number;
    avgDayRating: number | null;
    weeklyReviewsInWindow: WeeklyReview[];
  };
  dailySeries: DailyTelemetryPoint[];
  weeklySeries: WeeklyTelemetryCohort[];
}

export interface ComputeAnalysisTelemetryInput {
  window: ResolvedAnalysisWindow;
  todayId: string;
  dayBoundaryHour: number;
  weekStartsOn: 'monday' | 'sunday';
  focusSessions: FocusSession[];
  chillSessions: ChillSession[];
  tasks: SegmentTask[];
  trashedTasks?: SegmentTask[];
  habits: HabitDefinition[];
  allHabitRecords?: HabitLibraryRecords;
  habitHistory: HabitHistory;
  goals: Goal[];
  reflections: ReflectionEntry[];
  weeklyReviews?: WeeklyReview[];
  dayRecords?: DayRecord[];
  categories: Category[];
}

const HEATMAP_DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const FALLBACK_COLORS = ['#7c3aed', '#0d9488', '#d97706', '#2563eb', '#db2777', '#059669'];

function enumerateDayIds(start: Date, end: Date): string[] {
  if (end < start) return [toLocalDateId(start)];
  return eachDayOfInterval({ start, end }).map((day) => toLocalDateId(day));
}

function formatShortRange(start: Date, end: Date): string {
  const sameYear = start.getFullYear() === end.getFullYear();
  const sameMonth = sameYear && start.getMonth() === end.getMonth();
  if (sameMonth) {
    return `${format(start, 'MMM d')} – ${format(end, 'd, yyyy')}`;
  }
  if (sameYear) {
    return `${format(start, 'MMM d')} – ${format(end, 'MMM d, yyyy')}`;
  }
  return `${format(start, 'MMM d, yyyy')} – ${format(end, 'MMM d, yyyy')}`;
}

export function resolveAnalysisWindow(options: {
  preset: AnalysisRangePreset;
  todayId: string;
  weekStartsOn?: 'monday' | 'sunday';
  customStart?: string;
  customEnd?: string;
}): ResolvedAnalysisWindow {
  const todayDate = parseLocalDateId(options.todayId) ?? new Date();
  const normalizedTodayId = toLocalDateId(todayDate);
  const weekStartDay = options.weekStartsOn === 'sunday' ? 0 : 1;

  let startDate: Date;
  let endDate: Date = todayDate;
  let comparisonLabel = 'vs prior period';

  if (options.preset === '7d') {
    startDate = subDays(todayDate, 6);
    comparisonLabel = 'vs prior 7d';
  } else if (options.preset === '7w') {
    const currentWeekStart = startOfWeek(todayDate, { weekStartsOn: weekStartDay });
    startDate = subDays(currentWeekStart, 6 * 7);
    comparisonLabel = 'vs prior 7w';
  } else if (options.preset === '30d') {
    startDate = subDays(todayDate, 29);
    comparisonLabel = 'vs prior 30d';
  } else {
    const parsedStart = options.customStart ? parseLocalDateId(options.customStart) : null;
    const parsedEnd = options.customEnd ? parseLocalDateId(options.customEnd) : null;
    if (parsedStart && parsedEnd) {
      if (parsedStart <= parsedEnd) {
        startDate = parsedStart;
        endDate = parsedEnd;
      } else {
        startDate = parsedEnd;
        endDate = parsedStart;
      }
    } else if (parsedStart) {
      startDate = parsedStart <= todayDate ? parsedStart : todayDate;
      endDate = parsedStart <= todayDate ? todayDate : parsedStart;
    } else {
      startDate = subDays(todayDate, 13);
      endDate = todayDate;
    }
    const span = differenceInCalendarDays(endDate, startDate) + 1;
    if (span > 366) {
      startDate = subDays(endDate, 365);
    }
    comparisonLabel = `vs prior ${differenceInCalendarDays(endDate, startDate) + 1}d`;
  }

  const dayIds = enumerateDayIds(startDate, endDate);
  const dayCount = dayIds.length;
  const baselineEnd = subDays(startDate, 1);
  const baselineStart = subDays(baselineEnd, dayCount - 1);
  const baselineDayIds = enumerateDayIds(baselineStart, baselineEnd);

  return {
    preset: options.preset,
    startDateId: toLocalDateId(startDate),
    endDateId: toLocalDateId(endDate),
    dayIds,
    dayCount,
    label: formatShortRange(startDate, endDate),
    comparisonLabel,
    baselineStartDateId: toLocalDateId(baselineStart),
    baselineEndDateId: toLocalDateId(baselineEnd),
    baselineDayIds,
  };
}

export function isHabitCompletedOnDate(habit: HabitDefinition, history: HabitHistory, dateId: string): boolean {
  const state = history[habit.id]?.[dateId];
  if (!state || state.status === 'skipped') return false;
  if (state.status === 'finished') return true;
  if (state.focusSeconds) return false;
  if (habit.type === 'numerical' && typeof state.value === 'number') {
    return isHabitTargetMet(habit, state.value);
  }
  if (habit.type === 'time_based' && typeof state.value === 'number') {
    const { min, max } = getHabitTargetBounds(habit);
    return min !== undefined || max !== undefined ? isHabitTargetMet(habit, state.value) : state.value > 0;
  }
  return false;
}

function isHabitSkippedOnDate(habit: HabitDefinition, history: HabitHistory, dateId: string): boolean {
  return history[habit.id]?.[dateId]?.status === 'skipped';
}

function countHabitPerformanceInRange(
  habits: HabitDefinition[],
  habitHistory: HabitHistory,
  dayIds: string[],
  weekStartsOn: 'monday' | 'sunday',
): {
  scheduledOpportunities: number;
  completedCount: number;
  skippedCount: number;
  perDay: Map<string, { scheduled: number; completed: number }>;
  perHabit: Map<string, { scheduled: number; completed: number; skipped: number }>;
} {
  const perDay = new Map<string, { scheduled: number; completed: number }>();
  for (const id of dayIds) perDay.set(id, { scheduled: 0, completed: 0 });

  const perHabit = new Map<string, { scheduled: number; completed: number; skipped: number }>();
  const uniqueHabits = [...new Map(habits.map((habit) => [habit.id, habit])).values()];
  const weekStartOpt = { weekStartsOn: weekStartsOn === 'sunday' ? 0 : 1 } as const;

  let scheduledOpportunities = 0;
  let completedCount = 0;
  let skippedCount = 0;

  for (const habit of uniqueHabits) {
    let hScheduled = 0;
    let hCompleted = 0;
    let hSkipped = 0;

    if (habit.schedule?.type === 'weekly_frequency') {
      const target = Math.max(1, habit.schedule.targetCount ?? 1);
      // Group range days by aligned week so weekly-frequency habits are scored fairly.
      const weekBuckets = new Map<string, string[]>();
      for (const dateId of dayIds) {
        const parsed = parseLocalDateId(dateId);
        if (!parsed) continue;
        const wkStartId = toLocalDateId(startOfWeek(parsed, weekStartOpt));
        const list = weekBuckets.get(wkStartId) ?? [];
        list.push(dateId);
        weekBuckets.set(wkStartId, list);
      }

      for (const bucketDays of weekBuckets.values()) {
        const eligibleDays = bucketDays.filter((dateId) => {
          const parsed = parseLocalDateId(dateId);
          if (!parsed) return false;
          if (habit.restDays?.includes(dateId)) return false;
          if (habit.allowSkipDays && habit.skipDays?.includes(parsed.getDay())) return false;
          return true;
        });
        if (eligibleDays.length === 0) continue;

        let weekCompletions = 0;
        for (const dateId of eligibleDays) {
          if (isHabitCompletedOnDate(habit, habitHistory, dateId)) {
            weekCompletions += 1;
            const daySlot = perDay.get(dateId);
            if (daySlot) daySlot.completed += 1;
          } else if (isHabitSkippedOnDate(habit, habitHistory, dateId)) {
            hSkipped += 1;
          }
        }
        const weekScheduled = Math.min(target, eligibleDays.length);
        const cappedDone = Math.min(weekCompletions, weekScheduled);
        hScheduled += weekScheduled;
        hCompleted += cappedDone;
        // Distribute weekly scheduled expectation on the first `weekScheduled` eligible days
        // so daily habit rate curves stay bounded within 0-100%.
        eligibleDays.slice(0, weekScheduled).forEach((dateId) => {
          const daySlot = perDay.get(dateId);
          if (daySlot) daySlot.scheduled += 1;
        });
      }
    } else {
      for (const dateId of dayIds) {
        const parsed = parseLocalDateId(dateId);
        if (!parsed) continue;
        if (!isScheduledOnDate(habit, parsed)) continue;
        if (habit.restDays?.includes(dateId)) continue;
        if (habit.allowSkipDays && habit.skipDays?.includes(parsed.getDay())) continue;

        if (isHabitSkippedOnDate(habit, habitHistory, dateId)) {
          hSkipped += 1;
          continue;
        }
        hScheduled += 1;
        const daySlot = perDay.get(dateId)!;
        daySlot.scheduled += 1;
        if (isHabitCompletedOnDate(habit, habitHistory, dateId)) {
          hCompleted += 1;
          daySlot.completed += 1;
        }
      }
    }

    scheduledOpportunities += hScheduled;
    completedCount += hCompleted;
    skippedCount += hSkipped;
    perHabit.set(habit.id, { scheduled: hScheduled, completed: hCompleted, skipped: hSkipped });
  }

  return { scheduledOpportunities, completedCount, skippedCount, perDay, perHabit };
}

function summarizeTasksInRange(
  tasks: SegmentTask[],
  dayIds: string[],
  todayId: string,
  focusSessions: FocusSession[],
  dayBoundaryHour: number,
  windowStartMs: number,
  windowEndMs: number,
) {
  const windowTasks = projectRecurringTasks(tasks, dayIds, todayId, true);
  const planned = windowTasks.length;
  const finished = windowTasks.filter((t) => t.status === 'finished').length;
  const dropped = windowTasks.filter((t) => t.status === 'dropped').length;
  const pendingTasks = windowTasks.filter((t) => t.status === 'pending');
  const pending = pendingTasks.length;
  const overduePending = pendingTasks.filter((t) => t.dateId < todayId).length;
  const completionRate = planned > 0 ? Math.round((finished / planned) * 100) : null;

  const byPriority: Record<1 | 2 | 3, { planned: number; finished: number }> = {
    1: { planned: 0, finished: 0 },
    2: { planned: 0, finished: 0 },
    3: { planned: 0, finished: 0 },
  };
  for (const task of windowTasks) {
    const p: 1 | 2 | 3 = task.priority === 1 || task.priority === 2 || task.priority === 3 ? task.priority : 2;
    byPriority[p].planned += 1;
    if (task.status === 'finished') byPriority[p].finished += 1;
  }

  // Attribute focus seconds per task across the whole window for estimation calibration
  const taskFocusSeconds = new Map<string, number>();
  for (const session of focusSessions) {
    if (session.phase !== 'focus' || session.durationSeconds <= 0) continue;
    const overlapSec = focusSecondsWithin(session, windowStartMs, windowEndMs);
    if (overlapSec <= 0) continue;
    const scale = overlapSec / session.durationSeconds;
    const parts = session.taskAttributions?.length
      ? session.taskAttributions
      : session.taskId
        ? [{ taskId: session.taskId, taskTitle: session.taskTitle ?? null, durationSeconds: session.durationSeconds }]
        : [];
    for (const part of parts) {
      if (!part.taskId) continue;
      taskFocusSeconds.set(part.taskId, (taskFocusSeconds.get(part.taskId) ?? 0) + part.durationSeconds * scale);
    }
  }

  const examples: EstimationExample[] = [];
  let overrunCount = 0;
  let underEstimateCount = 0;
  let sumRatio = 0;
  let sumDelta = 0;

  for (const task of windowTasks) {
    if (task.status !== 'finished' || !task.estimatedMinutes || task.estimatedMinutes <= 0) continue;
    const recordedMinutes = Math.round((taskFocusSeconds.get(task.id) ?? 0) / 60);
    const actualMinutes = Math.max(task.actualMinutes ?? 0, recordedMinutes);
    if (actualMinutes <= 0) continue;

    const deltaMinutes = actualMinutes - task.estimatedMinutes;
    if (deltaMinutes > Math.max(2, task.estimatedMinutes * 0.15)) overrunCount += 1;
    else if (deltaMinutes < -Math.max(2, task.estimatedMinutes * 0.15)) underEstimateCount += 1;

    sumRatio += (actualMinutes / task.estimatedMinutes) * 100;
    sumDelta += deltaMinutes;
    examples.push({
      taskId: task.id,
      title: task.title,
      estimatedMinutes: task.estimatedMinutes,
      actualMinutes,
      deltaMinutes,
    });
  }

  examples.sort((a, b) => Math.abs(b.deltaMinutes) - Math.abs(a.deltaMinutes));

  const perDay = new Map<string, { planned: number; completed: number }>();
  for (const id of dayIds) perDay.set(id, { planned: 0, completed: 0 });
  for (const task of windowTasks) {
    const slot = perDay.get(task.dateId);
    if (!slot) continue;
    slot.planned += 1;
    if (task.status === 'finished') slot.completed += 1;
  }

  // Silence unused param lint if needed
  void dayBoundaryHour;

  return {
    windowTasks,
    planned,
    finished,
    dropped,
    pending,
    overduePending,
    completionRate,
    byPriority,
    perDay,
    estimation: {
      calibratedCount: examples.length,
      avgAccuracyRatioPercent: examples.length > 0 ? Math.round(sumRatio / examples.length) : null,
      avgDeltaMinutes: examples.length > 0 ? Math.round(sumDelta / examples.length) : null,
      overrunCount,
      underEstimateCount,
      examples: examples.slice(0, 6),
    },
  };
}

function summarizeReflectionsInRange(
  reflections: ReflectionEntry[],
  dayRecords: DayRecord[],
  dayIds: string[],
  weeklyReviews: WeeklyReview[],
) {
  const daySet = new Set(dayIds);
  const entriesInWindow = reflections
    .filter((entry) => daySet.has(entry.date))
    .sort((a, b) => a.date.localeCompare(b.date));

  const entryByDate = new Map<string, ReflectionEntry>();
  for (const entry of entriesInWindow) entryByDate.set(entry.date, entry);

  const dayRecordByDate = new Map<string, DayRecord>();
  for (const record of dayRecords) {
    if (daySet.has(record.dateId)) dayRecordByDate.set(record.dateId, record);
  }

  let totalWords = 0;
  let ratingSum = 0;
  let ratedDaysCount = 0;
  const ratingPerDay = new Map<string, number | null>();
  const wordsPerDay = new Map<string, number>();

  for (const dateId of dayIds) {
    const entry = entryByDate.get(dateId);
    const words = entry
      ? journalFields(entry).map(field => field.text).join(' ').trim().split(/\s+/).filter(Boolean).length
      : 0;
    wordsPerDay.set(dateId, words);
    totalWords += words;

    const rRating = journalRatingOutOfFive(entry);
    const dRating = dayRecordByDate.get(dateId)?.summarySnapshot?.rating;
    const resolvedRating = rRating ?? (typeof dRating === 'number' && dRating > 0 ? dRating : null);
    ratingPerDay.set(dateId, resolvedRating);
    if (resolvedRating !== null) {
      ratingSum += resolvedRating;
      ratedDaysCount += 1;
    }
  }

  const startDateId = dayIds[0];
  const endDateId = dayIds[dayIds.length - 1];
  const weeklyReviewsInWindow = weeklyReviews
    .filter((review) => review.weekEndDate >= startDateId && review.weekStartDate <= endDateId)
    .sort((a, b) => b.weekId.localeCompare(a.weekId));

  const daysJournaled = entriesInWindow.length;
  const cadenceRate = dayIds.length > 0 ? Math.round((daysJournaled / dayIds.length) * 100) : 0;
  const avgDayRating = ratedDaysCount > 0 ? Number((ratingSum / ratedDaysCount).toFixed(1)) : null;

  return {
    entriesInWindow,
    entryByDate,
    daysJournaled,
    cadenceRate,
    totalWords,
    ratedDaysCount,
    avgDayRating,
    ratingPerDay,
    wordsPerDay,
    weeklyReviewsInWindow,
  };
}

function summarizeFocusAndChillPeriod(
  dayIds: string[],
  dayBoundaryHour: number,
  focusSessions: FocusSession[],
  chillSessions: ChillSession[],
) {
  const [startMs] = getReviewDayBounds(dayIds[0], dayBoundaryHour);
  const [, endMs] = getReviewDayBounds(dayIds[dayIds.length - 1], dayBoundaryHour);

  let focusSeconds = 0;
  let sessionsCount = 0;
  let completedSessionsCount = 0;
  let ratingSum = 0;
  let ratedSessionsCount = 0;

  for (const session of focusSessions) {
    const overlap = focusSecondsWithin(session, startMs, endMs);
    if (overlap <= 0) continue;
    focusSeconds += overlap;
    sessionsCount += 1;
    if (session.completed) completedSessionsCount += 1;
    if (typeof session.rating === 'number' && session.rating >= 1 && session.rating <= 5) {
      ratingSum += session.rating;
      ratedSessionsCount += 1;
    }
  }

  const chillSeconds = totalChillSeconds(chillSessions, startMs, endMs);
  const totalTime = focusSeconds + chillSeconds;
  return {
    focusSeconds: Math.round(focusSeconds),
    chillSeconds,
    chillSharePercent: totalTime > 0 ? Math.round((chillSeconds / totalTime) * 100) : null,
    sessionsCount,
    completedSessionsCount,
    ratedSessionsCount,
    avgSessionRating: ratedSessionsCount > 0 ? Number((ratingSum / ratedSessionsCount).toFixed(1)) : null,
  };
}

export function computeAnalysisTelemetry(input: ComputeAnalysisTelemetryInput): AnalysisTelemetrySnapshot {
  const {
    window,
    todayId,
    dayBoundaryHour,
    weekStartsOn,
    focusSessions,
    chillSessions,
    tasks,
    trashedTasks = [],
    habits,
    allHabitRecords = {},
    habitHistory,
    goals,
    reflections,
    weeklyReviews = [],
    dayRecords = [],
    categories,
  } = input;

  const [windowStartMs] = getReviewDayBounds(window.startDateId, dayBoundaryHour);
  const [, windowEndMs] = getReviewDayBounds(window.endDateId, dayBoundaryHour);
  const categoryIndex = buildCategoryLookupIndex(categories);

  // ── 1. Daily Focus & Chill Walk + Deep Focus Session Aggregation ────────
  const hourlyMinutes = new Array<number>(24).fill(0);
  const hourlySeconds = new Array<number>(24).fill(0);
  const heatmapSecondsByDayBlock = new Map<number, number[]>(); // js day (0..6) -> 6 x 4h blocks
  for (let d = 0; d < 7; d++) heatmapSecondsByDayBlock.set(d, new Array<number>(6).fill(0));

  const weekdayFocusSeconds = new Array<number>(7).fill(0);
  const modeBreakdown: Record<FocusMode, { seconds: number; minutes: number; count: number; sharePercent: number }> = {
    pomodoro: { seconds: 0, minutes: 0, count: 0, sharePercent: 0 },
    ultradian: { seconds: 0, minutes: 0, count: 0, sharePercent: 0 },
    flow: { seconds: 0, minutes: 0, count: 0, sharePercent: 0 },
  };
  const activeCategoryMap = new Map<string, { name: string; color: string; seconds: number; count: number; sessionIds: string[] }>();
  const archivedCategoryMap = new Map<string, { name: string; color: string; seconds: number; count: number; sessionIds: string[] }>();
  const uncategorizedEntry = { seconds: 0, count: 0, sessionIds: [] as string[] };
  const taskWorkMap = new Map<string, { title: string; seconds: number; count: number }>();
  const distractionMap = new Map<string, { label: string; count: number; lastSeenAt: string }>();
  const ratingCounts: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

  let totalFocusSecondsRaw = 0;
  let longestSessionSeconds = 0;
  let sessionsCount = 0;
  let completedSessionsCount = 0;
  let sessionRatingSum = 0;
  let ratedSessionsCount = 0;
  let distractionsTotal = 0;

  for (const session of focusSessions) {
    const overlap = focusSecondsWithin(session, windowStartMs, windowEndMs);
    if (overlap <= 0) continue;

    totalFocusSecondsRaw += overlap;
    longestSessionSeconds = Math.max(longestSessionSeconds, overlap);
    sessionsCount += 1;
    if (session.completed) completedSessionsCount += 1;

    if (typeof session.rating === 'number' && session.rating >= 1 && session.rating <= 5) {
      const roundedRating = Math.round(session.rating) as 1 | 2 | 3 | 4 | 5;
      ratingCounts[roundedRating] += 1;
      sessionRatingSum += session.rating;
      ratedSessionsCount += 1;
    }

    const mode: FocusMode = session.mode === 'ultradian' || session.mode === 'flow' ? session.mode : 'pomodoro';
    modeBreakdown[mode].seconds += overlap;
    modeBreakdown[mode].count += 1;

    // Resolve category metadata strictly against real active/archived categories
    const resolvedCat = resolveCategoryReference(session, categoryIndex);
    if (resolvedCat.kind === 'active') {
      const curr = activeCategoryMap.get(resolvedCat.key) ?? {
        name: resolvedCat.label,
        color: resolvedCat.color,
        seconds: 0,
        count: 0,
        sessionIds: [],
      };
      curr.seconds += overlap;
      curr.count += 1;
      curr.sessionIds.push(session.id);
      activeCategoryMap.set(resolvedCat.key, curr);
    } else if (resolvedCat.kind === 'archived') {
      const curr = archivedCategoryMap.get(resolvedCat.key) ?? {
        name: resolvedCat.label,
        color: resolvedCat.color,
        seconds: 0,
        count: 0,
        sessionIds: [],
      };
      curr.seconds += overlap;
      curr.count += 1;
      curr.sessionIds.push(session.id);
      archivedCategoryMap.set(resolvedCat.key, curr);
    } else {
      uncategorizedEntry.seconds += overlap;
      uncategorizedEntry.count += 1;
      uncategorizedEntry.sessionIds.push(session.id);
    }

    // Task attributions
    const scale = session.durationSeconds > 0 ? overlap / session.durationSeconds : 1;
    const parts = session.taskAttributions?.length
      ? session.taskAttributions
      : [{ taskId: session.taskId ?? null, taskTitle: session.taskTitle ?? null, durationSeconds: session.durationSeconds }];
    for (const part of parts) {
      const partSec = part.durationSeconds * scale;
      if (partSec <= 0) continue;
      const tKey = part.taskId || '__unlinked__';
      const tTitle = part.taskTitle?.trim() || 'Unlinked Focus';
      const currTask = taskWorkMap.get(tKey) ?? { title: tTitle, seconds: 0, count: 0 };
      currTask.seconds += partSec;
      currTask.count += 1;
      taskWorkMap.set(tKey, currTask);
    }

    // Distractions
    if (Array.isArray(session.distractions)) {
      for (const note of session.distractions) {
        const clean = note?.trim();
        if (!clean) continue;
        distractionsTotal += 1;
        const key = clean.toLowerCase();
        const existing = distractionMap.get(key);
        if (existing) {
          existing.count += 1;
          if (session.startedAt > existing.lastSeenAt) existing.lastSeenAt = session.startedAt;
        } else {
          distractionMap.set(key, { label: clean, count: 1, lastSeenAt: session.startedAt });
        }
      }
    }
  }

  // Per-day loop for daily time series, hourly profile, and heatmap
  const dailyFocusMap = new Map<string, { seconds: number; count: number; avgRating: number | null }>();
  const dailyChillMap = new Map<string, number>();

  for (const dateId of window.dayIds) {
    const [dStart, dEnd] = getReviewDayBounds(dateId, dayBoundaryHour);
    let dFocus = 0;
    let dCount = 0;
    let dRatingSum = 0;
    let dRatingCount = 0;

    for (const session of focusSessions) {
      const sec = focusSecondsWithin(session, dStart, dEnd);
      if (sec <= 0) continue;
      dFocus += sec;
      dCount += 1;
      if (typeof session.rating === 'number' && session.rating >= 1 && session.rating <= 5) {
        dRatingSum += session.rating;
        dRatingCount += 1;
      }

      // Walk local hours inside this activity day
      for (let cursor = dStart; cursor < dEnd; cursor += 3_600_000) {
        const sliceEnd = Math.min(dEnd, cursor + 3_600_000);
        const sliceSec = focusSecondsWithin(session, cursor, sliceEnd);
        if (sliceSec <= 0) continue;
        const localMoment = new Date(cursor);
        const hour = localMoment.getHours();
        const block = Math.floor(hour / 4);
        hourlySeconds[hour] += sliceSec;
        const dayArr = heatmapSecondsByDayBlock.get(localMoment.getDay());
        if (dayArr) dayArr[block] += sliceSec;
      }
    }

    const parsed = parseLocalDateId(dateId);
    if (parsed) weekdayFocusSeconds[parsed.getDay()] += dFocus;

    dailyFocusMap.set(dateId, {
      seconds: Math.round(dFocus),
      count: dCount,
      avgRating: dRatingCount > 0 ? Number((dRatingSum / dRatingCount).toFixed(1)) : null,
    });
    dailyChillMap.set(dateId, totalChillSeconds(chillSessions, dStart, dEnd));
  }

  for (let h = 0; h < 24; h++) {
    hourlyMinutes[h] = Math.round(hourlySeconds[h] / 60);
  }

  const totalFocusSeconds = Math.round(totalFocusSecondsRaw);
  const totalChill = totalChillSeconds(chillSessions, windowStartMs, windowEndMs);

  let chillTimerSeconds = 0;
  let chillUntrackedSeconds = 0;
  let chillSessionsCount = 0;
  for (const cSession of chillSessions) {
    const start = Date.parse(cSession.startedAt);
    const end = Date.parse(cSession.endedAt);
    const overlapMs = Math.max(0, Math.min(windowEndMs, end) - Math.max(windowStartMs, start));
    if (overlapMs <= 0) continue;
    chillSessionsCount += 1;
    const sec = overlapMs / 1000;
    if (cSession.source === 'untracked') chillUntrackedSeconds += sec;
    else chillTimerSeconds += sec;
  }

  for (const modeKey of ['pomodoro', 'ultradian', 'flow'] as const) {
    const item = modeBreakdown[modeKey];
    item.seconds = Math.round(item.seconds);
    item.minutes = Math.round(item.seconds / 60);
    item.sharePercent = totalFocusSeconds > 0 ? Math.round((item.seconds / totalFocusSeconds) * 100) : 0;
  }

  const activeAllocations: CategoryAllocation[] = Array.from(activeCategoryMap.entries())
    .map(([categoryId, data]) => ({
      categoryId,
      name: data.name,
      color: data.color,
      seconds: Math.round(data.seconds),
      minutes: Math.round(data.seconds / 60),
      sharePercent: totalFocusSeconds > 0 ? Math.round((data.seconds / totalFocusSeconds) * 100) : 0,
      sessionsCount: data.count,
      kind: 'active' as const,
      sessionIds: data.sessionIds,
    }))
    .filter((item) => item.seconds > 0);

  const archivedItems: CategoryAllocation[] = Array.from(archivedCategoryMap.entries())
    .map(([categoryId, data]) => ({
      categoryId,
      name: data.name,
      color: data.color,
      seconds: Math.round(data.seconds),
      minutes: Math.round(data.seconds / 60),
      sharePercent: totalFocusSeconds > 0 ? Math.round((data.seconds / totalFocusSeconds) * 100) : 0,
      sessionsCount: data.count,
      kind: 'archived' as const,
      sessionIds: data.sessionIds,
    }))
    .filter((item) => item.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds);

  const combinedCategories: CategoryAllocation[] = [...activeAllocations];
  if (archivedItems.length > 0) {
    const archivedSeconds = archivedItems.reduce((sum, item) => sum + item.seconds, 0);
    combinedCategories.push({
      categoryId: ARCHIVED_CATEGORY_GROUP_ID,
      name: 'Archived',
      color: ARCHIVED_GROUP_COLOR,
      seconds: archivedSeconds,
      minutes: Math.round(archivedSeconds / 60),
      sharePercent: totalFocusSeconds > 0 ? Math.round((archivedSeconds / totalFocusSeconds) * 100) : 0,
      sessionsCount: archivedItems.reduce((sum, item) => sum + item.sessionsCount, 0),
      kind: 'archived_group',
      archivedItems,
      sessionIds: archivedItems.flatMap((item) => item.sessionIds ?? []),
    });
  }

  if (uncategorizedEntry.seconds > 0) {
    const uncatSec = Math.round(uncategorizedEntry.seconds);
    if (uncatSec > 0) {
      combinedCategories.push({
        categoryId: UNCATEGORIZED_CATEGORY_ID,
        name: 'Uncategorized',
        color: UNCATEGORIZED_COLOR,
        seconds: uncatSec,
        minutes: Math.round(uncatSec / 60),
        sharePercent: totalFocusSeconds > 0 ? Math.round((uncatSec / totalFocusSeconds) * 100) : 0,
        sessionsCount: uncategorizedEntry.count,
        kind: 'uncategorized',
        sessionIds: uncategorizedEntry.sessionIds,
      });
    }
  }

  const categoriesSorted: CategoryAllocation[] = combinedCategories.sort((a, b) => b.seconds - a.seconds);

  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const topTasks: TaskAllocation[] = Array.from(taskWorkMap.entries())
    .map(([taskId, data]) => {
      const taskRecord = taskId !== '__unlinked__' ? taskById.get(taskId) : undefined;
      return {
        taskId,
        title: data.title,
        seconds: Math.round(data.seconds),
        minutes: Math.round(data.seconds / 60),
        sessionsCount: data.count,
        estimatedMinutes: taskRecord?.estimatedMinutes,
        status: taskRecord?.status,
      };
    })
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 8);

  const distractions = Array.from(distractionMap.values())
    .sort((a, b) => b.count - a.count || b.lastSeenAt.localeCompare(a.lastSeenAt))
    .slice(0, 10);

  const peakHour = totalFocusSeconds > 0 ? hourlySeconds.indexOf(Math.max(...hourlySeconds)) : null;
  const peakWindowLabel =
    peakHour !== null
      ? `${String(peakHour).padStart(2, '0')}:00 – ${String((peakHour + 1) % 24).padStart(2, '0')}:00`
      : null;

  const bestWeekdayIdx = totalFocusSeconds > 0 ? weekdayFocusSeconds.indexOf(Math.max(...weekdayFocusSeconds)) : -1;
  const bestWeekdayLabel = bestWeekdayIdx >= 0 ? HEATMAP_DAY_NAMES[bestWeekdayIdx] : null;

  const orderedDays = weekStartsOn === 'sunday' ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 0];
  let maxHeatmapBlockMinutes = 0;
  const heatmap: FocusHeatmapRow[] = orderedDays.map((dayIndex) => {
    const blocksSec = heatmapSecondsByDayBlock.get(dayIndex) ?? [0, 0, 0, 0, 0, 0];
    const blocks = blocksSec.map((sec) => {
      const mins = Math.round(sec / 60);
      if (mins > maxHeatmapBlockMinutes) maxHeatmapBlockMinutes = mins;
      return mins;
    });
    const totalMinutes = blocks.reduce((sum, mins) => sum + mins, 0);
    return {
      dayIndex,
      dayLabel: HEATMAP_DAY_NAMES[dayIndex],
      blocks,
      totalMinutes,
    };
  });

  // ── 2. Habits Pillar ────────────────────────────────────────────────────
  const nonDeletedHabits = habits.filter((habit) => !habit.archivedAt);
  const currentHabitSummary = countHabitPerformanceInRange(nonDeletedHabits, habitHistory, window.dayIds, weekStartsOn);
  const anchorTodayDate = parseLocalDateId(todayId) ?? new Date();
  const perHabitRows: HabitPerformanceRow[] = nonDeletedHabits
    .map((habit) => {
      const rangeStats = currentHabitSummary.perHabit.get(habit.id) ?? { scheduled: 0, completed: 0, skipped: 0 };
      const streak = getHabitStreakStats(habit, habitHistory, anchorTodayDate);
      const adherenceRate = rangeStats.scheduled > 0 ? Math.round((rangeStats.completed / rangeStats.scheduled) * 100) : 0;
      return {
        habitId: habit.id,
        name: habit.name,
        icon: habit.icon,
        type: habit.type,
        scheduleType: habit.schedule?.type ?? 'daily',
        scheduled: rangeStats.scheduled,
        completed: rangeStats.completed,
        skipped: rangeStats.skipped,
        adherenceRate,
        currentStreak: streak.current,
        bestStreak: streak.best,
      };
    })
    .filter((row) => row.scheduled > 0 || row.completed > 0 || row.currentStreak > 0)
    .sort((a, b) => b.adherenceRate - a.adherenceRate || b.completed - a.completed);

  const habitAdherenceRate =
    currentHabitSummary.scheduledOpportunities > 0
      ? Math.round((currentHabitSummary.completedCount / currentHabitSummary.scheduledOpportunities) * 100)
      : null;

  const eligibleRankedHabits = perHabitRows.filter((row) => row.scheduled > 0);
  const topHabit = eligibleRankedHabits[0] ?? null;
  const needsAttentionHabit =
    eligibleRankedHabits.length > 1
      ? [...eligibleRankedHabits].sort((a, b) => a.adherenceRate - b.adherenceRate || b.scheduled - a.scheduled)[0]
      : null;

  // ── 3. Tasks Pillar + Honest Deferral & Trash Signals ───────────────────
  const currentTaskSummary = summarizeTasksInRange(
    tasks,
    window.dayIds,
    todayId,
    focusSessions,
    dayBoundaryHour,
    windowStartMs,
    windowEndMs,
  );

  const inWinDate = (d?: string) => Boolean(d && d >= window.startDateId && d <= window.endDateId);
  const trashedInWindow = trashedTasks.filter((t) => {
    const delMs = taskTimestamp(t.deletedAt);
    const deletedInWinMs = delMs ? delMs >= windowStartMs && delMs < windowEndMs : false;
    return deletedInWinMs || (!t.isInbox && inWinDate(t.dateId));
  });
  const trashedTitlesSample = trashedInWindow.slice(0, 8).map((t) => t.title);

  let movedAwayInWindowCount = 0;
  let totalReschedulesInWindow = 0;
  const deferredMap = new Map<string, {
    taskId: string;
    title: string;
    rescheduleCount: number;
    originalDateId?: string;
    currentDateId?: string;
    status: string;
  }>();

  for (const task of [...tasks, ...trashedTasks]) {
    if (task.isInbox) continue;
    const historyInWin = (task.moveHistory ?? []).filter((m) => inWinDate(m.from) || inWinDate(m.to));
    const movedFromWin =
      historyInWin.some((m) => inWinDate(m.from) && task.dateId !== m.from) ||
      (Boolean(task.originalDateId) && inWinDate(task.originalDateId) && task.dateId !== task.originalDateId);
    const hasDeferredSignal =
      movedFromWin ||
      historyInWin.length > 0 ||
      (inWinDate(task.dateId) && (task.rescheduleCount ?? 0) > 0);
    if (!hasDeferredSignal) continue;
    if (movedFromWin) movedAwayInWindowCount += 1;
    const movesCount = historyInWin.length > 0 ? historyInWin.length : Math.max(1, task.rescheduleCount ?? 0);
    totalReschedulesInWindow += movesCount;
    const existing = deferredMap.get(task.id);
    const count = Math.max(existing?.rescheduleCount ?? 0, task.rescheduleCount ?? movesCount);
    deferredMap.set(task.id, {
      taskId: task.id,
      title: task.title,
      rescheduleCount: count,
      originalDateId: task.originalDateId,
      currentDateId: task.dateId,
      status: task.deletedAt ? 'trashed' : task.status,
    });
  }
  const chronicallyDeferredTasks = [...deferredMap.values()]
    .sort((a, b) => b.rescheduleCount - a.rescheduleCount)
    .slice(0, 10);

  const archivedHabitsCount = habits.filter((h) => Boolean(h.archivedAt)).length;
  const deletedHistoricalHabitsCount = Object.values(allHabitRecords).filter((r) => Boolean(r?.deletedAt)).length;

  // ── 4. Goals Pillar ─────────────────────────────────────────────────────
  const activeGoals = goals.filter((goal) => goal.status === 'active');
  const shortTermCount = activeGoals.filter((goal) => goal.term === 'short').length;
  const longTermCount = activeGoals.filter((goal) => goal.term === 'long').length;
  const onTrackCount = activeGoals.filter((goal) => goal.health === 'on-track').length;
  const atRiskCount = activeGoals.filter((goal) => goal.health === 'at-risk').length;
  const brokenGoalsCount = goals.filter((goal) => goal.status === 'broken').length;
  const archivedGoalsCount = goals.filter((goal) => goal.status === 'archived').length;
  const completedInWindowCount = goals.filter((goal) => {
    if (goal.status !== 'completed' || !goal.completedAt) return false;
    const completedDayId = toLocalDateId(new Date(goal.completedAt));
    return completedDayId >= window.startDateId && completedDayId <= window.endDateId;
  }).length;

  const recentCheckInNotes: AnalysisTelemetrySnapshot['goals']['recentCheckInNotes'] = [];
  let onTrackCheckIns = 0;
  for (const goal of goals) {
    for (const note of goal.checkInNotes ?? []) {
      if (note.date >= window.startDateId && note.date <= window.endDateId) {
        if (note.health === 'on-track') onTrackCheckIns += 1;
        recentCheckInNotes.push({
          goalId: goal.id,
          goalTitle: goal.title,
          date: note.date,
          health: note.health,
          note: note.note,
        });
      }
    }
  }
  recentCheckInNotes.sort((a, b) => b.date.localeCompare(a.date));

  // ── 4b. Day Start / End Discipline Pillar ───────────────────────────────
  const windowDayRecords = dayRecords.filter((r) => inWinDate(r.dateId));
  const startVariances = windowDayRecords
    .map((r) => r.startVarianceMinutes)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const endVariances = windowDayRecords
    .map((r) => r.endVarianceMinutes)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const dayDiscipline: AnalysisTelemetrySnapshot['dayDiscipline'] = {
    recordedDaysCount: windowDayRecords.length,
    startedCount: windowDayRecords.filter((r) => Boolean(r.startedAt)).length,
    closedCount: windowDayRecords.filter((r) => r.status === 'closed' || Boolean(r.endedAt)).length,
    startOnTimeCount: windowDayRecords.filter((r) => r.startStatus === 'on_time').length,
    startLateCount: windowDayRecords.filter((r) => r.startStatus === 'late').length,
    endOnTimeCount: windowDayRecords.filter((r) => r.endStatus === 'on_time').length,
    endLateCount: windowDayRecords.filter((r) => r.endStatus === 'late').length,
    avgStartVarianceMinutes:
      startVariances.length > 0
        ? Math.round(startVariances.reduce((s, v) => s + v, 0) / startVariances.length)
        : null,
    avgEndVarianceMinutes:
      endVariances.length > 0
        ? Math.round(endVariances.reduce((s, v) => s + v, 0) / endVariances.length)
        : null,
    reopenedCount: windowDayRecords.filter((r) => Boolean(r.reopenedAt)).length,
    unclosedForgottenCount: windowDayRecords.filter((r) => r.dateId < todayId && r.status === 'open').length,
  };

  // ── 5. Reflections & Reviews Pillar ─────────────────────────────────────
  const currentReflections = summarizeReflectionsInRange(reflections, dayRecords, window.dayIds, weeklyReviews);

  // ── 6. Baseline Comparison Window ───────────────────────────────────────
  const baselineFocusChill = summarizeFocusAndChillPeriod(
    window.baselineDayIds,
    dayBoundaryHour,
    focusSessions,
    chillSessions,
  );
  const baselineHabits = countHabitPerformanceInRange(nonDeletedHabits, habitHistory, window.baselineDayIds, weekStartsOn);
  const baselineHabitRate =
    baselineHabits.scheduledOpportunities > 0
      ? Math.round((baselineHabits.completedCount / baselineHabits.scheduledOpportunities) * 100)
      : null;

  const [baseStartMs] = getReviewDayBounds(window.baselineStartDateId, dayBoundaryHour);
  const [, baseEndMs] = getReviewDayBounds(window.baselineEndDateId, dayBoundaryHour);
  const baselineTasks = summarizeTasksInRange(
    tasks,
    window.baselineDayIds,
    todayId,
    focusSessions,
    dayBoundaryHour,
    baseStartMs,
    baseEndMs,
  );
  const baselineReflections = summarizeReflectionsInRange(reflections, dayRecords, window.baselineDayIds, weeklyReviews);

  // ── 7. Daily Series & Weekly Cohorts ────────────────────────────────────
  const dailySeries: DailyTelemetryPoint[] = window.dayIds.map((dateId) => {
    const parsed = parseLocalDateId(dateId);
    const shortLabel = parsed ? format(parsed, window.dayCount <= 10 ? 'EEE d' : 'MMM d') : dateId;
    const fullLabel = parsed ? format(parsed, 'EEE, MMM d, yyyy') : dateId;
    const f = dailyFocusMap.get(dateId) ?? { seconds: 0, count: 0, avgRating: null };
    const c = dailyChillMap.get(dateId) ?? 0;
    const h = currentHabitSummary.perDay.get(dateId) ?? { scheduled: 0, completed: 0 };
    const t = currentTaskSummary.perDay.get(dateId) ?? { planned: 0, completed: 0 };
    const dayRating = currentReflections.ratingPerDay.get(dateId) ?? null;
    const journalWords = currentReflections.wordsPerDay.get(dateId) ?? 0;
    const hasReflection = currentReflections.entryByDate.has(dateId);

    return {
      dateId,
      shortLabel,
      fullLabel,
      focusSeconds: f.seconds,
      focusMinutes: Math.round(f.seconds / 60),
      chillSeconds: c,
      chillMinutes: Math.round(c / 60),
      sessionsCount: f.count,
      avgSessionRating: f.avgRating,
      habitCompleted: h.completed,
      habitScheduled: h.scheduled,
      habitRate: h.scheduled > 0 ? Math.round((h.completed / h.scheduled) * 100) : null,
      tasksCompleted: t.completed,
      tasksPlanned: t.planned,
      dayRating,
      journalWords,
      hasReflection,
    };
  });

  // Group into aligned week buckets (`W-N` .. `Current` / date labels)
  const weekBucketsMap = new Map<string, DailyTelemetryPoint[]>();
  const weekStartOpt = { weekStartsOn: weekStartsOn === 'sunday' ? 0 : 1 } as const;
  for (const dayPoint of dailySeries) {
    const parsed = parseLocalDateId(dayPoint.dateId);
    const wkKey = parsed ? toLocalDateId(startOfWeek(parsed, weekStartOpt)) : dayPoint.dateId;
    const bucket = weekBucketsMap.get(wkKey) ?? [];
    bucket.push(dayPoint);
    weekBucketsMap.set(wkKey, bucket);
  }

  const weekEntries = Array.from(weekBucketsMap.entries()).sort(([a], [b]) => a.localeCompare(b));
  const weeklySeries: WeeklyTelemetryCohort[] = weekEntries.map(([, days], index) => {
    const startId = days[0].dateId;
    const endId = days[days.length - 1].dateId;
    const startD = parseLocalDateId(startId);
    const endD = parseLocalDateId(endId);
    const focusSec = days.reduce((sum, d) => sum + d.focusSeconds, 0);
    const chillSec = days.reduce((sum, d) => sum + d.chillSeconds, 0);
    const sessCount = days.reduce((sum, d) => sum + d.sessionsCount, 0);
    const ratedDays = days.filter((d) => d.dayRating !== null);
    const ratedSessDays = days.filter((d) => d.avgSessionRating !== null);
    const hComp = days.reduce((sum, d) => sum + d.habitCompleted, 0);
    const hSched = days.reduce((sum, d) => sum + d.habitScheduled, 0);
    const tComp = days.reduce((sum, d) => sum + d.tasksCompleted, 0);
    const tPlan = days.reduce((sum, d) => sum + d.tasksPlanned, 0);
    const reflCount = days.filter((d) => d.hasReflection).length;

    const isLatestWeek = index === weekEntries.length - 1 && window.endDateId === todayId;
    const weekLabel = startD
      ? isLatestWeek && window.preset === '7w'
        ? `This Wk (${format(startD, 'MMM d')})`
        : format(startD, 'MMM d')
      : startId;

    const rangeLabel = startD && endD
      ? `${format(startD, 'MMM d')} – ${format(endD, 'MMM d')}`
      : `${startId} – ${endId}`;

    // Also evaluate week-bucket actual session ratings across the week's sessions
    return {
      weekIndex: index + 1,
      weekLabel,
      rangeLabel,
      startDateId: startId,
      endDateId: endId,
      focusSeconds: focusSec,
      focusMinutes: Math.round(focusSec / 60),
      chillSeconds: chillSec,
      chillMinutes: Math.round(chillSec / 60),
      sessionsCount: sessCount,
      avgSessionRating:
        ratedSessDays.length > 0
          ? Number((ratedSessDays.reduce((s, d) => s + (d.avgSessionRating ?? 0), 0) / ratedSessDays.length).toFixed(1))
          : null,
      habitCompleted: hComp,
      habitScheduled: hSched,
      habitRate: hSched > 0 ? Math.round((hComp / hSched) * 100) : null,
      tasksCompleted: tComp,
      tasksPlanned: tPlan,
      taskRate: tPlan > 0 ? Math.round((tComp / tPlan) * 100) : null,
      reflectionsCount: reflCount,
      avgDayRating:
        ratedDays.length > 0
          ? Number((ratedDays.reduce((s, d) => s + (d.dayRating ?? 0), 0) / ratedDays.length).toFixed(1))
          : null,
    };
  });

  // ── 8. KPI Summary & Deltas ─────────────────────────────────────────────
  const totalTimeBoth = totalFocusSeconds + totalChill;
  const chillSharePercent = totalTimeBoth > 0 ? Math.round((totalChill / totalTimeBoth) * 100) : null;
  const avgSessionRating = ratedSessionsCount > 0 ? Number((sessionRatingSum / ratedSessionsCount).toFixed(1)) : null;
  const sessionCompletionRate = sessionsCount > 0 ? Math.round((completedSessionsCount / sessionsCount) * 100) : null;

  const focusSecondsDelta = totalFocusSeconds - baselineFocusChill.focusSeconds;
  const focusPercentChange =
    baselineFocusChill.focusSeconds > 0
      ? Math.round((focusSecondsDelta / baselineFocusChill.focusSeconds) * 100)
      : null;

  return {
    window,
    kpis: {
      focusSeconds: totalFocusSeconds,
      chillSeconds: totalChill,
      chillSharePercent,
      sessionsCount,
      completedSessionsCount,
      sessionCompletionRate,
      avgSessionRating,
      ratedSessionsCount,
      habitAdherenceRate,
      habitCompleted: currentHabitSummary.completedCount,
      habitScheduled: currentHabitSummary.scheduledOpportunities,
      taskCompletionRate: currentTaskSummary.completionRate,
      tasksCompleted: currentTaskSummary.finished,
      tasksPlanned: currentTaskSummary.planned,
      avgDayRating: currentReflections.avgDayRating,
      daysJournaled: currentReflections.daysJournaled,
    },
    baseline: {
      focusSeconds: baselineFocusChill.focusSeconds,
      chillSeconds: baselineFocusChill.chillSeconds,
      chillSharePercent: baselineFocusChill.chillSharePercent,
      avgSessionRating: baselineFocusChill.avgSessionRating,
      habitAdherenceRate: baselineHabitRate,
      taskCompletionRate: baselineTasks.completionRate,
      avgDayRating: baselineReflections.avgDayRating,
      samples: {
        focusSessions: baselineFocusChill.sessionsCount,
        ratedFocusSessions: baselineFocusChill.ratedSessionsCount,
        habitOpportunities: baselineHabits.scheduledOpportunities,
        plannedTasks: baselineTasks.planned,
        ratedDays: baselineReflections.ratedDaysCount,
      },
    },
    deltas: {
      focusSecondsDelta,
      focusPercentChange,
      chillSecondsDelta: totalChill - baselineFocusChill.chillSeconds,
      chillSharePercentDelta:
        chillSharePercent !== null && baselineFocusChill.chillSharePercent !== null
          ? chillSharePercent - baselineFocusChill.chillSharePercent
          : null,
      habitRateDelta:
        habitAdherenceRate !== null && baselineHabitRate !== null ? habitAdherenceRate - baselineHabitRate : null,
      taskRateDelta:
        currentTaskSummary.completionRate !== null && baselineTasks.completionRate !== null
          ? currentTaskSummary.completionRate - baselineTasks.completionRate
          : null,
      avgDayRatingDelta:
        currentReflections.avgDayRating !== null && baselineReflections.avgDayRating !== null
          ? Number((currentReflections.avgDayRating - baselineReflections.avgDayRating).toFixed(1))
          : null,
      avgSessionRatingDelta:
        avgSessionRating !== null && baselineFocusChill.avgSessionRating !== null
          ? Number((avgSessionRating - baselineFocusChill.avgSessionRating).toFixed(1))
          : null,
    },
    focus: {
      totalSeconds: totalFocusSeconds,
      sessionsCount,
      completedCount: completedSessionsCount,
      averageSessionSeconds: sessionsCount > 0 ? Math.round(totalFocusSeconds / sessionsCount) : 0,
      longestSessionSeconds: Math.round(longestSessionSeconds),
      modeBreakdown,
      categories: categoriesSorted,
      topTasks,
      hourlyMinutes,
      peakHour,
      peakWindowLabel,
      bestWeekdayLabel,
      distractionsTotal,
      distractions,
      ratingCounts,
      heatmap,
      maxHeatmapBlockMinutes,
    },
    chill: {
      totalSeconds: totalChill,
      sessionsCount: chillSessionsCount,
      timerSeconds: Math.round(chillTimerSeconds),
      untrackedSeconds: Math.round(chillUntrackedSeconds),
    },
    tasks: {
      planned: currentTaskSummary.planned,
      finished: currentTaskSummary.finished,
      dropped: currentTaskSummary.dropped,
      pending: currentTaskSummary.pending,
      overduePending: currentTaskSummary.overduePending,
      completionRate: currentTaskSummary.completionRate,
      trashedInWindowCount: trashedInWindow.length,
      trashedTitlesSample,
      movedAwayInWindowCount,
      totalReschedulesInWindow,
      chronicallyDeferredTasks,
      byPriority: currentTaskSummary.byPriority,
      estimation: currentTaskSummary.estimation,
    },
    habits: {
      activeCount: nonDeletedHabits.length,
      archivedCount: archivedHabitsCount,
      deletedHistoricalCount: deletedHistoricalHabitsCount,
      scheduledOpportunities: currentHabitSummary.scheduledOpportunities,
      completedCount: currentHabitSummary.completedCount,
      skippedCount: currentHabitSummary.skippedCount,
      adherenceRate: habitAdherenceRate,
      perHabit: perHabitRows,
      topHabit,
      needsAttentionHabit,
    },
    goals: {
      activeCount: activeGoals.length,
      shortTermCount,
      longTermCount,
      onTrackCount,
      atRiskCount,
      completedInWindowCount,
      brokenCount: brokenGoalsCount,
      archivedCount: archivedGoalsCount,
      checkInsInWindowCount: recentCheckInNotes.length,
      checkInWinRate:
        recentCheckInNotes.length > 0 ? Math.round((onTrackCheckIns / recentCheckInNotes.length) * 100) : null,
      recentCheckInNotes: recentCheckInNotes.slice(0, 8),
    },
    dayDiscipline,
    reflections: {
      entriesInWindow: currentReflections.entriesInWindow,
      daysJournaled: currentReflections.daysJournaled,
      cadenceRate: currentReflections.cadenceRate,
      totalWords: currentReflections.totalWords,
      ratedDaysCount: currentReflections.ratedDaysCount,
      avgDayRating: currentReflections.avgDayRating,
      weeklyReviewsInWindow: currentReflections.weeklyReviewsInWindow,
    },
    dailySeries,
    weeklySeries,
  };
}

// Keep unused addDays import explicit if needed for callers or remove cleanly
export { addDays, endOfWeek };
