import { collection, getDocsFromCache, type Firestore } from 'firebase/firestore';
import { localCache } from '../localCache';
import { isWorkspaceCacheMigrated, migrateLocalWorkspaceDocuments, type StoredDocument } from './localDatabase';
import { safeJsonParse } from '@/lib/safeJson';

const TIMESTAMP_TAG = '__karmyatra_timestamp_v1';
const collectionCaches = new Set([
  'reflections', 'goals', 'promises', 'analysisReports', 'analysisHistory',
  'checkIns', 'segmentTasks', 'chillSessions', 'focusSessions', 'categories',
  'dayRecords', 'taskTemplates', 'weeklyReviews', 'dayChallenges',
]);
const migrations = new Map<string, Promise<number>>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function safeId(value: unknown): value is string {
  return typeof value === 'string' && Boolean(value) && !value.includes('/');
}

/** Old JSON cache envelopes flattened Firestore timestamps to their wire shape. */
function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (!isRecord(value)) return value;
  const seconds = value.seconds ?? value._seconds;
  const nanos = value.nanoseconds ?? value._nanoseconds;
  const timestampType = value.type === undefined || value.type === 'firestore/timestamp/1.0';
  if (timestampType && Number.isSafeInteger(seconds) && Number.isInteger(nanos)
      && (nanos as number) >= 0 && (nanos as number) < 1_000_000_000
      && Object.keys(value).every(key => ['type', 'seconds', 'nanoseconds', '_seconds', '_nanoseconds'].includes(key))) {
    return { [TIMESTAMP_TAG]: { seconds, nanoseconds: nanos } };
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, normalize(item)]));
}

/** Pure conversion keeps malformed/foreign cache envelopes out of account storage. */
export function workspaceDocumentsFromLegacyCache(uid: string, entries: Record<string, string>): StoredDocument[] {
  if (!safeId(uid)) throw new Error('Invalid workspace identity');
  const documents = new Map<string, StoredDocument>();
  const add = (collection: string, id: unknown, data: unknown) => {
    if (!safeId(id) || !isRecord(data)) return;
    const path = `users/${uid}/${collection}/${id}`;
    documents.set(path, { path, data: normalize(data) as Record<string, unknown> });
  };
  // Daily full envelopes should win over the older segment-only cache, regardless
  // of localStorage enumeration order.
  const daily = new Map<string, Record<string, unknown>>();
  for (const [key, raw] of Object.entries(entries)) {
    const envelope = safeJsonParse<unknown>(raw, { fallback: null });
    if (!isRecord(envelope) || envelope.uid !== uid || !('data' in envelope)) continue;
    const data: unknown = envelope.data;
    if (collectionCaches.has(key) && Array.isArray(data)) {
      for (const row of data) {
        if (!isRecord(row)) continue;
        const id = row.id ?? (key === 'reflections' ? row.date : undefined)
          ?? (key === 'weeklyReviews' ? row.weekId : undefined)
          ?? (key === 'dayRecords' ? row.dateId : undefined);
        add(key, id, row);
      }
    } else if (key === 'focusSettings') add('userSettings', 'preferences', data);
    else if (key === 'habitTemplates') add('habitTemplates', 'main', data);
    else if (/^habits:\d{4}-\d{2}-\d{2}(?::daily)?$/.test(key)) {
      const date = key.slice('habits:'.length, 'habits:'.length + 10);
      if (key.endsWith(':daily') && isRecord(data)) daily.set(date, { ...(daily.get(date) ?? {}), ...data, date });
      else if (Array.isArray(data)) daily.set(date, { segments: data, ...(daily.get(date) ?? {}), date });
    }
  }
  for (const [date, data] of daily) add('dailyHabits', date, data);
  return [...documents.values()];
}

/** Idempotent migration. The IDB marker and seeded docs share one transaction;
 * a failed migration stays retryable and leaves the original cache untouched.
 */
const nativeCacheCollections = [...collectionCaches, 'dailyHabits', 'habitTemplates', 'userSettings', 'calendarEvents', 'calendarConnections'];

export function migrateWorkspaceCache(uid: string, db?: Firestore): Promise<number> {
  if (!db) return Promise.resolve(0);
  const existing = migrations.get(uid);
  if (existing) return existing;
  const pending = Promise.resolve().then(async () => {
    if (await isWorkspaceCacheMigrated(uid)) return 0;
    const documents = new Map(workspaceDocumentsFromLegacyCache(uid, localCache.exportUserEntries(uid)).map(document => [document.path, document]));
    if (db) {
      // These reads never contact the server. The old SDK cache often contains
      // security, images and calendar rows absent from the legacy UI JSON cache.
      const snapshots = await Promise.allSettled(nativeCacheCollections.map(name => getDocsFromCache(collection(db, 'users', uid, name))));
      for (const result of snapshots) {
        if (result.status === 'rejected') { console.warn('[workspaceMigration] An older cached collection was unavailable; continuing with the saved device data.'); continue; }
        for (const snapshot of result.value.docs) documents.set(snapshot.ref.path, { path: snapshot.ref.path, data: normalize(snapshot.data()) as Record<string, unknown> });
      }
    }
    return migrateLocalWorkspaceDocuments(uid, [...documents.values()]);
  });
  migrations.set(uid, pending);
  void pending.catch(() => { if (migrations.get(uid) === pending) migrations.delete(uid); });
  return pending;
}
