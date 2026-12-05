export const START_DAY_RECOMMENDED_PRIORITIES = 3;

export interface StartDayPriorityToggleResult {
  next: string[];
  added: boolean;
  isOverRecommendedLimit: boolean;
}

/**
 * Toggles a priority task ID for Start Day without capping selection.
 * Selecting 4+ items succeeds and flags `isOverRecommendedLimit` so the UI
 * alerts the user and marks 4th and subsequent picks in red.
 */
export function toggleStartDayPriority(
  selected: readonly string[],
  taskId: string,
): StartDayPriorityToggleResult {
  if (selected.includes(taskId)) {
    const next = selected.filter((id) => id !== taskId);
    return {
      next,
      added: false,
      isOverRecommendedLimit: next.length > START_DAY_RECOMMENDED_PRIORITIES,
    };
  }
  const next = [...selected, taskId];
  return {
    next,
    added: true,
    isOverRecommendedLimit: next.length > START_DAY_RECOMMENDED_PRIORITIES,
  };
}

export function classifyStartDayPriority(selected: readonly string[], taskId: string) {
  const selectionIndex = selected.indexOf(taskId);
  const isSelected = selectionIndex !== -1;
  const isOverLimit = selectionIndex >= START_DAY_RECOMMENDED_PRIORITIES;
  return { selectionIndex, isSelected, isOverLimit };
}
