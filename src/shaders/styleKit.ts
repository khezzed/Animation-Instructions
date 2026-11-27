import * as THREE from 'three';
import type {
  AnimationState,
  ColorWaveState,
  PencilMaterialOptions,
  ShaderSystem,
  SurfacePattern,
} from '../types';
import { LOOP_DURATION, PALETTE } from '../constants';

/**
 * Single authoritative hand-drawn storybook StyleKit constants.
 * 8fps boil x 36.0s loop = 288 exact integer boil frames -> 100% seamless t=0 === t=36!
 */
export const STYLE_KIT_BOIL_FPS = 8;
export const STYLE_KIT_BOIL_LOOP_FRAMES = Math.round(LOOP_DURATION * STYLE_KIT_BOIL_FPS);

export function computeStyleKitBoilFrame(t: number): number {
  const raw = Math.floor(t * STYLE_KIT_BOIL_FPS);
  return ((raw % STYLE_KIT_BOIL_LOOP_FRAMES) + STYLE_KIT_BOIL_LOOP_FRAMES) % STYLE_KIT_BOIL_LOOP_FRAMES;
}

export const STYLE_KIT_OUTLINE_WEIGHTS = {
  hero: 1.32,
  character: 1.22,
  flora: 1.06,
  architecture: 0.96,
  detail: 0.80,
  silhouette: 0.15,
  none: 0.0,
} as const;

export type StyleKitOutlinePreset = keyof typeof STYLE_KIT_OUTLINE_WEIGHTS;

export const STYLE_KIT_CONFIG = {
  boilFps: STYLE_KIT_BOIL_FPS,
  paperCreamHex: PALETTE.paperCream,
  paperLightHex: PALETTE.paperLight,
  paperWarmShadowHex: PALETTE.paperWarmShadow,
  inkDarkHex: PALETTE.inkDark,
  inkSketchHex: PALETTE.inkSketch,
  sunDirection: new THREE.Vector3(-0.34, 0.84, 0.48).normalize(),
  hatch: {
    defaultScale: 1.65,
    defaultAngle: 0.62,
    defaultStrength: 0.72,
    defaultPigmentRoughness: 0.58,
    defaultGrainStrength: 0.90,
    paperBleedThrough: 0.15,
  },
  outline: {
    baseThicknessPx: 1.48,
    irregularWeightJitter: 0.30,
    wobbleAmplitudePx: 1.38,
    secondarySketchAlpha: 0.26,
    weights: STYLE_KIT_OUTLINE_WEIGHTS,
  },
  paperSheet: {
    grainStrength: 1.0,
    vignetteStrength: 0.065,
  },
} as const;

export interface SharedShaderUniforms {
  uTime: { value: number };
  uBoilFrame: { value: number };
  uGlobalSaturation: { value: number };
  uTierProgress: { value: number[] };
  uWaveOrigin: { value: THREE.Vector3 };
  uWaveRadius: { value: number };
  uOrbPos: { value: THREE.Vector3 };
  uSunDir: { value: THREE.Vector3 };
  uPaperCream: { value: THREE.Color };
  uPaperBleed: { value: number };
  // Dynamic sky & water uniforms synced automatically by StyleKit.update()
  uRainbowStart: { value: number };
  uRainbowEnd: { value: number };
  uSunScale: { value: number };
  uCloudDotsProgress: { value: number };
  uRainIntensity: { value: number };
  uLaunchProgress: { value: number };
  uSplashTime: { value: number };
  uFishBreach: { value: number };
}

export interface PencilMaterialMeta {
  isStyleKitMaterial?: boolean;
  isPencilMaterial?: boolean;
  tierIndex: number;
  localColorProgress: number;
  alwaysColored: boolean;
  outlineWeight: number;
  outlineMode?: 'full' | 'silhouette' | 'none';
  skipOutline?: boolean;
  partId?: number;
  colorGroup?: string;
  surfacePattern?: SurfacePattern;
}

export type StyleKitPresetKind =
  | 'character'
  | 'flora'
  | 'wood'
  | 'brick'
  | 'earth'
  | 'water'
  | 'ink';

export interface StyleKit extends ShaderSystem {
  readonly config: typeof STYLE_KIT_CONFIG;
  readonly sharedUniforms: SharedShaderUniforms;
  createPresetMaterial(
    kind: StyleKitPresetKind,
    options: PencilMaterialOptions,
  ): THREE.ShaderMaterial;
  createInkLineMaterial(options?: {
    color?: THREE.ColorRepresentation;
    tierIndex?: PencilMaterialOptions['tierIndex'];
    alwaysColored?: boolean;
    outlineWeight?: number;
    doubleSided?: boolean;
    partId?: number;
  }): THREE.ShaderMaterial;
}

/**
 * Shared GLSL core for the entire hand-drawn colored-pencil StyleKit:
 * - Perceptual sRGB <-> Linear conversion for warm chalky dry-media blending
 * - Deterministic hashes, 2D/3D value noise & FBM
 * - Anisotropic hand-sketched colored-pencil hatching & cold-press paper tooth
 * - Warm cream paper bleed-through & irregular pen-pressure curve
 * - Progressive color awakening shared verbatim across beauty, water & outline passes!
 */
