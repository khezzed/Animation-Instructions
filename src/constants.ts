import * as THREE from 'three';
import type { TierSpec, TierIndex } from './types';

/** Exact seamless loop duration in seconds. Frame t=0.0 === t=36.0. */
export const LOOP_DURATION = 36.0;
export const TARGET_FPS = 30;
export const BOIL_FPS = 8;

/** Vertex attribute name used by geometry builders and outlinePass G-buffer for per-brick/plank/part outlines. */
export const PART_ID_ATTRIBUTE = 'aPartId';

/** Shared geometry dimensions. */
export const R_WELL = 2.2;
export const WELL_FLOOR_Y = 0.0;
export const ORB_RADIUS = 0.28;
export const TRACK_WIDTH = 0.64;
export const TRACK_RAIL_HEIGHT = 0.16;
export const TRACK_FLOOR_THICKNESS = 0.08;
/** Vertical offset from tier surface Y to rolling orb center on a wooden track. */
export const TRACK_ORB_Y_OFFSET = TRACK_FLOOR_THICKNESS + ORB_RADIUS;

/**
 * Polar helper matching the semicircular amphitheater facing +Z camera:
 * - theta = 0      -> +X (right edge at z=0)
 * - theta = PI / 2 -> -Z (back center at x=0)
 * - theta = PI     -> -X (left edge at z=0)
 */
export function tierPos(r: number, theta: number, y: number): THREE.Vector3 {
  return new THREE.Vector3(r * Math.cos(theta), y, -r * Math.sin(theta));
}

export function tierPosTuple(r: number, theta: number, y: number): [number, number, number] {
  return [r * Math.cos(theta), y, -r * Math.sin(theta)];
}

/**
 * 7 concentric semicircular terraces ordered by TierIndex:
 * 0 = Red (outermost, highest) ... 6 = Violet (innermost, around central well).
 */
export const TIERS: readonly TierSpec[] = [
  {
    index: 0,
    name: 'red',
    rInner: 10.9,
    rOuter: 12.5,
    rMid: 11.7,
    y: 8.8,
    wallHeight: 1.2,
    colorHex: '#d94c48',
    shadowHex: '#9b2b29',
    accentHex: '#e66e65',
  },
  {
    index: 1,
    name: 'orange',
    rInner: 9.4,
    rOuter: 10.9,
    rMid: 10.15,
    y: 7.6,
    wallHeight: 1.2,
    colorHex: '#ea8d42',
    shadowHex: '#b35720',
    accentHex: '#f5b06b',
  },
  {
    index: 2,
    name: 'yellow',
    rInner: 7.9,
    rOuter: 9.4,
    rMid: 8.65,
    y: 6.4,
    wallHeight: 1.2,
    colorHex: '#efd256',
    shadowHex: '#c09a26',
    accentHex: '#f8e487',
  },
  {
    index: 3,
    name: 'green',
    rInner: 6.4,
    rOuter: 7.9,
    rMid: 7.15,
    y: 5.2,
    wallHeight: 1.2,
    colorHex: '#6cb35c',
    shadowHex: '#3e7936',
    accentHex: '#a3d485',
  },
  {
    index: 4,
    name: 'blue',
    rInner: 4.9,
    rOuter: 6.4,
    rMid: 5.65,
    y: 4.0,
    wallHeight: 1.2,
    colorHex: '#63a7d8',
    shadowHex: '#3970a3',
    accentHex: '#9fd2ee',
  },
  {
    index: 5,
    name: 'indigo',
    rInner: 3.5,
    rOuter: 4.9,
    rMid: 4.2,
    y: 2.8,
    wallHeight: 1.2,
    colorHex: '#655da9',
    shadowHex: '#3f3879',
    accentHex: '#8d86cf',
  },
  {
    index: 6,
    name: 'violet',
    rInner: 2.2,
    rOuter: 3.5,
    rMid: 2.85,
    y: 1.6,
    wallHeight: 1.6,
    colorHex: '#9c6ec4',
    shadowHex: '#6b4291',
    accentHex: '#c6a5e4',
  },
] as const;

export function getTier(index: TierIndex): TierSpec {
  return TIERS[index];
}

