import assert from 'node:assert/strict';
import test from 'node:test';
import { decideTimerLease, TIMER_LEASE_HEARTBEAT_MS, TIMER_LEASE_IDLE_RETENTION_MS } from '../src/utils/timerLeasePolicy';

const now = 1_000_000;
const running = { timerRunId: 'run', status: 'running', timerKind: 'focus', syncRevision: 'revision', deviceId: 'here', lastHeartbeat: now };
const decide = (patch: Partial<Parameters<typeof decideTimerLease>[0]> = {}) => decideTimerLease({
  existing: running, desired: running, idle: null, previousRun: 'run', deviceId: 'here', force: false, now, ...patch,
});

test('unchanged running timers renew only the timestamp after 30 seconds', () => {
  assert.deepEqual(decide({ now: now + TIMER_LEASE_HEARTBEAT_MS - 1 }), { kind: 'none' });
  assert.deepEqual(decide({ now: now + TIMER_LEASE_HEARTBEAT_MS }), {
    kind: 'update', data: { lastHeartbeat: now + TIMER_LEASE_HEARTBEAT_MS },
  });
});

test('phase, alert and task edits publish immediately; paused clocks do not heartbeat', () => {
  assert.equal(decide({ desired: { ...running, syncRevision: 'changed-policy' } }).kind, 'set');
  assert.equal(decide({ desired: { ...running, status: 'paused' } }).kind, 'set');
  const paused = { ...running, status: 'paused' };
  assert.deepEqual(decide({ existing: paused, desired: paused, now: now + 10_000_000 }), { kind: 'none' });
});

test('two devices cannot replace a live owner; an expired running owner can be claimed', () => {
  const other = { ...running, deviceId: 'away' };
  assert.deepEqual(decide({ existing: other }), { kind: 'conflict', owner: other });
  assert.equal(decide({ existing: other, now: now + 90_000 }).kind, 'set');
  assert.equal(decide({ existing: { ...other, status: 'paused' }, now: now + 90_000 }).kind, 'conflict');
  assert.equal(decide({ existing: other, force: true }).kind, 'set');
  assert.equal(decide({ existing: { ...other, timerKind: 'chill' }, force: true }).kind, 'conflict');
});

test('stopping an old run cannot clear the next run or another device owner', () => {
  assert.deepEqual(decide({ desired: null, existing: { ...running, timerRunId: 'next' } }), { kind: 'none' });
  assert.deepEqual(decide({ desired: null, existing: { ...running, deviceId: 'away' } }), { kind: 'none' });
  assert.deepEqual(decide({ desired: null }), { kind: 'delete' });
});

test('completed cycle alerts retain a brief idle document before owner cleanup', () => {
  const idle = { status: 'idle', alertSnapshot: { updatedAt: now } };
  assert.deepEqual(decide({ desired: null, idle }), {
    kind: 'set', data: { ...idle, timerRunId: 'run', deviceId: 'here', lastHeartbeat: now },
  });
  const existing = { ...idle, timerRunId: 'run', deviceId: 'here' };
  assert.deepEqual(decide({ desired: null, existing, now: now + TIMER_LEASE_IDLE_RETENTION_MS - 1 }), { kind: 'none' });
  assert.deepEqual(decide({ desired: null, existing, now: now + TIMER_LEASE_IDLE_RETENTION_MS + 1 }), { kind: 'delete' });
});
