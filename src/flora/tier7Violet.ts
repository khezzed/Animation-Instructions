import * as THREE from 'three';
import { PALETTE, TIERS, tierPos } from '../constants';
import type { AnimationState, BuildContext, SceneModuleHandle } from '../types';
import {
  buildGrassTuftMesh,
  createFlowerSpikeGeometry,
  createFoliageMaterial,
  createLanceLeafGeometry,
  createPebbleGeometry,
  createTaperedCurveGeometry,
  mergeGeometriesWithPartIds,
  mulberry32,
  periodicSin,
  yawTowardCenter,
} from './helpers';

/**
 * Builds a lush violet lupine / lavender + purple globe-flower cluster framing the central well gantry
 * (matching the charming tall tapered violet spikes + round purple buds flanking both gantry posts in ref_32 & ref_00!).
 */
function buildVioletLupineCluster(
  ctx: BuildContext,
  mats: {
    spike: THREE.Material;
    globe: THREE.Material;
    stem: THREE.Material;
    leaf: THREE.Material;
  },
  config: {
    spikes: number;
    globes: number;
    scale: number;
    seed: number;
  },
): THREE.Group {
  const rand = mulberry32(config.seed);
  const group = new THREE.Group();
  const stemParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const spikeParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const globeParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  const leafParts: Array<{ geometry: THREE.BufferGeometry }> = [];

  // Tall tapered violet lupine / lavender flower spikes
  for (let i = 0; i < config.spikes; i++) {
    const az = (i / Math.max(1, config.spikes)) * Math.PI * 2 + rand() * 0.45;
    const dist = (0.04 + rand() * 0.14) * config.scale;
    const bx = Math.cos(az) * dist;
    const bz = Math.sin(az) * dist;
    const stemH = (0.34 + rand() * 0.24) * config.scale;
    const spikeH = (0.48 + rand() * 0.22) * config.scale;
    const leanX = Math.cos(az) * 0.05 * config.scale;
    const leanZ = Math.sin(az) * 0.05 * config.scale;

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(bx, 0, bz),
      new THREE.Vector3(bx + leanX * 0.5, stemH * 0.55, bz + leanZ * 0.5),
      new THREE.Vector3(bx + leanX, stemH, bz + leanZ),
    ]);
    stemParts.push({
      geometry: createTaperedCurveGeometry(curve, 0.022 * config.scale, 0.015 * config.scale, 7, 5),
    });

    const spike = createFlowerSpikeGeometry(
      spikeH,
      (0.095 + rand() * 0.024) * config.scale,
      5,
      10,
      14,
    );
    spike.translate(
      bx + leanX,
      stemH - 0.03 * config.scale,
      bz + leanZ,
    );
    spikeParts.push({ geometry: spike });
  }

  // Cute round violet globe-flower / allium buds mixed into the cluster (seen on right & left wings in ref_32!)
  for (let g = 0; g < config.globes; g++) {
    const az = (g / Math.max(1, config.globes)) * Math.PI * 2 + 0.7 + rand() * 0.4;
    const dist = (0.12 + rand() * 0.14) * config.scale;
    const bx = Math.cos(az) * dist;
    const bz = Math.sin(az) * dist;
    const stemH = (0.28 + rand() * 0.22) * config.scale;
    const leanX = Math.cos(az) * 0.08 * config.scale;
    const leanZ = Math.sin(az) * 0.08 * config.scale;

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(bx, 0, bz),
      new THREE.Vector3(bx + leanX * 0.5, stemH * 0.55, bz + leanZ * 0.5),
      new THREE.Vector3(bx + leanX, stemH, bz + leanZ),
    ]);
    stemParts.push({
      geometry: createTaperedCurveGeometry(curve, 0.017 * config.scale, 0.012 * config.scale, 6, 5),
    });

    const rGlobe = (0.082 + rand() * 0.028) * config.scale;
    const globe = createPebbleGeometry(rGlobe, rGlobe * 0.95, rGlobe, config.seed + 50 + g * 11);
    globe.translate(bx + leanX, stemH - rGlobe * 0.25, bz + leanZ);
    globeParts.push({ geometry: globe });
  }

  // Lush basal pointed sword-leaves framing the stalks
  const leafCount = (config.spikes + config.globes) * 2;
  for (let l = 0; l < leafCount; l++) {
    const az = (l / Math.max(1, leafCount)) * Math.PI * 2 + (rand() - 0.5) * 0.4;
    const leaf = createLanceLeafGeometry({
      length: (0.34 + rand() * 0.18) * config.scale,
      width: 0.068 * config.scale,
      arch: 0.1 * config.scale,
      segsL: 5,
      segsW: 2,
    });
    leaf.rotateX(0.24 + rand() * 0.26);
    leaf.rotateY(az);
    leaf.translate(
      Math.cos(az) * 0.1 * rand() * config.scale,
      0,
      Math.sin(az) * 0.1 * rand() * config.scale,
    );
    leafParts.push({ geometry: leaf });
  }

  const stemMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(stemParts, ctx.allocatePartId),
    mats.stem,
  );
  const leafMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(leafParts, ctx.allocatePartId),
    mats.leaf,
  );
  stemMesh.castShadow = leafMesh.castShadow = true;
  group.add(stemMesh, leafMesh);

  if (spikeParts.length > 0) {
    const spikeMesh = new THREE.Mesh(
      mergeGeometriesWithPartIds(spikeParts, ctx.allocatePartId),
      mats.spike,
    );
    spikeMesh.castShadow = true;
    group.add(spikeMesh);
  }
  if (globeParts.length > 0) {
    const globeMesh = new THREE.Mesh(
      mergeGeometriesWithPartIds(globeParts, ctx.allocatePartId),
      mats.globe,
    );
    globeMesh.castShadow = true;
    group.add(globeMesh);
  }

  return group;
}

