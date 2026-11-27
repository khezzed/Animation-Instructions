import * as THREE from 'three';
import type { BuildContext, TierIndex } from '../types';
import {
  PALETTE,
  PART_ID_ATTRIBUTE,
  TIERS,
  TRACK_FLOOR_THICKNESS,
  TRACK_RAIL_HEIGHT,
  TRACK_TIER_SPLITS,
  TRACK_WAYPOINTS,
  TRACK_WIDTH,
  TRESTLE_LEG_INDICES,
} from '../constants';

interface TrackBuffers {
  positions: number[];
  normals: number[];
  uvs: number[];
  partIds: number[];
  indices: number[];
}

function createTrackBuffers(): TrackBuffers {
  return {
    positions: [],
    normals: [],
    uvs: [],
    partIds: [],
    indices: [],
  };
}

function finalizeTrackBuffers(buf: TrackBuffers): THREE.BufferGeometry {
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

/** Appends a transformed geometry with a single partId into TrackBuffers. */
function appendTransformed(
  dst: TrackBuffers,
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
  const normMat = matrix ? new THREE.Matrix3().getNormalMatrix(matrix) : null;

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i);
    if (matrix) v.applyMatrix4(matrix);
    dst.positions.push(v.x, v.y, v.z);

    if (normAttr) {
      n.fromBufferAttribute(normAttr, i);
      if (normMat) n.applyMatrix3(normMat).normalize();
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

/** Builds a softly beveled hand-hewn rectangular timber block. */
function createBeveledTimberBox(
  w: number,
  h: number,
  d: number,
  bevel = 0.014
): THREE.BufferGeometry {
  const b = Math.min(bevel, Math.min(w, h, d) * 0.24);
  const hw = w * 0.5;
  const hd = d * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + b, -hd);
  shape.lineTo(hw - b, -hd);
  shape.lineTo(hw, -hd + b);
  shape.lineTo(hw, hd - b);
  shape.lineTo(hw - b, hd);
  shape.lineTo(-hw + b, hd);
  shape.lineTo(-hw, hd - b);
  shape.lineTo(-hw, -hd + b);
  shape.closePath();

  const innerH = Math.max(0.01, h - b * 2);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: innerH,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b * 0.65,
    bevelSegments: 1,
    curveSegments: 1,
  });
  geom.rotateX(-Math.PI / 2);
  geom.translate(0, -innerH * 0.5, 0);
  geom.computeVertexNormals();
  return geom;
}

interface SampleFrame {
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  s: number;
  curvatureSigned: number;
}

/**
 * Samples ONE continuous uniform arc-length (`getPointAt` / `getTangentAt`) frame ribbon
 * across [arcStart, arcEnd] with Gaussian-smoothed horizontal right vectors so EVERY tight
 * 180° U-turn and trestle chute sweeps cleanly with ZERO seam folds, bowties, or gaps!
 */
