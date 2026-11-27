import * as THREE from 'three';
import type { WaterMaterialOptions } from '../types';
import { ANCHORS, PALETTE } from '../constants';
import {
  STYLE_KIT_GLSL_COMMON,
  type SharedShaderUniforms,
} from './styleKit';

const WATER_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
${STYLE_KIT_GLSL_COMMON}

uniform float uTime;
uniform float uBoilFrame;
uniform float uGlobalSaturation;
uniform float uTierProgress[7];
uniform vec3 uWaveOrigin;
uniform float uWaveRadius;
uniform int uTierIndex;
uniform float uLocalColorProgress;
uniform float uAlwaysColored;

uniform vec3 uShallowColor;
uniform vec3 uDeepColor;
uniform vec3 uPaperTint;
uniform vec3 uSplashCenter;
uniform float uSplashTime;
uniform float uFishBreach;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

// Hand-drawn ragged cream-white concentric splash ripple ring (ref_21, ref_22, ref_23)
float crayonRing(float dist, float radius, float width, float angle, float seed) {
  if (radius <= 0.02) return 0.0;
  // Organic hand-drawn radius wobble + sketched breaks in the ring
  float wob = (vnoise2(vec2(cos(angle) * 2.5 + seed, sin(angle) * 2.5 + seed * 1.3)) - 0.5) * 0.085;
  float gapNoise = vnoise2(vec2(angle * 2.6 + seed * 4.1, radius * 3.0));
  float gapMask = smoothstep(0.18, 0.42, gapNoise);
  float d = abs(dist - (radius + wob));
  float ring = smoothstep(width, width * 0.25, d);
  return ring * gapMask;
}

