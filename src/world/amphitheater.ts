import * as THREE from 'three';
import type { BuildContext, TierIndex, TierSpec } from '../types';
import {
  ANCHORS,
  PALETTE,
  PART_ID_ATTRIBUTE,
  R_WELL,
  TIERS,
  TRACK_FLOOR_THICKNESS,
  TRACK_WAYPOINTS,
  TRACK_WIDTH,
  WELL_FLOOR_Y,
} from '../constants';

/** Deterministic PRNG for organic hand-laid brick & pebble variation. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface RawBuffers {
  positions: number[];
  normals: number[];
  uvs: number[];
  partIds: number[];
  indices: number[];
}

function createRawBuffers(): RawBuffers {
  return {
    positions: [],
    normals: [],
    uvs: [],
    partIds: [],
    indices: [],
  };
}

function finalizeBuffers(buf: RawBuffers): THREE.BufferGeometry {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
  geom.setAttribute(
    PART_ID_ATTRIBUTE,
    new THREE.Float32BufferAttribute(buf.partIds, 1)
  );
  geom.setIndex(buf.indices);
  geom.computeBoundingSphere();
  return geom;
}

/** Append an existing BufferGeometry (transformed by matrix) with a single uniform aPartId. */
function appendGeometry(
  dst: RawBuffers,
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
  const normalMat = matrix ? new THREE.Matrix3().getNormalMatrix(matrix) : null;

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i);
    if (matrix) v.applyMatrix4(matrix);
    dst.positions.push(v.x, v.y, v.z);

    if (normAttr) {
      n.fromBufferAttribute(normAttr, i);
      if (normalMat) n.applyMatrix3(normalMat).normalize();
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
 * Precomputed densely sampled descending ramp points from TRACK_WAYPOINTS so both
 * stone-brick retaining walls and soil beds dynamically guarantee ZERO ramp clipping
 * on Tier 1->2 (hero_08), Tier 3->4 (frame_16), and Tier 5->6 (frame_24)!
 */
interface RampSample {
  x: number;
  y: number;
  z: number;
  r: number;
  theta: number;
}

function buildRampClearanceSamples(): Map<TierIndex, RampSample[]> {
  const map = new Map<TierIndex, RampSample[]>();
  const pairs: Array<[TierIndex, readonly THREE.Vector3[]]> = [
    [0, TRACK_WAYPOINTS.tier1ToTier2],
    [2, TRACK_WAYPOINTS.tier3ToTier4],
    [4, TRACK_WAYPOINTS.tier5ToTier6],
  ];

  for (const [tierIdx, pts] of pairs) {
    const curve = new THREE.CatmullRomCurve3(
      pts.map((p) => p.clone()),
      false,
      'centripetal',
      0.5
    );
    const tierY = TIERS[tierIdx].y;
    const samples: RampSample[] = [];
    const n = 140;
    for (let i = 0; i <= n; i++) {
      const p = curve.getPointAt(i / n);
      // Only consider descending ramp section where floor underside approaches or drops below upper tier surface
      if (p.y < tierY + TRACK_FLOOR_THICKNESS + 0.04 && p.y > TIERS[tierIdx + 1].y + 0.10) {
        const r = Math.hypot(p.x, p.z);
        const theta = Math.atan2(-p.z, p.x);
        samples.push({ x: p.x, y: p.y, z: p.z, r, theta });
      }
    }
    map.set(tierIdx, samples);
  }
  return map;
}

/**
 * Computes safe ceiling height at world polar point (r, theta) on tier `tierIndex`
 * so soil/bricks smoothly clear any descending wooden U-turn or trestle chute underside.
 */
function getRampClearedCeilingY(
  tierIndex: TierIndex,
  r: number,
  theta: number,
  defaultY: number,
  rampMap: Map<TierIndex, RampSample[]>,
  extraMargin = 0.08
): number {
  const samples = rampMap.get(tierIndex);
  if (!samples || samples.length === 0) return defaultY;

  const px = r * Math.cos(theta);
  const pz = -r * Math.sin(theta);
  const halfClearWidth = TRACK_WIDTH * 0.5 + 0.20;
  let ceiling = defaultY;

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const distXZ = Math.hypot(px - s.x, pz - s.z);
    if (distXZ < halfClearWidth + 0.28) {
      const blend = 1.0 - THREE.MathUtils.clamp((distXZ - halfClearWidth) / 0.28, 0, 1);
      const smooth = blend * blend * (3 - 2 * blend);
      const safeUnder = s.y - TRACK_FLOOR_THICKNESS - extraMargin;
      if (safeUnder < defaultY) {
        const candidate = THREE.MathUtils.lerp(defaultY, safeUnder, smooth);
        if (candidate < ceiling) ceiling = candidate;
      }
    }
  }
  return ceiling;
}

