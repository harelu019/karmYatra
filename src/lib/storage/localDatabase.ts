/** Durable device storage port. A native implementation can replace this module later. */
export const LOCAL_WORKSPACE_UID = 'karmyatra-local-workspace';
export type StoredDocument = { path: string; data: Record<string, unknown> };
export type LocalMutation = { path: string; apply: (previous: StoredDocument['data'] | undefined) => StoredDocument['data'] | undefined };
export const OFFLINE_INTENTS_STORE = 'offlineIntents';
let database: Promise<IDBDatabase> | undefined;

export function openLocalDatabase(): Promise<IDBDatabase> {
  if (database) return database;
  database = new Promise((resolve, reject) => {
    const request = indexedDB.open('karmyatra-workspace', 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('documents')) {
        db.createObjectStore('documents', { keyPath: 'path' });
      }
      if (!db.objectStoreNames.contains(OFFLINE_INTENTS_STORE)) {
        const intents = db.createObjectStore(OFFLINE_INTENTS_STORE, { keyPath: 'id' });
        intents.createIndex('by_uid', 'uid', { unique: false });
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
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function readLocalCollection(path: string): Promise<StoredDocument[]> {
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('documents', 'readonly');
    const request = transaction.objectStore('documents').getAll(IDBKeyRange.bound(`${path}/`, `${path}/\uffff`));
    transaction.oncomplete = () => resolve((request.result as StoredDocument[]).filter(item => !item.path.slice(path.length + 1).includes('/')));
    transaction.onabort = () => reject(transaction.error);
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
      request.onsuccess = () => {
        try {
          const data = mutation.apply((request.result as StoredDocument | undefined)?.data);
          const write = data === undefined ? store.delete(mutation.path) : store.put({ path: mutation.path, data });
          write.onsuccess = () => step(index + 1);
        } catch (error) { failure = error; transaction.abort(); }
      };
    };
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Device storage write failed'));
    step(0);
  });
}

/** Serializes a read/modify/write operation across windows in one IDB transaction. */
export async function transactLocalDocuments<T>(
  update: (read: (path: string) => Promise<StoredDocument | undefined>) => Promise<{ value: T; mutations: LocalMutation[] }>,
): Promise<T> {
  const db = await openLocalDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction('documents', 'readwrite');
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
    transaction.onabort = () => {
      clearTimeout(timeout);
      reject(failure ?? transaction.error ?? new Error('Device transaction failed'));
    };
    // Keep the transaction active across promise continuations until all reads
    // and queued writes finish. It never escapes to a second IDB transaction.
    const keepAlive = () => {
      if (finished || aborted) return;
      try { store.get('__karmyatra_transaction__').onsuccess = keepAlive; }
      catch (error) { abort(error); }
    };
    const read = (path: string) => new Promise<StoredDocument | undefined>((done, fail) => {
      try {
        const request = store.get(path);
        request.onsuccess = () => done(request.result as StoredDocument | undefined);
        request.onerror = () => fail(request.error ?? new Error('Device transaction read failed'));
      } catch (error) { fail(error); }
    });
    const write = async (mutations: LocalMutation[]) => {
      for (const mutation of mutations) {
        const previous = await read(mutation.path);
        const data = mutation.apply(previous?.data);
        await new Promise<void>((done, fail) => {
          const request = data === undefined ? store.delete(mutation.path) : store.put({ path: mutation.path, data });
          request.onsuccess = () => done();
          request.onerror = () => fail(request.error ?? new Error('Device transaction write failed'));
        });
      }
    };
    keepAlive();
    void Promise.resolve().then(() => update(read)).then(async (result) => {
      value = result.value;
      await write(result.mutations);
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
