import * as THREE from 'three';
import { ANCHORS, PALETTE, TIERS, tierPos } from '../constants';
import type { AnimationState, BuildContext, SceneModuleHandle } from '../types';
import {
  buildGrassTuftMesh,
  createFoliageMaterial,
  createLanceLeafGeometry,
  createSculptedPetalGeometry,
  createTaperedCurveGeometry,
  makeTaggedMesh,
  mergeGeometriesWithPartIds,
  mulberry32,
  periodicSin,
  yawTowardCenter,
} from './helpers';

interface SwayTarget {
  pivot: THREE.Object3D;
  worldPos: THREE.Vector3;
  baseRotX: number;
  baseRotZ: number;
  phase: number;
  amp: number;
}

/** Sculpted organic mushroom stem (bulbous foot, soft taper, subtle hand-drawn contour). */
function createMushroomStemGeometry(height: number, rBase: number, rTop: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // Slight foot flare at base, gentle slender waist near top
    const footFlare = Math.pow(1 - t, 3) * 0.18 * rBase;
    const belly = Math.sin(t * Math.PI) * 0.06 * rBase;
    const r = THREE.MathUtils.lerp(rBase, rTop, Math.pow(t, 0.85)) + footFlare + belly;
    pts.push(new THREE.Vector2(Math.max(0.002, r), t * height));
  }
  const geom = new THREE.LatheGeometry(pts, 18);
  geom.computeVertexNormals();
  return geom;
}

/** Flared pleated collar skirt (annulus) wrapping the upper toadstool stem (ref_04). */
function createCollarSkirtGeometry(rTop: number, rBottom: number, height: number): THREE.BufferGeometry {
  const segU = 20;
  const segV = 5;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 bottom flared rim -> 1 top hugging stem
    const y = v * height;
    const flareCurve = Math.pow(1 - v, 0.72);
    const baseR = THREE.MathUtils.lerp(rTop, rBottom, flareCurve);

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = u * Math.PI * 2;
      const wave = 1 + 0.055 * Math.sin(theta * 5) * (1 - v);
      const r = baseR * wave;
      positions.push(Math.cos(theta) * r, y, Math.sin(theta) * r);
      uvs.push(u, v);
    }
  }

  const stride = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * stride + iu;
      const b = (iv + 1) * stride + iu;
      const c = (iv + 1) * stride + (iu + 1);
      const d = iv * stride + (iu + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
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
 * Smooth wide curved fly-agaric dome cap profile.
 * Returns both geometry and a surface evaluator (r, y, normal) so 3D cream spots sit flush on top!
 */
function createToadstoolCapData(radius: number, height: number): {
  capGeom: THREE.BufferGeometry;
  gillGeom: THREE.BufferGeometry;
  sampleSurface: (fracR: number, azim: number) => { pos: THREE.Vector3; normal: THREE.Vector3 };
} {
  // Profile curve: u in [0..1] from apex to rim
  const profileY = (u: number): number => {
    // Broad gently rounded dome like ref_04 (high crown, smooth round lip)
    return height * Math.pow(Math.max(0, 1 - Math.pow(u, 2.05)), 0.58);
  };
  const profileR = (u: number): number => {
    return radius * Math.sin(u * Math.PI * 0.5);
  };

  const capPts: THREE.Vector2[] = [];
  const segs = 16;
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    capPts.push(new THREE.Vector2(Math.max(0.001, profileR(u)), profileY(u)));
  }
  // Soft tucked rim returning slightly underneath
  capPts.push(new THREE.Vector2(radius * 0.96, -height * 0.05));
  const capGeom = new THREE.LatheGeometry(capPts, 28);
  capGeom.computeVertexNormals();

  // Pale cream gill underside disk slightly recessed
  const gillPts: THREE.Vector2[] = [
    new THREE.Vector2(0.002, height * 0.14),
    new THREE.Vector2(radius * 0.45, height * 0.04),
    new THREE.Vector2(radius * 0.95, -height * 0.045),
  ];
  const gillGeom = new THREE.LatheGeometry(gillPts, 24);
  gillGeom.computeVertexNormals();

  const sampleSurface = (fracR: number, azim: number) => {
    const u = THREE.MathUtils.clamp(fracR, 0.04, 0.88);
    const eps = 0.015;
    const r0 = profileR(u);
    const y0 = profileY(u);
    const dr = profileR(Math.min(1, u + eps)) - profileR(Math.max(0, u - eps));
    const dy = profileY(Math.min(1, u + eps)) - profileY(Math.max(0, u - eps));
    // Outward normal in radial-Y plane is (-dy, dr) normalized
    const len = Math.hypot(dr, dy) || 1;
    const nr = -dy / len;
    const ny = dr / len;

    const cosA = Math.cos(azim);
    const sinA = Math.sin(azim);
    return {
      pos: new THREE.Vector3(r0 * cosA, y0, r0 * sinA),
      normal: new THREE.Vector3(nr * cosA, ny, nr * sinA).normalize(),
    };
  };

  return { capGeom, gillGeom, sampleSurface };
}

