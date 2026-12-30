import * as cloud from 'firebase/firestore';
import { getAuth } from 'firebase/auth';
import { applyJournalOp, coalesceJournalOps, planAccountAcknowledgement, reconcileJournalOp, sameDocumentValue, serializeJournalOp, type JournalOp } from './accountJournal';
import { CLOUD_SYNC_DEBOUNCE_MS, type BufferedCloudOp } from './cloudWriteBuffer';
import { getFirestoreNetworkPaused, isTransientNetworkError, reportFirestoreNetworkFailure, reportFirestoreNetworkHealthy, subscribeFirestoreNetwork } from './firebaseNetwork';
import { commitAccountMutations, transactAccountDocuments, readAccountOutbox, rewriteAccountOutbox, updateAccountOutbox, type AccountOutboxRecord } from './storage/localDatabase';
import { migrateWorkspaceCache } from './storage/workspaceMigration';
import type { LocalTransform } from './storage/localValues';
import { setFirestoreDocument } from './firestoreFieldNames';

export type AccountSyncHealth = { bufferedWrites: number; pendingWrites: number; nextSyncAt: number | null; lastWriteError: string | null; lastSuccessfulWriteAt: number | null };
const RESERVED_FIELD_NAME_ERROR = 'Document fields cannot begin and end with "__"';
const SYSTEMIC_SYNC_CODES = new Set([
  'permission-denied',
  'unauthenticated',
  'resource-exhausted',
  'failed-precondition',
]);
const listeners = new Set<(health: AccountSyncHealth) => void>();
let health: AccountSyncHealth = { bufferedWrites: 0, pendingWrites: 0, nextSyncAt: null, lastWriteError: null, lastSuccessfulWriteAt: null };
let current: { uid: string; db: cloud.Firestore; generation: number } | null = null;
let generation = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let activeFlush: Promise<{ flushed: number; failed: number }> | null = null;
let rescheduleAfterFlush = false;
const ready = new Map<string, Promise<unknown>>();
let normalize: (value: Record<string, unknown> | undefined) => Record<string, unknown> | undefined;
let revive: (value: unknown) => unknown;
let onDocumentsChanged: (paths: string[]) => void = () => {};

/** Systemic Firebase rejections affect all records equally and must abort without quarantining healthy user data. */
export function isSystemicSyncError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = String((error as { code?: unknown }).code ?? '').replace(/^firestore\//, '');
  return SYSTEMIC_SYNC_CODES.has(code);
}

let queuedRecordCount = 0;
function publish(patch: Partial<AccountSyncHealth>) {
  if (patch.bufferedWrites !== undefined) queuedRecordCount = patch.bufferedWrites;
  health = { ...health, ...patch };
  health.bufferedWrites = Math.max(0, queuedRecordCount - health.pendingWrites);
  for (const listener of listeners) listener({ ...health });
}
export function subscribeAccountSyncHealth(listener: (health: AccountSyncHealth) => void): () => void {
  listeners.add(listener); listener({ ...health }); return () => { listeners.delete(listener); };
}
export function configureAccountSync(options: { normalize: typeof normalize; revive: typeof revive; onDocumentsChanged: typeof onDocumentsChanged }) {
  normalize = options.normalize; revive = options.revive; onDocumentsChanged = options.onDocumentsChanged;
}
export function prepareAccountStorage(uid: string): Promise<unknown> {
  if (!ready.has(uid)) {
    const migration = migrateWorkspaceCache(uid, current?.uid === uid ? current.db : undefined).catch(error => { ready.delete(uid); throw error; });
    ready.set(uid, migration);
  }
  return ready.get(uid)!;
}
export function isSelectedAccount(uid: string): boolean {
  const authUid = current ? getAuth(current.db.app).currentUser?.uid : null;
  return Boolean(current?.uid === uid && (!authUid || authUid === uid));
}
export function isActiveAccount(uid: string): boolean {
  return Boolean(current && current.uid === uid && getAuth(current.db.app).currentUser?.uid === uid);
}
export function retryReservedFieldNameFailure(record: AccountOutboxRecord): AccountOutboxRecord {
  if (record.state !== 'failed' || !record.lastError?.includes(RESERVED_FIELD_NAME_ERROR)) return record;
  return { ...record, state: 'pending', lastError: undefined };
}
export async function refreshAccountSync(): Promise<void> {
  const selected = current;
  if (!selected) return;
  await refreshHealth(selected);
  if (current === selected && !health.lastWriteError) schedule();
}
function connected(): boolean {
  return Boolean(current && getAuth(current.db.app).currentUser?.uid === current.uid && (typeof navigator === 'undefined' || navigator.onLine !== false) && !getFirestoreNetworkPaused());
}
function cancelTimer() {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
}
function schedule() {
  cancelTimer();
  if (!current || !health.bufferedWrites || !connected()) { publish({ nextSyncAt: null }); return; }
  if (activeFlush) {
    rescheduleAfterFlush = true;
    return;
  }
  publish({ nextSyncAt: Date.now() + CLOUD_SYNC_DEBOUNCE_MS });
  timer = setTimeout(() => { timer = undefined; void flushAccountWrites().catch(() => {}); }, CLOUD_SYNC_DEBOUNCE_MS);
}
async function refreshHealth(selected: NonNullable<typeof current>, preservedError?: string | null) {
  const records = await readAccountOutbox(selected.uid);
  if (current !== selected) return;
  const recordError = records.find(record => record.state === 'conflict' || record.state === 'failed')?.lastError ?? null;
  publish({ bufferedWrites: records.length, lastWriteError: recordError ?? preservedError ?? null });
}

