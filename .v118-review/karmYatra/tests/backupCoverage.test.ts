import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BACKUP_COLLECTIONS, validateBackup } from '../src/utils/backupValidation';

test('full backup export and restore include saved AI coaching responses', () => {
  const response = { id: 'coaching-response', title: 'Weekly coaching', content: 'Keep the morning routine.', createdAt: '2026-11-14T10:00:00.000Z' };
  assert.ok(BACKUP_COLLECTIONS.includes('analysisHistory'));
  const backup = JSON.parse(JSON.stringify({ schemaVersion: 2, data: { analysisHistory: [response] } }));
  assert.deepEqual(validateBackup(backup).analysisHistory, [response]);
});

test('version 3 full backups validate both focus and break session collections', () => {
  const focus = { id: 'focus-a', startedAt: '2026-12-07T10:00:00.000Z', endedAt: '2026-12-07T10:25:00.000Z', durationSeconds: 1500 };
  const chill = { id: 'break-a', startedAt: '2026-12-07T10:25:00.000Z', endedAt: '2026-12-07T10:30:00.000Z', durationSeconds: 300, source: 'timer' };
  assert.ok(BACKUP_COLLECTIONS.includes('focusSessions'));
  assert.ok(BACKUP_COLLECTIONS.includes('chillSessions'));
  assert.deepEqual(validateBackup({ schemaVersion: 3, data: { focusSessions: [focus], chillSessions: [chill] } }), {
    focusSessions: [focus], chillSessions: [chill],
  });
});

test('old backups remain valid without the newly covered coaching history', () => {
  assert.deepEqual(validateBackup({ schemaVersion: 2, data: { analysisReports: [] } }), { analysisReports: [] });
});

test('full backups include challenges and validate their fields before restoring', () => {
  const challenge = {
    id: 'challenge-a', dateId: '2026-11-14', title: 'One phone-free study block', notes: 'Before breakfast',
    status: 'met', pinned: true, createdAt: '2026-11-14T10:00:00.000Z', updatedAt: '2026-11-14T11:00:00.000Z',
  };
  const backup = { schemaVersion: 2, data: { dayChallenges: [challenge] } };
  assert.ok(BACKUP_COLLECTIONS.includes('dayChallenges'));
  assert.deepEqual(validateBackup(backup).dayChallenges, [challenge]);
  assert.throws(() => validateBackup({ ...backup, data: { dayChallenges: [{ ...challenge, dateId: '2026-02-30' }] } }), /Invalid challenge record/);
});
