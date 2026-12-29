import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceUntrackedIdleSince, readUntrackedIdleSince, untrackedActivityBoundary, untrackedIdleKey } from '../src/utils/untrackedIdleSince';
import { untrackedWorkInterval } from '../src/utils/untrackedWorkInterval';

function storage() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
}
const start = new Date(2026, 10, 12, 12).getTime();

test('refresh and disabling/re-enabling restore elapsed time instead of restarting the wait', () => {
  const saved = storage();
  assert.equal(readUntrackedIdleSince('refresh', start, saved), start);
  assert.equal(readUntrackedIdleSince('refresh', start + 50_000, saved), start);
  const restored = readUntrackedIdleSince('refresh', start + 120_000, saved);
  assert.deepEqual(untrackedWorkInterval(start + 120_000, restored, '07:00', '23:00'), { startedAt: start, endedAt: start + 120_000 });
});

test('dismissal restarts the wait durably and a late assignment cannot rewind it', () => {
  const saved = storage();
  readUntrackedIdleSince('dismiss', start, saved);
  assert.equal(advanceUntrackedIdleSince('dismiss', start + 60_000, start + 60_000, saved), start + 60_000);
  assert.equal(readUntrackedIdleSince('dismiss', start + 70_000, saved), start + 60_000);
  assert.equal(advanceUntrackedIdleSince('dismiss', start + 40_000, start + 70_000, saved), start + 60_000);
});

test('assigned time is consumed through its snapshot end while later idle time remains', () => {
  const saved = storage();
  readUntrackedIdleSince('assign', start, saved);
  advanceUntrackedIdleSince('assign', start + 60_000, start + 90_000, saved);
  assert.equal(readUntrackedIdleSince('assign', start + 120_000, saved), start + 60_000);
  assert.equal(untrackedActivityBoundary(null, [{ endedAt: new Date(start + 60_000).toISOString() }], start + 90_000), start + 60_000);
});

test('a focus stop persisted before refresh excludes tracked time without losing the later paused hours', () => {
  const saved = storage();
  readUntrackedIdleSince('focus', start, saved);
  advanceUntrackedIdleSince('focus', start + 600_000, start + 600_000, saved);
  assert.equal(readUntrackedIdleSince('focus', start + 3_600_000, saved), start + 600_000);
  const paused = { status: 'paused', elapsedSeconds: 600, lastTickAt: start + 600_000 };
  assert.equal(untrackedActivityBoundary(paused, [], start + 3_600_000), start + 600_000);
  assert.equal(untrackedActivityBoundary({ ...paused, elapsedSeconds: 0 }, [], start + 3_600_000), 0);
  assert.equal(untrackedActivityBoundary(null, [{ endedAt: new Date(start + 600_000).toISOString() }], start + 3_600_000), start + 600_000);
});

test('workspaces are isolated and corrupt or future baselines safely start fresh', () => {
  const saved = storage();
  readUntrackedIdleSince('account-a', start, saved);
  assert.equal(readUntrackedIdleSince('device', start + 30_000, saved), start + 30_000);
  assert.equal(readUntrackedIdleSince('account-a', start + 60_000, saved), start);
  for (const invalid of ['NaN', 'Infinity', '-1', '0', '', String(start + 999_000)]) {
    saved.setItem(untrackedIdleKey('invalid'), invalid);
    assert.equal(readUntrackedIdleSince('invalid', start, saved), start);
  }
  assert.equal(untrackedActivityBoundary(null, [{ endedAt: 'invalid' }, { endedAt: new Date(start + 1).toISOString() }], start), 0);
});

test('open unclosed day keeps reporting untracked intervals past expected bedtime until closed', () => {
  const actualStart = new Date(2026, 10, 12, 9, 0).getTime();
  const lateIdleSince = new Date(2026, 10, 12, 22, 30).getTime();
  const afterBedtime = new Date(2026, 10, 13, 1, 15).getTime();
  const closedAt = new Date(2026, 10, 12, 23, 30).getTime();

  // Default (closed / non-sticky) stops returning past 23:00 bedtime
  assert.equal(untrackedWorkInterval(afterBedtime, lateIdleSince, '07:00', '23:00', actualStart, undefined, false), null);

  // Open sticky day continues tracking untracked time up to now
  assert.deepEqual(
    untrackedWorkInterval(afterBedtime, lateIdleSince, '07:00', '23:00', actualStart, undefined, true),
    { startedAt: lateIdleSince, endedAt: afterBedtime },
  );

  // Once actualEndMs is recorded and passed, live reminder stops immediately.
  assert.equal(untrackedWorkInterval(afterBedtime, lateIdleSince, '07:00', '23:00', actualStart, closedAt, true), null);

  // Before actualEndMs, the interval still accrues up to now.
  const beforeClose = new Date(2026, 10, 12, 23, 15).getTime();
  assert.deepEqual(
    untrackedWorkInterval(beforeClose, lateIdleSince, '07:00', '23:00', actualStart, closedAt, true),
    { startedAt: lateIdleSince, endedAt: beforeClose },
  );
});

