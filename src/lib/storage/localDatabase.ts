/** Durable device storage port. A native implementation can replace this module later. */
export const LOCAL_WORKSPACE_UID = 'karmyatra-local-workspace';
export type StoredDocument = { path: string; data: Record<string, unknown> };
export type LocalMutation = { path: string; apply: (previous: StoredDocument['data'] | undefined) => StoredDocument['data'] | undefined };
export const OFFLINE_INTENTS_STORE = 'offlineIntents';
export const ACCOUNT_OUTBOX_STORE = 'accountOutbox';
export const CACHE_ENTRIES_STORE = 'cacheEntries';
const WORKSPACE_METADATA_STORE = 'workspaceMetadata';
export type AccountOutboxRecord = { id: string; uid: string; createdAt: number; sequence?: number; ops: Record<string, unknown>[]; guards?: Array<{ path: string; data?: Record<string, unknown> }>; state?: 'pending' | 'conflict' | 'failed'; lastError?: string };
export type CacheEntryRecord = { fullKey: string; uid: string; suffix: string; payload: string };
let database: Promise<IDBDatabase> | undefined;

export function openLocalDatabase(): Promise<IDBDatabase> {
  if (database) return database;
  database = new Promise((resolve, reject) => {
    const request = indexedDB.open('karmyatra-workspace', 4);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('documents')) {
        db.createObjectStore('documents', { keyPath: 'path' });
      }
      if (!db.objectStoreNames.contains(ACCOUNT_OUTBOX_STORE)) {
        const outbox = db.createObjectStore(ACCOUNT_OUTBOX_STORE, { keyPath: 'id' });
        outbox.createIndex('by_uid', 'uid', { unique: false });
      }
      if (!db.objectStoreNames.contains(WORKSPACE_METADATA_STORE)) db.createObjectStore(WORKSPACE_METADATA_STORE, { keyPath: 'uid' });
      if (!db.objectStoreNames.contains(OFFLINE_INTENTS_STORE)) {
        const intents = db.createObjectStore(OFFLINE_INTENTS_STORE, { keyPath: 'id' });
        intents.createIndex('by_uid', 'uid', { unique: false });
      }
      if (!db.objectStoreNames.contains(CACHE_ENTRIES_STORE)) {
        const cacheEntries = db.createObjectStore(CACHE_ENTRIES_STORE, { keyPath: 'fullKey' });
        cacheEntries.createIndex('by_uid', 'uid', { unique: false });
      }
    };
    request.onerror = () => reject(request.error ?? new Error('Device storage could not open'));
    request.onblocked = () => reject(new Error('Close other Karma Yatra windows to upgrade device storage'));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); database = undefined; };
      resolve(db);
    };
  });
  database.catch(() => { database = undefined; });
  return database;
}

export async function readLocalDocument(path: string): Promise<StoredDocument | undefined> {
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('documents', 'readonly');
    const request = transaction.objectStore('documents').get(path);
    request.onerror = () => reject(request.error ?? new Error('Device storage read failed'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error ?? new Error('Device storage read aborted'));
  });
}

export async function readLocalCollection(path: string): Promise<StoredDocument[]> {
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('documents', 'readonly');
    const request = transaction.objectStore('documents').getAll(IDBKeyRange.bound(`${path}/`, `${path}/\uffff`));
    request.onerror = () => reject(request.error ?? new Error('Device storage collection read failed'));
    transaction.oncomplete = () => resolve((request.result as StoredDocument[]).filter(item => !item.path.slice(path.length + 1).includes('/')));
    transaction.onabort = () => reject(transaction.error ?? new Error('Device storage collection read aborted'));
  });
}

