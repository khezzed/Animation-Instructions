import * as THREE from 'three';
import type { AnimationState, BuildContext } from '../types';
import {
  ANCHORS,
  PALETTE,
  PART_ID_ATTRIBUTE,
  TRACK_WAYPOINTS,
  WELL_FLOOR_Y,
} from '../constants';

interface MeshBuf {
  positions: number[];
  normals: number[];
  uvs: number[];
  partIds: number[];
  indices: number[];
}

function createBuf(): MeshBuf {
  return { positions: [], normals: [], uvs: [], partIds: [], indices: [] };
}

function toGeom(buf: MeshBuf): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
  g.setAttribute(
    PART_ID_ATTRIBUTE,
    new THREE.Float32BufferAttribute(buf.partIds, 1)
  );
  g.setIndex(buf.indices);
  g.computeBoundingSphere();
  return g;
}

function appendGeom(
  dst: MeshBuf,
  src: THREE.BufferGeometry,
  partId: number,
  matrix?: THREE.Matrix4
): void {
  const posAttr = src.getAttribute('position');
  const normAttr = src.getAttribute('normal');
  const uvAttr = src.getAttribute('uv');
  const baseVert = dst.positions.length / 3;
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const normMat = matrix ? new THREE.Matrix3().getNormalMatrix(matrix) : null;

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i);
    if (matrix) v.applyMatrix4(matrix);
    dst.positions.push(v.x, v.y, v.z);

    if (normAttr) {
      n.fromBufferAttribute(normAttr, i);
      if (normMat) n.applyMatrix3(normMat).normalize();
      dst.normals.push(n.x, n.y, n.z);
    } else {
      dst.normals.push(0, 1, 0);
    }

    if (uvAttr) {
      dst.uvs.push(uvAttr.getX(i), uvAttr.getY(i));
    } else {
      dst.uvs.push(0, 0);
    }
    dst.partIds.push(partId);
  }

  const idx = src.getIndex();
  if (idx) {
    for (let i = 0; i < idx.count; i++) {
      dst.indices.push(baseVert + idx.getX(i));
    }
  } else {
    for (let i = 0; i < posAttr.count; i++) {
      dst.indices.push(baseVert + i);
    }
  }
}

/**
 * Creates a hand-hewn chamfered/beveled timber beam geometry so every post, beam, brace,
 * and tenon catches warm colored-pencil bevel shading instead of sharp CGI box edges.
 */
function createBeveledTimber(
  w: number,
  h: number,
  d: number,
  bevel = 0.022
): THREE.BufferGeometry {
  const b = Math.min(bevel, Math.min(w, h, d) * 0.25);
  const hw = w * 0.5;
  const hd = d * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + b, -hd);
  shape.lineTo(hw - b, -hd);
  shape.lineTo(hw, -hd + b);
  shape.lineTo(hw, hd - b);
  shape.lineTo(hw - b, hd);
  shape.lineTo(-hw + b, hd);
  shape.lineTo(-hw, hd - b);
  shape.lineTo(-hw, -hd + b);
  shape.closePath();

  const innerH = Math.max(0.01, h - b * 2);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: innerH,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b * 0.6,
    bevelSegments: 1,
    curveSegments: 1,
  });
  geom.rotateX(-Math.PI / 2);
  geom.translate(0, -innerH * 0.5, 0);
  geom.computeVertexNormals();
  return geom;
}

function addBeveledBeam(
  dst: MeshBuf,
  pA: THREE.Vector3,
  pB: THREE.Vector3,
  width: number,
  depth: number,
  partId: number,
  bevel = 0.022
): void {
  const dir = new THREE.Vector3().subVectors(pB, pA);
  const len = dir.length();
  if (len < 1e-4) return;
  const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.clone().normalize()
  );
  const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
  const box = createBeveledTimber(width, len, depth, bevel);
  appendGeom(dst, box, partId, mat);
  box.dispose();
}

/** Adds a protruding cylindrical wooden dowel peg with chamfered ends locking a timber joint. */
function addWoodenPeg(
  dst: MeshBuf,
  center: THREE.Vector3,
  axis: THREE.Vector3,
  radius: number,
  length: number,
  partId: number
): void {
  const peg = new THREE.CylinderGeometry(radius * 0.92, radius * 1.06, length, 8);
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    axis.clone().normalize()
  );
  const m = new THREE.Matrix4().compose(center, q, new THREE.Vector3(1, 1, 1));
  appendGeom(dst, peg, partId, m);
  peg.dispose();
}

/**
 * Builds a deeply ribbed, plump 9-lobe giant orange pumpkin where each lobe carries
 * its own `aPartId` for crisp vertical ink rib creases, shaded with rich vibrant waxy
 * colored-pencil orange (using `surfacePattern: 'none'` so no blotchy pale patches wash it out!).
 */
