import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCalendarAlertPlan, calendarOccurrenceKey, emptyCalendarAlertPreferences, calendarReminderIssue, normalizeCalendarReminder, type CalendarAlertPreferences } from '../src/lib/alerts/sources/calendar';
import { decodeCalendarAlertPreferences, readCalendarAlertPreferences, setCalendarAlertSourceEnabled, setCalendarEventReminder, subscribeCalendarAlertPreferences } from '../src/lib/storage/calendarAlertPreferences';
import { parseIcsCalendar } from '../src/utils/icsImport';
import { fetchGoogleCalendarChanges } from '../src/utils/googleCalendar';
import type { CalendarEvent } from '../src/hooks/useCalendarEvents';

Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });
const event = (changes: Partial<CalendarEvent> = {}): CalendarEvent => ({ id: 'one', title: 'Meeting', dateId: '2026-11-14', startTime: '10:00', endTime: '11:00', createdAt: '2026-11-01T00:00:00Z', source: 'manual', ...changes });
const preferences = (): CalendarAlertPreferences => ({ ...emptyCalendarAlertPreferences(), sources: { manual: true, ics: true, google: true } });
const importEvents = (lines: string[]) => parseIcsCalendar(['BEGIN:VCALENDAR', ...lines, 'END:VCALENDAR'].join('\r\n'), 'work.ics').events.map(item => ({ ...item, createdAt: 'now' }));

