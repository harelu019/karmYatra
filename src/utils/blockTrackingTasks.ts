import type { TimeSegment } from '@/types/habits';
import type { SegmentTask } from '@/types/tasks';
import { blockMinutes, blockSlot } from './dailyBlockTime';
import { buildActiveChildrenMap, computeEffectiveEstimateMinutes } from './taskHierarchy';

const DAY_MINUTES = 1440;
export const SCHEDULE_TASK_FALLBACK_MINUTES = 30;

export interface BlockTrackingTask {
  task: SegmentTask;
  reason: 'linked' | 'overlap';
  overlapMinutes?: number;
}

export function compareBlockTaskTime(
  a: Pick<SegmentTask, 'scheduledTime'>,
  b: Pick<SegmentTask, 'scheduledTime'>,
): number {
  const aTime = a.scheduledTime ?? '99:99';
  const bTime = b.scheduledTime ?? '99:99';
  return aTime.localeCompare(bTime);
}

export function blockTrackingTasks(
  segment: TimeSegment,
  dateId: string,
  nextDateId: string,
  tasks: readonly SegmentTask[],
): BlockTrackingTask[] {
  const slot = blockSlot(segment, dateId);
  const blockValid = Number.isFinite(slot.start) && Number.isFinite(slot.end) && slot.end > slot.start;
  const spansNextDay = blockValid && slot.end > DAY_MINUTES;
  const byId = new Map<string, { item: BlockTrackingTask; sortMinutes: number }>();
  const childrenByParentId = buildActiveChildrenMap(tasks);

  for (const task of tasks) {
    if (!task || task.deletedAt || task.isInbox) continue;
    const isLinked = task.segmentId === segment.id && task.dateId === dateId;

    let overlapMinutes = 0;
    let sortMinutes = Number.POSITIVE_INFINITY;
    if (task.scheduledTime && (task.dateId === dateId || (spansNextDay && task.dateId === nextDateId))) {
      const baseStart = blockMinutes(task.scheduledTime);
      if (Number.isFinite(baseStart)) {
        const start = baseStart + (task.dateId === nextDateId ? DAY_MINUTES : 0);
        sortMinutes = start;
        if (blockValid) {
          const effMinutes = computeEffectiveEstimateMinutes(task, childrenByParentId.get(task.id) ?? []).effectiveEstimatedMinutes;
          const duration = Math.max(1, effMinutes > 0 ? effMinutes : SCHEDULE_TASK_FALLBACK_MINUTES);
          const end = start + duration;
          overlapMinutes = Math.max(0, Math.min(slot.end, end) - Math.max(slot.start, start));
        }
      }
    }

    if (!isLinked && overlapMinutes <= 0) continue;
    const existing = byId.get(task.id);
    if (existing && existing.item.reason === 'linked') continue;

    byId.set(task.id, {
      item: {
        task,
        reason: isLinked ? 'linked' : 'overlap',
        overlapMinutes: isLinked ? undefined : overlapMinutes,
      },
      sortMinutes,
    });
  }

  // Surface unlinked same-day subtasks alongside their linked parent task so subtasks
  // stay grouped inside block tracking even when created after linking the parent.
  const linkedParentIds = new Set(
    Array.from(byId.values())
      .filter(({ item }) => item.reason === 'linked')
      .map(({ item }) => item.task.id),
  );
  if (linkedParentIds.size > 0) {
    for (const task of tasks) {
      if (!task || task.deletedAt || task.isInbox || task.status === 'dropped') continue;
      if (byId.has(task.id)) continue;
      if (!task.parentTaskId || !linkedParentIds.has(task.parentTaskId)) continue;
      if (task.segmentId && task.segmentId !== segment.id) continue;
      if (task.dateId !== dateId) continue;
      const baseStart = task.scheduledTime ? blockMinutes(task.scheduledTime) : Number.POSITIVE_INFINITY;
      byId.set(task.id, {
        item: { task, reason: 'linked' },
        sortMinutes: Number.isFinite(baseStart) ? baseStart : Number.POSITIVE_INFINITY,
      });
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => {
      const aDone = a.item.task.status === 'finished' ? 1 : 0;
      const bDone = b.item.task.status === 'finished' ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      if (a.sortMinutes !== b.sortMinutes) return a.sortMinutes - b.sortMinutes;
      return compareBlockTaskTime(a.item.task, b.item.task);
    })
    .map(entry => entry.item);
}
