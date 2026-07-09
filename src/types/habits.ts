import type { Timestamp } from 'firebase/firestore';

export type HabitType = 'checkmark' | 'numerical';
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
}

export interface HabitDefinition {
  id: string;
  name: string;
  type: HabitType;
  unit?: string;
  targetAtLeast?: number;
  targetAtMost?: number;
  allowSkipDays?: boolean;
  skipDays?: number[];
  schedule?: HabitSchedule;
  archivedAt?: Timestamp | string | null;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type HabitHistory = Record<string, Record<string, HabitState>>;

export interface HabitTrackerBackup {
  version: 1;
  exportedAt: string;
  habits: HabitDefinition[];
  history: HabitHistory;
  settings: {
    source: 'journalsAbhiTak';
  };
}

export interface TimeSegment {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  habits: HabitDefinition[];
  createdAt: Timestamp | string;
  /** True for quick-logged past events created by tapping an empty timeline slot. */
  isLogged?: boolean;
  /** Short reference note for a quick-logged event (no habits attached to these). */
  description?: string;
  /** True for the auto-seeded default Sleep block (still fully user-editable/deletable). */
  isDefaultSleep?: boolean;
  /** True when this segment's end time is on the next calendar day (overnight block). */
  endsNextDay?: boolean;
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
  segmentTemplates: SegmentTemplate[];
  dayTemplates: DayTemplate[];
  historyLogs?: HabitHistory;
  defaultSleep?: DefaultSleepSettings;
  updatedAt?: Timestamp | string;
}
