import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TASK_EXIT_FADE_MS,
  TASK_EXIT_COLLAPSE_MS,
  TASK_EXIT_TOTAL_MS,
  resolveExitDurationMs,
  computeAdjacentTaskFocusCandidates,
  willTaskExitCurrentTasksView,
} from '../src/lib/taskExitTransition';
import { planTrashHierarchy } from '../src/utils/taskLists';
import { orderPriorityTasksWithSubtasks } from '../src/utils/startDayPriorities';
import type { SegmentTask } from '../src/types/tasks';

test('task exit transition timing resolves correctly under reduced motion', () => {
  assert.equal(TASK_EXIT_FADE_MS, 170);
  assert.equal(TASK_EXIT_COLLAPSE_MS, 150);
  assert.equal(TASK_EXIT_TOTAL_MS, 320);
  assert.equal(resolveExitDurationMs(true), 0);
  assert.equal(resolveExitDurationMs(false), 320);
});

test('computeAdjacentTaskFocusCandidates selects next sibling, previous sibling, or parent fallback', () => {
  const visible = ['task-1', 'task-2', 'task-3', 'task-4'];

  // Removing task-2: next surviving sibling is task-3, prev is task-1
  assert.deepEqual(
    computeAdjacentTaskFocusCandidates(visible, new Set(['task-2'])),
    ['task-3', 'task-1'],
  );

  // Removing last item (task-4): next has none, prev is task-3
  assert.deepEqual(
    computeAdjacentTaskFocusCandidates(visible, new Set(['task-4'])),
    ['task-3'],
  );

  // Removing contiguous tasks [task-2, task-3]: next is task-4, prev is task-1
  assert.deepEqual(
    computeAdjacentTaskFocusCandidates(visible, new Set(['task-2', 'task-3'])),
    ['task-4', 'task-1'],
  );

  // Removing all items with parent fallback: candidate is parent
  assert.deepEqual(
    computeAdjacentTaskFocusCandidates(visible, new Set(visible), 'parent-root'),
    ['parent-root'],
  );

  // Single child task removal includes parent as secondary candidate
  assert.deepEqual(
    computeAdjacentTaskFocusCandidates(visible, new Set(['task-1']), 'parent-root'),
    ['task-2', 'parent-root'],
  );
});

test('willTaskExitCurrentTasksView identifies when rescheduling removes a task from active view', () => {
  const base = {
    scope: 'view' as const,
    displayedDate: '2026-12-25',
    todayId: '2026-12-25',
    dateWindow: ['2026-12-25', '2026-12-26', '2026-12-27'],
  };

  // Scope 'all' never exits view
  assert.equal(
    willTaskExitCurrentTasksView({ ...base, scope: 'all', view: 'today', targetDateId: '2026-12-26' }),
    false,
  );

  // Today view: moving to tomorrow exits Today
  assert.equal(
    willTaskExitCurrentTasksView({ ...base, view: 'today', targetDateId: '2026-12-26' }),
    true,
  );
  assert.equal(
    willTaskExitCurrentTasksView({ ...base, view: 'today', targetDateId: '2026-12-25' }),
    false,
  );

  // Day view: moving to another date exits
  assert.equal(
    willTaskExitCurrentTasksView({ ...base, view: 'day', targetDateId: '2026-12-26' }),
    true,
  );
  assert.equal(
    willTaskExitCurrentTasksView({ ...base, view: 'day', targetDateId: '2026-12-25' }),
    false,
  );

  // Overdue view: moving to today or future date exits overdue
  assert.equal(
    willTaskExitCurrentTasksView({ ...base, view: 'overdue', targetDateId: '2026-12-25' }),
    true,
  );
  assert.equal(
    willTaskExitCurrentTasksView({ ...base, view: 'overdue', targetDateId: '2026-12-24' }),
    false,
  );

  // Upcoming view: moving outside window or to inbox exits
  assert.equal(
    willTaskExitCurrentTasksView({ ...base, view: 'upcoming', targetDateId: '2026-12-30' }),
    true,
  );
  assert.equal(
    willTaskExitCurrentTasksView({ ...base, view: 'upcoming', targetDateId: 'inbox' }),
    true,
  );
  assert.equal(
    willTaskExitCurrentTasksView({ ...base, view: 'upcoming', targetDateId: '2026-12-26' }),
    false,
  );
});

test('planTrashHierarchy partitions cascade vs orphan deletion strategies cleanly', () => {
  const tasks = [
    { id: 'parent-1', title: 'Parent', status: 'pending' },
    { id: 'child-1', title: 'Child 1', parentTaskId: 'parent-1', status: 'pending' },
    { id: 'child-2', title: 'Child 2', parentTaskId: 'parent-1', status: 'pending' },
    { id: 'unrelated', title: 'Unrelated', status: 'pending' },
  ] as SegmentTask[];

  // Cascade deletes parent and linked children
  const cascade = planTrashHierarchy(tasks, ['parent-1'], 'cascade');
  assert.deepEqual(Array.from(cascade.deletingIds).sort(), ['child-1', 'child-2', 'parent-1']);
  assert.deepEqual(cascade.linkedChildIds.sort(), ['child-1', 'child-2']);

  // Orphan deletes only parent, preserving children as standalone tasks
  const orphan = planTrashHierarchy(tasks, ['parent-1'], 'orphan');
  assert.deepEqual(Array.from(orphan.deletingIds), ['parent-1']);
  assert.deepEqual(orphan.linkedChildIds.sort(), ['child-1', 'child-2']);
});

test('orderPriorityTasksWithSubtasks arranges children immediately below parents with depth 1', () => {
  const items = [
    { id: 'parent-1', title: 'Project A' },
    { id: 'unrelated', title: 'Solo Task' },
    { id: 'child-1', title: 'Step 1', parentTaskId: 'parent-1' },
    { id: 'child-2', title: 'Step 2', parentTaskId: 'parent-1' },
    { id: 'orphan-child', title: 'Missing Parent Task', parentTaskId: 'non-existent' },
  ];

  const ordered = orderPriorityTasksWithSubtasks(items);
  assert.deepEqual(
    ordered.map((row) => ({ id: row.task.id, depth: row.depth, childCount: row.childCount })),
    [
      { id: 'parent-1', depth: 0, childCount: 2 },
      { id: 'child-1', depth: 1, childCount: 0 },
      { id: 'child-2', depth: 1, childCount: 0 },
      { id: 'unrelated', depth: 0, childCount: 0 },
      { id: 'orphan-child', depth: 0, childCount: 0 },
    ],
  );
});
