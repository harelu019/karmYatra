import test from 'node:test';
import assert from 'node:assert/strict';
import { activityDateId } from '../src/utils/activityDay';
import { parseDateToken } from '../src/utils/captureParser';
import { nextProgressiveCount } from '../src/hooks/useProgressiveRenderCount';
import { projectRecurringTasks } from '../src/utils/taskRecurrence';
import { taskMoveFields, planPriorityPromotionOrder, wouldNestCreateCycle } from '../src/utils/taskCommandRules';
import {
  collectTaskHierarchy,
  formatTaskDate, indexTaskSearch, invertTaskSelectionStep, matchesTaskSearch, limitTaskListSections, makeTaskListSections, parseTaskListRoute, placeTaskStatusOverlays, shiftTaskDate,
  sortTasksWithTopPriorities, taskDateWindow, taskListHref, toggleSingleTaskSelection, UNCATEGORIZED_FILTER, visibleTaskSelection, type TaskListRoute,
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

test('all view displays unscheduled and scheduled tasks with multi-category, priority, schedule, and repeat filters', () => {
  const saved: SegmentTask[] = [
    task('u-work', { dateId: 'inbox', isInbox: true, categoryId: 'work', priority: 1 }),
    task('u-study', { dateId: 'inbox', isInbox: true, categoryId: 'study', priority: 2 }),
    task('u-none', { dateId: 'inbox', isInbox: true }),
    task('s-timed', { dateId: tomorrow, categoryId: 'work', scheduledTime: '09:30', priority: 1 }),
    task('s-untimed-repeat', { dateId: tomorrow, categoryId: 'study', recurrence: { type: 'daily' }, priority: 3 }),
    task('done-inbox', { dateId: 'inbox', isInbox: true, status: 'finished', completedAt: '2026-11-11T09:00:00Z' }),
  ];

  // Unfiltered All view groups Pending Unscheduled -> Scheduled -> Completed
  const baseSections = sections('view=all', saved);
  assert.deepEqual(
    baseSections.map((s) => [s.id, s.entries.map(({ task }) => task.id)]),
    [
      ['unscheduled', ['u-none', 'u-study', 'u-work']],
      ['scheduled', ['s-timed', 's-untimed-repeat']],
      ['finished', ['done-inbox']],
    ],
  );

  // Multi-category (work + study) + unscheduled + pending + non-repeating compose cleanly
  const unscheduledWorkOrStudy = sections(
    `view=all&categories=work,study&schedule=unscheduled&repeat=non_repeating&status=pending`,
    saved,
  );
  assert.deepEqual(
    unscheduledWorkOrStudy.flatMap((s) => s.entries.map(({ task }) => task.id)),
    ['u-study', 'u-work'],
  );

  // Uncategorized filter + schedule=unscheduled finds only category-less unscheduled task
  const uncategorized = sections(
    `view=all&categoryId=${UNCATEGORIZED_FILTER}&schedule=unscheduled&status=pending`,
    saved,
  );
  assert.deepEqual(uncategorized[0].entries.map(({ task }) => task.id), ['u-none']);

  // Non-repeating filter excludes daily recurring tasks, timed filter requires scheduledTime
  assert.deepEqual(
    sections('view=all&repeat=non_repeating&schedule=timed', saved)[0].entries.map(({ task }) => task.id),
    ['s-timed'],
  );
  assert.deepEqual(
    sections('view=all&repeat=repeating', saved)[0].entries.map(({ task }) => task.id),
    ['s-untimed-repeat'],
  );

  // Multi-filter URL roundtrips cleanly
  const multiRoute = parseTaskListRoute('?view=all&categories=work,study&priorities=1,3&schedule=untimed&repeat=non_repeating&status=pending');
  assert.deepEqual(multiRoute.categoryIds, ['work', 'study']);
  assert.deepEqual(multiRoute.priorities, [1, 3]);
  assert.equal(multiRoute.schedule, 'untimed');
  assert.equal(multiRoute.repeat, 'non_repeating');
  assert.deepEqual(parseTaskListRoute(taskListHref(multiRoute).split('?')[1]), multiRoute);
});

test('unscheduled capture tokens, date formatting, and inbox move rules support plan-later workflows', () => {
  assert.equal(formatTaskDate('inbox'), 'Unscheduled');
  assert.deepEqual(parseDateToken('@later', new Date(2026, 10, 11)), { dateId: 'inbox', display: 'Plan later' });
  assert.deepEqual(parseDateToken('@inbox', new Date(2026, 10, 11)), { dateId: 'inbox', display: 'Plan later' });
  assert.equal(parseDateToken('@10-12-26', new Date(2026, 10, 11))?.dateId, '2026-12-10');
  assert.equal(parseDateToken('@10-12-2026', new Date(2026, 10, 11))?.dateId, '2026-12-10');
  assert.equal(parseDateToken('@31-02-26', new Date(2026, 10, 11)), null);

  const scheduled = task('scheduled-1', { dateId: today, scheduledTime: '10:00', segmentId: 'seg-1', segmentName: 'Morning' });
  const toInboxPatch = taskMoveFields(scheduled, 'inbox', [], [], false, true);
  assert.equal(toInboxPatch.dateId, 'inbox');
  assert.equal(toInboxPatch.isInbox, true);
  assert.equal(toInboxPatch.scheduledTime, undefined);
  assert.equal(toInboxPatch.segmentId, '');

  const unscheduled = task('inbox-1', { dateId: 'inbox', isInbox: true });
  const plannedPatch = taskMoveFields(unscheduled, tomorrow, [], [], false, false);
  assert.equal(plannedPatch.dateId, tomorrow);
  assert.equal(plannedPatch.isInbox, false);
  assert.equal(plannedPatch.originalDateId, tomorrow);
  assert.equal(plannedPatch.rescheduleCount, undefined);

  const repeatRootToInbox = taskMoveFields(
    task('repeat-1', { recurrence: { type: 'daily' }, recurrenceDateId: today, recurrenceException: true }),
    'inbox',
    [],
    [],
    false,
    false,
  );
  assert.equal(repeatRootToInbox.dateId, 'inbox');
  assert.equal(repeatRootToInbox.isInbox, true);
  assert.equal(repeatRootToInbox.recurrenceDateId, undefined);
  assert.equal(repeatRootToInbox.recurrenceException, undefined);

  assert.throws(
    () => taskMoveFields(
      task('repeat-child', { recurrence: { type: 'daily' }, recurrenceSeriesId: 'repeat-series-root' }),
      'inbox',
      [],
      [],
      false,
      false,
    ),
    /Move the series from Recurring tasks/,
  );
});

test('duration filter buckets compose cleanly in All view and nextProgressiveCount bounds frame batches', () => {
  const saved: SegmentTask[] = [
    task('t-quick', { dateId: 'inbox', isInbox: true, estimatedMinutes: 10 }),
    task('t-med', { dateId: 'inbox', isInbox: true, estimatedMinutes: 30 }),
    task('t-deep', { dateId: today, estimatedMinutes: 90 }),
    task('t-none', { dateId: today }),
  ];

  assert.deepEqual(sections('view=all&duration=quick', saved)[0].entries.map(({ task }) => task.id), ['t-quick']);
  assert.deepEqual(sections('view=all&duration=medium', saved)[0].entries.map(({ task }) => task.id), ['t-med']);
  assert.deepEqual(sections('view=all&duration=deep', saved)[0].entries.map(({ task }) => task.id), ['t-deep']);
  assert.deepEqual(sections('view=all&duration=unestimated', saved)[0].entries.map(({ task }) => task.id), ['t-none']);

  assert.equal(nextProgressiveCount(24, 80, 28), 52);
  assert.equal(nextProgressiveCount(52, 80, 28), 80);
  assert.equal(nextProgressiveCount(80, 80, 28), 80);
  assert.equal(nextProgressiveCount(24, 0, 28), 0);
});

test('sort directions, new sort modes, tags, due status, and custom estimate range compose accurately', () => {
  const saved: SegmentTask[] = [
    task('t-a', {
      title: 'Alpha task',
      order: 1,
      priority: 1,
      estimatedMinutes: 15,
      dueDate: '2026-11-10', // overdue relative to today (2026-11-11)
      tags: ['Urgent', 'Physics'],
      createdAt: '2026-11-01T08:00:00Z',
    }),
    task('t-b', {
      title: 'Beta task',
      order: 2,
      priority: 3,
      estimatedMinutes: 50,
      dueDate: today,
      tags: ['Deep'],
      createdAt: '2026-11-03T08:00:00Z',
    }),
    task('t-c', {
      title: 'Gamma task',
      order: 3,
      dueDate: tomorrow,
      tags: ['urgent'],
      createdAt: '2026-11-02T08:00:00Z',
    }),
    task('t-d', {
      title: 'Delta task',
      order: 4,
      estimatedMinutes: 30,
      createdAt: '2026-11-04T08:00:00Z',
    }),
  ];

  // Reversed default order
  assert.deepEqual(
    sections('sort=default&dir=desc', saved)[0].entries.map(({ task }) => task.id),
    ['t-d', 't-c', 't-b', 't-a'],
  );

  // Estimate sort asc & desc keep unestimated (t-c) at the bottom in both directions
  assert.deepEqual(
    sections('sort=estimate&dir=asc', saved)[0].entries.map(({ task }) => task.id),
    ['t-a', 't-d', 't-b', 't-c'],
  );
  assert.deepEqual(
    sections('sort=estimate&dir=desc', saved)[0].entries.map(({ task }) => task.id),
    ['t-b', 't-d', 't-a', 't-c'],
  );

  // Due date sort asc & desc keep no-due (t-d) at the bottom
  assert.deepEqual(
    sections('sort=dueDate&dir=asc', saved)[0].entries.map(({ task }) => task.id),
    ['t-a', 't-b', 't-c', 't-d'],
  );
  assert.deepEqual(
    sections('sort=dueDate&dir=desc', saved)[0].entries.map(({ task }) => task.id),
    ['t-c', 't-b', 't-a', 't-d'],
  );

  // Created date sort desc
  assert.deepEqual(
    sections('sort=createdAt&dir=desc', saved)[0].entries.map(({ task }) => task.id),
    ['t-d', 't-b', 't-c', 't-a'],
  );

  // Custom estimate range filters
  assert.deepEqual(
    sections('estMin=20&estMax=55', saved)[0].entries.map(({ task }) => task.id),
    ['t-b', 't-d'],
  );
  assert.deepEqual(
    sections('estMin=0&estMax=20', saved)[0].entries.map(({ task }) => task.id),
    ['t-a', 't-c'],
  );
  assert.deepEqual(sections('estMin=60&estMax=20', saved), []);

  // Multi-tag matching (case-insensitive)
  assert.deepEqual(
    sections('tags=urgent', saved)[0].entries.map(({ task }) => task.id),
    ['t-a', 't-c'],
  );

  // Due status filters
  assert.deepEqual(sections('due=overdue', saved)[0].entries.map(({ task }) => task.id), ['t-a']);
  assert.deepEqual(sections('due=due_today', saved)[0].entries.map(({ task }) => task.id), ['t-b']);
  assert.deepEqual(sections('due=due_upcoming', saved)[0].entries.map(({ task }) => task.id), ['t-c']);
  assert.deepEqual(sections('due=no_due', saved)[0].entries.map(({ task }) => task.id), ['t-d']);
  assert.deepEqual(sections('due=has_due', saved)[0].entries.map(({ task }) => task.id), ['t-a', 't-b', 't-c']);

  // Route URL roundtrip preserves new params cleanly
  const route = parseTaskListRoute('?view=all&tags=Urgent,Physics&due=overdue&estMin=15&estMax=45&sort=estimate&dir=desc');
  assert.deepEqual(route.tags, ['Urgent', 'Physics']);
  assert.equal(route.due, 'overdue');
  assert.equal(route.estimateMin, 15);
  assert.equal(route.estimateMax, 45);
  assert.equal(route.sort, 'estimate');
  assert.equal(route.sortDir, 'desc');
  assert.deepEqual(parseTaskListRoute(taskListHref(route).split('?')[1]), route);
});

test('priority promotion updates persisted order once without overriding manual order at render time, and parentTaskId subtasks group cleanly', () => {
  const items = [
    task('a', { order: 1 }),
    task('b', { order: 2 }),
    task('c', { order: 3 }),
    task('done', { order: 4, status: 'finished' }),
  ];
  assert.deepEqual(
    sortTasksWithTopPriorities(items, ['c', 'done', 'b'], true).map((t) => t.id),
    ['c', 'b', 'a', 'done'],
  );
  assert.deepEqual(
    sortTasksWithTopPriorities(items, ['c', 'b'], false).map((t) => t.id),
    ['a', 'b', 'c', 'done'],
  );

  // One-time priority promotion moves `c` ahead of `a`/`b`, while finished items stay excluded.
  const promoted = planPriorityPromotionOrder(items, ['c', 'done']);
  assert.deepEqual(
    promoted.get('c'),
    { order: 1 },
  );
  assert.deepEqual(
    promoted.get('a'),
    { order: 2 },
  );
  assert.deepEqual(
    promoted.get('b'),
    { order: 3 },
  );
  assert.equal(promoted.has('done'), false);

  // Even when a task is in topPrioritiesByDate, render-time section sorting respects manual `order` so users stay free to drag anywhere.
  const todayAndTomorrow = [
    task('t1', { order: 1, dateId: today }),
    task('t2', { order: 2, dateId: today }),
    task('tm1', { order: 1, dateId: tomorrow }),
    task('tm2', { order: 2, dateId: tomorrow }),
  ];
  const prioritiesByDate = new Map<string, readonly string[]>([
    [today, ['t2']],
    [tomorrow, ['tm2']],
  ]);
  const upcomingSections = makeTaskListSections({
    route: parseTaskListRoute('view=upcoming'),
    todayId: today,
    savedTasks: todayAndTomorrow,
    savedIds: new Set(todayAndTomorrow.map((t) => t.id)),
    dayTasks: todayAndTomorrow.filter((t) => t.dateId === tomorrow),
    dateWindow: [tomorrow],
    searchIndex: indexTaskSearch(todayAndTomorrow),
    topPrioritiesByDate: prioritiesByDate,
  });
  assert.deepEqual(
    upcomingSections[0].entries.map(({ task }) => task.id),
    ['tm1', 'tm2'],
  );

  // Subtask hierarchy deduplicates children sharing a bucket, reveals orphans when parent is filtered out, and blocks cycles.
  const parent = task('p1', { order: 1, title: 'Ship launch' });
  const child = task('c1', { order: 2, title: 'Write changelog', parentTaskId: 'p1', dateId: today });
  const filteredChild = task('c2', { order: 3, title: 'QA edge cases', parentTaskId: 'missing-parent', dateId: today });
  const hierarchy = collectTaskHierarchy([parent, child, filteredChild]);
  assert.deepEqual(hierarchy.childrenByParentId.get('p1')?.map((t) => t.id), ['c1']);
  assert.equal(hierarchy.childSearchTextByParentId.get('p1')?.includes('write changelog'), true);

  const groupedSections = makeTaskListSections({
    route: parseTaskListRoute('view=today'),
    todayId: today,
    savedTasks: [parent, child, filteredChild],
    savedIds: new Set(['p1', 'c1', 'c2']),
    dayTasks: [parent, child, filteredChild],
    dateWindow: [],
    searchIndex: indexTaskSearch([parent, child, filteredChild]),
    childSearchTextByParentId: hierarchy.childSearchTextByParentId,
  });
  assert.deepEqual(groupedSections[0].entries.map(({ task }) => task.id), ['p1', 'c2']);
  assert.equal(wouldNestCreateCycle([parent, child], 'p1', 'c1'), true);
  assert.equal(wouldNestCreateCycle([parent, child], 'p1', 'p1'), true);
  assert.equal(wouldNestCreateCycle([parent, child, filteredChild], 'c2', 'p1'), false);
});

test('Shift tap toggle and Shift+Arrow selection sweep invert states cleanly and reverse on overshoot', () => {
  const s1 = toggleSingleTaskSelection(new Set(), 'a', 2);
  assert.deepEqual([...s1], ['a']);
  const s2 = toggleSingleTaskSelection(s1, 'b', 2);
  assert.deepEqual([...s2], ['a', 'b']);
  const capped = toggleSingleTaskSelection(s2, 'c', 2);
  assert.deepEqual([...capped], ['a', 'b']);
  const toggledOff = toggleSingleTaskSelection(s2, 'a', 2);
  assert.deepEqual([...toggledOff], ['b']);

  const order = ['a', 'b', 'c', 'd'];
  // Start sweep from unselected 'a' -> 'b' (adds both 'a' and 'b', anchor stays 'a')
  const step1 = invertTaskSelectionStep(order, undefined, 'a', 'b', new Set());
  assert.ok(step1);
  assert.equal(step1.anchor, 'a');
  assert.deepEqual([...step1.selected], ['a', 'b']);

  // Continue forward to 'c' -> selects 'c'
  const step2 = invertTaskSelectionStep(order, step1.anchor, 'b', 'c', step1.selected);
  assert.ok(step2);
  assert.equal(step2.anchor, 'a');
  assert.deepEqual([...step2.selected], ['a', 'b', 'c']);

  // Overshoot reversal back to 'b' -> deselects 'c' cleanly
  const reverse = invertTaskSelectionStep(order, step2.anchor, 'c', 'b', step2.selected);
  assert.ok(reverse);
  assert.equal(reverse.anchor, 'a');
  assert.deepEqual([...reverse.selected], ['a', 'b']);

  // Sweep crossing an already-selected item inverts its state
  const mixed = invertTaskSelectionStep(order, undefined, 'a', 'b', new Set(['b']));
  assert.ok(mixed);
  assert.deepEqual([...mixed.selected], ['a']);

  // Identical or unknown bounds are ignored
  assert.equal(invertTaskSelectionStep(order, undefined, 'missing', 'c', new Set()), undefined);
  assert.equal(invertTaskSelectionStep(order, undefined, 'a', 'a', new Set()), undefined);
});


