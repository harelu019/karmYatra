import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Bundle the production sync loop against an in-memory Firestore port. IndexedDB,
// acknowledgement, journal replay and account switching are the actual modules.
const state = {
  uid: 'reconnect', online: false, documents: new Map<string, Record<string, unknown>>(),
  transactionCalls: 0, writes: 0, failAfterCommit: false, cacheReads: 0, nativeCache: new Map<string, Array<{ path: string; data: Record<string, unknown> }>>(),
  beforeCommit: undefined as (() => Promise<void>) | undefined,
};
Object.assign(globalThis, { __accountSyncHarness: state });
Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: { get onLine() { return state.online; } }, configurable: true });
const directory = path.resolve('node_modules/.cache/karmyatra-tests');
await mkdir(directory, { recursive: true });
const output = path.join(directory, 'account-reconnect-runtime.mjs');
await build({
  stdin: { contents: `export * from './src/lib/accountSync'; export * from './src/lib/storage/localDatabase'; export * from './src/lib/storage/workspaceMigration';`, resolveDir: process.cwd() },
  outfile: output, bundle: true, format: 'esm', platform: 'node', packages: 'external',
  plugins: [{ name: 'in-memory-firestore', setup(builder) {
    builder.onResolve({ filter: /^firebase\/(auth|firestore)$|firebaseNetwork$/ }, args => ({ path: args.path, namespace: 'sync-test-port' }));
    builder.onLoad({ filter: /.*/, namespace: 'sync-test-port' }, args => ({ contents: args.path === 'firebase/auth'
      ? `export const getAuth = () => ({ currentUser: state.uid ? { uid: state.uid } : null }); const state = globalThis.__accountSyncHarness;`
      : args.path === 'firebase/firestore' ? `
        const state = globalThis.__accountSyncHarness;
        export const doc = (db, path) => ({ firestore: db, path });
        export const collection = (db, ...parts) => ({ path: parts.join('/') });
        export const getDocsFromCache = async ref => { state.cacheReads++; return { docs: (state.nativeCache.get(ref.path) ?? []).map(row => ({ ref: { path: row.path }, data: () => row.data })) }; };
        export async function runTransaction(db, update) {
          state.transactionCalls++;
          const pending = [];
          const result = await update({
            get: async ref => { const value = structuredClone(state.documents.get(ref.path)); return { exists: () => value !== undefined, data: () => value }; },
            set: (ref, data) => pending.push([ref.path, structuredClone(data)]),
            delete: ref => pending.push([ref.path, undefined]),
          });
          if (state.beforeCommit) { const run = state.beforeCommit; state.beforeCommit = undefined; await run(); }
          for (const [path, data] of pending) { state.writes++; if (data === undefined) state.documents.delete(path); else state.documents.set(path, data); }
          if (state.failAfterCommit) { state.failAfterCommit = false; throw Object.assign(new Error('ack lost'), { code: 'unavailable' }); }
          return result;
        }`
      : `export const getFirestoreNetworkPaused = () => false;
         export const isTransientNetworkError = error => error?.code === 'unavailable';
         export const reportFirestoreNetworkFailure = () => {};
         export const reportFirestoreNetworkHealthy = () => {};
         export const subscribeFirestoreNetwork = callback => { callback(false); return () => {}; };`, loader: 'js' }));
  } }],
});
const sync = await import(pathToFileURL(output).href) as typeof import('../src/lib/accountSync') & typeof import('../src/lib/storage/localDatabase') & typeof import('../src/lib/storage/workspaceMigration');
const db = { app: {} } as any;
const reference = (documentPath: string) => ({ firestore: db, path: documentPath }) as any;
let health: import('../src/lib/accountSync').AccountSyncHealth;
sync.configureAccountSync({ normalize: value => value, revive: value => value, onDocumentsChanged: () => {} });
sync.subscribeAccountSyncHealth(update => { health = update; });
after(() => sync.activateAccountSync(db, null));
async function select(uid: string) {
  state.online = false; state.uid = uid;
  sync.activateAccountSync(db, uid);
  await sync.prepareAccountStorage(uid);
  await sync.refreshAccountSync();
}

test('reconnect coalesces an offline burst and acknowledges the final document atomically', async () => {
  await select('reconnect');
  const documentPath = 'users/reconnect/tasks/task';
  await sync.saveAccountWrites([{ kind: 'set', ref: reference(documentPath), data: { title: 'first', done: false } }], () => undefined);
  await sync.saveAccountWrites([{ kind: 'update', ref: reference(documentPath), fields: [[['title'], 'latest']] }], () => undefined);
  state.online = true;
  const before = state.writes;
  assert.deepEqual(await sync.flushAccountWrites(), { flushed: 2, failed: 0 });
  assert.equal(state.writes - before, 1);
  assert.deepEqual(state.documents.get(documentPath), { title: 'latest', done: false });
  assert.deepEqual((await sync.readLocalDocument(documentPath))?.data, state.documents.get(documentPath));
  assert.equal((await sync.readAccountOutbox('reconnect')).length, 0);
  assert.equal(health.bufferedWrites + health.pendingWrites, 0);
});

test('a new edit during upload is rebased over server-only fields and flushed in order', async () => {
  await select('concurrent-upload');
  const documentPath = 'users/concurrent-upload/tasks/task';
  const original = { title: 'original', done: false };
  await sync.commitLocalMutations([{ path: documentPath, apply: () => original }]);
  state.documents.set(documentPath, { ...original, remoteOnly: true });
  await sync.saveAccountWrites([{ kind: 'update', ref: reference(documentPath), fields: [[['title'], 'offline']] }], () => undefined);
  state.beforeCommit = async () => {
    assert.equal(health.pendingWrites, 1);
    assert.equal(health.bufferedWrites, 0);
    await sync.saveAccountWrites([{ kind: 'update', ref: reference(documentPath), fields: [[['done'], true]] }], () => undefined);
  };
  state.online = true;
  assert.deepEqual(await sync.flushAccountWrites(), { flushed: 2, failed: 0 });
  assert.deepEqual(state.documents.get(documentPath), { title: 'offline', done: true, remoteOnly: true });
  assert.deepEqual((await sync.readLocalDocument(documentPath))?.data, state.documents.get(documentPath));
});