export const STYLE_KIT_GLSL_COMMON = /* glsl */ `
vec3 lin2srgb(vec3 c) {
  c = max(c, vec3(0.0));
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

vec3 srgb2lin(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  vec3 lo = c / 12.92;
  vec3 hi = pow((c + 0.055) / 1.055, vec3(2.4));
  return mix(lo, hi, step(vec3(0.04045), c));
}

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float vnoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n000 = hash13(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash13(i + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);
  float nxy0 = mix(nx00, nx10, u.y);
  float nxy1 = mix(nx01, nx11, u.y);
  return mix(nxy0, nxy1, u.z);
}

float fbm2(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise2(p);
    p = rot * p * 2.04 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}

float fbm3(vec3 p) {
  float v = 0.0;
  float a = 0.52;
  for (int i = 0; i < 3; i++) {
    v += a * vnoise3(p);
    p = p * 2.07 + vec3(13.3, 27.1, 7.9);
    a *= 0.48;
  }
  return v;
}

vec2 rot2d(vec2 p, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

/**
 * Hand-drawn 8fps boil jitter offset (deterministic & periodic for seamless loop).
 */
vec2 styleKitBoilJitter(float boilFrame, float amplitude) {
  return vec2(
    hash11(boilFrame * 17.31 + 3.1) - 0.5,
    hash11(boilFrame * 29.73 + 8.7) - 0.5
  ) * amplitude;
}

/**
 * Anisotropic waxy colored-pencil hatching strokes with crisp ridged lead fibers,
 * irregular hand pressure pulses, and organic wobble along the stroke direction.
 */
float styleKitPencilStrokes2D(vec2 p, float angle, float stretch, vec2 boilJitter) {
  vec2 rp = rot2d(p, angle) + boilJitter;
  float wobble = (vnoise2(rp * vec2(1.4, 0.36)) - 0.5) * 0.42;
  vec2 sp = vec2(rp.x + wobble, rp.y * stretch);

  // Broad hand-stroke sweep bands + crisp fine colored-pencil lead fibers
  float n1 = vnoise2(sp * vec2(0.95, 2.35));
  float n2 = vnoise2(sp * vec2(2.40, 5.80) + vec2(11.3, 4.7));
  float n3 = vnoise2(sp * vec2(5.10, 11.50) + vec2(23.7, 13.1));

  // Ridged pencil fiber contrast so strokes read as crisp waxy streaks, never soft clouds
  float ridge1 = 1.0 - abs(n1 * 2.0 - 1.0);
  float ridge2 = 1.0 - abs(n2 * 2.0 - 1.0);
  float fibers = pow(ridge1, 1.35) * 0.48 + pow(ridge2, 1.55) * 0.34 + n3 * 0.18;

  // Irregular hand-drawn stroke pressure variation across neighboring passes
  float press = 0.72 + 0.52 * smoothstep(0.18, 0.84, vnoise2(rp * vec2(0.55, 2.2) + vec2(4.2, 9.1)));
  return clamp(fibers * press, 0.0, 1.0);
}

/**
 * Warm cream watercolor-paper bleed-through: lets physical cream paper breathe
 * boldly through sunlit faces, stroke gaps, and cold-press tooth valleys so
 * higher-detail meshes stay unmistakably hand-colored instead of flat CG fills.
 */
vec3 styleKitApplyPaperBleed(
  vec3 pigmentSrgb,
  vec3 paperSrgb,
  float coverage,
  float paperTooth,
  float lightTone,
  float bleedStrength
) {
  float sharpTooth = smoothstep(0.24, 0.80, paperTooth);
  float sunlitBleed = smoothstep(0.56, 0.96, lightTone) * bleedStrength * (0.45 + 0.55 * sharpTooth);
  float toothBleed = smoothstep(0.52, 0.90, sharpTooth) * bleedStrength * 0.52;
  float effectiveCov = clamp(coverage * (1.0 - sunlitBleed - toothBleed), 0.12, 0.96);
  return mix(paperSrgb, pigmentSrgb, effectiveCov);
}

/**
 * Computes progressive color awakening in [0, 1] identically across beauty pass,
 * water shader, and G-buffer pass so ink outlines deepen in lockstep with pigment!
 */
float computeEffectiveColorProgress(
  vec3 worldPos,
  float globalSat,
  float tierProgress[7],
  int tierIndex,
  float localProgress,
  float alwaysColored,
  vec3 waveOrigin,
  float waveRadius
) {
  if (alwaysColored > 0.5) return 1.0;

  // Painterly organic watercolor/crayon edge noise in world space
  float edgeNoise = (fbm3(worldPos * 0.58) - 0.5) * 1.4;

  // Global saturation sweep: at 00:01 drains organically from right (+X) to left (-X)
  // matching ref_01.png where far-left red/brown lingers as center turns monochrome.
  float globalAwake = 0.0;
  if (globalSat >= 0.998) {
    globalAwake = 1.0;
  } else if (globalSat > 0.002) {
    float leftBias = clamp(1.0 - (worldPos.x + 13.5) / 27.0, 0.0, 1.0);
    float sweepThreshold = (1.0 - leftBias) * 0.82;
    globalAwake = smoothstep(0.0, 0.28, globalSat * 1.18 - sweepThreshold + edgeNoise * 0.20);
  }

  // Per-material explicit override (bellflowers, frog, ferns)
  if (localProgress >= 0.0) {
    float localAwake = 0.0;
    if (localProgress >= 0.998) {
      localAwake = 1.0;
    } else if (localProgress > 0.002) {
      localAwake = smoothstep(0.0, 1.0, localProgress * 1.24 - 0.12 + edgeNoise * 0.16);
    }
    return max(globalAwake, localAwake);
  }

  // Radial spatial wave around waveOrigin within waveRadius (organic crayon edge)
  float waveAwake = 0.0;
  if (waveRadius > 0.02) {
    float dist = length(worldPos - waveOrigin);
    waveAwake = 1.0 - smoothstep(waveRadius - 1.15, waveRadius + 0.55, dist + edgeNoise * 0.75);
  }

  // Tier-bound awakening (0=Red .. 6=Violet)
  if (tierIndex >= 0 && tierIndex <= 6) {
    float tp = 0.0;
    for (int i = 0; i < 7; i++) {
      if (i == tierIndex) tp = tierProgress[i];
    }
    float tierAwake = 0.0;
    if (tp >= 0.998) {
      tierAwake = 1.0;
    } else if (tp > 0.002) {
      tierAwake = smoothstep(0.0, 1.0, tp * 1.26 - 0.13 + edgeNoise * 0.22);
      tierAwake = max(tierAwake, waveAwake * smoothstep(0.0, 0.18, tp));
    }
    return max(globalAwake, tierAwake);
  }

  // Unbound world structures (e.g. front earth cutaway, well gantry)
  return max(globalAwake, waveAwake * 0.9);
}
`;