/**
 * Creates a plump rounded-bevel curved stone brick conforming cleanly to a circular arc.
 * Every brick carries a unique `aPartId` so the outline pass draws crisp hairline joints!
 */
function appendBeveledCurvedBrick(
  dst: RawBuffers,
  opts: {
    rInner: number;
    rOuter: number;
    thetaStart: number;
    thetaEnd: number;
    yBottom: number;
    yTop: number;
    bevel: number;
    arcSubdiv: number;
    partId: number;
    tiltX?: number;
    tiltY?: number;
  }
): void {
  const {
    rInner,
    rOuter,
    thetaStart,
    thetaEnd,
    yBottom,
    yTop,
    bevel,
    arcSubdiv,
    partId,
    tiltX = 0,
    tiltY = 0,
  } = opts;

  const height = yTop - yBottom;
  const depth = rOuter - rInner;
  const dTheta = thetaEnd - thetaStart;
  const rMid = 0.5 * (rInner + rOuter);
  const yMid = 0.5 * (yBottom + yTop);
  const thetaMid = 0.5 * (thetaStart + thetaEnd);
  const arcLen = Math.max(0.05, rMid * dTheta);

  // Generous pillowed corner rounding matching hand-drawn stone bricks in ref_10 & ref_18!
  const bU = Math.min(0.42, (bevel * 1.25) / (arcLen * 0.5));
  const bV = Math.min(0.44, (bevel * 1.18) / (height * 0.5));
  const bW = Math.min(0.38, (bevel * 1.00) / (depth * 0.5));

  const segU = Math.max(6, arcSubdiv);
  const segV = 5;
  const segW = 3;

  const box = new THREE.BoxGeometry(2, 2, 2, segU, segV, segW);
  const pos = box.getAttribute('position');
  const uv = box.getAttribute('uv');

  const halfU = 1 - bU;
  const halfV = 1 - bV;
  const halfW = 1 - bW;

  const v3 = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const ly = pos.getY(i);
    const lz = pos.getZ(i);

    const cx = THREE.MathUtils.clamp(lx, -halfU, halfU);
    const cy = THREE.MathUtils.clamp(ly, -halfV, halfV);
    const cz = THREE.MathUtils.clamp(lz, -halfW, halfW);

    let dx = (lx - cx) / Math.max(1e-4, bU);
    let dy = (ly - cy) / Math.max(1e-4, bV);
    let dz = (lz - cz) / Math.max(1e-4, bW);
    const dLen = Math.hypot(dx, dy, dz);
    if (dLen > 1.0) {
      dx /= dLen;
      dy /= dLen;
      dz /= dLen;
    }

    const su = cx + dx * bU;
    const sv = cy + dy * bV;
    const sw = cz + dz * bW;

    const theta = thetaMid + su * (dTheta * 0.5);
    const y = yMid + sv * (height * 0.5) + su * tiltY;
    const r = rMid + sw * (depth * 0.5) + sv * tiltX;

    v3.set(r * Math.cos(theta), y, -r * Math.sin(theta));
    pos.setXYZ(i, v3.x, v3.y, v3.z);

    // Normalized brick-local V in [0..1] so shader's soft bottom-edge shading works cleanly!
    uv.setXY(i, (su * 0.5 + 0.5) * arcLen, sv * 0.5 + 0.5);
  }

  box.computeVertexNormals();
  appendGeometry(dst, box, partId);
  box.dispose();
}

/**
 * Builds the semicircular stacked running-bond stone-brick retaining wall for one tier
 * (2 courses for Tiers 0..5, 5 courses for the recessed inner Well Wall of Tier 6):
 * - Smaller, plumper rounded bricks (~1.16 arc len on terraces, ~0.82 inside well) matching ref_10/18!
 * - Tight hairline mortar joints (`0.013`) with clean pale-warm stone mortar backing (no brown grime!).
 * - Dynamic notch clearance under descending U-turn & trestle ramps (ZERO brick clipping!).
 */
