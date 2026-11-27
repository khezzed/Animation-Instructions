import * as THREE from 'three';
import type { AnimationPhase, AnimationState } from './types';
import {
  ANCHORS,
  BOIL_FPS,
  LOOP_DURATION,
  ORB_RADIUS,
  TRACK_WAYPOINTS,
} from './constants';

// Prebuilt arc-length-parameterized Catmull-Rom curves matching world/tracks.ts & characters/snail.ts
const curveTier1To2 = new THREE.CatmullRomCurve3(
  TRACK_WAYPOINTS.tier1ToTier2.map((p) => p.clone()),
  false,
  'centripetal',
  0.5,
);
const curveTier3To4 = new THREE.CatmullRomCurve3(
  TRACK_WAYPOINTS.tier3ToTier4.map((p) => p.clone()),
  false,
  'centripetal',
  0.5,
);
const curveTier5To6 = new THREE.CatmullRomCurve3(
  TRACK_WAYPOINTS.tier5ToTier6.map((p) => p.clone()),
  false,
  'centripetal',
  0.5,
);
const curveSnailChute = new THREE.CatmullRomCurve3(
  TRACK_WAYPOINTS.snailSpiralChute.map((p) => p.clone()),
  false,
  'centripetal',
  0.5,
);
const curveTier7ToSpout = new THREE.CatmullRomCurve3(
  TRACK_WAYPOINTS.tier7ToSpout.map((p) => p.clone()),
  false,
  'centripetal',
  0.5,
);

export const TRACK_CURVES = {
  tier1ToTier2: curveTier1To2,
  tier3ToTier4: curveTier3To4,
  tier5ToTier6: curveTier5To6,
  snailSpiralChute: curveSnailChute,
  tier7ToSpout: curveTier7ToSpout,
} as const;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const u = clamp01((x - edge0) / (edge1 - edge0));
  return u * u * (3 - 2 * u);
}

function easeOutCubic(u: number): number {
  const c = 1 - clamp01(u);
  return 1 - c * c * c;
}

