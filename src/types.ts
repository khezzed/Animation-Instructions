import * as THREE from 'three';

/**
 * 0 = Red (outermost / highest tier)
 * 1 = Orange
 * 2 = Yellow
 * 3 = Green
 * 4 = Blue
 * 5 = Indigo
 * 6 = Violet (innermost / lowest tier around central well)
 */
export type TierIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type TierColorName =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'indigo'
  | 'violet';

export type SurfacePattern =
  | 'none'
  | 'brick'
  | 'wood'
  | 'earth'
  | 'water'
  | 'fur'
  | 'foliage';

export type AnimationPhase =
  | 'establishing_sun'      // 00:00 - 00:01
  | 'cloud_rain_birth'      // 00:01 - 00:03.5
  | 'tier1_toadstools'      // 00:03.5 - 00:05.5
  | 'tier1_tulips_uturn'    // 00:05.5 - 00:08.5
  | 'tier2_fox'             // 00:08.5 - 00:12.5
  | 'tier3_sunflowers'      // 00:12.5 - 00:14.0
  | 'tier3_daisies_uturn'   // 00:14.0 - 00:16.5
  | 'tier4_ferns_frog'      // 00:16.5 - 00:20.5
  | 'tier5_pond_fish'       // 00:20.5 - 00:24.5
  | 'tier6_bellflowers_mole'// 00:24.5 - 00:27.6
  | 'tier7_snail_spout'     // 00:27.6 - 00:31.3
  | 'well_catapult_finale'; // 00:31.3 - 00:36.0

export interface PencilMaterialOptions {
  baseColor: THREE.ColorRepresentation;
  shadowColor?: THREE.ColorRepresentation;
  paperTint?: THREE.ColorRepresentation;
  hatchScale?: number;
  hatchAngle?: number;
  hatchStrength?: number;
  pigmentRoughness?: number;
  grainStrength?: number;
  outlineWeight?: number;
  /**
   * 0..6 binds material awakening to that amphitheater tier.
   * -1 or omitted binds only to globalSaturation (or alwaysColored if set).
   */
  tierIndex?: TierIndex | -1;
  /** Optional semantic group name (e.g., 'bellflower_0', 'frog', 'always_colored'). */
  colorGroup?: string;
  surfacePattern?: SurfacePattern;
  doubleSided?: boolean;
  opacity?: number;
  /**
   * Optional explicit override for local color progress [0..1].
   * Negative value (-1, default) means defer to tierProgress / wave / globalSaturation.
   */
  localColorProgress?: number;
  /** If true, stays fully colored regardless of global/tier monochrome state. */
  alwaysColored?: boolean;
  /** Optional explicit outline part ID. */
  partId?: number;
  transparent?: boolean;
  depthWrite?: boolean;
}

export interface WaterMaterialOptions {
  shallowColor?: THREE.ColorRepresentation;
  deepColor?: THREE.ColorRepresentation;
  paperTint?: THREE.ColorRepresentation;
  tierIndex?: TierIndex;
}

export interface ColorWaveState {
  globalSaturation: number;
  tierProgress: [number, number, number, number, number, number, number];
  waveOrigin: THREE.Vector3;
  waveRadius: number;
  time: number;
  boilFrame: number;
  orbPos: THREE.Vector3;
}

export type ShaderContext = ColorWaveState;

export interface AnimationState {
  /** Normalized loop time in [0, 36). t=36 wraps cleanly to t=0. */
  t: number;
  phase: AnimationPhase;
  /** Global saturation 0..1 (1 at 00:00 and 00:34..36, 0 during monochrome journey). */
  globalSaturation: number;
  /** Per-tier color awakening progress [0..1] for tiers 0 (red) through 6 (violet). */
  tierProgress: [number, number, number, number, number, number, number];
  /** Individual color awakening [0..1] for each of the 5 hero bellflowers on Tier 6. */
  bellflowerProgress: [number, number, number, number, number];
  /** Gentle chime pendulum sway [-1..1] for each of the 5 hero bellflowers. */
  bellflowerSway: [number, number, number, number, number];
  /** Tier 4 green fern uncurling & awakening progress [0..1]. */
  fernCurlProgress: number;

  /** Marble/Orb kinematic & visual state. */
  orbPos: THREE.Vector3;
  orbVel: THREE.Vector3;
  orbScale: number;
  orbSquash: THREE.Vector3;
  orbVisible: boolean;
  /** Continuous count 0..7 of ROYGBIV ribbon bands visible inside the orb. */
  orbColorCount: number;
  /** Continuous swirl/tumble phase for internal crayon ribbons. */
  orbLiquidPhase: number;

