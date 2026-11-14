import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createScopedRequestGate } from '../src/utils/scopedRequest';

test('weekly review requests cannot commit after account or week changes', () => {
  const gate = createScopedRequestGate();
  gate.setScope('alice:2026-W46');
  const alice = gate.begin('alice:2026-W46')!;
  gate.setScope('bob:2026-W46');
  assert.equal(alice(), false);
  assert.equal(gate.begin('alice:2026-W46'), null, 'old save completion cannot launch a refresh');
  const bob = gate.begin('bob:2026-W46')!;
  gate.setScope('bob:2026-W47');
  assert.equal(bob(), false);
  gate.setScope('alice:2026-W46');
  assert.equal(alice(), false, 'switching back cannot reactivate an old result');
});

test('newer refreshes and unmount invalidate late successes and errors', () => {
  const gate = createScopedRequestGate();
  gate.setScope('alice:2026-W46');
  const first = gate.begin('alice:2026-W46')!;
  const second = gate.begin('alice:2026-W46')!;
  assert.equal(first(), false);
  assert.equal(second(), true);
  gate.invalidate();
  assert.equal(second(), false);
  assert.equal(gate.begin('alice:2026-W46'), null);
  gate.activate();
  assert.equal(gate.begin('alice:2026-W46')!(), true);
});
