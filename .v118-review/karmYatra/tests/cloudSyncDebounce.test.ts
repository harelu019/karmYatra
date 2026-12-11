import assert from 'node:assert/strict';
import test from 'node:test';
import type * as cloud from 'firebase/firestore';
import { CLOUD_SYNC_DEBOUNCE_MS, createCloudWriteBuffer, type BufferedCloudOp, type BufferedSyncHealth } from '../src/lib/cloudWriteBuffer';

function mockDocRef(path: string): cloud.DocumentReference {
  const parts = path.split('/');
  return {
    type: 'document',
    id: parts[parts.length - 1] ?? path,
    path,
  } as unknown as cloud.DocumentReference;
}

test('debounces writes for 10s and resets the quiet window on each subsequent change', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const commits: BufferedCloudOp[][] = [];
  const healthUpdates: BufferedSyncHealth[] = [];

  const buffer = createCloudWriteBuffer({
    decodeTransform: () => undefined,
    commitOps: async (ops) => {
      commits.push(ops);
    },
    onHealthChange: (health) => {
      healthUpdates.push(health);
    },
  });

  const taskRef = mockDocRef('users/u1/tasks/t1');
  buffer.enqueue([{ kind: 'set', ref: taskRef, data: { title: 'Step 1', completed: false } }]);

  assert.equal(CLOUD_SYNC_DEBOUNCE_MS, 10_000);
  assert.equal(commits.length, 0);
  assert.equal(buffer.getHealth().bufferedWrites, 1);
  assert.equal(buffer.getHealth().nextSyncAt, 1_000_000 + 10_000);

  // Advance 6s (before 10s expires) and issue another change -> resets 10s countdown.
  t.mock.timers.tick(6_000);
  assert.equal(commits.length, 0);

  buffer.enqueue([{ kind: 'update', ref: taskRef, fields: [[['title'], 'Step 2']] }]);
  assert.equal(buffer.getHealth().nextSyncAt, 1_006_000 + 10_000);

  // At 12s (6s after second write), still buffered.
  t.mock.timers.tick(6_000);
  assert.equal(commits.length, 0);

  // At 16s (10s quiet after second write), flushes automatically.
  t.mock.timers.tick(4_000);
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(commits.length, 1);
  assert.equal(buffer.getHealth().bufferedWrites, 0);
  assert.equal(buffer.getHealth().nextSyncAt, null);
  assert.ok(healthUpdates.length >= 3);
});

test('coalesces rapid edits, deletes, and merges on the same document path', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 50_000 });
  const commits: BufferedCloudOp[][] = [];
  const buffer = createCloudWriteBuffer({
    decodeTransform: () => undefined,
    commitOps: async (ops) => {
      commits.push(ops);
    },
  });

  const taskA = mockDocRef('users/u1/tasks/a');
  const taskB = mockDocRef('users/u1/tasks/b');
  const focusActive = mockDocRef('users/u1/focusActive/current');

  // Task A: two plain updates merge fields cleanly (latest value wins)
  buffer.enqueue([{ kind: 'update', ref: taskA, fields: [[['title'], 'Draft 1'], [['priority'], 'low']] }]);
  buffer.enqueue([{ kind: 'update', ref: taskA, fields: [[['title'], 'Final title'], [['completed'], true]] }]);

  // Task B: created then deleted -> only delete remains
  buffer.enqueue([{ kind: 'set', ref: taskB, data: { title: 'Temp task' } }]);
  buffer.enqueue([{ kind: 'delete', ref: taskB }]);

  // Active timer: rapid lease status flips -> only latest full set remains
  buffer.enqueue([{ kind: 'set', ref: focusActive, data: { status: 'running', phase: 'focus' } }]);
  buffer.enqueue([{ kind: 'set', ref: focusActive, data: { status: 'paused', phase: 'focus' } }]);

  assert.equal(buffer.getHealth().bufferedWrites, 3);

  const result = await buffer.flush();
  assert.equal(result.flushed, 3);
  assert.equal(result.failed, 0);
  assert.equal(commits.length, 1);

  const [opA, opB, opFocus] = commits[0];
  assert.equal(opA.kind, 'update');
  if (opA.kind === 'update') {
    assert.deepEqual(
      Object.fromEntries(opA.fields.map(([segs, val]) => [segs.join('.'), val])),
      { title: 'Final title', priority: 'low', completed: true },
    );
  }
  assert.equal(opB.kind, 'delete');
  assert.equal(opFocus.kind, 'set');
  if (opFocus.kind === 'set') {
    assert.deepEqual(opFocus.data, { status: 'paused', phase: 'focus' });
  }
});

test('exposes immediate optimistic overlays before commit and preserves concurrent edits during flush', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100_000 });

  let resolveCommit!: () => void;
  let commitCount = 0;
  const committedBatches: BufferedCloudOp[][] = [];

  const buffer = createCloudWriteBuffer({
    decodeTransform: () => undefined,
    commitOps: (ops) => {
      commitCount += 1;
      committedBatches.push(ops);
      if (commitCount === 1) {
        return new Promise<void>((resolve) => {
          resolveCommit = resolve;
        });
      }
      return Promise.resolve();
    },
  });

  const task1 = mockDocRef('users/u1/tasks/t1');
  const task2 = mockDocRef('users/u1/tasks/t2');
  buffer.seedKnownDoc(task1.path, { title: 'Existing', completed: false });

  buffer.enqueue([{ kind: 'update', ref: task1, fields: [[['completed'], true]] }]);
  buffer.enqueue([{ kind: 'set', ref: task2, data: { title: 'New task', completed: false } }]);

  // Optimistic overlay reflects updates immediately prior to network sync
  assert.deepEqual(buffer.getOverlay(task1.path), {
    exists: true,
    data: { title: 'Existing', completed: true },
  });
  const colEntries = buffer.entriesForCollection('users/u1/tasks');
  assert.equal(colEntries.length, 2);

  // Start manual flush (blocks on resolveCommit)
  const firstFlush = buffer.flush();

  // Another edit arrives mid-flush on task1
  buffer.enqueue([{ kind: 'update', ref: task1, fields: [[['title'], 'Renamed mid-flush']] }]);
  assert.deepEqual(buffer.getOverlay(task1.path), {
    exists: true,
    data: { title: 'Renamed mid-flush', completed: true },
  });

  // Resolve the first network commit
  resolveCommit();
  const firstResult = await firstFlush;
  assert.equal(firstResult.flushed, 2);

  // Task 2 overlay cleared after commit, while task 1 retains the mid-flush edit
  assert.equal(buffer.getOverlay(task2.path), undefined);
  assert.equal(buffer.getHealth().bufferedWrites, 1);

  const secondResult = await buffer.flush();
  assert.equal(secondResult.flushed, 1);
  assert.equal(buffer.getOverlay(task1.path), undefined);
  assert.equal(buffer.getHealth().bufferedWrites, 0);
  assert.equal(committedBatches.length, 2);
});
