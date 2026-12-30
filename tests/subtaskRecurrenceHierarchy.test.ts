// Guard repeating-task/subtask hierarchy integrity across projection, Today/Tasks views, unnesting, and write-time invariants.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  getRecurrenceOccurrenceId,
  parseRecurrenceOccurrenceId,
  projectRecurringTasks,
} from '../src/utils/taskRecurrence';
import { collectTaskHierarchy } from '../src/utils/taskLists';
import { wouldNestCreateCycle } from '../src/utils/taskCommandRules';
import { canAcceptDirectSubtask } from '../src/utils/taskHierarchy';
import type { SegmentTask } from '../src/types/tasks';

function makeTask(id: string, overrides: Partial<SegmentTask> = {}): SegmentTask {
  return {
    id,
    title: id,
    dateId: '2026-12-30',
    status: 'pending',
    segmentId: '',
    segmentName: '',
    createdAt: '2026-12-28T08:00:00Z',
    order: 0,
    ...overrides,
  };
}

/** Mirrors how useTasks builds `todayTasks` (allTasks + getTasksForDate(todayId)). */
function buildTodayTasks(storedTasks: SegmentTask[], todayId: string): SegmentTask[] {
  const allDates = [...new Set(storedTasks.map((t) => t.dateId).filter((id) => Boolean(id) && id !== 'inbox'))];
  const allTasks = projectRecurringTasks(storedTasks, allDates, todayId, false);
  const byId = new Map(allTasks.filter((t) => t.dateId === todayId && !t.isInbox).map((t) => [t.id, t]));
  for (const task of projectRecurringTasks(storedTasks, [todayId], todayId, true)) {
    if (!task.isInbox && task.dateId === todayId) byId.set(task.id, task);
  }
  return [...byId.values()];
}

/** Mirrors how Today filters pending top-level tasks. */
function buildActiveRoots(todayTasks: SegmentTask[]): SegmentTask[] {
  const pending = todayTasks.filter((t) => t.status === 'pending');
  const pendingIds = new Set(pending.map((t) => t.id));
  return pending.filter((t) => !t.parentTaskId || !pendingIds.has(t.parentTaskId));
}

test('nested repeating occurrence never spawns a ghost top-level duplicate or splits Today vs TaskInspectorDrawer', () => {
  const todayId = '2026-12-30';
  const tomorrowId = '2026-12-31';
  const typing = makeTask('typing-id', {
    title: 'Typing',
    dateId: todayId,
    priority: 3,
    recurrence: { type: 'daily' },
    recurrenceSeriesId: 'typing-id',
  });
  const dailyCalcRoot = makeTask('daily-calc-root', {
    title: 'Daily Calculation',
    dateId: '2026-12-28',
    priority: 2,
    recurrence: { type: 'daily' },
    recurrenceSeriesId: 'daily-calc-root',
  });
  // Exact pre-existing shape created when nestTaskAsSubtask stripped recurrence fields from a projected occurrence.
  const nestedOccurrenceId = getRecurrenceOccurrenceId(dailyCalcRoot.id, todayId);
  const nestedDailyCalc = makeTask(nestedOccurrenceId, {
    title: 'Daily Calculation',
    dateId: todayId,
    estimatedMinutes: 20,
    parentTaskId: typing.id,
  });

  const stored = [typing, dailyCalcRoot, nestedDailyCalc];
  const projectedToday = projectRecurringTasks(stored, [todayId], todayId, true);
  const matchingToday = projectedToday.filter((task) => task.id === nestedOccurrenceId);
  assert.equal(matchingToday.length, 1, 'detached occurrence must appear exactly once, never duplicated by a preview');
  assert.equal(matchingToday[0].parentTaskId, typing.id);

  // Today list and TaskInspectorDrawer (allTasks) must agree 100%.
  const todayTasks = buildTodayTasks(stored, todayId);
  const activeRoots = buildActiveRoots(todayTasks);
  assert.deepEqual(activeRoots.map((task) => task.id), [typing.id]);

  const hierarchy = collectTaskHierarchy(todayTasks);
  assert.deepEqual(
    hierarchy.childrenByParentId.get(typing.id)?.map((task) => task.id),
    [nestedOccurrenceId],
  );

  // Tomorrow must continue repeating Daily Calculation independently.
  const tomorrowTasks = projectRecurringTasks(stored, [tomorrowId], todayId, true);
  const tomorrowDailyCalc = tomorrowTasks.find((task) => task.id === getRecurrenceOccurrenceId(dailyCalcRoot.id, tomorrowId));
  assert.ok(tomorrowDailyCalc, 'future occurrences of the source series must keep repeating');
  assert.equal(tomorrowDailyCalc.parentTaskId, undefined);
});

