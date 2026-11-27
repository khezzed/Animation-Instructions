import * as THREE from 'three';
import type { AnimationState, ShaderSystem } from '../types';
import { PART_ID_ATTRIBUTE } from '../constants';
import {
  STYLE_KIT_CONFIG,
  STYLE_KIT_GLSL_COMMON,
  computeStyleKitBoilFrame,
  type SharedShaderUniforms,
} from './styleKit';

export interface PaperOutlineComposerOptions {
  width?: number;
  height?: number;
  pixelRatio?: number;
  shaderSystem?: ShaderSystem;
  inkDarkColor?: THREE.ColorRepresentation;
  inkSketchColor?: THREE.ColorRepresentation;
  paperColor?: THREE.ColorRepresentation;
  outlineThickness?: number;
  paperGrainStrength?: number;
  maxDepth?: number;
}

const DEFAULT_MAX_DEPTH = 64.0;

// =============================================================================
// Pass B: GLSL3 MRT G-Buffer Shader (with full morph-target & instancing support!)
//   Attachment 0 (gNormalDepth): RG = octahedral view normal, BA = 16-bit linear depth
//   Attachment 1 (gIdColor):     RG = 16-bit Part ID, B = colorProgress, A = outlineWeight
// =============================================================================
const GBUFFER_VERTEX_SHADER = /* glsl */ `
in float ${PART_ID_ATTRIBUTE};

#include <morphtarget_pars_vertex>

uniform float uObjectId;
uniform float uUseAttrPartId;

out vec3 vWorldPos;
out vec3 vViewPos;
out vec3 vViewNormal;
flat out float vPartId;

void main() {
  vec3 objectNormal = vec3(normal);
  #include <morphnormal_vertex>

  vec3 transformed = vec3(position);
  #include <morphtarget_vertex>

  vec4 localPos = vec4(transformed, 1.0);
  vec3 localNorm = objectNormal;
  float instOffset = 0.0;

  #ifdef USE_INSTANCING
    localPos = instanceMatrix * localPos;
    mat3 instNormalMat = transpose(inverse(mat3(viewMatrix * modelMatrix * instanceMatrix)));
    vViewNormal = normalize(instNormalMat * localNorm);
    instOffset = float(gl_InstanceID);
  #else
    vViewNormal = normalize(normalMatrix * localNorm);
  #endif

  vec4 worldPos = modelMatrix * localPos;
  vec4 mvPos = viewMatrix * worldPos;

  vWorldPos = worldPos.xyz;
  vViewPos = mvPos.xyz;

  float attrId = (uUseAttrPartId > 0.5 && ${PART_ID_ATTRIBUTE} > 0.5)
    ? ${PART_ID_ATTRIBUTE}
    : uObjectId;
  float rawId = floor(attrId + instOffset + 0.5);
  vPartId = clamp(mod(rawId - 1.0, 65533.0) + 1.0, 1.0, 65534.0);

  gl_Position = projectionMatrix * mvPos;
}
`;

const GBUFFER_FRAGMENT_SHADER = /* glsl */ `
${STYLE_KIT_GLSL_COMMON}

uniform float uMaxDepth;
uniform float uGlobalSaturation;
uniform float uTierProgress[7];
uniform vec3 uWaveOrigin;
uniform float uWaveRadius;
uniform int uTierIndex;
uniform float uLocalColorProgress;
uniform float uAlwaysColored;
uniform float uOutlineWeight;

in vec3 vWorldPos;
in vec3 vViewPos;
in vec3 vViewNormal;
flat in float vPartId;

layout(location = 0) out vec4 gNormalDepth;
layout(location = 1) out vec4 gIdColor;

vec2 encodeOctNormal(vec3 n) {
  n /= (abs(n.x) + abs(n.y) + abs(n.z) + 1e-6);
  vec2 oct = n.xy;
  if (n.z < 0.0) {
    oct = (1.0 - abs(oct.yx)) * vec2(oct.x >= 0.0 ? 1.0 : -1.0, oct.y >= 0.0 ? 1.0 : -1.0);
  }
  return oct * 0.5 + 0.5;
}

vec2 packDepth16(float d) {
  float clamped = clamp(d, 0.0, 0.99998);
  float scaled = clamped * 255.0;
  float hi = floor(scaled) / 255.0;
  float lo = fract(scaled);
  return vec2(hi, lo);
}

void main() {
  vec3 vn = normalize(vViewNormal);
  if (!gl_FrontFacing) vn = -vn;

  vec2 octN = encodeOctNormal(vn);
  float linDepth = clamp(-vViewPos.z / uMaxDepth, 0.0, 1.0);
  vec2 depthBA = packDepth16(linDepth);
  gNormalDepth = vec4(octN, depthBA);

  float id = floor(vPartId + 0.5);
  float idLo = mod(id, 256.0) / 255.0;
  float idHi = floor(id / 256.0) / 255.0;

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

  // Encode outline weight [0..2.0] into [0..1] (0.5 = 1.0x normal, 0.075 = 0.15 silhouette/cloud mode)
  float encodedWeight = clamp(uOutlineWeight * 0.5, 0.0, 1.0);
  gIdColor = vec4(idLo, idHi, colorProg, encodedWeight);
}
`;