function easeInOutQuad(u: number): number {
  const c = clamp01(u);
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

/** Damped springy impulse starting at tHit: rises quickly, bounces & settles over duration. */
function bounceImpulse(t: number, tHit: number, duration = 0.55): number {
  if (t < tHit || t > tHit + duration) return 0;
  const u = (t - tHit) / duration;
  return (
    Math.sin(u * Math.PI) * Math.exp(-u * 2.2) +
    0.25 * Math.sin(u * Math.PI * 2.5) * Math.exp(-u * 3.5)
  );
}

/**
 * Tactile volume-preserving squash-and-stretch impulse centered around an impact time `tHit`.
 * Returns a vertical scale multiplier delta: negative = compress/squash, positive = stretch rebound.
 */
function impactSquashDelta(
  t: number,
  tHit: number,
  strength: number,
  duration = 0.28,
): number {
  const dt = t - tHit;
  if (dt < -0.04 || dt > duration) return 0;
  if (dt < 0) {
    // Brief pre-contact vertical stretch
    const u = (dt + 0.04) / 0.04;
    return strength * 0.28 * Math.sin(u * Math.PI);
  }
  const u = dt / duration;
  // Crisp squash on contact followed by lively elastic vertical rebound
  return -strength * Math.cos(u * Math.PI * 2.2) * Math.exp(-u * 4.2);
}

/** Apply volume-preserving vertical squash/stretch `sy` to `outSquash`. */
function applyVolumeSquash(sy: number, outSquash: THREE.Vector3): void {
  const clampedY = Math.max(0.68, Math.min(1.42, sy));
  const xz = 1.0 / Math.sqrt(clampedY);
  outSquash.set(xz, clampedY, xz);
}

/** Parabolic 3D arc from start to end with extra vertical apex height above linear chord. */
function sampleArc(
  start: THREE.Vector3,
  end: THREE.Vector3,
  u: number,
  arcHeight: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const c = clamp01(u);
  out.lerpVectors(start, end, c);
  out.y += 4 * arcHeight * c * (1 - c);
  return out;
}

/** Sample curve floor point and raise by ORB_RADIUS + extra clearance so orb sits flush on track bed. */
function sampleTrackOrb(
  curve: THREE.CatmullRomCurve3,
  u: number,
  out: THREE.Vector3,
  extraY = 0.02,
): THREE.Vector3 {
  const c = clamp01(u);
  curve.getPointAt(c, out);
  out.y += ORB_RADIUS + extraY;
  return out;
}

function getPhase(t: number): AnimationPhase {
  if (t < 1.55) return 'establishing_sun';
  if (t < 3.6) return 'cloud_rain_birth';
  if (t < 5.5) return 'tier1_toadstools';
  if (t < 8.6) return 'tier1_tulips_uturn';
  if (t < 12.5) return 'tier2_fox';
  if (t < 13.75) return 'tier3_sunflowers';
  if (t < 16.5) return 'tier3_daisies_uturn';
  if (t < 20.55) return 'tier4_ferns_frog';
  if (t < 24.6) return 'tier5_pond_fish';
  if (t < 27.6) return 'tier6_bellflowers_mole';
  if (t < 31.4) return 'tier7_snail_spout';
  return 'well_catapult_finale';
}

// Key orb transition anchor vectors (orb center positions, calibrated to Pass 1 geometry!)
const ORB_DROPLET_ORIGIN = new THREE.Vector3(
  ANCHORS.cloudCenterRain.x + 0.15,
  ANCHORS.cloudCenterRain.y - 1.75,
  ANCHORS.cloudCenterRain.z + 0.45,
);
const ORB_TOADSTOOL_RIGHT_TOP = ANCHORS.toadstoolRight
  .clone()
  .add(new THREE.Vector3(-0.08, 1.30 + ORB_RADIUS, 0.05));
const ORB_TOADSTOOL_LEFT_TOP = ANCHORS.toadstoolLeft
  .clone()
  .add(new THREE.Vector3(0.02, 1.12 + ORB_RADIUS, 0.05));
const ORB_T1_TRACK_START = curveTier1To2.getPointAt(0).add(new THREE.Vector3(0, ORB_RADIUS + 0.02, 0));
const ORB_T2_TRACK_END = curveTier1To2.getPointAt(1).add(new THREE.Vector3(0, ORB_RADIUS + 0.02, 0));
const ORB_FOX_TAIL_MID = ANCHORS.foxTailCatch.clone().add(new THREE.Vector3(-0.18, ORB_RADIUS + 0.12, 0.02));
const ORB_FOX_TAIL_LAUNCH = ANCHORS.foxTailCatch.clone().add(new THREE.Vector3(0.28, ORB_RADIUS + 1.18, 0.08));

const ORB_SUNFLOWER_0 = ANCHORS.sunflowerDiskCenters[0].clone().add(new THREE.Vector3(0, ORB_RADIUS + 0.08, 0));
const ORB_SUNFLOWER_1 = ANCHORS.sunflowerDiskCenters[1].clone().add(new THREE.Vector3(0, ORB_RADIUS + 0.08, 0));
const ORB_SUNFLOWER_2 = ANCHORS.sunflowerDiskCenters[2].clone().add(new THREE.Vector3(0, ORB_RADIUS + 0.08, 0));
const ORB_T3_TRACK_START = curveTier3To4.getPointAt(0).add(new THREE.Vector3(0, ORB_RADIUS + 0.02, 0));
const ORB_T4_TRACK_END = curveTier3To4.getPointAt(1).add(new THREE.Vector3(0, ORB_RADIUS + 0.02, 0));

const ORB_FROG_MOUTH = ANCHORS.frogMouth.clone();
const ORB_POND_SPLASH = ANCHORS.pondSplashPos.clone().add(new THREE.Vector3(0, 0.04, 0));
// Raised cleanly above the breaching fish forehead bumper so zero mesh intersection occurs (ref_22!)
const ORB_FISH_BOOP = ANCHORS.fishBoopPos.clone().add(new THREE.Vector3(-0.04, ORB_RADIUS + 0.16, 0.02));
const ORB_T5_TRACK_START = curveTier5To6.getPointAt(0).add(new THREE.Vector3(0, ORB_RADIUS + 0.02, 0));
const ORB_T6_TRACK_END = curveTier5To6.getPointAt(1).add(new THREE.Vector3(0, ORB_RADIUS + 0.02, 0));

const ORB_MOLE_BOOP = ANCHORS.moleBoopPos.clone().add(new THREE.Vector3(0, ORB_RADIUS + 0.10, 0));
const ORB_SNAIL_START = curveSnailChute.getPointAt(0).add(new THREE.Vector3(0, ORB_RADIUS + 0.12, 0));
const ORB_SPOUT_TIP = curveTier7ToSpout.getPointAt(1).add(new THREE.Vector3(0, ORB_RADIUS + 0.02, 0));
const ORB_DISH_REST = ANCHORS.seesawDishRest.clone().add(new THREE.Vector3(0, ORB_RADIUS + 0.06, 0));
const ORB_LAUNCH_APEX = new THREE.Vector3(ORB_DISH_REST.x, 19.5, ORB_DISH_REST.z);

/** Compute deterministic orb position, visibility, scale, and tactile squash-and-stretch at t in [0, 36). */
function computeOrbKinematics(
  t: number,
  outPos: THREE.Vector3,
  outSquash: THREE.Vector3,
): { visible: boolean; scale: number } {
  let sy = 1.0;

  // 00:00 .. 00:01.75: Hidden while establishing shot plays & cloud arrives
  if (t < 1.75) {
    outPos.copy(ORB_DROPLET_ORIGIN);
    applyVolumeSquash(1.0, outSquash);
    return { visible: false, scale: 0.01 };
  }

  // 00:01.75 .. 00:02.35: Droplet swells & elongates on underside of cloud (ref_02 at t=2.0)
  if (t < 2.35) {
    const u = smoothstep(1.75, 2.30, t);
    outPos.copy(ORB_DROPLET_ORIGIN);
    outPos.y += (1 - u) * 0.24 - u * 0.14;
    // Teardrop surface-tension stretch right before detaching!
    sy = 1.0 + Math.pow(u, 1.5) * 0.18;
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: lerp(0.18, 1.0, u) };
  }

  // 00:02.35 .. 00:03.65: Falls freely from cloud down toward Tier 1 red toadstools (ref_03 at t=3.0)
  if (t < 3.65) {
    const u = (t - 2.35) / 1.30;
    const fallU = u * u * 0.72 + u * 0.28;
    outPos.lerpVectors(
      new THREE.Vector3(ORB_DROPLET_ORIGIN.x, ORB_DROPLET_ORIGIN.y - 0.14, ORB_DROPLET_ORIGIN.z),
      ORB_TOADSTOOL_RIGHT_TOP,
      fallU,
    );
    // Gravity elongation while falling + rebound wobble after pinch-off
    sy = 1.04 + u * 0.12 + Math.sin(u * Math.PI * 4) * Math.exp(-u * 4) * 0.06;
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: 1.0 };
  }

  // 00:03.65 .. 00:04.55: Lively hop from right big toadstool -> left big toadstool (ref_04 apex cleanly framed at t=4.0!)
  if (t < 4.55) {
    const u = (t - 3.65) / 0.90;
    sampleArc(ORB_TOADSTOOL_RIGHT_TOP, ORB_TOADSTOOL_LEFT_TOP, u, 1.08, outPos);
    // Air stretch on climb/descent + juicy squash at takeoff/landing
    sy = 1.0 + Math.abs(u - 0.5) * 0.14 + impactSquashDelta(t, 3.65, 0.24, 0.30);
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: 1.0 };
  }

  // 00:04.55 .. 00:05.25: Second lively hop from left big toadstool -> start of Tier 1 wooden track (ref_05 at t=5.0)
  if (t < 5.25) {
    const u = (t - 4.55) / 0.70;
    sampleArc(ORB_TOADSTOOL_LEFT_TOP, ORB_T1_TRACK_START, u, 0.85, outPos);
    sy = 1.0 + Math.abs(u - 0.5) * 0.10 + impactSquashDelta(t, 4.55, 0.22, 0.28);
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: 1.0 };
  }

  // 00:05.25 .. 00:09.75: Tier 1 tulips (ref_06,07) -> U-turn (ref_08 at t=8.0) -> Tier 2 mushrooms (ref_09 at t=9.0)
  if (t < 9.75) {
    let u: number;
    if (t < 7.45) {
      u = lerp(0.0, 0.36, (t - 5.25) / 2.20);
    } else if (t < 8.55) {
      u = lerp(0.36, 0.64, (t - 7.45) / 1.10);
    } else {
      u = lerp(0.64, 1.0, (t - 8.55) / 1.20);
    }
    sampleTrackOrb(curveTier1To2, u, outPos, 0.03);
    sy = 1.0 + impactSquashDelta(t, 5.25, 0.20, 0.26);
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: 1.0 };
  }

  // 00:09.75 .. 00:11.35: Rolls onto sleeping fox's fluffy tail (ref_10 at t=10.0, ref_11 at t=11.0!)
  if (t < 11.35) {
    if (t < 10.6) {
      const u = easeOutCubic((t - 9.75) / 0.85);
      outPos.lerpVectors(ORB_T2_TRACK_END, ORB_FOX_TAIL_MID, u);
      outPos.y -= Math.sin(u * Math.PI) * 0.05;
      sy = 1.0 - Math.sin(u * Math.PI) * 0.08;
    } else {
      const u = smoothstep(10.6, 11.35, t);
      outPos.lerpVectors(ORB_FOX_TAIL_MID, ORB_FOX_TAIL_LAUNCH, u * 0.45);
      // Coiling compression on tail before catapult whip!
      sy = 1.0 - Math.sin(u * Math.PI) * 0.14;
    }
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: 1.0 };
  }

  // 00:11.35 .. 00:13.00: Fox tail WHIPS upward (ref_12 at t=12.0!) landing squarely atop Tier 3 tallest sunflower at t=13.00 (ref_13!)
  if (t < 13.00) {
    const u = (t - 11.35) / 1.65;
    const launchStart = new THREE.Vector3().lerpVectors(ORB_FOX_TAIL_MID, ORB_FOX_TAIL_LAUNCH, 0.45);
    sampleArc(launchStart, ORB_SUNFLOWER_0, u, 2.75, outPos);
    // Elastic whip launch stretch decaying into smooth parabolic flight + arrival squash at t=13.0!
    sy = 1.0 + Math.exp(-u * 4.5) * 0.24 + Math.abs(u - 0.5) * 0.08 + impactSquashDelta(t, 13.00, 0.26, 0.24);
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: 1.0 };
  }

  // 00:13.00 .. 00:13.84: 3-step elastic trampoline bounce across the 3 giant sunflowers (ref_13 kissing sunflower 0 at t=13.00!)
  if (t < 13.84) {
    if (t < 13.30) {
      const u = (t - 13.00) / 0.30;
      sampleArc(ORB_SUNFLOWER_0, ORB_SUNFLOWER_1, u, 0.48, outPos);
      sy = 1.0 + impactSquashDelta(t, 13.00, 0.26, 0.24);
    } else if (t < 13.58) {
      const u = (t - 13.30) / 0.28;
      sampleArc(ORB_SUNFLOWER_1, ORB_SUNFLOWER_2, u, 0.46, outPos);
      sy = 1.0 + impactSquashDelta(t, 13.30, 0.24, 0.24);
    } else {
      const u = (t - 13.58) / 0.26;
      sampleArc(ORB_SUNFLOWER_2, ORB_T3_TRACK_START, u, 0.42, outPos);
      sy = 1.0 + impactSquashDelta(t, 13.58, 0.22, 0.24);
    }
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: 1.0 };
  }

  // 00:13.84 .. 00:17.42: Tier 3 daisies (ref_14,15) -> left U-turn (ref_16 at t=16.0!) -> Tier 4 ferns (ref_17 at t=17.0!)
  if (t < 17.42) {
    let u: number;
    if (t < 15.45) {
      u = lerp(0.0, 0.38, (t - 13.84) / 1.61);
    } else if (t < 16.45) {
      u = lerp(0.38, 0.65, (t - 15.45) / 1.00);
    } else {
      u = lerp(0.65, 1.0, (t - 16.45) / 0.97);
    }
    sampleTrackOrb(curveTier3To4, u, outPos, 0.03);
    sy = 1.0 + impactSquashDelta(t, 13.84, 0.20, 0.25);
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: 1.0 };
  }

  // 00:17.42 .. 00:17.70: Hops cleanly off Tier 4 track into giant frog's open mouth!
  if (t < 17.70) {
    const u = (t - 17.42) / 0.28;
    sampleArc(ORB_T4_TRACK_END, ORB_FROG_MOUTH, u, 0.35, outPos);
    sy = 1.0 + Math.sin(u * Math.PI) * 0.14;
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: lerp(1.0, 0.72, u) };
  }

  // 00:17.70 .. 00:19.62: Swallowed inside frog during green awakening, cheek puff (ref_18) & squint (ref_19)!
  if (t < 19.62) {
    outPos.copy(ORB_FROG_MOUTH);
    applyVolumeSquash(1.0, outSquash);
    return { visible: false, scale: 0.5 };
  }

  // 00:19.62 .. 00:20.78: Frog SPITS orb high into open cream sky (ref_20 apex cleanly framed at t=20.0!) plunging into Tier 5 pond!
  if (t < 20.78) {
    const u = (t - 19.62) / 1.16;
    sampleArc(ORB_FROG_MOUTH, ORB_POND_SPLASH, u, 2.72, outPos);
    // Explosive cork-pop spit stretch at launch
    sy = 1.0 + Math.exp(-u * 5.0) * 0.28 + Math.abs(u - 0.5) * 0.10;
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: lerp(0.84, 1.0, smoothstep(0, 0.15, u)) };
  }

  // 00:20.78 .. 00:21.55: Momentarily submerged beneath blue pond splash ripples (ref_21 at t=21.0!)
  if (t < 21.55) {
    outPos.copy(ORB_POND_SPLASH);
    outPos.y -= 0.25;
    applyVolumeSquash(1.0, outSquash);
    return { visible: false, scale: 0.9 };
  }

  // 00:21.55 .. 00:22.15: Rising out of pond perched cleanly atop breaching blue fish's snout (ref_22 at t=22.0!)
  if (t < 22.15) {
    const u = smoothstep(21.55, 22.05, t);
    outPos.lerpVectors(ORB_POND_SPLASH, ORB_FISH_BOOP, u);
    // Cute gentle tactile boop squash as orb balances on fish forehead
    sy = 1.0 - Math.sin(u * Math.PI) * 0.12 + impactSquashDelta(t, 22.0, 0.16, 0.22);
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: 1.0 };
  }

  // 00:22.15 .. 00:23.10: Fish boops orb leftward in lively arc onto Tier 5 wooden track (ref_23 at t=23.0!)
  if (t < 23.10) {
    const u = (t - 22.15) / 0.95;
    sampleArc(ORB_FISH_BOOP, ORB_T5_TRACK_START, u, 0.85, outPos);
    sy = 1.0 + Math.exp(-u * 4.5) * 0.18 + Math.abs(u - 0.5) * 0.08;
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: 1.0 };
  }

  // 00:23.10 .. 00:26.68: Tier 5 track -> curved wooden trestle chute (ref_24) -> Tier 6 bellflowers (ref_25, ref_26!)
  if (t < 26.68) {
    let u: number;
    if (t < 23.60) {
      u = lerp(0.0, 0.18, (t - 23.10) / 0.50);
    } else if (t < 24.62) {
      u = lerp(0.18, 0.58, (t - 23.60) / 1.02);
    } else if (t < 26.05) {
      // Smooth run under bellflowers: u=0.67 at t=25.0 (cleanly under Bellflower #1!), u=0.925 at t=26.0 (between #4 & uncolored #5 = ref_26!)
      u = lerp(0.58, 0.935, (t - 24.62) / 1.43);
    } else {
      u = lerp(0.935, 1.0, (t - 26.05) / 0.63);
    }
    sampleTrackOrb(curveTier5To6, u, outPos, 0.03);
    sy = 1.0 + impactSquashDelta(t, 23.10, 0.22, 0.26);
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: 1.0 };
  }

  // 00:26.68 .. 00:27.08: Rolls onto mole mound & popped upward by whiskered mole's pink nose (ref_27 at t=27.0!)
  if (t < 27.08) {
    const u = smoothstep(26.68, 27.02, t);
    sampleArc(ORB_T6_TRACK_END, ORB_MOLE_BOOP, u, 0.25, outPos);
    sy = 1.0 + impactSquashDelta(t, 26.95, 0.22, 0.24);
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: 1.0 };
  }

  // 00:27.08 .. 00:27.72: Arcs off mole's nose forward/down onto top entry of giant purple snail's spiral shell!
  if (t < 27.72) {
    const u = (t - 27.08) / 0.64;
    sampleArc(ORB_MOLE_BOOP, ORB_SNAIL_START, u, 0.72, outPos);
    sy = 1.0 + Math.exp(-u * 4.5) * 0.20;
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: 1.0 };
  }

  // 00:27.72 .. 00:29.45: Spirals down inside purple snail's carved shell chute (ref_28 at t=28.0, ref_29 at t=29.0!)
  if (t < 29.45) {
    const u = easeInOutQuad((t - 27.72) / 1.73);
    // Clean +0.12 clearance inside concave groove so orb never clips snail lip!
    sampleTrackOrb(curveSnailChute, u, outPos, 0.12);
    sy = 1.0 + impactSquashDelta(t, 27.72, 0.20, 0.26);
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: 1.0 };
  }

  // 00:29.45 .. 00:30.54: Rolls around Tier 7 well-rim track -> 90° bend -> wooden spout & latch gate (ref_30 at t=30.0!)
  if (t < 30.54) {
    const u = (t - 29.45) / 1.09;
    sampleTrackOrb(curveTier7ToSpout, u, outPos, 0.03);
    sy = 1.0 + impactSquashDelta(t, 30.42, 0.16, 0.22);
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: 1.0 };
  }

  // 00:30.54 .. 00:31.26: Bumps latch gate & drops cleanly mid-air toward green moss seesaw dish (ref_31 clearly mid-drop at t=31.0!)
  if (t < 31.26) {
    const u = (t - 30.54) / 0.72;
    const dropU = u * u;
    outPos.set(
      lerp(ORB_SPOUT_TIP.x, ORB_DISH_REST.x, u),
      lerp(ORB_SPOUT_TIP.y, ORB_DISH_REST.y, dropU),
      lerp(ORB_SPOUT_TIP.z, ORB_DISH_REST.z, u),
    );
    sy = 1.0 + u * 0.18;
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: 1.0 };
  }

  // 00:31.26 .. 00:31.78: Lands with juicy cushion squash in green moss dish as pumpkin plummets onto seesaw!
  if (t < 31.78) {
    outPos.copy(ORB_DISH_REST);
    sy = 1.0 + impactSquashDelta(t, 31.26, 0.28, 0.34);
    applyVolumeSquash(sy, outSquash);
    return { visible: true, scale: 1.0 };
  }

  // 00:31.78 .. 00:32.60: Catapulted straight SKYWARD at high speed (vertical 7-band rainbow streak in ref_32!)
  if (t < 32.60) {
    const u = (t - 31.78) / 0.82;
    outPos.lerpVectors(ORB_DISH_REST, ORB_LAUNCH_APEX, easeOutCubic(u));
    // Strong rocket-launch vertical stretch!
    sy = lerp(1.42, 1.15, u);
    applyVolumeSquash(sy, outSquash);
    return { visible: u < 0.72, scale: lerp(1.0, 0.72, u) };
  }

  // 00:32.60 .. 00:36.00: Absorbed into smooth raincloud (7 ROYGBIV dots at ref_33 -> rainbow bloom ref_34,35 -> loop!)
  outPos.copy(ANCHORS.cloudFinalePos);
  applyVolumeSquash(1.0, outSquash);
  return { visible: false, scale: 0.01 };
}

