import { type PinDefinition, type SpinMode } from '../types.ts';

const TWO_PI = Math.PI * 2;
const FIXED_DT = 1 / 120;
const MAX_FRAME_DT = 0.05;
const PAWL_MAX_ANGLE = (24 * Math.PI) / 180; // +/- 24 degrees max deflection
const KEEP_OUT_RAD = (3.0 * Math.PI) / 180; // +/- 3.0 degrees keep-out escape zone
const KEEP_OUT_ESCAPE_OMEGA = 0.95; // rad/s one-shot escape push

export function normalizeAngle(rad: number): number {
  const m = rad % TWO_PI;
  return m < 0 ? m + TWO_PI : m;
}

function signedAngleDelta(target: number, current: number): number {
  let d = normalizeAngle(target) - normalizeAngle(current);
  if (d > Math.PI) d -= TWO_PI;
  if (d < -Math.PI) d += TWO_PI;
  return d;
}

function cryptoUniform(min: number, max: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  const t = buf[0] / 4294967296;
  return min + t * (max - min);
}

function cryptoSign(): 1 | -1 {
  const buf = new Uint8Array(1);
  crypto.getRandomValues(buf);
  return (buf[0] & 1) === 0 ? 1 : -1;
}

export interface PhysicsCallbacks {
  onPinStrike: (intensity: number, isBoundaryPin: boolean, omegaAbs: number) => void;
  onSpinComplete: (sectorIndex: number, finalAngle: number) => void;
}

interface ModeProfile {
  omegaMin: number;
  omegaMax: number;
  cViscous: number;
  cDry: number;
  cPinRub: number;
  brakeFactor: number;
  watchdogSec: number;
}

const MODE_PROFILES: Record<SpinMode, ModeProfile> = {
  dramatic: {
    omegaMin: 18,
    omegaMax: 26,
    cViscous: 0.34,
    cDry: 0.72,
    cPinRub: 3.4,
    brakeFactor: 2.8,
    watchdogSec: 1.2,
  },
  quick: {
    omegaMin: 24,
    omegaMax: 30,
    cViscous: 0.78,
    cDry: 1.65,
    cPinRub: 4.8,
    brakeFactor: 3.4,
    watchdogSec: 0.55,
  },
};

export class WheelPhysics {
  public angle = 0;
  public omega = 0;
  public pawlAngle = 0;
  public pawlVel = 0;
  public spinning = false;

  private pins: readonly PinDefinition[] = [];
  private slotCount = 3;
  private mode: SpinMode = 'dramatic';
  private braking = false;
  private isScrubEscape = false;
  private accumulator = 0;
  private settleTimer = 0;
  private lowSpeedTimer = 0;
  private lowSpeedReversals = 0;
  private lastOmegaSign = 0;
  private pinReboundScale = 1.0;
  private keepOutEscapeUsed = false;
  private callbacks: PhysicsCallbacks;

  constructor(callbacks: PhysicsCallbacks) {
    this.callbacks = callbacks;
    // Start resting cleanly at the center of sector 0 (12 o'clock)
    this.angle = Math.PI / 3;
  }

  public configure(pins: readonly PinDefinition[], slotCount: number): void {
    this.pins = pins;
    this.slotCount = Math.max(2, slotCount);
    this.angle = normalizeAngle(this.angle);
  }

  public setMode(mode: SpinMode): void {
    this.mode = mode;
  }

  public getMode(): SpinMode {
    return this.mode;
  }

  /**
   * Exact deterministic sector resolution matching geometry.ts convention:
   * local angle under 12 o'clock (-Z) pawl is normalizeAngle(this.angle).
   */
  public getCurrentSectorIndex(): number {
    const underPawl = normalizeAngle(this.angle);
    const step = TWO_PI / this.slotCount;
    return Math.floor(underPawl / step) % this.slotCount;
  }

  private resetSpinTracking(initialOmega: number): void {
    this.braking = false;
    this.isScrubEscape = false;
    this.settleTimer = 0;
    this.lowSpeedTimer = 0;
    this.lowSpeedReversals = 0;
    this.lastOmegaSign = initialOmega === 0 ? 0 : Math.sign(initialOmega);
    this.pinReboundScale = 1.0;
    this.keepOutEscapeUsed = false;
  }

