import type { LuminaSettings } from '../types/settings';

/** Low resource mode temporarily suppresses the effect, preserving the preference. */
export function isNeumorphismEnabled(settings: Pick<LuminaSettings, 'neumorphism' | 'performanceMode'>): boolean {
  return settings.neumorphism && !settings.performanceMode;
}