function buildTierBrickWall(
  ctx: BuildContext,
  tier: TierSpec,
  rng: () => number,
  rampMap: Map<TierIndex, RampSample[]>
): THREE.Group {
  const wallGroup = new THREE.Group();
  wallGroup.name = `brickWall_tier_${tier.index}`;

  const isWellWall = tier.index === 6;
  const numCourses = isWellWall ? 5 : 2;
  const yBottomWall = tier.y - tier.wallHeight;
  const courseHeight = tier.wallHeight / numCourses;
  const mortarGapY = isWellWall ? 0.012 : 0.014;
  const mortarGapArc = isWellWall ? 0.012 : 0.015;
  const brickBevel = isWellWall ? 0.068 : 0.108;

  const brickRInner = isWellWall ? R_WELL - 0.04 : tier.rInner - 0.05;
  const brickROuter = isWellWall ? R_WELL + 0.28 : tier.rInner + 0.34;
  const rMid = 0.5 * (brickRInner + brickROuter);

  // Smaller, chunkier storybook bricks (~3.5-4 bricks across close-up shots ref_10 & ref_18!)
  const targetArcLen = isWellWall ? 0.80 : 1.16;
  const totalArcLen = Math.PI * rMid;
  const bricksPerRow = Math.max(8, Math.round(totalArcLen / targetArcLen));

  const brickBuf = createRawBuffers();

  for (let row = 0; row < numCourses; row++) {
    const rowY0 = yBottomWall + row * courseHeight + mortarGapY * 0.5;
    const rowY1 = yBottomWall + (row + 1) * courseHeight - mortarGapY * 0.5;
    const stagger = (row % 2) * 0.5;
    const dThetaBase = Math.PI / bricksPerRow;

    const joints: number[] = [0.0];
    if (stagger > 0) {
      const firstJoint = Math.min(
        Math.PI - dThetaBase * 0.35,
        dThetaBase * (0.5 + (rng() - 0.5) * 0.14)
      );
      if (firstJoint > dThetaBase * 0.28) joints.push(firstJoint);
    }
    for (let col = 1; col < bricksPerRow; col++) {
      const baseAngle = (col + stagger) * dThetaBase;
      if (baseAngle >= Math.PI - dThetaBase * 0.28) break;
      const jittered = baseAngle + (rng() - 0.5) * dThetaBase * 0.14;
      const prev = joints[joints.length - 1];
      if (jittered - prev > dThetaBase * 0.36 && Math.PI - jittered > dThetaBase * 0.28) {
        joints.push(jittered);
      }
    }
    joints.push(Math.PI);

    const angularGap = mortarGapArc / rMid;

    for (let col = 0; col < joints.length - 1; col++) {
      const t0 = joints[col];
      const t1 = joints[col + 1];
      const startPad = col === 0 ? 0.0 : angularGap * 0.5;
      const endPad = col === joints.length - 2 ? 0.0 : angularGap * 0.5;

      const thetaStart = t0 + startPad;
      const thetaEnd = t1 - endPad;
      if (thetaEnd - thetaStart < 0.02) continue;

      // Respect dynamic ramp clearance on Tiers 0, 2, 4 so no stone brick ever pokes through wooden ramps!
      const thetaMid = 0.5 * (thetaStart + thetaEnd);
      const maxTopAtBrick = Math.min(
        getRampClearedCeilingY(tier.index, rMid, thetaStart, tier.y, rampMap, 0.10),
        getRampClearedCeilingY(tier.index, rMid, thetaMid, tier.y, rampMap, 0.10),
        getRampClearedCeilingY(tier.index, rMid, thetaEnd, tier.y, rampMap, 0.10)
      );
      if (rowY0 >= maxTopAtBrick - 0.10) continue;
      const clampedY1 = Math.min(rowY1, maxTopAtBrick - mortarGapY * 0.5);
      if (clampedY1 - rowY0 < 0.14) continue;

      const radialJitter = (rng() - 0.5) * (isWellWall ? 0.015 : 0.020);
      const yJitter = row === numCourses - 1 ? 0.0 : (rng() - 0.5) * 0.008;
      const tiltX = (rng() - 0.5) * 0.010;
      const tiltY = row === numCourses - 1 ? 0.0 : (rng() - 0.5) * 0.009;
      // Keep top-row brick tops tucked cleanly flush beneath terrace soil overhang (zero V-teeth!)
      const finalYTop =
        row === numCourses - 1 ? Math.min(clampedY1, tier.y - 0.012) : clampedY1 + yJitter;

      const brickPartId = ctx.allocatePartId();
      appendBeveledCurvedBrick(brickBuf, {
        rInner: brickRInner + radialJitter,
        rOuter: brickROuter + radialJitter * 0.4,
        thetaStart,
        thetaEnd,
        yBottom: rowY0 + yJitter,
        yTop: finalYTop,
        bevel: brickBevel,
        arcSubdiv: 6,
        partId: brickPartId,
        tiltX,
        tiltY,
      });
    }
  }

  const brickMat = ctx.createPencilMaterial({
    baseColor: PALETTE.stoneCream,
    shadowColor: PALETTE.stoneShadow,
    surfacePattern: 'brick',
    tierIndex: tier.index,
    hatchScale: isWellWall ? 1.55 : 1.35,
    hatchStrength: 0.58,
    grainStrength: 0.52,
    outlineWeight: 0.96,
  });

  const brickMesh = new THREE.Mesh(finalizeBuffers(brickBuf), brickMat);
  brickMesh.name = `bricks_tier_${tier.index}`;
  wallGroup.add(brickMesh);

  // Clean pale-warm recessed stone mortar backing (tucked 0.085 below tier.y so zero mortar
  // triangles ever peek above top brick corner bevels!)
  const mortarR = brickRInner + 0.055;
  const mortarGeom = buildArcCylinderSurface(
    mortarR,
    yBottomWall + 0.01,
    tier.y - 0.085,
    0,
    Math.PI,
    72,
    ctx.allocatePartId(),
    true,
    (theta, defaultTop) =>
      getRampClearedCeilingY(tier.index, mortarR, theta, defaultTop, rampMap, 0.12)
  );
  const mortarMat = ctx.createPencilMaterial({
    baseColor: '#ded6c6',
    shadowColor: PALETTE.stoneShadow,
    surfacePattern: 'brick',
    tierIndex: tier.index,
    hatchScale: 1.5,
    hatchStrength: 0.42,
    grainStrength: 0.40,
    outlineWeight: 0.5,
  });
  const mortarMesh = new THREE.Mesh(mortarGeom, mortarMat);
  mortarMesh.name = `mortar_tier_${tier.index}`;
  wallGroup.add(mortarMesh);

  return wallGroup;
}

