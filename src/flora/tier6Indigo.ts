import * as THREE from 'three';
import { ANCHORS, PALETTE, TIERS, tierPos } from '../constants';
import type { AnimationState, BuildContext, SceneModuleHandle } from '../types';
import {
  buildGrassTuftMesh,
  createFlowerSpikeGeometry,
  createFoliageMaterial,
  createLanceLeafGeometry,
  createTaperedCurveGeometry,
  makeTaggedMesh,
  mergeGeometriesWithPartIds,
  mulberry32,
  periodicSin,
  yawTowardCenter,
} from './helpers';

interface HeroBellflowerRig {
  root: THREE.Group;
  bellPivot: THREE.Group;
  materials: THREE.ShaderMaterial[];
  index: number;
  phase: number;
}

/**
 * Sculpted scalloped drooping bellflower corolla (ref_25, ref_26, ref_27, ref_28!).
 * Hangs downward from (0, 0, 0) to (0, -height, 0), with 6 gracefully flared scalloped rim points
 * and soft longitudinal flutes so the outline shader draws iconic storybook bell folds!
 */
function createScallopedBellGeometry(
  height: number,
  topRadius: number,
  bodyRadius: number,
  rimRadius: number,
  scallops = 6,
): THREE.BufferGeometry {
  const segU = 36;
  const segV = 14;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 top crown -> 1 scalloped flared rim
    // Smooth campanula bell shoulder -> gentle barrel -> flared trumpet lip
    let baseR: number;
    if (v < 0.22) {
      const k = v / 0.22;
      baseR = THREE.MathUtils.lerp(topRadius, bodyRadius * 0.92, Math.sin(k * Math.PI * 0.5));
    } else if (v < 0.72) {
      const k = (v - 0.22) / 0.5;
      baseR = THREE.MathUtils.lerp(bodyRadius * 0.92, bodyRadius * 1.04, k);
    } else {
      const k = (v - 0.72) / 0.28;
      baseR = THREE.MathUtils.lerp(bodyRadius * 1.04, rimRadius, k * k);
    }

    const baseY = -v * height;

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = u * Math.PI * 2;
      const lobe = Math.cos(theta * scallops);
      // Soft flutes down the bell body + distinct pointed outward-curving scalloped rim petals!
      const flute = 1 + 0.065 * lobe * Math.pow(v, 0.85) + 0.08 * Math.max(0, lobe) * Math.pow(v, 3.0);
      const scallopDrop = Math.pow(v, 2.8) * (0.11 * height * lobe);
      const r = baseR * flute;
      positions.push(Math.cos(theta) * r, baseY - scallopDrop, Math.sin(theta) * r);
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

/** Dangling pale-violet teardrop stamen / bell clapper hanging below the bellflower rim (ref_25, ref_26). */
function createStamenClapperGeometry(length: number, bulbRadius: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps; // 0 top inside bell -> 1 bottom teardrop tip
    let r: number;
    if (t < 0.62) {
      r = bulbRadius * 0.34;
    } else {
      const k = (t - 0.62) / 0.38;
      r = bulbRadius * Math.sin(k * Math.PI) * 1.05;
    }
    pts.push(new THREE.Vector2(Math.max(0.002, r), -t * length));
  }
  const geom = new THREE.LatheGeometry(pts, 10);
  geom.computeVertexNormals();
  return geom;
}

