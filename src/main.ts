import * as THREE from 'three';
import { ENAMEL_PALETTE, type SlotItem } from './types.ts';
import { createRenderPipeline } from './engine/renderer.ts';
import { createStudioLighting } from './engine/lighting.ts';
import { HorologicalCamera } from './engine/camera.ts';
import { createHorologicalMaterials } from './wheel/materials.ts';
import { HorologicalWheel } from './wheel/geometry.ts';
import { buildSectorLabels } from './wheel/typography.ts';
import { WheelPhysics } from './wheel/physics.ts';
import { WheelInteraction } from './wheel/interaction.ts';
import { HorologicalFoley } from './audio/foley.ts';

const DEFAULT_SLOTS: SlotItem[] = [
  { id: 'slot-1', label: '1', color: ENAMEL_PALETTE[0] },
  { id: 'slot-2', label: '2', color: ENAMEL_PALETTE[1] },
  { id: 'slot-3', label: '3', color: ENAMEL_PALETTE[2] },
];

const canvas = document.getElementById('scene-canvas');
if (canvas instanceof HTMLCanvasElement) {
  const scene = new THREE.Scene();
  const cameraRig = new HorologicalCamera('3d');
  const pipeline = createRenderPipeline(canvas, scene, cameraRig.camera);
  const lighting = createStudioLighting(scene, pipeline.renderer);
  const materials = createHorologicalMaterials();
  const wheel = new HorologicalWheel(materials);
  const foley = new HorologicalFoley();

  const pins = wheel.rebuildSectors(DEFAULT_SLOTS, buildSectorLabels);
  scene.add(wheel.root);

  let winnerIndex: number | null = null;
  const physics = new WheelPhysics({
    onPinStrike: (intensity, isBoundary) => {
      foley.playPinStrike(intensity, isBoundary);
    },
    onSpinComplete: (sectorIndex) => {
      winnerIndex = sectorIndex;
      wheel.setWinnerIndex(sectorIndex);
      foley.playSettleChime();
    },
  });
  physics.configure(pins, DEFAULT_SLOTS.length);

  new WheelInteraction(canvas, cameraRig, wheel.getCrownMeshes(), {
    onUserGesture: () => {
      foley.unlock();
      cameraRig.enableGyroParallax();
    },
    onCrownTap: () => {
      wheel.triggerCrownPress();
      winnerIndex = null;
      wheel.setWinnerIndex(null);
      physics.spinWithRandomImpulse();
    },
    onSpaceSpin: () => {
      wheel.triggerCrownPress();
      winnerIndex = null;
      wheel.setWinnerIndex(null);
      physics.spinWithRandomImpulse();
    },
    onFlick: (omega) => {
      winnerIndex = null;
      wheel.setWinnerIndex(null);
      physics.spinWithFlick(omega);
    },
    onScrub: (delta) => {
      winnerIndex = null;
      wheel.setWinnerIndex(null);
      physics.scrubToDelta(delta);
    },
    isSpinning: () => physics.spinning,
  });

  const onResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    cameraRig.resize(w, h);
    pipeline.resize(w, h);
  };
  window.addEventListener('resize', onResize);
  onResize();

  let prevTime = performance.now();
  const loop = (now: number): void => {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
    prevTime = now;
    physics.step(dt);
    foley.updateBearingWhir(Math.abs(physics.omega), physics.spinning);
    cameraRig.update(dt);
    wheel.updateVisuals(dt, physics.angle, physics.pawlAngle);
    const winWorld = winnerIndex !== null ? wheel.getWinnerWorldAngle(winnerIndex, physics.angle) : null;
    lighting.updateWinnerLight(dt, winnerIndex !== null, winWorld);
    pipeline.recordFrame(dt);
    pipeline.render(scene, cameraRig.camera);
  };
  requestAnimationFrame(loop);
}