test('every source is opt-in, per-occurrence disable wins and removed events have no schedule', () => {
  const manual = event(); const options = preferences();
  assert.deepEqual(buildCalendarAlertPlan([manual], emptyCalendarAlertPreferences(), 'a'), []);
  assert.equal(buildCalendarAlertPlan([manual], options, 'a').length, 1);
  options.overrides[calendarOccurrenceKey(manual)] = { enabled: false, minutesBefore: 0 };
  assert.deepEqual(buildCalendarAlertPlan([manual], options, 'a'), []);
  assert.deepEqual(buildCalendarAlertPlan([], preferences(), 'a'), []);
});
test('source identity isolates calendars, series, installations and namespace without title-based revisions', () => {
  const imported = event({ source: 'ics', sourceCalendarId: 'a|b', sourceEventUid: 'c', sourceOccurrenceId: 'single', sourceTimeSemantics: 'instant', sourceStartAt: '2026-11-14T10:00:00Z' });
  assert.notEqual(calendarOccurrenceKey(imported), calendarOccurrenceKey({ ...imported, sourceCalendarId: 'a', sourceEventUid: 'b|c' }));
  const first = buildCalendarAlertPlan([imported], preferences(), 'account-a')[0];
  assert.equal(first.id, buildCalendarAlertPlan([{ ...imported, title: 'Changed title', notes: 'Changed notes' }], preferences(), 'account-a')[0].id);
  assert.notEqual(first.id, buildCalendarAlertPlan([{ ...imported, sourceStartAt: '2026-11-14T12:00:00Z' }], preferences(), 'account-a')[0].id);
  assert.notEqual(first.id, buildCalendarAlertPlan([imported], preferences(), 'account-b')[0].id);
});
test('ICS multi-day occurrence retains original instants and schedules exactly once regardless of segment order', () => {
  const events = importEvents(['BEGIN:VEVENT', 'UID:overnight', 'DTSTART:20261114T230000Z', 'DTEND:20261116T010000Z', 'SUMMARY:Long event', 'END:VEVENT']);
  assert.ok(events.length >= 2);
  assert.ok(events.every(item => item.sourceStartAt === '2026-11-14T23:00:00.000Z' && item.sourceEndAt === '2026-11-16T01:00:00.000Z'));
  const plan = buildCalendarAlertPlan(events.reverse(), preferences(), 'a');
  assert.equal(plan.length, 1); assert.equal(plan[0].fireAt, Date.parse('2026-11-14T22:50:00Z'));
});
test('ICS moved exceptions keep recurrence identity while cancelled exceptions disappear', () => {
  const events = importEvents(['BEGIN:VEVENT', 'UID:series', 'DTSTART:20261114T100000Z', 'DTEND:20261114T110000Z', 'RRULE:FREQ=DAILY;COUNT=3', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:series', 'RECURRENCE-ID:20261115T100000Z', 'DTSTART:20261115T140000Z', 'DTEND:20261115T150000Z', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:series', 'RECURRENCE-ID:20261116T100000Z', 'STATUS:CANCELLED', 'END:VEVENT']);
  assert.equal(events.length, 2);
  assert.equal(events[1].sourceOccurrenceId, String(Date.parse('2026-11-15T10:00:00Z') / 1000));
  assert.equal(events[1].sourceStartAt, '2026-11-15T14:00:00.000Z');
});
test('floating time follows local civil time while zoned time retains its instant through timezone travel', () => {
  const originalZone = process.env.TZ;
  try {
    process.env.TZ = 'UTC';
    const events = importEvents(['BEGIN:VEVENT', 'UID:floating', 'DTSTART:20261114T100000', 'DTEND:20261114T110000', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:zoned', 'DTSTART;TZID=America/New_York:20261114T100000', 'DTEND;TZID=America/New_York:20261114T110000', 'END:VEVENT']);
    const floating = events.find(item => item.sourceEventUid === 'floating')!;
    const zoned = events.find(item => item.sourceEventUid === 'zoned')!;
    assert.equal(floating.sourceTimeSemantics, 'floating'); assert.equal(zoned.sourceTimeZone, 'America/New_York');
    process.env.TZ = 'Asia/Kolkata';
    assert.equal(buildCalendarAlertPlan([floating], preferences(), 'a')[0].fireAt, Date.parse('2026-11-14T09:50:00+05:30'));
    assert.equal(buildCalendarAlertPlan([zoned], preferences(), 'a')[0].fireAt, Date.parse('2026-11-14T14:50:00Z'));
  } finally { if (originalZone === undefined) delete process.env.TZ; else process.env.TZ = originalZone; }
});
test('all-day multi-day events require one explicit local reminder time and never default to midnight', () => {
  const events = importEvents(['BEGIN:VEVENT', 'UID:holiday', 'DTSTART;VALUE=DATE:20261114', 'DTEND;VALUE=DATE:20261117', 'END:VEVENT']);
  const options = preferences();
  assert.equal(events.length, 3); assert.deepEqual(buildCalendarAlertPlan(events, options, 'a'), []);
  options.overrides[calendarOccurrenceKey(events[0])] = { enabled: true, minutesBefore: 0, allDayTime: '09:00' };
  const plan = buildCalendarAlertPlan(events, options, 'a');
  assert.equal(plan.length, 1); assert.equal(plan[0].fireAt, Date.parse('2026-11-14T09:00:00'));
});
test('lossy imported records need reimport/resync rather than invented timezone or segment alarms', () => {
  const old = event({ source: 'google', sourceOccurrenceId: 'old' });
  assert.match(calendarReminderIssue(old)!, /resync/);
  assert.deepEqual(buildCalendarAlertPlan([old], preferences(), 'a'), []);
  assert.equal(buildCalendarAlertPlan([event()], preferences(), 'a').length, 1);
});
test('Google materialization retains original timestamps and all-day dates on every display segment', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ items: [
    { id: 'timed', start: { dateTime: '2026-11-14T23:00:00Z', timeZone: 'UTC' }, end: { dateTime: '2026-11-16T01:00:00Z' } },
    { id: 'all', start: { date: '2026-11-14' }, end: { date: '2026-11-17' } },
  ], nextSyncToken: 'cursor' }), { status: 200 });
  try {
    const imported = await fetchGoogleCalendarChanges({ accessToken: 'test', sourceCalendarId: 'calendar', sourceCalendarName: 'Work' });
    assert.ok('events' in imported);
    if (!('events' in imported)) return;
    const timed = imported.events.filter(item => item.sourceOccurrenceId === 'timed');
    assert.ok(timed.length >= 2); assert.ok(timed.every(item => item.sourceStartAt === '2026-11-14T23:00:00Z' && item.sourceTimeZone === 'UTC'));
    assert.ok(imported.events.filter(item => item.sourceOccurrenceId === 'all').every(item => item.sourceStartDate === '2026-11-14' && item.sourceEndDate === '2026-11-17'));
    assert.equal(buildCalendarAlertPlan(imported.events.map(item => ({ ...item, createdAt: 'now' })), preferences(), 'a').length, 1);
  } finally { globalThis.fetch = originalFetch; }
});
test('local occurrence overrides persist across refreshes, serialize concurrent writes and stay workspace isolated', async () => {
  const uid = 'calendar-preferences-tests'; let notified = 0;
  const stop = subscribeCalendarAlertPreferences(uid, () => { notified++; });
  const sourceEvent = event({ source: 'ics', sourceCalendarId: 'work', sourceEventUid: 'meeting', sourceOccurrenceId: 'single' });
  await Promise.all([setCalendarAlertSourceEnabled(uid, 'ics', true), setCalendarEventReminder(uid, sourceEvent, { enabled: true, minutesBefore: 30 })]);
  const stored = await readCalendarAlertPreferences(uid);
  const refreshed = { ...sourceEvent, id: 'new-segment-id', title: 'Refreshed' };
  assert.equal(stored.sources.ics, true); assert.equal(stored.overrides[calendarOccurrenceKey(refreshed)].minutesBefore, 30);
  assert.deepEqual(await readCalendarAlertPreferences('other-calendar-workspace'), emptyCalendarAlertPreferences());
  assert.equal(notified, 2);
  await setCalendarEventReminder(uid, sourceEvent, null);
  assert.deepEqual((await readCalendarAlertPreferences(uid)).overrides, {}); stop();
});
test('invalid reminder settings cannot arm alarms through restored preferences', () => {
  assert.throws(() => normalizeCalendarReminder({ enabled: true, minutesBefore: -1 }));
  assert.throws(() => normalizeCalendarReminder({ enabled: true, minutesBefore: Infinity }));
  assert.throws(() => normalizeCalendarReminder({ enabled: true, minutesBefore: 10, allDayTime: '24:00' }));
  const restored = decodeCalendarAlertPreferences({ version: 1, sources: { google: true, manual: 'true' }, overrides: { invalid: { enabled: true, minutesBefore: '10' } } });
  assert.equal(restored.sources.google, true); assert.equal(restored.sources.manual, false); assert.deepEqual(restored.overrides, {});
});

