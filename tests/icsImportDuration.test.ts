import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIcsCalendar } from '../src/utils/icsImport';

function calendar(end: string): string {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:long-trip', 'SUMMARY:Long trip',
    'DTSTART:20261114T120000', `DTEND:${end}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}

test('an eight-day timed import preserves its final partial calendar day', () => {
  const result = parseIcsCalendar(calendar('20261122T120000'));
  assert.equal(result.skippedEvents, 0);
  assert.equal(result.events.length, 9);
  assert.equal(result.events[0].dateId, '2026-11-14');
  assert.equal(result.events[0].startTime, '12:00');
  assert.equal(result.events[0].endTime, '24:00');
  const last = result.events.at(-1)!;
  assert.equal(last.dateId, '2026-11-22');
  assert.equal(last.startTime, '00:00');
  assert.equal(last.endTime, '12:00');
});

test('oversized timed events still fail safely before importing partial entries', () => {
  const result = parseIcsCalendar(calendar('20261123T120000'));
  assert.equal(result.events.length, 0);
  assert.equal(result.skippedEvents, 1);
  assert.match(result.warnings.join(' '), /more than 8 days/);
});
