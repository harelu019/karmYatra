// Protect the browser/native audio asset split and prevent saved mixes from auto-playing at launch.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AMBIENT_SOUNDS, BUILTIN_AMBIENT_MIXES, ambientAssetUrl, ambientLayerLevels, normalizeAmbientMix } from '../src/lib/ambientSounds';
import { FocusAudioEngine } from '../src/utils/focusSound';

const tick = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
class Param {
  value = 0;
  setValueAtTime(v: number) { this.value = v; }
  setTargetAtTime(v: number) { this.value = v; }
  linearRampToValueAtTime(v: number) { this.value = v; }
  cancelScheduledValues() {}
}
class Source {
  buffer: unknown; loop = false; started = 0; stopped = 0; disconnected = 0;
  connect() {} start() { this.started++; } stop() { this.stopped++; } disconnect() { this.disconnected++; }
}
class Context {
  state = 'running'; sampleRate = 22050; currentTime = 0; destination = {};
  sources: Source[] = []; gains: { gain: Param; connect(): void; disconnect(): void }[] = [];
  decode: (data: ArrayBuffer) => Promise<any> = async () => ({});
  resume = async () => { this.state = 'running'; };
  createGain() { const gain = { gain: new Param(), connect() {}, disconnect() {} }; this.gains.push(gain); return gain; }
  createBufferSource() { const source = new Source(); this.sources.push(source); return source; }
  createBuffer(_channels: number, size: number) { return { getChannelData: () => new Float32Array(size) }; }
  decodeAudioData(data: ArrayBuffer) { return this.decode(data); }
}
function browser() {
  const ctx = new Context();
  Object.defineProperty(globalThis, 'window', { value: { AudioContext: class { constructor() { return ctx; } }, setTimeout }, configurable: true });
  Object.defineProperty(globalThis, 'fetch', { value: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) }), configurable: true });
  return { ctx, engine: new FocusAudioEngine() };
}

