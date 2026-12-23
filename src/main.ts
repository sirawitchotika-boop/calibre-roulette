import './styles/main.css';
import * as THREE from 'three';
import { AppStore } from './state/store.ts';
import { PALETTE } from './types.ts';
import { createRenderPipeline } from './engine/renderer.ts';
import { createStudioLighting } from './engine/lighting.ts';
import { HorologicalCamera } from './engine/camera.ts';
import { createHorologicalMaterials } from './wheel/materials.ts';
import { HorologicalWheel } from './wheel/geometry.ts';
import { buildSectorLabels } from './wheel/typography.ts';
import { WheelPhysics } from './wheel/physics.ts';
import { WheelInteraction } from './wheel/interaction.ts';
import { HorologicalFoley } from './audio/foley.ts';
import { CalibreHud } from './ui/hud.ts';
import { CalibreSheets } from './ui/sheets.ts';

function bootstrap(): void {
  const canvas = document.getElementById('scene-canvas');
  const hudRoot = document.getElementById('hud-root');
  if (!(canvas instanceof HTMLCanvasElement) || !(hudRoot instanceof HTMLElement)) {
    return;
  }

  const store = new AppStore();
  const initialState = store.getState();

  // ── 3D Engine & Studio PMREM Lighting ──
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.voidBackdrop);
  const cameraRig = new HorologicalCamera(initialState.cameraMode);
  const pipeline = createRenderPipeline(canvas, scene, cameraRig.camera);
  const lighting = createStudioLighting(scene, pipeline.renderer);
  const materials = createHorologicalMaterials();
  const wheel = new HorologicalWheel(materials);
  const foley = new HorologicalFoley();

  foley.setEnabled(initialState.soundEnabled);

  let pins = wheel.rebuildSectors(initialState.slots, buildSectorLabels);
  scene.add(wheel.root);

  let winnerIndex: number | null = null;
  let rafId = 0;
  let isLoopRunning = false;
  let lastTimestamp = performance.now();
  let lastInteractionMs = performance.now();
  let elapsedMovementSec = 0;
  let idleFramesRemaining = 4;
  const macroTargetVec = new THREE.Vector3();

  const noteInteraction = (): void => {
    lastInteractionMs = performance.now();
  };

  const wake = (extraFrames = 4): void => {
    idleFramesRemaining = Math.max(idleFramesRemaining, extraFrames);
    if (!isLoopRunning && !document.hidden) {
      isLoopRunning = true;
      lastTimestamp = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  };

  // ── Rigid-Body Pin-Pawl Physics ──
  const physics = new WheelPhysics({
    onPinStrike: (intensity, isBoundary, omegaAbs) => {
      foley.playPinStrike(intensity, isBoundary, omegaAbs);
    },
    onSpinComplete: (sectorIndex) => {
      winnerIndex = sectorIndex;
      wheel.setWinnerIndex(sectorIndex);
      store.recordRoll(sectorIndex, physics.getMode());
      foley.playSettleChime();
      hud.update(store.getState(), false);
      sheets.refreshIfOpen();
      noteInteraction();
      wake(48);
    },
  });
  physics.setMode(initialState.mode);
  physics.configure(pins, initialState.slots.length);

  // ── HUD & Slide-Up Sheets ──
  const sheets = new CalibreSheets(hudRoot, store, () => {
    noteInteraction();
    wake(6);
  });

  const triggerSpin = (): void => {
    foley.unlock();
    cameraRig.enableGyroParallax();
    noteInteraction();
    const state = store.getState();

    if (physics.spinning) {
      if (state.mode === 'quick') {
        physics.applyGentleBrake();
      }
      return;
    }

    winnerIndex = null;
    wheel.setWinnerIndex(null);
    wheel.triggerCrownPress();
    store.markSpunOnce();
    physics.spinWithRandomImpulse(state.mode);
    hud.update(store.getState(), true);
    wake(16);
  };

  const hud = new CalibreHud(hudRoot, {
    onOpenHistory: () => {
      foley.unlock();
      noteInteraction();
      sheets.open('history');
    },
    onOpenEdit: () => {
      foley.unlock();
      noteInteraction();
      sheets.open('edit');
    },
    onToggleCamera: () => {
      foley.unlock();
      cameraRig.enableGyroParallax();
      noteInteraction();
      const next = store.toggleCameraMode();
      cameraRig.setMode(next);
      wake(36);
    },
    onToggleAudio: () => {
      foley.unlock();
      noteInteraction();
      const enabled = store.toggleSound();
      foley.setEnabled(enabled);
    },
    onToggleSpeed: () => {
      foley.unlock();
      noteInteraction();
      const next = store.getState().mode === 'dramatic' ? 'quick' : 'dramatic';
      store.setMode(next);
      physics.setMode(next);
      hud.update(store.getState(), physics.spinning);
    },
    onSpinClick: triggerSpin,
    onFocusMacro: (target) => {
      foley.unlock();
      cameraRig.enableGyroParallax();
      noteInteraction();
      cameraRig.focusMacro(target);
      hud.setMacroState(
        cameraRig.getZoomFactor(),
        cameraRig.getActiveMacroPreset(),
        cameraRig.getOrbitYaw()
      );
      wake(36);
    },
  });
  hud.update(initialState, false);

  // ── Reactive Store Subscriptions ──
  store.subscribe((state, reason) => {
    if (reason === 'slots') {
      winnerIndex = null;
      pins = wheel.rebuildSectors(state.slots, buildSectorLabels);
      physics.configure(pins, state.slots.length);
      noteInteraction();
      wake(12);
    }
    hud.update(state, physics.spinning);
    if (reason === 'history') {
      sheets.refreshIfOpen();
    }
  });

  // ── Touch Flick & Raycasted Crown Interaction ──
  const interaction = new WheelInteraction(canvas, cameraRig, wheel.getCrownMeshes(), {
    onUserGesture: () => {
      foley.unlock();
      cameraRig.enableGyroParallax();
      noteInteraction();
      wake(8);
    },
    onZoomChange: () => {
      noteInteraction();
      wake(24);
    },
    onCrownTap: triggerSpin,
    onSpaceSpin: triggerSpin,
    onFlick: (omega) => {
      winnerIndex = null;
      wheel.setWinnerIndex(null);
      store.markSpunOnce();
      physics.spinWithFlick(omega);
      hud.update(store.getState(), true);
      noteInteraction();
      wake(16);
    },
    onScrub: (delta) => {
      winnerIndex = null;
      wheel.setWinnerIndex(null);
      physics.scrubToDelta(delta);
      hud.update(store.getState(), false);
      noteInteraction();
      wake(12);
    },
    onScrubEnd: () => {
      if (physics.releaseScrub()) {
        noteInteraction();
        wake(24);
      }
    },
    isSpinning: () => physics.spinning,
  });

  // Re-wake gently when font stylesheet finishes loading so Cinzel numerals re-render crisply
  if (document.fonts && typeof document.fonts.ready?.then === 'function') {
    void document.fonts.ready.then(() => {
      const current = store.getState();
      pins = wheel.rebuildSectors(current.slots, buildSectorLabels);
      if (winnerIndex !== null) {
        wheel.setWinnerIndex(winnerIndex);
      }
      physics.configure(pins, current.slots.length);
      wake(6);
    });
  }

  // ── Resize & Thermal/Battery Idle Power Throttling ──
  const tick = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTimestamp) / 1000));
    lastTimestamp = now;

    const physicsActive = physics.step(dt);
    foley.updateBearingWhir(Math.abs(physics.omega), physics.spinning);
    const camActive = cameraRig.update(dt);
    const zoomFactor = cameraRig.getZoomFactor();
    hud.setMacroState(zoomFactor, cameraRig.getActiveMacroPreset(), cameraRig.getOrbitYaw());

    // Keep 4 Hz movement alive during zoom/orbit inspection, while spinning, or within 8s of last interaction
    const movementAlive =
      cameraRig.isInspectionActive() || physics.spinning || now - lastInteractionMs < 8000;
    if (movementAlive) {
      elapsedMovementSec += dt;
    }
    const beatTriggered = wheel.updateMechanicalHeartbeat(dt, elapsedMovementSec, movementAlive);
    if (beatTriggered && !physics.spinning) {
      foley.playMicroTick(zoomFactor);
    }

    const wheelActive = wheel.updateVisuals(dt, physics.angle, physics.pawlAngle);
    const zoomFade = THREE.MathUtils.clamp((zoomFactor - 1.0) / 1.6, 0, 1);
    const sapphireFade = materials.sapphireSheen.uniforms.uZoomFade as THREE.IUniform<number>;
    sapphireFade.value = zoomFade;

    lighting.updateMacroLight(dt, zoomFactor, cameraRig.getTargetWorldPosition(macroTargetVec));
    const winWorld =
      winnerIndex !== null ? wheel.getWinnerWorldAngle(winnerIndex, physics.angle) : null;
    lighting.updateWinnerLight(dt, winnerIndex !== null, winWorld);

    const anyActive = physicsActive || camActive || wheelActive || movementAlive;
    if (anyActive) {
      pipeline.recordFrame(dt);
      idleFramesRemaining = Math.max(idleFramesRemaining, movementAlive ? 2 : 20);
    } else {
      idleFramesRemaining = Math.max(0, idleFramesRemaining - 1);
    }

    pipeline.render(scene, cameraRig.camera);

    if (idleFramesRemaining > 0 && !document.hidden) {
      rafId = requestAnimationFrame(tick);
    } else {
      isLoopRunning = false;
    }
  };

  const onResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    cameraRig.resize(w, h);
    pipeline.resize(w, h);
    wake(6);
  };
  window.addEventListener('resize', onResize);
  onResize();

  const onVisibilityChange = (): void => {
    if (document.hidden) {
      foley.updateBearingWhir(0, false);
      if (isLoopRunning) {
        cancelAnimationFrame(rafId);
        isLoopRunning = false;
      }
    } else {
      wake(6);
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  const onOrientationWake = (): void => {
    wake(4);
  };
  window.addEventListener('deviceorientation', onOrientationWake, { passive: true });

  wake(12);

  // Clean teardown on page unload
  window.addEventListener('beforeunload', () => {
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('deviceorientation', onOrientationWake);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    interaction.dispose();
    cameraRig.dispose();
    foley.dispose();
    wheel.dispose();
    materials.dispose();
    lighting.dispose();
    pipeline.dispose();
  });
}

bootstrap();