/** Builds an inward-facing curved cylindrical wall surface from theta0..theta1. */
function buildArcCylinderSurface(
  radius: number,
  yBottom: number,
  yTop: number,
  thetaStart: number,
  thetaEnd: number,
  segments: number,
  partId: number,
  inwardFacing = true,
  topHeightFn?: (theta: number, defaultTop: number) => number
): THREE.BufferGeometry {
  const buf = createRawBuffers();
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const theta = THREE.MathUtils.lerp(thetaStart, thetaEnd, u);
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const x = radius * cos;
    const z = -radius * sin;
    const nx = inwardFacing ? -cos : cos;
    const nz = inwardFacing ? sin : -sin;
    const localTop = topHeightFn ? topHeightFn(theta, yTop) : yTop;

    buf.positions.push(x, yBottom, z);
    buf.normals.push(nx, 0, nz);
    buf.uvs.push(u * Math.PI * radius, 0);
    buf.partIds.push(partId);

    buf.positions.push(x, localTop, z);
    buf.normals.push(nx, 0, nz);
    buf.uvs.push(u * Math.PI * radius, localTop - yBottom);
    buf.partIds.push(partId);
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    if (inwardFacing) {
      buf.indices.push(a, b, d, a, d, c);
    } else {
      buf.indices.push(a, d, b, a, c, d);
    }
  }
  return finalizeBuffers(buf);
}

/**
 * Builds the semicircular flat ROYGBIV crayon soil bed atop a tier,
 * with strictly UPWARD (+Y) CCW winding, Tier 5 recessed pond basin, AND dynamic ramp clearance
 * on Tiers 0, 2, 4 so soil NEVER slices through any descending wooden U-turn or trestle chute!
 */
