// ── Procedural Web Audio Engine for Focus Sounds & Chimes ──────────────────
// 100% offline, procedural sound generator using Web Audio API.
// No external MP3 downloads or CDNs required.

class FocusAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private currentSourceNode: AudioNode | null = null;
  private currentInterval: number | null = null;
  private currentType: string = "none";
  private currentVolume: number = 0.5;

  private initContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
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
  }

  public stop() {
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
    this.currentType = "none";
  }

  public playSound(soundType: string, volumePercent?: number) {
    if (volumePercent !== undefined) {
      this.setVolume(volumePercent);
    }
    if (soundType === this.currentType && this.currentSourceNode) {
      return; // already playing
    }
    this.stop();

    if (soundType === "none") return;

    const ctx = this.initContext();
    if (!ctx || !this.masterGain) return;

    this.currentType = soundType;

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
        break;
    }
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

  public fadeAmbientSound(durationSeconds: number = 3): Promise<void> {
    return new Promise((resolve) => {
      if (!this.ctx || !this.masterGain || this.currentType === "none") {
        resolve();
        return;
      }
      try {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(this.currentVolume, now);
        this.masterGain.gain.linearRampToValueAtTime(0.0001, now + durationSeconds);
      } catch {}
      setTimeout(() => {
        this.stop();
        resolve();
      }, durationSeconds * 1000);
    });
  }

  public playChime(presetName: string = "school_bell", repeatCount: number = 3) {
    const ctx = this.initContext();
    if (!ctx) return;

    for (let i = 0; i < repeatCount; i++) {
      const delay = i * 0.45;
      this.strikeChimePreset(ctx, presetName, delay);
    }
  }

  private strikeChimePreset(ctx: AudioContext, presetName: string, delaySeconds: number) {
    const chimeGain = ctx.createGain();
    const startTime = ctx.currentTime + delaySeconds;
    chimeGain.gain.setValueAtTime(0.4 * this.currentVolume, startTime);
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

    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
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

