import 'fake-indexeddb/auto';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, runTransaction, onSnapshot, query, orderBy, where, limit, FieldPath, Timestamp, serverTimestamp, arrayUnion, deleteField } from '../src/lib/dataStore';
import { LOCAL_WORKSPACE_UID, commitLocalMutations, readLocalDocument } from '../src/lib/storage/localDatabase';
import { getRecurrenceOccurrenceId } from '../src/utils/taskRecurrence';

// Browser channel behavior is separate from storage; do not open Node's persistent channel.
Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });
const app = initializeApp({ projectId: 'offline-unit-test', apiKey: 'local-test', appId: 'local-test' }, 'offline-tests');
const db = getFirestore(app);
const path = (name: string) => `users/${LOCAL_WORKSPACE_UID}/tests/${name}`;
after(() => deleteApp(app));

test('device transactions serialize concurrent create-if-absent operations', async () => {
  const ref = doc(db, path('transaction-create'));
  const results = await Promise.all(Array.from({ length: 6 }, (_, i) => runTransaction(db, async (tx) => {
    const saved = await tx.get(ref);
    if (saved.exists()) return false;
    tx.set(ref, { winner: i, status: 'finished' });
    return true;
  }, { workspaceUid: LOCAL_WORKSPACE_UID })));
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal((await getDoc(ref)).data()?.status, 'finished');
});
test('device transactions roll back all writes and reject reads after writes', async () => {
  const ref = doc(db, path('transaction-rollback'));
  await setDoc(ref, { n: 1 });
  await assert.rejects(runTransaction(db, async (tx) => {
    await tx.get(ref);
    tx.update(ref, { n: 2 });
    tx.update(doc(db, path('not-created')), { n: 3 });
  }, { workspaceUid: LOCAL_WORKSPACE_UID }), /does not exist/);
  assert.equal((await getDoc(ref)).data()?.n, 1);
  await assert.rejects(runTransaction(db, async (tx) => {
    tx.update(ref, { n: 2 });
    await tx.get(ref);
  }, { workspaceUid: LOCAL_WORKSPACE_UID }), /reads must precede writes/);
  assert.equal((await getDoc(ref)).data()?.n, 1);
});
test('device transactions preserve increments and isolate workspaces', async () => {
  const ref = doc(db, path('transaction-counter'));
  await setDoc(ref, { n: 0 });
  await Promise.all(Array.from({ length: 8 }, () => runTransaction(db, async (tx) => {
    const saved = await tx.get(ref);
    tx.update(ref, { n: saved.data()!.n + 1 });
  }, { workspaceUid: LOCAL_WORKSPACE_UID })));
  assert.equal((await getDoc(ref)).data()?.n, 8);
  await assert.rejects(runTransaction(db, async (tx) => {
    await tx.get(doc(db, 'users/another-user/tasks/private'));
  }, { workspaceUid: LOCAL_WORKSPACE_UID }), /mix device and cloud/);
});

