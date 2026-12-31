import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseClockMinutes,
  resolveDayBoundaryTimes,
  computeAwakeWindowMinutes,
  remainingWakingMinutesUntilDayEnd,
  formatShortClock,
} from '../src/utils/dayWindow';
import { sanitizeSettings } from '../src/lib/settingsRegistry';

test('parseClockMinutes parses valid 24h clock strings and rejects invalid inputs', () => {
  assert.equal(parseClockMinutes('07:00'), 420);
  assert.equal(parseClockMinutes('23:30'), 1410);
  assert.equal(parseClockMinutes('00:00'), 0);
  assert.equal(parseClockMinutes('23:59'), 1439);
  assert.equal(parseClockMinutes('24:00'), null);
  assert.equal(parseClockMinutes('7:00'), null);
  assert.equal(parseClockMinutes('invalid'), null);
  assert.equal(parseClockMinutes(undefined), null);
});

test('resolveDayBoundaryTimes resolves explicit settings and legacy fallbacks', () => {
  const explicit = resolveDayBoundaryTimes({
    dayStartTime: '06:30',
    dayEndTime: '22:45',
  });
  assert.equal(explicit.wakeTime, '06:30');
  assert.equal(explicit.endTime, '22:45');
  assert.equal(explicit.wakeMinutes, 390);
  assert.equal(explicit.endMinutes, 1365);
  assert.equal(explicit.active, true);

  const legacyFallback = resolveDayBoundaryTimes({
    sleepBlockStart: '23:15',
    sleepBlockEnd: '07:15',
    sleepBlockEnabled: true,
  });
  assert.equal(legacyFallback.wakeTime, '07:15');
  assert.equal(legacyFallback.endTime, '23:15');
  assert.equal(legacyFallback.active, true);

  const disabled = resolveDayBoundaryTimes({
    sleepBlockStart: '23:00',
    sleepBlockEnd: '07:00',
    sleepBlockEnabled: false,
  });
  // Without explicit dayStartTime/dayEndTime, sleepBlockEnabled: false keeps active false
  assert.equal(disabled.active, false);
});

test('computeAwakeWindowMinutes calculates awake span across midnight', () => {
  assert.equal(computeAwakeWindowMinutes('07:00', '23:00'), 960); // 16 hours
  assert.equal(computeAwakeWindowMinutes('08:30', '00:30'), 960); // crosses midnight
  assert.equal(computeAwakeWindowMinutes('07:00', '07:00'), null); // equal
  assert.equal(computeAwakeWindowMinutes('bad', '23:00'), null);
});

test('remainingWakingMinutesUntilDayEnd computes time remaining until configured bedtime', () => {
  const dateId = '2026-11-20';
  const settings = {
    dayBoundaryHour: 4,
    dayStartTime: '07:00',
    dayEndTime: '23:00',
    sleepBlockEnabled: true,
  };

  // At 20:00 on Nov 20, 3 hours (180 mins) remain until 23:00
  const now20 = new Date(2026, 10, 20, 20, 0, 0).getTime();
  assert.equal(remainingWakingMinutesUntilDayEnd(dateId, settings, now20), 180);

  // At 23:30, after dayEndTime, remaining waking time is 0
  const nowLate = new Date(2026, 10, 20, 23, 30, 0).getTime();
  assert.equal(remainingWakingMinutesUntilDayEnd(dateId, settings, nowLate), 0);
});

test('formatShortClock formats time for 12h and 24h locales', () => {
  assert.equal(formatShortClock('07:00', '12h'), '7 AM');
  assert.equal(formatShortClock('07:30', '12h'), '7:30 AM');
  assert.equal(formatShortClock('12:00', '12h'), '12 PM');
  assert.equal(formatShortClock('15:45', '12h'), '3:45 PM');
  assert.equal(formatShortClock('00:00', '12h'), '12 AM');
  assert.equal(formatShortClock('15:45', '24h'), '15:45');
  assert.equal(formatShortClock('07:05', '24h'), '07:05');
});

test('sanitizeSettings mirrors explicit dayEndTime 00:00 over stale sleepBlockStart and calculates midnight remaining time cleanly', () => {
  const normalized = sanitizeSettings({
    dayBoundaryHour: 4,
    dayStartTime: '07:00',
    dayEndTime: '00:00',
    sleepBlockStart: '13:30',
    sleepBlockEnd: '07:00',
    sleepBlockEnabled: true,
  });
  const resolved = resolveDayBoundaryTimes(normalized);
  assert.equal(resolved.endTime, '00:00');
  assert.equal(resolved.wakeTime, '07:00');
  assert.equal(resolved.active, true);

  const dateId = '2026-11-20';
  assert.equal(
    remainingWakingMinutesUntilDayEnd(dateId, normalized, new Date(2026, 10, 20, 12, 0, 0).getTime()),
    720,
  );
  assert.equal(
    remainingWakingMinutesUntilDayEnd(dateId, normalized, new Date(2026, 10, 20, 23, 23, 0).getTime()),
    37,
  );
  assert.equal(
    remainingWakingMinutesUntilDayEnd(dateId, normalized, new Date(2026, 10, 21, 1, 30, 0).getTime()),
    0,
  );
});

