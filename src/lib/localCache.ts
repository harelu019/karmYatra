// ── Karmyatra Local Cache ──────────────────────────────────────────────
// Stores per-user data in localStorage so the app loads instantly for
// returning users. Keyed by uid so switching accounts never shows
// stale data from a previous user.
//
// Usage:
//   localCache.set(uid, 'reflections', [...])
//   localCache.get(uid, 'reflections')   // returns [] if empty/missing
//   localCache.clear(uid)                // called on sign-out

export type CacheKey =
  | 'reflections'
  | 'goals'
  | 'promises'
  | 'analysisReports'
  | 'checkIns'
  | 'userPreferences'
  | 'habitTemplates'
  | 'segmentTasks'
  | 'focusSessions'
  | 'focusSettings'
  | 'focusActiveSession'
  | 'categories'
  | 'dayRecords'
  | 'taskTemplates'
  | `habits:${string}`;

interface CacheEnvelope<T> {
  uid: string;
  data: T;
  savedAt: number;
}

const ALL_KEYS: CacheKey[] = [
  'reflections',
  'goals',
  'promises',
  'analysisReports',
  'checkIns',
  'userPreferences',
  'habitTemplates',
  'segmentTasks',
  'focusSessions',
  'focusSettings',
  'focusActiveSession',
  'categories',
  'dayRecords',
  'taskTemplates',
];
const QUOTA_LIMIT = 5 * 1024 * 1024; // 5MB in characters/bytes

function storageKey(uid: string, key: CacheKey): string {
  return `lumina:${uid}:${key}`;
}

function getCacheSize(uid: string): number {
  let totalSize = 0;
  try {
    const prefix = `lumina:${uid}:`;
    Object.keys(localStorage).forEach((key) => {
      if (!key.startsWith(prefix)) return;
      const item = localStorage.getItem(key);
      if (item) totalSize += item.length;
    });
  } catch {
    // Ignore
  }
  return totalSize;
}

function set<T>(uid: string, key: CacheKey, data: T): void {
  try {
    const envelope: CacheEnvelope<T> = { uid, data, savedAt: Date.now() };
    localStorage.setItem(storageKey(uid, key), JSON.stringify(envelope));

    // Warn if user cache size exceeds 5MB
    const currentSize = getCacheSize(uid);
    if (currentSize > QUOTA_LIMIT) {
      console.warn(
        `[Karmyatra Cache Warning] Cache size for user ${uid} exceeds 5MB quota limit (${(currentSize / (1024 * 1024)).toFixed(2)}MB).`
      );
    }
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
  ALL_KEYS.forEach((k) => {
    try { localStorage.removeItem(storageKey(uid, k)); } catch { /* ignore */ }
  });
  // Per-day `habits:${dateId}` keys and journal drafts (including the
  // date-scoped `journal-draft:${date}` keys used for late-night / previous-day
  // journaling) are dynamic and not part of ALL_KEYS — sweep them separately
  // so they don't linger in localStorage indefinitely after sign-out.
  try {
    const habitsPrefix = `lumina:${uid}:habits:`;
    const draftPrefix = `lumina:${uid}:journal-draft`;
    Object.keys(localStorage)
      .filter((key) => key.startsWith(habitsPrefix) || key.startsWith(draftPrefix))
      .forEach((key) => {
        try { localStorage.removeItem(key); } catch { /* ignore */ }
      });
  } catch {
    // Ignore
  }
}

// Clear all cache keys for all users
function clearAllCache(): void {
  try {
    Object.keys(localStorage).forEach((key) => {
      if (key.startsWith('lumina:')) {
        localStorage.removeItem(key);
      }
    });
  } catch {
    // Ignore
  }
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

export const localCache = { set, get, clear, clearAllCache, getCacheSize, getCachedUid, setCachedUid, clearCachedUid };
