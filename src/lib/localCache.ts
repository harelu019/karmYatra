// ── Lumina Local Cache ──────────────────────────────────────────────
// Stores per-user data in localStorage so the app loads instantly for
// returning users. Keyed by uid so switching accounts never shows
// stale data from a previous user.
//
// Usage:
//   localCache.set(uid, 'reflections', [...])
//   localCache.get(uid, 'reflections')   // returns [] if empty/missing
//   localCache.clear(uid)                // called on sign-out

export type CacheKey = 'reflections' | 'goals';

interface CacheEnvelope<T> {
  uid: string;
  data: T;
  savedAt: number;
}

function storageKey(uid: string, key: CacheKey): string {
  return `lumina:${uid}:${key}`;
}

function set<T>(uid: string, key: CacheKey, data: T): void {
  try {
    const envelope: CacheEnvelope<T> = { uid, data, savedAt: Date.now() };
    localStorage.setItem(storageKey(uid, key), JSON.stringify(envelope));
  } catch {
    // Storage full or private-browsing — silently ignore
  }
}

function get<T>(uid: string, key: CacheKey): T | null {
  try {
    const raw = localStorage.getItem(storageKey(uid, key));
    if (!raw) return null;
    const envelope = JSON.parse(raw) as CacheEnvelope<T>;
    // Guard: make sure the stored uid matches (safety net)
    if (envelope.uid !== uid) return null;
    return envelope.data;
  } catch {
    return null;
  }
}

// Clear all cache keys for a specific user (called on sign-out)
function clear(uid: string): void {
  const keys: CacheKey[] = ['reflections', 'goals'];
  keys.forEach((k) => {
    try { localStorage.removeItem(storageKey(uid, k)); } catch { /* ignore */ }
  });
}

// Read the cached uid stored separately so AuthContext can bootstrap
// instantly without waiting for Firebase's onAuthStateChanged round-trip
const AUTH_KEY = 'lumina:cachedUid';

function getCachedUid(): string | null {
  try { return localStorage.getItem(AUTH_KEY); } catch { return null; }
}

function setCachedUid(uid: string): void {
  try { localStorage.setItem(AUTH_KEY, uid); } catch { /* ignore */ }
}

function clearCachedUid(): void {
  try { localStorage.removeItem(AUTH_KEY); } catch { /* ignore */ }
}

export const localCache = { set, get, clear, getCachedUid, setCachedUid, clearCachedUid };
