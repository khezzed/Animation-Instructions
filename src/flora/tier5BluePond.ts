import * as THREE from 'three';
import { ANCHORS, PALETTE, TIERS, tierPos } from '../constants';
import type { AnimationState, BuildContext, SceneModuleHandle } from '../types';
import {
  buildGrassTuftMesh,
  createFlowerSpikeGeometry,
  createFoliageMaterial,
  createLanceLeafGeometry,
  createPebbleGeometry,
  createSculptedPetalGeometry,
  createTaperedCurveGeometry,
  makeTaggedMesh,
  mergeGeometriesWithPartIds,
  mulberry32,
  periodicSin,
  yawTowardCenter,
} from './helpers';

interface SplashDroplet {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  delay: number;
  baseScale: THREE.Vector3;
}

/**
 * Evaluates a point on the curved polar-stadium pond perimeter/interior:
 * s in [-1..1] along theta, w in [-1..1] across radial width.
 * Rounds both ends cleanly into smooth curved arcs hugging Tier 5.
 */
function pondPolarPoint(
  s: number,
  w: number,
  rInset = 0,
  thetaInset = 0,
): { r: number; theta: number } {
  const tMin = ANCHORS.pondThetaMin + thetaInset;
  const tMax = ANCHORS.pondThetaMax - thetaInset;
  const rMin = ANCHORS.pondRMin + rInset;
  const rMax = ANCHORS.pondRMax - rInset;
  const rMid = (rMin + rMax) * 0.5;
  const rHalf = (rMax - rMin) * 0.5;

  const theta = THREE.MathUtils.lerp(tMin, tMax, (s + 1) * 0.5);
  // Stadium end rounding: flat radial width in middle 60%, smooth elliptical curve at ends
  const absS = Math.abs(s);
  let widthFactor = 1.0;
  const flatEnd = 0.62;
  if (absS > flatEnd) {
    const u = Math.min(1, (absS - flatEnd) / (1 - flatEnd));
    widthFactor = Math.sqrt(Math.max(0.001, 1 - u * u));
  }
  const r = rMid + w * rHalf * widthFactor;
  return { r, theta };
}

