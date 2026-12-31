import type { ThemePreference } from '@/lib/themes';
import type { AlertCategoryPolicies } from '@/lib/alerts/policy';
import type { DayReviewSection } from '@/utils/dayReviewSections';
import type { TodayMetricId } from '@/utils/todayMetricsOrder';

// ── karmyatra. Settings Schema v1.3 ──────────────────────────────────────────
export type SettingsCategory =
  | "appearance"
  | "dayRhythm"
  | "focusSound"
  | "tasksPlanner"
  | "notifications"
  | "controlsIntegrations"
  | "accountData";

export type LegacySettingsCategory =
  | "performance"
  | "focus"
  | "plannerTasks"
  | "promises"
  | "journal"
  | "dayTime"
  | "keyboard"
  | "notificationsSound"
  | "data"
  | "desktop"
  | "plugins"
  | "accountSecurity"
  | "about";

export type AnySettingsCategory = SettingsCategory | LegacySettingsCategory;

export type SettingType = "boolean" | "number" | "string" | "select" | "time" | "day-review-sections" | "journal-method";

export interface SettingOption {
  value: string | number;
  label: string;
  description?: string;
}

export interface SettingDefinition<T = any> {
  id: string;
  category: SettingsCategory;
  /** Grouping sub-section heading inside the Settings tab. */
  section: string;
  label: string;
  description: string;
  type: SettingType;
  defaultValue: T;
  options?: SettingOption[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  isPerDevice?: boolean;
  isAdvanced?: boolean;
  desktopOnly?: boolean;
  badge?: string;
}

export interface LuminaSettings {
  schemaVersion: 1;
  // Appearance & Workspace
  immersionAppearance: "site" | "dark";
  trashRetention: "off" | "week" | "month" | "quarter";
  customJournalMethods: import("@/utils/journalMethods").SavedJournalMethod[];
  journalMethod: import("@/utils/journalMethods").JournalMethod;
  theme: ThemePreference;
  reduceMotion: boolean;
  performanceMode: boolean;
  unloadInactiveTabs: boolean;
  colorfulBackgroundMode: 'adaptive' | 'static';
  transparentSurfaces: boolean;
  neumorphism: boolean;
  preloadCommonScreens: boolean;
  compactDensity: boolean;
  showMatrixTab: boolean;
  showTrophiesTab: boolean;
  // Focus & Sound
  pomodoroFocusDuration: number;
  pomodoroShortBreakDuration: number;
  pomodoroLongBreakDuration: number;
  pomodoroRoundsBeforeLongBreak: number;
  ultradianFocusDuration: number;
  ultradianBreakDuration: number;
  autoAdvanceTimer: boolean;
  showFloatingFocusStarter: boolean;
  soundDefault: string;
  ambientMix: import("@/lib/ambientSounds").AmbientMix;
  ambientPresets: import("@/lib/ambientMixer").SavedAmbientPreset[];
  soundVolume: number;
  soundFollowsTimer: boolean;
  playAmbientOnlyInSession: boolean;
  alertChime: boolean;
  chimePreset: string;
  alarmPreset: string;
  flowAlertIntervalMinutes: number;
  alertSystemNotification: boolean;
  dailyFocusGoalMinutes: number;
  weeklyFocusGoalMinutes: number;
  defaultSubject: string;
  allowUnlinkedFocus: boolean;
  minSessionDurationSeconds: number;
  breakInspirationEnabled: boolean;
  breakInspirationMode: "shared" | "separate";
  zenBlackoutEnabled: boolean;
  immersionFullscreen: boolean;
  // Tasks & Commitments
  prioritizeTopTasksOnTop: boolean;
  defaultTaskDuration: number;
  autoCapitalizeTasks: boolean;
  finishedTaskHistoryLimit: number;
  showCapacityBar: boolean;
  scheduleTimelineLayout: "split" | "single";
  sleepBlockEnabled: boolean;
  sleepBlockStart: string;
  sleepBlockEnd: string;
  promiseHealLimit: number;
  // Day Rhythm & Journal
  draftAutoSaveIntervalMs: number;
  dayStartTime: string;
  dayEndTime: string;
  dayScheduleGraceMinutes: number;
  dayBoundaryHour: number;
  dayReviewSections: DayReviewSection[];
  todayMetricsOrder: TodayMetricId[];
  weekStartsOn: "monday" | "sunday";
  timeFormat: "12h" | "24h";
  // Controls & Integrations
  enableShortcuts: boolean;
  enableCharacterShortcuts: boolean;
  showKeyboardHints: boolean;
  keyboardBindings: Record<string, string>;
  sequenceTimeoutMs: number;
  shiftFToggleFocus: boolean;
  // Notifications & Sound Alerts
  alertCategoryPolicies?: AlertCategoryPolicies;
  alertSoundPaused: boolean;
  alertVolume: number;
  soundEnabled: boolean;
  notificationsEnabled: boolean;
  notificationsPaused: boolean;
  breakOneMinuteWarning: boolean;
  untrackedReminderEnabled: boolean;
  untrackedReminderMinutes: number;
  taskRemindersEnabled: boolean;
  taskReminderMinutesBefore: 5 | 15 | 30;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  routineRemindersEnabled: boolean;
  dailyStartReminderTime: string;
  dailyReflectionReminderTime: string;
  weeklyReviewEnabled: boolean;
  weeklyReviewDay: "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday";
  weeklyReviewTime: string;
  syncAttentionNotifications: boolean;
  // Smart Capture Grammar
  symbolDate: string;
  symbolDuration: string;
  symbolCategory: string;
  symbolSegment: string;
  symbolPriority: string;
  symbolRecurrence: string;
  // Day Lifecycle
  autoPromptStartDay: boolean;
  defaultTriageAction: "carry" | "drop";
  /** @deprecated No priority count limit is enforced; kept for backwards-compatible stored settings. */
  topPrioritiesCount?: number;
  enableHabitsV2: boolean;
  // Desktop conveniences (kept per device by the settings provider)
  launchAtStartup: boolean;
  startMinimized: boolean;
  showSystemTray: boolean;
  closeToTray: boolean;
  globalQuickCaptureShortcut: boolean;
  backupReminderEnabled: boolean;
}
