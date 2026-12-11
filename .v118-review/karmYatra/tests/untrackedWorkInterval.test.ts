import test from 'node:test';
import assert from 'node:assert/strict';
import { untrackedWorkInterval } from '../src/utils/untrackedWorkInterval';

const local = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute).getTime();

test('check-ins use a half-open wake-to-bedtime window and discard idle time before wake-up', () => {
  const idle = local(11, 5);
  assert.equal(untrackedWorkInterval(local(11, 6, 59), idle, '07:00', '23:00'), null);
  assert.deepEqual(untrackedWorkInterval(local(11, 7), idle, '07:00', '23:00'), {
    startedAt: local(11, 7), endedAt: local(11, 7),
  });
  assert.deepEqual(untrackedWorkInterval(local(11, 7, 15), idle, '07:00', '23:00'), {
    startedAt: local(11, 7), endedAt: local(11, 7, 15),
  });
  assert.equal(untrackedWorkInterval(local(11, 23), idle, '07:00', '23:00'), null);
});

test('working windows can cross midnight and still honor the latest idle reset', () => {
  assert.deepEqual(untrackedWorkInterval(local(12, 1), local(11, 23), '21:30', '06:00'), {
    startedAt: local(11, 23), endedAt: local(12, 1),
  });
  assert.equal(untrackedWorkInterval(local(12, 6), local(11, 23), '21:30', '06:00'), null);
  assert.equal(untrackedWorkInterval(local(12, 21, 29), local(11, 23), '21:30', '06:00'), null);
});

test('invalid settings suppress offers and a clock rollback cannot create negative idle time', () => {
  const now = local(11, 12);
  assert.equal(untrackedWorkInterval(now, now, '24:00', '23:00'), null);
  assert.equal(untrackedWorkInterval(now, now, '07:00', '07:00'), null);
  assert.deepEqual(untrackedWorkInterval(now, local(11, 13), '07:00', '23:00'), { startedAt: now, endedAt: now });
});

test('actualStartTime and actualEndTime override configured wake and bedtime windows', () => {
  const actualStart = local(11, 8, 30);
  const actualEnd = local(11, 21, 0);
  const idle = local(11, 8);

  // Before actual start: offers are suppressed
  assert.equal(untrackedWorkInterval(local(11, 8, 15), idle, '07:00', '23:00', actualStart, actualEnd), null);

  // At or after actual start: interval starts at actualStart
  assert.deepEqual(untrackedWorkInterval(local(11, 9, 0), idle, '07:00', '23:00', actualStart, actualEnd), {
    startedAt: actualStart,
    endedAt: local(11, 9, 0),
  });

  // At or after actual end: offers are suppressed
  assert.equal(untrackedWorkInterval(local(11, 21, 30), idle, '07:00', '23:00', actualStart, actualEnd), null);
});

