import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Verify path-scoped non-blocking quarantine: a conflicted edit on doc A must never
// block an unrelated valid edit on doc B queued behind it in the outbox.
const state = {
  uid: 'quarantine',
  online: false,
  documents: new Map<string, Record<string, unknown>>(),
  writes: 0,
};
Object.assign(globalThis, { __quarantineHarness: state });
Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: { get onLine() { return state.online; } }, configurable: true });

const directory = path.resolve('node_modules/.cache/karmyatra-tests');
await mkdir(directory, { recursive: true });
const output = path.join(directory, 'account-sync-quarantine.mjs');
await build({
  stdin: { contents: `export * from './src/lib/accountSync'; export * from './src/lib/storage/localDatabase';`, resolveDir: process.cwd() },
  outfile: output,
  bundle: true,
  format: 'esm',
  platform: 'node',
  packages: 'external',
  plugins: [{
    name: 'quarantine-firestore',
    setup(builder) {
      builder.onResolve({ filter: /^firebase\/(auth|firestore)$|firebaseNetwork$/ }, (args) => ({ path: args.path, namespace: 'q-port' }));
      builder.onLoad({ filter: /.*/, namespace: 'q-port' }, (args) => ({
        contents: args.path === 'firebase/auth'
          ? `export const getAuth = () => ({ currentUser: state.uid ? { uid: state.uid } : null }); const state = globalThis.__quarantineHarness;`
          : args.path === 'firebase/firestore'
            ? `
              const state = globalThis.__quarantineHarness;
              export const doc = (db, p) => ({ firestore: db, path: p });
              export const collection = (db, ...parts) => ({ path: parts.join('/') });
              export const getDocsFromCache = async () => ({ docs: [] });
              export async function runTransaction(db, update) {
                const pending = [];
                const result = await update({
                  get: async (ref) => { const v = structuredClone(state.documents.get(ref.path)); return { exists: () => v !== undefined, data: () => v }; },
                  set: (ref, data) => pending.push([ref.path, structuredClone(data)]),
                  delete: (ref) => pending.push([ref.path, undefined]),
                });
                for (const [docPath, data] of pending) {
                  state.writes++;
                  if (data === undefined) state.documents.delete(docPath);
                  else state.documents.set(docPath, data);
                }
                return result;
              }`
            : `export const getFirestoreNetworkPaused = () => false;
               export const isTransientNetworkError = () => false;
               export const reportFirestoreNetworkFailure = () => {};
               export const reportFirestoreNetworkHealthy = () => {};
               export const subscribeFirestoreNetwork = (cb) => { cb(false); return () => {}; };`,
        loader: 'js',
      }));
    },
  }],
});

const sync = await import(pathToFileURL(output).href) as typeof import('../src/lib/accountSync') & typeof import('../src/lib/storage/localDatabase');
const db = { app: {} } as any;
const ref = (docPath: string) => ({ firestore: db, path: docPath }) as any;
sync.configureAccountSync({ normalize: (v) => v, revive: (v) => v, onDocumentsChanged: () => {} });
after(() => sync.activateAccountSync(db, null));

test('conflicted docA stays quarantined while unrelated docB flushes cleanly', async () => {
  const uid = 'quarantine';
  state.uid = uid;
  state.online = false;
  sync.activateAccountSync(db, uid);
  await sync.prepareAccountStorage(uid);
  await sync.refreshAccountSync();

  const docA = `users/${uid}/segmentTasks/conflict-a`;
  const docB = `users/${uid}/segmentTasks/valid-b`;
  // Remote already diverged from the baseline docA will guard against.
  state.documents.set(docA, { title: 'Remote winner', status: 'finished' });
  await sync.commitLocalMutations([{ path: docA, apply: () => ({ title: 'Old base', status: 'pending' }) }]);

  await sync.saveAccountWrites([{ kind: 'set', ref: ref(docA), data: { title: 'Stale local edit', status: 'pending' } }], () => undefined);
  await sync.saveAccountWrites([{ kind: 'set', ref: ref(docB), data: { title: 'Unrelated valid edit', status: 'pending' } }], () => undefined);

  state.online = true;
  const result = await sync.flushAccountWrites();

  assert.equal(result.flushed, 1, 'valid docB must flush despite docA conflict');
  assert.equal(result.failed, 1, 'conflicted docA must be counted once');
  assert.deepEqual(state.documents.get(docA), { title: 'Remote winner', status: 'finished' });
  assert.deepEqual(state.documents.get(docB), { title: 'Unrelated valid edit', status: 'pending' });

  const remaining = await sync.readAccountOutbox(uid);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].state, 'conflict');
  assert.equal(remaining[0].ops[0].path, docA);
});

test('non-conflict batch failure isolates only the failing record instead of blaming group[0]', async () => {
  const uid = 'isolate-batch';
  state.uid = uid;
  state.online = false;
  sync.activateAccountSync(db, uid);
  await sync.prepareAccountStorage(uid);
  await sync.refreshAccountSync();

  const paths = [1, 2, 3, 4].map((n) => `users/${uid}/segmentTasks/batch-${n}`);
  const failPath = paths[2]; // Record #3 triggers permanent non-conflict error.

  for (const [i, docPath] of paths.entries()) {
    await sync.saveAccountWrites([{ kind: 'set', ref: ref(docPath), data: { title: `Edit ${i + 1}`, status: 'pending' } }], () => undefined);
  }

  // Patch runTransaction briefly via global hook so any batch containing failPath throws invalid-argument.
  const originalDocsSet = state.documents.set.bind(state.documents);
  state.documents.set = (key: string, val: Record<string, unknown>) => {
    if (key === failPath) {
      throw Object.assign(new Error('Invalid document payload'), { code: 'invalid-argument' });
    }
    return originalDocsSet(key, val);
  };
  try {
    state.online = true;
    const result = await sync.flushAccountWrites();
    assert.equal(result.flushed, 3, 'healthy records #1, #2, and #4 must all sync');
    assert.equal(result.failed, 1, 'only record #3 must be quarantined');
    assert.deepEqual(state.documents.get(paths[0]), { title: 'Edit 1', status: 'pending' });
    assert.deepEqual(state.documents.get(paths[1]), { title: 'Edit 2', status: 'pending' });
    assert.equal(state.documents.has(failPath), false);
    assert.deepEqual(state.documents.get(paths[3]), { title: 'Edit 4', status: 'pending' });

    const remaining = await sync.readAccountOutbox(uid);
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].state, 'failed');
    assert.equal(remaining[0].ops[0].path, failPath);
  } finally {
    state.documents.set = originalDocsSet;
  }
});
