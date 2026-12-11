import type { LuminaSettings } from '@/types/settings';
import { quietHoursEnd } from '@/utils/taskReminders';

export const ALERT_CATEGORIES = ['focus', 'cycleBreak', 'breakCountdown', 'breakReminder', 'flow', 'task', 'calendar', 'routine', 'maintenance'] as const;
export type AlertCategory = typeof ALERT_CATEGORIES[number];
export interface AlertPolicyOverride {
  enabled?: boolean;
  soundMode?: 'silent' | 'chime' | 'alarm';
  volume?: number;
  rampSeconds?: 0 | 10 | 20 | 30 | 60;
  attention?: boolean;
  fullscreen?: boolean;
  graceMinutes?: number;
  privateBanner?: boolean;
  banner?: boolean;
  quietException?: boolean;
}
export type AlertCategoryPolicies = Partial<Record<AlertCategory, AlertPolicyOverride>>;

/** Validate persisted overrides without inventing new choices for existing users. */
export function sanitizeAlertPolicies(value: unknown): AlertCategoryPolicies {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: AlertCategoryPolicies = {};
  for (const category of ALERT_CATEGORIES) {
    const input = (value as Record<string, unknown>)[category];
    if (!input || typeof input !== 'object' || Array.isArray(input)) continue;
    const raw = input as Record<string, unknown>;
    const entry: AlertPolicyOverride = {};
    if (typeof raw.enabled === 'boolean') entry.enabled = raw.enabled;
    if (raw.soundMode === 'silent' || raw.soundMode === 'chime' || raw.soundMode === 'alarm') entry.soundMode = raw.soundMode;
    if (typeof raw.volume === 'number' && Number.isFinite(raw.volume)) entry.volume = Math.max(0, Math.min(1, raw.volume));
    if ([0, 10, 20, 30, 60].includes(raw.rampSeconds as number)) entry.rampSeconds = raw.rampSeconds as AlertPolicyOverride['rampSeconds'];
    if (typeof raw.graceMinutes === 'number' && Number.isFinite(raw.graceMinutes)) entry.graceMinutes = Math.max(0, Math.min(1440, raw.graceMinutes));
    for (const key of ['attention', 'fullscreen', 'privateBanner'] as const) if (typeof raw[key] === 'boolean') entry[key] = raw[key] as boolean;
    if (typeof raw.banner === 'boolean') entry.banner = raw.banner;
    if (typeof raw.quietException === 'boolean') entry.quietException = raw.quietException;
    if (Object.keys(entry).length) result[category] = entry;
  }
  return result;
}

/** Resolve consistently for each delivery attempt; in-app visibility is independent. */
export function resolveAlertPolicy(settings: LuminaSettings, category: AlertCategory, now: number, override?: AlertPolicyOverride) {
  const policy = { ...settings.alertCategoryPolicies?.[category], ...sanitizeAlertPolicies({ [category]: override })[category] };
  const enabled = policy.enabled !== false;
  const quietUntil = settings.quietHoursEnabled && !policy.quietException
    ? quietHoursEnd(now, settings.quietHoursStart, settings.quietHoursEnd) : null;
  const paused = settings.notificationsPaused && (category === 'task' || category === 'routine' || category === 'maintenance' || category === 'calendar');
  const suppressed = !enabled || paused || quietUntil !== null;
  const defaultChime = ['focus', 'cycleBreak', 'flow'].includes(category) && settings.alertChime;
  const volume = Math.max(0, Math.min(1, Number.isFinite(settings.alertVolume) ? settings.alertVolume / 100 : 1));
  const soundMode = !suppressed && !settings.alertSoundPaused && settings.soundEnabled ? (policy.soundMode ?? (defaultChime ? 'chime' : 'silent')) : 'silent';
  const sound = soundMode !== 'silent' && volume > 0;
  const focusCategory = ['focus','cycleBreak','flow'].includes(category);
  const bannerEnabled = policy.banner ?? (focusCategory ? (settings.alertSystemNotification ?? true) : true);
  const banner = !suppressed && settings.notificationsEnabled && bannerEnabled;
  return { enabled, sound, soundMode, volume, banner, bannerEnabled, quietUntil, paused, rampSeconds: policy.rampSeconds ?? 0, attention: policy.attention ?? (soundMode === 'alarm' || policy.fullscreen === true), fullscreen: policy.fullscreen ?? false, graceMinutes: policy.graceMinutes ?? 5, privateBanner: policy.privateBanner ?? false, quietHoursEnabled: settings.quietHoursEnabled, quietHoursStart: settings.quietHoursStart, quietHoursEnd: settings.quietHoursEnd, quietException: policy.quietException ?? false, reason: !enabled ? 'disabled' : paused ? 'paused' : quietUntil !== null ? 'quiet-hours' : null } as const;
}