// =============================================================================
// Pass C: Irregular Hand-Inked Outlines (8fps Boil + Variable Pen Pressure +
//         Secondary Dry-Pencil Overstroke + Layered Cloud Contours + Unified Paper Sheet)
// =============================================================================
const COMPOSITE_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const COMPOSITE_FRAGMENT_SHADER = /* glsl */ `
${STYLE_KIT_GLSL_COMMON}

uniform sampler2D tBeauty;
uniform sampler2D tNormalDepth;
uniform sampler2D tIdColor;

uniform vec2 uResolution;
uniform float uBoilFrame;
uniform float uMaxDepth;
uniform float uOutlineThickness;
uniform float uPaperGrainStrength;
uniform float uFogStart;
uniform float uFogEnd;
uniform float uFogMaxStrength;

uniform vec3 uInkDark;
uniform vec3 uInkSketch;
uniform vec3 uPaperCream;

varying vec2 vUv;

vec3 decodeOctNormal(vec2 e) {
  vec2 f = e * 2.0 - 1.0;
  vec3 n = vec3(f.x, f.y, 1.0 - abs(f.x) - abs(f.y));
  float t = clamp(-n.z, 0.0, 1.0);
  n.xy += vec2(n.x >= 0.0 ? -t : t, n.y >= 0.0 ? -t : t);
  return normalize(n);
}

float unpackDepth16(vec2 ba) {
  return (floor(ba.x * 255.0 + 0.5) + ba.y) / 255.0;
}

float unpackPartId(vec2 rg) {
  return floor(rg.x * 255.0 + 0.5) + floor(rg.y * 255.0 + 0.5) * 256.0;
}

void main() {
  vec3 beautyLin = texture2D(tBeauty, vUv).rgb;
  vec3 beautySrgb = lin2srgb(beautyLin);
  vec3 paperSrgb = lin2srgb(uPaperCream);
  vec3 inkDarkSrgb = lin2srgb(uInkDark);
  vec3 inkSketchSrgb = lin2srgb(uInkSketch);

  // StyleKit locked 8fps animated hand-drawn outline wobble
  float boilSeed = uBoilFrame * 7.13;
  float resScale = clamp(uResolution.y / 1080.0, 0.5, 2.0);
  vec2 wobbleNoise = vec2(
    vnoise2(vUv * 52.0 + vec2(boilSeed, boilSeed * 0.43)) - 0.5,
    vnoise2(vUv * 52.0 + vec2(37.2 + boilSeed * 0.71, 19.8 + boilSeed)) - 0.5
  );
  vec2 wobbleUv = clamp(
    vUv + wobbleNoise * (1.38 * resScale) / uResolution,
    vec2(0.0005),
    vec2(0.9995)
  );

  // Center G-buffer lookup
  vec4 ndC = texture2D(tNormalDepth, wobbleUv);
  vec4 idC = texture2D(tIdColor, wobbleUv);

  vec3 normC = decodeOctNormal(ndC.xy);
  float depthC = unpackDepth16(ndC.zw);
  float partC = unpackPartId(idC.xy);
  float colorProgC = idC.z;
  float weightC = idC.w * 2.0;

  // Adaptive close-up atmospheric cream-paper depth haze (keeps wide shots crisp, close-ups dreamy)
  float worldDepthC = depthC * uMaxDepth;
  float fogAmt = 0.0;
  if (partC > 0.5 && uFogMaxStrength > 0.001) {
    fogAmt = smoothstep(uFogStart, uFogEnd, worldDepthC) * uFogMaxStrength;
    beautySrgb = mix(beautySrgb, paperSrgb, fogAmt * 0.78);
  }

  // ---------------------------------------------------------------------------
  // Irregular Hand-Inked Outline Weight Field (organic pen/pencil pressure!)
  // Varies stroke thickness naturally along contours: slightly bolder on curved
  // undersides/silhouettes (~1.3x), delicately lighter on sunlit upper edges (~0.78x)
  // ---------------------------------------------------------------------------
  float organicPressure = fbm2(vUv * 24.0 + vec2(boilSeed * 0.27, boilSeed * 0.19));
  float undersideBias = smoothstep(0.45, -0.55, normC.y) * 0.24;
  float weightVar = mix(0.76, 1.32, clamp(organicPressure * 0.85 + undersideBias, 0.0, 1.0));

  float pxRadius = max(1.0, uOutlineThickness * resScale * weightVar);
  vec2 stepUv = vec2(pxRadius) / uResolution;

  vec2 offsets[8];
  offsets[0] = vec2( 1.0,  0.0);
  offsets[1] = vec2(-1.0,  0.0);
  offsets[2] = vec2( 0.0,  1.0);
  offsets[3] = vec2( 0.0, -1.0);
  offsets[4] = vec2( 0.72,  0.72);
  offsets[5] = vec2(-0.72,  0.72);
  offsets[6] = vec2( 0.72, -0.72);
  offsets[7] = vec2(-0.72, -0.72);

  float idEdgeSum = 0.0;
  float idWeightAccum = 0.0;
  float maxIdEdge = 0.0;
  float maxDepthEdge = 0.0;
  float maxNormalEdge = 0.0;
  float maxCloudLayeredEdge = 0.0;

  float edgeMinDepth = (partC > 0.5) ? worldDepthC : uMaxDepth;
  float edgeColorProg = colorProgC;
  float edgeWeight = weightC;

  // Grazing-angle guard prevents false depth striping on flat angled terrace floors
  float grazingGuard = 1.0 + 4.2 * pow(1.0 - clamp(abs(normC.z), 0.0, 1.0), 1.6);

  for (int i = 0; i < 8; i++) {
    vec2 nUv = clamp(wobbleUv + offsets[i] * stepUv, vec2(0.0005), vec2(0.9995));
    vec4 ndN = texture2D(tNormalDepth, nUv);
    vec4 idN = texture2D(tIdColor, nUv);

    float depthN = unpackDepth16(ndN.zw);
    float worldDepthN = depthN * uMaxDepth;
    float partN = unpackPartId(idN.xy);
    float colorProgN = idN.z;
    float weightN = idN.w * 2.0;

    float pairWeight = max(weightC, weightN);
    if (pairWeight <= 0.01) continue;

    bool isIdDiff = abs(partC - partN) > 0.5;
    float activeIdW = 0.0;
    if (isIdDiff) {
      if (partC < 0.5) activeIdW = weightN;
      else if (partN < 0.5) activeIdW = weightC;
      else activeIdW = min(weightC, weightN) > 0.01 ? pairWeight : 0.0;
    }

    // 1. Anti-aliased fractional Part-ID discontinuity (eliminates jagged 1-bit pixel steps!)
    float tapW = (i < 4) ? 1.0 : 0.72;
    idWeightAccum += tapW;
    if (activeIdW > 0.01) {
      float isSil = (partC < 0.5 || partN < 0.5) ? 1.0 : 0.90;
      float effectiveW = (activeIdW > 0.08 && activeIdW < 0.22) ? 1.0 : clamp(activeIdW, 0.35, 1.5);
      float idVal = isSil * effectiveW;
      idEdgeSum += tapW * idVal;
      if (idVal > maxIdEdge) {
        maxIdEdge = idVal;
      }
      if (partN > 0.5 && worldDepthN < edgeMinDepth) {
        edgeMinDepth = worldDepthN;
        edgeColorProg = colorProgN;
        edgeWeight = weightN;
      }
    }

    // 2. Depth discontinuity (self-occluding contours: continuous frog cheek, snail spiral, U-turns)
    if (partC > 0.5 && partN > 0.5) {
      float relDepth = abs(worldDepthC - worldDepthN) / max(min(worldDepthC, worldDepthN), 0.35);

      // Smooth cloud silhouette mode (0.08..0.22): NO normal faceting, ONLY crisp outer rim +
      // delicate painterly layered contour ink lines on deep overlapping puff overhangs!
      if (weightC > 0.08 && weightC < 0.22 && weightN > 0.08 && weightN < 0.22) {
        float cloudOverhang = smoothstep(0.11, 0.24, relDepth) * 0.58;
        maxCloudLayeredEdge = max(maxCloudLayeredEdge, cloudOverhang);
      } else {
        float dThresh = 0.052 * grazingGuard;
        float dEdge = smoothstep(dThresh, dThresh * 2.2, relDepth) * clamp(pairWeight, 0.25, 1.5);
        if (dEdge > maxDepthEdge) {
          maxDepthEdge = dEdge;
          if (worldDepthN < edgeMinDepth) {
            edgeMinDepth = worldDepthN;
            edgeColorProg = colorProgN;
            edgeWeight = weightN;
          }
        }

        // 3. Normal crease discontinuity (beveled bricks, mortise-and-tenon joinery, folded leaves)
        if (weightC >= 0.22 && weightN >= 0.22 && !isIdDiff) {
          vec3 normN = decodeOctNormal(ndN.xy);
          float nDiff = 1.0 - clamp(dot(normC, normN), -1.0, 1.0);
          float nEdge = smoothstep(0.32, 0.68, nDiff) * 0.80 * clamp(pairWeight, 0.3, 1.4);
          maxNormalEdge = max(maxNormalEdge, nEdge);
        }
      }
    }
  }

  // Smooth anti-aliased Part-ID edge alpha (softly feathered on grazing sub-pixels, crisp at core!)
  float smoothIdEdge = (idWeightAccum > 0.01)
    ? smoothstep(0.06, 0.42, idEdgeSum / idWeightAccum) * clamp(maxIdEdge, 0.0, 1.25)
    : 0.0;

  // Secondary delicate broken dry-pencil over-sketch halo around major silhouettes (prevents sterile CG look!)
  float sketchOverstroke = 0.0;
  vec2 outerStep = vec2(max(1.5, uOutlineThickness * resScale * 1.62)) / uResolution;
  vec2 skDirA = rot2d(vec2(1.0, 0.45), organicPressure * 1.4);
  vec2 skDirB = rot2d(vec2(-0.85, 0.62), organicPressure * 1.1);
  vec4 skIdA = texture2D(tIdColor, clamp(wobbleUv + skDirA * outerStep, vec2(0.0005), vec2(0.9995)));
  vec4 skIdB = texture2D(tIdColor, clamp(wobbleUv + skDirB * outerStep, vec2(0.0005), vec2(0.9995)));
  float skPartA = unpackPartId(skIdA.xy);
  float skPartB = unpackPartId(skIdB.xy);
  float skW = max(skIdA.w, skIdB.w) * 2.0;
  if ((abs(partC - skPartA) > 0.5 || abs(partC - skPartB) > 0.5) && max(weightC, skW) > 0.12) {
    float dryBreak = smoothstep(0.34, 0.78, vnoise2(gl_FragCoord.xy * 0.26 + vec2(boilSeed * 0.9)));
    sketchOverstroke = dryBreak * 0.24;
  }

  // Combine edge cues with irregular dry-pencil tooth & pen pressure modulation
  float primaryEdge = max(smoothIdEdge, max(maxDepthEdge, max(maxNormalEdge, maxCloudLayeredEdge)));
  float rawEdge = max(primaryEdge, sketchOverstroke);

  float penTooth = 0.78 + 0.22 * vnoise2(gl_FragCoord.xy * 0.22 + vec2(boilSeed * 0.6))
                 * (0.86 + 0.28 * organicPressure);
  float inkAlpha = clamp(rawEdge * penTooth, 0.0, 1.0);

  // Modulate ink color & darkness by local color awakening:
  // Monochrome sketch -> soft warm-grey graphite (#837a6f)
  // Awakened color    -> rich charcoal-sepia ink (#2e261f)
  vec3 inkCol = mix(inkSketchSrgb, inkDarkSrgb, smoothstep(0.05, 0.92, edgeColorProg));
  float inkStrength = mix(0.75, 0.94, smoothstep(0.05, 0.92, edgeColorProg));
  if (edgeWeight > 0.08 && edgeWeight < 0.22) {
    // Cloud outer contour & soft inner layered puff lines (warm slate-charcoal!)
    inkCol = mix(vec3(0.32, 0.33, 0.39), inkDarkSrgb, step(0.65, maxIdEdge));
    inkStrength = mix(0.70, 0.90, step(0.65, maxIdEdge));
  }

  // Soften distant background outlines gently with atmospheric cream-paper fog
  float edgeFog = (uFogMaxStrength > 0.001)
    ? smoothstep(uFogStart, uFogEnd, edgeMinDepth) * uFogMaxStrength
    : 0.0;
  inkCol = mix(inkCol, paperSrgb, edgeFog * 0.52);
  inkStrength *= (1.0 - edgeFog * 0.34);

  vec3 composited = mix(beautySrgb, inkCol, clamp(inkAlpha * inkStrength, 0.0, 0.96));

  // ---------------------------------------------------------------------------
  // Unified Cold-Press Watercolor Paper Sheet Grain (sky + fills + ink share 1 sheet!)
  // ---------------------------------------------------------------------------
  vec2 sheetCoord = gl_FragCoord.xy / max(uResolution.y, 1.0);
  float paperFine = vnoise2(gl_FragCoord.xy * 0.52) * 0.58 + vnoise2(gl_FragCoord.xy * 1.18) * 0.42;
  float paperFiber = vnoise2(gl_FragCoord.xy * vec2(0.08, 0.45)) * 0.5
                   + vnoise2(gl_FragCoord.xy * vec2(0.45, 0.08)) * 0.5;
  float paperBlotch = fbm2(sheetCoord * 3.8 + vec2(6.1, 2.7));

  float grainDelta = ((paperFine - 0.5) * 0.058 + (paperFiber - 0.5) * 0.034 + (paperBlotch - 0.5) * 0.026)
                   * uPaperGrainStrength;
  composited += vec3(grainDelta * 1.04, grainDelta * 1.00, grainDelta * 0.92);

  // Subtle warm paper corner framing (cozy, never dark)
  vec2 vCenter = vUv - 0.5;
  float cornerDist = dot(vCenter, vCenter);
  composited = mix(composited, paperSrgb * 0.96, smoothstep(0.28, 0.62, cornerDist) * 0.065);

  gl_FragColor = vec4(srgb2lin(clamp(composited, 0.0, 1.0)), 1.0);
  #include <colorspace_fragment>
}
`;

