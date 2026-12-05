import test from 'node:test';
import assert from 'node:assert/strict';
import { activityDateId } from '../src/utils/activityDay';
import { projectRecurringTasks } from '../src/utils/taskRecurrence';
import {
  indexTaskSearch, matchesTaskSearch, limitTaskListSections, makeTaskListSections, parseTaskListRoute, placeTaskStatusOverlays, shiftTaskDate,
  taskDateWindow, taskListHref, visibleTaskSelection, type TaskListRoute,
} from '../src/utils/taskLists';
import type { SegmentTask } from '../src/types/tasks';

const today = '2026-11-11';
const tomorrow = '2026-11-12';
const task = (id: string, fields: Partial<SegmentTask> = {}): SegmentTask => ({
  id, title: id, dateId: today, segmentId: '', segmentName: '', status: 'pending',
  createdAt: '2026-11-11T08:00:00Z', ...fields,
});

function sections(search: string, saved: SegmentTask[], projected = saved, dates: string[] = [], route?: TaskListRoute) {
  return makeTaskListSections({
    route: route ?? parseTaskListRoute(search), todayId: today, savedTasks: saved,
    savedIds: new Set(saved.map((task) => task.id)), dayTasks: projected,
    dateWindow: dates, searchIndex: indexTaskSearch(saved),
  });
}

test('dated task links round-trip independently of the day boundary and legacy links keep their scope', () => {
  const dated = parseTaskListRoute('?date=2026-11-12&taskId=rec_study_2026-11-12&search=math&scope=view&priority=2');
  assert.equal(dated.view, 'day');
  assert.equal(dated.scope, 'view');
  assert.deepEqual(parseTaskListRoute(taskListHref(dated).split('?')[1]), dated);
  assert.equal(parseTaskListRoute('goalId=practice').scope, 'all');
  assert.equal(parseTaskListRoute('search=practice').scope, 'all');
  assert.equal(parseTaskListRoute('view=day&date=2026-02-30').view, 'today');
  assert.equal(parseTaskListRoute('view=overdue&status=finished').status, null);
  assert.equal(parseTaskListRoute('view=history&status=pending').status, null);
});

test('tomorrow is relative to the activity day and date windows use local calendar arithmetic', () => {
  const date = activityDateId(new Date(2026, 10, 12, 1, 30), 4);
  assert.equal(date, today);
  assert.equal(shiftTaskDate(date, 1), tomorrow);
  assert.deepEqual(taskDateWindow('2028-02-28', 3), ['2028-02-28', '2028-02-29', '2028-03-01']);
  assert.deepEqual(taskDateWindow('2026-10-31', 3), ['2026-10-31', '2026-11-01', '2026-11-02']);
  assert.equal(shiftTaskDate('9999-12-31', 1), '');
});

test('Upcoming groups saved and projected pending tasks by day without reading finished rows as upcoming work', () => {
  const series = task('read', { recurrence: { type: 'daily' } });
  const saved = [series, task('lab', { dateId: tomorrow }), task('done', { dateId: tomorrow, status: 'finished' })];
  const days = taskDateWindow(tomorrow, 2);
  const projected = projectRecurringTasks(saved, days, today);
  const lists = sections('view=upcoming', saved, projected, days);
  assert.deepEqual(lists.map((section) => section.id), days);
  assert.deepEqual(lists[0].entries.map(({ kind }) => kind).sort(), ['projected', 'saved']);
  assert.equal(lists[1].entries.length, 1);
  assert.equal(lists[0].entries.some(({ task }) => task.id === 'done'), false);
});

test('reopening the last completed row keeps it in its original section until the transition settles', () => {
  const completed = task('done', { status: 'finished' });
  const source = sections('', [completed])[0];
  const pending = sections('', [{ ...completed, status: 'pending' }, task('other')]);
  const visible = limitTaskListSections(pending, 80, new Set());
  const overlays = new Map([[completed.id, { section: source, entry: source.entries[0], index: 0 }]]);
  const during = placeTaskStatusOverlays(visible, overlays, new Set());
  assert.deepEqual(during.map(({ id, entries }) => [id, entries.map(({ task }) => task.id)]), [
    ['pending', ['other']],
    ['finished', ['done']],
  ]);
  assert.deepEqual(placeTaskStatusOverlays(visible, new Map(), new Set()).map(({ id, entries }) => [
    id, entries.map(({ task }) => task.id),
  ]), [['pending', ['done', 'other']]]);
});

test('workspace search, goal, category, priority and status compose on the same result', () => {
  const match = task('lab', { title: 'Lab work', notes: 'Optics', categoryId: 'science', goalId: 'exam', priority: 1 });
  const tasks = [
    match, task('other-goal', { ...match, id: 'other-goal', goalId: 'hobby' }),
    task('old', { ...match, id: 'old', status: 'dropped' }),
    task('low', { ...match, id: 'low', priority: 3 }),
  ];
  const results = sections('search=lab%20optics&goalId=exam&categoryId=science&priority=1&status=pending', tasks);
  assert.deepEqual(results[0].entries.map(({ task }) => task.id), ['lab']);
});

