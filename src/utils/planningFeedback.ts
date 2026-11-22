import type { FocusSession } from '../types/focus';
import type { SegmentTask } from '../types/tasks';
import type { LuminaSettings } from '../types/settings';
import { focusSecondsWithin, getReviewDayBounds } from './dayReviewSummary';

type PlanningSettings = Pick<LuminaSettings, 'dailyFocusGoalMinutes' | 'dayBoundaryHour' | 'sleepBlockEnabled' | 'sleepBlockStart' | 'sleepBlockEnd'>;
const recordedMinutes = new WeakMap<FocusSession[], Map<string, number>>();
export function getRecordedMinutesByTask(sessions: FocusSession[]): Map<string, number> {
  const cached = recordedMinutes.get(sessions);
  if (cached) return cached;
  const result = new Map<string, number>();
  for (const session of new Map(sessions.map((item) => [item.id, item])).values()) {
    if (session.phase === 'focus' && session.taskId && Number.isFinite(session.durationSeconds) && session.durationSeconds > 0) {
      result.set(session.taskId, (result.get(session.taskId) ?? 0) + session.durationSeconds / 60);
    }
  }
  recordedMinutes.set(sessions, result);
  return result;
}
const minuteOfDay = (value: string): number | null => {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [h, m] = value.split(':').map(Number); return h * 60 + m;
};

export function availablePlanningMinutes(dateId: string, settings: PlanningSettings, now: number): number {
  const [start, end] = getReviewDayBounds(dateId, settings.dayBoundaryHour);
  const from = Math.max(start, now);
  if (from >= end) return 0;
  let available = end - from;
  const sleepStart = minuteOfDay(settings.sleepBlockStart), sleepEnd = minuteOfDay(settings.sleepBlockEnd);
  if (settings.sleepBlockEnabled && sleepStart !== null && sleepEnd !== null && sleepStart !== sleepEnd) {
    const first = new Date(start); first.setHours(0, 0, 0, 0); first.setDate(first.getDate() - 1);
    // Local calendar arithmetic keeps overnight sleep correct across DST.
    for (let offset = 0; offset < 4; offset++) {
      const date = new Date(first); date.setDate(first.getDate() + offset);
      const a = new Date(date); a.setHours(Math.floor(sleepStart / 60), sleepStart % 60, 0, 0);
      const b = new Date(date); b.setHours(Math.floor(sleepEnd / 60), sleepEnd % 60, 0, 0);
      if (sleepEnd < sleepStart) b.setDate(b.getDate() + 1);
      available -= Math.max(0, Math.min(end, b.getTime()) - Math.max(from, a.getTime()));
    }
  }
  return Math.max(0, available / 60000);
}

export function getPlanningFeedback(tasks: SegmentTask[], sessions: FocusSession[], dateId: string, settings: PlanningSettings, now: number) {
  const [start, end] = getReviewDayBounds(dateId, settings.dayBoundaryHour);
  const actualByTask = getRecordedMinutesByTask(sessions);
  let focusedMinutes = 0;
  for (const session of new Map(sessions.map((item) => [item.id, item])).values()) {
    if (session.phase !== 'focus' || !Number.isFinite(session.durationSeconds) || session.durationSeconds <= 0) continue;
    focusedMinutes += focusSecondsWithin(session, start, end) / 60;
  }
  const visible = tasks.filter((task) => !task.deletedAt && task.status !== 'dropped');
  const pending = visible.filter((task) => task.status === 'pending');
  const remainingMinutes = pending.reduce((sum, task) => sum + Math.max(0,
    (task.estimatedMinutes ?? 0) - (actualByTask.get(task.id) ?? 0)), 0);
  const capacityMinutes = Math.min(Math.max(0, settings.dailyFocusGoalMinutes - focusedMinutes), availablePlanningMinutes(dateId, settings, now));
  const comparisons = visible.filter((task) => task.status === 'finished' && (task.estimatedMinutes ?? 0) > 0 && (actualByTask.get(task.id) ?? 0) > 0);
  const estimatedMinutes = comparisons.reduce((sum, task) => sum + task.estimatedMinutes!, 0);
  const actualMinutes = comparisons.reduce((sum, task) => sum + actualByTask.get(task.id)!, 0);
  return {
    remainingMinutes, capacityMinutes, focusedMinutes,
    overbookedMinutes: Math.max(0, remainingMinutes - capacityMinutes),
    unestimatedCount: pending.filter((task) => !(task.estimatedMinutes && task.estimatedMinutes > 0)).length,
    comparisons: comparisons.length, estimatedMinutes, actualMinutes,
    actualByTask,
  };
}

export interface HistoricalPlanningInsights {
  calibratedCount: number;
  overrunPercent: number | null;
  projectedMultiplier: number;
  remainingMinutes: number;
  adjustedRemainingMinutes: number;
  peakWindowLabel: string | null;
  peakEndHour: number | null;
  overdueCount: number;
  overdueMinutes: number;
  lateEveningCaution: boolean;
}

