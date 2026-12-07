import assert from 'node:assert/strict';
import test from 'node:test';
import { applyJournalOp, coalesceJournalOps, planAccountAcknowledgement, reconcileJournalOp, sameDocumentValue, serializeJournalOp, type JournalOp } from '../src/lib/accountJournal';
import type { BufferedCloudOp } from '../src/lib/cloudWriteBuffer';

test('same-field conflicts preserve the local edit while unrelated remote fields merge', () => {
  const op: JournalOp = { kind: 'update', path: 'users/a/tasks/t', baseline: { title: 'Original', completed: false }, fields: [[['title'], 'Offline edit']] };
  assert.deepEqual(reconcileJournalOp({ title: 'Original', completed: true }, op), { title: 'Offline edit', completed: true });
  assert.throws(() => reconcileJournalOp({ title: 'Other device', completed: false }, op), /another device/);
  assert.deepEqual(applyJournalOp(op.baseline, op), { title: 'Offline edit', completed: false });
});

test('merge writes compare edited leaf fields and preserve unrelated nested changes', () => {
  const op: JournalOp = { kind: 'set', path: 'users/a/settings/main', merge: true, baseline: { nested: { first: 1, second: 2 } }, data: { nested: { first: 3 } } };
  assert.deepEqual(reconcileJournalOp({ nested: { first: 1, second: 4 } }, op), { nested: { first: 3, second: 4 } });
  assert.throws(() => reconcileJournalOp({ nested: { first: 5, second: 4 } }, op), /another device/);
});

test('create, delete and retry after server acknowledgement use safe preconditions', () => {
  const create: JournalOp = { kind: 'set', path: 'users/a/tasks/t', data: { title: 'Created' } };
  assert.deepEqual(reconcileJournalOp(undefined, create), { title: 'Created' });
  assert.deepEqual(reconcileJournalOp({ title: 'Created' }, create), { title: 'Created' });
  assert.throws(() => reconcileJournalOp({ title: 'Existing remote' }, create), /another device/);
  const remove: JournalOp = { kind: 'delete', path: create.path, baseline: { title: 'Created' } };
  assert.equal(reconcileJournalOp(undefined, remove), undefined);
  assert.throws(() => reconcileJournalOp({ title: 'Newer remote' }, remove), /another device/);
});

test('full backup style set replaces a document without retaining stale fields', () => {
  const op: JournalOp = {
    kind: 'set', path: 'users/a/focusSessions/session-a',
    baseline: { startedAt: 'old', staleField: true },
    data: { startedAt: 'restored', durationSeconds: 1500 },
  };
  assert.deepEqual(applyJournalOp(op.baseline, op), { startedAt: 'restored', durationSeconds: 1500 });
  assert.deepEqual(reconcileJournalOp(op.baseline, op), { startedAt: 'restored', durationSeconds: 1500 });
});

test('journal serializes public transform semantics and replays arrays in order', () => {
  const union = {}; const remove = {}; const stamp = {};
  const decode = (value: unknown) => value === union ? { kind: 'union' as const, values: ['two'] } : value === remove ? { kind: 'remove' as const, values: ['one'] } : value === stamp ? { kind: 'timestamp' as const, value: { __karmyatra_timestamp_v1: 123 } } : undefined;
  const op = serializeJournalOp({ kind: 'update', ref: { path: 'users/a/tasks/t' }, fields: [[['tags'], union], [['updatedAt'], stamp]] } as BufferedCloudOp, decode);
  op.baseline = { tags: ['one'] };
  const roundTrip = JSON.parse(JSON.stringify(op));
  assert.deepEqual(applyJournalOp(roundTrip.baseline, roundTrip), { tags: ['one', 'two'], updatedAt: { __karmyatra_timestamp_v1: 123 } });
  const next = serializeJournalOp({ kind: 'update', ref: { path: op.path }, fields: [[['tags'], remove]] } as BufferedCloudOp, decode);
  next.baseline = applyJournalOp(roundTrip.baseline, roundTrip);
  assert.deepEqual(applyJournalOp(next.baseline, next), { tags: ['two'], updatedAt: { __karmyatra_timestamp_v1: 123 } });
});

