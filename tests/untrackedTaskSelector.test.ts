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

test('preserves Today manual task arrangement order and excludes non-pending items', () => {
  const t1 = task('a', { title: 'Third created, first ordered', order: 0 });
  const t2 = task('b', { title: 'Second ordered', order: 1 });
  const t3 = task('c', { title: 'Third ordered', order: 2 });
  const done = task('d', { title: 'Done task', order: -1, status: 'finished' });

  const buckets = buildUntrackedTaskBuckets({
    todayTasks: [t3, done, t1, t2],
    overdueTasks: [],
    tomorrowTasks: [],
    todayId: '2026-11-20',
  });

  assert.deepEqual(buckets.today.map((item) => item.id), ['a', 'b', 'c']);
});

test('sorts Overdue tasks by overdue date and Tomorrow tasks by manual order', () => {
  const odLate = task('od-late', { dateId: '2026-11-19', order: 0 });
  const odEarly = task('od-early', { dateId: '2026-11-17', order: 2 });
  const odTodayDue = task('od-due', { dateId: '2026-11-20', dueDate: '2026-11-18', order: 1 });
  const tmSecond = task('tm-2', { dateId: '2026-11-21', order: 5 });
  const tmFirst = task('tm-1', { dateId: '2026-11-21', order: 1 });

  const buckets = buildUntrackedTaskBuckets({
    todayTasks: [],
    overdueTasks: [odLate, odTodayDue, odEarly],
    tomorrowTasks: [tmSecond, tmFirst],
    todayId: '2026-11-20',
  });

  assert.deepEqual(buckets.overdue.map((item) => item.id), ['od-early', 'od-due', 'od-late']);
  assert.deepEqual(buckets.tomorrow.map((item) => item.id), ['tm-1', 'tm-2']);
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

test('picks initial tab gracefully based on available pending buckets', () => {
  assert.equal(pickInitialUntrackedTab({ today: [task('a')], overdue: [task('b')], tomorrow: [task('c')] }), 'today');
  assert.equal(pickInitialUntrackedTab({ today: [], overdue: [task('b')], tomorrow: [task('c')] }), 'overdue');
  assert.equal(pickInitialUntrackedTab({ today: [], overdue: [], tomorrow: [task('c')] }), 'tomorrow');
  assert.equal(pickInitialUntrackedTab({ today: [], overdue: [], tomorrow: [] }), 'today');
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
