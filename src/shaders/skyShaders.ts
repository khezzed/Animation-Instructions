import * as THREE from 'three';
import { PALETTE } from '../constants';
import {
  STYLE_KIT_GLSL_COMMON,
  type SharedShaderUniforms,
} from './styleKit';

const SIMPLE_UV_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vLocalPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

void main() {
  vUv = uv;
  vLocalPos = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

// =============================================================================
// 1. Warm Cream Cold-Press Watercolor Paper Sky Backdrop (#efe9db)
// =============================================================================
const PAPER_SKY_FRAGMENT = /* glsl */ `
${STYLE_KIT_GLSL_COMMON}

uniform vec3 uPaperCream;
uniform vec3 uPaperWarm;
uniform vec3 uPaperLight;

varying vec2 vUv;
varying vec3 vWorldPos;

void main() {
  vec3 cream = lin2srgb(uPaperCream);
  vec3 warm = lin2srgb(uPaperWarm);
  vec3 light = lin2srgb(uPaperLight);

  // Physical cold-press watercolor paper sheet (steady sheet while drawn strokes boil at 8fps)
  vec2 sp = gl_FragCoord.xy / 540.0;
  float blotch = fbm2(sp * 1.45 + vec2(4.2, 1.9));
  float midTooth = fbm2(sp * 12.0 + vec2(17.3, 9.1));
  float fineGrain = vnoise2(gl_FragCoord.xy * 0.48) * 0.6 + vnoise2(gl_FragCoord.xy * 1.15) * 0.4;
  float fibers = vnoise2(gl_FragCoord.xy * vec2(0.09, 0.52)) * 0.5
               + vnoise2(gl_FragCoord.xy * vec2(0.55, 0.08)) * 0.5;

  vec3 col = mix(warm, cream, smoothstep(0.18, 0.82, blotch));
  col = mix(col, light, (midTooth - 0.5) * 0.18);
  col += (fineGrain - 0.5) * 0.028 + (fibers - 0.5) * 0.018;

  gl_FragColor = vec4(srgb2lin(clamp(col, 0.0, 1.0)), 1.0);
  #include <colorspace_fragment>
}
`;

export function createPaperSkyMaterial(
  shared: SharedShaderUniforms,
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    vertexShader: SIMPLE_UV_VERTEX,
    fragmentShader: PAPER_SKY_FRAGMENT,
    side: THREE.DoubleSide,
    depthWrite: false,
    uniforms: {
      uPaperCream: shared.uPaperCream,
      uPaperWarm: { value: new THREE.Color('#e6dfd0') },
      uPaperLight: { value: new THREE.Color(PALETTE.paperLight) },
    },
  });
  mat.userData.isStyleKitMaterial = true;
  mat.userData.skipOutline = true;
  mat.userData.outlineWeight = 0;
  mat.userData.alwaysColored = true;
  return mat;
}

