import assert from 'node:assert/strict';
import test from 'node:test';
import type { Firestore } from 'firebase/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { synchronizeTimerLease } from '../src/lib/timerLease';

test('offline lease synchronization performs no database or auth work', async () => {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });
  const result = await synchronizeTimerLease({} as Firestore, 'user', () => {
    throw new Error('Offline ownership must never be prepared for later replay');
  }, () => { throw new Error('Offline work should return immediately'); });
  assert.deepEqual(result, { kind: 'none' });
});

test('a disposed workspace cannot prepare a stale lease even after reconnecting', async () => {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
  const result = await synchronizeTimerLease({} as Firestore, 'user', () => {
    throw new Error('An unmounted timer cannot prepare ownership');
  }, () => false);
  assert.deepEqual(result, { kind: 'none' });
});

test('a signed-out session cannot issue timer ownership transactions', async () => {
  const app = initializeApp({ apiKey: 'test-key', projectId: 'timer-test' }, 'timer-test');
  try {
    const result = await synchronizeTimerLease({ app } as Firestore, 'old-user', () => {
      throw new Error('Signed-out timers cannot publish ownership');
    }, () => true);
    assert.deepEqual(result, { kind: 'none' });
  } finally { await deleteApp(app); }
});
