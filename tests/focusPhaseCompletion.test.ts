import assert from 'node:assert/strict';
import test from 'node:test';
import { computeFocusPhaseTransition, type FocusPhaseCompletionSettings } from '../src/hooks/focus/focusPhaseCompletion';
import type { ActiveFocusSession } from '../src/types/focus';
import { focusPhaseIdentity } from '../src/utils/focusTimerRules';

const baseSettings: FocusPhaseCompletionSettings = {
  pomodoroFocusDuration: 25,
  pomodoroShortBreakDuration: 5,
  pomodoroLongBreakDuration: 15,
  pomodoroRoundsBeforeLongBreak: 4,
  ultradianFocusDuration: 90,
  ultradianBreakDuration: 20,
  minSessionDurationSeconds: 60,
  autoAdvanceTimer: true,
  allowUnlinkedFocus: true,
};

function makeSession(overrides: Partial<ActiveFocusSession> = {}): ActiveFocusSession {
  return {
    schemaVersion: 1,
    sessionId: 'run-1',
    mode: 'pomodoro',
    phase: 'focus',
    status: 'running',
    startedAt: 1_000_000,
    phaseStartedAt: 1_000_000,
    lastTickAt: 1_000_000,
    elapsedSeconds: 0,
    targetDurationSeconds: 1500,
    round: 1,
    completedFocusCycles: 0,
    completedBreakCycles: 0,
    taskWork: [],
    taskElapsedAtLink: 0,
    taskId: 'task-1',
    taskTitle: 'Write tests',
    segmentId: null,
    segmentName: null,
    categoryId: 'cat-1',
    subject: null,
    attributedDayId: '2026-12-31',
    notes: '',
    distractions: [],
    deviceId: 'dev-1',
    deviceLabel: 'Laptop',
    lastHeartbeat: 1_000_000,
    ...overrides,
  };
}

test('returns null for stale phase, flow mode, blocked state, review hold, or unfinished automatic tick', () => {
  const session = makeSession({ elapsedSeconds: 1500 });
  const expectedPhase = focusPhaseIdentity(session);

  assert.equal(computeFocusPhaseTransition({
    activeSession: null,
    expectedPhase,
    automatic: true,
    blocked: false,
    now: 1_000_000,
    settings: baseSettings,
    fallbackAttributedDayId: '2026-12-31',
  }), null);

  assert.equal(computeFocusPhaseTransition({
    activeSession: session,
    expectedPhase: 'stale-phase',
    automatic: true,
    blocked: false,
    now: 1_000_000,
    settings: baseSettings,
    fallbackAttributedDayId: '2026-12-31',
  }), null);

  assert.equal(computeFocusPhaseTransition({
    activeSession: makeSession({ mode: 'flow', elapsedSeconds: 1500 }),
    expectedPhase: focusPhaseIdentity(makeSession({ mode: 'flow', elapsedSeconds: 1500 })),
    automatic: true,
    blocked: false,
    now: 1_000_000,
    settings: baseSettings,
    fallbackAttributedDayId: '2026-12-31',
  }), null);

  assert.equal(computeFocusPhaseTransition({
    activeSession: session,
    expectedPhase,
    automatic: true,
    blocked: true,
    now: 1_000_000,
    settings: baseSettings,
    fallbackAttributedDayId: '2026-12-31',
  }), null);

  const unfinished = makeSession({ elapsedSeconds: 300 });
  assert.equal(computeFocusPhaseTransition({
    activeSession: unfinished,
    expectedPhase: focusPhaseIdentity(unfinished),
    automatic: true,
    blocked: false,
    now: 1_000_000,
    settings: baseSettings,
    fallbackAttributedDayId: '2026-12-31',
  }), null);
});

test('automatic focus completion records review session, holds cycle break, and emits event detail', () => {
  const session = makeSession({ elapsedSeconds: 1500 });
  const now = 2_500_000;
  const result = computeFocusPhaseTransition({
    activeSession: session,
    expectedPhase: focusPhaseIdentity(session),
    automatic: true,
    blocked: false,
    now,
    settings: baseSettings,
    fallbackAttributedDayId: '2026-12-30',
  });

  assert.ok(result);
  assert.equal(result.wasFocus, true);
  assert.equal(result.sessionRecord?.recordId, 'focus_run-1_1000000');
  assert.equal(result.sessionRecord?.durationSeconds, 1500);
  assert.equal(result.sessionRecord?.completed, true);
  assert.equal(result.nextSession.phase, 'shortBreak');
  assert.equal(result.nextSession.targetDurationSeconds, 300);
  assert.equal(result.nextSession.round, 2);
  assert.equal(result.nextSession.completedFocusCycles, 1);
  assert.equal(result.nextSession.status, 'running');
  assert.deepEqual(result.persistedSession.reviewHold, { recordId: 'focus_run-1_1000000', resume: true });
  assert.equal(result.notifyChooseTask, false);
  assert.deepEqual(result.eventDetail, {
    sessionId: 'run-1',
    phase: 'focus',
    startedAt: 1_000_000,
    round: 1,
    completedFocusCycles: 0,
    nextPhase: 'shortBreak',
    nextTargetSeconds: 300,
    autoAdvance: true,
  });
});

test('break completion without a target pauses focus and asks user to choose an item when unlinked focus is disabled', () => {
  const session = makeSession({
    phase: 'shortBreak',
    targetDurationSeconds: 300,
    elapsedSeconds: 300,
    taskId: null,
    taskTitle: null,
    categoryId: 'stale-cat',
    subject: 'Stale subject',
    round: 2,
    completedFocusCycles: 1,
  });
  const result = computeFocusPhaseTransition({
    activeSession: session,
    expectedPhase: focusPhaseIdentity(session),
    automatic: true,
    blocked: false,
    now: 2_000_000,
    settings: { ...baseSettings, allowUnlinkedFocus: false },
    fallbackAttributedDayId: '2026-12-31',
  });

  assert.ok(result);
  assert.equal(result.wasFocus, false);
  assert.equal(result.sessionRecord, undefined);
  assert.equal(result.nextSession.phase, 'focus');
  assert.equal(result.nextSession.status, 'paused');
  assert.equal(result.nextSession.completedBreakCycles, 1);
  assert.equal(result.nextSession.categoryId, null);
  assert.equal(result.notifyChooseTask, true);
});

test('long break completion resets completedFocusCycles and short manual focus skips omit session record', () => {
  const longBreak = makeSession({
    phase: 'longBreak',
    targetDurationSeconds: 900,
    elapsedSeconds: 900,
    round: 1,
    completedFocusCycles: 4,
  });
  const afterLongBreak = computeFocusPhaseTransition({
    activeSession: longBreak,
    expectedPhase: focusPhaseIdentity(longBreak),
    automatic: true,
    blocked: false,
    now: 3_000_000,
    settings: baseSettings,
    fallbackAttributedDayId: '2026-12-31',
  });
  assert.ok(afterLongBreak);
  assert.equal(afterLongBreak.nextSession.completedFocusCycles, 0);

  const shortManual = makeSession({ elapsedSeconds: 20 });
  const manualSkip = computeFocusPhaseTransition({
    activeSession: shortManual,
    expectedPhase: focusPhaseIdentity(shortManual),
    automatic: false,
    blocked: false,
    now: 1_000_000,
    settings: baseSettings,
    fallbackAttributedDayId: '2026-12-31',
  });
  assert.ok(manualSkip);
  assert.equal(manualSkip.sessionRecord, undefined);
  assert.equal(manualSkip.eventDetail, undefined);
  assert.equal(manualSkip.nextSession.phase, 'shortBreak');
});