test('device writes resolve and survive fresh reads without a server', async () => {
  const ref = doc(db, path('task'));
  await setDoc(ref, { title: 'Offline task', createdAt: Timestamp.fromMillis(12345), nested: { keep: true, change: 1 } });
  await setDoc(ref, { nested: { change: 2 } }, { merge: true });
  const read = await getDoc(ref);
  assert.equal(read.data()?.title, 'Offline task');
  assert.equal(read.data()?.createdAt.toMillis(), 12345);
  assert.deepEqual(read.data()?.nested, { keep: true, change: 2 });
});
test('atomic batch rolls back earlier changes if a later update fails', async () => {
  const first = doc(db, path('atomic-first'));
  const batch = writeBatch(db);
  batch.set(first, { title: 'should roll back' });
  batch.update(doc(db, path('missing')), { title: 'not found' });
  await assert.rejects(batch.commit(), /does not exist/);
  assert.equal((await getDoc(first)).exists(), false);
});
test('transforms, literal FieldPath keys and server timestamps persist correctly', async () => {
  const ref = doc(db, path('fields'));
  await setDoc(ref, { dates: ['first'], remove: true });
  await updateDoc(ref, { dates: arrayUnion('first', 'second'), remove: deleteField(), time: serverTimestamp() });
  await updateDoc(ref, new FieldPath('history', 'habit:with.dot'), { title: 'literal key' });
  const data = (await getDoc(ref)).data()!;
  assert.deepEqual(data.dates, ['first', 'second']);
  assert.equal('remove' in data, false);
  assert.equal(data.history['habit:with.dot'].title, 'literal key');
  assert.ok(data.time instanceof Timestamp);
});
test('updates replace nested maps while merge writes preserve them', async () => {
  const ref = doc(db, path('maps'));
  await setDoc(ref, { nested: { a: 1, b: 2 } });
  await updateDoc(ref, { nested: { c: 3 } });
  assert.deepEqual((await getDoc(ref)).data()?.nested, { c: 3 });
  await updateDoc(ref, { 'nested.d': 4 });
  assert.deepEqual((await getDoc(ref)).data()?.nested, { c: 3, d: 4 });
});
test('collection reads apply filters, ordering and limits', async () => {
  const tasks = collection(db, 'users', LOCAL_WORKSPACE_UID, 'query-tests');
  const batch = writeBatch(db);
  for (const n of [3, 1, 2]) batch.set(doc(tasks, String(n)), { order: n, status: 'pending' });
  await batch.commit();
  const result = await getDocs(query(tasks, where('status', '==', 'pending'), orderBy('order', 'desc'), limit(2)));
  assert.deepEqual(result.docs.map(item => item.id), ['3', '2']);
});
test('subscriptions see initial data and committed changes; unsubscribe stops delivery', async () => {
  const ref = doc(db, path('observe'));
  await setDoc(ref, { count: 1 });
  const seen: number[] = [];
  let changed!: () => void;
  const change = new Promise<void>(resolve => { changed = resolve; });
  const initial = new Promise<void>(resolve => {
    const unsubscribe = onSnapshot(ref, snapshot => {
      seen.push(snapshot.data()?.count);
      if (seen.length === 1) resolve();
      if (snapshot.data()?.count === 2) { unsubscribe(); changed(); }
    });
  });
  await initial;
  await updateDoc(ref, { count: 2 });
  await change;
  await deleteDoc(ref);
  assert.deepEqual(seen, [1, 2]);
});
test('same-document writes in a batch are sequential and database errors do not erase records', async () => {
  const ref = doc(db, path('sequential'));
  const batch = writeBatch(db);
  batch.set(ref, { n: 1 }); batch.update(ref, { n: 2 });
  await batch.commit();
  assert.equal((await getDoc(ref)).data()?.n, 2);
  await assert.rejects(commitLocalMutations([{ path: ref.path, apply: () => { throw new Error('simulated failure'); } }]), /simulated failure/);
  assert.equal((await readLocalDocument(ref.path))?.data.n, 2);
});

test('recurring task completion and its stable next occurrence commit atomically offline', async () => {
  const tasks = collection(db, 'users', LOCAL_WORKSPACE_UID, 'recurring-tests');
  const parent = doc(tasks, 'series-parent');
  const nextId = getRecurrenceOccurrenceId('series-parent', '2026-10-29');
  const next = doc(tasks, nextId);
  await setDoc(parent, { title: 'Daily review', status: 'pending' });

  const complete = writeBatch(db);
  complete.update(parent, { status: 'finished' });
  complete.set(next, { title: 'Daily review', status: 'pending' }, { merge: true });
  await complete.commit();

  const retry = writeBatch(db);
  retry.update(parent, { status: 'finished' });
  retry.set(next, { title: 'Daily review', status: 'pending' }, { merge: true });
  await retry.commit();

  const result = await getDocs(tasks);
  assert.equal((await getDoc(parent)).data()?.status, 'finished');
  assert.equal((await getDoc(next)).data()?.status, 'pending');
  assert.equal(result.size, 2, 'a repeated completion must reuse the same occurrence ID');
});

test('native calendar source queries exclude derived Google documents in a device workspace', async () => {
  const root = collection(db, 'users', LOCAL_WORKSPACE_UID, 'calendarEvents');
  await setDoc(doc(root, 'manual-source'), { source: 'manual' });
  await setDoc(doc(root, 'ics-source'), { source: 'ics' });
  await setDoc(doc(root, 'old-google-source'), { source: 'google' });
  const snapshot = await getDocs(query(root, where('source', 'in', ['manual', 'ics'])));
  assert.deepEqual(snapshot.docs.map(item => item.id).sort(), ['ics-source', 'manual-source']);
});