/** Builds one of the 5 iconic hero drooping indigo bellflowers with dedicated per-flower color materials! */
function buildHeroBellflower(
  ctx: BuildContext,
  index: number,
  stemHeight: number,
  hasSideBud: boolean,
  seed: number,
): HeroBellflowerRig {
  const rand = mulberry32(seed);
  const root = new THREE.Group();

  // Dedicated per-bellflower materials so each of the 5 bellflowers blooms independently via uLocalColorProgress!
  const colorGroup = `bellflower_${index}`;
  const bellMat = createFoliageMaterial(ctx, 5, '#6860b4', '#3c347a', {
    colorGroup,
    localColorProgress: 0,
    hatchScale: 1.32,
    hatchStrength: 0.84,
    doubleSided: true,
  });
  const stemMat = createFoliageMaterial(ctx, 5, '#599b52', '#336830', {
    colorGroup,
    localColorProgress: 0,
    doubleSided: true,
  });
  const stamenMat = ctx.createPencilMaterial({
    baseColor: '#d2c7ec',
    shadowColor: '#8d81be',
    tierIndex: 5,
    colorGroup,
    localColorProgress: 0,
    surfacePattern: 'foliage',
    hatchStrength: 0.55,
  });

  // Graceful tall shepherd's-crook arching stem (ref_25, ref_26!):
  // Dense smooth control points around the 180-deg crown + 56 tubularSegs eliminate polygonal bends!
  const crookWidth = 0.22;
  const bellHangY = Math.max(0.86, stemHeight * 0.58);
  const bellZ = 0.055; // Keeps crisp 3D clearance from rolling orb on track while reading right over track!
  const topY = stemHeight;
  const cx = (-0.06 + crookWidth * 0.84) * 0.5;
  const archR = (crookWidth * 0.84 - -0.06) * 0.5;
  const archBaseY = topY - archR * 1.18;

  const crookCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.08, 0, 0),
      new THREE.Vector3(-0.075, archBaseY * 0.45, 0.008),
      new THREE.Vector3(-0.065, archBaseY * 0.85, 0.018),
      new THREE.Vector3(cx - archR, archBaseY + archR * 0.12, 0.025),
      new THREE.Vector3(cx - archR * 0.88, archBaseY + archR * 0.72, 0.032),
      new THREE.Vector3(cx - archR * 0.48, topY - archR * 0.14, 0.038),
      new THREE.Vector3(cx, topY, 0.043),
      new THREE.Vector3(cx + archR * 0.52, topY - archR * 0.12, 0.048),
      new THREE.Vector3(cx + archR * 0.90, archBaseY + archR * 0.68, 0.052),
      new THREE.Vector3(cx + archR * 1.02, Math.max(bellHangY + 0.16, archBaseY), bellZ),
      new THREE.Vector3(crookWidth * 0.84, bellHangY, bellZ),
    ],
    false,
    'centripetal',
    0.5,
  );
  const stemGeom = createTaperedCurveGeometry(crookCurve, 0.035, 0.015, 56, 12);
  const stemMesh = makeTaggedMesh(ctx, stemGeom, stemMat);
  root.add(stemMesh);

  // Basal sword leaves + delicate stem leaves & crest bract leaf (iconic details in ref_25 & ref_26!)
  const leafParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  // Left & right basal sword leaves flaring sharply outward
  for (let side = -1; side <= 1; side += 2) {
    const basalLeaf = createLanceLeafGeometry({
      length: 0.44 + rand() * 0.08,
      width: 0.11,
      arch: 0.06,
      foldDepth: 0.02,
      segsL: 6,
      segsW: 2,
    });
    basalLeaf.rotateZ(-side * (0.82 + rand() * 0.14));
    basalLeaf.rotateX(0.12);
    basalLeaf.translate(-0.08 + side * 0.02, 0.01, 0.01);
    leafParts.push({ geometry: basalLeaf });
  }

  // Mid-stem leaf jutting left
  const midPt = crookCurve.getPointAt(0.38);
  const midLeaf = createLanceLeafGeometry({
    length: 0.24,
    width: 0.072,
    arch: 0.05,
    segsL: 5,
    segsW: 2,
  });
  midLeaf.rotateZ(1.08);
  midLeaf.translate(midPt.x, midPt.y, midPt.z);
  leafParts.push({ geometry: midLeaf });

  // Charming crest bract leaf perched right at the apex of the shepherd's-crook arch (ref_25, ref_26!)
  const apexPt = crookCurve.getPointAt(0.54);
  const crestLeaf = createLanceLeafGeometry({
    length: 0.20,
    width: 0.075,
    arch: 0.04,
    segsL: 5,
    segsW: 2,
  });
  crestLeaf.rotateZ(index % 2 === 0 ? -1.18 : 1.18);
  crestLeaf.translate(apexPt.x, apexPt.y + 0.01, apexPt.z);
  leafParts.push({ geometry: crestLeaf });

  // Optional delicate drooping side bud on bellflower #0 (seen on far-left crook in ref_25!)
  if (hasSideBud) {
    const budStart = crookCurve.getPointAt(0.47);
    const budCurve = new THREE.CatmullRomCurve3([
      budStart,
      budStart.clone().add(new THREE.Vector3(-0.11, 0.06, 0.01)),
      budStart.clone().add(new THREE.Vector3(-0.16, -0.08, 0.01)),
    ]);
    leafParts.push({ geometry: createTaperedCurveGeometry(budCurve, 0.012, 0.008, 7, 5) });
    const budEnd = budCurve.getPointAt(1);
    const budGeom = createFlowerSpikeGeometry(0.13, 0.042, 2, 8, 8);
    budGeom.rotateX(Math.PI);
    budGeom.translate(budEnd.x, budEnd.y + 0.01, budEnd.z);
    const budMesh = makeTaggedMesh(ctx, budGeom, bellMat);
    root.add(budMesh);
  }

  const leavesMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(leafParts, ctx.allocatePartId),
    stemMat,
  );
  leavesMesh.castShadow = true;
  root.add(leavesMesh);

  // HANGING SCALLOPED BELL PIVOT (swings gently like a chime as orb passes underneath!)
  const bellPivot = new THREE.Group();
  bellPivot.position.copy(crookCurve.getPointAt(1));
  root.add(bellPivot);

  // Small green calyx cap hugging top of bell
  const calyxPts = [
    new THREE.Vector2(0.012, 0.05),
    new THREE.Vector2(0.055, 0.025),
    new THREE.Vector2(0.075, -0.03),
  ];
  const calyxGeom = new THREE.LatheGeometry(calyxPts, 10);
  calyxGeom.computeVertexNormals();
  const calyxMesh = makeTaggedMesh(ctx, calyxGeom, stemMat);
  bellPivot.add(calyxMesh);

  // Sculpted scalloped deep indigo-violet bell corolla
  const bellH = 0.36 + (index === 0 || index === 3 ? 0.03 : 0);
  const bellGeom = createScallopedBellGeometry(bellH, 0.065, 0.145, 0.195, 6);
  const bellMesh = makeTaggedMesh(ctx, bellGeom, bellMat);
  bellMesh.position.y = -0.02;
  bellPivot.add(bellMesh);

  // Dangling pale-violet teardrop stamen peeking below bell rim (ref_25, ref_26)
  const stamenGeom = createStamenClapperGeometry(bellH + 0.15, 0.042);
  const stamenMesh = makeTaggedMesh(ctx, stamenGeom, stamenMat);
  stamenMesh.position.y = -0.02;
  bellPivot.add(stamenMesh);

  return {
    root,
    bellPivot,
    materials: [bellMat, stemMat, stamenMat],
    index,
    phase: index * 1.15,
  };
}

