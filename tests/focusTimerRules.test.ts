// Cover focus timer transitions and recovery rules without needing a running UI.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adjustedPhaseTarget, canChangeFocusMode, focusPhaseIdentity, holdCycleBreakForReview, pauseFocusClock,
  releaseCycleBreakReview, resumeFocusQueueClock, shouldAutoStartAmbientInFocus, shouldStartAmbient } from '../src/utils/focusTimerRules';
import { getElapsedSeconds, readActiveSession } from '../src/utils/activeFocusSession';
import { cycleBreakRecords } from '../src/utils/cycleBreaks';
import type { ActiveFocusSession } from '../src/types/focus';

const initial = { status: 'paused', elapsedSeconds: 0, phase: 'focus', completedFocusCycles: 0, completedBreakCycles: 0 } as ActiveFocusSession;

const run: ActiveFocusSession = { ...initial, schemaVersion: 1, sessionId: 'id', deviceId: 'test', deviceLabel: 'test',
  round: 1, mode: 'pomodoro', status: 'running', startedAt: 1000, phaseStartedAt: 1000, lastTickAt: 1000,
  targetDurationSeconds: 1500, notes: '', distractions: [], activeIntervals: [], lastHeartbeat: 1000 };

test('queue open freezes elapsed work and close resumes only its original phase', () => {
  const held = pauseFocusClock(run, 11_000);
  assert.equal(getElapsedSeconds(held, 71_000), 10);
  assert.deepEqual(held.activeIntervals, [{ start: 1000, end: 11_000 }]);
  const resumed = resumeFocusQueueClock({ ...held, taskId: 'next' }, focusPhaseIdentity(run), 71_000);
  assert.ok(resumed);
  assert.equal(getElapsedSeconds(resumed, 76_000), 15);
  assert.equal(resumed.taskId, 'next');
  assert.equal(resumeFocusQueueClock({ ...held, phase: 'shortBreak' }, focusPhaseIdentity(run), 71_000), null);
});

test('review time is excluded from the cycle break, including after reload', () => {
  const breakTimer: ActiveFocusSession = { ...run, phase: 'shortBreak', targetDurationSeconds: 300 };
  const held = readActiveSession(JSON.stringify(holdCycleBreakForReview(breakTimer, 'review')));
  assert.ok(held);
  assert.deepEqual(cycleBreakRecords(held, 121_000), []);
  assert.equal(releaseCycleBreakReview(held, new Set(['review']), 121_000), null);
  const resumed = releaseCycleBreakReview(held, new Set(), 121_000);
  assert.ok(resumed);
  assert.equal(resumed.status, 'running');
  assert.equal(getElapsedSeconds(resumed, 126_000), 5);
  assert.equal(cycleBreakRecords(resumed, 126_000)[0].durationSeconds, 5);
  const manual = holdCycleBreakForReview({ ...breakTimer, status: 'paused' }, 'review');
  assert.equal(releaseCycleBreakReview(manual, new Set(), 121_000)?.status, 'paused');
});

test('phase adjustment can exceed the preset and cannot cut past elapsed time', () => {
  assert.equal(adjustedPhaseTarget(1500, 100, 300), 1800);
  assert.equal(adjustedPhaseTarget(1800, 100, -300), 1500);
  assert.equal(adjustedPhaseTarget(1500, 1399.5, -300), 1401);
  assert.equal(adjustedPhaseTarget(1500, 1500, -300), 1500);
});

test('mode changes are allowed before starting but locked during focus and breaks', () => {
  assert.equal(canChangeFocusMode(null), true);
  assert.equal(canChangeFocusMode(initial), true);
  assert.equal(canChangeFocusMode({ ...initial, status: 'running' }), false);
  assert.equal(canChangeFocusMode({ ...initial, elapsedSeconds: 10 }), false);
  assert.equal(canChangeFocusMode({ ...initial, phase: 'shortBreak' }), false);
  assert.equal(canChangeFocusMode({ ...initial, completedFocusCycles: 1 }), false);
});

test('selected ambient sound starts when enabled unless explicitly muted', () => {
  assert.equal(shouldStartAmbient('brown', true, false), true);
  assert.equal(shouldStartAmbient('none', true, false), false);
  assert.equal(shouldStartAmbient('brown', false, false), false);
  assert.equal(shouldStartAmbient('brown', true, true), false);
});

test('saved ambient mixes never autoplay after launch; Focus phase changes only resume audio started this run', () => {
  const runningFocus = { ...run };
  assert.equal(shouldAutoStartAmbientInFocus('mix', true, false, runningFocus, false), false);
  assert.equal(shouldAutoStartAmbientInFocus('mix', true, false, runningFocus, true), true);
  assert.equal(shouldAutoStartAmbientInFocus('mix', true, false, { ...runningFocus, phase: 'shortBreak' }, true), false);
  assert.equal(shouldAutoStartAmbientInFocus('mix', false, false, runningFocus, true), false);
  assert.equal(shouldAutoStartAmbientInFocus('mix', true, true, runningFocus, true), false);
  assert.equal(shouldAutoStartAmbientInFocus('none', true, false, runningFocus, true), false);
});