export function computeHistoricalPlanningInsights(options: {
  allTasks: SegmentTask[];
  dayTasks: SegmentTask[];
  sessions: FocusSession[];
  todayId: string;
  settings: PlanningSettings;
  now: number;
  lookbackDays?: number;
}): HistoricalPlanningInsights {
  const { allTasks, dayTasks, sessions, todayId, settings, now, lookbackDays = 30 } = options;
  const actualByTask = getRecordedMinutesByTask(sessions);

  const [todayStart] = getReviewDayBounds(todayId, settings.dayBoundaryHour);
  const lookbackStart = todayStart - lookbackDays * 86_400_000;

  let estSum = 0;
  let actualSum = 0;
  let calibratedCount = 0;
  let overdueCount = 0;
  let overdueMinutes = 0;

  for (const task of allTasks) {
    if (task.deletedAt || task.status === 'dropped') continue;
    if (task.status === 'pending' && task.dateId && task.dateId < todayId) {
      overdueCount += 1;
      overdueMinutes += task.estimatedMinutes && task.estimatedMinutes > 0 ? task.estimatedMinutes : 25;
    }

    if (task.status !== 'finished' || !(task.estimatedMinutes && task.estimatedMinutes > 0)) continue;
    const actualMins = Math.max(task.actualMinutes ?? 0, actualByTask.get(task.id) ?? 0);
    if (actualMins <= 0) continue;

    // Filter roughly to lookback window if dateId exists
    if (task.dateId) {
      const [taskDayStart] = getReviewDayBounds(task.dateId, settings.dayBoundaryHour);
      if (taskDayStart < lookbackStart) continue;
    }

    estSum += task.estimatedMinutes;
    actualSum += actualMins;
    calibratedCount += 1;
  }

  const rawRatio = estSum > 0 ? actualSum / estSum : 1;
  const overrunPercent = calibratedCount >= 2 && estSum > 0 ? Math.round((rawRatio - 1) * 100) : null;
  const projectedMultiplier =
    calibratedCount >= 3 && rawRatio > 1.15 ? Math.min(2.5, Number(rawRatio.toFixed(2))) : 1;

  // Remaining pending estimate on dayTasks
  const pendingToday = dayTasks.filter((t) => !t.deletedAt && t.status === 'pending');
  const rawRemaining = pendingToday.reduce(
    (sum, task) => sum + Math.max(0, (task.estimatedMinutes && task.estimatedMinutes > 0 ? task.estimatedMinutes : 25)
      - Math.max(task.actualMinutes ?? 0, actualByTask.get(task.id) ?? 0)),
    0,
  );
  const adjustedRemainingMinutes = Math.round(rawRemaining * projectedMultiplier);

  // Determine peak 4-hour focus window over lookbackDays
  const blockSeconds = new Array<number>(6).fill(0);
  const [, todayEnd] = getReviewDayBounds(todayId, settings.dayBoundaryHour);
  for (const session of sessions) {
    if (session.phase !== 'focus' || session.durationSeconds <= 0) continue;
    const ms = Date.parse(session.startedAt);
    if (!Number.isFinite(ms) || ms < lookbackStart || ms > todayEnd) continue;
    const hour = new Date(ms).getHours();
    blockSeconds[Math.floor(hour / 4)] += session.durationSeconds;
  }

  let bestBlock = -1;
  let bestSec = 0;
  for (let b = 0; b < 6; b++) {
    if (blockSeconds[b] > bestSec) {
      bestSec = blockSeconds[b];
      bestBlock = b;
    }
  }
  const peakWindowLabel =
    bestBlock >= 0 && bestSec >= 1800
      ? `${String(bestBlock * 4).padStart(2, '0')}:00–${String((bestBlock + 1) * 4).padStart(2, '0')}:00`
      : null;
  const peakEndHour = bestBlock >= 0 && bestSec >= 1800 ? (bestBlock + 1) * 4 : null;

  const availBeforeSleep = availablePlanningMinutes(todayId, settings, now);
  const nowHour = new Date(now).getHours();
  const isLateAfterPeak = peakEndHour !== null && nowHour >= Math.max(19, peakEndHour);
  const lateEveningCaution =
    rawRemaining > 0 &&
    ((availBeforeSleep > 0 && availBeforeSleep <= 150 && adjustedRemainingMinutes > availBeforeSleep) ||
      (isLateAfterPeak && adjustedRemainingMinutes > 60));

  return {
    calibratedCount,
    overrunPercent,
    projectedMultiplier,
    remainingMinutes: Math.round(rawRemaining),
    adjustedRemainingMinutes,
    peakWindowLabel,
    peakEndHour,
    overdueCount,
    overdueMinutes,
    lateEveningCaution,
  };
}