/**
 * Conformal flush curved oval toadstool spot projected directly onto the dome's exact surface!
 * Eliminates raised wafer bumps protruding off the silhouette rim in hero_04 while keeping
 * crisp hand-inked oval contours cleanly clear of G-buffer depth quantization.
 */
function createConformalOvalSpotGeometry(
  rx: number,
  rz: number,
  centerFracR: number,
  centerAzim: number,
  spinAngle: number,
  capRadius: number,
  sampleSurface: (fracR: number, azim: number) => { pos: THREE.Vector3; normal: THREE.Vector3 },
): THREE.BufferGeometry {
  const { pos: cPos, normal: cNorm } = sampleSurface(centerFracR, centerAzim);

  // Build orthonormal tangent frame (T1, T2) rotated by spinAngle on the dome surface
  const refVec = Math.abs(cNorm.y) < 0.95 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const tA = new THREE.Vector3().crossVectors(refVec, cNorm).normalize();
  const tB = new THREE.Vector3().crossVectors(cNorm, tA).normalize();
  const cosS = Math.cos(spinAngle);
  const sinS = Math.sin(spinAngle);
  const T1 = tA.clone().multiplyScalar(cosS).addScaledVector(tB, sinS);
  const T2 = tA.clone().multiplyScalar(-sinS).addScaledVector(tB, cosS);

  const segU = 18;
  const segV = 4;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const cand = new THREE.Vector3();

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 center -> 1 outer oval rim
    // Whisper-thin conformal lift (0.007 center -> 0.005 rim): flush on silhouette, zero z-fighting!
    const lift = THREE.MathUtils.lerp(0.0072, 0.0052, v * v);
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = u * Math.PI * 2;
      const lx = Math.cos(theta) * v * rx;
      const lz = Math.sin(theta) * v * rz;
      cand.copy(cPos).addScaledVector(T1, lx).addScaledVector(T2, lz);

      // Project exact XZ coordinates back onto the mathematical dome profile
      const rW = Math.hypot(cand.x, cand.z);
      const aW = Math.atan2(cand.z, cand.x);
      const uW = (2 / Math.PI) * Math.asin(THREE.MathUtils.clamp(rW / capRadius, 0.002, 0.94));
      const { pos: sPos, normal: sNorm } = sampleSurface(uW, aW);

      positions.push(
        sPos.x + sNorm.x * lift,
        sPos.y + sNorm.y * lift,
        sPos.z + sNorm.z * lift,
      );
      normals.push(sNorm.x, sNorm.y, sNorm.z);
      uvs.push(0.5 + 0.5 * Math.cos(theta) * v, 0.5 + 0.5 * Math.sin(theta) * v);
    }
  }

  const stride = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * stride + iu;
      const b = (iv + 1) * stride + iu;
      const c = (iv + 1) * stride + (iu + 1);
      const d = iv * stride + (iu + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  return geom;
}

/** Sculpted shallow red cup/half-bowl blossom head for the tiny toadstool/poppy clusters (ref_04). */
function createRedCupHeadGeometry(radius: number, depth: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = Math.max(0.002, radius * Math.sin(t * Math.PI * 0.5));
    const y = depth * (1 - Math.cos(t * Math.PI * 0.5));
    pts.push(new THREE.Vector2(r, y));
  }
  // Thickened inner lip dipping slightly down so it reads clearly as a cute cupped bloom
  pts.push(new THREE.Vector2(radius * 0.84, depth * 0.92));
  pts.push(new THREE.Vector2(radius * 0.42, depth * 0.72));
  pts.push(new THREE.Vector2(0.002, depth * 0.66));
  const geom = new THREE.LatheGeometry(pts, 16);
  geom.computeVertexNormals();
  return geom;
}

