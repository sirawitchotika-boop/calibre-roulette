import * as THREE from 'three';
import { type HorologicalCamera } from '../engine/camera.ts';
import { WHEEL_DIMENSIONS } from '../types.ts';

interface PointerSample {
  angle: number;
  time: number;
}

export interface InteractionHandlers {
  onFlick: (omegaRadPerSec: number) => void;
  onScrub: (deltaAngleRad: number) => void;
  onCrownTap: () => void;
  onSpaceSpin: () => void;
  onUserGesture: () => void;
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

  private activePointerId: number | null = null;
  private pointerDownPos = { x: 0, y: 0 };
  private pointerDownTime = 0;
  private lastAngle = 0;
  private samples: PointerSample[] = [];
  private isCrownDown = false;
  private hasMovedSignificantly = false;

  private readonly onPointerDown = (ev: PointerEvent): void => {
    this.handlers.onUserGesture();
    if (this.activePointerId !== null) return;
    if (ev.button !== 0 && ev.pointerType === 'mouse') return;

    this.activePointerId = ev.pointerId;
    this.canvas.setPointerCapture(ev.pointerId);
    this.pointerDownPos = { x: ev.clientX, y: ev.clientY };
    this.pointerDownTime = performance.now();
    this.hasMovedSignificantly = false;
    this.samples = [];

    // Check raycast hit against center crown
    this.isCrownDown = this.hitTestCrown(ev.clientX, ev.clientY);

    const a = this.getPointerAngleAroundHub(ev.clientX, ev.clientY);
    this.lastAngle = a;
    this.samples.push({ angle: a, time: this.pointerDownTime });
  };

  private readonly onPointerMove = (ev: PointerEvent): void => {
    if (ev.pointerId !== this.activePointerId) return;

    const dx = ev.clientX - this.pointerDownPos.x;
    const dy = ev.clientY - this.pointerDownPos.y;
    if (Math.hypot(dx, dy) > 8) {
      this.hasMovedSignificantly = true;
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
    if (ev.pointerId !== this.activePointerId) return;
    if (this.canvas.hasPointerCapture(ev.pointerId)) {
      this.canvas.releasePointerCapture(ev.pointerId);
    }
    this.activePointerId = null;

    const elapsed = performance.now() - this.pointerDownTime;

    // Crisp tap on center crown triggers spring depression & spin
    if (this.isCrownDown && !this.hasMovedSignificantly && elapsed < 380) {
      this.isCrownDown = false;
      this.handlers.onCrownTap();
      return;
    }
    this.isCrownDown = false;

    // Compute tangential angular velocity from recent swipe window
    if (this.samples.length >= 2) {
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
    this.samples = [];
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
    window.removeEventListener('keydown', this.onKeyDown);
  }
}
