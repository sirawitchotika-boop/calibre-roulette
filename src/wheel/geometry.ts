import * as THREE from 'three';
import {
  type PinDefinition,
  type SlotItem,
  WHEEL_DIMENSIONS,
} from '../types.ts';
import { type HorologicalMaterials } from './materials.ts';

function normalizeSectorUVs(
  geometry: THREE.BufferGeometry,
  outerRadius: number
): void {
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const uvs = new Float32Array(pos.count * 2);
  const invSpan = 1 / (outerRadius * 2);

  for (let i = 0; i < pos.count; i++) {
    // Shape sits in XY prior to rotation.x = -PI/2
    const x = pos.getX(i);
    const y = pos.getY(i);
    uvs[i * 2] = x * invSpan + 0.5;
    uvs[i * 2 + 1] = -y * invSpan + 0.5;
  }

  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('uv1', new THREE.BufferAttribute(uvs.slice(), 2));
}

function createWedgeGeometry(
  thetaStart: number,
  thetaEnd: number,
  rInner: number,
  rOuter: number,
  depth: number,
  bevelSize: number
): THREE.ExtrudeGeometry {
  // Convention: theta = 0 -> (0, +r) in XY which maps to (0, -r) = 12 o'clock (-Z) after rotX = -PI/2
  const arcGap = 0.008; // hairline gap seated cleanly beneath tapered gold divider
  const a0 = thetaStart + arcGap;
  const a1 = thetaEnd - arcGap;
  const xyStart = Math.PI * 0.5 - a0;
  const xyEnd = Math.PI * 0.5 - a1;

  const shape = new THREE.Shape();
  shape.absarc(0, 0, rOuter, xyEnd, xyStart, false);
  shape.absarc(0, 0, rInner, xyStart, xyEnd, true);
  shape.closePath();

  const segments = Math.max(18, Math.ceil((a1 - a0) * 28));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    curveSegments: segments,
    bevelEnabled: true,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments: 2,
    steps: 1,
  });

  normalizeSectorUVs(geo, WHEEL_DIMENSIONS.sectorOuter);
  geo.rotateX(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function createTaperedDividerGeometry(
  rInner: number,
  rOuter: number,
  baseWidth: number,
  topWidth: number,
  height: number
): THREE.BufferGeometry {
  // Oriented along -Z (theta = 0) from -rInner to -rOuter
  const len = rOuter - rInner;
  const z0 = -rInner;
  const z1 = -rOuter;

  // Profile along X/Y extruded with tapered ridge
  const shape = new THREE.Shape();
  shape.moveTo(-baseWidth * 0.5, 0);
  shape.lineTo(baseWidth * 0.5, 0);
  shape.lineTo(topWidth * 0.5, height);
  shape.lineTo(-topWidth * 0.5, height);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: len,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 2,
    steps: 1,
  });

  // Extrude runs +Z from 0..len -> translate so it sits from z1..z0
  geo.translate(0, 0, z1);
  // Slight safety assert via z0 usage (outer/inner bounds)
  if (z0 < z1) {
    geo.rotateY(Math.PI);
  }
  geo.computeVertexNormals();
  return geo;
}

function createChamferedKnurlGeometry(
  baseWidth: number,
  tipWidth: number,
  depth: number,
  height: number
): THREE.ExtrudeGeometry {
  // Trapezoid in XY where +Y maps to -Z (radially outward) after rotateX(-PI/2)
  const shape = new THREE.Shape();
  shape.moveTo(-baseWidth * 0.5, -depth * 0.5);
  shape.lineTo(baseWidth * 0.5, -depth * 0.5);
  shape.lineTo(tipWidth * 0.5, depth * 0.5);
  shape.lineTo(-tipWidth * 0.5, depth * 0.5);
  shape.closePath();

  const bevel = Math.min(baseWidth, depth) * 0.14;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    steps: 1,
  });
  geo.rotateX(-Math.PI * 0.5);
  geo.translate(0, -height * 0.5, 0);
  geo.computeVertexNormals();
  return geo;
}

function createEscapementGearGeometry(
  teethCount: number,
  innerRadius: number,
  rootRadius: number,
  tipRadius: number,
  depth: number,
  spokeCount = 5
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teethCount;

  for (let i = 0; i < teethCount; i++) {
    const a = i * step;
    const a0 = a;
    const a1 = a + step * 0.22;
    const a2 = a + step * 0.34;
    const a3 = a + step * 0.56;
    const a4 = a + step * 0.68;

    const p0x = Math.cos(a0) * rootRadius;
    const p0y = Math.sin(a0) * rootRadius;
    if (i === 0) shape.moveTo(p0x, p0y);
    else shape.lineTo(p0x, p0y);

    shape.lineTo(Math.cos(a1) * rootRadius, Math.sin(a1) * rootRadius);
    shape.lineTo(Math.cos(a2) * tipRadius, Math.sin(a2) * tipRadius);
    shape.lineTo(Math.cos(a3) * tipRadius, Math.sin(a3) * tipRadius);
    shape.lineTo(Math.cos(a4) * rootRadius, Math.sin(a4) * rootRadius);
  }
  shape.closePath();

  // Central bore hole + skeleton cutouts for authentic open-heart movement look
  const bore = new THREE.Path();
  bore.absarc(0, 0, innerRadius, 0, Math.PI * 2, true);
  shape.holes.push(bore);

  if (spokeCount >= 3 && rootRadius * 0.78 > innerRadius * 1.48) {
    const gap = spokeCount >= 5 ? 0.16 : 0.22;
    for (let s = 0; s < spokeCount; s++) {
      const sa = (s / spokeCount) * Math.PI * 2;
      const sStart = sa + gap;
      const sEnd = sa + (Math.PI * 2) / spokeCount - gap;
      const hole = new THREE.Path();
      hole.absarc(0, 0, rootRadius * 0.80, sStart, sEnd, false);
      hole.absarc(0, 0, innerRadius * 1.45, sEnd, sStart, true);
      hole.closePath();
      shape.holes.push(hole);
    }
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 1,
    curveSegments: 8,
  });
  geo.rotateX(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function createSwissEscapeWheelGeometry(
  teethCount: number,
  innerRadius: number,
  rootRadius: number,
  tipRadius: number,
  depth: number
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teethCount;

  // Asymmetric raked club-teeth characteristic of a Swiss lever escapement wheel
  for (let i = 0; i < teethCount; i++) {
    const a = i * step;
    const base0 = a;
    const leadingRoot = a + step * 0.24;
    const leadingTip = a + step * 0.52;
    const clubTip = a + step * 0.62;
    const trailingRoot = a + step * 0.56;

    const px = Math.cos(base0) * rootRadius;
    const py = Math.sin(base0) * rootRadius;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);

    shape.lineTo(Math.cos(leadingRoot) * rootRadius, Math.sin(leadingRoot) * rootRadius);
    shape.lineTo(Math.cos(leadingTip) * tipRadius, Math.sin(leadingTip) * tipRadius);
    shape.lineTo(Math.cos(clubTip) * (tipRadius * 0.96), Math.sin(clubTip) * (tipRadius * 0.96));
    shape.lineTo(Math.cos(trailingRoot) * rootRadius, Math.sin(trailingRoot) * rootRadius);
  }
  shape.closePath();

  const bore = new THREE.Path();
  bore.absarc(0, 0, innerRadius, 0, Math.PI * 2, true);
  shape.holes.push(bore);

  const spokes = 3;
  for (let s = 0; s < spokes; s++) {
    const sa = (s / spokes) * Math.PI * 2;
    const sStart = sa + 0.24;
    const sEnd = sa + (Math.PI * 2) / spokes - 0.24;
    const hole = new THREE.Path();
    hole.absarc(0, 0, rootRadius * 0.78, sStart, sEnd, false);
    hole.absarc(0, 0, innerRadius * 1.55, sEnd, sStart, true);
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.002,
    bevelSegments: 1,
    curveSegments: 6,
  });
  geo.rotateX(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function createBalanceWheelGeometry(
  outerRadius: number,
  rimWidth: number,
  depth: number
): THREE.ExtrudeGeometry {
  const innerRim = outerRadius - rimWidth;
  const hubRadius = 0.044;
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerRadius, 0, Math.PI * 2, false);

  const spokes = 3;
  for (let s = 0; s < spokes; s++) {
    const sa = (s / spokes) * Math.PI * 2;
    const gap = 0.14;
    const sStart = sa + gap;
    const sEnd = sa + (Math.PI * 2) / spokes - gap;
    const hole = new THREE.Path();
    hole.absarc(0, 0, innerRim, sStart, sEnd, false);
    hole.absarc(0, 0, hubRadius, sEnd, sStart, true);
    hole.closePath();
    shape.holes.push(hole);
  }

  const bore = new THREE.Path();
  bore.absarc(0, 0, 0.018, 0, Math.PI * 2, true);
  shape.holes.push(bore);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.002,
    bevelSegments: 1,
    curveSegments: 24,
  });
  geo.rotateX(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function createSpiralHairspringGeometry(
  turns: number,
  rStart: number,
  rEnd: number,
  tubeRadius: number,
  yOffset: number
): THREE.TubeGeometry {
  const pts: THREE.Vector3[] = [];
  const steps = Math.max(64, Math.round(turns * 24));
  const totalAngle = turns * Math.PI * 2;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = t * totalAngle;
    const r = rStart + (rEnd - rStart) * t;
    pts.push(new THREE.Vector3(Math.cos(angle) * r, yOffset, Math.sin(angle) * r));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, steps, tubeRadius, 6, false);
}

