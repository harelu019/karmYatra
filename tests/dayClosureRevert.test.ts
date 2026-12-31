import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildClosureRevertChunks,
  buildTaskRevertSnapshot,
  chunkBatchItems,
  CLOSURE_REVERT_CHUNK_SIZE,
  revertChunkId,
} from '../src/lib/dayClosureRevert';
import type { ClosureWrite } from '../src/lib/dayClosureIntent';

test('buildTaskRevertSnapshot preserves prior field values and records introduced keys for deletion', () => {
  const write: ClosureWrite = {
    collection: 'segmentTasks',
    id: 'task_1',
    before: {
      dateId: '2026-12-30',
      isInbox: false,
      segmentId: 'morning',
      segmentName: 'Morning',
      scheduledTime: '09:00',
      status: 'pending',
      rescheduleCount: 0,
      updatedAt: '2026-12-30T08:00:00.000Z',
    },
    patch: {
      dateId: '2026-12-31',
      scheduledTime: null,
      originalDateId: '2026-12-30',
      rescheduleCount: 1,
      moveHistory: [{ from: '2026-12-30', to: '2026-12-31', at: '2026-12-30T23:00:00.000Z', reason: 'day_closure' }],
      lastTaskMutationId: 'closure_abc',
      updatedAt: '2026-12-30T23:00:00.000Z',
    },
  };

  const snapshot = buildTaskRevertSnapshot(write);
  assert.ok(snapshot);
  assert.equal(snapshot.taskId, 'task_1');
  assert.equal(snapshot.fields.dateId, '2026-12-30');
  assert.equal(snapshot.fields.segmentId, 'morning');
  assert.equal(snapshot.fields.scheduledTime, '09:00');
  assert.equal(snapshot.fields.rescheduleCount, 0);
  assert.deepEqual(snapshot.deletedKeys, ['lastTaskMutationId', 'moveHistory', 'originalDateId']);
});

test('buildClosureRevertChunks records created tasks, tomorrowTopPrioritiesBefore, and chunks beyond 400 writes', () => {
  const writes: ClosureWrite[] = [];
  for (let i = 0; i < 420; i += 1) {
    writes.push({
      collection: 'segmentTasks',
      id: `task_${i}`,
      before: { dateId: '2026-12-30', status: 'pending' },
      patch: { dateId: '2026-12-31', updatedAt: '2026-12-30T23:00:00.000Z' },
    });
  }
  for (let i = 0; i < 5; i += 1) {
    writes.push({
      collection: 'segmentTasks',
      id: `rec_series_${i}_2026-12-30`,
      before: null,
      create: { title: `Recurring ${i}`, dateId: '2026-12-30', status: 'pending' },
      patch: { dateId: '2026-12-31' },
    });
  }
  // Guard writes and non-task writes should be excluded from task revert entries.
  writes.push({
    collection: 'segmentTasks',
    id: 'series_guard',
    before: { title: 'Root' },
    patch: {},
    guard: true,
  });
  writes.push({
    collection: 'dayRecords',
    id: '2026-12-30',
    before: { status: 'open' },
    patch: { status: 'closed' },
  });

  const chunks = buildClosureRevertChunks({
    closureId: 'closure_123',
    writes,
    tomorrowDateId: '2026-12-31',
    tomorrowTopPrioritiesBefore: ['task_1', 'task_2'],
  });

  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].totalChunks, 2);
  assert.equal(chunks[0].chunkIndex, 0);
  assert.equal(chunks[1].chunkIndex, 1);
  assert.equal(chunks[0].tomorrowDateId, '2026-12-31');
  assert.deepEqual(chunks[0].tomorrowTopPrioritiesBefore, ['task_1', 'task_2']);
  assert.equal(chunks[1].tomorrowDateId, undefined);
  assert.equal(chunks[0].taskUpdates.length + chunks[1].taskUpdates.length, 420);
  assert.equal(chunks[0].createdTaskIds.length + chunks[1].createdTaskIds.length, 5);
  assert.equal(revertChunkId('closure_123', 0), 'closure_123__000');
  assert.equal(revertChunkId('closure_123', 1), 'closure_123__001');
});

test('chunkBatchItems splits safely below Firestore batch limits', () => {
  const items = Array.from({ length: 805 }, (_, i) => i);
  const batches = chunkBatchItems(items, CLOSURE_REVERT_CHUNK_SIZE);
  assert.equal(batches.length, 3);
  assert.equal(batches[0].length, 400);
  assert.equal(batches[1].length, 400);
  assert.equal(batches[2].length, 5);
});
