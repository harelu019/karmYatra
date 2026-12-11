import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { activateAccountSync, collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, getCloudWriteHealth, flushBufferedCloudWrites, runTransaction, onSnapshot } from '../src/lib/dataStore';
import { readAccountOutbox } from '../src/lib/storage/localDatabase';
import { applyJournalOp, type JournalOp } from '../src/lib/accountJournal';
import { decodeFirestoreFieldNames, setFirestoreDocument } from '../src/lib/firestoreFieldNames';
import { retryReservedFieldNameFailure } from '../src/lib/accountSync';

Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });
const app = initializeApp({ projectId: 'account-sync-test', apiKey: 'test' }, 'account-sync-test');
const db = getFirestore(app);
after(() => deleteApp(app));
Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });

async function select(uid: string | null) {
  activateAccountSync(db, uid);
  await new Promise(resolve => setTimeout(resolve, 10));
}

test('offline account writes resolve after durable docs and outbox commit, survive account reopen', async () => {
  await select('a');
  const ref = doc(db, 'users/a/tasks/t');
  await setDoc(ref, { title: 'Offline task', completed: false });
  await updateDoc(ref, { completed: true });
  assert.deepEqual((await getDoc(ref)).data(), { title: 'Offline task', completed: true });
  assert.equal((await readAccountOutbox('a')).length, 2);
  assert.equal(getCloudWriteHealth().bufferedWrites, 2);
  assert.deepEqual(await flushBufferedCloudWrites(), { flushed: 0, failed: 0 });
  assert.equal((await readAccountOutbox('a')).length, 2);
  await select(null);
  await select('a');
  assert.deepEqual((await getDoc(ref)).data(), { title: 'Offline task', completed: true });
  assert.equal(getCloudWriteHealth().bufferedWrites, 2);
});

test('legacy-shaped reserved category keys survive offline queue reopen and encode on transaction set', async () => {
  const uid = 'reserved-category-key';
  await select(uid);
  const ref = doc(db, `users/${uid}/dayRecords/2026-12-07`);
  const saved = { summarySnapshot: { focusTimePerCategory: { __uncategorized__: 900 } } };
  await setDoc(ref, saved);

  await select(null);
  await select(uid);
  assert.deepEqual((await getDoc(ref)).data(), saved);
  const record = (await readAccountOutbox(uid)).find(item => item.ops.some(op => op.path === ref.path));
  assert.ok(record);
  const op = record.ops.find(item => item.path === ref.path) as JournalOp;
  const replayed = applyJournalOp(op.baseline, op)!;

  let transactionData: unknown;
  setFirestoreDocument(data => { transactionData = data; }, replayed);
  assert.notDeepEqual(transactionData, saved);
  assert.deepEqual(decodeFirestoreFieldNames(transactionData), replayed);
  const failed = { ...record, state: 'failed' as const, lastError: 'Function Transaction.set() called with invalid data. Document fields cannot begin and end with "__" (found in field summarySnapshot.focusTimePerCategory.__uncategorized__)' };
  assert.equal(retryReservedFieldNameFailure(failed).state, 'pending');
  assert.equal(retryReservedFieldNameFailure(failed).lastError, undefined);
  const unrelatedFailure = { ...failed, lastError: 'permission denied' };
  assert.equal(retryReservedFieldNameFailure(unrelatedFailure), unrelatedFailure);
  await select(null);
});

test('repeated saves with equivalent content do not add journal entries', async () => {
  await select('no-op');
  const ref = doc(db, 'users/no-op/settings/main');
  await setDoc(ref, { nested: { a: 1, b: 2 } });
  await setDoc(ref, { nested: { b: 2, a: 1 } });
  await updateDoc(ref, { 'nested.a': 1 });
  assert.equal((await readAccountOutbox('no-op')).length, 1);
});

test('account guards reject stale callbacks and preserve the previous account pending data', async () => {
  await select('b');
  const refA = doc(db, 'users/a/tasks/foreign');
  await assert.rejects(setDoc(refA, { title: 'Wrong workspace' }), /another workspace/);
  assert.equal((await getDoc(refA)).exists(), false);
  const refB = doc(db, 'users/b/tasks/b');
  await setDoc(refB, { title: 'Account B' });
  assert.equal((await readAccountOutbox('a')).length, 2);
  assert.equal((await getDocs(collection(db, 'users/b/tasks'))).size, 1);
  await select(null);
  await assert.rejects(updateDoc(refB, { title: 'Signed out' }), /another workspace/);
});

test('batch edits and deletes are immediately readable and atomically durable offline', async () => {
  await select('batch');
  const one = doc(db, 'users/batch/tasks/one');
  const two = doc(db, 'users/batch/tasks/two');
  const batch = writeBatch(db);
  batch.set(one, { title: 'One' }); batch.set(two, { title: 'Two' });
  await batch.commit();
  assert.equal((await getDocs(collection(db, 'users/batch/tasks'))).size, 2);
  assert.equal((await readAccountOutbox('batch')).length, 1);
  await deleteDoc(one);
  assert.equal((await getDoc(one)).exists(), false);
  assert.equal((await getDocs(collection(db, 'users/batch/tasks'))).size, 1);
  await select(null);
});


test('local snapshots expose pending journal metadata and offline commands fail before invoking cloud work', async () => {
  await select('pending-metadata');
  const ref = doc(db, 'users/pending-metadata/tasks/task');
  await setDoc(ref, { title: 'Pending upload' });
  const snapshot = await getDoc(ref);
  assert.equal(snapshot.metadata.fromCache, true);
  assert.equal(snapshot.metadata.hasPendingWrites, true);
  const collectionSnapshot = await getDocs(collection(db, 'users/pending-metadata/tasks'));
  assert.equal(collectionSnapshot.metadata.hasPendingWrites, true);
  let called = false;
  await assert.rejects(runTransaction(db, async () => { called = true; }, { workspaceUid: 'pending-metadata' }), /internet/);
  assert.equal(called, false);
  await select(null);
});

test('account snapshot listeners receive a fresh local edit even when another read is in flight', async () => {
  await select('subscription');
  const ref = doc(db, 'users/subscription/tasks/task');
  const titles: Array<string | undefined> = [];
  const stop = onSnapshot(ref, snapshot => { titles.push(snapshot.data()?.title); });
  await setDoc(ref, { title: 'First' });
  await updateDoc(ref, { title: 'Latest' });
  for (let attempt = 0; attempt < 30 && titles[titles.length - 1] !== 'Latest'; attempt += 1) await new Promise(resolve => setTimeout(resolve, 5));
  stop();
  assert.equal(titles[titles.length - 1], 'Latest');
  await select(null);
});
