import * as THREE from 'three';
import type {
  PencilMaterialOptions,
  SurfacePattern,
} from '../types';
import { PALETTE, PART_ID_ATTRIBUTE } from '../constants';
import {
  STYLE_KIT_CONFIG,
  STYLE_KIT_GLSL_COMMON,
  STYLE_KIT_OUTLINE_WEIGHTS,
  createSharedShaderUniforms,
  getColorWaveStateFromShared,
  syncSharedShaderUniforms,
  type PencilMaterialMeta,
  type SharedShaderUniforms,
} from './styleKit';

export {
  STYLE_KIT_GLSL_COMMON as SHARED_GLSL_COMMON,
  createSharedShaderUniforms,
  getColorWaveStateFromShared,
  syncSharedShaderUniforms,
};
export type { PencilMaterialMeta, SharedShaderUniforms };

const SURFACE_PATTERN_ID: Record<SurfacePattern, number> = {
  none: 0,
  brick: 1,
  wood: 2,
  earth: 3,
  water: 4,
  fur: 5,
  foliage: 6,
};

/**
 * Automatically derives a warm, rich colored-pencil shadow shade from baseColor
 * (shifting darker & slightly richer/warmer rather than muddy dead grey).
 */
function deriveShadowColor(base: THREE.Color): THREE.Color {
  const hsl = { h: 0, s: 0, l: 0 };
  base.getHSL(hsl);
  const shadow = new THREE.Color();
  if (hsl.s < 0.12) {
    // Cream stone / pale neutral -> warm taupe-graphite shadow
    shadow.setHSL(0.09, Math.min(0.18, hsl.s + 0.06), Math.max(0.16, hsl.l * 0.68));
  } else {
    // Colored pigment -> deeper, slightly warmer saturated shadow
    shadow.setHSL(
      (hsl.h + 0.985) % 1.0,
      Math.min(0.95, hsl.s * 1.12),
      Math.max(0.10, hsl.l * 0.56),
    );
  }
  return shadow;
}

const PENCIL_VERTEX_SHADER = /* glsl */ `
attribute float ${PART_ID_ATTRIBUTE};

#include <morphtarget_pars_vertex>

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vViewPos;
varying vec2 vUv;
varying float vPartSeed;

void main() {
  vUv = uv;

  vec3 objectNormal = vec3(normal);
  #include <morphnormal_vertex>

  vec3 transformed = vec3(position);
  #include <morphtarget_vertex>

  vec4 localPosition = vec4(transformed, 1.0);
  vec3 transformedNormal = objectNormal;

  #ifdef USE_INSTANCING
    localPosition = instanceMatrix * localPosition;
    transformedNormal = mat3(instanceMatrix) * transformedNormal;
    vPartSeed = float(gl_InstanceID) + ${PART_ID_ATTRIBUTE};
  #else
    vPartSeed = ${PART_ID_ATTRIBUTE};
  #endif

  vec4 worldPosition = modelMatrix * localPosition;
  vWorldPos = worldPosition.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * transformedNormal);

  vec4 mvPosition = viewMatrix * worldPosition;
  vViewPos = mvPosition.xyz;
  gl_Position = projectionMatrix * mvPosition;
}
`;