// =============================================================================
// 2. 7-Band Waxy Dry-Crayon Rainbow Arch (ref_00, ref_01, ref_34, ref_35)
//    uv.x = 0 (left base) -> 1 (right base), uv.y = 0 (inner violet) -> 1 (outer red)
// =============================================================================
const RAINBOW_FRAGMENT = /* glsl */ `
${STYLE_KIT_GLSL_COMMON}

uniform float uBoilFrame;
uniform float uRevealStart;
uniform float uRevealEnd;
uniform vec3 uPaperCream;
uniform vec3 uBands[7]; // 0 = Red .. 6 = Violet

varying vec2 vUv;

void main() {
  vec2 boil = styleKitBoilJitter(uBoilFrame, 0.020);

  // Hand-drawn organic wobble along the radial axis
  float radialWobble = (fbm2(vec2(vUv.x * 11.0, vUv.y * 3.5) + boil) - 0.5) * 0.048;
  float r = clamp(vUv.y + radialWobble, 0.0, 1.0);

  // Softly ragged inner & outer crayon edges of the whole rainbow
  float edgeNoise = fbm2(vec2(vUv.x * 28.0, vUv.y * 14.0) + boil * 1.4);
  float radialMask = smoothstep(0.01, 0.065, r + (edgeNoise - 0.5) * 0.055)
                   * smoothstep(0.99, 0.935, r + (edgeNoise - 0.5) * 0.055);
  if (radialMask <= 0.01) discard;

  // Map r in [0..1] (inner violet -> outer red) to band index 6..0
  float bandPos = (1.0 - r) * 7.0;
  int bIdx = int(clamp(floor(bandPos), 0.0, 6.0));
  float bandFrac = fract(bandPos);

  vec3 bandCol = lin2srgb(uBands[0]);
  vec3 neighborCol = bandCol;
  int nIdx = clamp(bIdx + (bandFrac > 0.5 ? 1 : -1), 0, 6);
  for (int i = 0; i < 7; i++) {
    if (i == bIdx) bandCol = lin2srgb(uBands[i]);
    if (i == nIdx) neighborCol = lin2srgb(uBands[i]);
  }

  float seamBlend = smoothstep(0.36, 0.50, abs(bandFrac - 0.5)) * 0.35;
  vec3 col = mix(bandCol, neighborCol, seamBlend * edgeNoise);

  // Bold chunky waxy crayon texture matching ref_00.png & ref_34.png:
  // rich saturated pigment rubbed over textured cold-press watercolor paper!
  float arcStroke = vnoise2(vec2(vUv.x * 16.0, vUv.y * 28.0) + boil * 1.8) * 0.58
                  + vnoise2(vec2(vUv.x * 38.0, vUv.y * 62.0) + boil * 1.4) * 0.42;
  float crossScrub = vnoise2(rot2d(vUv * vec2(40.0, 22.0), 0.62) + boil);
  float paperTooth = smoothstep(0.20, 0.84, fbm2(vUv * vec2(74.0, 32.0)) * 0.60
                   + vnoise2(gl_FragCoord.xy * 0.42) * 0.40);

  float dryCoverage = smoothstep(0.06, 0.56, 0.24 + arcStroke * 0.80 + crossScrub * 0.34 - paperTooth * 0.56);
  float pressureVar = 0.84 + 0.16 * fbm2(vec2(vUv.x * 8.0 + float(bIdx) * 1.7, vUv.y * 5.0));
  float alpha = clamp(dryCoverage * pressureVar * 1.08, 0.0, 0.96) * radialMask;

  // Staggered dry-crayon reveal/retract ends (ref_01 & ref_34)
  float bandTipOffset = (hash11(float(bIdx) * 9.31 + 2.7) - 0.5) * 0.048
                      + (arcStroke - 0.5) * 0.055;
  float arcCoord = vUv.x + bandTipOffset;

  float startFade = (uRevealStart <= 0.002)
    ? 1.0
    : smoothstep(uRevealStart - 0.02, uRevealStart + 0.045, arcCoord);
  float endFade = (uRevealEnd >= 0.998)
    ? 1.0
    : 1.0 - smoothstep(uRevealEnd - 0.045, uRevealEnd + 0.02, arcCoord);
  float activeSpan = step(0.002, uRevealEnd - uRevealStart);

  alpha *= startFade * endFade * activeSpan;
  if (alpha <= 0.015) discard;

  vec3 paperSrgb = lin2srgb(uPaperCream);
  vec3 finalSrgb = mix(paperSrgb, col, 0.78 + 0.22 * dryCoverage);

  gl_FragColor = vec4(srgb2lin(clamp(finalSrgb, 0.0, 1.0)), alpha);
  #include <colorspace_fragment>
}
`;

export function createRainbowMaterial(
  shared: SharedShaderUniforms,
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    vertexShader: SIMPLE_UV_VERTEX,
    fragmentShader: RAINBOW_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uBoilFrame: shared.uBoilFrame,
      uRevealStart: shared.uRainbowStart,
      uRevealEnd: shared.uRainbowEnd,
      uPaperCream: shared.uPaperCream,
      uBands: {
        value: PALETTE.roygbiv.map((hex) => new THREE.Color(hex)),
      },
    },
  });
  mat.userData.isStyleKitMaterial = true;
  mat.userData.skipOutline = true;
  mat.userData.outlineWeight = 0;
  mat.userData.alwaysColored = true;
  return mat;
}