  /** Sky & weather state. */
  cloudPos: THREE.Vector3;
  cloudScale: number;
  rainIntensity: number;
  /** 0..1 swelling water droplet bulge at underside of cloud (00:02). */
  dropletBirthProgress: number;
  /** 0..1 lighting up the 7 ROYGBIV crayon dots across cloud belly (00:33). */
  cloudDotsProgress: number;
  /** Angular reveal start [0..1] along rainbow arch (0 = left base, 1 = right base). */
  rainbowStart: number;
  /** Angular reveal end [0..1] along rainbow arch (0 = left base, 1 = right base). */
  rainbowEnd: number;
  /** Sun visibility / scale [0..1]. */
  sunScale: number;

  /** Tier 1 hero toadstool bounce impulse [0..1]. */
  toadstoolBounce: number;

  /** Tier 2 orange fox state. */
  foxWake: number;
  /** 0 = flat along track, negative = compressed under orb, 1 = whipped straight up. */
  foxTailFlick: number;
  foxLookUp: number;

  /** Tier 3 hero sunflower bounce impulses [0..1] (0=tallest right, 1=mid, 2=left). */
  sunflowerBounces: [number, number, number];

  /** Tier 4 giant green frog state. */
  frogMouthOpen: number;
  frogPuff: number;
  frogSquint: number;
  frogSpit: number;
  /** Individual frog monochrome-to-green awakening [0..1]. */
  frogColorProgress: number;

  /** Tier 5 blue pond & breaching fish state. */
  /** Seconds elapsed since splash start; < 0 when no splash active. */
  pondSplashTime: number;
  /** 0 = submerged, 0..0.5 = rising & snout boop peak, 0.5..1 = dive with tail up. */
  fishBreach: number;
  /** 0..1 happy peek over pond rim during finale (00:32). */
  fishPeek: number;

  /** Tier 6 mole & dirt mound state. */
  molePop: number;
  moleClods: number;

  /** Tier 7 giant purple snail state. */
  snailEyeTrack: number;

  /** Central well spout, gate, seesaw, pumpkin & rainbow launch streak. */
  gateBump: number;
  /** Radians; negative/zero = left waiting, positive = right slammed down by pumpkin. */
  seesawAngle: number;
  /** World Y center of giant hanging orange pumpkin. */
  pumpkinY: number;
  /** 0..1 vertical 7-band crayon launch streak shooting skyward at 00:32. */
  launchStreakProgress: number;

  /** Shared color-wave fields for shaders. */
  waveOrigin: THREE.Vector3;
  waveRadius: number;
  boilFrame: number;
}

export interface ShaderSystem {
  update(state: AnimationState, camera?: THREE.Camera): void;
  getColorWaveState(): ColorWaveState;
  createPencilMaterial(options: PencilMaterialOptions): THREE.ShaderMaterial;
  createWaterMaterial(options?: WaterMaterialOptions): THREE.ShaderMaterial;
  createPaperSkyMaterial(): THREE.ShaderMaterial;
  createRainbowMaterial(): THREE.ShaderMaterial;
  createSunMaterial(): THREE.ShaderMaterial;
  createCloudMaterial(): THREE.ShaderMaterial;
  createRainMaterial(): THREE.ShaderMaterial;
  createLaunchStreakMaterial(): THREE.ShaderMaterial;
  setMaterialColorProgress(mat: THREE.Material, progress: number): void;
  allocatePartId(): number;
  tagPartId(obj: THREE.Object3D, id?: number): number;
}

export interface BuildContext {
  scene: THREE.Scene;
  shaderSystem: ShaderSystem;
  createPencilMaterial: (options: PencilMaterialOptions) => THREE.ShaderMaterial;
  allocatePartId: () => number;
  tagPartId: (obj: THREE.Object3D, id?: number) => number;
}

export interface SceneModuleHandle {
  group: THREE.Group;
  update(state: AnimationState): void;
}

export interface TierSpec {
  index: TierIndex;
  name: TierColorName;
  rInner: number;
  rOuter: number;
  rMid: number;
  y: number;
  wallHeight: number;
  colorHex: string;
  shadowHex: string;
  accentHex: string;
}

export interface CameraShotSpec {
  id: string;
  startTime: number;
  endTime: number;
  fov: number;
}