  public spinWithRandomImpulse(modeOverride?: SpinMode): void {
    const activeMode = modeOverride ?? this.mode;
    this.mode = activeMode;
    const profile = MODE_PROFILES[activeMode];
    // Cryptographically uniform initial speed + micro variation
    const speed = cryptoUniform(profile.omegaMin, profile.omegaMax);
    const dir = cryptoSign();
    this.omega = dir * speed;
    this.spinning = true;
    this.resetSpinTracking(this.omega);
  }

  public spinWithFlick(omegaRadPerSec: number): void {
    const clamped = Math.max(-32, Math.min(32, omegaRadPerSec));
    if (Math.abs(clamped) < 2.2) return;
    this.omega = clamped;
    this.spinning = true;
    this.resetSpinTracking(this.omega);
  }

  public applyGentleBrake(): void {
    if (!this.spinning) return;
    this.braking = true;
  }

  public scrubToDelta(deltaAngleRad: number): void {
    const prevAngle = this.angle;
    this.angle = normalizeAngle(this.angle + deltaAngleRad);
    this.omega = 0;
    this.spinning = false;
    this.resetSpinTracking(0);

    // Contact-driven geometric pry during slow manual hand scrub
    const pry = this.computePawlPryTarget(0, true);
    if (pry !== null) {
      this.pawlAngle = pry;
      this.pawlVel = 0;
    }

    this.detectPinStrikes(prevAngle, this.angle, Math.abs(deltaAngleRad) * 60);
  }

  /**
   * Called when a manual scrub ends without a flick. If a divider or boundary pin
   * sits within +/-3.0 deg of the ruby pallet, rolls gently off the apex into the
   * nearest sector without triggering a fake spin record.
   */
  public releaseScrub(): boolean {
    if (this.spinning) return false;
    const apexDelta = this.findNearestApexDelta(this.angle);
    if (Math.abs(apexDelta) < KEEP_OUT_RAD) {
      const dir = Math.abs(apexDelta) > 1e-4 ? -Math.sign(apexDelta) : cryptoSign();
      this.resetSpinTracking(dir);
      this.isScrubEscape = true;
      this.keepOutEscapeUsed = true;
      this.pinReboundScale = 0;
      this.omega = dir * KEEP_OUT_ESCAPE_OMEGA;
      this.spinning = true;
      return true;
    }
    return false;
  }

  /**
   * Advances physics with fixed 1/120s timestep accumulator.
   * Returns true if wheel or pawl spring is still moving.
   */
  public step(frameDt: number): boolean {
    const clampedDt = Math.min(Math.max(frameDt, 0), MAX_FRAME_DT);
    this.accumulator += clampedDt;

    while (this.accumulator >= FIXED_DT) {
      this.integrateFixed(FIXED_DT);
      this.accumulator -= FIXED_DT;
    }

    return (
      this.spinning ||
      Math.abs(this.omega) > 0.004 ||
      Math.abs(this.pawlAngle) > 0.001 ||
      Math.abs(this.pawlVel) > 0.01
    );
  }

  private findNearestApexDelta(angle: number): number {
    const sectorStep = TWO_PI / this.slotCount;
    const nearestDivider = Math.round(angle / sectorStep) * sectorStep;
    let bestDelta = signedAngleDelta(nearestDivider, angle);

    for (let i = 0; i < this.pins.length; i++) {
      const pin = this.pins[i];
      if (!pin.isBoundary) continue;
      const d = signedAngleDelta(pin.angle, angle);
      if (Math.abs(d) < Math.abs(bestDelta)) {
        bestDelta = d;
      }
    }
    return bestDelta;
  }

