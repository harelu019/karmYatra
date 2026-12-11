import test from 'node:test';
import assert from 'node:assert/strict';
import type { ActiveFocusSession } from '../src/types/focus';
import { blocksDayReview, pausedFocusForDayReview, samePausedTimer } from '../src/utils/dayReviewTimer';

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
