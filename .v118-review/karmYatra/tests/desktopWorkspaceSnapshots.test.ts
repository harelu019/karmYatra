import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  saveDesktopWorkspaceSnapshot, restoreDesktopWorkspaceSnapshotIfNeeded,
} from '../src/lib/platform/desktopSnapshots';
import { commitAccountMutations, readAccountOutbox, readLocalDocument } from '../src/lib/storage/localDatabase';

const cache = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  get length() { return cache.size; },
  key(index: number) { return [...cache.keys()][index] ?? null; },
  getItem(key: string) { return cache.get(key) ?? null; },
  setItem(key: string, value: string) { cache.set(key, value); },
} });
let native: (command: string, args: any) => Promise<unknown> = async () => null;
Object.defineProperty(globalThis, 'isTauri', { configurable: true, value: true });
Object.defineProperty(globalThis, 'window', { configurable: true, value: {
  __TAURI_INTERNALS__: { invoke: (command: string, args: any) => native(command, args) },
} });

const path = (uid: string) => `users/${uid}/tasks/task`;
const commit = (uid: string, revision = 1) => commitAccountMutations(uid, [{ path: path(uid), apply: () => ({ revision }) }], [
  { id: `${uid}-${revision}`, uid, createdAt: revision, ops: [{ kind: 'set', path: path(uid), data: { revision } }] },
]);
const snapshot = (uid: string, version = 2) => ({
  version, workspaceUid: uid, savedAt: 123,
  documents: [{ path: path(uid), data: { revision: 1 } }], offlineIntents: [],
  ...(version === 2 ? { accountOutbox: [{ id: `${uid}-1`, uid, createdAt: 1, ops: [{ kind: 'set', path: path(uid), data: { revision: 1 } }] }] } : {}),
  cacheEntries: { 'journal-draft:2026-11-24': 'saved draft' },
});

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
};

test('simultaneous desktop saves share one complete account recovery payload', async () => {
  const uid = 'desktop-save-burst';
  await commit(uid);
  const saved: any[] = [];
  native = async (command, args) => { assert.equal(command, 'save_workspace_snapshot'); saved.push(JSON.parse(args.payload)); };
  assert.deepEqual(await Promise.all(Array.from({ length: 8 }, () => saveDesktopWorkspaceSnapshot(uid))), Array(8).fill(true));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].version, 2);
  assert.equal(saved[0].documents[0].data.revision, 1);
  assert.equal(saved[0].accountOutbox[0].uid, uid);
});

test('edits arriving during native save are included in one follow-up export', async () => {
  const uid = 'desktop-save-followup';
  await commit(uid);
  const started = deferred<void>();
  const release = deferred<void>();
  const saved: any[] = [];
  native = async (_command, args) => {
    saved.push(JSON.parse(args.payload));
    if (saved.length === 1) { started.resolve(); await release.promise; }
  };
  const first = saveDesktopWorkspaceSnapshot(uid);
  await started.promise;
  await commit(uid, 2);
  const extra = Array.from({ length: 8 }, () => saveDesktopWorkspaceSnapshot(uid));
  release.resolve();
  assert.equal(await first, true);
  assert.deepEqual(await Promise.all(extra), Array(8).fill(true));
  assert.equal(saved.length, 2);
  assert.equal(saved[1].documents[0].data.revision, 2);
  assert.equal(saved[1].accountOutbox.length, 2);
});

test('desktop v2 recovery restores account journal even if legacy localStorage survives', async () => {
  const uid = 'desktop-v2-recovery';
  cache.set(`lumina:${uid}:goals`, 'legacy cache');
  native = async command => { assert.equal(command, 'load_workspace_snapshot'); return JSON.stringify(snapshot(uid)); };
  const result = await restoreDesktopWorkspaceSnapshotIfNeeded(uid);
  assert.equal(result.restored, true);
  assert.equal(result.restoredDocs, 1);
  assert.equal((await readLocalDocument(path(uid)))?.data.revision, 1);
  assert.equal((await readAccountOutbox(uid)).length, 1);
  assert.equal(cache.get(`lumina:${uid}:journal-draft:2026-11-24`), 'saved draft');
});

test('desktop v1 snapshots remain readable', async () => {
  const uid = 'desktop-v1-recovery';
  native = async () => JSON.stringify(snapshot(uid, 1));
  assert.equal((await restoreDesktopWorkspaceSnapshotIfNeeded(uid)).restored, true);
  assert.equal((await readLocalDocument(path(uid)))?.data.revision, 1);
  assert.deepEqual(await readAccountOutbox(uid), []);
});

test('a concurrent edit during file load wins over recovery and stale cache import', async () => {
  const uid = 'desktop-concurrent-restore';
  const loading = deferred<void>();
  const release = deferred<string>();
  native = async command => { assert.equal(command, 'load_workspace_snapshot'); loading.resolve(); return release.promise; };
  const restoring = restoreDesktopWorkspaceSnapshotIfNeeded(uid);
  await loading.promise;
  await commit(uid, 2);
  release.resolve(JSON.stringify(snapshot(uid)));
  assert.equal((await restoring).restored, false);
  assert.equal((await readLocalDocument(path(uid)))?.data.revision, 2);
  assert.equal(cache.has(`lumina:${uid}:journal-draft:2026-11-24`), false);
});

test('incomplete v2 recovery data leaves documents and cache untouched', async () => {
  const uid = 'desktop-incomplete-recovery';
  const incomplete: any = snapshot(uid);
  delete incomplete.accountOutbox;
  native = async () => JSON.stringify(incomplete);
  assert.equal((await restoreDesktopWorkspaceSnapshotIfNeeded(uid)).restored, false);
  assert.equal(await readLocalDocument(path(uid)), undefined);
  assert.deepEqual(await readAccountOutbox(uid), []);
  assert.equal(cache.has(`lumina:${uid}:journal-draft:2026-11-24`), false);
});

test('journal-only desktop snapshots preserve pending deletes without reviving values', async () => {
  const uid = 'desktop-journal-only-recovery';
  native = async () => JSON.stringify({
    version: 2, workspaceUid: uid, savedAt: 123,
    documents: [], offlineIntents: [], accountOutbox: [{
      id: `${uid}-delete`, uid, createdAt: 1,
      ops: [{ kind: 'delete', path: path(uid) }],
    }], cacheEntries: {},
  });
  const result = await restoreDesktopWorkspaceSnapshotIfNeeded(uid);
  assert.equal(result.restored, true);
  assert.equal(result.restoredDocs, 0);
  assert.equal(await readLocalDocument(path(uid)), undefined);
  const outbox = await readAccountOutbox(uid);
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0].ops[0].kind, 'delete');
});
