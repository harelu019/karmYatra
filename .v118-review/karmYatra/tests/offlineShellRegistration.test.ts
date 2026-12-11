import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installOfflineShellRegistration } from '../src/lib/offlineShellRegistration';

const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

test('a transient shell fetch failure retries and stops once registration succeeds', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let attempts = 0;
  const events = new EventTarget();
  const stop = installOfflineShellRegistration(async () => {
    if (++attempts === 1) throw new Error('ERR_NETWORK_CHANGED');
  }, { events, online: () => true, warn: error => { throw error; } });
  await flush();
  t.mock.timers.tick(1500);
  await flush();
  assert.equal(attempts, 2);
  events.dispatchEvent(new Event('online'));
  t.mock.timers.tick(60000);
  assert.equal(attempts, 2);
  stop();
});

test('offline startup waits for connectivity and never overlaps registration attempts', async () => {
  const events = new EventTarget();
  let online = false;
  let attempts = 0;
  let resolve!: () => void;
  const stop = installOfflineShellRegistration(() => {
    attempts++;
    return new Promise<void>(done => { resolve = done; });
  }, { events, online: () => online, warn: error => { throw error; } });
  assert.equal(attempts, 0);
  online = true;
  events.dispatchEvent(new Event('online'));
  events.dispatchEvent(new Event('online'));
  assert.equal(attempts, 1);
  resolve();
  await flush();
  stop();
});

test('persistent registration failures have a retry limit and recover on a later connection', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = new EventTarget();
  let attempts = 0;
  let warnings = 0;
  let broken = true;
  const stop = installOfflineShellRegistration(async () => {
    attempts++;
    if (broken) throw new Error('blocked');
  }, { events, online: () => true, warn: () => { warnings++; } });
  await flush();
  t.mock.timers.tick(1500); await flush();
  t.mock.timers.tick(3000); await flush();
  t.mock.timers.tick(60000); await flush();
  assert.equal(attempts, 3);
  assert.equal(warnings, 1);
  broken = false;
  events.dispatchEvent(new Event('online'));
  await flush();
  assert.equal(attempts, 4);
  stop();
});

test('cleanup cancels scheduled retries and removes the connection listener', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = new EventTarget();
  let attempts = 0;
  const stop = installOfflineShellRegistration(async () => { attempts++; throw new Error('network'); }, { events, online: () => true, warn: error => { throw error; } });
  await flush();
  stop();
  events.dispatchEvent(new Event('online'));
  t.mock.timers.tick(60000);
  assert.equal(attempts, 1);
});
