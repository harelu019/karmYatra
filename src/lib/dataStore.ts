/** Application data boundary: cloud accounts use Firestore; the device workspace uses IndexedDB.
 * Keep platform storage choices here rather than in productivity components.
 */
import * as cloud from 'firebase/firestore';
import { LOCAL_WORKSPACE_UID, commitLocalMutations, transactLocalDocuments, readLocalCollection, readLocalDocument, type LocalMutation } from './storage/localDatabase';
import { mergeLocalValues, updateLocalFields, type LocalTransform } from './storage/localValues';
import { getFirestoreNetworkPaused, isTransientNetworkError, reportFirestoreNetworkFailure, reportFirestoreNetworkHealthy } from './firebaseNetwork';
export { Timestamp } from 'firebase/firestore';
export type { DocumentReference } from 'firebase/firestore';
export { collection, doc } from 'firebase/firestore';

type Constraint = { kind: 'where'; field: string; op: string; value: unknown } | { kind: 'order'; field: string; direction: string } | { kind: 'limit'; count: number };
type Selection = { path: string; constraints: Constraint[] };
export type CloudWriteHealth = {
  pendingWrites: number;
  pendingSnapshotWrites: number;
  lastWriteError: string | null;
  lastSuccessfulWriteAt: number | null;
};
let cloudWriteHealth: CloudWriteHealth = {
  pendingWrites: 0,
  pendingSnapshotWrites: 0,
  lastWriteError: null,
  lastSuccessfulWriteAt: null,
};
const pendingWriteSnapshotIds = new Set<number>();
const cloudWriteListeners = new Set<(health: CloudWriteHealth) => void>();
function publishCloudWriteHealth() {
  const snapshot = { ...cloudWriteHealth, pendingSnapshotWrites: pendingWriteSnapshotIds.size };
  cloudWriteHealth = snapshot;
  for (const listener of cloudWriteListeners) listener(snapshot);
}
export function getCloudWriteHealth(): CloudWriteHealth {
  return { ...cloudWriteHealth, pendingSnapshotWrites: pendingWriteSnapshotIds.size };
}
export function subscribeCloudWriteHealth(listener: (health: CloudWriteHealth) => void): () => void {
  cloudWriteListeners.add(listener);
  listener(getCloudWriteHealth());
  return () => cloudWriteListeners.delete(listener);
}

export type CloudReadHealth = {
  pendingServerReads: number;
  failedReads: number;
  pendingLocalReads: number;
  failedLocalReads: number;
};
let cloudReadHealth: CloudReadHealth = { pendingServerReads: 0, failedReads: 0, pendingLocalReads: 0, failedLocalReads: 0 };
let nextCloudReadId = 0;
const cloudReadStates = new Map<number, 'pending' | 'failed'>();
let nextLocalReadId = 0;
const localReadStates = new Map<number, 'pending' | 'failed'>();
const cloudReadListeners = new Set<(health: CloudReadHealth) => void>();
function publishCloudReadHealth() {
  let pendingServerReads = 0;
  let failedReads = 0;
  let pendingLocalReads = 0;
  let failedLocalReads = 0;
  for (const state of cloudReadStates.values()) {
    if (state === 'pending') pendingServerReads += 1;
    else failedReads += 1;
  }
  for (const state of localReadStates.values()) {
    if (state === 'pending') pendingLocalReads += 1;
    else failedLocalReads += 1;
  }
  if (pendingServerReads === cloudReadHealth.pendingServerReads && failedReads === cloudReadHealth.failedReads &&
      pendingLocalReads === cloudReadHealth.pendingLocalReads && failedLocalReads === cloudReadHealth.failedLocalReads) return;
  cloudReadHealth = { pendingServerReads, failedReads, pendingLocalReads, failedLocalReads };
  for (const listener of cloudReadListeners) listener(cloudReadHealth);
}
export function getCloudReadHealth(): CloudReadHealth { return cloudReadHealth; }
export function subscribeCloudReadHealth(listener: (health: CloudReadHealth) => void): () => void {
  cloudReadListeners.add(listener);
  listener(getCloudReadHealth());
  return () => cloudReadListeners.delete(listener);
}
function trackCloudRead<T>(promise: Promise<T>): Promise<T> {
  return promise.then((result) => {
    reportFirestoreNetworkHealthy();
    return result;
  }, (error: unknown) => {
    reportFirestoreNetworkFailure(error);
    throw error;
  });
}