// =============================================================================
// 3. Yellow Crayon Sun + 11 Triangular Crayon Rays (ref_00, ref_34, ref_35)
//    uv in [0..1]^2 centered at (0.5, 0.5)
// =============================================================================
const SUN_FRAGMENT = /* glsl */ `
${STYLE_KIT_GLSL_COMMON}

uniform float uBoilFrame;
uniform float uSunScale;
uniform vec3 uSunYellow;
uniform vec3 uSunRayOrange;
uniform vec3 uSunOutline;
uniform vec3 uPaperCream;

varying vec2 vUv;

void main() {
  if (uSunScale <= 0.01) discard;

  vec2 boil = styleKitBoilJitter(uBoilFrame, 0.009);
  vec2 p = (vUv - 0.5) * 2.0 + boil;
  float r = length(p);
  float ang = atan(p.y, p.x);

  float discWobble = (fbm2(vec2(cos(ang), sin(ang)) * 3.5 + boil * 6.0) - 0.5) * 0.032;
  float discR = 0.43 + discWobble;
  float discDist = r - discR;

  const float NUM_RAYS = 11.0;
  float sector = 6.2831853 / NUM_RAYS;
  float rayIdx = floor((ang + 3.14159265) / sector);
  float localAng = mod(ang + 3.14159265, sector) - sector * 0.5;

  float isLong = mod(rayIdx, 2.0);
  float rayInner = 0.54 + (hash11(rayIdx * 3.7) - 0.5) * 0.03;
  float rayOuter = mix(0.75, 0.94, isLong) + (hash11(rayIdx * 7.1 + 1.3) - 0.5) * 0.05;
  float rayT = clamp((r - rayInner) / max(rayOuter - rayInner, 0.01), 0.0, 1.0);
  float halfWidth = mix(0.115, 0.002, rayT) * mix(0.88, 1.08, isLong);
  float rayAngDist = abs(localAng) - halfWidth;
  float rayRadDist = max(rayInner - r, r - rayOuter);
  float rayDist = max(rayAngDist * r * 1.15, rayRadDist);

  float crayonStroke = styleKitPencilStrokes2D(p * 6.5, 0.58, 5.2, boil);
  float paperTooth = fbm2(p * 18.0) * 0.6 + vnoise2(gl_FragCoord.xy * 0.45) * 0.4;
  float grainFill = smoothstep(0.12, 0.72, 0.62 + crayonStroke * 0.52 - paperTooth * 0.48);

  vec3 yellowSrgb = lin2srgb(uSunYellow);
  vec3 orangeSrgb = lin2srgb(uSunRayOrange);
  vec3 outlineSrgb = lin2srgb(uSunOutline);
  vec3 paperSrgb = lin2srgb(uPaperCream);

  float discFill = smoothstep(0.018, -0.018, discDist);
  float discRim = smoothstep(0.026, 0.0, abs(discDist)) * (0.72 + 0.28 * crayonStroke);

  float rayFill = smoothstep(0.014, -0.012, rayDist);
  float rayRim = smoothstep(0.018, 0.0, abs(rayDist)) * (0.72 + 0.28 * crayonStroke);

  float shapeAlpha = max(max(discFill, discRim), max(rayFill, rayRim));
  if (shapeAlpha <= 0.01) discard;

  vec3 discCol = mix(paperSrgb, yellowSrgb, 0.48 + 0.52 * grainFill);
  vec3 rayCol = mix(paperSrgb, orangeSrgb, 0.52 + 0.48 * grainFill);

  vec3 col = mix(rayCol, discCol, step(0.01, discFill + discRim));
  float rimAmt = max(discRim, rayRim);
  col = mix(col, outlineSrgb, rimAmt * 0.78);

  float finalAlpha = shapeAlpha * smoothstep(0.0, 0.15, uSunScale);
  gl_FragColor = vec4(srgb2lin(clamp(col, 0.0, 1.0)), finalAlpha);
  #include <colorspace_fragment>
}
`;

export function createSunMaterial(
  shared: SharedShaderUniforms,
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    vertexShader: SIMPLE_UV_VERTEX,
    fragmentShader: SUN_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uBoilFrame: shared.uBoilFrame,
      uSunScale: shared.uSunScale,
      uSunYellow: { value: new THREE.Color(PALETTE.sunYellow) },
      uSunRayOrange: { value: new THREE.Color(PALETTE.sunRayOrange) },
      uSunOutline: { value: new THREE.Color('#c08e36') },
      uPaperCream: shared.uPaperCream,
    },
  });
  mat.userData.isStyleKitMaterial = true;
  mat.userData.skipOutline = true;
  mat.userData.outlineWeight = 0;
  mat.userData.alwaysColored = true;
  return mat;
}

