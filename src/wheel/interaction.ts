import * as THREE from 'three';
import { type HorologicalCamera } from '../engine/camera.ts';
import { WHEEL_DIMENSIONS } from '../types.ts';

interface PointerSample {
  x: number;
  y: number;
  time: number;
}

interface PointerPoint {
  x: number;
  y: number;
}

export interface InteractionHandlers {
  onFlick: (omegaRadPerSec: number) => void;
  onScrub: (deltaAngleRad: number) => void;
  onScrubEnd?: () => void;
  onCrownTap: () => void;
  onSpaceSpin: () => void;
  onUserGesture: () => void;
  onZoomChange?: () => void;
  isSpinning: () => boolean;
}

function unwrapAngleDelta(nextAngle: number, prevAngle: number): number {
  let d = nextAngle - prevAngle;
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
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
  private pinchPointerIds: [number, number] | null = null;
  private pointerDownPos: PointerPoint = { x: 0, y: 0 };
  private lastPointerPos: PointerPoint = { x: 0, y: 0 };
  private pointerDownTime = 0;
  private lastAngle = 0;
  private samples: PointerSample[] = [];
  private isCrownDown = false;
  private hasMovedSignificantly = false;
  private gestureMode: 'idle' | 'scrub' | 'pan' | 'pinch' | 'orbit' = 'idle';

  private lastPinchDist: number | null = null;
  private lastPinchMid: PointerPoint | null = null;
  private lastPinchAngle: number | null = null;

  private lastTapTime = 0;
  private lastTapPos: PointerPoint = { x: 0, y: 0 };

  private readonly onContextMenu = (ev: MouseEvent): void => {
    ev.preventDefault();
  };

  private readonly onPointerDown = (ev: PointerEvent): void => {
    this.handlers.onUserGesture();
    if (ev.pointerType === 'mouse' && ev.button !== 0 && ev.button !== 2) return;

    this.activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    this.canvas.setPointerCapture(ev.pointerId);

    if (this.activePointers.size === 1) {
      this.primaryPointerId = ev.pointerId;
      this.pinchPointerIds = null;
      this.pointerDownPos = { x: ev.clientX, y: ev.clientY };
      this.lastPointerPos = { x: ev.clientX, y: ev.clientY };
      this.pointerDownTime = performance.now();
      this.hasMovedSignificantly = false;
      this.samples = [];
      this.lastPinchDist = null;
      this.lastPinchMid = null;
      this.lastPinchAngle = null;

      // Desktop Shift+drag or right-drag orbits camera yaw smoothly
      if (ev.pointerType === 'mouse' && (ev.shiftKey || ev.button === 2)) {
        this.gestureMode = 'orbit';
        this.isCrownDown = false;
        return;
      }

      // Check raycast hit against center crown (works at both 1x and macro zoom/yaw)
      this.isCrownDown = this.hitTestCrown(ev.clientX, ev.clientY);

      if (this.cameraRig.isMacroActive()) {
        this.gestureMode = 'pan';
      } else {
        this.gestureMode = 'scrub';
        const a = this.getPointerAngleAroundHub(ev.clientX, ev.clientY);
        this.lastAngle = a;
        this.samples.push({ x: ev.clientX, y: ev.clientY, time: this.pointerDownTime });
      }
    } else if (this.activePointers.size === 2) {
      // Transition cleanly to simultaneous 2-finger pinch + twist + midpoint pan
      this.gestureMode = 'pinch';
      this.isCrownDown = false;
      this.hasMovedSignificantly = true;
      this.samples = [];
      const entries = Array.from(this.activePointers.entries());
      this.pinchPointerIds = [entries[0][0], entries[1][0]];
      const p1 = entries[0][1];
      const p2 = entries[1][1];
      this.lastPinchDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      this.lastPinchMid = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
      this.lastPinchAngle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    }
  };

  private readonly onPointerMove = (ev: PointerEvent): void => {
    const existing = this.activePointers.get(ev.pointerId);
    if (!existing) return;
    existing.x = ev.clientX;
    existing.y = ev.clientY;

    if (this.activePointers.size >= 2 && this.pinchPointerIds) {
      const p1 = this.activePointers.get(this.pinchPointerIds[0]);
      const p2 = this.activePointers.get(this.pinchPointerIds[1]);
      if (!p1 || !p2) return;

      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const mid = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
      const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);

      if (this.lastPinchDist !== null && this.lastPinchDist > 4) {
        this.cameraRig.nudgeZoom(dist / this.lastPinchDist);
      }
      if (this.lastPinchAngle !== null && dist > 18) {
        const deltaAngle = unwrapAngleDelta(angle, this.lastPinchAngle);
        this.cameraRig.nudgeOrbitYaw(deltaAngle);
      }
      if (this.lastPinchMid !== null && this.cameraRig.getTargetZoomFactor() > 1.05) {
        this.cameraRig.panByScreenDelta(mid.x - this.lastPinchMid.x, mid.y - this.lastPinchMid.y);
      }

      this.lastPinchDist = dist;
      this.lastPinchMid = mid;
      this.lastPinchAngle = angle;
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

    if (this.gestureMode === 'orbit') {
      this.cameraRig.nudgeOrbitYaw(stepDx * 0.0068);
      this.handlers.onUserGesture();
      this.handlers.onZoomChange?.();
      return;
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
    const delta = unwrapAngleDelta(angle, this.lastAngle);
    this.lastAngle = angle;

    // Screen-space angle increases CW (Y down), wheel rotY increases CCW (+Y up)
    const wheelDelta = -delta;

    // Allow tactile scrubbing when wheel isn't already spinning fast
    if (!this.isCrownDown && !this.handlers.isSpinning() && this.isInsideWheelZone(ev.clientX, ev.clientY)) {
      this.handlers.onScrub(wheelDelta);
    }

    this.samples.push({ x: ev.clientX, y: ev.clientY, time: now });
    const cutoff = now - 125;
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

    // Stay in pinch lock and suppress flick until all fingers lift
    if (this.gestureMode === 'pinch') {
      this.samples = [];
      this.lastPinchDist = null;
      this.lastPinchMid = null;
      this.lastPinchAngle = null;
      this.pinchPointerIds = null;

      if (this.activePointers.size === 0) {
        this.gestureMode = 'idle';
        this.primaryPointerId = null;
      } else {
        const remaining = Array.from(this.activePointers.entries())[0];
        this.primaryPointerId = remaining[0];
        this.lastPointerPos = { x: remaining[1].x, y: remaining[1].y };
      }
      return;
    }

    if (ev.pointerId !== this.primaryPointerId) return;
    this.primaryPointerId = null;

    if (this.gestureMode === 'orbit') {
      this.gestureMode = 'idle';
      this.samples = [];
      this.isCrownDown = false;
      return;
    }

    const now = performance.now();
    const elapsed = now - this.pointerDownTime;
    const wasTap = !this.hasMovedSignificantly && elapsed < 360;

    // Crisp tap on center crown triggers spring depression & spin (even in macro zoom/orbit)
    if (this.isCrownDown && wasTap) {
      this.isCrownDown = false;
      this.gestureMode = 'idle';
      this.samples = [];
      this.lastTapTime = 0;
      this.handlers.onCrownTap();
      return;
    }
    this.isCrownDown = false;

    // Double-tap anywhere outside the crown resets zoom, pan, and orbit yaw smoothly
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

    // Compute tangential cross-product flick angular velocity in 1x mode (CW & CCW)
    if (this.gestureMode === 'scrub' && !this.cameraRig.isMacroActive()) {
      const omega = this.samples.length >= 2 ? this.computeCrossProductFlickOmega() : 0;
      if (Math.abs(omega) >= 2.6) {
        this.handlers.onFlick(omega);
      } else {
        this.handlers.onScrubEnd?.();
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
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
  }

  private getWheelScreenMetrics(): { hubX: number; hubY: number; radiusPx: number } {
    const rect = this.canvas.getBoundingClientRect();
    const hub = this.cameraRig.projectToScreen(this.hubWorld);
    const edgeWorld = new THREE.Vector3(WHEEL_DIMENSIONS.outerRadius, 0.06, 0);
    const edge = this.cameraRig.projectToScreen(edgeWorld);
    return {
      hubX: hub.x + rect.left,
      hubY: hub.y + rect.top,
      radiusPx: Math.hypot(edge.x - hub.x, edge.y - hub.y),
    };
  }

  /**
   * Computes tangential cross-product angular velocity:
   * omega = -(rx * vy - ry * vx) / Math.max(rSq, rMinSq)
   * so straight thumb swipes across the rim spin naturally in both CW and CCW directions.
   */
  private computeCrossProductFlickOmega(): number {
    const n = this.samples.length;
    if (n < 2) return 0;

    const { hubX, hubY, radiusPx } = this.getWheelScreenMetrics();
    const rMin = Math.max(46, radiusPx * 0.42);
    const rMinSq = rMin * rMin;
    const latestTime = this.samples[n - 1].time;

    let weightedOmega = 0;
    let totalWeight = 0;

    for (let i = 1; i < n; i++) {
      const s0 = this.samples[i - 1];
      const s1 = this.samples[i];
      const dtSec = (s1.time - s0.time) / 1000;
      if (dtSec <= 0.002) continue;

      const rx = (s0.x + s1.x) * 0.5 - hubX;
      const ry = (s0.y + s1.y) * 0.5 - hubY;
      const vx = (s1.x - s0.x) / dtSec;
      const vy = (s1.y - s0.y) / dtSec;
      const rSq = rx * rx + ry * ry;

      const segOmega = -(rx * vy - ry * vx) / Math.max(rSq, rMinSq);
      const ageSec = Math.max(0, (latestTime - s1.time) / 1000);
      const recency = Math.exp(-ageSec * 16);
      const weight = dtSec * recency;

      weightedOmega += segOmega * weight;
      totalWeight += weight;
    }

    if (totalWeight <= 1e-5) return 0;
    return (weightedOmega / totalWeight) * 1.2;
  }

  private getPointerAngleAroundHub(clientX: number, clientY: number): number {
    const { hubX, hubY } = this.getWheelScreenMetrics();
    return Math.atan2(clientY - hubY, clientX - hubX);
  }

  private isInsideWheelZone(clientX: number, clientY: number): boolean {
    const { hubX, hubY, radiusPx } = this.getWheelScreenMetrics();
    const dist = Math.hypot(clientX - hubX, clientY - hubY);
    return dist <= radiusPx * 1.15 && dist >= 16;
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
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('keydown', this.onKeyDown);
  }
}