test('Kaalchakra month queries exclude the next month and event links can be removed without replacing other links', async () => {
  const { arrayRemove } = await import('../src/lib/dataStore');
  const days = collection(db, 'users', LOCAL_WORKSPACE_UID, 'kaalchakraQueryTests');
  await setDoc(doc(days, 'november-first'), { dateId: '2026-11-01', status: 'closed' });
  await setDoc(doc(days, 'november-last'), { dateId: '2026-11-30', status: 'closed' });
  await setDoc(doc(days, 'december-first'), { dateId: '2026-12-01', status: 'closed' });
  const snapshot = await getDocs(query(days, where('dateId', '>=', '2026-11-01'), where('dateId', '<', '2026-12-01')));
  assert.deepEqual(snapshot.docs.map(item => item.id).sort(), ['november-first', 'november-last']);
  const event = doc(db, 'users', LOCAL_WORKSPACE_UID, 'kaalchakraEventTests', 'milestone');
  await setDoc(event, { title: 'Milestone', goalIds: ['removed', 'kept'] });
  await updateDoc(event, { goalIds: arrayUnion('newer-link') });
  const linked = await getDocs(query(collection(db, 'users', LOCAL_WORKSPACE_UID, 'kaalchakraEventTests'), where('goalIds', 'array-contains', 'removed')));
  assert.equal(linked.docs.length, 1);
  await updateDoc(event, { goalIds: arrayRemove('removed') });
  assert.deepEqual((await getDoc(event)).data()?.goalIds, ['kept', 'newer-link']);
  assert.equal((await getDoc(event)).data()?.title, 'Milestone');
});

test('habit cell updates preserve other days and templates while clearing stale values', async () => {
  const ref = doc(db, path('habit-cell-update'));
  const id = 'habit.with.dot';
  await setDoc(ref, {
    dayTemplates: [{ id: 'morning' }],
    historyLogs: { [id]: { '2026-11-11': { status: 'finished', value: 20 }, '2026-11-10': { status: 'skipped' } },
      other: { '2026-11-11': { status: 'finished' } } },
  });
  const batch = writeBatch(db);
  batch.set(ref, {}, { merge: true });
  batch.update(ref, new FieldPath('historyLogs', id, '2026-11-11'), { status: 'pending' });
  await batch.commit();
  const data = (await getDoc(ref)).data()!;
  assert.deepEqual(data.dayTemplates, [{ id: 'morning' }]);
  assert.deepEqual(data.historyLogs[id]['2026-11-11'], { status: 'pending' });
  assert.deepEqual(data.historyLogs[id]['2026-11-10'], { status: 'skipped' });
  assert.deepEqual(data.historyLogs.other['2026-11-11'], { status: 'finished' });
});

test('offlineIntentQueue replays queued cloud edits sequentially and pauses on transient network failures', async () => {
  const {
    enqueueOfflineIntent,
    listOfflineIntents,
    flushOfflineIntents,
    dismissOfflineIntent,
  } = await import('../src/lib/offlineIntentQueue');

  await enqueueOfflineIntent({
    id: 'test-intent-1',
    uid: 'cloud-uid',
    kind: 'promiseHeal',
    label: 'Heal promise: Daily Walk',
    payload: { promiseId: 'p1' },
  });
  await enqueueOfflineIntent({
    id: 'test-intent-2',
    uid: 'cloud-uid',
    kind: 'categoryMerge',
    label: 'Merge category Focus -> Deep Work',
    payload: { sourceId: 'cat-a', targetId: 'cat-b' },
  });

  const queued = await listOfflineIntents('cloud-uid');
  assert.deepEqual(queued.map((q) => q.id), ['test-intent-1', 'test-intent-2']);

  let attempt = 0;
  const paused = await flushOfflineIntents('cloud-uid', {
    canFlush: () => true,
    executor: async () => {
      attempt += 1;
      if (attempt === 1) throw new Error('Check your internet connection.');
    },
  });
  assert.equal(paused.flushed, 0);
  assert.equal(paused.remaining, 2);
  assert.equal((await listOfflineIntents('cloud-uid'))[0]?.state, 'pending');

  const replayed: string[] = [];
  const flushed = await flushOfflineIntents('cloud-uid', {
    canFlush: () => true,
    executor: async (intent) => {
      replayed.push(intent.id);
    },
  });
  assert.deepEqual(replayed, ['test-intent-1', 'test-intent-2']);
  assert.equal(flushed.flushed, 2);
  assert.equal(flushed.remaining, 0);

  await enqueueOfflineIntent({
    id: 'test-intent-3',
    uid: 'cloud-uid',
    kind: 'checkInNotes',
    label: 'Save reflection notes',
    payload: { tomorrowDate: '2026-11-12', noteBlock: 'Plan' },
  });
  await dismissOfflineIntent('test-intent-3');
  assert.equal((await listOfflineIntents('cloud-uid')).length, 0);
});

test('localDatabase snapshot restore preserves newer existing documents when using if-empty mode', async () => {
  const { restoreLocalDocuments, readAllLocalDocuments } = await import('../src/lib/storage/localDatabase');
  const existingPath = path('snapshot-existing');
  const restoredPath = path('snapshot-restored');
  await setDoc(doc(db, existingPath), { title: 'Keep newer' });
  const count = await restoreLocalDocuments([
    { path: existingPath, data: { title: 'Stale backup' } },
    { path: restoredPath, data: { title: 'Recovered note' } },
  ], 'if-empty');
  assert.equal(count, 1);
  assert.equal((await getDoc(doc(db, existingPath))).data()?.title, 'Keep newer');
  assert.equal((await getDoc(doc(db, restoredPath))).data()?.title, 'Recovered note');
  const listed = await readAllLocalDocuments(`users/${LOCAL_WORKSPACE_UID}/tests/snapshot-`);
  assert.equal(listed.length, 2);
});

