import * as cloud from 'firebase/firestore';
import { getAuth } from 'firebase/auth';
import { applyJournalOp, reconcileJournalOp, sameDocumentValue, type JournalOp } from './accountJournal';
import { getFirestoreNetworkPaused } from './firebaseNetwork';
import { isActiveAccount } from './accountSync';
import { mergeLocalValues } from './storage/localValues';
import { readAccountOutbox, readLocalDocument, rewriteAccountOutbox, type AccountOutboxRecord } from './storage/localDatabase';

export type AccountSyncResolution = 'keep-local' | 'use-server';
const TIMESTAMP_TAG = '__karmyatra_timestamp_v1';

function normalize(data: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  return data ? mergeLocalValues({}, data, value => value instanceof cloud.Timestamp
    ? { kind: 'timestamp', value: { [TIMESTAMP_TAG]: { seconds: value.seconds, nanoseconds: value.nanoseconds } } } : undefined, true) : undefined;
}

/** Rebase the chosen record while replaying newer edits in their original order.
 * Pure planning makes it impossible for a failed decision to partially discard data.
 */
export function planAccountSyncResolution(
  records: AccountOutboxRecord[],
  recordId: string,
  choice: AccountSyncResolution,
  server: Map<string, Record<string, unknown> | undefined>,
): { records: AccountOutboxRecord[]; documents: Map<string, Record<string, unknown> | undefined> } {
  const target = records.find(record => record.id === recordId);
  if (!target || (target.state !== 'failed' && target.state !== 'conflict')) throw new Error('This queued change no longer needs review.');
  const affected = new Set([...target.ops.map(op => String(op.path)), ...(target.guards ?? []).map(guard => guard.path)]);
  for (const path of affected) if (!server.has(path)) throw new Error('Refresh the cloud version before choosing a resolution.');
  const documents = new Map([...server].filter(([path]) => affected.has(path)));
  let passedTarget = false;
  const planned: AccountOutboxRecord[] = [];
  for (const record of records) {
    const isTarget = record.id === recordId;
    if (isTarget) passedTarget = true;
    if (isTarget && choice === 'use-server') continue;
    const guards = record.guards?.map(guard => {
      if (!affected.has(guard.path)) return guard;
      const previous = documents.get(guard.path);
      if (!passedTarget && !sameDocumentValue(previous, guard.data)) throw new Error('An earlier queued action also changed on another device. Review that action first.');
      return { ...guard, data: previous };
    });
    const ops = record.ops.map(raw => {
      const op = raw as JournalOp;
      if (!affected.has(op.path)) return op;
      const previous = documents.get(op.path);
      let rebased: JournalOp = { ...op, baseline: previous };
      // Keeping an edit of a remotely deleted document explicitly restores the
      // chosen local version; an update alone cannot recreate that document.
      if (isTarget && choice === 'keep-local' && previous === undefined && op.kind === 'update') {
        rebased = { path: op.path, kind: 'set', baseline: undefined, data: applyJournalOp(op.baseline, op) };
      }
      try {
        const next = passedTarget ? applyJournalOp(previous, rebased) : reconcileJournalOp(previous, op);
        documents.set(op.path, next);
      } catch (error) {
        if (passedTarget && choice === 'use-server') throw Object.assign(new Error('A newer local edit depends on the version being replaced. Keep this device version to preserve that edit.'), { cause: error });
        throw error;
      }
      return rebased;
    });
    planned.push(isTarget ? { ...record, guards, ops, state: 'pending', lastError: undefined } : { ...record, guards, ops });
  }
  return { records: planned, documents };
}

export type AccountSyncIssuePreview = { path: string; local: Record<string, unknown> | undefined; server: Record<string, unknown> | undefined };

export async function previewAccountSyncIssue(db: cloud.Firestore, uid: string, record: AccountOutboxRecord): Promise<AccountSyncIssuePreview[]> {
  if ((typeof navigator !== 'undefined' && navigator.onLine === false) || getFirestoreNetworkPaused()) throw new Error('Connect to the internet to review the latest cloud version.');
  if (!isActiveAccount(uid) || getAuth(db.app).currentUser?.uid !== uid || record.uid !== uid) throw new Error('Reconnect to this account before reviewing queued changes.');
  const paths = [...new Set([...record.ops.map(op => String(op.path)), ...(record.guards ?? []).map(guard => guard.path)])];
  if (paths.some(path => !path.startsWith(`users/${uid}/`))) throw new Error('Queued change belongs to another account.');
  const result = await Promise.all(paths.map(async path => {
    const [local, server] = await Promise.all([readLocalDocument(path), cloud.getDocFromServer(cloud.doc(db, path))]);
    return { path, local: local?.data, server: server.exists() ? normalize(server.data()) : undefined };
  }));
  if (!isActiveAccount(uid) || getAuth(db.app).currentUser?.uid !== uid) throw new Error('The account changed during review.');
  return result;
}

export async function resolveAccountSyncIssue(db: cloud.Firestore, uid: string, recordId: string, choice: AccountSyncResolution, reviewed?: AccountSyncIssuePreview[]): Promise<void> {
  const assertAccount = () => {
    if (!uid || !isActiveAccount(uid) || getAuth(db.app).currentUser?.uid !== uid) throw new Error('Reconnect to this account before resolving queued changes.');
    if ((typeof navigator !== 'undefined' && navigator.onLine === false) || getFirestoreNetworkPaused()) throw new Error('Connect to the internet to review the latest cloud version.');
  };
  const run = async () => {
    assertAccount();
    const record = (await readAccountOutbox(uid)).find(item => item.id === recordId);
    if (!record) throw new Error('This queued change was already resolved.');
    const paths = [...new Set([...record.ops.map(op => String(op.path)), ...(record.guards ?? []).map(guard => guard.path)])];
    if (choice === 'keep-local' && record.guards?.length && (!reviewed || record.guards.some(guard => !reviewed.some(item => item.path === guard.path)))) throw new Error('Review every action dependency before keeping this device version.');
    if (paths.some(path => !path.startsWith(`users/${uid}/`))) throw new Error('Queued change belongs to another account.');
    const snapshots = await Promise.all(paths.map(path => cloud.getDocFromServer(cloud.doc(db, path))));
    assertAccount();
    const server = new Map(snapshots.map(snapshot => [snapshot.ref.path, snapshot.exists() ? normalize(snapshot.data()) : undefined]));
    if (reviewed && paths.some(path => !reviewed.some(item => item.path === path && sameDocumentValue(item.server, server.get(path))))) {
      throw new Error('The cloud version changed during review. Review it again before choosing a version.');
    }
    const changed = await rewriteAccountOutbox(uid, current => {
      assertAccount();
      const planned = planAccountSyncResolution(current, recordId, choice, server);
      return { records: planned.records, mutations: [...planned.documents].map(([path, data]) => ({ path, apply: () => data })) };
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('karmyatra:account-outbox-changed', { detail: { uid, paths: changed } }));
      window.dispatchEvent(new CustomEvent('karmyatra:workspace-mutated', { detail: { source: 'syncRecovery', uid, paths: changed } }));
    }
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const channel = new BroadcastChannel('karmyatra-local-data');
        channel.postMessage(changed);
        channel.close();
      } catch { /* The durable recovery already committed; messaging is optional. */ }
    }
    const { refreshAccountSync } = await import('./accountSync');
    await refreshAccountSync();
  };
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  await (locks ? locks.request(`karmyatra-account-sync:${uid}`, run) : run());
}
