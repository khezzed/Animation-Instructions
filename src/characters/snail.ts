import * as THREE from 'three';
import { ANCHORS, PALETTE, TRACK_WAYPOINTS } from '../constants';
import type { AnimationState, BuildContext, SceneModuleHandle } from '../types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Helper: build a smooth, rounded, closed-end concave spiral marble trough lofted directly along
 * TRACK_WAYPOINTS.snailSpiralChute (centripetal, 0.5).
 * Inner wall tucks smoothly downward into the plump rounded purple shell dome (ZERO pointy polygonal horn!),
 * while the outer lip swells softly into the iconic raised pale-lavender spiral rim (ref_28, ref_29, ref_32!).
 */
function createSpiralChuteGeometries(curve: THREE.CatmullRomCurve3): {
  bedGeo: THREE.BufferGeometry;
  outerLipCurve: THREE.CatmullRomCurve3;
} {
  const segments = 56;
  // Smooth closed cross-section in (s along outer-normal right, h along +Y):
  // Inner side (s < 0) curves gently DOWN into the plump shell dome — zero protruding wing or horn!
  const profile: [number, number][] = [
    [-0.18, -0.05],  // Inner tuck nestled cleanly inside plump purple shell dome
    [-0.15, 0.01],   // Soft inner shoulder
    [-0.08, -0.005], // Inner floor curve
    [0.0, -0.015],   // Exact orb centerline bed (matches TRACK_WAYPOINTS.snailSpiralChute!)
    [0.12, -0.002],  // Outer floor curve
    [0.24, 0.055],   // Outer trough cheek
    [0.31, 0.135],   // Outer raised lip top inner
    [0.37, 0.132],   // Outer raised lip top outer
    [0.38, 0.030],   // Outer rounded skirt
    [0.24, -0.14],   // Underside curving back smoothly into shell
    [-0.14, -0.14],  // Underside inner anchor
  ];
  const profLen = profile.length;
  const worldUp = new THREE.Vector3(0, 1, 0);

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const outerLipPts: THREE.Vector3[] = [];

  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const right = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    curve.getPoint(u, pt);
    curve.getTangent(u, tan);

    right.crossVectors(tan, worldUp);
    if (right.lengthSq() < 1e-5) {
      right.set(0, 0, 1);
    } else {
      right.normalize();
    }

    // Smooth start taper (u < 0.09) and clean bottom exit lift (u > 0.78) so underside skirt never forms a V-notch!
    const startEase = smoothstep(0.0, 0.09, u);
    const exitEase = smoothstep(0.76, 1.0, u);
    const widthScale = THREE.MathUtils.lerp(0.62, 1.0, startEase);
    const lipScale =
      THREE.MathUtils.lerp(0.45, 1.0, startEase) * (1 - 0.38 * smoothstep(0.84, 1.0, u));

    if (i % 2 === 0 || i === segments) {
      outerLipPts.push(
        new THREE.Vector3(
          pt.x + right.x * (0.34 * widthScale),
          pt.y + 0.128 * lipScale,
          pt.z + right.z * (0.34 * widthScale),
        ),
      );
    }

    for (let j = 0; j < profLen; j++) {
      const [s, h] = profile[j];
      const effS = s * widthScale;
      let effH = h > 0.04 ? h * lipScale : h;
      if (effH < -0.04) {
        // Lift underside skirt smoothly flush near bottom exit onto Tier 7 (eliminates triangular exit notch!)
        effH = THREE.MathUtils.lerp(effH, -0.055, exitEase);
      }
      positions.push(pt.x + right.x * effS, pt.y + effH, pt.z + right.z * effS);
      uvs.push(u * 4.0, j / (profLen - 1));
    }
  }

  for (let i = 0; i < segments; i++) {
    const rowA = i * profLen;
    const rowB = (i + 1) * profLen;
    for (let j = 0; j < profLen; j++) {
      const jNext = (j + 1) % profLen;
      const a = rowA + j;
      const b = rowB + j;
      const c = rowB + jNext;
      const d = rowA + jNext;
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  // Cap both ends cleanly with center fan vertices so zero open polygonal edges ever show
  const startCenterIdx = positions.length / 3;
  curve.getPoint(0, pt);
  positions.push(pt.x, pt.y - 0.03, pt.z);
  uvs.push(0, 0.5);
  for (let j = 0; j < profLen; j++) {
    const jNext = (j + 1) % profLen;
    indices.push(startCenterIdx, j, jNext);
  }

  const endCenterIdx = positions.length / 3;
  curve.getPoint(1, pt);
  positions.push(pt.x, pt.y - 0.03, pt.z);
  uvs.push(4.0, 0.5);
  const lastRow = segments * profLen;
  for (let j = 0; j < profLen; j++) {
    const jNext = (j + 1) % profLen;
    indices.push(endCenterIdx, lastRow + jNext, lastRow + j);
  }

  const bedGeo = new THREE.BufferGeometry();
  bedGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  bedGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  bedGeo.setIndex(indices);
  bedGeo.computeVertexNormals();

  return {
    bedGeo,
    outerLipCurve: new THREE.CatmullRomCurve3(outerLipPts),
  };
}

/**
 * Helper: plump, smooth, organically ribbed rounded purple snail shell dome (ref_28, ref_29, ref_32).
 * Completely eliminates jagged bottom skirt notches and sharp carved shelves by sitting cleanly
 * on Tier 7 with a smooth rounded underside and gentle organic cosine clearance beneath the chute!
 */
function createSnailShellBaseGeometry(chuteCurve: THREE.CatmullRomCurve3): THREE.BufferGeometry {
  const chuteSamples = chuteCurve.getPoints(44);
  const geo = new THREE.SphereGeometry(0.70, 36, 28);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const ox = pos.getX(i);
    const oy = pos.getY(i);
    const oz = pos.getZ(i);

    const ang = Math.atan2(oz, ox);
    const heightFrac = clamp((oy + 0.70) / 1.40, 0, 1);

    // Subtle soft curved growth-ridge undulations around plump belly (pure sculpted relief, zero spiky notches!)
    const bellyBand = Math.sin(heightFrac * Math.PI);
    const flute = 1.0 + 0.028 * Math.sin(ang * 8.0 + 0.5) * bellyBand;

    // Lush plump storybook dome resting firmly on Tier 7 violet terrace, tapering gently upward
    const radialScale = THREE.MathUtils.lerp(1.10, 0.84, Math.pow(heightFrac, 1.35)) * flute;
    let x = ox * radialScale + 0.10;
    let z = oz * radialScale * 0.92 - 0.12;
    let y = (oy + 0.70) * 0.94; // spans smoothly from 0.0 .. 1.316

    // Smooth softly-rounded flat bottom resting cleanly on Tier 7 terrace (NEVER jagged!)
    if (y < 0.14) {
      const t = y / 0.14;
      y = -0.02 + 0.16 * Math.pow(t, 0.78);
    }

    // Soft cosine depression strictly around upper spiral chute centerline (y > 0.30 so bottom skirt stays 100% smooth!)
    if (y > 0.30) {
      let minDrop = 0;
      for (let s = 0; s < chuteSamples.length; s++) {
        const cp = chuteSamples[s];
        const dHoriz = Math.hypot(x - cp.x, z - cp.z);
        if (dHoriz < 0.30 && y > cp.y - 0.09) {
          const w = 1 - smoothstep(0.08, 0.30, dHoriz);
          const neededDrop = (y - (cp.y - 0.09)) * w;
          if (neededDrop > minDrop) minDrop = neededDrop;
        }
      }
      y -= minDrop;
    }

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper: sculpted plump rounded whorl ring for the snail's protruding conical turret spire (ref_28, ref_29, ref_32).
 */
function createTurretWhorlGeometry(radiusBottom: number, radiusTop: number, height: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const baseR = THREE.MathUtils.lerp(radiusBottom, radiusTop, u);
    const bulge = Math.sin(u * Math.PI) * (radiusBottom * 0.20);
    pts.push(new THREE.Vector2(Math.max(0.01, baseR + bulge), u * height));
  }
  const geo = new THREE.LatheGeometry(pts, 20);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Build Tier 7 Giant Purple Snail (Pass 2 Polished, ref_28, ref_29, ref_32, ref_33).
 * - Smooth plump rounded purple dome shell resting cleanly on Tier 7 (ZERO polygonal horn, ZERO jagged skirt notches!)
 * - 6-whorl protruding conical turret spire rising behind the dome crown
 * - Closed-end smooth concave spiral marble chute + pale-lavender outer lip built directly from TRACK_WAYPOINTS.snailSpiralChute
 * - Long lavender neck w/ delicate flush purple-ink creases (ZERO protruding black staples!), smiling head,
 *   mouth tentacles, and tall goofy swiveling eye-stalks tracking orb & launch streak!
 */
export function buildSnail(ctx: BuildContext): SceneModuleHandle {
  const root = new THREE.Group();
  root.name = 'HeroSnail';
  root.position.copy(ANCHORS.snailPos);

  const shellPurpleMat = ctx.createPencilMaterial({
    baseColor: PALETTE.snailPurple,
    shadowColor: PALETTE.snailDarkPurple,
    tierIndex: 6,
    colorGroup: 'snail',
    surfacePattern: 'fur',
    hatchScale: 1.3,
    hatchStrength: 0.76,
    grainStrength: 0.56,
  });

  const shellDeepMat = ctx.createPencilMaterial({
    baseColor: '#865fb4',
    shadowColor: '#56347d',
    tierIndex: 6,
    colorGroup: 'snail',
    surfacePattern: 'fur',
    hatchScale: 1.38,
    hatchStrength: 0.78,
    grainStrength: 0.54,
  });

  const grooveFloorMat = ctx.createPencilMaterial({
    baseColor: '#bc9cdd',
    shadowColor: '#8763b0',
    tierIndex: 6,
    colorGroup: 'snail',
    surfacePattern: 'none',
    hatchScale: 1.2,
    hatchStrength: 0.55,
    grainStrength: 0.45,
  });

  const grooveRimMat = ctx.createPencilMaterial({
    baseColor: PALETTE.snailGrooveRim,
    shadowColor: '#a88cc7',
    tierIndex: 6,
    colorGroup: 'snail',
    surfacePattern: 'none',
    hatchScale: 1.15,
    hatchStrength: 0.38,
    grainStrength: 0.36,
  });

  const bodyLavenderMat = ctx.createPencilMaterial({
    baseColor: '#b99ad8',
    shadowColor: '#8361ad',
    tierIndex: 6,
    colorGroup: 'snail',
    surfacePattern: 'none',
    hatchScale: 1.25,
    hatchStrength: 0.62,
    grainStrength: 0.48,
  });

  // Crisp delicate deep-plum ink crease material for flush neck lines & lower-dome shell growth ticks (ref_28!)
  const softCreaseMat = ctx.createPencilMaterial({
    baseColor: '#382052',
    shadowColor: '#211133',
    tierIndex: 6,
    colorGroup: 'snail',
    surfacePattern: 'none',
    hatchStrength: 0.16,
    grainStrength: 0.14,
    outlineWeight: 0.30,
  });

  const eyeWhiteMat = ctx.createPencilMaterial({
    baseColor: '#faf6ec',
    shadowColor: '#e2dac9',
    tierIndex: 6,
    alwaysColored: true,
    surfacePattern: 'none',
    hatchStrength: 0.14,
    grainStrength: 0.14,
  });

  const inkDarkMat = ctx.createPencilMaterial({
    baseColor: PALETTE.inkDark,
    shadowColor: '#17120e',
    tierIndex: 6,
    alwaysColored: true,
    surfacePattern: 'none',
    hatchStrength: 0.16,
    grainStrength: 0.14,
  });

  // =========================================================================
  // 1. SMOOTH SPIRAL MARBLE GROOVE / CHUTE (DIRECTLY FROM TRACK_WAYPOINTS.snailSpiralChute)
  // =========================================================================
  const localChutePts = TRACK_WAYPOINTS.snailSpiralChute.map((p) =>
    p.clone().sub(ANCHORS.snailPos),
  );
  const chuteCurve = new THREE.CatmullRomCurve3(localChutePts, false, 'centripetal', 0.5);
  const { bedGeo, outerLipCurve } = createSpiralChuteGeometries(chuteCurve);

  const chuteBedMesh = new THREE.Mesh(bedGeo, grooveFloorMat);
  ctx.tagPartId(chuteBedMesh);
  root.add(chuteBedMesh);

  // Iconic thick pale-lavender raised outer lip rail curving smoothly from crown to track!
  const outerLipGeo = new THREE.TubeGeometry(outerLipCurve, 48, 0.064, 12, false);
  const outerLipMesh = new THREE.Mesh(outerLipGeo, grooveRimMat);
  ctx.tagPartId(outerLipMesh);
  root.add(outerLipMesh);

  // Rounded pale-lavender end-cap bead sealing the top entry of the raised outer lip cleanly
  const topLipEnd = outerLipCurve.getPoint(0);
  const lipCapMesh = new THREE.Mesh(new THREE.SphereGeometry(0.064, 10, 10), grooveRimMat);
  lipCapMesh.position.copy(topLipEnd);
  ctx.tagPartId(lipCapMesh);
  root.add(lipCapMesh);

  // =========================================================================
  // 2. PLUMP ROUNDED PURPLE SHELL DOME + DELICATE FLUSH VERTICAL GROWTH TICKS (ref_28!)
  // =========================================================================
  const shellDomePartId = ctx.allocatePartId();
  const shellBaseGeo = createSnailShellBaseGeometry(chuteCurve);
  const shellBaseMesh = new THREE.Mesh(shellBaseGeo, shellPurpleMat);
  ctx.tagPartId(shellBaseMesh, shellDomePartId);
  root.add(shellBaseMesh);

  // Smooth high-res upper crown dome tucked cleanly inside back-right curve (eliminates upper-right facet corner!)
  const upperDomeGeo = new THREE.SphereGeometry(0.45, 32, 24);
  upperDomeGeo.scale(1.02, 1.02, 0.96);
  const upperDomeMesh = new THREE.Mesh(upperDomeGeo, shellPurpleMat);
  upperDomeMesh.position.set(0.14, 0.85, -0.20);
  ctx.tagPartId(upperDomeMesh, shellDomePartId);
  root.add(upperDomeMesh);

  // 4 delicate curved dark-plum vertical growth-ridge ticks nestled strictly flush on lower-front purple dome (y=0.24..0.52, ref_28!)
  const tickAngles = [Math.PI * 0.22, Math.PI * 0.38, Math.PI * 0.56, Math.PI * 0.74];
  for (let i = 0; i < tickAngles.length; i++) {
    const a = tickAngles[i];
    // Evaluate exact outer belly radius of shellBaseGeo at height y ~ 0.25..0.50 (heightFrac ~ 0.2..0.4 -> radialScale ~ 1.04)
    const y0 = 0.22 + (i % 2) * 0.04;
    const yMid = y0 + 0.13;
    const y1 = y0 + 0.25;
    const sampleDomePt = (yVal: number): THREE.Vector3 => {
      const oy = yVal / 0.94 - 0.70;
      const hF = clamp((oy + 0.70) / 1.40, 0, 1);
      const rHorizSphere = Math.sqrt(Math.max(0.01, 0.70 * 0.70 - oy * oy));
      const bellyBand = Math.sin(hF * Math.PI);
      const angWorld = a;
      const flute = 1.0 + 0.028 * Math.sin(angWorld * 8.0 + 0.5) * bellyBand;
      const radialScale = THREE.MathUtils.lerp(1.10, 0.84, Math.pow(hF, 1.35)) * flute;
      const x = Math.cos(angWorld) * rHorizSphere * radialScale + 0.10;
      const z = Math.sin(angWorld) * rHorizSphere * radialScale * 0.92 - 0.12;
      // Nudge just 0.004 outward along XZ normal so stroke reads crisply on front dome without ever protruding!
      return new THREE.Vector3(x + Math.cos(angWorld) * 0.005, yVal, z + Math.sin(angWorld) * 0.005);
    };
    const tickCurve = new THREE.CatmullRomCurve3([
      sampleDomePt(y0),
      sampleDomePt(yMid),
      sampleDomePt(y1),
    ]);
    const tickGeo = new THREE.TubeGeometry(tickCurve, 10, 0.006, 6, false);
    const tickMesh = new THREE.Mesh(tickGeo, softCreaseMat);
    ctx.tagPartId(tickMesh);
    root.add(tickMesh);
  }

  // =========================================================================
  // 3. PROTRUDING SEGMENTED CONICAL TURRET SPIRE (ref_28, ref_29, ref_32!)
  // =========================================================================
  const turretGroup = new THREE.Group();
  turretGroup.position.set(0.28, 0.88, -0.22);
  turretGroup.rotation.z = -0.14;
  turretGroup.rotation.x = -0.06;
  root.add(turretGroup);

  const whorlSpecs = [
    { y: 0.00, rB: 0.245, rT: 0.215, h: 0.15 },
    { y: 0.13, rB: 0.215, rT: 0.185, h: 0.15 },
    { y: 0.26, rB: 0.185, rT: 0.155, h: 0.15 },
    { y: 0.39, rB: 0.155, rT: 0.122, h: 0.14 },
    { y: 0.51, rB: 0.122, rT: 0.098, h: 0.14 },
    { y: 0.63, rB: 0.098, rT: 0.138, h: 0.15 },
  ];
  for (let i = 0; i < whorlSpecs.length; i++) {
    const w = whorlSpecs[i];
    const wGeo = createTurretWhorlGeometry(w.rB, w.rT, w.h);
    const wMesh = new THREE.Mesh(wGeo, i % 2 === 0 ? shellPurpleMat : shellDeepMat);
    wMesh.position.y = w.y;
    ctx.tagPartId(wMesh);
    turretGroup.add(wMesh);
  }

  const capGeo = new THREE.CylinderGeometry(0.148, 0.138, 0.045, 18);
  const capMesh = new THREE.Mesh(capGeo, grooveRimMat);
  capMesh.position.y = 0.79;
  ctx.tagPartId(capMesh);
  turretGroup.add(capMesh);

  // =========================================================================
  // 4. LONG GRACEFUL NECK w/ SUBTLE FLUSH CREASES, GOOFY HEAD & TALL EYE-STALKS
  // =========================================================================
  const localHeadPos = ANCHORS.snailHeadPos.clone().sub(ANCHORS.snailPos);

  const footGeo = new THREE.SphereGeometry(0.50, 22, 14);
  footGeo.scale(1.48, 0.36, 0.96);
  const footMesh = new THREE.Mesh(footGeo, bodyLavenderMat);
  footMesh.position.set(-0.10, 0.11, -0.14);
  ctx.tagPartId(footMesh);
  root.add(footMesh);

  const neckCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.34, 0.24, -0.24),
    new THREE.Vector3(-0.68, 0.38, -0.28),
    new THREE.Vector3(-1.02, 0.60, -0.26),
    new THREE.Vector3(localHeadPos.x + 0.08, localHeadPos.y - 0.08, localHeadPos.z),
  ]);
  const neckPartId = ctx.allocatePartId();
  const neckGeo = new THREE.TubeGeometry(neckCurve, 24, 0.145, 16, false);
  const neckMesh = new THREE.Mesh(neckGeo, bodyLavenderMat);
  ctx.tagPartId(neckMesh, neckPartId);
  root.add(neckMesh);

  // 3 crisp delicate flush deep-plum neck crease lines hugging upper neck curve (ref_28!)
  for (let c = 0; c < 3; c++) {
    const u = 0.28 + c * 0.20;
    const p = neckCurve.getPoint(u);
    const t = neckCurve.getTangent(u);
    const bandGeo = new THREE.TorusGeometry(0.146, 0.0058, 6, 14, Math.PI * 0.62);
    const bandMesh = new THREE.Mesh(bandGeo, softCreaseMat);
    bandMesh.position.copy(p);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), t);
    bandMesh.quaternion.copy(q);
    bandMesh.rotateZ(Math.PI * 0.12);
    ctx.tagPartId(bandMesh);
    root.add(bandMesh);
  }

  // Articulated Goofy Head Pivot at ANCHORS.snailHeadPos!
  const headPivot = new THREE.Group();
  headPivot.position.copy(localHeadPos);
  headPivot.rotation.y = -0.62;
  root.add(headPivot);

  const headGeo = new THREE.SphereGeometry(0.235, 20, 16);
  headGeo.scale(1.06, 0.94, 1.12);
  const headMesh = new THREE.Mesh(headGeo, bodyLavenderMat);
  ctx.tagPartId(headMesh);
  headPivot.add(headMesh);

  // Cheerful slim curved dark-ink grin across lower front of face (ref_28, ref_29, ref_32!)
  const smileCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.13, -0.055, 0.195),
    new THREE.Vector3(-0.04, -0.102, 0.246),
    new THREE.Vector3(0.08, -0.092, 0.236),
    new THREE.Vector3(0.15, -0.045, 0.185),
  ]);
  const smileGeo = new THREE.TubeGeometry(smileCurve, 14, 0.010, 6, false);
  const smileMesh = new THREE.Mesh(smileGeo, inkDarkMat);
  ctx.tagPartId(smileMesh);
  headPivot.add(smileMesh);

  // Two cute stubby front mouth tentacles poking forward-left (ref_28, ref_29, ref_32!)
  for (let side = -1; side <= 1; side += 2) {
    const tentGeo = new THREE.CapsuleGeometry(0.032, 0.085, 6, 10);
    tentGeo.rotateX(Math.PI * 0.44);
    const tentMesh = new THREE.Mesh(tentGeo, grooveRimMat);
    tentMesh.position.set(side * 0.095, -0.055, 0.245);
    tentMesh.rotation.y = side * 0.34;
    ctx.tagPartId(tentMesh);
    headPivot.add(tentMesh);
  }

  // --- TWO TALL UPRIGHT GOOFY EYE-STALKS + HUGE ROUND WHITE EYEBALLS & TRACKING PUPILS ---
  interface SnailEyeRig {
    stalkPivot: THREE.Group;
    eyeballPivot: THREE.Group;
    baseTiltZ: number;
    side: number;
  }
  const eyeStalks: SnailEyeRig[] = [];

  for (let side = -1; side <= 1; side += 2) {
    const stalkPivot = new THREE.Group();
    stalkPivot.position.set(side * 0.095, 0.155, 0.04);
    const baseTiltZ = side * -0.16;
    stalkPivot.rotation.z = baseTiltZ;
    headPivot.add(stalkPivot);

    const stalkLen = side < 0 ? 0.42 : 0.38;
    const stalkGeo = new THREE.CylinderGeometry(0.038, 0.052, stalkLen, 14);
    const stalkMesh = new THREE.Mesh(stalkGeo, bodyLavenderMat);
    stalkMesh.position.y = stalkLen * 0.5;
    ctx.tagPartId(stalkMesh);
    stalkPivot.add(stalkMesh);

    const eyeballPivot = new THREE.Group();
    eyeballPivot.position.set(0, stalkLen + 0.11, 0);
    stalkPivot.add(eyeballPivot);

    const cupGeo = new THREE.SphereGeometry(0.188, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62);
    cupGeo.rotateX(-Math.PI * 0.5);
    const cupMesh = new THREE.Mesh(cupGeo, shellPurpleMat);
    ctx.tagPartId(cupMesh);
    eyeballPivot.add(cupMesh);

    const ballGeo = new THREE.SphereGeometry(0.172, 20, 16);
    const ballMesh = new THREE.Mesh(ballGeo, eyeWhiteMat);
    ctx.tagPartId(ballMesh);
    eyeballPivot.add(ballMesh);

    const pupilGeo = new THREE.SphereGeometry(0.078, 14, 12);
    pupilGeo.scale(1.0, 1.0, 0.48);
    const pupilMesh = new THREE.Mesh(pupilGeo, inkDarkMat);
    pupilMesh.position.set(0, 0.005, 0.152);
    ctx.tagPartId(pupilMesh);
    eyeballPivot.add(pupilMesh);

    const glintGeo = new THREE.SphereGeometry(0.024, 8, 8);
    const glintMesh = new THREE.Mesh(glintGeo, eyeWhiteMat);
    glintMesh.position.set(-0.026, 0.028, 0.184);
    eyeballPivot.add(glintMesh);

    eyeStalks.push({ stalkPivot, eyeballPivot, baseTiltZ, side });
  }

  const tmpTargetWorld = new THREE.Vector3();
  const tmpTargetLocal = new THREE.Vector3();
  const launchWatchTarget = new THREE.Vector3(
    ANCHORS.seesawDishRest.x,
    ANCHORS.gantryTopY + 1.4,
    ANCHORS.seesawDishRest.z,
  );

  // =========================================================================
  // 5. ANIMATION UPDATE (Swiveling goofy eye-stalks tracking orb & rainbow launch!)
  // =========================================================================
  function update(state: AnimationState): void {
    const eyeTrack = clamp(state.snailEyeTrack, 0, 1);
    const launchProgress = clamp(state.launchStreakProgress, 0, 1);

    const phase6 = (state.t / 36.0) * Math.PI * 2 * 6.0;
    const phase9 = (state.t / 36.0) * Math.PI * 2 * 9.0;
    const idleBob = Math.sin(phase6) * 0.022;

    headPivot.position.set(localHeadPos.x, localHeadPos.y + idleBob, localHeadPos.z);
    headPivot.rotation.z = Math.sin(phase6) * 0.045;
    headPivot.rotation.x = -launchProgress * 0.18;

    let desiredYaw = 0.18;
    let desiredPitch = -0.05;

    if (launchProgress > 0.02) {
      tmpTargetWorld.copy(launchWatchTarget);
      tmpTargetLocal.copy(tmpTargetWorld);
      headPivot.worldToLocal(tmpTargetLocal);
      const dx = tmpTargetLocal.x;
      const dy = tmpTargetLocal.y - 0.52;
      const dz = Math.max(0.25, tmpTargetLocal.z);
      const w = smoothstep(0.02, 0.35, launchProgress);
      desiredYaw = THREE.MathUtils.lerp(desiredYaw, clamp(Math.atan2(dx, dz), -0.85, 0.85), w);
      desiredPitch = THREE.MathUtils.lerp(desiredPitch, clamp(-Math.atan2(dy, Math.hypot(dx, dz)), -0.75, 0.45), w);
    } else if (eyeTrack > 0.02 && state.orbVisible) {
      tmpTargetLocal.copy(state.orbPos);
      headPivot.worldToLocal(tmpTargetLocal);
      const dx = tmpTargetLocal.x;
      const dy = tmpTargetLocal.y - 0.52;
      const dz = tmpTargetLocal.z - 0.04;
      const rawYaw = Math.atan2(dx, Math.max(0.2, dz));
      const rawPitch = -Math.atan2(dy, Math.max(0.25, Math.hypot(dx, dz)));
      const w = smoothstep(0.02, 0.25, eyeTrack);
      desiredYaw = THREE.MathUtils.lerp(desiredYaw, clamp(rawYaw, -0.95, 1.05), w);
      desiredPitch = THREE.MathUtils.lerp(desiredPitch, clamp(rawPitch, -0.68, 0.58), w);
    }

    for (let i = 0; i < eyeStalks.length; i++) {
      const rig = eyeStalks[i];
      const sway = Math.sin(phase9 + i * 1.1) * 0.055;
      rig.stalkPivot.rotation.z = rig.baseTiltZ + sway - desiredYaw * 0.12;
      rig.stalkPivot.rotation.x = desiredPitch * 0.16;
      rig.eyeballPivot.rotation.y = desiredYaw;
      rig.eyeballPivot.rotation.x = desiredPitch;
    }
  }

  return { group: root, update };
}
