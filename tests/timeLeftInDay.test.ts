import test from 'node:test';
import assert from 'node:assert/strict';
import { timeLeftInDayMinutes } from '../src/utils/timeLeftInDay';
const at = (day: number, h: number, m = 0) => new Date(2026, 10, day, h, m).getTime();
test('remaining time follows saved bedtime and stops at zero', () => {
  assert.equal(timeLeftInDayMinutes('2026-11-11', '23:00', 4, at(11, 19, 30)), 210);
  assert.equal(timeLeftInDayMinutes('2026-11-11', '23:00', 4, at(11, 23, 30)), 0);
});
test('post-midnight bedtime belongs to the same planning day', () => {
  assert.equal(timeLeftInDayMinutes('2026-11-11', '01:00', 4, at(11, 23)), 120);
  assert.equal(timeLeftInDayMinutes('2026-11-11', '01:00', 4, at(12, 0, 30)), 30);
  assert.equal(timeLeftInDayMinutes('2026-11-11', 'invalid', 4, at(11, 19)), null);
});
