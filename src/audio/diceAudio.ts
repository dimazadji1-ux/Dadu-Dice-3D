import type { DiceFinish, TraySurface } from '../types/dice';

type ImpactKind = 'tray' | 'wall' | 'dice';

/**
 * 100% procedural Web Audio API synthesizer for realistic dice acoustics.
 * Generates velocity-scaled impacts for felt, leather, wood, marble, wall knocks,
 * and resin/stone/metal die-on-die clinks without any external audio files.
 */
export class DiceAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private enabled = true;
  private volume = 0.85;
  private lastImpactTime = 0;
  private lastDiceClinkTime = 0;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.45);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Slightly softened pink-ish transient noise
      last = (last + 0.08 * white) / 1.08;
      data[i] = white * 0.72 + last * 0.9;
    }
    return buffer;
  }

  /** Plays a quick layered rattle when launching dice from the hand/cup. */
  public playThrowShake(count: number, finish: DiceFinish): void {
    if (!this.enabled || this.volume <= 0) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const taps = Math.min(5, Math.max(2, count + 1));

    for (let i = 0; i < taps; i++) {
      const delay = i * (0.026 + Math.random() * 0.022);
      const gainScale = 0.24 + Math.random() * 0.22;
      this.triggerMaterialClick(ctx, now + delay, gainScale * this.volume, finish.soundProfile, true);
    }
  }

  /** Plays a velocity-scaled physical collision sound. */
  public playImpact(
    intensity: number,
    kind: ImpactKind,
    tray: TraySurface,
    finish: DiceFinish,
  ): void {
    if (!this.enabled || this.volume <= 0) return;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;

    const clamped = Math.max(0, Math.min(1, intensity));
    if (clamped < 0.06) return;

    const now = ctx.currentTime;
    if (kind === 'dice') {
      if (now - this.lastDiceClinkTime < 0.024) return;
      this.lastDiceClinkTime = now;
      const gain = Math.pow(clamped, 1.35) * 0.55 * this.volume;
      this.triggerMaterialClick(ctx, now, gain, finish.soundProfile, false);
      return;
    }

    if (now - this.lastImpactTime < 0.022) return;
    this.lastImpactTime = now;

    const gain = Math.pow(clamped, 1.25) * 0.65 * this.volume;

    if (kind === 'wall') {
      this.triggerWoodKnock(ctx, now, gain * 0.9, 1.15);
      // Slight dice body transient over the wall knock
      this.triggerMaterialClick(ctx, now, gain * 0.35, finish.soundProfile, true);
      return;
    }

    switch (tray.soundProfile) {
      case 'felt':
        this.triggerFeltThud(ctx, now, gain, finish.soundProfile);
        break;
      case 'leather':
        this.triggerLeatherSlap(ctx, now, gain, finish.soundProfile);
        break;
      case 'wood':
        this.triggerWoodKnock(ctx, now, gain, 1.0);
        this.triggerMaterialClick(ctx, now, gain * 0.28, finish.soundProfile, true);
        break;
      case 'marble':
        this.triggerMarbleClack(ctx, now, gain, finish.soundProfile);
        break;
    }
  }

  /** Subtle warm tone when the final roll settles. */
  public playSettleChime(isMaxRoll: boolean): void {
    if (!this.enabled || this.volume <= 0) return;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const freqs = isMaxRoll ? [523.25, 659.25, 783.99, 1046.5] : [440, 659.25];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * (isMaxRoll ? 0.055 : 0.04);
      osc.frequency.setValueAtTime(f, t);
      const peak = (isMaxRoll ? 0.075 : 0.04) * this.volume;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + (isMaxRoll ? 0.55 : 0.28));
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.65);
    });
  }

  private triggerFeltThud(
    ctx: AudioContext,
    t: number,
    gainVal: number,
    diceProfile: DiceFinish['soundProfile'],
  ): void {
    // Low cushioned body thump
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    const base = 115 + Math.random() * 38;
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.075);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainVal * 0.72, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.095);

    // Soft woven cloth transient brush
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(diceProfile === 'metal' ? 760 : 520 + Math.random() * 180, t);
      filter.Q.setValueAtTime(1.1, t);

      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.linearRampToValueAtTime(gainVal * 0.34, t + 0.005);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);

      src.connect(filter);
      filter.connect(ng);
      ng.connect(ctx.destination);
      src.start(t, Math.random() * 0.15, 0.08);
    }
  }

  private triggerLeatherSlap(
    ctx: AudioContext,
    t: number,
    gainVal: number,
    diceProfile: DiceFinish['soundProfile'],
  ): void {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    const base = 165 + Math.random() * 45;
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(68, t + 0.06);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainVal * 0.65, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.085);

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(diceProfile === 'metal' ? 1150 : 880 + Math.random() * 240, t);
      filter.Q.setValueAtTime(1.6, t);

      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.linearRampToValueAtTime(gainVal * 0.38, t + 0.003);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);

      src.connect(filter);
      filter.connect(ng);
      ng.connect(ctx.destination);
      src.start(t, Math.random() * 0.15, 0.065);
    }
  }

  private triggerWoodKnock(ctx: AudioContext, t: number, gainVal: number, pitchMult: number): void {
    const partials = [
      { f: (265 + Math.random() * 55) * pitchMult, a: 0.72, d: 0.065 },
      { f: (540 + Math.random() * 95) * pitchMult, a: 0.42, d: 0.042 },
      { f: (960 + Math.random() * 140) * pitchMult, a: 0.18, d: 0.025 },
    ];

    partials.forEach((p) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.f, t);
      osc.frequency.exponentialRampToValueAtTime(p.f * 0.72, t + p.d);

      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gainVal * p.a, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + p.d);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + p.d + 0.02);
    });

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1450 * pitchMult + Math.random() * 350, t);
      filter.Q.setValueAtTime(2.8, t);

      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.linearRampToValueAtTime(gainVal * 0.28, t + 0.002);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.028);

      src.connect(filter);
      filter.connect(ng);
      ng.connect(ctx.destination);
      src.start(t, Math.random() * 0.15, 0.04);
    }
  }

  private triggerMarbleClack(
    ctx: AudioContext,
    t: number,
    gainVal: number,
    diceProfile: DiceFinish['soundProfile'],
  ): void {
    // Crisp stone-on-stone ring
    const base = diceProfile === 'metal' ? 2100 : 1480;
    const freqs = [base + Math.random() * 260, base * 1.62 + Math.random() * 300, base * 2.38];
    freqs.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      const decay = 0.065 - i * 0.015;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gainVal * (0.42 / (i + 1)), t + 0.0015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + decay + 0.015);
    });

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(2200, t);

      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.linearRampToValueAtTime(gainVal * 0.36, t + 0.0015);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.025);

      src.connect(filter);
      filter.connect(ng);
      ng.connect(ctx.destination);
      src.start(t, Math.random() * 0.15, 0.035);
    }
  }

  private triggerMaterialClick(
    ctx: AudioContext,
    t: number,
    gainVal: number,
    profile: DiceFinish['soundProfile'],
    soft: boolean,
  ): void {
    const scale = soft ? 0.58 : 1.0;

    if (profile === 'metal') {
      const freqs = [2450 + Math.random() * 280, 3920 + Math.random() * 410, 5680 + Math.random() * 520];
      freqs.forEach((f, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = i === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(f, t);
        const dur = 0.09 - i * 0.018;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(gainVal * scale * (0.38 / (i + 1)), t + 0.001);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + dur + 0.02);
      });
      return;
    }

    const baseFreq = profile === 'stone' ? 1950 + Math.random() * 340 : 1380 + Math.random() * 420;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq, t);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.62, t + 0.024);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainVal * scale * 0.52, t + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.04);

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(profile === 'stone' ? 3200 : 2400 + Math.random() * 700, t);
      filter.Q.setValueAtTime(4.2, t);

      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.linearRampToValueAtTime(gainVal * scale * 0.32, t + 0.001);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);

      src.connect(filter);
      filter.connect(ng);
      ng.connect(ctx.destination);
      src.start(t, Math.random() * 0.15, 0.025);
    }
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.noiseBuffer = null;
    }
  }
}
