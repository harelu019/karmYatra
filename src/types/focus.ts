import type { AlertPolicyOverride } from '@/lib/alerts/policy';
import type { FocusInterval } from '../utils/focusIntervals';

export interface FocusHabitTarget {
  habitId: string;
  name: string;
  trackMinutes: boolean;
  expectedSeconds?: number;
}

export interface FocusHabitWork extends FocusHabitTarget {
  durationSeconds: number;
}

export interface FocusTaskTarget {
  taskId: string;
  taskTitle: string;
  /** Optional focus budget for this task in the current queued run. */
  targetSeconds?: number;
  segmentId?: string | null;
  segmentName?: string | null;
  categoryId?: string | null;
}
export interface FocusTaskWork {
  taskId: string | null;
  taskTitle: string | null;
  segmentId?: string | null;
  segmentName?: string | null;
  categoryId?: string | null;
  durationSeconds: number;
}

// ── Focus Schema v1.2 ──────────────────────────────────────────────
export type FocusMode = "pomodoro" | "ultradian" | "flow";
export type FocusPhase = "focus" | "shortBreak" | "longBreak" | "recovery";
export type FocusSubject = string;

export interface FocusSession {
  schemaVersion: 1;
  id: string;
  uid: string;
  mode: FocusMode;
  phase: FocusPhase;
  startedAt: string; // ISO 8601
  endedAt: string;   // ISO 8601
  durationSeconds: number; // actual elapsed focus time in seconds
  targetDurationSeconds: number;
  completed: boolean;
  /** Completed focus blocks represented by this record (0 or 1 for timer sessions). */
  focusCyclesCompleted?: number;
  /** Stable timer-run identity used to group its focus blocks and break gaps on the schedule. */
  focusRunId?: string;
  activeIntervals?: FocusInterval[];
  taskAttributions?: FocusTaskWork[];
  habitAttributions?: FocusHabitWork[];
  completedHabitIds?: string[];
  habitDecisionAt?: string;
  // Task Snapshot
  taskId?: string | null;
  taskTitle?: string | null;
  /** Optional direct goal attribution for manual and timer focus logs. */
  goalId?: string | null;
  goalTitle?: string | null;
  segmentId?: string | null;
  segmentName?: string | null;
  // Subject & Category
  subject?: FocusSubject | null;
  categoryId?: string | null;
  attributedDayId?: string; // YYYY-MM-DD of the day record at completion time
  // Notes & Distraction Parking Lot
  notes?: string;
  distractions?: string[];
  // Quality rating (1-5 stars) and reflection
  rating?: number;
  ratingNote?: string;
  // Metadata
  createdAt: string;
  updatedAt: string;
  clientDeviceId?: string;
  isManual?: boolean;
}

export interface ActiveFocusSession {
  schemaVersion: 1;
  sessionId: string;
  mode: FocusMode;
  phase: FocusPhase;
  status: "idle" | "running" | "paused";
  /** Set on first start and kept through pauses, restarts, and cycle phases. */
  hasStarted?: boolean;
  startedAt: number; // timestamp ms
  /** Stable phase identity, including while a fresh paused phase is resumed. */
  phaseStartedAt?: number;
  targetDurationSeconds: number;
  activeIntervals?: FocusInterval[];
  elapsedSeconds: number; // accumulated elapsed focus time in seconds
  lastTickAt: number; // timestamp ms of when the timer started or resumed
  round: number; // current round
  /** Completed focus and break phases in the current focus session. */
  completedFocusCycles?: number;
  completedBreakCycles?: number;
  focusQueue?: FocusTaskTarget[];
  /** The current task finished with only earlier items left in the queue. */
  focusQueueAtEnd?: boolean;
  /** A cycle break waits for this review before counting down. */
  reviewHold?: { recordId: string; resume: boolean };
  taskWork?: FocusTaskWork[];
  taskRunTotals?: Record<string, number>;
  /** Work on the retained queue from ended timer runs, used to estimate remaining work. */
  queuePriorTaskSeconds?: Record<string, number>;
  taskElapsedAtLink?: number;
  focusHabit?: FocusHabitTarget | null;
  habitWork?: FocusHabitWork[];
  habitElapsedAtLink?: number;
  focusAlertPolicy?: AlertPolicyOverride;
  breakAlertPolicy?: AlertPolicyOverride;
  flowAlertIntervalMinutes?: number; // optional periodic milestone alert interval for Flow mode
  /** The current phase uses a duration explicitly chosen in the timer UI. */
  durationOverride?: boolean;
  /** Focus and break lengths selected from a built-in preset, in seconds. */
  focusDurationOverrideSeconds?: number;
  breakDurationOverrideSeconds?: number;
  taskId?: string | null;
  taskTitle?: string | null;
  segmentId?: string | null;
  segmentName?: string | null;
  subject?: FocusSubject | null;
  categoryId?: string | null;
  attributedDayId?: string; // YYYY-MM-DD
  notes: string;
  distractions: string[];
  deviceId: string;
  deviceLabel: string;
  lastHeartbeat: number;
}