test('deep equality ignores object ordering and distinguishes absent values from actual changes', () => {
  assert.equal(sameDocumentValue({ one: 1, two: { a: 2, b: 3 } }, { two: { b: 3, a: 2 }, one: 1 }), true);
  assert.equal(sameDocumentValue([1, 2], [2, 1]), false);
  assert.equal(sameDocumentValue(undefined, {}), false);
});


test('coalescing creates a missing document when the first local write was merge-set', () => {
  const path = 'users/a/settings/new';
  const ops: JournalOp[] = [{ path, kind: 'set', merge: true, data: { nested: { value: 1 } } }];
  const combined = coalesceJournalOps(ops);
  assert.deepEqual(reconcileJournalOp(undefined, combined[0]), { nested: { value: 1 } });
});

test('coalescing repeated field edits preserves remote-only fields and skips undone edits', () => {
  const path = 'users/a/tasks/coalesced';
  const one: JournalOp = { path, kind: 'update', baseline: { title: 'original', count: 1 }, fields: [[['title'], 'edited']] };
  const two: JournalOp = { path, kind: 'update', baseline: applyJournalOp(one.baseline, one), fields: [[['title'], 'original']] };
  assert.deepEqual(coalesceJournalOps([one, two]), []);
});

test('acknowledgement rebases edits saved during upload and preserves server-only fields', () => {
  const path = 'users/a/tasks/ack';
  const first: JournalOp = { path, kind: 'update', baseline: { title: 'before', count: 0 }, fields: [[['title'], 'offline']] };
  const later: JournalOp = { path, kind: 'update', baseline: applyJournalOp(first.baseline, first), fields: [[['count'], 1]] };
  const records = [first, later].map((op, i) => ({ uid: 'a', id: String(i), createdAt: i, ops: [op] }));
  const committed = new Map([[path, { title: 'offline', count: 0, remoteOnly: true }]]);
  const planned = planAccountAcknowledgement(records, ['0'], committed);
  assert.deepEqual(planned.records.map(record => record.id), ['1']);
  assert.deepEqual(planned.records[0].ops[0].baseline, committed.get(path));
  assert.deepEqual(planned.documents.get(path), { title: 'offline', count: 1, remoteOnly: true });
  assert.deepEqual(reconcileJournalOp(committed.get(path), coalesceJournalOps(planned.records[0].ops as JournalOp[])[0]), planned.documents.get(path));
  // A delayed duplicate acknowledgement must never restore its older snapshot.
  assert.equal(planAccountAcknowledgement(planned.records, ['0'], committed).documents.size, 0);
});


test('merge-set empty maps clear the edited map and compare that whole map for conflicts', () => {
  const op: JournalOp = { path: 'users/a/settings/clear', kind: 'set', merge: true, baseline: { nested: { old: 1 }, keep: 2 }, data: { nested: {} } };
  assert.deepEqual(applyJournalOp(op.baseline, op), { nested: {}, keep: 2 });
  assert.deepEqual(reconcileJournalOp({ nested: { old: 1 }, keep: 3 }, op), { nested: {}, keep: 3 });
  assert.throws(() => reconcileJournalOp({ nested: { newer: 2 }, keep: 3 }, op), /another device/);
});


test('coalescing a merge ignores unchanged fields so unrelated cloud edits survive', () => {
  const path = 'users/a/settings/unchanged';
  const op: JournalOp = { path, kind: 'set', merge: true, baseline: { nested: { changed: 1, unchanged: 2 } }, data: { nested: { changed: 3, unchanged: 2 } } };
  const [combined] = coalesceJournalOps([op]);
  assert.deepEqual(combined.fields, [[['nested', 'changed'], 3]]);
  assert.deepEqual(reconcileJournalOp({ nested: { changed: 1, unchanged: 99 } }, combined), { nested: { changed: 3, unchanged: 99 } });
});
