import { deviceStateStorage } from './storage/deviceState';

// ── karmyatra. Local Cache ──────────────────────────────────────────────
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
  | 'analysisHistory'
  | 'checkIns'
  | 'userPreferences'
  | 'kaalchakraSelection'
  | 'habitLibraryHistory'
  | 'habitTemplates'
  | 'segmentTasks'
  | 'chillSessions'
  | 'focusSessions'
  | 'focusSettings'
  | 'focusActiveSession'
  | 'categories'
  | 'dayRecords'
  | 'taskTemplates'
  | 'weeklyReviews'
  | 'dayChallenges'
  | `endDayDraft:${string}`
  | `habits:${string}`;

export interface CachedSession {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  isAnonymous: boolean;
  savedAt: number;
}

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
  'analysisHistory',
  'checkIns',
  'userPreferences',
  'kaalchakraSelection',
  'habitLibraryHistory',
  'habitTemplates',
  'segmentTasks',
  'focusSessions',
  'chillSessions',
  'focusSettings',
  'focusActiveSession',
  'categories',
  'dayRecords',
  'taskTemplates',
  'weeklyReviews',
  'dayChallenges',
];
// Bound parsed snapshots to avoid decoding large histories on every render.
// Comparing serialized values keeps reads aware of writes from other tabs.
const parsedValues = new Map<string, { raw: string; data: unknown }>();
const lastWrittenByKey = new Map<string, { ref: unknown; prefix: string }>();
const MAX_MEMOIZED_ENTRIES = 32;
let storageWarningShown = false;

interface PendingWriteEntry {
  uid: string;
  key: CacheKey;
  prefix: string;
  payload: string;
  data: unknown;
}

const pendingWrites = new Map<string, PendingWriteEntry>();
let flushIdleId: number | null = null;
let flushTimerId: ReturnType<typeof setTimeout> | null = null;

function canBatchBrowserWrites(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof localStorage !== 'undefined' &&
    typeof requestIdleCallback === 'function'
  );
}

function flushPendingWrites(): void {
  if (flushIdleId !== null && typeof cancelIdleCallback === 'function') {
    cancelIdleCallback(flushIdleId);
    flushIdleId = null;
  }
  if (flushTimerId !== null) {
    clearTimeout(flushTimerId);
    flushTimerId = null;
  }
  if (pendingWrites.size === 0 || typeof localStorage === 'undefined') return;
  const entries = [...pendingWrites.entries()];
  pendingWrites.clear();
  for (const [fullKey, entry] of entries) {
    try {
      const existing = localStorage.getItem(fullKey);
      if (existing?.startsWith(entry.prefix)) continue;
      localStorage.setItem(fullKey, entry.payload);
      if (parsedValues.size >= MAX_MEMOIZED_ENTRIES) parsedValues.delete(parsedValues.keys().next().value!);
      parsedValues.set(fullKey, { raw: entry.payload, data: entry.data });
    } catch {
      if (!storageWarningShown) {
        storageWarningShown = true;
        console.warn('[karmyatra.] Local cache unavailable. Workspace documents are stored separately in IndexedDB.');
      }
    }
  }
}

function schedulePendingFlush(): void {
  if (flushIdleId !== null || flushTimerId !== null) return;
  if (typeof requestIdleCallback === 'function') {
    flushIdleId = requestIdleCallback(
      () => {
        flushIdleId = null;
        flushPendingWrites();
      },
      { timeout: 600 },
    );
  } else {
    flushTimerId = setTimeout(() => {
      flushTimerId = null;
      flushPendingWrites();
    }, 150);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushPendingWrites);
  window.addEventListener('beforeunload', flushPendingWrites);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushPendingWrites();
    });
  }
  window.addEventListener('storage', (event: StorageEvent) => {
    if (!event.key) {
      parsedValues.clear();
      lastWrittenByKey.clear();
      return;
    }
    parsedValues.delete(event.key);
    lastWrittenByKey.delete(event.key);
  });
}

function storageKey(uid: string, key: CacheKey): string {
  return `lumina:${uid}:${key}`;
}

