import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planAccountSyncResolution } from '../src/lib/accountSyncRecovery';
import { applyJournalOp, type JournalOp } from '../src/lib/accountJournal';
import { commitAccountMutations, readAccountOutbox, readLocalDocument, rewriteAccountOutbox, type AccountOutboxRecord } from '../src/lib/storage/localDatabase';
import { mergeLocalValues } from '../src/lib/storage/localValues';

const path = 'users/recovery/tasks/a';
const changed: JournalOp = { path, kind: 'update', fields: [[['title'], 'Offline title']], baseline: { title: 'Original title', status: 'pending' } };
const later: JournalOp = { path, kind: 'update', fields: [[['status'], 'done']], baseline: { title: 'Offline title', status: 'pending' } };
const issue = (id: string, ops: JournalOp[], state?: 'conflict'): AccountOutboxRecord => ({ id, uid: 'recovery', createdAt: 1, ops, state });
const records = () => [issue('conflict', [changed], 'conflict'), issue('later', [later])];
const cloud = () => new Map([[path, { title: 'Another device title', status: 'pending', remoteOnly: true }]]);

test('keep-local resolution preserves server-only fields and later local edits', () => {
  const result = planAccountSyncResolution(records(), 'conflict', 'keep-local', cloud());
  assert.deepEqual(result.documents.get(path), { title: 'Offline title', status: 'done', remoteOnly: true });
  assert.equal(result.records[0].state, 'pending');
  assert.deepEqual(result.records[0].ops[0].baseline, cloud().get(path));
  assert.deepEqual(result.records[1].ops[0].baseline, { title: 'Offline title', status: 'pending', remoteOnly: true });
});

test('use-server resolution drops only selected record while retaining later edits', () => {
  const result = planAccountSyncResolution(records(), 'conflict', 'use-server', cloud());
  assert.deepEqual(result.records.map(item => item.id), ['later']);
  assert.deepEqual(result.documents.get(path), { title: 'Another device title', status: 'done', remoteOnly: true });
  assert.deepEqual(result.records[0].ops[0].baseline, cloud().get(path));
});

test('recovery refuses to discard a dependency of a newer update to a deleted server document', () => {
  const original = records();
  assert.throws(() => planAccountSyncResolution(original, 'conflict', 'use-server', new Map([[path, undefined]])), /newer local edit depends/);
  assert.deepEqual(original, records());
});

test('recovery persists its document and queue changes atomically, including later edits', async () => {
  for (const record of records()) await commitAccountMutations('recovery', record.ops.map(raw => {
    const op = raw as JournalOp;
    return { path: op.path, apply: () => applyJournalOp(op.baseline, op) };
  }), [record]);
  await rewriteAccountOutbox('recovery', current => {
    const result = planAccountSyncResolution(current, 'conflict', 'use-server', cloud());
    return { records: result.records, mutations: [...result.documents].map(([path, data]) => ({ path, apply: () => data })) };
  });
  assert.deepEqual((await readAccountOutbox('recovery')).map(item => item.id), ['later']);
  assert.deepEqual((await readLocalDocument(path))?.data, { title: 'Another device title', status: 'done', remoteOnly: true });
  await assert.rejects(rewriteAccountOutbox('recovery', current => ({
    records: [], mutations: [{ path, apply: () => { throw new Error('must roll back'); } }],
  })), /must roll back/);
  assert.deepEqual((await readAccountOutbox('recovery')).map(item => item.id), ['later']);
  assert.equal((await readLocalDocument(path))?.data.status, 'done');
});

test('arrays normalize nested timestamps and array union uses document-value equality', () => {
  const marker = { customTimestamp: 1000 };
  const decode = (value: unknown): any => value === marker ? { kind: 'timestamp', value: { __karmyatra_timestamp_v1: 1000 } }
    : value === union ? { kind: 'union', values: [{ b: 2, a: 1 }, marker] } : undefined;
  const union = {};
  const result = mergeLocalValues({ list: [{ a: 1, b: 2 }] }, { nested: [marker, { time: marker }], list: union }, decode, true);
  assert.deepEqual(result.nested, [{ __karmyatra_timestamp_v1: 1000 }, { time: { __karmyatra_timestamp_v1: 1000 } }]);
  assert.deepEqual(result.list, [{ a: 1, b: 2 }, { __karmyatra_timestamp_v1: 1000 }]);
});


test('keep-local explicitly restores the chosen edit when another device deleted its document', () => {
  const result = planAccountSyncResolution(records(), 'conflict', 'keep-local', new Map([[path, undefined]]));
  assert.equal(result.records[0].ops[0].kind, 'set');
  assert.deepEqual(result.documents.get(path), { title: 'Offline title', status: 'done' });
});


test('reviewing a read-only guard rebases the reviewed action and preserves its dependency', () => {
  const dependency = 'users/recovery/tasks/dependency';
  const original = [{ ...issue('guarded', [changed], 'conflict'), guards: [{ path: dependency, data: { version: 1 } }] }];
  const server = new Map<string, Record<string, unknown> | undefined>([[path, cloud().get(path)], [dependency, { version: 2 }]]);
  const result = planAccountSyncResolution(original, 'guarded', 'keep-local', server);
  assert.deepEqual(result.records[0].guards, [{ path: dependency, data: { version: 2 } }]);
  assert.deepEqual(result.documents.get(dependency), { version: 2 });
});
