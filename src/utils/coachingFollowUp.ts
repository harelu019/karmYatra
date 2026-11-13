import { addDays, endOfWeek, format, startOfWeek } from 'date-fns';
import type { Category } from '@/types/categories';
import type { ChillSession } from '@/types/chill';
import type { DayRecord } from '@/types/dayCycle';
import type { FocusSession } from '@/types/focus';
import type { Goal } from '@/types/goals';
import type { HabitDefinition, HabitHistory } from '@/types/habits';
import type { SavedAiCoachingResponse, SavedAnalysisReport } from '@/types/reports';
import type { SegmentTask } from '@/types/tasks';
import type { ReflectionEntry } from '@/hooks/useReflections';
import type { WeeklyReview } from '@/hooks/useWeeklyReview';
import { computeAnalysisTelemetry, resolveAnalysisWindow } from './analysisTelemetry';
import { parseLocalDateId, toLocalDateId } from './localDate';

export interface CoachingFollowUpOutcome {
  coachedWindowLabel: string;
  followUpLabel: string;
  followUpDays: number;
  hasFollowUpData: boolean;
  focusSecondsAfter: number;
  focusSecondsDelta: number;
  habitRateAfter: number | null;
  habitRateDelta: number | null;
  taskRateAfter: number | null;
  taskRateDelta: number | null;
  avgDayRatingAfter: number | null;
  avgDayRatingDelta: number | null;
}

export function computeCoachingFollowUpOutcome(input: {
  entry: SavedAiCoachingResponse;
  todayId: string;
  dayBoundaryHour: number;
  weekStartsOn: 'monday' | 'sunday';
  focusSessions: FocusSession[];
  chillSessions: ChillSession[];
  tasks: SegmentTask[];
  habits: HabitDefinition[];
  habitHistory: HabitHistory;
  goals: Goal[];
  reflections: ReflectionEntry[];
  weeklyReviews?: WeeklyReview[];
  dayRecords?: DayRecord[];
  categories: Category[];
}): CoachingFollowUpOutcome {
  const createdDate = new Date(input.entry.createdAt);
  const anchorId = isNaN(createdDate.getTime()) ? input.todayId : toLocalDateId(createdDate);
  const anchorDate = parseLocalDateId(anchorId) ?? parseLocalDateId(input.todayId) ?? new Date();
  const todayDate = parseLocalDateId(input.todayId) ?? new Date();

  const coachedStart = toLocalDateId(addDays(anchorDate, -6));
  const coachedEnd = toLocalDateId(anchorDate);
  const followUpStartDate = addDays(anchorDate, 1);

  const followUpMaxEndDate = addDays(anchorDate, 7);
  const cappedEnd = followUpMaxEndDate <= todayDate ? followUpMaxEndDate : todayDate;

  const coachedWindow = resolveAnalysisWindow({
    preset: 'custom',
    todayId: input.todayId,
    weekStartsOn: input.weekStartsOn,
    customStart: coachedStart,
    customEnd: coachedEnd,
  });

  const coachedTelemetry = computeAnalysisTelemetry({
    window: coachedWindow,
    todayId: input.todayId,
    dayBoundaryHour: input.dayBoundaryHour,
    weekStartsOn: input.weekStartsOn,
    focusSessions: input.focusSessions,
    chillSessions: input.chillSessions,
    tasks: input.tasks,
    habits: input.habits,
    habitHistory: input.habitHistory,
    goals: input.goals,
    reflections: input.reflections,
    weeklyReviews: input.weeklyReviews,
    dayRecords: input.dayRecords,
    categories: input.categories,
  });

  if (cappedEnd < followUpStartDate) {
    return {
      coachedWindowLabel: coachedWindow.label,
      followUpLabel: 'Starts tomorrow',
      followUpDays: 0,
      hasFollowUpData: false,
      focusSecondsAfter: 0,
      focusSecondsDelta: 0,
      habitRateAfter: null,
      habitRateDelta: null,
      taskRateAfter: null,
      taskRateDelta: null,
      avgDayRatingAfter: null,
      avgDayRatingDelta: null,
    };
  }

  const followUpWindow = resolveAnalysisWindow({
    preset: 'custom',
    todayId: input.todayId,
    weekStartsOn: input.weekStartsOn,
    customStart: toLocalDateId(followUpStartDate),
    customEnd: toLocalDateId(cappedEnd),
  });

  const followUpTelemetry = computeAnalysisTelemetry({
    window: followUpWindow,
    todayId: input.todayId,
    dayBoundaryHour: input.dayBoundaryHour,
    weekStartsOn: input.weekStartsOn,
    focusSessions: input.focusSessions,
    chillSessions: input.chillSessions,
    tasks: input.tasks,
    habits: input.habits,
    habitHistory: input.habitHistory,
    goals: input.goals,
    reflections: input.reflections,
    weeklyReviews: input.weeklyReviews,
    dayRecords: input.dayRecords,
    categories: input.categories,
  });

  const diffNullable = (after: number | null, before: number | null, precision = 0): number | null => {
    if (after === null || before === null) return null;
    const raw = after - before;
    return precision > 0 ? Number(raw.toFixed(precision)) : Math.round(raw);
  };

  return {
    coachedWindowLabel: coachedWindow.label,
    followUpLabel: followUpWindow.label,
    followUpDays: followUpWindow.dayCount,
    hasFollowUpData: true,
    focusSecondsAfter: followUpTelemetry.kpis.focusSeconds,
    focusSecondsDelta: followUpTelemetry.kpis.focusSeconds - coachedTelemetry.kpis.focusSeconds,
    habitRateAfter: followUpTelemetry.kpis.habitAdherenceRate,
    habitRateDelta: diffNullable(
      followUpTelemetry.kpis.habitAdherenceRate,
      coachedTelemetry.kpis.habitAdherenceRate,
    ),
    taskRateAfter: followUpTelemetry.kpis.taskCompletionRate,
    taskRateDelta: diffNullable(
      followUpTelemetry.kpis.taskCompletionRate,
      coachedTelemetry.kpis.taskCompletionRate,
    ),
    avgDayRatingAfter: followUpTelemetry.kpis.avgDayRating,
    avgDayRatingDelta: diffNullable(
      followUpTelemetry.kpis.avgDayRating,
      coachedTelemetry.kpis.avgDayRating,
      1,
    ),
  };
}