let outboxChannel: BroadcastChannel | undefined;
function getOutboxChannel() {
  if (!outboxChannel && typeof BroadcastChannel !== 'undefined') {
    try {
      outboxChannel = new BroadcastChannel('karmyatra-account-outbox');
      outboxChannel.onmessage = event => {
        const selected = current;
        if (selected && event.data?.uid === selected.uid) void refreshHealth(selected).then(() => {
          if (current === selected && !health.lastWriteError && timer === undefined && !activeFlush) schedule();
        }).catch(() => {});
      };
    } catch { /* Cross-window messaging is optional; the journal remains durable. */ }
  }
  return outboxChannel;
}
function broadcastOutboxChange(uid: string) { try { getOutboxChannel()?.postMessage({ uid }); } catch { /* Optional notification. */ } }

export function activateAccountSync(db: cloud.Firestore, uid: string | null): void {
  if (current?.uid === uid && current?.db === db) { if (connected() && health.bufferedWrites && timer === undefined) schedule(); return; }
  cancelTimer(); generation += 1;
  current = uid ? { db, uid, generation } : null;
  activeFlush = null;
  rescheduleAfterFlush = false;
  publish({ bufferedWrites: 0, pendingWrites: 0, nextSyncAt: null, lastWriteError: null, lastSuccessfulWriteAt: null });
  const selected = current;
  getOutboxChannel();
  if (selected) void prepareAccountStorage(selected.uid).then(() => refreshHealth(selected)).then(() => { if (current === selected) schedule(); }).catch(error => {
    if (current === selected) publish({ lastWriteError: error instanceof Error ? error.message : 'Local account storage could not open.' });
  });
}

export async function saveAccountWrites(ops: BufferedCloudOp[], decode: (value: unknown) => LocalTransform | undefined): Promise<void> {
  if (!ops.length) return;
  const selected = current;
  if (!selected || !isSelectedAccount(selected.uid) || ops.some(op => op.ref.firestore !== selected.db || !op.ref.path.startsWith(`users/${selected.uid}/`))) throw new Error('This change belongs to another workspace. Reopen that account before editing.');
  if (ops.length > 450) throw new Error('Save at most 450 records in one batch.');
  await prepareAccountStorage(selected.uid);
  if (current !== selected || !isSelectedAccount(selected.uid)) throw new Error('The workspace changed before this edit could be saved.');
  const encoded = ops.map(op => serializeJournalOp(op, decode));
  const record: AccountOutboxRecord = { id: `write_${crypto.randomUUID()}`, uid: selected.uid, createdAt: Date.now(), ops: encoded };
  const mutations = encoded.map(op => ({ path: op.path, apply(previous: Record<string, unknown> | undefined) {
    if (current !== selected || !isSelectedAccount(selected.uid)) throw new Error('The workspace changed before this edit could be saved.');
    op.baseline = previous;
    return applyJournalOp(previous, op);
  } }));
  await commitAccountMutations(selected.uid, mutations, [record]);
  onDocumentsChanged(encoded.map(op => op.path));
  if (current !== selected) return;
  const before = health.bufferedWrites;
  await refreshHealth(selected);
  // Metadata-only snapshots, rerenders and repeated saves never postpone sync.
  if (health.bufferedWrites > before) schedule();
  broadcastOutboxChange(selected.uid);
}

/** Read/modify/write ordinary account data from a single local revision. The
 * resulting documents and replay preconditions commit together before resolving.
 */
