type IdleStorage = Pick<Storage, 'getItem' | 'setItem'>;
const memory = new Map<string, number>();
export const UNTRACKED_IDLE_CHANGED = 'karmyatra:untracked-idle-changed';
export const untrackedIdleKey = (uid: string) => `karmyatra:untracked-idle-since:v1:${uid}`;

/** A restored paused timer has tracked time only if it actually ran. */
export function untrackedActivityBoundary(active: {
  status: string; lastTickAt: number; elapsedSeconds: number;
  completedFocusCycles?: number; completedBreakCycles?: number;
} | null, records: readonly { endedAt: string }[], now = Date.now()): number {
  let boundary = active?.status === 'paused' &&
    (active.elapsedSeconds > 0 || (active.completedFocusCycles ?? 0) > 0 || (active.completedBreakCycles ?? 0) > 0)
    ? active.lastTickAt : 0;
  if (!Number.isFinite(boundary) || boundary > now) boundary = 0;
  for (const record of records) {
    const end = Date.parse(record.endedAt);
    if (Number.isFinite(end) && end <= now) boundary = Math.max(boundary, end);
  }
  return boundary;
}

/** Restore the same baseline across refreshes; malformed/future values start fresh. */
export function readUntrackedIdleSince(uid: string, now = Date.now(), storage?: IdleStorage): number {
  const key = untrackedIdleKey(uid);
  let value = memory.get(key);
  try {
    const raw = (storage ?? localStorage).getItem(key);
    if (raw !== null) value = Number(raw);
  } catch { /* Restricted storage can still keep the reminder alive in memory. */ }
  if (value === undefined || !Number.isFinite(value) || value <= 0 || value > now) value = now;
  memory.set(key, value);
  try { (storage ?? localStorage).setItem(key, String(value)); } catch { /* In-memory fallback. */ }
  return value;
}

/** Consumed or tracked time only advances the boundary, so late saves cannot undo dismissals. */
export function advanceUntrackedIdleSince(uid: string, boundary: number, now = Date.now(), storage?: IdleStorage): number {
  const previous = readUntrackedIdleSince(uid, now, storage);
  const next = Number.isFinite(boundary) && boundary > 0 && boundary <= now ? Math.max(previous, boundary) : previous;
  memory.set(untrackedIdleKey(uid), next);
  try { (storage ?? localStorage).setItem(untrackedIdleKey(uid), String(next)); } catch { /* In-memory fallback. */ }
  if (next !== previous && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(UNTRACKED_IDLE_CHANGED, { detail: { uid } }));
  }
  return next;
}
