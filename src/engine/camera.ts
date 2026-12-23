import * as THREE from 'three';
import { type CameraMode, WHEEL_DIMENSIONS } from '../types.ts';

export type MacroTarget = 'core' | 'pawl' | 'reset';

const ELEVATION_3D = THREE.MathUtils.degToRad(34);
const ELEVATION_MACRO_3D = THREE.MathUtils.degToRad(42);
const ELEVATION_TOP = THREE.MathUtils.degToRad(84);
const FOV_DEG = 34;
const HUD_TOP_PX = 56;
const HUD_BOTTOM_PX = 116;
const MAX_PARALLAX_UNITS = 0.28;

const MIN_ZOOM = 1.0;
const MAX_ZOOM = 3.6;
const MACRO_ACTIVE_THRESHOLD = 1.15;
const YAW_ACTIVE_THRESHOLD = 0.12;
const MIN_CAMERA_DISTANCE = 3.1;
const PAN_MAX_RADIUS = 2.45;

export class HorologicalCamera {
  public readonly camera: THREE.PerspectiveCamera;
  private mode: CameraMode = '3d';
  private viewportW = 390;
  private viewportH = 844;

  private baseDistance = 12;
  private baseTargetY = 0;
  private baseTargetZ = -0.06;

  private currentElevation = ELEVATION_3D;
  private targetElevation = ELEVATION_3D;
  private currentDistance = 12;
  private targetDistance = 12;
  private currentTargetY = 0;
  private targetTargetY = 0;
  private currentTargetZ = -0.06;
  private targetTargetZ = -0.06;

