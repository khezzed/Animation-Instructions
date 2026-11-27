import * as THREE from 'three';
import { ANCHORS, PALETTE, TIERS, tierPos } from '../constants';
import type { AnimationState, BuildContext, SceneModuleHandle } from '../types';
import {
  buildGrassTuftMesh,
  createBroadLeafGeometry,
  createFoliageMaterial,
  createLanceLeafGeometry,
  createSculptedPetalGeometry,
  createTaperedCurveGeometry,
  makeTaggedMesh,
  mergeGeometriesWithPartIds,
  mulberry32,
  periodicSin,
  stampPartId,
  yawTowardCenter,
} from './helpers';

interface ElasticSunflowerRig {
  root: THREE.Group;
  stalkSegments: THREE.Group[]; // 4 chained elastic stalk joints (base -> lower -> upper -> neck)
  baseSegRotZ: number[];
  baseSegRotX: number[];
  headPivot: THREE.Group;
  baseHeadRotZ: number;
  baseHeadRotX: number;
  petalRings: THREE.Group[]; // [inner, mid, outer] for secondary elastic petal flutter!
  frontBloomPivot: THREE.Group;
  index: number;
  hitTime: number;
}

interface DaisyTarget {
  pivot: THREE.Object3D;
  worldPos: THREE.Vector3;
  phase: number;
}

/**
 * Individually curved, organically twisted & veined sunflower petal geometry.
 * Base sits at (0, 0, 0), length extends along +Y, width along X, arch & tip curl along Z.
 * Each petal gets its own twist, tip curl, edge flutter, and subtle central vein ridge so the
 * colored-pencil hatch shader & outline pass draw lush hand-illustrated botanical petals!
 */
