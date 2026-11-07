import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adjustedPhaseTarget, canChangeFocusMode, shouldStartAmbient, shouldStartAmbientInitially } from '../src/utils/focusTimerRules';
import type { ActiveFocusSession } from '../src/types/focus';

const initial = { status: 'paused', elapsedSeconds: 0, phase: 'focus', completedFocusCycles: 0, completedBreakCycles: 0 } as ActiveFocusSession;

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
  assert.equal(shouldStartAmbientInitially('brown', true, false, null), true);
  assert.equal(shouldStartAmbientInitially('brown', true, true, null), false);
  assert.equal(shouldStartAmbientInitially('brown', true, true, { ...initial, status: 'running' }), true);
  assert.equal(shouldStartAmbientInitially('brown', true, true, { ...initial, status: 'running', phase: 'shortBreak' }), false);
});
