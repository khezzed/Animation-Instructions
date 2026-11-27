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
 * Helper: build a smooth tapered organic pillow/lobe aligned along -X from x=+endCap to x=-length,
 * with rounded hemispherical end-caps so convex tail bends NEVER leave white notch gaps!
 */
function createTailSegmentGeometry(
  length: number,
  radiusStart: number,
  radiusMid: number,
  radiusEnd: number,
  flatnessY = 0.82,
  flatnessZ = 0.92,
  radialSegments = 20,
  lengthSegments = 16,
  scallopBase = false,
): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  // Rounded proximal end-cap tucking cleanly into parent segment (eliminates convex bend notches in hero_12!)
  const capSteps = 4;
  for (let c = 0; c < capSteps; c++) {
    const a = (c / capSteps) * (Math.PI * 0.5);
    pts.push(
      new THREE.Vector2(
        Math.max(0.004, radiusStart * Math.sin(a)),
        -radiusStart * 0.42 * Math.cos(a),
      ),
    );
  }
  for (let i = 0; i <= lengthSegments; i++) {
    const u = i / lengthSegments;
    const r =
      u < 0.5
        ? THREE.MathUtils.lerp(radiusStart, radiusMid, Math.sin(u * Math.PI))
        : THREE.MathUtils.lerp(radiusEnd, radiusMid, Math.sin(u * Math.PI));
    pts.push(new THREE.Vector2(Math.max(0.004, r), u * length));
  }
  const geo = new THREE.LatheGeometry(pts, radialSegments);
  geo.rotateZ(Math.PI / 2);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    const z = pos.getZ(i) * flatnessZ;
    y *= flatnessY;
    if (y < 0) y *= 0.85;
    const u = clamp(-x / Math.max(length, 0.001), 0, 1);
    const arch = Math.sin(u * Math.PI) * 0.024;
    // Organic scalloped fur-zig-zag transition along base of cream white tip (no ruler-flat horizontal cutoff!)
    if (scallopBase && x > -0.14) {
      const ang = Math.atan2(z, y);
      const zig = 0.048 * Math.sin(ang * 4.0 + 0.6) + 0.022 * Math.cos(ang * 7.0);
      const w = 1 - smoothstep(-0.14, 0.02, -x);
      x += zig * (1 - w);
    }
    pos.setXYZ(i, x, y + arch, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper: build a sculpted pointed fur tuft spike (for jagged dorsal tail spikes in ref_10..11).
 */
function createFurTuftGeometry(length: number, height: number, thickness: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(length * 0.35, height * 0.15, length, height * 0.95);
  shape.quadraticCurveTo(length * 0.35, height * 0.72, -length * 0.25, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.35,
    bevelSize: thickness * 0.28,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geo.translate(0, 0, -thickness * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper: build curved storybook fox ear shape (extruded with soft bevels).
 */
function createEarLayerGeometry(
  width: number,
  height: number,
  depth: number,
  yStartFrac = 0,
  yEndFrac = 1,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const steps = 10;
  const halfWAt = (t: number): number => {
    // Broad curved base tapering smoothly to a crisp triangular tip
    return width * 0.5 * Math.pow(Math.max(0, 1 - t), 0.72) * (0.92 + 0.22 * Math.sin(t * Math.PI));
  };
  const xCurveAt = (t: number): number => Math.sin(t * Math.PI) * width * 0.04;

  const y0 = yStartFrac * height;
  const w0 = halfWAt(yStartFrac);
  const c0 = xCurveAt(yStartFrac);
  shape.moveTo(c0 - w0, y0);

  // Left edge upward
  for (let i = 1; i <= steps; i++) {
    const t = THREE.MathUtils.lerp(yStartFrac, yEndFrac, i / steps);
    shape.lineTo(xCurveAt(t) - halfWAt(t), t * height);
  }
  // Right edge downward
  for (let i = steps; i >= 0; i--) {
    const t = THREE.MathUtils.lerp(yStartFrac, yEndFrac, i / steps);
    shape.lineTo(xCurveAt(t) + halfWAt(t), t * height);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.3,
    bevelSize: depth * 0.22,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper: sculpted flared cheek tuft ruff (ref_10, ref_12).
 */
function createCheekTuftGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.05);
  shape.quadraticCurveTo(0.14, -0.08, 0.26, -0.02);
  shape.quadraticCurveTo(0.18, 0.06, 0.22, 0.10);
  shape.quadraticCurveTo(0.08, 0.11, 0, 0.08);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.018,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geo.translate(0, 0, -0.03);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Build Tier 2 Sleeping / Waking Orange Fox (ref_09..ref_12).
 * - Curled cozy orange body, dark-brown socked front paws, pointed conical snout w/ cream lower muzzle & flared cheek tufts
 * - Large triangular ears with dark-brown tips & cream inner triangles
 * - Expressive closed sleeping crescent arcs -> wide bright eyes looking UP at launched orb
 * - 5-segment articulated plush tail with jagged dorsal fur tufts & pointed cream-white tip aligned directly to ANCHORS.foxTailCatch
 */
export function buildFox(ctx: BuildContext): SceneModuleHandle {
  const root = new THREE.Group();
  root.name = 'HeroFox';
  root.position.copy(ANCHORS.foxBody);

  // Align local -X axis directly toward ANCHORS.foxTailCatch so tail lies squarely along Tier 2 wooden track
  const toTail = new THREE.Vector3().subVectors(ANCHORS.foxTailCatch, ANCHORS.foxBody);
  const baseYaw = Math.atan2(toTail.z, -toTail.x);
  root.rotation.y = baseYaw;

  // Materials (all bound to tierIndex: 1 so Tier 2 color wave sweeps naturally left-to-right across tail -> head as in ref_09!)
  const furMat = ctx.createPencilMaterial({
    baseColor: PALETTE.foxFur,
    shadowColor: PALETTE.foxFurShadow,
    tierIndex: 1,
    colorGroup: 'fox',
    surfacePattern: 'fur',
    hatchScale: 1.35,
    hatchStrength: 0.72,
    grainStrength: 0.58,
  });

  const furDeepMat = ctx.createPencilMaterial({
    baseColor: '#d9732e',
    shadowColor: PALETTE.foxFurShadow,
    tierIndex: 1,
    colorGroup: 'fox',
    surfacePattern: 'fur',
    hatchScale: 1.4,
    hatchStrength: 0.75,
    grainStrength: 0.55,
  });

  const creamMat = ctx.createPencilMaterial({
    baseColor: PALETTE.foxCream,
    shadowColor: '#d4cab6',
    tierIndex: 1,
    colorGroup: 'fox',
    surfacePattern: 'fur',
    hatchScale: 1.2,
    hatchStrength: 0.35,
    grainStrength: 0.4,
  });

  const darkTipMat = ctx.createPencilMaterial({
    baseColor: PALETTE.foxDarkTip,
    shadowColor: '#2c201a',
    tierIndex: 1,
    colorGroup: 'fox',
    surfacePattern: 'fur',
    hatchScale: 1.5,
    hatchStrength: 0.65,
  });

  const inkDarkMat = ctx.createPencilMaterial({
    baseColor: PALETTE.inkDark,
    shadowColor: '#1a1410',
    tierIndex: 1,
    alwaysColored: true,
    surfacePattern: 'none',
    hatchStrength: 0.25,
    grainStrength: 0.2,
  });

  const eyeWhiteMat = ctx.createPencilMaterial({
    baseColor: '#faf6ec',
    shadowColor: '#e2dac9',
    tierIndex: 1,
    alwaysColored: true,
    surfacePattern: 'none',
    hatchStrength: 0.12,
    grainStrength: 0.15,
  });

  // =========================================================================
  // 1. CURLED COZY TORSO & HAUNCH
  // =========================================================================
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Main plump sleeping back/torso
  const torsoGeo = new THREE.SphereGeometry(0.54, 22, 18);
  const tPos = torsoGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    let x = tPos.getX(i) * 1.18;
    let y = tPos.getY(i) * 0.78;
    let z = tPos.getZ(i) * 0.86;
    // Flatten underside cleanly onto Tier 2 terrace
    if (y < -0.18) {
      y = -0.18 + (y + 0.18) * 0.32;
    }
    // Gentle cozy bean curl toward front-right
    z += Math.sin(clamp((x + 0.6) / 1.2, 0, 1) * Math.PI) * -0.08;
    // Slight ridge fullness along back
    if (y > 0.1) y += 0.04 * (1 - Math.abs(x) * 0.9);
    tPos.setXYZ(i, x, y, z);
  }
  torsoGeo.computeVertexNormals();
  const torsoMesh = new THREE.Mesh(torsoGeo, furMat);
  torsoMesh.position.set(0.14, 0.29, -0.14);
  ctx.tagPartId(torsoMesh);
  bodyGroup.add(torsoMesh);

  // Curled rear haunch / shoulder tuck on right side (gives distinct outline fold like ref_10, ref_12)
  const haunchGeo = new THREE.SphereGeometry(0.36, 18, 14);
  haunchGeo.scale(1.05, 0.84, 0.92);
  const hPos = haunchGeo.attributes.position;
  for (let i = 0; i < hPos.count; i++) {
    const y = hPos.getY(i);
    if (y < -0.14) hPos.setY(i, -0.14 + (y + 0.14) * 0.35);
  }
  haunchGeo.computeVertexNormals();
  const haunchMesh = new THREE.Mesh(haunchGeo, furDeepMat);
  haunchMesh.position.set(0.56, 0.27, 0.04);
  ctx.tagPartId(haunchMesh);
  bodyGroup.add(haunchMesh);

  // Cozy cream chest bib tucked under head
  const chestGeo = new THREE.SphereGeometry(0.24, 14, 12);
  chestGeo.scale(1.1, 0.85, 0.85);
  const chestMesh = new THREE.Mesh(chestGeo, creamMat);
  chestMesh.position.set(0.24, 0.20, 0.20);
  ctx.tagPartId(chestMesh);
  bodyGroup.add(chestMesh);

  // =========================================================================
  // 2. DARK-BROWN SOCKED FRONT PAWS (tucked when sleeping -> stepped out in ref_12!)
  // =========================================================================
  const pawsGroup = new THREE.Group();
  pawsGroup.position.set(0.32, 0.09, 0.24);
  bodyGroup.add(pawsGroup);

  const pawPairs: THREE.Group[] = [];
  for (let side = -1; side <= 1; side += 2) {
    const pawUnit = new THREE.Group();
    pawUnit.position.set(side * 0.095, 0, 0);

    // Compact dark-brown socked front leg tucked neatly (ref_12!)
    const legGeo = new THREE.CylinderGeometry(0.048, 0.058, 0.21, 14);
    legGeo.rotateX(Math.PI * 0.5);
    const legMesh = new THREE.Mesh(legGeo, darkTipMat);
    legMesh.position.set(0, 0.008, 0.075);
    ctx.tagPartId(legMesh);
    pawUnit.add(legMesh);

    // Cute rounded front paw pad resting cozily on terrace edge
    const padGeo = new THREE.SphereGeometry(0.076, 14, 10);
    padGeo.scale(1.04, 0.62, 1.24);
    const padMesh = new THREE.Mesh(padGeo, darkTipMat);
    padMesh.position.set(0, -0.012, 0.185);
    ctx.tagPartId(padMesh);
    pawUnit.add(padMesh);

    pawsGroup.add(pawUnit);
    pawPairs.push(pawUnit);
  }

  // =========================================================================
  // 3. ARTICULATED EXPRESSIVE HEAD, SNOUT, EARS & EYES
  // =========================================================================
  const headPivot = new THREE.Group();
  headPivot.position.set(0.26, 0.34, 0.18);
  root.add(headPivot);

  // Sculpted rounded fox cranium
  const craniumGeo = new THREE.SphereGeometry(0.32, 20, 16);
  const cPos = craniumGeo.attributes.position;
  for (let i = 0; i < cPos.count; i++) {
    let x = cPos.getX(i) * 1.14;
    let y = cPos.getY(i) * 0.94;
    let z = cPos.getZ(i) * 1.04;
    // Wider cute cheeks near lower front
    if (y < 0.04) {
      x *= 1.08 + 0.08 * clamp(-y / 0.3, 0, 1);
    }
    // Slight brow slope
    if (z > 0.12 && y > 0.08) {
      y *= 0.94;
    }
    cPos.setXYZ(i, x, y, z);
  }
  craniumGeo.computeVertexNormals();
  // Share one unified partId across cranium + upper orange snout so head reads as one seamless sculpted silhouette!
  const headOrangePartId = ctx.allocatePartId();
  const craniumMesh = new THREE.Mesh(craniumGeo, furMat);
  ctx.tagPartId(craniumMesh, headOrangePartId);
  headPivot.add(craniumMesh);

  // Sculpted conical upper snout (orange bridge projecting along +Z)
  const snoutPts: THREE.Vector2[] = [
    new THREE.Vector2(0.01, 0.42),
    new THREE.Vector2(0.055, 0.38),
    new THREE.Vector2(0.115, 0.26),
    new THREE.Vector2(0.175, 0.10),
    new THREE.Vector2(0.20, 0.0),
  ];
  const snoutGeo = new THREE.LatheGeometry(snoutPts, 16);
  snoutGeo.rotateX(Math.PI / 2);
  const sPos = snoutGeo.attributes.position;
  for (let i = 0; i < sPos.count; i++) {
    const x = sPos.getX(i) * 1.05;
    let y = sPos.getY(i);
    const z = sPos.getZ(i);
    // Keep orange upper snout strictly above mouth line so bright cream lower jaw wraps cleanly underneath (ref_12!)
    if (y < 0) y *= 0.16;
    else y *= 0.88;
    sPos.setXYZ(i, x, y, z);
  }
  snoutGeo.computeVertexNormals();
  const snoutMesh = new THREE.Mesh(snoutGeo, furMat);
  snoutMesh.position.set(0, -0.025, 0.18);
  ctx.tagPartId(snoutMesh, headOrangePartId);
  headPivot.add(snoutMesh);

  // Bright cream-white lower muzzle / full chin blending seamlessly into flared white cheek tufts (ref_12!)
  const creamFacePartId = ctx.allocatePartId();
  const muzzlePts: THREE.Vector2[] = [
    new THREE.Vector2(0.012, 0.42),
    new THREE.Vector2(0.068, 0.37),
    new THREE.Vector2(0.142, 0.25),
    new THREE.Vector2(0.205, 0.12),
    new THREE.Vector2(0.235, 0.0),
    new THREE.Vector2(0.185, -0.08),
  ];
  const muzzleGeo = new THREE.LatheGeometry(muzzlePts, 28);
  muzzleGeo.rotateX(Math.PI / 2);
  const mPos = muzzleGeo.attributes.position;
  for (let i = 0; i < mPos.count; i++) {
    const x = mPos.getX(i) * 1.10;
    let y = mPos.getY(i);
    const z = mPos.getZ(i);
    if (y > 0) y *= 0.18;
    else y *= 0.94;
    mPos.setXYZ(i, x, y, z);
  }
  muzzleGeo.computeVertexNormals();
  const muzzleMesh = new THREE.Mesh(muzzleGeo, creamMat);
  muzzleMesh.position.set(0, -0.052, 0.17);
  ctx.tagPartId(muzzleMesh, creamFacePartId);
  headPivot.add(muzzleMesh);

  // Fluffy flared cream-white cheek tufts sharing creamFacePartId so lower chin flows seamlessly into cheeks!
  const cheekGeo = createCheekTuftGeometry();
  for (let side = -1; side <= 1; side += 2) {
    const cheek = new THREE.Mesh(cheekGeo, creamMat);
    cheek.scale.set(side, 1, 1);
    cheek.position.set(side * 0.21, -0.11, 0.10);
    cheek.rotation.y = side * -0.35;
    cheek.rotation.z = side * -0.14;
    ctx.tagPartId(cheek, creamFacePartId);
    headPivot.add(cheek);
  }

  // Glossy-matte dark round button nose right at snout tip
  const noseGeo = new THREE.SphereGeometry(0.068, 14, 12);
  noseGeo.scale(1.08, 0.88, 1.0);
  const noseMesh = new THREE.Mesh(noseGeo, inkDarkMat);
  noseMesh.position.set(0, -0.045, 0.59);
  ctx.tagPartId(noseMesh);
  headPivot.add(noseMesh);

  // Big Expressive Triangular Ears (orange shell + dark-brown tip cap + cream inner triangle!)
  const earGroups: THREE.Group[] = [];
  const earBaseGeo = createEarLayerGeometry(0.30, 0.48, 0.085, 0.0, 0.72);
  const earTipGeo = createEarLayerGeometry(0.305, 0.485, 0.088, 0.67, 1.0);
  const earInnerGeo = createEarLayerGeometry(0.18, 0.33, 0.04, 0.04, 0.88);

  for (let side = -1; side <= 1; side += 2) {
    const earG = new THREE.Group();
    earG.position.set(side * 0.19, 0.22, -0.02);
    earG.rotation.z = side * -0.24;
    earG.rotation.y = side * 0.16;
    earG.rotation.x = 0.08;

    const earLower = new THREE.Mesh(earBaseGeo, furMat);
    ctx.tagPartId(earLower);
    earG.add(earLower);

    const earTip = new THREE.Mesh(earTipGeo, darkTipMat);
    ctx.tagPartId(earTip);
    earG.add(earTip);

    const earInner = new THREE.Mesh(earInnerGeo, creamMat);
    earInner.position.set(0, 0.035, 0.052);
    ctx.tagPartId(earInner);
    earG.add(earInner);

    headPivot.add(earG);
    earGroups.push(earG);
  }

  // --- EXPRESSIVE EYES: Delicate thin closed sleeping arcs (ref_09..11) vs Wide open eyes (ref_12) ---
  const sleepEyesGroup = new THREE.Group();
  headPivot.add(sleepEyesGroup);

  const sleepLashMat = ctx.createPencilMaterial({
    baseColor: PALETTE.inkDark,
    shadowColor: '#16110e',
    tierIndex: 1,
    alwaysColored: true,
    surfacePattern: 'none',
    hatchStrength: 0.14,
    grainStrength: 0.12,
    outlineWeight: 0.35,
  });

  for (let side = -1; side <= 1; side += 2) {
    const arcCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.078, 0.014, -0.008),
      new THREE.Vector3(0.0, -0.020, 0.022),
      new THREE.Vector3(0.078, 0.014, -0.008),
    ]);
    const arcGeo = new THREE.TubeGeometry(arcCurve, 14, 0.0085, 8, false);
    const arcMesh = new THREE.Mesh(arcGeo, sleepLashMat);
    arcMesh.position.set(side * 0.155, 0.068, 0.282);
    arcMesh.rotation.y = side * 0.36;
    ctx.tagPartId(arcMesh);
    sleepEyesGroup.add(arcMesh);
  }

  const openEyesGroup = new THREE.Group();
  headPivot.add(openEyesGroup);

  const eyePupilPivots: THREE.Group[] = [];
  for (let side = -1; side <= 1; side += 2) {
    const eyeSocket = new THREE.Group();
    eyeSocket.position.set(side * 0.155, 0.085, 0.255);
    eyeSocket.rotation.y = side * 0.32;

    // Bright white sclera dome (subtle clean rim around large dark pupil)
    const scleraGeo = new THREE.SphereGeometry(0.084, 14, 12);
    scleraGeo.scale(1.0, 1.04, 0.72);
    const scleraMesh = new THREE.Mesh(scleraGeo, eyeWhiteMat);
    ctx.tagPartId(scleraMesh);
    eyeSocket.add(scleraMesh);

    // Swiveling pupil + catchlight pivot
    const pupilPivot = new THREE.Group();
    eyeSocket.add(pupilPivot);

    const pupilGeo = new THREE.SphereGeometry(0.066, 14, 12);
    pupilGeo.scale(1.0, 1.04, 0.56);
    const pupilMesh = new THREE.Mesh(pupilGeo, inkDarkMat);
    pupilMesh.position.set(0, 0, 0.036);
    ctx.tagPartId(pupilMesh);
    pupilPivot.add(pupilMesh);

    const glintGeo = new THREE.SphereGeometry(0.020, 8, 8);
    const glintMesh = new THREE.Mesh(glintGeo, eyeWhiteMat);
    glintMesh.position.set(-0.022, 0.026, 0.068);
    pupilPivot.add(glintMesh);

    openEyesGroup.add(eyeSocket);
    eyePupilPivots.push(pupilPivot);
  }

  // =========================================================================
  // 4. ARTICULATED 5-SEGMENT HERO FLUFFY TAIL + JAGGED FUR TUFTS + WHITE TIP
  // =========================================================================
  const tailPivots: THREE.Group[] = [];
  const tailSpec = [
    { len: 0.34, r0: 0.20, rMid: 0.255, r1: 0.245, mat: furMat, tufts: 1 },
    { len: 0.36, r0: 0.245, rMid: 0.260, r1: 0.235, mat: furMat, tufts: 2 },
    { len: 0.36, r0: 0.235, rMid: 0.225, r1: 0.190, mat: furMat, tufts: 2 },
    { len: 0.32, r0: 0.190, rMid: 0.175, r1: 0.145, mat: furMat, tufts: 0 },
    // Narrower proximal base (0.125 < 0.145) sockets cleanly inside Seg 3 so ZERO white notch ever pokes out the side!
    { len: 0.44, r0: 0.125, rMid: 0.128, r1: 0.012, mat: creamMat, tufts: 0 },
  ];

  const tailRoot = new THREE.Group();
  tailRoot.position.set(-0.34, 0.19, 0.0);
  root.add(tailRoot);

  let parentNode: THREE.Object3D = tailRoot;
  const furTuftGeoLarge = createFurTuftGeometry(0.24, 0.13, 0.08);
  const furTuftGeoSmall = createFurTuftGeometry(0.16, 0.09, 0.065);
  // Share one unified partId across the 4 orange tail lobes + smooth joint spheres so silhouette is 100% notch-free!
  const orangeTailPartId = ctx.allocatePartId();

  for (let i = 0; i < tailSpec.length; i++) {
    const spec = tailSpec[i];
    const segPivot = new THREE.Group();
    if (i > 0) {
      // Deep overlap (0.74) + smooth joint cushion sphere guarantees zero left-edge convex notches in hero_12!
      segPivot.position.set(-tailSpec[i - 1].len * (i === 4 ? 0.80 : 0.74), 0, 0);
    }
    parentNode.add(segPivot);
    tailPivots.push(segPivot);

    // Seamless rounded orange joint bridge at pivots 1..3 (completely eliminates left-edge bite notches!)
    if (i > 0 && i < 4) {
      const jointGeo = new THREE.SphereGeometry(spec.r0 * 1.02, 16, 14);
      jointGeo.scale(1.0, 0.80, 0.94);
      const jointMesh = new THREE.Mesh(jointGeo, furMat);
      ctx.tagPartId(jointMesh, orangeTailPartId);
      segPivot.add(jointMesh);
    }

    const segGeo = createTailSegmentGeometry(
      spec.len * (i === 4 ? 1.16 : 1.24),
      spec.r0,
      spec.rMid,
      spec.r1,
      i === 4 ? 0.84 : 0.78,
      i === 4 ? 0.88 : 0.94,
      20,
      16,
      false,
    );
    const segMesh = new THREE.Mesh(segGeo, spec.mat);
    if (i < 4) {
      ctx.tagPartId(segMesh, orangeTailPartId);
    } else {
      ctx.tagPartId(segMesh);
    }
    segPivot.add(segMesh);

    // Jagged dorsal fur tuft spikes along upper ridge (iconic silhouette in ref_10 & ref_11!)
    if (spec.tufts > 0) {
      for (let t = 0; t < spec.tufts; t++) {
        const tuft = new THREE.Mesh(t === 0 ? furTuftGeoLarge : furTuftGeoSmall, furMat);
        const frac = (t + 0.45) / spec.tufts;
        tuft.position.set(-spec.len * frac, spec.rMid * 0.68, (t % 2 === 0 ? -0.02 : 0.03));
        // Point tufts gracefully back toward body (+X) and up (+Y) like ref_10
        tuft.rotation.z = 0.22 - i * 0.06;
        ctx.tagPartId(tuft);
        segPivot.add(tuft);
      }
    }

    parentNode = segPivot;
  }

  // =========================================================================
  // 5. ANIMATION UPDATE (100% deterministic from AnimationState!)
  // =========================================================================
  function update(state: AnimationState): void {
    const wake = clamp(state.foxWake, 0, 1);
    const lookUp = clamp(state.foxLookUp, 0, 1);
    const flick = clamp(state.foxTailFlick, -1.2, 1.35);

    // Cozy sleeping breathing cycle (loops seamlessly over 36s since 2*PI*9/36 = 1.5708 rad/s)
    const breathPhase = (state.t / 36.0) * Math.PI * 2 * 9.0;
    const breath = Math.sin(breathPhase) * (1 - wake * 0.65);

    // Subtle body breathing & alert perk
    bodyGroup.scale.set(1 + breath * 0.018, 1 + breath * 0.028 + wake * 0.05, 1 + breath * 0.016);
    bodyGroup.position.y = wake * 0.03;

    // Front paws: tucked neatly under chin while sleeping -> nestled cozily forward onto terrace lip when awake (ref_12!)
    pawsGroup.position.set(
      0.30 - wake * 0.08,
      0.065 + wake * 0.015,
      0.14 + wake * 0.17,
    );
    pawsGroup.rotation.y = -0.42 - wake * 0.14;
    pawPairs[0].rotation.x = 0.04 + wake * 0.08;
    pawPairs[1].rotation.x = 0.04 + wake * 0.08;

    // Head pose: curled peacefully on terrace -> lifted wide-eyed gazing UP at launched orb (ref_12!)
    headPivot.position.set(
      0.26 - wake * 0.05,
      0.32 + wake * 0.25 + breath * 0.014,
      0.20 - wake * 0.03,
    );
    // Resting yaw faces front-left toward camera & tail; when looking up turns slightly left toward orb flight
    headPivot.rotation.y = -0.58 - wake * 0.18 - lookUp * 0.16;
    headPivot.rotation.x = 0.18 * (1 - wake) - wake * 0.16 - lookUp * 0.34;
    headPivot.rotation.z = 0.06 * (1 - wake) + wake * 0.10;

    // Ears perk up eagerly on wake
    for (let i = 0; i < earGroups.length; i++) {
      const side = i === 0 ? -1 : 1;
      earGroups[i].rotation.z = side * (-0.26 + wake * 0.08);
      earGroups[i].rotation.x = 0.12 - wake * 0.16 - lookUp * 0.08;
    }

    // Expressive eyes: crisp snap from closed sleeping crescent arcs (ref_09..11) -> wide bright eyes (ref_12!)
    const openAmount = smoothstep(0.22, 0.55, wake);
    const closedAmount = 1 - smoothstep(0.18, 0.45, wake);

    sleepEyesGroup.visible = closedAmount > 0.02;
    sleepEyesGroup.scale.set(1, Math.max(0.05, closedAmount), 1);

    openEyesGroup.visible = openAmount > 0.02;
    openEyesGroup.scale.set(1, Math.max(0.05, openAmount), 1);

    // Pupils look UP and slightly LEFT toward launched orb (ref_12)
    for (const pp of eyePupilPivots) {
      pp.rotation.x = -0.18 - lookUp * 0.38;
      pp.rotation.y = -0.10 - lookUp * 0.22;
    }

    // 5-Segment Hero Fluffy Tail:
    //   flick < 0 (-0.14): orb compresses middle of tail gently into track (ref_10)
    //   flick 0..0.82 (with wake=0, ref_11!): outer segments & white tip curl UP around orb like a scoop!
    //   flick -> 1.0 (with wake->1, ref_12!): whole tail whips rapidly UP into a tall proud vertical plume!
    // Remember: negative rotation.z lifts a -X tail UPWARD toward +Y!
    const compress = clamp(-flick / 0.14, 0, 1);
    const whip = clamp(flick, 0, 1.25);

    // Stage A (scoop curl around orb at ref_11, t=11.0 where flick~0.80 & wake=0)
    // Stage B (full vertical whip plume at ref_12, t=12.0 where flick=1.0 & wake=1.0)
    const scoopAmt = smoothstep(0.0, 0.78, whip) * (1 - smoothstep(0.30, 0.85, wake));
    const erectAmt = Math.max(smoothstep(0.84, 1.0, whip), smoothstep(0.25, 0.85, wake) * smoothstep(0.2, 0.7, whip));

    // Slight vertical seat adjustment so erect tail stays cleanly above Tier 2 soil
    tailRoot.position.set(
      -0.34 + erectAmt * 0.10,
      0.19 - compress * 0.035 + erectAmt * 0.08 + scoopAmt * 0.02,
      0.0 + erectAmt * 0.04,
    );

    if (whip > 0.001) {
      const overshoot = Math.max(0, whip - 1.0);
      // Blend gracefully from ref_11 scoop-curl (low base + strongly curled-up white tip!) into ref_12 vertical plume!
      const idleWave = breath * 0.018;
      const scoopZ0 = -0.14 + idleWave;
      const scoopZ1 = -0.10;
      const scoopZ2 = -0.22;
      const scoopZ3 = -0.52;
      const scoopZ4 = -0.88; // Cream white tip curls adorably up around orb (ref_11!)

      // Distribute vertical plume bend smoothly across segments 0..3 for a silky-smooth notch-free silhouette!
      const erectZ0 = -(1.04 + overshoot * 0.16);
      const erectZ1 = -(0.24 + overshoot * 0.08);
      const erectZ2 = -0.14 + 0.04 * Math.sin(state.t * 4.0);
      const erectZ3 = -0.06;
      const erectZ4 = -0.02;

      tailPivots[0].rotation.z = THREE.MathUtils.lerp(scoopZ0 * scoopAmt, erectZ0, erectAmt);
      tailPivots[1].rotation.z = THREE.MathUtils.lerp(scoopZ1 * scoopAmt, erectZ1, erectAmt);
      tailPivots[2].rotation.z = THREE.MathUtils.lerp(scoopZ2 * scoopAmt, erectZ2, erectAmt);
      tailPivots[3].rotation.z = THREE.MathUtils.lerp(scoopZ3 * scoopAmt, erectZ3, erectAmt);
      tailPivots[4].rotation.z = THREE.MathUtils.lerp(scoopZ4 * scoopAmt, erectZ4, erectAmt);
      tailPivots[0].rotation.y = 0.06 * erectAmt;
    } else {
      // Flat along track (0) or softly compressed pillow under orb (ref_10)
      const idleWave = breath * 0.022;
      tailPivots[0].rotation.z = 0.05 * compress + idleWave;
      tailPivots[1].rotation.z = 0.07 * compress - idleWave * 0.5;
      tailPivots[2].rotation.z = -0.10 * compress;
      tailPivots[3].rotation.z = -0.24 * compress - 0.03;
      tailPivots[4].rotation.z = -0.42 * compress - 0.05;
      tailPivots[0].rotation.y = 0;
    }
  }

  return { group: root, update };
}
