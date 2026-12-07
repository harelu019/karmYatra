import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCOUNT_OUTBOX_STORE, ackAccountOutbox, commitAccountMutations, commitLocalMutations,
  hydrateAccountDocuments, migrateLocalWorkspaceDocuments, openLocalDatabase,
  readAccountOutbox, readAccountLocalSnapshot, readLocalCollection, readLocalDocument, transactAccountDocuments,
  updateAccountOutbox, type AccountOutboxRecord,
} from '../src/lib/storage/localDatabase';
import { workspaceDocumentsFromLegacyCache } from '../src/lib/storage/workspaceMigration';

const path = (uid: string, id = 'task') => `users/${uid}/tasks/${id}`;
const journal = (uid: string, id: string, documentPath = path(uid)): AccountOutboxRecord => ({
  id, uid, createdAt: Date.now(), ops: [{ kind: 'set', path: documentPath, data: { title: id } }],
});

test('account writes durably commit documents and replay journal in one transaction', async () => {
  const uid = 'durable-account';
  const entry = journal(uid, 'durable-edit');
  await commitAccountMutations(uid, [{ path: path(uid), apply: () => ({ title: 'Offline edit' }) }], [entry]);
  // Inspect the raw database, outside the writer/read APIs and their module state.
  const db = await openLocalDatabase();
  const stored = await new Promise<any[]>(resolve => {
    const tx = db.transaction(['documents', ACCOUNT_OUTBOX_STORE], 'readonly');
    const document = tx.objectStore('documents').get(path(uid));
    const outbox = tx.objectStore(ACCOUNT_OUTBOX_STORE).get(entry.id);
    tx.oncomplete = () => resolve([document.result, outbox.result]);
  });
  assert.equal(stored[0].data.title, 'Offline edit');
  assert.equal(stored[1].id, entry.id);
  assert.equal((await readAccountOutbox('other-account')).length, 0);
});

test('failed edits and journal failures roll back the entire account batch', async () => {
  const uid = 'atomic-account';
  await assert.rejects(commitAccountMutations(uid, [
    { path: path(uid), apply: () => ({ title: 'must roll back' }) },
    { path: path(uid, 'failure'), apply: () => { throw new Error('invalid update'); } },
  ], [journal(uid, 'invalid-edit')]), /invalid update/);
  assert.equal(await readLocalDocument(path(uid)), undefined);
  assert.equal((await readAccountOutbox(uid)).length, 0);
  await commitAccountMutations(uid, [{ path: path(uid), apply: () => ({ title: 'first' }) }], [journal(uid, 'duplicate')]);
  await assert.rejects(commitAccountMutations(uid, [{ path: path(uid), apply: () => ({ title: 'must roll back' }) }], [journal(uid, 'duplicate')]));
  assert.equal((await readLocalDocument(path(uid)))?.data.title, 'first');
});

test('serialized account transactions retain concurrent edits and baseline data', async () => {
  const uid = 'transaction-account';
  await commitLocalMutations([{ path: path(uid), apply: () => ({ n: 0 }) }]);
  await Promise.all(Array.from({ length: 8 }, (_, index) => transactAccountDocuments(uid, async read => {
    const previous = (await read(path(uid)))!.data;
    const entry = journal(uid, `counter-${index}`);
    return { value: previous.n, mutations: [{ path: path(uid), apply: base => {
      entry.ops[0].baseline = base;
      return { n: Number(base?.n) + 1 };
    } }], outboxRecords: [entry] };
  })));
  assert.equal((await readLocalDocument(path(uid)))?.data.n, 8);
  const queued = await readAccountOutbox(uid);
  assert.equal(queued.length, 8);
  assert.deepEqual(queued.map(item => (item.ops[0].baseline as any).n).sort(), [0, 1, 2, 3, 4, 5, 6, 7]);
});

