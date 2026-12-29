export const START_DAY_RECOMMENDED_PRIORITIES = 3;

export interface StartDayPriorityClassification {
  isSelected: boolean;
  isOverLimit: boolean;
  index: number;
}

/**
 * Classifies a task's priority selection state.
 * Per the calm unlimited priority policy, `isOverLimit` is always `false`.
 */
export function classifyStartDayPriority(
  selectedPriorities: readonly string[],
  taskId: string,
  _recommendedLimit?: number,
): StartDayPriorityClassification {
  const index = selectedPriorities.indexOf(taskId);
  const isSelected = index !== -1;
  return { isSelected, isOverLimit: false, index };
}

export interface ToggleStartDayPriorityResult {
  next: string[];
  added: boolean;
  isOverRecommendedLimit: boolean;
}

export function toggleStartDayPriority(
  selectedPriorities: readonly string[],
  taskId: string,
  _recommendedLimit?: number,
): ToggleStartDayPriorityResult {
  const isSelected = selectedPriorities.includes(taskId);
  if (isSelected) {
    return {
      next: selectedPriorities.filter((id) => id !== taskId),
      added: false,
      isOverRecommendedLimit: false,
    };
  }
  return {
    next: [...selectedPriorities, taskId],
    added: true,
    isOverRecommendedLimit: false,
  };
}

/** Returns all task IDs belonging to the same 1-level parent+subtasks family. */
export function getPriorityFamilyMemberIds<T extends { id: string; parentTaskId?: string | null }>(
  tasks: readonly T[],
  clickedTaskId: string,
): { rootId: string; memberIds: string[] } {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const clicked = byId.get(clickedTaskId);
  const rootId = clicked?.parentTaskId || clickedTaskId;

  const memberIds: string[] = [];
  const seen = new Set<string>();
  if (byId.has(rootId)) {
    seen.add(rootId);
    memberIds.push(rootId);
  }
  for (const task of tasks) {
    if (task.parentTaskId === rootId && !seen.has(task.id)) {
      seen.add(task.id);
      memberIds.push(task.id);
    }
  }
  if (!seen.has(clickedTaskId)) {
    memberIds.push(clickedTaskId);
  }
  return { rootId, memberIds };
}

/**
 * Toggles an entire parent+subtasks priority family atomically.
 * - Clicking any subtask selects the parent and all subordinate subtasks together.
 * - Clicking any member of an already-selected family deselects the whole family cleanly.
 * - Always keeps `isOverRecommendedLimit: false` (no >3 priority warnings).
 */
export function togglePriorityFamily<T extends { id: string; parentTaskId?: string | null }>(
  selectedPriorities: readonly string[],
  clickedTaskId: string,
  tasks: readonly T[],
): ToggleStartDayPriorityResult {
  const { memberIds } = getPriorityFamilyMemberIds(tasks, clickedTaskId);
  const memberSet = new Set(memberIds);
  const alreadySelected = selectedPriorities.some((id) => memberSet.has(id));

  if (alreadySelected) {
    return {
      next: selectedPriorities.filter((id) => !memberSet.has(id)),
      added: false,
      isOverRecommendedLimit: false,
    };
  }

  const next = [...selectedPriorities];
  const existingSet = new Set(next);
  for (const id of memberIds) {
    if (!existingSet.has(id)) {
      existingSet.add(id);
      next.push(id);
    }
  }
  return {
    next,
    added: true,
    isOverRecommendedLimit: false,
  };
}

/**
 * Counts distinct top-level priority families inside `selectedPriorities`.
 * Selecting a parent with 4 subtasks counts as 1 priority unit, never 5.
 */
export function countPriorityFamilies<T extends { id: string; parentTaskId?: string | null }>(
  selectedPriorities: readonly string[],
  tasks: readonly T[],
): number {
  return getSelectedPriorityFamilyRootIds(selectedPriorities, tasks).length;
}