/** Master Colored-Pencil & Watercolor Paper Palette (sampled directly from ref_frames). */
export const PALETTE = {
  paperCream: '#efe9db',
  paperLight: '#f6f1e6',
  paperWarmShadow: '#d9d0bd',
  inkDark: '#2e261f',
  inkSketch: '#837a6f',
  graphiteHatch: '#9e9588',

  stoneCream: '#e8e1d2',
  stoneShadow: '#b9af9c',
  woodWarm: '#c99f6f',
  woodShadow: '#8d623b',
  woodDark: '#6b492b',
  earthBrown: '#a07d5e',
  earthShadow: '#6d4e36',
  pebbleCream: '#ebe5d8',

  leafGreen: '#5ea152',
  leafDark: '#366931',
  mossGreen: '#78b060',

  // ROYGBIV ordered array for orb ribbons, rainbow arch, cloud dots, launch streak
  roygbiv: [
    '#d94c48', // Red
    '#ea8d42', // Orange
    '#efd256', // Yellow
    '#6cb35c', // Green
    '#63a7d8', // Blue
    '#655da9', // Indigo
    '#9c6ec4', // Violet
  ] as const,

  // Hero character colors
  foxFur: '#e6843c',
  foxFurShadow: '#b55620',
  foxCream: '#f4eee0',
  foxDarkTip: '#4d3a30',

  frogGreen: '#72b462',
  frogDarkGreen: '#437d3a',
  frogBelly: '#cbe2a2',

  fishBlue: '#5180c5',
  fishDarkBlue: '#2f5391',
  waterShallow: '#a4d5ee',
  waterDeep: '#6aa9d6',

  moleFur: '#514c66',
  moleMuzzle: '#e6ddd2',
  moleNose: '#e990a2',

  snailPurple: '#9b73c4',
  snailDarkPurple: '#6b4794',
  snailGrooveRim: '#d9c8eb',

  pumpkinOrange: '#e47d34',
  pumpkinShadow: '#ad4b1a',

  cloudLight: '#d8dfec',
  cloudMid: '#a2b0c9',
  cloudShadow: '#7685a2',
  sunYellow: '#f3d45a',
  sunRayOrange: '#e6a83c',

  orbGlassTint: '#e8f3fc',
  orbHighlight: '#ffffff',
} as const;

/**
 * Hero Anchor Coordinates (world space, standing on tier surfaces).
 * Used identically by flora, characters, world, choreography, and camera!
 */