/** Resolve only on transaction completion; any mutation failure rolls the entire batch back. */
export async function commitLocalMutations(mutations: LocalMutation[]): Promise<void> {
  if (!mutations.length) return;
  const db = await openLocalDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('documents', 'readwrite');
    const store = transaction.objectStore('documents');
    let failure: unknown;
    // Chain operations inside request callbacks, including repeated writes to the same path.
    const step = (index: number) => {
      if (index === mutations.length) return;
      const mutation = mutations[index];
      const request = store.get(mutation.path);
      request.onerror = () => {
        failure = request.error ?? new Error('Device storage read failed');
        try { transaction.abort(); } catch { /* Already aborted. */ }
      };
      request.onsuccess = () => {
        try {
          const data = mutation.apply((request.result as StoredDocument | undefined)?.data);
          const write = data === undefined ? store.delete(mutation.path) : store.put({ path: mutation.path, data });
          write.onerror = () => {
            failure = write.error ?? new Error('Device storage write failed');
            try { transaction.abort(); } catch { /* Already aborted. */ }
          };
          write.onsuccess = () => step(index + 1);
        } catch (error) {
          failure = error;
          try { transaction.abort(); } catch { /* Already aborted. */ }
        }
      };
    };
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(failure ?? transaction.error ?? new Error('Device storage write failed'));
    transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Device storage write failed'));
    step(0);
  });
}

/** Serializes a read/modify/write operation across windows in one IDB transaction. */
export async function transactLocalDocuments<T>(
  update: (read: (path: string) => Promise<StoredDocument | undefined>) => Promise<{ value: T; mutations: LocalMutation[] }>,
): Promise<T> {
  return transactDocuments(update);
}

async function transactDocuments<T>(
  update: (read: (path: string) => Promise<StoredDocument | undefined>) => Promise<{ value: T; mutations: LocalMutation[]; outboxRecords?: AccountOutboxRecord[] }>,
  uid?: string,
): Promise<T> {
  const db = await openLocalDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(uid ? ['documents', ACCOUNT_OUTBOX_STORE, WORKSPACE_METADATA_STORE] : ['documents'], 'readwrite');
    const store = transaction.objectStore('documents');
    let failure: unknown;
    let value: T;
    let finished = false;
    let aborted = false;
    const abort = (error: unknown) => {
      failure = error;
      aborted = true;
      try { transaction.abort(); } catch { /* Already aborted. */ }
    };
    const timeout = setTimeout(() => abort(new Error('Device transaction timed out')), 30_000);
    transaction.oncomplete = () => {
      clearTimeout(timeout);
      if (finished) resolve(value);
      else reject(new Error('Device transaction closed before the operation completed'));
    };
    transaction.onerror = () => {
      clearTimeout(timeout);
      reject(failure ?? transaction.error ?? new Error('Device transaction failed'));
    };
    transaction.onabort = () => {
      clearTimeout(timeout);
      reject(failure ?? transaction.error ?? new Error('Device transaction failed'));
    };
    const read = (path: string) => new Promise<StoredDocument | undefined>((done, fail) => {
      try {
        if (uid) assertWorkspacePath(uid, path);
        const request = store.get(path);
        request.onsuccess = () => done(request.result as StoredDocument | undefined);
        request.onerror = () => fail(request.error ?? new Error('Device transaction read failed'));
      } catch (error) { fail(error); }
    });
    const write = async (mutations: LocalMutation[]) => {
      let changed = false;
      for (const mutation of mutations) {
        const previous = await read(mutation.path);
        const data = mutation.apply(previous?.data);
        if (uid && localDocumentsEqual(previous?.data, data)) continue;
        changed = true;
        await new Promise<void>((done, fail) => {
          const request = data === undefined ? store.delete(mutation.path) : store.put({ path: mutation.path, data });
          request.onsuccess = () => done();
          request.onerror = () => fail(request.error ?? new Error('Device transaction write failed'));
        });
      }
      return changed;
    };
    // Callers only perform IndexedDB reads and synchronous transforms, so microtask
    // continuations keep the transaction alive naturally without a sentinel read loop.
    void Promise.resolve().then(() => update(read)).then(async (result) => {
      if (aborted) return;
      value = result.value;
      if (uid) {
        validateAccountCommit(uid, result.mutations, result.outboxRecords ?? []);
      }
      const changed = await write(result.mutations);
      if (uid && changed) {
        validateAccountCommit(uid, result.mutations, result.outboxRecords ?? []);
        const outbox = transaction.objectStore(ACCOUNT_OUTBOX_STORE);
        const metadata = transaction.objectStore(WORKSPACE_METADATA_STORE);
        const request = metadata.get(uid);
        request.onsuccess = () => {
          const previous = request.result ?? { uid };
          let sequence = Number(previous.lastOutboxSequence) || 0;
          for (const record of result.outboxRecords ?? []) outbox.add({ ...record, sequence: ++sequence });
          metadata.put({ ...previous, lastOutboxSequence: sequence });
        };
        request.onerror = () => abort(request.error ?? new Error('Could not update outbox metadata'));
      }
      finished = true;
    }).catch(abort);
  });
}

