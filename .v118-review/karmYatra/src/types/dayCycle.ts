export type DayState = 'not_started' | 'open' | 'closed';

export interface DaySummarySnapshot {
  totalFocusSeconds: number;
  totalChillSeconds?: number;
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
  /** Day rating normalised to 0–5 (see utils/dayRating.ts). */
  rating?: number | null;
  /** The journal's star scale (3 or 5) when the rating was saved. */
  ratingScale?: number | null;
}

export type DayTimingStatus = 'on_time' | 'late';

export interface DayRecord {
  id: string; // "YYYY-MM-DD"
  dateId: string; // "YYYY-MM-DD"
  status: DayState;
  startedAt?: string; // ISO
  endedAt?: string;
  closureRitual?: { kind: 'kaalchakra'; acknowledgedAt: string } | null; // ISO; null explicitly opts out
  reopenedAt?: string; // ISO
  expectedStartTime?: string; // HH:mm snapshot at start
  expectedEndTime?: string; // HH:mm snapshot at close
  graceMinutesApplied?: number;
  startVarianceMinutes?: number;
  endVarianceMinutes?: number;
  startStatus?: DayTimingStatus;
  endStatus?: DayTimingStatus;
  topPriorities?: string[]; // Up to 3 task IDs or priority texts
  intentionsForTomorrow?: string;
  summarySnapshot?: DaySummarySnapshot;
  /** Unfinished task IDs explicitly kept pending on this date at Day Closure. */
  keptTaskIds?: string[];
  createdAt: string;
  updatedAt?: string;
}
