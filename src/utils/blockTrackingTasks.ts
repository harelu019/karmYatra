import type { TimeSegment } from '@/types/habits';
import type { SegmentTask } from '@/types/tasks';
import { blockMinutes, blockSlot } from './dailyBlockTime';

const DAY_MINUTES = 1440;
export const SCHEDULE_TASK_FALLBACK_MINUTES = 30;

export interface BlockTrackingTask {
  task: SegmentTask;
  reason: 'linked' | 'overlap';
  overlapMinutes: number;
}

export function blockTrackingTasks(
  segment: TimeSegment,
  dateId: string,
  nextDateId: string,
  tasks: readonly SegmentTask[],
): BlockTrackingTask[] {
  const slot = blockSlot(segment, dateId);
  const blockValid = Number.isFinite(slot.start) && Number.isFinite(slot.end) && slot.end > slot.start;
  const blockDuration = blockValid ? slot.end - slot.start : 0;
  const spansNextDay = blockValid && slot.end > DAY_MINUTES;
  const byId = new Map<string, BlockTrackingTask>();

  for (const task of tasks) {
    if (!task || task.deletedAt || task.isInbox) continue;
    const isLinked = task.segmentId === segment.id && task.dateId === dateId;

    let overlapMinutes = 0;
    if (blockValid && task.scheduledTime && (task.dateId === dateId || (spansNextDay && task.dateId === nextDateId))) {
      const baseStart = blockMinutes(task.scheduledTime);
      if (Number.isFinite(baseStart)) {
        const start = baseStart + (task.dateId === nextDateId ? DAY_MINUTES : 0);
        const duration = Math.max(1, task.estimatedMinutes ?? SCHEDULE_TASK_FALLBACK_MINUTES);
        const end = start + duration;
        overlapMinutes = Math.max(0, Math.min(slot.end, end) - Math.max(slot.start, start));
      }
    }

    if (!isLinked && overlapMinutes <= 0) continue;
    const existing = byId.get(task.id);
    if (existing && existing.reason === 'linked') continue;

    byId.set(task.id, {
      task,
      reason: isLinked ? 'linked' : 'overlap',
      overlapMinutes: isLinked ? Math.min(task.estimatedMinutes ?? blockDuration, blockDuration) : overlapMinutes,
    });
  }

  return Array.from(byId.values()).sort((a, b) => {
    if (a.reason !== b.reason) return a.reason === 'linked' ? -1 : 1;
    const aDone = a.task.status === 'finished' ? 1 : 0;
    const bDone = b.task.status === 'finished' ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    return (a.task.scheduledTime ?? '99:99').localeCompare(b.task.scheduledTime ?? '99:99');
  });
}
