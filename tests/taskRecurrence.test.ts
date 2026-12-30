import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findMissingRecurringOccurrencesForToday, getEffectiveTaskRecurrence, getNextRecurringOccurrence, getRecurrenceOccurrenceId,
  getRecurrenceSubtaskId, getRecurringSeriesHistory, getRecurringSeriesPreview, getRecurringSeriesSummaries,
  isActivelyRepeatingTask, previewRecurringSeriesChange, projectRecurringTasks, recurrenceIndex, replaceRecurringSeriesRules,
} from '../src/utils/taskRecurrence';
import { validateBackup } from '../src/utils/backupValidation';
import type { SegmentTask } from '../src/types/tasks';

const root: SegmentTask = {
  id: 'daily', title: 'Study', dateId: '2026-11-02', status: 'finished',
  segmentId: '', segmentName: '', createdAt: '2026-11-02T08:00:00Z',
  completedAt: '2026-11-02T09:00:00Z', actualMinutes: 45,
  completionDates: ['2026-11-02T09:00:00Z'],
  subtasks: [{ id: 'one', title: 'Read', completed: true }],
  recurrence: { type: 'daily' }, scheduledTime: '10:00',
};
test('previews future dates with independent status and no copied completion history', () => {
  const tasks = projectRecurringTasks([root], ['2026-11-02', '2026-11-03', '2026-11-04'], '2026-11-02');
  assert.equal(tasks.length, 3);
  assert.equal(tasks[0], root);
  for (const task of tasks.slice(1)) {
    assert.equal(task.status, 'pending');
    assert.equal(task.completedAt, undefined);
    assert.equal(task.completionDates, undefined);
    assert.equal(task.actualMinutes, undefined);
    assert.equal(task.subtasks, undefined);
    assert.equal(task.scheduledTime, '10:00');
  }
});

