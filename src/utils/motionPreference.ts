import { safeJsonParse } from '@/lib/safeJson';

/** Restore the requested UI motion once; later device preferences remain authoritative. */
export function restoreMotionPreference(storage: Pick<Storage, 'getItem' | 'setItem'>, uid: string): false | undefined {
  const owner = uid || 'device';
  const marker = `karmyatra:motion-restored:v2:${owner}`;
  if (storage.getItem(marker) === 'done') return undefined;
  const key = `karmyatra:device-settings:v1:${owner}`;
  const value = safeJsonParse<unknown>(storage.getItem(key), { fallback: null });
  const previous: Record<string, unknown> =
    value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  storage.setItem(key, JSON.stringify({ ...previous, reduceMotion: false }));
  storage.setItem(marker, 'done');
  return false;
}