export function buildTier7Violet(ctx: BuildContext): SceneModuleHandle {
  const group = new THREE.Group();
  group.name = 'flora-tier7-violet';

  const tier = TIERS[6];
  const y = tier.y;

  const violetSpikeMat = createFoliageMaterial(ctx, 6, tier.colorHex, tier.shadowHex, {
    doubleSided: false,
    hatchScale: 1.3,
    hatchStrength: 0.8,
  });
  const violetGlobeMat = createFoliageMaterial(ctx, 6, '#b086d6', '#744c9e', {
    doubleSided: false,
    hatchScale: 1.25,
  });
  const leafMat = createFoliageMaterial(ctx, 6, PALETTE.leafGreen, PALETTE.leafDark);
  const stemMat = createFoliageMaterial(ctx, 6, '#5c9752', '#356630', { doubleSided: false });

  const swayTargets: Array<{ obj: THREE.Object3D; phase: number }> = [];

  // 1. FRONT-LEFT HERO PURPLE LUPINE / LAVENDER CLUSTERS FRAMING LEFT WELL GANTRY POST (ref_32, ref_00)
  // Kept cleanly outside left gantry post (-2.35, 1.6, -0.58 => r=2.42, theta=0.923*PI) & Tier 7 spout!
  const leftHeroCluster = buildVioletLupineCluster(
    ctx,
    { spike: violetSpikeMat, globe: violetGlobeMat, stem: stemMat, leaf: leafMat },
    { spikes: 4, globes: 2, scale: 1.08, seed: 7001 },
  );
  leftHeroCluster.position.copy(tierPos(3.04, 0.942 * Math.PI, y));
  leftHeroCluster.rotation.y = yawTowardCenter(0.942 * Math.PI);
  group.add(leftHeroCluster);
  swayTargets.push({ obj: leftHeroCluster, phase: 0.3 });

  // Spiky green grass tuft tucked cleanly right beside left cluster toward gantry post (ref_32!)
  const leftGantryGrass = buildGrassTuftMesh(ctx, leafMat, {
    blades: 8,
    height: 0.34,
    width: 0.068,
    spread: 0.11,
    seed: 7010,
  });
  leftGantryGrass.position.copy(tierPos(2.74, 0.962 * Math.PI, y));
  leftGantryGrass.rotation.y = yawTowardCenter(0.962 * Math.PI);
  group.add(leftGantryGrass);

  // 2. FRONT-RIGHT HERO PURPLE LUPINE / LAVENDER CLUSTERS FRAMING RIGHT WELL GANTRY POST (ref_32, ref_00)
  // Kept cleanly outside right gantry post (+2.35, 1.6, -0.58 => r=2.42, theta=0.077*PI) & in front of snail (0.365*PI)
  const rightHeroClusterA = buildVioletLupineCluster(
    ctx,
    { spike: violetSpikeMat, globe: violetGlobeMat, stem: stemMat, leaf: leafMat },
    { spikes: 4, globes: 4, scale: 1.12, seed: 7020 },
  );
  rightHeroClusterA.position.copy(tierPos(3.02, 0.065 * Math.PI, y));
  rightHeroClusterA.rotation.y = yawTowardCenter(0.065 * Math.PI);
  group.add(rightHeroClusterA);
  swayTargets.push({ obj: rightHeroClusterA, phase: 1.4 });

  const rightHeroClusterB = buildVioletLupineCluster(
    ctx,
    { spike: violetSpikeMat, globe: violetGlobeMat, stem: stemMat, leaf: leafMat },
    { spikes: 3, globes: 3, scale: 0.92, seed: 7030 },
  );
  rightHeroClusterB.position.copy(tierPos(3.16, 0.145 * Math.PI, y));
  rightHeroClusterB.rotation.y = yawTowardCenter(0.145 * Math.PI);
  group.add(rightHeroClusterB);
  swayTargets.push({ obj: rightHeroClusterB, phase: 2.3 });

  const rightGantryGrass = buildGrassTuftMesh(ctx, leafMat, {
    blades: 7,
    height: 0.32,
    width: 0.065,
    spread: 0.1,
    seed: 7040,
  });
  rightGantryGrass.position.copy(tierPos(2.72, 0.042 * Math.PI, y));
  rightGantryGrass.rotation.y = yawTowardCenter(0.042 * Math.PI);
  group.add(rightGantryGrass);

  // 3. SUBTLE BACK-LEFT VIOLET LAVENDER ACCENTS TUCKED BEHIND WELL-RIM TRACK (clear of track r~2.45!)
  const backAccents = [
    { r: 3.24, theta: 0.725 * Math.PI, scale: 0.78, seed: 7100 },
    { r: 3.24, theta: 0.805 * Math.PI, scale: 0.82, seed: 7110 },
    { r: 3.22, theta: 0.875 * Math.PI, scale: 0.88, seed: 7120 },
  ];
  backAccents.forEach((ba, idx) => {
    const accent = buildVioletLupineCluster(
      ctx,
      { spike: violetSpikeMat, globe: violetGlobeMat, stem: stemMat, leaf: leafMat },
      { spikes: 2, globes: 1, scale: ba.scale, seed: ba.seed },
    );
    accent.position.copy(tierPos(ba.r, ba.theta, y));
    accent.rotation.y = yawTowardCenter(ba.theta);
    group.add(accent);
    swayTargets.push({ obj: accent, phase: 3.0 + idx * 0.9 });
  });

  return {
    group,
    update(state: AnimationState) {
      for (const target of swayTargets) {
        target.obj.rotation.z = periodicSin(state.t, 3, target.phase) * 0.032;
      }
    },
  };
}