export const ANCHORS = {
  // Tier 1 (RED, y = 8.8)
  toadstoolLeft: tierPos(11.65, 0.465 * Math.PI, 8.8),
  toadstoolMidSmall: tierPos(11.6, 0.435 * Math.PI, 8.8),
  toadstoolRight: tierPos(11.7, 0.40 * Math.PI, 8.8),
  toadstoolFoxBack: tierPos(11.45, 0.495 * Math.PI, 8.8),
  tulipRowAngles: [
    0.525 * Math.PI,
    0.55 * Math.PI,
    0.575 * Math.PI,
    0.60 * Math.PI,
    0.625 * Math.PI,
    0.65 * Math.PI,
  ] as readonly number[],
  tulipRowRadius: 12.02,

  // Tier 2 (ORANGE, y = 7.6)
  orangeMushroomClusterA: tierPos(10.45, 0.615 * Math.PI, 7.6),
  orangeMushroomClusterB: tierPos(10.42, 0.575 * Math.PI, 7.6),
  foxBody: tierPos(10.05, 0.482 * Math.PI, 7.6),
  /** Point on the fox's flat tail laid along the Tier 2 wooden track where orb rolls & launches. */
  foxTailCatch: tierPos(9.92, 0.522 * Math.PI, 7.6 + TRACK_FLOOR_THICKNESS + 0.16),

  // Tier 3 (YELLOW, y = 6.4) - 3 giant stair-stepped bouncing sunflowers (right -> left)
  sunflowerBases: [
    tierPos(8.75, 0.405 * Math.PI, 6.4), // 0: Tallest right
    tierPos(8.75, 0.448 * Math.PI, 6.4), // 1: Medium middle
    tierPos(8.75, 0.490 * Math.PI, 6.4), // 2: Shortest left
  ] as readonly THREE.Vector3[],
  /** Exact impact center points atop the 3 tilted sunflower seed disks. */
  sunflowerDiskCenters: [
    tierPos(8.62, 0.405 * Math.PI, 8.38),
    tierPos(8.62, 0.448 * Math.PI, 7.92),
    tierPos(8.62, 0.490 * Math.PI, 7.45),
  ] as readonly THREE.Vector3[],
  daisyRowAngles: [
    0.535 * Math.PI,
    0.562 * Math.PI,
    0.589 * Math.PI,
    0.616 * Math.PI,
    0.643 * Math.PI,
  ] as readonly number[],
  daisyRowRadius: 9.02,

  // Tier 4 (GREEN, y = 5.2)
  fernBedAngles: [
    0.65 * Math.PI,
    0.628 * Math.PI,
    0.606 * Math.PI,
    0.584 * Math.PI,
    0.562 * Math.PI,
    0.540 * Math.PI,
    0.518 * Math.PI,
  ] as readonly number[],
  fernBedRadius: 7.48,
  frogPad: tierPos(7.10, 0.468 * Math.PI, 5.2),
  /** Mouth target where orb enters & spits out of frog. */
  frogMouth: tierPos(7.02, 0.488 * Math.PI, 5.2 + 0.92),

  // Tier 5 (BLUE, y = 4.0)
  pondCenter: tierPos(5.65, 0.46 * Math.PI, 4.0),
  pondThetaMin: 0.36 * Math.PI,
  pondThetaMax: 0.555 * Math.PI,
  pondRMin: 5.08,
  pondRMax: 6.22,
  /** Splash point where frog's spit lands in pond. */
  pondSplashPos: tierPos(5.65, 0.475 * Math.PI, 4.04),
  /** Point where breaching blue fish boops orb with its snout. */
  fishBoopPos: tierPos(5.62, 0.468 * Math.PI, 4.82),
  cattailsPos: tierPos(5.78, 0.375 * Math.PI, 4.0),

  // Tier 6 (INDIGO, y = 2.8)
  bellflowerAngles: [
    0.625 * Math.PI,
    0.585 * Math.PI,
    0.545 * Math.PI,
    0.505 * Math.PI,
    0.465 * Math.PI,
  ] as readonly number[],
  bellflowerRadius: 4.54,
  moleMound: tierPos(4.12, 0.412 * Math.PI, 2.8),
  /** Top of mole's pink nose when popped up to boop orb. */
  moleBoopPos: tierPos(4.06, 0.415 * Math.PI, 2.8 + 0.88),

  // Tier 7 (VIOLET, y = 1.6)
  snailPos: tierPos(2.86, 0.365 * Math.PI, 1.6),
  snailHeadPos: tierPos(2.82, 0.515 * Math.PI, 1.6 + 0.92),
  /** Left well spout exit lip directly above seesaw dish. */
  wellSpoutTip: new THREE.Vector3(-1.42, 1.6 + TRACK_FLOOR_THICKNESS, -0.72),
  wellGatePos: new THREE.Vector3(-1.44, 1.6 + TRACK_FLOOR_THICKNESS + 0.24, -0.78),

  // Central Well Mechanism (y = 0.0)
  wellCenter: new THREE.Vector3(0, 0, 0),
  gantryLeftPost: new THREE.Vector3(-2.35, 1.6, -0.58),
  gantryRightPost: new THREE.Vector3(2.35, 1.6, -0.58),
  gantryTopY: 6.35,
  pulleyAnchor: new THREE.Vector3(0.32, 6.18, -0.72),
  seesawFulcrum: new THREE.Vector3(-0.08, 0.18, -0.72),
  seesawDishRest: new THREE.Vector3(-1.42, 0.36, -0.72),
  pumpkinRestPos: new THREE.Vector3(0.32, 1.08, -0.72),
  pumpkinHoistedY: 4.85,
  pumpkinRestY: 1.08,

  // Sky Elements
  rainbowCenter: new THREE.Vector3(0, 6.4, -15.6),
  rainbowInnerRadius: 12.4,
  rainbowOuterRadius: 16.0,
  sunPos: new THREE.Vector3(3.8, 15.6, -15.0),
  cloudRestRight: new THREE.Vector3(12.8, 16.4, -13.0),
  cloudCenterRain: new THREE.Vector3(2.2, 16.4, -12.0),
  cloudFinalePos: new THREE.Vector3(0.0, 14.3, -10.2),
} as const;

/**
 * Exact 3D Track Centerline Waypoints (floor surface top = tier.y + TRACK_FLOOR_THICKNESS).
 * BOTH world/tracks.ts (mesh extrusion) AND choreography.ts (orb rolling) consume these exact arrays!
 * Each point is the track bed floor center; orb center rides at `point.y + ORB_RADIUS`.
 *
 * Ramp clearance invariant: every U-turn & chute stays at or above `upperTier.y + TRACK_FLOOR_THICKNESS`
 * until radially clearing `upperTier.rInner`, guaranteeing zero soil clipping!
 */