function buildSculptedPumpkin(ctx: BuildContext): THREE.Group {
  const pumpkinGroup = new THREE.Group();
  pumpkinGroup.name = 'giantPumpkin';

  const lobes = 9;
  const segsPerLobe = 8;
  const latSegs = 24;
  const rx = 0.84;
  const ry = 0.74;
  const rz = 0.80;

  const bodyBuf = createBuf();

  for (let lobe = 0; lobe < lobes; lobe++) {
    const lobePartId = ctx.allocatePartId();
    const phiStart = (lobe / lobes) * Math.PI * 2;
    const phiEnd = ((lobe + 1) / lobes) * Math.PI * 2;
    const baseVert = bodyBuf.positions.length / 3;

    for (let iv = 0; iv <= latSegs; iv++) {
      const vFrac = iv / latSegs;
      const theta = (vFrac - 0.5) * Math.PI;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const poleIndent = Math.pow(Math.abs(sinT), 5.0) * 0.14;
      const yBase = sinT * ry * (1.0 - poleIndent);

      for (let iu = 0; iu <= segsPerLobe; iu++) {
        const uFrac = iu / segsPerLobe;
        const phi = THREE.MathUtils.lerp(phiStart, phiEnd, uFrac);

        const lobeArch = Math.sin(uFrac * Math.PI);
        const ribProfile = 0.88 + 0.175 * Math.pow(lobeArch, 0.55);
        const fullness = 1.0 - 0.05 * sinT;
        const rScale = ribProfile * fullness;

        const x = Math.cos(phi) * cosT * rx * rScale;
        const z = Math.sin(phi) * cosT * rz * rScale;
        const y = yBase + 0.025 * lobeArch * cosT * cosT;

        bodyBuf.positions.push(x, y, z);
        bodyBuf.normals.push(x, y * 1.15, z);
        bodyBuf.uvs.push((lobe + uFrac) * 0.85, vFrac * 2.0);
        bodyBuf.partIds.push(lobePartId);
      }
    }

    const stride = segsPerLobe + 1;
    for (let iv = 0; iv < latSegs; iv++) {
      for (let iu = 0; iu < segsPerLobe; iu++) {
        const a = baseVert + iv * stride + iu;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        bodyBuf.indices.push(a, c, b, b, c, d);
      }
    }
  }

  const bodyGeom = toGeom(bodyBuf);
  bodyGeom.computeVertexNormals();

  // Vibrant waxy colored-pencil orange (surfacePattern: 'none' gives dense directional crayon strokes,
  // matching ref_32 & ref_00 rich orange warmth instead of pale earth blotches!)
  const pumpkinMat = ctx.createPencilMaterial({
    baseColor: '#e87324',
    shadowColor: '#a83c12',
    surfacePattern: 'none',
    tierIndex: 6,
    hatchScale: 1.55,
    hatchAngle: 1.25,
    hatchStrength: 0.74,
    grainStrength: 0.36,
    pigmentRoughness: 0.42,
    outlineWeight: 1.1,
  });

  const bodyMesh = new THREE.Mesh(bodyGeom, pumpkinMat);
  bodyMesh.name = 'pumpkinRibbedBody';
  pumpkinGroup.add(bodyMesh);

  // Curved fluted green woody pumpkin stem
  const stemCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, ry * 0.76, 0.0),
    new THREE.Vector3(-0.02, ry * 0.98, 0.01),
    new THREE.Vector3(0.04, ry * 1.18, -0.02),
    new THREE.Vector3(0.09, ry * 1.30, -0.03),
  ]);
  const stemGeom = new THREE.TubeGeometry(stemCurve, 14, 0.095, 9, false);
  const sPos = stemGeom.getAttribute('position');
  for (let i = 0; i < sPos.count; i++) {
    const sy = sPos.getY(i);
    const t = THREE.MathUtils.clamp((sy - ry * 0.76) / (ry * 0.54), 0, 1);
    const flare = THREE.MathUtils.lerp(1.42, 0.72, t);
    const center = stemCurve.getPoint(t);
    sPos.setX(i, center.x + (sPos.getX(i) - center.x) * flare);
    sPos.setZ(i, center.z + (sPos.getZ(i) - center.z) * flare);
  }
  stemGeom.computeVertexNormals();
  const stemBuf = createBuf();
  appendGeom(stemBuf, stemGeom, ctx.allocatePartId());
  stemGeom.dispose();

  const stemMat = ctx.createPencilMaterial({
    baseColor: PALETTE.leafGreen,
    shadowColor: PALETTE.leafDark,
    surfacePattern: 'foliage',
    tierIndex: 6,
    hatchScale: 1.8,
    hatchStrength: 0.68,
    grainStrength: 0.42,
    outlineWeight: 1.05,
  });
  const stemMesh = new THREE.Mesh(toGeom(stemBuf), stemMat);
  stemMesh.name = 'pumpkinStem';
  pumpkinGroup.add(stemMesh);

  // Double-wrap rope hitch knot around pumpkin stem base
  const knotBuf = createBuf();
  for (const dy of [0, 0.055]) {
    const knotGeom = new THREE.TorusGeometry(0.118 - dy * 0.15, 0.030, 8, 16);
    knotGeom.rotateX(Math.PI / 2 + (dy > 0 ? 0.08 : -0.06));
    appendGeom(
      knotBuf,
      knotGeom,
      ctx.allocatePartId(),
      new THREE.Matrix4().makeTranslation(0.0, ry * 1.03 + dy, 0.0)
    );
    knotGeom.dispose();
  }
  const ropeMat = ctx.createPencilMaterial({
    baseColor: PALETTE.stoneCream,
    shadowColor: PALETTE.woodShadow,
    surfacePattern: 'wood',
    tierIndex: 6,
    hatchStrength: 0.55,
    outlineWeight: 1.0,
  });
  const knotMesh = new THREE.Mesh(toGeom(knotBuf), ropeMat);
  knotMesh.name = 'pumpkinRopeKnot';
  pumpkinGroup.add(knotMesh);

  return pumpkinGroup;
}

