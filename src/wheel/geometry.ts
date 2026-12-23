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

function createEscapementGearGeometry(
  teethCount: number,
  innerRadius: number,
  rootRadius: number,
  tipRadius: number,
  depth: number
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

  const spokeCount = 5;
  for (let s = 0; s < spokeCount; s++) {
    const sa = (s / spokeCount) * Math.PI * 2;
    const sStart = sa + 0.16;
    const sEnd = sa + (Math.PI * 2) / spokeCount - 0.16;
    const hole = new THREE.Path();
    hole.absarc(0, 0, rootRadius * 0.80, sStart, sEnd, false);
    hole.absarc(0, 0, innerRadius * 1.48, sEnd, sStart, true);
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 1,
    curveSegments: 8,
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
  labelMat: THREE.MeshBasicMaterial | null;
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
  private readonly materials: HorologicalMaterials;

  private sectorEntries: SectorEntry[] = [];
  private pins: PinDefinition[] = [];
  private slots: SlotItem[] = [];
  private crownPressOffset = 0;
  private crownPressVel = 0;
  private winnerIndex: number | null = null;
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
      // Inner well floor supporting dial
      new THREE.Vector2(2.12, -0.02),
      new THREE.Vector2(0.0, -0.02),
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

    // 72-Tooth Coin-Edge Knurling via InstancedMesh around outer case wall (radius = 2.63)
    const toothCount = 72;
    const toothGeo = this.trackGeo(new THREE.BoxGeometry(0.052, 0.25, 0.044));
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

    // Inner recessed pin-track collar ring in dark titanium (sits under escapement pins)
    const trackGeo = this.trackGeo(
      new THREE.RingGeometry(WHEEL_DIMENSIONS.sectorOuter + 0.005, WHEEL_DIMENSIONS.rehautInner + 0.02, 72)
    );
    const trackMesh = new THREE.Mesh(trackGeo, this.materials.darkTitanium);
    trackMesh.rotation.x = -Math.PI * 0.5;
    trackMesh.position.y = 0.014;
    this.root.add(trackMesh);
  }

  private buildLayer3CenterCore(): void {
    // Recessed dark metallic well (r = 0.64) with perlage graining
    const wellGeo = this.trackGeo(new THREE.CylinderGeometry(0.645, 0.645, 0.04, 64));
    const well = new THREE.Mesh(wellGeo, this.materials.perlageWell);
    well.position.y = 0.02;
    this.root.add(well);

    // Outer satin gold retaining collar around the open-heart core
    const collarGeo = this.trackGeo(new THREE.TorusGeometry(0.652, 0.024, 14, 64));
    const collar = new THREE.Mesh(collarGeo, this.materials.champagneGold);
    collar.rotation.x = Math.PI * 0.5;
    collar.position.y = 0.095;
    this.root.add(collar);

    // Counter-rotating 24-tooth mechanical escapement gear (-0.35x wheel delta)
    const gearGeo = this.trackGeo(createEscapementGearGeometry(24, 0.14, 0.50, 0.575, 0.028));
    const gearMesh = new THREE.Mesh(gearGeo, this.materials.champagneGold);
    gearMesh.position.y = 0.052;
    this.gearGroup.add(gearMesh);

    // Inner steel balance ring accent
    const balGeo = this.trackGeo(new THREE.TorusGeometry(0.41, 0.012, 10, 48));
    const balRing = new THREE.Mesh(balGeo, this.materials.polishedGold);
    balRing.rotation.x = Math.PI * 0.5;
    balRing.position.y = 0.088;
    this.gearGroup.add(balRing);

    this.root.add(this.gearGroup);

    // Clickable stepped center crown cap (spring depresses -0.04 Y when tapped)
    this.crownGroup.position.y = 0;

    const crownBaseGeo = this.trackGeo(new THREE.CylinderGeometry(0.32, 0.36, 0.095, 48));
    const crownBase = new THREE.Mesh(crownBaseGeo, this.materials.brushedTitanium);
    crownBase.position.y = 0.125;
    this.crownGroup.add(crownBase);

    const crownBezelGeo = this.trackGeo(new THREE.TorusGeometry(0.315, 0.018, 12, 48));
    const crownBezel = new THREE.Mesh(crownBezelGeo, this.materials.polishedGold);
    crownBezel.rotation.x = Math.PI * 0.5;
    crownBezel.position.y = 0.172;
    this.crownGroup.add(crownBezel);

    // Tiny crown rim knurling ticks (24 flutes)
    const knurlGeo = this.trackGeo(new THREE.BoxGeometry(0.022, 0.068, 0.018));
    const crownKnurl = new THREE.InstancedMesh(knurlGeo, this.materials.champagneGold, 24);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      dummy.position.set(Math.sin(a) * 0.34, 0.128, -Math.cos(a) * 0.34);
      dummy.rotation.set(0, -a, 0);
      dummy.updateMatrix();
      crownKnurl.setMatrixAt(i, dummy.matrix);
    }
    crownKnurl.instanceMatrix.needsUpdate = true;
    this.crownGroup.add(crownKnurl);

    // Gold ruby chaton collar + recessed ruby jewel bearing
    const chatonGeo = this.trackGeo(new THREE.TorusGeometry(0.115, 0.020, 14, 32));
    const chaton = new THREE.Mesh(chatonGeo, this.materials.polishedGold);
    chaton.rotation.x = Math.PI * 0.5;
    chaton.position.y = 0.19;
    this.crownGroup.add(chaton);

    const rubyGeo = this.trackGeo(new THREE.SphereGeometry(0.105, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55));
    const ruby = new THREE.Mesh(rubyGeo, this.materials.rubyJewel);
    ruby.position.y = 0.168;
    ruby.scale.set(1, 0.65, 1);
    this.crownGroup.add(ruby);

    // 6 Blued steel slotted micro-screws around center crown bridge
    const screwHeadGeo = this.trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.016, 16));
    const slotGeo = this.trackGeo(new THREE.BoxGeometry(0.044, 0.008, 0.006));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const sx = Math.sin(a) * 0.225;
      const sz = -Math.cos(a) * 0.225;

      const screw = new THREE.Mesh(screwHeadGeo, this.materials.bluedSteel);
      screw.position.set(sx, 0.178, sz);
      this.crownGroup.add(screw);

      const slot = new THREE.Mesh(slotGeo, this.materials.darkTitanium);
      slot.position.set(sx, 0.185, sz);
      slot.rotation.y = a * 1.7 + 0.4;
      this.crownGroup.add(slot);
    }

    // Invisible generous hit-target disc for easy mobile crown tap raycasting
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
    // Stationary outer anchor bridge anchored to case at exact 12 o'clock (-Z)
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(0, 0.20, -2.50);

    const baseGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.12, 0.44));
    const base = new THREE.Mesh(baseGeo, this.materials.brushedTitanium);
    base.position.set(0, 0.0, 0.02);
    bridgeGroup.add(base);

    const bevelGeo = this.trackGeo(new THREE.BoxGeometry(0.36, 0.032, 0.34));
    const bevel = new THREE.Mesh(bevelGeo, this.materials.champagneGold);
    bevel.position.set(0, 0.068, 0.02);
    bridgeGroup.add(bevel);

    // Dual flanking titanium retaining screws
    const boltGeo = this.trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.03, 16));
    for (const side of [-1, 1]) {
      const bolt = new THREE.Mesh(boltGeo, this.materials.polishedGold);
      bolt.position.set(side * 0.15, 0.072, -0.09);
      bridgeGroup.add(bolt);
    }

    this.root.add(bridgeGroup);

    // Pivoting escapement pawl arm mounted at exact (0, 0.26, -2.28)
    this.pawlPivotGroup.position.set(0, WHEEL_DIMENSIONS.pawlPivotY, WHEEL_DIMENSIONS.pawlPivotZ);

    // Ruby jewel pivot bearing + gold chaton + retaining screw
    const pivotHousingGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.12, 0.055, 28));
    const pivotHousing = new THREE.Mesh(pivotHousingGeo, this.materials.polishedGold);
    this.pawlPivotGroup.add(pivotHousing);

    const pivotRubyGeo = this.trackGeo(new THREE.CylinderGeometry(0.062, 0.062, 0.066, 24));
    const pivotRuby = new THREE.Mesh(pivotRubyGeo, this.materials.rubyJewel);
    pivotRuby.position.y = 0.008;
    this.pawlPivotGroup.add(pivotRuby);

    const pinScrewGeo = this.trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.076, 16));
    const pinScrew = new THREE.Mesh(pinScrewGeo, this.materials.bluedSteel);
    pinScrew.position.y = 0.012;
    this.pawlPivotGroup.add(pinScrew);

    // Sculpted watch-hand / horological anchor pawl pointing toward +Z (over pin ring at z = -2.15)
    const armShape = new THREE.Shape();
    armShape.moveTo(-0.075, 0.0);
    armShape.lineTo(0.075, 0.0);
    armShape.lineTo(0.048, 0.14);
    armShape.lineTo(0.012, 0.34);
    armShape.lineTo(0.0, 0.38);
    armShape.lineTo(-0.012, 0.34);
    armShape.lineTo(-0.048, 0.14);
    armShape.closePath();

    const armGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(armShape, {
        depth: 0.036,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.006,
        bevelSegments: 2,
      })
    );
    // Rotate so +Y of shape points along +Z toward dial center
    armGeo.rotateX(Math.PI * 0.5);
    const armMesh = new THREE.Mesh(armGeo, this.materials.polishedGold);
    armMesh.position.y = 0.02;
    this.pawlPivotGroup.add(armMesh);

    // Tiny downward-facing contact tooth at the tip engaging the rim pins
    const toothGeo = this.trackGeo(new THREE.ConeGeometry(0.024, 0.135, 12));
    const tooth = new THREE.Mesh(toothGeo, this.materials.polishedGold);
    tooth.rotation.x = Math.PI;
    tooth.position.set(0, -0.055, 0.14);
    this.pawlPivotGroup.add(tooth);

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
      let labelMat: THREE.MeshBasicMaterial | null = null;
      if (builtLabels && builtLabels[i]) {
        labelMesh = builtLabels[i].mesh;
        if (labelMesh.material instanceof THREE.MeshBasicMaterial) {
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
   * Updates wheel rotation, counter-rotating gear, pawl deflection, crown press,
   * and winning sector elevation/emphasis. Returns true if any spring is still settling.
   */
  public updateVisuals(
    dt: number,
    wheelAngle: number,
    pawlAngleRad: number
  ): boolean {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    this.wheelGroup.rotation.y = wheelAngle;
    this.gearGroup.rotation.y = -0.35 * wheelAngle;
    this.pawlPivotGroup.rotation.y = pawlAngleRad;

    // Crown tap spring bounce (-0.04 Y depression)
    const kCrown = 220;
    const dCrown = 22;
    const accel = -kCrown * this.crownPressOffset - dCrown * this.crownPressVel;
    this.crownPressVel += accel * safeDt;
    this.crownPressOffset += this.crownPressVel * safeDt;
    this.crownPressOffset = THREE.MathUtils.clamp(this.crownPressOffset, -0.055, 0.012);
    this.crownGroup.position.y = this.crownPressOffset;

    let animating =
      Math.abs(this.crownPressOffset) > 0.0005 || Math.abs(this.crownPressVel) > 0.005;

    // Winning sector subtle elevation (+0.025 Y) & 12% dimming on non-winners
    const hasWinner = this.winnerIndex !== null;
    const kSpring = 1 - Math.exp(-8.0 * safeDt);
    for (let i = 0; i < this.sectorEntries.length; i++) {
      const entry = this.sectorEntries[i];
      const isWinner = hasWinner && i === this.winnerIndex;
      const targetLift = isWinner ? 0.025 : 0;
      const targetDim = !hasWinner ? 1.0 : isWinner ? 1.14 : 0.88;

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
        const textBrightness = !hasWinner ? 1.0 : isWinner ? 1.12 : 0.78;
        entry.labelMat.color.setScalar(textBrightness);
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