test('projectRecurringTasks never shadows a saved or trashed occurrence with a same-ID preview', () => {
  const todayId = '2026-12-30';
  const root = makeTask('series-root', {
    dateId: '2026-12-28',
    recurrence: { type: 'daily' },
    recurrenceSeriesId: 'series-root',
  });
  const occId = getRecurrenceOccurrenceId(root.id, todayId);

  // Trashed tombstone with matching occurrence ID must never respawn as a ghost preview.
  const trashedOcc = makeTask(occId, {
    dateId: todayId,
    deletedAt: '2026-12-30T09:00:00Z',
  });
  const afterTrash = projectRecurringTasks([root, trashedOcc], [todayId], todayId, true);
  assert.equal(afterTrash.some((task) => task.id === occId), false);

  // Unnested standalone saved occurrence appears once with no duplicate preview.
  const unnestedOcc = makeTask(occId, {
    title: 'Moved out cleanly',
    dateId: todayId,
  });
  const afterUnnest = projectRecurringTasks([root, unnestedOcc], [todayId], todayId, true);
  const matches = afterUnnest.filter((task) => task.id === occId);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].title, 'Moved out cleanly');
  assert.equal(matches[0].parentTaskId, undefined);
});

test('nesting a series root stops future ghost projections even when historical occurrences retain legacy rules', () => {
  const parent = makeTask('parent-task', { dateId: '2026-12-30' });
  const nestedRoot = makeTask('daily-root', {
    title: 'Daily root now subtask',
    dateId: '2026-12-30',
    parentTaskId: parent.id,
    // Recurrence fields cleared when nested under parent-task.
  });
  const historicalOccurrence = makeTask(getRecurrenceOccurrenceId('daily-root', '2026-12-29'), {
    title: 'Daily root historical',
    dateId: '2026-12-29',
    status: 'finished',
    recurrence: { type: 'daily' },
    recurrenceSeriesId: 'daily-root',
  });

  const stored = [parent, nestedRoot, historicalOccurrence];
  const future = projectRecurringTasks(stored, ['2026-12-30', '2026-12-31'], '2026-12-30', true);
  assert.equal(future.some((task) => task.id === getRecurrenceOccurrenceId('daily-root', '2026-12-30')), false);
  assert.equal(future.some((task) => task.id === getRecurrenceOccurrenceId('daily-root', '2026-12-31')), false);

  const history = projectRecurringTasks(stored, ['2026-12-29'], '2026-12-30', true);
  assert.equal(history.some((task) => task.id === historicalOccurrence.id && task.status === 'finished'), true);

  const todayTasks = buildTodayTasks(stored, '2026-12-30');
  assert.deepEqual(buildActiveRoots(todayTasks).map((task) => task.id), [parent.id]);
  assert.deepEqual(
    collectTaskHierarchy(todayTasks).childrenByParentId.get(parent.id)?.map((task) => task.id),
    [nestedRoot.id],
  );
});

test('parseRecurrenceOccurrenceId round-trips encoded series IDs and rejects invalid or subtask IDs', () => {
  const specialSeriesId = 'series:with spaces & 100%';
  const occId = getRecurrenceOccurrenceId(specialSeriesId, '2026-12-30');
  assert.deepEqual(parseRecurrenceOccurrenceId(occId), {
    seriesId: specialSeriesId,
    dateId: '2026-12-30',
  });

  assert.equal(parseRecurrenceOccurrenceId('plain-task-id'), undefined);
  assert.equal(parseRecurrenceOccurrenceId('recsub_rec_a_2026-12-30_child'), undefined);
  assert.equal(parseRecurrenceOccurrenceId('rec_bad_2026-13-45'), undefined);
  assert.equal(parseRecurrenceOccurrenceId('rec_a%2Fb_2026-12-30'), undefined);
  assert.equal(parseRecurrenceOccurrenceId('rec__2026-12-30'), undefined);
  assert.equal(parseRecurrenceOccurrenceId('rec_%E0%A4%A_2026-12-30'), undefined);
});

