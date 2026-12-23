import { type PinDefinition, type SpinMode } from '../types.ts';

const TWO_PI = Math.PI * 2;
const FIXED_DT = 1 / 120;
const MAX_FRAME_DT = 0.05;
const PAWL_MAX_ANGLE = (24 * Math.PI) / 180; // +/- 24 degrees max deflection
const DEADLOCK_EPS_RAD = (0.4 * Math.PI) / 180; // +/- 0.4 degrees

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
  brakeFactor: number;
}

const MODE_PROFILES: Record<SpinMode, ModeProfile> = {
  dramatic: {
    omegaMin: 18,
    omegaMax: 26,
    cViscous: 0.34,
    cDry: 0.72,
    brakeFactor: 2.8,
  },
  quick: {
    omegaMin: 24,
    omegaMax: 30,
    cViscous: 0.78,
    cDry: 1.65,
    brakeFactor: 3.4,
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
  private accumulator = 0;
  private settleTimer = 0;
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

  public spinWithRandomImpulse(modeOverride?: SpinMode): void {
    const activeMode = modeOverride ?? this.mode;
    this.mode = activeMode;
    const profile = MODE_PROFILES[activeMode];
    // Cryptographically uniform initial speed + micro variation
    const speed = cryptoUniform(profile.omegaMin, profile.omegaMax);
    const dir = cryptoSign();
    this.omega = dir * speed;
    this.spinning = true;
    this.braking = false;
    this.settleTimer = 0;
  }

  public spinWithFlick(omegaRadPerSec: number): void {
    const clamped = Math.max(-32, Math.min(32, omegaRadPerSec));
    if (Math.abs(clamped) < 2.2) return;
    this.omega = clamped;
    this.spinning = true;
    this.braking = false;
    this.settleTimer = 0;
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
    this.braking = false;
    this.detectPinStrikes(prevAngle, this.angle, Math.abs(deltaAngleRad) * 60);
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

  private integrateFixed(dt: number): void {
    const profile = MODE_PROFILES[this.mode];

    // Spring-return damped pawl (always active so tip settles cleanly)
    const kPawl = 340;
    const dPawl = 22;
    const pawlAccel = -kPawl * this.pawlAngle - dPawl * this.pawlVel;
    this.pawlVel += pawlAccel * dt;
    this.pawlAngle += this.pawlVel * dt;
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

    // 1. Viscous + dry Coulomb bearing friction
    const brakeMul = this.braking ? profile.brakeFactor : 1.0;
    let torque = -profile.cViscous * brakeMul * this.omega;
    if (Math.abs(this.omega) > 0.002) {
      torque -= profile.cDry * brakeMul * Math.sign(this.omega);
    }

    // 2. Pin-to-pawl spring potential torque (creates genuine near-miss hesitation & fallback)
    let nearestPinDelta = Infinity;
    let nearestIsBoundary = false;

    for (let i = 0; i < this.pins.length; i++) {
      const pin = this.pins[i];
      const d = signedAngleDelta(pin.angle, this.angle);
      const halfWidth = pin.isBoundary ? 0.095 : 0.068;

      if (Math.abs(d) < Math.abs(nearestPinDelta)) {
        nearestPinDelta = d;
        nearestIsBoundary = pin.isBoundary;
      }

      if (Math.abs(d) < halfWidth) {
        const kPin = pin.isBoundary ? 5.6 : 3.2;
        // Negative when d > 0 (opposes climbing pin), positive when d < 0 (snaps over apex)
        const pulse = -kPin * Math.sin((d / halfWidth) * Math.PI);
        // Slightly attenuate harsh bouncing at high RPM while preserving crisp low-speed tension
        const speedAtten = 0.42 + 0.58 * Math.exp(-Math.abs(this.omega) * 0.14);
        torque += pulse * speedAtten;
      }
    }

    // Integrate angular velocity & position
    this.omega += torque * dt;
    // Prevent dry friction from flipping zero silently if already ultra-slow & outside pin pulse
    if (Math.abs(this.omega) < 0.02 && Math.abs(torque) < profile.cDry * 1.15) {
      this.omega = 0;
    }

    this.angle = normalizeAngle(this.angle + this.omega * dt);

    // 3. Detect exact pin crossings under 12 o'clock pawl
    this.detectPinStrikes(prevAngle, this.angle, Math.abs(this.omega));

    // 4. Anti-deadlock micro-nudge if miraculously balanced within +/-0.4° of a pin/divider apex
    const sectorStep = TWO_PI / this.slotCount;
    const modSector = this.angle % sectorStep;
    const nearDivider =
      modSector < DEADLOCK_EPS_RAD || sectorStep - modSector < DEADLOCK_EPS_RAD;
    const nearPinApex = Math.abs(nearestPinDelta) < DEADLOCK_EPS_RAD;

    if (Math.abs(this.omega) < 0.05 && (nearDivider || (nearPinApex && nearestIsBoundary))) {
      this.omega = cryptoSign() * 0.25;
      this.settleTimer = 0;
      return;
    }

    // 5. Settle check
    if (Math.abs(this.omega) < 0.035 && !nearDivider) {
      this.settleTimer += dt;
      if (this.settleTimer >= 0.28) {
        this.omega = 0;
        this.spinning = false;
        this.braking = false;
        this.settleTimer = 0;
        const winnerIndex = this.getCurrentSectorIndex();
        this.callbacks.onSpinComplete(winnerIndex, this.angle);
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
        // Primary boundary pins kick the pawl noticeably harder
        const kick = (pin.isBoundary ? 11.5 : 8.2) * (0.45 + 0.55 * intensity);
        this.pawlVel += flickSign * kick;
        this.callbacks.onPinStrike(intensity, pin.isBoundary, speedAbs);
      }
    }
  }
}