/** Builds a complete Fly-Agaric spotted red toadstool with spring pivot and raised 3D spots. */
function buildFlyAgaricToadstool(
  ctx: BuildContext,
  mats: {
    cap: THREE.Material;
    stem: THREE.Material;
    spot: THREE.Material;
  },
  opts: {
    stemHeight: number;
    stemRBase: number;
    stemRTop: number;
    capRadius: number;
    capHeight: number;
    hasCollar: boolean;
    spotCount: number;
    seed: number;
  },
): { root: THREE.Group; capPivot: THREE.Group } {
  const rand = mulberry32(opts.seed);
  const root = new THREE.Group();

  const stemGeom = createMushroomStemGeometry(opts.stemHeight, opts.stemRBase, opts.stemRTop);
  const stemMesh = makeTaggedMesh(ctx, stemGeom, mats.stem);
  root.add(stemMesh);

  if (opts.hasCollar) {
    const collarH = opts.stemHeight * 0.22;
    const collarGeom = createCollarSkirtGeometry(
      opts.stemRTop * 1.04,
      opts.stemRBase * 1.38,
      collarH,
    );
    const collarMesh = makeTaggedMesh(ctx, collarGeom, mats.stem);
    collarMesh.position.y = opts.stemHeight * 0.58;
    root.add(collarMesh);
  }

  const capPivot = new THREE.Group();
  capPivot.position.y = opts.stemHeight * 0.92;
  root.add(capPivot);

  const { capGeom, gillGeom, sampleSurface } = createToadstoolCapData(opts.capRadius, opts.capHeight);
  const capMesh = makeTaggedMesh(ctx, capGeom, mats.cap);
  const gillMesh = makeTaggedMesh(ctx, gillGeom, mats.stem);
  capPivot.add(capMesh, gillMesh);

  // Place 6–8 flush conformal cream-white oval spots cleanly nested onto the curved red dome cap (ref_04)
  const spotParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const ringCount = opts.spotCount - 1;

  const spotSpecs: Array<{ fracR: number; azim: number; rx: number; rz: number }> = [
    {
      fracR: 0.25,
      azim: rand() * Math.PI * 2,
      rx: opts.capRadius * 0.145,
      rz: opts.capRadius * 0.105,
    },
  ];
  for (let i = 0; i < ringCount; i++) {
    const azim = (i / ringCount) * Math.PI * 2 + (rand() - 0.5) * 0.32;
    const fracR = (i % 2 === 0 ? 0.50 : 0.66) + (rand() - 0.5) * 0.06;
    const rx = opts.capRadius * (0.115 + rand() * 0.05);
    const rz = rx * (0.66 + rand() * 0.24);
    spotSpecs.push({ fracR, azim, rx, rz });
  }

  for (const sp of spotSpecs) {
    const spotGeom = createConformalOvalSpotGeometry(
      sp.rx,
      sp.rz,
      sp.fracR,
      sp.azim,
      rand() * Math.PI,
      opts.capRadius,
      sampleSurface,
    );
    spotParts.push({ geometry: spotGeom });
  }

  const spotsMerged = mergeGeometriesWithPartIds(spotParts, ctx.allocatePartId);
  const spotsMesh = new THREE.Mesh(spotsMerged, mats.spot);
  spotsMesh.castShadow = true;
  spotsMesh.receiveShadow = true;
  capPivot.add(spotsMesh);

  return { root, capPivot };
}

