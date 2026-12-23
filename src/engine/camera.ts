import * as THREE from 'three';
import { type CameraMode, WHEEL_DIMENSIONS } from '../types.ts';

const ELEVATION_3D = THREE.MathUtils.degToRad(34);
const ELEVATION_TOP = THREE.MathUtils.degToRad(84);
const FOV_DEG = 34;
const HUD_TOP_PX = 56;
const HUD_BOTTOM_PX = 116;
const MAX_PARALLAX_UNITS = 0.28;

export class HorologicalCamera {
  public readonly camera: THREE.PerspectiveCamera;
  private mode: CameraMode = '3d';
  private viewportW = 390;
  private viewportH = 844;

  private currentElevation = ELEVATION_3D;
  private targetElevation = ELEVATION_3D;
  private currentDistance = 12;
  private targetDistance = 12;
  private currentTargetY = 0;
  private targetTargetY = 0;
  private currentTargetZ = -0.06;
  private targetTargetZ = -0.06;

  private parallaxTargetX = 0;
  private parallaxTargetY = 0;
  private parallaxX = 0;
  private parallaxY = 0;
  private gyroEnabled = false;
  private baseBeta: number | null = null;
  private baseGamma: number | null = null;

  private readonly handleOrientation = (ev: DeviceOrientationEvent): void => {
    if (ev.beta === null || ev.gamma === null) return;
    if (this.baseBeta === null || this.baseGamma === null) {
      this.baseBeta = ev.beta;
      this.baseGamma = ev.gamma;
    }
    // Slowly recenter reference so resting posture stays neutral
    this.baseBeta += (ev.beta - this.baseBeta) * 0.015;
    this.baseGamma += (ev.gamma - this.baseGamma) * 0.015;

    const dGamma = THREE.MathUtils.clamp((ev.gamma - this.baseGamma) / 25, -1, 1);
    const dBeta = THREE.MathUtils.clamp((ev.beta - this.baseBeta) / 25, -1, 1);

    this.parallaxTargetX = dGamma * MAX_PARALLAX_UNITS;
    this.parallaxTargetY = -dBeta * MAX_PARALLAX_UNITS * 0.7;
  };

  constructor(initialMode: CameraMode = '3d') {
    this.mode = initialMode;
    this.camera = new THREE.PerspectiveCamera(FOV_DEG, 390 / 844, 0.2, 80);
    this.currentElevation = initialMode === '3d' ? ELEVATION_3D : ELEVATION_TOP;
    this.targetElevation = this.currentElevation;
    this.resize(window.innerWidth || 390, window.innerHeight || 844, true);
  }

  public getMode(): CameraMode {
    return this.mode;
  }

  public setMode(mode: CameraMode, instant = false): void {
    this.mode = mode;
    this.targetElevation = mode === '3d' ? ELEVATION_3D : ELEVATION_TOP;
    this.recomputeFraming(instant);
  }

  public enableGyroParallax(): void {
    if (this.gyroEnabled || typeof window === 'undefined') return;
    if (!('DeviceOrientationEvent' in window)) return;

    const doe = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof doe.requestPermission === 'function') {
      // iOS requires explicit gesture — silently skip if rejected
      doe.requestPermission()
        .then((res) => {
          if (res === 'granted' && !this.gyroEnabled) {
            this.gyroEnabled = true;
            window.addEventListener('deviceorientation', this.handleOrientation, { passive: true });
          }
        })
        .catch(() => {
          /* ignore */
        });
      return;
    }

