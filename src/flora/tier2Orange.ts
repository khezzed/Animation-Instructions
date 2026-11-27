import * as THREE from 'three';
import { ANCHORS, PALETTE, TIERS, tierPos } from '../constants';
import type { AnimationState, BuildContext, SceneModuleHandle } from '../types';
import {
  buildGrassTuftMesh,
  createFoliageMaterial,
  createLanceLeafGeometry,
  createPebbleGeometry,
  createRibbedPumpkinGeometry,
  createSculptedPetalGeometry,
  createTaperedCurveGeometry,
  makeTaggedMesh,
  mergeGeometriesWithPartIds,
  mulberry32,
  periodicSin,
  yawTowardCenter,
} from './helpers';

interface BobTarget {
  pivot: THREE.Object3D;
  worldPos: THREE.Vector3;
  phase: number;
}

/** Sculpted plump orange round mushroom cap (flattened slightly underneath with organic hand-drawn bulge). */
function createRoundOrangeCapGeometry(radius: number): THREE.BufferGeometry {
  const segU = 16;
  const segV = 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const phi = v * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    // Slightly oblate charming mushroom globe
    const y = (1 - cosP) * 0.5 * radius * 1.82;
    const rScale = Math.pow(Math.max(0.0001, sinP), 0.92);

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = u * Math.PI * 2;
      const organic = 1 + 0.04 * Math.sin(theta * 3) * sinP;
      const r = radius * rScale * organic;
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

/** Builds a cute cluster of small round orange mushrooms on thin stems with basal leaves (ref_08, ref_09, ref_14). */
function buildOrangeMushroomCluster(
  ctx: BuildContext,
  mats: { cap: THREE.Material; stem: THREE.Material; leaf: THREE.Material },
  specs: Array<{ dx: number; dz: number; h: number; r: number; leanX: number; leanZ: number }>,
  seed: number,
): THREE.Group {
  const rand = mulberry32(seed);
  const group = new THREE.Group();
  const stemParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const capParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const leafParts: Array<{ geometry: THREE.BufferGeometry }> = [];

  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    const tx = sp.dx + sp.leanX;
    const tz = sp.dz + sp.leanZ;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sp.dx, 0, sp.dz),
      new THREE.Vector3(sp.dx + sp.leanX * 0.45, sp.h * 0.52, sp.dz + sp.leanZ * 0.45),
      new THREE.Vector3(tx, sp.h, tz),
    ]);
    stemParts.push({
      geometry: createTaperedCurveGeometry(curve, 0.028, 0.022, 8, 6),
    });

    const cap = createRoundOrangeCapGeometry(sp.r);
    cap.translate(tx, sp.h - sp.r * 0.2, tz);
    capParts.push({ geometry: cap });

    // Pointed small basal green leaf
    const leaf = createLanceLeafGeometry({
      length: 0.26 + rand() * 0.1,
      width: 0.075,
      arch: 0.1,
      segsL: 5,
      segsW: 2,
    });
    const leafAz = (i / specs.length) * Math.PI * 2 + 0.5 + (rand() - 0.5) * 0.5;
    leaf.rotateX(0.45 + rand() * 0.2);
    leaf.rotateY(leafAz);
    leaf.translate(sp.dx, 0, sp.dz);
    leafParts.push({ geometry: leaf });
  }

  const stemMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(stemParts, ctx.allocatePartId),
    mats.stem,
  );
  const capMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(capParts, ctx.allocatePartId),
    mats.cap,
  );
  const leafMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(leafParts, ctx.allocatePartId),
    mats.leaf,
  );
  stemMesh.castShadow = capMesh.castShadow = leafMesh.castShadow = true;
  stemMesh.receiveShadow = capMesh.receiveShadow = leafMesh.receiveShadow = true;
  group.add(stemMesh, capMesh, leafMesh);
  return group;
}