test('lost acknowledgement retries without another cloud write and conflicts retain local data', async () => {
  await select('lost-ack');
  const documentPath = 'users/lost-ack/tasks/task';
  await sync.saveAccountWrites([{ kind: 'set', ref: reference(documentPath), data: { title: 'saved' } }], () => undefined);
  state.failAfterCommit = true; state.online = true;
  assert.deepEqual(await sync.flushAccountWrites(), { flushed: 0, failed: 0 });
  assert.equal((await sync.readAccountOutbox('lost-ack')).length, 1);
  const afterCommit = state.writes;
  assert.deepEqual(await sync.flushAccountWrites(), { flushed: 1, failed: 0 });
  assert.equal(state.writes, afterCommit);
  await sync.saveAccountWrites([{ kind: 'update', ref: reference(documentPath), fields: [[['title'], 'local edit']] }], () => undefined);
  state.documents.set(documentPath, { title: 'other device' });
  assert.deepEqual(await sync.flushAccountWrites(), { flushed: 0, failed: 1 });
  assert.equal((await sync.readAccountOutbox('lost-ack'))[0].state, 'conflict');
  assert.equal((await sync.readLocalDocument(documentPath))?.data.title, 'local edit');
  assert.equal(state.documents.get(documentPath)?.title, 'other device');
});

test('old queued timer leases are discarded without cloud replay', async () => {
  await select('obsolete-lease');
  const documentPath = 'users/obsolete-lease/focusActive/current';
  await sync.saveAccountWrites([{ kind: 'set', ref: reference(documentPath), data: { deviceId: 'expired', running: true } }], () => undefined);
  const before = state.transactionCalls;
  state.online = true;
  assert.deepEqual(await sync.flushAccountWrites(), { flushed: 0, failed: 0 });
  assert.equal((await sync.readAccountOutbox('obsolete-lease')).length, 0);
  assert.equal(state.transactionCalls, before);
});


test('strict transaction read guards preserve a closure if its read-only dependency changed remotely', async () => {
  await select('guarded');
  const taskPath = 'users/guarded/tasks/task';
  const dayPath = 'users/guarded/dayRecords/day';
  const task = { title: 'read dependency', status: 'pending' };
  await sync.commitLocalMutations([{ path: taskPath, apply: () => task }]);
  state.documents.set(taskPath, { ...task, status: 'finished' });
  await sync.transactAccountWrites(db, 'guarded', async read => {
    assert.equal((await read(taskPath))?.status, 'pending');
    return { value: undefined, ops: [{ kind: 'set', ref: reference(dayPath), data: { lastClosureId: 'closure' } }] };
  }, () => undefined, true);
  state.online = true;
  const before = state.writes;
  assert.deepEqual(await sync.flushAccountWrites(), { flushed: 0, failed: 1 });
  assert.equal(state.writes, before);
  assert.equal((await sync.readAccountOutbox('guarded'))[0].state, 'conflict');
  assert.equal((await sync.readLocalDocument(dayPath))?.data.lastClosureId, 'closure');
});

test('strict transaction guard retries are idempotent after an unacknowledged successful upload', async () => {
  await select('guard-ack');
  const documentPath = 'users/guard-ack/tasks/task';
  const original = { title: 'before' };
  await sync.commitLocalMutations([{ path: documentPath, apply: () => original }]);
  state.documents.set(documentPath, original);
  await sync.transactAccountWrites(db, 'guard-ack', async read => {
    await read(documentPath);
    return { value: undefined, ops: [{ kind: 'update', ref: reference(documentPath), fields: [[['title'], 'after']] }] };
  }, () => undefined, true);
  state.failAfterCommit = true; state.online = true;
  await sync.flushAccountWrites();
  const before = state.writes;
  assert.deepEqual(await sync.flushAccountWrites(), { flushed: 1, failed: 0 });
  assert.equal(state.writes, before);
});


test('upgrade migration seeds native cached security and image documents once without resurrecting deletes', async () => {
  const uid = 'native-cache-upgrade';
  const securityPath = `users/${uid}/userSettings/security`;
  const promisePath = `users/${uid}/promises/promise`;
  state.nativeCache.set(`users/${uid}/userSettings`, [{ path: securityPath, data: { pinHash: 'cached-pin' } }]);
  state.nativeCache.set(`users/${uid}/promises`, [{ path: promisePath, data: { title: 'Cached promise', image: 'data:image/png;base64,abc', createdAt: { seconds: 2, nanoseconds: 0 } } }]);
  await select(uid);
  assert.equal((await sync.readLocalDocument(securityPath))?.data.pinHash, 'cached-pin');
  assert.equal((await sync.readLocalDocument(promisePath))?.data.image, 'data:image/png;base64,abc');
  assert.deepEqual((await sync.readLocalDocument(promisePath))?.data.createdAt, { __karmyatra_timestamp_v1: { seconds: 2, nanoseconds: 0 } });
  assert.equal(await sync.isWorkspaceCacheMigrated(uid), true);
  await sync.commitLocalMutations([{ path: securityPath, apply: () => undefined }]);
  const before = state.cacheReads;
  await sync.migrateWorkspaceCache(uid, db);
  assert.equal(state.cacheReads, before);
  assert.equal(await sync.readLocalDocument(securityPath), undefined);
});