    this.gyroEnabled = true;
    window.addEventListener('deviceorientation', this.handleOrientation, { passive: true });
  }

  public resize(width: number, height: number, instant = false): void {
    this.viewportW = Math.max(1, width);
    this.viewportH = Math.max(1, height);
    this.camera.aspect = this.viewportW / this.viewportH;
    this.camera.updateProjectionMatrix();
    this.recomputeFraming(instant);
  }

  private recomputeFraming(instant: boolean): void {
    const R = WHEEL_DIMENSIONS.outerRadius;
    const vFov = THREE.MathUtils.degToRad(FOV_DEG);
    const tanHalfVFov = Math.tan(vFov / 2);
    const tanHalfHFov = tanHalfVFov * this.camera.aspect;

    // 13% minimum margin on BOTH axes => wheel occupies at most 74% of available span
    const safeFraction = 0.74;
    const openHeightPx = Math.max(this.viewportH * 0.45, this.viewportH - HUD_TOP_PX - HUD_BOTTOM_PX);
    const cavityRatio = openHeightPx / this.viewportH;

    // Account for perspective foreshortening of tilted bezel + 12 o'clock pawl clearance
    const elev = this.mode === '3d' ? ELEVATION_3D : ELEVATION_TOP;
    const verticalRadius = this.mode === '3d'
      ? R * Math.sin(elev) + 0.52
      : R + 0.16;

    const distH = (R / safeFraction) / tanHalfHFov;
    const distV = (verticalRadius / (safeFraction * cavityRatio)) / tanHalfVFov;
    const dist = Math.max(distH, distV);

    // Shift lookAt slightly down along screen Y so wheel sits optically centered
    // inside the open cavity between top HUD (56px) and bottom dock (116px)
    const ndcShiftPx = (HUD_BOTTOM_PX - HUD_TOP_PX) / 2; // positive shifts wheel UP
    const halfVisibleWorldH = dist * tanHalfVFov;
    const worldShiftUp = (ndcShiftPx / (this.viewportH / 2)) * halfVisibleWorldH;

    this.targetDistance = dist;
    // Slight negative Z bias keeps 12 o'clock escapement pawl prominent & unobstructed
    this.targetTargetZ = (this.mode === '3d' ? -0.10 : -0.02) + worldShiftUp * Math.sin(elev);
    this.targetTargetY = -worldShiftUp * Math.cos(elev);

    if (instant) {
      this.currentElevation = this.targetElevation;
      this.currentDistance = this.targetDistance;
      this.currentTargetY = this.targetTargetY;
      this.currentTargetZ = this.targetTargetZ;
      this.applyTransform();
    }
  }

  /**
   * Returns true while camera or parallax is still visibly moving.
   */
  public update(dt: number): boolean {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    // Critically damped exponential smoothing
    const kCam = 1 - Math.exp(-7.2 * safeDt);
    const kParallax = 1 - Math.exp(-5.0 * safeDt);

    const dElev = this.targetElevation - this.currentElevation;
    const dDist = this.targetDistance - this.currentDistance;
    const dTy = this.targetTargetY - this.currentTargetY;
    const dTz = this.targetTargetZ - this.currentTargetZ;
    const dPx = this.parallaxTargetX - this.parallaxX;
    const dPy = this.parallaxTargetY - this.parallaxY;

    this.currentElevation += dElev * kCam;
    this.currentDistance += dDist * kCam;
    this.currentTargetY += dTy * kCam;
    this.currentTargetZ += dTz * kCam;
    this.parallaxX += dPx * kParallax;
    this.parallaxY += dPy * kParallax;

    this.applyTransform();

    return (
      Math.abs(dElev) > 0.0004 ||
      Math.abs(dDist) > 0.003 ||
      Math.abs(dTy) > 0.001 ||
      Math.abs(dTz) > 0.001 ||
      Math.abs(dPx) > 0.0015 ||
      Math.abs(dPy) > 0.0015
    );
  }

  private applyTransform(): void {
    const cosE = Math.cos(this.currentElevation);
    const sinE = Math.sin(this.currentElevation);

    const camX = this.parallaxX;
    const camY = this.currentTargetY + this.currentDistance * sinE + this.parallaxY * cosE;
    const camZ = this.currentTargetZ + this.currentDistance * cosE - this.parallaxY * sinE;

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(0, this.currentTargetY, this.currentTargetZ);
  }

  public projectToScreen(worldPoint: THREE.Vector3): { x: number; y: number } {
    const v = worldPoint.clone().project(this.camera);
    return {
      x: (v.x * 0.5 + 0.5) * this.viewportW,
      y: (-v.y * 0.5 + 0.5) * this.viewportH,
    };
  }

  public dispose(): void {
    if (this.gyroEnabled && typeof window !== 'undefined') {
      window.removeEventListener('deviceorientation', this.handleOrientation);
      this.gyroEnabled = false;
    }
  }
}
