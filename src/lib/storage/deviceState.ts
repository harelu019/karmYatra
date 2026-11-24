import { commitLocalMutations, readLocalCollection } from './localDatabase';

// Runtime journals belong to this device. They must never enter the account
// outbox: replaying a live timer from another device would invent elapsed time.
const values = new Map<string, string | null>();
const revisions = new Map<string, number>();
const writes = new Map<string, Promise<void>>();
const memoryOnly = new Set<string>();
let lastTimestamp = 0;

function owner(key: string): string | null {
  const settings = /^karmyatra:(?:device-settings:v1|motion-restored:v2):([^:]+)$/.exec(key);
  if (settings) return settings[1];
  const inspiration = /^karmyatra:break-inspiration:v1:([^:]+)(?::(?:standalone-break|cycle-break))?$/.exec(key);
  if (inspiration) return inspiration[1];
  const focus = /^(?:lumina:focusActiveSession:|lumina:pendingFocusRating:|lumina:lastFocusMode:)([^:]+)$/.exec(key);
  if (focus) return focus[1];
  const chill = /^karmyatra:chill-(?:active|pending-rating):([^:]+)(?::(?:alert-preferences|sound))?$/.exec(key);
  if (chill) return chill[1];
  const pending = /^karmyatra:chill-pending:([^:]+):.+$/.exec(key);
  if (pending) return pending[1];
  return /^lumina:([^:]+):(?:journal-draft(?::.*)?|endDayDraft:[^:]+)$/.exec(key)?.[1] ?? null;
}

function path(uid: string, key: string) { return `users/${uid}/deviceState/${encodeURIComponent(key)}`; }
function readMirror(key: string): string | null {
  if (memoryOnly.has(key)) return values.get(key) ?? null;
  try { return localStorage.getItem(key); }
  catch { return values.get(key) ?? null; }
}
function mirror(key: string, value: string | null) {
  values.set(key, value);
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    memoryOnly.delete(key);
  } catch { memoryOnly.add(key); }
}
const PRECOMMIT_PREFIX = 'karmyatra:device-state-precommit:v1:';
type JournalRecord = { key: string; value: string | null; updatedAt: number; writeId?: string };
type PendingRecord = JournalRecord & { marker: string };

function compare(a: JournalRecord, b: JournalRecord): number {
  return a.updatedAt - b.updatedAt || (a.writeId ?? '').localeCompare(b.writeId ?? '');
}
function validRecord(value: unknown): value is JournalRecord {
  const record = value as JournalRecord | null;
  return !!record && typeof record.key === 'string' && !!owner(record.key) &&
    (typeof record.value === 'string' || record.value === null) &&
    typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt) &&
    (record.writeId === undefined || typeof record.writeId === 'string');
}
function pendingRecords(uid?: string, key?: string): PendingRecord[] {
  const records: PendingRecord[] = [];
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const marker = localStorage.key(index);
      if (!marker?.startsWith(PRECOMMIT_PREFIX)) continue;
      try {
        const record: unknown = JSON.parse(localStorage.getItem(marker) ?? 'null');
        if (validRecord(record) && record.writeId && marker === markerKey(record) &&
            (!uid || owner(record.key) === uid) && (!key || record.key === key)) records.push({ ...record, marker });
      } catch { /* A malformed recovery marker cannot replace a valid journal. */ }
    }
  } catch { /* IndexedDB still works when browser storage is unavailable. */ }
  return records;
}
function markerKey(record: JournalRecord): string {
  return `${PRECOMMIT_PREFIX}${encodeURIComponent(record.key)}:${record.writeId}`;
}
function clearCommittedMarkers(record: JournalRecord) {
  for (const pending of pendingRecords(undefined, record.key)) {
    if (compare(pending, record) <= 0) {
      try { localStorage.removeItem(pending.marker); } catch { /* Retry on next hydration. */ }
    }
  }
}
function persistRecord(record: JournalRecord): void {
  record = { key: record.key, value: record.value, updatedAt: record.updatedAt, writeId: record.writeId };
  const uid = owner(record.key)!;
  const revision = revisions.get(record.key) ?? 0;
  const previous = writes.get(record.key) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(async () => {
    let committed = record;
    let changed = false;
    await commitLocalMutations([{
      path: path(uid, record.key), apply: previous => {
        if (validRecord(previous) && compare(previous, record) > 0) {
          committed = previous;
          return previous;
        }
        changed = !previous || previous.value !== record.value;
        return record;
      },
    }]);
    // Only discard markers once IDB confirms an equal or newer value. Separate
    // marker IDs mean another tab can never lose its newer precommit record.
    lastTimestamp = Math.max(lastTimestamp, committed.updatedAt);
    clearCommittedMarkers(committed);
    const newerPending = pendingRecords(undefined, record.key).some(pending => compare(pending, committed) > 0);
    if (!newerPending && (revisions.get(record.key) ?? 0) === revision &&
        readMirror(record.key) === record.value && committed.value !== record.value) {
      mirror(record.key, committed.value);
      if (typeof window !== 'undefined') window.dispatchEvent(new StorageEvent('storage', { key: record.key, newValue: committed.value }));
    }
    if (changed && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('karmyatra:workspace-mutated', {
      detail: { source: 'deviceState', uid, key: record.key },
    }));
  });
  writes.set(record.key, next);
  void next.then(() => {
    if (writes.get(record.key) === next) writes.delete(record.key);
  }, () => {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('karmyatra:device-state-error'));
  });
}
function write(key: string, value: string | null): void {
  const uid = owner(key);
  if (!uid) {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return;
  }
  // Write the recoverable intent before changing the synchronous mirror. A
  // reload between this point and IDB completion must preserve edits/deletions.
  const pending = pendingRecords(uid, key);
  const updatedAt = Math.max(Date.now(), lastTimestamp + 0.001, ...pending.map(record => record.updatedAt + 0.001));
  lastTimestamp = updatedAt;
  const record: JournalRecord = { key, value, updatedAt, writeId: globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) };
  try { localStorage.setItem(markerKey(record), JSON.stringify(record)); } catch { /* The durable write remains available under browser quota pressure. */ }
  mirror(key, value);
  revisions.set(key, (revisions.get(key) ?? 0) + 1);
  persistRecord(record);
}

