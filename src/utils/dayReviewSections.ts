export const DAY_REVIEW_SECTIONS = {
  summary: 'Focus & productivity',
  unfinished: 'Tasks for the day',
  rating: 'Day rating',
  reflection: 'Reflection',
  tomorrow: 'Tomorrow’s tasks',
  tomorrowPriorities: 'Tomorrow’s top priorities',
  calendar: 'Goal Calendar',
  goals: 'Goals',
  promises: 'Promises',
  habits: 'Habits',
  challenges: 'Challenges',
} as const;

export type DayReviewSection = keyof typeof DAY_REVIEW_SECTIONS;
export const MIN_DAY_REVIEW_SECTIONS = 3;
export const DEFAULT_DAY_REVIEW_SECTIONS: DayReviewSection[] = ['summary', 'unfinished', 'rating', 'reflection', 'tomorrow', 'calendar'];

export function normalizeDayReviewSections(value: unknown): DayReviewSection[] {
  const items = Array.isArray(value)
    ? [...new Set(value.filter((item): item is DayReviewSection =>
      typeof item === 'string' && Object.prototype.hasOwnProperty.call(DAY_REVIEW_SECTIONS, item)))]
    : [];
  return items.length >= MIN_DAY_REVIEW_SECTIONS ? items : [...DEFAULT_DAY_REVIEW_SECTIONS];
}
