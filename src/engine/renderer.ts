import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { PALETTE } from '../types.ts';
import { AutoPerfScaler, type PerfSnapshot } from './perf.ts';

const VIGNETTE_DITHER_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uVignetteStrength: { value: 0.28 },
    uDitherAmp: { value: 1.5 / 255.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignetteStrength;
    uniform float uDitherAmp;
    varying vec2 vUv;

    float interleavedGradientNoise(vec2 px) {
      return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715))));
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec2 centered = (vUv - 0.5) * 2.0;
      float dist = length(centered);
      float vig = 1.0 - smoothstep(0.55, 1.55, dist) * uVignetteStrength;
      vec3 color = texel.rgb * vig;

      // Signed +/-1.5/255 OLED banding prevention dither
      float noise = (interleavedGradientNoise(gl_FragCoord.xy) - 0.5) * 2.0 * uDitherAmp;
      color = clamp(color + noise, 0.0, 1.0);

      gl_FragColor = vec4(color, texel.a);
    }
  `,
};

export interface RenderPipeline {
  renderer: THREE.WebGLRenderer;
  composer: EffectComposer;
  perf: AutoPerfScaler;
  resize: (width: number, height: number) => void;
  render: (scene: THREE.Scene, camera: THREE.PerspectiveCamera) => void;
  recordFrame: (dtSeconds: number) => void;
  dispose: () => void;
}

export function createRenderPipeline(
  canvas: HTMLCanvasElement,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  onPerfChange?: (snapshot: PerfSnapshot) => void
): RenderPipeline {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
    stencil: false,
  });

  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(new THREE.Color(PALETTE.voidBackdrop), 1);

  const initialWidth = Math.max(1, canvas.clientWidth || window.innerWidth);
  const initialHeight = Math.max(1, canvas.clientHeight || window.innerHeight);
  let currentDpr = Math.min(window.devicePixelRatio || 1, 2);
  let currentWidth = initialWidth;
  let currentHeight = initialHeight;

  renderer.setPixelRatio(currentDpr);
  renderer.setSize(currentWidth, currentHeight, false);

  const supportsHalfFloat = renderer.capabilities.isWebGL2;
  const renderTarget = new THREE.WebGLRenderTarget(
    Math.max(1, Math.floor(currentWidth * currentDpr)),
    Math.max(1, Math.floor(currentHeight * currentDpr)),
    {
      type: supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      samples: supportsHalfFloat ? 2 : 0,
    }
  );

  const composer = new EffectComposer(renderer, renderTarget);
  composer.setPixelRatio(currentDpr);
  composer.setSize(currentWidth, currentHeight);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // Selective bloom at half resolution so only bright specular chamfers gleam
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, Math.floor(currentWidth / 2)), Math.max(1, Math.floor(currentHeight / 2))),
    0.22,
    0.35,
    0.92
  );
  composer.addPass(bloomPass);

  // OutputPass runs AgX tone mapping + sRGB conversion before 8-bit OLED dithering
  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  const vignetteDitherPass = new ShaderPass(VIGNETTE_DITHER_SHADER);
  composer.addPass(vignetteDitherPass);

  const applySizing = (width: number, height: number, dpr: number): void => {
    currentWidth = Math.max(1, width);
    currentHeight = Math.max(1, height);
    currentDpr = dpr;

    renderer.setPixelRatio(currentDpr);
    renderer.setSize(currentWidth, currentHeight, false);

    composer.setPixelRatio(currentDpr);
    composer.setSize(currentWidth, currentHeight);

    bloomPass.resolution.set(
      Math.max(1, Math.floor(currentWidth / 2)),
      Math.max(1, Math.floor(currentHeight / 2))
    );
  };

  const perf = new AutoPerfScaler((snapshot) => {
    bloomPass.enabled = snapshot.bloomEnabled;
    applySizing(currentWidth, currentHeight, snapshot.targetDpr);
    onPerfChange?.(snapshot);
  });

  const handleContextLost = (event: Event): void => {
    event.preventDefault();
  };
  canvas.addEventListener('webglcontextlost', handleContextLost, false);

  return {
    renderer,
    composer,
    perf,
    resize(width: number, height: number): void {
      applySizing(width, height, perf.getTargetDpr());
    },
    render(activeScene: THREE.Scene, activeCamera: THREE.PerspectiveCamera): void {
      renderPass.scene = activeScene;
      renderPass.camera = activeCamera;
      composer.render();
    },
    recordFrame(dtSeconds: number): void {
      perf.recordFrame(dtSeconds);
    },
    dispose(): void {
      canvas.removeEventListener('webglcontextlost', handleContextLost, false);
      bloomPass.dispose();
      renderTarget.dispose();
      composer.dispose();
      renderer.dispose();
    },
  };
}
