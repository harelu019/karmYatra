// Procedural Audio Engine for Focus Sounds & Chimes
// Native Tauri playback with a browser Web Audio implementation/fallback.
// Both backends are 100% offline; no media downloads or codecs are required.

import { invoke } from "@tauri-apps/api/core";

class FocusAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private currentSourceNode: AudioNode | null = null;
  private currentInterval: number | null = null;
  private currentType: string = "none";
  private currentVolume: number = 0.5;
  private backend: "none" | "web" | "native" = "none";
  private pendingType: string | null = null;
  private operation = 0;
  private nativeQueue: Promise<unknown> = Promise.resolve();
  private previewNodes = new Set<OscillatorNode>();
  private previewVersion = 0;

  private isTauriRuntime() {
    return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  }

  private queueNative<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    const request = this.nativeQueue.then(() => invoke<T>(command, args));
    // Preserve command ordering after a failed request so Stop/Play recovery works.
    this.nativeQueue = request.catch(() => undefined);
    return request;
  }

  private initContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (!this.masterGain && this.ctx) {
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.currentVolume, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  /** Resume synchronously from a play-button gesture before React effects run. */
  public async resumeFromUserGesture(): Promise<boolean> {
    // Desktop playback is native and intentionally does not depend on a WebView
    // user-activation token. The browser path still explicitly resumes Web Audio.
    if (this.isTauriRuntime()) return true;
    const ctx = this.initContext();
    if (!ctx) return false;
    if ((ctx.state as AudioContextState) === "running") return true;
    try {
      await ctx.resume();
      return (ctx.state as AudioContextState) === "running";
    } catch {
      return false;
    }
  }

  public setVolume(volumePercent: number) {
    this.currentVolume = Math.max(0, Math.min(1, volumePercent / 100));
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        this.currentVolume,
        this.ctx.currentTime,
        0.05
      );
    }
    if (this.backend === "native" || this.pendingType) {
      void this.queueNative("set_ambient_sound_volume", { volume: this.currentVolume });
    }
  }

  public stop() {
    this.operation += 1;
    this.pendingType = null;
    if (this.backend === "native" || this.isTauriRuntime()) {
      void this.queueNative("stop_ambient_sound").catch(() => {});
    }
    this.stopWebAudio();
    this.backend = "none";
    this.currentType = "none";
  }

  private stopWebAudio() {
    if (this.currentInterval) {
      window.clearInterval(this.currentInterval);
      this.currentInterval = null;
    }
    if (this.currentSourceNode) {
      try {
        (this.currentSourceNode as any).stop?.();
        this.currentSourceNode.disconnect();
      } catch {
        // ignore
      }
      this.currentSourceNode = null;
    }
  }

  public async playSound(soundType: string, volumePercent?: number): Promise<boolean> {
    if (volumePercent !== undefined) {
      this.setVolume(volumePercent);
    }
    if (soundType === this.currentType && this.backend !== "none") {
      return true; // already playing
    }

    if (soundType === "none") {
      this.stop();
      return true;
    }

    const operation = ++this.operation;
    this.pendingType = soundType;
    this.stopWebAudio();
    this.backend = "none";

    if (this.isTauriRuntime()) {
      try {
        await this.queueNative("start_ambient_sound", {
          soundType,
          volume: this.currentVolume,
        });
        if (operation !== this.operation) {
          return false;
        }
        this.pendingType = null;
        this.currentType = soundType;
        this.backend = "native";
        return true;
      } catch (error) {
        // A browser-quality fallback is useful on systems without an available
        // native output device, and keeps future Tauri platforms functional.
        if (operation !== this.operation) return false;
        // A timed-out worker may still finish opening the device. Confirm that
        // it has stopped before falling back, otherwise both backends could play.
        if (String(error).includes("did not respond")) {
          try {
            await this.queueNative("stop_ambient_sound");
          } catch {
            return false;
          }
        }
      }
    }

    return this.playWebSound(soundType, operation);
  }

  private async playWebSound(soundType: string, operation: number): Promise<boolean> {
    const ctx = this.initContext();
    if (!ctx || !this.masterGain) return false;
    if (ctx.state !== "running") {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }
    if (ctx.state !== "running" || operation !== this.operation) return false;

    this.currentType = soundType;
    this.pendingType = null;
    this.backend = "web";

    switch (soundType) {
      case "white":
        this.playNoise(ctx, "white");
        break;
      case "pink":
        this.playNoise(ctx, "pink");
        break;
      case "brown":
        this.playNoise(ctx, "brown");
        break;
      case "binaural_alpha":
        this.playBinauralBeat(ctx, 200, 10); // 10 Hz difference (Alpha)
        break;
      case "binaural_theta":
        this.playBinauralBeat(ctx, 200, 6); // 6 Hz difference (Theta)
        break;
      case "binaural_gamma":
        this.playBinauralBeat(ctx, 200, 40); // 40 Hz difference (Gamma)
        break;
      case "isochronic_focus":
        this.playIsochronic(ctx, 220, 10); // 10 Hz pulses
        break;
      default:
        this.backend = "none";
        this.currentType = "none";
        return false;
    }
    return true;
  }

  private playNoise(ctx: AudioContext, type: "white" | "pink" | "brown") {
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

    const whiteNoise = ctx.createBufferSource();
    whiteNoise.buffer = buffer;
    whiteNoise.loop = true;
    whiteNoise.connect(this.masterGain!);
    whiteNoise.start();
    this.currentSourceNode = whiteNoise;
  }

  private playBinauralBeat(ctx: AudioContext, baseFreq: number, beatFreq: number) {
    // Stereo merger to send baseFreq to Left and (baseFreq + beatFreq) to Right
    const merger = ctx.createChannelMerger(2);

    const oscLeft = ctx.createOscillator();
    oscLeft.type = "sine";
    oscLeft.frequency.setValueAtTime(baseFreq, ctx.currentTime);

    const oscRight = ctx.createOscillator();
    oscRight.type = "sine";
    oscRight.frequency.setValueAtTime(baseFreq + beatFreq, ctx.currentTime);

    const gainL = ctx.createGain();
    const gainR = ctx.createGain();
    gainL.gain.setValueAtTime(0.2, ctx.currentTime);
    gainR.gain.setValueAtTime(0.2, ctx.currentTime);

    oscLeft.connect(gainL);
    oscRight.connect(gainR);

    gainL.connect(merger, 0, 0); // Left channel
    gainR.connect(merger, 0, 1); // Right channel

    merger.connect(this.masterGain!);

    oscLeft.start();
    oscRight.start();

    // Group for cleanup
    this.currentSourceNode = {
      stop: () => {
        try {
          oscLeft.stop();
          oscRight.stop();
        } catch {}
      },
      disconnect: () => {
        merger.disconnect();
      },
    } as any;
  }

  private playIsochronic(ctx: AudioContext, carrierFreq: number, pulseRate: number) {
    const carrier = ctx.createOscillator();
    carrier.type = "sine";
    carrier.frequency.setValueAtTime(carrierFreq, ctx.currentTime);

    const pulseGain = ctx.createGain();
    pulseGain.gain.setValueAtTime(0, ctx.currentTime);

    carrier.connect(pulseGain);
    pulseGain.connect(this.masterGain!);
    carrier.start();

    // Pulsing modulation using Web Audio API schedule
    const pulsePeriod = 1 / pulseRate;
    const schedulePulses = () => {
      const now = ctx.currentTime;
      for (let t = 0; t < 1; t += pulsePeriod) {
        pulseGain.gain.setValueAtTime(0, now + t);
        pulseGain.gain.linearRampToValueAtTime(0.25, now + t + pulsePeriod * 0.25);
        pulseGain.gain.linearRampToValueAtTime(0, now + t + pulsePeriod * 0.75);
      }
    };
    schedulePulses();
    const interval = window.setInterval(schedulePulses, 800);
    this.currentInterval = interval;

    this.currentSourceNode = {
      stop: () => {
        try {
          carrier.stop();
        } catch {}
      },
      disconnect: () => {
        pulseGain.disconnect();
      },
    } as any;
  }

  public async fadeAmbientSound(durationSeconds: number = 3): Promise<void> {
    if (this.currentType === "none" || this.backend === "none") return;

    const durationMs = Math.max(0, durationSeconds * 1000);
    const operation = ++this.operation;

    if (this.backend === "native") {
      const steps = Math.max(1, Math.ceil(durationMs / 100));
      for (let step = 1; step <= steps; step += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, durationMs / steps));
        if (operation !== this.operation || this.backend !== "native") return;
        const volume = this.currentVolume * (1 - step / steps);
        try {
          await this.queueNative("set_ambient_sound_volume", { volume });
        } catch {
          break;
        }
      }
    } else if (this.ctx && this.masterGain) {
      try {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(this.currentVolume, now);
        this.masterGain.gain.linearRampToValueAtTime(0.0001, now + durationMs / 1000);
      } catch {}
      await new Promise((resolve) => window.setTimeout(resolve, durationMs));
    }

    // A newly-started sound invalidates this fade, preventing a stale timer
    // from stopping playback after the user has already selected another sound.
    if (operation === this.operation) this.stop();
  }

  public playChime(presetName: string = "school_bell", repeatCount: number = 3) {
    const ctx = this.initContext();
    if (!ctx) return;

    for (let i = 0; i < repeatCount; i++) {
      const delay = i * 0.45;
      this.strikeChimePreset(ctx, presetName, delay);
    }
  }

  public stopChimePreview() {
    this.previewVersion++;
    for (const oscillator of this.previewNodes) {
      try { oscillator.stop(); oscillator.disconnect(); } catch { /* Already ended. */ }
    }
    this.previewNodes.clear();
  }

  /** Audition exactly the alert synthesis, independently of ambient playback. */
  public previewChime(presetName: string, volumePercent: number) {
    this.stopChimePreview();
    const version = this.previewVersion;
    const ctx = this.initContext();
    if (!ctx) return;
    const play = () => {
      if (version !== this.previewVersion) return;
      const volume = Math.max(0, Math.min(1, volumePercent / 100));
      for (let index = 0; index < 3; index++) this.strikeChimePreset(ctx, presetName, index * .45, volume);
    };
    if (ctx.state === 'running') play();
    else void ctx.resume().then(play).catch(() => {});
  }

  private strikeChimePreset(ctx: AudioContext, presetName: string, delaySeconds: number, previewVolume?: number) {
    const chimeGain = ctx.createGain();
    const startTime = ctx.currentTime + delaySeconds;
    chimeGain.gain.setValueAtTime(0.4 * (previewVolume ?? this.currentVolume), startTime);
    chimeGain.connect(ctx.destination);

    let freqs: number[] = [];
    let decayTime = 2.0;

    switch (presetName) {
      case "school_bell":
        // School bell chime (crisp high metallic frequencies)
        freqs = [1046.5, 1318.5, 1567.9, 2093.0];
        decayTime = 1.2;
        break;
      case "zen_gong":
        // Low fundamental gong with resonant overtones
        freqs = [144, 288, 432, 576];
        decayTime = 3.5;
        break;
      case "digital_chime":
        // Modern bright digital chime
        freqs = [523.25, 659.25, 783.99, 1046.5];
        decayTime = 1.5;
        break;
      case "singing_bowl":
      default:
        // Warm Tibetan bowl chord
        freqs = [440, 554.37, 659.25, 880];
        decayTime = 2.5;
        break;
    }

    let remainingPreviewOscillators = freqs.length;
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      if (previewVolume !== undefined) {
        this.previewNodes.add(osc);
        osc.onended = () => {
          this.previewNodes.delete(osc);
          osc.disconnect(); oscGain.disconnect();
          if (--remainingPreviewOscillators === 0) chimeGain.disconnect();
        };
      }
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, startTime);

      oscGain.gain.setValueAtTime(0, startTime);
      oscGain.gain.linearRampToValueAtTime(0.3 / (idx + 1), startTime + 0.04);
      oscGain.gain.exponentialRampToValueAtTime(0.0001, startTime + decayTime);

      osc.connect(oscGain);
      oscGain.connect(chimeGain);

      osc.start(startTime);
      osc.stop(startTime + decayTime + 0.1);
    });
  }
}

export const focusAudio = new FocusAudioEngine();

