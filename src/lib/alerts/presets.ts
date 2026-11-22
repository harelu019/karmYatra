export interface AlertSoundOption {
  value: string;
  label: string;
  description?: string;
}

export interface AlarmToneNote {
  offset: number;
  duration: number;
  freq: number;
  overtoneRatio?: number;
  wave?: OscillatorType;
  gain?: number;
}

export interface AlarmTonePattern {
  loopIntervalMs: number;
  notes: AlarmToneNote[];
}

export const CHIME_PRESET_OPTIONS: AlertSoundOption[] = [
  { value: "school_bell", label: "School Bell Chime (3-4 Strikes)" },
  { value: "singing_bowl", label: "Tibetan Singing Bowl Chord" },
  { value: "zen_gong", label: "Zen Deep Gong" },
  { value: "digital_chime", label: "Modern Digital Chime" },
];

export const DEFAULT_ALARM_PRESET = "sunrise_arpeggio";

export const ALARM_PRESET_OPTIONS: AlertSoundOption[] = [
  { value: "sunrise_arpeggio", label: "Sunrise Arpeggio" },
  { value: "classic_radar", label: "Radar Pulse" },
  { value: "beacon_chime", label: "Horizon Beacon" },
  { value: "digital_alarm", label: "Classic Digital Beep" },
  { value: "marimba_wake", label: "Marimba Cascade" },
  { value: "urgent_siren", label: "Twin-Bell Ring" },
];

export const ALARM_RINGTONE_PATTERNS: Record<string, AlarmTonePattern> = {
  sunrise_arpeggio: {
    loopIntervalMs: 2400,
    notes: [
      { offset: 0.0, duration: 0.55, freq: 523.25, overtoneRatio: 2.0, wave: "sine", gain: 0.25 },
      { offset: 0.22, duration: 0.55, freq: 659.25, overtoneRatio: 2.0, wave: "sine", gain: 0.25 },
      { offset: 0.44, duration: 0.6, freq: 783.99, overtoneRatio: 2.0, wave: "sine", gain: 0.27 },
      { offset: 0.66, duration: 0.8, freq: 987.77, overtoneRatio: 2.0, wave: "sine", gain: 0.28 },
      { offset: 0.9, duration: 0.95, freq: 1046.5, wave: "sine", gain: 0.24 },
    ],
  },
  classic_radar: {
    loopIntervalMs: 2000,
    notes: [
      { offset: 0.0, duration: 0.16, freq: 1046.5, overtoneRatio: 1.5, wave: "triangle", gain: 0.3 },
      { offset: 0.2, duration: 0.16, freq: 1046.5, overtoneRatio: 1.5, wave: "triangle", gain: 0.3 },
      { offset: 0.4, duration: 0.22, freq: 1046.5, overtoneRatio: 1.5, wave: "triangle", gain: 0.32 },
      { offset: 0.88, duration: 0.16, freq: 1046.5, overtoneRatio: 1.5, wave: "triangle", gain: 0.28 },
      { offset: 1.08, duration: 0.24, freq: 1046.5, overtoneRatio: 1.5, wave: "triangle", gain: 0.3 },
    ],
  },
  beacon_chime: {
    loopIntervalMs: 2200,
    notes: [
      { offset: 0.0, duration: 0.34, freq: 880.0, overtoneRatio: 2.0, wave: "sine", gain: 0.27 },
      { offset: 0.38, duration: 0.34, freq: 659.25, overtoneRatio: 2.0, wave: "sine", gain: 0.25 },
      { offset: 0.78, duration: 0.34, freq: 880.0, overtoneRatio: 2.0, wave: "sine", gain: 0.27 },
      { offset: 1.16, duration: 0.44, freq: 659.25, overtoneRatio: 2.0, wave: "sine", gain: 0.25 },
    ],
  },
  digital_alarm: {
    loopIntervalMs: 1900,
    notes: [
      { offset: 0.0, duration: 0.1, freq: 1318.51, wave: "triangle", gain: 0.28 },
      { offset: 0.15, duration: 0.1, freq: 1318.51, wave: "triangle", gain: 0.28 },
      { offset: 0.3, duration: 0.1, freq: 1318.51, wave: "triangle", gain: 0.28 },
      { offset: 0.45, duration: 0.12, freq: 1318.51, wave: "triangle", gain: 0.3 },
      { offset: 0.92, duration: 0.1, freq: 1318.51, wave: "triangle", gain: 0.26 },
      { offset: 1.07, duration: 0.1, freq: 1318.51, wave: "triangle", gain: 0.26 },
      { offset: 1.22, duration: 0.1, freq: 1318.51, wave: "triangle", gain: 0.26 },
      { offset: 1.37, duration: 0.14, freq: 1318.51, wave: "triangle", gain: 0.28 },
    ],
  },
  marimba_wake: {
    loopIntervalMs: 2300,
    notes: [
      { offset: 0.0, duration: 0.38, freq: 587.33, overtoneRatio: 3.98, wave: "sine", gain: 0.27 },
      { offset: 0.18, duration: 0.38, freq: 739.99, overtoneRatio: 3.98, wave: "sine", gain: 0.27 },
      { offset: 0.36, duration: 0.42, freq: 880.0, overtoneRatio: 3.98, wave: "sine", gain: 0.29 },
      { offset: 0.56, duration: 0.52, freq: 1174.66, overtoneRatio: 2.0, wave: "sine", gain: 0.3 },
      { offset: 0.84, duration: 0.62, freq: 880.0, overtoneRatio: 2.0, wave: "sine", gain: 0.26 },
    ],
  },
  urgent_siren: {
    loopIntervalMs: 2100,
    notes: [
      { offset: 0.0, duration: 0.17, freq: 987.77, overtoneRatio: 2.4, wave: "triangle", gain: 0.28 },
      { offset: 0.13, duration: 0.17, freq: 830.61, overtoneRatio: 2.4, wave: "triangle", gain: 0.28 },
      { offset: 0.26, duration: 0.17, freq: 987.77, overtoneRatio: 2.4, wave: "triangle", gain: 0.28 },
      { offset: 0.39, duration: 0.17, freq: 830.61, overtoneRatio: 2.4, wave: "triangle", gain: 0.28 },
      { offset: 0.52, duration: 0.17, freq: 987.77, overtoneRatio: 2.4, wave: "triangle", gain: 0.28 },
      { offset: 0.65, duration: 0.17, freq: 830.61, overtoneRatio: 2.4, wave: "triangle", gain: 0.28 },
      { offset: 0.82, duration: 0.52, freq: 987.77, overtoneRatio: 2.0, wave: "sine", gain: 0.26 },
    ],
  },
};

export function isAlarmPreset(preset: string | undefined): boolean {
  return Boolean(preset && preset in ALARM_RINGTONE_PATTERNS);
}
