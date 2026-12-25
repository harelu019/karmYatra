import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveTrayFocusState } from '../src/utils/trayCountdown';
import type { ActiveFocusSession } from '../src/types/focus';
import type { ActiveChill } from '../src/types/chill';

function makeFocus(overrides: Partial<ActiveFocusSession> = {}): ActiveFocusSession {
  return {
    schemaVersion: 1,
    sessionId: 'focus-1',
    mode: 'pomodoro',
    phase: 'focus',
    status: 'running',
    targetDurationSeconds: 1500,
    startedAt: 1_000_000,
    lastTickAt: 1_000_000,
    elapsedSeconds: 0,
    round: 1,
    completedFocusCycles: 0,
    completedBreakCycles: 0,
    notes: '',
    distractions: [],
    deviceId: 'dev-1',
    deviceLabel: 'Test',
    lastHeartbeat: 1_000_000,
    taskId: null,
    taskTitle: null,
    segmentId: null,
    segmentName: null,
    categoryId: null,
    subject: null,
    attributedDayId: '2026-12-24',
    ...overrides,
  };
}

test('resolveTrayFocusState returns idle when neither focus nor break is active', () => {
  assert.deepEqual(resolveTrayFocusState(null, null, 1_000_000), {
    status: 'idle',
    countdown: null,
  });
});

test('resolveTrayFocusState accounts for paused time during focus sessions', () => {
  // Ran for 300s (05:00), then paused for 15 minutes — tray must stay frozen at 05:00.
  const paused = makeFocus({
    status: 'paused',
    startedAt: 1_000_000,
    lastTickAt: 1_300_000,
    elapsedSeconds: 300,
  });
  assert.deepEqual(resolveTrayFocusState(paused, null, 1_000_000 + 900_000), {
    status: 'paused',
    countdown: 'Focus 05:00',
  });
});

test('resolveTrayFocusState counts accurately after resuming from a pause', () => {
  const resumed = makeFocus({
    status: 'running',
    startedAt: 1_000_000,
    elapsedSeconds: 300,
    lastTickAt: 2_000_000,
  });
  // 45 seconds after resume => 345 seconds total => 05:45 (not 17+ minutes from startedAt).
  assert.deepEqual(resolveTrayFocusState(resumed, null, 2_045_000), {
    status: 'running',
    countdown: 'Focus 05:45',
  });
});

test('resolveTrayFocusState computes countdown and count-up Break readouts', () => {
  const countdownChill: ActiveChill = {
    id: 'chill-1',
    mode: 'countdown',
    startedAt: 1_000_000,
    durationSeconds: 300,
    chime: false,
    notification: false,
    notes: '',
  };
  assert.deepEqual(resolveTrayFocusState(null, countdownChill, 1_120_000), {
    status: 'chill',
    countdown: 'Break 03:00',
  });

  const openChill: ActiveChill = {
    id: 'chill-2',
    mode: 'count-up',
    startedAt: 1_000_000,
    chime: false,
    notification: false,
    notes: '',
  };
  assert.deepEqual(resolveTrayFocusState(null, openChill, 1_065_000), {
    status: 'chill',
    countdown: 'Break 01:05',
  });
});
