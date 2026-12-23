export type PerfTier = 'high' | 'medium' | 'low';

export interface PerfSnapshot {
  tier: PerfTier;
  targetDpr: number;
  bloomEnabled: boolean;
  avgFps: number;
}

export class AutoPerfScaler {
  private tier: PerfTier = 'high';
  private readonly deltas: number[] = [];
  private readonly maxSamples = 60;
  private belowMediumMs = 0;
  private belowLowMs = 0;
  private onTierChange: (snapshot: PerfSnapshot) => void;
  private readonly maxNativeDpr: number;

  constructor(onTierChange: (snapshot: PerfSnapshot) => void) {
    this.onTierChange = onTierChange;
    this.maxNativeDpr = Math.min(window.devicePixelRatio || 1, 2);
  }

  public getSnapshot(): PerfSnapshot {
    return {
      tier: this.tier,
      targetDpr: this.computeDpr(this.tier),
      bloomEnabled: this.tier !== 'low',
      avgFps: this.getAvgFps(),
    };
  }

  public getTargetDpr(): number {
    return this.computeDpr(this.tier);
  }

  public isBloomEnabled(): boolean {
    return this.tier !== 'low';
  }

  public recordFrame(dtSeconds: number): void {
    // Ignore huge spikes (tab switch / idle resume)
    if (dtSeconds <= 0.001 || dtSeconds > 0.25) return;

    this.deltas.push(dtSeconds);
    if (this.deltas.length > this.maxSamples) {
      this.deltas.shift();
    }

    if (this.deltas.length < 30) return;

    const avgFps = this.getAvgFps();
    const dtMs = dtSeconds * 1000;

    if (this.tier === 'high') {
      if (avgFps < 46) {
        this.belowMediumMs += dtMs;
        if (this.belowMediumMs >= 1500) {
          this.setTier('medium');
        }
      } else {
        this.belowMediumMs = Math.max(0, this.belowMediumMs - dtMs * 0.5);
      }
    } else if (this.tier === 'medium') {
      if (avgFps < 38) {
        this.belowLowMs += dtMs;
        if (this.belowLowMs >= 1500) {
          this.setTier('low');
        }
      } else {
        this.belowLowMs = Math.max(0, this.belowLowMs - dtMs * 0.5);
      }
    }
  }

  private setTier(next: PerfTier): void {
    if (next === this.tier) return;
    this.tier = next;
    this.belowMediumMs = 0;
    this.belowLowMs = 0;
    this.deltas.length = 0;
    this.onTierChange(this.getSnapshot());
  }

  private computeDpr(tier: PerfTier): number {
    if (tier === 'high') return this.maxNativeDpr;
    if (tier === 'medium') return Math.min(this.maxNativeDpr, 1.5);
    return Math.min(this.maxNativeDpr, 1.25);
  }

  private getAvgFps(): number {
    if (this.deltas.length === 0) return 60;
    let sum = 0;
    for (let i = 0; i < this.deltas.length; i++) {
      sum += this.deltas[i];
    }
    const avg = sum / this.deltas.length;
    return avg > 0 ? 1 / avg : 60;
  }
}
