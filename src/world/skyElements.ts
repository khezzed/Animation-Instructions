import * as THREE from 'three';
import type { AnimationState, BuildContext } from '../types';
import { ANCHORS, PALETTE, PART_ID_ATTRIBUTE } from '../constants';

interface CloudEllipsoid {
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  ry: number;
  rz: number;
}

/** C2 smooth polynomial minimum for lush, zero-crease metaball puff blending. */
function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0.0) / k;
  return Math.min(a, b) - h * h * h * k * (1.0 / 6.0);
}

/**
 * Smooth C2 organic metaball SDF of 9 plush cloud puffs:
 * - Sculpted crown puffs & side cheeks matching ref_00, ref_01, ref_02, ref_33!
 * - Smooth downward scalloped belly lobes creating the exact gentle cusp valley right above
 *   ORB_DROPLET_ORIGIN (x=+0.15, y=-1.60) so the ice-blue droplet swells seamlessly at t=00:02!
 */
const CLOUD_PUFFS: readonly CloudEllipsoid[] = [
  { cx: -3.28, cy: -0.18, cz: 0.0, rx: 1.46, ry: 1.24, rz: 1.15 },
  { cx: -2.02, cy: 0.72, cz: 0.08, rx: 1.62, ry: 1.46, rz: 1.28 },
  { cx: -0.18, cy: 1.18, cz: 0.12, rx: 1.82, ry: 1.62, rz: 1.38 },
  { cx: 1.72, cy: 0.78, cz: 0.08, rx: 1.60, ry: 1.44, rz: 1.26 },
  { cx: 3.22, cy: -0.20, cz: 0.0, rx: 1.44, ry: 1.22, rz: 1.14 },
  { cx: -1.62, cy: -0.42, cz: 0.22, rx: 1.54, ry: 1.32, rz: 1.25 },
  { cx: 1.38, cy: -0.46, cz: 0.24, rx: 1.66, ry: 1.34, rz: 1.28 },
  { cx: -0.68, cy: 0.12, cz: 0.25, rx: 1.55, ry: 1.26, rz: 1.32 },
  { cx: 0.72, cy: 0.10, cz: 0.25, rx: 1.55, ry: 1.26, rz: 1.32 },
];

function evalCloudSdf(x: number, y: number, z: number): number {
  let d = 1e6;
  for (let i = 0; i < CLOUD_PUFFS.length; i++) {
    const p = CLOUD_PUFFS[i];
    const ex = (x - p.cx) / p.rx;
    const ey = (y - p.cy) / p.ry;
    const ez = (z - p.cz) / p.rz;
    const k0 = Math.hypot(ex, ey, ez);
    const ellipD =
      k0 > 1e-5
        ? ((k0 - 1.0) * k0) /
          Math.hypot(ex / p.rx, ey / p.ry, ez / p.rz)
        : -Math.min(p.rx, p.ry, p.rz);
    const blendK = i >= 5 && i <= 6 ? 0.34 : 0.48;
    d = i === 0 ? ellipD : smin(d, ellipD, blendK);
  }
  const billow =
    0.045 * Math.sin(x * 1.45 + 0.5) * Math.cos(y * 1.75 - 0.3) +
    0.028 * Math.sin(x * 2.7 - y * 2.1 + z * 1.9);
  return d + billow;
}

function buildGeodesicUnitSphere(subdivisions: number): {
  vertices: THREE.Vector3[];
  indices: number[];
} {
  const phi = (1 + Math.sqrt(5)) * 0.5;
  const rawVerts: Array<[number, number, number]> = [
    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
  ];
  const vertices = rawVerts.map(([x, y, z]) => new THREE.Vector3(x, y, z).normalize());

  let faces: Array<[number, number, number]> = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];

  for (let s = 0; s < subdivisions; s++) {
    const midCache = new Map<string, number>();
    const getMid = (a: number, b: number): number => {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      const existing = midCache.get(key);
      if (existing !== undefined) return existing;
      const mid = new THREE.Vector3()
        .addVectors(vertices[a], vertices[b])
        .normalize();
      const idx = vertices.length;
      vertices.push(mid);
      midCache.set(key, idx);
      return idx;
    };

    const nextFaces: Array<[number, number, number]> = [];
    for (const [a, b, c] of faces) {
      const ab = getMid(a, b);
      const bc = getMid(b, c);
      const ca = getMid(c, a);
      nextFaces.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = nextFaces;
  }

  const indices: number[] = [];
  for (const [a, b, c] of faces) {
    indices.push(a, b, c);
  }
  return { vertices, indices };
}