function isCloudWriteOffline(): boolean {
  return (typeof navigator !== 'undefined' && navigator.onLine === false) || getFirestoreNetworkPaused();
}

function trackCloudWrite<T>(promise: Promise<T>, queueable = false): Promise<T> {
  cloudWriteHealth = { ...cloudWriteHealth, pendingWrites: cloudWriteHealth.pendingWrites + 1 };
  publishCloudWriteHealth();
  const tracked = promise.then((result) => {
    reportFirestoreNetworkHealthy();
    cloudWriteHealth = {
      ...cloudWriteHealth,
      pendingWrites: Math.max(0, cloudWriteHealth.pendingWrites - 1),
      lastWriteError: null,
      lastSuccessfulWriteAt: Date.now(),
    };
    publishCloudWriteHealth();
    return result;
  }, (error: unknown) => {
    reportFirestoreNetworkFailure(error);
    cloudWriteHealth = {
      ...cloudWriteHealth,
      pendingWrites: Math.max(0, cloudWriteHealth.pendingWrites - 1),
      lastWriteError: isTransientNetworkError(error)
        ? null
        : (error instanceof Error ? error.message : 'A cloud save failed'),
    };
    publishCloudWriteHealth();
    throw error;
  });
  if (queueable && isCloudWriteOffline()) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('karmyatra:workspace-mutated', { detail: { source: 'cloud-queued' } }));
    }
    void tracked.catch(() => {});
    return Promise.resolve(undefined as T);
  }
  return tracked;
}
const selections = new WeakMap<object, Selection>();
const constraints = new WeakMap<object, Constraint>();
const transforms = new WeakMap<object, LocalTransform>();
const fields = new WeakMap<object, string[]>();
const TIMESTAMP_TAG = '__karmyatra_timestamp_v1';
const localPath = (path: string) => path.startsWith(`users/${LOCAL_WORKSPACE_UID}/`);

export const where: typeof cloud.where = (field, op, value) => {
  if (typeof field !== 'string') throw new Error('Query field must be a string');
  const result = cloud.where(field, op, value);
  constraints.set(result, { kind: 'where', field, op, value });
  return result;
};
export const orderBy: typeof cloud.orderBy = (field, direction = 'asc') => {
  if (typeof field !== 'string') throw new Error('Order field must be a string');
  const result = cloud.orderBy(field, direction);
  constraints.set(result, { kind: 'order', field, direction });
  return result;
};
export const limit: typeof cloud.limit = count => {
  const result = cloud.limit(count);
  constraints.set(result, { kind: 'limit', count });
  return result;
};
export const query = ((source: cloud.Query, ...parts: cloud.QueryConstraint[]) => {
  const result = cloud.query(source, ...parts);
  const base = selections.get(source) ?? { path: (source as cloud.CollectionReference).path, constraints: [] };
  selections.set(result, { path: base.path, constraints: [...base.constraints, ...parts.map(part => {
    const spec = constraints.get(part);
    if (!spec) throw new Error('Unsupported application query constraint');
    return spec;
  })] });
  return result;
}) as typeof cloud.query;

