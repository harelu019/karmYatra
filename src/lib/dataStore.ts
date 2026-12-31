/** Application data boundary: cloud accounts use Firestore; the device workspace uses IndexedDB.
 * Keep platform storage choices here rather than in productivity components.
 */
import * as cloud from 'firebase/firestore';
import { getAuth, onAuthStateChanged } from 'firebase/auth';
import { hydrateAccountDocuments, LOCAL_WORKSPACE_UID, commitLocalMutations, transactLocalDocuments, readLocalCollection, readLocalDocument, readAccountLocalSnapshot, readAccountOutbox, type LocalMutation } from './storage/localDatabase';
import { mergeLocalValues, updateLocalFields, type LocalTransform } from './storage/localValues';
import { getFirestoreNetworkPaused, subscribeFirestoreNetwork, isTransientNetworkError, reportFirestoreNetworkFailure, reportFirestoreNetworkHealthy } from './firebaseNetwork';
import { activateAccountSync as selectAccountSync, configureAccountSync, flushAccountWrites, isActiveAccount, isSelectedAccount, prepareAccountStorage, saveAccountWrites, transactAccountWrites, subscribeAccountSyncHealth } from './accountSync';
import { createCloudWriteBuffer, CLOUD_SYNC_DEBOUNCE_MS, type BufferedCloudOp } from './cloudWriteBuffer';
import { decodeFirestoreFieldNames, encodeFirestoreFieldKey, encodeFirestoreFieldNames, setFirestoreDocument } from './firestoreFieldNames';
export { Timestamp } from 'firebase/firestore';
export type { CollectionReference, DocumentReference, Firestore, Query } from 'firebase/firestore';
export { collection, doc, getDocsFromServer } from 'firebase/firestore';
export { CLOUD_SYNC_DEBOUNCE_MS };
export function activateAccountSync(db: cloud.Firestore, uid: string | null): void {
  accountDataRevision += 1;
  confirmedCloudPaths.clear(); confirmedCloudQueries.clear();
  selectAccountSync(db, uid);
}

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
let accountBufferedWrites = 0;
let accountNextSyncAt: number | null = null;
let accountPendingWrites = 0;
let trackedCloudWrites = 0;
const pendingWriteSnapshotIds = new Set<number>();
const cloudWriteListeners = new Set<(health: CloudWriteHealth) => void>();
function publishCloudWriteHealth() {
  const snapshot = { ...cloudWriteHealth, pendingWrites: trackedCloudWrites + accountPendingWrites, pendingSnapshotWrites: pendingWriteSnapshotIds.size };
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
  trackedCloudWrites += 1;
  publishCloudWriteHealth();
  const tracked = promise.then((result) => {
    reportFirestoreNetworkHealthy();
    trackedCloudWrites = Math.max(0, trackedCloudWrites - 1);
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
    trackedCloudWrites = Math.max(0, trackedCloudWrites - 1);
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
const accountUid = (path: string): string | undefined => path.startsWith('users/') && !localPath(path) ? path.split('/')[1] : undefined;
let accountDataRevision = 0;
const confirmedCloudPaths = new Set<string>();
const confirmedCloudQueries = new Map<string, Set<string>>();
function invalidateQueryMembership(paths: string[]) {
  for (const key of confirmedCloudQueries.keys()) if (paths.some(path => key.startsWith(`${path.slice(0, path.lastIndexOf('/'))}:`))) confirmedCloudQueries.delete(key);
}
const queryKey = (path: string, selection?: Selection) => `${path}:${JSON.stringify(selection?.constraints ?? [])}`;
function invalidateCloudConfirmation() { confirmedCloudPaths.clear(); confirmedCloudQueries.clear(); }
subscribeFirestoreNetwork(paused => { if (paused) invalidateCloudConfirmation(); });
if (typeof window !== 'undefined') window.addEventListener('offline', invalidateCloudConfirmation);

export const documentId = cloud.documentId;
const DOC_ID_SENTINEL = '__name__';
function resolveQueryField(field: string | cloud.FieldPath): string {
  if (typeof field === 'string') return field;
  if (field instanceof cloud.FieldPath && field.isEqual(cloud.documentId())) return DOC_ID_SENTINEL;
  throw new Error('Query field must be a string or documentId()');
}

export const where: typeof cloud.where = (field, op, value) => {
  const fieldKey = resolveQueryField(field);
  const result = cloud.where(field, op, value);
  constraints.set(result, { kind: 'where', field: fieldKey, op, value });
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
  if (value instanceof cloud.Timestamp) return { kind: 'timestamp', value: { [TIMESTAMP_TAG]: { seconds: value.seconds, nanoseconds: value.nanoseconds } } };
  return value && typeof value === 'object' ? transforms.get(value) : undefined;
};
function revive(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  if (TIMESTAMP_TAG in value) {
    const stored = (value as Record<string, unknown>)[TIMESTAMP_TAG];
    if (typeof stored === 'number' && Number.isFinite(stored)) return cloud.Timestamp.fromMillis(stored);
    if (stored && typeof stored === 'object') {
      const parts = stored as Record<string, unknown>;
      if (Number.isSafeInteger(parts.seconds) && Number.isInteger(parts.nanoseconds) &&
          (parts.nanoseconds as number) >= 0 && (parts.nanoseconds as number) < 1_000_000_000) {
        try { return new cloud.Timestamp(parts.seconds as number, parts.nanoseconds as number); }
        catch { /* Keep malformed legacy data inspectable instead of failing the entire snapshot. */ }
      }
    }
  }
  if (Array.isArray(value)) return value.map(revive);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, revive(item)]));
}
function fieldValue(data: Record<string, unknown>, field: string): unknown {
  return field.split('.').reduce<unknown>((value, key) => (value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined), data);
}
function documentSnapshot(ref: cloud.DocumentReference, data: Record<string, unknown> | undefined, pending = false) {
  return { id: ref.id, ref, exists: () => data !== undefined, data: () => data ? revive(data) as Record<string, unknown> : undefined,
    get: (field: string) => {
      if (!data) return undefined;
      const raw = fieldValue(data, field);
      return raw === undefined ? undefined : revive(raw);
    },
    metadata: { fromCache: !localPath(ref.path) && (isCloudWriteOffline() || !confirmedCloudPaths.has(ref.path)), hasPendingWrites: pending, isEqual: () => false } };
}
function normalizeCloudRecord(value: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!value) return undefined;
  return decodeFirestoreFieldNames(mergeLocalValues({}, value, decode, true)) as Record<string, unknown>;
}