function sampleContinuousArcFrames(
  curve: THREE.CatmullRomCurve3,
  arcStart: number,
  arcEnd: number,
  totalSteps: number
): SampleFrame[] {
  const worldUp = new THREE.Vector3(0, 1, 0);
  const totalLen = curve.getLength();
  const rawPos: THREE.Vector3[] = [];
  const rawHTan: THREE.Vector3[] = [];
  const rawTan: THREE.Vector3[] = [];
  const sArr: number[] = [];

  for (let i = 0; i <= totalSteps; i++) {
    const u = THREE.MathUtils.lerp(arcStart, arcEnd, i / totalSteps);
    const clampedU = THREE.MathUtils.clamp(u, 0, 1);
    const pos = curve.getPointAt(clampedU);
    const tan = curve.getTangentAt(clampedU).normalize();
    const hTan = new THREE.Vector3(tan.x, 0, tan.z);
    if (hTan.lengthSq() < 1e-6) hTan.set(1, 0, 0);
    else hTan.normalize();

    rawPos.push(pos);
    rawTan.push(tan);
    rawHTan.push(hTan);
    sArr.push(clampedU * totalLen);
  }

  // 5-tap Gaussian smooth on horizontal tangent keeps right-vectors silky around tight U-turns
  const smoothHTan: THREE.Vector3[] = [];
  const weights = [0.10, 0.22, 0.36, 0.22, 0.10];
  for (let i = 0; i <= totalSteps; i++) {
    if (i === 0 || i === totalSteps) {
      // Pin exact start/end tangents so adjacent tier runs join seamlessly with zero seam step!
      smoothHTan.push(rawHTan[i].clone());
      continue;
    }
    const acc = new THREE.Vector3();
    for (let k = -2; k <= 2; k++) {
      const idx = THREE.MathUtils.clamp(i + k, 0, totalSteps);
      acc.addScaledVector(rawHTan[idx], weights[k + 2]);
    }
    if (acc.lengthSq() < 1e-6) acc.copy(rawHTan[i]);
    else acc.normalize();
    smoothHTan.push(acc);
  }

  const frames: SampleFrame[] = [];
  for (let i = 0; i <= totalSteps; i++) {
    const hTan = smoothHTan[i];
    const right = new THREE.Vector3().crossVectors(hTan, worldUp).normalize();

    const prevIdx = Math.max(0, i - 1);
    const nextIdx = Math.min(totalSteps, i + 1);
    const hPrev = smoothHTan[prevIdx];
    const hNext = smoothHTan[nextIdx];
    const ds = Math.max(1e-4, sArr[nextIdx] - sArr[prevIdx]);
    const crossY = hPrev.x * hNext.z - hPrev.z * hNext.x;
    const curvatureSigned = crossY / ds;

    frames.push({
      pos: rawPos[i],
      tangent: rawTan[i],
      right,
      s: sArr[i],
      curvatureSigned,
    });
  }

  return frames;
}

/**
 * Finds the exact arc-length fraction `arcU in [0, 1]` corresponding to waypoint index `idx`
 * so tier split seams (`TRACK_TIER_SPLITS`) land cleanly on the exact shared waypoint!
 */
function arcFractionForWaypointIndex(
  curve: THREE.CatmullRomCurve3,
  pts: readonly THREE.Vector3[],
  splitIndex: number
): number {
  const target = pts[splitIndex];
  let bestU = splitIndex / (pts.length - 1);
  let bestD2 = Infinity;
  const steps = 400;
  const tmp = new THREE.Vector3();
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    curve.getPointAt(u, tmp);
    const d2 = tmp.distanceToSquared(target);
    if (d2 < bestD2) {
      bestD2 = d2;
      bestU = u;
    }
  }
  return bestU;
}

/**
 * Appends a swept rectangular plank along a continuous slice of shared SampleFrames
 * with NO abrupt clamping jumps — consecutive planks share bit-for-bit identical boundary rings!
 */
function appendSweptPlank(
  dst: TrackBuffers,
  frames: SampleFrame[],
  partId: number,
  profileFn: (frame: SampleFrame, localFrac: number) => {
    x0: number;
    x1: number;
    y0: number;
    y1: number;
  }
): void {
  if (frames.length < 2) return;

  const rings: THREE.Vector3[][] = [];
  const sValues: number[] = [];

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const frac = i / (frames.length - 1);
    const { x0, x1, y0, y1 } = profileFn(f, frac);

    const p0 = f.pos.clone().addScaledVector(f.right, x0);
    p0.y += y0;
    const p1 = f.pos.clone().addScaledVector(f.right, x1);
    p1.y += y0;
    const p2 = f.pos.clone().addScaledVector(f.right, x1);
    p2.y += y1;
    const p3 = f.pos.clone().addScaledVector(f.right, x0);
    p3.y += y1;

    rings.push([p0, p1, p2, p3]);
    sValues.push(f.s);
  }

  const pushQuad = (
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    d: THREE.Vector3,
    uvA: [number, number],
    uvB: [number, number],
    uvC: [number, number],
    uvD: [number, number]
  ) => {
    const e1 = new THREE.Vector3().subVectors(b, a);
    const e2 = new THREE.Vector3().subVectors(c, a);
    const n = new THREE.Vector3().crossVectors(e1, e2);
    if (n.lengthSq() < 1e-10) return;
    n.normalize();

    const base = dst.positions.length / 3;
    const verts = [a, b, c, d];
    const uvs = [uvA, uvB, uvC, uvD];
    for (let k = 0; k < 4; k++) {
      dst.positions.push(verts[k].x, verts[k].y, verts[k].z);
      dst.normals.push(n.x, n.y, n.z);
      dst.uvs.push(uvs[k][0], uvs[k][1]);
      dst.partIds.push(partId);
    }
    dst.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    const s0 = sValues[i];
    const s1 = sValues[i + 1];

    pushQuad(r0[1], r0[0], r1[0], r1[1], [s0, 0], [s0, 1], [s1, 1], [s1, 0]);
    pushQuad(r0[2], r0[1], r1[1], r1[2], [s0, 0], [s0, 0.3], [s1, 0.3], [s1, 0]);
    pushQuad(r0[3], r0[2], r1[2], r1[3], [s0, 0], [s0, 1], [s1, 1], [s1, 0]);
    pushQuad(r0[0], r0[3], r1[3], r1[0], [s0, 0], [s0, 0.3], [s1, 0.3], [s1, 0]);
  }

  const first = rings[0];
  pushQuad(first[0], first[1], first[2], first[3], [0, 0], [1, 0], [1, 0.3], [0, 0.3]);

  const last = rings[rings.length - 1];
  pushQuad(last[1], last[0], last[3], last[2], [0, 0], [1, 0], [1, 0.3], [0, 0.3]);
}

