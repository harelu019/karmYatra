import assert from 'node:assert/strict';
import test from 'node:test';
import { rollbackOptimisticFamily, rollbackOptimisticRecord } from '../src/utils/optimisticRollback';
import { shouldPrefetchRoutes } from '../src/lib/routePreload';

test('rollbackOptimisticRecord restores failed writes only when mutation stamp still matches', () => {
  const prev = { id: 'a', updatedAt: 't1', title: 'Original' };
  const failed = { id: 'a', updatedAt: 't2', title: 'Failed optimistic' };
  const newer = { id: 'a', updatedAt: 't3', title: 'Newer concurrent edit' };

  // Matching failed stamp restores prior record.
  const restored = rollbackOptimisticRecord([failed], 'a', 't2', prev);
  assert.deepEqual(restored, [prev]);

  // Prepend mode preserves focus session ordering.
  const other = { id: 'b', updatedAt: 't0', title: 'Other' };
  const prepended = rollbackOptimisticRecord([other, failed], 'a', 't2', prev, { prependRestored: true });
  assert.deepEqual(prepended, [prev, other]);

  // Newer concurrent edit is never clobbered.
  const untouched = rollbackOptimisticRecord([newer], 'a', 't2', prev);
  assert.deepEqual(untouched, [newer]);

  // Already-deleted record stays deleted.
  const deleted = rollbackOptimisticRecord([], 'a', 't2', prev);
  assert.deepEqual(deleted, []);
});

test('rollbackOptimisticFamily rolls back parent and child independently without clobbering concurrent edits', () => {
  const parentPrev = { id: 'p', updatedAt: 't1', title: 'Parent old' };
  const parentFailed = { id: 'p', updatedAt: 't2', title: 'Parent failed' };
  const childNewer = { id: 'c', updatedAt: 't9', title: 'Child newer concurrent edit' };
  const childPrev = { id: 'c', updatedAt: 't1', title: 'Child old' };
  const addedFailed = { id: 'new', updatedAt: 't2', title: 'Should be removed' };

  const rolledBack = rollbackOptimisticFamily(
    [parentFailed, childNewer, addedFailed],
    [
      { id: 'p', failedStamp: 't2', previous: parentPrev },
      { id: 'c', failedStamp: 't2', previous: childPrev },
      { id: 'new', failedStamp: 't2', previous: undefined },
    ],
  );

  assert.equal(rolledBack.find((r) => r.id === 'p')?.title, 'Parent old');
  assert.equal(rolledBack.find((r) => r.id === 'c')?.title, 'Child newer concurrent edit');
  assert.equal(rolledBack.find((r) => r.id === 'new'), undefined);
});

test('shouldPrefetchRoutes respects performanceMode, hidden tabs, data saver, slow links, and low-memory devices', () => {
  assert.equal(shouldPrefetchRoutes({ saveData: false, effectiveType: '4g', deviceMemory: 8 }), true);
  assert.equal(shouldPrefetchRoutes({ saveData: true, effectiveType: '4g', deviceMemory: 8 }), false);
  assert.equal(shouldPrefetchRoutes({ saveData: false, effectiveType: '2g', deviceMemory: 8 }), false);
  assert.equal(shouldPrefetchRoutes({ saveData: false, effectiveType: 'slow-2g', deviceMemory: 8 }), false);
  assert.equal(shouldPrefetchRoutes({ saveData: false, effectiveType: '4g', deviceMemory: 2 }), false);
  assert.equal(shouldPrefetchRoutes({ saveData: false, effectiveType: '4g', deviceMemory: 8, hidden: true }), false);
  assert.equal(shouldPrefetchRoutes({ saveData: false, effectiveType: '4g', deviceMemory: 8, performanceMode: true }), false);
});