/** Builds a curved arc-oval water surface mesh embedded smoothly into Tier 5 (ref_21, ref_22). */
function createCurvedPondSurfaceGeometry(
  ySurface: number,
  rInset = 0.08,
  thetaInset = 0.006 * Math.PI,
  segS = 28,
  segW = 10,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iw = 0; iw <= segW; iw++) {
    const v = iw / segW;
    const w = v * 2 - 1;
    for (let is = 0; is <= segS; is++) {
      const u = is / segS;
      const s = u * 2 - 1;
      const { r, theta } = pondPolarPoint(s, w, rInset, thetaInset);
      const p = tierPos(r, theta, ySurface);
      positions.push(p.x, p.y, p.z);
      normals.push(0, 1, 0);
      uvs.push(u, v);
    }
  }

  const stride = segS + 1;
  for (let iw = 0; iw < segW; iw++) {
    for (let is = 0; is < segS; is++) {
      const a = iw * stride + is;
      const b = (iw + 1) * stride + is;
      const c = (iw + 1) * stride + (is + 1);
      const d = iw * stride + (is + 1);
      // Upward-facing (+Y) winding
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  return geom;
}

/** Sculpted notched circular floating lily pad with gentle upturned lip (ref_21, ref_22, ref_23). */
function createNotchedLilyPadGeometry(
  radius: number,
  notchAngle = 0.52,
  segs = 22,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Center vertex (slightly depressed)
  positions.push(0, 0.005, 0);
  uvs.push(0.5, 0.5);

  const startA = notchAngle * 0.5;
  const spanA = Math.PI * 2 - notchAngle;

  // Inner mid ring + raised rim ring for organic saucer look
  for (let ring = 1; ring <= 2; ring++) {
    const rFrac = ring === 1 ? 0.65 : 1.0;
    const yLift = ring === 1 ? 0.008 : 0.022;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const ang = startA + t * spanA;
      const wobble = 1 + 0.03 * Math.sin(ang * 5);
      const r = radius * rFrac * wobble;
      positions.push(Math.cos(ang) * r, yLift, Math.sin(ang) * r);
      uvs.push(0.5 + 0.5 * rFrac * Math.cos(ang), 0.5 + 0.5 * rFrac * Math.sin(ang));
    }
  }

  const ringStride = segs + 1;
  // Inner fan (0 to ring 1)
  for (let i = 0; i < segs; i++) {
    indices.push(0, 1 + i + 1, 1 + i);
  }
  // Outer band (ring 1 to ring 2)
  for (let i = 0; i < segs; i++) {
    const a = 1 + i;
    const b = 1 + i + 1;
    const c = 1 + ringStride + i + 1;
    const d = 1 + ringStride + i;
    indices.push(a, b, d);
    indices.push(b, c, d);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/** Builds a layered multi-petal white water lily blossom sitting atop a notched green pad (ref_21, ref_22). */
function buildWaterLilyFlower(
  ctx: BuildContext,
  mats: { petal: THREE.Material; center: THREE.Material },
  scale = 1.0,
): THREE.Group {
  const group = new THREE.Group();
  const petalParts: Array<{ geometry: THREE.BufferGeometry }> = [];

  // Outer spread ring (7 petals) + middle cupped ring (6 petals) + inner upright crown (5 petals)
  const rings = [
    { count: 7, len: 0.19 * scale, w: 0.095 * scale, tilt: 1.08, y: 0.015 * scale, phase: 0 },
    { count: 6, len: 0.16 * scale, w: 0.082 * scale, tilt: 0.68, y: 0.025 * scale, phase: 0.45 },
    { count: 5, len: 0.12 * scale, w: 0.068 * scale, tilt: 0.34, y: 0.032 * scale, phase: 0.9 },
  ];

  for (const r of rings) {
    for (let i = 0; i < r.count; i++) {
      const az = (i / r.count) * Math.PI * 2 + r.phase;
      const petal = createSculptedPetalGeometry({
        length: r.len,
        width: r.w,
        cupDepth: r.w * 0.34,
        archZ: -r.len * 0.12,
        tipPointiness: 1.25,
        segsL: 5,
        segsW: 3,
      });
      petal.rotateX(r.tilt);
      petal.rotateY(az);
      petal.translate(0, r.y, 0);
      petalParts.push({ geometry: petal });
    }
  }

  const petalsMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(petalParts, ctx.allocatePartId),
    mats.petal,
  );
  petalsMesh.castShadow = true;
  group.add(petalsMesh);

  // Small pale golden center cushion
  const centerMesh = makeTaggedMesh(
    ctx,
    createPebbleGeometry(0.042 * scale, 0.036 * scale, 0.042 * scale, 5110),
    mats.center,
  );
  centerMesh.position.y = 0.025 * scale;
  group.add(centerMesh);

  return group;
}

/** Sculpted plump cattail head capsule (organic tapered sausage with spike tip, ref_21). */
function createCattailHeadGeometry(length: number, radius: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = radius * Math.pow(Math.sin(t * Math.PI), 0.38);
    pts.push(new THREE.Vector2(Math.max(0.002, r), t * length));
  }
  const geom = new THREE.LatheGeometry(pts, 12);
  geom.computeVertexNormals();
  return geom;
}

