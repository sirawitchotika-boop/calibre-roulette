import * as THREE from 'three';
import { ENAMEL_PALETTE, type SlotItem } from './types.ts';
import { createRenderPipeline } from './engine/renderer.ts';
import { createStudioLighting } from './engine/lighting.ts';
import { HorologicalCamera } from './engine/camera.ts';
import { createHorologicalMaterials } from './wheel/materials.ts';
import { HorologicalWheel } from './wheel/geometry.ts';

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
  createStudioLighting(scene, pipeline.renderer);
  const materials = createHorologicalMaterials();
  const wheel = new HorologicalWheel(materials);
  wheel.rebuildSectors(DEFAULT_SLOTS);
  scene.add(wheel.root);

  const onResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    cameraRig.resize(w, h);
    pipeline.resize(w, h);
    pipeline.render(scene, cameraRig.camera);
  };
  window.addEventListener('resize', onResize);
  onResize();
}