export async function transactAccountWrites<T>(
  db: cloud.Firestore, uid: string,
  update: (read: (path: string) => Promise<Record<string, unknown> | undefined>) => Promise<{ value: T; ops: BufferedCloudOp[] }>,
  decode: (value: unknown) => LocalTransform | undefined,
  guardedReads: boolean | 'read-only' = false,
): Promise<T> {
  const selected = current;
  const assertSelected = () => {
    if (!selected || current !== selected || selected.db !== db || selected.uid !== uid || !isSelectedAccount(uid)) {
      throw new Error('The workspace changed before this edit could be saved.');
    }
  };
  assertSelected();
  await prepareAccountStorage(uid);
  assertSelected();
  let paths: string[] = [];
  const value = await transactAccountDocuments(uid, async read => {
    assertSelected();
    const reads = new Map<string, Record<string, unknown> | undefined>();
    const result = await update(async path => { assertSelected(); const data = (await read(path))?.data; reads.set(path, data); return data; });
    assertSelected();
    if (result.ops.length > 450) throw new Error('Save at most 450 records in one batch.');
    if (result.ops.some(op => op.ref.firestore !== db || !op.ref.path.startsWith(`users/${uid}/`))) throw new Error('Transaction belongs to another workspace');
    const encoded = result.ops.map(op => serializeJournalOp(op, decode));
    paths = encoded.map(op => op.path);
    const record: AccountOutboxRecord = { id: `write_${crypto.randomUUID()}`, uid, createdAt: Date.now(), ops: encoded, ...(guardedReads ? { guards: [...reads].filter(([path]) => guardedReads !== 'read-only' || !encoded.some(op => op.path === path)).map(([path, data]) => ({ path, data })) } : {}) };
    return {
      value: result.value,
      mutations: encoded.map(op => ({ path: op.path, apply(previous: Record<string, unknown> | undefined) {
        assertSelected(); op.baseline = previous; return applyJournalOp(previous, op);
      } })),
      outboxRecords: encoded.length ? [record] : [],
    };
  });
  if (paths.length) onDocumentsChanged(paths);
  if (current === selected) {
    const before = health.bufferedWrites;
    await refreshHealth(selected!);
    if (health.bufferedWrites > before) schedule();
    broadcastOutboxChange(uid);
  }
  return value;
}