test('saved parent occurrence keeps its own subtasks without spawning mirrored recsub ghosts', () => {
  const parentRoot = makeTask('routine-root', {
    dateId: '2026-12-28',
    recurrence: { type: 'daily' },
    recurrenceSeriesId: 'routine-root',
  });
  const templateChild = makeTask('routine-child', {
    dateId: '2026-12-28',
    parentTaskId: parentRoot.id,
  });
  const savedTodayParent = makeTask(getRecurrenceOccurrenceId(parentRoot.id, '2026-12-30'), {
    dateId: '2026-12-30',
    recurrence: { type: 'daily' },
    recurrenceSeriesId: parentRoot.id,
  });
  const savedTodayChild = makeTask('custom-child-today', {
    dateId: '2026-12-30',
    parentTaskId: savedTodayParent.id,
  });

  const today = projectRecurringTasks(
    [parentRoot, templateChild, savedTodayParent, savedTodayChild],
    ['2026-12-30'],
    '2026-12-30',
    true,
  );
  assert.equal(today.filter((task) => task.id === savedTodayParent.id).length, 1);
  assert.equal(today.some((task) => task.id.startsWith('recsub_') && task.parentTaskId === savedTodayParent.id), false);
  const hierarchy = collectTaskHierarchy(today);
  assert.deepEqual(hierarchy.childrenByParentId.get(savedTodayParent.id)?.map((t) => t.id), [savedTodayChild.id]);

  // Future unsaved occurrence still mirrors templateChild normally.
  const tomorrow = projectRecurringTasks(
    [parentRoot, templateChild, savedTodayParent, savedTodayChild],
    ['2026-12-31'],
    '2026-12-30',
    true,
  );
  const tomorrowParentId = getRecurrenceOccurrenceId(parentRoot.id, '2026-12-31');
  assert.equal(tomorrow.some((task) => task.id.startsWith('recsub_') && task.parentTaskId === tomorrowParentId), true);
});

test('cycle and nesting depth guards prevent invalid subtask graphs', () => {
  const a = makeTask('a');
  const b = makeTask('b', { parentTaskId: 'a' });
  const c = makeTask('c', { parentTaskId: 'b' });
  const tasks = [a, b, c];

  assert.equal(wouldNestCreateCycle(tasks, 'a', 'a'), true);
  assert.equal(wouldNestCreateCycle(tasks, 'a', 'b'), true);
  assert.equal(wouldNestCreateCycle(tasks, 'a', 'c'), true);
  assert.equal(wouldNestCreateCycle(tasks, 'c', 'a'), false);
  assert.equal(canAcceptDirectSubtask(a), true);
  assert.equal(canAcceptDirectSubtask(b), false);
});

test('useTasks, taskCommands, TaskRowBody, and Today wire subtask materialization and atomic slot suppression', () => {
  const useTasks = readFileSync('src/hooks/useTasks.ts', 'utf8');
  const taskCommands = readFileSync('src/utils/taskCommands.ts', 'utf8');
  const rowBody = readFileSync('src/components/tasks/TaskRowBody.tsx', 'utf8');
  const home = readFileSync('src/pages/home.tsx', 'utf8');

  // Shared occurrence ID parser.
  assert.match(taskCommands, /return parseRecurrenceOccurrenceId\(taskId\);/);

  // addTask and nestTaskAsSubtask both materialize projected repeating parents.
  const materializeMatches = useTasks.match(/persistProjectedTask\(commandContext,\s*(?:task\.parentTaskId|parentId)\)/g) ?? [];
  assert.equal(materializeMatches.length, 2);

  // nestTaskAsSubtask records detached occurrence slot in sourceRoot.recurrencePurgedDates and disables captureOccurrenceEdits.
  assert.match(useTasks, /recurrencePurgedDates:\s*\[\.\.\.existingPurged,\s*childProjection\.dateId\]\.sort\(\)/);
  assert.match(useTasks, /captureOccurrenceEdits:\s*false/);

  // Subtasks open by default and Today filters nested children out of active roots while passing childTasks.
  assert.match(rowBody, /const \[subtasksOpen, setSubtasksOpen\] = useState\(true\);/);
  assert.match(home, /return pending\.filter\(\(t\) => !t\.parentTaskId \|\| !pendingIds\.has\(t\.parentTaskId\)\);/);
  assert.match(home, /childTasks=\{todayHierarchy\.childrenByParentId\.get\(task\.id\)\}/);
});