interface BuildTrackRunOptions {
  curve: THREE.CatmullRomCurve3;
  arcStart: number;
  arcEnd: number;
  tierIndex: TierIndex;
  plankLength?: number;
  hasStartBackstop?: boolean;
  extraSkirtDepth?: number;
  boostOuterBank?: boolean;
  name: string;
}

/**
 * Builds a chunky plank-by-plank rustic wooden trough track along [arcStart, arcEnd]
 * using ONE continuous smoothed frame ribbon sliced cleanly into planks (ZERO corner folds or gaps!).
 */
function buildTrackRun(
  ctx: BuildContext,
  opts: BuildTrackRunOptions
): THREE.Mesh {
  const {
    curve,
    arcStart,
    arcEnd,
    tierIndex,
    plankLength = 1.05,
    hasStartBackstop = false,
    extraSkirtDepth = 0.0,
    boostOuterBank = true,
    name,
  } = opts;

  const totalLen = curve.getLength() * (arcEnd - arcStart);
  const numPlanks = Math.max(2, Math.round(totalLen / plankLength));
  const subPerPlank = 10;
  const totalSteps = numPlanks * subPerPlank;
  const halfInner = TRACK_WIDTH * 0.5;
  const railThick = 0.082;
  const floorBot = -TRACK_FLOOR_THICKNESS - extraSkirtDepth;

  // Sample entire track run as ONE continuous smooth ribbon so every plank boundary is 100% flush!
  const allFrames = sampleContinuousArcFrames(curve, arcStart, arcEnd, totalSteps);
  const buf = createTrackBuffers();

  // Continuous rail height function across the full run (smooth banking on curves + subtle V-notches!)
  const continuousRailHeight = (
    frame: SampleFrame,
    side: 'left' | 'right',
    plankIdx: number,
    localFrac: number
  ): number => {
    let h = TRACK_RAIL_HEIGHT;
    if (boostOuterBank) {
      const k = Math.min(1.0, Math.abs(frame.curvatureSigned) * 1.15);
      const isOuter =
        (frame.curvatureSigned > 0 && side === 'left') ||
        (frame.curvatureSigned < 0 && side === 'right');
      h += isOuter ? k * 0.11 : k * 0.025;
    }
    // Small hand-carved V-notch placed gently inside the plank body (never right on boundary ring 0/1!)
    const hasNotch = plankIdx % 2 === 1 && (side === 'right' || plankIdx % 3 === 1);
    if (hasNotch && localFrac > 0.12 && localFrac < 0.28) {
      const notchFactor = 1.0 - Math.abs(localFrac - 0.20) / 0.08;
      if (notchFactor > 0) {
        h -= 0.032 * notchFactor;
      }
    }
    return h;
  };

  for (let p = 0; p < numPlanks; p++) {
    const startIdx = p * subPerPlank;
    const endIdx = (p + 1) * subPerPlank;
    const plankFrames = allFrames.slice(startIdx, endIdx + 1);

    const floorPartId = ctx.allocatePartId();
    appendSweptPlank(buf, plankFrames, floorPartId, () => ({
      x0: -halfInner - 0.002,
      x1: halfInner + 0.002,
      y0: floorBot,
      y1: 0.0,
    }));

    const leftRailPartId = ctx.allocatePartId();
    appendSweptPlank(buf, plankFrames, leftRailPartId, (f, frac) => ({
      x0: -halfInner - railThick,
      x1: -halfInner,
      y0: floorBot - 0.012,
      y1: continuousRailHeight(f, 'left', p, frac),
    }));

    const rightRailPartId = ctx.allocatePartId();
    appendSweptPlank(buf, plankFrames, rightRailPartId, (f, frac) => ({
      x0: halfInner,
      x1: halfInner + railThick,
      y0: floorBot - 0.012,
      y1: continuousRailHeight(f, 'right', p, frac),
    }));
  }

  if (hasStartBackstop) {
    const startFrame = allFrames[0];
    const hTan = new THREE.Vector3(startFrame.tangent.x, 0, startFrame.tangent.z).normalize();
    const backstopGeom = createBeveledTimberBox(
      TRACK_WIDTH + railThick * 2,
      TRACK_RAIL_HEIGHT + TRACK_FLOOR_THICKNESS + 0.04,
      0.095,
      0.012
    );
    const basis = new THREE.Matrix4().makeBasis(
      startFrame.right,
      new THREE.Vector3(0, 1, 0),
      hTan
    );
    const pos = startFrame.pos.clone().addScaledVector(hTan, -0.048);
    pos.y += (TRACK_RAIL_HEIGHT - TRACK_FLOOR_THICKNESS) * 0.5 + 0.02;
    basis.setPosition(pos);

    appendTransformed(buf, backstopGeom, ctx.allocatePartId(), basis);
    backstopGeom.dispose();
  }

  const woodMat = ctx.createPencilMaterial({
    baseColor: PALETTE.woodWarm,
    shadowColor: PALETTE.woodShadow,
    surfacePattern: 'wood',
    tierIndex,
    hatchScale: 1.5,
    hatchAngle: 0.12,
    hatchStrength: 0.7,
    grainStrength: 0.65,
    pigmentRoughness: 0.68,
    outlineWeight: 1.0,
  });

  const mesh = new THREE.Mesh(finalizeTrackBuffers(buf), woodMat);
  mesh.name = name;
  return mesh;
}

