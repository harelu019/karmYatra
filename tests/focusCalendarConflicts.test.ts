import { test } from 'node:test';
import assert from 'node:assert/strict';
import { focusCalendarConflicts, focusConflictScheduleHref } from '../src/utils/focusCalendarConflicts.ts';

const now = new Date(2026, 10, 23, 10).getTime();
const end = now + 30 * 60_000;
const event = { id: 'meeting & review', dateId: '2026-11-23', startTime: '10:15', endTime: '11:00', isAllDay: false };

test('free events do not block focus; busy and legacy all-day entries retain conflicts', () => {
  const allDay = { ...event, isAllDay: true, startTime: '', endTime: '' };
  assert.equal(focusCalendarConflicts([{ ...allDay, availability: 'free' }, { ...event, availability: 'free' }], now, end).length, 0);
  assert.equal(focusCalendarConflicts([allDay, { ...allDay, availability: 'busy' }], now, end).length, 2);
  assert.equal(focusCalendarConflicts([{ ...allDay, dateId: '2026-11-22' }], now, end).length, 0);
});

test('timed overlaps respect boundaries, midnight segments, invalid dates and refreshed time', () => {
  assert.deepEqual(focusCalendarConflicts([event], now, end), [event]);
  assert.equal(focusCalendarConflicts([event], new Date(2026, 10, 23, 11).getTime(), new Date(2026, 10, 23, 12).getTime()).length, 0);
  assert.equal(focusCalendarConflicts([{ ...event, startTime: '10:30' }, { ...event, endTime: '10:00' }, { ...event, dateId: '2026-02-30', isAllDay: true }], now, end).length, 0);
  assert.equal(focusCalendarConflicts([{ ...event, startTime: '23:00', endTime: '24:00' }], new Date(2026, 10, 23, 23, 30).getTime(), new Date(2026, 10, 24).getTime()).length, 1);
});

test('conflict schedule link identifies the exact event and day', () => {
  const href = focusConflictScheduleHref(event);
  const url = new URL(href, 'https://example.com');
  assert.equal(url.pathname, '/schedule');
  assert.equal(url.searchParams.get('date'), event.dateId);
  assert.equal(url.searchParams.get('event'), event.id);
});
