import type { SegmentTemplate, TimeSegment } from '../types/habits';
import type { SegmentTask, TaskRecurrence, TaskStatus } from '../types/tasks';
import { parseLocalDateId } from './localDate';
import { getOccurrenceDate, isActivelyRepeatingTask, isPartOfRecurrenceSeries } from './taskRecurrence';
import { normalizeTaskTitle } from './taskTitle';
import { compareTaskManualOrder } from './taskLists';

export type TaskPatch = Partial<Omit<SegmentTask, 'id'>>;

export type TaskEdits = {
  [K in 'title' | 'subtasks' | 'tags' | 'isInbox' | 'actualMinutes' | 'order' | 'dateId' |
    'segmentId' | 'segmentName' | 'reminderEnabled' | 'reminderMinutesBefore' | 'alertPolicy' | 'estimateMode']?: SegmentTask[K];
} & {
  [K in 'estimatedMinutes' | 'notes' | 'categoryId' | 'priority' | 'dueDate' | 'goalId' |
    'parentTaskId' | 'recurrence' | 'matrixQuadrant' | 'attributedDayId' | 'scheduledTime']?: SegmentTask[K] | null;
};

export type BulkTaskEdits = Pick<TaskEdits, 'categoryId' | 'priority' | 'goalId' | 'dateId' |
  'scheduledTime' | 'estimatedMinutes' | 'dueDate' | 'reminderEnabled' | 'reminderMinutesBefore' | 'recurrence'>;

export const TASK_WRITE_LIMIT = 450;

export function assertTaskWriteLimit(count: number) {
  if (count > TASK_WRITE_LIMIT) {
    throw new Error('Select fewer tasks. Each action can save up to 450 changes, including new repeat occurrences.');
  }
}

export function assertTaskDate(dateId: string, label = 'planned date') {
  if (!parseLocalDateId(dateId)) throw new Error(`Choose a valid ${label}.`);
}

export function normalizeRecurrenceRule(rule: TaskRecurrence | null): TaskRecurrence | null {
  if (!rule) return null;
  if (rule.endsOnDate) assertTaskDate(rule.endsOnDate, 'repeat end date');
  if (rule.type === 'specific_days' && (!rule.daysOfWeek?.length ||
    rule.daysOfWeek.some((day) => !Number.isInteger(day) || day < 0 || day > 6))) {
    throw new Error('Choose at least one weekday for this repeat.');
  }
  if (rule.type === 'interval' && (!Number.isInteger(rule.intervalDays) || rule.intervalDays! < 1)) {
    throw new Error('Enter a whole number of days for this repeat.');
  }
  if (rule.endsAfterOccurrences != null &&
    (!Number.isInteger(rule.endsAfterOccurrences) || rule.endsAfterOccurrences < 1)) {
    throw new Error('Enter a whole number of occurrences for this repeat.');
  }
  const { parentSeriesId: _parentSeriesId, ...fields } = rule;
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as unknown as TaskRecurrence;
}

export function taskEditFields(edits: TaskEdits, autoCapitalize: boolean): TaskPatch {
  const patch = Object.fromEntries(Object.entries(edits)
    .filter(([, value]) => value !== undefined)
    .map(([field, value]) => [field, value ?? undefined])) as TaskPatch;

  if (edits.title !== undefined) {
    const title = normalizeTaskTitle(edits.title, autoCapitalize);
    if (!title) throw new Error('Enter a task title.');
    patch.title = title;
  }
  if (edits.notes !== undefined) patch.notes = edits.notes?.trim() || undefined;
  if (edits.dueDate != null) assertTaskDate(edits.dueDate, 'due date');
  if (edits.attributedDayId != null) assertTaskDate(edits.attributedDayId, 'attributed date');
  if (edits.scheduledTime !== undefined) {
    if (edits.scheduledTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(edits.scheduledTime)) {
      throw new Error('Choose a valid start time.');
    }
    patch.scheduledTime = edits.scheduledTime || undefined;
  }
  if (edits.segmentId !== undefined) patch.segmentName = edits.segmentName || '';
  if (edits.recurrence) {
    const rule = normalizeRecurrenceRule(edits.recurrence)!;
    patch.recurrence = edits.recurrence.parentSeriesId
      ? { ...rule, parentSeriesId: edits.recurrence.parentSeriesId }
      : rule;
  }
  return patch;
}