/**
 * Builds clean, sturdy handcrafted beveled timber trestle A-legs, mortised cross-ledgers,
 * angled under-deck collar braces (kept strictly BELOW the wooden trough floor so zero brace
 * corners EVER poke through the chute floor in frame_24!), and wooden dowel pegs!
 */
function buildTrestleSupports(
  ctx: BuildContext,
  curve: THREE.CatmullRomCurve3
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'trestleSupports';

  const waypoints = TRACK_WAYPOINTS.tier5ToTier6;
  const tier6FloorY = TIERS[5].y;
  const buf = createTrackBuffers();
  const halfTrack = TRACK_WIDTH * 0.5 + 0.05;

  const addBeveledTimber = (
    pA: THREE.Vector3,
    pB: THREE.Vector3,
    width: number,
    depth: number
  ) => {
    const dir = new THREE.Vector3().subVectors(pB, pA);
    const len = dir.length();
    if (len < 0.05) return;

    const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.clone().normalize()
    );
    const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
    const box = createBeveledTimberBox(width, len, depth, 0.014);
    appendTransformed(buf, box, ctx.allocatePartId(), mat);
    box.dispose();
  };

  const addDowelPeg = (pos: THREE.Vector3, axis: THREE.Vector3, len = 0.21) => {
    const peg = new THREE.CylinderGeometry(0.024, 0.024, len, 8);
    const q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      axis.clone().normalize()
    );
    const m = new THREE.Matrix4().compose(pos, q, new THREE.Vector3(1, 1, 1));
    appendTransformed(buf, peg, ctx.allocatePartId(), m);
    peg.dispose();
  };

  for (const idx of TRESTLE_LEG_INDICES) {
    // Only build tall timber A-legs where chute clearly spans over Tier 6 (indices 4 & 5!)
    if (idx === 3) continue;
    const arcU = arcFractionForWaypointIndex(curve, waypoints, idx);
    const frame = sampleContinuousArcFrames(
      curve,
      Math.max(0, arcU - 0.005),
      Math.min(1, arcU + 0.005),
      2
    )[1];

    // Keep all trestle support tops strictly BELOW the wooden chute floor underside (y = pos.y - 0.14)!
    const deckBottomY = frame.pos.y - TRACK_FLOOR_THICKNESS - 0.09;
    const groundY = tier6FloorY - 0.04;
    if (deckBottomY - groundY < 0.14) continue;

    const topLeft = frame.pos.clone().addScaledVector(frame.right, -halfTrack);
    topLeft.y = deckBottomY;
    const botLeft = topLeft.clone().addScaledVector(frame.right, -0.09);
    botLeft.y = groundY;

    const topRight = frame.pos.clone().addScaledVector(frame.right, halfTrack);
    topRight.y = deckBottomY;
    const botRight = topRight.clone().addScaledVector(frame.right, 0.09);
    botRight.y = groundY;

    // Sturdy splayed timber trestle A-legs visible clearly in frame_24!
    addBeveledTimber(botLeft, topLeft, 0.145, 0.145);
    addBeveledTimber(botRight, topRight, 0.145, 0.145);

    // Mortised horizontal ledger beam seated strictly underneath the trough bottom
    const ledgerL = topLeft.clone().addScaledVector(frame.right, -0.10);
    const ledgerR = topRight.clone().addScaledVector(frame.right, 0.10);
    ledgerL.y = deckBottomY - 0.045;
    ledgerR.y = deckBottomY - 0.045;
    addBeveledTimber(ledgerL, ledgerR, 0.11, 0.135);

    // Wooden dowel pegs pinning ledger cleanly to both A-legs
    addDowelPeg(
      new THREE.Vector3(topLeft.x, deckBottomY - 0.045, topLeft.z),
      frame.tangent,
      0.20
    );
    addDowelPeg(
      new THREE.Vector3(topRight.x, deckBottomY - 0.045, topRight.z),
      frame.tangent,
      0.20
    );

    // Angled diagonal collar knee braces clamped strictly BELOW the ledger beam (zero poke-through!)
    const availH = deckBottomY - groundY;
    if (availH > 0.34) {
      const braceDrop = Math.min(0.36, availH * 0.55);
      const midUnder = frame.pos.clone();
      midUnder.y = deckBottomY - 0.095;

      const kneeL = topLeft.clone().lerp(botLeft, braceDrop / availH);
      addBeveledTimber(kneeL, midUnder, 0.088, 0.088);

      const kneeR = topRight.clone().lerp(botRight, braceDrop / availH);
      addBeveledTimber(kneeR, midUnder, 0.088, 0.088);
    }
  }

  const woodMat = ctx.createPencilMaterial({
    baseColor: PALETTE.woodWarm,
    shadowColor: PALETTE.woodDark,
    surfacePattern: 'wood',
    tierIndex: 4,
    hatchScale: 1.6,
    hatchStrength: 0.72,
    grainStrength: 0.65,
    outlineWeight: 1.05,
  });

  const mesh = new THREE.Mesh(finalizeTrackBuffers(buf), woodMat);
  mesh.name = 'trestleTimberLegs';
  group.add(mesh);

  return group;
}

