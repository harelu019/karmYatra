import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webAlertAudio } from '../src/lib/alerts/web/audio';
import { ALARM_PRESET_OPTIONS, ALARM_RINGTONE_PATTERNS } from '../src/lib/alerts/presets';
import { applyAlertPolicy } from '../src/lib/alerts/planner';
import { DEFAULT_SETTINGS } from '../src/lib/settingsRegistry';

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
  assert.equal(webAlertAudio.start({ mode:'chime', volume: 1 }), 'running');
  assert.ok(gains.some(value => Math.abs(value - 1.0) < .00001));
  assert.equal(stops.length, 3); assert.ok(stops.every(time => time >= 1.2));
  webAlertAudio.stop();
});

test('all alarm-only ringtones synthesize notes cleanly and planner selects alarmPreset for alarm mode', async () => {
  let oscillatorCount = 0;
  class MockAudioContext {
    state = 'running'; currentTime = 0; destination = {};
    createGain() { return { connect() {}, disconnect() {}, gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} } }; }
    createOscillator() { oscillatorCount += 1; return { frequency: { value: 0 }, type: '', onended: null, connect() {}, disconnect() {}, start() {}, stop() {} }; }
    async resume() {}
  }
  (globalThis as unknown as {window: unknown}).window = { AudioContext: MockAudioContext };
  assert.equal(await webAlertAudio.activate(), true);

  for (const option of ALARM_PRESET_OPTIONS) {
    oscillatorCount = 0;
    const pattern = ALARM_RINGTONE_PATTERNS[option.value];
    assert.ok(pattern, `Missing alarm pattern for ${option.value}`);
    try {
      assert.equal(webAlertAudio.start({ mode: 'alarm', preset: option.value, volume: 0.7 }), 'running');
      assert.ok(oscillatorCount >= pattern.notes.length);
    } finally {
      webAlertAudio.stop();
    }
  }

  const alarmInput = applyAlertPolicy(
    { id: 'f1', category: 'focus', fireAt: 1000, title: 'Done', body: 'Body', route: '/focus', override: { soundMode: 'alarm' } },
    { ...DEFAULT_SETTINGS, chimePreset: 'zen_gong', alarmPreset: 'classic_radar' },
  );
  assert.equal(alarmInput?.chimePreset, 'classic_radar');

  const chimeInput = applyAlertPolicy(
    { id: 'f2', category: 'focus', fireAt: 1000, title: 'Done', body: 'Body', route: '/focus', override: { soundMode: 'chime' } },
    { ...DEFAULT_SETTINGS, chimePreset: 'zen_gong', alarmPreset: 'classic_radar' },
  );
  assert.equal(chimeInput?.chimePreset, 'zen_gong');
});