function listLocalStorageKeys(): string[] {
  const keys: string[] = [];
  if (typeof localStorage === 'undefined') return keys;
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k !== null) keys.push(k);
    }
  } catch {
    // Ignore storage access errors
  }
  return keys;
}

function getCacheSize(uid: string): number {
  flushPendingWrites();
  let totalSize = 0;
  try {
    const prefix = `lumina:${uid}:`;
    listLocalStorageKeys().forEach((key) => {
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
    const isDeviceDraft = key.startsWith('endDayDraft:');
    const target = isDeviceDraft ? deviceStateStorage : localStorage;
    const fullKey = storageKey(uid, key);
    const last = lastWrittenByKey.get(fullKey);
    if (
      last &&
      last.ref === data &&
      (pendingWrites.has(fullKey) || target.getItem(fullKey) !== null)
    ) {
      return;
    }
    // Retain the existing envelope when a subscription only refreshes metadata.
    // Avoid repeated synchronous Web Storage writes and desktop snapshots.
    const prefix = JSON.stringify({ uid, data }).slice(0, -1) + ',"savedAt":';
    const pending = pendingWrites.get(fullKey);
    if (pending) {
      if (pending.prefix === prefix) {
        lastWrittenByKey.set(fullKey, { ref: data, prefix });
        return;
      }
    } else if (target.getItem(fullKey)?.startsWith(prefix)) {
      lastWrittenByKey.set(fullKey, { ref: data, prefix });
      return;
    }

    const payload = prefix + Date.now() + '}';
    lastWrittenByKey.set(fullKey, { ref: data, prefix });

    if (!isDeviceDraft && canBatchBrowserWrites()) {
      pendingWrites.set(fullKey, { uid, key, prefix, payload, data });
      if (parsedValues.size >= MAX_MEMOIZED_ENTRIES) parsedValues.delete(parsedValues.keys().next().value!);
      parsedValues.set(fullKey, { raw: payload, data });
      schedulePendingFlush();
      window.dispatchEvent(new CustomEvent('karmyatra:workspace-mutated', { detail: { source: 'localCache', uid, key } }));
      return;
    }

    target.setItem(fullKey, payload);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('karmyatra:workspace-mutated', { detail: { source: 'localCache', uid, key } }));
    }
  } catch {
    if (!storageWarningShown) {
      storageWarningShown = true;
      console.warn('[karmyatra.] Local cache unavailable. Workspace documents are stored separately in IndexedDB.');
    }
  }
}

function get<T>(uid: string, key: CacheKey): T | null {
  try {
    const fullKey = storageKey(uid, key);
    const pending = pendingWrites.get(fullKey);
    if (pending) {
      return pending.uid === uid ? (pending.data as T) : null;
    }
    const target = key.startsWith('endDayDraft:') ? deviceStateStorage : localStorage;
    const raw = target.getItem(fullKey);
    if (!raw) return null;
    const memoized = parsedValues.get(fullKey);
    if (memoized?.raw === raw) return memoized.data as T;
    const envelope = JSON.parse(raw) as CacheEnvelope<T>;
    // Guard: make sure the stored uid matches (safety net)
    if (envelope.uid !== uid) return null;
    if (parsedValues.size >= MAX_MEMOIZED_ENTRIES) parsedValues.delete(parsedValues.keys().next().value!);
    parsedValues.set(fullKey, { raw, data: envelope.data });
    return envelope.data;
  } catch {
    return null;
  }
}

function exportUserEntries(uid: string): Record<string, string> {
  flushPendingWrites();
  const entries: Record<string, string> = {};
  if (!uid) return entries;
  try {
    const prefix = `lumina:${uid}:`;
    for (const key of listLocalStorageKeys()) {
      if (!key.startsWith(prefix)) continue;
      const value = localStorage.getItem(key);
      if (value !== null) entries[key.slice(prefix.length)] = value;
    }
  } catch {
    // Ignore optional storage errors
  }
  return entries;
}