test('projected repeats resolve a template for their own day without carrying a previous segment ID', () => {
  const source = { ...root, segmentId: 'prior-block', segmentName: 'Morning', linkedTemplateId: 'template', linkedTemplateName: 'Morning', resolved: true };
  const [projected] = projectRecurringTasks([source], ['2026-11-03'], '2026-11-02');
  assert.equal(projected.segmentId, '');
  assert.equal(projected.segmentName, '');
  assert.equal(projected.linkedTemplateId, 'template');
  assert.equal(projected.resolved, false);
});
test('saved finished and dropped occurrences override previews without duplication', () => {
  const finished = { ...root, id: getRecurrenceOccurrenceId(root.id, '2026-11-03'), dateId: '2026-11-03', recurrence: { type: 'daily' as const, parentSeriesId: root.id } };
  const dropped = { ...finished, id: getRecurrenceOccurrenceId(root.id, '2026-11-04'), dateId: '2026-11-04', status: 'dropped' as const };
  const tasks = projectRecurringTasks([root, finished, dropped], ['2026-11-03', '2026-11-04', '2026-11-05'], '2026-11-02');
  assert.deepEqual(tasks.map((task) => task.status), ['finished', 'dropped', 'pending']);
});
test('weekdays, specific days and interval previews follow their rule', () => {
  const dates = ['2026-11-06', '2026-11-07', '2026-11-08', '2026-11-09'];
  for (const [recurrence, expected] of [
    [{ type: 'weekdays' as const }, ['2026-11-06', '2026-11-09']],
    [{ type: 'specific_days' as const, daysOfWeek: [1, 5] }, ['2026-11-06', '2026-11-09']],
    [{ type: 'interval' as const, intervalDays: 2 }, ['2026-11-06', '2026-11-08']],
  ] satisfies [NonNullable<SegmentTask['recurrence']>, string[]][]) {
    assert.deepEqual(projectRecurringTasks([{ ...root, recurrence }], dates, '2026-11-02').map((task) => task.dateId), expected);
  }
});
test('limits count from the first occurrence even when jumping to a later month', () => {
  const limited = { ...root, recurrence: { type: 'daily' as const, endsAfterOccurrences: 3 } };
  assert.equal(projectRecurringTasks([limited], ['2026-11-04', '2026-11-05', '2026-12-01'], '2026-11-02').length, 1);
  const endDated = { ...root, recurrence: { type: 'daily' as const, endsOnDate: '2026-11-04' } };
  assert.equal(projectRecurringTasks([endDated], ['2026-11-04', '2026-11-05'], '2026-11-02').length, 1);
});
test('moving an occurrence does not recreate its original slot or duplicate its destination', () => {
  const moved = { ...root, id: getRecurrenceOccurrenceId(root.id, '2026-11-03'), dateId: '2026-11-05', recurrence: { type: 'daily' as const, parentSeriesId: root.id } };
  assert.deepEqual(projectRecurringTasks([root, moved], ['2026-11-03', '2026-11-05'], '2026-11-02'), [moved]);
});
test('viewing past dates never invents completion history or missing past tasks', () => {
  assert.deepEqual(projectRecurringTasks([root], ['2026-11-03'], '2026-11-10'), []);
  assert.deepEqual(projectRecurringTasks([root], ['2026-11-02'], '2026-11-10'), [root]);
});
test('carrying the first occurrence keeps the interval anchor and does not respawn the carried day', () => {
  const carried = { ...root, dateId: '2026-11-03', recurrenceDateId: '2026-11-02', recurrence: { type: 'interval' as const, intervalDays: 2 } };
  const tasks = projectRecurringTasks([carried], ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05'], '2026-11-02');
  assert.deepEqual(tasks.map((task) => task.dateId), ['2026-11-03', '2026-11-04']);
  assert.deepEqual(findMissingRecurringOccurrencesForToday([carried], '2026-11-02'), []);
});
test('today synchronisation treats dropped occurrences as existing and observes calendar limits', () => {
  const dropped = { ...root, status: 'dropped' as const };
  assert.deepEqual(findMissingRecurringOccurrencesForToday([dropped], root.dateId), []);
  const expired = { ...root, recurrence: { type: 'daily' as const, endsAfterOccurrences: 2 } };
  assert.equal(findMissingRecurringOccurrencesForToday([expired], '2026-11-03').length, 1);
  assert.equal(findMissingRecurringOccurrencesForToday([expired], '2026-11-04').length, 0);
});
test('repeat policies stop future previews without hiding completed history', () => {
  const master = { ...root, recurrenceRules: [{ fromDate: '2026-11-02', rule: { type: 'daily' as const } }, { fromDate: '2026-11-05', rule: null }] };
  const completed = { ...root, id: getRecurrenceOccurrenceId(root.id, '2026-11-06'), dateId: '2026-11-06', recurrenceSeriesId: root.id };
  const pending = { ...completed, id: getRecurrenceOccurrenceId(root.id, '2026-11-07'), dateId: '2026-11-07', status: 'pending' as const };
  const tasks = projectRecurringTasks([master, completed, pending], ['2026-11-04', '2026-11-06', '2026-11-07', '2026-11-08'], '2026-11-02');
  assert.deepEqual(tasks.map((task) => [task.dateId, task.status]), [['2026-11-04', 'pending'], ['2026-11-06', 'finished']]);
});
test('future repeat changes establish a new interval anchor and preserve occurrence exceptions', () => {
  const master = { ...root, recurrenceRules: [{ fromDate: '2026-11-02', rule: { type: 'daily' as const } }, { fromDate: '2026-11-05', rule: { type: 'interval' as const, intervalDays: 3 } }] };
  const exception = { ...root, id: getRecurrenceOccurrenceId(root.id, '2026-11-06'), dateId: '2026-11-06', recurrenceSeriesId: root.id, recurrenceException: true, status: 'pending' as const };
  assert.deepEqual(projectRecurringTasks([master, exception], ['2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08'], '2026-11-02').map((task) => task.dateId), ['2026-11-04', '2026-11-05', '2026-11-06', '2026-11-08']);
});
test('trashed occurrences remain tombstones and never copy deletion to future repeats', () => {
  const deleted = { ...root, deletedAt: '2026-11-02T10:00:00Z' };
  const result = projectRecurringTasks([deleted], ['2026-11-02', '2026-11-03'], '2026-11-02');
  assert.equal(result.length, 1);
  assert.equal(result[0].dateId, '2026-11-03');
  assert.equal(result[0].deletedAt, undefined);
  assert.equal(projectRecurringTasks([deleted], ['2026-11-03'], '2026-11-02', false).length, 0);
});
test('previews reuse indexed results and invalidate for a changed task snapshot', () => {
  const source = [root];
  const first = projectRecurringTasks(source, ['2026-11-03'], '2026-11-02');
  assert.equal(projectRecurringTasks(source, ['2026-11-03'], '2026-11-02'), first);
  assert.notEqual(projectRecurringTasks([...source], ['2026-11-03'], '2026-11-02'), first);
  assert.equal(recurrenceIndex('2026-11-02', '2036-11-02', { type: 'daily' }), 3653);
  assert.equal(recurrenceIndex('2026-11-02', '2026-11-09', { type: 'weekdays' }), 5);
  assert.equal(recurrenceIndex('2026-11-02', '2026-11-08', { type: 'weekdays' }), -1);
});
test('a canceled future task stays canceled after its date passes, while prior history remains', () => {
  const master = { ...root, recurrenceRules: [{ fromDate: root.dateId, rule: null, preserveBeforeDate: '2026-11-05' }] };
  const previous = { ...root, id: getRecurrenceOccurrenceId(root.id, '2026-11-03'), dateId: '2026-11-03', recurrenceSeriesId: root.id, status: 'pending' as const };
  const canceled = { ...previous, id: getRecurrenceOccurrenceId(root.id, '2026-11-07'), dateId: '2026-11-07' };
  assert.deepEqual(projectRecurringTasks([master, previous, canceled], ['2026-11-03', '2026-11-07'], '2026-11-10').map((task) => task.id), [previous.id]);
});

function savedOccurrence(slot: string, patch: Partial<SegmentTask> = {}): SegmentTask {
  return {
    ...root, id: getRecurrenceOccurrenceId(root.id, slot), dateId: slot, recurrenceDateId: slot,
    recurrenceSeriesId: root.id, status: 'pending', completedAt: null, ...patch,
  };
}

test('series summaries and date browsing share upcoming slots and saved exception history', () => {
  const today = '2026-11-03';
  const master = { ...root, recurrenceRules: [
    { fromDate: root.dateId, rule: { type: 'daily' as const } },
    { fromDate: '2026-11-06', rule: { type: 'weekdays' as const }, preserveBeforeDate: today },
  ] };
  const tasks = [
    master,
    savedOccurrence(today, { status: 'dropped' }),
    savedOccurrence('2026-11-04', { dateId: '2026-11-08' }),
    savedOccurrence('2026-11-05', { deletedAt: '2026-11-04T10:00:00Z' }),
    savedOccurrence('2026-11-07'),
  ];
  const [summary] = getRecurringSeriesSummaries(tasks, today);
  assert.equal(summary.root.id, root.id);
  assert.equal(summary.ended, false);
  assert.equal(summary.rule?.type, 'weekdays');
  assert.equal(summary.next?.task.dateId, '2026-11-06');
  const preview = getRecurringSeriesPreview(tasks, root.id, today, 3);
  assert.deepEqual(preview.map(({ task, projected }) => [task.dateId, projected]), [
    ['2026-11-06', true], ['2026-11-08', false], ['2026-11-09', true],
  ]);
  assert.deepEqual(projectRecurringTasks(tasks, preview.map(({ task }) => task.dateId), today), preview.map(({ task }) => task));
  assert.deepEqual(getRecurringSeriesHistory(tasks, root.id, today).map(({ state, moved }) => [state, moved]), [
    ['pending', true], ['canceled', false], ['trashed', false], ['dropped', false], ['completed', false],
  ]);
});

test('a moved occurrence owns its destination even after it is skipped', () => {
  const original = '2026-11-04';
  const destination = '2026-11-05';
  const moved = savedOccurrence(original, { dateId: destination });
  const native = savedOccurrence(destination);
  for (const task of [moved, { ...moved, status: 'dropped' as const }]) {
    const tasks = [native, root, task];
    assert.deepEqual(projectRecurringTasks(tasks, [original, destination], original), [task]);
    assert.equal(getRecurringSeriesHistory(tasks, root.id, original).find(({ task }) => task.id === native.id)?.state, 'overlapping');
  }
});

test('a carry that keeps both preserves the regular occurrence in every schedule surface', () => {
  const original = '2026-11-04';
  const destination = '2026-11-05';
  const carriedRoot = { ...root, dateId: destination, recurrenceDateId: root.dateId, recurrenceCarry: 'keep' as const };
  const carried = savedOccurrence(original, { dateId: destination, recurrenceCarry: 'keep' });
  const regular = savedOccurrence(destination);
  const projected = projectRecurringTasks([carried, carriedRoot], [original, destination], original);
  assert.deepEqual(projected.map(task => task.id), [carried.id, root.id, regular.id]);
  assert.equal(projected[2].recurrenceCarry, undefined);
  const preview = getRecurringSeriesPreview([carriedRoot, carried], root.id, destination, 4);
  assert.deepEqual(preview.map(({ task, projected }) => [task.dateId, projected]), [
    [destination, false], [destination, true], ['2026-11-06', true], ['2026-11-07', true],
  ]);
  const history = getRecurringSeriesHistory([regular, carried, carriedRoot], root.id, original);
  assert.deepEqual(Object.fromEntries(history.map(({ task, state }) => [task.id, state])), {
    [regular.id]: 'pending', [carried.id]: 'pending', [carriedRoot.id]: 'completed',
  });
});

test('a replacement carry does not rewrite completed or dropped regular history', () => {
  const destination = '2026-11-05';
  const carried = savedOccurrence('2026-11-04', { dateId: destination, recurrenceCarry: 'replace' });
  for (const status of ['finished', 'dropped'] as const) {
    const regular = savedOccurrence(destination, { status });
    assert.deepEqual(projectRecurringTasks([root, carried, regular], [destination], destination), [carried, regular]);
  }
});

test('a series can end while keeping saved tasks and a moved exception visible', () => {
  const today = '2026-11-05';
  const master = { ...root, recurrenceRules: [
    { fromDate: root.dateId, rule: { type: 'daily' as const } },
    { fromDate: today, rule: null, preserveBeforeDate: today },
  ] };
  const current = savedOccurrence(today);
  const canceled = savedOccurrence('2026-11-06');
  const moved = savedOccurrence('2026-11-07', { dateId: '2026-11-10' });
  const tasks = [master, current, canceled, moved];
  const [summary] = getRecurringSeriesSummaries(tasks, today);
  assert.equal(summary.ended, true);
  assert.equal(summary.endedOn, today);
  assert.equal(summary.next?.task.id, current.id);
  assert.deepEqual(getRecurringSeriesPreview(tasks, root.id, today).map(({ task }) => task.id), [current.id, moved.id]);
});

test('the next repeat jumps across inactive rules and interval gaps without a fixed date horizon', () => {
  const first = '2080-02-29';
  const master = { ...root, recurrenceRules: [
    { fromDate: root.dateId, rule: null },
    { fromDate: first, rule: { type: 'interval' as const, intervalDays: 365, endsAfterOccurrences: 2 } },
  ] };
  const tasks = [master, savedOccurrence(first, { status: 'finished' })];
  const next = getNextRecurringOccurrence(tasks, root.id, '2026-11-03', '2026-11-03');
  assert.equal(next?.dateId, '2081-02-28');
  assert.deepEqual(next, projectRecurringTasks(tasks, ['2081-02-28'], '2026-11-03')[0]);
  assert.equal(getNextRecurringOccurrence(tasks, root.id, '2081-03-01', '2026-11-03'), undefined);
  assert.deepEqual(projectRecurringTasks([master], [first], root.dateId), projectRecurringTasks([{ ...master }], [first], root.dateId));
});

test('a scoped change previews schedule changes and retains finished or trashed roots as anchors', () => {
  const today = '2026-11-05';
  const anchor = { ...root, deletedAt: '2026-11-04T10:00:00Z' };
  const effective = '2026-11-07';
  const native = savedOccurrence('2026-11-08');
  const exception = savedOccurrence('2026-11-09', { recurrenceException: true });
  const tasks = [native, anchor, exception];
  const rule = { type: 'interval' as const, intervalDays: 3 };
  const impact = previewRecurringSeriesChange(tasks, root.id, rule, effective, today);
  assert.equal(impact?.hidden, 1);
  assert.equal(impact?.restored, 0);
  assert.deepEqual(impact?.upcoming.map(({ task }) => task.dateId), ['2026-11-05', '2026-11-06', effective]);
  assert.equal(getRecurringSeriesSummaries(tasks, today)[0]?.canEdit, true);
  const wholeSeries = previewRecurringSeriesChange(tasks, root.id, rule, 'series', today);
  assert.deepEqual(wholeSeries?.upcoming.map(({ task }) => task.dateId), ['2026-11-05', '2026-11-08', '2026-11-09']);
  assert.equal(anchor.recurrence?.type, 'daily');
  assert.equal(getRecurringSeriesHistory(tasks, root.id, today).find(({ task }) => task.id === root.id)?.state, 'trashed');
});

test('legacy series without the original document use the earliest available rule with read-only series edits', () => {
  const orphan = savedOccurrence('2026-11-03', { recurrence: { type: 'interval', intervalDays: 2, parentSeriesId: root.id }, recurrenceSeriesId: undefined });
  const earlierException = savedOccurrence('2026-11-02', { recurrence: undefined, recurrenceException: true });
  const [summary] = getRecurringSeriesSummaries([orphan, earlierException], '2026-11-04');
  assert.equal(summary.id, root.id);
  assert.equal(summary.canEdit, false);
  assert.equal(summary.next?.task.dateId, '2026-11-05');
});

test('entire-series rewrites preserve historical cancellations and keep the original cadence anchor', () => {
  const firstEdit = '2026-11-04';
  const today = '2026-11-11';
  const pastPending = savedOccurrence('2026-11-03');
  const canceledAtCutover = savedOccurrence(firstEdit);
  const canceledLater = savedOccurrence('2026-11-06');
  const finished = savedOccurrence('2026-11-07', { status: 'finished' });
  const dropped = savedOccurrence('2026-11-08', { status: 'dropped' });
  const trashed = savedOccurrence('2026-11-09', { deletedAt: '2026-11-09T10:00:00Z' });
  const exception = savedOccurrence('2026-11-10', { recurrenceException: true });
  const moved = savedOccurrence(today, { dateId: '2026-11-15' });
  const master = { ...root, recurrenceRules: replaceRecurringSeriesRules(root, { type: 'interval', intervalDays: 3 }, 'series', firstEdit) };
  assert.deepEqual(projectRecurringTasks([master, canceledAtCutover], [firstEdit, '2026-11-05'], firstEdit).map((task) => task.dateId), ['2026-11-05']);

  const edited = { ...master, recurrenceRules: replaceRecurringSeriesRules(master, { type: 'interval', intervalDays: 2, endsAfterOccurrences: 7 }, 'series', today) };
  const tasks = [edited, pastPending, canceledAtCutover, canceledLater, finished, dropped, trashed, exception, moved];
  assert.deepEqual(edited.recurrenceRules.at(-1), {
    fromDate: today, anchorDate: root.dateId, preserveBeforeDate: today,
    rule: { type: 'interval', intervalDays: 2, endsAfterOccurrences: 7 },
  });
  const historicalDates = ['2026-11-02', '2026-11-03', firstEdit, '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08', '2026-11-09', '2026-11-10'];
  assert.deepEqual(projectRecurringTasks(tasks, historicalDates, today).map((task) => task.id),
    [root, pastPending, finished, dropped, exception].map((task) => task.id));
  assert.deepEqual(getRecurringSeriesHistory(tasks, root.id, today).filter(({ state }) => state === 'canceled').map(({ task }) => task.id),
    [canceledLater.id, canceledAtCutover.id]);
  assert.deepEqual(getRecurringSeriesPreview(tasks, root.id, today).map(({ task }) => task.dateId), ['2026-11-12', '2026-11-14', '2026-11-15']);

  const backup = JSON.parse(JSON.stringify({ schemaVersion: 2, data: { segmentTasks: tasks } }));
  const restored = validateBackup(backup).segmentTasks as unknown as SegmentTask[];
  assert.deepEqual(restored[0].recurrenceRules, edited.recurrenceRules);
  assert.deepEqual(getRecurringSeriesPreview(restored, root.id, today).map(({ task }) => task.dateId), ['2026-11-12', '2026-11-14', '2026-11-15']);
});

test('effective recurrence treats stopped series and detached inbox copies as non-repeating while purging suppresses projections', () => {
  const stoppedRoot: SegmentTask = {
    ...root,
    status: 'pending',
    recurrence: { type: 'daily' },
    recurrenceRules: [
      { fromDate: '2026-11-02', rule: { type: 'daily' } },
      { fromDate: '2026-11-04', rule: null, preserveBeforeDate: '2026-11-04' },
    ],
  };
  const stoppedOnStart: SegmentTask = {
    ...stoppedRoot,
    dateId: '2026-11-04',
  };
  assert.equal(getEffectiveTaskRecurrence(stoppedOnStart), undefined);
  assert.equal(isActivelyRepeatingTask(stoppedOnStart), false);
  assert.equal(isActivelyRepeatingTask({ ...root, isInbox: true, dateId: 'inbox', recurrence: undefined }), false);
  assert.equal(isActivelyRepeatingTask({ ...root, isInbox: true, dateId: 'inbox' }), true);
  assert.deepEqual(projectRecurringTasks([{ ...root, isInbox: true, dateId: 'inbox' }], ['2026-11-04', '2026-11-05'], '2026-11-04'), []);

  const rootWithPurgedDates: SegmentTask = {
    ...root,
    recurrencePurgedDates: ['2026-11-05'],
  };
  const projected = projectRecurringTasks([rootWithPurgedDates], ['2026-11-04', '2026-11-05', '2026-11-06'], '2026-11-04');
  assert.deepEqual(projected.map((t) => t.dateId), ['2026-11-04', '2026-11-06']);
});

test('projectRecurringTasks mirrors active linked subtasks as pending occurrence children without repeat rules', () => {
  const child: SegmentTask = {
    id: 'child-1',
    title: 'Warm up',
    dateId: root.dateId,
    status: 'finished',
    completedAt: '2026-11-02T08:30:00Z',
    completionDates: ['2026-11-02T08:30:00Z'],
    actualMinutes: 10,
    parentTaskId: root.id,
    segmentId: '',
    segmentName: '',
    createdAt: '2026-11-02T08:00:00Z',
    order: 0,
  };
  const futureDate = '2026-11-04';
  const parentOccId = getRecurrenceOccurrenceId(root.id, futureDate);
  const childOccId = getRecurrenceSubtaskId(parentOccId, child.id);
  const projected = projectRecurringTasks([root, child], [root.dateId, futureDate], futureDate);
  const projectedParent = projected.find((t) => t.id === parentOccId);
  const projectedChild = projected.find((t) => t.id === childOccId);

  assert.ok(projectedParent);
  assert.ok(projectedChild);
  assert.equal(projectedChild.parentTaskId, parentOccId);
  assert.equal(projectedChild.dateId, futureDate);
  assert.equal(projectedChild.status, 'pending');
  assert.equal(projectedChild.completedAt, undefined);
  assert.equal(projectedChild.completionDates, undefined);
  assert.equal(projectedChild.actualMinutes, undefined);
  assert.equal(projectedChild.recurrence, undefined);
  assert.equal(projectedChild.recurrenceSeriesId, undefined);
  assert.equal(isActivelyRepeatingTask(projectedChild), false);
});

