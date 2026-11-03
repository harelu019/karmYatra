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
  if (settings.sleepBlockEnabled && sleepStart !== null && sleepEnd !== null) {
    const first = new Date(start); first.setHours(0, 0, 0, 0); first.setDate(first.getDate() - 1);
    // Local calendar arithmetic keeps overnight sleep correct across DST.
    for (let offset = 0; offset < 4; offset++) {
      const date = new Date(first); date.setDate(first.getDate() + offset);
      const a = new Date(date); a.setHours(Math.floor(sleepStart / 60), sleepStart % 60, 0, 0);
      const b = new Date(date); b.setHours(Math.floor(sleepEnd / 60), sleepEnd % 60, 0, 0);
      if (sleepEnd <= sleepStart) b.setDate(b.getDate() + 1);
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