function createTorsionSpringGeometry(
  turns: number,
  rStart: number,
  rEnd: number,
  heightDelta: number,
  tubeRadius: number
): THREE.TubeGeometry {
  const pts: THREE.Vector3[] = [];
  const steps = 48;
  const totalAngle = turns * Math.PI * 2;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = t * totalAngle;
    const r = rStart + (rEnd - rStart) * t;
    const y = t * heightDelta;
    pts.push(new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, steps, tubeRadius, 6, false);
}

function createTridentArmGeometry(
  length: number,
  hubWidth: number,
  tipWidth: number,
  depth: number
): THREE.ExtrudeGeometry {
  // Runs from origin along +Y (which maps to -Z after rotateX(-PI/2))
  const shape = new THREE.Shape();
  shape.moveTo(-hubWidth * 0.5, 0);
  shape.lineTo(hubWidth * 0.5, 0);
  shape.lineTo(hubWidth * 0.36, length * 0.45);
  shape.lineTo(tipWidth * 0.5, length);
  shape.lineTo(-tipWidth * 0.5, length);
  shape.lineTo(-hubWidth * 0.36, length * 0.45);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 2,
    steps: 1,
  });
  geo.rotateX(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function createTurnedPinMesh(
  isBoundary: boolean,
  materials: HorologicalMaterials
): THREE.Group {
  const g = new THREE.Group();
  const hScale = isBoundary ? 1.0 : 0.66;
  const rScale = isBoundary ? 1.0 : 0.72;

  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.056 * rScale, 0.0),
    new THREE.Vector2(0.056 * rScale, 0.025 * hScale),
    new THREE.Vector2(0.042 * rScale, 0.042 * hScale),
    new THREE.Vector2(0.036 * rScale, 0.115 * hScale),
    new THREE.Vector2(0.044 * rScale, 0.132 * hScale),
    new THREE.Vector2(0.030 * rScale, 0.158 * hScale),
    new THREE.Vector2(0.0, 0.172 * hScale),
  ];

  const geo = new THREE.LatheGeometry(profile, 18);
  const mesh = new THREE.Mesh(
    geo,
    isBoundary ? materials.polishedGold : materials.smokedGold
  );
  mesh.userData.ownedGeo = geo;
  g.add(mesh);

  if (isBoundary) {
    const capGeo = new THREE.SphereGeometry(0.032, 12, 10);
    const cap = new THREE.Mesh(capGeo, materials.polishedGold);
    cap.position.y = 0.168;
    cap.userData.ownedGeo = capGeo;
    g.add(cap);
  }

  return g;
}

interface SectorEntry {
  group: THREE.Group;
  wedgeMesh: THREE.Mesh;
  wedgeMat: THREE.MeshPhysicalMaterial;
  baseColor: THREE.Color;
  labelMesh: THREE.Mesh | null;
  labelMat: THREE.MeshStandardMaterial | null;
  currentLift: number;
  currentDim: number;
}

export class HorologicalWheel {
  public readonly root = new THREE.Group();
  public readonly wheelGroup = new THREE.Group();
  public readonly gearGroup = new THREE.Group();
  public readonly crownGroup = new THREE.Group();
  public readonly pawlPivotGroup = new THREE.Group();
  public readonly labelLayer = new THREE.Group();

  private readonly sectorsGroup = new THREE.Group();
  private readonly dividersGroup = new THREE.Group();
  private readonly pinsGroup = new THREE.Group();
  private readonly intermediateGearGroup = new THREE.Group();
  private readonly balanceWheelGroup = new THREE.Group();
  private readonly escapeWheelGroup = new THREE.Group();
  private readonly palletForkGroup = new THREE.Group();
  private readonly materials: HorologicalMaterials;
  private hairspringMesh: THREE.Mesh | null = null;
  private pawlTorsionSpring: THREE.Mesh | null = null;

  private sectorEntries: SectorEntry[] = [];
  private pins: PinDefinition[] = [];
  private slots: SlotItem[] = [];
  private crownPressOffset = 0;
  private crownPressVel = 0;
  private winnerIndex: number | null = null;
  private lastEscapeBeat = -1;
  private labelTextureDisposers: Array<() => void> = [];

  private readonly staticGeometries: THREE.BufferGeometry[] = [];
  private readonly staticMaterials: THREE.Material[] = [];

  constructor(materials: HorologicalMaterials) {
    this.materials = materials;
    this.root.add(this.wheelGroup);
    this.wheelGroup.add(this.sectorsGroup);
    this.wheelGroup.add(this.dividersGroup);
    this.wheelGroup.add(this.pinsGroup);
    this.wheelGroup.add(this.labelLayer);

    this.buildLayer0Plinth();
    this.buildLayer1CaseAndRehaut();
    this.buildLayer3CenterCore();
    this.buildLayer4EscapementPawl();
    this.buildSapphireFresnelCap();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.staticGeometries.push(g);
    return g;
  }

  public getPins(): readonly PinDefinition[] {
    return this.pins;
  }