export async function readAllLocalDocuments(prefix?: string): Promise<StoredDocument[]> {
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('documents', 'readonly');
    const store = transaction.objectStore('documents');
    const request = prefix
      ? store.getAll(IDBKeyRange.bound(prefix, `${prefix}\uffff`))
      : store.getAll();
    request.onerror = () => reject(request.error ?? new Error('Could not read device documents'));
    transaction.oncomplete = () => resolve((request.result as StoredDocument[]) ?? []);
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not read device documents'));
  });
}

export async function countLocalDocuments(prefix?: string): Promise<number> {
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('documents', 'readonly');
    const store = transaction.objectStore('documents');
    const request = prefix
      ? store.count(IDBKeyRange.bound(prefix, `${prefix}\uffff`))
      : store.count();
    request.onerror = () => reject(request.error ?? new Error('Could not count device documents'));
    transaction.oncomplete = () => resolve(typeof request.result === 'number' ? request.result : 0);
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not count device documents'));
  });
}

export async function restoreLocalDocuments(
  docs: StoredDocument[],
  mode: 'if-empty' | 'replace' = 'if-empty',
): Promise<number> {
  if (!docs.length) return 0;
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('documents', 'readwrite');
    const store = transaction.objectStore('documents');
    let written = 0;
    const apply = async () => {
      for (const item of docs) {
        if (!item || typeof item.path !== 'string' || !item.path || !item.data || typeof item.data !== 'object') {
          continue;
        }
        if (mode === 'if-empty') {
          const existing = await new Promise<StoredDocument | undefined>((done, fail) => {
            const req = store.get(item.path);
            req.onsuccess = () => done(req.result as StoredDocument | undefined);
            req.onerror = () => fail(req.error);
          });
          if (existing) continue;
        }
        await new Promise<void>((done, fail) => {
          const req = store.put({ path: item.path, data: item.data });
          req.onsuccess = () => { written += 1; done(); };
          req.onerror = () => fail(req.error);
        });
      }
    };
    void apply().catch(() => {
      try { transaction.abort(); } catch { /* Already aborted. */ }
    });
    transaction.oncomplete = () => resolve(written);
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not restore device documents'));
  });
}

export async function readOfflineIntentRecords(uid?: string): Promise<Record<string, unknown>[]> {
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(OFFLINE_INTENTS_STORE, 'readonly');
    const store = transaction.objectStore(OFFLINE_INTENTS_STORE);
    const request = uid ? store.index('by_uid').getAll(uid) : store.getAll();
    transaction.oncomplete = () => resolve((request.result as Record<string, unknown>[]) ?? []);
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not read queued actions'));
  });
}

export async function putOfflineIntentRecord(record: Record<string, unknown>): Promise<void> {
  const db = await openLocalDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(OFFLINE_INTENTS_STORE, 'readwrite');
    transaction.objectStore(OFFLINE_INTENTS_STORE).put(record);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not save queued action'));
  });
}

export async function deleteOfflineIntentRecord(id: string): Promise<void> {
  const db = await openLocalDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(OFFLINE_INTENTS_STORE, 'readwrite');
    transaction.objectStore(OFFLINE_INTENTS_STORE).delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not remove queued action'));
  });
}

