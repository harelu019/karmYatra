import test from 'node:test';
import assert from 'node:assert/strict';
import { moveSelectionIndex, moveTargetKind, toggleSingleTarget } from '../src/utils/singleTargetSelection';

test('untracked time selection can hold only one item and toggles it off', () => {
  assert.equal(toggleSingleTarget('', 'task-1'), 'task-1');
  assert.equal(toggleSingleTarget('task-1', 'habit-1'), 'habit-1');
  assert.equal(toggleSingleTarget('habit-1', 'habit-1'), '');
});

test('untracked target keyboard movement wraps and starts from an empty selection', () => {
  assert.equal(moveSelectionIndex(-1, 3, 1), 0);
  assert.equal(moveSelectionIndex(-1, 3, -1), 2);
  assert.equal(moveSelectionIndex(2, 3, 1), 0);
  assert.equal(moveSelectionIndex(0, 3, -1), 2);
  assert.equal(moveSelectionIndex(0, 0, 1), -1);
  assert.equal(moveTargetKind('task', 1), 'habit');
  assert.equal(moveTargetKind('goal', 1), 'break');
  assert.equal(moveTargetKind('break', 1), 'task');
  assert.equal(moveTargetKind('task', -1), 'break');
});
