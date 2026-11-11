import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceDialMinutes, snapDialMinutes } from '../src/utils/durationDial';

test('many tiny pointer moves accumulate into a useful duration change', () => {
  let value = 25;
  for (let angle = 1; angle <= 90; angle++) value = advanceDialMinutes(value, angle - 1, angle);
  assert.equal(snapDialMinutes(value), 55);
});
test('zero crossing preserves drag direction, multiple turns, and bounds', () => {
  assert.equal(advanceDialMinutes(120, 359, 2), 121);
  assert.equal(advanceDialMinutes(120, 2, 359), 119);
  assert.equal(advanceDialMinutes(720, 0, 30), 720);
  assert.equal(advanceDialMinutes(1, 30, 0), 1);
  assert.equal(snapDialMinutes(149, 150), 150);
  let value = 180;
  for (let i = 0; i < 72; i++) value = advanceDialMinutes(value, (i * 10) % 360, ((i + 1) * 10) % 360);
  assert.equal(snapDialMinutes(value), 420);
});
