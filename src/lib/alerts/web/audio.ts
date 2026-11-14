export interface WebAudioOptions { mode: 'silent' | 'chime' | 'alarm'; preset?: string; volume: number; rampSeconds?: number }
/** Dedicated alert bus: ambient fades and previews never control a live alarm. */
class WebAlertAudio {
  private context: AudioContext | null = null;
  private gain: GainNode | null = null;
  private nodes = new Set<OscillatorNode>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private generation = 0;
  private previewing = false;
  get ready() { return this.context?.state === 'running'; }
  async preview(preset: string, volume: number): Promise<boolean> {
    const generation = this.generation;
    if (!await this.activate() || generation !== this.generation) return false;
    if (!this.previewing && (this.timer !== null || this.nodes.size)) return false;
    const result = this.start({mode:'chime',preset,volume});
    this.previewing = result === 'running';
    return this.previewing;
  }
  stopPreview() {
    if (this.previewing || (!this.nodes.size && this.timer === null)) this.stop();
  }
  async activate(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    try {
      const Ctor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return false;
      this.context ??= new Ctor();
      if (this.context.state !== 'running') await this.context.resume();
      return this.context.state === 'running';
    } catch { return false; }
  }
  start(options: WebAudioOptions): 'running' | 'blocked' | 'not-requested' {
    if (options.mode === 'silent' || options.volume <= 0) return 'not-requested';
    this.stop();
    const ctx = this.context;
    // Do not resume automatically: a later permission grant must not cause a burst.
    if (!ctx || ctx.state !== 'running') return 'blocked';
    const generation = this.generation;
    const gain = ctx.createGain(); this.gain = gain; gain.connect(ctx.destination);
    const max = Math.max(0, Math.min(1, options.volume)) * .22;
    const ramp = Math.max(0, options.rampSeconds ?? 0);
    gain.gain.setValueAtTime(ramp ? max * .15 : max, ctx.currentTime);
    if (ramp) gain.gain.linearRampToValueAtTime(max, ctx.currentTime + ramp);
    const strike = () => {
      if (generation !== this.generation || ctx.state !== 'running') return;
      const frequencies = options.preset === 'zen_gong' ? [144, 288, 432] : options.preset === 'singing_bowl' ? [220, 330, 440] : options.preset === 'digital_chime' ? [523.25, 659.25, 783.99] : [1046.5, 1318.5, 1567.9];
      frequencies.forEach((frequency, i) => {
        const oscillator = ctx.createOscillator(); const envelope = ctx.createGain();
        const start = ctx.currentTime + i * .12;
        oscillator.frequency.value = frequency; oscillator.type = 'sine';
        envelope.gain.setValueAtTime(.0001, start); envelope.gain.linearRampToValueAtTime(.3, start + .02); envelope.gain.exponentialRampToValueAtTime(.0001, start + 1.2);
        oscillator.connect(envelope); envelope.connect(gain); this.nodes.add(oscillator);
        oscillator.onended = () => { this.nodes.delete(oscillator); oscillator.disconnect(); envelope.disconnect(); };
        oscillator.start(start); oscillator.stop(start + 1.21);
      });
    };
    strike();
    if (options.mode === 'alarm') this.timer = setInterval(strike, 2200);
    return 'running';
  }
  stop(): void {
    this.previewing = false;
    this.generation++;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    for (const node of this.nodes) { try { node.stop(); node.disconnect(); } catch { /* already ended */ } }
    this.nodes.clear(); this.gain?.disconnect(); this.gain = null;
  }
}
export const webAlertAudio = new WebAlertAudio();