test('opt-in timestamp suppresses historical reminders while compact IDs and exact event routes remain bounded', () => {
  const options = preferences();
  options.enabledAt = { manual: Date.parse('2026-11-14T10:00:00') };
  assert.deepEqual(buildCalendarAlertPlan([event()], options, 'a'), []);
  const future = event({ id: 'next', startTime: '11:00', endTime: '12:00' });
  const plan = buildCalendarAlertPlan([future], options, 'a')[0];
  assert.equal(plan.route, '/schedule?date=2026-11-14&event=next');
  const long = event({ id: 'very-long'.repeat(1000) });
  const longPlan = buildCalendarAlertPlan([long], preferences(), 'account'.repeat(1000))[0];
  assert.ok(longPlan.id.length < 100); assert.equal(longPlan.route, '/schedule?date=2026-11-14');
});
test('offline reimport retains identity and local override without producing a second logical occurrence', () => {
  const first = importEvents(['BEGIN:VEVENT', 'UID:single-meeting', 'DTSTART:20261114T100000Z', 'DTEND:20261114T110000Z', 'SUMMARY:Original', 'END:VEVENT']);
  const second = importEvents(['BEGIN:VEVENT', 'UID:single-meeting', 'DTSTART:20261114T120000Z', 'DTEND:20261114T130000Z', 'SUMMARY:Moved', 'END:VEVENT']);
  assert.equal(calendarOccurrenceKey(first[0]), calendarOccurrenceKey(second[0]));
  const options = preferences(); options.overrides[calendarOccurrenceKey(first[0])] = { enabled: true, minutesBefore: 30 };
  const replaced = new Map([...first, ...second].map(item => [item.id, item]));
  const plan = buildCalendarAlertPlan([...replaced.values()], options, 'a');
  assert.equal(plan.length, 1); assert.equal(plan[0].fireAt, Date.parse('2026-11-14T11:30:00Z'));
});
test('floating recurrence occurrence identities survive reimport after timezone travel', () => {
  const originalZone = process.env.TZ;
  const input = ['BEGIN:VEVENT', 'UID:floating-series', 'DTSTART:20261114T100000', 'DTEND:20261114T110000', 'RRULE:FREQ=DAILY;COUNT=2', 'END:VEVENT'];
  try {
    process.env.TZ = 'UTC'; const first = importEvents(input);
    process.env.TZ = 'Asia/Kolkata'; const second = importEvents(input);
    assert.deepEqual(first.map(calendarOccurrenceKey), second.map(calendarOccurrenceKey));
  } finally { if (originalZone === undefined) delete process.env.TZ; else process.env.TZ = originalZone; }
});
