import * as THREE from 'three';
import { type HorologicalCamera } from '../engine/camera.ts';
import { WHEEL_DIMENSIONS } from '../types.ts';

interface PointerSample {
  angle: number;
  time: number;
}

interface PointerPoint {
  x: number;
  y: number;
}

export interface InteractionHandlers {
  onFlick: (omegaRadPerSec: number) => void;
  onScrub: (deltaAngleRad: number) => void;
  onCrownTap: () => void;
  onSpaceSpin: () => void;
  onUserGesture: () => void;
  onZoomChange?: () => void;
  isSpinning: () => boolean;
}

export class WheelInteraction {
  private readonly canvas: HTMLCanvasElement;
  private readonly cameraRig: HorologicalCamera;
  private readonly crownTargets: THREE.Object3D[];
  private readonly handlers: InteractionHandlers;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly hubWorld = new THREE.Vector3(0, 0.06, 0);

  private readonly activePointers = new Map<number, PointerPoint>();
  private primaryPointerId: number | null = null;
  private pointerDownPos: PointerPoint = { x: 0, y: 0 };
  private lastPointerPos: PointerPoint = { x: 0, y: 0 };
  private pointerDownTime = 0;
  private lastAngle = 0;
  private samples: PointerSample[] = [];
  private isCrownDown = false;
  private hasMovedSignificantly = false;
  private gestureMode: 'idle' | 'scrub' | 'pan' | 'pinch' = 'idle';

  private lastPinchDist: number | null = null;
  private lastPinchMid: PointerPoint | null = null;

  private lastTapTime = 0;
  private lastTapPos: PointerPoint = { x: 0, y: 0 };

  private readonly onPointerDown = (ev: PointerEvent): void => {
    this.handlers.onUserGesture();
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;

    this.activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    this.canvas.setPointerCapture(ev.pointerId);

    if (this.activePointers.size === 1) {
      this.primaryPointerId = ev.pointerId;
      this.pointerDownPos = { x: ev.clientX, y: ev.clientY };
      this.lastPointerPos = { x: ev.clientX, y: ev.clientY };
      this.pointerDownTime = performance.now();
      this.hasMovedSignificantly = false;
      this.samples = [];

      // Check raycast hit against center crown (works at both 1x and macro zoom)
      this.isCrownDown = this.hitTestCrown(ev.clientX, ev.clientY);

      if (this.cameraRig.isMacroActive()) {
        this.gestureMode = 'pan';
      } else {
        this.gestureMode = 'scrub';
        const a = this.getPointerAngleAroundHub(ev.clientX, ev.clientY);
        this.lastAngle = a;
        this.samples.push({ angle: a, time: this.pointerDownTime });
      }
      this.lastPinchDist = null;
      this.lastPinchMid = null;
    } else if (this.activePointers.size === 2) {
      // Transition cleanly to 2-finger pinch + midpoint pan
      this.gestureMode = 'pinch';
      this.isCrownDown = false;
      this.hasMovedSignificantly = true;
      this.samples = [];
      const [p1, p2] = Array.from(this.activePointers.values());
      this.lastPinchDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      this.lastPinchMid = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
    }
  };

  private readonly onPointerMove = (ev: PointerEvent): void => {
    const existing = this.activePointers.get(ev.pointerId);
    if (!existing) return;
    existing.x = ev.clientX;
    existing.y = ev.clientY;

    if (this.activePointers.size >= 2) {
      const [p1, p2] = Array.from(this.activePointers.values());
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const mid = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };

      if (this.lastPinchDist !== null && this.lastPinchDist > 4) {
        this.cameraRig.nudgeZoom(dist / this.lastPinchDist);
      }
      if (this.lastPinchMid !== null && this.cameraRig.getTargetZoomFactor() > 1.04) {
        this.cameraRig.panByScreenDelta(mid.x - this.lastPinchMid.x, mid.y - this.lastPinchMid.y);
      }

      this.lastPinchDist = dist;
      this.lastPinchMid = mid;
      this.handlers.onUserGesture();
      this.handlers.onZoomChange?.();
      return;
    }

    if (ev.pointerId !== this.primaryPointerId || this.gestureMode === 'pinch') return;

    const totalDx = ev.clientX - this.pointerDownPos.x;
    const totalDy = ev.clientY - this.pointerDownPos.y;
    const stepDx = ev.clientX - this.lastPointerPos.x;
    const stepDy = ev.clientY - this.lastPointerPos.y;
    this.lastPointerPos = { x: ev.clientX, y: ev.clientY };

    if (Math.hypot(totalDx, totalDy) > 8) {
      this.hasMovedSignificantly = true;
    }

    // In macro zoom (> 1.15x), 1-finger drag pans smoothly instead of scrubbing the wheel
    if (this.gestureMode === 'pan' || this.cameraRig.isMacroActive()) {
      this.gestureMode = 'pan';
      if (this.hasMovedSignificantly || !this.isCrownDown) {
        this.cameraRig.panByScreenDelta(stepDx, stepDy);
        this.handlers.onUserGesture();
      }
      return;
    }

    const now = performance.now();
    const angle = this.getPointerAngleAroundHub(ev.clientX, ev.clientY);

    // Unwrap shortest angular difference
    let delta = angle - this.lastAngle;
    if (delta > Math.PI) delta -= Math.PI * 2;
    if (delta < -Math.PI) delta += Math.PI * 2;
    this.lastAngle = angle;

    // Screen-space angle increases CW (Y down), wheel rotY increases CCW (+Y up)
    const wheelDelta = -delta;