export class PaperOutlineComposer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private camera: THREE.Camera;
  private shaderSystem: ShaderSystem | null = null;
  private sharedUniforms: SharedShaderUniforms | null = null;

  private beautyTarget: THREE.WebGLRenderTarget;
  private gBufferTarget: THREE.WebGLRenderTarget;
  private readonly gBufferMaterial: THREE.ShaderMaterial;
  private readonly compositeScene: THREE.Scene;
  private readonly compositeCamera: THREE.OrthographicCamera;
  private readonly compositeMaterial: THREE.ShaderMaterial;
  private readonly compositeQuad: THREE.Mesh;

  private readonly maxDepth: number;
  private width: number;
  private height: number;
  private pixelRatio: number;

  private readonly fallbackIds = new WeakMap<THREE.Object3D, number>();
  private nextFallbackId = 32000;
  private readonly hiddenDuringGBuffer: THREE.Object3D[] = [];
  private readonly clearColorBackup = new THREE.Color();
  private readonly gBufferClearColor = new THREE.Color(0x000000);

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    widthOrOptions?: number | PaperOutlineComposerOptions | ShaderSystem,
    height?: number,
    extraOptions?: PaperOutlineComposerOptions,
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;

    let options: PaperOutlineComposerOptions = {};
    let explicitPixelDims = false;

    if (typeof widthOrOptions === 'number') {
      explicitPixelDims = true;
      options = {
        ...extraOptions,
        width: widthOrOptions,
        height: height ?? widthOrOptions,
        pixelRatio: 1,
      };
      this.shaderSystem = options.shaderSystem ?? null;
    } else if (widthOrOptions) {
      if ('createPencilMaterial' in widthOrOptions) {
        this.shaderSystem = widthOrOptions;
      } else {
        options = widthOrOptions;
        this.shaderSystem = options.shaderSystem ?? null;
      }
    }

    if (this.shaderSystem) {
      this.extractSharedUniforms(this.shaderSystem);
    }

    const drawSize = new THREE.Vector2();
    renderer.getDrawingBufferSize(drawSize);
    this.pixelRatio = explicitPixelDims ? 1 : (options.pixelRatio ?? renderer.getPixelRatio());
    this.width = options.width ?? Math.max(1, Math.round(drawSize.x / this.pixelRatio));
    this.height = options.height ?? Math.max(1, Math.round(drawSize.y / this.pixelRatio));
    this.maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;

    const rtW = Math.max(1, Math.round(this.width * this.pixelRatio));
    const rtH = Math.max(1, Math.round(this.height * this.pixelRatio));

    const canHalfFloat =
      renderer.capabilities.isWebGL2 &&
      (renderer.extensions.has('EXT_color_buffer_float') ||
        renderer.extensions.has('EXT_color_buffer_half_float'));

    // Pass A beauty render target (MSAA when WebGL2 available)
    this.beautyTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      samples: renderer.capabilities.isWebGL2 ? 4 : 0,
    });

    // Pass B MRT G-buffer (2x RGBA8 UnsignedByteType + NearestFilter)
    this.gBufferTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      count: 2,
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
      samples: 0,
    });

    this.gBufferMaterial = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: GBUFFER_VERTEX_SHADER,
      fragmentShader: GBUFFER_FRAGMENT_SHADER,
      side: THREE.DoubleSide,
      uniforms: {
        uMaxDepth: { value: this.maxDepth },
        uObjectId: { value: 1 },
        uUseAttrPartId: { value: 0 },
        uGlobalSaturation: this.sharedUniforms?.uGlobalSaturation ?? { value: 1 },
        uTierProgress: this.sharedUniforms?.uTierProgress ?? {
          value: [1, 1, 1, 1, 1, 1, 1],
        },
        uWaveOrigin: this.sharedUniforms?.uWaveOrigin ?? {
          value: new THREE.Vector3(),
        },
        uWaveRadius: this.sharedUniforms?.uWaveRadius ?? { value: 0 },
        uTierIndex: { value: -1 },
        uLocalColorProgress: { value: -1 },
        uAlwaysColored: { value: 0 },
        uOutlineWeight: { value: 1.0 },
      },
    });

    this.gBufferMaterial.onBeforeRender = (
      _renderer,
      _scene,
      _camera,
      geometry,
      object,
    ) => {
      const uniforms = this.gBufferMaterial.uniforms;
      const hasAttrPartId =
        geometry !== undefined &&
        geometry !== null &&
        geometry.getAttribute(PART_ID_ATTRIBUTE) !== undefined;
      uniforms.uUseAttrPartId.value = hasAttrPartId ? 1.0 : 0.0;

      const origMat = this.resolvePrimaryMaterial(object);
      const explicitPartId =
        typeof object.userData.partId === 'number' && object.userData.partId > 0
          ? object.userData.partId
          : origMat && typeof origMat.userData.partId === 'number' && origMat.userData.partId > 0
            ? origMat.userData.partId
            : this.getFallbackObjectId(object);
      uniforms.uObjectId.value = explicitPartId;

      let tierIndex = -1;
      let localProg = -1;
      let alwaysColored = 0;
      let outlineWeight = 1.0;

      if (origMat) {
        const ud = origMat.userData;
        if (typeof ud.tierIndex === 'number') tierIndex = ud.tierIndex;
        if (typeof ud.localColorProgress === 'number') localProg = ud.localColorProgress;
        if (ud.alwaysColored === true) alwaysColored = 1.0;
        if (typeof ud.outlineWeight === 'number') outlineWeight = ud.outlineWeight;
        if (ud.outlineMode === 'silhouette') outlineWeight = 0.15;
        else if (ud.outlineMode === 'none') outlineWeight = 0.0;

        const sm = origMat as THREE.ShaderMaterial;
        if (sm.uniforms && sm.uniforms.uLocalColorProgress !== undefined) {
          localProg = Number(sm.uniforms.uLocalColorProgress.value);
        }
      }

      if (typeof object.userData.outlineWeight === 'number') {
        outlineWeight = object.userData.outlineWeight;
      }

      uniforms.uTierIndex.value = tierIndex;
      uniforms.uLocalColorProgress.value = localProg;
      uniforms.uAlwaysColored.value = alwaysColored;
      uniforms.uOutlineWeight.value = outlineWeight;

      this.gBufferMaterial.uniformsNeedUpdate = true;
    };

    this.compositeMaterial = new THREE.ShaderMaterial({
      vertexShader: COMPOSITE_VERTEX_SHADER,
      fragmentShader: COMPOSITE_FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tBeauty: { value: this.beautyTarget.texture },
        tNormalDepth: { value: this.gBufferTarget.textures[0] },
        tIdColor: { value: this.gBufferTarget.textures[1] },
        uResolution: { value: new THREE.Vector2(rtW, rtH) },
        uBoilFrame: this.sharedUniforms?.uBoilFrame ?? { value: 0 },
        uMaxDepth: { value: this.maxDepth },
        uOutlineThickness: {
          value: options.outlineThickness ?? STYLE_KIT_CONFIG.outline.baseThicknessPx,
        },
        uPaperGrainStrength: {
          value: options.paperGrainStrength ?? STYLE_KIT_CONFIG.paperSheet.grainStrength,
        },
        uFogStart: { value: 10.0 },
        uFogEnd: { value: 26.0 },
        uFogMaxStrength: { value: 0.28 },
        uInkDark: { value: new THREE.Color(options.inkDarkColor ?? STYLE_KIT_CONFIG.inkDarkHex) },
        uInkSketch: {
          value: new THREE.Color(options.inkSketchColor ?? STYLE_KIT_CONFIG.inkSketchHex),
        },
        uPaperCream: {
          value: new THREE.Color(options.paperColor ?? STYLE_KIT_CONFIG.paperCreamHex),
        },
      },
    });

    this.compositeScene = new THREE.Scene();
    this.compositeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const fsGeo = new THREE.PlaneGeometry(2, 2);
    this.compositeQuad = new THREE.Mesh(fsGeo, this.compositeMaterial);
    this.compositeQuad.frustumCulled = false;
    this.compositeScene.add(this.compositeQuad);
  }

  private extractSharedUniforms(system: ShaderSystem): void {
    const maybeInternal = system as ShaderSystem & {
      _sharedUniforms?: SharedShaderUniforms;
      sharedUniforms?: SharedShaderUniforms;
    };
    const found = maybeInternal.sharedUniforms ?? maybeInternal._sharedUniforms;
    if (found) {
      this.sharedUniforms = found;
    }
  }

  public setShaderSystem(shaderSystem: ShaderSystem): void {
    this.shaderSystem = shaderSystem;
    this.extractSharedUniforms(shaderSystem);
    if (this.sharedUniforms) {
      this.gBufferMaterial.uniforms.uGlobalSaturation = this.sharedUniforms.uGlobalSaturation;
      this.gBufferMaterial.uniforms.uTierProgress = this.sharedUniforms.uTierProgress;
      this.gBufferMaterial.uniforms.uWaveOrigin = this.sharedUniforms.uWaveOrigin;
      this.gBufferMaterial.uniforms.uWaveRadius = this.sharedUniforms.uWaveRadius;
      this.compositeMaterial.uniforms.uBoilFrame = this.sharedUniforms.uBoilFrame;
    }
  }

  public setSize(width: number, height: number, pixelRatio?: number): void {
    if (pixelRatio !== undefined) {
      this.pixelRatio = pixelRatio;
    }
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    const rtW = Math.max(1, Math.round(this.width * this.pixelRatio));
    const rtH = Math.max(1, Math.round(this.height * this.pixelRatio));

    this.beautyTarget.setSize(rtW, rtH);
    this.gBufferTarget.setSize(rtW, rtH);
    this.compositeMaterial.uniforms.uResolution.value.set(rtW, rtH);
  }

  private resolvePrimaryMaterial(object: THREE.Object3D): THREE.Material | null {
    const mesh = object as THREE.Mesh;
    if (!mesh.material) return null;
    return Array.isArray(mesh.material) ? (mesh.material[0] ?? null) : mesh.material;
  }

  private getFallbackObjectId(object: THREE.Object3D): number {
    let id = this.fallbackIds.get(object);
    if (id === undefined) {
      id = this.nextFallbackId++;
      if (this.nextFallbackId >= 65500) this.nextFallbackId = 32000;
      this.fallbackIds.set(object, id);
    }
    return id;
  }

  private shouldSkipInGBuffer(object: THREE.Object3D): boolean {
    if (!object.visible) return false;
    if (object.userData.skipOutline === true || object.userData.skipOutlinePass === true) {
      return true;
    }
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh && !(object as THREE.Line).isLine && !(object as THREE.Points).isPoints) {
      return false;
    }
    if ((object as THREE.Line).isLine || (object as THREE.Points).isPoints) {
      return true;
    }
    const mat = this.resolvePrimaryMaterial(object);
    if (!mat) return false;
    if (mat.userData.skipOutline === true || mat.userData.skipOutlinePass === true) {
      return true;
    }
    if (mat.transparent && !mat.depthWrite) return true;
    return false;
  }

  private syncAdaptiveFog(cam: THREE.Camera, state?: AnimationState): void {
    const camDistOrigin = cam.position.length();
    const wideFactor = THREE.MathUtils.smoothstep(camDistOrigin, 17.0, 26.0);

    let focusDepth = Math.min(camDistOrigin * 0.55, 8.5);
    if (state && state.orbVisible) {
      focusDepth = THREE.MathUtils.clamp(
        cam.position.distanceTo(state.orbPos),
        2.8,
        13.5,
      );
    } else if (this.sharedUniforms) {
      focusDepth = THREE.MathUtils.clamp(
        cam.position.distanceTo(this.sharedUniforms.uOrbPos.value),
        3.0,
        13.5,
      );
    }

    const fogStart = THREE.MathUtils.lerp(focusDepth + 3.2, 24.0, wideFactor);
    const fogEnd = THREE.MathUtils.lerp(focusDepth + 14.5, 48.0, wideFactor);
    const fogMax = THREE.MathUtils.lerp(0.32, 0.05, wideFactor);

    this.compositeMaterial.uniforms.uFogStart.value = fogStart;
    this.compositeMaterial.uniforms.uFogEnd.value = fogEnd;
    this.compositeMaterial.uniforms.uFogMaxStrength.value = fogMax;
  }

  public render(cameraOrState?: THREE.Camera | AnimationState, maybeState?: AnimationState): void {
    let activeCamera: THREE.Camera = this.camera;
    let state: AnimationState | undefined = maybeState;

    if (cameraOrState) {
      if ((cameraOrState as THREE.Camera).isCamera) {
        activeCamera = cameraOrState as THREE.Camera;
      } else {
        state = cameraOrState as AnimationState;
      }
    }
    this.camera = activeCamera;

    if (state) {
      if (!this.sharedUniforms) {
        this.gBufferMaterial.uniforms.uGlobalSaturation.value = state.globalSaturation;
        const tp = this.gBufferMaterial.uniforms.uTierProgress.value as number[];
        for (let i = 0; i < 7; i++) tp[i] = state.tierProgress[i];
        (this.gBufferMaterial.uniforms.uWaveOrigin.value as THREE.Vector3).copy(state.waveOrigin);
        this.gBufferMaterial.uniforms.uWaveRadius.value = state.waveRadius;
        // Always use StyleKit periodic 8fps line boil!
        this.compositeMaterial.uniforms.uBoilFrame.value = computeStyleKitBoilFrame(state.t);
      }
    }

    this.syncAdaptiveFog(activeCamera, state);

    const prevTarget = this.renderer.getRenderTarget();
    const prevAutoClear = this.renderer.autoClear;
    this.renderer.getClearColor(this.clearColorBackup);
    const prevClearAlpha = this.renderer.getClearAlpha();

    // PASS A: Main Colored-Pencil Beauty Render
    this.renderer.autoClear = true;
    this.renderer.setRenderTarget(this.beautyTarget);
    this.renderer.setClearColor(STYLE_KIT_CONFIG.paperCreamHex, 1);
    this.renderer.clear(true, true, false);
    this.renderer.render(this.scene, activeCamera);

    // PASS B: High-Precision Morph-Aware View-Normal + 16-Bit Depth + 16-Bit Part-ID G-Buffer
    this.hiddenDuringGBuffer.length = 0;
    this.scene.traverse((obj) => {
      if (this.shouldSkipInGBuffer(obj)) {
        obj.visible = false;
        this.hiddenDuringGBuffer.push(obj);
      }
    });

    const prevOverride = this.scene.overrideMaterial;
    const prevBackground = this.scene.background;
    this.scene.background = null;
    this.scene.overrideMaterial = this.gBufferMaterial;

    this.renderer.setRenderTarget(this.gBufferTarget);
    this.renderer.setClearColor(this.gBufferClearColor, 0);
    this.renderer.clear(true, true, false);
    this.renderer.render(this.scene, activeCamera);

    this.scene.overrideMaterial = prevOverride;
    this.scene.background = prevBackground;
    for (let i = 0; i < this.hiddenDuringGBuffer.length; i++) {
      this.hiddenDuringGBuffer[i].visible = true;
    }
    this.hiddenDuringGBuffer.length = 0;

    // PASS C: Full-Screen Irregular Hand-Inked Outlines + Unified Paper Sheet Pass
    this.renderer.setRenderTarget(prevTarget);
    this.renderer.setClearColor(this.clearColorBackup, prevClearAlpha);
    this.renderer.clear(true, true, false);
    this.renderer.render(this.compositeScene, this.compositeCamera);

    this.renderer.autoClear = prevAutoClear;
  }

  public dispose(): void {
    this.beautyTarget.dispose();
    this.gBufferTarget.dispose();
    this.gBufferMaterial.dispose();
    this.compositeMaterial.dispose();
    this.compositeQuad.geometry.dispose();
  }
}