function importUserEntries(uid: string, entries: Record<string, string>, onlyIfMissing = true): number {
  flushPendingWrites();
  if (!uid || !entries || typeof entries !== 'object') return 0;
  let restored = 0;
  try {
    const prefix = `lumina:${uid}:`;
    for (const [suffix, value] of Object.entries(entries)) {
      if (typeof suffix !== 'string' || !suffix || typeof value !== 'string') continue;
      const fullKey = `${prefix}${suffix}`;
      if (onlyIfMissing && localStorage.getItem(fullKey) !== null) continue;
      localStorage.setItem(fullKey, value);
      parsedValues.delete(fullKey);
      lastWrittenByKey.delete(fullKey);
      restored += 1;
    }
  } catch {
    // Ignore quota / unavailable storage errors
  }
  return restored;
}

// Clear all cache keys for a specific user (called on sign-out)
function clear(uid: string): void {
  const userPrefix = `lumina:${uid}:`;
  for (const key of pendingWrites.keys()) if (key.startsWith(userPrefix)) pendingWrites.delete(key);
  for (const key of lastWrittenByKey.keys()) if (key.startsWith(userPrefix)) lastWrittenByKey.delete(key);
  for (const key of parsedValues.keys()) if (key.startsWith(userPrefix)) parsedValues.delete(key);
  ALL_KEYS.forEach((k) => {
    try { localStorage.removeItem(storageKey(uid, k)); } catch { /* ignore */ }
  });
  // Per-day `habits:${dateId}` keys and journal drafts (including the
  // date-scoped `journal-draft:${date}` keys used for activity-day and previous-day
  // journaling) are dynamic and not part of ALL_KEYS — sweep them separately
  // so they don't linger in localStorage indefinitely after sign-out.
  try {
    const prefix = `lumina:${uid}:`;
    listLocalStorageKeys()
      .filter((key) =>
        key.startsWith(`${prefix}habits:`)
        || key.startsWith(`${prefix}journal-draft`)
        || key.startsWith(`${prefix}endDayDraft:`)
      )
      .forEach((key) => {
        try { localStorage.removeItem(key); } catch { /* ignore */ }
      });
  } catch {
    // Ignore
  }
}

// Clear all cache keys for all users
function clearAllCache(): void {
  pendingWrites.clear();
  lastWrittenByKey.clear();
  parsedValues.clear();
  try {
    listLocalStorageKeys().forEach((key) => {
      if (key.startsWith('lumina:')) {
        localStorage.removeItem(key);
      }
    });
  } catch {
    // Ignore
  }
}

// Read the cached uid & session metadata stored separately so AuthContext can
// bootstrap cleanly offline or during slow network restoration.
const AUTH_KEY = 'lumina:cachedUid';
const SESSION_KEY = 'lumina:cachedSession';

function getCachedUid(): string | null {
  try { return localStorage.getItem(AUTH_KEY); } catch { return null; }
}

function setCachedUid(uid: string): void {
  try { localStorage.setItem(AUTH_KEY, uid); } catch { /* ignore */ }
}

function getCachedSession(): CachedSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedSession>;
    if (!parsed || typeof parsed.uid !== 'string' || !parsed.uid) return null;
    return {
      uid: parsed.uid,
      email: typeof parsed.email === 'string' ? parsed.email : null,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : null,
      photoURL: typeof parsed.photoURL === 'string' ? parsed.photoURL : null,
      isAnonymous: Boolean(parsed.isAnonymous),
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

function setCachedSession(session: Omit<CachedSession, 'savedAt'> & { savedAt?: number }): void {
  if (!session.uid) return;
  setCachedUid(session.uid);
  try {
    const payload: CachedSession = {
      uid: session.uid,
      email: session.email ?? null,
      displayName: session.displayName ?? null,
      photoURL: session.photoURL ?? null,
      isAnonymous: Boolean(session.isAnonymous),
      savedAt: session.savedAt ?? Date.now(),
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(payload));
  } catch {
    // Ignore
  }
}

function clearCachedUid(): void {
  try {
    localStorage.removeItem(AUTH_KEY);
    localStorage.removeItem(SESSION_KEY);
  } catch { /* ignore */ }
}

export const localCache = {
  set,
  get,
  clear,
  clearAllCache,
  getCacheSize,
  exportUserEntries,
  importUserEntries,
  getCachedUid,
  setCachedUid,
  getCachedSession,
  setCachedSession,
  clearCachedUid,
};
