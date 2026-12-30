import { deviceStateStorage } from './storage/deviceState';
import { safeJsonParse } from './safeJson';
import {
  clearAllCacheEntries,
  deleteUserCacheEntries,
  putCacheEntries,
  readUserCacheEntries,
  type CacheEntryRecord,
} from './storage/localDatabase';

// ── karmyatra. Local Cache ──────────────────────────────────────────────
// Stores per-user data across IndexedDB (for large / unbounded collections)
// and localStorage (for compact bootstrap metadata & settings) so returning
// users boot without blocking on Web Storage quota limits.
//
// Usage:
//   localCache.set(uid, 'reflections', [...])
//   localCache.get(uid, 'reflections')   // returns null if empty/missing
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

const IDB_COLLECTION_KEYS = new Set<string>([
  'focusSessions',
  'reflections',
  'segmentTasks',
  'chillSessions',
  'dayRecords',
  'analysisReports',
  'analysisHistory',
  'habitLibraryHistory',
  'weeklyReviews',
  'dayChallenges',
  'checkIns',
]);

function isIdbCollectionKey(key: string): boolean {
  return IDB_COLLECTION_KEYS.has(key);
}

// Bound parsed snapshots to avoid decoding large histories on every render.
// Comparing serialized values keeps reads aware of writes from other tabs.
const parsedValues = new Map<string, { raw: string; data: unknown }>();
const lastWrittenByKey = new Map<string, { ref: unknown; prefix: string }>();
const idbEntries = new Map<string, { uid: string; suffix: string; raw: string; data: unknown }>();
const preloadedUids = new Set<string>();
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
const pendingIdbWrites = new Map<string, CacheEntryRecord>();
let flushIdleId: number | null = null;
let flushTimerId: ReturnType<typeof setTimeout> | null = null;
let idbFlushTimerId: ReturnType<typeof setTimeout> | null = null;
let idbFlushPromise: Promise<void> = Promise.resolve();

const cacheChannel = (() => {
  if (typeof window === 'undefined') return null;
  try {
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('karmyatra-local-cache') : null;
    if (channel && 'unref' in channel && typeof (channel as { unref?: () => void }).unref === 'function') {
      (channel as { unref: () => void }).unref();
    }
    return channel;
  } catch {
    return null;
  }
})();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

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

async function flushPendingIdbWrites(): Promise<void> {
  if (idbFlushTimerId !== null) {
    clearTimeout(idbFlushTimerId);
    idbFlushTimerId = null;
  }
  if (pendingIdbWrites.size === 0 || !hasIndexedDb()) return idbFlushPromise;
  const entries = [...pendingIdbWrites.values()];
  pendingIdbWrites.clear();
  const run = async () => {
    try {
      await putCacheEntries(entries);
      if (cacheChannel) {
        const uids = new Set(entries.map((entry) => entry.uid));
        for (const uid of uids) {
          cacheChannel.postMessage({ type: 'updated', uid });
        }
      }
    } catch {
      // Non-fatal: in-memory copy remains valid for this session
    }
  };
  idbFlushPromise = idbFlushPromise.then(run, run);
  return idbFlushPromise;
}