// =============================================================================
// 4. Smooth Non-Faceted Painterly Raincloud + 7 Arched ROYGBIV Crayon Spots
//    - Uses smooth interpolated 3D normals + triplanar curved pencil shading so
//      the cloud belly is silky & painterly from ALL angles (00:01..03 & 00:31..35),
//      with ZERO polygonal faceting or UV stretch!
//    - Planar front-facing uv.x [0..1] left->right, uv.y [0..1] bottom->top for 7 arched dots.
// =============================================================================
const CLOUD_FRAGMENT = /* glsl */ `
${STYLE_KIT_GLSL_COMMON}

uniform float uBoilFrame;
uniform float uDotsProgress;
uniform vec3 uSunDir;
uniform vec3 uCloudLight;
uniform vec3 uCloudMid;
uniform vec3 uCloudShadow;
uniform vec3 uPaperCream;
uniform vec3 uDotColors[7]; // ROYGBIV

varying vec2 vUv;
varying vec3 vLocalPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

float cloudTriStrokes(vec3 lp, vec3 w, float scale, float angle, float stretch, vec2 boil) {
  // Gently curved flow field so pencil strokes wrap lovingly around plump cloud puffs
  float flowWarp = (fbm3(lp * 0.42) - 0.5) * 0.55;
  float sx = styleKitPencilStrokes2D(lp.zy * scale + vec2(flowWarp, 0.0), angle + 0.15, stretch, boil);
  float sy = styleKitPencilStrokes2D(lp.xz * scale + vec2(0.0, flowWarp), angle - 0.22, stretch, boil);
  float sz = styleKitPencilStrokes2D(lp.xy * scale + vec2(flowWarp, -flowWarp * 0.5), angle, stretch, boil);
  return sx * w.x + sy * w.y + sz * w.z;
}

void main() {
  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWorldPos);

  vec2 boil = styleKitBoilJitter(uBoilFrame, 0.038);

  vec3 paperSrgb = lin2srgb(uPaperCream);
  vec3 lightSrgb = lin2srgb(uCloudLight);
  vec3 midSrgb = lin2srgb(uCloudMid);
  vec3 shadowSrgb = lin2srgb(uCloudShadow);

  // Softly wrapped smooth normal illumination (zero harsh polygon faceting!)
  float ndl = dot(N, normalize(uSunDir)) * 0.5 + 0.5;
  float upBias = N.y * 0.5 + 0.5;
  // Soft painterly cloud-belly gradient combining smooth 3D normal + vertical puff lift
  float bellyGrad = smoothstep(0.08, 0.90, vUv.y);
  // Subtle organic low-frequency puff dimple wash so belly reads like layered watercolor-pencil puffs
  float puffWash = fbm3(vLocalPos * 0.58 + vec3(1.7, -0.8, 2.3));
  float lightTone = clamp(
    ndl * 0.44 + upBias * 0.34 + bellyGrad * 0.22 + (puffWash - 0.5) * 0.14,
    0.0,
    1.0
  );

  // 3D triplanar curved colored-pencil hatching (zero UV stretching even when viewing belly from below!)
  vec3 triW = pow(abs(N), vec3(3.2));
  triW /= (triW.x + triW.y + triW.z + 1e-4);

  float strokeA = cloudTriStrokes(vLocalPos, triW, 1.55, 0.74, 6.0, boil);
  float strokeB = cloudTriStrokes(vLocalPos, triW, 1.95, -0.42, 4.8, boil * 1.15);
  float screenStroke = styleKitPencilStrokes2D(gl_FragCoord.xy / 108.0, 0.74, 5.6, boil * 0.65);
  float finalStroke = mix(strokeA, screenStroke, 0.44);

  float rawTooth = fbm3(vLocalPos * 4.0) * 0.46 + vnoise2(gl_FragCoord.xy * 0.42) * 0.54;
  float paperTooth = smoothstep(0.20, 0.82, rawTooth);

  // Painterly multi-tone watercolor-pencil shading across puffs & belly:
  // Upper crown -> sunlit cream-tinted light blue; Mid puffs -> airy lavender-blue;
  // Lower belly & puff folds -> crisp diagonal cross-hatched slate-indigo wash!
  float shade = smoothstep(0.84, 0.16, lightTone);
  vec3 cloudPigment = mix(mix(paperSrgb, lightSrgb, 0.70), lightSrgb, smoothstep(0.05, 0.35, shade));
  cloudPigment = mix(cloudPigment, midSrgb, smoothstep(0.25, 0.65, shade));
  cloudPigment = mix(cloudPigment, shadowSrgb, smoothstep(0.55, 0.94, shade));

  // Soft grazing inner cream-paper halo near cloud puff silhouettes
  float softRim = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.2);

  // High-contrast cold-press paper-peek dry-crayon strokes (matches diagonal strokes in ref_01 & ref_33!)
  float cloudCov = smoothstep(
    0.10,
    0.76,
    (0.32 + finalStroke * 0.84 + shade * 0.32) - paperTooth * 0.56
  );
  // Painterly cross-hatching in the shaded belly crevices
  float bellyCrossHatch = smoothstep(0.34, 0.80, strokeB) * smoothstep(0.35, 0.90, shade);
  cloudCov = clamp(cloudCov + bellyCrossHatch * 0.30, 0.14, 0.94);
  cloudCov *= (1.0 - softRim * 0.20);

  vec3 col = mix(paperSrgb, cloudPigment, cloudCov);

  // ---------------------------------------------------------------------------
  // 7 Organic Textured ROYGBIV Circular Crayon Spots in an Arch (ref_33!)
  // ---------------------------------------------------------------------------
  if (uDotsProgress > 0.005) {
    vec2 centers[7];
    centers[0] = vec2(0.145, 0.31); // Red (lower left)
    centers[1] = vec2(0.245, 0.50); // Orange
    centers[2] = vec2(0.365, 0.64); // Yellow
    centers[3] = vec2(0.500, 0.68); // Green (top center)
    centers[4] = vec2(0.635, 0.61); // Blue
    centers[5] = vec2(0.755, 0.46); // Indigo
    centers[6] = vec2(0.855, 0.29); // Violet (lower right)

    vec2 aspectScale = vec2(1.58, 1.0);

    for (int i = 0; i < 7; i++) {
      float fi = float(i);
      float dotStart = fi * 0.105;
      float dotProg = smoothstep(dotStart, dotStart + 0.34, uDotsProgress);
      if (dotProg <= 0.005) continue;

      vec2 delta = (vUv - centers[i]) * aspectScale;
      float dist = length(delta);
      float ang = atan(delta.y, delta.x);

      // Crisp ragged dry-crayon blotch silhouette (matching ref_33!)
      float edgeWobble = (fbm2(vec2(cos(ang) * 2.8 + fi * 3.1, sin(ang) * 2.8 + fi * 1.7) + boil * 1.8) - 0.5) * 0.048
                       + (paperTooth - 0.5) * 0.018;
      float radius = (0.126 + edgeWobble) * (0.35 + 0.65 * dotProg);
      float mask = smoothstep(radius + 0.009, radius - 0.009, dist);

      if (mask > 0.005) {
        vec3 dotCol = lin2srgb(uDotColors[i]);
        float dotStroke = styleKitPencilStrokes2D(delta * 26.0, 0.60 + fi * 0.35, 5.2, boil * 1.2);
        float dotCov = smoothstep(0.08, 0.72, 0.42 + dotStroke * 0.78 - paperTooth * 0.46);
        vec3 crayonSpot = mix(paperSrgb, dotCol, 0.64 + 0.36 * dotCov);
        col = mix(col, crayonSpot, mask * dotProg * (0.82 + 0.18 * dotCov));
      }
    }
  }

  gl_FragColor = vec4(srgb2lin(clamp(col, 0.0, 1.0)), 1.0);
  #include <colorspace_fragment>
}
`;

