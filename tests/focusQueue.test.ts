import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeFocusQueue, nextFocusTarget, recordTaskSwitch, finalizeTaskWork } from '../src/utils/focusQueue';
import type { ActiveFocusSession } from '../src/types/focus';

const session = { schemaVersion: 1, sessionId: 'focus', mode: 'pomodoro', phase: 'focus', status: 'running', startedAt: 0, elapsedSeconds: 0, lastTickAt: 0, targetDurationSeconds: 1500, round: 1, deviceId: 'device', deviceLabel: 'Device', lastHeartbeat: 0, taskId: 'a', taskTitle: 'Algebra', notes: '', distractions: [] } as ActiveFocusSession;
test('queue preserves chosen order, removes duplicates, and stops at the end', () => {
  const queue = normalizeFocusQueue([{ taskId: 'b', taskTitle: 'Biology' }, { taskId: 'a', taskTitle: 'Algebra' }, { taskId: 'b', taskTitle: 'Duplicate' }, { taskId: null }]);
  assert.deepEqual(queue.map(task => task.taskId), ['b', 'a']);
  assert.equal(nextFocusTarget(queue, 'b')?.taskId, 'a');
  assert.equal(nextFocusTarget(queue, 'a'), undefined);
  assert.equal(nextFocusTarget(queue, null)?.taskId, 'b');
  assert.deepEqual(normalizeFocusQueue(null), []);
});
test('switching tasks conserves all focus seconds, including unlinked focus, without resetting the phase clock', () => {
  const first = recordTaskSwitch(session, 120);
  const second = { ...session, ...first, taskId: 'b', taskTitle: 'Biology' };
  const switchedAgain = { ...second, ...recordTaskSwitch(second, 300), taskId: null, taskTitle: null };
  const parts = finalizeTaskWork(switchedAgain, 450)!;
  assert.deepEqual(parts.map(part => [part.taskId, part.durationSeconds]), [['a', 120], ['b', 180], [null, 150]]);
  assert.equal(parts.reduce((sum, part) => sum + part.durationSeconds, 0), 450);
  assert.equal(switchedAgain.targetDurationSeconds, session.targetDurationSeconds);
  assert.equal(switchedAgain.startedAt, session.startedAt);
});
test('task allocation groups repeat visits and clamps late completion to actual phase duration', () => {
  const work = { ...session, taskWork: [{ taskId: 'a', taskTitle: 'Algebra', durationSeconds: 60.8 }, { taskId: 'b', taskTitle: 'Biology', durationSeconds: 40.8 }], taskElapsedAtLink: 101.6 };
  const parts = finalizeTaskWork(work, 150)!;
  assert.deepEqual(parts.map(part => [part.taskId, part.durationSeconds]), [['a', 110], ['b', 40]]);
  assert.equal(finalizeTaskWork(work, 90)!.reduce((sum, part) => sum + part.durationSeconds, 0), 90);
  assert.equal(finalizeTaskWork(session, 30), undefined);
  assert.deepEqual(recordTaskSwitch({ ...session, phase: 'shortBreak' }, 90), { taskWork: [], taskElapsedAtLink: 0 });
});

test('editing a queued session duration preserves proportions and total seconds', async () => {
  const { scaleTaskWork } = await import('../src/utils/focusQueue');
  const scaled = scaleTaskWork([{ taskId: 'a', taskTitle: 'A', durationSeconds: 60 }, { taskId: 'b', taskTitle: 'B', durationSeconds: 120 }], 100);
  assert.deepEqual(scaled.map(part => part.durationSeconds), [33, 67]);
  assert.equal(scaled.reduce((sum, part) => sum + part.durationSeconds, 0), 100);
  assert.deepEqual(scaleTaskWork([], 100), []);
});

test('habit and goal focus remains separately attributed through queue normalization and switches', () => {
  const queue = normalizeFocusQueue([{ taskId: 'same', taskTitle: 'Task' }, { taskId: 'habit:same', taskTitle: 'Habit' }, { taskId: 'goal:same', taskTitle: 'Goal' }]);
  assert.deepEqual(queue.map(item => item.taskId), ['same', 'habit:same', 'goal:same']);
  const first = { ...session, taskId: queue[0].taskId, taskTitle: queue[0].taskTitle };
  const habit = { ...first, ...recordTaskSwitch(first, 30), taskId: queue[1].taskId, taskTitle: queue[1].taskTitle };
  const goal = { ...habit, ...recordTaskSwitch(habit, 70), taskId: queue[2].taskId, taskTitle: queue[2].taskTitle };
  assert.deepEqual(finalizeTaskWork(goal, 120)!.map(item => [item.taskId, item.durationSeconds]), [['same', 30], ['habit:same', 40], ['goal:same', 50]]);
});