/** Builds a sculpted ribbed mini orange pumpkin with thick curved green stem & basal leaf (ref_14, ref_15, ref_13). */
function buildMiniPumpkin(
  ctx: BuildContext,
  mats: { pumpkin: THREE.Material; stem: THREE.Material; leaf: THREE.Material },
  radius: number,
  height: number,
  seed: number,
): THREE.Group {
  const rand = mulberry32(seed);
  const group = new THREE.Group();

  const bodyGeom = createRibbedPumpkinGeometry(radius, height, 8, 36, 16);
  const bodyMesh = makeTaggedMesh(ctx, bodyGeom, mats.pumpkin);
  group.add(bodyMesh);

  // Thick curved green pumpkin stem rising from the top dimple & bending gracefully sideways
  const stemLeanDir = rand() > 0.5 ? 1 : -1;
  const stemH = height * (0.48 + rand() * 0.16);
  const stemCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, height * 0.84, 0),
    new THREE.Vector3(stemLeanDir * radius * 0.12, height * 0.84 + stemH * 0.58, radius * 0.04),
    new THREE.Vector3(stemLeanDir * radius * 0.34, height * 0.84 + stemH, radius * 0.08),
  ]);
  const stemGeom = createTaperedCurveGeometry(
    stemCurve,
    radius * 0.19,
    radius * 0.12,
    8,
    7,
  );
  const stemMesh = makeTaggedMesh(ctx, stemGeom, mats.stem);
  group.add(stemMesh);

  // 1–2 cute curved basal leaves hugging the pumpkin base (as seen in ref_14 & ref_16)
  const leafParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const leafCount = rand() > 0.4 ? 2 : 1;
  for (let i = 0; i < leafCount; i++) {
    const az = (i === 0 ? -0.75 : 2.3) + (rand() - 0.5) * 0.4;
    const leaf = createLanceLeafGeometry({
      length: radius * 0.95,
      width: radius * 0.44,
      arch: radius * 0.3,
      segsL: 5,
      segsW: 2,
    });
    leaf.rotateX(0.42);
    leaf.rotateY(az);
    leaf.translate(Math.cos(az) * radius * 0.72, 0.02, Math.sin(az) * radius * 0.72);
    leafParts.push({ geometry: leaf });
  }
  const leafMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(leafParts, ctx.allocatePartId),
    mats.leaf,
  );
  leafMesh.castShadow = true;
  group.add(leafMesh);

  return group;
}

/** Builds a bushy layered orange marigold cluster (multi-tier ruffled petals + leafy collar). */
function buildMarigoldCluster(
  ctx: BuildContext,
  mats: { petalOuter: THREE.Material; petalInner: THREE.Material; leaf: THREE.Material },
  seed: number,
  scale = 1.0,
): THREE.Group {
  const rand = mulberry32(seed);
  const group = new THREE.Group();
  const outerParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const innerParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const leafParts: Array<{ geometry: THREE.BufferGeometry }> = [];

  const blooms = [
    { x: 0, y: 0.34 * scale, z: 0, r: 0.22 * scale },
    { x: -0.18 * scale, y: 0.24 * scale, z: 0.1 * scale, r: 0.16 * scale },
    { x: 0.19 * scale, y: 0.26 * scale, z: 0.06 * scale, r: 0.17 * scale },
  ];

  for (const b of blooms) {
    // Outer ring of 9 cupped petals
    for (let i = 0; i < 9; i++) {
      const az = (i / 9) * Math.PI * 2 + rand() * 0.2;
      const p = createSculptedPetalGeometry({
        length: b.r * 1.15,
        width: b.r * 0.62,
        cupDepth: b.r * 0.22,
        archZ: b.r * 0.18,
        tipPointiness: 0.75,
        segsL: 5,
        segsW: 3,
      });
      p.rotateX(0.95);
      p.rotateY(az);
      p.translate(b.x, b.y, b.z);
      outerParts.push({ geometry: p });
    }
    // Inner upright ruffled crown of 7 petals
    for (let i = 0; i < 7; i++) {
      const az = (i / 7) * Math.PI * 2 + 0.35;
      const p = createSculptedPetalGeometry({
        length: b.r * 0.78,
        width: b.r * 0.5,
        cupDepth: b.r * 0.24,
        archZ: -b.r * 0.12,
        tipPointiness: 0.7,
        segsL: 5,
        segsW: 3,
      });
      p.rotateX(0.38);
      p.rotateY(az);
      p.translate(b.x, b.y + 0.03 * scale, b.z);
      innerParts.push({ geometry: p });
    }
  }

  // Leafy green basal rosette under the blooms
  for (let i = 0; i < 8; i++) {
    const az = (i / 8) * Math.PI * 2 + rand() * 0.3;
    const leaf = createLanceLeafGeometry({
      length: (0.34 + rand() * 0.1) * scale,
      width: 0.11 * scale,
      arch: 0.16 * scale,
      segsL: 5,
      segsW: 2,
    });
    leaf.rotateX(0.75 + rand() * 0.2);
    leaf.rotateY(az);
    leafParts.push({ geometry: leaf });
  }

  const outerMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(outerParts, ctx.allocatePartId),
    mats.petalOuter,
  );
  const innerMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(innerParts, ctx.allocatePartId),
    mats.petalInner,
  );
  const leafMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(leafParts, ctx.allocatePartId),
    mats.leaf,
  );
  outerMesh.castShadow = innerMesh.castShadow = leafMesh.castShadow = true;
  group.add(leafMesh, outerMesh, innerMesh);
  return group;
}