/** Builds the cute 4-stem tiny red cup/poppy cluster (seen between the hero toadstools in ref_04). */
function buildMiniRedCupCluster(
  ctx: BuildContext,
  mats: { cap: THREE.Material; stem: THREE.Material; leaf: THREE.Material },
  count: number,
  seed: number,
  scale = 1.0,
): THREE.Group {
  const rand = mulberry32(seed);
  const group = new THREE.Group();
  const stemParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const leafParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const capParts: Array<{ geometry: THREE.BufferGeometry }> = [];

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + 0.4 + (rand() - 0.5) * 0.3;
    const dist = (0.06 + rand() * 0.12) * scale;
    const h = (0.34 + (i === 0 ? 0.22 : rand() * 0.18)) * scale;
    const bx = Math.cos(angle) * dist * 0.5;
    const bz = Math.sin(angle) * dist * 0.5;
    const tx = Math.cos(angle) * dist * 1.4;
    const tz = Math.sin(angle) * dist * 1.4;

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(bx, 0, bz),
      new THREE.Vector3((bx + tx) * 0.55, h * 0.55, (bz + tz) * 0.55),
      new THREE.Vector3(tx, h, tz),
    ]);
    stemParts.push({
      geometry: createTaperedCurveGeometry(curve, 0.022 * scale, 0.014 * scale, 8, 6),
    });

    // Cupped red head tilted slightly outward
    const cupR = (0.115 + rand() * 0.03) * scale;
    const cupGeom = createRedCupHeadGeometry(cupR, cupR * 0.85);
    cupGeom.rotateX((rand() - 0.5) * 0.25);
    cupGeom.rotateZ((rand() - 0.5) * 0.25);
    cupGeom.translate(tx, h - cupR * 0.15, tz);
    capParts.push({ geometry: cupGeom });

    // Small basal leaf next to each stem
    const leafGeom = createLanceLeafGeometry({
      length: (0.19 + rand() * 0.08) * scale,
      width: 0.065 * scale,
      arch: 0.06 * scale,
      segsL: 5,
      segsW: 2,
    });
    leafGeom.rotateX(0.28 + rand() * 0.22);
    leafGeom.rotateY(angle + (rand() - 0.5) * 0.6);
    leafGeom.translate(bx, 0, bz);
    leafParts.push({ geometry: leafGeom });
  }

  const stemMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(stemParts, ctx.allocatePartId),
    mats.stem,
  );
  const leafMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(leafParts, ctx.allocatePartId),
    mats.leaf,
  );
  const capMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(capParts, ctx.allocatePartId),
    mats.cap,
  );
  stemMesh.castShadow = leafMesh.castShadow = capMesh.castShadow = true;
  group.add(stemMesh, leafMesh, capMesh);
  return group;
}

/**
 * Builds a lush multi-petal cupped red tulip clump (2–3 tulips + broad pointed basal leaves)
 * matching ref_06, ref_07, ref_08. Every single petal gets its own unique `aPartId`.
 */
function buildTulipClump(
  ctx: BuildContext,
  mats: { petal: THREE.Material; stem: THREE.Material; leaf: THREE.Material },
  stemsCount: number,
  seed: number,
  scale = 1.0,
): THREE.Group {
  const rand = mulberry32(seed);
  const group = new THREE.Group();
  const stemParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const petalParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const leafParts: Array<{ geometry: THREE.BufferGeometry }> = [];

  for (let s = 0; s < stemsCount; s++) {
    const spreadAngle = (s / Math.max(1, stemsCount)) * Math.PI * 2 + rand() * 0.5;
    const offsetR = stemsCount === 1 ? 0 : (0.08 + rand() * 0.07) * scale;
    const bx = Math.cos(spreadAngle) * offsetR * 0.45;
    const bz = Math.sin(spreadAngle) * offsetR * 0.45;
    const tx = Math.cos(spreadAngle) * offsetR * 1.45;
    const tz = Math.sin(spreadAngle) * offsetR * 1.45;
    const height = (0.86 + rand() * 0.34) * scale;

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(bx, 0, bz),
      new THREE.Vector3((bx + tx) * 0.48, height * 0.52, (bz + tz) * 0.48),
      new THREE.Vector3(tx, height, tz),
    ]);
    stemParts.push({
      geometry: createTaperedCurveGeometry(curve, 0.028 * scale, 0.02 * scale, 10, 6),
    });

    // Layered cupped tulip blossom: 3 inner upright cupped petals + 3 outer overlapping petals
    const headLen = (0.36 + rand() * 0.06) * scale;
    const headW = (0.20 + rand() * 0.03) * scale;
    const baseRotY = rand() * Math.PI * 2;
    const tiltX = (rand() - 0.5) * 0.12;
    const tiltZ = (rand() - 0.5) * 0.12;

    for (let ring = 0; ring < 2; ring++) {
      const petalsInRing = 3;
      for (let p = 0; p < petalsInRing; p++) {
        const az = baseRotY + (p / petalsInRing) * Math.PI * 2 + ring * (Math.PI / 3);
        const petal = createSculptedPetalGeometry({
          length: headLen * (ring === 0 ? 0.96 : 1.02),
          width: headW * (ring === 0 ? 0.92 : 1.04),
          cupDepth: headW * 0.42,
          archZ: -headLen * (ring === 0 ? 0.16 : 0.09), // curves INWARD into classic tulip cup!
          tipPointiness: 1.05,
          segsL: 7,
          segsW: 4,
        });
        const flareOut = ring === 0 ? 0.16 : 0.28;
        const radOff = (ring === 0 ? 0.042 : 0.058) * scale;
        petal.rotateX(flareOut);
        petal.translate(0, 0, radOff);
        petal.rotateY(az);
        petal.rotateX(tiltX);
        petal.rotateZ(tiltZ);
        petal.translate(tx, height - 0.03 * scale, tz);
        petalParts.push({ geometry: petal });
      }
    }

    // 2 broad pointed basal lance leaves per tulip stem
    for (let l = 0; l < 2; l++) {
      const leafAz = spreadAngle + l * Math.PI * 0.95 + (rand() - 0.5) * 0.55;
      const leafLen = (0.42 + rand() * 0.22) * scale;
      const leaf = createLanceLeafGeometry({
        length: leafLen,
        width: (0.11 + rand() * 0.03) * scale,
        arch: leafLen * 0.28,
        foldDepth: 0.025 * scale,
        segsL: 6,
        segsW: 2,
      });
      leaf.rotateX(0.18 + rand() * 0.22);
      leaf.rotateY(leafAz);
      leaf.translate(bx, 0, bz);
      leafParts.push({ geometry: leaf });
    }
  }

  const stemMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(stemParts, ctx.allocatePartId),
    mats.stem,
  );
  const leafMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(leafParts, ctx.allocatePartId),
    mats.leaf,
  );
  const petalMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(petalParts, ctx.allocatePartId),
    mats.petal,
  );
  stemMesh.castShadow = leafMesh.castShadow = petalMesh.castShadow = true;
  stemMesh.receiveShadow = leafMesh.receiveShadow = petalMesh.receiveShadow = true;
  group.add(stemMesh, leafMesh, petalMesh);
  return group;
}