  public getSlotCount(): number {
    return this.slots.length;
  }

  public getCrownMeshes(): THREE.Object3D[] {
    return this.crownGroup.children;
  }

  public triggerCrownPress(): void {
    this.crownPressVel = -0.9;
  }

  public setWinnerIndex(index: number | null): void {
    this.winnerIndex = index;
  }

  private buildLayer0Plinth(): void {
    const plinthGeo = this.trackGeo(new THREE.PlaneGeometry(18, 18));
    const plinth = new THREE.Mesh(plinthGeo, this.materials.plinth);
    plinth.rotation.x = -Math.PI * 0.5;
    plinth.position.y = WHEEL_DIMENSIONS.plinthY;
    plinth.renderOrder = -2;
    this.root.add(plinth);

    // Baked radial contact shadow directly beneath the machined titanium case
    const shadowGeo = this.trackGeo(new THREE.PlaneGeometry(7.2, 7.2));
    const shadow = new THREE.Mesh(shadowGeo, this.materials.contactShadow);
    shadow.rotation.x = -Math.PI * 0.5;
    shadow.position.y = WHEEL_DIMENSIONS.plinthY + 0.004;
    shadow.renderOrder = -1;
    this.root.add(shadow);
  }

  private buildLayer1CaseAndRehaut(): void {
    // Stepped machined titanium outer case profile via LatheGeometry (96 radial segments)
    const caseProfile: THREE.Vector2[] = [
      new THREE.Vector2(0.0, -0.32),
      new THREE.Vector2(2.38, -0.32),
      new THREE.Vector2(2.50, -0.28),
      new THREE.Vector2(2.59, -0.20),
      new THREE.Vector2(2.61, -0.06),
      // Recessed flank groove
      new THREE.Vector2(2.54, -0.02),
      new THREE.Vector2(2.54, 0.08),
      new THREE.Vector2(2.61, 0.12),
      // Upper stepped chamfer lip
      new THREE.Vector2(2.56, 0.19),
      new THREE.Vector2(2.44, 0.22),
      new THREE.Vector2(2.34, 0.22),
      new THREE.Vector2(2.32, 0.17),
      // Inner well floor supporting dial, stepping down cleanly into the open-heart movement well
      new THREE.Vector2(2.12, -0.02),
      new THREE.Vector2(0.655, -0.02),
      new THREE.Vector2(0.642, -0.032),
      new THREE.Vector2(0.635, -0.095),
      new THREE.Vector2(0.0, -0.095),
    ];

    const caseGeo = this.trackGeo(new THREE.LatheGeometry(caseProfile, 96));
    caseGeo.computeVertexNormals();
    const caseMesh = new THREE.Mesh(caseGeo, this.materials.brushedTitanium);
    this.root.add(caseMesh);

    // Polished champagne-gold top bezel fillet ring
    const filletGeo = this.trackGeo(new THREE.TorusGeometry(2.39, 0.038, 16, 96));
    const fillet = new THREE.Mesh(filletGeo, this.materials.polishedGold);
    fillet.rotation.x = Math.PI * 0.5;
    fillet.position.y = 0.212;
    this.root.add(fillet);

    // Secondary lower satin gold trim ring framing the knurled band
    const lowerTrimGeo = this.trackGeo(new THREE.TorusGeometry(2.60, 0.016, 12, 96));
    const lowerTrim = new THREE.Mesh(lowerTrimGeo, this.materials.champagneGold);
    lowerTrim.rotation.x = Math.PI * 0.5;
    lowerTrim.position.y = -0.19;
    this.root.add(lowerTrim);

    // 72-Tooth Coin-Edge Knurling via InstancedMesh with chamfered trapezoidal flutes
    const toothCount = 72;
    const toothGeo = this.trackGeo(createChamferedKnurlGeometry(0.060, 0.034, 0.048, 0.236));
    const knurlMesh = new THREE.InstancedMesh(
      toothGeo,
      this.materials.brushedTitanium,
      toothCount
    );
    const dummy = new THREE.Object3D();
    for (let i = 0; i < toothCount; i++) {
      const a = (i / toothCount) * Math.PI * 2;
      dummy.position.set(
        Math.sin(a) * WHEEL_DIMENSIONS.knurlRadius,
        -0.02,
        -Math.cos(a) * WHEEL_DIMENSIONS.knurlRadius
      );
      dummy.rotation.set(0, -a, 0);
      dummy.updateMatrix();
      knurlMesh.setMatrixAt(i, dummy.matrix);
    }
    knurlMesh.instanceMatrix.needsUpdate = true;
    this.root.add(knurlMesh);

    // Sloped 45° inner obsidian rehaut ring (r = 2.12..2.34) with crisp 60-tick canvas texture
    const segs = 96;
    const rehautGeo = this.trackGeo(new THREE.BufferGeometry());
    const positions = new Float32Array((segs + 1) * 2 * 3);
    const uvs = new Float32Array((segs + 1) * 2 * 2);
    const indices: number[] = [];

    const rIn = WHEEL_DIMENSIONS.rehautInner;
    const rOut = WHEEL_DIMENSIONS.rehautOuter;
    const yIn = 0.02;
    const yOut = 0.205;

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const theta = u * Math.PI * 2;
      const s = Math.sin(theta);
      const c = -Math.cos(theta);

      const pBase = i * 6;
      positions[pBase] = s * rOut;
      positions[pBase + 1] = yOut;
      positions[pBase + 2] = c * rOut;
      positions[pBase + 3] = s * rIn;
      positions[pBase + 4] = yIn;
      positions[pBase + 5] = c * rIn;

      const uBase = i * 4;
      uvs[uBase] = u;
      uvs[uBase + 1] = 1;
      uvs[uBase + 2] = u;
      uvs[uBase + 3] = 0;

      if (i < segs) {
        const a = i * 2;
        const b = a + 1;
        const d = a + 2;
        const e = a + 3;
        indices.push(a, d, b, b, d, e);
      }
    }

    rehautGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    rehautGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    rehautGeo.setIndex(indices);
    rehautGeo.computeVertexNormals();
    const rehautMesh = new THREE.Mesh(rehautGeo, this.materials.obsidianRehaut);
    this.root.add(rehautMesh);

    // 60 Instanced 3D Chamfered Gold Rehaut Baton Markers (12 bold hour + 48 fine minute)
    const dr = rOut - rIn;
    const dy = yOut - yIn;
    const slopeLen = Math.hypot(dr, dy);
    const rMid = (rIn + rOut) * 0.5;
    const yMid = (yIn + yOut) * 0.5;

    const hourBatonGeo = this.trackGeo(
      createChamferedKnurlGeometry(0.032, 0.022, slopeLen * 0.68, 0.016)
    );
    const minuteBatonGeo = this.trackGeo(
      createChamferedKnurlGeometry(0.014, 0.010, slopeLen * 0.44, 0.011)
    );
    const hourBatons = new THREE.InstancedMesh(hourBatonGeo, this.materials.polishedGold, 12);
    const minuteBatons = new THREE.InstancedMesh(minuteBatonGeo, this.materials.champagneGold, 48);