export class FieldPath extends cloud.FieldPath {
  constructor(...segments: string[]) { super(...segments); fields.set(this, segments); }
}
export const deleteField = () => {
  const value = cloud.deleteField(); transforms.set(value, { kind: 'delete' }); return value;
};
export const arrayUnion = (...values: unknown[]) => {
  const value = cloud.arrayUnion(...values); transforms.set(value, { kind: 'union', values }); return value;
};
export const arrayRemove = (...values: unknown[]) => {
  const value = cloud.arrayRemove(...values); transforms.set(value, { kind: 'remove', values }); return value;
};
export const serverTimestamp = () => {
  const value = cloud.serverTimestamp(); transforms.set(value, { kind: 'timestamp', value: { [TIMESTAMP_TAG]: Date.now() } }); return value;
};
const decode = (value: unknown): LocalTransform | undefined => {
  if (value instanceof cloud.Timestamp) return { kind: 'timestamp', value: { [TIMESTAMP_TAG]: value.toMillis() } };
  return value && typeof value === 'object' ? transforms.get(value) : undefined;
};
function revive(value: unknown): any {
  if (!value || typeof value !== 'object') return value;
  if (TIMESTAMP_TAG in value) return cloud.Timestamp.fromMillis((value as Record<string, number>)[TIMESTAMP_TAG]);
  if (Array.isArray(value)) return value.map(revive);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, revive(item)]));
}
function fieldValue(data: Record<string, any>, field: string): any {
  return field.split('.').reduce((value, key) => value?.[key], data);
}
function documentSnapshot(ref: cloud.DocumentReference, data: Record<string, unknown> | undefined) {
  return { id: ref.id, ref, exists: () => data !== undefined, data: () => data ? revive(data) : undefined,
    get: (field: string) => data ? fieldValue(revive(data), field) : undefined,
    metadata: { fromCache: false, hasPendingWrites: false, isEqual: () => false } };
}
async function readSnapshot(reference: cloud.Query | cloud.DocumentReference): Promise<any> {
  if (reference.type === 'document') return documentSnapshot(reference, (await readLocalDocument(reference.path))?.data);
  const selection = selections.get(reference) ?? { path: (reference as cloud.CollectionReference).path, constraints: [] };
  let documents = await readLocalCollection(selection.path);
  for (const spec of selection.constraints.filter(item => item.kind === 'where')) {
    if (spec.kind !== 'where') continue;
    documents = documents.filter(item => {
      const value = fieldValue(revive(item.data), spec.field);
      switch (spec.op) {
        case '==': return value === spec.value;
        case 'array-contains': return Array.isArray(value) && value.some(item => JSON.stringify(item) === JSON.stringify(spec.value));
        case '<': return value !== undefined && value < (spec.value as any);
        case 'in': return Array.isArray(spec.value) && spec.value.includes(value);
        case '>=': return value >= (spec.value as any);
        case '<=': return value <= (spec.value as any);
        default: throw new Error(`Unsupported application filter: ${spec.op}`);
      }
    });
  }
  const orders = selection.constraints.filter(item => item.kind === 'order');
  documents = documents.filter(item => orders.every(spec => spec.kind !== 'order' || fieldValue(item.data, spec.field) !== undefined));
  documents.sort((a, b) => {
    for (const spec of orders) {
      if (spec.kind !== 'order') continue;
      const av = fieldValue(revive(a.data), spec.field); const bv = fieldValue(revive(b.data), spec.field);
      const comparison = av < bv ? -1 : av > bv ? 1 : 0;
      if (comparison) return spec.direction === 'desc' ? -comparison : comparison;
    }
    return a.path.localeCompare(b.path);
  });
  for (const spec of selection.constraints) if (spec.kind === 'limit') documents = documents.slice(0, spec.count);
  const docs = documents.map(item => documentSnapshot(cloud.doc(reference.firestore, item.path), item.data));
  return { docs, empty: !docs.length, size: docs.length, forEach: (fn: (value: unknown) => void) => docs.forEach(fn), metadata: { fromCache: false, hasPendingWrites: false } };
}
export const getDoc = ((ref: cloud.DocumentReference) => localPath(ref.path) ? readSnapshot(ref) : trackCloudRead(cloud.getDoc(ref))) as typeof cloud.getDoc;
export const getDocFromCache = ((ref: cloud.DocumentReference) => localPath(ref.path) ? readSnapshot(ref) : cloud.getDocFromCache(ref)) as typeof cloud.getDocFromCache;
export const getDocs = ((ref: cloud.Query) => {
  const path = selections.get(ref)?.path ?? (ref as cloud.CollectionReference).path;
  return localPath(path) ? readSnapshot(ref) : trackCloudRead(cloud.getDocs(ref));
}) as typeof cloud.getDocs;