export function createCloudMaterial(
  shared: SharedShaderUniforms,
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    vertexShader: SIMPLE_UV_VERTEX,
    fragmentShader: CLOUD_FRAGMENT,
    side: THREE.FrontSide,
    uniforms: {
      uBoilFrame: shared.uBoilFrame,
      uDotsProgress: shared.uCloudDotsProgress,
      uSunDir: shared.uSunDir,
      uCloudLight: { value: new THREE.Color(PALETTE.cloudLight) },
      uCloudMid: { value: new THREE.Color(PALETTE.cloudMid) },
      uCloudShadow: { value: new THREE.Color(PALETTE.cloudShadow) },
      uPaperCream: shared.uPaperCream,
      uDotColors: {
        value: PALETTE.roygbiv.map((hex) => new THREE.Color(hex)),
      },
    },
  });
  // Silhouette + soft layered puff contour mode (suppresses polygonal normal faceting!)
  mat.userData.isStyleKitMaterial = true;
  mat.userData.outlineMode = 'silhouette';
  mat.userData.outlineWeight = 0.15;
  mat.userData.skipOutline = false;
  mat.userData.alwaysColored = true;
  mat.userData.tierIndex = -1;
  mat.userData.localColorProgress = 1.0;
  return mat;
}

// =============================================================================
// 5. Sketchy Hand-Drawn Falling Rain Streaks (ref_01..ref_05)
//    Ribbon quads: uv.x [0..1] width, uv.y [0..1] streak length
// =============================================================================
const RAIN_VERTEX = /* glsl */ `
varying vec2 vUv;
varying float vSeed;

void main() {
  vUv = uv;
  vec4 localPos = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    localPos = instanceMatrix * localPos;
    vSeed = float(gl_InstanceID) * 1.73;
  #else
    vSeed = position.x * 3.17 + position.z * 5.23;
  #endif
  vec4 wp = modelMatrix * localPos;
  vSeed += wp.x * 0.71 + wp.y * 0.19;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const RAIN_FRAGMENT = /* glsl */ `