function createTwistedSunflowerPetalGeometry(options: {
  length: number;
  width: number;
  cupDepth: number;
  archZ: number;
  tipCurl: number;
  twistAngle: number;
  asymmetry: number;
  edgeWaveAmp: number;
  tipPointiness?: number;
  segsL?: number;
  segsW?: number;
}): THREE.BufferGeometry {
  const {
    length,
    width,
    cupDepth,
    archZ,
    tipCurl,
    twistAngle,
    asymmetry,
    edgeWaveAmp,
    tipPointiness = 1.28,
    segsL = 9,
    segsW = 4,
  } = options;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segsL; iy++) {
    const v = iy / segsL; // 0 base -> 1 tip
    // Natural sunflower ray-floret envelope: slender claw base, plump shoulder, crisp tapered tip
    const baseExpand = Math.pow(Math.sin(Math.min(1, v * 1.18) * Math.PI * 0.5), 0.62);
    const tipTaper = Math.pow(
      Math.max(0, 1 - Math.pow(v, 1.32 / Math.max(0.4, tipPointiness))),
      0.66,
    );
    const halfW = width * 0.5 * baseExpand * tipTaper;

    // Gentle S-curve bow + playful hand-drawn tip curl
    const yRaw = v * length;
    const zCurve = Math.sin(v * Math.PI * 0.92) * archZ + Math.pow(v, 2.5) * tipCurl;
    // Slight shortening of y as petal bends forward/downward
    const y = yRaw - Math.abs(zCurve) * 0.14 * v;
    const twist = twistAngle * Math.pow(v, 1.35);
    const cosT = Math.cos(twist);
    const sinT = Math.sin(twist);

    for (let ix = 0; ix <= segsW; ix++) {
      const u = ix / segsW;
      const s = u * 2 - 1; // -1..1 across petal width

      // Subtle hand-drawn width asymmetry and soft margin flutter
      const asymShift = asymmetry * width * 0.12 * Math.sin(v * Math.PI);
      const localX = s * halfW + asymShift;

      // Crosswise cupping + central midrib crease + delicate ruffled petal edges
      const cup = (1 - s * s) * -cupDepth * Math.sin(v * Math.PI);
      const veinRidge = (1 - Math.abs(s)) * width * 0.045 * Math.sin(v * Math.PI);
      const marginRipple =
        Math.sin(v * Math.PI * 3.0 + asymmetry * 4.0) * edgeWaveAmp * Math.abs(s) * Math.sin(v * Math.PI);
      const localZ = cup + veinRidge + marginRipple;

      // Apply organic longitudinal twist around the petal spine
      const rx = localX * cosT - localZ * sinT;
      const rz = localX * sinT + localZ * cosT;

      positions.push(rx, y, zCurve + rz);
      uvs.push(u, v);
    }
  }

  const stride = segsW + 1;
  for (let iy = 0; iy < segsL; iy++) {
    for (let ix = 0; ix < segsW; ix++) {
      const a = iy * stride + ix;
      const b = (iy + 1) * stride + ix;
      const c = (iy + 1) * stride + (ix + 1);
      const d = iy * stride + (ix + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Velvety organic sunflower seed receptacle (horizontal in XZ plane, face up +Y).
 * Single continuous high-resolution domed cushion with dense, low-relief crossed Fibonacci
 * phyllotaxis seed ripples (zero chunky boxy nubs or polka-dot artifacts!).
 */
function buildOrganicSeedCenter(
  ctx: BuildContext,
  mats: {
    heartSeed: THREE.Material;
    pollenRing: THREE.Material;
  },
  radius: number,
  thickness: number,
  _floretCount: number,
  seed: number,
): THREE.Group {
  const group = new THREE.Group();

  // Continuous high-subdivision velvety domed cushion with fine crossed Fibonacci seed texture
  const segU = 44;
  const segV = 18;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 top center -> 0.5 rim -> 1 bottom center
    const phi = v * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    const rBase = radius * Math.pow(Math.max(0.0001, sinP), 0.78);

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = u * Math.PI * 2;
      const edgeOrganic = 1 + 0.024 * Math.cos(theta * 13 + seed) * sinP;
      const r = rBase * edgeOrganic;
      let y = cosP * thickness * 0.54;
      if (v < 0.50) {
        // Dense, subtle low-relief crossed Fibonacci spiral seed dimples (13 & 21 spirals)
        const rNorm = r / Math.max(0.01, radius);
        const spiralA = Math.sin(rNorm * 32.0 + theta * 13.0);
        const spiralB = Math.sin(rNorm * 32.0 - theta * 21.0);
        // Smooth radial falloff at center pole & outer edge so shading stays velvety
        const radialEnv = Math.sin(Math.min(1, rNorm) * Math.PI);
        y += spiralA * spiralB * thickness * 0.055 * radialEnv;
        // Soft natural cushion dome crowning gently in the middle
        y += Math.exp(-rNorm * rNorm * 2.8) * thickness * 0.16;
      }
      positions.push(Math.cos(theta) * r, y, Math.sin(theta) * r);
      uvs.push(
        0.5 + 0.5 * (r / radius) * Math.cos(theta),
        0.5 + 0.5 * (r / radius) * Math.sin(theta),
      );
    }
  }

  const stride = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * stride + iu;
      const b = (iv + 1) * stride + iu;
      const c = (iv + 1) * stride + (iu + 1);
      const d = iv * stride + (iu + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const cushionGeom = new THREE.BufferGeometry();
  cushionGeom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  cushionGeom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  cushionGeom.setIndex(indices);
  cushionGeom.computeVertexNormals();
  const cushionMesh = makeTaggedMesh(ctx, cushionGeom, mats.heartSeed);
  group.add(cushionMesh);

  // Subtle low-profile golden-ochre pollen rim halo hugging the perimeter seamlessly
  const haloPts = [
    new THREE.Vector2(radius * 0.68, thickness * 0.24),
    new THREE.Vector2(radius * 0.80, thickness * 0.28),
    new THREE.Vector2(radius * 0.90, thickness * 0.20),
    new THREE.Vector2(radius * 0.94, thickness * 0.06),
  ];
  const haloGeom = new THREE.LatheGeometry(haloPts, 28);
  haloGeom.computeVertexNormals();
  // Share exact partId with cushion so halo transitions softly without a hard ink ring
  const haloPartId = cushionGeom.getAttribute('aPartId').getX(0);
  const haloMesh = makeTaggedMesh(ctx, haloGeom, mats.pollenRing, haloPartId);
  group.add(haloMesh);

  return group;
}

/**
 * Builds an articulated 2-tier overlapping green involucral sepal calyx underneath the giant sunflower head.
 * Replaces a rigid lathe funnel with lush individually pointed curved green sepals!
 */
function buildLayeredCalyx(
  ctx: BuildContext,
  mat: THREE.Material,
  diskRadius: number,
  seed: number,
): THREE.Mesh {
  const rand = mulberry32(seed);
  const parts: Array<{ geometry: THREE.BufferGeometry }> = [];

  // Plump green base cup
  const basePts = [
    new THREE.Vector2(0.055, -0.17),
    new THREE.Vector2(diskRadius * 0.34, -0.13),
    new THREE.Vector2(diskRadius * 0.62, -0.05),
    new THREE.Vector2(diskRadius * 0.68, -0.01),
  ];
  const baseCup = new THREE.LatheGeometry(basePts, 14);
  baseCup.computeVertexNormals();
  parts.push({ geometry: baseCup });

  // 2 overlapping rings of curved pointed sepals hugging the underside of the sunflower
  for (let ring = 0; ring < 2; ring++) {
    const count = ring === 0 ? 9 : 11;
    for (let i = 0; i < count; i++) {
      const az = (i / count) * Math.PI * 2 + ring * 0.3 + (rand() - 0.5) * 0.08;
      const sepal = createLanceLeafGeometry({
        length: diskRadius * (ring === 0 ? 0.52 : 0.60),
        width: diskRadius * 0.24,
        arch: diskRadius * (ring === 0 ? 0.16 : 0.24),
        foldDepth: diskRadius * 0.04,
        segsL: 5,
        segsW: 2,
      });
      sepal.rotateX(ring === 0 ? 1.12 : 1.34);
      sepal.translate(0, ring === 0 ? -0.11 : -0.07, diskRadius * (ring === 0 ? 0.34 : 0.44));
      sepal.rotateY(az);
      parts.push({ geometry: sepal });
    }
  }

  const mesh = new THREE.Mesh(mergeGeometriesWithPartIds(parts, ctx.allocatePartId), mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds one of the 3 iconic giant stair-stepped bouncing sunflowers (ref_13, upgraded!):
 * - 4-segment articulated elastic bending stalk (zero rigid single-piece stick!)
 * - Broad veined heart-shaped green leaves riding naturally on the flexing stalk segments
 * - Cute smaller forward-facing sunflower blossom with bumpy pollen center & twisted petals riding on seg1
 * - Giant organic bumpy Fibonacci seed disk trampoline + layered overlapping sepal calyx
 * - 3 staggered crowns (~38 individually curved, twisted, edge-ruffled yellow petals) with secondary flutter!
 */
function buildElasticGiantSunflower(
  ctx: BuildContext,
  mats: {
    petalBright: THREE.Material;
    petalMid: THREE.Material;
    petalDeep: THREE.Material;
    seedHeart: THREE.Material;
    seedPollen: THREE.Material;
    stalk: THREE.Material;
    leaf: THREE.Material;
  },
  index: number,
  basePos: THREE.Vector3,
  diskCenter: THREE.Vector3,
  theta: number,
  diskRadius: number,
  hitTime: number,
  seed: number,
): ElasticSunflowerRig {
  const rand = mulberry32(seed);
  const root = new THREE.Group();
  root.position.copy(basePos);
  const yaw = yawTowardCenter(theta);
  root.rotation.y = yaw;

  // Compute exact diskCenter in sunflower local coordinates so the orb bounces dead-center!
  const worldDelta = diskCenter.clone().sub(basePos);
  const invQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
  const localDisk = worldDelta.clone().applyQuaternion(invQuat);

  const totalH = localDisk.y;

  // Design a graceful slim 4-segment articulated rest spine planted squarely at y = 0 whose tip lands
  // dead-on `localDisk` (ANCHORS.sunflowerDiskCenters[i]) with zero base float!
  const segFracs = [0.28, 0.27, 0.25, 0.20];
  // Gentle botanical S-curve matching ref_13 without crowding neighboring stalks
  const baseSegRotZ = [-0.04, 0.01, 0.09, 0.14];
  const baseSegRotX = [0.01, 0.02, 0.04, 0.05];

  // Analytical forward kinematics to compensate exact bend foreshortening so tip.y === totalH at yBase === 0
  const unitTip = new THREE.Vector3();
  const qAcc = new THREE.Quaternion();
  const qStep = new THREE.Quaternion();
  const eStep = new THREE.Euler();
  const segDir = new THREE.Vector3();
  for (let s = 0; s < 4; s++) {
    eStep.set(baseSegRotX[s], 0, baseSegRotZ[s], 'XYZ');
    qStep.setFromEuler(eStep);
    qAcc.multiply(qStep);
    segDir.set(0, segFracs[s], 0).applyQuaternion(qAcc);
    unitTip.add(segDir);
  }
  const lengthScale = totalH / Math.max(0.2, unitTip.y);
  const segLengths = segFracs.map((f) => f * lengthScale);
  const baseOriginX = localDisk.x - unitTip.x * lengthScale;
  const baseOriginZ = localDisk.z - unitTip.z * lengthScale;

  const stalkSegments: THREE.Group[] = [];
  const stalkPartId = ctx.allocatePartId(); // coherent stalk ID for seamless silhouette across elastic joints
  let parentObj: THREE.Object3D = root;
  // Slimmer, more graceful botanical stalk taper (ref_13)
  const rProfile = [0.072, 0.064, 0.056, 0.049, 0.043];

  for (let s = 0; s < 4; s++) {
    const segGroup = new THREE.Group();
    if (s === 0) {
      segGroup.position.set(baseOriginX, 0, baseOriginZ);
    } else {
      segGroup.position.set(0, segLengths[s - 1], 0);
    }
    segGroup.rotation.set(baseSegRotX[s], 0, baseSegRotZ[s]);
    parentObj.add(segGroup);
    stalkSegments.push(segGroup);
    parentObj = segGroup;

    const segL = segLengths[s];
    // Slight overlap past segL with softly rounded collar keeps joints seamless even during deep elastic bends!
    const segCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, s === 0 ? -0.02 : -0.035, 0),
      new THREE.Vector3(0, segL * 0.5, 0),
      new THREE.Vector3(0, segL + 0.035, 0),
    ]);
    const segGeom = createTaperedCurveGeometry(segCurve, rProfile[s], rProfile[s + 1], 8, 10, true);
    stampPartId(segGeom, stalkPartId);
    const segMesh = new THREE.Mesh(segGeom, mats.stalk);
    segMesh.castShadow = true;
    segMesh.receiveShadow = true;
    segGroup.add(segMesh);
  }

  // Broad heart-ovate veined green leaves attached directly to flexing stalk segments (ref_13!)
  const attachLeafToSeg = (
    segIdx: number,
    yFrac: number,
    len: number,
    w: number,
    yawOff: number,
    pitch: number,
  ) => {
    const leafGeom = createBroadLeafGeometry(len, w, 0.28, 8, 6);
    leafGeom.rotateX(pitch);
    leafGeom.rotateY(yawOff);
    const leafMesh = makeTaggedMesh(ctx, leafGeom, mats.leaf);
    leafMesh.position.set(0, segLengths[segIdx] * yFrac, 0);
    stalkSegments[segIdx].add(leafMesh);
  };
  attachLeafToSeg(0, 0.85, 0.58, 0.38, -1.12, -0.24);
  attachLeafToSeg(1, 0.62, 0.64, 0.40, 1.22, -0.18);
  attachLeafToSeg(2, 0.48, 0.54, 0.34, 1.02, -0.30);
  attachLeafToSeg(2, 0.72, 0.46, 0.30, -1.18, -0.28);

  // Lush spiky grass tuft hugging the base of the stalk (ref_13)
  const baseGrass = buildGrassTuftMesh(ctx, mats.leaf, {
    blades: 9,
    height: 0.44,
    width: 0.08,
    spread: 0.18,
    seed: seed + 19,
  });
  baseGrass.position.set(stalkSegments[0].position.x, 0, stalkSegments[0].position.z + 0.04);
  root.add(baseGrass);

  // CUTE SMALLER FORWARD-FACING SUNFLOWER BLOSSOM riding on seg1 (bounces sympathetically with stalk!)
  const frontBloomPivot = new THREE.Group();
  frontBloomPivot.position.set(-0.02, segLengths[1] * 0.55, 0.16);
  frontBloomPivot.rotation.set(-0.20, (index - 1) * 0.08, 0);
  stalkSegments[1].add(frontBloomPivot);

  const miniDiskR = 0.165;
  const miniCenter = buildOrganicSeedCenter(
    ctx,
    { heartSeed: mats.seedHeart, pollenRing: mats.seedPollen },
    miniDiskR,
    0.085,
    18,
    seed + 301,
  );
  miniCenter.rotation.x = Math.PI * 0.5;
  frontBloomPivot.add(miniCenter);

  // 2 lush staggered rings of twisted mini petals on the front-facing blossom
  const miniOuterParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const miniInnerParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  for (let ring = 0; ring < 2; ring++) {
    const count = ring === 0 ? 11 : 12;
    const target = ring === 0 ? miniInnerParts : miniOuterParts;
    for (let p = 0; p < count; p++) {
      const az = (p / count) * Math.PI * 2 + ring * (Math.PI / count) + (rand() - 0.5) * 0.08;
      const petal = createTwistedSunflowerPetalGeometry({
        length: (ring === 0 ? 0.16 : 0.195) * (0.92 + rand() * 0.16),
        width: ring === 0 ? 0.085 : 0.095,
        cupDepth: 0.022,
        archZ: ring === 0 ? -0.02 : 0.028,
        tipCurl: (rand() - 0.4) * 0.03,
        twistAngle: (rand() - 0.5) * 0.34,
        asymmetry: (rand() - 0.5) * 0.6,
        edgeWaveAmp: 0.008,
        tipPointiness: 1.05,
        segsL: 6,
        segsW: 3,
      });
      petal.rotateX(ring === 0 ? 0.05 : 0.22);
      petal.translate(0, miniDiskR * 0.84, ring === 0 ? 0.014 : -0.012);
      petal.rotateZ(az);
      target.push({ geometry: petal });
    }
  }
  const miniInnerMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(miniInnerParts, ctx.allocatePartId),
    mats.petalBright,
  );
  const miniOuterMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(miniOuterParts, ctx.allocatePartId),
    mats.petalMid,
  );
  miniInnerMesh.castShadow = miniOuterMesh.castShadow = true;
  frontBloomPivot.add(miniOuterMesh, miniInnerMesh);

  // GIANT TRAMPOLINE SUNFLOWER HEAD mounted right at the tip of the elastic gooseneck `seg3`!
  const headPivot = new THREE.Group();
  headPivot.position.set(0, segLengths[3], 0);
  // Counter-rotate cumulative rest stalk bend so ALL 3 giant heads sit as broad, gently angled
  // (~14 deg downhill left, ~10 deg toward camera) horizontal trampoline pads with clean daylight (ref_13)!
  const cumRestRotZ = baseSegRotZ.reduce((a, b) => a + b, 0);
  const cumRestRotX = baseSegRotX.reduce((a, b) => a + b, 0);
  const baseHeadRotZ = 0.22 - cumRestRotZ;
  const baseHeadRotX = 0.16 - cumRestRotX;
  headPivot.rotation.set(baseHeadRotX, 0, baseHeadRotZ);
  stalkSegments[3].add(headPivot);

  // Rich organic bumpy Fibonacci seed center (trampoline face!)
  const seedCenter = buildOrganicSeedCenter(
    ctx,
    { heartSeed: mats.seedHeart, pollenRing: mats.seedPollen },
    diskRadius,
    0.125,
    38,
    seed + 500,
  );
  headPivot.add(seedCenter);

  // Overlapping pointed green sepal calyx under the seed disk
  const calyxMesh = buildLayeredCalyx(ctx, mats.leaf, diskRadius, seed + 600);
  headPivot.add(calyxMesh);

  // 3 LUSH MULTI-LAYERED CROWNS OF WIDE INDIVIDUALLY CURVED & TWISTED GOLDEN PETALS (ref_13!)
  // ~22% wider fuller petals catch warm sunlight while preserving clean stair-step daylight!
  const petalRings: THREE.Group[] = [];
  const crownSpecs = [
    {
      // Inner short perked golden crown curling softly up around the seed cushion
      count: 11,
      mat: mats.petalBright,
      lenFrac: 0.50,
      wFrac: 0.29,
      droopBase: Math.PI * 0.42,
      yOff: 0.024,
      rOffFrac: 0.80,
      archMul: -0.10,
      curlMul: -0.06,
      twistSpread: 0.30,
      phaseOff: 0.12,
    },
    {
      // Primary hero mid-ring petals: lush broad golden petals, S-curved & gently twisted!
      count: 14,
      mat: mats.petalMid,
      lenFrac: 0.70,
      wFrac: 0.36,
      droopBase: Math.PI * 0.50,
      yOff: 0.006,
      rOffFrac: 0.84,
      archMul: 0.10,
      curlMul: 0.11,
      twistSpread: 0.34,
      phaseOff: 0.0,
    },
    {
      // Outer warm golden-amber under-crown widening the silhouette ~22% with soft downward tip curl
      count: 14,
      mat: mats.petalDeep,
      lenFrac: 0.76,
      wFrac: 0.38,
      droopBase: Math.PI * 0.58,
      yOff: -0.024,
      rOffFrac: 0.84,
      archMul: 0.16,
      curlMul: 0.18,
      twistSpread: 0.32,
      phaseOff: Math.PI / 14,
    },
  ];

  for (const cs of crownSpecs) {
    const ringGroup = new THREE.Group();
    const parts: Array<{ geometry: THREE.BufferGeometry }> = [];

    for (let p = 0; p < cs.count; p++) {
      const az =
        (p / cs.count) * Math.PI * 2 + cs.phaseOff + (rand() - 0.5) * 0.08;
      const pLen = diskRadius * cs.lenFrac * (0.90 + rand() * 0.20);
      const pW = diskRadius * cs.wFrac * (0.90 + rand() * 0.20);
      const petal = createTwistedSunflowerPetalGeometry({
        length: pLen,
        width: pW,
        cupDepth: pW * (0.16 + rand() * 0.10),
        archZ: pLen * cs.archMul + (rand() - 0.5) * pLen * 0.06,
        tipCurl: pLen * cs.curlMul * (0.5 + rand() * 0.9),
        twistAngle: (rand() - 0.5) * cs.twistSpread,
        asymmetry: (rand() - 0.5) * 0.65,
        edgeWaveAmp: pW * 0.075,
        tipPointiness: 1.06 + (rand() - 0.5) * 0.16,
        segsL: 8,
        segsW: 4,
      });

      const localDroop = cs.droopBase + (rand() - 0.5) * 0.12;
      petal.rotateX(localDroop);
      petal.translate(0, cs.yOff, diskRadius * cs.rOffFrac);
      petal.rotateY(az);
      parts.push({ geometry: petal });
    }

    const ringMesh = new THREE.Mesh(
      mergeGeometriesWithPartIds(parts, ctx.allocatePartId),
      cs.mat,
    );
    ringMesh.castShadow = true;
    ringMesh.receiveShadow = true;
    ringGroup.add(ringMesh);
    headPivot.add(ringGroup);
    petalRings.push(ringGroup);
  }

  return {
    root,
    stalkSegments,
    baseSegRotZ,
    baseSegRotX,
    headPivot,
    baseHeadRotZ,
    baseHeadRotX,
    petalRings,
    frontBloomPivot,
    index,
    hitTime,
  };
}

