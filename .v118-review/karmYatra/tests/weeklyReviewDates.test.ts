import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getWeekId, getWeekDates } from '../src/utils/weeklyReviewDates';

test('ISO week IDs remain correct throughout the day when January starts on Friday', () => {
  for (const hour of [0, 1, 12, 23]) {
    assert.equal(getWeekId(new Date(2027, 0, 4, hour, 59)), '2027-W01');
    assert.equal(getWeekId(new Date(2027, 0, 10, hour, 59)), '2027-W01');
    assert.equal(getWeekId(new Date(2027, 0, 11, hour, 59)), '2027-W02');
  }
});

test('ISO week dates round-trip across years, leap days, and DST transitions', () => {
  assert.equal(getWeekId(new Date(2027, 0, 1, 12)), '2026-W53');
  assert.deepEqual(getWeekDates('2026-W53'), { start: '2026-12-28', end: '2027-01-03' });
  for (const zone of ['UTC', 'Asia/Kolkata', 'America/New_York', 'Europe/Berlin']) {
    const previousZone = process.env.TZ;
    process.env.TZ = zone;
    try {
      for (const [year, month, day, weekId] of [[2024, 1, 29, '2024-W09'], [2027, 2, 15, '2027-W11'], [2027, 10, 8, '2027-W45']] as const) {
        assert.equal(getWeekId(new Date(year, month, day, 23, 59)), weekId, zone);
        const { start, end } = getWeekDates(weekId);
        assert.equal(getWeekId(new Date(`${start}T00:00:00`)), weekId, zone);
        assert.equal(getWeekId(new Date(`${end}T23:59:59`)), weekId, zone);
      }
    } finally {
      if (previousZone === undefined) delete process.env.TZ;
      else process.env.TZ = previousZone;
    }
  }
});

test('invalid week IDs cannot roll silently into another year', () => {
  for (const value of ['2027-W00', '2027-W53', '2026-W54', '2026-W1', 'bad']) {
    assert.throws(() => getWeekDates(value), /Invalid ISO week/);
  }
});
