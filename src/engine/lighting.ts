import * as THREE from 'three';
import { PALETTE, WHEEL_DIMENSIONS } from '../types.ts';

export interface StudioLightingRig {
  envMap: THREE.Texture;
  keyLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  winnerSpot: THREE.SpotLight;
  winnerSpotTarget: THREE.Object3D;
  updateWinnerLight: (dt: number, active: boolean, winnerWorldAngle: number | null) => void;
  dispose: () => void;
}

function makeEmissiveColor(hex: string, intensity: number): THREE.Color {
  const c = new THREE.Color(hex);
  c.multiplyScalar(intensity);
  return c;
}

export function createStudioLighting(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer
): StudioLightingRig {
  // Custom negative-fill studio light-box rendered into PMREM (no RoomEnvironment)
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(PALETTE.studioVoid);

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];

  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };

  // Dark enclosing studio box (#030406) for strong dark-to-bright specular contrast
  const roomGeo = track(new THREE.BoxGeometry(26, 22, 26));
  const roomMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.studioVoid),
      side: THREE.BackSide,
    })
  );
  envScene.add(new THREE.Mesh(roomGeo, roomMat));

  // Overhead Key Strip Softbox: width 14, height 2.2 at (0, 9.5, -2.5), #FFF6EA @ 3.6
  const keyStripGeo = track(new THREE.PlaneGeometry(14, 2.2));
  const keyStripMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: makeEmissiveColor('#FFF6EA', 3.6),
      side: THREE.DoubleSide,
    })
  );
  const keyStrip = new THREE.Mesh(keyStripGeo, keyStripMat);
  keyStrip.position.set(0, 9.5, -2.5);
  keyStrip.lookAt(0, 0, 0.5);
  envScene.add(keyStrip);

  // Cool Architectural Rim Strip (Left-Back) at (-8, 5, -5), #BBD4FF @ 2.4
  const coolRimGeo = track(new THREE.PlaneGeometry(9.5, 1.8));
  const coolRimMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: makeEmissiveColor('#BBD4FF', 2.4),
      side: THREE.DoubleSide,
    })
  );
  const coolRim = new THREE.Mesh(coolRimGeo, coolRimMat);
  coolRim.position.set(-8, 5, -5);
  coolRim.lookAt(0, 0, 0);
  envScene.add(coolRim);

  // Warm Gold Rim Accent (Right-Front) at (8.5, 4.5, 4.5), #FFE1B8 @ 1.8
  const warmRimGeo = track(new THREE.PlaneGeometry(8.5, 1.6));
  const warmRimMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: makeEmissiveColor('#FFE1B8', 1.8),
      side: THREE.DoubleSide,
    })
  );
  const warmRim = new THREE.Mesh(warmRimGeo, warmRimMat);
  warmRim.position.set(8.5, 4.5, 4.5);
  warmRim.lookAt(0, 0, 0);
  envScene.add(warmRim);

  // Secondary subtle low bounce card so vertical knurling teeth read crisply
  const bounceGeo = track(new THREE.PlaneGeometry(14, 1.8));
  const bounceMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: makeEmissiveColor('#E6ECFA', 1.35),
      side: THREE.DoubleSide,
    })
  );
  const bounce = new THREE.Mesh(bounceGeo, bounceMat);
  bounce.position.set(0, 1.4, 8.5);
  bounce.lookAt(0, 0, 0);
  envScene.add(bounce);

  // 2 Hard Black Negative-Fill Flags near (4, 6, -1) and (-5, 5, 3)
  const flagMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#000000'),
      side: THREE.DoubleSide,
    })
  );
  const flagGeo1 = track(new THREE.PlaneGeometry(4.5, 3.8));
  const flag1 = new THREE.Mesh(flagGeo1, flagMat);
  flag1.position.set(4, 6, -1);
  flag1.lookAt(0, 0, 0);
  envScene.add(flag1);

  const flagGeo2 = track(new THREE.PlaneGeometry(4.2, 3.6));
  const flag2 = new THREE.Mesh(flagGeo2, flagMat);
  flag2.position.set(-5, 5, 3);
  flag2.lookAt(0, 0, 0);
  envScene.add(flag2);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromScene(envScene, 0.025);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 1.0;

  // Clean up temporary studio scene assets right after baking PMREM
  pmrem.dispose();
  for (const g of disposableGeos) g.dispose();
  for (const m of disposableMats) m.dispose();

  // Live scene lights — minimal & disciplined
  const keyLight = new THREE.DirectionalLight('#FFF7EE', 1.4);
  keyLight.position.set(4, 11, 5);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#A9C7FF', 0.65);
  rimLight.position.set(-6, 6, -7);
  scene.add(rimLight);

  // Winner accent spotlight (0 idle/spinning -> 2.2 focused on winning sector arc)
  const winnerSpotTarget = new THREE.Object3D();
  winnerSpotTarget.position.set(0, 0.06, -WHEEL_DIMENSIONS.labelArcRadius);
  scene.add(winnerSpotTarget);

  const winnerSpot = new THREE.SpotLight('#FFE7B3', 0, 12, Math.PI * 0.14, 0.72, 1.3);
  winnerSpot.position.set(0, 5.2, -0.4);
  winnerSpot.target = winnerSpotTarget;
  scene.add(winnerSpot);

  let currentSpotIntensity = 0;

  return {
    envMap: envRT.texture,
    keyLight,
    rimLight,
    winnerSpot,
    winnerSpotTarget,
    updateWinnerLight(dt: number, active: boolean, winnerWorldAngle: number | null): void {
      const targetIntensity = active ? 2.2 : 0;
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
    dispose(): void {
      scene.environment = null;
      envRT.dispose();
      scene.remove(keyLight, rimLight, winnerSpot, winnerSpotTarget);
    },
  };
}
