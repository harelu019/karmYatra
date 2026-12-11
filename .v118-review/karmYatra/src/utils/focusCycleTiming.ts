import type { ActiveFocusSession, FocusPhase } from '@/types/focus';
import type { LuminaSettings } from '@/types/settings';

export type FocusCycleSettings = Pick<LuminaSettings, 'pomodoroFocusDuration' | 'pomodoroShortBreakDuration' |
  'pomodoroLongBreakDuration' | 'pomodoroRoundsBeforeLongBreak' | 'ultradianFocusDuration' | 'ultradianBreakDuration'>;

type Cycle = Pick<ActiveFocusSession, 'mode' | 'round' | 'focusDurationOverrideSeconds' | 'breakDurationOverrideSeconds'>;

export function focusCycleSeconds(cycle: Cycle, settings: FocusCycleSettings): number {
  return cycle.focusDurationOverrideSeconds ??
    (cycle.mode === 'ultradian' ? settings.ultradianFocusDuration : settings.pomodoroFocusDuration) * 60;
}

export function breakAfterFocus(cycle: Cycle, settings: FocusCycleSettings): {
  phase: Exclude<FocusPhase, 'focus'>; seconds: number; nextRound: number;
} | null {
  if (cycle.mode === 'flow') return null;
  if (cycle.mode === 'ultradian') return {
    phase: 'recovery', seconds: cycle.breakDurationOverrideSeconds ?? settings.ultradianBreakDuration * 60, nextRound: cycle.round,
  };
  if (cycle.round >= settings.pomodoroRoundsBeforeLongBreak) return {
    phase: 'longBreak', seconds: settings.pomodoroLongBreakDuration * 60, nextRound: 1,
  };
  return {
    phase: 'shortBreak', seconds: cycle.breakDurationOverrideSeconds ?? settings.pomodoroShortBreakDuration * 60, nextRound: cycle.round + 1,
  };
}
