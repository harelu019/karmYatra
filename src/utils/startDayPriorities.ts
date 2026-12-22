export const START_DAY_RECOMMENDED_PRIORITIES = 3;

export interface StartDayPriorityClassification {
  isSelected: boolean;
  isOverLimit: boolean;
  index: number;
}

export function classifyStartDayPriority(
  selectedPriorities: readonly string[],
  taskId: string,
  recommendedLimit = START_DAY_RECOMMENDED_PRIORITIES,
): StartDayPriorityClassification {
  const index = selectedPriorities.indexOf(taskId);
  const isSelected = index !== -1;
  const isOverLimit = isSelected && index >= recommendedLimit;
  return { isSelected, isOverLimit, index };
}

export interface ToggleStartDayPriorityResult {
  next: string[];
  added: boolean;
  isOverRecommendedLimit: boolean;
}

export function toggleStartDayPriority(
  selectedPriorities: readonly string[],
  taskId: string,
  recommendedLimit = START_DAY_RECOMMENDED_PRIORITIES,
): ToggleStartDayPriorityResult {
  const isSelected = selectedPriorities.includes(taskId);
  if (isSelected) {
    const next = selectedPriorities.filter((id) => id !== taskId);
    return {
      next,
      added: false,
      isOverRecommendedLimit: next.length > recommendedLimit,
    };
  } else {
    const next = [...selectedPriorities, taskId];
    return {
      next,
      added: true,
      isOverRecommendedLimit: next.length > recommendedLimit,
    };
  }
}

/**
 * Simple case-insensitive multi-word filter matching only task title and category name.
 * Shared across Day Closure, Closed Day Summary, Start Day card, and Start Day modal pickers.
 */
export function filterPriorityTasksByTitleAndCategory<
  T extends { title: string; categoryId?: string | null },
>(
  tasks: readonly T[],
  query: string,
  getCategoryName?: (categoryId?: string) => string | undefined,
): T[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [...tasks];
  return tasks.filter((task) => {
    const categoryName = task.categoryId ? getCategoryName?.(task.categoryId) : undefined;
    const haystack = [task.title, categoryName].filter(Boolean).join(' ').toLocaleLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}