  private computePawlPryTarget(omega: number, allowSymmetric: boolean): number | null {
    let bestRatio = 0;
    let bestTarget: number | null = null;

    for (let i = 0; i < this.pins.length; i++) {
      const pin = this.pins[i];
      const halfWidth = pin.isBoundary ? 0.095 : 0.068;
      const d = signedAngleDelta(pin.angle, this.angle);
      if (Math.abs(d) >= halfWidth) continue;

      if (allowSymmetric) {
        if (Math.abs(d) < 1e-4) continue;
        const ratio = 1 - Math.abs(d) / halfWidth;
        if (ratio > bestRatio) {
          bestRatio = ratio;
          bestTarget = -Math.sign(d) * PAWL_MAX_ANGLE * Math.sin(ratio * Math.PI * 0.5);
        }
      } else if ((omega > 0 && d > 0) || (omega < 0 && d < 0)) {
        // Engage only on the approaching face of the ruby pallet; release cleanly at apex
        const ratio = 1 - Math.abs(d) / halfWidth;
        if (ratio > bestRatio) {
          bestRatio = ratio;
          const approachSign = omega > 0 ? 1 : -1;
          bestTarget = -approachSign * PAWL_MAX_ANGLE * Math.sin(ratio * Math.PI * 0.5);
        }
      }
    }

    return bestTarget;
  }

  private finishSettle(): void {
    const wasScrubEscape = this.isScrubEscape;
    this.omega = 0;
    this.spinning = false;
    this.braking = false;
    this.isScrubEscape = false;
    this.settleTimer = 0;
    this.lowSpeedTimer = 0;
    if (!wasScrubEscape) {
      this.callbacks.onSpinComplete(this.getCurrentSectorIndex(), this.angle);
    }
  }

