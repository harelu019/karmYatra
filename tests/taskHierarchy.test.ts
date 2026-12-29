import assert from 'node:assert/strict';
import test from 'node:test';
import type { SegmentTask } from '../src/types/tasks';
import {
  buildActiveChildrenMap,
  buildDetachedSubtaskPatch,
  buildInlineChecklistMigrationPlan,
  buildMigratedSubtaskId,
  canAcceptDirectSubtask,
  computeEffectiveEstimateMinutes,
  formatEstimateBreakdown,
  resolveEffectiveTaskMetadata,
  resolveOneLevelParentId,
} from '../src/utils/taskHierarchy';

function makeTask(overrides: Partial<SegmentTask> & { id: string; title: string }): SegmentTask {
  return {
    dateId: '2026-11-20',
    segmentId: 'seg-1',
    segmentName: 'Morning',
    status: 'pending',
    order: 0,
    createdAt: '2026-11-20T08:00:00Z',
    ...overrides,
  };
}

test('one-level hierarchy rules reject nesting onto subtasks and resolve root parents safely', () => {
  const root = makeTask({ id: 'root', title: 'Launch site' });
  const child = makeTask({ id: 'child', title: 'Design hero', parentTaskId: 'root' });
  const all = [root, child];

  assert.equal(canAcceptDirectSubtask(root), true);
  assert.equal(canAcceptDirectSubtask(child), false);
  assert.equal(canAcceptDirectSubtask(undefined), false);

  assert.equal(resolveOneLevelParentId(all, 'new', 'root'), 'root');
  assert.equal(resolveOneLevelParentId(all, 'new', 'child'), 'root');
  assert.equal(resolveOneLevelParentId(all, 'root', 'child'), null);
  assert.equal(resolveOneLevelParentId(all, 'new', 'missing'), null);
});

test('buildInlineChecklistMigrationPlan is deterministic, flattens to 1 level, and stays idempotent', () => {
  const parent = makeTask({
    id: 'p1',
    title: 'Prepare report',
    categoryId: 'cat-work',
    priority: 1,
    subtasks: [
      { id: 'item-a', title: 'Gather metrics', completed: false },
      { id: 'item-b', title: 'Draft summary', completed: true },
    ],
  });
  const nestedSubtask = makeTask({
    id: 'sub-parent',
    title: 'Existing linked subtask',
    parentTaskId: 'p1',
    subtasks: [
      { id: 'nested-1', title: 'Deep checklist item', completed: false },
    ],
  });

  const firstPlan = buildInlineChecklistMigrationPlan([parent, nestedSubtask]);
  assert.equal(firstPlan.creates.length, 3);
  assert.deepEqual(firstPlan.clearedSourceTaskIds.sort(), ['p1', 'sub-parent']);

  const firstCreated = firstPlan.creates.find((c) => c.id === buildMigratedSubtaskId('p1', 'item-a', 0));
  assert.ok(firstCreated);
  assert.equal(firstCreated.payload.parentTaskId, 'p1');
  assert.equal(firstCreated.completed, false);
  // Migrated children must NOT persist own categoryId/priority overrides (they inherit live).
  assert.equal('categoryId' in firstCreated.payload, false);
  assert.equal('priority' in firstCreated.payload, false);

  const completedCreated = firstPlan.creates.find((c) => c.id === buildMigratedSubtaskId('p1', 'item-b', 1));
  assert.equal(completedCreated?.completed, true);

  // Checklist item inside an existing subtask flattens up to the root parent (depth <= 1).
  const flattened = firstPlan.creates.find((c) => c.id === buildMigratedSubtaskId('sub-parent', 'nested-1', 0));
  assert.equal(flattened?.payload.parentTaskId, 'p1');

  // Re-running with migrated records already present creates zero duplicates.
  const migratedRecords: SegmentTask[] = firstPlan.creates.map((c) =>
    makeTask({
      id: c.id,
      title: c.payload.title,
      parentTaskId: c.payload.parentTaskId,
      status: c.completed ? 'finished' : 'pending',
    }),
  );
  const secondPlan = buildInlineChecklistMigrationPlan([parent, nestedSubtask, ...migratedRecords]);
  assert.equal(secondPlan.creates.length, 0);
  assert.equal(secondPlan.skippedExistingCount, 3);
  assert.deepEqual(secondPlan.clearedSourceTaskIds.sort(), ['p1', 'sub-parent']);
});

