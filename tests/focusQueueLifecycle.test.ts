import assert from 'node:assert/strict';
import test from 'node:test';
import type { ActiveFocusSession } from '../src/types/focus';
import {
  applyRestoredFocusQueue,
  applyStartDayQueueClear,
  captureFocusQueueSnapshot,
  clearFocusQueueFromSession,
  shouldClearQueueOnStartDay,
  shouldRestoreFocusQueue,
} from '../src/utils/focusQueueLifecycle';

const baseSession: ActiveFocusSession = {
  schemaVersion: 1,
  sessionId: 'sess-1',
  mode: 'pomodoro',
  phase: 'focus',
  status: 'paused',
  startedAt: 1_000,
  phaseStartedAt: 1_000,
  lastTickAt: 5_000,
  elapsedSeconds: 4,
  targetDurationSeconds: 1500,
  round: 1,
  completedFocusCycles: 0,
  completedBreakCycles: 0,
  taskId: 't1',
  taskTitle: 'Write tests',
  segmentId: null,
  segmentName: null,
  categoryId: 'cat-1',
  subject: 'Work',
  attributedDayId: '2026-12-23',
  notes: 'Keep going',
  distractions: [],
  focusQueue: [
    { taskId: 't1', taskTitle: 'Write tests', segmentId: null, segmentName: null, categoryId: 'cat-1' },
    { taskId: 't2', taskTitle: 'Ship fix', segmentId: null, segmentName: null, categoryId: 'cat-2' },
  ],
  focusQueueAtEnd: false,
  deviceId: 'dev-1',
  deviceLabel: 'Test',
  lastHeartbeat: 5_000,
};

const makeFresh = (): ActiveFocusSession => ({
  ...baseSession,
  sessionId: 'sess-fresh',
  elapsedSeconds: 0,
  hasStarted: false,
  taskId: null,
  taskTitle: null,
  categoryId: null,
  subject: null,
  focusQueue: [],
  focusQueueAtEnd: false,
  attributedDayId: '2026-12-24',
});

test('captureFocusQueueSnapshot returns null when empty and normalizes active queues', () => {
  assert.equal(captureFocusQueueSnapshot(null, '2026-12-23T23:00:00Z'), null);
  assert.equal(captureFocusQueueSnapshot({ ...baseSession, focusQueue: [] }, '2026-12-23T23:00:00Z'), null);

  const snapshot = captureFocusQueueSnapshot(baseSession, '2026-12-23T23:00:00Z');
  assert.ok(snapshot);
  assert.equal(snapshot.focusQueue.length, 2);
  assert.equal(snapshot.taskId, 't1');
  assert.equal(snapshot.categoryId, 'cat-1');
  assert.equal(snapshot.savedAt, '2026-12-23T23:00:00Z');
});

test('clearFocusQueueFromSession clears queue state without wiping session clock or notes', () => {
  assert.equal(clearFocusQueueFromSession(null), null);
  const cleared = clearFocusQueueFromSession(baseSession);
  assert.ok(cleared);
  assert.deepEqual(cleared.focusQueue, []);
  assert.equal(cleared.focusQueueAtEnd, false);
  assert.equal(cleared.notes, 'Keep going');
  assert.equal(cleared.elapsedSeconds, 4);
});

test('reopen restore runs only when no running timer or newer non-empty queue exists', () => {
  const snapshot = captureFocusQueueSnapshot(baseSession, '2026-12-23T23:00:00Z')!;
  assert.equal(shouldRestoreFocusQueue(null, snapshot), true);
  assert.equal(shouldRestoreFocusQueue(makeFresh(), snapshot), true);
  assert.equal(shouldRestoreFocusQueue({ ...makeFresh(), status: 'running' }, snapshot), false);
  assert.equal(shouldRestoreFocusQueue(baseSession, snapshot), false);
  assert.equal(shouldRestoreFocusQueue(null, null), false);

  const restored = applyRestoredFocusQueue(null, snapshot, makeFresh);
  assert.equal(restored.focusQueue?.length, 2);
  assert.equal(restored.taskId, 't1');
  assert.equal(restored.status, 'paused');

  const withExistingTarget = applyRestoredFocusQueue(
    { ...makeFresh(), taskId: 't9', taskTitle: 'Already selected' },
    snapshot,
    makeFresh,
  );
  assert.equal(withExistingTarget.taskId, 't9');
  assert.equal(withExistingTarget.focusQueue?.length, 2);
});

test('start day permanently clears stale prior-day and unstarted queues without disturbing active same-day sessions', () => {
  assert.equal(shouldClearQueueOnStartDay(null, '2026-12-24'), false);
  assert.equal(shouldClearQueueOnStartDay({ ...baseSession, status: 'running' }, '2026-12-24'), false);
  assert.equal(shouldClearQueueOnStartDay({ ...baseSession, attributedDayId: '2026-12-24', hasStarted: true }, '2026-12-24'), false);
  assert.equal(shouldClearQueueOnStartDay(baseSession, '2026-12-24'), true);

  const unstartedDraft: ActiveFocusSession = {
    ...makeFresh(),
    attributedDayId: '2026-12-24',
    taskId: 't1',
    taskTitle: 'Old queued task',
    categoryId: 'cat-1',
    subject: 'Work',
    focusQueue: baseSession.focusQueue,
  };
  assert.equal(shouldClearQueueOnStartDay(unstartedDraft, '2026-12-24'), true);
  const clearedDraft = applyStartDayQueueClear(unstartedDraft, '2026-12-24');
  assert.deepEqual(clearedDraft.focusQueue, []);
  assert.equal(clearedDraft.taskId, null);
  assert.equal(clearedDraft.categoryId, null);

  const clearedStartedPriorDay = applyStartDayQueueClear({ ...baseSession, hasStarted: true }, '2026-12-24');
  assert.deepEqual(clearedStartedPriorDay.focusQueue, []);
  assert.equal(clearedStartedPriorDay.taskId, 't1');
});
