import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Timestamp } from 'firebase/firestore';
import { restoreBackupValue, serializeBackupValue } from '../src/utils/backupValues';
import { sessionTimestampIso, sessionTimestampMillis } from '../src/utils/sessionTime';

test('backup timestamps survive JSON export and restore with their original precision', () => {
  const source = {
    focusSessions: [{ startedAt: new Timestamp(1_700_000_000, 123_456_789), endedAt: new Timestamp(1_700_000_030, 987_654_321) }],
    chillSessions: [{ startedAt: new Timestamp(1_700_000_060, 456_789_123) }],
  };
  const fileData = JSON.parse(JSON.stringify(serializeBackupValue(source)));
  const restored = restoreBackupValue(fileData) as typeof source;

  assert.ok(restored.focusSessions[0].startedAt instanceof Timestamp);
  assert.deepEqual(
    [restored.focusSessions[0].startedAt.seconds, restored.focusSessions[0].startedAt.nanoseconds],
    [source.focusSessions[0].startedAt.seconds, source.focusSessions[0].startedAt.nanoseconds],
  );
  assert.ok(restored.chillSessions[0].startedAt instanceof Timestamp);
  assert.equal(restored.chillSessions[0].startedAt.nanoseconds, source.chillSessions[0].startedAt.nanoseconds);
});

test('legacy Firestore timestamp JSON and seconds/nanoseconds maps remain restorable', () => {
  const restored = restoreBackupValue({
    focusSessions: [{ startedAt: { type: 'firestore/timestamp/1.0', seconds: 1_700_000_000, nanoseconds: 123_000_000 } }],
    chillSessions: [{ endedAt: { seconds: 1_700_000_030, nanoseconds: 987_000_000 } }],
  }) as { focusSessions: Array<{ startedAt: Timestamp }>; chillSessions: Array<{ endedAt: Timestamp }> };

  assert.ok(restored.focusSessions[0].startedAt instanceof Timestamp);
  assert.equal(restored.focusSessions[0].startedAt.toMillis(), 1_700_000_000_123);
  assert.ok(restored.chillSessions[0].endedAt instanceof Timestamp);
  assert.equal(restored.chillSessions[0].endedAt.nanoseconds, 987_000_000);
});

test('timestamp-shaped application maps with extra fields stay ordinary objects', () => {
  const source = { data: { seconds: 10, nanoseconds: 20, label: 'elapsed marker' } };
  assert.deepEqual(restoreBackupValue(source), source);
});

test('malformed explicit backup timestamp markers fail before restore writes', () => {
  assert.throws(() => restoreBackupValue({ __karmyatra_backup_timestamp_v1: { seconds: 10, nanoseconds: 1_000_000_000 } }), /Invalid Firestore timestamp/);
});

test('session date readers accept restored SDK timestamps and legacy JSON timestamp maps', () => {
  const timestamp = new Timestamp(1_700_000_000, 123_000_000);
  assert.equal(sessionTimestampMillis(timestamp), 1_700_000_000_123);
  assert.equal(sessionTimestampIso(timestamp), '2023-11-14T22:13:20.123Z');
  assert.equal(sessionTimestampIso({ seconds: 1_700_000_000, nanoseconds: 123_000_000 }), '2023-11-14T22:13:20.123Z');
  assert.equal(sessionTimestampIso('not-a-date'), null);
});
