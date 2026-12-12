import { csvCell, createCsv } from '../src/utils/csv.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readActiveSession, getElapsedSeconds } from '../src/utils/activeFocusSession.ts';
import { validateBackup, chunks, BACKUP_COLLECTIONS } from '../src/utils/backupValidation.ts';
import { localCache } from '../src/lib/localCache.ts';
import { clampFloatingPosition } from '../src/utils/viewportPosition.ts';
import { getRecurrenceOccurrenceId } from '../src/utils/taskRecurrence.ts';
import { normalizeGoogleCalendarSyncInterval } from '../src/utils/googleCalendar.ts';
import { shouldAttemptDeploymentRecovery } from '../src/lib/deploymentRecovery.ts';

const session = { schemaVersion: 1, sessionId: 'test', mode: 'flow', phase: 'focus', status: 'running', startedAt: 1000, lastTickAt: 2000, elapsedSeconds: 10, targetDurationSeconds: 0, round: 1, notes: '', distractions: [] };
test('restoration accepts running flow and rejects corrupt clock state', () => {
  assert.deepEqual(readActiveSession(JSON.stringify(session)), session);
  for (const value of [null, 'broken', JSON.stringify({ ...session, lastTickAt: 'yesterday' }), JSON.stringify({ ...session, elapsedSeconds: -1 })]) assert.equal(readActiveSession(value), null);
});
test('wall clock accounts for suspended time, paused time and rollback', () => {
  assert.equal(getElapsedSeconds({ elapsedSeconds: 10, lastTickAt: 2000, status: 'running' }, 62000), 70);
  assert.equal(getElapsedSeconds({ elapsedSeconds: 10, lastTickAt: 2000, status: 'paused' }, 62000), 10);
  assert.equal(getElapsedSeconds({ elapsedSeconds: 10, lastTickAt: 2000, status: 'running' }, 1000), 10);
});
test('floating timer position remains reachable after corrupt or undersized viewport data', () => {
  assert.deepEqual(clampFloatingPosition({ x: -2000, y: -900 }, 800, 600), { x: -704, y: -528 });
  assert.deepEqual(clampFloatingPosition({ x: 30, y: 50 }, 800, 600), { x: 0, y: 0 });
  assert.deepEqual(clampFloatingPosition({ x: -120, y: -240 }, 800, 600), { x: -120, y: -240 });
  assert.deepEqual(clampFloatingPosition({ x: Number.NaN, y: -40 }, 800, 600), { x: 0, y: 0 });
  assert.deepEqual(clampFloatingPosition({ x: -80, y: -90 }, 40, 50), { x: 0, y: 0 });
});
test('recurrence occurrence IDs are stable and safe for document paths', () => {
  const occurrenceId = getRecurrenceOccurrenceId('series/with slash', '2026-10-29');
  assert.equal(occurrenceId, getRecurrenceOccurrenceId('series/with slash', '2026-10-29'));
  assert.ok(!occurrenceId.includes('/'));
  assert.notEqual(occurrenceId, getRecurrenceOccurrenceId('series/with slash', '2026-10-30'));
  assert.throws(() => getRecurrenceOccurrenceId('', '2026-10-29'));
  assert.throws(() => getRecurrenceOccurrenceId('series', 'tomorrow'));
});
test('Google Calendar sync frequency defaults old or invalid settings safely and supports manual mode', () => {
  assert.equal(normalizeGoogleCalendarSyncInterval(undefined), 5);
  assert.equal(normalizeGoogleCalendarSyncInterval(15), 15);
  assert.equal(normalizeGoogleCalendarSyncInterval(0), 0);
  assert.equal(normalizeGoogleCalendarSyncInterval(7), 5);
  assert.equal(normalizeGoogleCalendarSyncInterval('15'), 5);
});
test('deployment recovery reloads only an online web tab and is guarded against loops', () => {
  const now = 100_000;
  assert.equal(shouldAttemptDeploymentRecovery({ isOnline: true, isDesktop: false, lastAttemptAt: null, now }), true);
  assert.equal(shouldAttemptDeploymentRecovery({ isOnline: false, isDesktop: false, lastAttemptAt: null, now }), false);
  assert.equal(shouldAttemptDeploymentRecovery({ isOnline: true, isDesktop: true, lastAttemptAt: null, now }), false);
  assert.equal(shouldAttemptDeploymentRecovery({ isOnline: true, isDesktop: false, lastAttemptAt: now - 1_000, now }), false);
  assert.equal(shouldAttemptDeploymentRecovery({ isOnline: true, isDesktop: false, lastAttemptAt: now - 60_000, now }), true);
});
test('backup validates all collections before allowing a restore', () => {
  assert.throws(() => validateBackup({ schemaVersion: 2, data: { goals: [{ id: 'good' }], segmentTasks: [{ id: '../bad' }] } }));
  for (const data of [{ goals: {} }, { goals: [{ id: 'same' }, { id: 'same' }] }, { goals: [null] }, {}]) assert.throws(() => validateBackup({ schemaVersion: 2, data }));
  assert.deepEqual(validateBackup({ schemaVersion: 1, goals: [{ id: 'legacy' }] }), { goals: [{ id: 'legacy' }] });
  assert.ok(BACKUP_COLLECTIONS.includes('dailyHabits'));
  assert.ok(BACKUP_COLLECTIONS.includes('userSettings'));
});
test('large restores split safely without dropping or duplicating documents', () => {
  const input = Array.from({ length: 1201 }, (_, i) => i);
  const groups = [...chunks(input)];
  assert.deepEqual(groups.map(group => group.length), [400, 400, 400, 1]);
  assert.deepEqual(groups.flat(), input);
});
test('cache isolates users, notices other-tab updates and tolerates unavailable storage', () => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) } });
  localCache.set('alice', 'goals', [1]);
  localCache.set('bob', 'goals', [2]);
  assert.deepEqual(localCache.get('alice', 'goals'), [1]);
  values.set('lumina:alice:goals', JSON.stringify({ uid: 'alice', data: [3] }));
  assert.deepEqual(localCache.get('alice', 'goals'), [3]);
  assert.deepEqual(localCache.get('bob', 'goals'), [2]);
  values.set('lumina:alice:goals', JSON.stringify({ uid: 'bob', data: [2] }));
  assert.equal(localCache.get('alice', 'goals'), null);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('Unavailable'); } });
  assert.equal(localCache.get('alice', 'goals'), null);
});

test('CSV preserves quotes, newlines, Unicode, hash signs and neutralizes formulas', () => {
  assert.equal(csvCell('say "hello"\n#नमस्ते'), '"say ""hello""\n#नमस्ते"');
  assert.equal(csvCell('=HYPERLINK("bad")'), '"\'=HYPERLINK(""bad"")"');
  assert.equal(csvCell(' \t+SUM(1,2)'), '"\' \t+SUM(1,2)"');
  assert.equal(csvCell(12), '"12"');
  assert.ok(createCsv([['a'], ['b']]).includes('\r\n'));
});
