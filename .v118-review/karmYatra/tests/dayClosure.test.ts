import test from 'node:test';
import assert from 'node:assert/strict';
import { saveDayInBackground } from '../src/lib/dayClosure';
import { getBackgroundActivities } from '../src/lib/backgroundActivities';

test('day closure starts without blocking, deduplicates clicks, and reports failure for retry', async () => {
  let reject!: (reason: Error) => void;
  let calls = 0;
  const save = () => { calls++; return new Promise<void>((_, fail) => { reject = fail; }); };
  const first = saveDayInBackground('test-day', save);
  assert.equal(saveDayInBackground('test-day', save), first);
  await Promise.resolve();
  assert.equal(calls, 1);
  assert.equal(getBackgroundActivities().find((activity) => activity.id === 'end-day:test-day')?.status, 'running');
  reject(new Error('Disk is full'));
  await assert.rejects(first, /Disk is full/);
  assert.equal(getBackgroundActivities().find((activity) => activity.id === 'end-day:test-day')?.status, 'failed');
  await saveDayInBackground('test-day', async () => { calls++; });
  assert.equal(calls, 2);
  assert.equal(getBackgroundActivities().find((activity) => activity.id === 'end-day:test-day')?.status, 'completed');
});