export async function restoreOfflineIntentRecords(records: Record<string, unknown>[]): Promise<number> {
  if (!records.length) return 0;
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(OFFLINE_INTENTS_STORE, 'readwrite');
    const store = transaction.objectStore(OFFLINE_INTENTS_STORE);
    let written = 0;
    const apply = async () => {
      for (const item of records) {
        if (!item || typeof item.id !== 'string' || !item.id || typeof item.uid !== 'string') continue;
        const existing = await new Promise<Record<string, unknown> | undefined>((done, fail) => {
          const req = store.get(item.id as string);
          req.onsuccess = () => done(req.result as Record<string, unknown> | undefined);
          req.onerror = () => fail(req.error);
        });
        if (existing) continue;
        await new Promise<void>((done, fail) => {
          const req = store.put(item);
          req.onsuccess = () => { written += 1; done(); };
          req.onerror = () => fail(req.error);
        });
      }
    };
    void apply().catch(() => {
      try { transaction.abort(); } catch { /* Already aborted. */ }
    });
    transaction.oncomplete = () => resolve(written);
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not restore queued actions'));
  });
}

function localDocumentsEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => localDocumentsEqual(item, b[i]));
  const left = Object.keys(a);
  const right = Object.keys(b);
  return left.length === right.length && left.every(key => Object.prototype.hasOwnProperty.call(b, key) && localDocumentsEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

function assertWorkspaceUid(uid: string): void {
  if (!uid || uid.includes('/')) throw new Error('Invalid workspace identity');
}

function assertWorkspacePath(uid: string, path: string): void {
  assertWorkspaceUid(uid);
  if (!path.startsWith(`users/${uid}/`) || path.split('/').some(part => !part)) {
    throw new Error('Document belongs to another workspace');
  }
}

function validateAccountCommit(uid: string, mutations: LocalMutation[], records: AccountOutboxRecord[]): void {
  assertWorkspaceUid(uid);
  if (uid === LOCAL_WORKSPACE_UID) throw new Error('The device workspace does not have a cloud outbox');
  for (const mutation of mutations) assertWorkspacePath(uid, mutation.path);
  for (const record of records) {
    if (record.uid !== uid || !record.id || !Number.isFinite(record.createdAt) || !Array.isArray(record.ops)) {
      throw new Error('Invalid account outbox record');
    }
    for (const guard of record.guards ?? []) assertWorkspacePath(uid, guard.path);
    for (const op of record.ops) {
      if (typeof op.path !== 'string') throw new Error('Outbox operation needs a document path');
      assertWorkspacePath(uid, op.path);
    }
  }
}

/** The document edit and its replay journal either both commit or both roll back. */
export async function commitAccountMutations(uid: string, mutations: LocalMutation[], outboxRecords: AccountOutboxRecord[]): Promise<void> {
  validateAccountCommit(uid, mutations, outboxRecords);
  await transactAccountDocuments(uid, async () => ({ value: undefined, mutations, outboxRecords }));
}

export async function transactAccountDocuments<T>(
  uid: string,
  update: (read: (path: string) => Promise<StoredDocument | undefined>) => Promise<{ value: T; mutations: LocalMutation[]; outboxRecords: AccountOutboxRecord[] }>,
): Promise<T> {
  validateAccountCommit(uid, [], []);
  return transactDocuments(update, uid);
}

export async function readAccountOutbox(uid: string): Promise<AccountOutboxRecord[]> {
  assertWorkspaceUid(uid);
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(ACCOUNT_OUTBOX_STORE, 'readonly');
    const request = transaction.objectStore(ACCOUNT_OUTBOX_STORE).index('by_uid').getAll(uid);
    transaction.oncomplete = () => resolve((request.result as AccountOutboxRecord[]).sort((a, b) => (a.sequence !== undefined && b.sequence !== undefined ? a.sequence - b.sequence : a.createdAt - b.createdAt) || a.id.localeCompare(b.id)));
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not read cloud sync journal'));
  });
}

export async function updateAccountOutbox(record: AccountOutboxRecord): Promise<void> {
  validateAccountCommit(record.uid, [], [record]);
  const db = await openLocalDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(ACCOUNT_OUTBOX_STORE, 'readwrite');
    const store = transaction.objectStore(ACCOUNT_OUTBOX_STORE);
    const request = store.get(record.id);
    let failure: Error | undefined;
    request.onsuccess = () => {
      const existing = request.result as AccountOutboxRecord | undefined;
      if (!existing || existing.uid !== record.uid) {
        failure = new Error('Queued change belongs to another workspace or was already acknowledged');
        transaction.abort();
      } else store.put(record);
    };
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Could not update cloud sync journal'));
  });
}

