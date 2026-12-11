import assert from 'node:assert/strict';
import test from 'node:test';
import type { ActiveChill, ChillOptions } from '../src/types/chill';
import { createPreparedFocusSession, readActiveSession } from '../src/utils/activeFocusSession';
import { ownsCloudTimer } from '../src/utils/focusTimerRules';
import { breakStartBlockedReason, decideChillStart } from '../src/utils/chillStart';

const options: ChillOptions = { mode: 'count-up', chime: false, notification: false };
const existing: ActiveChill = { ...options, id: 'restored', startedAt: 1000, notes: 'Keep me' };

test('both standalone break modes start without any focus session or task', () => {
  assert.deepEqual(decideChillStart('workspace', null, options), { kind: 'start' });
  assert.deepEqual(decideChillStart('workspace', null, { ...options, mode: 'countdown', durationSeconds: 600 }), { kind: 'start' });
});

test('an unseen persisted break is restored with an explicit explanation', () => {
  const result = decideChillStart('workspace', existing, options);
  assert.equal(result.kind, 'recover');
  if (result.kind !== 'recover') assert.fail('Expected recover');
  assert.equal(result.session, existing);
  assert.match(result.error, /already running/);
});

test('a restored overtime Break still owns the timer', () => {
  const countdown: ActiveChill = { ...existing, mode: 'countdown', durationSeconds: 60 };
  const result = decideChillStart('workspace', countdown, options);
  assert.equal(result.kind, 'recover');
  if (result.kind === 'recover') assert.equal(result.session.startedAt, 1000);
});

test('a prepared setup can coexist with Break, and a started Focus owns even at zero elapsed', () => {
  const prepared = { ...createPreparedFocusSession({ now: 1000, sessionId: 'run', durationSeconds: 60,
    subject: '', attributedDayId: '2026-11-21', deviceId: 'device', deviceLabel: 'Browser' }), taskId: 'linked' };
  assert.equal(breakStartBlockedReason(prepared, null, null), null);
  const started = readActiveSession(JSON.stringify({ ...prepared, hasStarted: true }));
  assert.match(breakStartBlockedReason(started, null, null)!, /End your focus session/);
  const oldSubsecond = readActiveSession(JSON.stringify({ ...prepared, elapsedSeconds: 0.25 }));
  assert.match(breakStartBlockedReason(oldSubsecond, null, null)!, /End your focus session/);
  assert.match(breakStartBlockedReason({ ...prepared, status: 'running' }, null, null)!, /End your focus session/);
  assert.match(breakStartBlockedReason({ ...prepared, phase: 'shortBreak' }, null, null)!, /End your focus session/);
  assert.match(breakStartBlockedReason(null, started, null)!, /other device/);
  assert.match(breakStartBlockedReason(null, null, existing)!, /other device/);
  assert.equal(ownsCloudTimer({ ...started, timerKind: 'focus' }, 1_000_000), true);
  assert.equal(ownsCloudTimer({ status: 'running', lastHeartbeat: 1000 }, 1_000_000), false);
});

test('every invalid start has a visible reason', () => {
  for (const [uid, input] of [
    ['', options], ['workspace', { ...options, mode: 'countdown' }],
    ['workspace', { ...options, reminderSeconds: 0 }], ['workspace', { ...options, durationSeconds: 86_401, mode: 'countdown' }],
  ] as [string, ChillOptions][]) {
    const result = decideChillStart(uid, null, input);
    assert.equal(result.kind, 'invalid');
    assert.ok('error' in result && result.error.length > 0);
  }
});
