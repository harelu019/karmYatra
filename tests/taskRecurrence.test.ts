import test from 'node:test';
import assert from 'node:assert/strict';
import { projectRecurringTasks, getRecurrenceOccurrenceId, findMissingRecurringOccurrencesForToday, recurrenceIndex } from '../src/utils/taskRecurrence';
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
    assert.equal(task.subtasks?.[0].completed, false);
    assert.equal(task.scheduledTime, '10:00');
  }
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
  ] as const) {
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