/** Returns distinct top-level family root IDs in selection order. */
export function getSelectedPriorityFamilyRootIds<T extends { id: string; parentTaskId?: string | null }>(
  selectedPriorities: readonly string[],
  tasks: readonly T[],
): string[] {
  if (selectedPriorities.length === 0) return [];
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const roots: string[] = [];
  const seen = new Set<string>();
  for (const id of selectedPriorities) {
    const task = byId.get(id);
    if (!task) continue;
    const rootId = task.parentTaskId || task.id;
    if (!seen.has(rootId)) {
      seen.add(rootId);
      roots.push(rootId);
    }
  }
  return roots;
}

/** Returns the 1-based family rank for a task (parent and its children share the same rank). */
export function getPriorityFamilyRank<T extends { id: string; parentTaskId?: string | null }>(
  selectedPriorities: readonly string[],
  taskId: string,
  tasks: readonly T[],
): number | null {
  const roots = getSelectedPriorityFamilyRootIds(selectedPriorities, tasks);
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const task = byId.get(taskId);
  if (!task) return null;
  const rootId = task.parentTaskId || task.id;
  const idx = roots.indexOf(rootId);
  return idx === -1 ? null : idx + 1;
}

/**
 * Simple case-insensitive multi-word filter matching only task title and category name.
 * Resolves live inherited category from the parent task when a subtask lacks its own.
 * Shared across Day Closure, Closed Day Summary, Start Day card, and Start Day modal pickers.
 */
export function filterPriorityTasksByTitleAndCategory<
  T extends { id?: string; parentTaskId?: string | null; title: string; categoryId?: string | null },
>(
  tasks: readonly T[],
  query: string,
  getCategoryName?: (categoryId?: string) => string | undefined,
  lookupTasks?: readonly { id: string; categoryId?: string | null }[],
): T[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [...tasks];
  const categoryById = new Map<string, string | null | undefined>();
  const source = lookupTasks ?? tasks;
  for (const item of source) {
    if (item.id) categoryById.set(item.id, item.categoryId);
  }
  return tasks.filter((task) => {
    const inheritedCategoryId = task.parentTaskId && categoryById.has(task.parentTaskId)
      ? (categoryById.get(task.parentTaskId) ?? undefined)
      : (task.categoryId ?? undefined);
    const categoryName = inheritedCategoryId ? getCategoryName?.(inheritedCategoryId) : undefined;
    const haystack = [task.title, categoryName].filter(Boolean).join(' ').toLocaleLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

export interface HierarchicalPriorityRow<T extends { id: string; parentTaskId?: string | null }> {
  task: T;
  depth: 0 | 1;
  childCount: number;
}

/**
 * Orders a flat task slice so linked child subtasks immediately follow their
 * present parent (depth 1), while orphaned or search-matched children without a
 * visible parent remain top-level (depth 0). Preserves original order within each level.
 */
export function orderPriorityTasksWithSubtasks<
  T extends { id: string; parentTaskId?: string | null },
>(tasks: readonly T[]): HierarchicalPriorityRow<T>[] {
  if (tasks.length === 0) return [];
  const presentIds = new Set(tasks.map((task) => task.id));
  const childrenByParentId = new Map<string, T[]>();

  for (const task of tasks) {
    if (task.parentTaskId && task.parentTaskId !== task.id && presentIds.has(task.parentTaskId)) {
      const list = childrenByParentId.get(task.parentTaskId);
      if (list) list.push(task);
      else childrenByParentId.set(task.parentTaskId, [task]);
    }
  }

  const ordered: HierarchicalPriorityRow<T>[] = [];
  for (const task of tasks) {
    if (task.parentTaskId && task.parentTaskId !== task.id && presentIds.has(task.parentTaskId)) {
      continue;
    }
    const children = childrenByParentId.get(task.id) ?? [];
    ordered.push({ task, depth: 0, childCount: children.length });
    for (const child of children) {
      ordered.push({ task: child, depth: 1, childCount: 0 });
    }
  }
  return ordered;
}
