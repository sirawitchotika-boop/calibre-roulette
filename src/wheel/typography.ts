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

function renderArcLabelTexture(
  labelRaw: string,
  sectorArcAngle: number,
  overlayArcAngle: number,
  bandHeightWorld: number
): THREE.CanvasTexture {
  const label = formatLabel(labelRaw);
  const isShort = label.length <= 4;

  // Match canvas aspect ratio to arc length at r = 1.42 so glyphs are unstretched
  const midArcLen = WHEEL_DIMENSIONS.labelArcRadius * overlayArcAngle;
  const H = 256;
  const W = THREE.MathUtils.clamp(Math.round(H * (midArcLen / bandHeightWorld)), 256, 1536);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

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

    const maxPx = isShort ? 156 : 96;
    const minPx = 30;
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

    // Hairline dark engraved drop shadow for daylight sharpness
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = 7;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 3;

    // Metallic champagne-gold edge bevel stroke
    ctx.lineWidth = Math.max(1.5, fontSize * 0.022);
    ctx.strokeStyle = 'rgba(201, 168, 106, 0.55)';
    ctx.strokeText(label, cx, cy);

    // Crisp champagne-ivory fill (#F5E8CE)
    ctx.fillStyle = PALETTE.ivoryText;
    ctx.fillText(label, cx, cy);
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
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

    const tex = renderArcLabelTexture(slot.label, step, overlayArc, bandHeightWorld);
    const geo = createCurvedBandGeometry(thetaStart, thetaEnd, rInner, rOuter, y);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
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
        tex.dispose();
        geo.dispose();
        mat.dispose();
      },
    };
  });
}