  private currentZoom = 1.0;
  private targetZoom = 1.0;
  private currentPanX = 0;
  private currentPanZ = 0;
  private targetPanX = 0;
  private targetPanZ = 0;
  private currentOrbitYaw = 0;
  private targetOrbitYaw = 0;
  private activeMacroPreset: Exclude<MacroTarget, 'reset'> | null = null;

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
    this.recomputeFraming(instant);
  }

  public getZoomFactor(): number {
    return this.currentZoom;
  }

  public getTargetZoomFactor(): number {
    return this.targetZoom;
  }

  public getOrbitYaw(): number {
    return this.currentOrbitYaw;
  }

  public getActiveMacroPreset(): Exclude<MacroTarget, 'reset'> | null {
    return this.activeMacroPreset;
  }

  public isMacroActive(): boolean {
    return this.currentZoom > MACRO_ACTIVE_THRESHOLD || this.targetZoom > MACRO_ACTIVE_THRESHOLD;
  }

  public isInspectionActive(): boolean {
    return this.currentZoom > MACRO_ACTIVE_THRESHOLD || Math.abs(this.currentOrbitYaw) > YAW_ACTIVE_THRESHOLD;
  }

  public getTargetWorldPosition(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(
      this.currentPanX,
      this.currentTargetY,
      this.currentTargetZ + this.currentPanZ
    );
  }

  public setZoom(z: number, instant = false): void {
    const clamped = THREE.MathUtils.clamp(z, MIN_ZOOM, MAX_ZOOM);
    this.targetZoom = clamped;
    if (clamped <= 1.04) {
      this.targetPanX = 0;
      this.targetPanZ = 0;
      this.activeMacroPreset = null;
    } else if (this.activeMacroPreset && Math.abs(clamped - this.currentZoom) > 0.04) {
      this.activeMacroPreset = null;
    }
    this.applyZoomDerivedTargets(instant);
  }

  public nudgeZoom(scaleFactor: number): void {
    if (!Number.isFinite(scaleFactor) || scaleFactor <= 0) return;
    this.setZoom(this.targetZoom * scaleFactor);
  }

  public nudgeOrbitYaw(deltaRad: number): void {
    if (!Number.isFinite(deltaRad) || deltaRad === 0) return;
    this.targetOrbitYaw += deltaRad;
    if (Math.abs(this.targetOrbitYaw) > 0.08 && this.activeMacroPreset === 'pawl') {
      this.activeMacroPreset = null;
    }
  }

  public panByScreenDelta(dx: number, dy: number): void {
    if (this.targetZoom <= 1.04) return;
    const vFov = THREE.MathUtils.degToRad(FOV_DEG);
    const worldPerPx = (2 * this.currentDistance * Math.tan(vFov * 0.5)) / this.viewportH;
    const elevScale = Math.max(Math.sin(this.currentElevation), 0.36);

    const worldDx = dx * worldPerPx;
    const worldDy = (dy * worldPerPx) / elevScale;
    const cosY = Math.cos(this.currentOrbitYaw);
    const sinY = Math.sin(this.currentOrbitYaw);

    // Rotate screen pan vectors into world XZ matching the current orbit yaw
    let nextX = this.targetPanX - worldDx * cosY - worldDy * sinY;
    let nextZ = this.targetPanZ + worldDx * sinY - worldDy * cosY;

    const r = Math.hypot(nextX, nextZ);
    if (r > PAN_MAX_RADIUS) {
      const s = PAN_MAX_RADIUS / r;
      nextX *= s;
      nextZ *= s;
    }

    this.targetPanX = nextX;
    this.targetPanZ = nextZ;
    this.activeMacroPreset = null;
  }

  public focusMacro(target: MacroTarget, instant = false): void {
    if (target === 'reset') {
      this.targetZoom = 1.0;
      this.targetPanX = 0;
      this.targetPanZ = 0;
      this.targetOrbitYaw = 0;
      this.activeMacroPreset = null;
    } else if (target === 'core') {
      this.targetZoom = 2.9;
      this.targetPanX = 0;
      this.targetPanZ = 0;
      this.activeMacroPreset = 'core';
    } else {
      // Frame the sculpted 12 o'clock ruby-pallet escapement head-on
      this.targetZoom = 2.95;
      this.targetPanX = 0;
      this.targetPanZ = -2.05;
      this.targetOrbitYaw = 0;
      this.activeMacroPreset = 'pawl';
    }
    this.applyZoomDerivedTargets(instant);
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

    this.baseDistance = dist;
    // Slight negative Z bias keeps 12 o'clock escapement pawl prominent & unobstructed
    this.baseTargetZ = (this.mode === '3d' ? -0.10 : -0.02) + worldShiftUp * Math.sin(elev);
    this.baseTargetY = -worldShiftUp * Math.cos(elev);

    this.applyZoomDerivedTargets(instant);
  }

  private applyZoomDerivedTargets(instant: boolean): void {
    const zoomT = THREE.MathUtils.clamp((this.targetZoom - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM), 0, 1);
    const centerBlend = THREE.MathUtils.clamp((this.targetZoom - 1.0) / 0.85, 0, 1);

    this.targetDistance = Math.max(MIN_CAMERA_DISTANCE, this.baseDistance / this.targetZoom);
    this.targetElevation =
      this.mode === '3d'
        ? THREE.MathUtils.lerp(ELEVATION_3D, ELEVATION_MACRO_3D, zoomT)
        : ELEVATION_TOP;

    // Fade out the HUD cavity offset in macro view so core/pawl presets center optically
    this.targetTargetY = THREE.MathUtils.lerp(this.baseTargetY, 0.04, centerBlend);
    this.targetTargetZ = THREE.MathUtils.lerp(this.baseTargetZ, 0.0, centerBlend);

    if (instant) {
      this.currentZoom = this.targetZoom;
      this.currentPanX = this.targetPanX;
      this.currentPanZ = this.targetPanZ;
      this.currentOrbitYaw = this.targetOrbitYaw;
      this.currentElevation = this.targetElevation;
      this.currentDistance = this.targetDistance;
      this.currentTargetY = this.targetTargetY;
      this.currentTargetZ = this.targetTargetZ;
      this.applyTransform();
    }
  }

  /**
   * Returns true while camera, zoom, pan, orbit yaw, or parallax is still visibly moving.
   */
  public update(dt: number): boolean {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    // Critically damped exponential smoothing
    const kCam = 1 - Math.exp(-7.2 * safeDt);
    const kZoom = 1 - Math.exp(-10.5 * safeDt);
    const kPan = 1 - Math.exp(-11.5 * safeDt);
    const kYaw = 1 - Math.exp(-11.0 * safeDt);
    const kParallax = 1 - Math.exp(-5.0 * safeDt);

    const dZoom = this.targetZoom - this.currentZoom;
    const dPanX = this.targetPanX - this.currentPanX;
    const dPanZ = this.targetPanZ - this.currentPanZ;
    const dYaw = this.targetOrbitYaw - this.currentOrbitYaw;
    const dElev = this.targetElevation - this.currentElevation;
    const dDist = this.targetDistance - this.currentDistance;
    const dTy = this.targetTargetY - this.currentTargetY;
    const dTz = this.targetTargetZ - this.currentTargetZ;
    const dPx = this.parallaxTargetX - this.parallaxX;
    const dPy = this.parallaxTargetY - this.parallaxY;

    this.currentZoom += dZoom * kZoom;
    this.currentPanX += dPanX * kPan;
    this.currentPanZ += dPanZ * kPan;
    this.currentOrbitYaw += dYaw * kYaw;
    this.currentElevation += dElev * kCam;
    this.currentDistance += dDist * kCam;
    this.currentTargetY += dTy * kCam;
    this.currentTargetZ += dTz * kCam;
    this.parallaxX += dPx * kParallax;
    this.parallaxY += dPy * kParallax;

    this.applyTransform();

    return (
      Math.abs(dZoom) > 0.001 ||
      Math.abs(dPanX) > 0.001 ||
      Math.abs(dPanZ) > 0.001 ||
      Math.abs(dYaw) > 0.0008 ||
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
    const cosY = Math.cos(this.currentOrbitYaw);
    const sinY = Math.sin(this.currentOrbitYaw);
    const horiz = this.currentDistance * cosE;

    // Proportionally damp gyro parallax as zoom increases so macro framing stays rock-steady
    const parallaxScale = 1 / (this.currentZoom * this.currentZoom);
    const px = this.parallaxX * parallaxScale;
    const py = this.parallaxY * parallaxScale;

    const targetX = this.currentPanX;
    const targetY = this.currentTargetY;
    const targetZ = this.currentTargetZ + this.currentPanZ;

    // Cylindrical/spherical coordinates rotated by continuous orbitYaw around world Y
    const camX = targetX + horiz * sinY + px * cosY - py * sinE * sinY;
    const camY = targetY + this.currentDistance * sinE + py * cosE;
    const camZ = targetZ + horiz * cosY - px * sinY - py * sinE * cosY;

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(targetX, targetY, targetZ);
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
