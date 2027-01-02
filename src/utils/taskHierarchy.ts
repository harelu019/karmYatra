/**
 * Pure 1-level task hierarchy policies:
 * - Deterministic, idempotent migration of legacy inline `task.subtasks[]` checklists to linked `SegmentTask` children.
 * - Live metadata inheritance (priority & category) from parent to child with zero duplicated writes.
 * - Detach snapshot helper so unnesting preserves the parent's current category and priority.
 * - Additive time scheduling roll-up (`manual` vs `sum_with_subtasks`).
 * - Strict 1-level nesting guard (subtasks cannot contain nested subtasks).
 */
import type { NewSegmentTask, SegmentTask, TaskEstimateMode, TaskPriority, TaskSubtask } from '../types/tasks';
import { compareTaskManualOrder } from './taskLists';

export interface EffectiveTaskMetadata {
  isSubtask: boolean;
  parentTask: SegmentTask | null;
  effectivePriority: TaskPriority | undefined;
  effectiveCategoryId: string | undefined;
  estimateMode: TaskEstimateMode;
  ownEstimatedMinutes: number;
  subtasksEstimatedMinutes: number;
  effectiveEstimatedMinutes: number;
  childCount: number;
}

export interface TaskChecklistMigrationCreate {
  id: string;
  parentTaskId: string;
  payload: NewSegmentTask;
  completed: boolean;
  order: number;
}

export interface TaskChecklistMigrationPlan {
  /** New 1-level linked subtask documents to create (skipping any deterministic ID that already exists). */
  creates: TaskChecklistMigrationCreate[];
  /** Task IDs whose legacy inline `subtasks` array should be cleared atomically. */
  clearedSourceTaskIds: string[];
  /** Task IDs whose child creation should be skipped only because deterministic IDs already existed. */
  skippedExistingCount: number;
}

const UNSAFE_DOC_ID_CHARS = /[^a-zA-Z0-9_-]/g;

/** Builds a stable Firestore/IndexedDB document ID from parent ID and legacy checklist item ID. */
export function buildMigratedSubtaskId(parentTaskId: string, checklistItemId: string, fallbackIndex: number): string {
  const safeParent = parentTaskId.replace(UNSAFE_DOC_ID_CHARS, '_').slice(0, 64);
  const rawItem = (checklistItemId || `idx_${fallbackIndex}`).replace(UNSAFE_DOC_ID_CHARS, '_').slice(0, 48);
  return `${safeParent}__sub_${rawItem}`;
}

/**
 * Returns the root parent ID (strictly 1-level) if `candidateParent` exists and is active.
 * Returns null if nesting would create a cycle or target itself.
 */
export function resolveOneLevelParentId(
  tasks: readonly Pick<SegmentTask, 'id' | 'parentTaskId' | 'deletedAt' | 'purged'>[],
  childId: string,
  targetParentId: string,
): string | null {
  if (!targetParentId || targetParentId === childId) return null;
  const byId = new Map(
    tasks.filter((task) => !task.deletedAt && !task.purged).map((task) => [task.id, task]),
  );
  const target = byId.get(targetParentId);
  if (!target) return null;

  const visited = new Set<string>([childId]);
  let cursor: Pick<SegmentTask, 'id' | 'parentTaskId'> | undefined = target;
  while (cursor) {
    if (visited.has(cursor.id)) return null;
    visited.add(cursor.id);
    if (!cursor.parentTaskId || !byId.has(cursor.parentTaskId)) {
      return cursor.id;
    }
    cursor = byId.get(cursor.parentTaskId);
  }
  return target.id;
}

/** True if `targetParent` is a root task allowed to accept direct 1-level subtasks. */
export function canAcceptDirectSubtask(
  targetParent: Pick<SegmentTask, 'id' | 'parentTaskId' | 'deletedAt' | 'purged'> | null | undefined,
): boolean {
  if (!targetParent || targetParent.deletedAt || targetParent.purged) return false;
  return !targetParent.parentTaskId;
}

/** True when a linked child belongs on `parent`'s own day (respects effective window and day-only suppression). */
export function isChildVisibleOnParentDay(
  child: Pick<SegmentTask, 'id' | 'deletedAt' | 'purged' | 'effectiveFromDate' | 'endedFromDate'>,
  parent: Pick<SegmentTask, 'dateId' | 'recurrenceSuppressedSubtaskIds'> | undefined,
): boolean {
  if (child.deletedAt || child.purged) return false;
  if (!parent) return true;
  if (parent.recurrenceSuppressedSubtaskIds?.includes(child.id)) return false;
  if (parent.dateId && /^\d{4}-\d{2}-\d{2}$/.test(parent.dateId)) {
    if (child.effectiveFromDate && parent.dateId < child.effectiveFromDate) return false;
    if (child.endedFromDate && parent.dateId >= child.endedFromDate) return false;
  }
  return true;
}

