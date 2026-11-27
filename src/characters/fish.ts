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
 * Helper: sculpted plump teardrop fish body facing -X with a flat-ish forehead bumper crown (ref_22).
 */
function createFishBodyGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const segs = 22;
  const len = 1.04;
  for (let i = 0; i <= segs; i++) {
    const u = i / segs; // 0 = blunt snout (-X), 1 = slender tail peduncle (+X)
    let r: number;
    if (u < 0.08) {
      // Blunt rounded adorable nose
      r = 0.04 + 0.24 * Math.sin((u / 0.08) * (Math.PI * 0.5));
    } else if (u < 0.45) {
      // Plump full storybook cheek & shoulder
      const t = (u - 0.08) / 0.37;
      r = 0.28 + 0.065 * Math.sin(t * Math.PI * 0.72);
    } else {
      // Smooth teardrop taper toward tail peduncle
      const t = (u - 0.45) / 0.55;
      r = THREE.MathUtils.lerp(0.325, 0.085, Math.pow(t, 1.25));
    }
    pts.push(new THREE.Vector2(Math.max(0.008, r), (u - 0.45) * len));
  }

  const geo = new THREE.LatheGeometry(pts, 24);
  // Rotate so lathe +Y runs along +X (nose at -X, tail at +X)
  geo.rotateZ(-Math.PI / 2);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    // Slightly laterally compressed cute plump fish profile (taller than wide)
    y *= 1.04;
    z *= 0.80;
    // Flat-ish broad forehead bumper on top-front so orb balances cleanly on snout (ref_22!)
    if (x < -0.10 && x > -0.45 && y > 0.22) {
      y = 0.22 + (y - 0.22) * 0.45;
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper: sculpted 5-lobe scalloped fan-shaped dorsal fin matching ref_22!
 */
function createScallopedDorsalFin(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.14, 0.0);
  // Sweeping upper-front arc up into 5 charming rounded scallops along back edge
  shape.quadraticCurveTo(-0.02, 0.34, 0.14, 0.36);
  // Scallop lobe 1
  shape.quadraticCurveTo(0.24, 0.37, 0.25, 0.28);
  // Scallop lobe 2
  shape.quadraticCurveTo(0.34, 0.27, 0.32, 0.18);
  // Scallop lobe 3
  shape.quadraticCurveTo(0.39, 0.15, 0.35, 0.07);
  // Scallop lobe 4
  shape.quadraticCurveTo(0.40, 0.02, 0.33, -0.05);
  // Return cleanly into dorsal spine
  shape.lineTo(0.16, -0.06);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.045,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.014,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.translate(0, 0, -0.0225);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper: sculpted curved forked blue tail fin (prominent sticking out of water in ref_23!).
 */
function createForkedTailFin(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.065);
  shape.quadraticCurveTo(0.22, -0.22, 0.46, -0.30);
  shape.quadraticCurveTo(0.52, -0.24, 0.42, -0.09);
  // Cute forked notch in center
  shape.quadraticCurveTo(0.30, 0.0, 0.42, 0.09);
  shape.quadraticCurveTo(0.54, 0.26, 0.48, 0.34);
  shape.quadraticCurveTo(0.22, 0.24, 0, 0.075);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.044,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.014,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.translate(0, 0, -0.022);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper: paddle-shaped pectoral side fin.
 */
function createPectoralFin(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(0.12, 0.09, 0.22, 0.04);
  shape.quadraticCurveTo(0.26, -0.04, 0.16, -0.10);
  shape.quadraticCurveTo(0.06, -0.10, 0, -0.04);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.026,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.013);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Build Tier 5 Breaching Textured Blue Fish (ref_22, ref_23, ref_32).
 * - Plump teardrop cobalt crayon blue body w/ flat-ish snout bumper, pale belly chin, smiling mouth & gill arch
 * - Big round white cartoon eyes with crisp dark pupils
 * - Wide scalloped 5-lobe fan dorsal fin with distinct dark ink ray ribs, pectoral fins & expressive forked tail fin
 * - Driven by state.fishBreach (rise & snout-boop at ANCHORS.fishBoopPos -> dive head-first w/ tail sticking out in ref_23)
 *   and state.fishPeek (cheerful peek over pond rim in ref_32!)
 */
export function buildFish(ctx: BuildContext): SceneModuleHandle {
  const root = new THREE.Group();
  root.name = 'HeroFish';
  root.position.copy(ANCHORS.pondCenter);

  // Align gently along Tier 5 pond tangent so fish faces left (-X) with left cheek facing camera (+Z)
  root.rotation.y = (0.5 - 0.46) * Math.PI;

  const fishBlueMat = ctx.createPencilMaterial({
    baseColor: PALETTE.fishBlue,
    shadowColor: PALETTE.fishDarkBlue,
    tierIndex: 4,
    colorGroup: 'fish',
    surfacePattern: 'fur',
    hatchScale: 1.35,
    hatchStrength: 0.78,
    grainStrength: 0.58,
  });

  const fishFinMat = ctx.createPencilMaterial({
    baseColor: '#6f9cd9',
    shadowColor: PALETTE.fishDarkBlue,
    tierIndex: 4,
    colorGroup: 'fish',
    surfacePattern: 'none',
    hatchScale: 1.4,
    hatchStrength: 0.65,
    grainStrength: 0.45,
  });

  const fishBellyMat = ctx.createPencilMaterial({
    baseColor: '#d9eaf7',
    shadowColor: '#98c1e2',
    tierIndex: 4,
    colorGroup: 'fish',
    surfacePattern: 'none',
    hatchScale: 1.2,
    hatchStrength: 0.35,
    grainStrength: 0.35,
  });

  const inkDarkMat = ctx.createPencilMaterial({
    baseColor: PALETTE.inkDark,
    shadowColor: '#181310',
    tierIndex: 4,
    alwaysColored: true,
    surfacePattern: 'none',
    hatchStrength: 0.25,
    grainStrength: 0.2,
  });

  const eyeWhiteMat = ctx.createPencilMaterial({
    baseColor: '#faf6ec',
    shadowColor: '#e0d9c8',
    tierIndex: 4,
    alwaysColored: true,
    surfacePattern: 'none',
    hatchStrength: 0.12,
    grainStrength: 0.14,
  });

  // Animated fish rig pivot
  const fishRig = new THREE.Group();
  root.add(fishRig);

  // =========================================================================
  // 1. PLUMP SCULPTED TEARDROP BODY & PALE BELLY CHIN
  // =========================================================================
  const bodyGeo = createFishBodyGeometry();
  const bodyMesh = new THREE.Mesh(bodyGeo, fishBlueMat);
  ctx.tagPartId(bodyMesh);
  fishRig.add(bodyMesh);

  // Pale sky-blue chin & lower belly patch tucked cleanly inside blunt snout profile (ref_22)
  const bellyGeo = new THREE.SphereGeometry(0.26, 16, 12);
  bellyGeo.scale(1.22, 0.54, 0.78);
  const bellyMesh = new THREE.Mesh(bellyGeo, fishBellyMat);
  bellyMesh.position.set(-0.09, -0.175, 0);
  ctx.tagPartId(bellyMesh);
  fishRig.add(bellyMesh);

  // =========================================================================
  // 2. BIG CARTOON EYES, SMILING MOUTH CREASE & GILL ARCHES
  // =========================================================================
  for (let side = -1; side <= 1; side += 2) {
    // Big adorable round white cartoon eyeball on cheek (ref_22!)
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(-0.22, 0.06, side * 0.215);
    eyeGroup.rotation.y = side * -0.18;
    fishRig.add(eyeGroup);

    const scleraGeo = new THREE.SphereGeometry(0.118, 16, 14);
    scleraGeo.scale(1.06, 1.02, 0.45);
    const sclera = new THREE.Mesh(scleraGeo, eyeWhiteMat);
    ctx.tagPartId(sclera);
    eyeGroup.add(sclera);

    const pupilGeo = new THREE.SphereGeometry(0.068, 14, 12);
    pupilGeo.scale(1.0, 1.0, 0.40);
    const pupil = new THREE.Mesh(pupilGeo, inkDarkMat);
    pupil.position.set(-0.015, 0.008, side * 0.044);
    ctx.tagPartId(pupil);
    eyeGroup.add(pupil);

    const glintGeo = new THREE.SphereGeometry(0.022, 8, 8);
    const glint = new THREE.Mesh(glintGeo, eyeWhiteMat);
    glint.position.set(-0.036, 0.032, side * 0.072);
    eyeGroup.add(glint);

    // Cute diagonal curved gill arch rib behind eye (ref_22!)
    const gillCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.02, -0.02, side * 0.255),
      new THREE.Vector3(-0.08, -0.11, side * 0.250),
      new THREE.Vector3(-0.17, -0.18, side * 0.225),
    ]);
    const gillGeo = new THREE.TubeGeometry(gillCurve, 10, 0.013, 6, false);
    const gillMesh = new THREE.Mesh(gillGeo, inkDarkMat);
    ctx.tagPartId(gillMesh);
    fishRig.add(gillMesh);

    // Pectoral side paddle fin
    const pecGeo = createPectoralFin();
    const pecMesh = new THREE.Mesh(pecGeo, fishFinMat);
    pecMesh.position.set(0.02, -0.12, side * 0.22);
    pecMesh.rotation.y = side * 0.48;
    pecMesh.rotation.x = side * 0.28;
    ctx.tagPartId(pecMesh);
    fishRig.add(pecMesh);
  }

  // Cheerful smiling mouth crease tucked cleanly inside the blunt snout profile (ZERO stray snout spike in hero_22!)
  const smileCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.24, -0.135, 0.205),
    new THREE.Vector3(-0.37, -0.105, 0.135),
    new THREE.Vector3(-0.425, -0.055, 0.0),
    new THREE.Vector3(-0.37, -0.105, -0.135),
    new THREE.Vector3(-0.24, -0.135, -0.205),
  ]);
  const smileGeo = new THREE.TubeGeometry(smileCurve, 18, 0.010, 6, false);
  const smileMesh = new THREE.Mesh(smileGeo, inkDarkMat);
  ctx.tagPartId(smileMesh);
  fishRig.add(smileMesh);

  // =========================================================================
  // 3. WIDE SCALLOPED FAN DORSAL FIN + DARK INK FIN RAYS (ref_22!)
  // =========================================================================
  const dorsalGroup = new THREE.Group();
  dorsalGroup.position.set(0.06, 0.21, 0);
  fishRig.add(dorsalGroup);

  const dorsalFinMesh = new THREE.Mesh(createScallopedDorsalFin(), fishFinMat);
  ctx.tagPartId(dorsalFinMesh);
  dorsalGroup.add(dorsalFinMesh);

  // 4 distinct radiating fin ray ribs on dorsal fin (each tagged so outline shader inks crisp rays!)
  const dorsalRayTips: [number, number][] = [
    [0.16, 0.30],
    [0.24, 0.22],
    [0.30, 0.13],
    [0.31, 0.02],
  ];
  for (const [rx, ry] of dorsalRayTips) {
    const rayCurve = new THREE.LineCurve3(
      new THREE.Vector3(0.02, 0.02, 0),
      new THREE.Vector3(rx, ry, 0),
    );
    const rayGeo = new THREE.TubeGeometry(rayCurve, 4, 0.014, 6, false);
    const rayMesh = new THREE.Mesh(rayGeo, inkDarkMat);
    rayMesh.scale.set(1, 1, 3.6); // Proudly emboss both faces of scalloped dorsal fin like ref_22!
    ctx.tagPartId(rayMesh);
    dorsalGroup.add(rayMesh);
  }

  // =========================================================================
  // 4. ARTICULATED EXPRESSIVE FORKED TAIL FIN + RAYS (ref_23!)
  // =========================================================================
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0.46, 0.0, 0);
  fishRig.add(tailPivot);

  const tailFinMesh = new THREE.Mesh(createForkedTailFin(), fishFinMat);
  ctx.tagPartId(tailFinMesh);
  tailPivot.add(tailFinMesh);

  // 3 radiating tail fin rays (boldly visible when tail sticks up out of pond in ref_23!)
  const tailRayTips: [number, number][] = [
    [0.42, 0.24],
    [0.34, 0.0],
    [0.40, -0.22],
  ];
  for (const [tx, ty] of tailRayTips) {
    const tCurve = new THREE.LineCurve3(
      new THREE.Vector3(0.03, 0, 0),
      new THREE.Vector3(tx, ty, 0),
    );
    const tGeo = new THREE.TubeGeometry(tCurve, 4, 0.013, 6, false);
    const tMesh = new THREE.Mesh(tGeo, inkDarkMat);
    tMesh.scale.set(1, 1, 3.5);
    ctx.tagPartId(tMesh);
    tailPivot.add(tMesh);
  }

  // Exact local target offset for forehead snout boop relative to pondCenter.
  // In choreography.ts, ORB_FISH_BOOP = ANCHORS.fishBoopPos + (-0.04, ORB_RADIUS + 0.16, 0.02),
  // so orb bottom at peak sits at ANCHORS.fishBoopPos.y + 0.16!
  const boopWorld = ANCHORS.fishBoopPos.clone();
  const boopLocal = boopWorld.clone().sub(ANCHORS.pondCenter);
  boopLocal.applyAxisAngle(new THREE.Vector3(0, 1, 0), -root.rotation.y);
  // Forehead bumper top sits at local (-0.28, +0.30, 0) in fishRig; align cleanly just below orb bottom!
  const peakRigX = boopLocal.x + 0.24;
  const peakRigY = boopLocal.y - 0.18;
  const peakRigZ = boopLocal.z;

  // =========================================================================
  // 5. ANIMATION UPDATE (Breach -> Snout Boop -> Head-First Dive Tail Up -> Finale Peek)
  // =========================================================================
  function update(state: AnimationState): void {
    const breach = clamp(state.fishBreach, 0, 1);
    const peek = clamp(state.fishPeek, 0, 1);

    if (breach <= 0.005 && peek <= 0.005) {
      root.visible = false;
      return;
    }
    root.visible = true;

    if (breach > 0.005) {
      if (breach <= 0.5) {
        // Phase 1 (0 -> 0.5): Rising joyfully out of pond to boop orb cleanly off flat forehead (ref_22!)
        const u = breach / 0.5;
        const rise = smoothstep(0, 1, u);
        // Quick joyful upward boop pop right near u = 0.80..1.0
        const boopPop = Math.sin(clamp((u - 0.72) / 0.28, 0, 1) * Math.PI) * 0.06;

        fishRig.position.set(
          THREE.MathUtils.lerp(peakRigX + 0.22, peakRigX, rise),
          THREE.MathUtils.lerp(-0.46, peakRigY, rise) + boopPop,
          peakRigZ,
        );
        // Pitch slightly nose-up on ascent, leveling flat for crisp forehead balance at peak (ref_22)
        // Remember for -X facing fish: negative rotZ pitches nose UP, positive rotZ pitches nose DOWN!
        fishRig.rotation.z = THREE.MathUtils.lerp(-0.28, -0.02, rise) - boopPop * 0.6;
        fishRig.rotation.y = Math.sin(u * Math.PI * 2.0) * 0.08;
        tailPivot.rotation.y = Math.sin(u * Math.PI * 4.0) * 0.36;
      } else {
        // Phase 2 (0.5 -> 1.0): Graceful head-first dive back into water -> curved blue tail sticking up at t=23.0 (v~0.74 = ref_23!)
        const v = (breach - 0.5) / 0.5;
        const diveArc = smoothstep(0, 1, v);

        // Hold curved tail prominently above pond surface through v=0.55..0.82 (ref_23!), then slip cleanly underwater
        const submergeY =
          v < 0.80
            ? THREE.MathUtils.lerp(peakRigY, -0.26, smoothstep(0, 0.72, v))
            : THREE.MathUtils.lerp(-0.26, -0.82, smoothstep(0.80, 1.0, v));

        fishRig.position.set(
          THREE.MathUtils.lerp(peakRigX, peakRigX - 0.24, diveArc),
          submergeY,
          peakRigZ,
        );
        // Positive rotation.z pitches nose DOWN and lifts forked tail fin straight UP out of pond (ref_23!)
        fishRig.rotation.z = THREE.MathUtils.lerp(-0.02, 1.28, smoothstep(0, 0.68, v));
        fishRig.rotation.y = Math.sin(v * Math.PI * 2.0) * 0.12;
        tailPivot.rotation.y = Math.sin(v * Math.PI * 3.5) * 0.40;
      }
      fishRig.scale.setScalar(1.0);
    } else {
      // Finale happy peek over pond rim watching the rainbow launch streak (ref_32!)
      const pEase = smoothstep(0, 1, peek);
      const bob = Math.sin(state.t * 4.2) * 0.035 * pEase;
      fishRig.position.set(
        peakRigX - 0.08,
        THREE.MathUtils.lerp(-0.48, 0.18, pEase) + bob,
        peakRigZ - 0.04,
      );
      fishRig.rotation.z = -0.14 * pEase;
      fishRig.rotation.y = 0.22 * pEase;
      tailPivot.rotation.y = Math.sin(state.t * 5.0) * 0.22;
      fishRig.scale.setScalar(0.96);
    }
  }

  return { group: root, update };
}