export function taskMoveFields(
  task: SegmentTask,
  dateId: string,
  segments: Pick<TimeSegment, 'id' | 'name'>[],
  templates: Pick<SegmentTemplate, 'id' | 'name'>[],
  explicitSegment: boolean,
  targetDayArrived: boolean,
  nowIso: string = new Date().toISOString(),
  reason: 'manual' | 'day_closure' | 'bulk' = 'manual',
): TaskPatch {
  const activeRepeat = isActivelyRepeatingTask(task);
  const seriesMember = isPartOfRecurrenceSeries(task);
  const wasUnscheduled = Boolean(task.isInbox || !task.dateId || task.dateId === 'inbox');
  if (dateId === 'inbox') {
    if (wasUnscheduled && task.dateId === 'inbox' && task.isInbox) {
      return explicitSegment || task.linkedTemplateId
        ? { linkedTemplateId: undefined, linkedTemplateName: undefined, resolved: undefined }
        : {};
    }
    const isSeriesChild = Boolean(task.recurrenceSeriesId && task.recurrenceSeriesId !== task.id);
    if (isSeriesChild && activeRepeat) {
      throw new Error('Move the series from Recurring tasks, or turn off repeat before moving a single occurrence to Plan later.');
    }
    return {
      dateId: 'inbox',
      isInbox: true,
      segmentId: '',
      segmentName: '',
      scheduledTime: undefined,
      linkedTemplateId: undefined,
      linkedTemplateName: undefined,
      resolved: undefined,
      // Moving a series root back to Inbox keeps its repeat rule as a standing unscheduled item.
      ...(seriesMember && !isSeriesChild ? { recurrenceDateId: undefined, recurrenceException: undefined } : {}),
    };
  }
  if (task.dateId === dateId && !wasUnscheduled) return {
    ...(task.isInbox ? { isInbox: false } : {}),
    ...(explicitSegment ? { linkedTemplateId: undefined, linkedTemplateName: undefined, resolved: undefined } : {}),
  };
  const fromDate = wasUnscheduled ? dateId : (task.dateId || (seriesMember ? getOccurrenceDate(task) : dateId));
  const originalDateId = wasUnscheduled
    ? dateId
    : (task.originalDateId || (seriesMember ? getOccurrenceDate(task) : fromDate));
  const moveHistory = wasUnscheduled
    ? task.moveHistory
    : [...(task.moveHistory ?? []), { from: fromDate, to: dateId, at: nowIso, reason }].slice(-15);

  const patch: TaskPatch = {
    dateId,
    isInbox: false,
    segmentId: '',
    segmentName: '',
    originalDateId,
    ...(wasUnscheduled
      ? (task.rescheduleCount !== undefined ? { rescheduleCount: task.rescheduleCount } : {})
      : { rescheduleCount: (task.rescheduleCount ?? 0) + 1 }),
    ...(moveHistory ? { moveHistory } : {}),
  };
  if (seriesMember) {
    if (wasUnscheduled) {
      // Promoting a standing Inbox repeat item anchors the series cleanly to its chosen start date.
      const seriesId = task.recurrenceSeriesId ?? task.id;
      patch.recurrenceDateId = dateId;
      patch.recurrenceSeriesId = seriesId;
      patch.recurrenceException = undefined;
      if (task.recurrence) {
        patch.recurrence = { ...task.recurrence, parentSeriesId: seriesId };
      }
      if (task.recurrenceRules?.length) {
        patch.recurrenceRules = [{ fromDate: dateId, rule: task.recurrence ?? task.recurrenceRules[0].rule }];
      }
    } else {
      // The original slot stays occupied and its rule still starts on its original date.
      patch.recurrenceDateId = getOccurrenceDate(task);
      patch.recurrenceException = true;
      if (task.recurrenceCarry) patch.recurrenceCarry = undefined;
    }
  }
  const template = explicitSegment ? undefined : templates.find((item) => item.id === task.linkedTemplateId);
  patch.linkedTemplateId = template?.id;
  patch.linkedTemplateName = template?.name;
  patch.resolved = undefined;
  if (template) {
    const name = template.name.trim().toLowerCase();
    const target = segments.find((segment) => segment.name.trim().toLowerCase() === name);
    if (target) {
      patch.segmentId = target.id;
      patch.segmentName = target.name;
      patch.resolved = true;
    } else {
      patch.resolved = targetDayArrived;
    }
  }
  return patch;
}

