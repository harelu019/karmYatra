import 'fake-indexeddb/auto';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { doc, collection, getDoc, getDocs, getFullCollectionQuery, setDoc, updateDoc, deleteDoc, writeBatch, runTransaction, onSnapshot, query, orderBy, where, limit, FieldPath, Timestamp, serverTimestamp, arrayUnion, deleteField } from '../src/lib/dataStore';
import { LOCAL_WORKSPACE_UID, commitLocalMutations, readLocalDocument } from '../src/lib/storage/localDatabase';
import { focusSessionRangeQueries } from '../src/utils/focusSessionRangeQueries';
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

test('device workspace preserves Firestore timestamp nanoseconds across durable reads', async () => {
  const ref = doc(db, path('precise-timestamp'));
  const original = new Timestamp(1_700_000_000, 123_456_789);
  await setDoc(ref, { at: original });
  const restored = (await getDoc(ref)).data()?.at as Timestamp;
  assert.ok(restored instanceof Timestamp);
  assert.equal(restored.seconds, original.seconds);
  assert.equal(restored.nanoseconds, original.nanoseconds);
});

test('full backup style batch set replaces stale session fields in the device workspace', async () => {
  const ref = doc(db, path('restore-session'));
  await setDoc(ref, { startedAt: 'old', staleField: true });
  const batch = writeBatch(db);
  batch.set(ref, { startedAt: 'restored', durationSeconds: 1500 });
  await batch.commit();
  assert.deepEqual((await getDoc(ref)).data(), { startedAt: 'restored', durationSeconds: 1500 });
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

test('Goal Calendar month queries exclude the next month and event links can be removed without replacing other links', async () => {
  const { arrayRemove } = await import('../src/lib/dataStore');
  const days = collection(db, 'users', LOCAL_WORKSPACE_UID, 'goalCalendarQueryTests');
  await setDoc(doc(days, 'november-first'), { dateId: '2026-11-01', status: 'closed' });
  await setDoc(doc(days, 'november-last'), { dateId: '2026-11-30', status: 'closed' });
  await setDoc(doc(days, 'december-first'), { dateId: '2026-12-01', status: 'closed' });
  const snapshot = await getDocs(query(days, where('dateId', '>=', '2026-11-01'), where('dateId', '<', '2026-12-01')));
  assert.deepEqual(snapshot.docs.map(item => item.id).sort(), ['november-first', 'november-last']);
  const event = doc(db, 'users', LOCAL_WORKSPACE_UID, 'goalCalendarEventTests', 'milestone');
  await setDoc(event, { title: 'Milestone', goalIds: ['removed', 'kept'] });
  await updateDoc(event, { goalIds: arrayUnion('newer-link') });
  const linked = await getDocs(query(collection(db, 'users', LOCAL_WORKSPACE_UID, 'goalCalendarEventTests'), where('goalIds', 'array-contains', 'removed')));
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
  const conflict = await flushOfflineIntents('cloud-uid', {
    canFlush: () => true,
    executor: async () => { throw new Error('This challenge changed while offline. Review its latest date and outcome.'); },
  });
  assert.equal(conflict.failed, 1);
  assert.equal((await listOfflineIntents('cloud-uid'))[0]?.state, 'failed');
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

test('schedule range queries find ISO and legacy Timestamp focus sessions without loading unrelated dates', async () => {
  const sessions = collection(db, 'users', LOCAL_WORKSPACE_UID, 'focusSessions');
  const rangeStart = new Date(2026, 11, 7, 0, 0, 0, 0).getTime();
  const rangeEnd = new Date(2026, 11, 8, 0, 0, 0, 0).getTime();
  const priorDay = new Date(rangeStart);
  priorDay.setDate(priorDay.getDate() - 1);
  const prefix = `schedule-range-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const ids = [`${prefix}-iso-overnight`, `${prefix}-timestamp`, `${prefix}-long-timestamp-overlap`, `${prefix}-outside`];

  await setDoc(doc(sessions, ids[0]), {
    startedAt: new Date(priorDay.getTime() + 23 * 60 * 60 * 1000).toISOString(),
    endedAt: new Date(rangeStart + 15 * 60 * 1000).toISOString(),
    phase: 'focus',
  });
  await setDoc(doc(sessions, ids[1]), {
    startedAt: Timestamp.fromMillis(rangeStart + 60 * 60 * 1000),
    endedAt: Timestamp.fromMillis(rangeStart + 90 * 60 * 1000),
    phase: 'focus',
  });
  await setDoc(doc(sessions, ids[2]), {
    startedAt: Timestamp.fromMillis(rangeStart - 48 * 60 * 60 * 1000),
    endedAt: Timestamp.fromMillis(rangeStart + 5 * 60 * 1000),
    phase: 'focus',
  });
  await setDoc(doc(sessions, ids[3]), {
    startedAt: new Date(priorDay.getTime() - 24 * 60 * 60 * 1000).toISOString(),
    endedAt: new Date(priorDay.getTime() - 23 * 60 * 60 * 1000).toISOString(),
    phase: 'focus',
  });

  try {
    const snapshots = await Promise.all(focusSessionRangeQueries(sessions, rangeStart, rangeEnd).map(getDocs));
    const found = new Set(snapshots.flatMap(snapshot => snapshot.docs.map(record => record.id)));
    assert.ok(found.has(ids[0]), 'overnight ISO session should be included');
    assert.ok(found.has(ids[1]), 'legacy Timestamp session should be included');
    assert.ok(found.has(ids[2]), 'long Timestamp session ending inside the range should be included');
    assert.equal(found.has(ids[3]), false, 'out-of-range session should be excluded');
  } finally {
    await Promise.all(ids.map(id => deleteDoc(doc(sessions, id))));
  }
});

test('failed intents block dependent command chains and allow unrelated commands to sync', async () => {
  const { enqueueOfflineIntent, flushOfflineIntents, listOfflineIntents, dismissOfflineIntent } = await import('../src/lib/offlineIntentQueue');
  const uid = 'dependency-intents';
  for (const [id, kind, payload] of [
    ['heal', 'promiseHeal', { promiseId: 'p' }],
    ['archive', 'promiseStatus', { promiseId: 'p', status: 'archived' }],
    ['other', 'promiseStatus', { promiseId: 'other', status: 'completed' }],
    ['merge', 'categoryMerge', { sourceId: 'a', targetId: 'b' }],
    ['merge-dependent', 'categoryMerge', { sourceId: 'b', targetId: 'c' }],
    ['merge-chain', 'categoryMerge', { sourceId: 'c', targetId: 'd' }],
  ] as const) await enqueueOfflineIntent({ uid, id, kind, label: id, payload });
  const executed: string[] = [];
  const executor = async (item: { id: string }) => {
    executed.push(item.id);
    if (item.id === 'heal' || item.id === 'merge') throw new Error('Remote precondition changed');
  };
  const first = await flushOfflineIntents(uid, { canFlush: () => true, executor });
  assert.deepEqual(executed, ['heal', 'other', 'merge']);
  assert.equal(first.failed, 2);
  assert.equal(first.remaining, 5);
  executed.length = 0;
  await flushOfflineIntents(uid, { canFlush: () => true, executor });
  assert.equal(executed.length, 0);
  await flushOfflineIntents(uid, { canFlush: () => true, includeFailed: true, executor: async item => { executed.push(item.id); } });
  assert.deepEqual(executed, ['heal', 'archive', 'merge', 'merge-dependent', 'merge-chain']);
  for (const item of await listOfflineIntents(uid)) await dismissOfflineIntent(item.id);
});

test('recovered intent ordering survives clock rollback and concurrent enqueue calls', async () => {
  const { enqueueOfflineIntent, listOfflineIntents, dismissOfflineIntent } = await import('../src/lib/offlineIntentQueue');
  const { putOfflineIntentRecord } = await import('../src/lib/storage/localDatabase');
  const uid = 'intent-clock-rollback';
  await putOfflineIntentRecord({ id: 'recovered', uid, kind: 'promiseStatus', label: 'Recovered', state: 'pending', attempts: 0, payload: { promiseId: 'p' }, createdAt: '2099-01-01T10:00:00.000Z', updatedAt: '2099-01-01T10:00:00.000Z' });
  await Promise.all(['first', 'second'].map(id => enqueueOfflineIntent({ id, uid, kind: 'promiseStatus', label: id, payload: { promiseId: 'p' } })));
  const items = await listOfflineIntents(uid);
  assert.deepEqual(items.map(item => item.id), ['recovered', 'first', 'second']);
  assert.ok(items[2].createdAt > items[1].createdAt);
  for (const item of items) await dismissOfflineIntent(item.id);
});

test('large collections persist in IndexedDB and migrate legacy localStorage entries without keeping them in Web Storage', async () => {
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
  const uid = 'idb-cache-user';
  localCache.clear(uid);
  // Seed legacy localStorage entry for reflections and write a fresh focusSessions list.
  store.set(`lumina:${uid}:reflections`, JSON.stringify({ uid, data: [{ date: '2026-11-01', text: 'Legacy note' }], savedAt: 100 }));
  localCache.set(uid, 'focusSessions', [{ id: 'fs-1', startedAt: '2026-11-01T10:00:00.000Z' }]);
  assert.equal(store.has(`lumina:${uid}:focusSessions`), false);
  await localCache.flushPendingWrites();
  await localCache.preloadUserCache(uid);
  assert.equal(store.has(`lumina:${uid}:reflections`), false);
  assert.equal(localCache.get<Array<{ date: string }>>(uid, 'reflections')?.[0]?.date, '2026-11-01');
  assert.equal(localCache.get<Array<{ id: string }>>(uid, 'focusSessions')?.[0]?.id, 'fs-1');
  assert.ok(localCache.getCacheSize(uid) > 0);
  const exported = localCache.exportUserEntries(uid);
  assert.ok('focusSessions' in exported && 'reflections' in exported);
  localCache.clear(uid);
});

test('windowed collection queries keep pending and recurring roots hot while getFullCollectionQuery restores lifetime archive', async () => {
  const tasksCol = collection(db, 'users', LOCAL_WORKSPACE_UID, 'windowed-tasks-test');
  const cutoff = '2026-09-01';
  await setDoc(doc(tasksCol, 'old-finished'), { dateId: '2026-01-15', status: 'finished', createdAt: '2026-01-15T09:00:00Z' });
  await setDoc(doc(tasksCol, 'old-pending'), { dateId: '2026-02-10', status: 'pending', createdAt: '2026-02-10T09:00:00Z' });
  await setDoc(doc(tasksCol, 'old-recurring'), { dateId: '2026-03-01', status: 'finished', recurrence: { type: 'daily' }, createdAt: '2026-03-01T09:00:00Z' });
  await setDoc(doc(tasksCol, 'old-rules-root'), { dateId: '2026-04-01', status: 'finished', recurrenceRules: [{ fromDate: '2026-04-01', rule: { type: 'daily' } }], createdAt: '2026-04-01T09:00:00Z' });
  await setDoc(doc(tasksCol, 'recent-finished'), { dateId: '2026-11-20', status: 'finished', createdAt: '2026-11-20T09:00:00Z' });
  await setDoc(doc(tasksCol, 'inbox-item'), { dateId: 'inbox', isInbox: true, status: 'pending', createdAt: '2026-05-01T09:00:00Z' });

  const [recentSnap, pendingSnap, recSnap, rulesSnap] = await Promise.all([
    getDocs(query(tasksCol, where('dateId', '>=', cutoff), orderBy('dateId', 'desc'))),
    getDocs(query(tasksCol, where('status', '==', 'pending'))),
    getDocs(query(tasksCol, where('recurrence', '!=', null))),
    getDocs(query(tasksCol, where('recurrenceRules', '!=', null))),
  ]);
  const hotIds = new Set([
    ...recentSnap.docs.map((d) => d.id),
    ...pendingSnap.docs.map((d) => d.id),
    ...recSnap.docs.map((d) => d.id),
    ...rulesSnap.docs.map((d) => d.id),
  ]);
  assert.equal(hotIds.has('old-finished'), false);
  for (const expected of ['old-pending', 'old-recurring', 'old-rules-root', 'recent-finished', 'inbox-item']) {
    assert.equal(hotIds.has(expected), true, `hot queries retain ${expected}`);
  }

  const fullSnap = await getFullCollectionQuery(query(tasksCol, orderBy('createdAt', 'desc')));
  const fullIds = new Set(fullSnap.docs.map((d) => d.id));
  assert.equal(fullIds.has('old-finished'), true);
  assert.equal(fullIds.size, 6);
});