test('hydration preserves pending edits and tombstones, deletes only complete-scope missing records', async () => {
  const uid = 'hydration-account';
  await commitLocalMutations(['edited', 'deleted', 'obsolete', 'other'].map(id => ({ path: path(uid, id), apply: () => ({ title: id }) })));
  await commitLocalMutations([{ path: `${path(uid, 'obsolete')}/children/keep`, apply: () => ({ keep: true }) }]);
  await commitAccountMutations(uid, [
    { path: path(uid, 'edited'), apply: () => ({ title: 'local title' }) },
    { path: path(uid, 'deleted'), apply: () => undefined },
  ], [{ ...journal(uid, 'hydration-journal'), ops: [{ path: path(uid, 'edited') }, { path: path(uid, 'deleted') }] }]);
  await hydrateAccountDocuments(uid, [
    { path: path(uid, 'edited'), data: { title: 'stale cloud' } },
    { path: path(uid, 'deleted'), data: { title: 'stale deleted' } },
    { path: path(uid, 'new'), data: { title: 'new cloud' } },
  ]); // A limited query is an upsert, never a collection clear.
  assert.ok(await readLocalDocument(path(uid, 'other')));
  await hydrateAccountDocuments(uid, [{ path: path(uid, 'new'), data: { title: 'newer cloud' } }], { collectionPath: `users/${uid}/tasks` });
  assert.equal((await readLocalDocument(path(uid, 'edited')))?.data.title, 'local title');
  assert.equal(await readLocalDocument(path(uid, 'deleted')), undefined);
  assert.equal(await readLocalDocument(path(uid, 'obsolete')), undefined);
  assert.ok(await readLocalDocument(`${path(uid, 'obsolete')}/children/keep`));
  assert.equal((await readLocalDocument(path(uid, 'new')))?.data.title, 'newer cloud');
});

test('account APIs reject foreign writes, hydration and acknowledgement', async () => {
  const uid = 'isolated-account';
  const foreign = 'foreign-account';
  await assert.rejects(commitAccountMutations(uid, [{ path: path(foreign), apply: () => ({ secret: true }) }], [journal(uid, 'foreign-write')]), /another workspace/);
  await assert.rejects(commitAccountMutations(uid, [], [journal(foreign, 'foreign-journal')]), /Invalid account/);
  await assert.rejects(hydrateAccountDocuments(uid, [{ path: path(foreign), data: { secret: true } }]), /another workspace/);
  await assert.rejects(transactAccountDocuments(uid, async read => {
    await read(path(foreign));
    return { value: 0, mutations: [], outboxRecords: [] };
  }), /another workspace/);
  await commitAccountMutations(foreign, [{ path: path(foreign), apply: () => ({ secret: true }) }], [journal(foreign, 'protected-id')]);
  await ackAccountOutbox(uid, ['protected-id']);
  assert.equal((await readAccountOutbox(foreign)).length, 1);
  await assert.rejects(updateAccountOutbox({ ...journal(uid, 'protected-id'), state: 'failed' }), /another workspace/);
  assert.equal((await readAccountOutbox(foreign))[0].state, undefined);
});

test('no-op account edits do not journal or restart sync', async () => {
  const uid = 'noop-account';
  await commitLocalMutations([{ path: path(uid), apply: () => ({ nested: { a: 1, b: [2, 3] }, title: 'same' }) }]);
  await commitAccountMutations(uid, [{ path: path(uid), apply: () => ({ title: 'same', nested: { b: [2, 3], a: 1 } }) }], [journal(uid, 'noop-edit')]);
  assert.equal((await readAccountOutbox(uid)).length, 0);
});