type Listener = { next: (snapshot: any) => void; error?: (error: Error) => void };
type Subscription = { path: string; refresh: () => void; listeners: Set<Listener>; snapshot?: any };
const subscriptions = new Map<string, Subscription>();
let channel: BroadcastChannel | undefined;
function notify(paths: string[]) {
  for (const subscription of subscriptions.values()) if (paths.some(path => path === subscription.path || path.slice(0, path.lastIndexOf('/')) === subscription.path)) subscription.refresh();
}
function getChannel() {
  if (!channel && typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel('karmyatra-local-data');
      channel.onmessage = event => { if (Array.isArray(event.data) && event.data.every(path => typeof path === 'string')) notify(event.data); };
    } catch {
      // IndexedDB remains usable when the WebView/browser blocks cross-tab messaging.
      channel = undefined;
    }
  }
  return channel;
}
export const onSnapshot = ((ref: cloud.Query | cloud.DocumentReference, next: Listener['next'], error?: Listener['error']) => {
  const selection = selections.get(ref);
  const path = selection?.path ?? (ref as cloud.DocumentReference).path;
  if (!localPath(path)) {
    const readId = ++nextCloudReadId;
    cloudReadStates.set(readId, 'pending');
    publishCloudReadHealth();
    let unsubscribe = () => {};
    try {
      unsubscribe = (cloud.onSnapshot as (...args: any[]) => () => void)(
        ref,
        { includeMetadataChanges: true },
        (snapshot: any) => {
          const hadPending = pendingWriteSnapshotIds.has(readId);
          const hasPending = Boolean(snapshot?.metadata?.hasPendingWrites);
          if (hasPending) pendingWriteSnapshotIds.add(readId);
          else pendingWriteSnapshotIds.delete(readId);
          if (hadPending !== hasPending) publishCloudWriteHealth();

          if (snapshot?.metadata?.fromCache) {
            cloudReadStates.set(readId, 'pending');
          } else {
            cloudReadStates.delete(readId);
            reportFirestoreNetworkHealthy();
          }
          publishCloudReadHealth();
          next(snapshot);
        },
        (failure: Error) => {
          reportFirestoreNetworkFailure(failure);
          cloudReadStates.set(readId, 'failed');
          publishCloudReadHealth();
          error?.(failure);
        },
      );
    } catch (failure) {
      reportFirestoreNetworkFailure(failure);
      cloudReadStates.set(readId, 'failed');
      publishCloudReadHealth();
      error?.(failure instanceof Error ? failure : new Error('Cloud data listener could not start.'));
    }
    return () => {
      unsubscribe();
      if (pendingWriteSnapshotIds.delete(readId)) publishCloudWriteHealth();
      if (cloudReadStates.delete(readId)) publishCloudReadHealth();
    };
  }
  const readId = ++nextLocalReadId;
  localReadStates.set(readId, 'pending');
  publishCloudReadHealth();
  getChannel();
  const key = `${ref.type}:${path}:${JSON.stringify(selection?.constraints ?? [])}`;
  let subscription = subscriptions.get(key);
  if (!subscription) {
    let reading = false; let dirty = false;
    const created: Subscription = { path, listeners: new Set(), refresh: () => {
      dirty = true;
      if (reading) return;
      reading = true;
      const read = async () => {
        dirty = false;
        try {
          const snapshot = await readSnapshot(ref);
          created.snapshot = snapshot;
          for (const listener of created.listeners) listener.next(snapshot);
        } catch (failure) { for (const listener of created.listeners) listener.error?.(failure as Error); }
        finally { reading = false; if (dirty && created.listeners.size) created.refresh(); }
      };
      void read();
    } };
    subscription = created;
    subscriptions.set(key, subscription);
  }
  const listener = {
    next: (snapshot: any) => {
      if (localReadStates.delete(readId)) publishCloudReadHealth();
      next(snapshot);
    },
    error: (failure: Error) => {
      localReadStates.set(readId, 'failed');
      publishCloudReadHealth();
      error?.(failure);
    },
  };
  subscription.listeners.add(listener);
  const current = subscription;
  if (current.snapshot) queueMicrotask(() => { if (current.listeners.has(listener)) listener.next(current.snapshot); });
  else current.refresh();
  return () => {
    current.listeners.delete(listener);
    if (!current.listeners.size) subscriptions.delete(key);
    if (localReadStates.delete(readId)) publishCloudReadHealth();
  };
}) as typeof cloud.onSnapshot;

