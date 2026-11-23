import type { TimeSegment } from '../types/habits';
import type { SegmentTask } from '../types/tasks';
import { blockMinutes, blockSlot } from './dailyBlockTime';

export const SCHEDULE_TASK_FALLBACK_MINUTES = 45;

export function compareBlockTaskTime(a: SegmentTask, b: SegmentTask): number {
  const minute = (task: SegmentTask) => {
    const value = blockMinutes(task.scheduledTime ?? '');
    return value >= 0 && value < 1440 ? value : 1440;
  };
  const am = minute(a), bm = minute(b);
  if (am === 1440 || bm === 1440) return am - bm;
  return a.dateId.localeCompare(b.dateId) || am - bm;
}

export interface BlockTrackingTask {
  task: SegmentTask;
  reason: 'linked' | 'overlap';
  /** Number of displayed schedule minutes inside the block, for overlap-only tasks. */
  overlapMinutes?: number;
}

/** Match actual time intersections, retaining explicitly linked tasks even without a start time. */
export function blockTrackingTasks(
  segment: TimeSegment, dateId: string, nextDateId: string, tasks: readonly SegmentTask[],
): BlockTrackingTask[] {
  const slot = blockSlot(segment, dateId);
  const result = new Map<string, BlockTrackingTask>();
  for (const task of tasks) {
    if (task.isInbox || task.deletedAt || result.has(task.id)) continue;
    if (task.dateId === dateId && task.segmentId === segment.id) {
      result.set(task.id, { task, reason: 'linked' });
      continue;
    }
    const offset = task.dateId === dateId ? 0 : task.dateId === nextDateId ? 1440 : null;
    if (offset === null || !task.scheduledTime) continue;
    const start = blockMinutes(task.scheduledTime);
    if (!Number.isFinite(start) || start >= 1440) continue;
    const duration = task.estimatedMinutes;
    const length = Number.isFinite(duration) ? Math.max(1, duration!) : SCHEDULE_TASK_FALLBACK_MINUTES;
    const end = Math.min(1440, start + length);
    const overlapMinutes = Math.min(end + offset, slot.end) - Math.max(start + offset, slot.start);
    if (overlapMinutes > 0) result.set(task.id, { task, reason: 'overlap', overlapMinutes });
  }
  return [...result.values()].sort((a, b) =>
    compareBlockTaskTime(a.task, b.task));
}