/** Never acknowledge another account's journal, even when passed its record ID. */
export async function ackAccountOutbox(uid: string, ids: string[]): Promise<void> {
  assertWorkspaceUid(uid);
  if (!ids.length) return;
  const db = await openLocalDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(ACCOUNT_OUTBOX_STORE, 'readwrite');
    const store = transaction.objectStore(ACCOUNT_OUTBOX_STORE);
    for (const id of ids) {
      const request = store.get(id);
      request.onsuccess = () => {
        if ((request.result as AccountOutboxRecord | undefined)?.uid === uid) store.delete(id);
      };
    }
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not acknowledge cloud sync journal'));
  });
}

/** Persist a cloud snapshot without overwriting local edits waiting for sync.
 * A complete collection/document scope may remove missing records; filtered or
 * limited queries must omit that scope and only upsert returned documents.
 */
export async function hydrateAccountDocuments(
  uid: string,
  documents: StoredDocument[],
  scope: { collectionPath?: string; documentPath?: string } = {},
  shouldApply: () => boolean = () => true,
): Promise<string[]> {
  validateAccountCommit(uid, documents.map(item => ({ path: item.path, apply: () => item.data })), []);
  if (scope.collectionPath) assertWorkspacePath(uid, scope.collectionPath);
  if (scope.documentPath) assertWorkspacePath(uid, scope.documentPath);
  if (scope.collectionPath && scope.documentPath) throw new Error('Choose one snapshot scope');
  for (const item of documents) {
    if (scope.documentPath && item.path !== scope.documentPath) throw new Error('Snapshot document is outside its scope');
    if (scope.collectionPath && item.path.slice(0, item.path.lastIndexOf('/')) !== scope.collectionPath) throw new Error('Snapshot document is outside its collection');
  }
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['documents', ACCOUNT_OUTBOX_STORE], 'readwrite');
    const store = transaction.objectStore('documents');
    const queued = transaction.objectStore(ACCOUNT_OUTBOX_STORE).index('by_uid').getAll(uid);
    const changed: string[] = [];
    queued.onsuccess = () => {
      if (!shouldApply()) return;
      const protectedPaths = new Set((queued.result as AccountOutboxRecord[]).flatMap(record => record.ops.map(op => op.path as string)));
      const incoming = new Set(documents.map(item => item.path));
      for (const document of documents) {
        if (protectedPaths.has(document.path)) continue;
        const existing = store.get(document.path);
        existing.onsuccess = () => {
          if (!localDocumentsEqual((existing.result as StoredDocument | undefined)?.data, document.data)) { store.put(document); changed.push(document.path); }
        };
      }
      const removeMissing = (path: string) => {
        if (!protectedPaths.has(path) && !incoming.has(path)) {
          const existing = store.get(path);
          existing.onsuccess = () => { if (existing.result) { store.delete(path); changed.push(path); } };
        }
      };
      if (scope.documentPath) removeMissing(scope.documentPath);
      if (scope.collectionPath) {
        const collectionPath = scope.collectionPath;
        const existing = store.getAllKeys(IDBKeyRange.bound(`${collectionPath}/`, `${collectionPath}/\uffff`));
        existing.onsuccess = () => {
          for (const key of existing.result) {
            const path = String(key);
            if (!path.slice(collectionPath.length + 1).includes('/')) removeMissing(path);
          }
        };
      }
    };
    transaction.oncomplete = () => resolve(changed);
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not hydrate account documents'));
  });
}