/**
 * Pure, deterministic evaluation of the entire 36.0s animated world at any time `rawTime`.
 * Guarantees frame t=0.0 === t=36.0 bit-for-bit.
 */
export function evaluateChoreography(rawTime: number): AnimationState {
  const t = ((rawTime % LOOP_DURATION) + LOOP_DURATION) % LOOP_DURATION;
  const phase = getPhase(t);
  const boilFrame = Math.floor(t * BOIL_FPS);

  // 1. Orb position & numerical velocity
  const orbPos = new THREE.Vector3();
  const orbSquash = new THREE.Vector3(1, 1, 1);
  const { visible: orbVisible, scale: orbScale } = computeOrbKinematics(t, orbPos, orbSquash);

  const nextPos = new THREE.Vector3();
  const dummySquash = new THREE.Vector3();
  const dt = 0.02;
  computeOrbKinematics((t + dt) % LOOP_DURATION, nextPos, dummySquash);
  const orbVel = nextPos.sub(orbPos).divideScalar(dt);

  // 2. Orb collected ROYGBIV color bands (0..7)
  let orbColorCount = 0;
  if (t >= 3.65 && t < 32.8) {
    orbColorCount =
      smoothstep(3.60, 3.85, t) + // 1: Red (Tier 1 toadstools, 1.0 at ref_04!)
      smoothstep(8.45, 8.95, t) + // 2: Orange (Tier 2 entry, ~2.0 at ref_09/10!)
      smoothstep(12.82, 13.05, t) + // 3: Yellow (Tier 3 sunflowers, 3.0 at ref_13!)
      smoothstep(17.75, 18.45, t) + // 4: Green (inside frog gulp, 4.0 at ref_20!)
      smoothstep(21.10, 21.85, t) + // 5: Blue (pond + fish breach, 5.0 at ref_22!)
      smoothstep(25.15, 26.25, t) + // 6: Indigo (5 drooping bellflowers, ~5.8 at ref_26, 6.0 at ref_27!)
      smoothstep(27.65, 28.05, t); // 7: Violet (purple snail chute, 7.0 at ref_28..31!)
  }
  const orbLiquidPhase = t * 1.65;

  // 3. Global saturation & per-tier progressive color awakening (0=red..6=violet)
  let globalSaturation: number;
  if (t < 1.55) {
    globalSaturation = 1.0 - smoothstep(0.22, 1.28, t);
  } else if (t < 32.2) {
    globalSaturation = 0.0;
  } else {
    globalSaturation = smoothstep(32.2, 32.85, t);
  }

  const tierProgress: [number, number, number, number, number, number, number] = [
    Math.max(globalSaturation, smoothstep(3.55, 4.10, t)), // Tier 1 RED
    Math.max(globalSaturation, smoothstep(8.35, 9.45, t)), // Tier 2 ORANGE
    Math.max(globalSaturation, smoothstep(12.75, 13.35, t)), // Tier 3 YELLOW
    Math.max(globalSaturation, smoothstep(17.25, 18.25, t)), // Tier 4 GREEN
    Math.max(globalSaturation, smoothstep(20.72, 21.35, t)), // Tier 5 BLUE
    Math.max(globalSaturation, smoothstep(24.90, 26.55, t)), // Tier 6 INDIGO
    Math.max(globalSaturation, smoothstep(27.65, 28.45, t)), // Tier 7 VIOLET
  ];

  if (t < 1.55) {
    for (let i = 0; i < 7; i++) {
      tierProgress[i] = globalSaturation;
    }
  }

  // 4. Individual 5 Bellflowers (Tier 6): awaken ONE BY ONE right as orb rolls beneath them
  const bellHitTimes = [25.08, 25.30, 25.54, 25.78, 26.22] as const;
  const bellflowerProgress: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  const bellflowerSway: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  for (let i = 0; i < 5; i++) {
    bellflowerProgress[i] =
      t < 1.55
        ? globalSaturation
        : Math.max(globalSaturation, smoothstep(bellHitTimes[i] - 0.08, bellHitTimes[i] + 0.14, t));
    bellflowerSway[i] = bounceImpulse(t, bellHitTimes[i], 0.95);
  }

  // 5. Tier 4 Fern uncurling progress
  const fernCurlProgress =
    t < 1.55 ? 1.0 : Math.max(globalSaturation, smoothstep(17.15, 18.25, t));

  // 6. Sky Elements: Cloud, Rain, Droplet Birth, 7 Cloud Dots, Rainbow Arch, Sun
  const cloudPos = new THREE.Vector3();
  let cloudScale = 1.0;
  if (t < 1.45) {
    const u = easeInOutQuad(t / 1.15);
    cloudPos.lerpVectors(ANCHORS.cloudRestRight, ANCHORS.cloudCenterRain, u);
    // Grow cloud +22% as it sweeps over center-right raining (matches bolder ref_01 cloud!)
    cloudScale = lerp(1.0, 1.24, smoothstep(0.20, 0.95, t));
  } else if (t < 4.5) {
    cloudPos.copy(ANCHORS.cloudCenterRain);
    cloudScale = 1.24;
  } else if (t < 32.5) {
    cloudPos.copy(ANCHORS.cloudFinalePos);
  } else if (t < 33.76) {
    // Large smooth hero raincloud filling upper ~55% of ref_33 with 7 bold ROYGBIV crayon dots!
    cloudPos.set(ANCHORS.cloudFinalePos.x, 14.1, ANCHORS.cloudFinalePos.z + 1.8);
    cloudScale = 1.92;
  } else if (t < 35.0) {
    // Cleanly vanished during rainbow bloom (ref_34, ref_35 have clear cream sky w/ NO cloud blocking sun!)
    cloudPos.set(22.0, ANCHORS.cloudRestRight.y, ANCHORS.cloudRestRight.z);
    cloudScale = 0.0;
  } else {
    // 00:35.0 -> 00:36.0: Glides smoothly back in from far right edge so t=36.0 === t=0.0!
    const u = (t - 35.0) / 1.0;
    const offscreenRight = new THREE.Vector3(21.2, ANCHORS.cloudRestRight.y, ANCHORS.cloudRestRight.z);
    cloudPos.lerpVectors(offscreenRight, ANCHORS.cloudRestRight, easeInOutQuad(u));
    cloudScale = 1.0;
  }

  let rainIntensity = 0;
  if (t >= 0.45 && t <= 5.6) {
    rainIntensity = smoothstep(0.45, 1.0, t) * (1.0 - smoothstep(4.5, 5.6, t));
  }

  const dropletBirthProgress =
    t >= 1.65 && t <= 2.45
      ? smoothstep(1.65, 2.05, t) * (1.0 - smoothstep(2.18, 2.45, t))
      : 0;

  const cloudDotsProgress =
    t >= 32.65 && t <= 33.95
      ? smoothstep(32.65, 33.10, t) * (1.0 - smoothstep(33.75, 33.95, t))
      : 0;

  let rainbowStart = 0;
  let rainbowEnd = 0;
  if (t < 1.45) {
    rainbowStart = 0.0;
    rainbowEnd = 1.0 - smoothstep(0.10, 1.25, t);
  } else if (t >= 33.75) {
    const bloom = smoothstep(33.75, 34.75, t);
    rainbowStart = lerp(0.36, 0.0, bloom);
    rainbowEnd = lerp(0.64, 1.0, bloom);
  }

  let sunScale = 0;
  if (t < 0.85) {
    sunScale = 1.0 - smoothstep(0.12, 0.72, t);
  } else if (t >= 33.75) {
    // Blooms swiftly right at cut so ref_34 shows full cheerful golden sun under painting rainbow!
    sunScale = smoothstep(33.75, 34.04, t);
  }

  // 7. Hero Flora & Character Acting Channels
  const toadstoolBounce =
    bounceImpulse(t, 3.65, 0.55) + bounceImpulse(t, 4.55, 0.55);

  let foxWake = 0;
  let foxTailFlick = 0;
  let foxLookUp = 0;
  if (t >= 9.8 && t < 33.8) {
    const stayAwakeFadeOut = 1.0 - smoothstep(33.2, 33.8, t);
    foxWake = smoothstep(11.20, 11.55, t) * stayAwakeFadeOut;
    foxLookUp = smoothstep(11.25, 11.65, t) * (1.0 - smoothstep(14.5, 16.0, t));
    if (t < 10.65) {
      foxTailFlick = -0.14 * smoothstep(9.85, 10.2, t);
    } else if (t < 11.45) {
      foxTailFlick = lerp(-0.14, 1.0, easeOutCubic((t - 10.65) / 0.80));
    } else {
      foxTailFlick = (1.0 - smoothstep(13.8, 15.5, t)) * stayAwakeFadeOut;
    }
  }

  // 3 Giant Sunflowers bounce impulses (extended duration for lush elastic damped sinusoidal rebound!)
  const sunflowerBounces: [number, number, number] = [
    bounceImpulse(t, 13.00, 0.85),
    bounceImpulse(t, 13.30, 0.85),
    bounceImpulse(t, 13.58, 0.85),
  ];

  // Giant Plump Green Frog
  const frogColorProgress =
    t < 1.55 ? globalSaturation : Math.max(globalSaturation, smoothstep(17.45, 18.05, t));
  const frogMouthOpen =
    smoothstep(17.18, 17.48, t) * (1.0 - smoothstep(17.58, 17.78, t)) +
    smoothstep(19.50, 19.66, t) * (1.0 - smoothstep(19.82, 20.15, t));
  const frogPuff =
    smoothstep(17.72, 18.18, t) * (1.0 - smoothstep(19.52, 19.72, t));
  const frogSquint =
    smoothstep(18.55, 18.92, t) * (1.0 - smoothstep(19.52, 19.72, t));
  const frogSpit = bounceImpulse(t, 19.60, 0.62);

  // Tier 5 Pond Splash & Breaching Blue Fish
  const pondSplashTime = t >= 20.72 && t < 24.5 ? t - 20.72 : -1;
  let fishBreach = 0;
  if (t >= 21.45 && t <= 23.55) {
    if (t < 22.10) {
      fishBreach = lerp(0.0, 0.5, smoothstep(21.45, 22.05, t));
    } else {
      fishBreach = lerp(0.5, 1.0, smoothstep(22.10, 23.45, t));
    }
  }
  const fishPeek = smoothstep(31.2, 31.7, t) * (1.0 - smoothstep(33.5, 34.0, t));

  // Tier 6 Mole & Dirt Clods
  let molePop = 0;
  let moleClods = 0;
  if (t >= 26.55 && t < 33.8) {
    const fadeBack = 1.0 - smoothstep(33.0, 33.8, t);
    const popUp = smoothstep(26.55, 26.95, t);
    const settle = lerp(1.0, 0.72, smoothstep(27.35, 27.85, t));
    molePop = popUp * settle * fadeBack;
    moleClods = smoothstep(26.58, 27.05, t) * fadeBack;
  }

  // Tier 7 Snail Eye Tracking
  const snailEyeTrack =
    t >= 27.6 && t < 30.8
      ? smoothstep(27.6, 30.2, t)
      : t >= 31.5 && t < 33.5
        ? 0.85
        : 0.25;

  // Central Well Spout Latch Gate, Seesaw, Pumpkin & Vertical Launch Streak
  const gateBump =
    t >= 30.38 && t <= 32.5
      ? smoothstep(30.38, 30.68, t) * (1.0 - smoothstep(31.8, 32.4, t))
      : 0;

  let pumpkinY: number;
  let seesawAngle: number;
  if (t < 3.8) {
    pumpkinY = ANCHORS.pumpkinRestY;
    seesawAngle = 0.18;
  } else if (t < 5.0) {
    const u = smoothstep(3.8, 5.0, t);
    pumpkinY = lerp(ANCHORS.pumpkinRestY, ANCHORS.pumpkinHoistedY, u);
    seesawAngle = lerp(0.18, -0.05, u);
  } else if (t < 31.35) {
    pumpkinY = ANCHORS.pumpkinHoistedY;
    seesawAngle = -0.05;
  } else if (t < 31.78) {
    const u = (t - 31.35) / 0.43;
    const grav = u * u;
    pumpkinY = lerp(ANCHORS.pumpkinHoistedY, ANCHORS.pumpkinRestY, grav);
    seesawAngle = lerp(-0.05, 0.22, smoothstep(0.74, 1.0, u));
  } else {
    // Weighty pumpkin impact recoil + springy seesaw rebound!
    const settleBounce = bounceImpulse(t, 31.78, 0.65);
    pumpkinY = ANCHORS.pumpkinRestY + Math.max(0, settleBounce) * 0.14;
    seesawAngle = 0.18 + settleBounce * 0.065;
  }

  let launchStreakProgress = 0;
  if (t >= 31.76 && t <= 32.85) {
    const rise = smoothstep(31.76, 31.98, t);
    const fade = 1.0 - smoothstep(32.35, 32.85, t);
    launchStreakProgress = rise * fade;
  }

  // 8. Color Wave Origin & Radius
  const waveOrigin = orbPos.clone();
  let waveRadius = 0.0;
  if (t >= 3.55 && t < 32.3) {
    waveRadius = 3.2;
  } else if (t < 1.55) {
    waveOrigin.set(lerp(14, -14, smoothstep(0.15, 1.25, t)), 5.0, -5.0);
    waveRadius = 0.0;
  }

  return {
    t,
    phase,
    globalSaturation,
    tierProgress,
    bellflowerProgress,
    bellflowerSway,
    fernCurlProgress,
    orbPos,
    orbVel,
    orbScale,
    orbSquash,
    orbVisible,
    orbColorCount,
    orbLiquidPhase,
    cloudPos,
    cloudScale,
    rainIntensity,
    dropletBirthProgress,
    cloudDotsProgress,
    rainbowStart,
    rainbowEnd,
    sunScale,
    toadstoolBounce,
    foxWake,
    foxTailFlick,
    foxLookUp,
    sunflowerBounces,
    frogMouthOpen,
    frogPuff,
    frogSquint,
    frogSpit,
    frogColorProgress,
    pondSplashTime,
    fishBreach,
    fishPeek,
    molePop,
    moleClods,
    snailEyeTrack,
    gateBump,
    seesawAngle,
    pumpkinY,
    launchStreakProgress,
    waveOrigin,
    waveRadius,
    boilFrame,
  };
}
