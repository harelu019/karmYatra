// Cover focus timer transitions and recovery rules without needing a running UI.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adjustedPhaseTarget, canChangeFocusMode, canRunFocusWithoutTarget, focusPhaseIdentity, hasFocusTarget,
  holdCycleBreakForReview, pauseFocusClock, pauseUnlinkedFocusIfDisallowed, planActiveTaskUnavailable,
  releaseCycleBreakReview, resumeFocusQueueClock, shouldAutoStartAmbientInFocus, shouldStartAmbient,
  unlinkedFocusCategoryFields } from '../src/utils/focusTimerRules';
import { getElapsedSeconds, readActiveSession } from '../src/utils/activeFocusSession';
import { cycleBreakRecords } from '../src/utils/cycleBreaks';
import { DEFAULT_SETTINGS, SETTINGS_REGISTRY } from '../src/lib/settingsRegistry';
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

test('allowUnlinkedFocus defaults to false and belongs to Focus & Sound → Goals & Session Controls', () => {
  assert.equal(DEFAULT_SETTINGS.allowUnlinkedFocus, false);
  const def = SETTINGS_REGISTRY.find((item) => item.id === 'allowUnlinkedFocus');
  assert.ok(def);
  assert.equal(def.category, 'focusSound');
  assert.equal(def.section, 'Goals & Session Controls');
  assert.equal(def.defaultValue, false);
});

test('unattached focus requirement and Uncategorized attribution rules', () => {
  assert.deepEqual(unlinkedFocusCategoryFields(), { categoryId: null, subject: null });
  assert.equal(hasFocusTarget(run), false);
  assert.equal(hasFocusTarget({ ...run, taskId: 'task-1' }), true);
  assert.equal(hasFocusTarget({ ...run, focusHabit: { habitId: 'h1', name: 'Read', trackMinutes: true } }), true);

  assert.equal(canRunFocusWithoutTarget(run, false), false);
  assert.equal(canRunFocusWithoutTarget(run, true), true);
  assert.equal(canRunFocusWithoutTarget({ ...run, phase: 'shortBreak' }, false), true);
  assert.equal(canRunFocusWithoutTarget({ ...run, taskId: 'task-1' }, false), true);
});

test('completing the active task with an empty queue pauses focus and prompts picker unless allowUnlinkedFocus or habit is active', () => {
  const linkedRun: ActiveFocusSession = {
    ...run,
    taskId: 't1',
    taskTitle: 'Write spec',
    categoryId: 'cat-work',
    subject: 'Work',
    focusQueue: [{ taskId: 't1', taskTitle: 'Write spec', categoryId: 'cat-work' }],
  };

  // Strict mode (allowUnlinkedFocus = false): timer pauses at completion and prompts picker.
  const paused = planActiveTaskUnavailable(linkedRun, undefined, [], false, 21_000);
  assert.equal(paused.pausedForTarget, true);
  assert.equal(paused.shouldPromptPicker, true);
  assert.equal(paused.nextSession.status, 'paused');
  assert.equal(paused.nextSession.taskId, null);
  assert.equal(paused.nextSession.categoryId, null);
  assert.equal(paused.nextSession.subject, null);
  assert.equal(paused.nextSession.focusQueueAtEnd, true);
  assert.equal(getElapsedSeconds(paused.nextSession, 90_000), 20);

  // Unattached mode (allowUnlinkedFocus = true): continues running under Uncategorized.
  const continued = planActiveTaskUnavailable(linkedRun, undefined, [], true, 21_000);
  assert.equal(continued.pausedForTarget, false);
  assert.equal(continued.shouldPromptPicker, false);
  assert.equal(continued.nextSession.status, 'running');
  assert.equal(continued.nextSession.taskId, null);
  assert.equal(continued.nextSession.categoryId, null);
  assert.equal(continued.nextSession.subject, null);

  // Queued next item on dropped/removed task: promotes immediately and keeps running.
  const promoted = planActiveTaskUnavailable(
    linkedRun,
    { taskId: 't2', taskTitle: 'Review PR', categoryId: 'cat-eng' },
    [{ taskId: 't2', taskTitle: 'Review PR', categoryId: 'cat-eng' }],
    false,
    21_000,
    'Engineering',
    'dropped',
  );
  assert.equal(promoted.pausedForTarget, false);
  assert.equal(promoted.nextSession.status, 'running');
  assert.equal(promoted.nextSession.taskId, 't2');
  assert.equal(promoted.nextSession.categoryId, 'cat-eng');
  assert.equal(promoted.nextSession.subject, 'Engineering');
  assert.equal(promoted.nextSession.focusQueueAtEnd, false);

  // Queued next item on task completion: pauses timer and pre-selects next queued task ready for Resume.
  const pausedNext = planActiveTaskUnavailable(
    linkedRun,
    { taskId: 't2', taskTitle: 'Review PR', categoryId: 'cat-eng' },
    [{ taskId: 't2', taskTitle: 'Review PR', categoryId: 'cat-eng' }],
    false,
    21_000,
    'Engineering',
    'completed',
  );
  assert.equal(pausedNext.pausedForTarget, true);
  assert.equal(pausedNext.shouldPromptPicker, false);
  assert.equal(pausedNext.nextSession.status, 'paused');
  assert.equal(pausedNext.nextSession.taskId, 't2');
  assert.equal(pausedNext.nextSession.categoryId, 'cat-eng');
  assert.equal(pausedNext.nextSession.subject, 'Engineering');
  assert.equal(pausedNext.nextSession.focusQueueAtEnd, false);
  assert.equal(getElapsedSeconds(pausedNext.nextSession, 90_000), 20);

  // Habit attached: clearing the finished task keeps the habit session running.
  const withHabit: ActiveFocusSession = {
    ...linkedRun,
    focusHabit: { habitId: 'h1', name: 'Deep Work', trackMinutes: true },
  };
  const habitTransition = planActiveTaskUnavailable(withHabit, undefined, [], false, 21_000);
  assert.equal(habitTransition.pausedForTarget, false);
  assert.equal(habitTransition.nextSession.status, 'running');
  assert.equal(habitTransition.nextSession.focusHabit?.habitId, 'h1');
  assert.equal(habitTransition.nextSession.taskId, null);
});

test('turning off allowUnlinkedFocus while focusing unattached pauses immediately', () => {
  const paused = pauseUnlinkedFocusIfDisallowed(run, false, 16_000);
  assert.ok(paused);
  assert.equal(paused.status, 'paused');
  assert.equal(getElapsedSeconds(paused, 60_000), 15);

  assert.equal(pauseUnlinkedFocusIfDisallowed(run, true, 16_000), null);
  assert.equal(pauseUnlinkedFocusIfDisallowed({ ...run, taskId: 't1' }, false, 16_000), null);
  assert.equal(pauseUnlinkedFocusIfDisallowed({ ...run, phase: 'shortBreak' }, false, 16_000), null);
  assert.equal(pauseUnlinkedFocusIfDisallowed({ ...run, status: 'paused' }, false, 16_000), null);
});

