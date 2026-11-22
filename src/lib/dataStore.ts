/** Application data boundary: cloud accounts use Firestore; the device workspace uses IndexedDB.
 * Keep platform storage choices here rather than in productivity components.
 */
import * as cloud from 'firebase/firestore';
import { LOCAL_WORKSPACE_UID, commitLocalMutations, transactLocalDocuments, readLocalCollection, readLocalDocument, type LocalMutation } from './storage/localDatabase';
import { mergeLocalValues, updateLocalFields, type LocalTransform } from './storage/localValues';
import { getFirestoreNetworkPaused, isTransientNetworkError, reportFirestoreNetworkFailure, reportFirestoreNetworkHealthy } from './firebaseNetwork';
import { createCloudWriteBuffer, CLOUD_SYNC_DEBOUNCE_MS, type BufferedCloudOp } from './cloudWriteBuffer';
export { Timestamp } from 'firebase/firestore';
export type { DocumentReference } from 'firebase/firestore';
export { collection, doc } from 'firebase/firestore';
export { CLOUD_SYNC_DEBOUNCE_MS };

type Constraint = { kind: 'where'; field: string; op: string; value: unknown } | { kind: 'order'; field: string; direction: string } | { kind: 'limit'; count: number };
type Selection = { path: string; constraints: Constraint[] };
export type CloudWriteHealth = {
  pendingWrites: number;
  pendingSnapshotWrites: number;
  bufferedWrites: number;
  nextSyncAt: number | null;
  lastWriteError: string | null;
  lastSuccessfulWriteAt: number | null;
};
let cloudWriteHealth: CloudWriteHealth = {
  pendingWrites: 0,
  pendingSnapshotWrites: 0,
  bufferedWrites: 0,
  nextSyncAt: null,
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
function normalizeCloudRecord(value: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!value) return undefined;
  return mergeLocalValues({}, value, decode, true);
}