/** Builds a map of parentTaskId -> ordered active linked subtasks visible on each parent's day. */
export function buildActiveChildrenMap(tasks: readonly SegmentTask[]): Map<string, SegmentTask[]> {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const byParent = new Map<string, SegmentTask[]>();
  for (const task of tasks) {
    if (task.deletedAt || task.purged || !task.parentTaskId) continue;
    const parent = byId.get(task.parentTaskId);
    if (!isChildVisibleOnParentDay(task, parent)) continue;
    const list = byParent.get(task.parentTaskId);
    if (list) list.push(task);
    else byParent.set(task.parentTaskId, [task]);
  }
  for (const list of byParent.values()) {
    list.sort(compareTaskManualOrder);
  }
  return byParent;
}

/** Computes own, subtask sum, and effective estimated minutes respecting `estimateMode`. */
export function computeEffectiveEstimateMinutes(
  task: Pick<SegmentTask, 'id' | 'parentTaskId' | 'estimatedMinutes' | 'estimateMode'>,
  children: readonly Pick<SegmentTask, 'estimatedMinutes' | 'deletedAt' | 'purged' | 'status'>[] = [],
): {
  estimateMode: TaskEstimateMode;
  ownEstimatedMinutes: number;
  subtasksEstimatedMinutes: number;
  effectiveEstimatedMinutes: number;
} {
  const own = typeof task.estimatedMinutes === 'number' && Number.isFinite(task.estimatedMinutes) && task.estimatedMinutes > 0
    ? Math.round(task.estimatedMinutes)
    : 0;
  const estimateMode: TaskEstimateMode = !task.parentTaskId && task.estimateMode === 'sum_with_subtasks'
    ? 'sum_with_subtasks'
    : 'manual';
  const subtasksEstimatedMinutes = task.parentTaskId
    ? 0
    : children.reduce((sum, child) => {
        if (child.deletedAt || child.purged || child.status === 'dropped') return sum;
        const mins = typeof child.estimatedMinutes === 'number' && Number.isFinite(child.estimatedMinutes) && child.estimatedMinutes > 0
          ? Math.round(child.estimatedMinutes)
          : 0;
        return sum + mins;
      }, 0);
  const effectiveEstimatedMinutes = estimateMode === 'sum_with_subtasks'
    ? own + subtasksEstimatedMinutes
    : own;

  return {
    estimateMode,
    ownEstimatedMinutes: own,
    subtasksEstimatedMinutes,
    effectiveEstimatedMinutes,
  };
}

/**
 * Resolves live inherited category/priority and effective estimate for any task.
 * Subtasks never authoritatively duplicate parent category or priority; changing the
 * parent immediately reflects on every child through this single resolver.
 */
export function resolveEffectiveTaskMetadata(
  task: SegmentTask,
  tasksById: ReadonlyMap<string, SegmentTask>,
  childrenByParentId?: ReadonlyMap<string, readonly SegmentTask[]>,
): EffectiveTaskMetadata {
  const parentTask = task.parentTaskId
    ? tasksById.get(task.parentTaskId) ?? null
    : null;
  const activeParent = parentTask && !parentTask.deletedAt && !parentTask.purged ? parentTask : null;
  const isSubtask = Boolean(task.parentTaskId);
  const children = !isSubtask ? (childrenByParentId?.get(task.id) ?? []) : [];
  const estimate = computeEffectiveEstimateMinutes(task, children);

  return {
    isSubtask,
    parentTask: activeParent,
    effectivePriority: activeParent ? activeParent.priority : task.priority,
    effectiveCategoryId: activeParent ? activeParent.categoryId : task.categoryId,
    estimateMode: estimate.estimateMode,
    ownEstimatedMinutes: estimate.ownEstimatedMinutes,
    subtasksEstimatedMinutes: estimate.subtasksEstimatedMinutes,
    effectiveEstimatedMinutes: estimate.effectiveEstimatedMinutes,
    childCount: children.filter((child) => !child.deletedAt && !child.purged && child.status !== 'dropped').length,
  };
}

/**
 * Materializes the parent's current category and priority onto a subtask when detaching
 * it into a standalone root task so it never unexpectedly turns uncategorized.
 */