${STYLE_KIT_GLSL_COMMON}

uniform float uTime;
uniform float uBoilFrame;
uniform float uRainIntensity;
uniform vec3 uInkColor;

varying vec2 vUv;
varying float vSeed;

void main() {
  if (uRainIntensity <= 0.01) discard;

  // Delicate, crisp hand-drawn graphite pencil dash (ref_04):
  // clamped fwidth AA removes both soft airbrush halos and quad-edge stipple dots!
  float wobble = (vnoise2(vec2(vUv.y * 3.8 + vSeed, uBoilFrame * 0.73)) - 0.5) * 0.14;
  float centerDist = abs(vUv.x - 0.5 + wobble);

  float taper = sin(vUv.y * 3.14159265);
  float halfWidth = mix(0.055, 0.215, pow(max(taper, 0.0), 0.45));
  float aa = clamp(fwidth(vUv.x) * 0.65, 0.024, 0.072);

  float strokeMask = smoothstep(halfWidth + aa, max(halfWidth - aa * 0.45, 0.0), centerDist);
  float endFade = smoothstep(0.03, 0.11, vUv.y) * smoothstep(0.97, 0.89, vUv.y);
  float tooth = 0.84 + 0.16 * vnoise2(vec2(vUv.y * 22.0 + vSeed * 5.0, uBoilFrame * 1.1));

  float alpha = strokeMask * endFade * tooth * clamp(uRainIntensity, 0.0, 1.0) * 0.82;
  if (alpha <= 0.04) discard;

  vec3 inkSrgb = lin2srgb(uInkColor);
  gl_FragColor = vec4(srgb2lin(inkSrgb), alpha);
  #include <colorspace_fragment>
}
`;

export function createRainMaterial(
  shared: SharedShaderUniforms,
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    vertexShader: RAIN_VERTEX,
    fragmentShader: RAIN_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: shared.uTime,
      uBoilFrame: shared.uBoilFrame,
      uRainIntensity: shared.uRainIntensity,
      uInkColor: { value: new THREE.Color('#5f5952') },
    },
  });
  mat.userData.isStyleKitMaterial = true;
  mat.userData.skipOutline = true;
  mat.userData.outlineWeight = 0;
  mat.userData.alwaysColored = true;
  return mat;
}

// =============================================================================
// 6. Vertical 7-Band Crayon Rainbow Launch Streak (ref_32!)
//    Vertical quad: uv.x [0..1] left (violet) -> right (red), uv.y [0..1] bottom -> top
// =============================================================================
const LAUNCH_STREAK_FRAGMENT = /* glsl */ `
${STYLE_KIT_GLSL_COMMON}

uniform float uTime;
uniform float uBoilFrame;
uniform float uLaunchProgress;
uniform vec3 uPaperCream;
uniform vec3 uBands[7]; // 0 = Red .. 6 = Violet

