import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  classifyStartDayPriority,
  countPriorityFamilies,
  filterPriorityTasksByTitleAndCategory,
  getPriorityFamilyMemberIds,
  getPriorityFamilyRank,
  orderPriorityTasksWithSubtasks,
  togglePriorityFamily,
  toggleStartDayPriority,
} from '../src/utils/startDayPriorities';

test('Priority selection allows unlimited items with zero >3 warning flags', () => {
  let selected: string[] = [];

  for (const id of ['t1', 't2', 't3', 't4', 't5', 't6']) {
    const res = toggleStartDayPriority(selected, id);
    assert.equal(res.added, true);
    assert.equal(res.isOverRecommendedLimit, false);
    selected = res.next;
  }
  assert.deepEqual(selected, ['t1', 't2', 't3', 't4', 't5', 't6']);

  for (const id of selected) {
    assert.equal(classifyStartDayPriority(selected, id).isOverLimit, false);
  }

  const afterRemove = toggleStartDayPriority(selected, 't2');
  assert.equal(afterRemove.added, false);
  assert.equal(afterRemove.isOverRecommendedLimit, false);
  assert.deepEqual(afterRemove.next, ['t1', 't3', 't4', 't5', 't6']);
});

test('Atomic priority families select/deselect parent and children together and count as one unit', () => {
  const tasks = [
    { id: 'p1', parentTaskId: null },
    { id: 'c1', parentTaskId: 'p1' },
    { id: 'c2', parentTaskId: 'p1' },
    { id: 'c3', parentTaskId: 'p1' },
    { id: 'p2', parentTaskId: null },
    { id: 'p3', parentTaskId: null },
  ];

  // Clicking a subtask selects parent + all siblings atomically
  assert.deepEqual(getPriorityFamilyMemberIds(tasks, 'c2'), {
    rootId: 'p1',
    memberIds: ['p1', 'c1', 'c2', 'c3'],
  });
  const selectByChild = togglePriorityFamily([], 'c2', tasks);
  assert.equal(selectByChild.added, true);
  assert.equal(selectByChild.isOverRecommendedLimit, false);
  assert.deepEqual(selectByChild.next, ['p1', 'c1', 'c2', 'c3']);
  assert.equal(countPriorityFamilies(selectByChild.next, tasks), 1);

  // Adding a second root family gives count 2 and shared family rank numbers
  const withSecond = togglePriorityFamily(selectByChild.next, 'p2', tasks);
  assert.equal(countPriorityFamilies(withSecond.next, tasks), 2);
  assert.equal(getPriorityFamilyRank(withSecond.next, 'p1', tasks), 1);
  assert.equal(getPriorityFamilyRank(withSecond.next, 'c1', tasks), 1);
  assert.equal(getPriorityFamilyRank(withSecond.next, 'p2', tasks), 2);
  assert.equal(getPriorityFamilyRank(withSecond.next, 'p3', tasks), null);

  // Clicking parent deselects the whole family while preserving other families
  const deselectFamily = togglePriorityFamily(withSecond.next, 'p1', tasks);
  assert.equal(deselectFamily.added, false);
  assert.deepEqual(deselectFamily.next, ['p2']);
  assert.equal(countPriorityFamilies(deselectFamily.next, tasks), 1);
  assert.equal(getPriorityFamilyRank(deselectFamily.next, 'p2', tasks), 1);

  // Hierarchical ordering places children directly under their parent at depth 1
  const ordered = orderPriorityTasksWithSubtasks(tasks);
  assert.deepEqual(
    ordered.map((r) => [r.task.id, r.depth]),
    [['p1', 0], ['c1', 1], ['c2', 1], ['c3', 1], ['p2', 0], ['p3', 0]],
  );
});

test('StartDayModal is non-dismissible except via Start Today or Skip Priorities and removes >3 warning UI', () => {
  const modalSource = readFileSync('src/components/day/StartDayModal.tsx', 'utf8');
  const cardSource = readFileSync('src/components/day/StartDayCard.tsx', 'utf8');
  const pickerSource = readFileSync('src/components/day/TomorrowPrioritiesPicker.tsx', 'utf8');
  const shellSource = readFileSync('src/components/day/EveningReviewShell.tsx', 'utf8');

  assert.match(modalSource, /dismissible=\{false\}/);
  assert.doesNotMatch(modalSource, /aria-label="Close Start Day"/);
  assert.match(modalSource, /Skip Priorities/);
  assert.match(modalSource, /Start Today/);
  assert.match(modalSource, /orderedPriorityRows/);
  assert.doesNotMatch(modalSource, /role="alert"/);
  assert.doesNotMatch(modalSource, /recommended max/i);
  assert.doesNotMatch(cardSource, /role="alert"/);
  assert.doesNotMatch(cardSource, /recommended max/i);
  assert.doesNotMatch(pickerSource, /role="alert"/);
  assert.doesNotMatch(pickerSource, /recommended max/i);
  assert.match(shellSource, /if \(dismissible && !next && !busy && !closing\) onClose\(\)/);
  assert.match(shellSource, /if \(!dismissible \|\| busy \|\| closing\) event\.preventDefault\(\)/);
  assert.match(modalSource, /task\.status === 'pending' && !task\.deletedAt/);
  assert.match(modalSource, /max-h-\[90dvh\]/);
});

test('filterPriorityTasksByTitleAndCategory performs case-insensitive multi-word matching on title and category only', () => {
  const categories = new Map([
    ['math', 'Mathematics'],
    ['work', 'Deep Work'],
  ]);
  const tasks = [
    { id: '1', title: 'Finish algebra sheet', categoryId: 'math', notes: 'secret-note' },
    { id: '2', title: 'Review architecture doc', categoryId: 'work' },
    { id: '3', title: 'Buy groceries', categoryId: null },
  ];
  const getCat = (id?: string) => (id ? categories.get(id) : undefined);

  assert.equal(filterPriorityTasksByTitleAndCategory(tasks, '', getCat).length, 3);
  assert.deepEqual(filterPriorityTasksByTitleAndCategory(tasks, 'math algebra', getCat).map((t) => t.id), ['1']);
  assert.deepEqual(filterPriorityTasksByTitleAndCategory(tasks, 'DEEP doc', getCat).map((t) => t.id), ['2']);
  assert.deepEqual(filterPriorityTasksByTitleAndCategory(tasks, 'groceries', getCat).map((t) => t.id), ['3']);
  assert.deepEqual(filterPriorityTasksByTitleAndCategory(tasks, 'secret-note', getCat), []);
});
