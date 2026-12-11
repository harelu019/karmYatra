import assert from 'node:assert/strict';
import test from 'node:test';
import { indexedDB, IDBKeyRange } from 'fake-indexeddb';
import { commitLocalMutations, readAccountOutbox, readLocalDocument } from '../src/lib/storage/localDatabase';
import { deviceStateStorage, flushDeviceState, hydrateDeviceState } from '../src/lib/storage/deviceState';

Object.assign(globalThis, { indexedDB, IDBKeyRange });
const mirror = new Map<string, string>();
const browserStorage = {
  get length() { return mirror.size; },
  clear: () => mirror.clear(),
  key: (index: number) => [...mirror.keys()][index] ?? null,
  getItem: (key: string) => mirror.get(key) ?? null,
  setItem: (key: string, value: string) => { mirror.set(key, value); },
  removeItem: (key: string) => { mirror.delete(key); },
};
Object.assign(globalThis, { localStorage: browserStorage });
const durablePath = (uid: string, key: string) => `users/${uid}/deviceState/${encodeURIComponent(key)}`;
const markerPath = (key: string, writeId: string) => `karmyatra:device-state-precommit:v1:${encodeURIComponent(key)}:${writeId}`;
function precommit(key: string, value: string | null, updatedAt: number, writeId = 'crashed-write') {
  const marker = markerPath(key, writeId);
  mirror.set(marker, JSON.stringify({ key, value, updatedAt, writeId }));
  return marker;
}

test('runtime journals migrate and restore from durable storage without cloud outbox', async () => {
  const key = 'lumina:alice:journal-draft:2026-11-24';
  mirror.set(key, 'unsaved thoughts');
  await hydrateDeviceState('alice');
  assert.equal((await readLocalDocument(durablePath('alice', key)))?.data.value, 'unsaved thoughts');
  mirror.clear();
  await hydrateDeviceState('alice');
  assert.equal(deviceStateStorage.getItem(key), 'unsaved thoughts');
  const other = 'lumina:bob:journal-draft:2026-11-24';
  assert.equal(deviceStateStorage.getItem(other), null);
});

test('completed timer tombstones do not resurrect stale browser timer copies', async () => {
  const key = 'karmyatra:chill-active:timer-user';
  deviceStateStorage.setItem(key, '{"id":"timer"}');
  deviceStateStorage.removeItem(key);
  await flushDeviceState(key);
  mirror.set(key, '{"id":"stale"}');
  await hydrateDeviceState('timer-user');
  assert.equal(deviceStateStorage.getItem(key), null);
  assert.equal((await readLocalDocument(durablePath('timer-user', key)))?.data.value, null);
});

test('hydration cannot overwrite a new edit while its durable read is pending', async () => {
  const uid = 'racing-user';
  const key = `lumina:${uid}:journal-draft`;
  await commitLocalMutations([{ path: durablePath(uid, key), apply: () => ({ key, value: 'older' }) }]);
  const loading = hydrateDeviceState(uid);
  deviceStateStorage.setItem(key, 'newer edit');
  await loading;
  assert.equal(deviceStateStorage.getItem(key), 'newer edit');
  assert.equal((await readLocalDocument(durablePath(uid, key)))?.data.value, 'newer edit');
});

test('a full browser cache still permits durable drafts and pending timer history', async () => {
  const key = 'karmyatra:chill-pending:quota-user:record';
  globalThis.localStorage = { ...browserStorage, setItem() { throw new Error('quota'); } } as Storage;
  try {
    deviceStateStorage.setItem(key, 'pending record');
    await flushDeviceState(key);
    assert.equal(deviceStateStorage.getItem(key), 'pending record');
    assert.ok(deviceStateStorage.keys().includes(key));
    assert.equal((await readLocalDocument(durablePath('quota-user', key)))?.data.value, 'pending record');
  } finally { Object.assign(globalThis, { localStorage: browserStorage }); }
});