/** Seed legacy cache documents once, preserving newer documents and pending deletes. */
export async function migrateLocalWorkspaceDocuments(uid: string, documents: StoredDocument[], markComplete = true): Promise<number> {
  assertWorkspaceUid(uid);
  for (const item of documents) assertWorkspacePath(uid, item.path);
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['documents', ACCOUNT_OUTBOX_STORE, WORKSPACE_METADATA_STORE], 'readwrite');
    const store = transaction.objectStore('documents');
    const metadata = transaction.objectStore(WORKSPACE_METADATA_STORE);
    let written = 0;
    const status = metadata.get(uid);
    status.onsuccess = () => {
      if (status.result?.cacheMigrationComplete) return;
      const queued = transaction.objectStore(ACCOUNT_OUTBOX_STORE).index('by_uid').getAll(uid);
      queued.onsuccess = () => {
        const protectedPaths = new Set((queued.result as AccountOutboxRecord[]).flatMap(record => record.ops.map(op => op.path as string)));
        for (const item of documents) {
          if (protectedPaths.has(item.path)) continue;
          const existing = store.get(item.path);
          existing.onsuccess = () => {
            if (!existing.result) { store.put(item); written += 1; }
          };
        }
        if (markComplete) metadata.put({ ...(status.result ?? {}), uid, cacheMigrationComplete: true, migratedAt: Date.now() });
      };
    };
    transaction.oncomplete = () => resolve(written);
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not migrate saved workspace'));
  });
}

/** One recovery unit: document values, pending deletes/writes, and migration status. */
export interface WorkspaceSnapshotData {
  documents: StoredDocument[];
  offlineIntents: Record<string, unknown>[];
  accountOutbox: AccountOutboxRecord[];
  workspaceMetadata?: Record<string, unknown>;
}

const SNAPSHOT_STORES = ['documents', OFFLINE_INTENTS_STORE, ACCOUNT_OUTBOX_STORE, WORKSPACE_METADATA_STORE];

function snapshotDocumentRange(prefix: string): IDBKeyRange {
  return IDBKeyRange.bound(prefix, `${prefix}\uffff`);
}

/** Read documents and their replay journal from exactly the same IDB revision. */
export async function exportWorkspaceSnapshotData(uid: string, prefixes: string[]): Promise<WorkspaceSnapshotData> {
  assertWorkspaceUid(uid);
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(SNAPSHOT_STORES, 'readonly');
    const documents = prefixes.map(prefix => transaction.objectStore('documents').getAll(snapshotDocumentRange(prefix)));
    const intents = transaction.objectStore(OFFLINE_INTENTS_STORE).index('by_uid').getAll(uid);
    const outbox = transaction.objectStore(ACCOUNT_OUTBOX_STORE).index('by_uid').getAll(uid);
    const metadata = transaction.objectStore(WORKSPACE_METADATA_STORE).get(uid);
    transaction.oncomplete = () => resolve({
      documents: documents.flatMap(request => request.result as StoredDocument[]),
      offlineIntents: intents.result as Record<string, unknown>[],
      accountOutbox: outbox.result as AccountOutboxRecord[],
      ...(metadata.result ? { workspaceMetadata: metadata.result as Record<string, unknown> } : {}),
    });
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not export workspace recovery data'));
  });
}

/** Counts rather than loading histories just to decide whether recovery is needed. */
export async function hasWorkspaceSnapshotData(uid: string, prefixes: string[]): Promise<boolean> {
  assertWorkspaceUid(uid);
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(SNAPSHOT_STORES, 'readonly');
    const counts = [
      ...prefixes.map(prefix => transaction.objectStore('documents').count(snapshotDocumentRange(prefix))),
      transaction.objectStore(OFFLINE_INTENTS_STORE).index('by_uid').count(uid),
      transaction.objectStore(ACCOUNT_OUTBOX_STORE).index('by_uid').count(uid),
      transaction.objectStore(WORKSPACE_METADATA_STORE).count(uid),
    ];
    transaction.oncomplete = () => resolve(counts.some(request => request.result > 0));
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not inspect workspace recovery data'));
  });
}

/** A concurrent edit wins over automatic recovery. Never merge a stale journal
 * into a live workspace: pending deletes and values must be recovered together. */
