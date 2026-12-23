import * as THREE from 'three';
import { PALETTE, type SlotItem, WHEEL_DIMENSIONS } from '../types.ts';

export interface SectorLabelArtifact {
  mesh: THREE.Mesh;
  dispose: () => void;
}

function formatLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '—';
  if (trimmed.length > 14) {
    return `${trimmed.slice(0, 13)}…`;
  }
  return trimmed;
}

function createCurvedBandGeometry(
  thetaStart: number,
  thetaEnd: number,
  rInner: number,
  rOuter: number,
  y: number
): THREE.BufferGeometry {
  const arcSpan = thetaEnd - thetaStart;
  const segs = Math.max(12, Math.ceil(arcSpan * 24));
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const uvs = new Float32Array((segs + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const theta = thetaStart + u * arcSpan;
    const s = Math.sin(theta);
    const c = -Math.cos(theta);

    const pBase = i * 6;
    // Inner vertex
    positions[pBase] = s * rInner;
    positions[pBase + 1] = y;
    positions[pBase + 2] = c * rInner;
    // Outer vertex
    positions[pBase + 3] = s * rOuter;
    positions[pBase + 4] = y;
    positions[pBase + 5] = c * rOuter;

    const uBase = i * 4;
    uvs[uBase] = u;
    uvs[uBase + 1] = 0;
    uvs[uBase + 2] = u;
    uvs[uBase + 3] = 1;

    if (i < segs) {
      const a = i * 2; // in0
      const b = a + 1; // out0
      const d = a + 2; // in1
      const e = a + 3; // out1
      // Wound so normals face +Y UP
      indices.push(a, e, b, a, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildDirectionalBevelNormalMap(
  srcData: ImageData,
  width: number,
  height: number
): THREE.DataTexture {
  const s = srcData.data;
  const heights = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    heights[i] = s[i * 4 + 3] / 255;
  }

  const out = new Uint8Array(width * height * 4);
  const strength = 2.8;
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(width - 1, x + 1);
      const dx = (heights[y * width + x1] - heights[y * width + x0]) * strength;
      const dy = (heights[y1 * width + x] - heights[y0 * width + x]) * strength;
      const nx = -dx;
      const ny = dy;
      const nz = 1.0;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      const p = (y * width + x) * 4;
      out[p] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      out[p + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      out[p + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      out[p + 3] = 255;
    }
  }

  const normalMap = new THREE.DataTexture(out, width, height, THREE.RGBAFormat);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.minFilter = THREE.LinearMipmapLinearFilter;
  normalMap.magFilter = THREE.LinearFilter;
  normalMap.wrapS = THREE.ClampToEdgeWrapping;
  normalMap.wrapT = THREE.ClampToEdgeWrapping;
  normalMap.generateMipmaps = true;
  normalMap.needsUpdate = true;
  return normalMap;
}

function renderArcLabelTexture(
  labelRaw: string,
  sectorArcAngle: number,
  overlayArcAngle: number,
  bandHeightWorld: number
): { map: THREE.CanvasTexture; normalMap: THREE.DataTexture | null; bumpMap: THREE.CanvasTexture } {
  const label = formatLabel(labelRaw);
  const isShort = label.length <= 4;

  // Match canvas aspect ratio to arc length at r = 1.42 so glyphs are unstretched
  const midArcLen = WHEEL_DIMENSIONS.labelArcRadius * overlayArcAngle;
  const H = 384;
  const W = THREE.MathUtils.clamp(Math.round(H * (midArcLen / bandHeightWorld)), 384, 2048);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = W;
  bumpCanvas.height = H;
  const bCtx = bumpCanvas.getContext('2d');

  let normalMap: THREE.DataTexture | null = null;

  if (ctx) {
    ctx.clearRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Target max angular width = 72% of sector's arc angle
    const allowedArcLen = WHEEL_DIMENSIONS.labelArcRadius * (sectorArcAngle * 0.72);
    const maxTextWidthPx = (allowedArcLen / midArcLen) * W;

    const family = isShort
      ? '"Cinzel", Georgia, "Times New Roman", serif'
      : '"Inter", system-ui, -apple-system, sans-serif';
    const weight = '600';

    const maxPx = isShort ? 234 : 144;
    const minPx = 45;
    let fontSize = maxPx;

    // Auto-scale smoothly between minPx and maxPx until it fits 72% arc span
    while (fontSize > minPx) {
      ctx.font = `${weight} ${fontSize}px ${family}`;
      const metrics = ctx.measureText(label);
      const letterPad = isShort ? label.length * fontSize * 0.04 : label.length * fontSize * 0.02;
      if (metrics.width + letterPad <= maxTextWidthPx) break;
      fontSize -= 2;
    }
    ctx.font = `${weight} ${fontSize}px ${family}`;

    // Use subtle letter spacing when supported
    if ('letterSpacing' in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = isShort
        ? `${(fontSize * 0.04).toFixed(1)}px`
        : `${(fontSize * 0.02).toFixed(1)}px`;
    }

    const cx = W * 0.5;
    const cy = H * 0.5;

    // Crisp dark engraved shadow beneath applied gold inlay
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 4;

    // Metallic champagne-gold edge bevel stroke
    ctx.lineWidth = Math.max(2, fontSize * 0.022);
    ctx.strokeStyle = 'rgba(201, 168, 106, 0.62)';
    ctx.strokeText(label, cx, cy);

    // Crisp champagne-ivory fill (#F5E8CE)
    ctx.fillStyle = PALETTE.ivoryText;
    ctx.fillText(label, cx, cy);
    ctx.restore();

    const srcData = ctx.getImageData(0, 0, W, H);
    normalMap = buildDirectionalBevelNormalMap(srcData, W, H);

    // Derive embossed satin-gold inlay bump map cleanly from label alpha channel
    if (bCtx) {
      const bumpData = bCtx.createImageData(W, H);
      const s = srcData.data;
      const d = bumpData.data;
      for (let i = 0; i < s.length; i += 4) {
        const a = s[i + 3];
        const v = Math.min(255, Math.round(a * 0.92 + 20));
        d[i] = v;
        d[i + 1] = v;
        d[i + 2] = v;
        d[i + 3] = 255;
      }
      bCtx.putImageData(bumpData, 0, 0);
    }
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.minFilter = THREE.LinearMipmapLinearFilter;
  bumpMap.magFilter = THREE.LinearFilter;
  bumpMap.wrapS = THREE.ClampToEdgeWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.needsUpdate = true;

  return { map, normalMap, bumpMap };
}

export function buildSectorLabels(slots: readonly SlotItem[]): SectorLabelArtifact[] {
  const N = slots.length;
  const step = (Math.PI * 2) / N;
  const rInner = 1.00;
  const rOuter = 1.84;
  const bandHeightWorld = rOuter - rInner;
  const overlayFrac = 0.88;
  const y = 0.0705;

  return slots.map((slot, i) => {
    const thetaCenter = (i + 0.5) * step;
    const overlayArc = step * overlayFrac;
    const thetaStart = thetaCenter - overlayArc * 0.5;
    const thetaEnd = thetaCenter + overlayArc * 0.5;

    const { map, normalMap, bumpMap } = renderArcLabelTexture(slot.label, step, overlayArc, bandHeightWorld);
    const geo = createCurvedBandGeometry(thetaStart, thetaEnd, rInner, rOuter, y);
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#EFE0BE'),
      map,
      normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      bumpMap,
      bumpScale: 0.01,
      metalness: 0.80,
      roughness: 0.20,
      emissive: new THREE.Color('#EFE0BE'),
      emissiveIntensity: 0.08,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 3;

    return {
      mesh,
      dispose: () => {
        map.dispose();
        normalMap?.dispose();
        bumpMap.dispose();
        geo.dispose();
        mat.dispose();
      },
    };
  });
}