export function createSharedShaderUniforms(): SharedShaderUniforms {
  return {
    uTime: { value: 0 },
    uBoilFrame: { value: 0 },
    uGlobalSaturation: { value: 1 },
    uTierProgress: { value: [1, 1, 1, 1, 1, 1, 1] },
    uWaveOrigin: { value: new THREE.Vector3(0, 0, 0) },
    uWaveRadius: { value: 0 },
    uOrbPos: { value: new THREE.Vector3(0, 10, -10) },
    uSunDir: { value: STYLE_KIT_CONFIG.sunDirection.clone() },
    uPaperCream: { value: new THREE.Color(STYLE_KIT_CONFIG.paperCreamHex) },
    uPaperBleed: { value: STYLE_KIT_CONFIG.hatch.paperBleedThrough },
    uRainbowStart: { value: 0 },
    uRainbowEnd: { value: 1 },
    uSunScale: { value: 1 },
    uCloudDotsProgress: { value: 0 },
    uRainIntensity: { value: 0 },
    uLaunchProgress: { value: 0 },
    uSplashTime: { value: -1 },
    uFishBreach: { value: 0 },
  };
}

export function syncSharedShaderUniforms(
  shared: SharedShaderUniforms,
  state: AnimationState,
): void {
  shared.uTime.value = state.t;
  // Lock ALL StyleKit shaders to exact periodic 8fps line boil (288 frames over 36.0s loop)
  shared.uBoilFrame.value = computeStyleKitBoilFrame(state.t);
  shared.uGlobalSaturation.value = state.globalSaturation;
  for (let i = 0; i < 7; i++) {
    shared.uTierProgress.value[i] = state.tierProgress[i];
  }
  shared.uWaveOrigin.value.copy(state.waveOrigin);
  shared.uWaveRadius.value = state.waveRadius;
  shared.uOrbPos.value.copy(state.orbPos);
  shared.uRainbowStart.value = state.rainbowStart;
  shared.uRainbowEnd.value = state.rainbowEnd;
  shared.uSunScale.value = state.sunScale;
  shared.uCloudDotsProgress.value = state.cloudDotsProgress;
  shared.uRainIntensity.value = state.rainIntensity;
  shared.uLaunchProgress.value = state.launchStreakProgress;
  shared.uSplashTime.value = state.pondSplashTime;
  shared.uFishBreach.value = state.fishBreach;
}

export function getColorWaveStateFromShared(shared: SharedShaderUniforms): ColorWaveState {
  const tp = shared.uTierProgress.value;
  return {
    globalSaturation: shared.uGlobalSaturation.value,
    tierProgress: [
      tp[0] ?? 0,
      tp[1] ?? 0,
      tp[2] ?? 0,
      tp[3] ?? 0,
      tp[4] ?? 0,
      tp[5] ?? 0,
      tp[6] ?? 0,
    ],
    waveOrigin: shared.uWaveOrigin.value,
    waveRadius: shared.uWaveRadius.value,
    time: shared.uTime.value,
    boilFrame: shared.uBoilFrame.value,
    orbPos: shared.uOrbPos.value,
  };
}
