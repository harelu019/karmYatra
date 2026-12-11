import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCOUNT_OUTBOX_STORE, OFFLINE_INTENTS_STORE, commitAccountMutations, exportWorkspaceSnapshotData,
  hasWorkspaceSnapshotData, openLocalDatabase, readAccountOutbox, readLocalDocument,
  restoreWorkspaceSnapshotDataIfEmpty, type WorkspaceSnapshotData,
} from '../src/lib/storage/localDatabase';

const prefixes = (uid: string) => [`users/${uid}/`, `deviceGoogleCalendar/${encodeURIComponent(uid)}/`];
const data = (uid: string): WorkspaceSnapshotData => ({
  documents: [{ path: `users/${uid}/tasks/kept`, data: { title: 'Unsynced local edit' } }],
  offlineIntents: [{ id: `intent-${uid}`, uid, kind: 'promiseStatus', payload: {} }],
  accountOutbox: [{ id: `outbox-${uid}`, uid, createdAt: 1, ops: [{ path: `users/${uid}/tasks/deleted`, kind: 'delete' }] }],
  workspaceMetadata: { uid, cacheMigrationComplete: true, migratedAt: 1 },
});

async function writeRaw(store: string, record: Record<string, unknown>): Promise<void> {
  const db = await openLocalDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(record);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

test('workspace recovery atomically roundtrips account documents, deletes, intents, and migration marker', async () => {
  const uid = 'snapshot-roundtrip';
  const snapshot = data(uid);
  assert.equal(await hasWorkspaceSnapshotData(uid, prefixes(uid)), false);
  const restored = await restoreWorkspaceSnapshotDataIfEmpty(uid, prefixes(uid), snapshot);
  assert.deepEqual(restored, { restored: true, documents: 1, offlineIntents: 1, accountOutbox: 1 });
  assert.deepEqual(await exportWorkspaceSnapshotData(uid, prefixes(uid)), snapshot);
  assert.equal(await readLocalDocument(`users/${uid}/tasks/deleted`), undefined);
  assert.equal(await hasWorkspaceSnapshotData(uid, prefixes(uid)), true);
  const second = await restoreWorkspaceSnapshotDataIfEmpty(uid, prefixes(uid), data(uid));
  assert.equal(second.restored, false);
});

test('a live tombstone or migration marker prevents stale automatic snapshot recovery', async () => {
  const uid = 'snapshot-live-delete';
  await writeRaw(ACCOUNT_OUTBOX_STORE, data(uid).accountOutbox[0]);
  assert.equal((await restoreWorkspaceSnapshotDataIfEmpty(uid, prefixes(uid), data(uid))).restored, false);
  assert.equal(await readLocalDocument(`users/${uid}/tasks/kept`), undefined);
  const migratedUid = 'snapshot-live-migration';
  await writeRaw('workspaceMetadata', { uid: migratedUid, cacheMigrationComplete: true });
  assert.equal((await restoreWorkspaceSnapshotDataIfEmpty(migratedUid, prefixes(migratedUid), data(migratedUid))).restored, false);
});

test('a cross-account action ID collision rolls back the entire recovery transaction', async () => {
  const uid = 'snapshot-collision';
  const snapshot = data(uid);
  await writeRaw(OFFLINE_INTENTS_STORE, { ...snapshot.offlineIntents[0], uid: 'other-account' });
  await assert.rejects(restoreWorkspaceSnapshotDataIfEmpty(uid, prefixes(uid), snapshot));
  assert.equal(await readLocalDocument(`users/${uid}/tasks/kept`), undefined);
  assert.deepEqual(await readAccountOutbox(uid), []);
  assert.equal(await hasWorkspaceSnapshotData(uid, prefixes(uid)), false);
  const other = await exportWorkspaceSnapshotData('other-account', prefixes('other-account'));
  assert.equal(other.offlineIntents[0].uid, 'other-account');
});

test('recovery refuses foreign document paths and foreign journal paths', async () => {
  const uid = 'snapshot-foreign';
  const foreignDocument = data(uid);
  foreignDocument.documents[0].path = 'users/other-account/tasks/nope';
  await assert.rejects(restoreWorkspaceSnapshotDataIfEmpty(uid, prefixes(uid), foreignDocument));
  const foreignJournal = data(uid);
  foreignJournal.accountOutbox[0].ops[0].path = 'users/other-account/tasks/nope';
  await assert.rejects(restoreWorkspaceSnapshotDataIfEmpty(uid, prefixes(uid), foreignJournal));
  assert.equal(await hasWorkspaceSnapshotData(uid, prefixes(uid)), false);
});

test('an export racing a document commit never observes a value without its replay journal', async () => {
  const uid = 'snapshot-concurrent';
  const path = `users/${uid}/tasks/one`;
  const save = (revision: number) => commitAccountMutations(uid, [{ path, apply: () => ({ revision }) }], [
    { id: `${uid}-${revision}`, uid, createdAt: revision, ops: [{ path, kind: 'set', data: { revision } }] },
  ]);
  await save(1);
  const [snapshot] = await Promise.all([exportWorkspaceSnapshotData(uid, prefixes(uid)), save(2)]);
  const revision = snapshot.documents[0].data.revision;
  assert.equal(snapshot.accountOutbox.at(-1)?.createdAt, revision);
  const after = await exportWorkspaceSnapshotData(uid, prefixes(uid));
  assert.equal(after.documents[0].data.revision, 2);
  assert.equal(after.accountOutbox.at(-1)?.createdAt, 2);
});
