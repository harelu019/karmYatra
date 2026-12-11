// Offline layered ambient engine. The nature loops are original synthesis.
import { webAlertAudio } from "@/lib/alerts/web/audio";
import { toast } from "@/lib/toast";
import { invoke } from "@tauri-apps/api/core";
import { ambientAssetUrl, ambientLayerLevels, normalizeAmbientMix, normalizeAmbientSound, type AmbientMix, type AmbientSoundId } from '@/lib/ambientSounds';

type WebLayer = {
  source: AudioBufferSourceNode;
  gain: GainNode;
  cleanup?: () => void;
  fadeTimer?: number;
};

function soundSeed(sound: AmbientSoundId): number {
  let hash = 2166136261;
  for (let i = 0; i < sound.length; i++) {
    hash ^= sound.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 997;
}

function baseFilterCutoff(sound: AmbientSoundId): number {
  switch (sound) {
    case 'brown': return 1450;
    case 'fireplace': return 2300;
    case 'ocean': return 2600;
    case 'storm': return 2800;
    case 'rain': return 3400;
    case 'stream': return 3600;
    case 'pink': return 3200;
    case 'summer_night': return 4400;
    case 'birds': return 4800;
    default: return 3800;
  }
}

export class FocusAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private webLayers = new Map<AmbientSoundId, WebLayer>();
  private fadingWebLayers = new Map<AmbientSoundId, WebLayer>();
  private desired: AmbientMix = [];
  private currentVolume = .5;
  private backend: 'none' | 'web' | 'native' = 'none';
  private operation = 0;
  private fadeOperation = 0;
  private nativeMixRevision = 0;
  private nativeSignature = '';
  private nativeVolumeRequest: Promise<void> | null = null;
  private nativeVolumeRevision = 0;
  private pendingKey: string | null = null;
  private pending: Promise<boolean> | null = null;
  private loadAbort: AbortController | null = null;
  private nativeQueue: Promise<unknown> = Promise.resolve();

  private isTauriRuntime() {
    return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  }
  private supportsOrganicGraph(ctx: AudioContext): boolean {
    const candidate = ctx as unknown as Record<string, unknown>;
    return typeof candidate.createBiquadFilter === 'function' && typeof candidate.createOscillator === 'function';
  }
  private queueNative<T>(command: string, args?: Record<string, unknown>, operation?: number): Promise<T> {
    const request = this.nativeQueue.then(() => {
      if (operation !== undefined && operation !== this.operation) throw new Error('Ambient selection cancelled');
      return invoke<T>(command, args);
    });
    this.nativeQueue = request.catch(() => undefined);
    return request;
  }
  private initContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (!this.masterGain) {
      this.masterGain = this.ctx!.createGain();
      this.masterGain.gain.setValueAtTime(this.currentVolume, this.ctx!.currentTime);
      this.masterGain.connect(this.ctx!.destination);
    }
    return this.ctx;
  }
  public async resumeFromUserGesture(): Promise<boolean> {
    if (this.isTauriRuntime()) return true;
    const ctx = this.initContext();
    if (!ctx) return false;
    try { if (ctx.state !== 'running') await ctx.resume(); return (ctx.state as AudioContextState) === 'running'; }
    catch { return false; }
  }
  public setVolume(volumePercent: number) { this.fadeOperation++; this.updateVolume(volumePercent, true); }
  private updateVolume(volumePercent: number, syncNative: boolean) {
    this.currentVolume = Number.isFinite(volumePercent) ? Math.max(0, Math.min(1, volumePercent / 100)) : .5;
    if (this.ctx && this.masterGain) this.ramp(this.masterGain.gain, this.currentVolume);
    if (syncNative && (this.backend === 'native' || (this.isTauriRuntime() && this.pendingKey))) {
      this.nativeVolumeRevision++;
      if (!this.nativeVolumeRequest) {
        this.nativeVolumeRequest = (async () => {
          let revision: number;
          do {
            revision = this.nativeVolumeRevision;
            await this.queueNative('set_ambient_sound_volume', { volume: this.currentVolume });
          } while (revision !== this.nativeVolumeRevision && (this.backend === 'native' || this.pendingKey));
        })().catch(() => {}).finally(() => { this.nativeVolumeRequest = null; });
      }
    }
  }
  private ramp(param: AudioParam, value: number, timeConstant = 0.22) {
    const now = this.ctx!.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(value, now, timeConstant);
  }
  private applyWebGains() {
    const levels = ambientLayerLevels(this.desired);
    for (const [sound, layer] of this.webLayers) this.ramp(layer.gain.gain, levels.get(sound) ?? 0, 0.22);
  }
  private teardownWebLayer(layer: WebLayer) {
    if (layer.fadeTimer !== undefined) {
      window.clearTimeout(layer.fadeTimer);
      layer.fadeTimer = undefined;
    }
    try { layer.source.stop(); } catch { /* Already stopped. */ }
    layer.source.disconnect();
    layer.gain.disconnect();
    layer.cleanup?.();
  }
  private stopWebLayer(sound: AmbientSoundId) {
    const layer = this.webLayers.get(sound);
    if (layer) {
      this.teardownWebLayer(layer);
      this.webLayers.delete(sound);
    }
    const fading = this.fadingWebLayers.get(sound);
    if (fading) {
      this.teardownWebLayer(fading);
      this.fadingWebLayers.delete(sound);
    }
  }
  private crossfadeOutWebLayer(sound: AmbientSoundId) {
    const layer = this.webLayers.get(sound);
    if (!layer) return;
    if (!this.ctx || !this.supportsOrganicGraph(this.ctx)) {
      this.stopWebLayer(sound);
      return;
    }
    const existingFading = this.fadingWebLayers.get(sound);
    if (existingFading) {
      this.teardownWebLayer(existingFading);
      this.fadingWebLayers.delete(sound);
    }
    this.webLayers.delete(sound);
    this.ramp(layer.gain.gain, 0, 0.28);
    layer.fadeTimer = window.setTimeout(() => {
      if (this.fadingWebLayers.get(sound) === layer) {
        this.fadingWebLayers.delete(sound);
        this.teardownWebLayer(layer);
      }
    }, 950);
    this.fadingWebLayers.set(sound, layer);
  }
  private stopWebAudio() {
    for (const sound of [...this.webLayers.keys()]) this.stopWebLayer(sound);
    for (const sound of [...this.fadingWebLayers.keys()]) this.stopWebLayer(sound);
    if (this.ctx && typeof this.ctx.suspend === 'function' && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    }
  }
  public stop() {
    this.operation++; this.fadeOperation++; this.nativeSignature = ''; this.desired = []; this.pendingKey = null; this.pending = null;
    this.loadAbort?.abort(); this.loadAbort = null;
    if (this.backend === 'native' || this.isTauriRuntime()) void this.queueNative('stop_ambient_sound').catch(() => {});
    this.stopWebAudio(); this.backend = 'none';
  }
  public playSound(soundType: string, volumePercent?: number): Promise<boolean> {
    const sound = normalizeAmbientSound(soundType);
    return this.playMix(sound === 'none' ? [] : [{ sound, gain: 1 }], volumePercent);
  }
  public playMix(input: AmbientMix, volumePercent?: number): Promise<boolean> {
    this.fadeOperation++; this.nativeMixRevision++;
    this.desired = normalizeAmbientMix(input);
    if (volumePercent !== undefined) this.updateVolume(volumePercent, false);
    else if (this.ctx && this.masterGain) this.ramp(this.masterGain.gain, this.currentVolume);
    if (!this.desired.length) { this.stop(); return Promise.resolve(true); }
    for (const layer of this.desired) {
      const fading = this.fadingWebLayers.get(layer.sound);
      if (fading) {
        if (fading.fadeTimer !== undefined) {
          window.clearTimeout(fading.fadeTimer);
          fading.fadeTimer = undefined;
        }
        this.fadingWebLayers.delete(layer.sound);
        this.webLayers.set(layer.sound, fading);
      }
    }
    const key = this.desired.map(layer => layer.sound).sort().join('|');
    this.applyWebGains();
    // Slider movement during a slow decode updates desired levels without
    // restarting the request. Completion reads the latest levels and volume.
    if (this.pendingKey === key && this.pending) return this.pending;
    if (this.pendingKey && this.pendingKey !== key) {
      this.operation++; this.loadAbort?.abort(); this.loadAbort = null;
      this.pendingKey = null; this.pending = null;
    }
    if (this.backend === 'native' && this.nativeSignature === JSON.stringify([this.desired, this.currentVolume])) return Promise.resolve(true);
    if (this.backend === 'web' && key === [...this.webLayers.keys()].sort().join('|')) {
      return Promise.resolve(true);
    }
    const operation = ++this.operation;
    this.loadAbort?.abort(); this.loadAbort = new AbortController();
    this.pendingKey = key;
    const wanted = new Set(this.desired.map(layer => layer.sound));
    for (const sound of [...this.webLayers.keys()]) if (!wanted.has(sound)) this.crossfadeOutWebLayer(sound);
    const request = this.startMix(operation, this.loadAbort.signal).catch(() => {
      if (operation === this.operation) { this.stopWebAudio(); this.backend = 'none'; }
      return false;
    }).finally(() => {
      if (operation === this.operation) { this.pendingKey = null; this.pending = null; this.loadAbort = null; }
    });
    this.pending = request;
    return request;
  }
  private createWebLayer(ctx: AudioContext, sound: AmbientSoundId, buffer: AudioBuffer): WebLayer {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, ctx.currentTime);
    if (!this.supportsOrganicGraph(ctx)) {
      source.connect(gain);
      gain.connect(this.masterGain!);
      source.start();
      return { source, gain };
    }
    const seed = soundSeed(sound);
    const phaseScale = 1 + (seed % 17) * 0.025;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const cutoff = baseFilterCutoff(sound);
    filter.frequency.setValueAtTime(cutoff, ctx.currentTime);
    filter.Q.setValueAtTime(0.55, ctx.currentTime);

    const filterLfo = ctx.createOscillator();
    filterLfo.type = 'sine';
    filterLfo.frequency.setValueAtTime(0.043 * phaseScale, ctx.currentTime);
    const filterDepth = ctx.createGain();
    filterDepth.gain.setValueAtTime(Math.round(cutoff * 0.16), ctx.currentTime);
    filterLfo.connect(filterDepth);
    filterDepth.connect(filter.frequency);

    const breathGain = ctx.createGain();
    breathGain.gain.setValueAtTime(0.94, ctx.currentTime);
    const breathLfo = ctx.createOscillator();
    breathLfo.type = 'sine';
    breathLfo.frequency.setValueAtTime(0.067 * phaseScale, ctx.currentTime);
    const breathDepth = ctx.createGain();
    breathDepth.gain.setValueAtTime(0.06, ctx.currentTime);
    breathLfo.connect(breathDepth);
    breathDepth.connect(breathGain.gain);

    const stopNodes: Array<{ stop?: () => void; disconnect: () => void }> = [
      filter, filterLfo, filterDepth, breathGain, breathLfo, breathDepth,
    ];

    source.connect(filter);
    filter.connect(breathGain);

    if (typeof (ctx as unknown as Record<string, unknown>).createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(0, ctx.currentTime);
      const panLfo = ctx.createOscillator();
      panLfo.type = 'sine';
      panLfo.frequency.setValueAtTime(0.031 * phaseScale, ctx.currentTime);
      const panDepth = ctx.createGain();
      panDepth.gain.setValueAtTime(0.14, ctx.currentTime);
      panLfo.connect(panDepth);
      panDepth.connect(panner.pan);
      breathGain.connect(panner);
      panner.connect(gain);
      panLfo.start();
      stopNodes.push(panner, panLfo, panDepth);
    } else {
      breathGain.connect(gain);
    }

    gain.connect(this.masterGain!);
    filterLfo.start();
    breathLfo.start();
    source.start();

    return {
      source,
      gain,
      cleanup: () => {
        for (const node of stopNodes) {
          try { node.stop?.(); } catch { /* Already stopped. */ }
          try { node.disconnect(); } catch { /* Already disconnected. */ }
        }
      },
    };
  }
  private async startMix(operation: number, signal: AbortSignal): Promise<boolean> {
    if (this.isTauriRuntime()) {
      try {
        // Keep the existing restricted ambient command; only its payload grows.
        let revision: number;
        do {
          revision = this.nativeMixRevision;
          const layers = this.desired, volume = this.currentVolume;
          await this.queueNative('start_ambient_sound', { soundType: 'mix', layers, volume }, operation);
          if (operation !== this.operation) return false;
          this.nativeSignature = JSON.stringify([layers, volume]);
        } while (revision !== this.nativeMixRevision);
        // Coalesce rapid slider input to the latest mix, one request in flight.
        this.stopWebAudio(); this.backend = 'native'; return true;
      } catch (error) {
        if (operation !== this.operation) return false;
        // A failed/slow native update can leave an older or partial mix alive.
        // Confirm complete teardown before the browser takes ownership.
        try { await this.queueNative('stop_ambient_sound'); } catch { return false; }
        if (operation !== this.operation) return false;
        this.nativeSignature = ''; this.backend = 'none';
      }
    }
    const ctx = this.initContext();
    if (!ctx || !this.masterGain) return false;
    try { if (ctx.state !== 'running') await ctx.resume(); } catch { return false; }
    if (ctx.state !== 'running' || operation !== this.operation) return false;
    const missing = this.desired.filter(layer => !this.webLayers.has(layer.sound));
    const buffers = await Promise.all(missing.map(async layer => {
      const asset = ambientAssetUrl(layer.sound);
      if (!asset) return { sound: layer.sound, buffer: this.noiseBuffer(ctx, layer.sound as 'white' | 'pink' | 'brown') };
      const response = await fetch(asset, { signal });
      if (!response.ok) throw new Error('Ambient audio is unavailable');
      const data = await response.arrayBuffer();
      if (signal.aborted) throw new Error('Cancelled');
      return { sound: layer.sound, buffer: await ctx.decodeAudioData(data) };
    }));
    if (operation !== this.operation || signal.aborted) return false;
    for (const { sound, buffer } of buffers) {
      if (!this.webLayers.has(sound)) {
        this.webLayers.set(sound, this.createWebLayer(ctx, sound, buffer));
      }
    }
    this.backend = 'web';
    this.ramp(this.masterGain.gain, this.currentVolume); this.applyWebGains();
    return true;
  }
  private noiseBuffer(ctx: AudioContext, type: "white" | "pink" | "brown"): AudioBuffer {
    const bufferSize = 2 * ctx.sampleRate; // 2 seconds buffer
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = buffer.getChannelData(0);

    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    let lastOut = 0.0;

    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      if (type === "white") {
        output[i] = white * 0.25;
      } else if (type === "pink") {
        // Paul Kellet filter
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        output[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
        b6 = white * 0.115926;
      } else if (type === "brown") {
        output[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = output[i];
        output[i] *= 1.4; // boost gain
      }
    }

    return buffer;
  }

  public async fadeAmbientSound(durationSeconds = 3): Promise<void> {
    if (this.backend === 'none') { if (this.pendingKey) this.stop(); return; }
    const durationMs = Number.isFinite(durationSeconds) ? Math.max(0, durationSeconds * 1000) : 3000;
    this.nativeSignature = '';
    const operation = ++this.fadeOperation;
    this.operation++;
    this.loadAbort?.abort(); this.pendingKey = null; this.pending = null;
    if (this.backend === 'native') {
      const steps = Math.max(1, Math.ceil(durationMs / 100));
      for (let step = 1; step <= steps; step++) {
        await new Promise(resolve => window.setTimeout(resolve, durationMs / steps));
        if (operation !== this.fadeOperation || this.backend !== 'native') return;
        try { await this.queueNative('set_ambient_sound_volume', { volume: this.currentVolume * (1 - step / steps) }); } catch { break; }
      }
    } else if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      const startGain = Number.isFinite(this.masterGain.gain.value)
        ? Math.min(this.currentVolume, Math.max(0, this.masterGain.gain.value))
        : this.currentVolume;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(startGain, now);
      this.masterGain.gain.linearRampToValueAtTime(0, now + durationMs / 1000);
      await new Promise(resolve => window.setTimeout(resolve, durationMs));
    }
    if (operation === this.fadeOperation) this.stop();
  }

  public stopChimePreview() {
    if (this.isTauriRuntime()) void this.queueNative('stop_alert_preview').catch(() => {});
    else webAlertAudio.stopPreview();
  }

  public previewChime(preset: string, volumePercent: number) {
    if (volumePercent <= 0) return;
    const volume = Math.max(0, Math.min(1, volumePercent / 100));
    const request = this.isTauriRuntime()
      ? this.queueNative('preview_alert_sound', {preset, volume})
      : webAlertAudio.preview(preset, volume).then(played => {
          if (!played) throw new Error('Check audio permission or stop the active alarm before previewing.');
        });
    void request.catch(error => toast.warning(error instanceof Error ? error.message : String(error)));
  }
}

export const focusAudio = new FocusAudioEngine();

