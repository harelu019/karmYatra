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
