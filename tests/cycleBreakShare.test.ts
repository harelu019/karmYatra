import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cycleBreakShare } from '../src/utils/cycleBreakShare';

test('Pomodoro counts the long break in place of the last short break', () => {
  const result = cycleBreakShare('pomodoro', 25, 5, 15, 4);
  assert.deepEqual([result.focusMinutes, result.breakMinutes, result.totalMinutes], [100, 30, 130]);
  assert.equal(result.percentage, 30 / 130 * 100);
  assert.deepEqual(cycleBreakShare('pomodoro', 25, 5, 20, 1), { focusMinutes: 25, breakMinutes: 20, totalMinutes: 45, percentage: 20 / 45 * 100 });
});
test('Ultradian uses one focus and one recovery regardless of Pomodoro settings', () => {
  const result = cycleBreakShare('ultradian', 90, 5, 20, 4);
  assert.deepEqual([result.focusMinutes, result.breakMinutes, result.totalMinutes], [90, 20, 110]);
  assert.equal(result.percentage, 20 / 110 * 100);
});
