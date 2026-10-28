import { LuminaSettings, SettingDefinition, SettingsCategory } from "../types/settings";
import { REMAPPABLE_SHORTCUTS } from '../hooks/useKeyboardShortcuts';

export const CATEGORY_METADATA: Record<
  SettingsCategory,
  { label: string; description: string; icon: string }
> = {
  appearance: {
    label: "Appearance",
    description: "Theme, animation reduction, and interface layout",
    icon: "Palette",
  },
  focus: {
    label: "Focus & Timer",
    description: "Durations, modes, audio defaults, notifications, and goals",
    icon: "Timer",
  },
  plannerTasks: {
    label: "Planner & Tasks",
    description: "Task durations, history limit, and daily sleep block",
    icon: "CalendarCheck",
  },
  journal: {
    label: "Journal",
    description: "Late-night window cutoff and auto-save timing",
    icon: "BookOpen",
  },
  dayTime: {
    label: "Day & Time",
    description: "Day boundary cutoff (4 AM rule) and week start",
    icon: "Clock",
  },
  keyboard: {
    label: "Keyboard & Shortcuts",
    description: "Navigation sequences and in-focus shortcuts",
    icon: "Keyboard",
  },
  notificationsSound: {
    label: "Audio & Alerts",
    description: "Chimes, notifications, and sound defaults",
    icon: "Volume2",
  },
  data: {
    label: "Data & Storage",
    description: "Export sessions, clear cache, and backups",
    icon: "Database",
  },
  accountSecurity: {
    label: "Account & Security",
    description: "PIN protection and session security",
    icon: "Shield",
  },
  about: {
    label: "About",
    description: "Version, docs, and credits",
    icon: "Info",
  },
};

export const DEFAULT_SETTINGS: LuminaSettings = {
  schemaVersion: 1,
  theme: "system",
  reduceMotion: false,
  compactDensity: false,
  pomodoroFocusDuration: 25,
  pomodoroShortBreakDuration: 5,
  pomodoroLongBreakDuration: 15,
  pomodoroRoundsBeforeLongBreak: 4,
  ultradianFocusDuration: 90,
  ultradianBreakDuration: 20,
  autoAdvanceTimer: false,
  soundDefault: "none",
  soundVolume: 50,
  soundFollowsTimer: true,
  playAmbientOnlyInSession: false,
  alertChime: true,
  chimePreset: "school_bell",
  flowAlertIntervalMinutes: 45,
  alertTabCountdown: true,
  alertSystemNotification: true,
  dailyFocusGoalMinutes: 120,
  weeklyFocusGoalMinutes: 600,
  defaultSubject: "other",
  minSessionDurationSeconds: 60,
  defaultTaskDuration: 30,
  finishedTaskHistoryLimit: 15,
  showCapacityBar: true,
  sleepBlockEnabled: true,
  sleepBlockStart: "23:00",
  sleepBlockEnd: "07:00",
  lateNightCutoffHour: 4,
  draftAutoSaveIntervalMs: 2000,
  dayBoundaryHour: 4,
  weekStartsOn: "monday",
  timeFormat: "12h",
  enableShortcuts: true,
  keyboardBindings: Object.fromEntries(REMAPPABLE_SHORTCUTS.map(s => [s.id, s.key])),
  sequenceTimeoutMs: 900,
  shiftFToggleFocus: true,
  soundEnabled: true,
  notificationsEnabled: true,
  // Plan 2: Smart Capture Grammar
  symbolDate: "@",
  symbolDuration: "~",
  symbolCategory: "#",
  symbolSegment: ">",
  symbolPriority: "!",
  symbolRecurrence: "^",
  // Plan 2: Day Lifecycle
  autoPromptStartDay: true,
  defaultTriageAction: "carry",
  topPrioritiesCount: 3,
  enableHabitsV2: true,
};

