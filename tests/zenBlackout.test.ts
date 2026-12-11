import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ZEN_BLACKOUT_ACTIVITY_EVENTS,
  ZEN_BLACKOUT_INACTIVITY_MS,
  installZenBlackoutActivityListeners,
} from '../src/utils/zenBlackout';

test('Zen blackout waits exactly ten seconds and listens for genuine activity', () => {
  assert.equal(ZEN_BLACKOUT_INACTIVITY_MS, 10_000);
  assert.deepEqual(ZEN_BLACKOUT_ACTIVITY_EVENTS, [
    'pointerdown',
    'pointermove',
    'keydown',
    'touchstart',
    'touchmove',
  ]);
});

test('Zen blackout activity listeners reset and clean up visibility handling', () => {
  const listeners = new Map<string, EventListenerOrEventListenerObject>();
  const target = {
    addEventListener(name: string, listener: EventListenerOrEventListenerObject) {
      listeners.set(name, listener);
    },
    removeEventListener(name: string) {
      listeners.delete(name);
    },
  };
  let resets = 0;
  const remove = installZenBlackoutActivityListeners(
    target,
    { visibilityState: 'visible' },
    () => { resets += 1; },
  );

  assert.equal(listeners.has('pointerdown'), true);
  assert.equal(listeners.has('pointermove'), true);
  assert.equal(listeners.has('keydown'), true);
  assert.equal(listeners.has('touchstart'), true);
  assert.equal(listeners.has('touchmove'), true);
  assert.equal(listeners.has('visibilitychange'), true);

  const visibility = listeners.get('visibilitychange');
  if (typeof visibility === 'function') visibility(new Event('visibilitychange'));
  assert.equal(resets, 1);

  remove();
  assert.equal(listeners.size, 0);
});
