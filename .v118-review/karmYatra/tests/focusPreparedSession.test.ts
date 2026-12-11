import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPreparedFocusSession, getElapsedSeconds, readActiveSession } from '../src/utils/activeFocusSession';
import { canChangeFocusMode, focusStartDay } from '../src/utils/focusTimerRules';

test('a prepared session restores notes without counting time and allows technique selection', () => {
  const draft = createPreparedFocusSession({ now: 1000, sessionId: 'draft', durationSeconds: 1500,
    subject: 'Math', attributedDayId: '2026-11-07', deviceId: 'device', deviceLabel: 'Browser' });
  const restored = readActiveSession(JSON.stringify({ ...draft, notes: 'Review algebra', distractions: ['Look up formula'] }))!;
  assert.equal(restored.status, 'paused');
  assert.equal(getElapsedSeconds(restored, 999_000), 0);
  assert.equal(canChangeFocusMode(restored), true);
  assert.equal(restored.notes, 'Review algebra');
  assert.deepEqual(restored.distractions, ['Look up formula']);
  assert.equal(restored.targetDurationSeconds, 1500);
});

test('starting a draft uses the current day while ongoing focus and breaks retain their attribution', () => {
  const draft = createPreparedFocusSession({ now: 1000, sessionId: 'draft', durationSeconds: 1500,
    subject: 'Math', attributedDayId: '2026-11-07', deviceId: 'device', deviceLabel: 'Browser' });
  assert.equal(focusStartDay(draft, '2026-11-08'), '2026-11-08');
  assert.equal(focusStartDay(null, '2026-11-08'), '2026-11-08');
  assert.equal(focusStartDay({ ...draft, elapsedSeconds: 12 }, '2026-11-08'), '2026-11-07');
  assert.equal(focusStartDay({ ...draft, phase: 'shortBreak', completedFocusCycles: 1 }, '2026-11-08'), '2026-11-07');
  assert.equal(getElapsedSeconds(draft, 999_000), 0);
});
