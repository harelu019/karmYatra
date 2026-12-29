import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyStartDayPriority,
  countPriorityFamilies,
  filterPriorityTasksByTitleAndCategory,
  getPriorityFamilyMemberIds,
  getPriorityFamilyRank,
  getSelectedPriorityFamilyRootIds,
  orderPriorityTasksWithSubtasks,
  togglePriorityFamily,
  toggleStartDayPriority,
} from '../src/utils/startDayPriorities';

test('getPriorityFamilyMemberIds groups sibling subtasks under an absent parent without inserting a phantom root ID', () => {
  const orphanA = { id: 'sub-a', title: 'Draft outline', parentTaskId: 'missing-parent' };
  const orphanB = { id: 'sub-b', title: 'Edit intro', parentTaskId: 'missing-parent' };
  const other = { id: 'other', title: 'Unrelated task', parentTaskId: null };

  const family = getPriorityFamilyMemberIds([orphanA, orphanB, other], 'sub-a');
  assert.equal(family.rootId, 'missing-parent');
  assert.deepEqual(family.memberIds, ['sub-a', 'sub-b']);
  assert.equal(family.memberIds.includes('missing-parent'), false);

  const selected = togglePriorityFamily([], 'sub-a', [orphanA, orphanB, other]);
  assert.deepEqual(selected.next, ['sub-a', 'sub-b']);
  assert.equal(selected.added, true);
  assert.equal(selected.isOverRecommendedLimit, false);

  assert.deepEqual(
    getSelectedPriorityFamilyRootIds(selected.next, [orphanA, orphanB, other]),
    ['missing-parent'],
  );
  assert.equal(countPriorityFamilies(selected.next, [orphanA, orphanB, other]), 1);
  assert.equal(getPriorityFamilyRank(selected.next, 'sub-a', [orphanA, orphanB, other]), 1);
  assert.equal(getPriorityFamilyRank(selected.next, 'sub-b', [orphanA, orphanB, other]), 1);
});

test('priority selection stays calm and unlimited beyond three families', () => {
  const tasks = [
    { id: 'p1', title: 'One' },
    { id: 'p2', title: 'Two' },
    { id: 'p3', title: 'Three' },
    { id: 'p4', title: 'Four' },
    { id: 'p4-c1', title: 'Four child', parentTaskId: 'p4' },
  ];

  let selected: string[] = [];
  for (const id of ['p1', 'p2', 'p3', 'p4-c1']) {
    const result = togglePriorityFamily(selected, id, tasks);
    assert.equal(result.isOverRecommendedLimit, false);
    selected = result.next;
  }

  assert.deepEqual(selected, ['p1', 'p2', 'p3', 'p4', 'p4-c1']);
  assert.equal(countPriorityFamilies(selected, tasks), 4);
  assert.equal(getPriorityFamilyRank(selected, 'p4', tasks), 4);
  assert.equal(getPriorityFamilyRank(selected, 'p4-c1', tasks), 4);

  const classification = classifyStartDayPriority(selected, 'p4-c1');
  assert.equal(classification.isSelected, true);
  assert.equal(classification.isOverLimit, false);

  const singleToggle = toggleStartDayPriority(selected, 'extra-task');
  assert.equal(singleToggle.isOverRecommendedLimit, false);
});

test('filterPriorityTasksByTitleAndCategory resolves inherited parent category via lookupTasks', () => {
  const parent = { id: 'p1', title: 'Quarterly planning', categoryId: 'cat-work' };
  const child = { id: 'c1', title: 'Collect metrics', parentTaskId: 'p1' };
  const standalone = { id: 's1', title: 'Buy groceries', categoryId: 'cat-home' };
  const categoryNames: Record<string, string> = {
    'cat-work': 'Deep Work',
    'cat-home': 'Errands',
  };

  // Even when only the child is in the candidate slice, lookupTasks supplies parent's category.
  const matched = filterPriorityTasksByTitleAndCategory(
    [child, standalone],
    'deep work',
    (id) => (id ? categoryNames[id] : undefined),
    [parent, child, standalone],
  );
  assert.deepEqual(matched.map((item) => item.id), ['c1']);

  const ordered = orderPriorityTasksWithSubtasks([parent, standalone, child]);
  assert.deepEqual(
    ordered.map((row) => ({ id: row.task.id, depth: row.depth, childCount: row.childCount })),
    [
      { id: 'p1', depth: 0, childCount: 1 },
      { id: 'c1', depth: 1, childCount: 0 },
      { id: 's1', depth: 0, childCount: 0 },
    ],
  );
});