export function buildTier1Red(ctx: BuildContext): SceneModuleHandle {
  const group = new THREE.Group();
  group.name = 'flora-tier1-red';

  const tier = TIERS[0];
  const y = tier.y;

  const redCapMat = createFoliageMaterial(ctx, 0, tier.colorHex, tier.shadowHex, {
    hatchScale: 1.25,
    hatchStrength: 0.8,
  });
  const redTulipMat = createFoliageMaterial(ctx, 0, '#cc3d42', '#872026', {
    hatchScale: 1.35,
    hatchStrength: 0.82,
  });
  const creamStemMat = ctx.createPencilMaterial({
    baseColor: '#f3ebd8',
    shadowColor: '#cabfa9',
    tierIndex: 0,
    surfacePattern: 'none',
    hatchScale: 1.1,
    hatchStrength: 0.55,
    grainStrength: 0.38,
  });
  const spotCreamMat = ctx.createPencilMaterial({
    baseColor: '#fdf9ef',
    shadowColor: '#e4dac5',
    paperTint: '#fdf9ef',
    tierIndex: 0,
    surfacePattern: 'none',
    hatchScale: 1.0,
    hatchStrength: 0.24,
    grainStrength: 0.26,
    outlineWeight: 1.15,
    doubleSided: true,
  });
  spotCreamMat.polygonOffset = true;
  spotCreamMat.polygonOffsetFactor = -2;
  spotCreamMat.polygonOffsetUnits = -2;
  const leafMat = createFoliageMaterial(ctx, 0, PALETTE.leafGreen, PALETTE.leafDark);
  const stemGreenMat = createFoliageMaterial(ctx, 0, '#629c53', '#3b6c34', {
    doubleSided: false,
  });

  // 1. HERO SPOTTED FLY-AGARIC RED TOADSTOOLS (ref_04, ref_05, ref_10)
  const toadstoolLeft = buildFlyAgaricToadstool(
    ctx,
    { cap: redCapMat, stem: creamStemMat, spot: spotCreamMat },
    {
      stemHeight: 0.78,
      stemRBase: 0.22,
      stemRTop: 0.145,
      capRadius: 0.68,
      capHeight: 0.34,
      hasCollar: true,
      spotCount: 7,
      seed: 1001,
    },
  );
  toadstoolLeft.root.position.copy(ANCHORS.toadstoolLeft);
  toadstoolLeft.root.rotation.y = yawTowardCenter(0.465 * Math.PI);
  toadstoolLeft.root.rotation.z = -0.02;
  group.add(toadstoolLeft.root);

  const toadstoolRight = buildFlyAgaricToadstool(
    ctx,
    { cap: redCapMat, stem: creamStemMat, spot: spotCreamMat },
    {
      stemHeight: 0.96,
      stemRBase: 0.27,
      stemRTop: 0.175,
      capRadius: 0.84,
      capHeight: 0.44,
      hasCollar: true,
      spotCount: 8,
      seed: 1002,
    },
  );
  toadstoolRight.root.position.copy(ANCHORS.toadstoolRight);
  toadstoolRight.root.rotation.y = yawTowardCenter(0.40 * Math.PI);
  toadstoolRight.root.rotation.z = 0.065; // leans slightly inward like ref_04
  group.add(toadstoolRight.root);

  // Tiny cluster of 4 red cupped toadstools/poppies nestled between the two hero toadstools (ref_04)
  const midSmallCluster = buildMiniRedCupCluster(
    ctx,
    { cap: redCapMat, stem: stemGreenMat, leaf: leafMat },
    4,
    1003,
    1.0,
  );
  midSmallCluster.position.copy(ANCHORS.toadstoolMidSmall);
  midSmallCluster.rotation.y = yawTowardCenter(0.435 * Math.PI);
  group.add(midSmallCluster);

  // Low broad flat-cap spotted mushroom + grass tuft behind the fox (ref_09, ref_10)
  const foxBackToadstool = buildFlyAgaricToadstool(
    ctx,
    { cap: redCapMat, stem: creamStemMat, spot: spotCreamMat },
    {
      stemHeight: 0.15,
      stemRBase: 0.28,
      stemRTop: 0.26,
      capRadius: 0.56,
      capHeight: 0.27,
      hasCollar: false,
      spotCount: 6,
      seed: 1004,
    },
  );
  foxBackToadstool.root.position.copy(ANCHORS.toadstoolFoxBack);
  foxBackToadstool.root.rotation.y = yawTowardCenter(0.495 * Math.PI);
  group.add(foxBackToadstool.root);

  // Grass tufts beside hero toadstools & behind fox (ref_04, ref_10)
  const heroGrassPlacements: Array<{ r: number; theta: number; h: number; seed: number }> = [
    { r: 11.68, theta: 0.481 * Math.PI, h: 0.36, seed: 1010 },
    { r: 11.72, theta: 0.380 * Math.PI, h: 0.38, seed: 1011 },
    { r: 11.65, theta: 0.478 * Math.PI, h: 0.30, seed: 1012 },
  ];
  for (const gp of heroGrassPlacements) {
    const tuft = buildGrassTuftMesh(ctx, leafMat, {
      blades: 7,
      height: gp.h,
      width: 0.08,
      spread: 0.12,
      seed: gp.seed,
    });
    tuft.position.copy(tierPos(gp.r, gp.theta, y));
    tuft.rotation.y = yawTowardCenter(gp.theta);
    group.add(tuft);
  }

  // 2. HERO ROW OF RED TULIPS BEHIND TIER 1 WOODEN TRACK (ref_06, ref_07, ref_08)
  const swayTargets: SwayTarget[] = [];
  ANCHORS.tulipRowAngles.forEach((theta, idx) => {
    const stemsCount = idx % 2 === 0 ? 3 : 2;
    const clump = buildTulipClump(
      ctx,
      { petal: redTulipMat, stem: stemGreenMat, leaf: leafMat },
      stemsCount,
      1100 + idx * 17,
      0.96 + (idx % 3) * 0.06,
    );
    const pos = tierPos(ANCHORS.tulipRowRadius, theta, y);
    clump.position.copy(pos);
    clump.rotation.y = yawTowardCenter(theta);
    group.add(clump);

    swayTargets.push({
      pivot: clump,
      worldPos: pos,
      baseRotX: 0,
      baseRotZ: 0,
      phase: idx * 0.9,
      amp: 0.045,
    });
  });

  // 3. FLANKING TIER 1 RED FLORA (left & right wings matching ref_00, ref_32, ref_33)
  // Left wing: clear of U-turn (which peaks around 0.696*PI)
  const leftWingAngles = [
    0.728 * Math.PI,
    0.768 * Math.PI,
    0.812 * Math.PI,
    0.858 * Math.PI,
    0.904 * Math.PI,
    0.952 * Math.PI,
  ];
  // Right wing: clear of hero right toadstool (0.40*PI)
  const rightWingAngles = [
    0.342 * Math.PI,
    0.295 * Math.PI,
    0.246 * Math.PI,
    0.196 * Math.PI,
    0.145 * Math.PI,
    0.095 * Math.PI,
    0.046 * Math.PI,
  ];

  const allWings = [
    ...leftWingAngles.map((theta, i) => ({ theta, idx: i, side: 0 })),
    ...rightWingAngles.map((theta, i) => ({ theta, idx: i + 20, side: 1 })),
  ];

  for (const w of allWings) {
    const rand = mulberry32(1300 + w.idx * 31);
    const r = 11.55 + (rand() - 0.5) * 0.55;
    const pos = tierPos(r, w.theta, y);
    let prop: THREE.Object3D;

    if (w.idx % 2 === 0) {
      prop = buildTulipClump(
        ctx,
        { petal: redTulipMat, stem: stemGreenMat, leaf: leafMat },
        2 + (w.idx % 3 === 0 ? 1 : 0),
        1400 + w.idx * 13,
        0.84 + rand() * 0.16,
      );
    } else {
      prop = buildMiniRedCupCluster(
        ctx,
        { cap: redCapMat, stem: stemGreenMat, leaf: leafMat },
        3,
        1500 + w.idx * 13,
        0.92 + rand() * 0.18,
      );
    }
    prop.position.copy(pos);
    prop.rotation.y = yawTowardCenter(w.theta) + (rand() - 0.5) * 0.35;
    group.add(prop);

    swayTargets.push({
      pivot: prop,
      worldPos: pos,
      baseRotX: 0,
      baseRotZ: 0,
      phase: w.idx * 0.7,
      amp: 0.032,
    });

    // Companion grass tuft tucked slightly forward/beside
    if (w.idx % 2 === 1) {
      const grass = buildGrassTuftMesh(ctx, leafMat, {
        blades: 6,
        height: 0.28 + rand() * 0.1,
        width: 0.07,
        spread: 0.11,
        seed: 1600 + w.idx,
      });
      grass.position.copy(tierPos(r - 0.22, w.theta + 0.015 * Math.PI, y));
      grass.rotation.y = yawTowardCenter(w.theta);
      group.add(grass);
    }
  }

  return {
    group,
    update(state: AnimationState) {
      // Hero toadstool spring squash & bounce response at 00:04-00:05
      const b = state.toadstoolBounce;
      const springOsc = b > 0.001 ? Math.sin(b * Math.PI * 2.5) * b : 0;

      // Left toadstool squash + nod toward center
      const leftSqY = 1 - 0.18 * b + 0.05 * springOsc;
      const leftSqXZ = 1 + 0.11 * b - 0.03 * springOsc;
      toadstoolLeft.root.scale.set(leftSqXZ, leftSqY, leftSqXZ);
      toadstoolLeft.capPivot.rotation.z = -0.14 * b + 0.05 * springOsc;

      // Right toadstool slightly larger recoil
      const rightSqY = 1 - 0.15 * b + 0.045 * springOsc;
      const rightSqXZ = 1 + 0.095 * b - 0.025 * springOsc;
      toadstoolRight.root.scale.set(rightSqXZ, rightSqY, rightSqXZ);
      toadstoolRight.capPivot.rotation.z = 0.12 * b - 0.04 * springOsc;

      // Mid tiny cluster sympathetic bounce
      midSmallCluster.scale.set(1 + 0.08 * b, 1 - 0.12 * b, 1 + 0.08 * b);
      midSmallCluster.rotation.z = periodicSin(state.t, 4, 0.5) * 0.025 + springOsc * 0.08;

      // Subtle sway for tulips + responsive nudge as orb rolls past
      for (const item of swayTargets) {
        const breeze = periodicSin(state.t, 3, item.phase) * item.amp;
        let orbImpulse = 0;
        if (state.orbVisible) {
          const distSq = item.worldPos.distanceToSquared(state.orbPos);
          if (distSq < 2.8 * 2.8) {
            const prox = 1 - Math.sqrt(distSq) / 2.8;
            orbImpulse = prox * prox * 0.16;
          }
        }
        item.pivot.rotation.x = item.baseRotX - orbImpulse;
        item.pivot.rotation.z = item.baseRotZ + breeze;
      }
    },
  };
}
