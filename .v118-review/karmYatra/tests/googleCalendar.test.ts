import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchGoogleCalendarChanges } from '../src/utils/googleCalendar.ts';

const originalFetch = globalThis.fetch;

test('Google Calendar full sync follows every page and returns the final sync token', async () => {
  const urls: URL[] = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    urls.push(url);
    const page = url.searchParams.get('pageToken');
    return new Response(JSON.stringify(page ? {
      items: [{ id: 'timed-event', summary: 'Review', start: { dateTime: '2026-10-29T10:00:00+05:30' }, end: { dateTime: '2026-10-29T10:30:00+05:30' } }],
      nextSyncToken: 'fresh-cursor',
    } : {
      items: [{ id: 'all-day', summary: 'Holiday', start: { date: '2026-10-29' }, end: { date: '2026-10-30' } }],
      nextPageToken: 'page-2',
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const result = await fetchGoogleCalendarChanges({ accessToken: 'access-token', sourceCalendarId: 'google_calendar', sourceCalendarName: 'Google Calendar' });
    assert.equal('nextSyncToken' in result ? result.nextSyncToken : '', 'fresh-cursor');
    assert.equal('events' in result ? result.events.length : 0, 2);
    assert.equal(urls.length, 2);
    assert.equal(urls[0].searchParams.get('maxResults'), '2500');
    assert.equal(urls[1].searchParams.get('pageToken'), 'page-2');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('expired Google Calendar sync tokens request a safe full refresh', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'Sync token expired' } }), { status: 410 });
  try {
    const result = await fetchGoogleCalendarChanges({
      accessToken: 'access-token', sourceCalendarId: 'google_calendar', sourceCalendarName: 'Google Calendar', syncToken: 'old-cursor',
    });
    assert.deepEqual(result, { invalidSyncToken: true });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('a token for an old Calendar account cannot overwrite a newly selected account cache', async () => {
  const { googleCalendarAccountForSync } = await import('../src/utils/googleCalendar');
  assert.throws(() => googleCalendarAccountForSync('new@example.com', 'old@example.com'), /Reconnect/);
  assert.equal(googleCalendarAccountForSync('NEW@example.com', 'new@example.com'), 'new@example.com');
  assert.equal(googleCalendarAccountForSync('old@example.com', 'old@example.com', 'new@example.com'), 'new@example.com');
  assert.throws(() => googleCalendarAccountForSync(), /Connect/);
});


test('Google availability survives all-day and timed materialization and opaque remains busy', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ items: [
    { id: 'free-holiday', transparency: 'transparent', start: { date: '2026-11-23' }, end: { date: '2026-11-25' } },
    { id: 'busy-holiday', start: { date: '2026-11-23' }, end: { date: '2026-11-24' } },
    { id: 'free-meeting', transparency: 'transparent', start: { dateTime: '2026-11-23T10:00:00Z' }, end: { dateTime: '2026-11-23T11:00:00Z' } },
    { id: 'invalid', transparency: 'transparent', start: { date: '2026-02-30' }, end: { date: '2026-03-04' } },
  ], nextSyncToken: 'cursor' }), { status: 200 });
  try {
    const result = await fetchGoogleCalendarChanges({ accessToken: 'token', sourceCalendarId: 'google', sourceCalendarName: 'Google' });
    assert.ok('events' in result);
    assert.equal(result.events.length, 4);
    assert.equal(result.events.filter(event => event.availability === 'free').length, 3);
    assert.equal(result.events.find(event => event.sourceOccurrenceId === 'busy-holiday')?.availability, 'busy');
    assert.equal(new Set(result.events.map(event => event.id)).size, 4);
  } finally { globalThis.fetch = originalFetch; }
});