export function buildDetachedSubtaskPatch(
  child: Pick<SegmentTask, 'parentTaskId' | 'categoryId' | 'priority'>,
  parent: Pick<SegmentTask, 'categoryId' | 'priority'> | null | undefined,
): Partial<Pick<SegmentTask, 'parentTaskId' | 'categoryId' | 'priority'>> {
  return {
    parentTaskId: undefined,
    categoryId: parent ? parent.categoryId : child.categoryId,
    priority: parent ? parent.priority : child.priority,
  };
}

/** Formats the live parent + subtasks estimate breakdown label. */
export function formatEstimateBreakdown(ownMinutes: number, subtasksMinutes: number): string {
  const ownLabel = ownMinutes > 0 ? `${ownMinutes}m` : '0m';
  const subLabel = subtasksMinutes > 0 ? `${subtasksMinutes}m` : '0m';
  const total = ownMinutes + subtasksMinutes;
  return `Own ${ownLabel} + Subtasks ${subLabel} = ${total}m total`;
}

/** Formats minutes cleanly for compact rows and picker labels. */
export function formatCompactMinutes(minutes?: number): string {
  if (!minutes || minutes <= 0) return '–';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `${hours}h${rest ? ` ${rest}m` : ''}` : `${minutes}m`;
}

/**
 * Plans an atomic, idempotent migration converting all legacy inline `task.subtasks[]`
 * checklist items into real 1-level linked `SegmentTask` children.
 *
 * - Safe to run repeatedly on any device: deterministic IDs prevent duplicate creation.
 * - Strictly 1 level deep: if a source task is itself a subtask, its checklist items
 *   are attached to its root parent task.
 * - Leaves `priority` and `categoryId` omitted on migrated children so they inherit live.
 */
export function buildInlineChecklistMigrationPlan(
  storedTasks: readonly SegmentTask[],
): TaskChecklistMigrationPlan {
  const allById = new Map(storedTasks.map((task) => [task.id, task]));
  const activeById = new Map(
    storedTasks.filter((task) => !task.deletedAt && !task.purged).map((task) => [task.id, task]),
  );

  // Track the highest existing order per root parent so migrated items append cleanly.
  const nextOrderByParent = new Map<string, number>();
  for (const task of activeById.values()) {
    if (!task.parentTaskId) continue;
    const currentMax = nextOrderByParent.get(task.parentTaskId) ?? 0;
    const candidate = typeof task.order === 'number' && Number.isFinite(task.order) ? task.order + 1 : 0;
    if (candidate > currentMax) nextOrderByParent.set(task.parentTaskId, candidate);
  }

  const creates: TaskChecklistMigrationCreate[] = [];
  const plannedIds = new Set<string>();
  const clearedSourceTaskIds: string[] = [];
  let skippedExistingCount = 0;

  for (const source of storedTasks) {
    if (source.deletedAt || source.purged) continue;
    const items: TaskSubtask[] = Array.isArray(source.subtasks) ? source.subtasks : [];
    if (!items.length) continue;

    // Enforce strict 1-level depth: attach checklist items to the active root ancestor when possible.
    let targetParentId = source.id;
    if (source.parentTaskId && activeById.has(source.parentTaskId)) {
      const resolvedRoot = resolveOneLevelParentId(storedTasks, `__mig_${source.id}`, source.parentTaskId);
      if (resolvedRoot) targetParentId = resolvedRoot;
    }
    const targetParent = activeById.get(targetParentId) ?? source;
    let nextOrder = nextOrderByParent.get(targetParentId) ?? 0;

    items.forEach((item, index) => {
      const title = typeof item?.title === 'string' ? item.title.trim() : '';
      if (!title) return;
      const detId = buildMigratedSubtaskId(source.id, item.id, index);
      if (allById.has(detId) || plannedIds.has(detId)) {
        skippedExistingCount += 1;
        return;
      }
      plannedIds.add(detId);
      const order = nextOrder++;
      creates.push({
        id: detId,
        parentTaskId: targetParentId,
        order,
        completed: Boolean(item.completed),
        payload: {
          title,
          dateId: targetParent.dateId,
          ...(targetParent.isInbox ? { isInbox: true } : {}),
          segmentId: targetParent.segmentId || '',
          segmentName: targetParent.segmentName || '',
          parentTaskId: targetParentId,
          order,
        },
      });
    });

    nextOrderByParent.set(targetParentId, nextOrder);
    clearedSourceTaskIds.push(source.id);
  }

  return { creates, clearedSourceTaskIds, skippedExistingCount };
}