test('panel search uses every term across the task title, notes and tags, including projected tasks', () => {
  const saved = task('revision', { title: 'Revise Optics', notes: 'Ray diagrams', tags: ['Physics'] });
  const projected = task('rec_study_2026-11-12', { title: 'Practise integrals', notes: 'Definite integration' });
  const index = indexTaskSearch([saved]);
  assert.equal(matchesTaskSearch(saved, index, ['optics', 'physics', 'ray']), true);
  assert.equal(matchesTaskSearch(saved, index, ['optics', 'chemistry']), false);
  assert.equal(matchesTaskSearch(projected, index, ['integral', 'definite']), true);
  assert.equal(matchesTaskSearch(projected, index, []), true);
});

test('overdue includes missed plans and deadlines once, while a future plan still appears on its day', () => {
  const tasks = [
    task('missed-plan', { dateId: '2026-11-09' }),
    task('both', { dateId: '2026-11-10', dueDate: '2026-11-09' }),
    task('past-deadline', { dateId: tomorrow, dueDate: '2026-11-10' }),
    task('finished', { dateId: '2026-11-10', status: 'finished' }),
  ];
  assert.deepEqual(new Set(sections('view=overdue', tasks)[0].entries.map(({ task }) => task.id)), new Set(['missed-plan', 'both', 'past-deadline']));
  assert.deepEqual(sections('date=' + tomorrow, tasks, tasks.filter(({ dateId }) => dateId === tomorrow))[0].entries.map(({ task }) => task.id), ['past-deadline']);
});

test('manual order, history, and visible selection use deterministic result order', () => {
  const saved = [
    task('first', { order: 1 }), task('third', { order: 3 }), task('second', { order: 2 }),
    task('old', { status: 'finished', completedAt: '2026-11-10T08:00:00Z' }),
    task('recent', { status: 'finished', completedAt: '2026-11-11T08:00:00Z' }),
  ];
  const todayList = sections('', saved);
  assert.deepEqual(todayList[0].entries.map(({ task }) => task.id), ['first', 'second', 'third']);
  const page = limitTaskListSections(todayList, 2, new Set(['finished']), 2);
  assert.deepEqual(page.flatMap(({ entries }) => entries.map(({ task }) => task.id)), ['third']);
  assert.deepEqual([...visibleTaskSelection(new Set(['first', 'third', 'recent']), new Set(['third']))], ['third']);
  assert.deepEqual(sections('view=history', saved)[0].entries.map(({ task }) => task.id), ['recent', 'old']);
});

test('large Upcoming fixtures project one date window and bound rendered rows', () => {
  const saved = Array.from({ length: 5_000 }, (_, index) => task('task-' + index, {
    dateId: index < 200 ? today : tomorrow,
    ...(index < 200 ? { recurrence: { type: 'daily' } } : {}),
  }));
  const dates = taskDateWindow(tomorrow);
  const projected = projectRecurringTasks(saved, dates, today);
  const groups = sections('view=upcoming', saved, projected, dates);
  assert.equal(groups.length, 14);
  assert.equal(groups[1].entries.length, 200);
  assert.equal(limitTaskListSections(groups, 80, new Set()).flatMap(({ entries }) => entries).length, 80);
  assert.equal(limitTaskListSections(groups, 80, new Set(), 5_000).flatMap(({ entries }) => entries).length, 80);
});

test('manual task order stays consistent across day, upcoming, and search views', () => {
  const saved = [
    task('third-today', { order: 3, scheduledTime: '08:00' }),
    task('first-today', { order: 1, scheduledTime: '18:00' }),
    task('second-today', { order: 2, scheduledTime: '12:00' }),
    task('second-tmr', { dateId: tomorrow, order: 2, scheduledTime: '07:00' }),
    task('first-tmr', { dateId: tomorrow, order: 1, scheduledTime: '20:00' }),
  ];
  assert.deepEqual(
    sections('date=' + today, saved, saved.filter((t) => t.dateId === today))[0].entries.map(({ task }) => task.id),
    ['first-today', 'second-today', 'third-today'],
  );
  assert.deepEqual(
    sections('view=upcoming', saved, saved.filter((t) => t.dateId === tomorrow), [tomorrow])[0].entries.map(({ task }) => task.id),
    ['first-tmr', 'second-tmr'],
  );
  assert.deepEqual(
    sections('scope=all', saved)[0].entries.map(({ task }) => task.id),
    ['first-today', 'second-today', 'third-today', 'first-tmr', 'second-tmr'],
  );
});

test('opening and closing task details on the recurring tab preserves view=recurring', () => {
  const opened = parseTaskListRoute('?view=recurring&taskId=series-1');
  assert.equal(opened.view, 'recurring');
  assert.equal(opened.taskId, 'series-1');
  const hrefWithTask = taskListHref(opened);
  assert.equal(parseTaskListRoute(hrefWithTask.split('?')[1]).view, 'recurring');

  const closed = { ...opened, taskId: '' };
  const hrefClosed = taskListHref(closed);
  const parsedClosed = parseTaskListRoute(hrefClosed.split('?')[1]);
  assert.equal(parsedClosed.view, 'recurring');
  assert.equal(parsedClosed.taskId, '');
});

test('grid subtab route roundtrips cleanly and keeps sections empty for grid rendering', () => {
  const opened = parseTaskListRoute('?view=grid&taskId=t-1');
  assert.equal(opened.view, 'grid');
  assert.equal(opened.taskId, 't-1');
  const href = taskListHref(opened);
  assert.equal(href, '/tasks?view=grid&taskId=t-1');
  assert.deepEqual(sections('view=grid', [task('t-1', { dateId: today })]), []);
});