/** Builds a flanking indigo hyacinth/bluebell spike cluster (left edge of ref_25 & right/left wings of Tier 6). */
function buildIndigoSpikeCluster(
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
    const dist = (0.04 + rand() * 0.08) * scale;
    const bx = Math.cos(az) * dist;
    const bz = Math.sin(az) * dist;
    const stemH = (0.28 + rand() * 0.22) * scale;
    const spikeH = (0.36 + rand() * 0.16) * scale;

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(bx, 0, bz),
      new THREE.Vector3(bx, stemH * 0.55, bz),
      new THREE.Vector3(bx + Math.cos(az) * 0.03 * scale, stemH, bz + Math.sin(az) * 0.03 * scale),
    ]);
    stemParts.push({
      geometry: createTaperedCurveGeometry(curve, 0.019 * scale, 0.014 * scale, 6, 5),
    });

    const spike = createFlowerSpikeGeometry(spikeH, (0.082 + rand() * 0.02) * scale, 4, 10, 12);
    spike.translate(bx + Math.cos(az) * 0.03 * scale, stemH - 0.02 * scale, bz + Math.sin(az) * 0.03 * scale);
    spikeParts.push({ geometry: spike });

    for (let l = 0; l < 2; l++) {
      const leaf = createLanceLeafGeometry({
        length: (0.32 + rand() * 0.14) * scale,
        width: 0.06 * scale,
        arch: 0.08 * scale,
        segsL: 5,
        segsW: 2,
      });
      leaf.rotateX(0.22 + rand() * 0.2);
      leaf.rotateY(az + l * Math.PI + (rand() - 0.5) * 0.5);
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

export function buildTier6Indigo(ctx: BuildContext): SceneModuleHandle {
  const group = new THREE.Group();
  group.name = 'flora-tier6-indigo';

  const tier = TIERS[5];
  const y = tier.y;

  // 1. HERO ROW OF 5 TALL DROOPING INDIGO BELLFLOWERS (ref_25, ref_26, ref_27, ref_28)
  const bellHeights = [1.56, 1.24, 1.48, 1.62, 1.38];
  const heroBellflowers: HeroBellflowerRig[] = [];

  ANCHORS.bellflowerAngles.forEach((theta, idx) => {
    const rig = buildHeroBellflower(
      ctx,
      idx,
      bellHeights[idx],
      idx === 0, // left-most bellflower has the cute tiny drooping side bud seen in ref_25!
      6001 + idx * 41,
    );
    rig.root.position.copy(tierPos(ANCHORS.bellflowerRadius, theta, y));
    rig.root.rotation.y = yawTowardCenter(theta);
    group.add(rig.root);
    heroBellflowers.push(rig);
  });

  // 2. FLANKING INDIGO HYACINTHS, BLUEBELLS & GRASS TUFTS (ref_25, ref_27, ref_00, ref_33)
  const indigoSpikeMat = createFoliageMaterial(ctx, 5, '#7269ba', '#443c86', {
    doubleSided: false,
    hatchScale: 1.3,
  });
  const leafMat = createFoliageMaterial(ctx, 5, PALETTE.leafGreen, PALETTE.leafDark);
  const stemMat = createFoliageMaterial(ctx, 5, '#59944e', '#33622e', { doubleSided: false });

  // Pair of purple-indigo hyacinth spikes just left of hero bellflower #0 (visible on left edge of ref_25!)
  const leftSideSpikes = buildIndigoSpikeCluster(
    ctx,
    { spike: indigoSpikeMat, stem: stemMat, leaf: leafMat },
    2,
    6150,
    0.96,
  );
  leftSideSpikes.position.copy(tierPos(4.62, 0.656 * Math.PI, y));
  leftSideSpikes.rotation.y = yawTowardCenter(0.656 * Math.PI);
  group.add(leftSideSpikes);

  // Cute grass tufts on the indigo floor right of the mole mound (visible in ref_27!)
  const moleSideGrasses = [
    { r: 4.48, theta: 0.345 * Math.PI, h: 0.28 },
    { r: 4.44, theta: 0.312 * Math.PI, h: 0.30 },
    { r: 3.92, theta: 0.326 * Math.PI, h: 0.24 },
  ];
  moleSideGrasses.forEach((mg, idx) => {
    const tuft = buildGrassTuftMesh(ctx, leafMat, {
      blades: 6,
      height: mg.h,
      width: 0.06,
      spread: 0.08,
      seed: 6200 + idx * 11,
    });
    tuft.position.copy(tierPos(mg.r, mg.theta, y));
    tuft.rotation.y = yawTowardCenter(mg.theta);
    group.add(tuft);
  });

  // Left wing (cleanly left of trestle chute landing at 0.676*PI) & right wing (cleanly right of mole at 0.412*PI)
  const wingAngles = [
    0.752 * Math.PI,
    0.808 * Math.PI,
    0.868 * Math.PI,
    0.932 * Math.PI,
    0.275 * Math.PI,
    0.215 * Math.PI,
    0.155 * Math.PI,
    0.095 * Math.PI,
    0.042 * Math.PI,
  ];
  const wingClusters: Array<{ obj: THREE.Object3D; phase: number }> = [
    { obj: leftSideSpikes, phase: 0.4 },
  ];

  wingAngles.forEach((theta, idx) => {
    const rand = mulberry32(6300 + idx * 23);
    const r = 4.22 + (rand() - 0.5) * 0.44;
    const cluster = buildIndigoSpikeCluster(
      ctx,
      { spike: indigoSpikeMat, stem: stemMat, leaf: leafMat },
      3 + (idx % 2),
      6400 + idx * 17,
      0.86 + rand() * 0.22,
    );
    cluster.position.copy(tierPos(r, theta, y));
    cluster.rotation.y = yawTowardCenter(theta) + (rand() - 0.5) * 0.4;
    group.add(cluster);
    wingClusters.push({ obj: cluster, phase: idx * 0.9 });
  });

  return {
    group,
    update(state: AnimationState) {
      // CRITICAL: Drive each of the 5 hero bellflowers' individual uLocalColorProgress + chime-swing!
      // paperPencilMaterial computes max(globalAwake, localAwake), preserving both the 00:01 right-to-left
      // color drain sweep and sequential 1-by-1 awakening at 00:25-00:26 (4 colored, 5th sketch at ref_26)!
      for (const rig of heroBellflowers) {
        const localColor = state.bellflowerProgress[rig.index] ?? 0;
        for (const mat of rig.materials) {
          ctx.shaderSystem.setMaterialColorProgress(mat, localColor);
        }

        // Musical pendulum chime-swing + subtle periodic breeze
        const chime = (state.bellflowerSway[rig.index] ?? 0) * 0.28;
        const breeze = periodicSin(state.t, 4, rig.phase) * 0.03;
        rig.bellPivot.rotation.z = chime + breeze;
        rig.bellPivot.rotation.x = Math.abs(chime) * 0.14;
      }

      for (const wc of wingClusters) {
        wc.obj.rotation.z = periodicSin(state.t, 3, wc.phase) * 0.03;
      }
    },
  };
}