function mutation(ref: cloud.DocumentReference, kind: 'set' | 'update' | 'delete', value?: unknown, options?: cloud.SetOptions): LocalMutation {
  if (!localPath(ref.path)) throw new Error('Cannot mix device and cloud writes');
  return { path: ref.path, apply: previous => {
    if (kind === 'delete') return undefined;
    if (kind === 'update') {
      const updates = Array.isArray(value) ? value as Array<[string[], unknown]> : Object.entries(value as Record<string, unknown>).map(([key, item]): [string[], unknown] => [key.split('.'), item]);
      return updateLocalFields(previous, updates, decode);
    }
    return mergeLocalValues(options && 'merge' in options && options.merge ? previous ?? {} : {}, value as Record<string, unknown>, decode, true);
  } };
}
async function commit(mutations: LocalMutation[]) {
  await commitLocalMutations(mutations);
  const paths = mutations.map(item => item.path);
  notify(paths);
  getChannel()?.postMessage(paths);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('karmyatra:workspace-mutated', { detail: { source: 'localDb', paths } }));
  }
}
export const setDoc = ((ref: cloud.DocumentReference, data: unknown, options?: cloud.SetOptions) =>
  localPath(ref.path)
    ? commit([mutation(ref, 'set', data, options)])
    : trackCloudWrite(
        options ? cloud.setDoc(ref, data as cloud.DocumentData, options) : cloud.setDoc(ref, data as cloud.DocumentData),
        true,
      )) as typeof cloud.setDoc;
function updateArgs(args: unknown[]): unknown {
  if (typeof args[0] !== 'string' && !(args[0] instanceof FieldPath)) return args[0];
  const result: Array<[string[], unknown]> = [];
  for (let i = 0; i < args.length; i += 2) {
    const field = args[i];
    result.push([typeof field === 'string' ? field.split('.') : fields.get(field as object)!, args[i + 1]]);
  }
  return result;
}
export const updateDoc = ((ref: cloud.DocumentReference, ...args: unknown[]) =>
  localPath(ref.path)
    ? commit([mutation(ref, 'update', updateArgs(args))])
    : trackCloudWrite((cloud.updateDoc as (...args: any[]) => Promise<void>)(ref, ...args), true)) as typeof cloud.updateDoc;
export const deleteDoc = ((ref: cloud.DocumentReference) =>
  localPath(ref.path)
    ? commit([mutation(ref, 'delete')])
    : trackCloudWrite(cloud.deleteDoc(ref), true)) as typeof cloud.deleteDoc;
export const addDoc = (async (ref: cloud.CollectionReference, data: cloud.DocumentData) => {
  if (!localPath(ref.path)) {
    if (isCloudWriteOffline()) {
      const created = cloud.doc(ref);
      await trackCloudWrite(cloud.setDoc(created, data), true);
      return created;
    }
    return trackCloudWrite(cloud.addDoc(ref, data));
  }
  const created = cloud.doc(ref);
  await setDoc(created, data);
  return created;
}) as typeof cloud.addDoc;
export const writeBatch = ((db: cloud.Firestore) => {
  const remote = cloud.writeBatch(db);
  const pending: LocalMutation[] = [];
  let mode: 'local' | 'cloud' | undefined;
  let committed = false;
  const use = (ref: cloud.DocumentReference) => {
    if (committed) throw new Error('Batch has already been committed');
    const next = localPath(ref.path) ? 'local' : 'cloud';
    if (mode && mode !== next) throw new Error('Cannot mix device and cloud writes');
    mode = next;
    return next === 'local';
  };
  const batch = {
    set(ref: cloud.DocumentReference, data: cloud.DocumentData, options?: cloud.SetOptions) {
      if (use(ref)) pending.push(mutation(ref, 'set', data, options));
      else if (options) remote.set(ref, data, options); else remote.set(ref, data);
      return batch;
    },
    update(ref: cloud.DocumentReference, ...args: unknown[]) {
      if (use(ref)) pending.push(mutation(ref, 'update', updateArgs(args)));
      else (remote.update as (...args: any[]) => unknown)(ref, ...args);
      return batch;
    },
    delete(ref: cloud.DocumentReference) { if (use(ref)) pending.push(mutation(ref, 'delete')); else remote.delete(ref); return batch; },
    commit() {
      if (committed) return Promise.reject(new Error('Batch has already been committed'));
      committed = true;
      return mode === 'local' ? commit(pending) : trackCloudWrite(remote.commit(), true);
    },
  };
  return batch;
}) as typeof cloud.writeBatch;

