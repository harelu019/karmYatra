import assert from 'node:assert/strict';
import test from 'node:test';
import { isScheduledTaskActiveNow } from '../src/utils/dailyBlockTime';

const localMs = (year: number, month: number, day: number, hour: number, minute: number) =>
  new Date(year, month - 1, day, hour, minute, 0, 0).getTime();

test('isScheduledTaskActiveNow highlights pending tasks inside their scheduled window and respects estimates', () => {
  const baseTask = {
    status: 'pending',
    dateId: '2026-11-22',
    scheduledTime: '14:00',
    estimatedMinutes: 45,
  };

  assert.equal(isScheduledTaskActiveNow(baseTask, localMs(2026, 11, 22, 13, 59)), false);
  assert.equal(isScheduledTaskActiveNow(baseTask, localMs(2026, 11, 22, 14, 0)), true);
  assert.equal(isScheduledTaskActiveNow(baseTask, localMs(2026, 11, 22, 14, 44)), true);
  assert.equal(isScheduledTaskActiveNow(baseTask, localMs(2026, 11, 22, 14, 45)), false);
});

test('isScheduledTaskActiveNow falls back to default task duration and handles overnight spans', () => {
  const noEstimateTask = {
    status: 'pending',
    dateId: '2026-11-22',
    scheduledTime: '09:30',
  };
  assert.equal(isScheduledTaskActiveNow(noEstimateTask, localMs(2026, 11, 22, 9, 59), 30), true);
  assert.equal(isScheduledTaskActiveNow(noEstimateTask, localMs(2026, 11, 22, 10, 0), 30), false);

  const lateTask = {
    status: 'pending',
    dateId: '2026-11-22',
    scheduledTime: '23:45',
    estimatedMinutes: 40,
  };
  assert.equal(isScheduledTaskActiveNow(lateTask, localMs(2026, 11, 23, 0, 15), 30), true);
  assert.equal(isScheduledTaskActiveNow(lateTask, localMs(2026, 11, 23, 0, 25), 30), false);
});

test('isScheduledTaskActiveNow excludes finished, dropped, deleted, inbox, or unscheduled tasks', () => {
  const atNow = localMs(2026, 11, 22, 14, 10);
  assert.equal(isScheduledTaskActiveNow({ status: 'finished', dateId: '2026-11-22', scheduledTime: '14:00' }, atNow), false);
  assert.equal(isScheduledTaskActiveNow({ status: 'dropped', dateId: '2026-11-22', scheduledTime: '14:00' }, atNow), false);
  assert.equal(isScheduledTaskActiveNow({ status: 'pending', deletedAt: '2026-11-22', dateId: '2026-11-22', scheduledTime: '14:00' }, atNow), false);
  assert.equal(isScheduledTaskActiveNow({ status: 'pending', isInbox: true, dateId: '2026-11-22', scheduledTime: '14:00' }, atNow), false);
  assert.equal(isScheduledTaskActiveNow({ status: 'pending', dateId: '2026-11-22' }, atNow), false);
});
