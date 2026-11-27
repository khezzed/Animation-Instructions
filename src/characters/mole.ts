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
 * Helper: sculpted wide warm-brown earthy dirt mound with a cozy crater rim for the burrow (ref_26..28).
 */
function createDirtMoundGeometry(rx: number, rz: number, height: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 30, 18, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);
    const r = Math.hypot(ux, uz);
    const angle = Math.atan2(uz, ux);
    const skirtNoise =
      1.0 +
      0.065 * Math.sin(angle * 3.0 + 0.4) +
      0.042 * Math.cos(angle * 5.0 - 0.8) +
      0.022 * Math.sin(angle * 7.0);
    let y = Math.pow(Math.max(0, uy), 0.76) * height;
    if (r < 0.48) {
      const crater = 1 - smoothstep(0.18, 0.48, r);
      y -= crater * height * 0.34;
    }
    pos.setXYZ(i, ux * rx * skirtNoise, Math.max(0, y), uz * rz * skirtNoise);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper: chunky organically rounded earth clod / dirt chunk (replaces flat triangles around burrow rim!).
 */
function createRoundedEarthChunk(
  rx: number,
  ry: number,
  rz: number,
  seed: number,
): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 14, 10);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);
    const bump =
      0.88 +
      0.16 * Math.sin(ux * 4.7 + seed * 2.1) * Math.cos(uz * 5.3 + seed) +
      0.09 * Math.cos(uy * 6.2 + seed * 1.7);
    let y = uy * ry * bump;
    // Softly flatten underside so settled clods hug the mound naturally
    if (y < -ry * 0.25) y = -ry * 0.25 + (y + ry * 0.25) * 0.35;
    pos.setXYZ(i, ux * rx * bump, y, uz * rz * bump);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper: sculpted pointed furry crown/cheek tuft for storybook mole charm.
 */
function createFurryTuftGeometry(width: number, height: number, depth: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-width * 0.5, 0);
  shape.quadraticCurveTo(-width * 0.28, height * 0.55, 0.04 * width, height);
  shape.quadraticCurveTo(width * 0.32, height * 0.52, width * 0.5, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.42,
    bevelSize: depth * 0.30,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper: sculpted expressive pointed mole snout (smoothly tapering forward-up toward pink button nose!).
 */
function createPointedSnoutGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.015, 0.21),
    new THREE.Vector2(0.052, 0.18),
    new THREE.Vector2(0.092, 0.115),
    new THREE.Vector2(0.118, 0.045),
    new THREE.Vector2(0.132, 0.0),
  ];
  const geo = new THREE.LatheGeometry(pts, 20);
  geo.rotateX(Math.PI * 0.5);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) * 1.08;
    let y = pos.getY(i) * 0.84;
    const z = pos.getZ(i);
    y += Math.pow(clamp(z / 0.21, 0, 1), 1.4) * 0.042;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper: detailed anatomical mole digging paw curled forward/upward in a lively dig pose (NO stiff T-pose!).
 */