    const bTangent = new THREE.Vector3();
    const bNormal = new THREE.Vector3();
    const bSlope = new THREE.Vector3();
    const bPos = new THREE.Vector3();
    const bMat = new THREE.Matrix4();
    let hourIdx = 0;
    let minIdx = 0;

    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const isHour = i % 5 === 0;
      const thicknessOffset = isHour ? 0.008 : 0.0055;

      bSlope.set(sa * (dr / slopeLen), dy / slopeLen, -ca * (dr / slopeLen));
      bNormal.set(-sa * (dy / slopeLen), dr / slopeLen, ca * (dy / slopeLen));
      bTangent.crossVectors(bNormal, bSlope).normalize();

      bPos.set(sa * rMid, yMid, -ca * rMid).addScaledVector(bNormal, thicknessOffset);
      bMat.makeBasis(bTangent, bNormal, bSlope);
      bMat.setPosition(bPos);

      if (isHour) {
        hourBatons.setMatrixAt(hourIdx++, bMat);
      } else {
        minuteBatons.setMatrixAt(minIdx++, bMat);
      }
    }
    hourBatons.instanceMatrix.needsUpdate = true;
    minuteBatons.instanceMatrix.needsUpdate = true;
    this.root.add(hourBatons, minuteBatons);

    // Inner recessed pin-track collar ring in dark titanium (sits under escapement pins)
    const trackGeo = this.trackGeo(
      new THREE.RingGeometry(WHEEL_DIMENSIONS.sectorOuter + 0.005, WHEEL_DIMENSIONS.rehautInner + 0.02, 72)
    );
    const trackMesh = new THREE.Mesh(trackGeo, this.materials.darkTitanium);
    trackMesh.rotation.x = -Math.PI * 0.5;
    trackMesh.position.y = 0.014;
    this.root.add(trackMesh);
  }

  private addSlottedBluedScrew(
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    radius: number,
    height: number,
    slotAngle: number
  ): void {
    const headGeo = this.trackGeo(new THREE.CylinderGeometry(radius, radius, height, 16));
    const head = new THREE.Mesh(headGeo, this.materials.bluedSteel);
    head.position.set(x, y, z);
    parent.add(head);

    const slotGeo = this.trackGeo(new THREE.BoxGeometry(radius * 1.85, height * 0.42, radius * 0.28));
    const slot = new THREE.Mesh(slotGeo, this.materials.darkTitanium);
    slot.position.set(x, y + height * 0.42, z);
    slot.rotation.y = slotAngle;
    parent.add(slot);
  }

  private addRubyChaton(
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    rubyRadius: number
  ): void {
    const chatonGeo = this.trackGeo(new THREE.TorusGeometry(rubyRadius * 1.24, rubyRadius * 0.28, 12, 24));
    const chaton = new THREE.Mesh(chatonGeo, this.materials.polishedGold);
    chaton.rotation.x = Math.PI * 0.5;
    chaton.position.set(x, y + rubyRadius * 0.14, z);
    parent.add(chaton);

    const rubyGeo = this.trackGeo(
      new THREE.SphereGeometry(rubyRadius, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.58)
    );
    const ruby = new THREE.Mesh(rubyGeo, this.materials.rubyJewel);
    ruby.position.set(x, y - rubyRadius * 0.04, z);
    ruby.scale.set(1, 0.72, 1);
    parent.add(ruby);
  }

  private buildLayer3CenterCore(): void {
    // 1. Sunken perlage movement well floor at y = -0.09 with dark beveled retaining wall
    const wellGeo = this.trackGeo(new THREE.CylinderGeometry(0.642, 0.642, 0.02, 64));
    const well = new THREE.Mesh(wellGeo, this.materials.perlageWell);
    well.position.y = -0.10; // top face sits at exact y = -0.09
    this.root.add(well);

    const wallProfile: THREE.Vector2[] = [
      new THREE.Vector2(0.618, -0.092),
      new THREE.Vector2(0.618, 0.068),
      new THREE.Vector2(0.632, 0.092),
      new THREE.Vector2(0.662, 0.092),
      new THREE.Vector2(0.662, -0.092),
    ];
    const wallGeo = this.trackGeo(new THREE.LatheGeometry(wallProfile, 72));
    wallGeo.computeVertexNormals();
    const wallMesh = new THREE.Mesh(wallGeo, this.materials.darkTitanium);
    this.root.add(wallMesh);

    // Outer satin gold retaining collar around the open-heart core
    const collarGeo = this.trackGeo(new THREE.TorusGeometry(0.652, 0.024, 14, 64));
    const collar = new THREE.Mesh(collarGeo, this.materials.champagneGold);
    collar.rotation.x = Math.PI * 0.5;
    collar.position.y = 0.095;
    this.root.add(collar);

    // 2a. Main spoked 28-tooth champagne-gold drive wheel (y = -0.02, -0.35 * wheelAngle)
    const driveGearGeo = this.trackGeo(createEscapementGearGeometry(28, 0.11, 0.505, 0.568, 0.026, 5));
    const driveGearMesh = new THREE.Mesh(driveGearGeo, this.materials.champagneGold);
    driveGearMesh.position.y = -0.02;
    this.gearGroup.add(driveGearMesh);

    const driveArborGeo = this.trackGeo(new THREE.CylinderGeometry(0.065, 0.075, 0.09, 20));
    const driveArbor = new THREE.Mesh(driveArborGeo, this.materials.brushedSteel);
    driveArbor.position.y = -0.02;
    this.gearGroup.add(driveArbor);

    const driveTrackGeo = this.trackGeo(new THREE.TorusGeometry(0.41, 0.011, 10, 56));
    const driveTrack = new THREE.Mesh(driveTrackGeo, this.materials.polishedGold);
    driveTrack.rotation.x = Math.PI * 0.5;
    driveTrack.position.y = 0.008;
    this.gearGroup.add(driveTrack);

    this.root.add(this.gearGroup);

    // 2b. Offset meshing 14-tooth brushed-steel intermediate pinion + gear
    //     pos (0.23, 0.025, 0.13), rotating at +0.92 * wheelAngle
    this.intermediateGearGroup.position.set(0.23, 0.025, 0.13);
    const interGearGeo = this.trackGeo(createEscapementGearGeometry(14, 0.036, 0.132, 0.165, 0.020, 4));
    const interGearMesh = new THREE.Mesh(interGearGeo, this.materials.brushedSteel);
    this.intermediateGearGroup.add(interGearMesh);

    const interPinionGeo = this.trackGeo(createEscapementGearGeometry(8, 0.018, 0.048, 0.068, 0.034, 0));
    const interPinionMesh = new THREE.Mesh(interPinionGeo, this.materials.smokedGold);
    interPinionMesh.position.y = -0.012;
    this.intermediateGearGroup.add(interPinionMesh);

    const interCapGeo = this.trackGeo(new THREE.CylinderGeometry(0.028, 0.032, 0.038, 16));
    const interCap = new THREE.Mesh(interCapGeo, this.materials.polishedGold);
    interCap.position.y = 0.016;
    this.intermediateGearGroup.add(interCap);

    this.root.add(this.intermediateGearGroup);

    // 2c. Living 4 Hz (28,800 vph) oscillating balance wheel with spiral hairspring
    //     pos (-0.17, 0.075, -0.09), r = 0.21
    this.balanceWheelGroup.position.set(-0.17, 0.075, -0.09);
    const balanceGeo = this.trackGeo(createBalanceWheelGeometry(0.21, 0.026, 0.015));
    const balanceMesh = new THREE.Mesh(balanceGeo, this.materials.brushedSteel);
    this.balanceWheelGroup.add(balanceMesh);

    // 8 tiny champagne-gold micro-poising weights around the balance wheel rim
    const poiseGeo = this.trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.018, 10));
    const poiseWeights = new THREE.InstancedMesh(poiseGeo, this.materials.polishedGold, 8);
    const pDummy = new THREE.Object3D();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      pDummy.position.set(Math.sin(a) * 0.214, 0.008, -Math.cos(a) * 0.214);
      pDummy.rotation.set(0, -a, Math.PI * 0.5);
      pDummy.updateMatrix();
      poiseWeights.setMatrixAt(i, pDummy.matrix);
    }
    poiseWeights.instanceMatrix.needsUpdate = true;
    this.balanceWheelGroup.add(poiseWeights);

    // Balance hub collet & pivot ruby jewel
    const colletGeo = this.trackGeo(new THREE.CylinderGeometry(0.032, 0.036, 0.028, 16));
    const collet = new THREE.Mesh(colletGeo, this.materials.polishedGold);
    collet.position.y = 0.014;
    this.balanceWheelGroup.add(collet);

    const balPivotRubyGeo = this.trackGeo(new THREE.SphereGeometry(0.018, 14, 10));
    const balPivotRuby = new THREE.Mesh(balPivotRubyGeo, this.materials.rubyJewel);
    balPivotRuby.position.y = 0.028;
    balPivotRuby.scale.set(1, 0.65, 1);
    this.balanceWheelGroup.add(balPivotRuby);

    // Visible 4.5-turn Archimedes spiral hairspring breathing in sync with oscillation
    const hairspringGeo = this.trackGeo(
      createSpiralHairspringGeometry(4.5, 0.028, 0.142, 0.0042, 0.022)
    );
    this.hairspringMesh = new THREE.Mesh(hairspringGeo, this.materials.hairspringSteel);
    this.balanceWheelGroup.add(this.hairspringMesh);

    this.root.add(this.balanceWheelGroup);

    // 2d. Stepping 12-tooth Swiss escape wheel
    //     pos (0.14, 0.052, -0.17), r = 0.125
    this.escapeWheelGroup.position.set(0.14, 0.052, -0.17);
    const escapeGeo = this.trackGeo(
      createSwissEscapeWheelGeometry(12, 0.022, 0.092, 0.125, 0.016)
    );
    const escapeMesh = new THREE.Mesh(escapeGeo, this.materials.polishedGold);
    this.escapeWheelGroup.add(escapeMesh);

    const escapeArborGeo = this.trackGeo(new THREE.CylinderGeometry(0.022, 0.026, 0.052, 14));
    const escapeArbor = new THREE.Mesh(escapeArborGeo, this.materials.brushedSteel);
    escapeArbor.position.y = -0.004;
    this.escapeWheelGroup.add(escapeArbor);

    this.root.add(this.escapeWheelGroup);

    // 2e. Rocking Swiss lever ruby pallet fork synced to 4 Hz balance wheel & escape wheel
    this.palletForkGroup.position.set(-0.005, 0.058, -0.145);
    const forkShape = new THREE.Shape();
    // Anchor body spanning from balance impulse side (-0.075) to escape wheel horns (+0.075)
    forkShape.moveTo(-0.088, -0.012);
    forkShape.lineTo(-0.045, -0.016);
    forkShape.lineTo(0.0, -0.022);
    forkShape.lineTo(0.055, -0.062);
    forkShape.lineTo(0.082, -0.058);
    forkShape.lineTo(0.074, -0.042);
    forkShape.lineTo(0.026, 0.0);
    forkShape.lineTo(0.074, 0.042);
    forkShape.lineTo(0.082, 0.058);
    forkShape.lineTo(0.055, 0.062);
    forkShape.lineTo(0.0, 0.022);
    forkShape.lineTo(-0.045, 0.016);
    forkShape.lineTo(-0.088, 0.012);
    forkShape.closePath();

    const forkGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(forkShape, {
        depth: 0.014,
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.002,
        bevelSegments: 1,
      })
    );
    forkGeo.rotateX(-Math.PI * 0.5);
    forkGeo.computeVertexNormals();
    const forkMesh = new THREE.Mesh(forkGeo, this.materials.brushedSteel);
    this.palletForkGroup.add(forkMesh);

    // Entry & exit synthetic ruby pallet stones seated at the anchor horns
    const stoneGeo = this.trackGeo(new THREE.BoxGeometry(0.028, 0.018, 0.012));
    const entryStone = new THREE.Mesh(stoneGeo, this.materials.rubyJewel);
    entryStone.position.set(0.076, 0.008, -0.049);
    entryStone.rotation.y = 0.58;
    const exitStone = new THREE.Mesh(stoneGeo, this.materials.rubyJewel);
    exitStone.position.set(0.076, 0.008, 0.049);
    exitStone.rotation.y = -0.58;
    this.palletForkGroup.add(entryStone, exitStone);

    // Tiny gold pivot collar at pallet fork center
    const forkPivotGeo = this.trackGeo(new THREE.CylinderGeometry(0.016, 0.018, 0.024, 14));
    const forkPivot = new THREE.Mesh(forkPivotGeo, this.materials.polishedGold);
    forkPivot.position.y = 0.008;
    this.palletForkGroup.add(forkPivot);
    this.root.add(this.palletForkGroup);

    // 3. Open-heart chamfered titanium + polished-gold viewing bezel & sculpted trident bridge
    //    Mount on crownGroup so tapping the center depresses the bezel ring & spins the wheel
    this.crownGroup.position.y = 0;

    // Open-heart chamfered viewing bezel (r = 0.44..0.50, y = 0.132..0.178)
    const bezelProfile: THREE.Vector2[] = [
      new THREE.Vector2(0.442, 0.132),
      new THREE.Vector2(0.498, 0.132),
      new THREE.Vector2(0.504, 0.145),
      new THREE.Vector2(0.498, 0.168),
      new THREE.Vector2(0.482, 0.178),
      new THREE.Vector2(0.452, 0.178),
      new THREE.Vector2(0.442, 0.166),
      new THREE.Vector2(0.442, 0.132),
    ];
    const bezelGeo = this.trackGeo(new THREE.LatheGeometry(bezelProfile, 64));
    bezelGeo.computeVertexNormals();
    const bezelMesh = new THREE.Mesh(bezelGeo, this.materials.brushedTitanium);
    this.crownGroup.add(bezelMesh);

    const bezelLipGeo = this.trackGeo(new THREE.TorusGeometry(0.466, 0.012, 12, 64));
    const bezelLip = new THREE.Mesh(bezelLipGeo, this.materials.polishedGold);
    bezelLip.rotation.x = Math.PI * 0.5;
    bezelLip.position.y = 0.180;
    this.crownGroup.add(bezelLip);

    // 24 chamfered trapezoidal crown knurling flutes around outer viewing bezel wall (r = 0.504)
    const knurlGeo = this.trackGeo(createChamferedKnurlGeometry(0.036, 0.018, 0.022, 0.030));
    const crownKnurl = new THREE.InstancedMesh(knurlGeo, this.materials.champagneGold, 24);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      dummy.position.set(Math.sin(a) * 0.506, 0.152, -Math.cos(a) * 0.506);
      dummy.rotation.set(0, -a, 0);
      dummy.updateMatrix();
      crownKnurl.setMatrixAt(i, dummy.matrix);
    }
    crownKnurl.instanceMatrix.needsUpdate = true;
    this.crownGroup.add(crownKnurl);

    // Sculpted beveled Y/trident skeleton bridge with 3 open-sightline arms
    // Finished in procedural Cotes de Geneve contrasting against sunken circular perlage
    const bridgeY = 0.148;
    const hubRingGeo = this.trackGeo(new THREE.TorusGeometry(0.072, 0.020, 12, 32));
    const hubRing = new THREE.Mesh(hubRingGeo, this.materials.genevaBridge);
    hubRing.rotation.x = Math.PI * 0.5;
    hubRing.position.y = bridgeY + 0.01;
    this.crownGroup.add(hubRing);

    const bridgeTargets: Array<{ x: number; z: number; hasJewel: boolean; jewelDist: number }> = [
      { x: -0.17, z: -0.09, hasJewel: true, jewelDist: Math.hypot(-0.17, -0.09) },
      { x: 0.14, z: -0.17, hasJewel: true, jewelDist: Math.hypot(0.14, -0.17) },
      { x: 0.0, z: 0.455, hasJewel: false, jewelDist: 0 },
    ];

    const armGeo = this.trackGeo(createTridentArmGeometry(0.455, 0.078, 0.064, 0.022));
    for (const target of bridgeTargets) {
      const armAngle = Math.atan2(target.x, -target.z);
      const arm = new THREE.Mesh(armGeo, this.materials.genevaBridge);
      arm.position.set(0, bridgeY, 0);
      arm.rotation.y = -armAngle;
      this.crownGroup.add(arm);

      // Slim polished gold top chamfer fillet spine on each trident arm
      const spineGeo = this.trackGeo(createTridentArmGeometry(0.448, 0.028, 0.022, 0.008));
      const spine = new THREE.Mesh(spineGeo, this.materials.polishedGold);
      spine.position.set(0, bridgeY + 0.022, 0);
      spine.rotation.y = -armAngle;
      this.crownGroup.add(spine);

      if (target.hasJewel) {
        const jx = Math.sin(armAngle) * target.jewelDist;
        const jz = -Math.cos(armAngle) * target.jewelDist;
        this.addRubyChaton(this.crownGroup, jx, bridgeY + 0.024, jz, 0.036);
      }
    }

    // Center main ruby jewel chaton (3rd ruby chaton on the trident bridge)
    this.addRubyChaton(this.crownGroup, 0, bridgeY + 0.024, 0, 0.052);

    // 6 Blued-steel slotted micro-screws framing the viewing bezel & bridge feet
    const screwAngles = [
      Math.atan2(-0.17, 0.09) - 0.14,
      Math.atan2(-0.17, 0.09) + 0.14,
      Math.atan2(0.14, 0.17) - 0.14,
      Math.atan2(0.14, 0.17) + 0.14,
      Math.PI - 0.15,
      Math.PI + 0.15,
    ];
    for (let i = 0; i < screwAngles.length; i++) {
      const sa = screwAngles[i];
      this.addSlottedBluedScrew(
        this.crownGroup,
        Math.sin(sa) * 0.47,
        0.184,
        -Math.cos(sa) * 0.47,
        0.020,
        0.012,
        sa * 1.4 + i * 0.7
      );
    }

    // Invisible generous hit-target cylinder so tapping the center still depresses & spins
    const hitGeo = this.trackGeo(new THREE.CylinderGeometry(0.55, 0.55, 0.26, 24));
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    this.staticMaterials.push(hitMat);
    const hitMesh = new THREE.Mesh(hitGeo, hitMat);
    hitMesh.position.y = 0.13;
    hitMesh.userData.isCrownHit = true;
    this.crownGroup.add(hitMesh);

    this.root.add(this.crownGroup);
  }

  private buildLayer4EscapementPawl(): void {
    // Stationary sculpted beveled horological anchor bridge at exact 12 o'clock (-Z)
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(0, 0.185, -2.47);

    // Chamfered shouldered titanium bridge plate
    const bridgeShape = new THREE.Shape();
    bridgeShape.moveTo(-0.26, -0.15);
    bridgeShape.lineTo(-0.29, -0.06);
    bridgeShape.lineTo(-0.24, 0.11);
    bridgeShape.lineTo(-0.15, 0.20);
    bridgeShape.lineTo(0.15, 0.20);
    bridgeShape.lineTo(0.24, 0.11);
    bridgeShape.lineTo(0.29, -0.06);
    bridgeShape.lineTo(0.26, -0.15);
    bridgeShape.lineTo(0.12, -0.21);
    bridgeShape.lineTo(-0.12, -0.21);
    bridgeShape.closePath();

    const baseGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(bridgeShape, {
        depth: 0.068,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.012,
        bevelSegments: 2,
      })
    );
    baseGeo.rotateX(-Math.PI * 0.5);
    baseGeo.computeVertexNormals();
    const base = new THREE.Mesh(baseGeo, this.materials.brushedTitanium);
    bridgeGroup.add(base);

    // Recessed polished champagne-gold inlay plate crowning the bridge shoulders
    const inlayShape = new THREE.Shape();
    inlayShape.moveTo(-0.20, -0.10);
    inlayShape.lineTo(-0.21, -0.02);
    inlayShape.lineTo(-0.17, 0.09);
    inlayShape.lineTo(-0.10, 0.145);
    inlayShape.lineTo(0.10, 0.145);
    inlayShape.lineTo(0.17, 0.09);
    inlayShape.lineTo(0.21, -0.02);
    inlayShape.lineTo(0.20, -0.10);
    inlayShape.lineTo(0.08, -0.145);
    inlayShape.lineTo(-0.08, -0.145);
    inlayShape.closePath();

    const inlayGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(inlayShape, {
        depth: 0.016,
        bevelEnabled: true,
        bevelThickness: 0.005,
        bevelSize: 0.005,
        bevelSegments: 2,
      })
    );
    inlayGeo.rotateX(-Math.PI * 0.5);
    inlayGeo.computeVertexNormals();
    const inlay = new THREE.Mesh(inlayGeo, this.materials.champagneGold);
    inlay.position.y = 0.068;
    bridgeGroup.add(inlay);

    // Two slotted blued-steel retaining screws anchoring the bridge shoulders
    this.addSlottedBluedScrew(bridgeGroup, -0.145, 0.088, -0.02, 0.032, 0.020, 0.42);
    this.addSlottedBluedScrew(bridgeGroup, 0.145, 0.088, -0.02, 0.032, 0.020, -0.35);

    this.root.add(bridgeGroup);

    // Pivoting escapement pawl arm mounted at exact (0, 0.26, -2.28)
    this.pawlPivotGroup.position.set(0, WHEEL_DIMENSIONS.pawlPivotY, WHEEL_DIMENSIONS.pawlPivotZ);

    // Coiled champagne-gold torsion return spring around the ruby pivot bearing
    const torsionGeo = this.trackGeo(
      createTorsionSpringGeometry(2.35, 0.086, 0.146, 0.022, 0.006)
    );
    this.pawlTorsionSpring = new THREE.Mesh(torsionGeo, this.materials.polishedGold);
    this.pawlTorsionSpring.position.y = -0.008;
    this.pawlPivotGroup.add(this.pawlTorsionSpring);

    // Ruby jewel pivot bearing + gold chaton + slotted blued-steel retaining screw
    const pivotHousingGeo = this.trackGeo(new THREE.CylinderGeometry(0.098, 0.108, 0.056, 28));
    const pivotHousing = new THREE.Mesh(pivotHousingGeo, this.materials.polishedGold);
    this.pawlPivotGroup.add(pivotHousing);

    const pivotRubyGeo = this.trackGeo(new THREE.CylinderGeometry(0.056, 0.056, 0.066, 24));
    const pivotRuby = new THREE.Mesh(pivotRubyGeo, this.materials.rubyJewel);
    pivotRuby.position.y = 0.008;
    this.pawlPivotGroup.add(pivotRuby);

    this.addSlottedBluedScrew(this.pawlPivotGroup, 0, 0.044, 0, 0.022, 0.016, 0.78);

    // Sculpted polished gold anchor fork pointing toward +Z (over pin ring at z = -2.15)
    const armShape = new THREE.Shape();
    armShape.moveTo(-0.072, 0.0);
    armShape.lineTo(0.072, 0.0);
    armShape.lineTo(0.048, 0.105);
    // Forked anchor jaws cradling the ruby pallet stone
    armShape.lineTo(0.056, 0.185);
    armShape.lineTo(0.030, 0.215);
    armShape.lineTo(0.018, 0.165);
    armShape.lineTo(0.0, 0.155);
    armShape.lineTo(-0.018, 0.165);
    armShape.lineTo(-0.030, 0.215);
    armShape.lineTo(-0.056, 0.185);
    armShape.lineTo(-0.048, 0.105);
    armShape.closePath();

    const armGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(armShape, {
        depth: 0.034,
        bevelEnabled: true,
        bevelThickness: 0.007,
        bevelSize: 0.005,
        bevelSegments: 2,
      })
    );
    // Rotate so +Y of shape points along +Z toward dial center
    armGeo.rotateX(Math.PI * 0.5);
    armGeo.computeVertexNormals();
    const armMesh = new THREE.Mesh(armGeo, this.materials.polishedGold);
    armMesh.position.y = 0.020;
    this.pawlPivotGroup.add(armMesh);

    // Delicate flanking polished gold index needle projecting over the dial edge
    const needleShape = new THREE.Shape();
    needleShape.moveTo(-0.022, 0.16);
    needleShape.lineTo(0.022, 0.16);
    needleShape.lineTo(0.008, 0.34);
    needleShape.lineTo(0.0, 0.385);
    needleShape.lineTo(-0.008, 0.34);
    needleShape.closePath();

    const needleGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(needleShape, {
        depth: 0.016,
        bevelEnabled: true,
        bevelThickness: 0.004,
        bevelSize: 0.003,
        bevelSegments: 1,
      })
    );
    needleGeo.rotateX(Math.PI * 0.5);
    needleGeo.computeVertexNormals();
    const needle = new THREE.Mesh(needleGeo, this.materials.polishedGold);
    needle.position.y = 0.018;
    this.pawlPivotGroup.add(needle);

    // Faceted chisel-cut ruby pallet stone seated inside the anchor fork engaging the rim pins
    const palletShape = new THREE.Shape();
    palletShape.moveTo(-0.024, 0.0);
    palletShape.lineTo(0.024, 0.0);
    palletShape.lineTo(0.018, -0.105);
    palletShape.lineTo(0.0, -0.132);
    palletShape.lineTo(-0.018, -0.105);
    palletShape.closePath();

    const palletGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(palletShape, {
        depth: 0.036,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.005,
        bevelSegments: 1,
      })
    );
    palletGeo.translate(0, 0, -0.018);
    palletGeo.computeVertexNormals();
    const pallet = new THREE.Mesh(palletGeo, this.materials.rubyJewel);
    pallet.position.set(0, 0.016, 0.140);
    this.pawlPivotGroup.add(pallet);

    this.root.add(this.pawlPivotGroup);
  }

  private buildSapphireFresnelCap(): void {
    // Ultra-thin gently domed mesh using custom Fresnel shader (NO transmission pass)
    const R = WHEEL_DIMENSIONS.rehautOuter + 0.01;
    const domeGeo = this.trackGeo(new THREE.CircleGeometry(R, 72));
    // Push vertices smoothly into a subtle convex sapphire dome
    const pos = domeGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const rNorm = Math.min(1, Math.sqrt(x * x + y * y) / R);
      const zDome = (1 - rNorm * rNorm) * 0.14;
      pos.setZ(i, zDome);
    }
    domeGeo.rotateX(-Math.PI * 0.5);
    domeGeo.computeVertexNormals();

    const dome = new THREE.Mesh(domeGeo, this.materials.sapphireSheen);
    dome.position.y = 0.21;
    dome.renderOrder = 10;
    this.root.add(dome);
  }

  private clearDynamicSectors(): void {
    for (const disposeFn of this.labelTextureDisposers) disposeFn();
    this.labelTextureDisposers = [];

    for (const entry of this.sectorEntries) {
      entry.wedgeMesh.geometry.dispose();
      entry.wedgeMat.dispose();
      if (entry.labelMesh) {
        entry.labelMesh.geometry.dispose();
      }
      if (entry.labelMat) {
        entry.labelMat.dispose();
      }
    }
    this.sectorEntries = [];
    this.sectorsGroup.clear();
    this.labelLayer.clear();

    this.dividersGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });
    this.dividersGroup.clear();

    this.pinsGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.userData.ownedGeo instanceof THREE.BufferGeometry) {
        obj.userData.ownedGeo.dispose();
      }
    });
    this.pinsGroup.clear();
  }

  public rebuildSectors(
    slots: readonly SlotItem[],
    labelBuilder?: (slots: readonly SlotItem[]) => {
      mesh: THREE.Mesh;
      dispose: () => void;
    }[]
  ): PinDefinition[] {
    this.clearDynamicSectors();
    this.slots = slots.map((s) => ({ ...s }));
    this.winnerIndex = null;

    const N = slots.length;
    const step = (Math.PI * 2) / N;

    const builtLabels = labelBuilder ? labelBuilder(this.slots) : null;
    if (builtLabels) {
      this.labelTextureDisposers = builtLabels.map((b) => b.dispose);
    }

    for (let i = 0; i < N; i++) {
      const slot = slots[i];
      const thetaStart = i * step;
      const thetaEnd = (i + 1) * step;

      const entryGroup = new THREE.Group();
      const wedgeGeo = createWedgeGeometry(
        thetaStart,
        thetaEnd,
        WHEEL_DIMENSIONS.sectorInner,
        WHEEL_DIMENSIONS.sectorOuter,
        0.048,
        0.015
      );
      const baseColor = new THREE.Color(slot.color);
      const wedgeMat = this.materials.createEnamelMaterial(slot.color);
      const wedgeMesh = new THREE.Mesh(wedgeGeo, wedgeMat);
      wedgeMesh.position.y = 0.004;
      entryGroup.add(wedgeMesh);

      let labelMesh: THREE.Mesh | null = null;
      let labelMat: THREE.MeshStandardMaterial | null = null;
      if (builtLabels && builtLabels[i]) {
        labelMesh = builtLabels[i].mesh;
        if (labelMesh.material instanceof THREE.MeshStandardMaterial) {
          labelMat = labelMesh.material;
        }
        entryGroup.add(labelMesh);
      }

      this.sectorsGroup.add(entryGroup);
      this.sectorEntries.push({
        group: entryGroup,
        wedgeMesh,
        wedgeMat,
        baseColor,
        labelMesh,
        labelMat,
        currentLift: 0,
        currentDim: 1,
      });

      // 3D tapered champagne-gold divider separating sector boundary at thetaStart
      const divGeo = createTaperedDividerGeometry(
        WHEEL_DIMENSIONS.sectorInner,
        WHEEL_DIMENSIONS.sectorOuter + 0.02,
        0.056,
        0.022,
        0.082
      );
      const divMesh = new THREE.Mesh(divGeo, this.materials.champagneGold);
      divMesh.position.y = 0.005;
      divMesh.rotation.y = -thetaStart;
      this.dividersGroup.add(divMesh);
    }

    // Escapement pins per SPEC 4.3:
    // 1 bold primary pin at each divider + sub-pins (3 when N<=3, 2 when N=4..5, 1 when N>=6)
    const subPinsPerSector = N <= 3 ? 3 : N <= 5 ? 2 : 1;
    const totalSubDivs = subPinsPerSector + 1;
    this.pins = [];

    for (let i = 0; i < N; i++) {
      const sectorStart = i * step;
      for (let j = 0; j < totalSubDivs; j++) {
        const isBoundary = j === 0;
        const angle = sectorStart + (j / totalSubDivs) * step;
        this.pins.push({ angle, isBoundary });

        const pinGroup = createTurnedPinMesh(isBoundary, this.materials);
        pinGroup.position.set(
          Math.sin(angle) * WHEEL_DIMENSIONS.pinRadius,
          0.015,
          -Math.cos(angle) * WHEEL_DIMENSIONS.pinRadius
        );
        this.pinsGroup.add(pinGroup);
      }
    }

    return this.pins;
  }

  public getWinnerWorldAngle(winnerIndex: number, wheelAngle: number): number {
    const N = Math.max(1, this.slots.length);
    const step = (Math.PI * 2) / N;
    const localCenter = (winnerIndex + 0.5) * step;
    return localCenter - wheelAngle;
  }

  /**
   * Drives the living 4 Hz (28,800 vph) open-heart balance wheel, breathing Archimedes
   * spiral hairspring, and damped 8-beat/sec Swiss escape wheel.
   * Returns true when a fresh 8-beat/sec escapement tick occurred.
   */
  public updateMechanicalHeartbeat(
    dt: number,
    elapsedSec: number,
    alive: boolean
  ): boolean {
    if (!alive || dt <= 0) return false;

    const phase = elapsedSec * Math.PI * 2 * 4.0;
    const osc = Math.sin(phase);
    this.balanceWheelGroup.rotation.y = osc * 0.52;

    if (this.hairspringMesh) {
      const breathe = 1.0 + osc * 0.045;
      this.hairspringMesh.scale.set(breathe, 1.0, breathe);
    }

    // Rocking ruby pallet fork snaps between banking pins in sync with balance zero-crossings
    this.palletForkGroup.rotation.y = Math.tanh(osc * 3.8) * 0.22;

    // 8 beats/sec synced to balance wheel zero-crossings
    const beatFloat = elapsedSec * 8.0;
    const beatIndex = Math.floor(beatFloat);
    const frac = beatFloat - beatIndex;
    const damped = 1 - Math.exp(-frac * 18) * Math.cos(frac * 14);
    const stepRad = (Math.PI * 2) / 24;
    this.escapeWheelGroup.rotation.y =
      -(beatIndex + THREE.MathUtils.clamp(damped, 0, 1.06)) * stepRad;

    const beatTriggered = beatIndex !== this.lastEscapeBeat;
    this.lastEscapeBeat = beatIndex;
    return beatTriggered;
  }

  /**
   * Updates wheel rotation, counter-rotating gears, pawl deflection, torsion spring flex,
   * crown press, and winning sector elevation/emphasis. Returns true if any spring is still settling.
   */
  public updateVisuals(
    dt: number,
    wheelAngle: number,
    pawlAngleRad: number
  ): boolean {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    this.wheelGroup.rotation.y = wheelAngle;
    this.gearGroup.rotation.y = -0.35 * wheelAngle;
    this.intermediateGearGroup.rotation.y = 0.92 * wheelAngle;
    const clampedPawl = THREE.MathUtils.clamp(pawlAngleRad, -0.4189, 0.4189);
    this.pawlPivotGroup.rotation.y = clampedPawl;

    if (this.pawlTorsionSpring) {
      this.pawlTorsionSpring.rotation.y = clampedPawl * 0.62;
      const flex = 1 + Math.abs(clampedPawl) * 0.28;
      this.pawlTorsionSpring.scale.set(flex, 1, flex);
    }

    // Crown tap spring bounce (-0.036 Y max depression clears balance wheel & hairspring)
    const kCrown = 220;
    const dCrown = 22;
    const accel = -kCrown * this.crownPressOffset - dCrown * this.crownPressVel;
    this.crownPressVel += accel * safeDt;
    this.crownPressOffset += this.crownPressVel * safeDt;
    this.crownPressOffset = THREE.MathUtils.clamp(this.crownPressOffset, -0.036, 0.010);
    this.crownGroup.position.y = this.crownPressOffset;

    let animating =
      Math.abs(this.crownPressOffset) > 0.0005 || Math.abs(this.crownPressVel) > 0.005;

    // Winning sector subtle elevation (+0.025 Y), gentle boost (1.05), non-winners softened to 0.88 (labels >= 0.92)
    const hasWinner = this.winnerIndex !== null;
    const kSpring = 1 - Math.exp(-8.0 * safeDt);
    for (let i = 0; i < this.sectorEntries.length; i++) {
      const entry = this.sectorEntries[i];
      const isWinner = hasWinner && i === this.winnerIndex;
      const targetLift = isWinner ? 0.025 : 0;
      const targetDim = !hasWinner ? 1.0 : isWinner ? 1.05 : 0.88;

      const dLift = targetLift - entry.currentLift;
      const dDim = targetDim - entry.currentDim;
      if (Math.abs(dLift) > 0.0003 || Math.abs(dDim) > 0.002) {
        animating = true;
      }

      entry.currentLift += dLift * kSpring;
      entry.currentDim += dDim * kSpring;
      entry.group.position.y = entry.currentLift;
      entry.wedgeMat.color.copy(entry.baseColor).multiplyScalar(entry.currentDim);

      if (entry.labelMat) {
        const textBrightness = !hasWinner ? 1.0 : isWinner ? 1.05 : 0.92;
        entry.labelMat.color.setScalar(textBrightness);
        entry.labelMat.emissiveIntensity = !hasWinner ? 0.08 : isWinner ? 0.14 : 0.05;
      }
    }

    return animating;
  }

  public dispose(): void {
    this.clearDynamicSectors();
    for (const g of this.staticGeometries) g.dispose();
    for (const m of this.staticMaterials) m.dispose();
  }
}