test('queued runtime writes cannot replace a newer durable edit from another window', async () => {
  const uid = 'newer-window';
  const key = `lumina:${uid}:journal-draft`;
  await commitLocalMutations([{ path: durablePath(uid, key), apply: () => ({ key, value: 'newer window', updatedAt: Date.now() + 60_000 }) }]);
  deviceStateStorage.setItem(key, 'older queued edit');
  await flushDeviceState(key);
  assert.equal((await readLocalDocument(durablePath(uid, key)))?.data.value, 'newer window');
  assert.equal(deviceStateStorage.getItem(key), 'newer window');
});


test('Focus, Break, pending ratings and timer preferences restore together without cloud edits', async () => {
  const uid = 'restored-workspace';
  const records = new Map([
    [`lumina:focusActiveSession:${uid}`, '{"status":"running","lastTickAt":1}'],
    [`lumina:pendingFocusRating:${uid}`, '[{"recordId":"completed-focus"}]'],
    [`lumina:lastFocusMode:${uid}`, 'flow'],
    [`karmyatra:chill-active:${uid}`, '{"id":"active-break","startedAt":1}'],
    [`karmyatra:chill-active:${uid}:alert-preferences`, '{"chime":false}'],
    [`karmyatra:chill-active:${uid}:sound`, 'rain'],
    [`karmyatra:chill-pending-rating:${uid}`, '{"id":"completed-break"}'],
    [`lumina:${uid}:endDayDraft:2026-11-24`, '{"good":"unfinished review"}'],
  ]);
  for (const [key, value] of records) deviceStateStorage.setItem(key, value);
  await Promise.all([...records.keys()].map(flushDeviceState));
  mirror.clear();
  await hydrateDeviceState(uid);
  for (const [key, value] of records) assert.equal(deviceStateStorage.getItem(key), value, key);
  assert.deepEqual(await readAccountOutbox(uid), []);
});

test('an interrupted write restores a newer active timer before mounting the workspace', async () => {
  const uid = 'crashed-timer';
  const key = `lumina:focusActiveSession:${uid}`;
  await commitLocalMutations([{ path: durablePath(uid, key), apply: () => ({ key, value: 'older paused timer', updatedAt: 100 }) }]);
  mirror.set(key, 'new running timer');
  const marker = precommit(key, 'new running timer', 200);
  await hydrateDeviceState(uid);
  assert.equal(deviceStateStorage.getItem(key), 'new running timer');
  assert.equal((await readLocalDocument(durablePath(uid, key)))?.data.value, 'new running timer');
  assert.equal(mirror.has(marker), false);
  assert.deepEqual(await readAccountOutbox(uid), []);
});

test('an interrupted deletion cannot resurrect an ended timer or cleared draft', async () => {
  for (const key of ['karmyatra:chill-active:crashed-stop', 'lumina:crashed-stop:journal-draft']) {
    await commitLocalMutations([{ path: durablePath('crashed-stop', key), apply: () => ({ key, value: 'old value', updatedAt: 10 }) }]);
    mirror.delete(key);
    precommit(key, null, 20);
  }
  await hydrateDeviceState('crashed-stop');
  for (const key of ['karmyatra:chill-active:crashed-stop', 'lumina:crashed-stop:journal-draft']) {
    assert.equal(deviceStateStorage.getItem(key), null);
    assert.equal((await readLocalDocument(durablePath('crashed-stop', key)))?.data.value, null);
  }
});

test('a marker written before its mirror survives a crash and a newer durable edit wins older markers', async () => {
  const uid = 'marker-order';
  const key = `lumina:${uid}:journal-draft`;
  precommit(key, 'pending text before mirror write', 30);
  await hydrateDeviceState(uid);
  assert.equal(deviceStateStorage.getItem(key), 'pending text before mirror write');
  const oldMarker = precommit(key, 'obsolete pending text', 35, 'old-tab');
  await commitLocalMutations([{ path: durablePath(uid, key), apply: () => ({ key, value: 'newer durable text', updatedAt: 40 }) }]);
  await hydrateDeviceState(uid);
  assert.equal(deviceStateStorage.getItem(key), 'newer durable text');
  assert.equal(mirror.has(oldMarker), false);
});