varying vec2 vUv;

void main() {
  if (uLaunchProgress <= 0.005) discard;

  vec2 boil = styleKitBoilJitter(uBoilFrame, 0.026);

  float xWobble = (fbm2(vec2(vUv.x * 10.0, vUv.y * 8.0) + boil) - 0.5) * 0.036;
  float x = clamp(vUv.x + xWobble, 0.0, 1.0);

  float edgeMask = smoothstep(0.01, 0.055, x) * smoothstep(0.99, 0.945, x);
  if (edgeMask <= 0.01) discard;

  // Left = Violet (index 6) -> Right = Red (index 0) matching ref_32.png
  float bandPos = (1.0 - x) * 7.0;
  int bIdx = int(clamp(floor(bandPos), 0.0, 6.0));
  float bandFrac = fract(bandPos);

  vec3 col = lin2srgb(uBands[0]);
  for (int i = 0; i < 7; i++) {
    if (i == bIdx) col = lin2srgb(uBands[i]);
  }

  float scrollY = vUv.y * 12.0 - uTime * 3.5;
  float vStreak = vnoise2(vec2(vUv.x * 78.0, scrollY) + boil * 2.0) * 0.65
                + vnoise2(vec2(vUv.x * 150.0, scrollY * 2.1)) * 0.35;
  float paperTooth = smoothstep(0.18, 0.84, fbm2(vec2(vUv.x * 46.0, vUv.y * 80.0)) * 0.55
                   + vnoise2(gl_FragCoord.xy * 0.45) * 0.45);
  // Bold waxy crayon density so background bricks never wash out the 7 stripes (ref_32!)
  float crayonCov = smoothstep(0.04, 0.54, 0.58 + vStreak * 0.72 - paperTooth * 0.38);

  // uLaunchProgress follows a 0 -> 1.0 (peak at t=32.0 / ref_32) -> 0 envelope
  float env = clamp(uLaunchProgress, 0.0, 1.0);
  float tipBias = 0.06 + 0.16 * hash11(float(bIdx) * 6.73 + 1.9)
                - 0.07 * exp(-pow((float(bIdx) - 3.0) * 0.85, 2.0));
  float tailY = mix(0.58, tipBias, smoothstep(0.0, 0.68, env));
  float fiberJitter = (vStreak - 0.5) * 0.14;

  float tailMask = smoothstep(tailY - 0.07, tailY + 0.10, vUv.y + fiberJitter);
  float tipTaper = smoothstep(0.0, 0.22, vUv.y - tailY + 0.14);
  float stripeCenterMask = smoothstep(0.53, mix(0.12, 0.47, tipTaper), abs(bandFrac - 0.5));
  float envAlpha = smoothstep(0.0, 0.25, env);

  // Rich lower-mid opacity (~0.85..0.97) with crisp dry-crayon tooth highlights
  float alpha = clamp(edgeMask * tailMask * stripeCenterMask * envAlpha * (0.78 + 0.22 * crayonCov) * 1.15, 0.0, 0.97);
  if (alpha <= 0.02) discard;

  vec3 paperSrgb = lin2srgb(uPaperCream);
  vec3 vividCol = clamp(col * 1.06 - vec3(0.03), 0.0, 1.0);
  vec3 finalSrgb = mix(paperSrgb, vividCol, 0.82 + 0.18 * crayonCov);

  gl_FragColor = vec4(srgb2lin(clamp(finalSrgb, 0.0, 1.0)), alpha);
  #include <colorspace_fragment>
}
`;

export function createLaunchStreakMaterial(
  shared: SharedShaderUniforms,
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    vertexShader: SIMPLE_UV_VERTEX,
    fragmentShader: LAUNCH_STREAK_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: shared.uTime,
      uBoilFrame: shared.uBoilFrame,
      uLaunchProgress: shared.uLaunchProgress,
      uPaperCream: shared.uPaperCream,
      uBands: {
        value: PALETTE.roygbiv.map((hex) => new THREE.Color(hex)),
      },
    },
  });
  mat.userData.isStyleKitMaterial = true;
  mat.userData.skipOutline = true;
  mat.userData.outlineWeight = 0;
  mat.userData.alwaysColored = true;
  return mat;
}
