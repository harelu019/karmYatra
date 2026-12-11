import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyDeviceGoogleCalendarSync, clearDeviceGoogleCalendar, GoogleCalendarCacheChangedError, readGoogleCalendarCache, setDeviceGoogleCalendarInterval, subscribeGoogleCalendarCache } from '../src/lib/storage/googleCalendarCache';
import { migrateLegacyGoogleCalendar } from '../src/lib/storage/googleCalendarMigration';
import { validateBackup } from '../src/utils/backupValidation';
import type { GoogleCalendarEventInput } from '../src/utils/googleCalendar';

Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });
const connection = { accountEmail: 'calendar@example.com', sourceCalendarId: 'source-a', connectedAt: '2026-11-03T00:00:00Z', syncToken: 'cursor-1' };
const event = (id: string, occurrence = id): GoogleCalendarEventInput => ({ id, title: id, dateId: '2026-11-03', startTime: '10:00', endTime: '11:00', source: 'google', sourceCalendarId: 'source-a', sourceCalendarName: 'Calendar', sourceEventUid: 'series-a', sourceOccurrenceId: occurrence, isAllDay: false });
const tombstones: { deletedOccurrenceIds: string[]; deletedSeriesIds: string[] } = { deletedOccurrenceIds: [], deletedSeriesIds: [] };
async function sync(uid: string, imported: GoogleCalendarEventInput[], fullSync = false, deleted = tombstones) {
  const cache = await readGoogleCalendarCache(uid);
  return applyDeviceGoogleCalendarSync(uid, { sourceId: 'source-a', imported, fullSync, tombstones: deleted, expectedRevision: cache.revision, connection });
}