function comparableValue(value: unknown): any {
  if (value instanceof cloud.Timestamp) return value.toMillis();
  if (value && typeof value === 'object' && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  return value;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  const ca = comparableValue(a);
  const cb = comparableValue(b);
  if (ca === cb) return true;
  if (ca && cb && typeof ca === 'object' && typeof cb === 'object') {
    return JSON.stringify(ca) === JSON.stringify(cb);
  }
  return false;
}

function matchesConstraints(data: Record<string, unknown>, list: Constraint[]): boolean {
  const revived = revive(data);
  for (const spec of list) {
    if (spec.kind !== 'where') continue;
    const raw = fieldValue(revived, spec.field);
    const value = comparableValue(raw);
    const target = comparableValue(spec.value);
    switch (spec.op) {
      case '==':
        if (!valuesEqual(raw, spec.value)) return false;
        break;
      case '!=':
        if (raw === undefined || valuesEqual(raw, spec.value)) return false;
        break;
      case 'array-contains':
        if (!Array.isArray(raw) || !raw.some(item => valuesEqual(item, spec.value))) return false;
        break;
      case 'array-contains-any':
        if (!Array.isArray(raw) || !Array.isArray(spec.value) || !raw.some(item => (spec.value as unknown[]).some(candidate => valuesEqual(item, candidate)))) return false;
        break;
      case '<':
        if (value === undefined || value === null || target === undefined || target === null || !(value < target)) return false;
        break;
      case '<=':
        if (value === undefined || value === null || target === undefined || target === null || !(value <= target)) return false;
        break;
      case '>':
        if (value === undefined || value === null || target === undefined || target === null || !(value > target)) return false;
        break;
      case '>=':
        if (value === undefined || value === null || target === undefined || target === null || !(value >= target)) return false;
        break;
      case 'in':
        if (!Array.isArray(spec.value) || !spec.value.some(candidate => valuesEqual(raw, candidate))) return false;
        break;
      case 'not-in':
        if (raw === undefined || !Array.isArray(spec.value) || spec.value.some(candidate => valuesEqual(raw, candidate))) return false;
        break;
      default:
        throw new Error(`Unsupported query operator: ${spec.op}`);
    }
  }
  return true;
}

function sortAndLimitSnapshots(docs: any[], constraintsList: Constraint[]): any[] {
  let result = docs;
  const orders = constraintsList.filter((item): item is Extract<Constraint, { kind: 'order' }> => item.kind === 'order');
  if (orders.length > 0) {
    result = result.filter(docSnap => orders.every(spec => docSnap.get(spec.field) !== undefined));
    result.sort((a, b) => {
      for (const spec of orders) {
        const av = comparableValue(a.get(spec.field));
        const bv = comparableValue(b.get(spec.field));
        const cmp = av < bv ? -1 : av > bv ? 1 : 0;
        if (cmp) return spec.direction === 'desc' ? -cmp : cmp;
      }
      return a.ref.path.localeCompare(b.ref.path);
    });
  }
  for (const spec of constraintsList) {
    if (spec.kind === 'limit') result = result.slice(0, spec.count);
  }
  return result;
}

async function readSnapshot(reference: cloud.Query | cloud.DocumentReference): Promise<any> {
  if (reference.type === 'document') {
    const docRef = reference as cloud.DocumentReference;
    const stored = await readLocalDocument(docRef.path);
    return documentSnapshot(docRef, stored?.data);
  }
  const selection = selections.get(reference);
  const collectionPath = selection?.path ?? (reference as cloud.CollectionReference).path;
  const firestore = (reference as cloud.CollectionReference).firestore;
  const constraintsList = selection?.constraints ?? [];
  const rows = await readLocalCollection(collectionPath);
  const matching = rows
    .filter((row) => matchesConstraints(row.data, constraintsList))
    .map((row) => documentSnapshot(cloud.doc(firestore, row.path), row.data));
  const docs = sortAndLimitSnapshots(matching, constraintsList);
  return {
    docs,
    empty: docs.length === 0,
    size: docs.length,
    forEach: (fn: (value: unknown) => void) => docs.forEach(fn),
    metadata: { fromCache: false, hasPendingWrites: false, isEqual: () => false },
    docChanges: () => [],
    query: reference,
  };
}

type CloudSubscriptionEntry = {
  path: string;
  isDoc: boolean;
  reemit: () => void;
};
const cloudSubscriptions = new Set<CloudSubscriptionEntry>();

function notifyCloudSubscriptions(paths: string[]) {
  for (const sub of cloudSubscriptions) {
    if (paths.some((p) => (sub.isDoc ? p === sub.path : p === sub.path || p.slice(0, p.lastIndexOf('/')) === sub.path))) {
      sub.reemit();
    }
  }
}

const cloudWriteBuffer = createCloudWriteBuffer({
  debounceMs: CLOUD_SYNC_DEBOUNCE_MS,
  decodeTransform: decode,
  commitOps: async (ops) => {
    const byDb = new Map<cloud.Firestore, BufferedCloudOp[]>();
    for (const op of ops) {
      const firestore = op.ref.firestore;
      const list = byDb.get(firestore);
      if (list) list.push(op);
      else byDb.set(firestore, [op]);
    }
    for (const [firestore, group] of byDb) {
      for (let offset = 0; offset < group.length; offset += 450) {
        const chunk = group.slice(offset, offset + 450);
        const batch = cloud.writeBatch(firestore);
        for (const op of chunk) {
          if (op.kind === 'delete') {
            batch.delete(op.ref);
          } else if (op.kind === 'set') {
            if (op.options) batch.set(op.ref, op.data as cloud.DocumentData, op.options);
            else batch.set(op.ref, op.data as cloud.DocumentData);
          } else if (op.fields.length > 0) {
            const args: unknown[] = [];
            for (const [segs, val] of op.fields) {
              args.push(segs.length === 1 ? segs[0] : new cloud.FieldPath(...segs), val);
            }
            (batch.update as (...params: unknown[]) => unknown)(op.ref, ...args);
          }
        }
        await trackCloudWrite(batch.commit(), true);
      }
    }
  },
  onHealthChange: ({ bufferedWrites, nextSyncAt }) => {
    cloudWriteHealth = { ...cloudWriteHealth, bufferedWrites, nextSyncAt };
    publishCloudWriteHealth();
  },
  onOverlayChange: (paths) => {
    notifyCloudSubscriptions(paths);
  },
});

export function flushBufferedCloudWrites(): Promise<{ flushed: number; failed: number }> {
  return cloudWriteBuffer.flush();
}

export function clearBufferedCloudWrites(): void {
  cloudWriteBuffer.clear();
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      void cloudWriteBuffer.flush().catch(() => {});
    }
  });
  window.addEventListener('pagehide', () => {
    void cloudWriteBuffer.flush().catch(() => {});
  });
}