function buildTierSoilBed(
  ctx: BuildContext,
  tier: TierSpec,
  rampMap: Map<TierIndex, RampSample[]>
): THREE.Mesh {
  const buf = createRawBuffers();
  const partId = ctx.allocatePartId();

  // Extend terrace soil cleanly over the top brick bevel seam (eliminates tiny V-joint notches
  // along every terrace lip in hero_10, hero_13, hero_18, hero_22, hero_28!)
  const rStart = tier.index === 6 ? R_WELL - 0.005 : tier.rInner - 0.015;
  const rEnd = tier.index === 0 ? tier.rOuter : tier.rOuter + 0.10;

  const segTheta = 104;
  const segR = tier.index === 4 ? 14 : tier.index === 0 || tier.index === 2 ? 10 : 6;

  const pondThetaCenter = 0.5 * (ANCHORS.pondThetaMin + ANCHORS.pondThetaMax);
  const pondThetaHalf = 0.5 * (ANCHORS.pondThetaMax - ANCHORS.pondThetaMin);
  const pondRCenter = 0.5 * (ANCHORS.pondRMin + ANCHORS.pondRMax);
  const pondRHalf = 0.5 * (ANCHORS.pondRMax - ANCHORS.pondRMin);

  const sampleY = (r: number, theta: number): number => {
    let y = tier.y;
    if (tier.index === 4) {
      const dt = (theta - pondThetaCenter) / (pondThetaHalf * 1.05);
      const dr = (r - pondRCenter) / (pondRHalf * 1.05);
      const d2 = dt * dt + dr * dr;
      if (d2 < 1.0) {
        const smooth = Math.pow(1.0 - d2, 1.4);
        y -= 0.16 * smooth;
      }
    }
    // Dynamic ramp clearance: smoothly recess soil beneath any descending wooden ramp underside!
    if (tier.index === 0 || tier.index === 2 || tier.index === 4) {
      const cleared = getRampClearedCeilingY(tier.index, r, theta, y, rampMap, 0.08);
      if (cleared < y) y = cleared;
    }
    return y;
  };

  for (let it = 0; it <= segTheta; it++) {
    const ut = it / segTheta;
    const theta = ut * Math.PI;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);

    for (let ir = 0; ir <= segR; ir++) {
      const ur = ir / segR;
      const r = THREE.MathUtils.lerp(rStart, rEnd, ur);
      const y = sampleY(r, theta);

      buf.positions.push(r * cos, y, -r * sin);
      buf.normals.push(0, 1, 0);
      buf.uvs.push(ut * 10.0, ur * 2.0);
      buf.partIds.push(partId);
    }
  }

  const stride = segR + 1;
  for (let it = 0; it < segTheta; it++) {
    for (let ir = 0; ir < segR; ir++) {
      const a = it * stride + ir;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      buf.indices.push(a, d, c, a, b, d);
    }
  }

  const soilLipThickness = 0.18;
  const addFrontSoilLip = (xLeft: number, xRight: number) => {
    const base = buf.positions.length / 3;
    const yTop = tier.y;
    const yBot = tier.y - soilLipThickness;
    const zFace = 0.004;
    buf.positions.push(
      xLeft, yBot, zFace,
      xRight, yBot, zFace,
      xRight, yTop, zFace,
      xLeft, yTop, zFace
    );
    for (let k = 0; k < 4; k++) {
      buf.normals.push(0, 0, 1);
      buf.partIds.push(partId);
    }
    buf.uvs.push(0, 0, 1.5, 0, 1.5, 0.25, 0, 0.25);
    buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  addFrontSoilLip(-rEnd, -rStart);
  addFrontSoilLip(rStart, rEnd);

  const geom = finalizeBuffers(buf);
  geom.computeVertexNormals();

  const soilMat = ctx.createPencilMaterial({
    baseColor: tier.colorHex,
    shadowColor: tier.shadowHex,
    surfacePattern: 'earth',
    tierIndex: tier.index,
    hatchScale: 1.35,
    hatchAngle: 0.45,
    hatchStrength: 0.62,
    grainStrength: 0.48,
    pigmentRoughness: 0.62,
    outlineWeight: 0.9,
  });

  const mesh = new THREE.Mesh(geom, soilMat);
  mesh.name = `soilBed_tier_${tier.index}`;
  return mesh;
}

/**
 * Builds the stepped brown colored-pencil cutaway earth cross-section slab at z = 0,
 * compact tapered silhouette & subtle varied warm-cream oval pebbles (matching ref_00 & ref_32!).
 */
