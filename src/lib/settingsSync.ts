import type { LuminaSettings } from '@/types/settings';

export const deviceSettingKeys = [
  'reduceMotion', 'performanceMode', 'unloadInactiveTabs', 'colorfulBackgroundMode', 'transparentSurfaces',
  'neumorphism', 'preloadCommonScreens', 'launchAtStartup', 'startMinimized',
  'showSystemTray', 'closeToTray', 'globalQuickCaptureShortcut', 'backupReminderEnabled',
  'zenBlackoutEnabled', 'immersionFullscreen',
] as const satisfies ReadonlyArray<keyof LuminaSettings>;

const deviceKeys = new Set<string>(deviceSettingKeys);
const isMap = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

// Firestore merges maps recursively. Include explicit deletions so resetting a
// shortcut also removes its old override without rewriting unrelated settings.
function changedFields(before: Record<string, unknown>, after: Record<string, unknown>, remove: () => unknown) {
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(before)) {
    if (!(key in after)) patch[key] = remove();
  }
  for (const [key, value] of Object.entries(after)) {
    const old = before[key];
    if (Object.is(old, value)) continue;
    if (isMap(value) && isMap(old)) {
      const nested = changedFields(old, value, remove);
      if (Object.keys(nested).length) patch[key] = nested;
    } else if (!Array.isArray(value) || JSON.stringify(old) !== JSON.stringify(value)) {
      patch[key] = value;
    }
  }
  return patch;
}

export function accountSettingsPatch(before: Partial<LuminaSettings>, after: Partial<LuminaSettings>, remove: () => unknown) {
  const accountFields = (settings: Partial<LuminaSettings>) =>
    Object.fromEntries(Object.entries(settings).filter(([key]) => !deviceKeys.has(key)));
  return changedFields(accountFields(before), accountFields(after), remove);
}
