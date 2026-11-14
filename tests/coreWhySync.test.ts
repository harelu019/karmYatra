import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCoreWhySync } from '../src/utils/coreWhySync';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function fixture() {
  const values = new Map<string, string>();
  const changes: string[] = [];
  const saved: string[] = [];
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  const create = (uid: string, load: () => Promise<string | null> = async () => 'old remote', persist: (value: string) => Promise<void> = async value => { saved.push(value); }) => createCoreWhySync(uid, {
    storage: () => storage, load, persist, onChange: value => { changes.push(value); }, onState: () => {}, onError: () => {},
  });
  return { values, changes, saved, create };
}

test('late remote reads cannot replace a local edit even after its write is acknowledged', async () => {
  const { create, changes } = fixture();
  const read = deferred<string | null>();
  const sync = create('alice', () => read.promise);
  const starting = sync.start();
  await sync.edit('new text', true);
  read.resolve('old remote');
  await starting;
  assert.equal(sync.value, 'new text');
  assert.equal(changes.at(-1), 'new text');
  sync.stop();
});

test('leaving before debounce flushes the exact account and survives a remount', async () => {
  const { create, saved } = fixture();
  const original = create('alice');
  await original.start();
  await original.edit('write before leaving');
  original.stop();
  await original.flush();
  assert.deepEqual(saved, ['write before leaving']);
  const remount = create('alice', async () => 'write before leaving');
  await remount.start();
  assert.equal(remount.value, 'write before leaving');
  const other = create('bob', async () => null);
  await other.start();
  assert.equal(other.value, '');
  remount.stop(); other.stop();
});

test('failed writes leave a recoverable pending draft, including intentional empty text', async () => {
  const { create, saved } = fixture();
  const original = create('alice', async () => 'old remote', async () => { throw new Error('offline rejection'); });
  await original.start();
  await original.edit('', true);
  original.stop();
  const remount = create('alice');
  await remount.start();
  await remount.flush();
  assert.equal(remount.value, '');
  assert.deepEqual(saved, ['']);
  remount.stop();
});

test('an older acknowledgement cannot clear a newer pending revision', async () => {
  const { create, values } = fixture();
  const first = deferred<void>();
  const sync = create('alice', async () => null, value => value === 'first' ? first.promise : Promise.reject(new Error('failure')));
  await sync.start();
  const saving = sync.edit('first', true);
  const newer = sync.edit('second', true);
  first.resolve();
  await saving;
  await newer;
  const stored = JSON.parse(values.get('karmyatra:core-why:draft:v2:alice')!);
  assert.equal(stored.value, 'second');
  assert.equal(stored.pending, true);
  sync.stop();
});

test('slow older writes finish before newer values are dispatched across editor instances', async () => {
  const { create } = fixture();
  const oldWrite = deferred<void>();
  const sent: string[] = [];
  const oldEditor = create('ordered-account', async () => null, value => { sent.push(value); return oldWrite.promise; });
  await oldEditor.start();
  const first = oldEditor.edit('older', true);
  await Promise.resolve();
  await Promise.resolve();
  oldEditor.stop();
  const newEditor = create('ordered-account', async () => null, async value => { sent.push(value); });
  const newer = newEditor.edit('newest', true);
  assert.deepEqual(sent, ['older']);
  oldWrite.resolve();
  await first;
  await newer;
  assert.deepEqual(sent, ['older', 'newest']);
  oldEditor.stop(); newEditor.stop();
});

test('a late read from a stopped controller cannot change another account', async () => {
  const { create, changes } = fixture();
  const late = deferred<string | null>();
  const alice = create('alice', () => late.promise);
  const starting = alice.start();
  alice.stop();
  const bob = create('bob', async () => 'Bob note');
  await bob.start();
  late.resolve('Alice note');
  await starting;
  assert.equal(changes.at(-1), 'Bob note');
  bob.stop();
});
