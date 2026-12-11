import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validatePromiseIntentReplay } from '../src/utils/promiseIntentReplay';

const before = { status: 'broken', healCount: 0, healLimit: 2, breakCount: 1, healedAt: [], title: 'Practice' };
const intent = { id: 'heal-once', createdAt: '2026-11-24T10:00:00Z', before };

test('promise replay receipt tolerates a lost acknowledgement without healing twice', () => {
  assert.equal(validatePromiseIntentReplay({ ...before, status: 'active', healCount: 1, lastPromiseIntentId: intent.id }, intent), 'already-saved');
});

test('promise replay rejects remote lifecycle changes but preserves unrelated edits', () => {
  assert.equal(validatePromiseIntentReplay({ ...before, title: 'Edited elsewhere' }, intent), 'apply');
  for (const change of [{ status: 'active' }, { healCount: 1 }, { healLimit: 0 }, { breakCount: 2 }, { healedAt: ['earlier'] }]) {
    assert.throws(() => validatePromiseIntentReplay({ ...before, ...change }, intent), /changed after your action/);
  }
  assert.throws(() => validatePromiseIntentReplay({ ...before, title: 'Edited elsewhere' }, intent, ['title']), /changed after your action/);
});

test('legacy normalized lifecycle defaults compare fairly to stored documents', () => {
  assert.equal(validatePromiseIntentReplay({ status: 'active' }, { ...intent, before: { status: 'active', healCount: 0, healLimit: 2, breakCount: 0, healedAt: [] } }), 'apply');
});
