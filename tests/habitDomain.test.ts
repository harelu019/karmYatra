import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canStillHitWeeklyTarget, getHabitBacklog, getHabitStreakStats, getWeeklyTargetStatus, isScheduledOnDate } from '../src/utils/habitSchedule';
import { isHabitTargetMet } from '../src/utils/habitTargets';
import type { HabitDefinition, HabitHistory } from '../src/types/habits';

const habit = (patch: Partial<HabitDefinition> = {}): HabitDefinition => ({ id: 'habit', name: 'Read', type: 'checkmark', schedule: { type: 'daily' }, ...patch });
const weekly = (targetCount: number) => habit({ schedule: { type: 'weekly_frequency', targetCount } });
const history = (entries: HabitHistory['habit']): HabitHistory => ({ habit: entries });

test('weekly availability includes the unfinished current civil day at any hour', () => {
  const sunday = new Date(2026, 10, 15, 22, 15);
  assert.equal(canStillHitWeeklyTarget(weekly(1), {}, sunday), true);
  assert.equal(getWeeklyTargetStatus(weekly(1), {}, sunday), 'at_risk');
  assert.equal(getWeeklyTargetStatus(weekly(1), history({ '2026-11-15': { status: 'finished' } }), sunday), 'met');
});
test('completed, skipped and rest days are not counted as additional weekly opportunities', () => {
  const sunday = new Date(2026, 10, 15);
  assert.equal(canStillHitWeeklyTarget(weekly(2), history({ '2026-11-15': { status: 'finished' } }), sunday), false);
  assert.equal(getWeeklyTargetStatus(weekly(2), history({ '2026-11-15': { status: 'finished' } }), sunday), 'broken');
  assert.equal(getWeeklyTargetStatus(weekly(1), history({ '2026-11-15': { status: 'skipped' } }), sunday), 'broken');
  assert.equal(getWeeklyTargetStatus({ ...weekly(1), restDays: ['2026-11-15'] }, {}, sunday), 'broken');
});
test('numeric skipped values never count as weekly completion and time targets use the shared target rule', () => {
  const sunday = new Date(2026, 10, 15);
  const numeric = { ...weekly(1), type: 'numerical' as const, targetAtLeast: 10 };
  assert.equal(getWeeklyTargetStatus(numeric, history({ '2026-11-14': { status: 'skipped', value: 20 } }), sunday), 'at_risk');
  const timed = { ...weekly(1), type: 'time_based' as const, targetFocusMinutes: 30 };
  assert.equal(getWeeklyTargetStatus(timed, history({ '2026-11-14': { status: 'pending', value: 30 } }), sunday), 'met');
  const upperBound = { ...numeric, targetOperator: 'at_most' as const, targetAtLeast: 100, targetAtMost: 5 };
  assert.equal(getWeeklyTargetStatus(upperBound, history({ '2026-11-14': { status: 'pending', value: 3 } }), sunday), 'met');
  assert.equal(getWeeklyTargetStatus(upperBound, history({ '2026-11-14': { status: 'pending' } }), sunday), 'at_risk');
});
test('rest dates and scheduled skip weekdays bridge streaks without adding completions or debt', () => {
  const definition = habit({ type: 'numerical', targetAtLeast: 10, restDays: ['2026-11-14'], allowSkipDays: true, skipDays: [0], backlogTracking: { enabled: true, enabledSince: '2026-11-13' } });
  const logs = history({ '2026-11-13': { status: 'finished', value: 10 }, '2026-11-16': { status: 'finished', value: 10 } });
  assert.equal(isScheduledOnDate(definition, new Date(2026, 10, 14)), false);
  assert.equal(isScheduledOnDate(definition, new Date(2026, 10, 15)), false);
  assert.equal(getHabitStreakStats(definition, logs, new Date(2026, 10, 16)).current, 2);
  assert.equal(getHabitBacklog(definition, logs, new Date(2026, 10, 16)), 0);
});
test('an unfinished current week does not break the previous completed week before its deadline', () => {
  const definition = weekly(2);
  const logs = history({ '2026-11-03': { status: 'finished' }, '2026-11-05': { status: 'finished' } });
  const stats = getHabitStreakStats(definition, logs, new Date(2026, 10, 11, 15));
  assert.equal(stats.current, 1); assert.equal(stats.best, 1);
  assert.ok(stats.lastBrokenDate === null || stats.lastBrokenDate <= '2026-11-11');
  assert.equal(getHabitStreakStats(definition, logs, new Date(2026, 10, 15, 20)).current, 0);
});
test('future weekly check-ins do not inflate completion through an earlier review date', () => {
  const definition = weekly(2);
  const logs = history({ '2026-11-11': { status: 'finished' }, '2026-11-12': { status: 'finished' } });
  assert.equal(getWeeklyTargetStatus(definition, logs, new Date(2026, 10, 11, 20)), 'on_track');
  assert.equal(getHabitStreakStats(definition, logs, new Date(2026, 10, 11)).current, 0);
});
test('backlog baseline is inclusive, skipped-day policy is explicit, and readings do not mutate saved history', () => {
  const definition = habit({ type: 'numerical', targetAtLeast: 10, backlogTracking: { enabled: true, enabledSince: '2026-11-01', baselineDate: '2026-11-12', baselineBacklog: 7 } });
  const logs = history({ '2026-11-12': { status: 'finished', value: 100 }, '2026-11-13': { status: 'pending', value: 4 }, '2026-11-14': { status: 'skipped', value: 100 } });
  const before = JSON.stringify({ definition, logs });
  assert.equal(getHabitBacklog(definition, logs, new Date(2026, 10, 14)), 13);
  assert.equal(getHabitBacklog({ ...definition, backlogTracking: { ...definition.backlogTracking!, countSkippedDays: true } }, logs, new Date(2026, 10, 14)), 23);
  assert.equal(JSON.stringify({ definition, logs }), before);
});
test('invalid persisted backlog dates and non-finite values fail safely instead of poisoning totals', () => {
  const definition = habit({ type: 'numerical', targetAtLeast: 10, backlogTracking: { enabled: true, enabledSince: 'not-a-date' } });
  assert.equal(getHabitBacklog(definition, {}, new Date(2026, 10, 14)), null);
  assert.equal(getHabitBacklog({ ...definition, backlogTracking: { enabled: true, enabledSince: '2026-02-30' } }, {}, new Date(2026, 10, 14)), null);
  assert.equal(getHabitBacklog({ ...definition, backlogTracking: { enabled: true, enabledSince: '2026-11-14' } }, history({ '2026-11-14': { status: 'pending', value: NaN } }), new Date(2026, 10, 14)), 10);
  assert.equal(isHabitTargetMet(habit({ type: 'numerical' }), NaN), false);
  assert.equal(isHabitTargetMet(habit({ type: 'numerical' }), Infinity), false);
});
test('interval availability follows civil dates across DST rather than elapsed 24-hour periods', () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    const definition = habit({ schedule: { type: 'interval', anchorDate: '2026-03-07', intervalPeriod: 2 } });
    assert.equal(isScheduledOnDate(definition, new Date(2026, 2, 7)), true);
    assert.equal(isScheduledOnDate(definition, new Date(2026, 2, 8)), false);
    assert.equal(isScheduledOnDate(definition, new Date(2026, 2, 9)), true);
    assert.equal(isScheduledOnDate(definition, new Date(2026, 2, 6)), false);
  } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
});