/** Builds the tall cattail & reed cluster on the right rim of the blue pond (ref_21, ref_32). */
function buildCattailsCluster(
  ctx: BuildContext,
  mats: { reed: THREE.Material; cattailHead: THREE.Material },
  seed: number,
): THREE.Group {
  const rand = mulberry32(seed);
  const group = new THREE.Group();
  const reedParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const headParts: Array<{ geometry: THREE.BufferGeometry }> = [];

  // 5 stately cattail stalks at varied heights matching ref_21
  const stalkSpecs = [
    { dx: -0.16, dz: 0.06, h: 0.96, leanX: -0.08, leanZ: 0.05 },
    { dx: -0.04, dz: -0.06, h: 1.24, leanX: 0.02, leanZ: -0.04 },
    { dx: 0.08, dz: 0.04, h: 0.84, leanX: 0.06, leanZ: 0.06 },
    { dx: 0.16, dz: -0.05, h: 1.08, leanX: 0.1, leanZ: -0.02 },
    { dx: -0.09, dz: 0.12, h: 0.72, leanX: -0.05, leanZ: 0.08 },
  ];

  for (const st of stalkSpecs) {
    const tipX = st.dx + st.leanX;
    const tipZ = st.dz + st.leanZ;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(st.dx, 0, st.dz),
      new THREE.Vector3(st.dx + st.leanX * 0.4, st.h * 0.55, st.dz + st.leanZ * 0.4),
      new THREE.Vector3(tipX, st.h, tipZ),
    ]);
    reedParts.push({
      geometry: createTaperedCurveGeometry(curve, 0.02, 0.011, 8, 6),
    });

    // Plump cattail head positioned ~74% up the stalk so a crisp needle tip sticks out the top!
    const headBase = curve.getPointAt(0.68);
    const tangent = curve.getTangentAt(0.75).normalize();
    const headLen = 0.23 + rand() * 0.04;
    const headGeom = createCattailHeadGeometry(headLen, 0.044);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
    headGeom.applyQuaternion(q);
    headGeom.translate(headBase.x, headBase.y, headBase.z);
    headParts.push({ geometry: headGeom });
  }

  // 10 sharp tall curving reed blades fanning around the cattails
  for (let i = 0; i < 10; i++) {
    const az = (i / 10) * Math.PI * 2 + (rand() - 0.5) * 0.4;
    const len = 0.56 + rand() * 0.45;
    const blade = createLanceLeafGeometry({
      length: len,
      width: 0.052,
      arch: len * 0.24,
      foldDepth: 0.014,
      segsL: 6,
      segsW: 2,
    });
    blade.rotateX(0.12 + rand() * 0.25);
    blade.rotateY(az);
    blade.translate(Math.cos(az) * 0.14 * rand(), 0, Math.sin(az) * 0.14 * rand());
    reedParts.push({ geometry: blade });
  }

  const reedMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(reedParts, ctx.allocatePartId),
    mats.reed,
  );
  const headMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(headParts, ctx.allocatePartId),
    mats.cattailHead,
  );
  reedMesh.castShadow = headMesh.castShadow = true;
  group.add(reedMesh, headMesh);
  return group;
}

/** Sculpted miniature nodding sky-blue bell cluster (visible behind the mole on Tier 5 in ref_26 & ref_27!). */
function buildBluebellCluster(
  ctx: BuildContext,
  mats: { bell: THREE.Material; stem: THREE.Material; leaf: THREE.Material },
  count: number,
  seed: number,
  scale = 1.0,
): THREE.Group {
  const rand = mulberry32(seed);
  const group = new THREE.Group();
  const stemParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const bellParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const leafParts: Array<{ geometry: THREE.BufferGeometry }> = [];

  // Compact drooping mini bell geometry template
  const makeMiniBell = (h: number, r: number) => {
    const pts = [
      new THREE.Vector2(0.004, h),
      new THREE.Vector2(r * 0.55, h * 0.85),
      new THREE.Vector2(r * 0.78, h * 0.42),
      new THREE.Vector2(r * 1.05, 0),
    ];
    const g = new THREE.LatheGeometry(pts, 10);
    g.computeVertexNormals();
    return g;
  };

  for (let i = 0; i < count; i++) {
    const angle = (i / Math.max(1, count)) * Math.PI * 2 + rand() * 0.5;
    const dist = (0.05 + rand() * 0.1) * scale;
    const h = (0.48 + rand() * 0.28) * scale;
    const bx = Math.cos(angle) * dist;
    const bz = Math.sin(angle) * dist;
    const archDirX = Math.cos(angle + 0.4) * 0.14 * scale;
    const archDirZ = Math.sin(angle + 0.4) * 0.14 * scale;

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(bx, 0, bz),
      new THREE.Vector3(bx + archDirX * 0.45, h * 0.78, bz + archDirZ * 0.45),
      new THREE.Vector3(bx + archDirX * 0.9, h * 1.02, bz + archDirZ * 0.9),
      new THREE.Vector3(bx + archDirX * 1.12, h * 0.84, bz + archDirZ * 1.12),
    ]);
    stemParts.push({
      geometry: createTaperedCurveGeometry(curve, 0.018 * scale, 0.011 * scale, 9, 5),
    });

    const tip = curve.getPointAt(1);
    const bellH = (0.16 + rand() * 0.04) * scale;
    const bellR = (0.095 + rand() * 0.025) * scale;
    const bell = makeMiniBell(bellH, bellR);
    bell.translate(tip.x, tip.y - bellH * 0.88, tip.z);
    bellParts.push({ geometry: bell });

    const leaf = createLanceLeafGeometry({
      length: (0.34 + rand() * 0.14) * scale,
      width: 0.055 * scale,
      arch: 0.1 * scale,
      segsL: 5,
      segsW: 2,
    });
    leaf.rotateX(0.24 + rand() * 0.2);
    leaf.rotateY(angle + 0.5);
    leaf.translate(bx, 0, bz);
    leafParts.push({ geometry: leaf });
  }

  const stemMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(stemParts, ctx.allocatePartId),
    mats.stem,
  );
  const bellMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(bellParts, ctx.allocatePartId),
    mats.bell,
  );
  const leafMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(leafParts, ctx.allocatePartId),
    mats.leaf,
  );
  stemMesh.castShadow = bellMesh.castShadow = leafMesh.castShadow = true;
  group.add(stemMesh, leafMesh, bellMesh);
  return group;
}

