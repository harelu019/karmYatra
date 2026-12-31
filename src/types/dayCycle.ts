import type { FocusTaskTarget } from './focus';

export type DayState = 'not_started' | 'open' | 'closed';

/** Snapshot of queued focus tasks cleared during Day Closure so Reopen Day can restore them. */
export interface SavedFocusQueueSnapshot {
  focusQueue: FocusTaskTarget[];
  taskId?: string | null;
  taskTitle?: string | null;
  segmentId?: string | null;
  segmentName?: string | null;
  categoryId?: string | null;
  focusQueueAtEnd?: boolean;
  savedAt: string;
}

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
  rating?: number | null;
  /** Journal rating scale at closure; absent on older snapshots that used 0–5 only. */
  ratingScale?: number | null;
}

export type DayTimingStatus = 'on_time' | 'late';

export interface DayRecord {
  id: string; // "YYYY-MM-DD"
  dateId: string; // "YYYY-MM-DD"
  status: DayState;
  startedAt?: string; // ISO
  endedAt?: string;
  closureRitual?: { kind: 'kaalchakra'; acknowledgedAt: string } | null; // Legacy stored kind; null explicitly opts out.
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
  /** Temporary focus queue snapshot cleared on Day Closure; restored on Reopen Day or permanently cleared on Start Day. */
  savedFocusQueue?: SavedFocusQueueSnapshot | null;
  /** ID of the last committed Day Closure, matching chunks under dayRecords/{dateId}/closureRevert. */
  lastClosureId?: string | null;
  createdAt: string;
  updatedAt?: string;
}

/** Exact pre-closure snapshot for one mutated task so Reopen Day can restore fields unconditionally. */
export interface TaskRevertSnapshot {
  taskId: string;
  fields: Record<string, unknown>;
  /** Fields absent on the task before closure; restored via deleteField() on reopen. */
  deletedKeys: string[];
}

/** Chunked revert manifest stored under users/{uid}/dayRecords/{dateId}/closureRevert/{chunkId}. */
export interface DayClosureRevertChunk {
  closureId: string;
  chunkIndex: number;
  totalChunks: number;
  taskUpdates: TaskRevertSnapshot[];
  createdTaskIds: string[];
  tomorrowDateId?: string;
  tomorrowTopPrioritiesBefore?: string[];
}

