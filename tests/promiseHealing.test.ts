import 'fake-indexeddb/auto';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { deleteApp, initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { doc, getDoc, setDoc, updateDoc } from '../src/lib/dataStore';
import { LOCAL_WORKSPACE_UID } from '../src/lib/storage/localDatabase';
import { DEFAULT_PROMISE_HEAL_LIMIT, normalizePromiseHealLimit, promiseHealLimit, promiseBreakCount, promiseCrackCount, promiseHealCount, promiseHealUpdate, promiseStatusUpdate } from '../src/utils/promiseHealing';
import { assertPromiseStatusConnection, commitPromiseHeal, commitPromiseRestore, commitPromiseStatus } from '../src/utils/promiseCommands';
import { localCache } from '../src/lib/localCache';
import { listOfflineIntents } from '../src/lib/offlineIntentQueue';
import { isTransientNetworkError } from '../src/lib/firebaseNetwork';

Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });
const app = initializeApp({ projectId: 'promise-healing-tests', apiKey: 'test', appId: 'test' }, 'promise-healing-tests');
const database = getFirestore(app);
const ref = (id: string) => doc(database, 'users', LOCAL_WORKSPACE_UID, 'promises', id);
after(() => deleteApp(app));

test('a legacy promise gets two lifetime heals and the third break stays broken', () => {
  const first = promiseHealUpdate({ status: 'broken' }, 'first');
  assert.equal(first.status, 'active');
  assert.equal(first.healCount, 1);
  assert.deepEqual(first.healedAt, ['first']);
  const second = promiseHealUpdate({ ...first, status: 'broken' }, 'second');
  assert.equal(second.healCount, 2);
  assert.deepEqual(second.healedAt, ['first', 'second']);
  assert.throws(() => promiseHealUpdate({ ...second, status: 'broken' }, 'third'), /allowed heals/);
  for (const status of ['active', 'archived', 'completed']) assert.throws(() => promiseHealUpdate({ ...second, status }, 'third'), /Only a broken/);
});

test('archive, status edits and completion cannot bypass a broken promise or replenish heals', () => {
  for (const healCount of [0, 1, 2]) {
    const promise = { status: 'broken', healCount };
    for (const status of ['active', 'completed'] as const) assert.throws(() => promiseStatusUpdate(promise, status, 'now'), /Heal promise/);
    const archived = { ...promise, ...promiseStatusUpdate(promise, 'archived', 'now') };
    assert.equal(archived.archivedStatus, 'broken');
    assert.equal(archived.healCount, healCount);
    assert.throws(() => promiseStatusUpdate(archived, 'active', 'now'), /Heal promise/);
    assert.throws(() => promiseStatusUpdate(archived, 'completed', 'now'), /Heal promise/);
  }
  assert.equal(promiseStatusUpdate({ status: 'completed', completedAt: 'finished' }, 'archived', 'now').completedAt, 'finished');
});

test('corrupt or contradictory saved counters cannot grant extra heals', () => {
  assert.equal(promiseHealCount({}), 0);
  assert.equal(promiseHealCount({ healCount: 0, healedAt: ['first', 'second'] }), 2);
  assert.equal(promiseHealCount({ healedAt: 'invalid' }), Number.MAX_SAFE_INTEGER);
  for (const healCount of [-1, NaN, Infinity, 0.5, '0', null]) assert.equal(promiseHealCount({ healCount }), Number.MAX_SAFE_INTEGER);
  assert.equal(promiseHealCount({ healCount: 20 }), 20);
});

