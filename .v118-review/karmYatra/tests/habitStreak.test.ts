// Protect daily streaks: an unfinished today is still open, so it must not show 0
// or count as a break while yesterday and earlier days are complete.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getHabitStreakStats } from '../src/utils/habitSchedule';
import type { HabitDefinition, HabitHistory } from '../src/types/habits';

const habit: HabitDefinition = { id: 'read', name: 'Read', type: 'checkmark' };
const today = new Date(2026, 11, 10, 13); // 10 Dec 2026, afternoon

function dayId(offsetFromToday: number): string {
  const date = new Date(today);
  date.setDate(date.getDate() - offsetFromToday);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function history(finishedOffsets: number[]): HabitHistory {
  return { read: Object.fromEntries(finishedOffsets.map((offset) => [dayId(offset), { status: 'finished' }])) };
}

test('an unfinished today keeps a streak from the two previous days alive', () => {
  const stats = getHabitStreakStats(habit, history([1, 2]), today);
  assert.equal(stats.current, 2);
  // The last real break is three days ago, not today.
  assert.equal(stats.lastBrokenDate, dayId(3));
});

test('finishing today extends the streak by one day', () => {
  assert.equal(getHabitStreakStats(habit, history([0, 1, 2]), today).current, 3);
});

test('a missed yesterday still ends the current streak and is reported as the last break', () => {
  const stats = getHabitStreakStats(habit, history([2, 3]), today);
  assert.equal(stats.current, 0);
  assert.equal(stats.lastBrokenDate, dayId(1));
});

test('an unfinished today never becomes the last break', () => {
  const stats = getHabitStreakStats(habit, history([1, 2, 3]), today);
  assert.equal(stats.best, 3);
  assert.notEqual(stats.lastBrokenDate, dayId(0));
});