/**
 * Builds detailed hand-drawn timber joinery for the cantilevered Tier 7 well drop spout:
 * - Beveled wooden under-runners extending cleanly past the spout lip
 * - Carved mortised under-corbel brackets supporting the cantilevered overhang
 * - Twin notched wooden gate stanchion posts with dowel pegs holding the swinging trigger bar!
 */
function buildWellSpoutGatePosts(
  ctx: BuildContext,
  curve: THREE.CatmullRomCurve3
): THREE.Mesh {
  const buf = createTrackBuffers();
  const endFrame = sampleContinuousArcFrames(curve, 0.96, 1.0, 2)[2];
  const halfInner = TRACK_WIDTH * 0.5;
  const railCenterOffset = halfInner + 0.042;

  const hTan = new THREE.Vector3(endFrame.tangent.x, 0, endFrame.tangent.z).normalize();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const hRight = new THREE.Vector3().crossVectors(hTan, worldUp).normalize();
  const basis = new THREE.Matrix4().makeBasis(hRight, worldUp, hTan);

  for (const side of [-1, 1]) {
    // 1. Beveled cantilevered wooden under-runner projecting cleanly past the spout exit lip
    const runnerGeom = createBeveledTimberBox(0.094, 0.115, 0.44, 0.014);
    const runnerPos = endFrame.pos
      .clone()
      .addScaledVector(hRight, side * railCenterOffset)
      .addScaledVector(hTan, 0.04);
    runnerPos.y -= TRACK_FLOOR_THICKNESS + 0.032;
    appendTransformed(buf, runnerGeom, ctx.allocatePartId(), basis.clone().setPosition(runnerPos));
    runnerGeom.dispose();

    // 2. Angled carved timber corbel bracket underneath spout bracing against well rim
    const corbelGeom = createBeveledTimberBox(0.082, 0.26, 0.088, 0.012);
    const corbelMat = basis.clone();
    corbelMat.multiply(new THREE.Matrix4().makeRotationX(-0.62));
    const corbelPos = endFrame.pos
      .clone()
      .addScaledVector(hRight, side * railCenterOffset)
      .addScaledVector(hTan, -0.10);
    corbelPos.y -= TRACK_FLOOR_THICKNESS + 0.14;
    corbelMat.setPosition(corbelPos);
    appendTransformed(buf, corbelGeom, ctx.allocatePartId(), corbelMat);
    corbelGeom.dispose();

    // 3. Mortised upright wooden gate stanchion post with carved cap & saddle cradle for trigger bar
    const postH = 0.30;
    const postGeom = createBeveledTimberBox(0.090, postH, 0.090, 0.012);
    const postPos = endFrame.pos
      .clone()
      .addScaledVector(hRight, side * (halfInner + 0.048))
      .addScaledVector(hTan, -0.06);
    postPos.y += postH * 0.5 - 0.01;
    appendTransformed(buf, postGeom, ctx.allocatePartId(), basis.clone().setPosition(postPos));
    postGeom.dispose();

    // 4. Small protruding wooden catch-peg pin locking stanchion into rail
    const pegGeom = new THREE.CylinderGeometry(0.020, 0.020, 0.14, 8);
    pegGeom.rotateZ(Math.PI / 2);
    const pegPos = endFrame.pos
      .clone()
      .addScaledVector(hRight, side * (halfInner + 0.048))
      .addScaledVector(hTan, -0.06);
    pegPos.y += 0.08;
    appendTransformed(buf, pegGeom, ctx.allocatePartId(), basis.clone().setPosition(pegPos));
    pegGeom.dispose();
  }

  // 5. Mortised transverse tie-bolster tying the two cantilevered runners cleanly beneath spout floor
  const tieGeom = createBeveledTimberBox(TRACK_WIDTH + 0.24, 0.09, 0.11, 0.012);
  const tiePos = endFrame.pos.clone().addScaledVector(hTan, -0.08);
  tiePos.y -= TRACK_FLOOR_THICKNESS + 0.045;
  appendTransformed(buf, tieGeom, ctx.allocatePartId(), basis.clone().setPosition(tiePos));
  tieGeom.dispose();

  const woodMat = ctx.createPencilMaterial({
    baseColor: PALETTE.woodWarm,
    shadowColor: PALETTE.woodDark,
    surfacePattern: 'wood',
    tierIndex: 6,
    hatchScale: 1.6,
    hatchStrength: 0.7,
    grainStrength: 0.65,
    outlineWeight: 1.05,
  });

  const mesh = new THREE.Mesh(finalizeTrackBuffers(buf), woodMat);
  mesh.name = 'wellSpoutGatePosts';
  return mesh;
}