test('concurrent heal clicks consume one heal, persist scars, and reject another attempt after two cycles', async () => {
  const reference = ref('offline-heal');
  await setDoc(reference, { title: 'Keep my word', status: 'broken', health: 'off-track', completedAt: 'old', archivedAt: 'old' });
  const heal = () => commitPromiseHeal(database, LOCAL_WORKSPACE_UID, reference.id);
  const results = await Promise.allSettled([heal(), heal(), heal(), heal()]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  let saved = (await getDoc(reference)).data()!;
  assert.equal(saved.healCount, 1);
  assert.equal(saved.healedAt.length, 1);
  assert.equal(saved.status, 'active');
  assert.equal(saved.health, 'on-track');
  assert.equal('completedAt' in saved, false);
  assert.equal('archivedAt' in saved, false);
  await updateDoc(reference, { status: 'broken' });
  await heal();
  saved = (await getDoc(reference)).data()!;
  assert.equal(saved.healCount, 2);
  assert.equal(saved.healedAt.length, 2);
  await updateDoc(reference, { status: 'broken' });
  await assert.rejects(heal(), /allowed heals/);
  assert.equal((await getDoc(reference)).data()?.status, 'broken');
  await assert.rejects(commitPromiseHeal(database, LOCAL_WORKSPACE_UID, 'missing'), /no longer exists/);
});

test('live transactional status guards preserve broken state through archive, restore and stale edits', async () => {
  const reference = ref('strict-status');
  await setDoc(reference, { status: 'active', title: 'Original', health: 'on-track', healCount: 2, healedAt: ['first', 'second'] });
  await commitPromiseStatus(database, LOCAL_WORKSPACE_UID, reference.id, 'broken');
  await assert.rejects(commitPromiseStatus(database, LOCAL_WORKSPACE_UID, reference.id, 'completed', { title: 'Stale edit' }), /Heal promise/);
  assert.equal((await getDoc(reference)).data()?.title, 'Original');
  await commitPromiseStatus(database, LOCAL_WORKSPACE_UID, reference.id, 'archived');
  assert.equal((await getDoc(reference)).data()?.archivedStatus, 'broken');
  await assert.rejects(commitPromiseStatus(database, LOCAL_WORKSPACE_UID, reference.id, 'active'), /Heal promise/);
  await commitPromiseRestore(database, LOCAL_WORKSPACE_UID, reference.id);
  const saved = (await getDoc(reference)).data()!;
  assert.equal(saved.status, 'broken');
  assert.equal(saved.healCount, 2);
  assert.deepEqual(saved.healedAt, ['first', 'second']);
  assert.equal('archivedStatus' in saved, false);
  await assert.rejects(commitPromiseHeal(database, LOCAL_WORKSPACE_UID, reference.id), /allowed heals/);
});

test('uncached cloud lifecycle commands fail immediately offline while the device workspace still works', async () => {
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
  assert.throws(() => assertPromiseStatusConnection('cloud-user'), /internet connection/);
  assert.doesNotThrow(() => assertPromiseStatusConnection(LOCAL_WORKSPACE_UID));
  try { assertPromiseStatusConnection('cloud-user'); } catch (failure) {
    assert.equal(isTransientNetworkError(failure), true, 'a connection loss between the offline check and transaction stays queueable');
  }
  await assert.rejects(commitPromiseHeal(database, 'cloud-user', 'promise'), /internet connection/);
  await assert.rejects(commitPromiseStatus(database, 'cloud-user', 'promise', 'broken'), /internet connection/);
  await assert.rejects(commitPromiseRestore(database, 'cloud-user', 'promise'), /internet connection/);
  const reference = ref('offline-status');
  await setDoc(reference, { status: 'active', health: 'on-track' });
  await commitPromiseStatus(database, LOCAL_WORKSPACE_UID, reference.id, 'broken');
  await commitPromiseHeal(database, LOCAL_WORKSPACE_UID, reference.id);
  assert.equal((await getDoc(reference)).data()?.status, 'active');
});

test('cached cloud promise edits queue locally online and offline and preserve lifetime counters and field deletions', async () => {
  const values = new Map<string, string>();
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });
  const uid = 'offline-cached-promise';
  try {
    localCache.set(uid, 'promises', [{
      id: 'cached', title: 'My promise', status: 'active', description: 'Remove me',
      healLimit: 2, healCount: 0, breakCount: 0, healedAt: [],
    }]);
    await commitPromiseStatus(database, uid, 'cached', 'broken', { description: null, healCount: 100, healLimit: 100 });
    let saved = localCache.get<Record<string, unknown>[]>(uid, 'promises')![0];
    assert.equal(saved.status, 'broken');
    assert.equal(saved.healLimit, 2);
    assert.equal(saved.healCount, 0);
    assert.equal(saved.breakCount, 1);
    assert.equal('description' in saved, false);
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
    await commitPromiseHeal(database, uid, 'cached');
    saved = localCache.get<Record<string, unknown>[]>(uid, 'promises')![0];
    assert.equal(saved.status, 'active');
    assert.equal(saved.healCount, 1);
    assert.equal(saved.breakCount, 1);
    await commitPromiseStatus(database, uid, 'cached', 'archived');
    await commitPromiseRestore(database, uid, 'cached');
    saved = localCache.get<Record<string, unknown>[]>(uid, 'promises')![0];
    assert.equal(saved.status, 'active');
    assert.equal(saved.healCount, 1);
    assert.equal('archivedAt' in saved, false);
    const intents = await listOfflineIntents(uid);
    assert.deepEqual(intents.map(item => item.kind), ['promiseStatus', 'promiseHeal', 'promiseStatus', 'promiseRestore']);
    assert.deepEqual(intents[0].payload.updates, { description: null });
  } finally {
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('promise budgets default to two and support zero and large creation allowances', () => {
  assert.equal(DEFAULT_PROMISE_HEAL_LIMIT, 2);
  for (const invalid of [undefined, null, -1, 1.5, '3', Infinity, Number.MAX_SAFE_INTEGER + 1]) assert.equal(normalizePromiseHealLimit(invalid), 2);
  for (const valid of [0, 1, 7, 1000000, Number.MAX_SAFE_INTEGER]) assert.equal(normalizePromiseHealLimit(valid), valid);
  assert.throws(() => promiseHealUpdate({ status: 'broken', healLimit: 0 }, 'now'), /0 allowed heals/);
  const promise = { status: 'broken', healCount: 9, breakCount: 10 };
  assert.throws(() => promiseHealUpdate(promise, 'now'), /2 allowed heals/);
  const healed = promiseHealUpdate({ ...promise, healLimit: 10 }, 'now');
  assert.equal(healed.healCount, 10);
  assert.equal(healed.breakCount, 10);
});

test('break totals survive healing and archive cycles; repeat broken saves do not add breaks', () => {
  let promise: Record<string, unknown> = { status: 'active', healCount: 0, healLimit: 5, breakCount: 0 };
  for (let cycle = 1; cycle <= 5; cycle++) {
    promise = { ...promise, ...promiseStatusUpdate(promise, 'broken', 'now') };
    assert.equal(promise.breakCount, cycle);
    assert.equal(promiseStatusUpdate(promise, 'broken', 'now').breakCount, cycle);
    const archived = { ...promise, ...promiseStatusUpdate(promise, 'archived', 'now') };
    assert.equal(promiseStatusUpdate(archived, 'broken', 'now').breakCount, cycle);
    assert.equal(promiseStatusUpdate(archived, 'archived', 'now').breakCount, cycle);
    promise = { ...promise, ...promiseHealUpdate(promise, 'now') };
    assert.equal(promise.breakCount, cycle);
    assert.equal(promise.healCount, cycle);
  }
  assert.equal(promiseBreakCount({ status: 'active', healCount: 3 }), 3);
  assert.equal(promiseBreakCount({ status: 'broken', healCount: 3 }), 4);
  assert.equal(promiseBreakCount({ status: 'archived', archivedStatus: 'broken', healCount: 3 }), 4);
  assert.equal(promiseBreakCount({ status: 'active', healCount: 3, breakCount: 8 }), 8);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(breakCount => promiseCrackCount({ breakCount })), [0, 1, 3, 4, 6, 7]);
  for (const breakCount of [1, 2, 3, 100, 1000000]) {
    assert.ok(promiseCrackCount({ breakCount }) >= breakCount);
    assert.ok(promiseCrackCount({ breakCount }) <= 1.5 * breakCount);
  }
});

test('settings changes never change existing allowances, including legacy promises', async () => {
  const reference = ref('configurable-status');
  const preferences = doc(database, 'users', LOCAL_WORKSPACE_UID, 'userSettings', 'preferences');
  await setDoc(reference, { status: 'broken', healCount: 3, breakCount: 4, healLimit: 4 });
  await setDoc(preferences, { promiseHealLimit: 0 });
  await commitPromiseHeal(database, LOCAL_WORKSPACE_UID, reference.id);
  let saved = (await getDoc(reference)).data()!;
  assert.equal(saved.healCount, 4);
  assert.equal(saved.healLimit, 4);
  assert.equal(saved.breakCount, 4);
  await commitPromiseStatus(database, LOCAL_WORKSPACE_UID, reference.id, 'broken');
  assert.equal((await getDoc(reference)).data()?.breakCount, 5);
  await commitPromiseStatus(database, LOCAL_WORKSPACE_UID, reference.id, 'archived');
  await commitPromiseRestore(database, LOCAL_WORKSPACE_UID, reference.id);
  assert.equal((await getDoc(reference)).data()?.breakCount, 5);
  await assert.rejects(commitPromiseHeal(database, LOCAL_WORKSPACE_UID, reference.id), /4 allowed heals/);
  await updateDoc(preferences, { promiseHealLimit: 5 });
  await assert.rejects(commitPromiseHeal(database, LOCAL_WORKSPACE_UID, reference.id), /4 allowed heals/);
  saved = (await getDoc(reference)).data()!;
  assert.equal(saved.healCount, 4);
  assert.equal(saved.healLimit, 4);
  assert.equal(saved.breakCount, 5);
  assert.equal(promiseCrackCount(saved), 7);
  const legacy = ref('legacy-fixed-budget');
  await setDoc(legacy, { status: 'broken', healCount: 2 });
  assert.equal(promiseHealLimit((await getDoc(legacy)).data()!), 2);
  await assert.rejects(commitPromiseHeal(database, LOCAL_WORKSPACE_UID, legacy.id), /2 allowed heals/);
  await updateDoc(preferences, { promiseHealLimit: 2 });
});

test('status edits and archive cycles cannot change the saved creation allowance', async () => {
  const reference = ref('fixed-allowance');
  await setDoc(reference, { status: 'active', healCount: 0, healLimit: 1 });
  await commitPromiseStatus(database, LOCAL_WORKSPACE_UID, reference.id, 'broken', { healLimit: 100, healCount: 0 });
  await commitPromiseHeal(database, LOCAL_WORKSPACE_UID, reference.id);
  await commitPromiseStatus(database, LOCAL_WORKSPACE_UID, reference.id, 'broken');
  await commitPromiseStatus(database, LOCAL_WORKSPACE_UID, reference.id, 'archived');
  await commitPromiseRestore(database, LOCAL_WORKSPACE_UID, reference.id);
  assert.equal((await getDoc(reference)).data()?.healLimit, 1);
  assert.equal((await getDoc(reference)).data()?.healCount, 1);
  await assert.rejects(commitPromiseHeal(database, LOCAL_WORKSPACE_UID, reference.id), /1 allowed heal/);
});

test('restoring an archived broken promise always restores off-track health', async () => {
  for (const [id, health] of [['missing', undefined], ['contradictory', 'completed'], ['stale', 'on-track']] as const) {
    const reference = ref(`broken-health-${id}`);
    await setDoc(reference, { status: 'archived', archivedStatus: 'broken', ...(health ? { health } : {}) });
    await commitPromiseRestore(database, LOCAL_WORKSPACE_UID, reference.id);
    const saved = (await getDoc(reference)).data()!;
    assert.equal(saved.status, 'broken');
    assert.equal(saved.health, 'off-track');
    assert.equal(saved.breakCount, 1);
  }
});

test('durable promise replay receipts make acknowledgement loss harmless and reject a stale lifetime budget', async () => {
  const reference = ref('replay-once');
  const before = { status: 'broken', title: 'Practice', healCount: 0, healLimit: 2, breakCount: 1, healedAt: [] };
  await setDoc(reference, before);
  const replayIntent = { id: 'offline-heal-once', createdAt: '2026-11-24T10:00:00Z', before };
  await commitPromiseHeal(database, LOCAL_WORKSPACE_UID, reference.id, { bypassOfflineQueue: true, replayIntent });
  await updateDoc(reference, { title: 'Edited since server commit' });
  await commitPromiseHeal(database, LOCAL_WORKSPACE_UID, reference.id, { bypassOfflineQueue: true, replayIntent });
  const healed = (await getDoc(reference)).data()!;
  assert.equal(healed.healCount, 1);
  assert.deepEqual(healed.healedAt, [replayIntent.createdAt]);
  assert.equal(healed.title, 'Edited since server commit');
  assert.equal(healed.lastPromiseIntentId, replayIntent.id);
  await assert.rejects(commitPromiseHeal(database, LOCAL_WORKSPACE_UID, reference.id, { bypassOfflineQueue: true, replayIntent: { ...replayIntent, id: 'different-action' } }), /changed after your action/);
});