    // Allow tactile scrubbing when wheel isn't already spinning fast
    if (!this.isCrownDown && !this.handlers.isSpinning() && this.isInsideWheelZone(ev.clientX, ev.clientY)) {
      this.handlers.onScrub(wheelDelta);
    }

    this.samples.push({ angle, time: now });
    const cutoff = now - 130;
    while (this.samples.length > 2 && this.samples[0].time < cutoff) {
      this.samples.shift();
    }
  };

  private readonly onPointerUp = (ev: PointerEvent): void => {
    if (!this.activePointers.has(ev.pointerId)) return;
    if (this.canvas.hasPointerCapture(ev.pointerId)) {
      this.canvas.releasePointerCapture(ev.pointerId);
    }
    this.activePointers.delete(ev.pointerId);

    // If lifting one finger during a pinch, stay in pinch lock until all fingers lift
    if (this.gestureMode === 'pinch') {
      if (this.activePointers.size === 0) {
        this.gestureMode = 'idle';
        this.primaryPointerId = null;
        this.lastPinchDist = null;
        this.lastPinchMid = null;
      } else {
        const remaining = Array.from(this.activePointers.entries())[0];
        this.primaryPointerId = remaining[0];
        this.lastPointerPos = { x: remaining[1].x, y: remaining[1].y };
      }
      return;
    }

    if (ev.pointerId !== this.primaryPointerId) return;
    this.primaryPointerId = null;

    const now = performance.now();
    const elapsed = now - this.pointerDownTime;
    const wasTap = !this.hasMovedSignificantly && elapsed < 360;

    // Crisp tap on center crown triggers spring depression & spin (even in macro zoom)
    if (this.isCrownDown && wasTap) {
      this.isCrownDown = false;
      this.gestureMode = 'idle';
      this.lastTapTime = 0;
      this.handlers.onCrownTap();
      return;
    }
    this.isCrownDown = false;

    // Double-tap anywhere outside the crown resets view smoothly to 1.0x
    if (wasTap) {
      const distFromLastTap = Math.hypot(
        ev.clientX - this.lastTapPos.x,
        ev.clientY - this.lastTapPos.y
      );
      if (now - this.lastTapTime < 300 && distFromLastTap < 36) {
        this.lastTapTime = 0;
        this.gestureMode = 'idle';
        this.samples = [];
        this.cameraRig.focusMacro('reset');
        this.handlers.onZoomChange?.();
        return;
      }
      this.lastTapTime = now;
      this.lastTapPos = { x: ev.clientX, y: ev.clientY };
    }

    // Compute tangential angular velocity only when flicking in 1x mode
    if (this.gestureMode === 'scrub' && !this.cameraRig.isMacroActive() && this.samples.length >= 2) {
      const first = this.samples[0];
      const last = this.samples[this.samples.length - 1];
      const dtSec = (last.time - first.time) / 1000;
      if (dtSec > 0.012) {
        let totalDelta = 0;
        for (let i = 1; i < this.samples.length; i++) {
          let d = this.samples[i].angle - this.samples[i - 1].angle;
          if (d > Math.PI) d -= Math.PI * 2;
          if (d < -Math.PI) d += Math.PI * 2;
          totalDelta += d;
        }
        // Convert screen-CW angular speed to wheel rotY angular velocity
        const omega = -(totalDelta / dtSec) * 1.18;
        if (Math.abs(omega) >= 2.6) {
          this.handlers.onFlick(omega);
        }
      }
    }

    this.gestureMode = 'idle';
    this.samples = [];
  };

  private readonly onWheel = (ev: WheelEvent): void => {
    ev.preventDefault();
    this.handlers.onUserGesture();
    const scale = Math.exp(-ev.deltaY * 0.0018);
    this.cameraRig.nudgeZoom(scale);
    this.handlers.onZoomChange?.();
  };

  private readonly onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.code !== 'Space' || ev.repeat) return;
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'SELECT') return;
    ev.preventDefault();
    this.handlers.onUserGesture();
    this.handlers.onSpaceSpin();
  };

  constructor(
    canvas: HTMLCanvasElement,
    cameraRig: HorologicalCamera,
    crownTargets: THREE.Object3D[],
    handlers: InteractionHandlers
  ) {
    this.canvas = canvas;
    this.cameraRig = cameraRig;
    this.crownTargets = crownTargets;
    this.handlers = handlers;

    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
  }

  private getPointerAngleAroundHub(clientX: number, clientY: number): number {
    const rect = this.canvas.getBoundingClientRect();
    const hub = this.cameraRig.projectToScreen(this.hubWorld);
    const localX = clientX - rect.left - hub.x;
    const localY = clientY - rect.top - hub.y;
    return Math.atan2(localY, localX);
  }

  private isInsideWheelZone(clientX: number, clientY: number): boolean {
    const rect = this.canvas.getBoundingClientRect();
    const hub = this.cameraRig.projectToScreen(this.hubWorld);
    const edgeWorld = new THREE.Vector3(WHEEL_DIMENSIONS.outerRadius, 0.06, 0);
    const edge = this.cameraRig.projectToScreen(edgeWorld);
    const wheelPxRadius = Math.hypot(edge.x - hub.x, edge.y - hub.y) * 1.15;
    const dist = Math.hypot(clientX - rect.left - hub.x, clientY - rect.top - hub.y);
    return dist <= wheelPxRadius && dist >= 16;
  }

  private hitTestCrown(clientX: number, clientY: number): boolean {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.cameraRig.camera);
    const hits = this.raycaster.intersectObjects(this.crownTargets, false);
    return hits.length > 0;
  }

  public dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
  }
}
