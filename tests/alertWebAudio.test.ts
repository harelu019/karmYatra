import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webAlertAudio } from '../src/lib/alerts/web/audio';

test('alert gain uses normalized volume and a finite chime completes without a loop', async () => {
  const gains: number[] = []; const stops: number[] = [];
  class MockAudioContext {
    state = 'running'; currentTime = 0; destination = {};
    createGain() { return { connect() {}, disconnect() {}, gain: { setValueAtTime(value: number) { gains.push(value); }, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} } }; }
    createOscillator() { return { frequency: { value: 0 }, type: '', onended: null, connect() {}, disconnect() {}, start() {}, stop(time?: number) { if (time !== undefined) stops.push(time); } }; }
    async resume() {}
  }
  (globalThis as unknown as {window: unknown}).window = { AudioContext: MockAudioContext };
  assert.equal(await webAlertAudio.activate(), true);
  assert.equal(webAlertAudio.start({ mode:'chime', volume: .5 }), 'running');
  assert.ok(gains.some(value => Math.abs(value - .11) < .00001));
  assert.equal(stops.length, 3); assert.ok(stops.every(time => time >= 1.2));
  webAlertAudio.stop();
});
