/** Durable device storage port. A native implementation can replace this module later. */
export const LOCAL_WORKSPACE_UID = 'karmyatra-local-workspace';
export type StoredDocument = { path: string; data: Record<string, unknown> };
export type LocalMutation = { path: string; apply: (previous: StoredDocument['data'] | undefined) => StoredDocument['data'] | undefined };
let database: Promise<IDBDatabase> | undefined;

export function openLocalDatabase(): Promise<IDBDatabase> {
  if (database) return database;
  database = new Promise((resolve, reject) => {
    const request = indexedDB.open('karmyatra-workspace', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('documents', { keyPath: 'path' });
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
