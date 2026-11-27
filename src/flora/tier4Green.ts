import * as THREE from 'three';
import { PALETTE, TIERS, tierPos } from '../constants';
import type { AnimationState, BuildContext, SceneModuleHandle } from '../types';
import {
  buildGrassTuftMesh,
  createBroadLeafGeometry,
  createFoliageMaterial,
  createLanceLeafGeometry,
  createRibbedPumpkinGeometry,
  createSculptedPetalGeometry,
  createTaperedCurveGeometry,
  makeTaggedMesh,
  mergeGeometriesWithPartIds,
  mulberry32,
  periodicSin,
  yawTowardCenter,
} from './helpers';

interface ArticulatedFern {
  root: THREE.Group;
  segments: THREE.Group[]; // 4 chained hierarchical pivot joints for true physical uncurling!
  stagger: number; // 0..1 left-to-right awakening wave stagger
  phase: number;
  baseTiltX: number;
}

/**
 * Builds a single sculpted pinnate fern frond with 4 hierarchical articulating joints
 * (base -> lower-mid -> upper-mid -> curled fiddlehead spiral tip) matching ref_16, ref_17, ref_18, ref_22.
 * Every single pinna leaflet carries its own unique `aPartId` for crisp storybook outlines!
 */
function buildArticulatedFernFrond(
  ctx: BuildContext,
  mats: { frond: THREE.Material; stem: THREE.Material },
  totalHeight: number,
  maxWidth: number,
  stagger: number,
  seed: number,
): ArticulatedFern {
  const rand = mulberry32(seed);
  const root = new THREE.Group();
  const segments: THREE.Group[] = [];

  const segLengths = [
    totalHeight * 0.28,
    totalHeight * 0.28,
    totalHeight * 0.26,
    totalHeight * 0.18,
  ];
  const pairsPerSeg = [2, 3, 3, 1];

  let parentObj: THREE.Object3D = root;
  let runningFrac = 0;

  for (let s = 0; s < 4; s++) {
    const segGroup = new THREE.Group();
    if (s > 0) {
      segGroup.position.y = segLengths[s - 1];
    }
    parentObj.add(segGroup);
    segments.push(segGroup);
    parentObj = segGroup;

    const segL = segLengths[s];
    const parts: Array<{ geometry: THREE.BufferGeometry }> = [];

    // Central rachis stem segment
    const r0 = THREE.MathUtils.lerp(0.022, 0.008, runningFrac);
    const r1 = THREE.MathUtils.lerp(0.022, 0.006, runningFrac + segL / totalHeight);
    const rachisCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, segL * 0.5, segL * 0.05),
      new THREE.Vector3(0, segL, segL * 0.12),
    ]);
    parts.push({ geometry: createTaperedCurveGeometry(rachisCurve, r0, r1, 5, 5, false) });

    // Paired alternating pointed pinnae leaflets along this rachis segment
    const numPairs = pairsPerSeg[s];
    for (let p = 0; p < numPairs; p++) {
      const localV = (p + 0.55) / numPairs;
      const globalV = runningFrac + localV * (segL / totalHeight);
      // Leaf width envelope: wider near lower-middle, gracefully tapering to tip
      const widthEnv = Math.sin(Math.pow(globalV, 0.65) * Math.PI * 0.96);
      const pinnaLen = maxWidth * 0.54 * Math.max(0.24, widthEnv) * (0.9 + rand() * 0.2);
      const pinnaW = pinnaLen * 0.34;
      const yBase = localV * segL;

      for (let side = -1; side <= 1; side += 2) {
        // Subtle alternating offset between left & right pinnae
        const altOffset = side > 0 ? segL * 0.08 : 0;
        const leaflet = createLanceLeafGeometry({
          length: pinnaLen,
          width: pinnaW,
          arch: pinnaLen * 0.16,
          foldDepth: pinnaW * 0.18,
          segsL: 4,
          segsW: 2,
        });
        // Aim leaflet outward left/right & angled slightly upward along the frond
        leaflet.rotateZ(-side * (1.02 + globalV * 0.25));
        leaflet.rotateX(0.18 + rand() * 0.1);
        leaflet.translate(0, Math.min(segL, yBase + altOffset), localV * segL * 0.1);
        parts.push({ geometry: leaflet });
      }
    }

    // Iconic curled fiddlehead spiral hook at the very tip of seg3 (visible in ref_16 & ref_22!)
    if (s === 3) {
      const spiralPts: THREE.Vector3[] = [];
      const hookR = totalHeight * 0.052;
      const steps = 9;
      for (let k = 0; k <= steps; k++) {
        const u = k / steps;
        const ang = u * Math.PI * 1.45;
        const rad = hookR * (1 - u * 0.52);
        spiralPts.push(
          new THREE.Vector3(
            0,
            segL + Math.sin(ang) * rad,
            segL * 0.12 + (1 - Math.cos(ang)) * rad,
          ),
        );
      }
      const hookCurve = new THREE.CatmullRomCurve3(spiralPts);
      parts.push({
        geometry: createTaperedCurveGeometry(hookCurve, 0.011, 0.005, 8, 5, true),
      });
    }

    const mergedSeg = mergeGeometriesWithPartIds(parts, ctx.allocatePartId);
    const mesh = new THREE.Mesh(mergedSeg, mats.frond);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    segGroup.add(mesh);

    runningFrac += segL / totalHeight;
  }

  return {
    root,
    segments,
    stagger,
    phase: rand() * Math.PI * 2,
    baseTiltX: 0.08 + rand() * 0.14,
  };
}