/** Builds a charming upright yellow daisy/mini-sunflower with multi-layered curved petals & bumpy center (ref_14..16). */
function buildTrackDaisy(
  ctx: BuildContext,
  mats: {
    petalLight: THREE.Material;
    petalWarm: THREE.Material;
    centerHeart: THREE.Material;
    centerPollen: THREE.Material;
    stem: THREE.Material;
    leaf: THREE.Material;
  },
  height: number,
  headRadius: number,
  seed: number,
): THREE.Group {
  const rand = mulberry32(seed);
  const group = new THREE.Group();

  const leanX = (rand() - 0.5) * 0.06;
  const leanZ = 0.04 + rand() * 0.04;
  const stemCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(leanX * 0.5, height * 0.52, leanZ * 0.45),
    new THREE.Vector3(leanX, height, leanZ),
  ]);
  const stemMesh = makeTaggedMesh(
    ctx,
    createTaperedCurveGeometry(stemCurve, 0.026, 0.02, 8, 6),
    mats.stem,
  );
  group.add(stemMesh);

  // Two slender opposite stem leaves halfway up (ref_14 & ref_15)
  const leafParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  for (let side = -1; side <= 1; side += 2) {
    const pt = stemCurve.getPointAt(side < 0 ? 0.36 : 0.44);
    const leaf = createLanceLeafGeometry({
      length: 0.24 + rand() * 0.06,
      width: 0.056,
      arch: 0.065,
      segsL: 5,
      segsW: 2,
    });
    leaf.rotateX(1.05 + (rand() - 0.5) * 0.18);
    leaf.rotateY(side * Math.PI * 0.5 + (rand() - 0.5) * 0.25);
    leaf.translate(pt.x, pt.y, pt.z);
    leafParts.push({ geometry: leaf });
  }
  const leavesMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(leafParts, ctx.allocatePartId),
    mats.leaf,
  );
  leavesMesh.castShadow = true;
  group.add(leavesMesh);

  // Daisy head with bumpy organic seed center + 2 staggered rings of gently twisted petals
  const headGroup = new THREE.Group();
  headGroup.position.set(leanX, height, leanZ);
  headGroup.rotation.x = -0.22;
  headGroup.rotation.y = (rand() - 0.5) * 0.28;
  group.add(headGroup);

  const center = buildOrganicSeedCenter(
    ctx,
    { heartSeed: mats.centerHeart, pollenRing: mats.centerPollen },
    headRadius * 0.52,
    0.075,
    14,
    seed + 71,
  );
  center.rotation.x = Math.PI * 0.5;
  headGroup.add(center);

  const innerParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const outerParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  for (let ring = 0; ring < 2; ring++) {
    const count = ring === 0 ? 10 : 10;
    const target = ring === 0 ? innerParts : outerParts;
    for (let p = 0; p < count; p++) {
      const az = (p / count) * Math.PI * 2 + ring * (Math.PI / count) + rand() * 0.08;
      const petal = createTwistedSunflowerPetalGeometry({
        length: headRadius * (ring === 0 ? 0.78 : 0.90) * (0.92 + rand() * 0.16),
        width: headRadius * (ring === 0 ? 0.38 : 0.42),
        cupDepth: headRadius * 0.10,
        archZ: ring === 0 ? -headRadius * 0.05 : headRadius * 0.09,
        tipCurl: (rand() - 0.4) * headRadius * 0.12,
        twistAngle: (rand() - 0.5) * 0.30,
        asymmetry: (rand() - 0.5) * 0.5,
        edgeWaveAmp: headRadius * 0.03,
        tipPointiness: 0.78,
        segsL: 5,
        segsW: 3,
      });
      petal.rotateX(ring === 0 ? 0.04 : 0.20);
      petal.translate(0, headRadius * 0.44, ring === 0 ? 0.012 : -0.012);
      petal.rotateZ(az);
      target.push({ geometry: petal });
    }
  }
  const innerMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(innerParts, ctx.allocatePartId),
    mats.petalLight,
  );
  const outerMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(outerParts, ctx.allocatePartId),
    mats.petalWarm,
  );
  innerMesh.castShadow = outerMesh.castShadow = true;
  headGroup.add(outerMesh, innerMesh);

  return group;
}

