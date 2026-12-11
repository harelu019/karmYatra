import type { Timestamp } from 'firebase/firestore';

export type HabitType = 'checkmark' | 'numerical' | 'time_based';
export type HabitTargetOperator = 'at_least' | 'at_most';
export type HabitStatus = 'pending' | 'finished' | 'skipped';
export type HabitScheduleType = 'daily' | 'weekly_frequency' | 'specific_days' | 'interval';

export interface HabitSchedule {
  type: HabitScheduleType;
  targetCount?: number;
  daysOfWeek?: number[];
  intervalPeriod?: number;
  anchorDate?: string;
}

export interface HabitState {
  status: HabitStatus;
  value?: number;
  updatedAt?: string;
  /** Automatic credit in the merged view. Never written as manual history. */
  focusSeconds?: number;
  /** True if satisfied via the smaller "minimum version" on a tough day */
  isMinimumVersion?: boolean;
}

/**
 * Deficit-accumulator backlog tracking for numerical habits with a min/max target.
 * Each scheduled day adds `targetAtLeast` as debt and subtracts the value actually
 * logged that day. The running total can go negative, meaning the person is ahead.
 * Only ever walked forward from `enabledSince` — never before, so flipping the
 * toggle on doesn't manufacture debt out of old history.
 */
export interface BacklogTracking {
  enabled: boolean;
  /** yyyy-MM-dd date the toggle was last turned on; backlog math starts here. */
  enabledSince?: string;
  /** True if skipped days (allowSkipDays) still accrue backlog debt; false treats them like non-scheduled days. */
  countSkippedDays?: boolean;
  /** Backlog value frozen at `baselineDate` from a "keep past, apply new target forward" edit. Added to the forward-walked total from baselineDate to today. */
  baselineBacklog?: number;
  /** yyyy-MM-dd date `baselineBacklog` was frozen at. */
  baselineDate?: string;
}

export interface HabitDefinition {
  id: string;
  name: string;
  type: HabitType;
  unit?: string;
  targetAtLeast?: number;
  targetAtMost?: number;
  targetOperator?: HabitTargetOperator;
  icon?: string;
  /** Manual position in the habit list. Habits with one sort before the day-plan order. */
  sortOrder?: number;
  /** Whether this habit appears as a quick-edit shortcut in the global app header. */
  showInHeader?: boolean;
  /** Streak calculations are enabled by default for existing habits. */
  trackStreaks?: boolean;
  allowSkipDays?: boolean;
  skipDays?: number[];
  schedule?: HabitSchedule;
  backlogTracking?: BacklogTracking;
  archivedAt?: Timestamp | string | null;
  /** Activity-day ids stay stable when the user's day boundary changes. */
  createdOnDate?: string;
  archivedOnDate?: string | null;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;

  // ── Plan 2 Habit v2 Additions ──────────────────────────────────────────
  /** Target focus duration in minutes for time_based habits (e.g. 120 for 2h) */
  targetFocusMinutes?: number;
  expectedMinutes?: number;
  notes?: string;
  /** Associated category for auto-filling focus minutes */
  categoryId?: string;
  /** Optional smaller minimum target for hard days that keeps streak alive */
  minimumTarget?: number;
  /** Available streak freezes per period */
  freezesAvailable?: number;
  /** Dates ("YYYY-MM-DD") where a streak freeze was utilized */
  freezesUsed?: string[];
  /** Dates marked as rest days that do not break streak or accrue backlog */
  restDays?: string[];
  /** Built-in system habits (cannot be deleted, can be archived). */
  isSystemHabit?: boolean;
  systemHabitKind?: 'start_on_time' | 'end_on_time';
}

export type HabitHistory = Record<string, Record<string, HabitState>>;

export interface HabitTrackerBackup {
  version: 1;
  exportedAt: string;
  habits: HabitDefinition[];
  history: HabitHistory;
  settings: {
    source: 'journalsAbhiTak';
    includesFocusTime?: boolean;
  };
}

export interface TimeSegment {
  id: string;
  sourceTemplateId?: string;
  name: string;
  startTime: string;
  endTime: string;
  habits: HabitDefinition[];
  goalIds?: string[];
  createdAt: Timestamp | string;
  /** True for quick-logged past events created by tapping an empty timeline slot. */
  isLogged?: boolean;
  /** Short reference note for a quick-logged event (no habits attached to these). */
  description?: string;
  /** True for the auto-seeded default Sleep block (still fully user-editable/deletable). */
  isDefaultSleep?: boolean;
  /** True when this segment's end time is on the next calendar day (overnight block). */
  endsNextDay?: boolean;
  /** Free-text notes for this segment (plans, reminders, context) — separate from `description`, which is only for quick-logged events. */
  notes?: string;
}

/** User-level preference controlling the auto-seeded daily Sleep block. */
export interface DefaultSleepSettings {
  enabled: boolean;
  startTime: string;
  endTime: string;
}

export interface DailyHabits {
  date: string;
  segments: TimeSegment[];
  allDayHabits?: HabitDefinition[];
  wishlistHabits?: string[];
  updatedAt?: Timestamp | string;
}

export type NewTimeSegment = Omit<TimeSegment, 'id' | 'createdAt'>;

export interface SegmentTemplate {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  /** True when this template's end time is on the next calendar day (overnight block). */
  endsNextDay?: boolean;
  habits: HabitDefinition[];
  goalIds?: string[];
  createdAt: Timestamp | string;
}

export interface DayTemplate {
  id: string;
  name: string;
  segments: SegmentTemplate[];
  allDayHabits?: HabitDefinition[];
  wishlistHabits?: string[];
  createdAt: Timestamp | string;
}

export interface HabitTemplates {
  /** Persistent definitions, independent of the currently selected activity day. */
  habitDefinitions?: Record<string, HabitDefinition & { deletedAt?: string; deletedOnDate?: string }>;
  segmentTemplates: SegmentTemplate[];
  dayTemplates: DayTemplate[];
  historyLogs?: HabitHistory;
  defaultSleep?: DefaultSleepSettings;
  systemHabitsSeeded?: boolean;
  updatedAt?: Timestamp | string;
}
