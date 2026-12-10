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

const LEFT_COLUMN_SECTIONS = new Set<DayReviewSection>([
  'summary',
  'unfinished',
  'tomorrow',
  'tomorrowPriorities',
]);

/**
 * Splits visible Day Closure sections into a desktop two-column grid:
 * left focuses on execution & tomorrow planning, right focuses on calendar,
 * goals, rating, reflection, and habit/challenge/promise accountability.
 */
export function partitionDayReviewSections(sections: readonly DayReviewSection[]): {
  left: DayReviewSection[];
  right: DayReviewSection[];
} {
  const left: DayReviewSection[] = [];
  const right: DayReviewSection[] = [];
  for (const section of sections) {
    if (LEFT_COLUMN_SECTIONS.has(section)) left.push(section);
    else right.push(section);
  }
  return { left, right };
}