function flushAllPendingSync(): void {
  flushPendingWrites();
  if (pendingIdbWrites.size > 0 && hasIndexedDb()) {
    void flushPendingIdbWrites();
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

function schedulePendingIdbFlush(): void {
  if (!hasIndexedDb() || idbFlushTimerId !== null) return;
  idbFlushTimerId = setTimeout(() => {
    idbFlushTimerId = null;
    void flushPendingIdbWrites();
  }, 150);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushAllPendingSync);
  window.addEventListener('beforeunload', flushAllPendingSync);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushAllPendingSync();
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

if (cacheChannel) {
  cacheChannel.addEventListener('message', (event: MessageEvent<{ type?: string; uid?: string }>) => {
    const uid = event.data?.uid;
    if (!uid) return;
    if (event.data?.type === 'clear') {
      const userPrefix = `lumina:${uid}:`;
      for (const key of idbEntries.keys()) if (key.startsWith(userPrefix)) idbEntries.delete(key);
      for (const key of lastWrittenByKey.keys()) if (key.startsWith(userPrefix)) lastWrittenByKey.delete(key);
      preloadedUids.delete(uid);
      return;
    }
    if (event.data?.type === 'updated' && preloadedUids.has(uid)) {
      void preloadUserCache(uid);
    }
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

async function preloadUserCache(uid: string): Promise<void> {
  if (!uid || !hasIndexedDb()) return;
  try {
    await flushPendingIdbWrites();
    const rows = await readUserCacheEntries(uid);
    for (const row of rows) {
      if (!row || typeof row.fullKey !== 'string' || typeof row.payload !== 'string') continue;
      if (pendingIdbWrites.has(row.fullKey)) continue;
      const envelope = safeJsonParse<CacheEnvelope<unknown> | null>(row.payload, { fallback: null, scope: 'localCache.preload' });
      if (!envelope || envelope.uid !== uid) continue;
      idbEntries.set(row.fullKey, {
        uid,
        suffix: row.suffix,
        raw: row.payload,
        data: envelope.data,
      });
    }

    // Migrate and remove any legacy large collection keys still sitting in localStorage.
    const prefix = `lumina:${uid}:`;
    const migrated: CacheEntryRecord[] = [];
    for (const fullKey of listLocalStorageKeys()) {
      if (!fullKey.startsWith(prefix)) continue;
      const suffix = fullKey.slice(prefix.length);
      if (!isIdbCollectionKey(suffix)) continue;
      if (!idbEntries.has(fullKey)) {
        const raw = localStorage.getItem(fullKey);
        if (raw) {
          const envelope = safeJsonParse<CacheEnvelope<unknown> | null>(raw, { fallback: null, scope: 'localCache.legacyMigrate' });
          if (envelope && envelope.uid === uid && 'data' in envelope) {
            idbEntries.set(fullKey, { uid, suffix, raw, data: envelope.data });
            migrated.push({ fullKey, uid, suffix, payload: raw });
          }
        }
      }
      try {
        localStorage.removeItem(fullKey);
        parsedValues.delete(fullKey);
      } catch {
        // Ignore removal errors
      }
    }
    if (migrated.length > 0) {
      await putCacheEntries(migrated);
    }
    preloadedUids.add(uid);
  } catch {
    // Non-fatal: continue gracefully with memory / localStorage fallback
  }
}

function getCacheSize(uid: string): number {
  flushPendingWrites();
  let totalSize = 0;
  try {
    const prefix = `lumina:${uid}:`;
    for (const [fullKey, entry] of idbEntries.entries()) {
      if (fullKey.startsWith(prefix) && entry.uid === uid) {
        totalSize += entry.raw.length;
      }
    }
    listLocalStorageKeys().forEach((key) => {
      if (!key.startsWith(prefix) || idbEntries.has(key)) return;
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
    const fullKey = storageKey(uid, key);
    if (isIdbCollectionKey(key)) {
      const last = lastWrittenByKey.get(fullKey);
      const existingEntry = idbEntries.get(fullKey);
      if (last && last.ref === data && existingEntry?.uid === uid) {
        return;
      }
      const prefix = JSON.stringify({ uid, data }).slice(0, -1) + ',"savedAt":';
      const pending = pendingIdbWrites.get(fullKey);
      if (pending) {
        if (pending.payload.startsWith(prefix)) {
          lastWrittenByKey.set(fullKey, { ref: data, prefix });
          return;
        }
      } else if (existingEntry?.uid === uid && existingEntry.raw.startsWith(prefix)) {
        lastWrittenByKey.set(fullKey, { ref: data, prefix });
        return;
      }
      const payload = prefix + Date.now() + '}';
      lastWrittenByKey.set(fullKey, { ref: data, prefix });
      idbEntries.set(fullKey, { uid, suffix: key, raw: payload, data });
      pendingIdbWrites.set(fullKey, { fullKey, uid, suffix: key, payload });
      try {
        if (typeof localStorage !== 'undefined' && localStorage.getItem(fullKey) !== null) {
          localStorage.removeItem(fullKey);
        }
      } catch {
        // Ignore quota/storage cleanup errors
      }
      schedulePendingIdbFlush();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('karmyatra:workspace-mutated', { detail: { source: 'localCache', uid, key } }));
      }
      return;
    }

    const isDeviceDraft = key.startsWith('endDayDraft:');
    const target = isDeviceDraft ? deviceStateStorage : localStorage;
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
    if (isIdbCollectionKey(key)) {
      const cached = idbEntries.get(fullKey);
      if (cached) {
        return cached.uid === uid ? (cached.data as T) : null;
      }
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(fullKey);
        if (!raw) return null;
        const envelope = safeJsonParse<CacheEnvelope<T> | null>(raw, { fallback: null, scope: 'localCache.get.idb' });
        if (!envelope || envelope.uid !== uid) return null;
        idbEntries.set(fullKey, { uid, suffix: key, raw, data: envelope.data });
        return envelope.data;
      }
      return null;
    }

    const pending = pendingWrites.get(fullKey);
    if (pending) {
      return pending.uid === uid ? (pending.data as T) : null;
    }
    const target = key.startsWith('endDayDraft:') ? deviceStateStorage : localStorage;
    const raw = target.getItem(fullKey);
    if (!raw) return null;
    const memoized = parsedValues.get(fullKey);
    if (memoized?.raw === raw) return memoized.data as T;
    const envelope = safeJsonParse<CacheEnvelope<T> | null>(raw, { fallback: null, scope: 'localCache.get.storage' });
    // Guard: make sure the stored uid matches (safety net)
    if (!envelope || envelope.uid !== uid) return null;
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
    for (const [fullKey, entry] of idbEntries.entries()) {
      if (!fullKey.startsWith(prefix) || entry.uid !== uid) continue;
      entries[entry.suffix] = entry.raw;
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
      if (isIdbCollectionKey(suffix)) {
        const exists = idbEntries.has(fullKey) || (typeof localStorage !== 'undefined' && localStorage.getItem(fullKey) !== null);
        if (onlyIfMissing && exists) continue;
        const envelope = safeJsonParse<CacheEnvelope<unknown> | null>(value, { fallback: null, scope: 'localCache.import' });
        if (!envelope || envelope.uid !== uid) continue;
        idbEntries.set(fullKey, { uid, suffix, raw: value, data: envelope.data });
        pendingIdbWrites.set(fullKey, { fullKey, uid, suffix, payload: value });
        lastWrittenByKey.delete(fullKey);
        try {
          localStorage.removeItem(fullKey);
        } catch {
          // Ignore cleanup errors
        }
        schedulePendingIdbFlush();
        restored += 1;
        continue;
      }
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
  for (const key of pendingIdbWrites.keys()) if (key.startsWith(userPrefix)) pendingIdbWrites.delete(key);
  for (const key of lastWrittenByKey.keys()) if (key.startsWith(userPrefix)) lastWrittenByKey.delete(key);
  for (const key of parsedValues.keys()) if (key.startsWith(userPrefix)) parsedValues.delete(key);
  for (const key of idbEntries.keys()) if (key.startsWith(userPrefix)) idbEntries.delete(key);
  preloadedUids.delete(uid);
  ALL_KEYS.forEach((k) => {
    try { localStorage.removeItem(storageKey(uid, k)); } catch { /* ignore */ }
  });
  if (hasIndexedDb()) {
    void deleteUserCacheEntries(uid).catch(() => { /* ignore */ });
  }
  try {
    cacheChannel?.postMessage({ type: 'clear', uid });
  } catch {
    // Ignore channel errors
  }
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
  pendingIdbWrites.clear();
  lastWrittenByKey.clear();
  parsedValues.clear();
  idbEntries.clear();
  preloadedUids.clear();
  if (hasIndexedDb()) {
    void clearAllCacheEntries().catch(() => { /* ignore */ });
  }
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
    const parsed = safeJsonParse<Partial<CachedSession> | null>(raw, { fallback: null, scope: 'localCache.session' });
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
  preloadUserCache,
  flushPendingWrites: flushPendingIdbWrites,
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