export function getCurrentWeekNudgeKey(todayId: string, weekStartsOn: 'monday' | 'sunday'): {
  isEndOfWeekDay: boolean;
  weekStartId: string;
  weekEndId: string;
  weekLabel: string;
} {
  const date = parseLocalDateId(todayId) ?? new Date();
  const weekStartsDay = weekStartsOn === 'sunday' ? 0 : 1;
  const start = startOfWeek(date, { weekStartsOn: weekStartsDay });
  const end = endOfWeek(date, { weekStartsOn: weekStartsDay });
  const weekStartId = toLocalDateId(start);
  const weekEndId = toLocalDateId(end);

  return {
    isEndOfWeekDay: toLocalDateId(date) === weekEndId,
    weekStartId,
    weekEndId,
    weekLabel: `${format(start, 'MMM d')} – ${format(end, 'MMM d')}`,
  };
}

export function shouldShowWeeklyReviewNudge(input: {
  todayId: string;
  weekStartsOn: 'monday' | 'sunday';
  reports: SavedAnalysisReport[];
  aiResponses: SavedAiCoachingResponse[];
  weeklyReviews: WeeklyReview[];
  dismissedWeekStartId?: string | null;
}): { show: boolean; weekStartId: string; weekLabel: string } {
  const { isEndOfWeekDay, weekStartId, weekEndId, weekLabel } = getCurrentWeekNudgeKey(
    input.todayId,
    input.weekStartsOn,
  );

  if (!isEndOfWeekDay) {
    return { show: false, weekStartId, weekLabel };
  }
  if (input.dismissedWeekStartId === weekStartId) {
    return { show: false, weekStartId, weekLabel };
  }

  const hasReportThisWeek = input.reports.some((r) => {
    const day = r.timestamp ? toLocalDateId(new Date(r.timestamp)) : '';
    return day >= weekStartId && day <= weekEndId;
  });
  const hasAiThisWeek = input.aiResponses.some((a) => {
    const day = a.createdAt ? toLocalDateId(new Date(a.createdAt)) : '';
    return day >= weekStartId && day <= weekEndId;
  });
  const hasReviewThisWeek = input.weeklyReviews.some(
    (w) => w.weekStartDate === weekStartId || (w.weekEndDate >= weekStartId && w.weekStartDate <= weekEndId),
  );

  return {
    show: !hasReportThisWeek && !hasAiThisWeek && !hasReviewThisWeek,
    weekStartId,
    weekLabel,
  };
}
