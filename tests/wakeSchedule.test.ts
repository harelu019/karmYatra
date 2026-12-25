import assert from 'node:assert/strict';
import test from 'node:test';
import { computeNextWakePlan } from '../src/lib/alerts/web/wakeSchedule';
import type { WebAlertRecord } from '../src/lib/alerts/web/store';

function makeRecord(overrides: Partial<WebAlertRecord> = {}): WebAlertRecord {
  return {
    id: 'a1',
    namespace: 'u1',
    dueAt: 10_000,
    status: 'armed',
    revision: 1,
    updatedAt: 0,
    input: {
      id: 'a1',
      title: 'Check in',
      body: 'Time to review',
      fireAt: 10_000,
      expiresAt: 60_000,
      category: 'task',
      soundMode: 'chime',
      soundVolume: 0.8,
      systemNotification: true,
    } as NonNullable<WebAlertRecord['input']>,
    ...overrides,
  };
}

test('computeNextWakePlan skips timers when nothing is pending or recoverable and BroadcastChannel exists', () => {
  const plan = computeNextWakePlan({
    rows: [],
    now: 5_000,
    yieldUntil: 0,
    isPlaying: false,
    hasBroadcastChannel: true,
    accepts: () => true,
  });
  assert.equal(plan.shouldScheduleTimer, false);
  assert.deepEqual(plan.pendingAlarmInputs, []);
});

test('computeNextWakePlan caps future alarm wait to idle health interval and registers web alarm inputs', () => {
  const plan = computeNextWakePlan({
    rows: [makeRecord({ dueAt: 120_000 })],
    now: 10_000,
    yieldUntil: 0,
    isPlaying: false,
    hasBroadcastChannel: true,
    accepts: () => true,
  });
  assert.equal(plan.shouldScheduleTimer, true);
  assert.equal(plan.delayMs, 20_000);
  assert.deepEqual(plan.pendingAlarmInputs, [{ id: 'a1', fireAt: 120_000 }]);
});

test('computeNextWakePlan wakes promptly for active banner retry and clamps to minimum 50ms', () => {
  const plan = computeNextWakePlan({
    rows: [makeRecord({ status: 'active', nextBannerAt: 10_010 })],
    now: 10_000,
    yieldUntil: 0,
    isPlaying: true,
    hasBroadcastChannel: true,
    accepts: () => true,
  });
  assert.equal(plan.shouldScheduleTimer, true);
  assert.equal(plan.delayMs, 50);
});

test('computeNextWakePlan respects finite yieldUntil deadlines and playing health cap', () => {
  const plan = computeNextWakePlan({
    rows: [makeRecord({ dueAt: 30_000 })],
    now: 10_000,
    yieldUntil: 10_500,
    isPlaying: true,
    hasBroadcastChannel: true,
    accepts: () => true,
  });
  assert.equal(plan.shouldScheduleTimer, true);
  assert.equal(plan.delayMs, 500);
});
