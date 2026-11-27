import * as THREE from 'three';
import { ANCHORS, PALETTE } from '../constants';
import type { AnimationState, BuildContext, SceneModuleHandle } from '../types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Helper: sculpted plump beveled oval stone pad (ref_17, ref_18, ref_21).
 */
function createStonePadGeometry(rx: number, rz: number, height: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(1, 1.04, height, 32, 3);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > 0.7 && y > 0) {
      y -= (r - 0.7) * height * 0.34;
      x *= 0.96;
      z *= 0.96;
    }
    pos.setXYZ(i, x * rx, y + height * 0.5, z * rz);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper: smooth thick curved frog eyelid dome wrapping an eyeball.
 */
function createEyelidShell(
  radius: number,
  thickness: number,
  isUpper: boolean,
): THREE.BufferGeometry {
  const thetaStart = isUpper ? 0 : Math.PI * 0.5;
  const thetaLength = Math.PI * 0.52;
  const geo = new THREE.SphereGeometry(
    radius + thickness,
    20,
    12,
    0,
    Math.PI * 2,
    thetaStart,
    thetaLength,
  );
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    // Softly thicken rim of eyelid so outline pass renders expressive hand-inked brow/lid edge
    if (Math.abs(y) < 0.03) {
      pos.setZ(i, pos.getZ(i) * 1.05);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

interface DeformableSkinBundle {
  geometry: THREE.BufferGeometry;
  base: Float32Array;
  mouthOpenDelta: Float32Array;
  cheekPuffDelta: Float32Array;
  strainSquashDelta: Float32Array;
  spitRecoilDelta: Float32Array;
  normalsDirtyCount: number;
}

/**
 * Evaluates the continuous pear-shaped frog torso + head + snout + cheek + throat coordinates
 * and all 4 organic morph-target displacement vectors for a unit-sphere direction (ux, uy, uz).
 *
 * By driving BOTH the continuous green frog body AND the co-deforming pale belly/throat patch
 * with the EXACT SAME mathematical deformation field (and sharing a unified skin partId), we
 * completely eliminate the reference's rigid black slicing mouth bar and detached floating vocal-sac sphere!
 */
function evaluateFrogSkinVertex(
  ux: number,
  uy: number,
  uz: number,
  surfaceOffset: number,
): {
  base: [number, number, number];
  mouth: [number, number, number];
  puff: [number, number, number];
  strain: [number, number, number];
  spit: [number, number, number];
} {
  // 1. BASE SHAPE: continuous plump pear torso flowing seamlessly into wide domed frog head & snout
  const hFrac = clamp((uy + 1) * 0.5, 0, 1); // 0 = bottom, 1 = top crown

  // Plump bottom tapering gently toward head crown, with fuller frog cheeks around mid-upper front
  const rx = THREE.MathUtils.lerp(0.70, 0.56, Math.pow(hFrac, 1.35));
  const rz = THREE.MathUtils.lerp(0.64, 0.58, Math.pow(hFrac, 1.15));
  const ry = 0.57;

  let bx = ux * rx;
  let by = uy * ry + 0.55; // base rests near y=0, crown reaches y~1.12
  let bz = uz * rz;

  // Broad adorable forward-projecting duck-frog snout dome on upper-front face (uy ~ 0.15..0.55, uz > 0.25)
  const snoutWeight =
    smoothstep(0.15, 0.85, uz) *
    Math.exp(-Math.pow((uy - 0.28) / 0.36, 2)) *
    Math.exp(-Math.pow(ux / 0.82, 2));
  bz += snoutWeight * 0.20;
  by += snoutWeight * 0.04;

  // Softly flatten underside where frog sits comfortably on mossy cushion
  if (by < 0.12) {
    by = 0.04 + (by - 0.04) * 0.36;
  }

  // Organic recessed front smile contour (smoothly indented ONLY across front mouth, fading cleanly to 0 at cheeks!)
  // Smile curve y rises gently at mouth corners for warm storybook grin
  const smileCenterY = 0.72 + Math.pow(ux, 2) * 0.11;
  const mouthFrontMask = smoothstep(0.28, 0.78, uz) * (1 - smoothstep(0.62, 0.92, Math.abs(ux)));
  const distToSmile = Math.abs(by - smileCenterY);
  const smileCrease = Math.exp(-Math.pow(distToSmile / 0.045, 2)) * mouthFrontMask;
  bz -= smileCrease * 0.042;

  // Apply subtle normal-like outward offset for the co-deforming pale belly/throat skin overlay
  if (surfaceOffset !== 0) {
    const len = Math.hypot(ux, uy, uz) || 1;
    bx += (ux / len) * surfaceOffset;
    by += (uy / len) * surfaceOffset;
    bz += (uz / len) * surfaceOffset;
  }

  // 2. MORPH TARGET A — CONTINUOUS MOUTH OPEN (smooth jaw hinge + lip parting for gulp & spit!)
  const aboveSmile = smoothstep(smileCenterY - 0.025, smileCenterY + 0.055, by);
  const belowSmile = 1 - aboveSmile;
  const jawFront = smoothstep(-0.08, 0.65, uz);
  const mouthZone = smoothstep(0.18, 0.75, uz) * (1 - smoothstep(0.65, 0.95, Math.abs(ux)));

  // Upper snout pivots back & up smoothly around jaw hinge (0, 0.72, -0.18)
  const hingeY = 0.72;
  const hingeZ = -0.18;
  const relY = by - hingeY;
  const relZ = bz - hingeZ;
  const openAng = -0.44 * aboveSmile * jawFront;
  const cosA = Math.cos(openAng);
  const sinA = Math.sin(openAng);
  const rotY = relY * cosA - relZ * sinA + hingeY;
  const rotZ = relY * sinA + relZ * cosA + hingeZ;

  // Lower chin dips down & inward slightly to create an inviting open mouth pocket
  const lowerDipY = -0.19 * belowSmile * mouthZone * smoothstep(0.25, 0.72, by);
  const lowerInZ = -0.10 * belowSmile * mouthZone * smoothstep(0.32, 0.74, by);
  const upperLiftZ = -0.05 * aboveSmile * mouthZone;

  const mx = (aboveSmile * jawFront * -ux * 0.03);
  const my = (rotY - by) + lowerDipY;
  const mz = (rotZ - bz) + upperLiftZ + lowerInZ;

  // 3. MORPH TARGET B — SEAMLESS CONTINUOUS VOCAL-SAC / CHEEK INFLATION (ZERO floating sphere!!)
  // Inflates organically out of the front-left cheek & throat (biased slightly left -X facing track/camera as in ref_18..19,
  // plus soft sympathetic fullness across the whole front throat pouch!)
  const sacCenterX = -0.34;
  const sacCenterY = 0.56;
  const sacCenterZ = 0.44;
  const dxS = (bx - sacCenterX) / 0.46;
  const dyS = (by - sacCenterY) / 0.34;
  const dzS = (bz - sacCenterZ) / 0.44;
  const dSqPrimary = dxS * dxS + dyS * dyS + dzS * dzS;
  const primaryBubble = Math.exp(-dSqPrimary * 1.45) * smoothstep(-0.15, 0.35, uz);

  // Secondary sympathetic throat-belly expansion so the whole throat & front cheek swells as one elastic membrane!
  const throatFullness =
    Math.exp(-Math.pow((by - 0.50) / 0.30, 2)) *
    Math.exp(-Math.pow((bx + 0.10) / 0.58, 2)) *
    smoothstep(0.05, 0.75, uz);

  // Inflate radially outward from cheek/throat core so the inflated sac forms a smooth lush balloon right out of the skin!
  const outX = bx - (sacCenterX * 0.35);
  const outY = by - (sacCenterY * 0.88);
  const outZ = bz - (sacCenterZ * 0.25);
  const outLen = Math.hypot(outX, outY, outZ) || 1;

  const px = (outX / outLen) * (primaryBubble * 0.44 + throatFullness * 0.12) - primaryBubble * 0.14;
  const py = (outY / outLen) * (primaryBubble * 0.30 + throatFullness * 0.06) - primaryBubble * 0.04;
  const pz = (outZ / outLen) * (primaryBubble * 0.40 + throatFullness * 0.14) + primaryBubble * 0.10;

  // 4. MORPH TARGET C — ANTICIPATION SQUASH & STRAINING SQUEEZE (ref_19!)
  // Head hunkers down into shoulders, lower belly widens tautly, cheeks pull tightly back & out
  const sx = bx * 0.095 - primaryBubble * 0.04;
  const sy = -(by - 0.14) * 0.115 + smoothstep(0.75, 1.08, by) * -0.05;
  const sz = bz * 0.06 + primaryBubble * 0.06;

  // 5. MORPH TARGET D — EXPLOSIVE SPIT PUCKER & FOLLOW-THROUGH STRETCH (ref_20!)
  // Snout rockets forward-up into a comical "PTOOI!" pucker while flanks slim down
  const puckerMask =
    smoothstep(0.35, 0.92, uz) *
    Math.exp(-Math.pow((by - 0.74) / 0.24, 2)) *
    Math.exp(-Math.pow(ux / 0.52, 2));
  const spx = -bx * 0.08 - ux * puckerMask * 0.06;
  const spy = (by - 0.14) * 0.12 + puckerMask * 0.07;
  const spz = puckerMask * 0.26 + smoothstep(0.1, 0.8, uz) * 0.06;

  return {
    base: [bx, by, bz],
    mouth: [mx, my, mz],
    puff: [px, py, pz],
    strain: [sx, sy, sz],
    spit: [spx, spy, spz],
  };
}

/**
 * Build a continuous high-subdivision deformable skin geometry with precomputed morph-target delta arrays.
 */
function buildDeformableFrogSkin(
  widthSegs: number,
  heightSegs: number,
  phiStart: number,
  phiLength: number,
  thetaStart: number,
  thetaLength: number,
  surfaceOffset: number,
  rotateYHalfPi: boolean,
): DeformableSkinBundle {
  const geo = new THREE.SphereGeometry(
    1,
    widthSegs,
    heightSegs,
    phiStart,
    phiLength,
    thetaStart,
    thetaLength,
  );
  if (rotateYHalfPi) {
    geo.rotateY(Math.PI * 0.5);
  }

  const pos = geo.attributes.position;
  const count = pos.count;
  const base = new Float32Array(count * 3);
  const mouthOpenDelta = new Float32Array(count * 3);
  const cheekPuffDelta = new Float32Array(count * 3);
  const strainSquashDelta = new Float32Array(count * 3);
  const spitRecoilDelta = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);
    const v = evaluateFrogSkinVertex(ux, uy, uz, surfaceOffset);

    const k = i * 3;
    base[k] = v.base[0];
    base[k + 1] = v.base[1];
    base[k + 2] = v.base[2];

    mouthOpenDelta[k] = v.mouth[0];
    mouthOpenDelta[k + 1] = v.mouth[1];
    mouthOpenDelta[k + 2] = v.mouth[2];

    cheekPuffDelta[k] = v.puff[0];
    cheekPuffDelta[k + 1] = v.puff[1];
    cheekPuffDelta[k + 2] = v.puff[2];

    strainSquashDelta[k] = v.strain[0];
    strainSquashDelta[k + 1] = v.strain[1];
    strainSquashDelta[k + 2] = v.strain[2];

    spitRecoilDelta[k] = v.spit[0];
    spitRecoilDelta[k + 1] = v.spit[1];
    spitRecoilDelta[k + 2] = v.spit[2];

    pos.setXYZ(i, v.base[0], v.base[1], v.base[2]);
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();

  return {
    geometry: geo,
    base,
    mouthOpenDelta,
    cheekPuffDelta,
    strainSquashDelta,
    spitRecoilDelta,
    normalsDirtyCount: 0,
  };
}

function applyFrogMorphs(
  bundle: DeformableSkinBundle,
  wMouth: number,
  wPuff: number,
  wStrain: number,
  wSpit: number,
  normalLift = 0,
): void {
  const posAttr = bundle.geometry.attributes.position as THREE.BufferAttribute;
  const arr = posAttr.array as Float32Array;
  const { base, mouthOpenDelta, cheekPuffDelta, strainSquashDelta, spitRecoilDelta } = bundle;
  const len = base.length;
  for (let i = 0; i < len; i++) {
    arr[i] =
      base[i] +
      mouthOpenDelta[i] * wMouth +
      cheekPuffDelta[i] * wPuff +
      strainSquashDelta[i] * wStrain +
      spitRecoilDelta[i] * wSpit;
  }
  posAttr.needsUpdate = true;
  bundle.geometry.computeVertexNormals();

  // Push co-deforming belly/throat skin strictly outward along LIVE deformed vertex normals
  // so ZERO green torso triangles can ever z-fight through at any vocal-sac inflation level!
  if (normalLift > 0) {
    const normAttr = bundle.geometry.attributes.normal as THREE.BufferAttribute;
    const nArr = normAttr.array as Float32Array;
    for (let i = 0; i < len; i++) {
      arr[i] += nArr[i] * normalLift;
    }
    posAttr.needsUpdate = true;
  }
}

/**
 * Build Tier 4 Giant Plump Green Frog (Upgraded Seamless Deformable Rig, 00:17..00:21 & 00:32).
 * - Single continuous high-subdivision deformable head + snout + jaw + cheeks + throat + torso mesh
 *   driven by precomputed morph-target vertex deformations (mouth open, seamless vocal-sac inflation,
 *   anticipation straining squash, and explosive spit pucker + springy recoil) — ZERO rigid black cheek-slicing bar
 *   and ZERO detached floating vocal-sac sphere!
 * - Co-deforming pale yellow-green belly & vocal-sac skin sharing the unified skin partId so inflation
 *   reads 100% organic, hand-colored, and seamlessly fused!
 * - Expressive protruding dome eyes with articulated upper/lower eyelids + furrowed brow ridges,
 *   chunky folded hind thighs, webbed feet, chubby resting front hands, and individual frogColorProgress awakening.
 */
export function buildFrog(ctx: BuildContext): SceneModuleHandle {
  const root = new THREE.Group();
  root.name = 'HeroFrog';
  root.position.copy(ANCHORS.frogPad);

  const baseYaw = -0.44;
  root.rotation.y = baseYaw;

  // All frog materials come exclusively from shared StyleKit via ctx.createPencilMaterial
  const frogColorMaterials: THREE.ShaderMaterial[] = [];
  const registerFrogMat = (mat: THREE.ShaderMaterial): THREE.ShaderMaterial => {
    frogColorMaterials.push(mat);
    return mat;
  };

  const stonePadMat = ctx.createPencilMaterial({
    baseColor: PALETTE.stoneCream,
    shadowColor: PALETTE.stoneShadow,
    tierIndex: 3,
    colorGroup: 'frog_pad',
    surfacePattern: 'brick',
    hatchScale: 1.1,
    hatchStrength: 0.42,
    grainStrength: 0.45,
  });

  const frogGreenMat = registerFrogMat(
    ctx.createPencilMaterial({
      baseColor: PALETTE.frogGreen,
      shadowColor: PALETTE.frogDarkGreen,
      tierIndex: 3,
      colorGroup: 'frog',
      surfacePattern: 'foliage',
      hatchScale: 1.28,
      hatchStrength: 0.72,
      grainStrength: 0.58,
    }),
  );

  const frogGreenDoubleMat = registerFrogMat(
    ctx.createPencilMaterial({
      baseColor: PALETTE.frogGreen,
      shadowColor: PALETTE.frogDarkGreen,
      tierIndex: 3,
      colorGroup: 'frog',
      surfacePattern: 'foliage',
      hatchScale: 1.28,
      hatchStrength: 0.72,
      grainStrength: 0.58,
      doubleSided: true,
    }),
  );

  const frogDarkMat = registerFrogMat(
    ctx.createPencilMaterial({
      baseColor: '#569948',
      shadowColor: '#2e6129',
      tierIndex: 3,
      colorGroup: 'frog',
      surfacePattern: 'foliage',
      hatchScale: 1.35,
      hatchStrength: 0.78,
      grainStrength: 0.56,
    }),
  );

  const frogBellyMat = registerFrogMat(
    ctx.createPencilMaterial({
      baseColor: '#d3e6ae',
      shadowColor: '#96bc72',
      tierIndex: 3,
      colorGroup: 'frog',
      surfacePattern: 'none',
      hatchScale: 1.15,
      hatchStrength: 0.50,
      grainStrength: 0.46,
    }),
  );
  // Extra depth-bias guard alongside live deformed-normal lift for 100% zero z-fighting
  frogBellyMat.polygonOffset = true;
  frogBellyMat.polygonOffsetFactor = -2;
  frogBellyMat.polygonOffsetUnits = -2;

  const mouthInsideMat = registerFrogMat(
    ctx.createPencilMaterial({
      baseColor: '#69343b',
      shadowColor: '#3a1a20',
      tierIndex: 3,
      colorGroup: 'frog',
      surfacePattern: 'none',
      doubleSided: true,
      hatchStrength: 0.55,
    }),
  );

  const eyeWhiteMat = ctx.createPencilMaterial({
    baseColor: '#faf6ec',
    shadowColor: '#dfd8c7',
    tierIndex: 3,
    alwaysColored: true,
    surfacePattern: 'none',
    hatchStrength: 0.14,
    grainStrength: 0.16,
  });

  const inkDarkMat = ctx.createPencilMaterial({
    baseColor: PALETTE.inkDark,
    shadowColor: '#18120e',
    tierIndex: 3,
    alwaysColored: true,
    surfacePattern: 'none',
    hatchStrength: 0.24,
    grainStrength: 0.2,
  });

  // =========================================================================
  // 1. OVAL CREAM STONE PAD & MOSSY CUSHION COLLAR
  // =========================================================================
  const stonePadMesh = new THREE.Mesh(createStonePadGeometry(0.84, 0.66, 0.14), stonePadMat);
  ctx.tagPartId(stonePadMesh);
  root.add(stonePadMesh);

  const cushionMesh = new THREE.Mesh(createStonePadGeometry(0.68, 0.54, 0.08), frogGreenMat);
  cushionMesh.position.y = 0.12;
  ctx.tagPartId(cushionMesh);
  root.add(cushionMesh);

  // =========================================================================
  // 2. SEAMLESS CONTINUOUS DEFORMABLE FROG BODY + CHEEK/THROAT VOCAL SAC
  // =========================================================================
  const bodyGroup = new THREE.Group();
  bodyGroup.position.set(0, 0.16, 0);
  root.add(bodyGroup);

  // Unified partId shared between continuous green skin & co-deforming pale belly/vocal-sac patch:
  // eliminates harsh black seam lines across the cheek & inflated throat while preserving crisp outer silhouette & normal creases!
  const unifiedSkinPartId = ctx.allocatePartId();

  const bodySkinBundle = buildDeformableFrogSkin(
    44,
    28,
    0,
    Math.PI * 2,
    0,
    Math.PI,
    0.0,
    false,
  );
  const bodySkinMesh = new THREE.Mesh(bodySkinBundle.geometry, frogGreenMat);
  ctx.tagPartId(bodySkinMesh, unifiedSkinPartId);
  bodyGroup.add(bodySkinMesh);

  // Co-deforming pale yellow-green belly & vocal-sac skin overlay matching bodySkinBundle's exact resolution
  // + live deformed-normal lift -> 100% zero z-fighting and zero detached sphere seam!
  const bellyPatchBundle = buildDeformableFrogSkin(
    44,
    28,
    -Math.PI * 0.42,
    Math.PI * 0.78,
    Math.PI * 0.34,
    Math.PI * 0.56,
    0.0,
    true,
  );
  const bellyPatchMesh = new THREE.Mesh(bellyPatchBundle.geometry, frogBellyMat);
  ctx.tagPartId(bellyPatchMesh, unifiedSkinPartId);
  bodyGroup.add(bellyPatchMesh);

  // Recessed warm dark mouth pocket (emerges smoothly inside parted lips ONLY during gulp/spit!)
  const mouthPocketGroup = new THREE.Group();
  mouthPocketGroup.position.set(0, 0.71, 0.50);
  bodyGroup.add(mouthPocketGroup);

  const pocketGeo = new THREE.SphereGeometry(0.30, 16, 12);
  pocketGeo.scale(1.18, 0.72, 0.85);
  const pocketMesh = new THREE.Mesh(pocketGeo, mouthInsideMat);
  ctx.tagPartId(pocketMesh);
  mouthPocketGroup.add(pocketMesh);

  // Organic tapering hand-drawn front smile line sitting cleanly proud of belly skin (NEVER clips or slices cheeks!)
  const smileLineGroup = new THREE.Group();
  bodyGroup.add(smileLineGroup);
  const smilePts: THREE.Vector3[] = [];
  const smileSegs = 18;
  for (let i = 0; i <= smileSegs; i++) {
    const f = (i / smileSegs) * 2 - 1; // -1 .. +1
    const ang = f * 0.58; // Gentle front mouth arc, fades softly before side cheeks
    const x = Math.sin(ang) * 0.625;
    const z = Math.cos(ang) * 0.695 + Math.exp(-f * f * 2.2) * 0.105;
    const y = 0.715 + f * f * 0.072;
    smilePts.push(new THREE.Vector3(x, y, z));
  }
  const smileCurve = new THREE.CatmullRomCurve3(smilePts);
  const smileGeo = new THREE.TubeGeometry(smileCurve, 24, 0.013, 7, false);
  // Taper thickness gracefully to fine ink points at the mouth corners!
  const smPos = smileGeo.attributes.position;
  const smUv = smileGeo.attributes.uv;
  const centerPt = new THREE.Vector3();
  for (let i = 0; i < smPos.count; i++) {
    const u = clamp(smUv.getX(i), 0, 1);
    const taper = Math.sin(u * Math.PI);
    smileCurve.getPoint(u, centerPt);
    const vx = smPos.getX(i) - centerPt.x;
    const vy = smPos.getY(i) - centerPt.y;
    const vz = smPos.getZ(i) - centerPt.z;
    const scale = 0.20 + 0.85 * Math.pow(taper, 0.65);
    smPos.setXYZ(i, centerPt.x + vx * scale, centerPt.y + vy * scale, centerPt.z + vz * scale);
  }
  smileGeo.computeVertexNormals();
  const smileMesh = new THREE.Mesh(smileGeo, inkDarkMat);
  ctx.tagPartId(smileMesh);
  smileLineGroup.add(smileMesh);

  // Cute subtle frog nostrils riding seamlessly on upper snout bridge
  const nostrilsGroup = new THREE.Group();
  nostrilsGroup.position.set(0, 0.96, 0.61);
  bodyGroup.add(nostrilsGroup);
  for (let side = -1; side <= 1; side += 2) {
    const nostrilGeo = new THREE.SphereGeometry(0.022, 8, 8);
    nostrilGeo.scale(1.2, 0.65, 0.8);
    const nostril = new THREE.Mesh(nostrilGeo, inkDarkMat);
    nostril.position.set(side * 0.11, 0, 0);
    nostrilsGroup.add(nostril);
  }

  // =========================================================================
  // 3. ICONIC PROTRUDING DOME EYES + CURVED FLUSH SQUINT CREASES (ZERO WHITE RIM SLIVERS!)
  // =========================================================================
  const eyesAnchor = new THREE.Group();
  eyesAnchor.position.set(0, 1.15, 0.14);
  bodyGroup.add(eyesAnchor);

  interface FrogEyeRig {
    socket: THREE.Group;
    ballMesh: THREE.Mesh;
    pupilPivot: THREE.Group;
    upperLid: THREE.Mesh;
    lowerLid: THREE.Mesh;
    squintCrease: THREE.Mesh;
    side: number;
  }
  const eyes: FrogEyeRig[] = [];
  // Tightly matched radii + unified eyeDomePartId across hood (0.248, doubleSided) + upperLid (0.250) + lowerLid (0.246):
  // eliminates the empty rim gap/white sliver on hero_19 completely!
  const upperLidGeo = createEyelidShell(0.230, 0.020, true);
  const lowerLidGeo = createEyelidShell(0.226, 0.020, false);

  // Curved spherical-arc squint crease strictly spanning +-50 deg on R=0.255 so it hugs the green dome
  // cleanly and MATHEMATICALLY CANNOT protrude past the silhouette (ref_19 \   / squeeze!)
  const squintPts: THREE.Vector3[] = [];
  const squintR = 0.255;
  const squintSegs = 14;
  for (let i = 0; i <= squintSegs; i++) {
    const f = (i / squintSegs) * 2 - 1; // -1 .. +1
    const phi = f * 0.86; // +-49 deg azimuth (strictly on front hemisphere, x <= 0.194 < 0.250!)
    const sx = squintR * Math.sin(phi);
    const sz = squintR * Math.cos(phi);
    const sy = -0.020 + (1 - f * f) * 0.018; // Subtle organic curved closed-lid bow
    squintPts.push(new THREE.Vector3(sx, sy, sz));
  }
  const squintCurve = new THREE.CatmullRomCurve3(squintPts);
  const squintGeo = new THREE.TubeGeometry(squintCurve, 20, 0.011, 7, false);
  const sqPos = squintGeo.attributes.position;
  const sqUv = squintGeo.attributes.uv;
  const sqPt = new THREE.Vector3();
  for (let i = 0; i < sqPos.count; i++) {
    const u = clamp(sqUv.getX(i), 0, 1);
    squintCurve.getPoint(u, sqPt);
    // Taper both ends smoothly to fine hand-inked points!
    const taper = 0.18 + 0.85 * Math.pow(Math.sin(u * Math.PI), 0.65);
    sqPos.setXYZ(
      i,
      sqPt.x + (sqPos.getX(i) - sqPt.x) * taper,
      sqPt.y + (sqPos.getY(i) - sqPt.y) * taper,
      sqPt.z + (sqPos.getZ(i) - sqPt.z) * taper,
    );
  }
  squintGeo.computeVertexNormals();

  for (let side = -1; side <= 1; side += 2) {
    const socket = new THREE.Group();
    socket.position.set(side * 0.26, 0.02, 0.0);
    socket.rotation.y = side * 0.14;
    eyesAnchor.add(socket);

    // Share ONE partId across back hood + lids so zero double-outline rim sliver ever forms around the dome!
    const eyeDomePartId = ctx.allocatePartId();

    // Double-sided green back dome snugly matched to upperLid radius (0.248 vs 0.250) -> ZERO white crescent!
    const hoodGeo = new THREE.SphereGeometry(0.248, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.56);
    hoodGeo.rotateX(-Math.PI * 0.50);
    const hoodMesh = new THREE.Mesh(hoodGeo, frogGreenDoubleMat);
    ctx.tagPartId(hoodMesh, eyeDomePartId);
    socket.add(hoodMesh);

    // Big bright cream-white eyeball cleanly nested inside orbital socket & eyelids
    const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.214, 18, 16), eyeWhiteMat);
    ctx.tagPartId(ballMesh);
    socket.add(ballMesh);

    // Swiveling espresso-black pupil + crisp catchlight dot tucked cleanly inside eyelid radius
    const pupilPivot = new THREE.Group();
    socket.add(pupilPivot);

    const pupilGeo = new THREE.SphereGeometry(0.110, 14, 12);
    pupilGeo.scale(1.0, 1.0, 0.26);
    const pupilMesh = new THREE.Mesh(pupilGeo, inkDarkMat);
    pupilMesh.position.set(0, -0.008, 0.190);
    ctx.tagPartId(pupilMesh);
    pupilPivot.add(pupilMesh);

    const glintMesh = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), eyeWhiteMat);
    glintMesh.scale.set(1.0, 1.0, 0.45);
    glintMesh.position.set(-0.038, 0.035, 0.212);
    pupilPivot.add(glintMesh);

    // Articulated thick green upper & lower eyelids
    const upperLid = new THREE.Mesh(upperLidGeo, frogGreenDoubleMat);
    ctx.tagPartId(upperLid, eyeDomePartId);
    socket.add(upperLid);

    const lowerLid = new THREE.Mesh(lowerLidGeo, frogGreenDoubleMat);
    ctx.tagPartId(lowerLid, eyeDomePartId);
    socket.add(lowerLid);

    // Curved dome-hugging hand-inked closed squint crease (visible smoothly on ref_19 squeeze!)
    const squintCrease = new THREE.Mesh(squintGeo, inkDarkMat);
    ctx.tagPartId(squintCrease);
    socket.add(squintCrease);

    eyes.push({ socket, ballMesh, pupilPivot, upperLid, lowerLid, squintCrease, side });
  }

  // =========================================================================
  // 4. CHUNKY FOLDED HIND THIGHS, WEBBED HIND FEET & CHUBBY FRONT HANDS
  // =========================================================================
  for (let side = -1; side <= 1; side += 2) {
    // Muscular folded hind thigh
    const thighGeo = new THREE.SphereGeometry(0.36, 20, 16);
    thighGeo.scale(0.84, 1.14, 1.06);
    const thighMesh = new THREE.Mesh(thighGeo, frogDarkMat);
    thighMesh.position.set(side * 0.55, 0.38, -0.08);
    thighMesh.rotation.z = side * -0.18;
    thighMesh.rotation.y = side * 0.22;
    ctx.tagPartId(thighMesh);
    bodyGroup.add(thighMesh);

    // Folded hind foot pad + 3 rounded webbed toes
    const hindFootGroup = new THREE.Group();
    hindFootGroup.position.set(side * 0.57, 0.06, 0.18);
    hindFootGroup.rotation.y = side * 0.45;
    bodyGroup.add(hindFootGroup);

    const hFootGeo = new THREE.SphereGeometry(0.18, 14, 10);
    hFootGeo.scale(1.15, 0.44, 1.35);
    const hFootMesh = new THREE.Mesh(hFootGeo, frogGreenMat);
    ctx.tagPartId(hFootMesh);
    hindFootGroup.add(hFootMesh);

    for (let toeIdx = -1; toeIdx <= 1; toeIdx++) {
      const toeGeo = new THREE.SphereGeometry(0.068, 10, 8);
      toeGeo.scale(0.85, 0.58, 1.35);
      const toe = new THREE.Mesh(toeGeo, frogGreenMat);
      toe.position.set(toeIdx * 0.095, -0.01, 0.19 - Math.abs(toeIdx) * 0.03);
      toe.rotation.y = toeIdx * 0.25;
      ctx.tagPartId(toe);
      hindFootGroup.add(toe);
    }

    // Chubby front arm & resting hand on stone pad
    const armGroup = new THREE.Group();
    armGroup.position.set(side * 0.35, 0.24, 0.39);
    bodyGroup.add(armGroup);

    const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.105, 0.28, 12), frogGreenMat);
    upperArm.rotation.z = side * 0.14;
    upperArm.rotation.x = 0.16;
    ctx.tagPartId(upperArm);
    armGroup.add(upperArm);

    const handGeo = new THREE.SphereGeometry(0.115, 12, 10);
    handGeo.scale(1.15, 0.52, 1.22);
    const handMesh = new THREE.Mesh(handGeo, frogGreenMat);
    handMesh.position.set(side * 0.04, -0.15, 0.08);
    ctx.tagPartId(handMesh);
    armGroup.add(handMesh);

    for (let f = -1; f <= 1; f++) {
      const fingerGeo = new THREE.SphereGeometry(0.042, 8, 8);
      fingerGeo.scale(0.8, 0.55, 1.25);
      const finger = new THREE.Mesh(fingerGeo, frogGreenMat);
      finger.position.set(side * 0.04 + f * 0.06, -0.16, 0.19 - Math.abs(f) * 0.02);
      ctx.tagPartId(finger);
      armGroup.add(finger);
    }
  }

  const tmpLocalTarget = new THREE.Vector3();

  // Track last morph weights to skip redundant vertex-normal recomputations if unchanged
  let lastWMouth = -1;
  let lastWPuff = -1;
  let lastWStrain = -1;
  let lastWSpit = -1;

  // =========================================================================
  // 5. ANIMATION UPDATE (Seamless Morph Inflation + Anticipation Squash + Spring Recoil!)
  // =========================================================================
  function update(state: AnimationState): void {
    const mouthOpen = clamp(state.frogMouthOpen, 0, 1);
    const puff = clamp(state.frogPuff, 0, 1.25);
    const squint = clamp(state.frogSquint, 0, 1);
    const spit = clamp(state.frogSpit, 0, 1);

    // Individual progressive monochrome-to-green awakening (ref_17 -> ref_18!)
    const frogColor = clamp(Math.max(state.globalSaturation, state.frogColorProgress), 0, 1);
    for (const mat of frogColorMaterials) {
      ctx.shaderSystem.setMaterialColorProgress(mat, frogColor);
    }

    // Seamless idle ribbit breathing over 36s loop (integer harmonic)
    const idleBreath = Math.sin((state.t / 36.0) * Math.PI * 2 * 12.0);
    // Straining anticipation quiver right before spit (t ~ 18.8..19.55, ref_19!)
    const strainQuiver = squint > 0.2 ? Math.sin(state.t * 36.0) * 0.032 * squint : 0;

    // Springy damped follow-through recoil right after spit impulse (t = 19.60..20.60!)
    let springRecoil = 0;
    if (state.t >= 19.58 && state.t < 20.65) {
      const dt = state.t - 19.58;
      springRecoil = Math.sin(dt * 15.5) * Math.exp(-dt * 4.2);
    }

    // Compute smooth continuous morph weights!
    const wMouth = clamp(Math.max(mouthOpen, spit * 0.58), 0, 1);
    const wPuff = clamp(smoothstep(0.02, 0.96, puff) * (1 - spit * 0.85) + strainQuiver * 0.9, 0, 1.22);
    const wStrain = clamp(squint * (1 - spit * 0.9), 0, 1);
    const wSpit = clamp(spit * 1.15 + Math.max(0, springRecoil) * 0.45, 0, 1.35);

    if (
      Math.abs(wMouth - lastWMouth) > 1e-4 ||
      Math.abs(wPuff - lastWPuff) > 1e-4 ||
      Math.abs(wStrain - lastWStrain) > 1e-4 ||
      Math.abs(wSpit - lastWSpit) > 1e-4
    ) {
      applyFrogMorphs(bodySkinBundle, wMouth, wPuff, wStrain, wSpit, 0.0);
      applyFrogMorphs(bellyPatchBundle, wMouth, wPuff, wStrain, wSpit, 0.016);
      lastWMouth = wMouth;
      lastWPuff = wPuff;
      lastWStrain = wStrain;
      lastWSpit = wSpit;
    }

    // Hide recessed mouth cavity when closed; scale open smoothly inside parted lips on gulp/spit!
    mouthPocketGroup.visible = wMouth > 0.06;
    if (mouthPocketGroup.visible) {
      const mScale = smoothstep(0.06, 0.75, wMouth);
      mouthPocketGroup.scale.set(0.88 + mScale * 0.22, 0.15 + mScale * 0.92, 0.75 + mScale * 0.30);
      mouthPocketGroup.position.set(0, 0.72 - wStrain * 0.06 + wSpit * 0.05, 0.46 + wSpit * 0.10);
    }

    // Front smile line tucks away cleanly when mouth opens, vocal sac inflates (erasing hero_18 cheek speck!), or spitting
    const smileVis =
      (1 - smoothstep(0.08, 0.30, wMouth)) *
      (1 - smoothstep(0.12, 0.26, wPuff)) *
      (1 - smoothstep(0.65, 1.0, wSpit));
    smileLineGroup.visible = smileVis > 0.05;
    smileLineGroup.position.set(
      -wPuff * 0.04,
      -wStrain * 0.065 + wSpit * 0.04,
      wPuff * 0.02 + wSpit * 0.10,
    );
    smileLineGroup.scale.set(
      (1 + wStrain * 0.06 - wSpit * 0.16) * (0.4 + 0.6 * smileVis),
      1 - wStrain * 0.15,
      1,
    );

    // Nostrils ride seamlessly with upper snout deformation
    nostrilsGroup.position.set(
      0,
      0.96 + wMouth * 0.16 - wStrain * 0.09 + wSpit * 0.11,
      0.61 - wMouth * 0.06 + wSpit * 0.16,
    );

    // Subtle body turn toward Tier 4 track while gulping/puffing, then facing proudly toward pond (ref_21, ref_32)
    const trackFocus = Math.max(mouthOpen, puff * 0.72);
    root.rotation.y = baseYaw - 0.24 * trackFocus;

    // Whole-body anticipation squash before spit + springy follow-through bounce!
    const bounceStretch = springRecoil * 0.10;
    const sx = 1.0 + wStrain * 0.075 - wSpit * 0.06 - bounceStretch * 0.5 + idleBreath * 0.012;
    const sy = 1.0 - wStrain * 0.085 + wSpit * 0.12 + bounceStretch - idleBreath * 0.014;
    const sz = 1.0 + wStrain * 0.05 + wSpit * 0.08 - bounceStretch * 0.4 + idleBreath * 0.010;
    bodyGroup.scale.set(sx, sy, sz);
    bodyGroup.position.set(0, 0.16 + wSpit * 0.05 + Math.max(0, springRecoil) * 0.03, wSpit * 0.09);
    bodyGroup.rotation.x = 0.08 * wStrain - 0.14 * wSpit - springRecoil * 0.06;

    // Eyes ride seamlessly atop deforming head crown (lifting when mouth opens, hunkering down on straining squash!)
    eyesAnchor.position.set(
      0,
      1.15 + wMouth * 0.16 - wStrain * 0.12 + wSpit * 0.09,
      0.14 - wMouth * 0.12 + wStrain * 0.04 + wSpit * 0.06,
    );
    eyesAnchor.rotation.x = -0.26 * wMouth + 0.10 * wStrain - 0.12 * wSpit;

    // Expressive eye tracking toward orb (ref_17, ref_20) & down into splashing pond (ref_21)
    let lookYaw = 0;
    let lookPitch = 0;
    const watchingOrb = state.t >= 16.0 && state.t <= 21.5 && state.orbVisible;
    if (watchingOrb) {
      tmpLocalTarget.copy(state.orbPos);
      root.worldToLocal(tmpLocalTarget);
      const dx = tmpLocalTarget.x;
      const dy = tmpLocalTarget.y - 1.38;
      const dz = Math.max(0.25, tmpLocalTarget.z - 0.14);
      lookYaw = clamp(Math.atan2(dx, dz) * 0.55, -0.45, 0.45);
      lookPitch = clamp(-Math.atan2(dy, Math.hypot(dx, dz)) * 0.65, -0.55, 0.35);
    } else if (state.t > 21.5 && state.t < 24.5) {
      lookYaw = -0.06;
      lookPitch = 0.24;
    }

    const isWideCurious = 1 - smoothstep(0.05, 0.45, frogColor);
    const halfLidMix = clamp(1 - isWideCurious - spit * 0.92 - Math.max(0, springRecoil) * 0.6, 0, 1);

    for (const eye of eyes) {
      eye.pupilPivot.rotation.y = lookYaw;
      eye.pupilPivot.rotation.x = lookPitch;

      // Upper & lower eyelids: alert wide (ref_17) -> cool half-lid (ref_18/21/32) -> tightly pinched shut (ref_19!)
      const upperRest = THREE.MathUtils.lerp(-0.74, -0.14, halfLidMix);
      const upperRot = THREE.MathUtils.lerp(upperRest, 0.38, squint);
      const lowerRest = THREE.MathUtils.lerp(0.96, 0.84, halfLidMix);
      const lowerRot = THREE.MathUtils.lerp(lowerRest, -0.30, squint);

      eye.upperLid.rotation.x = upperRot;
      eye.lowerLid.rotation.x = lowerRot;

      // Hide white eyeball + pupil strictly once lids are fully squeezed shut (100% zero white rim leak!)
      const fullyClosed = squint > 0.78;
      eye.ballMesh.visible = !fullyClosed;
      eye.pupilPivot.visible = !fullyClosed;

      // Iconic curved dome-hugging closed-lid crease \   / on ref_19!
      const creaseAmt = smoothstep(0.42, 0.88, squint);
      eye.squintCrease.visible = creaseAmt > 0.02;
      if (eye.squintCrease.visible) {
        eye.squintCrease.scale.set(0.35 + 0.65 * creaseAmt, creaseAmt, 1.0);
      }

      // Expressive inward diagonal straining squeeze \   / on ref_19!
      eye.socket.rotation.z = eye.side * (0.04 * halfLidMix + 0.36 * squint);
      eye.socket.position.y = 0.02 - squint * 0.035;
      eye.socket.scale.setScalar(1.0 + squint * 0.045);
    }
  }

  return { group: root, update };
}