/**
 * Constructs ALL raised wooden marble tracks, 180° curved U-turn ramps,
 * Tier 5 -> Tier 6 elevated trestle chute with timber supports, and Tier 7 cantilevered well spout.
 */
export function buildTracks(ctx: BuildContext): THREE.Group {
  const group = new THREE.Group();
  group.name = 'woodenTracks';

  // 1. Tier 1 (RED) -> 180° U-turn -> Tier 2 (ORANGE)
  const curve12 = new THREE.CatmullRomCurve3(
    TRACK_WAYPOINTS.tier1ToTier2.map((p) => p.clone()),
    false,
    'centripetal',
    0.5
  );
  const split12 = arcFractionForWaypointIndex(
    curve12,
    TRACK_WAYPOINTS.tier1ToTier2,
    TRACK_TIER_SPLITS.tier1ToTier2SplitIndex
  );
  group.add(
    buildTrackRun(ctx, {
      curve: curve12,
      arcStart: 0.0,
      arcEnd: split12,
      tierIndex: 0,
      plankLength: 1.15,
      extraSkirtDepth: 0.04,
      name: 'track_tier1_uturn',
    })
  );
  group.add(
    buildTrackRun(ctx, {
      curve: curve12,
      arcStart: split12,
      arcEnd: 1.0,
      tierIndex: 1,
      plankLength: 1.1,
      name: 'track_tier2_fox',
    })
  );

  // 2. Tier 3 (YELLOW) -> 180° U-turn -> Tier 4 (GREEN)
  const curve34 = new THREE.CatmullRomCurve3(
    TRACK_WAYPOINTS.tier3ToTier4.map((p) => p.clone()),
    false,
    'centripetal',
    0.5
  );
  const split34 = arcFractionForWaypointIndex(
    curve34,
    TRACK_WAYPOINTS.tier3ToTier4,
    TRACK_TIER_SPLITS.tier3ToTier4SplitIndex
  );
  group.add(
    buildTrackRun(ctx, {
      curve: curve34,
      arcStart: 0.0,
      arcEnd: split34,
      tierIndex: 2,
      plankLength: 1.05,
      extraSkirtDepth: 0.04,
      name: 'track_tier3_uturn',
    })
  );
  group.add(
    buildTrackRun(ctx, {
      curve: curve34,
      arcStart: split34,
      arcEnd: 1.0,
      tierIndex: 3,
      plankLength: 1.0,
      name: 'track_tier4_ferns',
    })
  );

  // 3. Tier 5 (BLUE) pond track + sweeping curved trestle chute -> Tier 6 (INDIGO) bellflower track
  const curve56 = new THREE.CatmullRomCurve3(
    TRACK_WAYPOINTS.tier5ToTier6.map((p) => p.clone()),
    false,
    'centripetal',
    0.5
  );
  const split56 = arcFractionForWaypointIndex(
    curve56,
    TRACK_WAYPOINTS.tier5ToTier6,
    TRACK_TIER_SPLITS.tier5ToTier6SplitIndex
  );
  group.add(
    buildTrackRun(ctx, {
      curve: curve56,
      arcStart: 0.0,
      arcEnd: split56,
      tierIndex: 4,
      plankLength: 0.88,
      hasStartBackstop: true,
      extraSkirtDepth: 0.06,
      name: 'track_tier5_chute',
    })
  );
  group.add(buildTrestleSupports(ctx, curve56));
  group.add(
    buildTrackRun(ctx, {
      curve: curve56,
      arcStart: split56,
      arcEnd: 1.0,
      tierIndex: 5,
      plankLength: 0.82,
      name: 'track_tier6_bellflowers',
    })
  );

  // 4. Tier 7 (VIOLET) curved well-rim track -> cantilevered drop spout + timber joinery gate posts
  const curve7 = new THREE.CatmullRomCurve3(
    TRACK_WAYPOINTS.tier7ToSpout.map((p) => p.clone()),
    false,
    'centripetal',
    0.5
  );
  group.add(
    buildTrackRun(ctx, {
      curve: curve7,
      arcStart: 0.0,
      arcEnd: 1.0,
      tierIndex: 6,
      plankLength: 0.72,
      extraSkirtDepth: 0.03,
      name: 'track_tier7_spout',
    })
  );
  group.add(buildWellSpoutGatePosts(ctx, curve7));

  return group;
}