/**
 * Builds the rotating spoked & grooved wooden pulley wheel (Lathe grooved sheave rim +
 * 4 hand-carved wooden spokes + central hub) so it visibly spins as the pumpkin plummets!
 */
function buildSpokedPulleyWheel(
  ctx: BuildContext,
  woodMat: THREE.ShaderMaterial,
  darkWoodMat: THREE.ShaderMaterial
): THREE.Group {
  const wheelGroup = new THREE.Group();
  wheelGroup.name = 'spokedPulleyWheel';

  const sheaveProfile = [
    new THREE.Vector2(0.15, -0.068),
    new THREE.Vector2(0.245, -0.068),
    new THREE.Vector2(0.245, -0.044),
    new THREE.Vector2(0.195, -0.018),
    new THREE.Vector2(0.195, 0.018),
    new THREE.Vector2(0.245, 0.044),
    new THREE.Vector2(0.245, 0.068),
    new THREE.Vector2(0.15, 0.068),
    new THREE.Vector2(0.15, -0.068),
  ];
  const rimGeom = new THREE.LatheGeometry(sheaveProfile, 24);
  rimGeom.rotateZ(Math.PI / 2);
  const rimBuf = createBuf();
  appendGeom(rimBuf, rimGeom, ctx.allocatePartId());
  rimGeom.dispose();

  const rimMesh = new THREE.Mesh(toGeom(rimBuf), woodMat);
  rimMesh.name = 'pulleyGroovedRim';
  wheelGroup.add(rimMesh);

  const spokeBuf = createBuf();
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2;
    const spokeGeom = createBeveledTimber(0.055, 0.32, 0.058, 0.010);
    const m = new THREE.Matrix4().makeRotationX(ang);
    appendGeom(spokeBuf, spokeGeom, ctx.allocatePartId(), m);
    spokeGeom.dispose();
  }
  const hubGeom = new THREE.CylinderGeometry(0.088, 0.088, 0.145, 14);
  hubGeom.rotateZ(Math.PI / 2);
  appendGeom(spokeBuf, hubGeom, ctx.allocatePartId());
  hubGeom.dispose();

  const spokeMesh = new THREE.Mesh(toGeom(spokeBuf), darkWoodMat);
  spokeMesh.name = 'pulleySpokesAndHub';
  wheelGroup.add(spokeMesh);

  return wheelGroup;
}

export interface WellMechanismHandle {
  group: THREE.Group;
  update(state: AnimationState): void;
}

/**
 * Constructs the upgraded Central Well Mechanism with authentic hand-drawn timber joinery:
 * - Beveled mortise-and-tenon pulley gantry with proud tenon caps, wooden dowel pegs,
 *   stepped base foot collars, shouldered corner knee braces, double-cheek clevis hanger,
 *   rotating spoked/grooved pulley wheel with axle pin & rope guide fairleads.
 * - Release cord routed cleanly ALONG the top crossbar beam -> corner guide roller -> straight
 *   down the inside face of the left gantry post to the latch pin (ZERO overlap over the
 *   vertical 7-band rainbow launch streak in hero_32!).
 * - Spout trigger crossbar + vertical linkage rod neatly hugging left of spout.
 * - Vibrant waxy orange 9-ribbed pumpkin with weighty impact squash-stretch & springy seesaw rebound.
 */