void main() {
  vec2 boil = vec2(
    hash11(uBoilFrame * 14.3 + 2.7) - 0.5,
    hash11(uBoilFrame * 26.9 + 7.1) - 0.5
  ) * 0.036;

  vec3 paperSrgb = lin2srgb(uPaperTint);
  vec3 shallowSrgb = lin2srgb(uShallowColor);
  vec3 deepSrgb = lin2srgb(uDeepColor);
  vec3 rippleWhite = vec3(0.955, 0.935, 0.890);

  // Diagonal blue colored-pencil strokes across pond surface (ref_21, ref_22, ref_23)
  vec2 wp2 = vWorldPos.xz;
  vec2 rpA = rot2d(wp2 * 2.4, 0.52) + boil;
  vec2 rpB = rot2d(wp2 * 3.1, -0.35) + boil * 0.8;
  float strokeA = vnoise2(vec2(rpA.x * 1.4, rpA.y * 6.8)) * 0.65
                + vnoise2(vec2(rpA.x * 3.2, rpA.y * 13.0)) * 0.35;
  float strokeB = vnoise2(vec2(rpB.x * 1.6, rpB.y * 5.2));
  float paperTooth = fbm2(wp2 * 7.5) * 0.56 + vnoise2(gl_FragCoord.xy * 0.44) * 0.44;

  // Radial pond shading: richer cobalt-blue band near pebble rim & center splash pool (ref_21/ref_22)
  vec2 uvCentered = (vUv - 0.5) * 2.0;
  float radialEdge = clamp(length(uvCentered), 0.0, 1.0);
  float rimBlue = smoothstep(0.64, 0.98, radialEdge);
  float poolDepth = smoothstep(0.75, 0.15, radialEdge) * 0.38 + fbm2(wp2 * 1.25) * 0.35;

  vec3 waterPigment = mix(shallowSrgb, deepSrgb, clamp(rimBlue * 0.74 + poolDepth * 0.54, 0.0, 0.94));

  // Dry colored-pencil coverage allowing warm cream paper to breathe through
  float waterCov = smoothstep(0.12, 0.72, 0.58 + strokeA * 0.58 + rimBlue * 0.24 - paperTooth * 0.46);
  waterCov = clamp(waterCov + strokeB * 0.16, 0.26, 0.95);
  vec3 coloredWater = mix(paperSrgb, waterPigment, waterCov);

  // ---------------------------------------------------------------------------
  // Concentric White-Crayon Splash Ripples (uSplashTime >= 0) & Ambient Gleams
  // ---------------------------------------------------------------------------
  vec2 splashDelta = wp2 - uSplashCenter.xz;
  // Slightly stretched along pond arc for perspective-natural oval ripples
  vec2 ovalDelta = vec2(splashDelta.x * 0.88, splashDelta.y * 1.25);
  float splashDist = length(ovalDelta);
  float splashAng = atan(ovalDelta.y, ovalDelta.x);

  float rippleStrength = 0.0;
  if (uSplashTime >= 0.0 && uSplashTime < 4.5) {
    // 3 primary expanding splash rings triggered by frog spit & fish breach
    for (int i = 0; i < 3; i++) {
      float delay = float(i) * 0.32;
      float age = uSplashTime - delay;
      if (age > 0.0 && age < 2.8) {
        float tNorm = age / 2.8;
        float radius = 0.12 + pow(tNorm, 0.78) * 1.85;
        float width = mix(0.068, 0.026, tNorm);
        float fade = smoothstep(0.0, 0.12, tNorm) * (1.0 - smoothstep(0.55, 1.0, tNorm));
        rippleStrength = max(
          rippleStrength,
          crayonRing(splashDist, radius, width, splashAng, float(i) * 3.7 + uBoilFrame * 0.03) * fade
        );
      }
    }
  }

  // Additional crisp crescent ripple ring around breaching/diving fish (ref_22, ref_23!)
  if (uFishBreach > 0.02 && uFishBreach < 0.98) {
    float fishR = 0.32 + uFishBreach * 0.72;
    float fishFade = sin(uFishBreach * 3.14159265);
    float fishRing = crayonRing(splashDist, fishR, 0.072, splashAng + 0.8, 11.4) * fishFade;
    rippleStrength = max(rippleStrength, fishRing);
  }

  // Gentle subtle ambient white-crayon water shimmer lines when pond is awake
  float ambientStreak = vnoise2(vec2(wp2.x * 3.2 + sin(uTime * 0.7) * 0.15, wp2.y * 12.5) + boil * 0.5);
  float ambientLine = smoothstep(0.79, 0.89, ambientStreak) * (1.0 - rimBlue) * 0.38;

  // Apply crisp chalky white-crayon ripples (modulated subtly by paper tooth)
  float totalWhite = clamp(max(rippleStrength * 0.92, ambientLine), 0.0, 0.95);
  totalWhite *= (0.78 + 0.22 * (1.0 - paperTooth * 0.5));
  coloredWater = mix(coloredWater, rippleWhite, totalWhite);

  // ---------------------------------------------------------------------------
  // Monochrome Sketch Mode (ref_17, ref_18): airy cream paper + faint graphite
  // ---------------------------------------------------------------------------
  float monoHatch = smoothstep(0.32, 0.80, strokeA * 0.75 - paperTooth * 0.40);
  vec3 monoWater = mix(paperSrgb, vec3(0.79, 0.76, 0.71), monoHatch * (0.14 + rimBlue * 0.22));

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
  float trans = colorProg * (1.0 - colorProg) * 4.0;
  float organicProg = clamp(colorProg + (strokeA - 0.5) * 0.26 * trans, 0.0, 1.0);

  vec3 finalSrgb = mix(monoWater, coloredWater, organicProg);
  gl_FragColor = vec4(srgb2lin(clamp(finalSrgb, 0.0, 1.0)), 1.0);
  #include <colorspace_fragment>
}
`;

export function createWaterMaterial(
  options: WaterMaterialOptions | undefined,
  shared: SharedShaderUniforms,
): THREE.ShaderMaterial {
  const tierIndex = options?.tierIndex ?? 4; // Tier 5 = Blue (index 4)
  const mat = new THREE.ShaderMaterial({
    vertexShader: WATER_VERTEX_SHADER,
    fragmentShader: WATER_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: shared.uTime,
      uBoilFrame: shared.uBoilFrame,
      uGlobalSaturation: shared.uGlobalSaturation,
      uTierProgress: shared.uTierProgress,
      uWaveOrigin: shared.uWaveOrigin,
      uWaveRadius: shared.uWaveRadius,
      uTierIndex: { value: tierIndex },
      uLocalColorProgress: { value: -1 },
      uAlwaysColored: { value: 0 },

      uShallowColor: {
        value: new THREE.Color(options?.shallowColor ?? PALETTE.waterShallow),
      },
      uDeepColor: {
        value: new THREE.Color(options?.deepColor ?? PALETTE.waterDeep),
      },
      uPaperTint: {
        value: new THREE.Color(options?.paperTint ?? PALETTE.paperCream),
      },
      uSplashCenter: { value: ANCHORS.pondSplashPos.clone() },
      uSplashTime: shared.uSplashTime,
      uFishBreach: shared.uFishBreach,
    },
  });

  // Pond lies flat inside ringed 3D pebbles (pebbles get crisp outlines; water surface stays clean)
  mat.userData.isStyleKitMaterial = true;
  mat.userData.tierIndex = tierIndex;
  mat.userData.localColorProgress = -1;
  mat.userData.alwaysColored = false;
  mat.userData.outlineWeight = 0;
  mat.userData.outlineMode = 'none';
  mat.userData.skipOutline = false; // Still writes depth so pebbles/fish occlude properly
  return mat;
}