test('recovery chooses the newest tab marker and clears only records confirmed by IDB', async () => {
  const uid = 'multiple-markers';
  const key = `lumina:${uid}:journal-draft`;
  const first = precommit(key, 'first tab', 50, 'first-tab');
  const second = precommit(key, 'second tab', 60, 'second-tab');
  await hydrateDeviceState(uid);
  assert.equal(deviceStateStorage.getItem(key), 'second tab');
  assert.equal((await readLocalDocument(durablePath(uid, key)))?.data.value, 'second tab');
  assert.equal(mirror.has(first), false);
  assert.equal(mirror.has(second), false);
});

test('new writes publish precommit markers synchronously and remove them after durable completion', async () => {
  const key = 'lumina:synchronous-marker:journal-draft';
  deviceStateStorage.setItem(key, 'latest typed words');
  const markers = [...mirror.keys()].filter(candidate => candidate.startsWith(markerPath(key, '')));
  assert.equal(markers.length, 1);
  assert.equal(JSON.parse(mirror.get(markers[0])!).value, 'latest typed words');
  assert.ok(!deviceStateStorage.keys().includes(markers[0]));
  await flushDeviceState(key);
  assert.equal(mirror.has(markers[0]), false);
});

test('an older transaction cannot remove another tab’s newer uncommitted marker', async () => {
  const uid = 'pending-other-tab';
  const key = `lumina:${uid}:journal-draft`;
  deviceStateStorage.setItem(key, 'older transaction');
  const [ownMarker] = [...mirror.keys()].filter(candidate => candidate.startsWith(markerPath(key, '')));
  const ownTimestamp = JSON.parse(mirror.get(ownMarker)!).updatedAt as number;
  const nextMarker = precommit(key, 'newer interrupted edit', ownTimestamp + 1, 'another-tab');
  await flushDeviceState(key);
  assert.equal(mirror.has(ownMarker), false);
  assert.equal(mirror.has(nextMarker), true);
  await hydrateDeviceState(uid);
  assert.equal(deviceStateStorage.getItem(key), 'newer interrupted edit');
  assert.equal(mirror.has(nextMarker), false);
});

test('device-state backup events fire after meaningful durable commits', async () => {
  const events: CustomEvent[] = [];
  Object.assign(globalThis, { window: { dispatchEvent: (event: CustomEvent) => { events.push(event); return true; } } });
  const key = 'lumina:backup-event:journal-draft';
  try {
    deviceStateStorage.setItem(key, 'backup this text');
    assert.equal(events.length, 0);
    await flushDeviceState(key);
    assert.equal(events.filter(event => event.type === 'karmyatra:workspace-mutated').length, 1);
    assert.equal(events[0].detail.uid, 'backup-event');
    deviceStateStorage.setItem(key, 'backup this text');
    await flushDeviceState(key);
    assert.equal(events.filter(event => event.type === 'karmyatra:workspace-mutated').length, 1);
    deviceStateStorage.removeItem(key);
    await flushDeviceState(key);
    assert.equal(events.filter(event => event.type === 'karmyatra:workspace-mutated').length, 2);
  } finally { Reflect.deleteProperty(globalThis, 'window'); }
});

test('Break mixer journals restore full independent layers after browser mirror loss', async () => {
  const uid = 'ambient-mixer-device';
  const key = `karmyatra:chill-active:${uid}:sound`;
  const mix = [{ sound: 'rain', gain: .35 }, { sound: 'summer_night', gain: .8 }];
  deviceStateStorage.setItem(key, JSON.stringify(mix));
  await flushDeviceState(key);
  mirror.clear();
  await hydrateDeviceState(uid);
  assert.deepEqual(JSON.parse(deviceStateStorage.getItem(key)!), mix);
  assert.equal(deviceStateStorage.getItem('karmyatra:chill-active:other-account:sound'), null);
  assert.equal((await readAccountOutbox(uid)).length, 0);
});
