import test from 'node:test';
import assert from 'node:assert/strict';
import { makeTaskUndo, assertTaskUndoAllowed, taskUndoPatch } from '../src/utils/taskRecovery';
import type { SegmentTask } from '../src/types/tasks';
const task = { id: 'task', title: 'Study', dateId: '2026-11-02', status: 'pending', segmentId: '', segmentName: '', createdAt: '2026-11-02' } satisfies SegmentTask;
test('undo captures only changed fields and refuses to overwrite later edits or closure', () => {
  const change = makeTaskUndo(task, { status: 'finished', updatedAt: 'now', completedAt: 'now' }, 'operation-1');
  assert.deepEqual(change.fields, ['status', 'completedAt']);
  assert.deepEqual(change.before, { status: 'pending' });
  assert.doesNotThrow(() => assertTaskUndoAllowed({ lastTaskMutationId: 'operation-1' }, change));
  assert.throws(() => assertTaskUndoAllowed({ lastTaskMutationId: 'day-closure' }, change), /changed again/);
  assert.throws(() => assertTaskUndoAllowed(undefined, change), /changed again/);
  assert.equal(taskUndoPatch(change).status, 'pending');
});
