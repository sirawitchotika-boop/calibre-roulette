import * as THREE from 'three';
import { WHEEL_DIMENSIONS } from '../types.ts';

export interface StudioLightingRig {
  envMap: THREE.Texture;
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
  // BOUTIQUE Darkroom negative-fill light-box rendered into PMREM (no RoomEnvironment)
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#020305');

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

  // Dark enclosing studio void for deep dark-to-bright specular contrast
  const roomGeo = track(new THREE.BoxGeometry(28, 22, 28));
  const roomMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#020305'),
      side: THREE.BackSide,
    })
  );
  envScene.add(new THREE.Mesh(roomGeo, roomMat));

  // Shared feathered Gaussian softbox falloff textures
  const softboxBroadTex = trackTex(makeGaussianSoftboxTexture(128, 2.8));
  const softboxSlimTex = trackTex(makeGaussianSoftboxTexture(128, 3.6));

  // Zenith Dark Negative-Fill plane directly overhead so flat enamel reflects deep contrast
  const zenithGeo = track(new THREE.PlaneGeometry(24, 24));
  const zenithMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#030407'),
      side: THREE.DoubleSide,
    })
  );
  const zenith = new THREE.Mesh(zenithGeo, zenithMat);
  zenith.position.set(0, 8.5, 0);
  zenith.lookAt(0, 0, 0);
  envScene.add(zenith);

  // Off-axis raking Cool Architectural Studio Window (left-back, low-to-mid elevation)
  const coolWindowGeo = track(new THREE.PlaneGeometry(11.5, 4.8));
  const coolWindowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: makeEmissiveColor('#D6E5FF', 2.9),
      map: softboxBroadTex,
      side: THREE.DoubleSide,
    })
  );
  const coolWindow = new THREE.Mesh(coolWindowGeo, coolWindowMat);
  coolWindow.position.set(-9.6, 3.4, -5.4);
  coolWindow.lookAt(0, 0, 0);
  envScene.add(coolWindow);

  // Off-axis raking Warm Champagne Fill (right side, low-to-mid elevation)
  const warmFillGeo = track(new THREE.PlaneGeometry(10.5, 4.4));
  const warmFillMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: makeEmissiveColor('#FFE7C4', 2.2),
      map: softboxBroadTex,
      side: THREE.DoubleSide,
    })
  );
  const warmFill = new THREE.Mesh(warmFillGeo, warmFillMat);
  warmFill.position.set(9.8, 3.1, 2.6);
  warmFill.lookAt(0, 0, 0);
  envScene.add(warmFill);

  // Low narrow grazing rim accent so vertical coin-edge knurling gleams without washing dial top
  const lowRimGeo = track(new THREE.PlaneGeometry(13.0, 2.4));
  const lowRimMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: makeEmissiveColor('#CAD8F2', 1.15),
      map: softboxSlimTex,
      side: THREE.DoubleSide,
    })
  );
  const lowRim = new THREE.Mesh(lowRimGeo, lowRimMat);
  lowRim.position.set(0.0, 1.1, 10.6);
  lowRim.lookAt(0, 0, 0);
  envScene.add(lowRim);

  // Flanking hard black negative-fill flags for crisp chamfer contrast on polished gold & rhodium
  const flagMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#000000'),
      side: THREE.DoubleSide,
    })
  );
  const flagGeo1 = track(new THREE.PlaneGeometry(5.5, 4.2));
  const flag1 = new THREE.Mesh(flagGeo1, flagMat);
  flag1.position.set(4.6, 5.2, -3.4);
  flag1.lookAt(0, 0, 0);
  envScene.add(flag1);

  const flagGeo2 = track(new THREE.PlaneGeometry(5.0, 4.0));
  const flag2 = new THREE.Mesh(flagGeo2, flagMat);
  flag2.position.set(-5.2, 4.8, 4.2);
  flag2.lookAt(0, 0, 0);
  envScene.add(flag2);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromScene(envScene, 0.012);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 1.0;

  // Clean up temporary studio scene assets right after baking PMREM
  pmrem.dispose();
  for (const g of disposableGeos) g.dispose();
  for (const m of disposableMats) m.dispose();
  for (const t of disposableTexs) t.dispose();

  // Disciplined live lights — strictly raking, never flat overhead
  const keyLight = new THREE.DirectionalLight('#FFF5E8', 0.95);
  keyLight.position.set(6.5, 7.5, 4.0);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#A9C7FF', 0.55);
  rimLight.position.set(-6.5, 5.2, -7.0);
  scene.add(rimLight);

  // Winner accent spotlight (0 idle/spinning -> max 1.05 focused on winning sector arc)
  const winnerSpotTarget = new THREE.Object3D();
  winnerSpotTarget.position.set(0, 0.06, -WHEEL_DIMENSIONS.labelArcRadius);
  scene.add(winnerSpotTarget);

  const winnerSpot = new THREE.SpotLight('#FFE7B3', 0, 12, Math.PI * 0.14, 0.78, 1.4);
  winnerSpot.position.set(0, 5.2, -0.4);
  winnerSpot.target = winnerSpotTarget;
  scene.add(winnerSpot);

  // Side-raking macro inspection PointLight (0 at 1.0x -> 0.42 at 3.0x+, never head-on)
  const macroLight = new THREE.PointLight('#FFF1DC', 0, 6.0, 2);
  macroLight.position.set(1.8, 0.95, -1.1);
  scene.add(macroLight);

  let currentSpotIntensity = 0;
  let currentMacroIntensity = 0;

  return {
    envMap: envRT.texture,
    keyLight,
    rimLight,
    winnerSpot,
    winnerSpotTarget,
    macroLight,
    updateWinnerLight(dt: number, active: boolean, winnerWorldAngle: number | null): void {
      const targetIntensity = active ? 1.05 : 0;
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
      const targetIntensity = zoomT * 0.42;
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
      scene.remove(keyLight, rimLight, winnerSpot, winnerSpotTarget, macroLight);
    },
  };
}