const PENCIL_FRAGMENT_SHADER = /* glsl */ `
${STYLE_KIT_GLSL_COMMON}

uniform float uTime;
uniform float uBoilFrame;
uniform float uGlobalSaturation;
uniform float uTierProgress[7];
uniform vec3 uWaveOrigin;
uniform float uWaveRadius;
uniform vec3 uSunDir;
uniform float uPaperBleed;

uniform vec3 uBaseColor;
uniform vec3 uShadowColor;
uniform vec3 uPaperTint;
uniform float uHatchScale;
uniform float uHatchAngle;
uniform float uHatchStrength;
uniform float uPigmentRoughness;
uniform float uGrainStrength;
uniform int uTierIndex;
uniform float uLocalColorProgress;
uniform float uAlwaysColored;
uniform int uSurfacePattern;
uniform float uOpacity;
uniform float uPartId;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vViewPos;
varying vec2 vUv;
varying float vPartSeed;

float triplanarStrokes(vec3 wp, vec3 w, float scale, float angle, float stretch, vec2 boil) {
  float sx = styleKitPencilStrokes2D(wp.zy * scale, angle, stretch, boil);
  float sy = styleKitPencilStrokes2D(wp.xz * scale, angle + 0.32, stretch, boil);
  float sz = styleKitPencilStrokes2D(wp.xy * scale, angle - 0.18, stretch, boil);
  return sx * w.x + sy * w.y + sz * w.z;
}

float triplanarTooth(vec3 wp, vec3 w, float scale) {
  float tx = fbm2(wp.zy * scale);
  float ty = fbm2(wp.xz * scale);
  float tz = fbm2(wp.xy * scale);
  return tx * w.x + ty * w.y + tz * w.z;
}

void main() {
  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWorldPos);

  // Convert linear Three.js uniforms into perceptual sRGB for authentic dry-media mixing
  vec3 paperSrgb = lin2srgb(uPaperTint);
  vec3 baseSrgb = lin2srgb(uBaseColor);
  vec3 shadowSrgb = lin2srgb(uShadowColor);

  // Per-part subtle organic hand-coloring variation (bricks, timber dowels, petals, pebbles)
  float seedId = vPartSeed + uPartId;
  float partRandA = hash11(seedId * 1.37 + 19.1);
  float partRandB = hash11(seedId * 2.71 + 43.7);

  // StyleKit locked 8fps hand-animated line boil jitter (periodic over 36s loop)
  vec2 boilJitter = styleKitBoilJitter(uBoilFrame, 0.048);

  // Triplanar weights
  vec3 triW = pow(abs(N), vec3(4.5));
  triW /= (triW.x + triW.y + triW.z + 1e-4);

  // Soft storybook half-Lambert illumination (ZERO glossy/plastic specular!)
  float ndl = dot(N, normalize(uSunDir)) * 0.5 + 0.5;
  float hemi = N.y * 0.5 + 0.5;
  float lightTone = clamp(ndl * 0.68 + hemi * 0.32, 0.0, 1.0);
  // Subtle dry-paper halo just inside grazing contours so high-detail forms feel soft & illustrated
  float fresnelRim = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.3);

  // Dual-layer high-contrast directional colored-pencil hatching + sharp cold-press paper tooth
  float scale = max(0.35, uHatchScale);
  float angle = uHatchAngle + (partRandA - 0.5) * 0.34;
  float worldStrokeA = triplanarStrokes(vWorldPos, triW, scale * 1.45, angle, 6.2, boilJitter);
  float worldStrokeB = triplanarStrokes(vWorldPos, triW, scale * 1.85, angle + 1.02, 5.2, boilJitter * 1.15);

  // Crisp screen-space pencil fiber blend keeps waxy diagonal hatching unmistakable at EVERY zoom!
  vec2 screenCoord = gl_FragCoord.xy / 96.0;
  float screenStrokeA = styleKitPencilStrokes2D(screenCoord, angle, 6.0, boilJitter * 0.72);
  float screenStrokeB = styleKitPencilStrokes2D(screenCoord * 1.15, angle + 1.02, 5.0, boilJitter * 0.85);
  float screenTooth = vnoise2(gl_FragCoord.xy * 0.38 + boilJitter * 0.45) * 0.56
                    + vnoise2(gl_FragCoord.xy * 0.96) * 0.44;

  float strokeA = mix(worldStrokeA, screenStrokeA, 0.46);
  float strokeB = mix(worldStrokeB, screenStrokeB, 0.42);
  float rawTooth = mix(triplanarTooth(vWorldPos, triW, scale * 3.8), screenTooth, 0.54);
  float paperTooth = smoothstep(0.20, 0.82, rawTooth);
  float broadMottle = triplanarTooth(vWorldPos, triW, scale * 0.56);

  // Base pigment vs shadow mix driven by storybook tonal curvature + per-stroke waxy pigment richness
  float shadowFactor = smoothstep(0.72, 0.14, lightTone);
  float strokeRidge = smoothstep(0.45, 0.92, strokeA);
  vec3 pigmentColor = mix(baseSrgb, shadowSrgb, clamp(shadowFactor * 0.66 + strokeRidge * 0.24, 0.0, 0.94));
  // Subtle warm sepia pencil under-shading in deep crevices
  vec3 warmSepia = vec3(0.36, 0.28, 0.22);
  pigmentColor = mix(pigmentColor, pigmentColor * (0.76 + 0.24 * warmSepia), shadowFactor * shadowFactor * 0.28);

  // High-contrast waxy colored-pencil pigment coverage: bright warm cream paper tooth streaks
  // visibly peek through midtones & highlights while sunlit hues stay richly saturated (ref_04/10/18/26/32!)
  float pressure = mix(0.79, 1.05, shadowFactor) + (broadMottle - 0.5) * 0.20;
  float toothBreakup = paperTooth * (0.44 + uPigmentRoughness * 0.38);
  float coverage = smoothstep(0.08, 0.74, pressure * (0.42 + strokeA * 0.88) - toothBreakup * uGrainStrength * 0.76);

  // Crisp cross-hatching strokes build up density on shadowed sides & undersides
  float crossHatch = smoothstep(0.38, 0.84, strokeB) * shadowFactor * uHatchStrength;
  coverage = clamp(coverage + crossHatch * 0.42, 0.28, 0.96);
  coverage *= (1.0 - fresnelRim * 0.18);

  // Subtle per-part hand-tinted variation
  pigmentColor *= (0.955 + 0.09 * partRandB);

  // ---------------------------------------------------------------------------
  // Surface Pattern Specializations (brick, wood, earth, water, fur, foliage)
  // ---------------------------------------------------------------------------
  if (uSurfacePattern == 1) {
    // BRICK (ref_04, ref_08, ref_10, ref_18, ref_22, ref_26, ref_27):
    // Clean airy cream stone with soft warm-grey diagonal graphite-pencil shading swept along
    // the bottom third & shaded corners of each brick, and gentle taupe mortar (never heavy brown grime!)
    float brickLuma = dot(baseSrgb, vec3(0.299, 0.587, 0.114));
    float isMortar = 1.0 - smoothstep(0.58, 0.78, brickLuma);

    // Combine per-brick UV vertical gradient + world-space course height (~0.58/course) for reliable bottom shading
    float courseY = fract((vWorldPos.y + 0.04) * 1.72);
    float bottomBand = max(smoothstep(0.46, 0.02, vUv.y), smoothstep(0.38, 0.0, courseY) * 0.82);
    // Subtle corner & side bevel shading along curved terrace courses
    float thetaBrick = atan(vWorldPos.x, max(0.001, -vWorldPos.z));
    float sideEdge = smoothstep(0.22, 0.49, abs(fract(thetaBrick * 14.0 + partRandA * 3.0) - 0.5));
    float brickPatch = fbm3(vWorldPos * 1.45 + vec3(partRandA * 9.0));

    // Crisp diagonal dry-graphite pencil strokes concentrated along bottom/corner edges (ref_10/18/22!)
    float graphiteStroke = styleKitPencilStrokes2D(gl_FragCoord.xy / 88.0, 0.74 + (partRandA - 0.5) * 0.22, 6.2, boilJitter * 0.6);
    float diagPencil = mix(strokeA, graphiteStroke, 0.55);
    float shadeMask = clamp(
      bottomBand * 0.62
      + sideEdge * 0.24
      + smoothstep(0.54, 0.06, lightTone) * 0.36
      + (brickPatch - 0.44) * 0.42,
      0.0,
      1.0
    );
    float pencilDensity = smoothstep(0.22, 0.84, shadeMask * (0.48 + diagPencil * 0.86) - paperTooth * 0.34);
    float brickShadowAmt = clamp(pencilDensity * (0.46 + partRandB * 0.22), 0.0, 0.60);

    vec3 stoneCream = mix(paperSrgb, baseSrgb, 0.48) * (0.98 + 0.04 * partRandA);
    // Soft cool-warm graphite pencil grey (matches ref_10 & ref_18!)
    vec3 graphiteGrey = vec3(0.65, 0.625, 0.585);
    vec3 brickFace = mix(stoneCream, graphiteGrey, brickShadowAmt);

    // Soften recessed mortar crevices from heavy dark-brown grime to airy warm stone-grey shadow
    vec3 softMortar = mix(vec3(0.76, 0.73, 0.68), vec3(0.66, 0.625, 0.575), 0.35 + diagPencil * 0.45);
    pigmentColor = mix(brickFace, softMortar, isMortar);
    coverage = 0.86 + 0.14 * (1.0 - paperTooth * 0.32);
  } else if (uSurfacePattern == 2) {
    // WOOD (tracks, timber joinery, dowel pegs, pulley wheel — ref_08, ref_10, ref_22, ref_26, ref_32):
    // Bold warm honey-ochre & burnt-sienna wood-grain pencil streaks with prominent cream tooth streaks!
    vec2 woodUv = vec2(vUv.x * 2.4 + partRandA * 4.3, vUv.y * 18.0);
    float woodWarp = (vnoise2(woodUv * vec2(0.55, 0.22)) - 0.5) * 1.8;
    float grainA = 1.0 - abs(vnoise2(woodUv + vec2(woodWarp, 0.0) + boilJitter * 0.5) * 2.0 - 1.0);
    float grainB = vnoise2(woodUv * vec2(2.2, 1.6) + vec2(5.1, 13.7));
    float triWood = triplanarStrokes(vWorldPos, triW, scale * 1.9, 0.10, 10.5, boilJitter);
    float woodFiber = clamp(mix(pow(grainA, 1.3) * 0.68 + grainB * 0.32, triWood, 0.48), 0.0, 1.0);
    float curbShade = smoothstep(0.16, 0.0, min(vUv.x, 1.0 - vUv.x)) * 0.30;
    pigmentColor = mix(baseSrgb, shadowSrgb, clamp(shadowFactor * 0.52 + (1.0 - woodFiber) * 0.52 + curbShade, 0.0, 0.94));
    // Crisp bright warm cream wood-tooth streaks peeking boldly through honey-brown planks (ref_08/22/26!)
    float woodTooth = smoothstep(0.14, 0.78, (0.34 + woodFiber * 0.88) - paperTooth * (0.56 * uGrainStrength));
    coverage = clamp(woodTooth + shadowFactor * 0.24, 0.24, 0.95);
  } else if (uSurfacePattern == 3) {
    // EARTH (cutaway soil, mole mound & clods — ref_00, ref_27, ref_32):
    // Organic cloudy mottled raw-umber & sienna dry-crayon scribble (never regular grid stripes!)
    float blotchA = fbm3(vWorldPos * 0.62);
    float blotchB = fbm3(vWorldPos * 1.65 + vec3(5.3, 2.1, 8.7));
    float warpAng = 0.55 + (blotchA - 0.5) * 1.8;
    float scribbleA = triplanarStrokes(vWorldPos, triW, scale * 1.25, warpAng, 2.8, boilJitter);
    float scribbleB = triplanarStrokes(vWorldPos, triW, scale * 1.9, warpAng - 1.15, 3.1, boilJitter);
    float scribble = mix(scribbleA, scribbleB, blotchB);
    pigmentColor = mix(baseSrgb, shadowSrgb, clamp(blotchA * 0.68 + blotchB * 0.32 + shadowFactor * 0.26, 0.0, 0.95));
    coverage = smoothstep(0.16, 0.80, scribble * 0.78 + blotchA * 0.46 - paperTooth * 0.58);
    coverage = clamp(coverage, 0.16, 0.94);
  } else if (uSurfacePattern == 4) {
    // WATER-TINTED SOIL/SHALLOW (ref_22)
    float softWave = mix(triplanarStrokes(vWorldPos, triW, scale * 1.5, 0.28, 6.2, boilJitter), screenStrokeA, 0.42);
    pigmentColor = mix(baseSrgb, shadowSrgb, shadowFactor * 0.44 + (1.0 - softWave) * 0.28);
    coverage = smoothstep(0.14, 0.78, softWave * 0.86 + 0.18 - paperTooth * 0.54);
  } else if (uSurfacePattern == 5) {
    // FUR (fox ref_10, whiskered mole ref_27):
    // Fine directional furry pencil strokes with luminous warm cream paper flecks
    float furFlow = triplanarStrokes(vWorldPos, triW, scale * 2.25, angle + 0.15, 8.4, boilJitter);
    float furFine = mix(triplanarStrokes(vWorldPos, triW, scale * 3.6, angle - 0.12, 9.4, boilJitter), screenStrokeA, 0.44);
    float furMix = furFlow * 0.55 + furFine * 0.45;
    pigmentColor = mix(baseSrgb, shadowSrgb, clamp(shadowFactor * 0.70 + (1.0 - furMix) * 0.32, 0.0, 0.94));
    coverage = smoothstep(0.10, 0.76, (0.34 + furMix * 0.92) - paperTooth * (0.52 * uGrainStrength));
    coverage = clamp(coverage + crossHatch * 0.32, 0.24, 0.96);
  } else if (uSurfacePattern == 6) {
    // FOLIAGE / LAYERED PETALS (curved sunflowers, ferns, tulips, bellflowers — ref_18, ref_26):
    // Fibrous petal/leaf-vein waxy colored-pencil strokes with rich base shading & crisp paper tooth!
    float veinStroke = styleKitPencilStrokes2D(vUv * vec2(4.8, 2.8) + vWorldPos.xz * 0.4, 1.32, 7.2, boilJitter);
    float leafMix = mix(strokeA, veinStroke, 0.48);
    float baseDarken = smoothstep(0.58, 0.0, vUv.y) * 0.32;
    pigmentColor = mix(baseSrgb, shadowSrgb, clamp(shadowFactor * 0.62 + baseDarken + (1.0 - leafMix) * 0.22, 0.0, 0.92));
    coverage = smoothstep(0.10, 0.76, (0.38 + leafMix * 0.88) - paperTooth * (0.50 * uGrainStrength));
    coverage = clamp(coverage + crossHatch * 0.34, 0.26, 0.96);
  }

  // Apply unified StyleKit warm cream paper bleed-through (keeps rich meshes 100% hand-drawn!)
  float bleed = (uSurfacePattern == 1) ? uPaperBleed * 0.50 : uPaperBleed * 1.05;
  vec3 coloredResult = styleKitApplyPaperBleed(
    pigmentColor,
    paperSrgb,
    coverage,
    paperTooth,
    lightTone,
    bleed
  );

  // Subtle colored-pencil stroke texture darkening in deeper shadow creases
  coloredResult -= vec3(crossHatch * 0.075 * (1.0 - lightTone));

  // ---------------------------------------------------------------------------
  // Monochrome Cream-Paper & Warm-Graphite Pencil Sketch Mode (ref_01, ref_08, ref_17, ref_26)
  // ---------------------------------------------------------------------------
  float baseLuma = dot(baseSrgb, vec3(0.299, 0.587, 0.114));
  // Preserve crisp dark ink features (frog/snail/mole pupils, whiskers & fox nose in ref_17!)
  float darkInkFeature = 1.0 - smoothstep(0.07, 0.20, baseLuma);

  vec3 graphiteLight = vec3(0.76, 0.73, 0.68);
  vec3 graphiteDark = vec3(0.55, 0.51, 0.47);
  vec3 charcoalPupil = vec3(0.18, 0.15, 0.13);

  float sketchShade = clamp(
    shadowFactor * 0.62
    + (1.0 - baseLuma) * 0.26
    + (broadMottle - 0.5) * 0.14,
    0.0,
    1.0
  );
  float sketchStroke = smoothstep(
    0.20,
    0.80,
    (strokeA * 0.65 + strokeB * 0.35) * (0.55 + sketchShade * 0.75) - paperTooth * 0.44
  );
  float sketchCoverage = clamp(sketchStroke * (0.28 + sketchShade * 0.54), 0.0, 0.72);
  if (uSurfacePattern == 1) {
    sketchCoverage *= 0.62;
  }

  vec3 sketchTone = mix(graphiteLight, graphiteDark, sketchShade);
  vec3 monochromeResult = mix(paperSrgb, sketchTone, sketchCoverage);
  monochromeResult = mix(
    monochromeResult,
    mix(paperSrgb, charcoalPupil, max(coverage, 0.85)),
    darkInkFeature
  );

  // Progressive Color Awakening blend
  float colorProg = computeEffectiveColorProgress(
    vWorldPos,
    uGlobalSaturation,
    uTierProgress,
    uTierIndex,
    uLocalColorProgress,
    uAlwaysColored,
    uWaveOrigin,
    uWaveRadius
  );

  // Painterly dry-pencil grain transition right along the awakening boundary
  float transitionMask = colorProg * (1.0 - colorProg) * 4.0;
  float organicProg = clamp(colorProg + (strokeA - 0.5) * 0.26 * transitionMask, 0.0, 1.0);

  vec3 finalSrgb = mix(monochromeResult, coloredResult, organicProg);

  gl_FragColor = vec4(srgb2lin(clamp(finalSrgb, 0.0, 1.0)), uOpacity);
  #include <colorspace_fragment>
}
`;