export async function restoreWorkspaceSnapshotDataIfEmpty(
  uid: string,
  prefixes: string[],
  snapshot: WorkspaceSnapshotData,
): Promise<{ restored: boolean; documents: number; offlineIntents: number; accountOutbox: number }> {
  assertWorkspaceUid(uid);
  for (const document of snapshot.documents) {
    if (!document || typeof document.path !== 'string' || !prefixes.some(prefix => document.path.startsWith(prefix))
      || !document.data || typeof document.data !== 'object' || Array.isArray(document.data)) {
      throw new Error('Invalid workspace recovery document');
    }
  }
  for (const intent of snapshot.offlineIntents) {
    if (!intent || intent.uid !== uid || typeof intent.id !== 'string' || !intent.id) throw new Error('Invalid workspace recovery action');
  }
  if (uid === LOCAL_WORKSPACE_UID) {
    if (snapshot.accountOutbox.length) throw new Error('The device workspace cannot restore cloud changes');
  } else validateAccountCommit(uid, [], snapshot.accountOutbox);
  if (snapshot.workspaceMetadata && snapshot.workspaceMetadata.uid !== uid) throw new Error('Invalid workspace recovery metadata');
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(SNAPSHOT_STORES, 'readwrite');
    const counts = [
      ...prefixes.map(prefix => transaction.objectStore('documents').count(snapshotDocumentRange(prefix))),
      transaction.objectStore(OFFLINE_INTENTS_STORE).index('by_uid').count(uid),
      transaction.objectStore(ACCOUNT_OUTBOX_STORE).index('by_uid').count(uid),
      transaction.objectStore(WORKSPACE_METADATA_STORE).count(uid),
    ];
    let restored = false;
    let completed = 0;
    for (const count of counts) count.onsuccess = () => {
      completed += 1;
      if (completed !== counts.length || counts.some(request => request.result > 0)) return;
      // add(), rather than put(), also protects records belonging to a different
      // account in the unlikely event of a globally colliding action ID.
      for (const document of snapshot.documents) transaction.objectStore('documents').add(document);
      for (const intent of snapshot.offlineIntents) transaction.objectStore(OFFLINE_INTENTS_STORE).add(intent);
      for (const record of snapshot.accountOutbox) transaction.objectStore(ACCOUNT_OUTBOX_STORE).add(record);
      if (snapshot.workspaceMetadata) transaction.objectStore(WORKSPACE_METADATA_STORE).add(snapshot.workspaceMetadata);
      restored = true;
    };
    transaction.oncomplete = () => resolve({
      restored,
      documents: restored ? snapshot.documents.length : 0,
      offlineIntents: restored ? snapshot.offlineIntents.length : 0,
      accountOutbox: restored ? snapshot.accountOutbox.length : 0,
    });
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not restore workspace recovery data'));
  });
}

/** Rewrite a recovery decision and the affected local documents atomically.
 * The callback sees edits committed by every window before this transaction.
 */
export async function rewriteAccountOutbox(
  uid: string,
  rewrite: (records: AccountOutboxRecord[]) => { records: AccountOutboxRecord[]; mutations: LocalMutation[] },
): Promise<string[]> {
  validateAccountCommit(uid, [], []);
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['documents', ACCOUNT_OUTBOX_STORE], 'readwrite');
    const outbox = transaction.objectStore(ACCOUNT_OUTBOX_STORE);
    const documents = transaction.objectStore('documents');
    const request = outbox.index('by_uid').getAll(uid);
    let failure: unknown;
    let paths: string[] = [];
    request.onsuccess = () => {
      try {
        const previous = (request.result as AccountOutboxRecord[]).sort((a, b) => (a.sequence !== undefined && b.sequence !== undefined ? a.sequence - b.sequence : a.createdAt - b.createdAt) || a.id.localeCompare(b.id));
        const result = rewrite(previous);
        validateAccountCommit(uid, result.mutations, result.records);
        const existingIds = new Set(previous.map(item => item.id));
        if (result.records.some(item => !existingIds.has(item.id))) throw new Error('Recovery may only rewrite existing queued changes');
        const retained = new Set(result.records.map(item => item.id));
        for (const item of previous) if (!retained.has(item.id)) outbox.delete(item.id);
        for (const item of result.records) outbox.put(item);
        paths = result.mutations.map(item => item.path);
        const step = (index: number) => {
          if (index === result.mutations.length) return;
          const mutation = result.mutations[index];
          const read = documents.get(mutation.path);
          read.onsuccess = () => {
            try {
              const next = mutation.apply((read.result as StoredDocument | undefined)?.data);
              const write = next === undefined ? documents.delete(mutation.path) : documents.put({ path: mutation.path, data: next });
              write.onsuccess = () => step(index + 1);
            } catch (error) { failure = error; transaction.abort(); }
          };
        };
        step(0);
      } catch (error) { failure = error; transaction.abort(); }
    };
    transaction.oncomplete = () => resolve(paths);
    transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Could not save sync recovery decision'));
  });
}


