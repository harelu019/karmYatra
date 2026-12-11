// Protect the shared wall clock: reads must be stable inside one bucket, so nested
// renders can never disagree (the cause of React error #185), and timers must stop
// when nobody is subscribed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bucketStart,
  getWallClock,
  msUntilNextBucket,
  readWallClock,
  subscribeWallClock,
} from '../src/lib/wallClockStore';

test('wall clock reads inside one bucket return the same value, so nested renders agree', () => {
  const clock = getWallClock(30_000, 0);
  const base = 1_800_000_000_000 - (1_800_000_000_000 % 30_000); // start of a bucket
  const first = readWallClock(clock, base + 1);
  assert.equal(readWallClock(clock, base + 9_000), first);
  assert.equal(readWallClock(clock, base + 29_999), first);
});

test('wall clock moves forward exactly at the aligned boundary', () => {
  const clock = getWallClock(1_000, 250);
  const at = 5_000 * 1_000 + 250;
  assert.equal(readWallClock(clock, at), at);
  assert.equal(readWallClock(clock, at + 999), at);
  assert.equal(readWallClock(clock, at + 1_000), at + 1_000);
});

test('next tick is always scheduled a positive interval away, even exactly on a boundary', () => {
  assert.equal(msUntilNextBucket(60_000, 60_000, 0), 60_000);
  assert.equal(msUntilNextBucket(60_001, 60_000, 0), 59_999);
});

test('origins that differ by a whole resolution share one clock', () => {
  assert.equal(getWallClock(1_000, 250), getWallClock(1_000, 250 + 5_000));
  assert.equal(bucketStart(3, 1_000, 250), 3_250);
});

test('wall clock timer runs only while subscribed and stops after the last unsubscribe', () => {
  const clock = getWallClock(60_000, 0);
  const unsubscribeA = subscribeWallClock(clock, () => {});
  const unsubscribeB = subscribeWallClock(clock, () => {});
  assert.notEqual(clock.timer, undefined, 'the first subscriber starts the timer');
  unsubscribeA();
  assert.notEqual(clock.timer, undefined, 'one subscriber still keeps the timer alive');
  unsubscribeB();
  assert.equal(clock.timer, undefined, 'the last unsubscribe clears the timer');
  assert.equal(clock.listeners.size, 0);
});
