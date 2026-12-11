import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SegmentTask } from '../src/types/tasks';
import { makeChillRecord } from '../src/utils/chillTime';
import {
  buildUntrackedTaskBuckets,
  filterUntrackedTasks,
  pickInitialUntrackedTab,
} from '../src/utils/untrackedTaskSelector';

function task(id: string, overrides: Partial<SegmentTask> = {}): SegmentTask {
  return {
    id,
    title: id,
    status: 'pending',
    dateId: '2026-11-20',
    segmentId: '',
    segmentName: '',
    createdAt: '2026-11-20T08:00:00.000Z',
    ...overrides,
  };
}

test('preserves Today manual task arrangement order and places finished today tasks in completed bucket', () => {
  const t1 = task('a', { title: 'Third created, first ordered', order: 0 });
  const t2 = task('b', { title: 'Second ordered', order: 1 });
  const t3 = task('c', { title: 'Third ordered', order: 2 });
  const doneOlder = task('d-old', { title: 'Done earlier', order: 0, status: 'finished', completedAt: '2026-11-20T09:00:00.000Z' });
  const doneRecent = task('d-new', { title: 'Done recently', order: 1, status: 'finished', completedAt: '2026-11-20T11:30:00.000Z' });

  const buckets = buildUntrackedTaskBuckets({
    todayTasks: [t3, doneOlder, t1, doneRecent, t2],
    overdueTasks: [],
    todayId: '2026-11-20',
  });

  assert.deepEqual(buckets.today.map((item) => item.id), ['a', 'b', 'c']);
  assert.deepEqual(buckets.completed.map((item) => item.id), ['d-new', 'd-old']);
});

test('sorts Overdue tasks by overdue date and falls back cleanly on tie', () => {
  const odLate = task('od-late', { dateId: '2026-11-19', order: 0 });
  const odEarly = task('od-early', { dateId: '2026-11-17', order: 2 });
  const odTodayDue = task('od-due', { dateId: '2026-11-20', dueDate: '2026-11-18', order: 1 });

  const buckets = buildUntrackedTaskBuckets({
    todayTasks: [],
    overdueTasks: [odLate, odTodayDue, odEarly],
    todayId: '2026-11-20',
  });

  assert.deepEqual(buckets.overdue.map((item) => item.id), ['od-early', 'od-due', 'od-late']);
});

test('filters tasks across title, block name, notes, tags, and category name', () => {
  const tasks = [
    task('t1', { title: 'Calculus Practice', segmentName: 'Morning Study', categoryId: 'math', tags: ['exam'] }),
    task('t2', { title: 'Grocery Run', notes: 'Pick up coffee beans', categoryId: 'errands' }),
  ];
  const categoryName = (id?: string) => (id === 'math' ? 'Mathematics' : id === 'errands' ? 'Errands' : undefined);

  assert.deepEqual(filterUntrackedTasks(tasks, 'mathematics morning', categoryName).map((t) => t.id), ['t1']);
  assert.deepEqual(filterUntrackedTasks(tasks, 'coffee', categoryName).map((t) => t.id), ['t2']);
  assert.deepEqual(filterUntrackedTasks(tasks, '', categoryName).map((t) => t.id), ['t1', 't2']);
});

test('picks initial tab gracefully based on available pending and completed today buckets', () => {
  assert.equal(pickInitialUntrackedTab({ today: [task('a')], overdue: [task('b')], completed: [task('c')] }), 'today');
  assert.equal(pickInitialUntrackedTab({ today: [], overdue: [task('b')], completed: [task('c')] }), 'overdue');
  assert.equal(pickInitialUntrackedTab({ today: [], overdue: [], completed: [task('c')] }), 'completed');
  assert.equal(pickInitialUntrackedTab({ today: [], overdue: [], completed: [] }), 'today');
});

test('untracked Break record persists optional rating and notes', () => {
  const start = Date.parse('2026-11-20T10:00:00.000Z');
  const end = Date.parse('2026-11-20T10:15:00.000Z');
  const record = makeChillRecord('untracked_1', start, end, 'untracked', 'Walked outside', undefined, 5, 'Walked outside');
  assert.ok(record);
  assert.equal(record.source, 'untracked');
  assert.equal(record.rating, 5);
  assert.equal(record.notes, 'Walked outside');
  assert.equal(record.ratingNote, 'Walked outside');
});