function seedRawSnapshot(snapshot: any, isDoc: boolean) {
  if (!snapshot) return;
  if (isDoc) {
    cloudWriteBuffer.seedKnownDoc(snapshot.ref.path, snapshot.exists() ? normalizeCloudRecord(snapshot.data()) : undefined);
    return;
  }
  for (const docSnap of snapshot.docs ?? []) {
    cloudWriteBuffer.seedKnownDoc(docSnap.ref.path, normalizeCloudRecord(docSnap.data()));
  }
}

function overlayCloudSnapshot(ref: cloud.Query | cloud.DocumentReference, selection: Selection | undefined, rawSnapshot: any): any {
  if (!rawSnapshot) return rawSnapshot;
  if (ref.type === 'document') {
    const entry = cloudWriteBuffer.getOverlay(ref.path);
    if (!entry) return rawSnapshot;
    const snap = documentSnapshot(ref, entry.exists ? entry.data : undefined);
    return {
      ...snap,
      metadata: rawSnapshot.metadata ?? snap.metadata,
    };
  }
  const collectionPath = selection?.path ?? (ref as cloud.CollectionReference).path;
  const entries = cloudWriteBuffer.entriesForCollection(collectionPath);
  if (entries.length === 0) return rawSnapshot;

  const docsByPath = new Map<string, any>();
  for (const docSnap of rawSnapshot.docs ?? []) {
    docsByPath.set(docSnap.ref.path, docSnap);
  }
  const firestore = (ref as cloud.CollectionReference).firestore;
  const constraintsList = selection?.constraints ?? [];
  for (const [path, entry] of entries) {
    if (!entry.exists || !entry.data || !matchesConstraints(entry.data, constraintsList)) {
      docsByPath.delete(path);
    } else {
      const synthetic = documentSnapshot(cloud.doc(firestore, path), entry.data);
      docsByPath.set(path, synthetic);
    }
  }

  const docs = sortAndLimitSnapshots([...docsByPath.values()], constraintsList);

  return {
    ...rawSnapshot,
    docs,
    empty: docs.length === 0,
    size: docs.length,
    forEach: (fn: (value: unknown) => void) => docs.forEach(fn),
  };
}

export const getDoc = (async (ref: cloud.DocumentReference) => {
  if (localPath(ref.path)) return readSnapshot(ref);
  const buffered = cloudWriteBuffer.getOverlay(ref.path);
  if (buffered) return documentSnapshot(ref, buffered.exists ? buffered.data : undefined);
  const snap = await trackCloudRead(cloud.getDoc(ref));
  seedRawSnapshot(snap, true);
  return snap;
}) as typeof cloud.getDoc;

export const getDocFromCache = (async (ref: cloud.DocumentReference) => {
  if (localPath(ref.path)) return readSnapshot(ref);
  const buffered = cloudWriteBuffer.getOverlay(ref.path);
  if (buffered) return documentSnapshot(ref, buffered.exists ? buffered.data : undefined);
  const snap = await cloud.getDocFromCache(ref);
  seedRawSnapshot(snap, true);
  return snap;
}) as typeof cloud.getDocFromCache;