test('migration accepts account envelopes, preserves newer docs and never resurrects migrated deletions', async () => {
  const uid = 'migration-account';
  const envelope = (data: unknown, account = uid) => JSON.stringify({ uid: account, data, savedAt: 1 });
  const converted = workspaceDocumentsFromLegacyCache(uid, {
    goals: envelope([{ id: 'goal', title: 'legacy' }, { id: 'unsafe/path' }]),
    promises: envelope([{ id: 'secret' }], 'another-account'),
    reflections: envelope([{ date: '2026-11-24', createdAt: { seconds: 10, nanoseconds: 0 } }]),
    focusSettings: envelope({ focusMinutes: 30 }),
    'habits:2026-11-24:daily': envelope({ allDayHabits: [{ id: 'habit' }], segments: [{ id: 'segment' }] }),
    'habits:2026-11-24': envelope([{ id: 'older-segment' }]),
    weeklyReviews: envelope([{ weekId: '2026-W48', responses: {} }]),
    'journal-draft': envelope({ text: 'local draft' }),
  });
  assert.equal(converted.length, 5);
  assert.equal(converted.find(item => item.path.endsWith('dailyHabits/2026-11-24'))?.data.segments instanceof Array, true);
  assert.deepEqual(converted.find(item => item.path.endsWith('dailyHabits/2026-11-24'))?.data.segments, [{ id: 'segment' }]);
  assert.deepEqual(converted.find(item => item.path.includes('/reflections/'))?.data.createdAt, { __karmyatra_timestamp_v1: { seconds: 10, nanoseconds: 0 } });
  const goal = `users/${uid}/goals/goal`;
  await commitLocalMutations([{ path: goal, apply: () => ({ title: 'newer' }) }]);
  assert.equal(await migrateLocalWorkspaceDocuments(uid, converted), 4);
  assert.equal((await readLocalDocument(goal))?.data.title, 'newer');
  await commitLocalMutations([{ path: goal, apply: () => undefined }]);
  assert.equal(await migrateLocalWorkspaceDocuments(uid, converted), 0);
  assert.equal(await readLocalDocument(goal), undefined);
  assert.equal((await readLocalCollection(`users/${uid}/promises`)).length, 0);
});

test('migration protects queued deletes and retries a failed transaction', async () => {
  const uid = 'migration-pending';
  await commitLocalMutations([{ path: path(uid), apply: () => ({ title: 'before deletion' }) }]);
  await commitAccountMutations(uid, [{ path: path(uid), apply: () => undefined }], [journal(uid, 'migration-delete')]);
  await migrateLocalWorkspaceDocuments(uid, [{ path: path(uid), data: { title: 'old cache' } }]);
  assert.equal(await readLocalDocument(path(uid)), undefined);
  const retryUid = 'migration-retry';
  await assert.rejects(migrateLocalWorkspaceDocuments(retryUid, [{ path: path(retryUid), data: { invalid: () => {} } }]));
  assert.equal(await migrateLocalWorkspaceDocuments(retryUid, [{ path: path(retryUid), data: { title: 'retry saved' } }]), 1);
});

test('same-millisecond edits retain transaction order across reload and migration', async () => {
  const uid = 'journal-order';
  await commitAccountMutations(uid, [{ path: path(uid), apply: () => ({ n: 1 }) }], [{ ...journal(uid, 'z-first'), createdAt: 1 }]);
  await migrateLocalWorkspaceDocuments(uid, []);
  await commitAccountMutations(uid, [{ path: path(uid), apply: () => ({ n: 2 }) }], [{ ...journal(uid, 'a-second'), createdAt: 1 }]);
  const queue = await readAccountOutbox(uid);
  assert.deepEqual(queue.map(item => item.id), ['z-first', 'a-second']);
  assert.deepEqual(queue.map(item => item.sequence), [1, 2]);
});


test('local account snapshots expose queued tombstones without resurrecting documents', async () => {
  const uid = 'snapshot-metadata';
  const documentPath = path(uid);
  await commitAccountMutations(uid, [{ path: documentPath, apply: () => ({ title: 'created' }) }], [journal(uid, 'metadata-create')]);
  const collection = await readAccountLocalSnapshot(uid, `users/${uid}/tasks`, false);
  assert.equal(collection.documents.length, 1);
  assert.equal(collection.pendingPaths.has(documentPath), true);
  await commitAccountMutations(uid, [{ path: documentPath, apply: () => undefined }], [journal(uid, 'metadata-delete')]);
  const deleted = await readAccountLocalSnapshot(uid, documentPath, true);
  assert.equal(deleted.documents.length, 0);
  assert.equal(deleted.pendingPaths.has(documentPath), true);
});
