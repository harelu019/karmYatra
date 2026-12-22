import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  classifyStartDayPriority,
  filterPriorityTasksByTitleAndCategory,
  START_DAY_RECOMMENDED_PRIORITIES,
  toggleStartDayPriority,
} from '../src/utils/startDayPriorities';

test('Start Day allows selecting more than 1 and more than 3 priorities, flagging 4th+ selections as over-limit', () => {
  let selected: string[] = [];

  for (const id of ['t1', 't2', 't3']) {
    const res = toggleStartDayPriority(selected, id);
    assert.equal(res.added, true);
    assert.equal(res.isOverRecommendedLimit, false);
    selected = res.next;
  }
  assert.deepEqual(selected, ['t1', 't2', 't3']);

  const fourth = toggleStartDayPriority(selected, 't4');
  assert.equal(fourth.added, true);
  assert.equal(fourth.isOverRecommendedLimit, true);
  selected = fourth.next;

  const fifth = toggleStartDayPriority(selected, 't5');
  assert.equal(fifth.added, true);
  assert.equal(fifth.isOverRecommendedLimit, true);
  selected = fifth.next;

  assert.equal(START_DAY_RECOMMENDED_PRIORITIES, 3);
  assert.equal(classifyStartDayPriority(selected, 't1').isOverLimit, false);
  assert.equal(classifyStartDayPriority(selected, 't3').isOverLimit, false);
  assert.equal(classifyStartDayPriority(selected, 't4').isOverLimit, true);
  assert.equal(classifyStartDayPriority(selected, 't5').isOverLimit, true);

  // Removing an earlier item promotes the 4th item into 3rd slot (no longer over limit)
  const afterRemove = toggleStartDayPriority(selected, 't2');
  assert.equal(afterRemove.added, false);
  assert.deepEqual(afterRemove.next, ['t1', 't3', 't4', 't5']);
  assert.equal(classifyStartDayPriority(afterRemove.next, 't4').isOverLimit, false);
  assert.equal(classifyStartDayPriority(afterRemove.next, 't5').isOverLimit, true);
  assert.equal(afterRemove.isOverRecommendedLimit, true);

  // Removing 5th brings total back to recommended 3
  const backToThree = toggleStartDayPriority(afterRemove.next, 't5');
  assert.equal(backToThree.isOverRecommendedLimit, false);
});

test('StartDayModal is non-dismissible except via Start Today or Skip Priorities and renders red highlight classes', () => {
  const modalSource = readFileSync('src/components/day/StartDayModal.tsx', 'utf8');
  const shellSource = readFileSync('src/components/day/EveningReviewShell.tsx', 'utf8');

  assert.match(modalSource, /dismissible=\{false\}/);
  assert.doesNotMatch(modalSource, /aria-label="Close Start Day"/);
  assert.match(modalSource, /Skip Priorities/);
  assert.match(modalSource, /Start Today/);
  assert.match(modalSource, /bg-rose-500\/15/);
  assert.match(modalSource, /role="alert"/);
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