function comparableValue(value: unknown): unknown {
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

function matchesConstraints(data: Record<string, unknown>, list: Constraint[], docId?: string): boolean {
  const revived = revive(data);
  for (const spec of list) {
    if (spec.kind !== 'where') continue;
    const raw = spec.field === DOC_ID_SENTINEL
      ? docId
      : (revived && typeof revived === 'object' ? fieldValue(revived as Record<string, unknown>, spec.field) : undefined);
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

type SnapshotItem = { get: (field: string) => unknown; ref: { path: string } };
function sortAndLimitSnapshots<T extends SnapshotItem>(docs: T[], constraintsList: Constraint[]): T[] {
  let result = docs;
  const orders = constraintsList.filter((item): item is Extract<Constraint, { kind: 'order' }> => item.kind === 'order');
  if (orders.length > 0) {
    result = result.filter(docSnap => orders.every(spec => docSnap.get(spec.field) !== undefined));
    result.sort((a, b) => {
      for (const spec of orders) {
        const av = comparableValue(a.get(spec.field)) as number | string;
        const bv = comparableValue(b.get(spec.field)) as number | string;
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

function readSnapshot(reference: cloud.DocumentReference): Promise<cloud.DocumentSnapshot>;
function readSnapshot(reference: cloud.Query): Promise<cloud.QuerySnapshot>;
function readSnapshot(reference: cloud.Query | cloud.DocumentReference): Promise<cloud.DocumentSnapshot | cloud.QuerySnapshot>;
async function readSnapshot(reference: cloud.Query | cloud.DocumentReference): Promise<cloud.DocumentSnapshot | cloud.QuerySnapshot> {
  const path = selections.get(reference)?.path ?? (reference as cloud.DocumentReference).path;
  const uid = accountUid(path);
  if (uid) await prepareAccountStorage(uid);
  const local = uid ? await readAccountLocalSnapshot(uid, path, reference.type === 'document') : undefined;
  if (reference.type === 'document') {
    const docRef = reference as cloud.DocumentReference;
    const stored = local ? local.documents[0] : await readLocalDocument(docRef.path);
    return documentSnapshot(docRef, stored?.data, local?.pendingPaths.has(docRef.path)) as unknown as cloud.DocumentSnapshot;
  }
  const selection = selections.get(reference);
  const collectionPath = selection?.path ?? (reference as cloud.CollectionReference).path;
  const firestore = (reference as cloud.CollectionReference).firestore;
  const constraintsList = selection?.constraints ?? [];
  const rows = local ? local.documents : await readLocalCollection(collectionPath);
  const confirmedRows = !isCloudWriteOffline() ? confirmedCloudQueries.get(queryKey(path, selection)) : undefined;
  const matching = rows
    .filter((row) => (!confirmedRows || confirmedRows.has(row.path) || local?.pendingPaths.has(row.path)) && matchesConstraints(row.data, constraintsList, row.path.slice(row.path.lastIndexOf('/') + 1)))
    .map((row) => documentSnapshot(cloud.doc(firestore, row.path), row.data, local?.pendingPaths.has(row.path)));
  const docs = sortAndLimitSnapshots(matching, constraintsList);
  return {
    docs,
    empty: docs.length === 0,
    size: docs.length,
    forEach: (fn: (value: unknown) => void) => docs.forEach(fn),
    metadata: { fromCache: !localPath(path) && (isCloudWriteOffline() || !(constraintsList.length ? confirmedRows : confirmedCloudPaths.has(path))), hasPendingWrites: Boolean(local && rows.some(row => local.pendingPaths.has(row.path))), isEqual: () => false },
    docChanges: () => [],
    query: reference,
  } as unknown as cloud.QuerySnapshot;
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
            setFirestoreDocument((data, options) => options ? batch.set(op.ref, data, options) : batch.set(op.ref, data), op.data, op.options);
          } else if (op.fields.length > 0) {
            (batch.update as (...params: unknown[]) => unknown)(op.ref, ...firestoreUpdateArgs(op.fields));
          }
        }
        await trackCloudWrite(batch.commit(), true);
      }
    }
  },
  onHealthChange: ({ bufferedWrites, nextSyncAt }) => {
    cloudWriteHealth = { ...cloudWriteHealth, bufferedWrites: bufferedWrites + accountBufferedWrites, nextSyncAt: accountNextSyncAt ?? nextSyncAt };
    publishCloudWriteHealth();
  },
  onOverlayChange: (paths) => {
    notifyCloudSubscriptions(paths);
  },
});

configureAccountSync({ normalize: normalizeCloudRecord, revive, onDocumentsChanged: paths => { accountDataRevision += 1; invalidateQueryMembership(paths); notify(paths); getChannel()?.postMessage(paths); if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('karmyatra:workspace-mutated', { detail: { source: 'accountDb', paths } })); } });
subscribeAccountSyncHealth(update => { accountBufferedWrites = update.bufferedWrites; accountNextSyncAt = update.nextSyncAt; accountPendingWrites = update.pendingWrites; const other = cloudWriteBuffer.getHealth(); cloudWriteHealth = { ...cloudWriteHealth, ...update, bufferedWrites: update.bufferedWrites + other.bufferedWrites, nextSyncAt: update.nextSyncAt ?? other.nextSyncAt }; publishCloudWriteHealth(); });

export async function flushBufferedCloudWrites(): Promise<{ flushed: number; failed: number }> {
  const account = await flushAccountWrites();
  const other = await cloudWriteBuffer.flush();
  return { flushed: account.flushed + other.flushed, failed: account.failed + other.failed };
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

function seedRawSnapshot(snapshot: cloud.DocumentSnapshot | cloud.QuerySnapshot | null | undefined, isDoc: boolean) {
  if (!snapshot) return;
  if (isDoc) {
    const docSnap = snapshot as cloud.DocumentSnapshot;
    cloudWriteBuffer.seedKnownDoc(docSnap.ref.path, docSnap.exists() ? normalizeCloudRecord(docSnap.data()) : undefined);
    return;
  }
  const querySnap = snapshot as cloud.QuerySnapshot;
  for (const docSnap of querySnap.docs ?? []) {
    cloudWriteBuffer.seedKnownDoc(docSnap.ref.path, normalizeCloudRecord(docSnap.data()));
  }
}

function overlayCloudSnapshot(
  ref: cloud.Query | cloud.DocumentReference,
  selection: Selection | undefined,
  rawSnapshot: cloud.DocumentSnapshot | cloud.QuerySnapshot | null | undefined,
): cloud.DocumentSnapshot | cloud.QuerySnapshot | null | undefined {
  if (!rawSnapshot) return rawSnapshot;
  if (ref.type === 'document') {
    const docSnap = rawSnapshot as cloud.DocumentSnapshot;
    const entry = cloudWriteBuffer.getOverlay(ref.path);
    if (!entry) return docSnap;
    const snap = documentSnapshot(ref, entry.exists ? entry.data : undefined);
    return {
      ...snap,
      metadata: docSnap.metadata ?? snap.metadata,
    } as unknown as cloud.DocumentSnapshot;
  }
  const collectionPath = selection?.path ?? (ref as cloud.CollectionReference).path;
  const entries = cloudWriteBuffer.entriesForCollection(collectionPath);
  if (entries.length === 0) return rawSnapshot;

  const querySnap = rawSnapshot as cloud.QuerySnapshot;
  const docsByPath = new Map<string, cloud.QueryDocumentSnapshot | ReturnType<typeof documentSnapshot>>();
  for (const docSnap of querySnap.docs ?? []) {
    docsByPath.set(docSnap.ref.path, docSnap);
  }
  const firestore = (ref as cloud.CollectionReference).firestore;
  const constraintsList = selection?.constraints ?? [];
  for (const [path, entry] of entries) {
    if (!entry.exists || !entry.data || !matchesConstraints(entry.data, constraintsList, path.slice(path.lastIndexOf('/') + 1))) {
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
  } as unknown as cloud.QuerySnapshot;
}

async function hydrateServerSnapshot(
  ref: cloud.Query | cloud.DocumentReference,
  selection: Selection | undefined,
  snapshot: cloud.DocumentSnapshot | cloud.QuerySnapshot,
  revision = accountDataRevision,
): Promise<void> {
  const path = selection?.path ?? (ref as cloud.DocumentReference).path;
  const uid = accountUid(path);
  if (revision !== accountDataRevision || !uid || !isActiveAccount(uid) || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
  await prepareAccountStorage(uid);
  if (!isActiveAccount(uid)) return;
  const isDoc = ref.type === 'document';
  const docs = isDoc ? (snapshot as cloud.DocumentSnapshot).exists() ? [snapshot as cloud.DocumentSnapshot] : [] : (snapshot as cloud.QuerySnapshot).docs;
  const rows = docs.map((snap: cloud.DocumentSnapshot) => ({ path: snap.ref.path, data: normalizeCloudRecord(snap.data())! }));
  const scope = isDoc ? { documentPath: path } : !(selection?.constraints.length) ? { collectionPath: path } : {};
  const changed = await hydrateAccountDocuments(uid, rows, scope, () => revision === accountDataRevision && isActiveAccount(uid));
  if (!isActiveAccount(uid) || revision !== accountDataRevision) return;
  if (isDoc || !selection?.constraints.length) confirmedCloudPaths.add(path);
  if (!isDoc) confirmedCloudQueries.set(queryKey(path, selection), new Set(rows.map((row: { path: string }) => row.path)));
  for (const row of rows) confirmedCloudPaths.add(row.path);
  notify([...changed, path]); if (changed.length) getChannel()?.postMessage(changed);
}

async function refreshAccountRead(ref: cloud.Query | cloud.DocumentReference, selection?: Selection): Promise<void> {
  const path = selection?.path ?? (ref as cloud.DocumentReference).path;
  const uid = accountUid(path);
  if (!uid || !isActiveAccount(uid) || isCloudWriteOffline()) return;
  const revision = accountDataRevision;
  const snapshot = ref.type === 'document' ? await trackCloudRead(cloud.getDocFromServer(ref)) : await trackCloudRead(cloud.getDocsFromServer(ref));
  await hydrateServerSnapshot(ref, selection, snapshot, revision);
}
async function boundedAccountRefresh(refresh: Promise<void>): Promise<void> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try { await Promise.race([refresh.catch(() => {}), new Promise<void>(resolve => { timeout = setTimeout(resolve, 2500); })]); }
  finally { if (timeout !== undefined) clearTimeout(timeout); }
}

export const getDoc = (async (ref: cloud.DocumentReference) => {
  if (localPath(ref.path)) return readSnapshot(ref);
  if (accountUid(ref.path)) {
    const local = await readSnapshot(ref);
    const refresh = refreshAccountRead(ref);
    if (!local.exists()) { await boundedAccountRefresh(refresh); return readSnapshot(ref); }
    void refresh.catch(() => {});
    return local;
  }
  const buffered = cloudWriteBuffer.getOverlay(ref.path);
  if (buffered) return documentSnapshot(ref, buffered.exists ? buffered.data : undefined);
  const snap = await trackCloudRead(cloud.getDoc(ref));
  seedRawSnapshot(snap, true);
  return snap;
}) as typeof cloud.getDoc;

export const getDocFromCache = (async (ref: cloud.DocumentReference) => {
  if (localPath(ref.path) || accountUid(ref.path)) return readSnapshot(ref);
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
  if (accountUid(path)) {
    const local = await readSnapshot(ref);
    const refresh = refreshAccountRead(ref, selection);
    if (local.empty) { await boundedAccountRefresh(refresh); return readSnapshot(ref); }
    void refresh.catch(() => {});
    return local;
  }
  const raw = await trackCloudRead(cloud.getDocs(ref));
  seedRawSnapshot(raw, false);
  return overlayCloudSnapshot(ref, selection, raw);
}) as typeof cloud.getDocs;

function withQueryMetadata(snapshot: cloud.QuerySnapshot, verified: boolean): cloud.QuerySnapshot {
  // readSnapshot returns a synthetic plain object, so spreading preserves all fields while updating metadata.
  return {
    ...snapshot,
    metadata: { hasPendingWrites: snapshot.metadata.hasPendingWrites, fromCache: !verified, isEqual: () => false },
  } as unknown as cloud.QuerySnapshot;
}

/** Backups explicitly refresh a whole collection, bounded for intermittent
 * connectivity. An old successful listener is insufficient to verify this read.
 */
export async function getFullCollectionForBackup(ref: cloud.CollectionReference): Promise<cloud.QuerySnapshot> {
  const uid = accountUid(ref.path);
  if (!uid) return getDocs(ref);
  let verified = false;
  let failure: unknown;
  const revision = accountDataRevision;
  if (isActiveAccount(uid) && !isCloudWriteOffline()) {
    await boundedAccountRefresh(refreshAccountRead(ref).then(() => { verified = revision === accountDataRevision && isActiveAccount(uid) && !isCloudWriteOffline(); }, error => { failure = error; }));
  }
  if (failure && !isTransientNetworkError(failure)) throw failure;
  const snapshot = await readSnapshot(ref);
  return withQueryMetadata(snapshot, verified);
}

/** On-demand full-history read for lifetime views when hot listeners are windowed. */
export async function getFullCollectionQuery(ref: cloud.Query): Promise<cloud.QuerySnapshot> {
  const selection = selections.get(ref);
  const path = selection?.path ?? (ref as cloud.CollectionReference).path;
  const uid = accountUid(path);
  if (!uid) return getDocs(ref);
  let verified = false;
  let failure: unknown;
  const revision = accountDataRevision;
  if (isActiveAccount(uid) && !isCloudWriteOffline()) {
    await boundedAccountRefresh(
      refreshAccountRead(ref, selection).then(
        () => { verified = revision === accountDataRevision && isActiveAccount(uid) && !isCloudWriteOffline(); },
        error => { failure = error; },
      ),
    );
  }
  if (failure && !isTransientNetworkError(failure)) throw failure;
  const snapshot = await readSnapshot(ref);
  return withQueryMetadata(snapshot, verified);
}

type Listener = { next: (snapshot: unknown) => void; error?: (error: Error) => void };
type Subscription = { path: string; refresh: () => void; listeners: Set<Listener>; snapshot?: unknown };
const subscriptions = new Map<string, Subscription>();
let channel: BroadcastChannel | undefined;
function notify(paths: string[]) {
  for (const subscription of subscriptions.values()) if (paths.some(path => path === subscription.path || path.slice(0, path.lastIndexOf('/')) === subscription.path)) subscription.refresh();
}
function getChannel() {
  if (!channel && typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel('karmyatra-local-data');
      channel.onmessage = event => { if (Array.isArray(event.data) && event.data.every(path => typeof path === 'string')) { accountDataRevision += 1; invalidateQueryMembership(event.data); notify(event.data); } };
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
  let stopCloud = () => {};
  if (accountUid(path)) {
    const uid = accountUid(path)!;
    const readId = ++nextCloudReadId;
    let disposed = false;
    let stopListener = () => {};
    let listeningUid: string | null = null;
    let hydrationQueue = Promise.resolve();
    const isDoc = ref.type === 'document';
    const startCloud = () => {
      const authUid = getAuth(ref.firestore.app).currentUser?.uid ?? null;
      if (disposed || (listeningUid === authUid && isSelectedAccount(uid))) return;
      stopListener(); stopListener = () => {}; listeningUid = authUid;
      if (authUid !== uid || !isSelectedAccount(uid)) {
        if (cloudReadStates.delete(readId)) publishCloudReadHealth();
        return;
      }
      cloudReadStates.set(readId, 'pending'); publishCloudReadHealth();
      try {
        stopListener = (cloud.onSnapshot as (target: cloud.Query | cloud.DocumentReference, options: { includeMetadataChanges: boolean }, onNext: (snap: cloud.DocumentSnapshot | cloud.QuerySnapshot) => void, onErr: (err: Error) => void) => () => void)(ref, { includeMetadataChanges: true }, (snapshot: cloud.DocumentSnapshot | cloud.QuerySnapshot) => {
          if (disposed || !isActiveAccount(uid) || getAuth(ref.firestore.app).currentUser?.uid !== uid) return;
          const revision = accountDataRevision;
          hydrationQueue = hydrationQueue.then(async () => {
            if (disposed) return;
            const authoritative = !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites;
            if (!authoritative) { cloudReadStates.set(readId, 'pending'); publishCloudReadHealth(); return; }
            await hydrateServerSnapshot(ref, selection, snapshot, revision);
            if (disposed || !isActiveAccount(uid)) return;
            cloudReadStates.delete(readId); reportFirestoreNetworkHealthy(); publishCloudReadHealth();
            // Removed filtered-query rows can mean deletion or a changed predicate.
            // Fetch unique removed docs in bounded parallel waves so bulk moves don't stall sequentially.
            if (!isDoc && selection?.constraints.length && 'docChanges' in snapshot) {
              const seenPaths = new Set<string>();
              const removedRefs: cloud.DocumentReference[] = [];
              for (const change of snapshot.docChanges()) {
                if (change.type !== 'removed') continue;
                const removedPath = change.doc.ref.path;
                if (seenPaths.has(removedPath)) continue;
                seenPaths.add(removedPath);
                removedRefs.push(change.doc.ref);
              }
              const REMOVED_FETCH_CONCURRENCY = 6;
              for (let start = 0; start < removedRefs.length; start += REMOVED_FETCH_CONCURRENCY) {
                if (disposed || !isActiveAccount(uid)) return;
                const wave = removedRefs.slice(start, start + REMOVED_FETCH_CONCURRENCY);
                const removedRevision = accountDataRevision;
                const results = await Promise.allSettled(
                  wave.map(async (removedRef) => {
                    const latest = await cloud.getDocFromServer(removedRef);
                    if (disposed || !isActiveAccount(uid)) return;
                    await hydrateServerSnapshot(removedRef, undefined, latest, removedRevision);
                  }),
                );
                if (disposed || !isActiveAccount(uid)) return;
                const firstRejected = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
                if (firstRejected) throw firstRejected.reason;
              }
            }
          }).catch(failure => { if (!disposed) { cloudReadStates.set(readId, 'failed'); publishCloudReadHealth(); error?.(failure); } });
        }, (failure: Error) => {
          if (disposed) return;
          reportFirestoreNetworkFailure(failure); cloudReadStates.set(readId, 'failed'); publishCloudReadHealth();
          if (!isTransientNetworkError(failure)) error?.(failure);
        });
      } catch (failure) {
        cloudReadStates.set(readId, 'failed'); publishCloudReadHealth();
        error?.(failure instanceof Error ? failure : new Error('Cloud data listener could not start.'));
      }
    };
    const stopAuth = onAuthStateChanged(getAuth(ref.firestore.app), startCloud);
    startCloud();
    stopCloud = () => { disposed = true; stopListener(); stopAuth(); if (cloudReadStates.delete(readId)) publishCloudReadHealth(); };
  } else if (!localPath(path)) {
    return cloud.onSnapshot(ref as cloud.DocumentReference, next, error);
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
        let snapshot: unknown;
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
    next: (snapshot: unknown) => {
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
    stopCloud();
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
  if (accountUid(ref.path)) return saveAccountWrites([{ kind: 'set', ref, data: data as Record<string, unknown>, options }], decode);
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
function firestoreUpdateArgs(updates: Array<[string[], unknown]>): unknown[] {
  const args: unknown[] = [];
  for (const [segments, value] of updates) {
    const safeSegments = segments.map(encodeFirestoreFieldKey);
    args.push(safeSegments.length === 1 ? safeSegments[0] : new cloud.FieldPath(...safeSegments), encodeFirestoreFieldNames(value));
  }
  return args;
}
export const updateDoc = (async (ref: cloud.DocumentReference, ...args: unknown[]) => {
  if (localPath(ref.path)) return commit([mutation(ref, 'update', updateArgs(args))]);
  if (accountUid(ref.path)) return saveAccountWrites([{ kind: 'update', ref, fields: updateArgs(args) }], decode);
  cloudWriteBuffer.enqueue([{ kind: 'update', ref, fields: updateArgs(args) }]);
}) as typeof cloud.updateDoc;
export const deleteDoc = (async (ref: cloud.DocumentReference) => {
  if (localPath(ref.path)) return commit([mutation(ref, 'delete')]);
  if (accountUid(ref.path)) return saveAccountWrites([{ kind: 'delete', ref }], decode);
  cloudWriteBuffer.enqueue([{ kind: 'delete', ref }]);
}) as typeof cloud.deleteDoc;
export const addDoc = (async (ref: cloud.CollectionReference, data: cloud.DocumentData) => {
  const created = cloud.doc(ref);
  await setDoc(created, data);
  return created;
}) as typeof cloud.addDoc;
export const writeBatch = ((_db: cloud.Firestore) => {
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
      if (pendingCloud.some(op => accountUid(op.ref.path))) return saveAccountWrites(pendingCloud, decode);
      cloudWriteBuffer.enqueue(pendingCloud);
      return Promise.resolve();
    },
  };
  return batch;
}) as typeof cloud.writeBatch;

export type ApplicationTransaction = Pick<cloud.Transaction, 'get' | 'set' | 'update' | 'delete'>;
export type ApplicationTransactionOptions = cloud.TransactionOptions & { workspaceUid?: string };

/** Ordinary account edits use the same immediate, atomic local behavior as the
 * device workspace, with their journal uploaded later by accountSync.
 */
export async function runLocalAccountTransaction<T>(
  db: cloud.Firestore,
  update: (transaction: ApplicationTransaction) => Promise<T>,
  options: { workspaceUid: string; guardedReads?: boolean | 'read-only' },
): Promise<T> {
  const { workspaceUid } = options;
  if (workspaceUid === LOCAL_WORKSPACE_UID) return runTransaction(db, update, options);
  return transactAccountWrites(db, workspaceUid, async read => {
    const ops: BufferedCloudOp[] = [];
    let writing = false;
    const validate = (ref: cloud.DocumentReference) => {
      if (ref.firestore !== db || !ref.path.startsWith(`users/${workspaceUid}/`)) throw new Error('Transaction belongs to another workspace');
    };
    const transaction = {
      async get(ref: cloud.DocumentReference) {
        validate(ref);
        if (writing) throw new Error('Transaction reads must precede writes');
        return documentSnapshot(ref, await read(ref.path));
      },
      set(ref: cloud.DocumentReference, data: cloud.DocumentData, setOptions?: cloud.SetOptions) {
        validate(ref); writing = true; ops.push({ kind: 'set', ref, data, options: setOptions }); return transaction;
      },
      update(ref: cloud.DocumentReference, ...args: unknown[]) {
        validate(ref); writing = true; ops.push({ kind: 'update', ref, fields: updateArgs(args) }); return transaction;
      },
      delete(ref: cloud.DocumentReference) { validate(ref); writing = true; ops.push({ kind: 'delete', ref }); return transaction; },
    };
    return { value: await update(transaction as unknown as ApplicationTransaction), ops };
  }, decode, options.guardedReads);
}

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
    if (isCloudWriteOffline()) throw new Error('Connect to the internet before applying this action.');
    if (workspaceUid && getAuth(db.app).currentUser?.uid !== workspaceUid) throw new Error('Reconnect to this account before applying this action.');
    const flushed = await flushBufferedCloudWrites();
    if (flushed.failed > 0) throw new Error('Review the queued sync conflict before applying this action.');
    if (workspaceUid && (await readAccountOutbox(workspaceUid)).length) throw new Error('Wait for your saved changes to sync before applying this action.');
    return trackCloudWrite(cloud.runTransaction(db, async (native) => {
      if (workspaceUid && getAuth(db.app).currentUser?.uid !== workspaceUid) throw new Error('The account changed before this action could be applied.');
      let writing = false;
      const transaction = {
        get(ref: cloud.DocumentReference) {
          validate(ref, false);
          if (writing) throw new Error('Transaction reads must precede writes');
          return native.get(ref);
        },
        set(ref: cloud.DocumentReference, data: cloud.DocumentData, setOptions?: cloud.SetOptions) {
          validate(ref, false); writing = true;
          setFirestoreDocument((safeData, options) => options ? native.set(ref, safeData, options) : native.set(ref, safeData), data, setOptions);
          return transaction;
        },
        update(ref: cloud.DocumentReference, ...args: unknown[]) {
          validate(ref, false); writing = true;
          (native.update as (...values: unknown[]) => unknown)(ref, ...firestoreUpdateArgs(updateArgs(args)));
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