export const getDocs = (async (ref: cloud.Query) => {
  const selection = selections.get(ref);
  const path = selection?.path ?? (ref as cloud.CollectionReference).path;
  if (localPath(path)) return readSnapshot(ref);
  const raw = await trackCloudRead(cloud.getDocs(ref));
  seedRawSnapshot(raw, false);
  return overlayCloudSnapshot(ref, selection, raw);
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
    let latestRawSnapshot: any;
    const isDoc = ref.type === 'document';
    const subEntry: CloudSubscriptionEntry = {
      path,
      isDoc,
      reemit: () => {
        if (!latestRawSnapshot) return;
        next(overlayCloudSnapshot(ref, selection, latestRawSnapshot));
      },
    };
    cloudSubscriptions.add(subEntry);
    let unsubscribe = () => {};
    try {
      unsubscribe = (cloud.onSnapshot as (...args: any[]) => () => void)(
        ref,
        { includeMetadataChanges: true },
        (snapshot: any) => {
          latestRawSnapshot = snapshot;
          seedRawSnapshot(snapshot, isDoc);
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
          next(overlayCloudSnapshot(ref, selection, snapshot));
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
      cloudSubscriptions.delete(subEntry);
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
        let snapshot: any;
        try {
          snapshot = await readSnapshot(ref);
        } catch (failure) {
          for (const listener of created.listeners) listener.error?.(failure as Error);
          reading = false;
          if (dirty && created.listeners.size) created.refresh();
          return;
        }
        try {
          created.snapshot = snapshot;
          for (const listener of created.listeners) listener.next(snapshot);
        } catch (failure) {
          console.error('[dataStore] Snapshot subscriber threw unexpectedly:', failure);
        } finally { reading = false; if (dirty && created.listeners.size) created.refresh(); }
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
export const setDoc = (async (ref: cloud.DocumentReference, data: unknown, options?: cloud.SetOptions) => {
  if (localPath(ref.path)) return commit([mutation(ref, 'set', data, options)]);
  cloudWriteBuffer.enqueue([{ kind: 'set', ref, data: data as Record<string, unknown>, options }]);
}) as typeof cloud.setDoc;
function updateArgs(args: unknown[]): Array<[string[], unknown]> {
  if (typeof args[0] !== 'string' && !(args[0] instanceof FieldPath)) {
    return Object.entries(args[0] as Record<string, unknown>).map(([key, item]): [string[], unknown] => [key.split('.'), item]);
  }
  const result: Array<[string[], unknown]> = [];
  for (let i = 0; i < args.length; i += 2) {
    const field = args[i];
    result.push([typeof field === 'string' ? field.split('.') : fields.get(field as object)!, args[i + 1]]);
  }
  return result;
}
export const updateDoc = (async (ref: cloud.DocumentReference, ...args: unknown[]) => {
  if (localPath(ref.path)) return commit([mutation(ref, 'update', updateArgs(args))]);
  cloudWriteBuffer.enqueue([{ kind: 'update', ref, fields: updateArgs(args) }]);
}) as typeof cloud.updateDoc;
export const deleteDoc = (async (ref: cloud.DocumentReference) => {
  if (localPath(ref.path)) return commit([mutation(ref, 'delete')]);
  cloudWriteBuffer.enqueue([{ kind: 'delete', ref }]);
}) as typeof cloud.deleteDoc;
export const addDoc = (async (ref: cloud.CollectionReference, data: cloud.DocumentData) => {
  const created = cloud.doc(ref);
  await setDoc(created, data);
  return created;
}) as typeof cloud.addDoc;
export const writeBatch = ((db: cloud.Firestore) => {
  const pendingLocal: LocalMutation[] = [];
  const pendingCloud: BufferedCloudOp[] = [];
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
      if (use(ref)) pendingLocal.push(mutation(ref, 'set', data, options));
      else pendingCloud.push({ kind: 'set', ref, data: data as Record<string, unknown>, options });
      return batch;
    },
    update(ref: cloud.DocumentReference, ...args: unknown[]) {
      if (use(ref)) pendingLocal.push(mutation(ref, 'update', updateArgs(args)));
      else pendingCloud.push({ kind: 'update', ref, fields: updateArgs(args) });
      return batch;
    },
    delete(ref: cloud.DocumentReference) {
      if (use(ref)) pendingLocal.push(mutation(ref, 'delete'));
      else pendingCloud.push({ kind: 'delete', ref });
      return batch;
    },
    commit() {
      if (committed) return Promise.reject(new Error('Batch has already been committed'));
      committed = true;
      if (mode === 'local') return commit(pendingLocal);
      cloudWriteBuffer.enqueue(pendingCloud);
      return Promise.resolve();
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
    await cloudWriteBuffer.flush();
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
  if (paths.length > 0 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('karmyatra:workspace-mutated', { detail: { source: 'localDb', paths } }));
  }
  return result;
}