test('Google events and checkpoint persist in device storage, isolated by signed-in workspace', async () => {
  await sync('cloud-account-a', [event('event-a')], true);
  const fresh = await readGoogleCalendarCache('cloud-account-a');
  assert.equal(fresh.events[0].title, 'event-a');
  assert.equal(fresh.connection?.syncToken, 'cursor-1');
  assert.deepEqual((await readGoogleCalendarCache('cloud-account-b')).events, []);
  assert.equal((await readGoogleCalendarCache('cloud-account-b')).connection, null);
});
test('updated occurrences replace old segments without deleting their new versions', async () => {
  const uid = 'update-occurrence';
  await sync(uid, [event('old-day', 'occurrence'), event('same-id', 'occurrence'), event('unrelated', 'other')], true);
  const created = (await readGoogleCalendarCache(uid)).events.find(item => item.id === 'same-id')!.createdAt;
  const result = await sync(uid, [{ ...event('same-id', 'occurrence'), title: 'Updated' }, event('new-day', 'occurrence')]);
  const events = (await readGoogleCalendarCache(uid)).events;
  assert.deepEqual(events.map(item => item.id).sort(), ['new-day', 'same-id', 'unrelated']);
  assert.equal(events.find(item => item.id === 'same-id')?.title, 'Updated');
  assert.equal(events.find(item => item.id === 'same-id')?.createdAt, created);
  assert.equal(result.removed, 1);
});
test('cancellation, full refresh and account replacement remove obsolete local events', async () => {
  const uid = 'deletions';
  await sync(uid, [event('a'), { ...event('b'), sourceEventUid: 'series-b' }], true);
  await sync(uid, [], false, { deletedOccurrenceIds: ['a'], deletedSeriesIds: [] });
  assert.deepEqual((await readGoogleCalendarCache(uid)).events.map(item => item.id), ['b']);
  await sync(uid, [], false, { deletedOccurrenceIds: [], deletedSeriesIds: ['series-b'] });
  assert.equal((await readGoogleCalendarCache(uid)).events.length, 0);
  await sync(uid, [event('old'), event('keep')], true);
  await sync(uid, [event('keep')], true);
  assert.deepEqual((await readGoogleCalendarCache(uid)).events.map(item => item.id), ['keep']);
  const current = await readGoogleCalendarCache(uid);
  await applyDeviceGoogleCalendarSync(uid, { sourceId: 'source-b', imported: [{ ...event('other-account'), sourceCalendarId: 'source-b' }], tombstones, fullSync: true, expectedRevision: current.revision, connection: { ...connection, sourceCalendarId: 'source-b', accountEmail: 'other@example.com' } });
  assert.deepEqual((await readGoogleCalendarCache(uid)).events.map(item => item.id), ['other-account']);
});
test('disconnect and newer sync results invalidate a slow response atomically', async () => {
  const uid = 'stale-results';
  await sync(uid, [event('first')], true);
  const stale = await readGoogleCalendarCache(uid);
  await clearDeviceGoogleCalendar(uid);
  await assert.rejects(applyDeviceGoogleCalendarSync(uid, { sourceId: 'source-a', imported: [event('late')], tombstones, fullSync: true, expectedRevision: stale.revision, connection }), GoogleCalendarCacheChangedError);
  const disconnected = await readGoogleCalendarCache(uid);
  assert.deepEqual(disconnected.events, []); assert.equal(disconnected.connection, null);
  await sync(uid, [event('latest')], true);
  await assert.rejects(applyDeviceGoogleCalendarSync(uid, { sourceId: 'source-a', imported: [], tombstones, fullSync: true, expectedRevision: disconnected.revision, connection }), GoogleCalendarCacheChangedError);
  assert.equal((await readGoogleCalendarCache(uid)).events[0].id, 'latest');
});
test('frequency changes stay local, preserve the cursor, and notify subscribers', async () => {
  const uid = 'frequency'; let notifications = 0;
  const stop = subscribeGoogleCalendarCache(uid, () => notifications++);
  await sync(uid, [event('saved')], true);
  await setDeviceGoogleCalendarInterval(uid, 15);
  assert.equal((await readGoogleCalendarCache(uid)).connection?.autoSyncIntervalMinutes, 15);
  assert.equal((await readGoogleCalendarCache(uid)).connection?.syncToken, 'cursor-1');
  assert.equal(notifications, 2); stop();
});
test('migration copies legacy data durably before deleting, and runs only once', async () => {
  const uid = 'migration'; let reads = 0, finishes = 0;
  const legacy = { ...event('legacy'), createdAt: '2026-11-01T00:00:00Z' };
  const adapter = { read: async () => { reads++; return { events: [legacy], connection, authoritative: true }; }, finish: async () => {
    finishes++; const stored = await readGoogleCalendarCache(uid);
    assert.equal(stored.events[0].id, 'legacy'); assert.equal(stored.connection?.accountEmail, connection.accountEmail);
    assert.equal(stored.connection?.syncToken, undefined);
  } };
  await migrateLegacyGoogleCalendar(uid, adapter);
  await migrateLegacyGoogleCalendar(uid, adapter);
  assert.equal(reads, 1); assert.equal(finishes, 1);
  assert.equal((await readGoogleCalendarCache(uid)).legacyMigrationComplete, true);
});
test('offline or failed migration never deletes uncopied data or marks cleanup complete', async () => {
  let finishes = 0;
  await assert.rejects(migrateLegacyGoogleCalendar('offline-migration', { read: async () => ({ events: [{ ...event('cached'), createdAt: 'now' }], connection, authoritative: false }), finish: async () => { finishes++; } }), /internet/);
  assert.equal(finishes, 0);
  assert.equal((await readGoogleCalendarCache('offline-migration')).events[0].id, 'cached');
  assert.equal((await readGoogleCalendarCache('offline-migration')).legacyMigrationComplete, false);
  await assert.rejects(migrateLegacyGoogleCalendar('failed-cleanup', { read: async () => ({ events: [{ ...event('recoverable'), createdAt: 'now' }], connection, authoritative: true }), finish: async () => { throw new Error('denied'); } }), /denied/);
  assert.equal((await readGoogleCalendarCache('failed-cleanup')).events[0].id, 'recoverable');
  assert.equal((await readGoogleCalendarCache('failed-cleanup')).legacyMigrationComplete, false);
});
test('a late legacy migration cannot reconnect a calendar the user disconnected', async () => {
  const uid = 'disconnect-before-migration';
  await clearDeviceGoogleCalendar(uid);
  await migrateLegacyGoogleCalendar(uid, { read: async () => ({ events: [{ ...event('old'), createdAt: 'now' }], connection, authoritative: true }), finish: async () => {} });
  const cache = await readGoogleCalendarCache(uid);
  assert.deepEqual(cache.events, []); assert.equal(cache.connection, null);
});
test('restoring older backups cannot send Google caches back to Firestore', () => {
  const restored = validateBackup({ schemaVersion: 2, data: { calendarEvents: [{ id: 'derived', source: 'google' }, { id: 'manual', title: 'Own event' }, { id: 'ics', source: 'ics' }] } });
  assert.deepEqual(restored.calendarEvents?.map(item => [item.id, item.source]), [['manual', 'manual'], ['ics', 'ics']]);
});
