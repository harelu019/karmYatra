import assert from 'node:assert/strict';
import test from 'node:test';
import type { ActiveChill, ChillOptions } from '../src/types/chill';
import { decideChillStart } from '../src/utils/chillStart';

const options: ChillOptions = { mode: 'count-up', chime: false, notification: false };
const existing: ActiveChill = { ...options, id: 'restored', startedAt: 1000, notes: 'Keep me' };

test('both standalone break modes start without any focus session or task', () => {
  assert.deepEqual(decideChillStart('workspace', null, options, 2000), { kind: 'start' });
  assert.deepEqual(decideChillStart('workspace', null, { ...options, mode: 'countdown', durationSeconds: 600 }, 2000), { kind: 'start' });
});

test('an unseen persisted break is restored with an explicit explanation', () => {
  const result = decideChillStart('workspace', existing, options, 2000);
  assert.equal(result.kind, 'recover');
  if (result.kind !== 'recover') assert.fail('Expected recover');
  assert.equal(result.session, existing);
  assert.match(result.error, /already running/);
});

test('an expired countdown is finalized before a new start rather than silently blocking it', () => {
  const countdown: ActiveChill = { ...existing, mode: 'countdown', durationSeconds: 60 };
  assert.equal(decideChillStart('workspace', countdown, options, 61_000).kind, 'finish-expired');
  assert.equal(decideChillStart('workspace', countdown, options, 60_999).kind, 'recover');
  assert.equal(decideChillStart('workspace', null, options, 61_000).kind, 'start');
});

test('every invalid start has a visible reason', () => {
  for (const [uid, input] of [
    ['', options], ['workspace', { ...options, mode: 'countdown' }],
    ['workspace', { ...options, reminderSeconds: 0 }], ['workspace', { ...options, durationSeconds: 86_401, mode: 'countdown' }],
  ] as [string, ChillOptions][]) {
    const result = decideChillStart(uid, null, input, 2000);
    assert.equal(result.kind, 'invalid');
    assert.ok('error' in result && result.error.length > 0);
  }
});