test('browser uses compact offline M4A loops and Tauri embeds compact Ogg loops', () => {
  const native = readFileSync('src-tauri/src/ambient_audio.rs', 'utf8');
  const nativeManifest = readFileSync('src-tauri/Cargo.toml', 'utf8');
  const assets = AMBIENT_SOUNDS.filter(sound => 'asset' in sound);
  assert.equal(assets.length, 7);
  let browserBytes = 0;
  let nativeBytes = 0;
  for (const sound of assets) {
    if (!('asset' in sound)) continue;
    assert.ok(sound.asset.endsWith('.m4a'), `${sound.id} uses a browser M4A`);
    const browserFile = readFileSync(`public/audio/ambient/${sound.asset}`);
    assert.equal(browserFile.toString('ascii', 4, 8), 'ftyp', `${sound.id} has a valid M4A header`);
    assert.ok(browserFile.length > 80 * 1024 && browserFile.length < 300 * 1024, `${sound.id} browser asset size ${browserFile.length} is compact`);
    browserBytes += browserFile.length;

    const nativePath = `src-tauri/audio/ambient/${sound.id}.ogg`;
    const nativeFile = readFileSync(nativePath);
    assert.ok(native.includes(`"${sound.id}" => include_bytes!("../audio/ambient/${sound.id}.ogg")`));
    assert.equal(nativeFile.toString('ascii', 0, 4), 'OggS', `${sound.id} has a valid Ogg header`);
    assert.ok(nativeFile.length > 40 * 1024 && nativeFile.length < 300 * 1024, `${sound.id} native asset size ${nativeFile.length} is compact`);
    nativeBytes += nativeFile.length;
    assert.equal(new URL(ambientAssetUrl(sound.id)!, 'https://example.test/focus/nested/').pathname, `/audio/ambient/${sound.asset}`);
  }
  assert.ok(browserBytes < 1.5 * 1024 * 1024, `Total browser audio assets (${browserBytes} bytes) stay under 1.5 MB`);
  assert.ok(nativeBytes < 1.5 * 1024 * 1024, `Total native audio assets (${nativeBytes} bytes) stay under 1.5 MB`);
  assert.match(native, /EmbeddedLoop::from_ogg\(bytes\)/);
  assert.match(nativeManifest, /rodio = \{[^\n]*features = \["vorbis"\]/);
  assert.doesNotMatch(nativeManifest, /symphonia-(?:aac|isomp4)/);
  const config = readFileSync('vite.config.ts', 'utf8');
  const sw = readFileSync('src/sw.js', 'utf8');
  assert.doesNotMatch(config, /globPatterns:.*(?:wav|m4a)/);
  assert.match(sw, /\/audio\/ambient\//);
  assert.match(sw, /CacheFirst/);
  assert.doesNotMatch(native, /Vec<f32>/);
});

test('mix normalization migrates retired IDs and bounds duplicate layers/gains; presets contain valid layers', () => {
  assert.deepEqual(normalizeAmbientMix([{ sound: 'binaural_alpha', gain: 1 }, { sound: 'rain', gain: 4 }, { sound: 'rain', gain: 1 }, { sound: 'ocean', gain: -2 }]), [{ sound: 'rain', gain: 1 }, { sound: 'ocean', gain: 0 }]);
  assert.equal(BUILTIN_AMBIENT_MIXES.length, 4);
  for (const preset of BUILTIN_AMBIENT_MIXES) assert.deepEqual(normalizeAmbientMix(preset.layers), preset.layers);
  const levels = ambientLayerLevels([{ sound: 'rain', gain: 1 }, { sound: 'ocean', gain: .5 }]);
  assert.equal(levels.get('rain'), 2 / 3); assert.equal(levels.get('ocean'), 1 / 3);
});

test('browser changing layer dominance and overall volume reuses loops; removing layers and Stop disconnect them', async () => {
  const { ctx, engine } = browser();
  assert.equal(await engine.playMix([{ sound: 'rain', gain: .8 }, { sound: 'ocean', gain: .2 }], 50), true);
  assert.equal(ctx.sources.length, 2);
  await engine.playMix([{ sound: 'rain', gain: .2 }, { sound: 'ocean', gain: .8 }], 25);
  assert.equal(ctx.sources.length, 2); assert.equal(ctx.gains[0].gain.value, .25);
  assert.deepEqual(ctx.gains.slice(1).map(gain => gain.gain.value), [.2, .8]);
  await engine.playMix([{ sound: 'rain', gain: 1 }]);
  assert.equal(ctx.sources.length, 2); assert.equal(ctx.sources[1].stopped, 1);
  engine.stop(); assert.equal(ctx.sources[0].stopped, 1); assert.equal(ctx.sources[0].disconnected, 1);
});

test('slow browser decoding never resurrects a stopped or replaced selection; pending sliders use latest gains', async () => {
  const { ctx, engine } = browser();
  let complete!: (buffer: object) => void;
  ctx.decode = () => new Promise(resolve => { complete = resolve; });
  const stale = engine.playMix([{ sound: 'rain', gain: 1 }]);
  await tick(); engine.stop(); complete({}); assert.equal(await stale, false); assert.equal(ctx.sources.length, 0);
  const pending = engine.playMix([{ sound: 'ocean', gain: .5 }]); await tick();
  const updated = engine.playMix([{ sound: 'ocean', gain: .2 }], 75);
  assert.equal(pending, updated); complete({}); assert.equal(await pending, true);
  assert.equal(ctx.gains[0].gain.value, .75); assert.equal(ctx.gains[1].gain.value, .2);
  // A different selection cancels an unfinished load and starts only its own source.
  const replaced = engine.playMix([{ sound: 'rain', gain: 1 }]); await tick(); const finishOld = complete;
  ctx.decode = async () => ({});
  assert.equal(await engine.playMix([{ sound: 'birds', gain: 1 }]), true);
  finishOld({}); assert.equal(await replaced, false); assert.equal(ctx.sources.length, 2);
  engine.stop();
});

test('returning to an existing mix cancels a pending added layer, and fade cancels initial decoding', async () => {
  const { ctx, engine } = browser();
  await engine.playMix([{ sound: 'rain', gain: 1 }]);
  let complete!: (buffer: object) => void;
  ctx.decode = () => new Promise(resolve => { complete = resolve; });
  const pending = engine.playMix([{ sound: 'rain', gain: .5 }, { sound: 'birds', gain: .5 }]); await tick();
  assert.equal(await engine.playMix([{ sound: 'rain', gain: 1 }]), true);
  complete({}); assert.equal(await pending, false); assert.equal(ctx.sources.length, 1);
  engine.stop();
  const initial = engine.playMix([{ sound: 'birds', gain: 1 }]); await tick();
  await engine.fadeAmbientSound(0); complete({});
  assert.equal(await initial, false); assert.equal(ctx.sources.length, 1);
});

test('replaying the same browser mix interrupts an old fade and restores its master gain', async () => {
  const { ctx, engine } = browser();
  await engine.playMix([{ sound: 'rain', gain: 1 }], 60);
  const fading = engine.fadeAmbientSound(.005);
  assert.equal(ctx.gains[0].gain.value, 0);
  await engine.playMix([{ sound: 'rain', gain: 1 }]);
  await fading;
  assert.equal(ctx.gains[0].gain.value, .6); assert.equal(ctx.sources[0].stopped, 0);
  engine.stop();
});

test('a failed browser fetch returns false without leaving an active layer or unhandled rejection', async () => {
  const { ctx, engine } = browser();
  Object.defineProperty(globalThis, 'fetch', { value: async () => { throw new Error('offline cache missing'); }, configurable: true });
  assert.equal(await engine.playMix([{ sound: 'rain', gain: 1 }]), false);
  assert.equal(ctx.sources.length, 0);
});

test('native rapid gains are coalesced and Stop is ordered after a slow Start, using only the existing ambient command', async () => {
  const commands: Array<{ command: string; args: any }> = [];
  let finish!: () => void;
  Object.defineProperty(globalThis, 'window', { value: { __TAURI_INTERNALS__: { invoke: async (command: string, args: any) => {
    commands.push({ command, args });
    if (command === 'start_ambient_sound' && commands.length === 1) await new Promise<void>(resolve => { finish = resolve; });
  } } }, configurable: true });
  const engine = new FocusAudioEngine();
  const pending = engine.playMix([{ sound: 'rain', gain: .8 }], 50); await tick();
  for (let i = 0; i < 100; i++) void engine.playMix([{ sound: 'rain', gain: i / 100 }], 40);
  assert.equal(commands.length, 1); finish(); assert.equal(await pending, true);
  assert.equal(commands.length, 2); assert.deepEqual(commands[1].args.layers, [{ sound: 'rain', gain: .99 }]);
  assert.equal(commands[1].args.volume, .4);
  await engine.playMix([{ sound: 'rain', gain: .99 }], 40); assert.equal(commands.length, 2);
  engine.stop(); await tick(); assert.equal(commands.at(-1)?.command, 'stop_ambient_sound');
  assert.ok(commands.every(call => !call.command.includes('alert')));
  const native = readFileSync('src-tauri/src/lib.rs', 'utf8');
  assert.match(native, /if let Some\(\(_, target, previous\)\) = self\.ambient_sinks\.get_mut/);
  assert.match(native, /if self\.stream\.is_none\(\)/);
});

test('failed native updates confirm Stop before browser fallback', async () => {
  const { ctx, engine } = browser();
  const commands: string[] = [];
  (window as any).__TAURI_INTERNALS__ = { invoke: async (command: string) => {
    commands.push(command);
    if (command === 'start_ambient_sound') throw new Error('output failed');
  } };
  assert.equal(await engine.playMix([{ sound: 'rain', gain: 1 }]), true);
  assert.deepEqual(commands, ['start_ambient_sound', 'stop_ambient_sound']);
  assert.equal(ctx.sources.length, 1); engine.stop(); await tick();
});

test('native queued obsolete selections are discarded before IPC and a slow Start cannot outlive Stop', async () => {
  const calls: string[] = []; let finish!: () => void;
  Object.defineProperty(globalThis, 'window', { value: { __TAURI_INTERNALS__: { invoke: async (command: string, args: any) => {
    calls.push(command === 'start_ambient_sound' ? args.layers[0].sound : command);
    if (calls.length === 1) await new Promise<void>(resolve => { finish = resolve; });
  } } }, configurable: true });
  const engine = new FocusAudioEngine();
  const first = engine.playMix([{ sound: 'rain', gain: 1 }]); await tick();
  const replaced = engine.playMix([{ sound: 'birds', gain: 1 }]);
  const later = engine.playMix([{ sound: 'storm', gain: 1 }]); engine.stop();
  finish(); await Promise.all([first, replaced, later]); await tick();
  assert.deepEqual(calls, ['rain', 'stop_ambient_sound']);
});

test('organic Web Audio graph builds LFO modulation nodes and crossfades preset switches smoothly', async () => {
  const filters: Array<{ type: string; frequency: Param; Q: Param; disconnected: number }> = [];
  const panners: Array<{ pan: Param; disconnected: number }> = [];
  const oscs: Array<{ type: string; frequency: Param; started: number; stopped: number; disconnected: number }> = [];
  class OrganicContext extends Context {
    createBiquadFilter() {
      const f = { type: 'lowpass', frequency: new Param(), Q: new Param(), disconnected: 0, connect() {}, disconnect() { this.disconnected++; } };
      filters.push(f);
      return f;
    }
    createStereoPanner() {
      const p = { pan: new Param(), disconnected: 0, connect() {}, disconnect() { this.disconnected++; } };
      panners.push(p);
      return p;
    }
    createOscillator() {
      const o = { type: 'sine', frequency: new Param(), started: 0, stopped: 0, disconnected: 0, connect() {}, start() { this.started++; }, stop() { this.stopped++; }, disconnect() { this.disconnected++; } };
      oscs.push(o);
      return o;
    }
  }
  const ctx = new OrganicContext();
  Object.defineProperty(globalThis, 'window', { value: { AudioContext: class { constructor() { return ctx; } }, setTimeout, clearTimeout }, configurable: true });
  Object.defineProperty(globalThis, 'fetch', { value: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) }), configurable: true });
  const engine = new FocusAudioEngine();
  assert.equal(await engine.playMix([{ sound: 'rain', gain: 1 }], 60), true);
  assert.equal(filters.length, 1);
  assert.equal(panners.length, 1);
  assert.equal(oscs.length, 3);
  assert.ok(oscs.every(o => o.started === 1));

  // Switch preset from rain to birds: rain ramps down smoothly rather than hard-stopping immediately.
  assert.equal(await engine.playMix([{ sound: 'birds', gain: 1 }], 60), true);
  assert.equal(ctx.sources[0].stopped, 0);
  // Reselecting rain mid-fade rescues the layer without creating a third source.
  assert.equal(await engine.playMix([{ sound: 'rain', gain: .5 }, { sound: 'birds', gain: .5 }], 60), true);
  assert.equal(ctx.sources.length, 2);

  // Two layers get distinct prime-ratio LFO frequencies so modulation never locks in phase.
  assert.notEqual(oscs[0].frequency.value, oscs[3].frequency.value);
  assert.notEqual(oscs[1].frequency.value, oscs[4].frequency.value);

  // Rapid ping-pong preset switching does not crash or leak sources on stop.
  assert.equal(await engine.playMix([{ sound: 'ocean', gain: 1 }], 60), true);
  assert.equal(await engine.playMix([{ sound: 'rain', gain: 1 }], 60), true);

  engine.stop();
  assert.ok(ctx.sources.every(s => s.stopped === 1 && s.disconnected === 1));
  assert.ok(oscs.every(o => o.stopped === 1 && o.disconnected === 1));
  assert.ok(filters.every(f => f.disconnected === 1));
  assert.ok(panners.every(p => p.disconnected === 1));
});
