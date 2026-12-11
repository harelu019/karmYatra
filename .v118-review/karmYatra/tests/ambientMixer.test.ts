import assert from 'node:assert/strict';
import test from 'node:test';
import { BUILTIN_AMBIENT_MIXES, type AmbientMix } from '../src/lib/ambientSounds';
import { ambientMixForSelection, ambientSelectionForMix, focusAmbientPlaybackBlock, normalizeAmbientPresets, readStoredAmbientMix, sameAmbientMix } from '../src/lib/ambientMixer';
import { sanitizeSettings } from '../src/lib/settingsRegistry';
import { accountSettingsPatch } from '../src/lib/settingsSync';

const layers: AmbientMix = [{ sound: 'rain', gain: .45 }, { sound: 'pink', gain: .7 }];
const saved = { id: 'user-one', name: 'My space', layers };

test('old single sounds migrate, including removed experimental sound choices', () => {
  assert.deepEqual(sanitizeSettings({ soundDefault: 'brown' }).ambientMix, [{ sound: 'brown', gain: 1 }]);
  for (const retired of ['binaural_alpha', 'binaural_theta', 'binaural_gamma', 'isochronic_focus']) {
    const result = sanitizeSettings({ soundDefault: retired });
    assert.equal(result.soundDefault, 'none');
    assert.deepEqual(result.ambientMix, []);
    assert.deepEqual(readStoredAmbientMix(retired), []);
  }
  assert.deepEqual(readStoredAmbientMix('pink'), [{ sound: 'pink', gain: 1 }]);
  assert.deepEqual(readStoredAmbientMix(JSON.stringify(layers)), layers);
});

test('named and custom Focus mixes survive sanitization and settings export round trips', () => {
  const settings = sanitizeSettings({ soundDefault: 'preset:user-one', ambientPresets: [saved] });
  assert.deepEqual(settings.ambientMix, layers);
  const custom = sanitizeSettings({ ...settings, soundDefault: 'mix', ambientMix: [{ sound: 'ocean', gain: .3 }] });
  assert.deepEqual(sanitizeSettings(JSON.parse(JSON.stringify(custom))), custom);
  assert.deepEqual(ambientMixForSelection(`preset:${BUILTIN_AMBIENT_MIXES[0].id}`, [], []), BUILTIN_AMBIENT_MIXES[0].layers);
});

test('editing, renaming or deleting a selected preset preserves the working mix', () => {
  const modified: AmbientMix = [{ sound: 'rain', gain: .8 }, { sound: 'pink', gain: .7 }];
  const renamed = [{ ...saved, name: 'Renamed' }];
  const renamedSettings = sanitizeSettings({ ambientPresets: renamed, ambientMix: modified, soundDefault: ambientSelectionForMix(modified, renamed) });
  assert.deepEqual(renamedSettings.ambientMix, modified);
  const deletedSettings = sanitizeSettings({ ambientPresets: [], ambientMix: layers, soundDefault: 'preset:user-one' });
  assert.equal(deletedSettings.soundDefault, 'mix');
  assert.deepEqual(deletedSettings.ambientMix, layers);
  assert.equal(ambientSelectionForMix(layers, [saved], 'preset:user-one'), 'preset:user-one');
});

test('preset normalizer rejects builtin replacement and bad identities without mutating builtins', () => {
  const snapshot = JSON.stringify(BUILTIN_AMBIENT_MIXES);
  const result = normalizeAmbientPresets([{ ...saved, id: BUILTIN_AMBIENT_MIXES[0].id }, saved, { ...saved, name: 'duplicate' }, { ...saved, id: 'empty', name: ' ' }, { id: 'bad', name: 'Fixed', layers: [{ sound: 'binaural_alpha', gain: 1 }] }]);
  assert.deepEqual(result, [saved, { id: 'bad', name: 'Fixed', layers: [] }]);
  assert.equal(JSON.stringify(BUILTIN_AMBIENT_MIXES), snapshot);
  assert.ok(sameAmbientMix(layers, [...layers].reverse()));
});

test('Focus mix and custom presets enter account settings, independent from Break journal', () => {
  const patch = accountSettingsPatch({ ambientMix: [], ambientPresets: [], soundDefault: 'none' }, { ambientMix: layers, ambientPresets: [saved], soundDefault: 'preset:user-one' }, () => null);
  assert.deepEqual(patch, { ambientMix: layers, ambientPresets: [saved], soundDefault: 'preset:user-one' });
  assert.deepEqual(readStoredAmbientMix('ocean'), [{ sound: 'ocean', gain: 1 }]);
});

test('Focus playback respects audio enablement, standalone breaks and phase policies', () => {
  const settings = { soundEnabled: true, playAmbientOnlyInSession: false, soundFollowsTimer: true };
  const running = { status: 'running', phase: 'focus' };
  assert.equal(focusAmbientPlaybackBlock(null, settings, false), null);
  assert.equal(focusAmbientPlaybackBlock(running, settings, false), null);
  assert.ok(focusAmbientPlaybackBlock(running, settings, true));
  assert.ok(focusAmbientPlaybackBlock(running, { ...settings, soundEnabled: false }, false));
  for (const phase of ['shortBreak', 'longBreak', 'recovery']) {
    assert.ok(focusAmbientPlaybackBlock({ ...running, phase }, settings, false));
    assert.equal(focusAmbientPlaybackBlock({ ...running, phase }, { ...settings, soundFollowsTimer: false }, false), null);
  }
  const onlySession = { ...settings, playAmbientOnlyInSession: true };
  assert.ok(focusAmbientPlaybackBlock(null, onlySession, false));
  assert.ok(focusAmbientPlaybackBlock({ ...running, status: 'paused' }, onlySession, false));
  assert.equal(focusAmbientPlaybackBlock(running, onlySession, false), null);
});