export type ApplicationTransaction = Pick<cloud.Transaction, 'get' | 'set' | 'update' | 'delete'>;
export type ApplicationTransactionOptions = cloud.TransactionOptions & { workspaceUid?: string };

/** Cloud transactions are server-confirmed; device transactions are fully offline. */
export async function runTransaction<T>(
  db: cloud.Firestore,
  update: (transaction: ApplicationTransaction) => Promise<T>,
  options: ApplicationTransactionOptions = {},
): Promise<T> {
  const { workspaceUid, ...cloudOptions } = options;
  const validate = (ref: cloud.DocumentReference, local: boolean) => {
    if (localPath(ref.path) !== local) throw new Error('Cannot mix device and cloud transaction records');
    if (workspaceUid && !ref.path.startsWith(`users/${workspaceUid}/`)) throw new Error('Transaction belongs to another workspace');
  };
  if (workspaceUid !== LOCAL_WORKSPACE_UID) {
    return trackCloudWrite(cloud.runTransaction(db, async (native) => {
      let writing = false;
      const transaction = {
        get(ref: cloud.DocumentReference) {
          validate(ref, false);
          if (writing) throw new Error('Transaction reads must precede writes');
          return native.get(ref);
        },
        set(ref: cloud.DocumentReference, data: cloud.DocumentData, setOptions?: cloud.SetOptions) {
          validate(ref, false); writing = true;
          if (setOptions) native.set(ref, data, setOptions); else native.set(ref, data);
          return transaction;
        },
        update(ref: cloud.DocumentReference, ...args: unknown[]) {
          validate(ref, false); writing = true;
          (native.update as (...values: any[]) => unknown)(ref, ...args);
          return transaction;
        },
        delete(ref: cloud.DocumentReference) { validate(ref, false); writing = true; native.delete(ref); return transaction; },
      };
      return update(transaction as unknown as ApplicationTransaction);
    }, cloudOptions));
  }
  const pending: LocalMutation[] = [];
  const result = await transactLocalDocuments(async (read) => {
    let writing = false;
    const transaction = {
      async get(ref: cloud.DocumentReference) {
        validate(ref, true);
        if (writing) throw new Error('Transaction reads must precede writes');
        return documentSnapshot(ref, (await read(ref.path))?.data);
      },
      set(ref: cloud.DocumentReference, data: cloud.DocumentData, setOptions?: cloud.SetOptions) {
        validate(ref, true); writing = true; pending.push(mutation(ref, 'set', data, setOptions)); return transaction;
      },
      update(ref: cloud.DocumentReference, ...args: unknown[]) {
        validate(ref, true); writing = true; pending.push(mutation(ref, 'update', updateArgs(args))); return transaction;
      },
      delete(ref: cloud.DocumentReference) { validate(ref, true); writing = true; pending.push(mutation(ref, 'delete')); return transaction; },
    };
    return { value: await update(transaction as unknown as ApplicationTransaction), mutations: pending };
  });
  const paths = pending.map((item) => item.path);
  notify(paths);
  getChannel()?.postMessage(paths);
  return result;
}