/** Builds a flanking cluster of yellow daffodils/buttercups (stems + flared yellow star petals + central cup). */
function buildDaffodilCluster(
  ctx: BuildContext,
  mats: { petal: THREE.Material; cup: THREE.Material; stem: THREE.Material; leaf: THREE.Material },
  count: number,
  seed: number,
  scale = 1.0,
): THREE.Group {
  const rand = mulberry32(seed);
  const group = new THREE.Group();
  const stemParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const petalParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const cupParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const leafParts: Array<{ geometry: THREE.BufferGeometry }> = [];

  for (let i = 0; i < count; i++) {
    const angle = (i / Math.max(1, count)) * Math.PI * 2 + rand() * 0.4;
    const dist = (0.07 + rand() * 0.1) * scale;
    const bx = Math.cos(angle) * dist * 0.4;
    const bz = Math.sin(angle) * dist * 0.4;
    const tx = Math.cos(angle) * dist * 1.45;
    const tz = Math.sin(angle) * dist * 1.45;
    const h = (0.48 + rand() * 0.24) * scale;

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(bx, 0, bz),
      new THREE.Vector3((bx + tx) * 0.5, h * 0.55, (bz + tz) * 0.5),
      new THREE.Vector3(tx, h, tz),
    ]);
    stemParts.push({
      geometry: createTaperedCurveGeometry(curve, 0.022 * scale, 0.015 * scale, 7, 6),
    });

    const bloomYaw = angle;
    const bloomTilt = 0.25 + rand() * 0.25;
    for (let p = 0; p < 6; p++) {
      const pAz = (p / 6) * Math.PI * 2;
      const petal = createSculptedPetalGeometry({
        length: 0.17 * scale,
        width: 0.10 * scale,
        cupDepth: 0.02 * scale,
        archZ: 0.02 * scale,
        tipPointiness: 0.95,
        segsL: 4,
        segsW: 2,
      });
      petal.rotateX(1.18);
      petal.rotateY(pAz);
      petal.rotateX(bloomTilt);
      petal.rotateY(bloomYaw);
      petal.translate(tx, h, tz);
      petalParts.push({ geometry: petal });
    }

    const cupPts = [
      new THREE.Vector2(0.01 * scale, 0),
      new THREE.Vector2(0.055 * scale, 0.05 * scale),
      new THREE.Vector2(0.075 * scale, 0.11 * scale),
      new THREE.Vector2(0.058 * scale, 0.095 * scale),
    ];
    const cupGeom = new THREE.LatheGeometry(cupPts, 10);
    cupGeom.rotateX(bloomTilt);
    cupGeom.rotateY(bloomYaw);
    cupGeom.translate(tx, h, tz);
    cupParts.push({ geometry: cupGeom });

    const leaf = createLanceLeafGeometry({
      length: (0.36 + rand() * 0.14) * scale,
      width: 0.07 * scale,
      arch: 0.11 * scale,
      segsL: 5,
      segsW: 2,
    });
    leaf.rotateX(0.24 + rand() * 0.24);
    leaf.rotateY(angle + 0.35);
    leaf.translate(bx, 0, bz);
    leafParts.push({ geometry: leaf });
  }

  const stemMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(stemParts, ctx.allocatePartId),
    mats.stem,
  );
  const petalMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(petalParts, ctx.allocatePartId),
    mats.petal,
  );
  const cupMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(cupParts, ctx.allocatePartId),
    mats.cup,
  );
  const leafMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(leafParts, ctx.allocatePartId),
    mats.leaf,
  );
  stemMesh.castShadow = petalMesh.castShadow = cupMesh.castShadow = leafMesh.castShadow = true;
  group.add(stemMesh, leafMesh, petalMesh, cupMesh);
  return group;
}