export function buildWellMechanism(ctx: BuildContext): WellMechanismHandle {
  const group = new THREE.Group();
  group.name = 'wellMechanism';

  const woodMat = ctx.createPencilMaterial({
    baseColor: PALETTE.woodWarm,
    shadowColor: PALETTE.woodDark,
    surfacePattern: 'wood',
    tierIndex: 6,
    hatchScale: 1.45,
    hatchStrength: 0.70,
    grainStrength: 0.62,
    pigmentRoughness: 0.68,
    outlineWeight: 1.05,
  });

  const darkWoodMat = ctx.createPencilMaterial({
    baseColor: PALETTE.woodShadow,
    shadowColor: PALETTE.woodDark,
    surfacePattern: 'wood',
    tierIndex: 6,
    hatchScale: 1.65,
    hatchStrength: 0.74,
    grainStrength: 0.58,
    outlineWeight: 1.08,
  });

  const ropeMat = ctx.createPencilMaterial({
    baseColor: PALETTE.stoneCream,
    shadowColor: PALETTE.woodShadow,
    surfacePattern: 'wood',
    tierIndex: 6,
    hatchScale: 2.0,
    hatchStrength: 0.60,
    outlineWeight: 1.0,
  });

  // ---------------------------------------------------------------------------
  // 1. Hand-Drawn Mortise-and-Tenon Timber Pulley Gantry (ref_00, ref_32, ref_33)
  // ---------------------------------------------------------------------------
  const gantryBuf = createBuf();
  const pegBuf = createBuf();
  const lx = ANCHORS.gantryLeftPost.x;
  const rx = ANCHORS.gantryRightPost.x;
  const gz = ANCHORS.gantryLeftPost.z;
  const baseY = ANCHORS.gantryLeftPost.y - 0.14;
  const topY = ANCHORS.gantryTopY;
  const zAxis = new THREE.Vector3(0, 0, 1);
  const xAxis = new THREE.Vector3(1, 0, 0);

  for (const px of [lx, rx]) {
    addBeveledBeam(
      gantryBuf,
      new THREE.Vector3(px, baseY, gz),
      new THREE.Vector3(px, topY + 0.06, gz),
      0.26,
      0.26,
      ctx.allocatePartId(),
      0.026
    );
    // Proud mortise-and-tenon cap projecting above top crossbar
    addBeveledBeam(
      gantryBuf,
      new THREE.Vector3(px, topY + 0.06, gz),
      new THREE.Vector3(px, topY + 0.28, gz),
      0.16,
      0.16,
      ctx.allocatePartId(),
      0.020
    );
    // Stepped wooden foot plinth anchoring post solidly onto Tier 7 soil
    const plinth = createBeveledTimber(0.42, 0.22, 0.42, 0.024);
    appendGeom(
      gantryBuf,
      plinth,
      ctx.allocatePartId(),
      new THREE.Matrix4().makeTranslation(px, baseY + 0.16, gz)
    );
    plinth.dispose();
    // Wooden dowel pegs locking base plinth & top mortise-and-tenon joint
    addWoodenPeg(pegBuf, new THREE.Vector3(px, baseY + 0.20, gz), zAxis, 0.032, 0.48, ctx.allocatePartId());
    addWoodenPeg(pegBuf, new THREE.Vector3(px, topY, gz), zAxis, 0.036, 0.36, ctx.allocatePartId());
    addWoodenPeg(pegBuf, new THREE.Vector3(px, topY + 0.18, gz), xAxis, 0.026, 0.25, ctx.allocatePartId());
  }

  // Overhanging chamfered top crossbar beam
  addBeveledBeam(
    gantryBuf,
    new THREE.Vector3(lx - 0.38, topY, gz),
    new THREE.Vector3(rx + 0.38, topY, gz),
    0.24,
    0.27,
    ctx.allocatePartId(),
    0.026
  );

  // Shouldered diagonal corner knee braces with wooden dowel pegs at BOTH mortise ends
  const braceData: Array<[THREE.Vector3, THREE.Vector3]> = [
    [new THREE.Vector3(lx, topY - 1.15, gz), new THREE.Vector3(lx + 1.08, topY - 0.02, gz)],
    [new THREE.Vector3(rx, topY - 1.15, gz), new THREE.Vector3(rx - 1.08, topY - 0.02, gz)],
  ];
  for (const [bA, bB] of braceData) {
    addBeveledBeam(gantryBuf, bA, bB, 0.165, 0.165, ctx.allocatePartId(), 0.020);
    const pegNearPost = bA.clone().lerp(bB, 0.12);
    const pegNearTop = bA.clone().lerp(bB, 0.88);
    addWoodenPeg(pegBuf, pegNearPost, zAxis, 0.028, 0.26, ctx.allocatePartId());
    addWoodenPeg(pegBuf, pegNearTop, zAxis, 0.028, 0.26, ctx.allocatePartId());
  }

  // Double-cheeked wooden clevis pulley hanger straddling top crossbar at ANCHORS.pulleyAnchor
  const pAnchor = ANCHORS.pulleyAnchor;
  const collarGeom = createBeveledTimber(0.38, 0.30, 0.34, 0.020);
  appendGeom(
    gantryBuf,
    collarGeom,
    ctx.allocatePartId(),
    new THREE.Matrix4().makeTranslation(pAnchor.x, topY, gz)
  );
  collarGeom.dispose();
  for (const dx of [-0.115, 0.115]) {
    addBeveledBeam(
      gantryBuf,
      new THREE.Vector3(pAnchor.x + dx, topY + 0.02, gz - 0.04),
      new THREE.Vector3(pAnchor.x + dx, pAnchor.y - 0.14, pAnchor.z),
      0.068,
      0.22,
      ctx.allocatePartId(),
      0.012
    );
  }
  addWoodenPeg(pegBuf, new THREE.Vector3(pAnchor.x, pAnchor.y, pAnchor.z), xAxis, 0.040, 0.36, ctx.allocatePartId());
  addWoodenPeg(
    pegBuf,
    new THREE.Vector3(pAnchor.x + 0.16, pAnchor.y, pAnchor.z),
    new THREE.Vector3(0, 1, 0),
    0.018,
    0.14,
    ctx.allocatePartId()
  );

  // Wooden rope-guide fairlead ring below main pulley
  const guideGeom = new THREE.TorusGeometry(0.085, 0.026, 8, 14);
  guideGeom.rotateX(Math.PI / 2);
  appendGeom(
    gantryBuf,
    guideGeom,
    ctx.allocatePartId(),
    new THREE.Matrix4().makeTranslation(pAnchor.x, pAnchor.y - 0.30, pAnchor.z)
  );
  guideGeom.dispose();

  // Upper-left corner wooden guide roller tucked right underneath top beam next to left post!
  // Routes the release cord horizontally along the top beam & straight down the left post (CLEAR of rainbow streak!)
  const cornerX = lx + 0.24;
  const cornerY = topY - 0.18;
  const cornerZ = gz - 0.08;
  const upperLatchY = topY - 0.96;

  const cornerRoller = new THREE.CylinderGeometry(0.085, 0.085, 0.09, 14);
  cornerRoller.rotateX(Math.PI / 2);
  appendGeom(
    gantryBuf,
    cornerRoller,
    ctx.allocatePartId(),
    new THREE.Matrix4().makeTranslation(cornerX, cornerY, cornerZ)
  );
  cornerRoller.dispose();
  addWoodenPeg(pegBuf, new THREE.Vector3(cornerX, cornerY, cornerZ), zAxis, 0.026, 0.18, ctx.allocatePartId());

  // Mortised wooden latch housing block tucked cleanly on upper-left post (ref_32 upper-left!)
  const housingGeom = createBeveledTimber(0.46, 0.15, 0.18, 0.016);
  appendGeom(
    gantryBuf,
    housingGeom,
    ctx.allocatePartId(),
    new THREE.Matrix4().makeTranslation(lx + 0.28, upperLatchY, cornerZ)
  );
  housingGeom.dispose();
  addWoodenPeg(
    pegBuf,
    new THREE.Vector3(lx + 0.05, upperLatchY, cornerZ),
    zAxis,
    0.028,
    0.34,
    ctx.allocatePartId()
  );

  const gantryMesh = new THREE.Mesh(toGeom(gantryBuf), woodMat);
  gantryMesh.name = 'pulleyGantry';
  group.add(gantryMesh);

  const pegsMesh = new THREE.Mesh(toGeom(pegBuf), darkWoodMat);
  pegsMesh.name = 'gantryDowelPegs';
  group.add(pegsMesh);

  const pulleyWheel = buildSpokedPulleyWheel(ctx, woodMat, darkWoodMat);
  pulleyWheel.position.copy(pAnchor);
  group.add(pulleyWheel);

  // ---------------------------------------------------------------------------
  // 2. Dynamic Taut Pulley Rope + Cleanly Routed 2-Segment Release Cord!
  // ---------------------------------------------------------------------------
  const ropeGeom = new THREE.CylinderGeometry(0.036, 0.036, 1.0, 8, 1);
  const ropeBuf = createBuf();
  appendGeom(ropeBuf, ropeGeom, ctx.allocatePartId());
  ropeGeom.dispose();
  const ropeMesh = new THREE.Mesh(toGeom(ropeBuf), ropeMat);
  ropeMesh.name = 'pulleyRope';
  group.add(ropeMesh);

  // Segment A: Horizontal release cord tucked snugly along underside of top crossbar beam (pulley -> corner roller)
  const cordSegGeom = new THREE.CylinderGeometry(0.026, 0.026, 1.0, 6, 1);
  const cordHorizBuf = createBuf();
  appendGeom(cordHorizBuf, cordSegGeom, ctx.allocatePartId());
  const cordHorizMesh = new THREE.Mesh(toGeom(cordHorizBuf), ropeMat);
  cordHorizMesh.name = 'latchReleaseCordTop';
  group.add(cordHorizMesh);

  // Segment B: Vertical release cord dropping straight down the left post from corner roller -> upper-left latch pin!
  const cordVertBuf = createBuf();
  appendGeom(cordVertBuf, cordSegGeom, ctx.allocatePartId());
  cordSegGeom.dispose();
  const cordVertMesh = new THREE.Mesh(toGeom(cordVertBuf), ropeMat);
  cordVertMesh.name = 'latchReleaseCordPost';
  group.add(cordVertMesh);

  // ---------------------------------------------------------------------------
  // 3. Spout Trigger Crossbar, Left-Tucked Vertical Linkage Rod & Latch Pin!
  // ---------------------------------------------------------------------------
  const curve7 = new THREE.CatmullRomCurve3(
    TRACK_WAYPOINTS.tier7ToSpout.map((p) => p.clone()),
    false,
    'centripetal',
    0.5
  );
  const spoutTan = curve7.getTangentAt(1.0);
  const hSpoutTan = new THREE.Vector3(spoutTan.x, 0, spoutTan.z).normalize();
  const hSpoutRight = new THREE.Vector3()
    .crossVectors(hSpoutTan, new THREE.Vector3(0, 1, 0))
    .normalize();
  const spoutBasis = new THREE.Matrix4().makeBasis(
    hSpoutRight,
    new THREE.Vector3(0, 1, 0),
    hSpoutTan
  );
  const spoutQuat = new THREE.Quaternion().setFromRotationMatrix(spoutBasis);

  const gatePivot = new THREE.Group();
  gatePivot.name = 'spoutGatePivot';
  gatePivot.position.copy(ANCHORS.wellGatePos);

  const gateBuf = createBuf();
  // Beveled horizontal wooden trigger bar resting across the two notched spout stanchions
  const barGeom = createBeveledTimber(0.84, 0.088, 0.088, 0.014);
  appendGeom(
    gateBuf,
    barGeom,
    ctx.allocatePartId(),
    new THREE.Matrix4().makeRotationFromQuaternion(spoutQuat)
  );
  barGeom.dispose();

  // Place vertical linkage rod neatly on the OUTER-LEFT side of the spout bar (near left gantry post,
  // matching ref_30/ref_31 and staying 100% CLEAR of the vertical rainbow launch streak in hero_32!)
  const rodLocalX = lx + 0.42 - ANCHORS.wellGatePos.x; // ~ -0.49 in local X (right beside left post!)
  const rodLocalZ = cornerZ - ANCHORS.wellGatePos.z;
  const rockerClevis = createBeveledTimber(0.14, 0.13, 0.14, 0.014);
  appendGeom(
    gateBuf,
    rockerClevis,
    ctx.allocatePartId(),
    new THREE.Matrix4().makeTranslation(rodLocalX * 0.65, 0.04, rodLocalZ * 0.5)
  );
  rockerClevis.dispose();

  const rodHeight = upperLatchY - ANCHORS.wellGatePos.y + 0.06;
  const rodGeom = createBeveledTimber(0.068, rodHeight, 0.068, 0.012);
  appendGeom(
    gateBuf,
    rodGeom,
    ctx.allocatePartId(),
    new THREE.Matrix4().makeTranslation(rodLocalX, rodHeight * 0.5 + 0.02, rodLocalZ)
  );
  rodGeom.dispose();

  // Short horizontal linkage arm tying the spout crossbar cleanly to the left-side vertical rod
  addBeveledBeam(
    gateBuf,
    new THREE.Vector3(-0.22, 0.02, 0.02),
    new THREE.Vector3(rodLocalX, 0.02, rodLocalZ),
    0.068,
    0.068,
    ctx.allocatePartId(),
    0.010
  );

  const gateMesh = new THREE.Mesh(toGeom(gateBuf), woodMat);
  gateMesh.name = 'spoutTriggerGate';
  gatePivot.add(gateMesh);
  group.add(gatePivot);

  // Articulated Upper-Left Wooden Latch Lever & Retractable Tapered Wooden Trigger Pin
  const latchPivot = new THREE.Group();
  latchPivot.name = 'upperLatchLeverPivot';
  latchPivot.position.set(lx + 0.34, upperLatchY + 0.05, cornerZ);

  const latchBuf = createBuf();
  const armGeom = createBeveledTimber(0.42, 0.082, 0.092, 0.012);
  appendGeom(
    latchBuf,
    armGeom,
    ctx.allocatePartId(),
    new THREE.Matrix4().makeTranslation(0.06, 0.04, 0)
  );
  armGeom.dispose();
  const pinGeom = new THREE.CylinderGeometry(0.025, 0.038, 0.32, 8);
  appendGeom(
    latchBuf,
    pinGeom,
    ctx.allocatePartId(),
    new THREE.Matrix4().makeTranslation(-0.08, 0.17, 0)
  );
  pinGeom.dispose();

  const latchMesh = new THREE.Mesh(toGeom(latchBuf), darkWoodMat);
  latchMesh.name = 'latchPinAssembly';
  latchPivot.add(latchMesh);
  group.add(latchPivot);

  // ---------------------------------------------------------------------------
  // 4. Hand-Hewn Fulcrum Log, Pinned Chocks & Cleated Seesaw with Moss Dish
  // ---------------------------------------------------------------------------
  const fulcrumBuf = createBuf();
  const fulcrumPegBuf = createBuf();
  const fulcrumPos = ANCHORS.seesawFulcrum;
  const logRadius = 0.16;

  const logGeom = new THREE.CylinderGeometry(logRadius, logRadius, 0.96, 16);
  logGeom.rotateX(Math.PI / 2);
  appendGeom(
    fulcrumBuf,
    logGeom,
    ctx.allocatePartId(),
    new THREE.Matrix4().makeTranslation(fulcrumPos.x, WELL_FLOOR_Y + logRadius, fulcrumPos.z)
  );
  logGeom.dispose();

  for (const dx of [-0.22, 0.22]) {
    const chockGeom = createBeveledTimber(0.145, 0.135, 0.74, 0.016);
    appendGeom(
      fulcrumBuf,
      chockGeom,
      ctx.allocatePartId(),
      new THREE.Matrix4().makeTranslation(
        fulcrumPos.x + dx,
        WELL_FLOOR_Y + 0.068,
        fulcrumPos.z + 0.05
      )
    );
    chockGeom.dispose();
    addWoodenPeg(
      fulcrumPegBuf,
      new THREE.Vector3(fulcrumPos.x + dx, WELL_FLOOR_Y + 0.09, fulcrumPos.z + 0.26),
      xAxis,
      0.022,
      0.19,
      ctx.allocatePartId()
    );
  }
  const fulcrumMesh = new THREE.Mesh(toGeom(fulcrumBuf), woodMat);
  fulcrumMesh.name = 'seesawFulcrumLog';
  group.add(fulcrumMesh);
  const fulcrumPegs = new THREE.Mesh(toGeom(fulcrumPegBuf), darkWoodMat);
  fulcrumPegs.name = 'seesawFulcrumPegs';
  group.add(fulcrumPegs);

  const seesawPivot = new THREE.Group();
  seesawPivot.name = 'seesawPivot';
  seesawPivot.position.set(fulcrumPos.x, WELL_FLOOR_Y + logRadius * 2.0, fulcrumPos.z);

  const plankBuf = createBuf();
  const plankLen = 2.62;
  const plankCenterX = -0.22;
  const plankThick = 0.105;
  const plankWidth = 0.56;
  const plankGeom = createBeveledTimber(plankLen, plankThick, plankWidth, 0.016);
  appendGeom(
    plankBuf,
    plankGeom,
    ctx.allocatePartId(),
    new THREE.Matrix4().makeTranslation(plankCenterX, plankThick * 0.5, 0)
  );
  plankGeom.dispose();

  for (const cx of [-0.20, 0.20, -1.28, 0.72]) {
    const cleat = createBeveledTimber(0.10, 0.055, plankWidth * 0.92, 0.010);
    appendGeom(
      plankBuf,
      cleat,
      ctx.allocatePartId(),
      new THREE.Matrix4().makeTranslation(cx, -0.022, 0)
    );
    cleat.dispose();
  }

  const dishLocalX = ANCHORS.seesawDishRest.x - fulcrumPos.x;
  const dishProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.32, 0.0),
    new THREE.Vector2(0.40, 0.07),
    new THREE.Vector2(0.39, 0.135),
    new THREE.Vector2(0.32, 0.135),
    new THREE.Vector2(0.28, 0.05),
    new THREE.Vector2(0.0, 0.05),
  ];
  const dishGeom = new THREE.LatheGeometry(dishProfile, 24);
  appendGeom(
    plankBuf,
    dishGeom,
    ctx.allocatePartId(),
    new THREE.Matrix4().makeTranslation(dishLocalX, plankThick, 0)
  );
  dishGeom.dispose();

  const seesawPlankMesh = new THREE.Mesh(toGeom(plankBuf), woodMat);
  seesawPlankMesh.name = 'seesawPlankAndDish';
  seesawPivot.add(seesawPlankMesh);

  const mossBuf = createBuf();
  const mossGeom = new THREE.CylinderGeometry(0.305, 0.28, 0.065, 22);
  appendGeom(
    mossBuf,
    mossGeom,
    ctx.allocatePartId(),
    new THREE.Matrix4().makeTranslation(dishLocalX, plankThick + 0.065, 0)
  );
  mossGeom.dispose();

  const mossMat = ctx.createPencilMaterial({
    baseColor: PALETTE.mossGreen,
    shadowColor: PALETTE.leafDark,
    surfacePattern: 'foliage',
    tierIndex: 6,
    hatchScale: 2.0,
    hatchStrength: 0.68,
    outlineWeight: 0.95,
  });
  const mossMesh = new THREE.Mesh(toGeom(mossBuf), mossMat);
  mossMesh.name = 'seesawMossCushion';
  seesawPivot.add(mossMesh);

  const speckBuf = createBuf();
  const speckOffsets: Array<[number, number, number]> = [
    [-0.14, 0.03, -0.06],
    [0.02, 0.032, 0.04],
    [0.14, 0.03, -0.04],
    [-0.06, 0.032, 0.13],
    [0.10, 0.028, 0.12],
    [-0.16, 0.028, 0.08],
    [0.01, 0.03, -0.14],
  ];
  const speckSphere = new THREE.SphereGeometry(0.028, 8, 6);
  for (const [sx, sy, sz] of speckOffsets) {
    appendGeom(
      speckBuf,
      speckSphere,
      ctx.allocatePartId(),
      new THREE.Matrix4().makeTranslation(dishLocalX + sx, plankThick + 0.07 + sy, sz)
    );
  }
  speckSphere.dispose();
  const speckMat = ctx.createPencilMaterial({
    baseColor: PALETTE.leafDark,
    shadowColor: PALETTE.inkDark,
    surfacePattern: 'foliage',
    tierIndex: 6,
    outlineWeight: 0.7,
  });
  const speckMesh = new THREE.Mesh(toGeom(speckBuf), speckMat);
  speckMesh.name = 'seesawMossSpecks';
  seesawPivot.add(speckMesh);

  group.add(seesawPivot);

  // ---------------------------------------------------------------------------
  // 5. Giant Sculpted 9-Ribbed Vibrant Orange Pumpkin (ref_00 & ref_32!)
  // ---------------------------------------------------------------------------
  const pumpkinGroup = buildSculptedPumpkin(ctx);
  pumpkinGroup.position.copy(ANCHORS.pumpkinRestPos);
  group.add(pumpkinGroup);

  // ---------------------------------------------------------------------------
  // 6. Vertical 7-Band Crayon Rainbow Launch Streak (ref_32!)
  // ---------------------------------------------------------------------------
  const streakHeight = 11.5;
  const streakWidth = 1.08;
  const streakGeom = new THREE.PlaneGeometry(streakWidth, streakHeight, 14, 16);
  streakGeom.translate(0, streakHeight * 0.5, 0);
  const streakMat = ctx.shaderSystem.createLaunchStreakMaterial();
  const streakMesh = new THREE.Mesh(streakGeom, streakMat);
  streakMesh.name = 'rainbowLaunchStreak';
  streakMesh.userData.skipOutline = true;
  streakMesh.userData.skipOutlinePass = true;
  streakMesh.position.set(
    ANCHORS.seesawDishRest.x + 0.08,
    ANCHORS.seesawDishRest.y + 0.4,
    ANCHORS.seesawDishRest.z
  );
  streakMesh.visible = false;
  streakMesh.renderOrder = 20;
  group.add(streakMesh);

  const _cordA = new THREE.Vector3();
  const _cordB = new THREE.Vector3();
  const _cordDir = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);

  function setCylinderBetween(
    mesh: THREE.Mesh,
    a: THREE.Vector3,
    b: THREE.Vector3
  ): void {
    _cordDir.subVectors(b, a);
    const len = Math.max(0.04, _cordDir.length());
    mesh.position.addVectors(a, b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(_up, _cordDir.normalize());
    mesh.scale.set(1, len, 1);
  }

  // ---------------------------------------------------------------------------
  // Animation Update Hook
  // ---------------------------------------------------------------------------
  function update(state: AnimationState): void {
    const t = state.t;
    const bump = state.gateBump;

    // 1. Spout trigger gate bar & left-tucked linkage rod swing cleanly on orb bump
    gatePivot.position.set(
      ANCHORS.wellGatePos.x - bump * 0.05,
      ANCHORS.wellGatePos.y - 0.03 + bump * 0.28,
      ANCHORS.wellGatePos.z + bump * 0.08
    );
    gatePivot.rotation.set(bump * 0.16, 0, -bump * 0.10);

    // 2. Upper-left latch lever snaps open & pulls trigger pin free
    let latchReleased = bump;
    if (t >= 30.85 && t < 34.5) {
      const resetFade = 1.0 - THREE.MathUtils.smoothstep(t, 33.8, 34.5);
      latchReleased = Math.max(bump, resetFade);
    }
    latchPivot.rotation.z = latchReleased * 0.58;
    latchPivot.position.y = upperLatchY + 0.05 + latchReleased * 0.14;

    // 3. Weighty pumpkin impact squash-stretch & springy seesaw rebound
    let impactSquash = 0;
    let seesawRebound = 0;
    let ropeStrum = 0;
    if (t >= 31.76 && t < 32.80) {
      const dtImpact = t - 31.76;
      const env = Math.exp(-dtImpact * 5.2);
      impactSquash = Math.sin(dtImpact * 16.5) * env * 0.135;
      seesawRebound = Math.sin(dtImpact * 21.0) * env * 0.055;
      ropeStrum = Math.sin(dtImpact * 28.0) * env * 0.045;
    }

    seesawPivot.rotation.z = -(state.seesawAngle + seesawRebound);

    const sy = 1.0 - impactSquash;
    const sxz = 1.0 + impactSquash * 0.56;
    pumpkinGroup.scale.set(sxz, sy, sxz);
    pumpkinGroup.position.set(
      ANCHORS.pumpkinRestPos.x,
      state.pumpkinY - Math.max(0, impactSquash) * 0.25,
      ANCHORS.pumpkinRestPos.z
    );
    const wobble =
      t >= 31.78 && t < 32.65
        ? Math.sin((t - 31.78) * 15.0) * Math.exp(-(t - 31.78) * 4.5) * 0.075
        : 0;
    pumpkinGroup.rotation.z = wobble;

    // 4. Spoked & grooved wooden pulley wheel spins proportionally to paid-out rope
    const paidOut = ANCHORS.pumpkinHoistedY - state.pumpkinY;
    pulleyWheel.rotation.x = paidOut / 0.21;

    // 5. Dynamic taut vertical pulley rope
    const ropeTopY = ANCHORS.pulleyAnchor.y;
    const ropeBotY = pumpkinGroup.position.y + 0.78 * sy;
    const ropeLen = Math.max(0.05, ropeTopY - ropeBotY);
    ropeMesh.position.set(
      ANCHORS.pulleyAnchor.x + ropeStrum * 0.45,
      0.5 * (ropeTopY + ropeBotY),
      ANCHORS.pulleyAnchor.z
    );
    ropeMesh.scale.set(1, ropeLen, 1);
    ropeMesh.rotation.z = ropeStrum * 0.35;

    // 6. Cleanly routed 2-segment release cord (horizontally along top beam -> vertically along left post!)
    // ZERO slash across the vertical rainbow launch streak in hero_32!
    _cordA.set(pAnchor.x - 0.14, topY - 0.18, cornerZ);
    _cordB.set(cornerX, cornerY, cornerZ);
    setCylinderBetween(cordHorizMesh, _cordA, _cordB);

    _cordA.set(cornerX, cornerY, cornerZ);
    _cordB.set(
      cornerX + 0.02,
      THREE.MathUtils.lerp(upperLatchY + 0.16, upperLatchY - 0.48, latchReleased),
      cornerZ
    );
    setCylinderBetween(cordVertMesh, _cordA, _cordB);

    // 7. Vertical 7-band crayon launch streak (ref_32 at t=32.0!)
    const prog = state.launchStreakProgress;
    if (prog > 0.002) {
      streakMesh.visible = true;
      const risePhase = THREE.MathUtils.clamp((t - 31.76) / 1.05, 0, 1);
      const bottomY = THREE.MathUtils.lerp(0.60, 4.2, Math.pow(risePhase, 1.15));
      streakMesh.position.set(
        ANCHORS.seesawDishRest.x + 0.08,
        bottomY,
        ANCHORS.seesawDishRest.z
      );
      streakMesh.scale.set(0.94 + 0.14 * prog, 0.55 + 0.50 * prog, 1);
    } else {
      streakMesh.visible = false;
    }
  }

  return { group, update };
}