/** Builds a cute low star-shaped leafy green rosette (front edge of Tier 4 track in ref_17, ref_18, ref_22). */
function buildLeafRosette(
  ctx: BuildContext,
  mat: THREE.Material,
  scale = 1.0,
  seed = 4001,
): THREE.Mesh {
  const rand = mulberry32(seed);
  const parts: Array<{ geometry: THREE.BufferGeometry }> = [];

  // Outer ring of 6 cupped oval pointed leaves
  for (let i = 0; i < 6; i++) {
    const az = (i / 6) * Math.PI * 2 + (rand() - 0.5) * 0.2;
    const leaf = createSculptedPetalGeometry({
      length: (0.22 + rand() * 0.05) * scale,
      width: (0.12 + rand() * 0.025) * scale,
      cupDepth: 0.035 * scale,
      archZ: 0.03 * scale,
      tipPointiness: 1.05,
      segsL: 5,
      segsW: 3,
    });
    leaf.rotateX(1.08 + rand() * 0.15);
    leaf.rotateY(az);
    leaf.translate(0, 0.02 * scale, 0);
    parts.push({ geometry: leaf });
  }
  // Inner crown of 4 smaller upright cupped leaves
  for (let i = 0; i < 4; i++) {
    const az = (i / 4) * Math.PI * 2 + 0.45;
    const leaf = createSculptedPetalGeometry({
      length: 0.14 * scale,
      width: 0.085 * scale,
      cupDepth: 0.025 * scale,
      archZ: -0.015 * scale,
      tipPointiness: 1.0,
      segsL: 4,
      segsW: 2,
    });
    leaf.rotateX(0.52);
    leaf.rotateY(az);
    leaf.translate(0, 0.03 * scale, 0);
    parts.push({ geometry: leaf });
  }

  const mesh = new THREE.Mesh(mergeGeometriesWithPartIds(parts, ctx.allocatePartId), mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds a plump sculpted layered green cabbage (for Tier 4 left & right wings in ref_00 & ref_33).
 * Features a ribbed round core wrapped tightly in 2 layers of cupped wavy cabbage leaves!
 */
function buildLayeredCabbage(
  ctx: BuildContext,
  mats: { core: THREE.Material; outerLeaf: THREE.Material },
  radius: number,
  seed: number,
): THREE.Group {
  const rand = mulberry32(seed);
  const group = new THREE.Group();

  // Inner plump cabbage heart (reuses organic ribbed sphere geometry with subtle leaf ridges)
  const coreGeom = createRibbedPumpkinGeometry(radius * 0.78, radius * 1.42, 6, 24, 12);
  const coreMesh = makeTaggedMesh(ctx, coreGeom, mats.core);
  group.add(coreMesh);

  // 2 concentric overlapping layers of broad cupped wavy cabbage leaves
  const leafParts: Array<{ geometry: THREE.BufferGeometry }> = [];
  for (let ring = 0; ring < 2; ring++) {
    const count = ring === 0 ? 5 : 6;
    for (let i = 0; i < count; i++) {
      const az = (i / count) * Math.PI * 2 + ring * 0.55 + (rand() - 0.5) * 0.2;
      const leaf = createSculptedPetalGeometry({
        length: radius * (ring === 0 ? 1.55 : 1.72),
        width: radius * (ring === 0 ? 1.25 : 1.38),
        cupDepth: radius * 0.44,
        archZ: -radius * (ring === 0 ? 0.34 : 0.18), // cups tightly around the round cabbage head
        tipPointiness: 0.62, // broad rounded leafy top
        segsL: 6,
        segsW: 4,
      });
      leaf.rotateX(ring === 0 ? 0.22 : 0.48);
      leaf.translate(0, 0.02, radius * (ring === 0 ? 0.46 : 0.60));
      leaf.rotateY(az);
      leafParts.push({ geometry: leaf });
    }
  }
  const leavesMesh = new THREE.Mesh(
    mergeGeometriesWithPartIds(leafParts, ctx.allocatePartId),
    mats.outerLeaf,
  );
  leavesMesh.castShadow = true;
  leavesMesh.receiveShadow = true;
  group.add(leavesMesh);

  return group;
}

/** Builds a lush multi-leaf rounded garden shrub (e.g., right of frog in ref_33 and along Tier 4 wings). */
function buildLeafyShrub(
  ctx: BuildContext,
  mat: THREE.Material,
  scale = 1.0,
  seed = 4400,
): THREE.Mesh {
  const rand = mulberry32(seed);
  const parts: Array<{ geometry: THREE.BufferGeometry }> = [];

  for (let ring = 0; ring < 2; ring++) {
    const count = ring === 0 ? 7 : 10;
    for (let i = 0; i < count; i++) {
      const az = (i / count) * Math.PI * 2 + ring * 0.35 + (rand() - 0.5) * 0.25;
      const len = (ring === 0 ? 0.48 : 0.42) * scale * (0.85 + rand() * 0.3);
      const leaf = createBroadLeafGeometry(len, len * 0.56, 0.22, 5, 3);
      leaf.rotateX(-(ring === 0 ? 0.92 : 0.42) + (rand() - 0.5) * 0.16);
      leaf.rotateY(az);
      leaf.translate(
        Math.cos(az) * 0.08 * scale,
        0.04 * scale,
        Math.sin(az) * 0.08 * scale,
      );
      parts.push({ geometry: leaf });
    }
  }

  const mesh = new THREE.Mesh(mergeGeometriesWithPartIds(parts, ctx.allocatePartId), mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildTier4Green(ctx: BuildContext): SceneModuleHandle {
  const group = new THREE.Group();
  group.name = 'flora-tier4-green';

  const tier = TIERS[3];
  const y = tier.y;

  const fernDarkMat = createFoliageMaterial(ctx, 3, '#529747', '#2f612b', {
    hatchScale: 1.35,
    hatchStrength: 0.82,
  });
  const fernLightMat = createFoliageMaterial(ctx, 3, '#79ba5f', '#447c38', {
    hatchScale: 1.25,
    hatchStrength: 0.76,
  });
  const rosetteMat = createFoliageMaterial(ctx, 3, '#6eb25a', '#3b7033', {
    hatchScale: 1.2,
  });
  const cabbageCoreMat = createFoliageMaterial(ctx, 3, '#88c574', '#508a42', {
    doubleSided: false,
    hatchScale: 1.2,
  });
  const cabbageOuterMat = createFoliageMaterial(ctx, 3, '#5ea152', '#356a30', {
    hatchScale: 1.28,
  });

  // 1. HERO LUSH UNCURLING GREEN FERN BED BEHIND TIER 4 TRACK (ref_16, ref_17, ref_18, ref_22, ref_23)
  // 22 densely packed, gracefully arching articulated pinnate fern fronds in 2 overlapping rows!
  const ferns: ArticulatedFern[] = [];
  const frontRowCount = 11;
  const backRowCount = 11;
  const thetaStart = 0.660 * Math.PI; // left near U-turn exit
  const thetaEnd = 0.510 * Math.PI; // right up to frog's left side

  for (let row = 0; row < 2; row++) {
    const count = row === 0 ? frontRowCount : backRowCount;
    const rBase = row === 0 ? 7.42 : 7.64;

    for (let i = 0; i < count; i++) {
      const frac = count > 1 ? i / (count - 1) : 0.5;
      const rand = mulberry32(4100 + row * 100 + i * 19);
      const jitter = (rand() - 0.5) * 0.007 * Math.PI;
      const theta = THREE.MathUtils.lerp(thetaStart, thetaEnd, frac) + jitter;

      // Taller fuller arch near the middle of the bed, overlapping organically (ref_18 & ref_22!)
      const centerBoost = 1 + 0.24 * Math.sin(frac * Math.PI);
      const frondH = (row === 0 ? 0.78 : 0.98) * centerBoost * (0.9 + rand() * 0.22);
      const frondW = (row === 0 ? 0.54 : 0.62) * (0.9 + rand() * 0.2);

      const frondMat = (i + row) % 2 === 0 ? fernDarkMat : fernLightMat;
      const fern = buildArticulatedFernFrond(
        ctx,
        { frond: frondMat, stem: fernDarkMat },
        frondH,
        frondW,
        frac,
        4200 + row * 77 + i * 13,
      );
      fern.root.position.copy(tierPos(rBase + (rand() - 0.5) * 0.08, theta, y));
      // Natural vase-like alternating outward fan spread so fronds weave into a plush woodland fern hedge
      fern.root.rotation.y = yawTowardCenter(theta) + (rand() - 0.5) * 0.65;
      const fanDir = (i + row) % 2 === 0 ? -1 : 1;
      fern.root.rotation.z = fanDir * (0.16 + rand() * 0.22);
      group.add(fern.root);
      ferns.push(fern);
    }
  }

  // 2. SMALL LEAFY GREEN ROSETTES ALONG FRONT EDGE OF TIER 4 TRACK & BESIDE FROG (ref_17, ref_18, ref_22)
  const frontRosettePlacements = [
    { r: 6.53, theta: 0.635 * Math.PI, scale: 0.95 },
    { r: 6.53, theta: 0.592 * Math.PI, scale: 1.05 },
    { r: 6.53, theta: 0.548 * Math.PI, scale: 1.02 },
    { r: 6.53, theta: 0.508 * Math.PI, scale: 0.92 },
    // Cute rosettes right/front of the frog stone pad (visible in ref_17 & ref_18!)
    { r: 6.62, theta: 0.422 * Math.PI, scale: 1.25 },
    { r: 6.60, theta: 0.386 * Math.PI, scale: 1.05 },
  ];
  frontRosettePlacements.forEach((rp, idx) => {
    const rosette = buildLeafRosette(ctx, rosetteMat, rp.scale, 4300 + idx * 17);
    rosette.position.copy(tierPos(rp.r, rp.theta, y));
    rosette.rotation.y = yawTowardCenter(rp.theta) + idx * 0.7;
    group.add(rosette);
  });

  // Lush rounded ferny bush right beside the frog on the right (ref_33!)
  const frogSideBush = buildLeafyShrub(ctx, fernDarkMat, 1.15, 4390);
  frogSideBush.position.copy(tierPos(7.24, 0.405 * Math.PI, y));
  frogSideBush.rotation.y = yawTowardCenter(0.405 * Math.PI);
  group.add(frogSideBush);

  // 3. FLANKING GREEN CABBAGES & BUSHES ON LEFT & RIGHT WINGS (ref_00, ref_32, ref_33)
  // Left wing: cleanly left of Tier 3->4 U-turn (which sweeps to ~0.718*PI)
  const leftCabbages = [0.790 * Math.PI, 0.855 * Math.PI, 0.915 * Math.PI];
  const rightCabbages = [0.340 * Math.PI, 0.270 * Math.PI, 0.200 * Math.PI, 0.130 * Math.PI];

  const allCabbages = [
    ...leftCabbages.map((theta, i) => ({ theta, idx: i })),
    ...rightCabbages.map((theta, i) => ({ theta, idx: i + 10 })),
  ];

  for (const cb of allCabbages) {
    const rand = mulberry32(4500 + cb.idx * 23);
    const radius = 0.34 + rand() * 0.08;
    const cabbage = buildLayeredCabbage(
      ctx,
      { core: cabbageCoreMat, outerLeaf: cabbageOuterMat },
      radius,
      4600 + cb.idx * 19,
    );
    const r = 7.15 + (rand() - 0.5) * 0.24;
    cabbage.position.copy(tierPos(r, cb.theta, y));
    cabbage.rotation.y = yawTowardCenter(cb.theta) + rand() * Math.PI;
    group.add(cabbage);
  }

  // Interleaved leafy bushes, rosettes & grass tufts on both wings
  const wingBushAngles = [
    0.752 * Math.PI,
    0.822 * Math.PI,
    0.885 * Math.PI,
    0.955 * Math.PI,
    0.305 * Math.PI,
    0.235 * Math.PI,
    0.165 * Math.PI,
    0.072 * Math.PI,
  ];
  wingBushAngles.forEach((theta, idx) => {
    const rand = mulberry32(4700 + idx * 31);
    const r = 7.12 + (rand() - 0.5) * 0.36;
    const prop =
      idx % 2 === 0
        ? buildLeafyShrub(ctx, fernLightMat, 0.88 + rand() * 0.25, 4800 + idx)
        : buildLeafRosette(ctx, rosetteMat, 1.35 + rand() * 0.3, 4900 + idx);
    prop.position.copy(tierPos(r, theta, y));
    prop.rotation.y = yawTowardCenter(theta) + rand() * Math.PI;
    group.add(prop);

    if (idx % 2 === 1) {
      const grass = buildGrassTuftMesh(ctx, fernDarkMat, {
        blades: 6,
        height: 0.26,
        width: 0.065,
        spread: 0.1,
        seed: 4950 + idx,
      });
      grass.position.copy(tierPos(6.72, theta + 0.015 * Math.PI, y));
      grass.rotation.y = yawTowardCenter(theta);
      group.add(grass);
    }
  });

  return {
    group,
    update(state: AnimationState) {
      // Smooth physical uncurling from coiled monochrome sketch (0) to lush open swaying green fronds (1)
      const globalCurl = Math.max(state.globalSaturation, state.fernCurlProgress);

      for (const fern of ferns) {
        // Gentle left-to-right wave stagger as the orb rolls past the fern bed
        const localProgress = THREE.MathUtils.clamp(
          globalCurl * 1.35 - fern.stagger * 0.35,
          0,
          1,
        );
        // Smoothstep easing
        const u = localProgress * localProgress * (3 - 2 * localProgress);
        const breeze = periodicSin(state.t, 4, fern.phase) * (0.018 + 0.032 * u);

        // Curled state bends each joint noticeably forward/downward; unfurled lifts gracefully upright!
        fern.segments[0].rotation.x = THREE.MathUtils.lerp(0.32, fern.baseTiltX, u) + breeze * 0.4;
        fern.segments[1].rotation.x = THREE.MathUtils.lerp(0.36, 0.14, u) + breeze * 0.7;
        fern.segments[2].rotation.x = THREE.MathUtils.lerp(0.46, 0.18, u) + breeze;
        fern.segments[3].rotation.x = THREE.MathUtils.lerp(0.62, 0.20, u) + breeze * 1.2;

        // Subtle upward stretch as the fronds awaken and breathe open
        const scaleLift = THREE.MathUtils.lerp(0.84, 1.0, u);
        fern.root.scale.set(1, scaleLift, 1);
      }
    },
  };
}
