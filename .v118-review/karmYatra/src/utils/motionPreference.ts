/** Restore the requested UI motion once; later device preferences remain authoritative. */
export function restoreMotionPreference(storage: Pick<Storage, 'getItem' | 'setItem'>, uid: string): false | undefined {
  const owner = uid || 'device';
  const marker = `karmyatra:motion-restored:v2:${owner}`;
  if (storage.getItem(marker) === 'done') return undefined;
  const key = `karmyatra:device-settings:v1:${owner}`;
  let previous: Record<string, unknown> = {};
  try { const value = JSON.parse(storage.getItem(key) || '{}'); if (value && typeof value === 'object' && !Array.isArray(value)) previous = value; } catch { /* Repair only the motion preference in an invalid optional cache. */ }
  storage.setItem(key, JSON.stringify({ ...previous, reduceMotion: false }));
  storage.setItem(marker, 'done');
  return false;
}
