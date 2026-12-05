export const START_DAY_RECOMMENDED_PRIORITIES = 3;

export interface StartDayPriorityClassification {
  isSelected: boolean;
  isOverLimit: boolean;
  index: number;
}

export function classifyStartDayPriority(
  selectedPriorities: readonly string[],
  taskId: string,
): StartDayPriorityClassification {
  const index = selectedPriorities.indexOf(taskId);
  const isSelected = index !== -1;
  const isOverLimit = isSelected && index >= START_DAY_RECOMMENDED_PRIORITIES;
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
): ToggleStartDayPriorityResult {
  const isSelected = selectedPriorities.includes(taskId);
  if (isSelected) {
    const next = selectedPriorities.filter((id) => id !== taskId);
    return {
      next,
      added: false,
      isOverRecommendedLimit: next.length > START_DAY_RECOMMENDED_PRIORITIES,
    };
  } else {
    const next = [...selectedPriorities, taskId];
    return {
      next,
      added: true,
      isOverRecommendedLimit: next.length > START_DAY_RECOMMENDED_PRIORITIES,
    };
  }
}
