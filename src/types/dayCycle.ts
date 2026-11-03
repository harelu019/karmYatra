export type DayState = 'not_started' | 'open' | 'closed';

export interface DaySummarySnapshot {
  totalFocusSeconds: number;
  sessionsCount: number;
  longestSessionSeconds: number;
  bestFocusHour?: number | null;
  focusTimePerCategory: Record<string, number>; // categoryId -> seconds
  tasksPlanned: number;
  tasksCompleted: number;
  habitsCompleted: number;
  habitsTotal: number;
  topPrioritiesCompleted: number;
  topPrioritiesTotal: number;
  rating?: number | null;
}

export interface DayRecord {
  id: string; // "YYYY-MM-DD"
  dateId: string; // "YYYY-MM-DD"
  status: DayState;
  startedAt?: string; // ISO
  endedAt?: string; // ISO
  reopenedAt?: string; // ISO
  topPriorities?: string[]; // Up to 3 task IDs or priority texts
  intentionsForTomorrow?: string;
  summarySnapshot?: DaySummarySnapshot;
  createdAt: string;
  updatedAt?: string;
}
