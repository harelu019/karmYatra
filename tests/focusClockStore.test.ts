import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFocusClockStore } from '../src/utils/focusClockStore';
import { createLatestActionMap } from '../src/utils/focusLatestActions';

test('clock ticks notify only clock subscribers, suppress duplicates, and honor unsubscribe', () => {
  const clock = createFocusClockStore(1500);
  let calls = 0;
  const unsubscribe = clock.subscribe(() => { calls++; });
  clock.set(1499);
  clock.set(1499);
  clock.set(previous => previous - 1);
  assert.equal(clock.getSnapshot(), 1498);
  assert.equal(calls, 2);
  unsubscribe();
  clock.set(1497);
  assert.equal(calls, 2);
});

test('action identities remain stable and use the latest session logic', () => {
  let current = { pause: () => 'first', resume: (value: number) => value + 1 };
  const getAction = createLatestActionMap(() => current);
  const pause = getAction('pause');
  const resume = getAction('resume');
  current = { pause: () => 'second', resume: (value: number) => value + 2 };
  assert.equal(getAction('pause'), pause);
  assert.equal(getAction('resume'), resume);
  assert.equal(pause(), 'second');
  assert.equal(resume(3), 5);
});