export async function flushAccountWrites(): Promise<{ flushed: number; failed: number }> {
  cancelTimer(); publish({ nextSyncAt: null });
  if (activeFlush) return activeFlush;
  const selected = current;
  if (!selected || !connected()) return { flushed: 0, failed: 0 };
  const canCommit = () => current === selected && connected();
  const run = async () => {
    let flushed = 0;
    let failed = 0;
    let systemicErrorMessage: string | null = null;
    await prepareAccountStorage(selected.uid);
    // Timer leases are ephemeral server coordination. Never replay a lease
    // saved by an older app version after the session has already expired.
    const obsoleteLeasePath = `users/${selected.uid}/focusActive/current`;
    let records = await readAccountOutbox(selected.uid);
    const needsPreFlushCleanup = records.some(record =>
      record.ops.some(op => op.path === obsoleteLeasePath) ||
      (record.state === 'failed' && Boolean(record.lastError?.includes(RESERVED_FIELD_NAME_ERROR))),
    );
    if (needsPreFlushCleanup) {
      await rewriteAccountOutbox(selected.uid, currentRecords => ({
        records: currentRecords
          .map(record => retryReservedFieldNameFailure({ ...record, ops: record.ops.filter(op => op.path !== obsoleteLeasePath) }))
          .filter(record => record.ops.length), mutations: [],
      }));
      records = await readAccountOutbox(selected.uid);
    }
    const blockedPaths = new Set<string>();
    const countedFailedIds = new Set<string>();
    const markBlocked = (record: AccountOutboxRecord) => {
      for (const op of record.ops) blockedPaths.add(String(op.path));
      for (const guard of record.guards ?? []) blockedPaths.add(guard.path);
    };
    const countFailureOnce = (record: AccountOutboxRecord) => {
      if (countedFailedIds.has(record.id)) return;
      countedFailedIds.add(record.id);
      failed += 1;
    };
    const touchesBlocked = (record: AccountOutboxRecord) =>
      record.ops.some(op => blockedPaths.has(String(op.path))) ||
      (record.guards ?? []).some(guard => blockedPaths.has(guard.path));
    for (let index = 0; index < records.length;) {
      if (!canCommit()) break;
      const head = records[index];
      if (head.state === 'conflict' || head.state === 'failed') {
        countFailureOnce(head);
        markBlocked(head);
        index += 1;
        continue;
      }
      if (touchesBlocked(head)) {
        markBlocked(head);
        index += 1;
        continue;
      }
      const group: AccountOutboxRecord[] = [];
      const groupPaths = new Set<string>();
      while (index < records.length) {
        const record = records[index];
        if (record.state === 'conflict' || record.state === 'failed') {
          countFailureOnce(record);
          markBlocked(record);
          index += 1;
          continue;
        }
        if (touchesBlocked(record)) {
          markBlocked(record);
          index += 1;
          continue;
        }
        // Track only newly added paths so batch sizing stays linear on large backlogs.
        const addedPaths: string[] = [];
        let exceeded = false;
        const addPath = (path: string) => {
          if (groupPaths.has(path)) return;
          if (group.length && groupPaths.size >= 450) { exceeded = true; return; }
          groupPaths.add(path);
          addedPaths.push(path);
        };
        for (const op of record.ops) { addPath(String(op.path)); if (exceeded) break; }
        if (!exceeded) {
          for (const guard of record.guards ?? []) { addPath(guard.path); if (exceeded) break; }
        }
        if (exceeded) {
          for (const path of addedPaths) groupPaths.delete(path);
          break;
        }
        group.push(record);
        index += 1;
      }
      if (!group.length) continue;

      const commitGroup = async (batchRecords: AccountOutboxRecord[], batchPaths: Set<string>) => {
        const combined = coalesceJournalOps(batchRecords.flatMap(record => record.ops as JournalOp[]));
        let conflictingPath: string | undefined;
        try {
          const committed = await cloud.runTransaction(selected.db, async transaction => {
            conflictingPath = undefined;
            if (!canCommit()) throw new Error('Account changed before queued changes could sync.');
            const paths = [...batchPaths];
            if (paths.some(path => !path.startsWith(`users/${selected.uid}/`))) throw new Error('Queued change belongs to another account.');
            const references = paths.map(path => cloud.doc(selected.db, path));
            const snapshots = await Promise.all(references.map(ref => transaction.get(ref)));
            if (!canCommit()) throw new Error('Account changed before queued changes could sync.');
            // Normalize each remote snapshot once per transaction attempt to avoid redundant cloning and O(n^2) lookups.
            const initialDocs = new Map<string, Record<string, unknown> | undefined>(
              paths.map((path, i) => [path, snapshots[i].exists() ? normalize(snapshots[i].data()) : undefined]),
            );
            const documents = new Map(initialDocs);
            for (const op of combined) {
              try { documents.set(op.path, reconcileJournalOp(documents.get(op.path), op)); }
              catch (failure) { conflictingPath = op.path; throw failure; }
            }
            const alreadyApplied = paths.every(path => sameDocumentValue(documents.get(path), initialDocs.get(path)));
            if (!alreadyApplied) {
              const guarded = new Map(initialDocs);
              for (const record of batchRecords) {
                for (const guard of record.guards ?? []) {
                  if (!sameDocumentValue(guarded.get(guard.path), guard.data)) {
                    conflictingPath = guard.path;
                    throw new Error('A record used by this action changed on another device. Your local action is saved; review the latest cloud version before retrying.');
                  }
                }
                for (const raw of record.ops) { const op = raw as JournalOp; guarded.set(op.path, applyJournalOp(guarded.get(op.path), op)); }
              }
            }
            for (let i = 0; i < references.length; i += 1) {
              const ref = references[i];
              const next = documents.get(ref.path);
              if (sameDocumentValue(next, initialDocs.get(ref.path))) continue;
              if (next === undefined) transaction.delete(ref);
              else setFirestoreDocument(data => transaction.set(ref, data), revive(next) as Record<string, unknown>);
            }
            return documents;
          });
          const changed = await rewriteAccountOutbox(selected.uid, latest => {
            const planned = planAccountAcknowledgement(latest, batchRecords.map(record => record.id), committed);
            return { records: planned.records, mutations: [...planned.documents].map(([path, data]) => ({ path, apply: () => data })) };
          });
          onDocumentsChanged(changed);
          broadcastOutboxChange(selected.uid);
          flushed += batchRecords.length;
          if (current === selected) {
            const hasRemainingFailure = failed > 0 || records.some(item => item.state === 'conflict' || item.state === 'failed');
            publish({ lastSuccessfulWriteAt: Date.now(), ...(hasRemainingFailure ? {} : { lastWriteError: null }) });
          }
          reportFirestoreNetworkHealthy();
          return { ok: true as const, abort: false };
        } catch (error) {
          if (!canCommit() || isTransientNetworkError(error)) {
            reportFirestoreNetworkFailure(error);
            return { ok: false as const, abort: true };
          }
          // Systemic permission, auth, precondition, or quota errors apply globally; abort cleanly without quarantining user edits.
          if (!conflictingPath && isSystemicSyncError(error)) {
            const message = error instanceof Error ? error.message : 'Cloud sync is temporarily blocked.';
            systemicErrorMessage = message;
            if (current === selected) publish({ lastWriteError: message });
            return { ok: false as const, abort: true };
          }
          // When a multi-record batch fails without a specific conflicting path,
          // do NOT blame batchRecords[0]; caller will binary-split to isolate the culprit.
          if (!conflictingPath && batchRecords.length > 1) {
            return { ok: false as const, abort: false, needsIsolation: true as const };
          }
          const record = batchRecords.find(item => item.ops.some(op => op.path === conflictingPath) || item.guards?.some(guard => guard.path === conflictingPath)) ?? batchRecords[0];
          countFailureOnce(record);
          const message = error instanceof Error ? error.message : 'A queued cloud change could not sync.';
          const stillQueued = (await readAccountOutbox(selected.uid)).find(item => item.id === record.id);
          if (stillQueued) await updateAccountOutbox({ ...stillQueued, state: conflictingPath ? 'conflict' : 'failed', lastError: message });
          if (current === selected) publish({ lastWriteError: message });
          markBlocked(record);
          return { ok: false as const, abort: false };
        }
      };

      const collectPaths = (slice: AccountOutboxRecord[]): Set<string> => {
        const set = new Set<string>();
        for (const item of slice) {
          for (const op of item.ops) set.add(String(op.path));
          for (const guard of item.guards ?? []) set.add(guard.path);
        }
        return set;
      };

      const commitWithIsolation = async (slice: AccountOutboxRecord[]): Promise<{ aborted: boolean; succeeded: boolean }> => {
        if (!canCommit()) return { aborted: true, succeeded: false };
        const executable = slice.filter(item => {
          if (touchesBlocked(item)) {
            markBlocked(item);
            return false;
          }
          return true;
        });
        if (!executable.length) return { aborted: false, succeeded: false };
        publish({ pendingWrites: executable.length });
        const outcome = await commitGroup(executable, collectPaths(executable));
        if (outcome.abort) return { aborted: true, succeeded: false };
        if (!outcome.needsIsolation) return { aborted: false, succeeded: outcome.ok };

        // Recursive binary split isolates failing records in O(log N) round-trips instead of serial per-record retries.
        const mid = Math.ceil(executable.length / 2);
        const left = await commitWithIsolation(executable.slice(0, mid));
        if (left.aborted) return { aborted: true, succeeded: false };
        const right = await commitWithIsolation(executable.slice(mid));
        if (right.aborted) return { aborted: true, succeeded: false };
        return { aborted: false, succeeded: left.succeeded && right.succeeded };
      };

      try {
        const result = await commitWithIsolation(group);
        if (result.aborted) break;
        // Re-read after batch completion: another window may have saved an edit
        // during the network request, and its rebased baseline is authoritative.
        records = await readAccountOutbox(selected.uid);
        if (result.succeeded) blockedPaths.clear();
        index = 0;
      } finally {
        if (current === selected) publish({ pendingWrites: 0 });
      }
    }
    await refreshHealth(selected, systemicErrorMessage);
    return { flushed, failed };
  };
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  const promise = (locks ? locks.request(`karmyatra-account-sync:${selected.uid}`, run) : run()).finally(() => {
    if (current === selected) {
      activeFlush = null;
      const shouldReschedule = rescheduleAfterFlush;
      rescheduleAfterFlush = false;
      if (connected() && health.bufferedWrites && (shouldReschedule || !health.lastWriteError)) schedule();
    }
  });
  activeFlush = promise;
  return promise;
}

subscribeFirestoreNetwork(paused => { if (!paused && current && health.bufferedWrites && !health.lastWriteError) schedule(); });
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { if (current && health.bufferedWrites) schedule(); });
  window.addEventListener('offline', () => { cancelTimer(); publish({ nextSyncAt: null }); });
  // Every edit is durable before resolving. These events only accelerate upload.
  window.addEventListener('pagehide', () => { void flushAccountWrites().catch(() => {}); });
  window.addEventListener('karmyatra:account-outbox-changed', event => {
    const detail = (event as CustomEvent).detail;
    if (Array.isArray(detail?.paths) && detail.uid === current?.uid) onDocumentsChanged(detail.paths);
    const selected = current;
    if (selected) void refreshHealth(selected).then(() => { if (current === selected && !health.lastWriteError) schedule(); }).catch(() => {});
  });
}