// A successful browser storage event supersedes an in-memory quota fallback.
if (typeof window !== 'undefined') window.addEventListener('storage', (event: StorageEvent) => {
  if (event.key && owner(event.key)) {
    values.set(event.key, event.newValue);
    memoryOnly.delete(event.key);
    revisions.set(event.key, (revisions.get(event.key) ?? 0) + 1);
  }
});

export const deviceStateStorage = {
  getItem: readMirror,
  setItem: (key: string, value: string) => write(key, value),
  removeItem: (key: string) => write(key, null),
  keys: () => {
    const keys = new Set(values.keys());
    try { for (let index = 0; index < localStorage.length; index++) { const key = localStorage.key(index); if (key) keys.add(key); } } catch {}
    return [...keys].filter(key => !key.startsWith(PRECOMMIT_PREFIX) && readMirror(key) !== null);
  },
};

export async function flushDeviceState(key: string): Promise<void> { await writes.get(key); }

/** Await before mounting workspace timers. Tombstones prevent deleted drafts or
 * completed timers in an older browser cache from being resurrected on restart. */
export async function hydrateDeviceState(uid: string): Promise<void> {
  const keys = new Set([...deviceStateStorage.keys().filter(key => owner(key) === uid), ...pendingRecords(uid).map(record => record.key)]);
  const before = new Map([...keys].map(key => [key, readMirror(key)]));
  const versions = new Map(revisions);
  const documents = await readLocalCollection(`users/${uid}/deviceState`);
  const durable = new Map<string, JournalRecord>();
  for (const document of documents) {
    const { key, value } = document.data;
    if (typeof key !== 'string' || owner(key) !== uid || (typeof value !== 'string' && value !== null)) continue;
    const record: JournalRecord = { key, value, updatedAt: typeof document.data.updatedAt === 'number' && Number.isFinite(document.data.updatedAt) ? document.data.updatedAt : 0,
      ...(typeof document.data.writeId === 'string' ? { writeId: document.data.writeId } : {}) };
    durable.set(key, record);
    lastTimestamp = Math.max(lastTimestamp, record.updatedAt);
    keys.add(key);
  }
  const pending = new Map<string, JournalRecord>();
  for (const record of pendingRecords(uid)) {
    if (!pending.has(record.key) || compare(record, pending.get(record.key)!) > 0) pending.set(record.key, record);
    lastTimestamp = Math.max(lastTimestamp, record.updatedAt);
    keys.add(record.key);
  }
  for (const key of keys) {
    if ((revisions.get(key) ?? 0) !== (versions.get(key) ?? 0) || readMirror(key) !== (before.get(key) ?? null)) continue;
    const saved = durable.get(key);
    const recovery = pending.get(key);
    if (recovery && (!saved || compare(recovery, saved) > 0)) {
      mirror(key, recovery.value);
      revisions.set(key, (revisions.get(key) ?? 0) + 1);
      persistRecord(recovery);
    } else if (saved) {
      mirror(key, saved.value);
      clearCommittedMarkers(saved);
    } else {
      // Migrate browser-only journals once. Existing durable tombstones and
      // timestamped recovery markers always take priority over this old cache.
      const value = before.get(key);
      if (value !== undefined && value !== null) write(key, value);
    }
  }
  await Promise.all([...writes].filter(([key]) => owner(key) === uid).map(([, pending]) => pending));
}
