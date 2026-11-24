import { test } from 'node:test';
import assert from 'node:assert/strict';
import { optimisticIntentPayload, projectOfflineIntents } from '../src/utils/offlineIntentProjection';
import type { OfflineIntentRecord } from '../src/lib/offlineIntentQueue';

const before = { id: 'promise', title: 'Keep going', status: 'broken', healCount: 0, healLimit: 2, breakCount: 1, completedAt: 'old' };
const after = { id: 'promise', title: 'Keep going', status: 'active', healCount: 1, healLimit: 2, breakCount: 1 };
function intent(overrides: Partial<OfflineIntentRecord> = {}): OfflineIntentRecord {
  return { id: 'intent', uid: 'account', kind: 'promiseHeal', label: 'Heal promise', createdAt: '2026-11-24T10:00:00Z', updatedAt: '2026-11-24T10:00:00Z', state: 'pending', attempts: 0,
    payload: { promiseId: 'promise', ...optimisticIntentPayload(before, after) }, ...overrides };
}

test('pending heal survives old and confirmed snapshots without consuming another heal', () => {
  const queued = [intent()];
  assert.deepEqual(projectOfflineIntents([before], queued, 'promise'), [after]);
  assert.deepEqual(projectOfflineIntents([after], queued, 'promise'), [after]);
  assert.deepEqual(projectOfflineIntents([after], queued, 'promise', true), [after]);
  assert.deepEqual(projectOfflineIntents([after], [intent({ state: 'replaying' })], 'promise'), [after]);
});

test('failed intent restores cached baseline and never pretends a later dependent command succeeded', () => {
  const failed = intent({ state: 'failed', lastError: 'Lifetime allowance changed' });
  const later = intent({ id: 'later', kind: 'promiseStatus', payload: { promiseId: 'promise', optimisticPatch: { status: 'completed' } } });
  assert.deepEqual(projectOfflineIntents([after], [failed, later], 'promise', true), [before]);
  const live = { ...before, title: 'Changed remotely', healLimit: 0 };
  assert.deepEqual(projectOfflineIntents([live], [failed, later], 'promise'), [live]);
  assert.deepEqual(projectOfflineIntents([live], [], 'promise'), [live]);
});

test('stored patch preserves unrelated live edits and deletion intent', () => {
  const live = { ...before, title: 'New title from another device', description: 'A note' };
  const projected = projectOfflineIntents([live], [intent()], 'promise')[0];
  assert.equal(projected.title, live.title);
  assert.equal(projected.description, 'A note');
  assert.equal('completedAt' in projected, false);
});

test('challenge moves appear in their destination range and disappear from origin after reload or snapshot', () => {
  const challenge = { id: 'challenge', dateId: '2026-11-24', title: 'Practice', status: 'open' };
  const moved = { ...challenge, dateId: '2026-11-25' };
  const queued = [intent({ kind: 'challengeReschedule', payload: { challengeId: 'challenge', fromDateId: challenge.dateId, toDateId: moved.dateId, ...optimisticIntentPayload(challenge, moved) } })];
  assert.deepEqual(projectOfflineIntents([challenge], queued, 'challenge'), [moved]);
  assert.deepEqual(projectOfflineIntents([], queued, 'challenge'), [moved]);
  assert.deepEqual(projectOfflineIntents([moved], queued, 'challenge', true), [moved]);
  assert.deepEqual(projectOfflineIntents([moved], [{ ...queued[0], state: 'failed' }], 'challenge', true), [challenge]);
  assert.deepEqual(projectOfflineIntents([], [{ ...queued[0], state: 'failed' }], 'challenge'), []);
});

test('an absent promise is not resurrected over an authoritative server deletion', () => {
  assert.deepEqual(projectOfflineIntents([], [intent()], 'promise'), []);
  assert.deepEqual(projectOfflineIntents([], [intent()], 'promise', true), [after]);
});

test('a later conflict preserves earlier pending projections while blocking dependent patches', () => {
  const first = intent();
  const later = intent({ id: 'later', kind: 'promiseStatus', state: 'failed', payload: { promiseId: 'promise', ...optimisticIntentPayload(after, { ...after, status: 'completed' }) } });
  const last = intent({ id: 'last', kind: 'promiseStatus', payload: { promiseId: 'promise', optimisticPatch: { status: 'archived' } } });
  assert.deepEqual(projectOfflineIntents([{ ...after, status: 'archived' }], [first, later, last], 'promise', true), [after]);
});
