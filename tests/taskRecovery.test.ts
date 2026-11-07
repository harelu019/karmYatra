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

test('undo and redo retain version ancestry for consecutive actions on one task', () => {
  const original = { ...task, lastTaskMutationId: 'v0' };
  const completed = { ...original, status: 'finished' as const, lastTaskMutationId: 'v1' };
  const completion = makeTaskUndo(original, { status: 'finished' }, 'v1');
  assert.equal(completion.previousMutationId, 'v0');
  const moved = { ...completed, dateId: '2026-11-03', lastTaskMutationId: 'v2' };
  const move = makeTaskUndo(completed, { dateId: moved.dateId }, 'v2');
  assertTaskUndoAllowed(moved, move);
  const afterUndoMove = { ...moved, ...taskUndoPatch(move), lastTaskMutationId: move.previousMutationId };
  assertTaskUndoAllowed(afterUndoMove, completion);
  const redoMove = makeTaskUndo(moved, taskUndoPatch(move), move.previousMutationId!);
  assert.equal(taskUndoPatch(redoMove).dateId, '2026-11-03');
  assert.equal(redoMove.previousMutationId, 'v2');
  assert.throws(() => assertTaskUndoAllowed({ ...afterUndoMove, lastTaskMutationId: 'external' }, completion), /changed again/);
});