export function taskStatusFields(task: SegmentTask, status: TaskStatus, now: string): TaskPatch {
  if (task.status === status) return {};
  if (status !== 'finished') return { status, completedAt: null };
  return {
    status,
    completedAt: now,
    completionDates: [...new Set([...(task.completionDates ?? []), now])],
    ...(task.subtasks ? { subtasks: task.subtasks.map((item) => ({ ...item, completed: true })) } : {}),
  };
}

export function reconcileTaskOrder(
  tasks: SegmentTask[],
  requestedIds: readonly string[],
): Map<string, TaskPatch> {
  const ordered = [...tasks].sort(compareTaskManualOrder);
  const byId = new Map(ordered.map((task) => [task.id, task]));
  const requested = [...new Set(requestedIds)].flatMap((id) => {
    const task = byId.get(id);
    return task ? [task] : [];
  });
  const visibleIds = new Set(requested.map((task) => task.id));
  let next = 0;
  const reordered = ordered.map((task) => visibleIds.has(task.id) ? requested[next++] : task);
  const patches = new Map<string, TaskPatch>();
  if (reordered.every((task, index) => task.id === ordered[index].id)) return patches;

  // Keep existing order slots when they are unique. Legacy rows without a usable
  // order get consecutive slots so that filtered and newly arrived rows stay put.
  const uniqueOrder = ordered.every((task, index) =>
    Number.isFinite(task.order) && (index === 0 || task.order! > ordered[index - 1].order!));
  reordered.forEach((task, index) => {
    const order = uniqueOrder ? ordered[index].order! : index;
    if (task.order !== order) patches.set(task.id, { order });
  });
  return patches;
}

/**
 * Computes one-time persisted `order` updates that bring newly marked priority
 * tasks to the top of their day's pending root tasks while leaving subsequent
 * manual drags unrestricted.
 */
export function planPriorityPromotionOrder(
  tasks: readonly SegmentTask[],
  priorityIds: readonly string[],
): Map<string, TaskPatch> {
  if (!priorityIds.length || tasks.length < 2) return new Map();
  const pendingRoots = tasks
    .filter((task) => task.status === 'pending' && !task.deletedAt && !task.parentTaskId)
    .sort(compareTaskManualOrder);
  if (pendingRoots.length < 2) return new Map();

  const rootById = new Map(pendingRoots.map((task) => [task.id, task]));
  const promoted: string[] = [];
  const seen = new Set<string>();
  for (const id of priorityIds) {
    if (!seen.has(id) && rootById.has(id)) {
      seen.add(id);
      promoted.push(id);
    }
  }
  if (!promoted.length) return new Map();

  const remaining = pendingRoots
    .filter((task) => !seen.has(task.id))
    .map((task) => task.id);
  return reconcileTaskOrder(pendingRoots, [...promoted, ...remaining]);
}

/**
 * Returns true if attaching `childId` under `targetParentId` would reference
 * itself or create a parent cycle across saved tasks.
 */
export function wouldNestCreateCycle(
  tasks: readonly Pick<SegmentTask, 'id' | 'parentTaskId' | 'deletedAt'>[],
  childId: string,
  targetParentId: string,
): boolean {
  if (!childId || !targetParentId || childId === targetParentId) return true;
  const byId = new Map(tasks.filter((task) => !task.deletedAt).map((task) => [task.id, task]));
  const visited = new Set<string>([childId]);
  let cursor: string | undefined = targetParentId;
  while (cursor) {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    cursor = byId.get(cursor)?.parentTaskId;
  }
  return false;
}
