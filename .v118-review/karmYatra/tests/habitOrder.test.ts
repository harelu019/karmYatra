// Protect the manual habit order: drops land where the person dropped them, and no-op drops change nothing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moveHabitId, reorderHabitIds } from '../src/utils/habitOrder';

test('moving an item by keyboard shifts only that item', () => {
  assert.deepEqual(moveHabitId(['a', 'b', 'c'], 0, 1), ['b', 'a', 'c']);
  assert.deepEqual(moveHabitId(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
});

test('out-of-range and same-index moves return the input unchanged', () => {
  const ids = ['a', 'b'];
  assert.equal(moveHabitId(ids, 0, 0), ids);
  assert.equal(moveHabitId(ids, 0, 5), ids);
  assert.equal(moveHabitId(ids, -1, 1), ids);
});

test('dropping before or after a row places the dragged habit on that side', () => {
  assert.deepEqual(reorderHabitIds(['a', 'b', 'c'], 'c', 'a', true), ['c', 'a', 'b']);
  assert.deepEqual(reorderHabitIds(['a', 'b', 'c'], 'a', 'c', false), ['b', 'c', 'a']);
  assert.deepEqual(reorderHabitIds(['a', 'b', 'c'], 'a', 'b', false), ['b', 'a', 'c']);
});

test('drops that change nothing return null, so no save is made', () => {
  assert.equal(reorderHabitIds(['a', 'b', 'c'], 'b', 'b', true), null);
  assert.equal(reorderHabitIds(['a', 'b', 'c'], 'a', 'b', true), null);
  assert.equal(reorderHabitIds(['a', 'b', 'c'], 'a', 'zzz', true), null);
});
