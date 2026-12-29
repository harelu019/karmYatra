import test from 'node:test';
import assert from 'node:assert/strict';
import type { ActiveFocusSession } from '../src/types/focus';
import { activeFocusForDayReview, blocksDayReview, pausedFocusForDayReview, sameFocusTimerRun, samePausedTimer } from '../src/utils/dayReviewTimer';

const paused: ActiveFocusSession = {
  schemaVersion: 1, sessionId: 'paused-run', mode: 'pomodoro', phase: 'focus', status: 'paused',
  startedAt: new Date(2026, 10, 3, 10).getTime(), lastTickAt: new Date(2026, 10, 3, 10, 12).getTime(),
  elapsedSeconds: 420, targetDurationSeconds: 1500, round: 1, notes: 'Study notes', distractions: [],
  taskId: 'task-1', categoryId: 'study', deviceId: 'device', deviceLabel: 'test', lastHeartbeat: 0,
};

test('only a running timer blocks the day review; paused and unstarted timers do not', () => {
  assert.equal(blocksDayReview(null), false);
  assert.equal(blocksDayReview({ ...paused, elapsedSeconds: 0 }), false);
  assert.equal(blocksDayReview(paused), false);
  assert.equal(blocksDayReview({ ...paused, status: 'idle' }), false);
  assert.equal(blocksDayReview({ ...paused, status: 'running' }), true);
});
test('unstarted timers and paused breaks never invent a focus record', () => {
  assert.equal(pausedFocusForDayReview({ ...paused, elapsedSeconds: 0 }, 'owner'), undefined);
  assert.equal(pausedFocusForDayReview({ ...paused, phase: 'shortBreak' }, 'owner'), undefined);
  assert.equal(pausedFocusForDayReview({ ...paused, status: 'running' }, 'owner'), undefined);
});
test('paused focus preserves elapsed work and ends at the pause instead of closure time', () => {
  const record = pausedFocusForDayReview(paused, 'owner')!;
  assert.equal(record.durationSeconds, 420);
  assert.equal(record.endedAt, new Date(paused.lastTickAt).toISOString());
  assert.equal(record.completed, false);
  assert.equal(record.taskId, paused.taskId);
  assert.equal(record.uid, 'owner');
  assert.equal(record.id, pausedFocusForDayReview(paused, 'owner')?.id);
});
test('a timer resumed, changed or relinked during review cannot be silently cleared', () => {
  assert.equal(samePausedTimer(paused, paused), true);
  assert.equal(samePausedTimer({ ...paused, status: 'running' }, paused), false);
  assert.equal(samePausedTimer({ ...paused, elapsedSeconds: 421 }, paused), false);
  assert.equal(samePausedTimer({ ...paused, taskId: 'another-task' }, paused), false);
  assert.equal(samePausedTimer(null, paused), false);
  assert.equal(samePausedTimer(null, null), true);
});
test('activeFocusForDayReview captures running and paused focus work with live elapsed time and preserves notes', () => {
  const nowMs = paused.lastTickAt + 60_000;
  const running: ActiveFocusSession = {
    ...paused,
    status: 'running',
    elapsedSeconds: 420,
    lastTickAt: paused.lastTickAt,
    notes: 'Deep work progress',
  };
  const runningRecord = activeFocusForDayReview(running, 'owner', nowMs)!;
  assert.equal(runningRecord.durationSeconds, 480);
  assert.equal(runningRecord.endedAt, new Date(nowMs).toISOString());
  assert.equal(runningRecord.notes, 'Deep work progress');
  assert.equal(runningRecord.completed, false);
  assert.equal(runningRecord.uid, 'owner');

  const pausedRecord = activeFocusForDayReview(paused, 'owner', nowMs)!;
  assert.equal(pausedRecord.durationSeconds, 420);
  assert.equal(pausedRecord.endedAt, new Date(paused.lastTickAt).toISOString());

  assert.equal(activeFocusForDayReview({ ...running, phase: 'shortBreak' }, 'owner', nowMs), undefined);
  assert.equal(activeFocusForDayReview({ ...paused, elapsedSeconds: 0 }, 'owner', nowMs), undefined);
});
test('sameFocusTimerRun matches the same focus run across live ticks but rejects different runs or tasks', () => {
  const running: ActiveFocusSession = { ...paused, status: 'running' };
  assert.equal(sameFocusTimerRun(running, { ...running, elapsedSeconds: 499 }), true);
  assert.equal(sameFocusTimerRun(paused, running), true);
  assert.equal(sameFocusTimerRun({ ...running, sessionId: 'other-run' }, running), false);
  assert.equal(sameFocusTimerRun({ ...running, startedAt: running.startedAt + 1000 }, running), false);
  assert.equal(sameFocusTimerRun({ ...running, taskId: 'other-task' }, running), false);
  assert.equal(sameFocusTimerRun(null, running), false);
  assert.equal(sameFocusTimerRun(null, null), true);
});