export const TRACK_WAYPOINTS = {
  /** Tier 1 RED track: right-center (left of toadstools) -> left past tulips -> 180° U-turn ramp down to Tier 2 left. */
  tier1ToTier2: [
    tierPos(11.35, 0.505 * Math.PI, 8.8 + TRACK_FLOOR_THICKNESS),
    tierPos(11.35, 0.542 * Math.PI, 8.8 + TRACK_FLOOR_THICKNESS),
    tierPos(11.35, 0.580 * Math.PI, 8.8 + TRACK_FLOOR_THICKNESS),
    tierPos(11.35, 0.618 * Math.PI, 8.8 + TRACK_FLOOR_THICKNESS),
    tierPos(11.30, 0.654 * Math.PI, 8.80 + TRACK_FLOOR_THICKNESS),
    // 180-degree U-turn: stays above Tier 1 red soil (r>=10.9) until clearing inner brick rim, then descends smoothly!
    tierPos(10.84, 0.688 * Math.PI, 8.78 + TRACK_FLOOR_THICKNESS),
    tierPos(10.38, 0.696 * Math.PI, 8.30 + TRACK_FLOOR_THICKNESS),
    tierPos(10.04, 0.680 * Math.PI, 7.84 + TRACK_FLOOR_THICKNESS),
    tierPos(9.92, 0.650 * Math.PI, 7.62 + TRACK_FLOOR_THICKNESS),
    // Tier 2 ORANGE straight/curved run rightward past orange mushrooms up to fox tail
    tierPos(9.92, 0.618 * Math.PI, 7.6 + TRACK_FLOOR_THICKNESS),
    tierPos(9.92, 0.582 * Math.PI, 7.6 + TRACK_FLOOR_THICKNESS),
    tierPos(9.92, 0.545 * Math.PI, 7.6 + TRACK_FLOOR_THICKNESS),
    tierPos(9.92, 0.508 * Math.PI, 7.6 + TRACK_FLOOR_THICKNESS),
  ],

  /** Tier 3 YELLOW track: center (left of sunflowers) -> left past 5 daisies -> 180° U-turn ramp down to Tier 4 -> right past ferns to frog. */
  tier3ToTier4: [
    tierPos(8.42, 0.515 * Math.PI, 6.4 + TRACK_FLOOR_THICKNESS),
    tierPos(8.42, 0.552 * Math.PI, 6.4 + TRACK_FLOOR_THICKNESS),
    tierPos(8.42, 0.590 * Math.PI, 6.4 + TRACK_FLOOR_THICKNESS),
    tierPos(8.42, 0.628 * Math.PI, 6.4 + TRACK_FLOOR_THICKNESS),
    tierPos(8.34, 0.665 * Math.PI, 6.40 + TRACK_FLOOR_THICKNESS),
    // 180-degree U-turn: stays above Tier 3 yellow soil (r>=7.9) until clearing rim, then descends smoothly!
    tierPos(7.84, 0.706 * Math.PI, 6.36 + TRACK_FLOOR_THICKNESS),
    tierPos(7.38, 0.716 * Math.PI, 5.90 + TRACK_FLOOR_THICKNESS),
    tierPos(7.04, 0.696 * Math.PI, 5.44 + TRACK_FLOOR_THICKNESS),
    tierPos(6.95, 0.662 * Math.PI, 5.22 + TRACK_FLOOR_THICKNESS),
    // Tier 4 GREEN run rightward past uncurling fern bed right up to frog's stone pad
    tierPos(6.95, 0.625 * Math.PI, 5.2 + TRACK_FLOOR_THICKNESS),
    tierPos(6.95, 0.585 * Math.PI, 5.2 + TRACK_FLOOR_THICKNESS),
    tierPos(6.95, 0.544 * Math.PI, 5.2 + TRACK_FLOOR_THICKNESS),
    tierPos(6.95, 0.502 * Math.PI, 5.2 + TRACK_FLOOR_THICKNESS),
  ],

  /** Tier 5 BLUE short track left of pond -> curved elevated wooden trestle chute -> Tier 6 INDIGO run rightward past 5 bellflowers to mole. */
  tier5ToTier6: [
    tierPos(5.60, 0.562 * Math.PI, 4.0 + TRACK_FLOOR_THICKNESS),
    tierPos(5.60, 0.605 * Math.PI, 4.0 + TRACK_FLOOR_THICKNESS),
    tierPos(5.54, 0.648 * Math.PI, 4.00 + TRACK_FLOOR_THICKNESS),
    // Curved wooden trestle chute: stays cleanly at y=4.0 until clearing Tier 5 rim (r=4.9), then sweeps down!
    tierPos(5.26, 0.692 * Math.PI, 4.00 + TRACK_FLOOR_THICKNESS),
    tierPos(4.78, 0.726 * Math.PI, 3.84 + TRACK_FLOOR_THICKNESS),
    tierPos(4.32, 0.722 * Math.PI, 3.34 + TRACK_FLOOR_THICKNESS),
    tierPos(4.02, 0.684 * Math.PI, 2.88 + TRACK_FLOOR_THICKNESS),
    // Tier 6 INDIGO track running rightward beneath the 5 drooping bellflowers up to mole mound
    tierPos(3.98, 0.638 * Math.PI, 2.8 + TRACK_FLOOR_THICKNESS),
    tierPos(3.98, 0.588 * Math.PI, 2.8 + TRACK_FLOOR_THICKNESS),
    tierPos(3.98, 0.538 * Math.PI, 2.8 + TRACK_FLOOR_THICKNESS),
    tierPos(3.98, 0.488 * Math.PI, 2.8 + TRACK_FLOOR_THICKNESS),
    tierPos(3.98, 0.442 * Math.PI, 2.8 + TRACK_FLOOR_THICKNESS),
  ],

  /**
   * Snail Shell Spiral Marble Groove (floor centerline inside the giant purple snail's raised-lip shell chute).
   * Starts high near top-back of shell (catching orb from mole boop), spirals around front-right face of shell,
   * and exits cleanly onto the Tier 7 well-rim track heading left!
   * BOTH characters/snail.ts AND choreography.ts consume these exact points.
   */
  snailSpiralChute: [
    new THREE.Vector3(1.18, 3.04, -2.72), // Top entry next to conical turret spire (ref_28)
    new THREE.Vector3(0.84, 2.74, -2.38), // Sweeping down front-left shoulder of shell
    new THREE.Vector3(1.12, 2.38, -2.02), // Crossing front curve of shell
    new THREE.Vector3(1.62, 2.12, -2.14), // Rounding right-front lip
    new THREE.Vector3(1.48, 1.88, -2.54), // Descending lower coil
    new THREE.Vector3(0.95, 1.72, -2.64), // Merging out of shell base toward left
    tierPos(2.54, 0.468 * Math.PI, 1.6 + TRACK_FLOOR_THICKNESS), // Seamless handoff onto Tier 7 track
  ],

  /** Tier 7 VIOLET well-rim track wrapping back-left to the cantilevered wooden spout over the well. */
  tier7ToSpout: [
    tierPos(2.54, 0.468 * Math.PI, 1.6 + TRACK_FLOOR_THICKNESS),
    tierPos(2.52, 0.54 * Math.PI, 1.6 + TRACK_FLOOR_THICKNESS),
    tierPos(2.50, 0.62 * Math.PI, 1.6 + TRACK_FLOOR_THICKNESS),
    tierPos(2.48, 0.70 * Math.PI, 1.6 + TRACK_FLOOR_THICKNESS),
    tierPos(2.45, 0.78 * Math.PI, 1.6 + TRACK_FLOOR_THICKNESS),
    tierPos(2.36, 0.845 * Math.PI, 1.6 + TRACK_FLOOR_THICKNESS),
    // 90-degree inward turn onto cantilevered spout overhanging left side of well (ref_30, ref_31)
    new THREE.Vector3(-1.82, 1.6 + TRACK_FLOOR_THICKNESS, -1.04),
    new THREE.Vector3(-1.58, 1.6 + TRACK_FLOOR_THICKNESS, -0.84),
    new THREE.Vector3(-1.42, 1.6 + TRACK_FLOOR_THICKNESS, -0.72),
  ],
} as const;

/** Exact Trestle Support Leg ground-to-chute anchor points on Tier 6 for world/tracks.ts. */
export const TRESTLE_LEG_INDICES = [3, 4, 5] as const;

/** Normalized split fractions marking where Tier-A ends and Tier-B begins along combined splines (for tierIndex coloring). */
export const TRACK_TIER_SPLITS = {
  tier1ToTier2SplitIndex: 8, // indices 0..7 = Tier 1 (red), 8..12 = Tier 2 (orange)
  tier3ToTier4SplitIndex: 8, // indices 0..7 = Tier 3 (yellow), 8..12 = Tier 4 (green)
  tier5ToTier6SplitIndex: 6, // indices 0..5 = Tier 5 (blue), 6..11 = Tier 6 (indigo)
} as const;