export const SETTINGS_REGISTRY: SettingDefinition[] = [
  // ── Appearance ────────────────────────────────────────────────────────
  {
    id: "theme",
    category: "appearance",
    label: "Color Theme",
    description: "Choose between light mode, dark mode, or match system theme.",
    type: "select",
    defaultValue: "system",
    options: [
      { value: "system", label: "System Default" },
      { value: "dark", label: "Dark Mode (Deep violet)" },
      { value: "light", label: "Light Mode" },
    ],
  },
  {
    id: "reduceMotion",
    category: "appearance",
    label: "Reduce Motion",
    description: "Minimizes transitions and micro-animations throughout Karmyatra.",
    type: "boolean",
    defaultValue: false,
  },
  {
    id: "compactDensity",
    category: "appearance",
    label: "Compact Layout",
    description: "Uses denser spacing and tighter list views for smaller screens.",
    type: "boolean",
    defaultValue: false,
  },

  // ── Focus ─────────────────────────────────────────────────────────────
  {
    id: "pomodoroFocusDuration",
    category: "focus",
    label: "Pomodoro Focus Duration",
    description: "Standard focus block in minutes.",
    type: "number",
    defaultValue: 25,
    min: 5,
    max: 120,
    step: 5,
    unit: "mins",
  },
  {
    id: "pomodoroShortBreakDuration",
    category: "focus",
    label: "Pomodoro Short Break",
    description: "Short rest duration after each round.",
    type: "number",
    defaultValue: 5,
    min: 1,
    max: 30,
    step: 1,
    unit: "mins",
  },
  {
    id: "pomodoroLongBreakDuration",
    category: "focus",
    label: "Pomodoro Long Break",
    description: "Extended recovery after N rounds.",
    type: "number",
    defaultValue: 15,
    min: 5,
    max: 60,
    step: 5,
    unit: "mins",
  },
  {
    id: "pomodoroRoundsBeforeLongBreak",
    category: "focus",
    label: "Rounds Before Long Break",
    description: "How many focus rounds to complete before taking a long break.",
    type: "number",
    defaultValue: 4,
    min: 2,
    max: 8,
    step: 1,
    unit: "rounds",
  },
  {
    id: "ultradianFocusDuration",
    category: "focus",
    label: "Ultradian Sprint Duration",
    description: "Deep work sprint duration (based on 90-min biological ultradian rhythms).",
    type: "number",
    defaultValue: 90,
    min: 45,
    max: 150,
    step: 15,
    unit: "mins",
  },
  {
    id: "ultradianBreakDuration",
    category: "focus",
    label: "Ultradian Recovery Duration",
    description: "Rest and rejuvenation time following an ultradian sprint.",
    type: "number",
    defaultValue: 20,
    min: 10,
    max: 60,
    step: 5,
    unit: "mins",
  },
  {
    id: "autoAdvanceTimer",
    category: "focus",
    label: "Auto-advance Phases",
    description: "Automatically start break or next focus round when countdown completes.",
    type: "boolean",
    defaultValue: false,
  },
  {
    id: "dailyFocusGoalMinutes",
    category: "focus",
    label: "Daily Focus Goal",
    description: "Target focused minutes per day for streak and progress rings.",
    type: "number",
    defaultValue: 120,
    min: 15,
    max: 720,
    step: 15,
    unit: "mins",
  },
  {
    id: "weeklyFocusGoalMinutes",
    category: "focus",
    label: "Weekly Focus Goal",
    description: "Target focused minutes per week.",
    type: "number",
    defaultValue: 600,
    min: 60,
    max: 3600,
    step: 60,
    unit: "mins",
  },
  {
    id: "defaultSubject",
    category: "focus",
    label: "Default Focus Category",
    description: "Default category tag applied to new focus sessions.",
    type: "select",
    defaultValue: "other",
    options: [
      { value: "other", label: "General" },
      { value: "work", label: "Work" },
      { value: "learning", label: "Learning" },
      { value: "personal", label: "Personal" },
    ],
  },
  {
    id: "minSessionDurationSeconds",
    category: "focus",
    label: "Minimum Logged Duration",
    description: "Sessions shorter than this threshold (e.g. accidental starts) are discarded.",
    type: "number",
    defaultValue: 60,
    min: 10,
    max: 300,
    step: 10,
    unit: "seconds",
    isAdvanced: true,
  },
  {
    id: "soundDefault",
    category: "focus",
    label: "Default Background Audio",
    description: "Procedural soundscape generator for focus.",
    type: "select",
    defaultValue: "none",
    options: [
      { value: "none", label: "None (Silent)" },
      { value: "white", label: "White Noise (Uniform spectral density)" },
      { value: "pink", label: "Pink Noise (Deep waterfall frequency)" },
      { value: "brown", label: "Brown Noise (Warm deep rumble)" },
      { value: "binaural_alpha", label: "Binaural Alpha (10 Hz Relaxed Focus)" },
      { value: "binaural_theta", label: "Binaural Theta (6 Hz Deep Flow)" },
      { value: "binaural_gamma", label: "Binaural Gamma (40 Hz Peak Concentration)" },
      { value: "isochronic_focus", label: "Isochronic Tone (Pulsed Attention)" },
    ],
  },
  {
    id: "soundVolume",
    category: "focus",
    label: "Audio Volume",
    description: "Playback volume for ambient sounds and tones.",
    type: "number",
    defaultValue: 50,
    min: 0,
    max: 100,
    step: 5,
    unit: "%",
    isPerDevice: true,
  },
  {
    id: "soundFollowsTimer",
    category: "focus",
    label: "Silence Audio on Breaks",
    description: "Mutes background noise and tones automatically during rest phases.",
    type: "boolean",
    defaultValue: true,
  },
  {
    id: "playAmbientOnlyInSession",
    category: "focus",
    label: "Play Ambient Sound Only in Session",
    description: "When enabled, background ambient sounds automatically play when a focus session starts and stop when paused or resting.",
    type: "boolean",
    defaultValue: false,
  },
  {
    id: "alertChime",
    category: "focus",
    label: "Audio Bell Chime",
    description: "Plays a chime bell when a session or break completes.",
    type: "boolean",
    defaultValue: true,
  },
  {
    id: "chimePreset",
    category: "focus",
    label: "Bell Chime Sound Preset",
    description: "Choose the sound style for phase completions and break alerts.",
    type: "select",
    defaultValue: "school_bell",
    options: [
      { value: "school_bell", label: "School Bell Chime (3-4 Strikes)" },
      { value: "singing_bowl", label: "Tibetan Singing Bowl Chord" },
      { value: "zen_gong", label: "Zen Deep Gong" },
      { value: "digital_chime", label: "Modern Digital Chime" },
    ],
  },
  {
    id: "flowAlertIntervalMinutes",
    category: "focus",
    label: "Flow State Milestone Alert",
    description: "Minutes of continuous focus before playing an optional reminder chime in Flow State (0 = Off).",
    type: "number",
    defaultValue: 45,
    min: 0,
    max: 180,
    step: 15,
    unit: "mins",
  },
  {
    id: "alertTabCountdown",
    category: "focus",
    label: "Tab Title Countdown",
    description: "Shows time remaining and phase in browser tab title.",
    type: "boolean",
    defaultValue: true,
  },
  {
    id: "alertSystemNotification",
    category: "focus",
    label: "System Notifications",
    description: "Triggers a browser desktop notification when timer finishes.",
    type: "boolean",
    defaultValue: true,
  },

  // ── Planner & Tasks ───────────────────────────────────────────────────
  {
    id: "defaultTaskDuration",
    category: "plannerTasks",
    label: "Default Task Estimate",
    description: "Suggested minutes when creating a new task.",
    type: "number",
    defaultValue: 30,
    min: 5,
    max: 180,
    step: 5,
    unit: "mins",
  },
  {
    id: "finishedTaskHistoryLimit",
    category: "plannerTasks",
    label: "Finished Tasks History Limit",
    description: "Number of recently completed tasks visible in the history panel.",
    type: "number",
    defaultValue: 15,
    min: 5,
    max: 100,
    step: 5,
  },
  {
    id: "showCapacityBar",
    category: "plannerTasks",
    label: "Show Segment Capacity Bar",
    description: "Visual meter comparing planned task minutes against segment duration.",
    type: "boolean",
    defaultValue: true,
  },
  {
    id: "sleepBlockEnabled",
    category: "plannerTasks",
    label: "Auto-add Daily Sleep Block",
    description: "Automatically places a Sleep segment on new unvisited calendar days.",
    type: "boolean",
    defaultValue: true,
  },
  {
    id: "sleepBlockStart",
    category: "plannerTasks",
    label: "Sleep Block Start Time",
    description: "Default bedtime in 24h format (e.g. 23:00).",
    type: "string",
    defaultValue: "23:00",
  },
  {
    id: "sleepBlockEnd",
    category: "plannerTasks",
    label: "Sleep Block End Time",
    description: "Default wake-up time in 24h format (e.g. 07:00).",
    type: "string",
    defaultValue: "07:00",
  },

  // ── Journal ───────────────────────────────────────────────────────────
  {
    id: "lateNightCutoffHour",
    category: "journal",
    label: "Late-night Journal Cutoff",
    description: "Hours past midnight (0 to 4 AM) where reflection drafts attribute to the previous day.",
    type: "number",
    defaultValue: 4,
    min: 0,
    max: 6,
    step: 1,
    unit: "AM",
  },
  {
    id: "draftAutoSaveIntervalMs",
    category: "journal",
    label: "Draft Auto-save Delay",
    description: "Debounce delay for saving reflections to local cache.",
    type: "number",
    defaultValue: 2000,
    min: 500,
    max: 10000,
    step: 500,
    unit: "ms",
    isAdvanced: true,
  },

  // ── Day & Time ────────────────────────────────────────────────────────
  {
    id: "dayBoundaryHour",
    category: "dayTime",
    label: "Day Boundary Hour",
    description: "Focus sessions before this hour (default 4 AM) count towards the prior calendar date.",
    type: "number",
    defaultValue: 4,
    min: 0,
    max: 6,
    step: 1,
    unit: "AM",
    badge: "Rule 11/28",
  },
  {
    id: "weekStartsOn",
    category: "dayTime",
    label: "First Day of the Week",
    description: "Controls calendar layouts and weekly focus streak calculations.",
    type: "select",
    defaultValue: "monday",
    options: [
      { value: "monday", label: "Monday" },
      { value: "sunday", label: "Sunday" },
    ],
  },
  {
    id: "timeFormat",
    category: "dayTime",
    label: "Time Format",
    description: "Display times in 12-hour (am/pm) or 24-hour style.",
    type: "select",
    defaultValue: "12h",
    options: [
      { value: "12h", label: "12-Hour (e.g. 2:30 PM)" },
      { value: "24h", label: "24-Hour (e.g. 14:30)" },
    ],
  },

  // ── Keyboard ──────────────────────────────────────────────────────────
  {
    id: "enableShortcuts",
    category: "keyboard",
    label: "Enable Keyboard Shortcuts",
    description: "Turn on app-wide hotkeys (Shift+F for Focus, g sequences, and in-timer controls).",
    type: "boolean",
    defaultValue: true,
  },
  {
    id: "sequenceTimeoutMs",
    category: "keyboard",
    label: "Shortcut Sequence Timeout",
    description: "Milliseconds the g key stays armed waiting for the target tab key.",
    type: "number",
    defaultValue: 900,
    min: 300,
    max: 3000,
    step: 100,
    unit: "ms",
    isAdvanced: true,
  },
  {
    id: "shiftFToggleFocus",
    category: "keyboard",
    label: "Shift+F Toggle Focus",
    description: "Press Shift+F anywhere to open Focus, and press again to return back.",
    type: "boolean",
    defaultValue: true,
  },

  // ── Notifications & Sound ─────────────────────────────────────────────
  {
    id: "soundEnabled",
    category: "notificationsSound",
    label: "Master Sound Toggle",
    description: "Enables or disables all audio feedback (ambient noise, tones, chimes).",
    type: "boolean",
    defaultValue: true,
  },
  {
    id: "notificationsEnabled",
    category: "notificationsSound",
    label: "Master Notifications Toggle",
    description: "Allows system browser desktop notifications when focus phases end.",
    type: "boolean",
    defaultValue: true,
  },
];