function buildCutawayEarthAndPebbles(
  ctx: BuildContext,
  rng: () => number
): THREE.Group {
  const earthGroup = new THREE.Group();
  earthGroup.name = 'cutawayEarth';

  const earthPartId = ctx.allocatePartId();
  const soilLipThickness = 0.18;
  const outerBottomR = 11.45;
  const outerTopR = TIERS[0].rOuter;
  const outerTopY = TIERS[0].y;

  // Compact outer cutaway vertical base subtly: outside the central well opening,
  // smoothly tuck outer flanks slightly higher visually while keeping the bottom base edge crisp!
  for (const tier of TIERS) {
    const colBuf = createRawBuffers();
    const yTop = tier.y - soilLipThickness;
    const rIn = tier.rInner;
    const rOutTop = tier.rOuter;
    const rOutBot = tier.index === 0 ? outerBottomR : tier.rOuter;

    const addQuad = (
      x0b: number,
      y0b: number,
      x1b: number,
      y1b: number,
      x1t: number,
      y1t: number,
      x0t: number,
      y0t: number
    ) => {
      const base = colBuf.positions.length / 3;
      colBuf.positions.push(
        x0b, y0b, 0,
        x1b, y1b, 0,
        x1t, y1t, 0,
        x0t, y0t, 0
      );
      for (let k = 0; k < 4; k++) {
        colBuf.normals.push(0, 0, 1);
        colBuf.partIds.push(earthPartId);
      }
      colBuf.uvs.push(
        x0b * 0.22, y0b * 0.22,
        x1b * 0.22, y1b * 0.22,
        x1t * 0.22, y1t * 0.22,
        x0t * 0.22, y0t * 0.22
      );
      colBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };

    addQuad(rIn, WELL_FLOOR_Y, rOutBot, WELL_FLOOR_Y, rOutTop, yTop, rIn, yTop);
    addQuad(-rOutBot, WELL_FLOOR_Y, -rIn, WELL_FLOOR_Y, -rIn, yTop, -rOutTop, yTop);

    if (tier.index === 0) {
      const backSegs = 64;
      const base = colBuf.positions.length / 3;
      for (let i = 0; i <= backSegs; i++) {
        const u = i / backSegs;
        const theta = u * Math.PI;
        const cos = Math.cos(theta);
        const sin = Math.sin(theta);

        colBuf.positions.push(outerBottomR * cos, WELL_FLOOR_Y, -outerBottomR * sin);
        colBuf.normals.push(cos, -0.10, -sin);
        colBuf.uvs.push(u * 16.0, 0);
        colBuf.partIds.push(earthPartId);

        colBuf.positions.push(outerTopR * cos, outerTopY, -outerTopR * sin);
        colBuf.normals.push(cos, -0.10, -sin);
        colBuf.uvs.push(u * 16.0, 4.0);
        colBuf.partIds.push(earthPartId);
      }
      for (let i = 0; i < backSegs; i++) {
        const a = base + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        colBuf.indices.push(a, d, b, a, c, d);
      }
    }

    const colMat = ctx.createPencilMaterial({
      baseColor: PALETTE.earthBrown,
      shadowColor: PALETTE.earthShadow,
      surfacePattern: 'earth',
      tierIndex: tier.index,
      hatchScale: 1.15,
      hatchAngle: 0.72,
      hatchStrength: 0.76,
      grainStrength: 0.68,
      pigmentRoughness: 0.78,
      outlineWeight: 0.92,
    });
    const colMesh = new THREE.Mesh(finalizeBuffers(colBuf), colMat);
    colMesh.name = `cutawayEarth_col_${tier.index}`;
    earthGroup.add(colMesh);
  }

  // Bottom solid enclosure cap strictly BEHIND z = 0 (-Math.PI/2 maps semicircle into -Z!)
  const bottomGeom = new THREE.CircleGeometry(outerBottomR, 48, 0, Math.PI);
  bottomGeom.rotateX(-Math.PI / 2);
  const bottomBuf = createRawBuffers();
  appendGeometry(bottomBuf, bottomGeom, earthPartId);
  bottomGeom.dispose();
  const bottomMat = ctx.createPencilMaterial({
    baseColor: PALETTE.earthShadow,
    shadowColor: PALETTE.earthShadow,
    surfacePattern: 'earth',
    tierIndex: 6,
    doubleSided: true,
  });
  const bottomMesh = new THREE.Mesh(finalizeBuffers(bottomBuf), bottomMat);
  bottomMesh.position.y = WELL_FLOOR_Y - 0.02;
  earthGroup.add(bottomMesh);

  // Smaller, organically varied warm-cream oval pebbles (cures bright-white polka-dot look in hero_00!)
  const pebbleBufByTier = new Map<TierIndex, RawBuffers>();
  for (const tier of TIERS) {
    pebbleBufByTier.set(tier.index, createRawBuffers());
  }

  const baseSphere = new THREE.SphereGeometry(1, 12, 9);
  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();

  const getEarthHeightAtAbsX = (absX: number): { maxY: number; tierIdx: TierIndex } => {
    for (let i = TIERS.length - 1; i >= 0; i--) {
      if (absX <= TIERS[i].rOuter) {
        return { maxY: TIERS[i].y - soilLipThickness - 0.24, tierIdx: TIERS[i].index };
      }
    }
    return { maxY: TIERS[0].y - 0.5, tierIdx: 0 };
  };

  const placed: Array<{ x: number; y: number; r: number }> = [];

  // Tasteful hero pebbles flanking the central well (matching ref_32 scale!)
  const heroPebbles: Array<[number, number, number, number]> = [
    [-2.58, 0.30, 0.16, 0.10],
    [-3.18, 0.18, 0.13, 0.08],
    [-3.48, 0.72, 0.11, 0.07],
    [-2.92, 1.05, 0.10, 0.065],
    [-3.92, 1.24, 0.15, 0.09],
    [-4.55, 0.44, 0.17, 0.105],
    [2.46, 0.28, 0.17, 0.105],
    [2.84, 0.96, 0.14, 0.09],
    [3.32, 0.36, 0.12, 0.075],
    [3.72, 1.20, 0.13, 0.085],
    [4.35, 0.58, 0.16, 0.095],
    // Small decorative pebbles along front threshold of well floor (ref_00 & ref_32)
    [-1.12, 0.02, 0.13, 0.08],
    [-0.18, 0.04, 0.15, 0.09],
    [0.95, 0.02, 0.14, 0.085],
    [1.72, 0.05, 0.11, 0.07],
  ];

  const addPebble = (
    x: number,
    y: number,
    rx: number,
    ry: number,
    zOff: number,
    tierIdx: TierIndex
  ) => {
    const rz = Math.min(rx, ry) * 0.62;
    pos.set(x, y, zOff);
    euler.set((rng() - 0.5) * 0.22, (rng() - 0.5) * 0.22, (rng() - 0.5) * 0.42);
    quat.setFromEuler(euler);
    scl.set(rx, ry, rz);
    mat4.compose(pos, quat, scl);
    const targetBuf = pebbleBufByTier.get(tierIdx)!;
    appendGeometry(targetBuf, baseSphere, ctx.allocatePartId(), mat4);
    placed.push({ x, y, r: Math.max(rx, ry) });
  };

  for (const [hx, hy, rx, ry] of heroPebbles) {
    const isWellEdge = Math.abs(hx) < R_WELL;
    const { tierIdx } = isWellEdge
      ? { tierIdx: 6 as TierIndex }
      : getEarthHeightAtAbsX(Math.abs(hx));
    const zOff = isWellEdge ? 0.22 : 0.022;
    addPebble(hx, hy, rx, ry, zOff, tierIdx);
  }

  // Scatter ~34 varied subtle sandy-cream oval pebbles across both cutaway flanks
  for (const side of [-1, 1]) {
    let added = 0;
    let attempts = 0;
    while (added < 17 && attempts < 360) {
      attempts++;
      const absX = THREE.MathUtils.lerp(2.75, 11.2, Math.pow(rng(), 0.85));
      const { maxY, tierIdx } = getEarthHeightAtAbsX(absX);
      if (maxY < 0.35) continue;
      const y = THREE.MathUtils.lerp(0.26, maxY, rng());
      const maxXAtY = THREE.MathUtils.lerp(outerBottomR - 0.40, outerTopR - 0.40, y / outerTopY);
      if (absX > maxXAtY) continue;

      const x = side * absX;
      // Smaller, more oval pebble proportions (ref_00!)
      const rx = THREE.MathUtils.lerp(0.08, 0.19, Math.pow(rng(), 1.15));
      const ry = rx * THREE.MathUtils.lerp(0.48, 0.68, rng());

      let overlaps = false;
      for (const p of placed) {
        if (Math.hypot(p.x - x, p.y - y) < p.r + rx + 0.42) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;

      addPebble(x, y, rx, ry, 0.018 + rng() * 0.016, tierIdx);
      added++;
    }
  }

  baseSphere.dispose();

  for (const tier of TIERS) {
    const pBuf = pebbleBufByTier.get(tier.index)!;
    if (pBuf.positions.length === 0) continue;
    const pebbleMat = ctx.createPencilMaterial({
      baseColor: '#dfd6c2', // Warm sandy cream blending naturally into brown earth (not stark white!)
      shadowColor: '#aa9b83',
      surfacePattern: 'brick',
      tierIndex: tier.index,
      hatchScale: 1.7,
      hatchStrength: 0.48,
      grainStrength: 0.52,
      outlineWeight: 0.64, // Delicate hand-sketched pebble outline!
    });
    const pebbleMesh = new THREE.Mesh(finalizeBuffers(pBuf), pebbleMat);
    pebbleMesh.name = `cutawayPebbles_tier_${tier.index}`;
    earthGroup.add(pebbleMesh);
  }

  return earthGroup;
}

/**
 * Builds the pale warm stone floor slab at y = WELL_FLOOR_Y inside the central well opening
 * (semicircular interior + neat rectangular front threshold lip matching ref_00 & ref_32).
 */
function buildWellFloorSlab(ctx: BuildContext): THREE.Group {
  const group = new THREE.Group();
  group.name = 'wellFloorSlab';

  const shape = new THREE.Shape();
  const rSlab = R_WELL + 0.16;
  const frontZ = 0.22;
  shape.moveTo(-rSlab, -frontZ);
  shape.lineTo(rSlab, -frontZ);
  shape.lineTo(rSlab, 0);
  shape.absarc(0, 0, rSlab, 0, Math.PI, false);
  shape.lineTo(-rSlab, -frontZ);

  const slabThickness = 0.22;
  const extrudeGeom = new THREE.ExtrudeGeometry(shape, {
    depth: slabThickness,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 2,
    curveSegments: 40,
  });
  extrudeGeom.rotateX(-Math.PI / 2);
  extrudeGeom.translate(0, WELL_FLOOR_Y - slabThickness - 0.025, 0);

  const buf = createRawBuffers();
  appendGeometry(buf, extrudeGeom, ctx.allocatePartId());
  extrudeGeom.dispose();

  const slabMat = ctx.createPencilMaterial({
    baseColor: PALETTE.stoneCream,
    shadowColor: PALETTE.stoneShadow,
    surfacePattern: 'brick',
    tierIndex: 6,
    hatchScale: 1.25,
    hatchStrength: 0.45,
    grainStrength: 0.52,
    outlineWeight: 0.95,
  });

  const slabMesh = new THREE.Mesh(finalizeBuffers(buf), slabMat);
  slabMesh.name = 'wellStoneFloor';
  group.add(slabMesh);

  const thresholdGeom = new THREE.BoxGeometry(R_WELL * 2.02, 0.12, 0.16);
  const threshBuf = createRawBuffers();
  const m = new THREE.Matrix4().makeTranslation(0, WELL_FLOOR_Y - 0.04, 0.14);
  appendGeometry(threshBuf, thresholdGeom, ctx.allocatePartId(), m);
  thresholdGeom.dispose();

  const threshMesh = new THREE.Mesh(finalizeBuffers(threshBuf), slabMat);
  threshMesh.name = 'wellFrontThreshold';
  group.add(threshMesh);

  return group;
}

/**
 * Constructs the complete 7-tier semicircular stone-brick amphitheater,
 * ROYGBIV soil beds, front pebbled earth cutaway cross-section, and central well slab.
 */
export function buildAmphitheater(ctx: BuildContext): THREE.Group {
  const group = new THREE.Group();
  group.name = 'amphitheater';
  const rng = mulberry32(421337);
  const rampMap = buildRampClearanceSamples();

  for (const tier of TIERS) {
    group.add(buildTierBrickWall(ctx, tier, rng, rampMap));
    group.add(buildTierSoilBed(ctx, tier, rampMap));
  }

  group.add(buildCutawayEarthAndPebbles(ctx, rng));
  group.add(buildWellFloorSlab(ctx));

  return group;
}
