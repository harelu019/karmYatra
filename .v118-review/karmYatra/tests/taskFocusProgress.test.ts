import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ActiveFocusSession } from '../src/types/focus';
import { accumulateTaskRun, phaseTaskWork, taskRunSeconds, taskTargetAlarm } from '../src/utils/taskFocusProgress';
import { normalizeFocusQueue, rebaseTaskSwitch } from '../src/utils/focusQueue';
import { readActiveSession } from '../src/utils/activeFocusSession';
import { formatCommitmentDate } from '../src/utils/commitmentDates';

const base: ActiveFocusSession = { deviceId: 'local', deviceLabel: 'Browser', lastHeartbeat: 1000, schemaVersion: 1, sessionId: 'run', phase: 'focus', mode: 'pomodoro', status: 'running', startedAt: 1000, lastTickAt: 1000, elapsedSeconds: 0, targetDurationSeconds: 1500, round: 1, notes: '', distractions: [], taskId: 'a', taskTitle: 'Algebra', focusQueue: [{ taskId: 'a', taskTitle: 'Algebra', targetSeconds: 300 }] };
test('live task time adds repeat visits, survives pause, and excludes breaks', () => {
  const task = { ...base, taskWork: [{ taskId: 'a', taskTitle: 'Algebra', durationSeconds: 40 }, { taskId: 'b', taskTitle: 'Biology', durationSeconds: 20 }], taskElapsedAtLink: 60, elapsedSeconds: 60, taskRunTotals: { a: 120, b: 30 } };
  assert.equal(taskRunSeconds(task, 'a', 31_000), 190);
  assert.equal(taskRunSeconds(task, 'b', 31_000), 50);
  assert.equal(taskRunSeconds({ ...task, status: 'paused' }, 'a', 99_000), 160);
  assert.equal(taskRunSeconds({ ...task, phase: 'shortBreak', taskWork: [], taskElapsedAtLink: 0 }, 'a', 99_000), 120);
  assert.equal(phaseTaskWork({ ...base, targetDurationSeconds: 60 }, 999_000).reduce((sum, part) => sum + part.durationSeconds, 0), 60);
});
test('task targets use stable deadlines and do not modify or stop the running session', () => {
  const original = structuredClone(base);
  assert.deepEqual(taskTargetAlarm(base), { id: 'focus-task:run:a:300', taskId: 'a', title: 'Algebra', targetSeconds: 300, fireAt: 301_000 });
  assert.deepEqual(base, original);
  assert.equal(taskTargetAlarm({ ...base, status: 'paused' }), null);
  assert.equal(taskTargetAlarm({ ...base, phase: 'shortBreak' }), null);
  assert.equal(taskTargetAlarm({ ...base, taskId: null }), null);
  assert.equal(taskTargetAlarm({ ...base, focusQueue: [] }), null);
  const resumed = { ...base, elapsedSeconds: 100, lastTickAt: 601_000 };
  assert.equal(taskTargetAlarm(resumed)?.fireAt, 801_000);
  assert.equal(taskTargetAlarm(resumed)?.id, taskTargetAlarm(base)?.id);
});
test('target time carries across blocks, waits through breaks, and counts only focus time', () => {
  const totals = accumulateTaskRun(base, 180);
  assert.deepEqual(totals, { a: 180 });
  const nextBlock = { ...base, lastTickAt: 1_000_000, taskRunTotals: totals };
  assert.equal(taskTargetAlarm(nextBlock)?.fireAt, 1_120_000);
  assert.equal(taskTargetAlarm({ ...nextBlock, targetDurationSeconds: 60 }), null);
  assert.equal(taskTargetAlarm({ ...nextBlock, targetDurationSeconds: 60, mode: 'flow' })?.fireAt, 1_120_000);
  assert.deepEqual(accumulateTaskRun({ ...base, phase: 'shortBreak', taskRunTotals: totals }, 300), totals);
  assert.equal(taskTargetAlarm({ ...nextBlock, taskRunTotals: { a: 300 } })?.fireAt, nextBlock.lastTickAt);
});
test('target settings and accumulated task time survive restoration; invalid data is discarded', () => {
  const restored = readActiveSession(JSON.stringify({ ...base, taskRunTotals: { a: 150, bad: -10 } }))!;
  assert.equal(restored.focusQueue?.[0].targetSeconds, 300);
  assert.deepEqual(restored.taskRunTotals, { a: 150 });
  assert.equal(taskTargetAlarm(restored)?.fireAt, 151_000);
  assert.equal(normalizeFocusQueue([{ taskId: 'a', taskTitle: 'A', targetSeconds: -1 }])[0].targetSeconds, undefined);
  assert.equal(normalizeFocusQueue([{ taskId: 'a', taskTitle: 'A', targetSeconds: Infinity }])[0].targetSeconds, undefined);
  assert.equal(normalizeFocusQueue([{ taskId: 'a', taskTitle: 'A'.repeat(2000) }])[0].taskTitle.length, 2000);
});
test('goal and promise dates include weekday, month, year, and time with safe missing-date fallbacks', () => {
  const full = formatCommitmentDate('2026-11-03T15:05:00Z', true, 'Asia/Kolkata');
  assert.match(full, /Tuesday/); assert.match(full, /November/); assert.match(full, /2026/); assert.match(full, /8:35|20:35/);
  assert.match(formatCommitmentDate('2026-11-03', false), /Tuesday/);
  assert.equal(formatCommitmentDate('invalid'), 'Not recorded');
  assert.equal(formatCommitmentDate(undefined), 'Not recorded');
});

test('switching tasks rebases the deadline to the actual switch time and preserves prior work', () => {
  const switched = { ...base, ...rebaseTaskSwitch(base, 120, 121_000), taskId: 'b', taskTitle: 'Biology',
    focusQueue: [...base.focusQueue!, { taskId: 'b', taskTitle: 'Biology', targetSeconds: 300 }] };
  assert.equal(taskRunSeconds(switched, 'a', 121_000), 120);
  assert.equal(taskTargetAlarm(switched)?.fireAt, 421_000);
  const returned = { ...switched, ...rebaseTaskSwitch(switched, 220, 221_000), taskId: 'a', taskTitle: 'Algebra' };
  assert.equal(taskTargetAlarm(returned)?.fireAt, 401_000);
});
