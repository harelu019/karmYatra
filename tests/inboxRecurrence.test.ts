import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SegmentTask } from '../src/types/tasks';
import {
  getEffectiveTaskRecurrence,
  getUnscheduledRepeatingTasks,
  projectRecurringTasks,
} from '../src/utils/taskRecurrence';
import { taskMoveFields } from '../src/utils/taskCommandRules';

function makeTask(overrides: Partial<SegmentTask>): SegmentTask {
  return {
    id: 'task-1',
    title: 'Meditate',
    dateId: 'inbox',
    isInbox: true,
    status: 'pending',
    segmentId: '',
    segmentName: '',
    createdAt: '2026-12-30T08:00:00.000Z',
    ...overrides,
  };
}

test('unscheduled Inbox repeating tasks keep their effective rule without projecting fake dates', () => {
  const inboxRepeat = makeTask({
    id: 'inbox-daily',
    recurrence: { type: 'daily' },
  });
  const inboxOneOff = makeTask({ id: 'inbox-plain', title: 'Buy milk' });
  const trashedRepeat = makeTask({
    id: 'inbox-trashed',
    recurrence: { type: 'daily' },
    deletedAt: '2026-12-30T09:00:00.000Z',
  });
  const datedRepeat = makeTask({
    id: 'dated-daily',
    dateId: '2026-12-30',
    isInbox: false,
    recurrence: { type: 'daily' },
  });

  assert.deepEqual(getEffectiveTaskRecurrence(inboxRepeat), { type: 'daily' });
  assert.equal(getEffectiveTaskRecurrence(inboxOneOff), undefined);

  const waiting = getUnscheduledRepeatingTasks([inboxRepeat, inboxOneOff, trashedRepeat, datedRepeat]);
  assert.deepEqual(waiting.map((t) => t.id), ['inbox-daily']);

  const projected = projectRecurringTasks([inboxRepeat], ['2026-12-30', '2026-12-31'], '2026-12-30');
  assert.equal(projected.length, 0);
});

test('promoting an unscheduled Inbox repeating task anchors the series cleanly to its chosen start date', () => {
  const inboxRepeat = makeTask({
    id: 'inbox-daily',
    recurrence: { type: 'daily' },
  });

  const patch = taskMoveFields(inboxRepeat, '2026-12-31', [], [], false, false, '2026-12-30T10:00:00.000Z', 'manual');
  assert.equal(patch.dateId, '2026-12-31');
  assert.equal(patch.isInbox, false);
  assert.equal(patch.recurrenceDateId, '2026-12-31');
  assert.equal(patch.recurrenceSeriesId, 'inbox-daily');
  assert.equal(patch.recurrenceException, undefined);
  assert.equal(patch.recurrence?.parentSeriesId, 'inbox-daily');
});

test('standalone repeating roots can move back to Inbox while child series occurrences remain guarded', () => {
  const rootRepeat = makeTask({
    id: 'series-root',
    dateId: '2026-12-30',
    isInbox: false,
    recurrence: { type: 'daily', parentSeriesId: 'series-root' },
    recurrenceSeriesId: 'series-root',
    recurrenceDateId: '2026-12-30',
  });
  const toInbox = taskMoveFields(rootRepeat, 'inbox', [], [], false, true, '2026-12-30T10:00:00.000Z', 'manual');
  assert.equal(toInbox.dateId, 'inbox');
  assert.equal(toInbox.isInbox, true);
  assert.equal(toInbox.recurrenceDateId, undefined);
  assert.equal(toInbox.recurrenceException, undefined);

  const childOccurrence = makeTask({
    id: 'rec_series-root_2026-12-31',
    dateId: '2026-12-31',
    isInbox: false,
    recurrence: { type: 'daily', parentSeriesId: 'series-root' },
    recurrenceSeriesId: 'series-root',
    recurrenceDateId: '2026-12-31',
  });
  assert.throws(
    () => taskMoveFields(childOccurrence, 'inbox', [], [], false, false, '2026-12-30T10:00:00.000Z', 'manual'),
    /Move the series from Recurring tasks/,
  );
});

test('finished Inbox repeat items stay visible after pending ones, while subtasks and purged items stay excluded', () => {
  const pending = makeTask({ id: 'inbox-pending', title: 'Stretch', recurrence: { type: 'daily' }, status: 'pending' });
  const finished = makeTask({ id: 'inbox-done', title: 'Journal', recurrence: { type: 'weekdays' }, status: 'finished' });
  const subtask = makeTask({ id: 'inbox-sub', parentTaskId: 'inbox-pending', recurrence: { type: 'daily' } });
  const purged = makeTask({ id: 'inbox-purged', purged: true, recurrence: { type: 'daily' } });

  const waiting = getUnscheduledRepeatingTasks([finished, subtask, purged, pending]);
  assert.deepEqual(waiting.map((item) => item.id), ['inbox-pending', 'inbox-done']);
});

test('promoting an Inbox repeat task with recurrenceRules re-anchors rules fromDate cleanly to the chosen start date', () => {
  const inboxWithRules = makeTask({
    id: 'inbox-rules',
    recurrence: { type: 'interval', intervalDays: 3 },
    recurrenceRules: [{ fromDate: 'inbox', rule: { type: 'interval', intervalDays: 3 } }],
  });
  const promoted = taskMoveFields(inboxWithRules, '2027-01-05', [], [], false, false, '2026-12-30T10:00:00.000Z', 'manual');
  assert.equal(promoted.dateId, '2027-01-05');
  assert.equal(promoted.recurrenceDateId, '2027-01-05');
  assert.equal(promoted.recurrenceException, undefined);
  assert.deepEqual(promoted.recurrenceRules, [
    { fromDate: '2027-01-05', rule: { type: 'interval', intervalDays: 3 } },
  ]);
});

test('plain tasks and detached/exception roots move to Inbox cleanly without stale recurrence metadata', () => {
  const plain = makeTask({ id: 'plain-1', dateId: '2026-12-30', isInbox: false });
  const plainToInbox = taskMoveFields(plain, 'inbox', [], [], false, true, '2026-12-30T10:00:00.000Z', 'manual');
  assert.equal(plainToInbox.dateId, 'inbox');
  assert.equal(plainToInbox.isInbox, true);
  assert.equal(plainToInbox.scheduledTime, undefined);

  const rootWithException = makeTask({
    id: 'root-exc',
    dateId: '2026-12-31',
    isInbox: false,
    recurrence: { type: 'daily', parentSeriesId: 'root-exc' },
    recurrenceSeriesId: 'root-exc',
    recurrenceDateId: '2026-12-30',
    recurrenceException: true,
  });
  const backToInbox = taskMoveFields(rootWithException, 'inbox', [], [], false, false, '2026-12-30T10:00:00.000Z', 'manual');
  assert.equal(backToInbox.recurrenceDateId, undefined);
  assert.equal(backToInbox.recurrenceException, undefined);
});