test('effective metadata inherits live from parent and detaching snapshots parent fields', () => {
  const parent = makeTask({ id: 'p', title: 'Write spec', categoryId: 'eng', priority: 2 });
  const child = makeTask({ id: 'c', title: 'Add diagram', parentTaskId: 'p', categoryId: 'stale', priority: 3 });
  const byId = new Map<string, SegmentTask>([
    ['p', parent],
    ['c', child],
  ]);

  const childMeta = resolveEffectiveTaskMetadata(child, byId);
  assert.equal(childMeta.isSubtask, true);
  assert.equal(childMeta.parentTask?.id, 'p');
  assert.equal(childMeta.effectiveCategoryId, 'eng');
  assert.equal(childMeta.effectivePriority, 2);

  const parentMeta = resolveEffectiveTaskMetadata(parent, byId);
  assert.equal(parentMeta.isSubtask, false);
  assert.equal(parentMeta.parentTask, null);
  assert.equal(parentMeta.effectiveCategoryId, 'eng');
  assert.equal(parentMeta.effectivePriority, 2);

  assert.deepEqual(buildDetachedSubtaskPatch(child, parent), {
    parentTaskId: undefined,
    categoryId: 'eng',
    priority: 2,
  });
  assert.deepEqual(buildDetachedSubtaskPatch(child, undefined), {
    parentTaskId: undefined,
    categoryId: 'stale',
    priority: 3,
  });
});

test('computeEffectiveEstimateMinutes respects manual vs sum_with_subtasks and excludes dropped/deleted children', () => {
  const parentManual = makeTask({ id: 'p', title: 'Parent', estimatedMinutes: 40, estimateMode: 'manual' });
  const parentSum = makeTask({ ...parentManual, estimateMode: 'sum_with_subtasks' });
  const c1 = makeTask({ id: 'c1', title: 'A', parentTaskId: 'p', estimatedMinutes: 20 });
  const c2 = makeTask({ id: 'c2', title: 'B', parentTaskId: 'p', estimatedMinutes: 15 });
  const dropped = makeTask({ id: 'c3', title: 'Dropped', parentTaskId: 'p', estimatedMinutes: 99, status: 'dropped' });
  const deleted = makeTask({ id: 'c4', title: 'Deleted', parentTaskId: 'p', estimatedMinutes: 99, deletedAt: '2026-11-20T10:00:00Z' });

  const childrenMap = buildActiveChildrenMap([parentSum, c1, c2, dropped, deleted]);
  const children = childrenMap.get('p') ?? [];
  assert.equal(children.length, 3);

  const manual = computeEffectiveEstimateMinutes(parentManual, children);
  assert.deepEqual(manual, {
    estimateMode: 'manual',
    ownEstimatedMinutes: 40,
    subtasksEstimatedMinutes: 35,
    effectiveEstimatedMinutes: 40,
  });

  const summed = computeEffectiveEstimateMinutes(parentSum, children);
  assert.deepEqual(summed, {
    estimateMode: 'sum_with_subtasks',
    ownEstimatedMinutes: 40,
    subtasksEstimatedMinutes: 35,
    effectiveEstimatedMinutes: 75,
  });
  assert.equal(formatEstimateBreakdown(40, 35), 'Own 40m + Subtasks 35m = 75m total');

  const byId = new Map<string, SegmentTask>([
    [parentSum.id, parentSum],
    [c1.id, c1],
    [c2.id, c2],
    [dropped.id, dropped],
    [deleted.id, deleted],
  ]);
  const meta = resolveEffectiveTaskMetadata(parentSum, byId, childrenMap);
  assert.equal(meta.childCount, 2);
});
