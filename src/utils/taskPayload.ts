// Pure task-document payload builder shared by creation, duplication, promotion, and migration.

import type { NewSegmentTask, SegmentTask } from '@/types/tasks';
import { normalizeTaskTitle } from './taskTitle';

export interface BuildTaskPayloadOptions {
  todayId: string;
  autoCapitalizeTasks: boolean;
  existingTasks?: readonly SegmentTask[];
  fallbackOrder?: number;
}

/**
 * Builds a Firestore/IndexedDB-ready task document with strict invariants:
 * - Standing unscheduled (Inbox) root tasks keep `recurrence` but clear block/scheduledTime.
 * - Linked 1-level subtasks drop independent `recurrence`, `categoryId`, `priority`, and `estimateMode`.
 * - Undefined fields are omitted so Firestore writes never fail validation.
 */
export function buildTaskDataPayload(
  task: NewSegmentTask,
  options: BuildTaskPayloadOptions,
): Record<string, unknown> {
  const isSubtask = Boolean(task.parentTaskId);
  const isInbox = Boolean(task.isInbox || task.dateId === 'inbox');
  const dateId = isInbox ? 'inbox' : (task.dateId || options.todayId);

  let order: number;
  if (typeof task.order === 'number' && Number.isFinite(task.order)) {
    order = task.order;
  } else if (typeof options.fallbackOrder === 'number' && Number.isFinite(options.fallbackOrder)) {
    order = options.fallbackOrder;
  } else if (isSubtask) {
    order = 0;
  } else {
    const siblings = (options.existingTasks ?? []).filter(
      (item) => !item.deletedAt && !item.parentTaskId && (isInbox ? Boolean(item.isInbox || item.dateId === 'inbox') : item.dateId === dateId),
    );
    const minOrder = siblings.reduce<number | undefined>((lowest, item) => {
      if (typeof item.order !== 'number' || !Number.isFinite(item.order)) return lowest;
      return lowest === undefined ? item.order : Math.min(lowest, item.order);
    }, undefined);
    order = minOrder === undefined ? 0 : minOrder - 1;
  }

  const raw: Record<string, unknown> = {
    ...task,
    title: normalizeTaskTitle(task.title, options.autoCapitalizeTasks),
    dateId,
    isInbox,
    segmentId: isInbox ? '' : (task.segmentId || ''),
    segmentName: isInbox ? '' : (task.segmentName || ''),
    status: 'pending',
    order,
    createdAt: new Date().toISOString(),
  };

  if (isInbox) {
    delete raw.scheduledTime;
  }

  if (isSubtask) {
    delete raw.recurrence;
    delete raw.recurrenceRules;
    if (!raw.isTemplateSubtask) {
      delete raw.recurrenceSeriesId;
      delete raw.effectiveFromDate;
      delete raw.endedFromDate;
      delete raw.templateOrder;
    }
    delete raw.recurrenceDateId;
    delete raw.recurrenceException;
    delete raw.recurrenceFieldChanges;
    delete raw.recurrenceFieldOverrides;
    delete raw.categoryId;
    delete raw.priority;
    delete raw.estimateMode;
  }

  const payload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value !== undefined) payload[key] = value;
  }
  return payload;
}