function createDetailedMolePaw(
  ctx: BuildContext,
  furMat: THREE.Material,
  palmMat: THREE.Material,
  clawMat: THREE.Material,
  side: number,
): THREE.Group {
  const pawGroup = new THREE.Group();

  // Compact tucked furry shoulder/forearm curving forward (+Z) and slightly outward
  const forearmGeo = new THREE.SphereGeometry(0.068, 12, 10);
  forearmGeo.scale(1.15, 0.82, 1.35);
  const forearmMesh = new THREE.Mesh(forearmGeo, furMat);
  forearmMesh.position.set(side * 0.025, 0.0, 0.045);
  ctx.tagPartId(forearmMesh);
  pawGroup.add(forearmMesh);

  // Broad spade-like pale digging palm angled forward & slightly outward like an active digger!
  const spadeGroup = new THREE.Group();
  spadeGroup.position.set(side * 0.055, 0.015, 0.115);
  spadeGroup.rotation.y = side * 0.52;
  spadeGroup.rotation.x = -0.28;
  pawGroup.add(spadeGroup);

  const palmGeo = new THREE.SphereGeometry(0.088, 16, 12);
  const pPos = palmGeo.attributes.position;
  for (let i = 0; i < pPos.count; i++) {
    const x = pPos.getX(i) * 1.15;
    let y = pPos.getY(i) * 0.44;
    const z = pPos.getZ(i) * 1.24;
    y += (x * x) * 0.25;
    pPos.setXYZ(i, x, y, z);
  }
  palmGeo.computeVertexNormals();
  const palmMesh = new THREE.Mesh(palmGeo, palmMat);
  ctx.tagPartId(palmMesh);
  spadeGroup.add(palmMesh);

  // 5 curved sculpted cream digging claws fanned along front-outer spade rim!
  for (let c = 0; c < 5; c++) {
    const frac = (c - 2) / 2; // -1 .. +1
    const clawLen = 0.072 - Math.abs(frac) * 0.014;
    const clawCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(frac * 0.01, 0.014, clawLen * 0.55),
      new THREE.Vector3(frac * 0.02, -0.016, clawLen),
    ]);
    const clawGeo = new THREE.TubeGeometry(clawCurve, 8, 0.015, 7, false);
    const cPos = clawGeo.attributes.position;
    const cUv = clawGeo.attributes.uv;
    const cpt = new THREE.Vector3();
    for (let v = 0; v < cPos.count; v++) {
      const u = clamp(cUv.getX(v), 0, 1);
      clawCurve.getPoint(u, cpt);
      const scale = 1.0 - 0.72 * Math.pow(u, 1.35);
      cPos.setXYZ(
        v,
        cpt.x + (cPos.getX(v) - cpt.x) * scale,
        cpt.y + (cPos.getY(v) - cpt.y) * scale,
        cpt.z + (cPos.getZ(v) - cpt.z) * scale,
      );
    }
    clawGeo.computeVertexNormals();

    const claw = new THREE.Mesh(clawGeo, clawMat);
    claw.position.set(
      frac * 0.068,
      0.005,
      0.088 - Math.abs(frac) * 0.024,
    );
    claw.rotation.y = frac * 0.30;
    ctx.tagPartId(claw);
    spadeGroup.add(claw);
  }

  return pawGroup;
}

/**
 * Build Tier 6 Cozy Whiskered Mole & Rich Earthy Dirt Mound (Pass 2 Upgrade, 00:25..00:28).
 * - Rich warm pencil-brown dirt mound with organically rounded bursting earth clods (NO flat triangles!)
 * - Low, cozy rounded furry dome mole emerging halfway from the mound (NO tall cylinder trunk or waist seam!)
 * - Expressive pointed velvety snout, rosy pink button nose w/ nostrils, 6 sleek thin hand-inked whiskers,
 *   crisp glossy-dark bead eyes w/ catchlights, furry crown tufts & tiny rounded side ears,
 *   and curled forward/upward 5-clawed digging paws actively kicking sketched dirt specks & clods!
 */
