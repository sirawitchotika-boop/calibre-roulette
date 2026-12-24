import * as THREE from 'three';
import { PALETTE, WHEEL_DIMENSIONS } from '../types.ts';

export interface StudioLightingRig {
  envMap: THREE.Texture;
  hemiLight: THREE.HemisphereLight;
  keyLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  winnerSpot: THREE.SpotLight;
  winnerSpotTarget: THREE.Object3D;
  macroLight: THREE.PointLight;
  updateWinnerLight: (dt: number, active: boolean, winnerWorldAngle: number | null) => void;
  updateMacroLight: (dt: number, zoomFactor: number, targetWorld: THREE.Vector3) => void;
  dispose: () => void;
}

function makeEmissiveColor(hex: string, intensity: number): THREE.Color {
  const c = new THREE.Color(hex);
  c.multiplyScalar(intensity);
  return c;
}

/**
 * Generates a smooth 2D Gaussian feathered luminance map fading cleanly to #000000
 * at all edges so PMREM reflections have soft studio gradients with zero hard strips.
 */
function makeGaussianSoftboxTexture(size = 128, falloff = 3.2): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let y = 0; y < size; y++) {
      const ny = (y / (size - 1)) * 2 - 1;
      for (let x = 0; x < size; x++) {
        const nx = (x / (size - 1)) * 2 - 1;
        const r2 = nx * nx + ny * ny;
        // Multiply by smooth perimeter mask so border pixels hit exact #000000
        const edge = Math.max(0, 1 - Math.max(Math.abs(nx), Math.abs(ny)));
        const edgeMask = Math.min(1, edge * 3.5);
        const lum = Math.exp(-r2 * falloff) * edgeMask * edgeMask * (3 - 2 * edgeMask);
        const byte = Math.round(THREE.MathUtils.clamp(lum, 0, 1) * 255);
        const p = (y * size + x) * 4;
        data[p] = byte;
        data[p + 1] = byte;
        data[p + 2] = byte;
        data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createStudioLighting(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer
): StudioLightingRig {
  // Natural daylight watch boutique PMREM light-box (no RoomEnvironment)
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(PALETTE.studioVoid);

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableTexs: THREE.Texture[] = [];

  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    disposableTexs.push(t);
    return t;
  };

  // Warm neutral gallery room bounce so brushed metals and enamel read naturally
  const roomGeo = track(new THREE.BoxGeometry(28, 22, 28));
  const roomMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.studioVoid),
      side: THREE.BackSide,
    })
  );
  envScene.add(new THREE.Mesh(roomGeo, roomMat));

  // Shared feathered Gaussian softbox falloff textures
  const softboxOverheadTex = trackTex(makeGaussianSoftboxTexture(128, 2.3));
  const softboxBroadTex = trackTex(makeGaussianSoftboxTexture(128, 2.6));
  const softboxSlimTex = trackTex(makeGaussianSoftboxTexture(128, 3.4));

  // Balanced overhead daylight softbox: makes flat gold pawl & rhodium gears gleam in TOP view
  // while the controlled enamel clearcoat (0.32 / 0.22) keeps red/blue/green sectors deeply saturated.
  const zenithGeo = track(new THREE.PlaneGeometry(16, 12));
  const zenithMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: makeEmissiveColor('#FFF8EE', 1.05),
      map: softboxOverheadTex,
      side: THREE.DoubleSide,
    })
  );
  const zenith = new THREE.Mesh(zenithGeo, zenithMat);
  zenith.position.set(0, 9.0, 0.2);
  zenith.lookAt(0, 0, 0);
  envScene.add(zenith);

  // Off-axis raking Cool Architectural Window (left-back)
  const coolWindowGeo = track(new THREE.PlaneGeometry(12.0, 5.4));
  const coolWindowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: makeEmissiveColor('#DCE8FF', 2.8),
      map: softboxBroadTex,
      side: THREE.DoubleSide,
    })
  );
  const coolWindow = new THREE.Mesh(coolWindowGeo, coolWindowMat);
  coolWindow.position.set(-9.6, 3.6, -5.4);
  coolWindow.lookAt(0, 0, 0);
  envScene.add(coolWindow);

  // Off-axis raking Warm Champagne Bounce Fill (right side)
  const warmFillGeo = track(new THREE.PlaneGeometry(11.0, 5.0));
  const warmFillMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: makeEmissiveColor('#FFEAD0', 2.3),
      map: softboxBroadTex,
      side: THREE.DoubleSide,
    })
  );
  const warmFill = new THREE.Mesh(warmFillGeo, warmFillMat);
  warmFill.position.set(9.8, 3.3, 2.8);
  warmFill.lookAt(0, 0, 0);
  envScene.add(warmFill);

  // Low narrow grazing rim accent so vertical coin-edge knurling gleams cleanly
  const lowRimGeo = track(new THREE.PlaneGeometry(13.5, 2.6));
  const lowRimMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: makeEmissiveColor('#D6E2F5', 1.35),
      map: softboxSlimTex,
      side: THREE.DoubleSide,
    })
  );
  const lowRim = new THREE.Mesh(lowRimGeo, lowRimMat);
  lowRim.position.set(0.0, 1.3, 10.6);
  lowRim.lookAt(0, 0, 0);
  envScene.add(lowRim);

  // Single compact matte negative-fill flag to carve luxury contrast on polished gold & rhodium
  const flagMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#050608'),
      side: THREE.DoubleSide,
    })
  );
  const flagGeo = track(new THREE.PlaneGeometry(4.2, 3.2));
  const flag = new THREE.Mesh(flagGeo, flagMat);
  flag.position.set(5.4, 5.4, -3.6);
  flag.lookAt(0, 0, 0);
  envScene.add(flag);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromScene(envScene, 0.016);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 1.05;

  // Clean up temporary studio scene assets right after baking PMREM
  pmrem.dispose();
  for (const g of disposableGeos) g.dispose();
  for (const m of disposableMats) m.dispose();
  for (const t of disposableTexs) t.dispose();

  // Gentle sky/ground bounce fills crevices naturally with zero mobile GPU cost
  const hemiLight = new THREE.HemisphereLight('#F2F6FF', '#4A433A', 0.42);
  scene.add(hemiLight);

  // Balanced boutique directional lights — soft raking relief without harsh glare
  const keyLight = new THREE.DirectionalLight('#FFF7EC', 1.55);
  keyLight.position.set(6.0, 8.0, 4.2);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#B8D2FF', 0.7);
  rimLight.position.set(-6.5, 5.2, -7.0);
  scene.add(rimLight);

  // Winner accent spotlight (0 idle/spinning -> max 1.35 focused on winning sector arc)
  const winnerSpotTarget = new THREE.Object3D();
  winnerSpotTarget.position.set(0, 0.06, -WHEEL_DIMENSIONS.labelArcRadius);
  scene.add(winnerSpotTarget);

  const winnerSpot = new THREE.SpotLight('#FFE7B3', 0, 12, Math.PI * 0.14, 0.78, 1.4);
  winnerSpot.position.set(0, 5.2, -0.4);
  winnerSpot.target = winnerSpotTarget;
  scene.add(winnerSpot);

  // Side-raking macro inspection PointLight (0 at 1.0x -> 0.45 at 3.0x+, never head-on)
  const macroLight = new THREE.PointLight('#FFF2DF', 0, 6.0, 2);
  macroLight.position.set(1.8, 0.95, -1.1);
  scene.add(macroLight);

  let currentSpotIntensity = 0;
  let currentMacroIntensity = 0;

  return {
    envMap: envRT.texture,
    hemiLight,
    keyLight,
    rimLight,
    winnerSpot,
    winnerSpotTarget,
    macroLight,
    updateWinnerLight(dt: number, active: boolean, winnerWorldAngle: number | null): void {
      const targetIntensity = active ? 1.35 : 0;
      const lambda = active ? 4.5 : 8.5;
      const k = 1 - Math.exp(-lambda * Math.min(dt, 0.05));
      currentSpotIntensity += (targetIntensity - currentSpotIntensity) * k;
      winnerSpot.intensity = currentSpotIntensity < 0.01 ? 0 : currentSpotIntensity;

      if (winnerWorldAngle !== null) {
        const tx = Math.sin(winnerWorldAngle) * WHEEL_DIMENSIONS.labelArcRadius;
        const tz = -Math.cos(winnerWorldAngle) * WHEEL_DIMENSIONS.labelArcRadius;
        winnerSpotTarget.position.set(tx, 0.06, tz);
        winnerSpot.position.set(tx * 0.45, 5.2, tz * 0.45 + 0.5);
      }
    },
    updateMacroLight(dt: number, zoomFactor: number, targetWorld: THREE.Vector3): void {
      const zoomT = THREE.MathUtils.clamp((zoomFactor - 1.0) / 2.0, 0, 1);
      const targetIntensity = zoomT * 0.45;
      const k = 1 - Math.exp(-8.0 * Math.min(Math.max(dt, 0.001), 0.05));
      currentMacroIntensity += (targetIntensity - currentMacroIntensity) * k;
      macroLight.intensity = currentMacroIntensity < 0.006 ? 0 : currentMacroIntensity;
      // Offset strictly side-raking (+1.8, +0.95, -1.1) from focus target to sculpt chamfers & gears
      macroLight.position.set(
        targetWorld.x + 1.8,
        Math.max(0.95, targetWorld.y + 0.95),
        targetWorld.z - 1.1
      );
    },
    dispose(): void {
      scene.environment = null;
      envRT.dispose();
      scene.remove(hemiLight, keyLight, rimLight, winnerSpot, winnerSpotTarget, macroLight);
    },
  };
}