export function validateSettingValue(def: SettingDefinition, val: unknown): unknown {
  if (val === undefined || val === null) return def.defaultValue;
  if (def.type === "boolean") return Boolean(val);
  if (def.type === "number") {
    const num = Number(val);
    if (isNaN(num)) return def.defaultValue;
    if (def.min !== undefined && num < def.min) return def.min;
    if (def.max !== undefined && num > def.max) return def.max;
    return num;
  }
  if (def.type === "select" && def.options) {
    const matches = def.options.some((o) => o.value === val);
    return matches ? val : def.defaultValue;
  }
  return String(val);
}

export function sanitizeSettings(raw: Partial<LuminaSettings> | null | undefined): LuminaSettings {
  const result = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== "object") return result;

  for (const def of SETTINGS_REGISTRY) {
    const key = def.id as keyof LuminaSettings;
    if (key in raw) {
      (result as any)[key] = validateSettingValue(def, (raw as any)[key]);
    }
  }
  if (raw.keyboardBindings && typeof raw.keyboardBindings === 'object' && !Array.isArray(raw.keyboardBindings)) {
    result.keyboardBindings = { ...DEFAULT_SETTINGS.keyboardBindings };
    for (const [id, value] of Object.entries(raw.keyboardBindings)) {
      if (id in result.keyboardBindings && typeof value === 'string' && value.length < 80) result.keyboardBindings[id] = value;
    }
  }
  return result;
}