  private integrateFixed(dt: number): void {
    const profile = MODE_PROFILES[this.mode];

    // Contact-driven pawl prying when a rim pin climbs the approach face,
    // releasing into damped spring snap the instant the pin clears apex.
    const pryTarget = this.spinning ? this.computePawlPryTarget(this.omega, false) : null;
    if (pryTarget !== null) {
      const kContact = 1 - Math.exp(-42 * dt);
      this.pawlAngle += (pryTarget - this.pawlAngle) * kContact;
      this.pawlVel = 0;
    } else {
      const kPawl = 340;
      const dPawl = 22;
      const pawlAccel = -kPawl * this.pawlAngle - dPawl * this.pawlVel;
      this.pawlVel += pawlAccel * dt;
      this.pawlAngle += this.pawlVel * dt;
    }

    if (this.pawlAngle > PAWL_MAX_ANGLE) {
      this.pawlAngle = PAWL_MAX_ANGLE;
      if (this.pawlVel > 0) this.pawlVel *= -0.25;
    } else if (this.pawlAngle < -PAWL_MAX_ANGLE) {
      this.pawlAngle = -PAWL_MAX_ANGLE;
      if (this.pawlVel < 0) this.pawlVel *= -0.25;
    }

    if (!this.spinning) {
      return;
    }

    const prevAngle = this.angle;
    const brakeMul = this.braking ? profile.brakeFactor : 1.0;

    // 1. Viscous drag + pin-to-pawl spring torque + dissipative pin rub damping
    let torque = -profile.cViscous * brakeMul * this.omega;
    const rubScale = this.keepOutEscapeUsed
      ? (this.mode === 'dramatic' ? 0.65 : 0.25)
      : 1.0;

    for (let i = 0; i < this.pins.length; i++) {
      const pin = this.pins[i];
      const d = signedAngleDelta(pin.angle, this.angle);
      const halfWidth = pin.isBoundary ? 0.095 : 0.068;

      if (Math.abs(d) < halfWidth) {
        const cPinRub = (pin.isBoundary ? profile.cPinRub : profile.cPinRub * 0.72) * rubScale;
        torque -= cPinRub * this.omega;

        if (this.pinReboundScale > 0.001) {
          const kPin = pin.isBoundary ? 5.6 : 3.2;
          const pulse = -kPin * Math.sin((d / halfWidth) * Math.PI);
          const speedAtten = 0.42 + 0.58 * Math.exp(-Math.abs(this.omega) * 0.14);
          torque += pulse * speedAtten * this.pinReboundScale;
        }
      }
    }

    // Integrate viscous drag + pin torque first
    this.omega += torque * dt;

    // 2. Exact zero-crossing dry Coulomb friction clamp (never overshoots zero)
    const dryStep = profile.cDry * brakeMul * dt;
    if (Math.abs(this.omega) <= dryStep) {
      this.omega = 0;
    } else {
      this.omega -= Math.sign(this.omega) * dryStep;
    }

    // 3. Low-speed reversal limiter (allow up to 2 realistic near-miss rebounds,
    //    then smoothly attenuate pin rebound torque toward 0)
    if (this.omega !== 0) {
      const signNow = this.omega > 0 ? 1 : -1;
      if (
        this.lastOmegaSign !== 0 &&
        signNow !== this.lastOmegaSign &&
        Math.abs(this.omega) < 2.2
      ) {
        this.lowSpeedReversals += 1;
      }
      this.lastOmegaSign = signNow;
    }
    if (this.lowSpeedReversals > 2) {
      this.pinReboundScale = Math.max(0, this.pinReboundScale - 4.0 * dt);
    }

    this.angle = normalizeAngle(this.angle + this.omega * dt);

    // 4. Detect exact pin crossings under 12 o'clock pawl
    this.detectPinStrikes(prevAngle, this.angle, Math.abs(this.omega));

    // 5. One-shot +/-3.0 deg keep-out escape away from divider/boundary pin apex
    const apexDelta = this.findNearestApexDelta(this.angle);
    const inKeepOut = Math.abs(apexDelta) < KEEP_OUT_RAD;

    if (Math.abs(this.omega) < 0.08 && inKeepOut && !this.keepOutEscapeUsed) {
      const dir = Math.abs(apexDelta) > 1e-4 ? -Math.sign(apexDelta) : cryptoSign();
      this.omega = dir * KEEP_OUT_ESCAPE_OMEGA;
      this.keepOutEscapeUsed = true;
      this.pinReboundScale = 0;
      this.lastOmegaSign = dir;
      this.settleTimer = 0;
      this.lowSpeedTimer = 0;
      return;
    }

    // 6. Hard settle watchdog guarantees zero endless oscillation or silent hangs
    if (Math.abs(this.omega) < 0.85) {
      this.lowSpeedTimer += dt;
    } else {
      this.lowSpeedTimer = 0;
    }

    if (this.lowSpeedTimer > profile.watchdogSec && !inKeepOut) {
      this.pinReboundScale = 0;
      this.omega *= Math.exp(-10.0 * dt);
      if (Math.abs(this.omega) < 0.025) {
        this.finishSettle();
      }
      return;
    }

    // 7. Standard settle check
    if (Math.abs(this.omega) < 0.035 && (!inKeepOut || this.keepOutEscapeUsed)) {
      this.settleTimer += dt;
      if (this.settleTimer >= 0.24) {
        this.finishSettle();
      }
    } else {
      this.settleTimer = 0;
    }
  }

  private detectPinStrikes(prevAngle: number, nextAngle: number, speedAbs: number): void {
    const moveDelta = signedAngleDelta(nextAngle, prevAngle);
    if (Math.abs(moveDelta) < 1e-6) return;

    const dir = moveDelta >= 0 ? 1 : -1;

    for (let i = 0; i < this.pins.length; i++) {
      const pin = this.pins[i];
      const dPrev = signedAngleDelta(pin.angle, prevAngle);
      const dNext = signedAngleDelta(pin.angle, nextAngle);

      // Ignore wrap-around jump across PI/-PI boundary
      if (Math.abs(dPrev) > Math.PI * 0.5 || Math.abs(dNext) > Math.PI * 0.5) continue;

      const crossed =
        (dir > 0 && dPrev > 0 && dNext <= 0) ||
        (dir < 0 && dPrev < 0 && dNext >= 0);

      if (crossed) {
        const intensity = Math.min(1, Math.max(0.18, speedAbs / 24));
        const flickSign = dir > 0 ? 1 : -1;
        // Release from contact pry into crisp damped spring snap past the apex
        const kick = (pin.isBoundary ? 10.2 : 7.4) * (0.45 + 0.55 * intensity);
        this.pawlVel = -flickSign * kick;
        this.callbacks.onPinStrike(intensity, pin.isBoundary, speedAbs);
      }
    }
  }
}
