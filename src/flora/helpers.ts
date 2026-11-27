import * as THREE from 'three';
import { LOOP_DURATION, PART_ID_ATTRIBUTE } from '../constants';
import type { BuildContext, TierIndex } from '../types';

/** Deterministic PRNG (Mulberry32) so every render & frame is 100% deterministic. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Seamless loop-periodic sine wave over LOOP_DURATION (36s).
 * Guaranteed identical value and derivative at t = 0 and t = 36.
 */
export function periodicSin(t: number, cyclesPerLoop: number, phase = 0): number {
  return Math.sin((t / LOOP_DURATION) * Math.PI * 2 * Math.round(cyclesPerLoop) + phase);
}

/** Assigns a uniform `aPartId` vertex attribute to a BufferGeometry. */
export function stampPartId(geometry: THREE.BufferGeometry, partId: number): THREE.BufferGeometry {
  const posAttr = geometry.getAttribute('position');
  const count = posAttr.count;
  const ids = new Float32Array(count);
  ids.fill(partId);
  geometry.setAttribute(PART_ID_ATTRIBUTE, new THREE.BufferAttribute(ids, 1));
  return geometry;
}

/**
 * Merges multiple BufferGeometries into a single non-indexed geometry,
 * preserving each sub-geometry's unique `aPartId` so the outline pass draws
 * crisp hand-inked contours between every petal, leaf, and blade while keeping draw calls lean.
 */
export function mergeGeometriesWithPartIds(
  parts: Array<{ geometry: THREE.BufferGeometry; partId?: number }>,
  allocatePartId: () => number,
): THREE.BufferGeometry {
  const normalized: THREE.BufferGeometry[] = [];
  let totalVerts = 0;

  for (const item of parts) {
    const g = item.geometry.index ? item.geometry.toNonIndexed() : item.geometry.clone();
    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }
    const pos = g.getAttribute('position');
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
    }
    if (!g.getAttribute(PART_ID_ATTRIBUTE)) {
      const pid = item.partId ?? allocatePartId();
      stampPartId(g, pid);
    }
    totalVerts += pos.count;
    normalized.push(g);
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const partIds = new Float32Array(totalVerts);

  let offset = 0;
  for (const g of normalized) {
    const pos = g.getAttribute('position');
    const norm = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const pid = g.getAttribute(PART_ID_ATTRIBUTE);
    const count = pos.count;

    for (let i = 0; i < count; i++) {
      const idx = offset + i;
      positions[idx * 3] = pos.getX(i);
      positions[idx * 3 + 1] = pos.getY(i);
      positions[idx * 3 + 2] = pos.getZ(i);

      normals[idx * 3] = norm.getX(i);
      normals[idx * 3 + 1] = norm.getY(i);
      normals[idx * 3 + 2] = norm.getZ(i);

      uvs[idx * 2] = uv.getX(i);
      uvs[idx * 2 + 1] = uv.getY(i);

      partIds[idx] = pid.getX(i);
    }
    offset += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute(PART_ID_ATTRIBUTE, new THREE.BufferAttribute(partIds, 1));
  merged.computeBoundingSphere();
  return merged;
}