export function buildTier2Orange(ctx: BuildContext): SceneModuleHandle {
  const group = new THREE.Group();
  group.name = 'flora-tier2-orange';

  const tier = TIERS[1];
  const y = tier.y;

  const orangeMushroomMat = createFoliageMaterial(ctx, 1, '#ec873e', '#b3501e', {
    hatchScale: 1.25,
    hatchStrength: 0.78,
    doubleSided: false,
  });
  const pumpkinMat = createFoliageMaterial(ctx, 1, PALETTE.pumpkinOrange, PALETTE.pumpkinShadow, {
    hatchScale: 1.15,
    hatchStrength: 0.82,
    doubleSided: false,
  });
  const marigoldOuterMat = createFoliageMaterial(ctx, 1, '#f4a13c', '#c7661e');
  const marigoldInnerMat = createFoliageMaterial(ctx, 1, '#df6d26', '#9b3e12');
  const leafMat = createFoliageMaterial(ctx, 1, PALETTE.leafGreen, PALETTE.leafDark);
  const stemMat = createFoliageMaterial(ctx, 1, '#5c934e', '#386330', { doubleSided: false });
  const mossMoundMat = createFoliageMaterial(ctx, 1, '#79a864', '#4b733e', {
    doubleSided: false,
    hatchScale: 1.3,
  });

  const bobTargets: BobTarget[] = [];

  // 1. HERO CLUSTERS OF SMALL ORANGE ROUND MUSHROOMS (ref_08, ref_09, ref_14, ref_15)
  const clusterA = buildOrangeMushroomCluster(
    ctx,
    { cap: orangeMushroomMat, stem: stemMat, leaf: leafMat },
    [
      { dx: -0.1, dz: 0.03, h: 0.58, r: 0.165, leanX: -0.04, leanZ: 0.02 },
      { dx: 0.08, dz: -0.02, h: 0.66, r: 0.185, leanX: 0.04, leanZ: -0.01 },
      { dx: 0.01, dz: -0.1, h: 0.72, r: 0.17, leanX: 0.0, leanZ: -0.03 },
    ],
    2001,
  );
  clusterA.position.copy(ANCHORS.orangeMushroomClusterA);
  clusterA.rotation.y = yawTowardCenter(0.615 * Math.PI);
  group.add(clusterA);
  bobTargets.push({ pivot: clusterA, worldPos: ANCHORS.orangeMushroomClusterA.clone(), phase: 0.4 });

  // Cute mossy green hillock/stone between Cluster A & B (visible in ref_08, ref_09, ref_14!)
  const mossA = makeTaggedMesh(ctx, createPebbleGeometry(0.28, 0.26, 0.22, 2010), mossMoundMat);
  mossA.position.copy(tierPos(10.48, 0.595 * Math.PI, y));
  mossA.rotation.y = yawTowardCenter(0.595 * Math.PI);
  group.add(mossA);

  const clusterB = buildOrangeMushroomCluster(
    ctx,
    { cap: orangeMushroomMat, stem: stemMat, leaf: leafMat },
    [
      { dx: -0.12, dz: 0.02, h: 0.62, r: 0.155, leanX: -0.04, leanZ: 0.02 },
      { dx: 0.02, dz: 0.05, h: 0.52, r: 0.15, leanX: 0.02, leanZ: 0.03 },
      { dx: 0.14, dz: -0.02, h: 0.56, r: 0.135, leanX: 0.05, leanZ: -0.01 },
    ],
    2002,
  );
  clusterB.position.copy(ANCHORS.orangeMushroomClusterB);
  clusterB.rotation.y = yawTowardCenter(0.575 * Math.PI);
  group.add(clusterB);
  bobTargets.push({ pivot: clusterB, worldPos: ANCHORS.orangeMushroomClusterB.clone(), phase: 1.5 });

  const mossB = makeTaggedMesh(ctx, createPebbleGeometry(0.24, 0.2, 0.18, 2011), mossMoundMat);
  mossB.position.copy(tierPos(10.46, 0.556 * Math.PI, y));
  mossB.rotation.y = yawTowardCenter(0.556 * Math.PI);
  group.add(mossB);

  // 2. FLANKING ORANGE MINI-PUMPKINS & MARIGOLDS (left & right wings, ref_00, ref_13, ref_14, ref_15, ref_33)
  // Left wing: clear of Tier 1->2 U-turn (which sweeps to ~0.696*PI)
  const leftPumpkinAngles = [
    0.728 * Math.PI,
    0.774 * Math.PI,
    0.822 * Math.PI,
    0.870 * Math.PI,
    0.916 * Math.PI,
    0.960 * Math.PI,
  ];
  // Right wing: clear of sleeping fox (0.482*PI); first 3 peek right behind giant sunflowers in ref_13!
  const rightPumpkinAngles = [
    0.432 * Math.PI,
    0.390 * Math.PI,
    0.344 * Math.PI,
    0.292 * Math.PI,
    0.236 * Math.PI,
    0.178 * Math.PI,
    0.118 * Math.PI,
    0.055 * Math.PI,
  ];

  const allPumpkins = [
    ...leftPumpkinAngles.map((theta, i) => ({ theta, idx: i })),
    ...rightPumpkinAngles.map((theta, i) => ({ theta, idx: i + 30 })),
  ];

  for (const pk of allPumpkins) {
    const rand = mulberry32(2200 + pk.idx * 29);
    const radius = 0.34 + rand() * 0.09;
    const height = radius * (1.32 + rand() * 0.16);
    const pumpkin = buildMiniPumpkin(
      ctx,
      { pumpkin: pumpkinMat, stem: stemMat, leaf: leafMat },
      radius,
      height,
      2300 + pk.idx * 17,
    );
    const r = 10.16 + (rand() - 0.5) * 0.24;
    pumpkin.position.copy(tierPos(r, pk.theta, y));
    pumpkin.rotation.y = yawTowardCenter(pk.theta) + (rand() - 0.5) * 0.6;
    group.add(pumpkin);
  }

  // Bushy orange marigolds & grass tufts nestled between pumpkins on both wings
  const marigoldAngles = [
    0.751 * Math.PI,
    0.846 * Math.PI,
    0.938 * Math.PI,
    0.318 * Math.PI,
    0.208 * Math.PI,
    0.086 * Math.PI,
  ];
  marigoldAngles.forEach((theta, idx) => {
    const rand = mulberry32(2500 + idx * 19);
    const marigold = buildMarigoldCluster(
      ctx,
      { petalOuter: marigoldOuterMat, petalInner: marigoldInnerMat, leaf: leafMat },
      2600 + idx * 13,
      0.88 + rand() * 0.2,
    );
    const pos = tierPos(10.18 + (rand() - 0.5) * 0.22, theta, y);
    marigold.position.copy(pos);
    marigold.rotation.y = yawTowardCenter(theta);
    group.add(marigold);
    bobTargets.push({ pivot: marigold, worldPos: pos, phase: idx * 1.1 });

    const grass = buildGrassTuftMesh(ctx, leafMat, {
      blades: 6,
      height: 0.26,
      width: 0.065,
      spread: 0.1,
      seed: 2700 + idx,
    });
    grass.position.copy(tierPos(9.82, theta + 0.012 * Math.PI, y));
    grass.rotation.y = yawTowardCenter(theta);
    group.add(grass);
  });

  return {
    group,
    update(state: AnimationState) {
      for (const target of bobTargets) {
        const breeze = periodicSin(state.t, 3, target.phase) * 0.032;
        let orbKick = 0;
        if (state.orbVisible) {
          const distSq = target.worldPos.distanceToSquared(state.orbPos);
          if (distSq < 2.2 * 2.2) {
            const prox = 1 - Math.sqrt(distSq) / 2.2;
            orbKick = prox * prox * 0.16;
          }
        }
        target.pivot.rotation.z = breeze;
        target.pivot.rotation.x = -orbKick;
      }
    },
  };
}