test('localCache persists cached sessions offline and exports/imports only missing workspace keys', async () => {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      get length() { return store.size; },
      key: (i: number) => [...store.keys()][i] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => { store.clear(); },
    },
  });
  const { localCache } = await import('../src/lib/localCache');
  localCache.clearAllCache();
  localCache.setCachedSession({
    uid: 'user-123',
    email: 'user@example.com',
    displayName: 'Tester',
    photoURL: null,
    isAnonymous: false,
  });
  const session = localCache.getCachedSession();
  assert.equal(session?.uid, 'user-123');
  assert.equal(session?.email, 'user@example.com');
  localCache.set('user-123', 'goals', [{ id: 'g1', title: 'Offline goal' }]);
  const exported = localCache.exportUserEntries('user-123');
  assert.ok('goals' in exported);

  localCache.clear('user-123');
  assert.equal(localCache.get('user-123', 'goals'), null);
  localCache.set('user-123', 'promises', [{ id: 'p-newer' }]);
  const importedCount = localCache.importUserEntries('user-123', {
    ...exported,
    promises: JSON.stringify({ uid: 'user-123', data: [{ id: 'p-older' }], savedAt: 1 }),
  }, true);
  assert.equal(importedCount, 1);
  assert.deepEqual(localCache.get('user-123', 'goals'), [{ id: 'g1', title: 'Offline goal' }]);
  assert.deepEqual(localCache.get('user-123', 'promises'), [{ id: 'p-newer' }]);
});

test('local collection getDocs and onSnapshot include Firestore metadata even when empty', async () => {
  const dailyHabits = collection(db, 'users', LOCAL_WORKSPACE_UID, 'dailyHabits');
  const emptySnap = await getDocs(dailyHabits);
  assert.equal(emptySnap.empty, true);
  assert.equal(emptySnap.metadata.fromCache, false);
  assert.equal(emptySnap.metadata.hasPendingWrites, false);
  assert.deepEqual(emptySnap.docChanges(), []);

  await setDoc(doc(dailyHabits, '2026-11-20'), { date: '2026-11-20', allDayHabits: [{ id: 'h1', name: 'Read' }] });
  const received: Array<{ size: number; fromCache: boolean; hasPendingWrites: boolean }> = [];
  await new Promise<void>((resolve, reject) => {
    const unsubscribe = onSnapshot(
      dailyHabits,
      (snapshot) => {
        received.push({
          size: snapshot.size,
          fromCache: snapshot.metadata.fromCache,
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
        });
        unsubscribe();
        resolve();
      },
      (err) => {
        unsubscribe();
        reject(err);
      },
    );
  });
  assert.deepEqual(received, [{ size: 1, fromCache: false, hasPendingWrites: false }]);
});

test('local queries handle relational bounds, null fields, and Timestamp comparisons accurately', async () => {
  const col = collection(db, 'users', LOCAL_WORKSPACE_UID, 'constraint-edge-tests');
  await setDoc(doc(col, 'null-score'), { score: null, tag: 'skip' });
  await setDoc(doc(col, 'zero-score'), { score: 0, tag: 'keep', ts: Timestamp.fromMillis(1000) });
  await setDoc(doc(col, 'five-score'), { score: 5, tag: 'keep', ts: Timestamp.fromMillis(3000) });
  await setDoc(doc(col, 'ten-score'), { score: 10, tag: 'other', ts: Timestamp.fromMillis(2000) });

  const bounded = await getDocs(query(col, where('score', '>=', 0), where('score', '<=', 5), orderBy('ts', 'desc')));
  assert.deepEqual(bounded.docs.map((d) => d.id), ['five-score', 'zero-score']);

  const afterTs = await getDocs(query(col, where('ts', '>', Timestamp.fromMillis(1500)), orderBy('ts', 'asc')));
  assert.deepEqual(afterTs.docs.map((d) => d.id), ['ten-score', 'five-score']);

  const notSkip = await getDocs(query(col, where('tag', '!=', 'skip')));
  assert.deepEqual(notSkip.docs.map((d) => d.id).sort(), ['five-score', 'ten-score', 'zero-score']);

  const notOther = await getDocs(query(col, where('tag', 'not-in', ['skip', 'other'])));
  assert.deepEqual(notOther.docs.map((d) => d.id).sort(), ['five-score', 'zero-score']);
});