export function createPencilMaterial(
  options: PencilMaterialOptions,
  shared: SharedShaderUniforms,
  defaultPartId = 0,
): THREE.ShaderMaterial {
  const baseColor = new THREE.Color(options.baseColor);
  const shadowColor =
    options.shadowColor !== undefined
      ? new THREE.Color(options.shadowColor)
      : deriveShadowColor(baseColor);
  const paperTint =
    options.paperTint !== undefined
      ? new THREE.Color(options.paperTint)
      : new THREE.Color(STYLE_KIT_CONFIG.paperCreamHex);

  const surfacePattern: SurfacePattern = options.surfacePattern ?? 'none';
  const tierIndex = options.tierIndex ?? -1;
  const localColorProgress = options.localColorProgress ?? -1;
  const alwaysColored = Boolean(options.alwaysColored || options.colorGroup === 'always_colored');
  const outlineWeight = options.outlineWeight ?? 1.0;
  const opacity = options.opacity ?? 1.0;
  const transparent = options.transparent ?? opacity < 0.999;
  const depthWrite = options.depthWrite ?? !transparent;
  const partId = options.partId ?? defaultPartId;

  const mat = new THREE.ShaderMaterial({
    vertexShader: PENCIL_VERTEX_SHADER,
    fragmentShader: PENCIL_FRAGMENT_SHADER,
    side: options.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    transparent,
    depthWrite,
    uniforms: {
      // Shared StyleKit references updated once per frame
      uTime: shared.uTime,
      uBoilFrame: shared.uBoilFrame,
      uGlobalSaturation: shared.uGlobalSaturation,
      uTierProgress: shared.uTierProgress,
      uWaveOrigin: shared.uWaveOrigin,
      uWaveRadius: shared.uWaveRadius,
      uSunDir: shared.uSunDir,
      uPaperBleed: shared.uPaperBleed,

      // Per-material dry-media properties
      uBaseColor: { value: baseColor },
      uShadowColor: { value: shadowColor },
      uPaperTint: { value: paperTint },
      uHatchScale: { value: options.hatchScale ?? STYLE_KIT_CONFIG.hatch.defaultScale },
      uHatchAngle: { value: options.hatchAngle ?? STYLE_KIT_CONFIG.hatch.defaultAngle },
      uHatchStrength: { value: options.hatchStrength ?? STYLE_KIT_CONFIG.hatch.defaultStrength },
      uPigmentRoughness: {
        value: options.pigmentRoughness ?? STYLE_KIT_CONFIG.hatch.defaultPigmentRoughness,
      },
      uGrainStrength: { value: options.grainStrength ?? STYLE_KIT_CONFIG.hatch.defaultGrainStrength },
      uTierIndex: { value: tierIndex },
      uLocalColorProgress: { value: localColorProgress },
      uAlwaysColored: { value: alwaysColored ? 1.0 : 0.0 },
      uSurfacePattern: { value: SURFACE_PATTERN_ID[surfacePattern] },
      uOpacity: { value: opacity },
      uPartId: { value: partId },
    },
  });

  const meta: PencilMaterialMeta = {
    isStyleKitMaterial: true,
    isPencilMaterial: true,
    tierIndex,
    localColorProgress,
    alwaysColored,
    outlineWeight,
    outlineMode: outlineWeight <= 0 ? 'none' : 'full',
    skipOutline: outlineWeight <= 0 || (transparent && !depthWrite),
    partId,
    colorGroup: options.colorGroup,
    surfacePattern,
  };
  Object.assign(mat.userData, meta);

  return mat;
}