/** Documents and their pending-write metadata come from the same local revision. */
export async function readAccountLocalSnapshot(uid: string, path: string, isDocument: boolean): Promise<{ documents: StoredDocument[]; pendingPaths: Set<string> }> {
  assertWorkspacePath(uid, path);
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['documents', ACCOUNT_OUTBOX_STORE], 'readonly');
    const store = transaction.objectStore('documents');
    const documents = isDocument ? store.get(path) : store.getAll(IDBKeyRange.bound(`${path}/`, `${path}/\uffff`));
    const queued = transaction.objectStore(ACCOUNT_OUTBOX_STORE).index('by_uid').getAll(uid);
    transaction.oncomplete = () => resolve({
      documents: isDocument ? (documents.result ? [documents.result] : []) : (documents.result as StoredDocument[]).filter(item => !item.path.slice(path.length + 1).includes('/')),
      pendingPaths: new Set((queued.result as AccountOutboxRecord[]).flatMap(record => record.ops.map(op => String(op.path)))),
    });
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not read saved account data'));
  });
}


export async function isWorkspaceCacheMigrated(uid: string): Promise<boolean> {
  assertWorkspaceUid(uid);
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(WORKSPACE_METADATA_STORE, 'readonly');
    const request = transaction.objectStore(WORKSPACE_METADATA_STORE).get(uid);
    transaction.oncomplete = () => resolve(Boolean(request.result?.cacheMigrationComplete));
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not inspect workspace migration'));
  });
}

export async function readUserCacheEntries(uid: string): Promise<CacheEntryRecord[]> {
  assertWorkspaceUid(uid);
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(CACHE_ENTRIES_STORE, 'readonly');
    const request = transaction.objectStore(CACHE_ENTRIES_STORE).index('by_uid').getAll(uid);
    transaction.oncomplete = () => resolve((request.result as CacheEntryRecord[]) ?? []);
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not read workspace cache entries'));
  });
}

export async function putCacheEntries(entries: CacheEntryRecord[]): Promise<void> {
  if (!entries.length) return;
  const db = await openLocalDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(CACHE_ENTRIES_STORE, 'readwrite');
    const store = transaction.objectStore(CACHE_ENTRIES_STORE);
    for (const entry of entries) store.put(entry);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not save workspace cache entries'));
  });
}

export async function deleteUserCacheEntries(uid: string): Promise<void> {
  assertWorkspaceUid(uid);
  const db = await openLocalDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(CACHE_ENTRIES_STORE, 'readwrite');
    const store = transaction.objectStore(CACHE_ENTRIES_STORE);
    const request = store.index('by_uid').getAllKeys(uid);
    request.onsuccess = () => {
      for (const key of request.result) store.delete(key);
    };
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not clear workspace cache entries'));
  });
}

export async function clearAllCacheEntries(): Promise<void> {
  const db = await openLocalDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(CACHE_ENTRIES_STORE, 'readwrite');
    transaction.objectStore(CACHE_ENTRIES_STORE).clear();
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not clear all cache entries'));
  });
}

/** Releases the cached IndexedDB connection so database deletion is not self-blocked. */
export async function closeLocalDatabase(): Promise<void> {
  const pending = database;
  database = undefined;
  if (!pending) return;
  try {
    const db = await pending;
    db.close();
  } catch {
    // Ignore failed open handles during teardown/reset.
  }
}

