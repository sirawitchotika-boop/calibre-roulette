import * as THREE from 'three';
import { PALETTE, WHEEL_DIMENSIONS } from '../types.ts';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function heightToNormalTexture(
  heights: Float32Array,
  size: number,
  strength: number
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const idx = (x: number, y: number): number => {
    const cx = ((x % size) + size) % size;
    const cy = ((y % size) + size) % size;
    return cy * size + cx;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (heights[idx(x + 1, y)] - heights[idx(x - 1, y)]) * strength;
      const dy = (heights[idx(x, y + 1)] - heights[idx(x, y - 1)]) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      const p = (y * size + x) * 4;
      data[p] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      data[p + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      data[p + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      data[p + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function makeBrushedTitaniumMaps(): {
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
} {
  const size = 512;
  const rand = mulberry32(1013);
  const heights = new Float32Array(size * size);
  const rough = new Uint8Array(size * size * 4);
  const half = size * 0.5;

  // Radial ring noise table so turning lines form crisp concentric circles
  const ringCount = 512;
  const ringNoise = new Float32Array(ringCount);
  for (let i = 0; i < ringCount; i++) {
    ringNoise[i] = (rand() - 0.5) * 1.4;
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.sqrt(dx * dx + dy * dy);
      const rIdx = Math.min(ringCount - 1, Math.floor(r * ringCount * 0.92));
      const micro = (rand() - 0.5) * 0.16;
      const h = ringNoise[rIdx] * 0.65 + Math.sin(r * 190) * 0.12 + micro;
      heights[y * size + x] = h;

      // Roughness centered around ~0.28 (range ~0.20..0.38)
      const rv = THREE.MathUtils.clamp(0.28 + ringNoise[rIdx] * 0.065 + micro * 0.04, 0.18, 0.42);
      const byte = Math.round(rv * 255);
      const p = (y * size + x) * 4;
      rough[p] = byte;
      rough[p + 1] = byte;
      rough[p + 2] = byte;
      rough[p + 3] = 255;
    }
  }

  const normalMap = heightToNormalTexture(heights, size, 1.35);
  const roughnessMap = new THREE.DataTexture(rough, size, size, THREE.RGBAFormat);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.needsUpdate = true;

  return { normalMap, roughnessMap };
}

function makeGuillocheMaps(): {
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  aoMap: THREE.DataTexture;
} {
  const size = 768;
  const heights = new Float32Array(size * size);
  const rough = new Uint8Array(size * size * 4);
  const ao = new Uint8Array(size * size * 4);

  const half = size * 0.5;
  const rInnerNorm = WHEEL_DIMENSIONS.sectorInner / WHEEL_DIMENSIONS.sectorOuter;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.sqrt(dx * dx + dy * dy);
      const theta = Math.atan2(dy, dx);

      // Sunburst flinque engine-turned guilloche pattern
      const rays = Math.sin(theta * 48.0 + Math.sin(r * 18.0) * 0.32);
      const waves = Math.sin(r * 115.0 + rays * 0.85);
      const secondary = Math.sin(theta * 96.0 - r * 36.0) * 0.25;
      const h = waves * 0.62 + rays * 0.28 + secondary;
      heights[y * size + x] = h;

      // Roughness modulated strictly between 0.24 and 0.48 per SPEC 2.2
      const normH = THREE.MathUtils.clamp((h + 1.15) / 2.3, 0, 1);
      const rv = THREE.MathUtils.lerp(0.24, 0.48, 1.0 - normH * 0.85);
      const rByte = Math.round(rv * 255);

      // Crevice AO darkening near inner hub and outer bezel wall
      const innerEdge = THREE.MathUtils.smoothstep(r, rInnerNorm, rInnerNorm + 0.14);
      const outerEdge = 1.0 - THREE.MathUtils.smoothstep(r, 0.86, 1.0);
      const edgeAo = 0.62 + 0.38 * Math.min(innerEdge, outerEdge);
      const ridgeAo = 0.88 + 0.12 * normH;
      const aoByte = Math.round(THREE.MathUtils.clamp(edgeAo * ridgeAo, 0.45, 1.0) * 255);

      const p = (y * size + x) * 4;
      rough[p] = rByte;
      rough[p + 1] = rByte;
      rough[p + 2] = rByte;
      rough[p + 3] = 255;

      ao[p] = aoByte;
      ao[p + 1] = aoByte;
      ao[p + 2] = aoByte;
      ao[p + 3] = 255;
    }
  }

  const normalMap = heightToNormalTexture(heights, size, 1.6);
  normalMap.wrapS = THREE.ClampToEdgeWrapping;
  normalMap.wrapT = THREE.ClampToEdgeWrapping;

  const roughnessMap = new THREE.DataTexture(rough, size, size, THREE.RGBAFormat);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.needsUpdate = true;

  const aoMap = new THREE.DataTexture(ao, size, size, THREE.RGBAFormat);
  aoMap.colorSpace = THREE.NoColorSpace;
  aoMap.wrapS = THREE.ClampToEdgeWrapping;
  aoMap.wrapT = THREE.ClampToEdgeWrapping;
  aoMap.needsUpdate = true;

  return { normalMap, roughnessMap, aoMap };
}

function makeRehautMaps(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 2048;
  const h = 192;

  const cMap = document.createElement('canvas');
  cMap.width = w;
  cMap.height = h;
  const ctx = cMap.getContext('2d');

  const cBump = document.createElement('canvas');
  cBump.width = w;
  cBump.height = h;
  const bCtx = cBump.getContext('2d');

  if (ctx && bCtx) {
    // Obsidian base gradient (subtle top-to-bottom depth)
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#191D26');
    grad.addColorStop(0.5, PALETTE.obsidianRehaut);
    grad.addColorStop(1, '#0A0C10');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle hairline inner/outer rim accents
    ctx.strokeStyle = 'rgba(201, 168, 106, 0.35)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 14);
    ctx.lineTo(w, 14);
    ctx.moveTo(0, h - 14);
    ctx.lineTo(w, h - 14);
    ctx.stroke();

    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, w, h);

    // 60 crisp minute hash marks + 12 longer gold baton indices
    for (let i = 0; i < 60; i++) {
      const x = (i / 60) * w;
      const isHour = i % 5 === 0;
      const isCardinal = i % 15 === 0;

      const tickW = isCardinal ? 9 : isHour ? 6.5 : 3;
      const tickTop = isHour ? 26 : 44;
      const tickBot = isHour ? h - 24 : h - 42;

      ctx.fillStyle = isHour ? PALETTE.champagneGold : 'rgba(236, 232, 222, 0.72)';
      ctx.fillRect(x - tickW * 0.5, tickTop, tickW, tickBot - tickTop);

      // Wrap mark at seam i = 0
      if (i === 0) {
        ctx.fillRect(w - tickW * 0.5, tickTop, tickW, tickBot - tickTop);
      }

      bCtx.fillStyle = isHour ? '#E0E0E0' : '#B8B8B8';
      bCtx.fillRect(x - tickW * 0.5, tickTop, tickW, tickBot - tickTop);
      if (i === 0) {
        bCtx.fillRect(w - tickW * 0.5, tickTop, tickW, tickBot - tickTop);
      }
    }
  }

  const map = new THREE.CanvasTexture(cMap);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;

  return { map, bumpMap };
}

function makeSlatePlinthBump(): THREE.DataTexture {
  const size = 256;
  const rand = mulberry32(4409);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fine = (rand() - 0.5) * 32;
      const wave = Math.sin(x * 0.08 + y * 0.05) * 14 + Math.cos(x * 0.04 - y * 0.11) * 10;
      const v = THREE.MathUtils.clamp(Math.round(128 + fine + wave), 0, 255);
      const p = (y * size + x) * 4;
      data[p] = v;
      data[p + 1] = v;
      data[p + 2] = v;
      data[p + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.needsUpdate = true;
  return tex;
}

function makePlinthAlphaTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    const cy = size * 0.5;
    const grad = ctx.createRadialGradient(cx, cy, size * 0.14, cx, cy, size * 0.49);
    grad.addColorStop(0.0, '#FFFFFF');
    grad.addColorStop(0.45, '#B0B0B0');
    grad.addColorStop(0.75, '#303030');
    grad.addColorStop(1.0, '#000000');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

function makeContactShadowTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    const cy = size * 0.5;
    const grad = ctx.createRadialGradient(cx, cy, size * 0.18, cx, cy, size * 0.49);
    grad.addColorStop(0.0, 'rgba(0, 0, 0, 0.92)');
    grad.addColorStop(0.58, 'rgba(0, 0, 0, 0.72)');
    grad.addColorStop(0.74, 'rgba(0, 0, 0, 0.28)');
    grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePerlageTexture(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const cMap = document.createElement('canvas');
  cMap.width = size;
  cMap.height = size;
  const ctx = cMap.getContext('2d');

  const cBump = document.createElement('canvas');
  cBump.width = size;
  cBump.height = size;
  const bCtx = cBump.getContext('2d');

  if (ctx && bCtx) {
    ctx.fillStyle = '#15181F';
    ctx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);

    const cx = size * 0.5;
    const cy = size * 0.5;
    const ringRadii = [0, 46, 92, 138, 184, 230];
    for (let ri = 0; ri < ringRadii.length; ri++) {
      const rr = ringRadii[ri];
      const count = rr === 0 ? 1 : Math.round((2 * Math.PI * rr) / 42);
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + ri * 0.25;
        const px = cx + Math.cos(a) * rr;
        const py = cy + Math.sin(a) * rr;

        const g = ctx.createRadialGradient(px, py, 2, px, py, 26);
        g.addColorStop(0, 'rgba(201, 168, 106, 0.12)');
        g.addColorStop(0.55, 'rgba(130, 140, 160, 0.08)');
        g.addColorStop(1, 'rgba(12, 14, 19, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, 26, 0, Math.PI * 2);
        ctx.fill();

        const bg = bCtx.createRadialGradient(px, py, 2, px, py, 26);
        bg.addColorStop(0, 'rgba(210, 210, 210, 0.35)');
        bg.addColorStop(0.8, 'rgba(100, 100, 100, 0.2)');
        bg.addColorStop(1, 'rgba(128, 128, 128, 0)');
        bCtx.fillStyle = bg;
        bCtx.beginPath();
        bCtx.arc(px, py, 26, 0, Math.PI * 2);
        bCtx.fill();
      }
    }
  }

  const map = new THREE.CanvasTexture(cMap);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.colorSpace = THREE.NoColorSpace;
  return { map, bumpMap };
}

function createSapphireFresnelMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uRimColor: { value: new THREE.Color('#D9E7FF') },
      uStreakColor: { value: new THREE.Color('#FFF5E6') },
      uStrength: { value: 0.22 },
      uZoomFade: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uRimColor;
      uniform vec3 uStreakColor;
      uniform float uStrength;
      uniform float uZoomFade;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotv = max(dot(N, V), 0.0);
        // Grazing-angle Fresnel rim highlight (zero transmission pass)
        float fresnel = pow(1.0 - ndotv, 4.0) * uStrength;

        // Faint diagonal studio reflection streak that fades cleanly out in macro zoom
        // so the open-heart movement reads through crystal-clear AR sapphire
        float diag = (vUv.x - 0.5) * 0.78 + (vUv.y - 0.5) * 0.62;
        float streak = exp(-pow((diag + 0.14) / 0.085, 2.0)) * 0.055;
        float edgeMask = smoothstep(0.55, 0.98, length(vUv - 0.5) * 2.0);
        float fade = clamp(uZoomFade, 0.0, 1.0);
        float centerClear = mix(0.35 + 0.65 * edgeMask, edgeMask * 0.45, fade);
        streak *= centerClear;

        vec3 col = uRimColor * fresnel + uStreakColor * streak;
        float alpha = clamp(fresnel + streak, 0.0, 0.32);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export interface HorologicalMaterials {
  plinth: THREE.MeshStandardMaterial;
  contactShadow: THREE.MeshBasicMaterial;
  brushedTitanium: THREE.MeshPhysicalMaterial;
  darkTitanium: THREE.MeshPhysicalMaterial;
  obsidianRehaut: THREE.MeshPhysicalMaterial;
  champagneGold: THREE.MeshPhysicalMaterial;
  polishedGold: THREE.MeshPhysicalMaterial;
  smokedGold: THREE.MeshPhysicalMaterial;
  rubyJewel: THREE.MeshPhysicalMaterial;
  bluedSteel: THREE.MeshPhysicalMaterial;
  brushedSteel: THREE.MeshPhysicalMaterial;
  hairspringSteel: THREE.MeshPhysicalMaterial;
  perlageWell: THREE.MeshStandardMaterial;
  sapphireSheen: THREE.ShaderMaterial;
  guillocheNormal: THREE.DataTexture;
  guillocheRoughness: THREE.DataTexture;
  guillocheAo: THREE.DataTexture;
  createEnamelMaterial: (hex: string) => THREE.MeshPhysicalMaterial;
  dispose: () => void;
}

export function createHorologicalMaterials(): HorologicalMaterials {
  const titaniumMaps = makeBrushedTitaniumMaps();
  const guilloche = makeGuillocheMaps();
  const rehautMaps = makeRehautMaps();
  const plinthBump = makeSlatePlinthBump();
  const plinthAlphaTex = makePlinthAlphaTexture();
  const contactShadowTex = makeContactShadowTexture();
  const perlage = makePerlageTexture();

  const plinth = new THREE.MeshStandardMaterial({
    color: new THREE.Color(PALETTE.slatePlinth),
    roughness: 0.86,
    metalness: 0.08,
    bumpMap: plinthBump,
    bumpScale: 0.015,
    alphaMap: plinthAlphaTex,
    transparent: true,
    depthWrite: false,
  });

  const contactShadow = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.9,
  });

  const brushedTitanium = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(PALETTE.brushedTitanium),
    roughness: 0.28,
    metalness: 0.94,
    anisotropy: 0.75,
    normalMap: titaniumMaps.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughnessMap: titaniumMaps.roughnessMap,
  });

  const darkTitanium = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#181B22'),
    roughness: 0.34,
    metalness: 0.92,
    anisotropy: 0.6,
    normalMap: titaniumMaps.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
  });

  const obsidianRehaut = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#FFFFFF'),
    map: rehautMaps.map,
    bumpMap: rehautMaps.bumpMap,
    bumpScale: 0.012,
    roughness: 0.38,
    metalness: 0.78,
  });

  const champagneGold = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(PALETTE.champagneGold),
    roughness: 0.22,
    metalness: 0.98,
    anisotropy: 0.55,
  });

  const polishedGold = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(PALETTE.chamferGold),
    roughness: 0.12,
    metalness: 1.0,
  });

  const smokedGold = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#9E8354'),
    roughness: 0.26,
    metalness: 0.95,
  });

  const rubyJewel = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(PALETTE.rubyJewel),
    roughness: 0.08,
    metalness: 0.1,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    emissive: new THREE.Color(PALETTE.rubyEmissive),
    emissiveIntensity: 0.9,
  });

  const bluedSteel = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(PALETTE.bluedSteel),
    roughness: 0.18,
    metalness: 0.95,
  });

  const brushedSteel = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#C4CCD6'),
    roughness: 0.24,
    metalness: 0.96,
    anisotropy: 0.55,
  });

  const hairspringSteel = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#2E64B8'),
    roughness: 0.20,
    metalness: 0.92,
  });

  const perlageWell = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#FFFFFF'),
    map: perlage.map,
    bumpMap: perlage.bumpMap,
    bumpScale: 0.01,
    roughness: 0.42,
    metalness: 0.82,
  });

  const sapphireSheen = createSapphireFresnelMaterial();

  const textures: THREE.Texture[] = [
    titaniumMaps.normalMap,
    titaniumMaps.roughnessMap,
    guilloche.normalMap,
    guilloche.roughnessMap,
    guilloche.aoMap,
    rehautMaps.map,
    rehautMaps.bumpMap,
    plinthBump,
    plinthAlphaTex,
    contactShadowTex,
    perlage.map,
    perlage.bumpMap,
  ];

  const baseMaterials: THREE.Material[] = [
    plinth,
    contactShadow,
    brushedTitanium,
    darkTitanium,
    obsidianRehaut,
    champagneGold,
    polishedGold,
    smokedGold,
    rubyJewel,
    bluedSteel,
    brushedSteel,
    hairspringSteel,
    perlageWell,
    sapphireSheen,
  ];

  return {
    plinth,
    contactShadow,
    brushedTitanium,
    darkTitanium,
    obsidianRehaut,
    champagneGold,
    polishedGold,
    smokedGold,
    rubyJewel,
    bluedSteel,
    brushedSteel,
    hairspringSteel,
    perlageWell,
    sapphireSheen,
    guillocheNormal: guilloche.normalMap,
    guillocheRoughness: guilloche.roughnessMap,
    guillocheAo: guilloche.aoMap,
    createEnamelMaterial(hex: string): THREE.MeshPhysicalMaterial {
      return new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(hex),
        metalness: 0.12,
        roughness: 1.0, // roughnessMap encodes exact 0.24..0.48 range
        roughnessMap: guilloche.roughnessMap,
        normalMap: guilloche.normalMap,
        normalScale: new THREE.Vector2(0.34, 0.34),
        aoMap: guilloche.aoMap,
        aoMapIntensity: 0.85,
        clearcoat: 0.65,
        clearcoatRoughness: 0.16,
      });
    },
    dispose(): void {
      for (const tex of textures) tex.dispose();
      for (const mat of baseMaterials) mat.dispose();
    },
  };
}
