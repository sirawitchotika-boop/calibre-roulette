export class HorologicalFoley {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private whirSource: AudioBufferSourceNode | null = null;
  private whirFilter: BiquadFilterNode | null = null;
  private whirGain: GainNode | null = null;
  private soundEnabled = true;
  private lastVibrateMs = 0;
  private microTickParity = false;

  public setEnabled(enabled: boolean): void {
    this.soundEnabled = enabled;
    if (!enabled && this.whirGain && this.ctx) {
      this.whirGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
  }

  public isEnabled(): boolean {
    return this.soundEnabled;
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      try {
        this.ctx = new AudioCtor();
        this.noiseBuffer = this.createPinkNoiseBuffer(this.ctx, 1.5);
        this.setupWhirLoop(this.ctx);
      } catch {
        return;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        /* ignore autoplay rejection */
      });
    }
  }

  private createPinkNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.055;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  private setupWhirLoop(ctx: AudioContext): void {
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340;
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.value = 0;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();

    this.whirSource = src;
    this.whirFilter = filter;
    this.whirGain = gain;
  }

  public playPinStrike(intensity: number, isBoundaryPin: boolean, omegaAbs = 15): void {
    this.triggerHaptic(isBoundaryPin ? 14 : 8, false);
    if (!this.soundEnabled || !this.ctx || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const vel = Math.min(1, Math.max(0.2, intensity));
    // Slight velocity pitch shift (+/- 6%)
    const pitchJitter = 1 + (Math.random() - 0.5) * 0.12;
    const boundaryShift = isBoundaryPin ? 0.90 : 1.06;

    // Velocity-layered resonance: deep case ring at low RPM (<2.5 rad/s) vs crisp high-RPM ticks (>15 rad/s)
    const speedT = Math.min(1, Math.max(0, (omegaAbs - 2.5) / 12.5));
    const lowFreqA = 1420;
    const lowFreqB = 2580;
    const highFreqA = isBoundaryPin ? 1680 : 1850;
    const highFreqB = isBoundaryPin ? 2940 : 3120;
    const freqs = [
      lowFreqA + (highFreqA - lowFreqA) * speedT,
      lowFreqB + (highFreqB - lowFreqB) * speedT,
    ];
    const bodyRingSec = 0.036 + (0.028 - 0.036) * speedT;

    // Layer A: ultra-short ruby-on-brass filtered noise burst
    const burst = this.ctx.createBufferSource();
    burst.buffer = this.noiseBuffer;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2400 + 400 * speedT;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = (3600 + 600 * speedT) * pitchJitter * boundaryShift;
    bp.Q.value = 3.2;

    const burstGain = this.ctx.createGain();
    burstGain.gain.setValueAtTime(0.0001, now);
    burstGain.gain.linearRampToValueAtTime((isBoundaryPin ? 0.24 : 0.14) * vel, now + 0.0005);
    burstGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.008 + 0.002 * (1 - speedT));

    burst.connect(hp);
    hp.connect(bp);
    bp.connect(burstGain);
    burstGain.connect(this.ctx.destination);
    burst.start(now, Math.random() * 0.8, 0.016);

    // Layer B: dual short resonant metallic pings
    for (let i = 0; i < freqs.length; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freqs[i] * pitchJitter, now);

      const g = this.ctx.createGain();
      const basePeak = isBoundaryPin ? 0.068 : 0.042;
      const peak = basePeak * (0.9 + 0.18 * (1 - speedT)) * vel * (i === 0 ? 1 : 0.55);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(peak, now + 0.0008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + bodyRingSec);

      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + bodyRingSec + 0.008);
    }
  }

  public updateBearingWhir(omegaAbs: number, spinning: boolean): void {
    if (!this.ctx || !this.whirFilter || !this.whirGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (!this.soundEnabled || !spinning || omegaAbs < 0.25) {
      this.whirGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    const centerFreq = 300 + Math.min(omegaAbs, 32) * 45;
    const targetGain = Math.min(0.04, (omegaAbs / 24) * 0.035);
    this.whirFilter.frequency.setTargetAtTime(centerFreq, now, 0.04);
    this.whirGain.gain.setTargetAtTime(targetGain, now, 0.05);
  }

  /**
   * Proximity 4 Hz (8 beats/sec) mechanical watch-tick foley.
   * Completely silent below 1.75x zoom and capped at gain <= 0.016 at macro zoom.
   */
  public playMicroTick(zoomFactor: number): void {
    if (zoomFactor < 1.75) return;
    if (!this.soundEnabled || !this.ctx || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;

    const prox = Math.min(1, Math.max(0, (zoomFactor - 1.75) / 1.45));
    const gainLevel = Math.min(0.016, prox * prox * 0.016);
    if (gainLevel < 0.0005) return;

    this.microTickParity = !this.microTickParity;
    const isTick = this.microTickParity;
    const now = this.ctx.currentTime;

    // Tiny filtered metallic hairspring impulse
    const burst = this.ctx.createBufferSource();
    burst.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = isTick ? 3950 : 3280;
    bp.Q.value = 5.0;

    const burstGain = this.ctx.createGain();
    burstGain.gain.setValueAtTime(0.0001, now);
    burstGain.gain.linearRampToValueAtTime(gainLevel, now + 0.0004);
    burstGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.0055);

    burst.connect(bp);
    bp.connect(burstGain);
    burstGain.connect(this.ctx.destination);
    burst.start(now, Math.random() * 0.8, 0.009);

    // Subtle alternating tick/tock pallet stone resonance
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isTick ? 2480 : 2120, now);

    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(0.0001, now);
    oscGain.gain.linearRampToValueAtTime(gainLevel * 0.45, now + 0.0004);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.011);

    osc.connect(oscGain);
    oscGain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.014);
  }

  public playSettleChime(): void {
    this.triggerHaptic([12, 45, 22], true);
    if (!this.soundEnabled || !this.ctx || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    // Warm two-note horological minute-repeater chime (D5 + A5, 900ms decay)
    const notes = [
      { freq: 587.33, delay: 0.0, peak: 0.11 },
      { freq: 880.0, delay: 0.085, peak: 0.085 },
    ];

    for (const n of notes) {
      const start = now + n.delay;
      const oscFund = this.ctx.createOscillator();
      oscFund.type = 'sine';
      oscFund.frequency.setValueAtTime(n.freq, start);

      const oscHarm = this.ctx.createOscillator();
      oscHarm.type = 'triangle';
      oscHarm.frequency.setValueAtTime(n.freq * 2, start);

      const gFund = this.ctx.createGain();
      gFund.gain.setValueAtTime(0.0001, start);
      gFund.gain.linearRampToValueAtTime(n.peak, start + 0.008);
      gFund.gain.exponentialRampToValueAtTime(0.0001, start + 0.9);

      const gHarm = this.ctx.createGain();
      gHarm.gain.setValueAtTime(0.0001, start);
      gHarm.gain.linearRampToValueAtTime(n.peak * 0.22, start + 0.006);
      gHarm.gain.exponentialRampToValueAtTime(0.0001, start + 0.36);

      oscFund.connect(gFund);
      gFund.connect(this.ctx.destination);
      oscHarm.connect(gHarm);
      gHarm.connect(this.ctx.destination);

      oscFund.start(start);
      oscFund.stop(start + 0.94);
      oscHarm.start(start);
      oscHarm.stop(start + 0.42);
    }
  }

  private triggerHaptic(pattern: number | number[], force: boolean): void {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    const now = performance.now();
    // Throttle pin clicks to >= 28ms so high-RPM strikes never blur into a buzz
    if (!force && now - this.lastVibrateMs < 28) return;
    this.lastVibrateMs = now;
    try {
      navigator.vibrate(pattern);
    } catch {
      /* ignore unsupported browsers */
    }
  }

  public dispose(): void {
    if (this.whirSource) {
      try {
        this.whirSource.stop();
      } catch {
        /* ignore */
      }
      this.whirSource = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {
        /* ignore */
      });
      this.ctx = null;
    }
  }
}