/** Builds a tall blue iris / hyacinth flower spike cluster (ref_00, ref_27, ref_32, ref_33). */
function buildBlueHyacinthCluster(
  ctx: BuildContext,
  mats: { spike: THREE.Material; stem: THREE.Material; leaf: THREE.Material },
  count: number,
  seed: number,
  scale = 1.0,
): THREE.Group {
  const rand = mulberry32(seed);
  const group = new THREE.Group();
  const stemParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const spikeParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const leafParts: Array<{ geometry: THREE.BufferGeometry }> = [];

  for (let i = 0; i < count; i++) {
    const az = (i / Math.max(1, count)) * Math.PI * 2 + rand() * 0.5;
    const dist = (0.05 + rand() * 0.09) * scale;
    const bx = Math.cos(az) * dist;
    const bz = Math.sin(az) * dist;
    const stemH = (0.32 + rand() * 0.18) * scale;
    const spikeH = (0.38 + rand() * 0.16) * scale;
    const leanX = Math.cos(az) * 0.05 * scale;
    const leanZ = Math.sin(az) * 0.05 * scale;

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(bx, 0, bz),
      new THREE.Vector3(bx + leanX * 0.5, stemH * 0.5, bz + leanZ * 0.5),
      new THREE.Vector3(bx + leanX, stemH, bz + leanZ),
    ]);
    stemParts.push({
      geometry: createTaperedCurveGeometry(curve, 0.02 * scale, 0.015 * scale, 6, 5),
    });

    const spike = createFlowerSpikeGeometry(spikeH, (0.085 + rand() * 0.025) * scale, 5, 10, 12);
    spike.translate(bx + leanX, stemH - 0.03 * scale, bz + leanZ);
    spikeParts.push({ geometry: spike });

    for (let l = 0; l < 2; l++) {
      const leaf = createLanceLeafGeometry({
        length: (0.36 + rand() * 0.15) * scale,
        width: 0.062 * scale,
        arch: 0.09 * scale,
        segsL: 5,
        segsW: 2,
      });
      leaf.rotateX(0.2 + rand() * 0.22);
      leaf.rotateY(az + l * Math.PI + (rand() - 0.5) * 0.4);
      leaf.translate(bx, 0, bz);
      leafParts.push({ geometry: leaf });
    }
  }

  const stemMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(stemParts, ctx.allocatePartId),
    mats.stem,
  );
  const spikeMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(spikeParts, ctx.allocatePartId),
    mats.spike,
  );
  const leafMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(leafParts, ctx.allocatePartId),
    mats.leaf,
  );
  stemMesh.castShadow = spikeMesh.castShadow = leafMesh.castShadow = true;
  group.add(stemMesh, leafMesh, spikeMesh);
  return group;
}

/**
 * Smoothly rounded plump egg-oval 3D water droplet (zero spiky diamond poles!).
 * Uses spherical latitude parameterization so both top & bottom caps curve smoothly like ref_21.
 */
function createSplashDropletGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 18;
  for (let i = 0; i <= steps; i++) {
    const phi = (i / steps) * Math.PI; // 0 bottom pole -> PI top pole
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    // Plump rounded bottom, softly egg-tapered smooth rounded top
    const eggBias = 1.0 + 0.14 * cosP;
    const r = sinP * eggBias * 0.088;
    const y = -cosP * 0.112;
    pts.push(new THREE.Vector2(Math.max(0.0005, r), y));
  }
  const geom = new THREE.LatheGeometry(pts, 18);
  geom.computeVertexNormals();
  return geom;
}

export function buildTier5BluePond(ctx: BuildContext): SceneModuleHandle {
  const group = new THREE.Group();
  group.name = 'flora-tier5-blue-pond';

  const tier = TIERS[4];
  const y = tier.y;

  // Materials
  const waterMat = ctx.shaderSystem.createWaterMaterial({
    shallowColor: PALETTE.waterShallow,
    deepColor: PALETTE.waterDeep,
    tierIndex: 4,
  });
  const pondRimMat = ctx.createPencilMaterial({
    baseColor: '#4c86b8',
    shadowColor: '#2d5c8a',
    tierIndex: 4,
    surfacePattern: 'water',
    hatchScale: 1.2,
  });
  const pebbleMat = ctx.createPencilMaterial({
    baseColor: PALETTE.pebbleCream,
    shadowColor: '#c3b9a4',
    tierIndex: 4,
    surfacePattern: 'none',
    hatchScale: 1.0,
    hatchStrength: 0.48,
    outlineWeight: 1.15,
  });
  const lilyPadMat = createFoliageMaterial(ctx, 4, '#6aa992', '#3d7260', {
    hatchScale: 1.2,
  });
  const lilyPetalMat = ctx.createPencilMaterial({
    baseColor: '#f8f5ec',
    shadowColor: '#cbd7e0',
    tierIndex: 4,
    surfacePattern: 'foliage',
    hatchStrength: 0.45,
    doubleSided: true,
  });
  const lilyCenterMat = createFoliageMaterial(ctx, 4, '#ebd370', '#ba9a35', { doubleSided: false });
  const reedMat = createFoliageMaterial(ctx, 4, '#598866', '#33593e');
  const cattailHeadMat = createFoliageMaterial(ctx, 4, '#5a669a', '#37406b', {
    doubleSided: false,
    hatchScale: 1.4,
  });
  const splashDropMat = ctx.createPencilMaterial({
    baseColor: '#d9eefb',
    shadowColor: '#7cb5de',
    tierIndex: 4,
    surfacePattern: 'water',
    hatchStrength: 0.42,
    outlineWeight: 1.2,
  });
  const blueSpikeMat = createFoliageMaterial(ctx, 4, '#5b8ed1', '#345a96', { doubleSided: false });
  const skyBluebellMat = createFoliageMaterial(ctx, 4, '#8dbce4', '#5685b8');
  const leafMat = createFoliageMaterial(ctx, 4, '#599b56', '#336434');
  const mossPebbleMat = createFoliageMaterial(ctx, 4, '#79ac6d', '#487541', { doubleSided: false });

  // 1. PEBBLE-RIMMED CURVED BLUE POND (ref_17, ref_18, ref_21, ref_22, ref_23)
  // Slightly wider subtle dark-blue basin underlay preventing any terrace z-fighting
  const basinGeom = createCurvedPondSurfaceGeometry(y + 0.018, 0.02, 0.002 * Math.PI, 26, 8);
  const basinMesh = makeTaggedMesh(ctx, basinGeom, pondRimMat);
  group.add(basinMesh);

  // Main animated water surface using createWaterMaterial
  const waterGeom = createCurvedPondSurfaceGeometry(y + 0.044, 0.08, 0.006 * Math.PI, 30, 10);
  const waterMesh = makeTaggedMesh(ctx, waterGeom, waterMat);
  waterMesh.castShadow = false;
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  // 32 individually sculpted beveled cream-white river pebbles ringing the entire pond perimeter (ref_21, ref_22!)
  const pebbleCount = 32;
  const pebbleParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const pRand = mulberry32(5001);
  for (let i = 0; i < pebbleCount; i++) {
    // Walk perimeter parametrically around stadium loop angle [0..2*PI]
    const loopAngle = (i / pebbleCount) * Math.PI * 2;
    const s = Math.cos(loopAngle);
    const w = Math.sin(loopAngle);
    // Smooth stadium rim parameterization: project unit circle gently onto stadium boundary
    const norm = Math.pow(Math.pow(Math.abs(s), 2.8) + Math.pow(Math.abs(w), 2.8), 1 / 2.8) || 1;
    const ps = s / norm;
    const pw = w / norm;
    const { r, theta } = pondPolarPoint(ps, pw, 0.03, 0.003 * Math.PI);
    const pos = tierPos(r, theta, y);

    // Compute approximate tangent direction along perimeter for natural stone alignment
    const nextAngle = loopAngle + 0.08;
    const ns = Math.cos(nextAngle);
    const nw = Math.sin(nextAngle);
    const nNorm = Math.pow(Math.pow(Math.abs(ns), 2.8) + Math.pow(Math.abs(nw), 2.8), 1 / 2.8) || 1;
    const nextPt = pondPolarPoint(ns / nNorm, nw / nNorm, 0.03, 0.003 * Math.PI);
    const pNext = tierPos(nextPt.r, nextPt.theta, y);
    const tangentYaw = Math.atan2(pNext.x - pos.x, pNext.z - pos.z);

    const rx = 0.10 + pRand() * 0.045;
    const ry = 0.055 + pRand() * 0.025;
    const rz = 0.14 + pRand() * 0.065;
    const pebbleGeom = createPebbleGeometry(rx, ry, rz, 5050 + i * 13);
    pebbleGeom.rotateY(tangentYaw + (pRand() - 0.5) * 0.25);
    pebbleGeom.translate(pos.x, pos.y + 0.008, pos.z);
    pebbleParts.push({ geometry: pebbleGeom });
  }
  const pebblesMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(pebbleParts, ctx.allocatePartId),
    pebbleMat,
  );
  pebblesMesh.castShadow = true;
  pebblesMesh.receiveShadow = true;
  group.add(pebblesMesh);

  // 2. AQUATIC DETAILS: CATTAILS, REEDS, NOTCHED LILY PADS & LAYERED WHITE WATER LILY (ref_21, ref_22)
  const cattails = buildCattailsCluster(
    ctx,
    { reed: reedMat, cattailHead: cattailHeadMat },
    5201,
  );
  cattails.position.copy(ANCHORS.cattailsPos);
  cattails.rotation.y = yawTowardCenter(0.375 * Math.PI);
  group.add(cattails);

  // 3 floating notched lily pads + layered white water lily on rightmost pad
  const lilyPadPivots: Array<{ group: THREE.Group; baseY: number; phase: number }> = [];
  const padConfigs = [
    { r: 5.44, theta: 0.526 * Math.PI, radius: 0.21, notchYaw: 0.9, hasFlower: false },
    { r: 5.33, theta: 0.415 * Math.PI, radius: 0.18, notchYaw: -1.1, hasFlower: false },
    { r: 5.42, theta: 0.390 * Math.PI, radius: 0.25, notchYaw: 2.3, hasFlower: true },
  ];
  padConfigs.forEach((pc, idx) => {
    const padGroup = new THREE.Group();
    const pos = tierPos(pc.r, pc.theta, y + 0.055);
    padGroup.position.copy(pos);
    padGroup.rotation.y = pc.notchYaw;

    const padMesh = makeTaggedMesh(ctx, createNotchedLilyPadGeometry(pc.radius, 0.55), lilyPadMat);
    padGroup.add(padMesh);

    if (pc.hasFlower) {
      const lily = buildWaterLilyFlower(
        ctx,
        { petal: lilyPetalMat, center: lilyCenterMat },
        1.05,
      );
      lily.position.y = 0.015;
      padGroup.add(lily);
    }

    group.add(padGroup);
    lilyPadPivots.push({ group: padGroup, baseY: pos.y, phase: idx * 1.6 });
  });

  // 3. TINY MOSSY STONES, CLOVER & MINI REEDS FLANKING TIER 5 LEFT TRACK (ref_21, ref_22, ref_23)
  const mossParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const trackDetailRand = mulberry32(5300);
  const trackDetailCoords: Array<{ r: number; theta: number }> = [
    { r: 5.12, theta: 0.568 * Math.PI },
    { r: 5.15, theta: 0.590 * Math.PI },
    { r: 5.11, theta: 0.614 * Math.PI },
    { r: 5.16, theta: 0.638 * Math.PI },
    { r: 6.08, theta: 0.572 * Math.PI },
    { r: 6.12, theta: 0.600 * Math.PI },
    { r: 6.06, theta: 0.628 * Math.PI },
    { r: 5.55, theta: 0.342 * Math.PI },
  ];
  trackDetailCoords.forEach((td, idx) => {
    const base = tierPos(td.r, td.theta, y);
    // Tiny cluster of 3–4 mossy little rounded pebbles/clovers
    for (let k = 0; k < 3; k++) {
      const ang = (k / 3) * Math.PI * 2 + trackDetailRand();
      const s = 0.055 + trackDetailRand() * 0.04;
      const g = createPebbleGeometry(s, s * 0.72, s * 0.9, 5320 + idx * 7 + k);
      g.translate(base.x + Math.cos(ang) * 0.08, base.y, base.z + Math.sin(ang) * 0.08);
      mossParts.push({ geometry: g });
    }
    if (idx % 2 === 0) {
      const miniReed = buildGrassTuftMesh(ctx, reedMat, {
        blades: 5,
        height: 0.22 + trackDetailRand() * 0.08,
        width: 0.042,
        spread: 0.06,
        seed: 5380 + idx,
      });
      miniReed.position.copy(tierPos(td.r + 0.08, td.theta + 0.008 * Math.PI, y));
      group.add(miniReed);
    }
  });
  const tinyMossMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(mossParts, ctx.allocatePartId),
    mossPebbleMat,
  );
  tinyMossMesh.castShadow = true;
  group.add(tinyMossMesh);

  // 4. ANIMATED 3D SKETCHY WATER SPLASH DROPLETS & EXPANDING FOAM RINGS (ref_21, state.pondSplashTime)
  const splashGroup = new THREE.Group();
  splashGroup.position.copy(ANCHORS.pondSplashPos);
  group.add(splashGroup);

  const splashDroplets: SplashDroplet[] = [];
  const dropRand = mulberry32(5400);
  const dropGeomShared = createSplashDropletGeometry();
  for (let i = 0; i < 12; i++) {
    const az = (i / 12) * Math.PI * 2 + (dropRand() - 0.5) * 0.35;
    const speedH = 0.72 + dropRand() * 1.15;
    const speedY = 1.65 + dropRand() * 1.45;
    const dMesh = makeTaggedMesh(ctx, dropGeomShared.clone(), splashDropMat);
    dMesh.visible = false;
    splashGroup.add(dMesh);
    // Natural mix of cute small round beads and medium plump ovals (ref_21)
    const sc = 0.56 + dropRand() * 0.58;
    splashDroplets.push({
      mesh: dMesh,
      vel: new THREE.Vector3(Math.cos(az) * speedH, speedY, Math.sin(az) * speedH * 0.55),
      delay: (i % 4) * 0.04,
      baseScale: new THREE.Vector3(sc, sc * (0.96 + dropRand() * 0.18), sc),
    });
  }

  // Note: Expanding white-crayon concentric ripple rings on the pond surface are drawn directly
  // by waterShader.ts (synced automatically via uSplashTime & uFishBreach).

  // 5. FLANKING BLUE IRIS / HYACINTHS & NODDING SKY-BLUE BLUEBELLS (ref_00, ref_26, ref_27, ref_32, ref_33)
  // Left wing: clear of Tier 5->6 trestle chute (which curves out around 0.68..0.72*PI)
  const leftBlueAngles = [
    0.752 * Math.PI,
    0.798 * Math.PI,
    0.848 * Math.PI,
    0.898 * Math.PI,
    0.948 * Math.PI,
  ];
  // Right wing: clear of cattails (0.375*PI); shines behind the mole in ref_27 & behind well in ref_32!
  const rightBlueAngles = [
    0.325 * Math.PI,
    0.278 * Math.PI,
    0.230 * Math.PI,
    0.180 * Math.PI,
    0.128 * Math.PI,
    0.078 * Math.PI,
    0.036 * Math.PI,
  ];

  const allBlueWings = [
    ...leftBlueAngles.map((theta, i) => ({ theta, idx: i })),
    ...rightBlueAngles.map((theta, i) => ({ theta, idx: i + 20 })),
  ];

  const swayFlora: Array<{ obj: THREE.Object3D; phase: number }> = [{ obj: cattails, phase: 0.2 }];

  for (const bw of allBlueWings) {
    const rand = mulberry32(5600 + bw.idx * 29);
    const r = 5.65 + (rand() - 0.5) * 0.52;
    const pos = tierPos(r, bw.theta, y);
    const cluster =
      bw.idx % 2 === 0
        ? buildBluebellCluster(
            ctx,
            { bell: skyBluebellMat, stem: leafMat, leaf: leafMat },
            4 + (bw.idx % 2),
            5700 + bw.idx * 17,
            0.94 + rand() * 0.2,
          )
        : buildBlueHyacinthCluster(
            ctx,
            { spike: blueSpikeMat, stem: leafMat, leaf: leafMat },
            3 + (bw.idx % 2),
            5800 + bw.idx * 17,
            0.92 + rand() * 0.2,
          );
    cluster.position.copy(pos);
    cluster.rotation.y = yawTowardCenter(bw.theta) + (rand() - 0.5) * 0.4;
    group.add(cluster);
    swayFlora.push({ obj: cluster, phase: bw.idx * 0.85 });

    if (bw.idx % 2 === 0) {
      const grass = buildGrassTuftMesh(ctx, leafMat, {
        blades: 6,
        height: 0.26 + rand() * 0.1,
        width: 0.055,
        spread: 0.09,
        seed: 5900 + bw.idx,
      });
      grass.position.copy(tierPos(r - 0.22, bw.theta + 0.015 * Math.PI, y));
      grass.rotation.y = yawTowardCenter(bw.theta);
      group.add(grass);
    }
  }

  const gravity = 7.4;

  return {
    group,
    update(state: AnimationState) {
      // Gentle loop-periodic breeze on cattails & flanking blue iris/bluebells
      for (const sf of swayFlora) {
        sf.obj.rotation.z = periodicSin(state.t, 4, sf.phase) * 0.036;
      }

      // Animated 3D water splash droplets & concentric rings driven by state.pondSplashTime
      const splashT = state.pondSplashTime;
      const splashActive = splashT >= 0 && splashT < 1.35;

      for (const drop of splashDroplets) {
        const dt = splashT - drop.delay;
        if (!splashActive || dt <= 0 || dt > 1.15) {
          drop.mesh.visible = false;
          continue;
        }
        const px = drop.vel.x * dt;
        const py = drop.vel.y * dt - 0.5 * gravity * dt * dt;
        const pz = drop.vel.z * dt;
        if (py < -0.02) {
          drop.mesh.visible = false;
          continue;
        }
        drop.mesh.visible = true;
        drop.mesh.position.set(px, py + 0.04, pz);
        // Gentle soft vertical stretch preserving smooth rounded water droplet silhouette!
        const vy = drop.vel.y - gravity * dt;
        const stretch = 1 + Math.min(0.18, Math.abs(vy) * 0.045);
        const fade = THREE.MathUtils.clamp(1 - Math.max(0, dt - 0.65) / 0.4, 0.25, 1);
        drop.mesh.scale.set(
          drop.baseScale.x * fade,
          drop.baseScale.y * stretch * fade,
          drop.baseScale.z * fade,
        );
      }

      // Subtle floating bob on lily pads (amplified briefly during splash!)
      const splashWave = splashActive ? Math.sin(splashT * 12) * Math.max(0, 1 - splashT / 1.35) * 0.028 : 0;
      for (const lp of lilyPadPivots) {
        lp.group.position.y =
          lp.baseY + periodicSin(state.t, 3, lp.phase) * 0.008 + splashWave;
        lp.group.rotation.x = periodicSin(state.t, 3, lp.phase + 1.0) * 0.025 + splashWave * 1.8;
      }
    },
  };
}