/**
 * Builds a silky-smooth, zero-faceting Level-4 geodesic metaball cloud mesh (2,562 verts / 5,120 tris)
 * with exact central-difference SDF gradient normals, planar front-facing UVs [0..1]^2 for the
 * 7 arched ROYGBIV crayon dots, and ONE unified `aPartId` for a crisp continuous perimeter outline!
 */
function buildSmoothMetaballCloudGeometry(partId: number): THREE.BufferGeometry {
  const { vertices: dirs, indices } = buildGeodesicUnitSphere(4);

  const origin = new THREE.Vector3(0.0, 0.08, 0.08);
  const count = dirs.length;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const partIds = new Float32Array(count);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const eps = 0.006;

  for (let i = 0; i < count; i++) {
    const dir = dirs[i];
    let lo = 0.15;
    let hi = 6.2;
    for (let step = 0; step < 18; step++) {
      const mid = 0.5 * (lo + hi);
      const val = evalCloudSdf(
        origin.x + dir.x * mid,
        origin.y + dir.y * mid,
        origin.z + dir.z * mid
      );
      if (val < 0) lo = mid;
      else hi = mid;
    }
    const rHit = 0.5 * (lo + hi);
    const px = origin.x + dir.x * rHit;
    const py = origin.y + dir.y * rHit;
    const pz = origin.z + dir.z * rHit;

    positions[i * 3] = px;
    positions[i * 3 + 1] = py;
    positions[i * 3 + 2] = pz;

    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;

    const gx = evalCloudSdf(px + eps, py, pz) - evalCloudSdf(px - eps, py, pz);
    const gy = evalCloudSdf(px, py + eps, pz) - evalCloudSdf(px, py - eps, pz);
    const gz = evalCloudSdf(px, py, pz + eps) - evalCloudSdf(px, py, pz - eps);
    const gLen = Math.hypot(gx, gy, gz) || 1.0;

    normals[i * 3] = gx / gLen;
    normals[i * 3 + 1] = gy / gLen;
    normals[i * 3 + 2] = gz / gLen;
    partIds[i] = partId;
  }

  const spanX = Math.max(1e-4, maxX - minX);
  const spanY = Math.max(1e-4, maxY - minY);
  for (let i = 0; i < count; i++) {
    uvs[i * 2] = (positions[i * 3] - minX) / spanX;
    uvs[i * 2 + 1] = (positions[i * 3 + 1] - minY) / spanY;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setAttribute(PART_ID_ATTRIBUTE, new THREE.BufferAttribute(partIds, 1));
  geom.setIndex(indices);
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Builds delicate tapered hand-drawn layered contour ink wisps nestled along the soft front-belly
 * puff contours of the cloud (tagged with both skipOutline & skipOutlinePass!).
 */
function buildCloudContourWisps(ctx: BuildContext): THREE.Group {
  const wispGroup = new THREE.Group();
  wispGroup.name = 'cloudContourWisps';
  wispGroup.userData.skipOutline = true;
  wispGroup.userData.skipOutlinePass = true;

  const wispMat = ctx.createPencilMaterial({
    baseColor: PALETTE.cloudShadow,
    shadowColor: PALETTE.inkDark,
    surfacePattern: 'none',
    alwaysColored: true,
    hatchScale: 2.2,
    hatchStrength: 0.45,
    grainStrength: 0.5,
    outlineWeight: 0,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  wispMat.userData.skipOutline = true;
  wispMat.userData.skipOutlinePass = true;

  const wispCurves: Array<Array<[number, number]>> = [
    [[-2.65, -0.35], [-2.10, -0.62], [-1.35, -0.58], [-0.82, -0.25]],
    [[0.48, -0.28], [1.18, -0.60], [1.98, -0.55], [2.52, -0.22]],
    [[-1.35, 0.78], [-0.55, 0.56], [0.42, 0.62], [1.18, 0.85]],
  ];

  for (const pts2d of wispCurves) {
    const pts3d: THREE.Vector3[] = pts2d.map(([x, y]) => {
      let zLo = 0.0;
      let zHi = 2.6;
      for (let k = 0; k < 14; k++) {
        const zMid = 0.5 * (zLo + zHi);
        if (evalCloudSdf(x, y, zMid) < 0) zLo = zMid;
        else zHi = zMid;
      }
      return new THREE.Vector3(x, y, zHi + 0.032);
    });

    const curve = new THREE.CatmullRomCurve3(pts3d);
    const segs = 22;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const p = curve.getPoint(u);
      const t = curve.getTangent(u).normalize();
      const side = new THREE.Vector3(-t.y, t.x, 0).normalize();
      const halfW = Math.sin(u * Math.PI) * 0.036;

      const pL = p.clone().addScaledVector(side, -halfW);
      const pR = p.clone().addScaledVector(side, halfW);
      positions.push(pL.x, pL.y, pL.z, pR.x, pR.y, pR.z);
      normals.push(0, 0, 1, 0, 0, 1);
      uvs.push(u, 0, u, 1);
    }
    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    const mesh = new THREE.Mesh(g, wispMat);
    mesh.userData.skipOutline = true;
    mesh.userData.skipOutlinePass = true;
    wispGroup.add(mesh);
  }

  return wispGroup;
}

/**
 * Builds the giant 7-band crayon rainbow arch behind the amphitheater:
 * Widened & thickened ~32–38% vs baseline so its outer red legs hug the outer Tier 1 red rim
 * AND the inner violet arch leaves generous clear cream sky framing the sun & rays (ref_00 & ref_35)!
 */
function buildRainbowArchGeometry(
  rInner: number,
  rOuter: number,
  angSegs = 104,
  radSegs = 16
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const thetaLeft = Math.PI + 0.24;
  const thetaRight = -0.24;

  for (let ia = 0; ia <= angSegs; ia++) {
    const u = ia / angSegs;
    const theta = THREE.MathUtils.lerp(thetaLeft, thetaRight, u);
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);

    for (let ir = 0; ir <= radSegs; ir++) {
      const v = ir / radSegs;
      const r = THREE.MathUtils.lerp(rInner, rOuter, v);

      positions.push(r * cos, r * sin, 0);
      normals.push(0, 0, 1);
      uvs.push(u, v);
    }
  }

  const stride = radSegs + 1;
  for (let ia = 0; ia < angSegs; ia++) {
    for (let ir = 0; ir < radSegs; ir++) {
      const a = ia * stride + ir;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeBoundingSphere();
  return geom;
}

interface RainDropSpec {
  mesh: THREE.Mesh;
  baseX: number;
  baseZ: number;
  phaseOffset: number;
  speed: number;
  curtainTopY: number;
  curtainSpanY: number;
}

function buildRainCurtain(ctx: BuildContext): {
  rainGroup: THREE.Group;
  drops: RainDropSpec[];
} {
  const rainGroup = new THREE.Group();
  rainGroup.name = 'rainStreaks';
  rainGroup.userData.skipOutline = true;
  rainGroup.userData.skipOutlinePass = true;

  const rainMat = ctx.shaderSystem.createRainMaterial();
  rainMat.userData.skipOutline = true;
  rainMat.userData.skipOutlinePass = true;
  const drops: RainDropSpec[] = [];

  const numDrops = 38;
  const slantTan = Math.tan(THREE.MathUtils.degToRad(10.5)); // ~10.5° right-to-left diagonal rain (ref_02..04!)
  for (let i = 0; i < numDrops; i++) {
    const h1 = (i * 0.61803398875) % 1.0;
    const h2 = (i * 0.38196601125 + 0.17) % 1.0;
    const h3 = (i * 0.7548776662 + 0.41) % 1.0;

    const len = THREE.MathUtils.lerp(0.68, 1.38, h3);
    const width = THREE.MathUtils.lerp(0.022, 0.034, h2);
    const kink = (h1 - 0.5) * 0.048;
    const slantDx = len * 0.5 * slantTan;

    const positions = new Float32Array([
      -width * 0.5 + slantDx, len * 0.5, 0,
      width * 0.5 + slantDx, len * 0.5, 0,
      -width * 0.5 + kink, 0, 0,
      width * 0.5 + kink, 0, 0,
      -width * 0.5 - slantDx, -len * 0.5, 0,
      width * 0.5 - slantDx, -len * 0.5, 0,
    ]);
    const normals = new Float32Array([
      0, 0, 1, 0, 0, 1,
      0, 0, 1, 0, 0, 1,
      0, 0, 1, 0, 0, 1,
    ]);
    const uvs = new Float32Array([
      0, 1, 1, 1,
      0, 0.5, 1, 0.5,
      0, 0, 1, 0,
    ]);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geom.setIndex([0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5]);

    const mesh = new THREE.Mesh(geom, rainMat);
    // Explicitly skip G-buffer outline pass so rain renders as clean graphite dashes (ZERO black speckles in hero_04!)
    mesh.userData.skipOutline = true;
    mesh.userData.skipOutlinePass = true;

    const baseX = THREE.MathUtils.lerp(-3.1, 4.3, h1);
    const baseZ = THREE.MathUtils.lerp(-0.9, 1.1, h2);
    const curtainTopY = -1.60;
    const curtainSpanY = 8.4;

    mesh.position.set(baseX, curtainTopY - h3 * curtainSpanY, baseZ);
    rainGroup.add(mesh);

    drops.push({
      mesh,
      baseX,
      baseZ,
      phaseOffset: h3,
      speed: THREE.MathUtils.lerp(4.4, 6.2, h2),
      curtainTopY,
      curtainSpanY,
    });
  }

  return { rainGroup, drops };
}

export interface SkyElementsHandle {
  group: THREE.Group;
  update(state: AnimationState): void;
}

/**
 * Constructs all Sky Props strictly via StyleKit materials:
 * - Warm cream watercolor paper sky backdrop plane.
 * - Wide, bold 7-band crayon rainbow arch hugging outer Tier 1 rim & cleanly framing sun (ref_00/35).
 * - Yellow crayon sun with 11 triangular rays (state.sunScale).
 * - Ultra-smooth zero-faceting geodesic metaball raincloud with analytical SDF gradient normals,
 *   delicate layered contour ink wisps, underside swelling droplet bulge (state.dropletBirthProgress),
 *   and 7 arched ROYGBIV crayon dots (state.cloudDotsProgress).
 * - Sketchy animated falling pencil rain streaks beneath cloud with outline-pass skipped (hero_04!).
 */
export function buildSkyElements(ctx: BuildContext): SkyElementsHandle {
  const group = new THREE.Group();
  group.name = 'skyElements';

  // 1. Warm Cream Watercolor Paper Sky Backdrop
  const skyGeom = new THREE.PlaneGeometry(180, 120);
  const skyMat = ctx.shaderSystem.createPaperSkyMaterial();
  const skyMesh = new THREE.Mesh(skyGeom, skyMat);
  skyMesh.name = 'paperSkyBackdrop';
  skyMesh.userData.skipOutline = true;
  skyMesh.userData.skipOutlinePass = true;
  skyMesh.position.set(0, 14, -44);
  skyMesh.renderOrder = -100;
  group.add(skyMesh);

  // 2. Wide, Bold 7-Band Crayon Rainbow Arch synced directly to updated ANCHORS
  //    (hugs outer Tier 1 red rim cleanly and clears sun + rays inside inner violet arch in ref_00/35!)
  const rainbowInnerR = ANCHORS.rainbowInnerRadius + 0.35;
  const rainbowOuterR = ANCHORS.rainbowOuterRadius + 0.85;
  const rainbowGeom = buildRainbowArchGeometry(rainbowInnerR, rainbowOuterR);
  const rainbowMat = ctx.shaderSystem.createRainbowMaterial();
  const rainbowMesh = new THREE.Mesh(rainbowGeom, rainbowMat);
  rainbowMesh.name = 'crayonRainbowArch';
  rainbowMesh.userData.skipOutline = true;
  rainbowMesh.userData.skipOutlinePass = true;
  rainbowMesh.position.copy(ANCHORS.rainbowCenter);
  rainbowMesh.renderOrder = -50;
  group.add(rainbowMesh);

  // 3. Yellow Crayon Sun with 11 Triangular Rays (cleanly inside clear cream arch in ref_00/35!)
  const sunGeom = new THREE.PlaneGeometry(6.2, 6.2);
  const sunMat = ctx.shaderSystem.createSunMaterial();
  const sunMesh = new THREE.Mesh(sunGeom, sunMat);
  sunMesh.name = 'crayonSun';
  sunMesh.userData.skipOutline = true;
  sunMesh.userData.skipOutlinePass = true;
  sunMesh.position.copy(ANCHORS.sunPos);
  sunMesh.renderOrder = -40;
  group.add(sunMesh);

  // 4. Smooth Non-Faceted Geodesic Metaball Raincloud + Layered Contour Wisps + Droplet + Rain
  const cloudGroup = new THREE.Group();
  cloudGroup.name = 'raincloudGroup';
  cloudGroup.position.copy(ANCHORS.cloudRestRight);

  const cloudPartId = ctx.allocatePartId();
  const cloudGeom = buildSmoothMetaballCloudGeometry(cloudPartId);
  const cloudMat = ctx.shaderSystem.createCloudMaterial();
  const cloudMesh = new THREE.Mesh(cloudGeom, cloudMat);
  cloudMesh.name = 'smoothMetaballRaincloud';
  cloudGroup.add(cloudMesh);

  const contourWisps = buildCloudContourWisps(ctx);
  cloudGroup.add(contourWisps);

  // High-subdivision swelling ice-blue droplet bulge nestled cleanly into underside cusp (ref_02!)
  const dropletGeom = new THREE.SphereGeometry(0.30, 28, 20);
  const dropletPos = dropletGeom.getAttribute('position');
  const dropletIds = new Float32Array(dropletPos.count).fill(ctx.allocatePartId());
  dropletGeom.setAttribute(PART_ID_ATTRIBUTE, new THREE.BufferAttribute(dropletIds, 1));
  const dropletMat = ctx.createPencilMaterial({
    baseColor: PALETTE.orbGlassTint,
    shadowColor: PALETTE.waterDeep,
    surfacePattern: 'none',
    alwaysColored: true,
    hatchScale: 1.8,
    hatchStrength: 0.24,
    grainStrength: 0.34,
    outlineWeight: 1.0,
  });
  const dropletBulge = new THREE.Mesh(dropletGeom, dropletMat);
  dropletBulge.name = 'cloudDropletBulge';
  dropletBulge.position.set(0.15, -1.62, 0.45);
  dropletBulge.visible = false;
  cloudGroup.add(dropletBulge);

  const { rainGroup, drops } = buildRainCurtain(ctx);
  cloudGroup.add(rainGroup);

  group.add(cloudGroup);

  function update(state: AnimationState): void {
    const rbSpan = state.rainbowEnd - state.rainbowStart;
    rainbowMesh.visible = rbSpan > 0.002;

    const sScale = state.sunScale;
    sunMesh.visible = sScale > 0.005;
    sunMesh.scale.setScalar(Math.max(0.001, sScale));
    sunMesh.rotation.z = Math.sin(state.t * 0.45) * 0.04;

    const cScale = state.cloudScale;
    cloudGroup.visible = cScale > 0.005;
    cloudGroup.position.copy(state.cloudPos);
    cloudGroup.position.y += Math.sin(state.t * 1.1) * 0.06;
    cloudGroup.scale.setScalar(Math.max(0.001, cScale));

    contourWisps.visible = state.cloudDotsProgress < 0.25;

    const dropProg = state.dropletBirthProgress;
    if (dropProg > 0.01) {
      dropletBulge.visible = true;
      dropletBulge.position.set(0.15, -1.52 - dropProg * 0.22, 0.45);
      dropletBulge.scale.set(
        0.45 + 0.58 * dropProg,
        0.42 + 0.72 * dropProg,
        0.45 + 0.58 * dropProg
      );
    } else {
      dropletBulge.visible = false;
    }

    const rain = state.rainIntensity;
    if (rain > 0.01 && cScale > 0.05) {
      rainGroup.visible = true;
      const steppedT = Math.floor(state.t * 8.0) / 8.0;
      const rainSlantTan = Math.tan(THREE.MathUtils.degToRad(10.5));
      for (const d of drops) {
        const frac = (d.phaseOffset + (steppedT * d.speed) / d.curtainSpanY) % 1.0;
        const y = d.curtainTopY - frac * d.curtainSpanY;
        const xDrift = -frac * d.curtainSpanY * rainSlantTan;
        d.mesh.position.set(d.baseX + xDrift, y, d.baseZ);
        const edgeFade = Math.min(1.0, Math.min(frac * 6.0, (1.0 - frac) * 5.0));
        d.mesh.scale.set(1, Math.max(0.1, edgeFade * rain), 1);
      }
    } else {
      rainGroup.visible = false;
    }
  }

  return { group, update };
}
