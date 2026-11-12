import assert from 'node:assert/strict';
import test from 'node:test';
import { optimisticTaskOrder, taskOrderHasSettled } from '../src/utils/optimisticTaskOrder';

test('dropping keeps the new order until storage publishes it, without stale task data', () => {
  const before = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }];
  const requested = ['b', 'a', 'c'];
  assert.deepEqual(optimisticTaskOrder(before, requested).map((item) => item.id), requested);
  assert.equal(taskOrderHasSettled(['a', 'b', 'c'], ['a', 'b', 'c'], requested), false);
  assert.equal(taskOrderHasSettled(requested, ['a', 'b', 'c'], requested), true);
  const updated = before.map((item) => item.id === 'b' ? { ...item, title: 'Edited during save' } : item);
  assert.equal(optimisticTaskOrder(updated, requested)[0].title, 'Edited during save');
  assert.deepEqual(optimisticTaskOrder(before, null), before);
});

test('deleted tasks leave immediately and new tasks remain visible during a save', () => {
  const items = [{ id: 'b' }, { id: 'c' }, { id: 'new' }];
  assert.deepEqual(optimisticTaskOrder(items, ['c', 'a', 'b', 'b']).map((item) => item.id), ['c', 'b', 'new']);
  assert.equal(taskOrderHasSettled(['c', 'b', 'new'], ['a', 'b', 'c'], ['c', 'a', 'b']), true);
  assert.equal(taskOrderHasSettled(['b', 'c', 'new'], ['a', 'b', 'c'], ['c', 'a', 'b']), false);
});

test('a later concurrent order can settle a confirmed save instead of being masked forever', () => {
  assert.equal(taskOrderHasSettled(['c', 'b', 'a'], ['a', 'b', 'c'], ['b', 'a', 'c']), true);
  assert.equal(taskOrderHasSettled([], ['a'], ['a']), true);
});