export function buildMole(ctx: BuildContext): SceneModuleHandle {
  const root = new THREE.Group();
  root.name = 'HeroMole';
  root.position.copy(ANCHORS.moleMound);
  root.rotation.y = -0.30;

  // Rich warm colored-pencil earthy brown mound & rim chunks (holding rich warm umber across sunlit top like ref_27!)
  const moundMat = ctx.createPencilMaterial({
    baseColor: '#8c6340',
    shadowColor: '#52331b',
    tierIndex: 5,
    colorGroup: 'mole_mound',
    surfacePattern: 'none',
    hatchScale: 1.45,
    hatchStrength: 0.90,
    grainStrength: 0.44,
    pigmentRoughness: 0.36,
  });

  const clodWarmMat = ctx.createPencilMaterial({
    baseColor: '#7a5232',
    shadowColor: '#452a15',
    tierIndex: 5,
    colorGroup: 'mole_mound',
    surfacePattern: 'none',
    hatchScale: 1.5,
    hatchStrength: 0.88,
    grainStrength: 0.42,
    pigmentRoughness: 0.35,
  });

  const clodDarkMat = ctx.createPencilMaterial({
    baseColor: '#5b3b22',
    shadowColor: '#331e0f',
    tierIndex: 5,
    colorGroup: 'mole_mound',
    surfacePattern: 'none',
    hatchScale: 1.55,
    hatchStrength: 0.86,
    grainStrength: 0.40,
    pigmentRoughness: 0.35,
  });

  const burrowDarkMat = ctx.createPencilMaterial({
    baseColor: '#36261d',
    shadowColor: '#1e140e',
    tierIndex: 5,
    colorGroup: 'mole_mound',
    surfacePattern: 'earth',
    hatchStrength: 0.6,
    grainStrength: 0.3,
  });

  const moleFurMat = ctx.createPencilMaterial({
    baseColor: PALETTE.moleFur,
    shadowColor: '#312c43',
    tierIndex: 5,
    colorGroup: 'mole',
    surfacePattern: 'fur',
    hatchScale: 1.55,
    hatchStrength: 0.78,
    grainStrength: 0.56,
  });

  const moleTuftMat = ctx.createPencilMaterial({
    baseColor: '#615c78',
    shadowColor: '#38344e',
    tierIndex: 5,
    colorGroup: 'mole',
    surfacePattern: 'fur',
    hatchScale: 1.6,
    hatchStrength: 0.72,
  });

  const muzzleMat = ctx.createPencilMaterial({
    baseColor: PALETTE.moleMuzzle,
    shadowColor: '#c2b8aa',
    tierIndex: 5,
    colorGroup: 'mole',
    surfacePattern: 'fur',
    hatchScale: 1.25,
    hatchStrength: 0.36,
    grainStrength: 0.38,
  });

  const nosePinkMat = ctx.createPencilMaterial({
    baseColor: PALETTE.moleNose,
    shadowColor: '#b85c71',
    tierIndex: 5,
    colorGroup: 'mole',
    surfacePattern: 'none',
    hatchScale: 1.15,
    hatchStrength: 0.40,
    grainStrength: 0.32,
  });

  const pawPalmMat = ctx.createPencilMaterial({
    baseColor: '#c9becb',
    shadowColor: '#8d8094',
    tierIndex: 5,
    colorGroup: 'mole',
    surfacePattern: 'none',
    hatchStrength: 0.42,
  });

  const clawCreamMat = ctx.createPencilMaterial({
    baseColor: '#f5efe2',
    shadowColor: '#cfc5b4',
    tierIndex: 5,
    colorGroup: 'mole',
    surfacePattern: 'none',
    hatchStrength: 0.24,
  });

  // Dedicated rich dark jet-espresso material for crisp glossy bead eyes & sleek thin ink whiskers!
  const beadEyeMat = ctx.createPencilMaterial({
    baseColor: '#1b1512',
    shadowColor: '#0e0a08',
    tierIndex: 5,
    alwaysColored: true,
    surfacePattern: 'none',
    hatchStrength: 0.08,
    grainStrength: 0.06,
    pigmentRoughness: 0.12,
    outlineWeight: 0.45,
  });

  const whiskerInkMat = ctx.createPencilMaterial({
    baseColor: '#231b16',
    shadowColor: '#15100d',
    tierIndex: 5,
    alwaysColored: true,
    surfacePattern: 'none',
    hatchStrength: 0.10,
    grainStrength: 0.08,
    outlineWeight: 0.28,
  });

  const glintMat = ctx.createPencilMaterial({
    baseColor: '#ffffff',
    shadowColor: '#f0eae0',
    tierIndex: 5,
    alwaysColored: true,
    surfacePattern: 'none',
    hatchStrength: 0.04,
    grainStrength: 0.04,
    outlineWeight: 0.0,
  });

  // =========================================================================
  // 1. RICH WARM-BROWN DIRT MOUND, BURROW & ORGANIC ROUNDED RIM CLODS
  // =========================================================================
  const moundGroup = new THREE.Group();
  root.add(moundGroup);

  // Fuller rich warm-brown hill (height 0.32) cradling cozy mole nicely like ref_27!
  const moundMesh = new THREE.Mesh(createDirtMoundGeometry(0.60, 0.49, 0.32), moundMat);
  ctx.tagPartId(moundMesh);
  moundGroup.add(moundMesh);

  const burrowMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.22, 0.08, 20), burrowDarkMat);
  burrowMesh.position.set(0, 0.21, 0);
  ctx.tagPartId(burrowMesh);
  moundGroup.add(burrowMesh);

  // Smooth rounded earth cap covering burrow cleanly before pop (ref_26) -> sinks/splits into rim chunks!
  const prePopCap = new THREE.Mesh(createRoundedEarthChunk(0.27, 0.13, 0.25, 99), moundMat);
  prePopCap.position.set(0, 0.26, 0);
  ctx.tagPartId(prePopCap);
  moundGroup.add(prePopCap);

  // 4 Static rounded slope pebbles/clods resting naturally on front slope (ref_26..28)
  const staticPebbleSpecs: [number, number, number, number][] = [
    [-0.17, 0.13, 0.33, 0.056],
    [0.05, 0.10, 0.37, 0.048],
    [0.21, 0.14, 0.28, 0.054],
    [-0.32, 0.11, 0.20, 0.050],
  ];
  for (let i = 0; i < staticPebbleSpecs.length; i++) {
    const [px, py, pz, pr] = staticPebbleSpecs[i];
    const peb = new THREE.Mesh(createRoundedEarthChunk(pr * 1.15, pr * 0.72, pr, i + 10), clodWarmMat);
    peb.position.set(px, py, pz);
    ctx.tagPartId(peb);
    moundGroup.add(peb);
  }

  // 6 Organically Rounded Dark-Umber Rim Earth Chunks framing the cozy burrow crown on eruption (ref_27!)
  interface RimChunkRig {
    mesh: THREE.Mesh;
    closedPos: THREE.Vector3;
    openPos: THREE.Vector3;
    openRot: THREE.Euler;
  }
  const rimChunks: RimChunkRig[] = [];
  const rimChunkSpecs = [
    { ang: -2.25, rx: 0.16, ry: 0.10, rz: 0.13, rOut: 0.34, yOut: 0.21, rotZ: 0.42 },
    { ang: 0.65, rx: 0.16, ry: 0.095, rz: 0.13, rOut: 0.35, yOut: 0.20, rotZ: -0.46 },
    { ang: -0.75, rx: 0.14, ry: 0.085, rz: 0.12, rOut: 0.36, yOut: 0.19, rotZ: 0.34 },
    { ang: 2.30, rx: 0.15, ry: 0.090, rz: 0.12, rOut: 0.33, yOut: 0.21, rotZ: -0.35 },
    { ang: 0.10, rx: 0.13, ry: 0.080, rz: 0.11, rOut: 0.35, yOut: 0.18, rotZ: 0.22 },
    { ang: -1.45, rx: 0.14, ry: 0.090, rz: 0.12, rOut: 0.36, yOut: 0.20, rotZ: -0.28 },
  ];
  for (let i = 0; i < rimChunkSpecs.length; i++) {
    const rc = rimChunkSpecs[i];
    const mesh = new THREE.Mesh(
      createRoundedEarthChunk(rc.rx, rc.ry, rc.rz, i + 21),
      i % 2 === 0 ? clodDarkMat : clodWarmMat,
    );
    ctx.tagPartId(mesh);
    moundGroup.add(mesh);
    rimChunks.push({
      mesh,
      closedPos: new THREE.Vector3(Math.sin(rc.ang) * 0.10, 0.24, Math.cos(rc.ang) * 0.10),
      openPos: new THREE.Vector3(Math.sin(rc.ang) * rc.rOut, rc.yOut, Math.cos(rc.ang) * rc.rOut * 0.88),
      openRot: new THREE.Euler(0.28, rc.ang, rc.rotZ),
    });
  }

  // 8 Rounded Bursting 3D Dirt Clods tumbling out & resting around mound rim
  interface ClodRig {
    mesh: THREE.Mesh;
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    peakHeight: number;
    spinAxis: THREE.Vector3;
    spinTotal: number;
    delay: number;
  }
  const animatedClods: ClodRig[] = [];
  const clodDefs = [
    { ang: -0.55, rEnd: 0.48, rad: 0.056, peak: 0.38, delay: 0.00 },
    { ang: 0.28, rEnd: 0.50, rad: 0.062, peak: 0.44, delay: 0.03 },
    { ang: 0.95, rEnd: 0.46, rad: 0.052, peak: 0.39, delay: 0.02 },
    { ang: -1.35, rEnd: 0.49, rad: 0.050, peak: 0.35, delay: 0.05 },
    { ang: 1.75, rEnd: 0.45, rad: 0.048, peak: 0.33, delay: 0.07 },
    { ang: -2.25, rEnd: 0.44, rad: 0.046, peak: 0.31, delay: 0.04 },
    { ang: 2.75, rEnd: 0.43, rad: 0.054, peak: 0.37, delay: 0.03 },
    { ang: -0.10, rEnd: 0.51, rad: 0.044, peak: 0.46, delay: 0.01 },
  ];
  for (let i = 0; i < clodDefs.length; i++) {
    const d = clodDefs[i];
    const mesh = new THREE.Mesh(
      createRoundedEarthChunk(d.rad * 1.15, d.rad * 0.85, d.rad, i + 1),
      i % 2 === 0 ? clodWarmMat : clodDarkMat,
    );
    ctx.tagPartId(mesh);
    root.add(mesh);
    animatedClods.push({
      mesh,
      startPos: new THREE.Vector3(Math.sin(d.ang) * 0.10, 0.24, Math.cos(d.ang) * 0.10),
      endPos: new THREE.Vector3(
        Math.sin(d.ang) * d.rEnd,
        0.06 + d.rad * 0.55,
        Math.cos(d.ang) * d.rEnd * 0.85,
      ),
      peakHeight: d.peak,
      spinAxis: new THREE.Vector3(Math.cos(d.ang), 0.35, -Math.sin(d.ang)).normalize(),
      spinTotal: 3.8 + (i % 3) * 1.2,
      delay: d.delay,
    });
  }

  // 14 Energetic Sketched Flying Dirt Specks kicked actively outward by digging paws!
  interface DirtSpeckRig {
    mesh: THREE.Mesh;
    origin: THREE.Vector3;
    vel: THREE.Vector3;
    gravity: number;
    delay: number;
    life: number;
    baseScale: number;
  }
  const dirtSpecks: DirtSpeckRig[] = [];
  const speckGeo = createRoundedEarthChunk(0.022, 0.018, 0.020, 42);
  for (let i = 0; i < 14; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const spread = ((Math.floor(i / 2) / 6) - 0.5) * 1.35;
    const mesh = new THREE.Mesh(speckGeo, i % 3 === 0 ? clodWarmMat : clodDarkMat);
    ctx.tagPartId(mesh);
    root.add(mesh);
    const speedOut = 0.50 + (i % 4) * 0.16;
    dirtSpecks.push({
      mesh,
      origin: new THREE.Vector3(side * 0.20, 0.28 + (i % 3) * 0.04, 0.10 + spread * 0.08),
      vel: new THREE.Vector3(
        side * speedOut + spread * 0.15,
        1.10 + (i % 5) * 0.20,
        0.24 + spread * 0.26,
      ),
      gravity: 3.1,
      delay: (i % 5) * 0.032,
      life: 0.56 + (i % 3) * 0.12,
      baseScale: 0.72 + (i % 4) * 0.26,
    });
  }

  // =========================================================================
  // 2. COZY LOW ROUNDED FURRY DOME MOLE (ZERO CYLINDER TRUNK, ZERO WAIST SEAM!)
  // =========================================================================
  const moleRig = new THREE.Group();
  root.add(moleRig);

  // Single continuous plump rounded cozy mole body + head dome nestling right down into the dirt rim!
  const bodyGeo = new THREE.SphereGeometry(0.275, 24, 20);
  const bPos = bodyGeo.attributes.position;
  for (let i = 0; i < bPos.count; i++) {
    const x = bPos.getX(i);
    let y = bPos.getY(i);
    const z = bPos.getZ(i);
    const h = clamp((y + 0.275) / 0.55, 0, 1);
    // Wide cozy plump shoulders nestling into the burrow, tapering gently to an adorable furry crown!
    const w = THREE.MathUtils.lerp(1.14, 0.82, Math.pow(h, 1.35));
    const cheekSwell = Math.exp(-Math.pow((h - 0.56) / 0.22, 2)) * 0.06;
    y *= 1.18;
    bPos.setXYZ(i, x * (w + cheekSwell), y + 0.18, z * w * 0.98);
  }
  bodyGeo.computeVertexNormals();
  const bodyMesh = new THREE.Mesh(bodyGeo, moleFurMat);
  ctx.tagPartId(bodyMesh);
  moleRig.add(bodyMesh);

  // Expressive Head Features Group anchored smoothly atop cozy furry dome
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.28, 0.03);
  moleRig.add(headGroup);

  // 3 Cute Furry Crown Tufts perched charmingly atop the furry dome!
  const tuftSpecs = [
    { x: 0.0, y: 0.215, z: -0.02, w: 0.072, h: 0.082, rz: 0.05, rx: -0.18 },
    { x: -0.052, y: 0.205, z: -0.04, w: 0.056, h: 0.066, rz: 0.34, rx: -0.22 },
    { x: 0.050, y: 0.202, z: -0.04, w: 0.055, h: 0.064, rz: -0.32, rx: -0.20 },
  ];
  for (const tf of tuftSpecs) {
    const tuft = new THREE.Mesh(createFurryTuftGeometry(tf.w, tf.h, 0.030), moleTuftMat);
    tuft.position.set(tf.x, tf.y, tf.z);
    tuft.rotation.set(tf.rx, 0, tf.rz);
    ctx.tagPartId(tuft);
    headGroup.add(tuft);
  }

  // Tiny rounded side mole ears + soft furry cheek tufts
  for (let side = -1; side <= 1; side += 2) {
    const earOuter = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), moleFurMat);
    earOuter.scale.set(0.85, 0.92, 0.55);
    earOuter.position.set(side * 0.215, 0.095, -0.03);
    earOuter.rotation.y = side * 0.45;
    ctx.tagPartId(earOuter);
    headGroup.add(earOuter);

    const earInner = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), muzzleMat);
    earInner.scale.set(0.85, 0.85, 0.38);
    earInner.position.set(side * 0.215, 0.095, -0.010);
    earInner.rotation.y = side * 0.45;
    ctx.tagPartId(earInner);
    headGroup.add(earInner);

    const cheekTuft = new THREE.Mesh(createFurryTuftGeometry(0.064, 0.070, 0.034), moleTuftMat);
    cheekTuft.position.set(side * 0.225, -0.025, 0.05);
    cheekTuft.rotation.z = side * -1.24;
    cheekTuft.rotation.y = side * 0.28;
    ctx.tagPartId(cheekTuft);
    headGroup.add(cheekTuft);
  }

  // Expressive Pointed Velvety Muzzle projecting cleanly forward-up!
  const snoutGroup = new THREE.Group();
  snoutGroup.position.set(0, -0.015, 0.165);
  headGroup.add(snoutGroup);

  const snoutMesh = new THREE.Mesh(createPointedSnoutGeometry(), muzzleMat);
  ctx.tagPartId(snoutMesh);
  snoutGroup.add(snoutMesh);

  // Cute subtle dark smile beneath pointed snout
  const smileCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.056, -0.042, 0.090),
    new THREE.Vector3(0.0, -0.056, 0.128),
    new THREE.Vector3(0.056, -0.042, 0.090),
  ]);
  const smileMesh = new THREE.Mesh(new THREE.TubeGeometry(smileCurve, 10, 0.005, 6, false), whiskerInkMat);
  ctx.tagPartId(smileMesh);
  snoutGroup.add(smileMesh);

  // Iconic Rosy Pink Button Nose w/ tiny nostrils!
  const noseGroup = new THREE.Group();
  noseGroup.position.set(0, 0.040, 0.215);
  snoutGroup.add(noseGroup);

  const noseGeo = new THREE.SphereGeometry(0.062, 16, 14);
  noseGeo.scale(1.08, 0.92, 0.96);
  const noseMesh = new THREE.Mesh(noseGeo, nosePinkMat);
  ctx.tagPartId(noseMesh);
  noseGroup.add(noseMesh);

  for (let side = -1; side <= 1; side += 2) {
    const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.010, 6, 6), beadEyeMat);
    nostril.position.set(side * 0.022, -0.008, 0.054);
    noseGroup.add(nostril);
  }

  // 6 SLEEK THIN HAND-INKED 3D WHISKERS (~65% thinner than Pass 1 -> crisp delicate dark ink strokes!)
  const whiskerPivots: THREE.Group[] = [];
  for (let side = -1; side <= 1; side += 2) {
    const sideWhiskerGroup = new THREE.Group();
    sideWhiskerGroup.position.set(side * 0.070, 0.008, 0.125);
    snoutGroup.add(sideWhiskerGroup);
    whiskerPivots.push(sideWhiskerGroup);

    const whiskerConfigs = [
      { dy: 0.020, len: 0.175, pitchY: 0.050, sweepZ: -0.018 },
      { dy: 0.000, len: 0.205, pitchY: 0.004, sweepZ: -0.032 },
      { dy: -0.020, len: 0.160, pitchY: -0.044, sweepZ: -0.022 },
    ];
    for (const w of whiskerConfigs) {
      const wCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, w.dy, 0),
        new THREE.Vector3(side * w.len * 0.52, w.dy + w.pitchY * 0.65, w.sweepZ * 0.35),
        new THREE.Vector3(side * w.len, w.dy + w.pitchY, w.sweepZ),
      ]);
      const wGeo = new THREE.TubeGeometry(wCurve, 10, 0.0032, 6, false);
      // Taper whisker cleanly toward fine ink tip
      const wPos = wGeo.attributes.position;
      const wUv = wGeo.attributes.uv;
      const wPt = new THREE.Vector3();
      for (let v = 0; v < wPos.count; v++) {
        const u = clamp(wUv.getX(v), 0, 1);
        wCurve.getPoint(u, wPt);
        const s = 1.0 - 0.55 * u;
        wPos.setXYZ(
          v,
          wPt.x + (wPos.getX(v) - wPt.x) * s,
          wPt.y + (wPos.getY(v) - wPt.y) * s,
          wPt.z + (wPos.getZ(v) - wPt.z) * s,
        );
      }
      wGeo.computeVertexNormals();
      const wMesh = new THREE.Mesh(wGeo, whiskerInkMat);
      ctx.tagPartId(wMesh);
      sideWhiskerGroup.add(wMesh);
    }
  }

  // Crisp glossy dark bead eyes with bright catchlight dots (no cluttered brow tubes!)
  for (let side = -1; side <= 1; side += 2) {
    const eyeSocket = new THREE.Group();
    eyeSocket.position.set(side * 0.105, 0.078, 0.202);
    headGroup.add(eyeSocket);

    const eyeMesh = new THREE.Mesh(new THREE.SphereGeometry(0.033, 14, 12), beadEyeMat);
    ctx.tagPartId(eyeMesh);
    eyeSocket.add(eyeMesh);

    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), glintMat);
    glint.position.set(-0.010, 0.012, 0.029);
    eyeSocket.add(glint);
  }

  // Two curled lively forward-upward 5-clawed digging paws hugging front of burrow rim (NO stiff T-pose!)
  const leftPaw = createDetailedMolePaw(ctx, moleFurMat, pawPalmMat, clawCreamMat, -1);
  leftPaw.position.set(-0.20, 0.16, 0.14);
  moleRig.add(leftPaw);

  const rightPaw = createDetailedMolePaw(ctx, moleFurMat, pawPalmMat, clawCreamMat, 1);
  rightPaw.position.set(0.20, 0.16, 0.14);
  moleRig.add(rightPaw);

  // Cozy low emergence matching ref_27 & ref_28: shoulders stay nestled inside rich brown mound rim!
  const peakMoleY = 0.20;

  // =========================================================================
  // 3. ANIMATION UPDATE (Anticipation Tremor -> Cozy Snappy Pop -> Head Bounce -> Curious Peek!)
  // =========================================================================
  function update(state: AnimationState): void {
    const pop = clamp(state.molePop, 0, 1.25);
    const clods = clamp(state.moleClods, 0, 1);

    // Subtle pre-eruption comic mound rumble right before burst (t = 26.30..26.62)
    let moundRumble = 0;
    if (state.t >= 26.30 && state.t < 26.62) {
      const env = Math.sin(((state.t - 26.30) / 0.32) * Math.PI);
      moundRumble = Math.sin(state.t * 48.0) * 0.035 * env;
    }
    moundGroup.scale.set(1 + moundRumble, 1 - moundRumble * 1.3, 1 + moundRumble);

    // Pre-pop closed earth cap vanishes smoothly as rim chunks push outward
    const burstEase = smoothstep(0.0, 0.38, clods);
    prePopCap.visible = burstEase < 0.85;
    if (prePopCap.visible) {
      const s = 1 - burstEase * 0.85;
      prePopCap.scale.set(s, s, s);
      prePopCap.position.y = 0.26 - burstEase * 0.14;
    }

    // 1. Organically rounded rim earth chunks push naturally outward around burrow rim
    for (const rc of rimChunks) {
      rc.mesh.position.lerpVectors(rc.closedPos, rc.openPos, burstEase);
      rc.mesh.rotation.set(
        rc.openRot.x * burstEase,
        rc.openRot.y,
        rc.openRot.z * burstEase,
      );
      rc.mesh.scale.setScalar(0.55 + 0.45 * burstEase);
    }

    // 2. Chunky rounded bursting 3D dirt clods tumbling out & settling around mound
    for (const c of animatedClods) {
      const u = clamp((clods - c.delay) / Math.max(0.05, 1 - c.delay), 0, 1);
      if (u <= 0.005) {
        c.mesh.visible = false;
        continue;
      }
      c.mesh.visible = true;
      const flight = clamp(u / 0.66, 0, 1);
      const flightSmooth = 1 - Math.pow(1 - flight, 2.2);
      const arcY = Math.sin(flight * Math.PI) * c.peakHeight;
      c.mesh.position.lerpVectors(c.startPos, c.endPos, flightSmooth);
      c.mesh.position.y += arcY;
      c.mesh.setRotationFromAxisAngle(c.spinAxis, flight * c.spinTotal);
    }

    // 3. Flying sketched dirt specks kicked actively outward by digging paws (t = 26.58..27.65!)
    const speckClock = state.t >= 26.58 && state.t < 27.65 ? state.t - 26.58 : -1;
    for (const sp of dirtSpecks) {
      if (speckClock < sp.delay || speckClock > sp.delay + sp.life) {
        sp.mesh.visible = false;
        continue;
      }
      const dt = speckClock - sp.delay;
      const u = dt / sp.life;
      sp.mesh.visible = true;
      sp.mesh.position.set(
        sp.origin.x + sp.vel.x * dt,
        Math.max(0.04, sp.origin.y + sp.vel.y * dt - 0.5 * sp.gravity * dt * dt),
        sp.origin.z + sp.vel.z * dt,
      );
      const s = sp.baseScale * Math.sin(Math.min(1, u) * Math.PI);
      sp.mesh.scale.setScalar(Math.max(0.05, s));
      sp.mesh.rotation.set(dt * 8.0, dt * 6.0, dt * 5.0);
    }

    // 4. Cozy low snappy mole pop, boop overshoot, springy head-bounce & curious whisker-twitch peek!
    if (pop <= 0.015) {
      moleRig.visible = false;
      return;
    }
    moleRig.visible = true;

    const popEase = smoothstep(0, 1, Math.min(1, pop));

    // Snappy comic head-bounce damped spring right at & after pink-nose boop (t = 26.90..27.85!)
    let comicBounce = 0;
    if (state.t >= 26.90 && state.t < 27.85) {
      const dt = state.t - 26.90;
      comicBounce = Math.sin(dt * 19.0) * Math.exp(-dt * 4.5);
    }

    const riseStretch = Math.sin(popEase * Math.PI) * 0.14;
    const stretch = 1.0 + riseStretch + comicBounce * 0.12;
    const squash = 1.0 / Math.sqrt(Math.max(0.68, stretch));

    moleRig.position.set(
      0,
      THREE.MathUtils.lerp(-0.22, peakMoleY, popEase) + comicBounce * 0.055,
      0,
    );
    moleRig.scale.set(squash, stretch, squash);

    const boopImpulse = smoothstep(0.62, 1.0, pop);
    const curiousPeek =
      state.t > 27.55
        ? smoothstep(27.55, 28.35, state.t) * (1 - smoothstep(33.2, 33.8, state.t))
        : 0;

    headGroup.rotation.x = -0.26 * boopImpulse - comicBounce * 0.16 + 0.05 * curiousPeek;
    headGroup.rotation.y = -0.34 * curiousPeek;
    headGroup.rotation.z = 0.12 * curiousPeek + comicBounce * 0.08;

    const sniff = Math.sin(state.t * 16.0) * 0.045 * (0.4 + curiousPeek * 0.6);
    noseGroup.position.y = 0.040 + sniff * 0.16;
    for (let i = 0; i < whiskerPivots.length; i++) {
      const side = i === 0 ? -1 : 1;
      whiskerPivots[i].rotation.z = side * (sniff * 1.4 - comicBounce * 0.16);
      whiskerPivots[i].rotation.y = side * (0.06 * boopImpulse);
    }

    // Lively curled forward-upward digging paw action (cozy resting dig posture, zero T-pose!)
    const pawLift = smoothstep(0.20, 0.90, pop);
    const digKick =
      state.t >= 26.55 && state.t < 27.35
        ? Math.sin((state.t - 26.55) * 26.0) * Math.exp(-(state.t - 26.55) * 2.8) * 0.30
        : 0;

    leftPaw.rotation.x = THREE.MathUtils.lerp(0.35, -0.32, pawLift) - digKick;
    rightPaw.rotation.x = THREE.MathUtils.lerp(0.35, -0.32, pawLift) + digKick;
    leftPaw.rotation.y = THREE.MathUtils.lerp(0.28, -0.18, pawLift) - digKick * 0.4;
    rightPaw.rotation.y = THREE.MathUtils.lerp(-0.28, 0.18, pawLift) + digKick * 0.4;
    leftPaw.rotation.z = 0.18 * pawLift + digKick * 0.35;
    rightPaw.rotation.z = -0.18 * pawLift - digKick * 0.35;
  }

  return { group: root, update };
}