/** Helper to create a tagged Mesh with a unique partId (if geometry doesn't already have one). */
export function makeTaggedMesh(
  ctx: BuildContext,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  explicitPartId?: number,
): THREE.Mesh {
  if (!geometry.getAttribute(PART_ID_ATTRIBUTE)) {
    const pid = explicitPartId ?? ctx.allocatePartId();
    stampPartId(geometry, pid);
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Custom tapered curved organic stem along a 3D CatmullRomCurve3.
 * Replaces raw CylinderGeometry with genuine hand-drawn tapering and bend.
 */
export function createTaperedCurveGeometry(
  curve: THREE.Curve<THREE.Vector3>,
  rStart: number,
  rEnd: number,
  tubularSegs = 16,
  radialSegs = 8,
  capEnds = true,
  radiusProfile?: (t: number) => number,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    const pt = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const r = radiusProfile ? radiusProfile(t) : THREE.MathUtils.lerp(rStart, rEnd, t);

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const angle = u * Math.PI * 2;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const vx = pt.x + r * (cosA * N.x + sinA * B.x);
      const vy = pt.y + r * (cosA * N.y + sinA * B.y);
      const vz = pt.z + r * (cosA * N.z + sinA * B.z);
      positions.push(vx, vy, vz);
      uvs.push(u, t);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  if (capEnds) {
    // Start cap
    const startCenterIdx = positions.length / 3;
    const p0 = curve.getPointAt(0);
    positions.push(p0.x, p0.y, p0.z);
    uvs.push(0.5, 0);
    for (let j = 0; j < radialSegs; j++) {
      indices.push(startCenterIdx, j + 1, j);
    }
    // End cap
    const endCenterIdx = positions.length / 3;
    const p1 = curve.getPointAt(1);
    positions.push(p1.x, p1.y, p1.z);
    uvs.push(0.5, 1);
    const lastRing = tubularSegs * stride;
    for (let j = 0; j < radialSegs; j++) {
      indices.push(endCenterIdx, lastRing + j, lastRing + j + 1);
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
 * Sculpted 3D cupped organic petal extending along +Y (length) with width along X and cup/arch along Z.
 * Base sits at (0, 0, 0) for easy radial fanning around flower centers.
 */
export function createSculptedPetalGeometry(options: {
  length: number;
  width: number;
  cupDepth?: number;
  archZ?: number;
  tipPointiness?: number; // 0.5 = rounded, 1.4 = pointed
  segsL?: number;
  segsW?: number;
  thickness?: number;
}): THREE.BufferGeometry {
  const {
    length,
    width,
    cupDepth = width * 0.24,
    archZ = length * 0.14,
    tipPointiness = 0.85,
    segsL = 8,
    segsW = 4,
  } = options;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segsL; iy++) {
    const v = iy / segsL; // 0 at base -> 1 at tip
    // Organic botanical width envelope: narrow base, plump waist, rounded or pointed tip
    const baseExpand = Math.pow(Math.sin(Math.min(1, v * 1.12) * Math.PI * 0.5), 0.65);
    const tipTaper = Math.pow(Math.max(0, 1 - Math.pow(v, 1.35 / Math.max(0.35, tipPointiness))), 0.65);
    const halfW = width * 0.5 * baseExpand * tipTaper;

    const y = v * length;
    const archOffset = Math.sin(v * Math.PI) * archZ - v * v * archZ * 0.55;

    for (let ix = 0; ix <= segsW; ix++) {
      const u = ix / segsW; // 0..1 across width
      const s = u * 2 - 1; // -1..1
      const x = s * halfW;
      // Cupping across width: edges curve forward/inward (+Z)
      const cup = (1 - s * s) * -cupDepth * Math.sin(v * Math.PI);
      const z = archOffset + cup;
      positions.push(x, y, z);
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
 * Sculpted V-folded botanical lance leaf (great for tulips, grass blades, irises, bellflowers, ferns).
 * Base at (0, 0, 0), extends upward (+Y) and arches forward (+Z).
 */
export function createLanceLeafGeometry(options: {
  length: number;
  width: number;
  arch?: number;
  foldDepth?: number;
  segsL?: number;
  segsW?: number;
}): THREE.BufferGeometry {
  const {
    length,
    width,
    arch = length * 0.28,
    foldDepth = width * 0.22,
    segsL = 8,
    segsW = 4,
  } = options;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segsL; iy++) {
    const v = iy / segsL;
    // Slight widening above base, then crisp taper to sharp point
    const env = Math.sin(Math.pow(v, 0.72) * Math.PI) * (1 - 0.12 * v);
    const halfW = width * 0.5 * Math.max(0.015, env);
    const y = length * (v - 0.14 * arch / Math.max(0.1, length) * v * v * v);
    const zBase = arch * v * v;

    for (let ix = 0; ix <= segsW; ix++) {
      const u = ix / segsW;
      const s = u * 2 - 1;
      const x = s * halfW;
      // V-shaped midrib crease
      const vFold = Math.abs(s) * foldDepth * Math.sin(v * Math.PI);
      positions.push(x, y, zBase + vFold);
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
 * Broad heart-ovate sculpted leaf (for giant sunflowers & cabbages).
 * Base at (0, 0, 0), extends outward along +Z and slightly upward (+Y), drooping gently at tip.
 */
export function createBroadLeafGeometry(
  length: number,
  width: number,
  droop = 0.22,
  segsL = 8,
  segsW = 6,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segsL; iy++) {
    const v = iy / segsL;
    // Heart-like broad fullness near v=0.25..0.45, tapering to pointed tip
    const env = Math.sin(Math.pow(v, 0.58) * Math.PI) * (1 + 0.18 * Math.sin(v * Math.PI * 2) * (1 - v));
    const halfW = width * 0.5 * Math.max(0.01, env);
    const z = v * length;
    const yArch = Math.sin(v * Math.PI * 0.85) * length * 0.14 - v * v * droop * length;

    for (let ix = 0; ix <= segsW; ix++) {
      const u = ix / segsW;
      const s = u * 2 - 1;
      const x = s * halfW;
      const ribLift = Math.abs(s) * width * 0.12 * Math.sin(v * Math.PI);
      const edgeWave = Math.sin(v * Math.PI * 4) * width * 0.025 * Math.abs(s);
      positions.push(x, yArch + ribLift + edgeWave, z);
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
 * Sculpted ribbed mini-pumpkin geometry (zero primitive spheres!).
 * Sits on y = 0, total height = height, outer radius = radius.
 */
export function createRibbedPumpkinGeometry(
  radius: number,
  height: number,
  lobes = 8,
  radialSegs = 40,
  heightSegs = 18,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= heightSegs; iy++) {
    const v = iy / heightSegs; // 0 bottom -> 1 top
    const phi = v * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);

    // Slightly squat organic pumpkin profile with top & bottom stem dimples
    const dimpleTop = Math.pow(Math.max(0, v - 0.78) / 0.22, 2) * height * 0.14;
    const dimpleBot = Math.pow(Math.max(0, 0.16 - v) / 0.16, 2) * height * 0.06;
    const y = (1 - cosP) * 0.5 * height - dimpleTop + dimpleBot;

    for (let ix = 0; ix <= radialSegs; ix++) {
      const u = ix / radialSegs;
      const theta = u * Math.PI * 2;
      // Distinct plump lobes with soft creases
      const lobeFactor = 1.0 + 0.095 * Math.cos(theta * lobes) - 0.025 * Math.cos(theta * lobes * 2);
      const r = radius * Math.pow(Math.max(0.0001, sinP), 0.82) * lobeFactor;
      positions.push(Math.cos(theta) * r, y, Math.sin(theta) * r);
      uvs.push(u, v);
    }
  }

  const stride = radialSegs + 1;
  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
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
 * Sculpted rounded organic river pebble (flattened ellipsoid with subtle hand-drawn irregularity).
 */
export function createPebbleGeometry(
  rx: number,
  ry: number,
  rz: number,
  seed: number,
): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const segU = 14;
  const segV = 9;
  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  const skewX = (rand() - 0.5) * 0.14;
  const skewZ = (rand() - 0.5) * 0.14;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const phi = v * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = u * Math.PI * 2;
      const wobble = 1 + 0.08 * Math.sin(theta * 2 + p1) * sinP + 0.05 * Math.cos(theta * 3 + p2) * sinP;
      const x = Math.cos(theta) * sinP * rx * wobble + cosP * skewX * rx;
      // Slightly flatter underside so pebbles sit cleanly on tier surface
      const yRaw = -cosP * ry;
      const y = (yRaw < 0 ? yRaw * 0.45 : yRaw) + ry * 0.45;
      const z = Math.sin(theta) * sinP * rz * wobble + cosP * skewZ * rz;
      positions.push(x, y, z);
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

/**
 * Sculpted plump organic vertical flower spike (for purple lupines, lavender, blue hyacinths).
 * Tapered bulbous contour with softly undulating blossom-whorl tiers.
 */
export function createFlowerSpikeGeometry(
  height: number,
  maxRadius: number,
  whorls = 5,
  radialSegs = 12,
  heightSegs = 16,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= heightSegs; iy++) {
    const v = iy / heightSegs;
    // Teardrop/lupine profile: plump lower-middle, gentle rounded-pointed top
    const env = Math.sin(Math.pow(v, 0.72) * Math.PI);
    const whorlBump = 1 + 0.1 * Math.sin(v * Math.PI * 2 * whorls);
    const y = v * height;

    for (let ix = 0; ix <= radialSegs; ix++) {
      const u = ix / radialSegs;
      const theta = u * Math.PI * 2;
      const fluting = 1 + 0.08 * Math.cos(theta * 5 + v * 4);
      const r = Math.max(0.001, maxRadius * env * whorlBump * fluting);
      positions.push(Math.cos(theta) * r, y, Math.sin(theta) * r);
      uvs.push(u, v);
    }
  }

  const stride = radialSegs + 1;
  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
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
 * Builds a single merged grass tuft mesh where EVERY blade keeps its own unique `aPartId`
 * for crisp hand-drawn outline separation between blades.
 */
export function buildGrassTuftMesh(
  ctx: BuildContext,
  material: THREE.Material,
  options: {
    blades?: number;
    height?: number;
    width?: number;
    spread?: number;
    seed?: number;
  } = {},
): THREE.Mesh {
  const {
    blades = 7,
    height = 0.36,
    width = 0.075,
    spread = 0.12,
    seed = 101,
  } = options;
  const rand = mulberry32(seed);
  const parts: Array<{ geometry: THREE.BufferGeometry }> = [];

  for (let i = 0; i < blades; i++) {
    const angle = (i / blades) * Math.PI * 2 + (rand() - 0.5) * 0.45;
    const h = height * (0.68 + rand() * 0.55);
    const w = width * (0.8 + rand() * 0.4);
    const arch = h * (0.28 + rand() * 0.35);
    const blade = createLanceLeafGeometry({
      length: h,
      width: w,
      arch,
      foldDepth: w * 0.25,
      segsL: 5,
      segsW: 2,
    });
    const tilt = 0.14 + rand() * 0.34;
    blade.rotateX(tilt);
    blade.rotateY(angle);
    blade.translate(Math.cos(angle) * spread * rand(), 0, Math.sin(angle) * spread * rand());
    parts.push({ geometry: blade });
  }

  const merged = mergeGeometriesWithPartIds(parts, ctx.allocatePartId);
  const mesh = new THREE.Mesh(merged, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Shared helper for creating foliage materials scoped to a specific tier. */
export function createFoliageMaterial(
  ctx: BuildContext,
  tierIndex: TierIndex,
  baseColor: THREE.ColorRepresentation,
  shadowColor: THREE.ColorRepresentation,
  extra?: Partial<Parameters<BuildContext['createPencilMaterial']>[0]>,
): THREE.ShaderMaterial {
  return ctx.createPencilMaterial({
    baseColor,
    shadowColor,
    tierIndex,
    surfacePattern: 'foliage',
    hatchScale: 1.5,
    hatchStrength: 0.72,
    pigmentRoughness: 0.78,
    grainStrength: 0.78,
    doubleSided: true,
    ...extra,
  });
}

/** Orients a local +Z axis to face generally radially inward toward the amphitheater center/camera. */
export function yawTowardCenter(theta: number): number {
  // Polar position is (r*cos(theta), y, -r*sin(theta)).
  // Vector from position toward origin is (-cos(theta), 0, sin(theta)).
  return Math.atan2(-Math.cos(theta), Math.sin(theta));
}