/**
 * Deterministic underdamped elastic spring oscillator triggered at `tHit`.
 * Produces a snappy downward trampoline dip followed by juicy damped sinusoidal overshoots!
 * Returns 0 cleanly outside [tHit, tHit + duration] so t=0 === t=36 seamlessly.
 */
function elasticReboundOsc(t: number, tHit: number, duration = 1.65): {
  disp: number; // + = downward dip, - = upward elastic overshoot
  vel: number; // normalized angular velocity cue for phase-lagged petal flutter
} {
  const dt = t - tHit;
  if (dt < 0 || dt > duration) return { disp: 0, vel: 0 };
  const omega = 14.5; // crisp spring frequency (~2.3 Hz lively botanical twang)
  const decay = 2.65;
  // Smooth fade-out envelope in final 25% so curve hits exact 0 without discontinuity
  const fade = dt > duration * 0.72
    ? Math.pow(1 - (dt - duration * 0.72) / (duration * 0.28), 2)
    : 1.0;
  const env = Math.exp(-decay * dt) * fade;
  const disp = Math.sin(omega * dt) * env;
  const vel = Math.cos(omega * dt) * env;
  return { disp, vel };
}

export function buildTier3Yellow(ctx: BuildContext): SceneModuleHandle {
  const group = new THREE.Group();
  group.name = 'flora-tier3-yellow';

  const tier = TIERS[2];
  const y = tier.y;

  // All materials strictly via shared StyleKit (`ctx.createPencilMaterial`)
  const petalBrightMat = createFoliageMaterial(ctx, 2, '#f9e36d', '#cfa428', {
    hatchScale: 1.5,
    hatchStrength: 0.70,
  });
  const petalMidMat = createFoliageMaterial(ctx, 2, '#f2cf4e', '#c0901e', {
    hatchScale: 1.55,
    hatchStrength: 0.76,
  });
  const petalDeepMat = createFoliageMaterial(ctx, 2, '#e3ad34', '#a87014', {
    hatchScale: 1.6,
    hatchStrength: 0.80,
  });
  // Bright cream-white petals with golden-yellow centers for Tier 3 track daisies (ref_14 & ref_15!)
  const daisyPetalLightMat = createFoliageMaterial(ctx, 2, '#fbf6e2', '#dfd4ad', {
    hatchScale: 1.45,
    hatchStrength: 0.52,
    grainStrength: 0.55,
  });
  const daisyPetalWarmMat = createFoliageMaterial(ctx, 2, '#f4eac5', '#cfc190', {
    hatchScale: 1.5,
    hatchStrength: 0.58,
    grainStrength: 0.58,
  });
  const daisyCenterHeartMat = createFoliageMaterial(ctx, 2, '#e2be4e', '#b08622', {
    hatchScale: 1.6,
    hatchStrength: 0.76,
    doubleSided: false,
  });
  const daisyCenterPollenMat = createFoliageMaterial(ctx, 2, '#f5d96c', '#c79f2a', {
    hatchScale: 1.55,
    hatchStrength: 0.70,
    doubleSided: false,
  });
  const seedHeartMat = createFoliageMaterial(ctx, 2, '#a4793f', '#66451e', {
    hatchScale: 1.8,
    hatchStrength: 0.86,
    doubleSided: false,
  });
  const seedPollenMat = createFoliageMaterial(ctx, 2, '#bc9048', '#7d5622', {
    hatchScale: 1.7,
    hatchStrength: 0.80,
    doubleSided: false,
  });
  const stalkMat = createFoliageMaterial(ctx, 2, '#5c9d4f', '#366830', { doubleSided: false });
  const leafMat = createFoliageMaterial(ctx, 2, PALETTE.leafGreen, PALETTE.leafDark);

  // 1. HERO 3-STEP ELASTIC LAYERED-PETAL GIANT SUNFLOWERS (ref_13, upgraded!)
  const sunflowerAngles = [0.405 * Math.PI, 0.448 * Math.PI, 0.490 * Math.PI];
  // Crisp stair-stepped disk radii leaving clear daylight between all 3 horizontal trampolines (ref_13)
  const diskRadii = [0.47, 0.44, 0.41];
  const sunflowerHitTimes = [12.88, 13.22, 13.52];
  const sunflowerRigs: ElasticSunflowerRig[] = [];

  for (let i = 0; i < 3; i++) {
    const rig = buildElasticGiantSunflower(
      ctx,
      {
        petalBright: petalBrightMat,
        petalMid: petalMidMat,
        petalDeep: petalDeepMat,
        seedHeart: seedHeartMat,
        seedPollen: seedPollenMat,
        stalk: stalkMat,
        leaf: leafMat,
      },
      i,
      ANCHORS.sunflowerBases[i],
      ANCHORS.sunflowerDiskCenters[i],
      sunflowerAngles[i],
      diskRadii[i],
      sunflowerHitTimes[i],
      3001 + i * 37,
    );
    group.add(rig.root);
    sunflowerRigs.push(rig);
  }

  // 2. HERO ROW OF SMALL CREAM-PETAL DAISIES WITH YELLOW CENTERS BEHIND TIER 3 TRACK (ref_14, ref_15, ref_16)
  const daisyTargets: DaisyTarget[] = [];
  const allDaisyAngles = [
    0.514 * Math.PI,
    ...ANCHORS.daisyRowAngles,
    0.664 * Math.PI,
  ];
  const daisyHeights = [0.76, 0.94, 0.84, 0.68, 0.92, 0.82, 0.98];

  allDaisyAngles.forEach((theta, idx) => {
    const h = daisyHeights[idx % daisyHeights.length];
    const daisy = buildTrackDaisy(
      ctx,
      {
        petalLight: daisyPetalLightMat,
        petalWarm: daisyPetalWarmMat,
        centerHeart: daisyCenterHeartMat,
        centerPollen: daisyCenterPollenMat,
        stem: stalkMat,
        leaf: leafMat,
      },
      h,
      0.22 + (idx % 2) * 0.02,
      3100 + idx * 23,
    );
    const pos = tierPos(ANCHORS.daisyRowRadius, theta, y);
    daisy.position.copy(pos);
    daisy.rotation.y = yawTowardCenter(theta);
    group.add(daisy);
    daisyTargets.push({ pivot: daisy, worldPos: pos, phase: idx * 0.85 });
  });

  // Foreground spiky grass tuft on inner front lip of Tier 3 (ref_14 & ref_15)
  const frontGrass = buildGrassTuftMesh(ctx, leafMat, {
    blades: 7,
    height: 0.36,
    width: 0.075,
    spread: 0.1,
    seed: 3180,
  });
  frontGrass.position.copy(tierPos(8.06, 0.522 * Math.PI, y));
  frontGrass.rotation.y = yawTowardCenter(0.522 * Math.PI);
  group.add(frontGrass);

  // 3. FLANKING YELLOW FLORA (daffodils/buttercups & grass tufts, left & right arcs, ref_00, ref_17, ref_33)
  const leftAngles = [
    0.745 * Math.PI,
    0.790 * Math.PI,
    0.838 * Math.PI,
    0.888 * Math.PI,
    0.940 * Math.PI,
  ];
  const rightAngles = [
    0.352 * Math.PI,
    0.304 * Math.PI,
    0.252 * Math.PI,
    0.200 * Math.PI,
    0.148 * Math.PI,
    0.095 * Math.PI,
    0.045 * Math.PI,
  ];

  const wingPlacements = [
    ...leftAngles.map((theta, i) => ({ theta, idx: i })),
    ...rightAngles.map((theta, i) => ({ theta, idx: i + 20 })),
  ];

  for (const wp of wingPlacements) {
    const rand = mulberry32(3300 + wp.idx * 29);
    const r = 8.65 + (rand() - 0.5) * 0.45;
    const pos = tierPos(r, wp.theta, y);
    const cluster = buildDaffodilCluster(
      ctx,
      { petal: petalBrightMat, cup: petalDeepMat, stem: stalkMat, leaf: leafMat },
      3 + (wp.idx % 2),
      3400 + wp.idx * 17,
      0.92 + rand() * 0.18,
    );
    cluster.position.copy(pos);
    cluster.rotation.y = yawTowardCenter(wp.theta) + (rand() - 0.5) * 0.35;
    group.add(cluster);
    daisyTargets.push({ pivot: cluster, worldPos: pos, phase: wp.idx * 0.65 });

    if (wp.idx % 2 === 0) {
      const grass = buildGrassTuftMesh(ctx, leafMat, {
        blades: 6,
        height: 0.28 + rand() * 0.1,
        width: 0.068,
        spread: 0.11,
        seed: 3500 + wp.idx,
      });
      grass.position.copy(tierPos(r - 0.26, wp.theta + 0.015 * Math.PI, y));
      grass.rotation.y = yawTowardCenter(wp.theta);
      group.add(grass);
    }
  }

  // Calibrated cumulative elastic joint weights (sum Z = 0.16 rad -> ~9 deg lively flex, NEVER colliding!)
  const bendWeightsZ = [0.02, 0.035, 0.05, 0.055];
  const bendWeightsX = [0.015, 0.025, 0.035, 0.04];

  return {
    group,
    update(state: AnimationState) {
      // JUICY ELASTIC SPRING BEND + DAMPED SINUSOIDAL REBOUND keeping trampoline heads horizontal & daylight-clear!
      for (const rig of sunflowerRigs) {
        const b = state.sunflowerBounces[rig.index] ?? 0;
        const osc = elasticReboundOsc(state.t, rig.hitTime, 1.65);

        // Combine primary choreography impulse with long underdamped sinusoidal follow-through rebound
        const flex = b * 0.55 + osc.disp * 0.45;
        const idleSway = periodicSin(state.t, 3, rig.index * 1.35) * 0.012;

        // Pronounced vertical spring compression + upward overshoot on trampoline impact (ref_13!)
        const squashY = 1 - 0.14 * b - 0.065 * osc.disp;
        const stretchXZ = 1 + 0.055 * b + 0.025 * osc.disp;
        rig.root.scale.set(stretchXZ, squashY, stretchXZ);

        // Gentle progressive elastic whip-bend along all 4 chained stalk segments (cumulative <= ~12 deg!)
        for (let s = 0; s < 4; s++) {
          const lagWave = s > 0 ? osc.vel * 0.022 * (s / 3) : 0;
          rig.stalkSegments[s].rotation.z =
            rig.baseSegRotZ[s] + flex * bendWeightsZ[s] + lagWave + idleSway * (0.25 + 0.15 * s);
          rig.stalkSegments[s].rotation.x =
            rig.baseSegRotX[s] + flex * bendWeightsX[s];
        }

        // Counter-stabilize head slightly so trampoline disk stays broadly horizontal (~14–22 deg)
        // with a snappy sinusoidal wobble recoil instead of tipping vertical into neighboring sunflowers!
        rig.headPivot.rotation.z =
          rig.baseHeadRotZ - flex * 0.05 - osc.vel * 0.06 + idleSway * 0.4;
        rig.headPivot.rotation.x =
          rig.baseHeadRotX + flex * 0.06 - osc.vel * 0.04;

        // Sympathetic playful nod on the smaller front-facing sunflower blossom!
        rig.frontBloomPivot.rotation.x = -0.20 + flex * 0.22 - osc.vel * 0.09;
        rig.frontBloomPivot.rotation.z = osc.vel * 0.12 + idleSway * 1.2;

        // Phase-lagged secondary petal crown flutter (petals flex up on downward dip, snap down on rebound!)
        for (let rIdx = 0; rIdx < rig.petalRings.length; rIdx++) {
          const ring = rig.petalRings[rIdx];
          const ringFlex = (rIdx + 1) * 0.35;
          const flutter = (flex * 0.16 - osc.vel * 0.18) * ringFlex;
          ring.position.y = flutter * 0.12;
          ring.scale.set(1 + flutter * 0.08, 1 + flutter * 0.44, 1 + flutter * 0.08);
          ring.rotation.z = -osc.vel * 0.05 * ringFlex;
        }
      }

      // Gentle sway & orb-proximity elastic bob on Tier 3 daisies and daffodils
      for (const d of daisyTargets) {
        const breeze = periodicSin(state.t, 4, d.phase) * 0.036;
        let orbBob = 0;
        if (state.orbVisible) {
          const distSq = d.worldPos.distanceToSquared(state.orbPos);
          if (distSq < 2.2 * 2.2) {
            const prox = 1 - Math.sqrt(distSq) / 2.2;
            orbBob = prox * prox * 0.19;
          }
        }
        d.pivot.rotation.z = breeze;
        d.pivot.rotation.x = -orbBob;
      }
    },
  };
}