/**
 * Hand-drawn dry charcoal-sepia ink material for fine inked features (mole whiskers,
 * orb ribbon contour tubes, latch rope details) with subtle paper-tooth texture & 8fps boil!
 */
export function createInkLineMaterial(
  shared: SharedShaderUniforms,
  options?: {
    color?: THREE.ColorRepresentation;
    tierIndex?: PencilMaterialOptions['tierIndex'];
    alwaysColored?: boolean;
    outlineWeight?: number;
    doubleSided?: boolean;
    partId?: number;
  },
): THREE.ShaderMaterial {
  return createPencilMaterial(
    {
      baseColor: options?.color ?? PALETTE.inkDark,
      shadowColor: '#1d1712',
      hatchScale: 3.2,
      hatchStrength: 0.35,
      pigmentRoughness: 0.35,
      grainStrength: 0.45,
      tierIndex: options?.tierIndex ?? -1,
      alwaysColored: options?.alwaysColored ?? true,
      outlineWeight: options?.outlineWeight ?? STYLE_KIT_OUTLINE_WEIGHTS.none,
      doubleSided: options?.doubleSided ?? false,
      partId: options?.partId,
    },
    shared,
  );
}

export function setPencilMaterialColorProgress(
  mat: THREE.Material,
  progress: number,
): void {
  const clamped = progress < 0 ? -1 : THREE.MathUtils.clamp(progress, 0, 1);
  mat.userData.localColorProgress = clamped;
  const shaderMat = mat as THREE.ShaderMaterial;
  if (shaderMat.uniforms && shaderMat.uniforms.uLocalColorProgress) {
    shaderMat.uniforms.uLocalColorProgress.value = clamped;
  }
}
