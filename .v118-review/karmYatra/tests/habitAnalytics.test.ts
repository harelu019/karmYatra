// Protect the habit analytics rules: completion, weekday strength, heatmap placement and numeric totals.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { HabitDefinition, HabitHistory } from '../src/types/habits';
import {
  dailyIntensity,
  habitCompletionPercent,
  heatmapWeeks,
  numericTotals,
  weekdayCompletion,
  windowDates,
} from '../src/utils/habitAnalytics';

const checkmark: HabitDefinition = { id: 'read', name: 'Read', type: 'checkmark' } as HabitDefinition;
const today = '2026-12-10'; // a Thursday

test('window dates end today and are ordered oldest first', () => {
  assert.deepEqual(windowDates(today, 3), ['2026-12-08', '2026-12-09', '2026-12-10']);
});

test('completion percent counts only fully finished days in the window', () => {
  const history: HabitHistory = { read: { '2026-12-08': { status: 'finished' }, '2026-12-09': { status: 'skipped' } } };
  assert.equal(habitCompletionPercent(checkmark, history, windowDates(today, 3)), 33);
});

test('skipped days score a quarter and finished days a full point', () => {
  const history: HabitHistory = { read: { '2026-12-09': { status: 'skipped' }, '2026-12-10': { status: 'finished' } } };
  assert.deepEqual(dailyIntensity(checkmark, history, ['2026-12-09', '2026-12-10']), [0.25, 1]);
});

test('weekday strength counts only scheduled days, so unscheduled days cannot lower it', () => {
  const history: HabitHistory = { read: { '2026-12-07': { status: 'finished' } } }; // Monday
  const stats = weekdayCompletion(checkmark, history, windowDates('2026-12-13', 7));
  const monday = stats.find((stat) => stat.label === 'Mon');
  assert.equal(monday?.scheduledDays, 1);
  assert.equal(monday?.percent, 100);
  assert.equal(stats.length, 7);
});

test('the heatmap ends on today and marks days after today as future', () => {
  const grid = heatmapWeeks(checkmark, {}, today, 2);
  assert.equal(grid.length, 2);
  assert.equal(grid[1].length, 7);
  const todayCell = grid[1].find((cell) => cell?.date === today);
  assert.equal(todayCell?.future, false);
  const laterCell = grid[1].find((cell) => cell?.date === '2026-12-13');
  assert.equal(laterCell?.future, true);
});

test('numeric totals sum recorded values and average only the recorded days', () => {
  const numeric = { id: 'water', name: 'Water', type: 'numerical', targetAtLeast: 8 } as HabitDefinition;
  const history: HabitHistory = { water: { '2026-12-08': { status: 'pending', value: 6 }, '2026-12-09': { status: 'pending', value: 10 } } };
  assert.deepEqual(numericTotals(numeric, history, windowDates(today, 4)), { total: 16, average: 8, recordedDays: 2 });
});
