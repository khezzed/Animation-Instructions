import * as THREE from 'three';
import type { AnimationState, BuildContext, SceneModuleHandle } from './types';
import { ORB_RADIUS, PALETTE, TIERS } from './constants';

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const u = clamp01((x - e0) / (e1 - e0));
  return u * u * (3 - 2 * u);
}

/**
 * Builds a true 3D volumetric twisting helical liquid rainbow ribbon/stream with an organic
 * rounded-elliptical cross-section that tapers to graceful liquid droplet tails at both ends.
 * Unlike flat 2D wedges, these read with rich sculptural 3D depth from EVERY camera angle!
 */
function createVolumetricLiquidStreamGeometry(bandIndex: number): THREE.BufferGeometry {
  const segU = 34;
  const segV = 10; // closed elliptical tube profile around spine
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const maxCavityR = ORB_RADIUS * 0.77;
  // Arrange the 7 streams around a golden-angle spherical vortex so every ROYGBIV hue stays visible!
  const azimuthOffset = bandIndex * 0.92;
  const tiltPhase = (bandIndex - 3) * 0.24;
  const radialLayer = ORB_RADIUS * (0.34 + (bandIndex % 3) * 0.11);

  const spinePts: THREE.Vector3[] = [];
  for (let iu = 0; iu <= segU; iu++) {
    const u = iu / segU;
    // Cohesive sculptural S-swirl (~210 degrees) so even a single red stream reads bold & unified with zero stray detached tip!
    const angle = (u - 0.5) * Math.PI * 1.18 + azimuthOffset;
    const wave = Math.sin(u * Math.PI * 1.8 + bandIndex * 0.7);
    const arcLift = Math.sin(u * Math.PI);

    // Sculpted 3D liquid vortex curve
    let sx = Math.cos(angle) * radialLayer * (0.62 + 0.52 * arcLift);
    let sy = (u - 0.5) * ORB_RADIUS * 1.06 + wave * ORB_RADIUS * 0.14;
    let sz = Math.sin(angle) * radialLayer * (0.62 + 0.52 * arcLift);

    // Tilt each stream slightly so the bouquet nests cleanly without z-fighting
    const cosTilt = Math.cos(tiltPhase);
    const sinTilt = Math.sin(tiltPhase);
    const ty = sy * cosTilt - sz * sinTilt;
    const tz = sy * sinTilt + sz * cosTilt;
    sy = ty;
    sz = tz;

    // Clamp softly inside spherical glass cavity
    const dist = Math.hypot(sx, sy, sz);
    if (dist > maxCavityR * 0.85) {
      const k = (maxCavityR * 0.85) / dist;
      sx *= k;
      sy *= k;
      sz *= k;
    }
    spinePts.push(new THREE.Vector3(sx, sy, sz));
  }

  const tangent = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const binormal = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const altUp = new THREE.Vector3(1, 0, 0);
  const radialOut = new THREE.Vector3();

  for (let iu = 0; iu <= segU; iu++) {
    const u = iu / segU;
    const p = spinePts[iu];
    const pPrev = spinePts[Math.max(0, iu - 1)];
    const pNext = spinePts[Math.min(segU, iu + 1)];
    tangent.subVectors(pNext, pPrev).normalize();

    // Smooth ribbon twist frame aligned outward from center + gentle helical roll
    radialOut.copy(p);
    if (radialOut.lengthSq() < 1e-5) {
      radialOut.copy(Math.abs(tangent.y) < 0.9 ? worldUp : altUp);
    } else {
      radialOut.normalize();
    }
    binormal.crossVectors(tangent, radialOut);
    if (binormal.lengthSq() < 1e-5) {
      binormal.crossVectors(tangent, altUp);
    }
    binormal.normalize();
    normal.crossVectors(binormal, tangent).normalize();

    // Continuous twist along liquid stream
    const twist = u * Math.PI * 1.15 + bandIndex * 0.65;
    const ct = Math.cos(twist);
    const st = Math.sin(twist);

    // Organic pinched droplet ends + plump sculpted liquid mid-ribbon!
    const envelope = Math.pow(Math.sin(u * Math.PI), 0.55);
    const bulge = 1.0 + 0.18 * Math.sin(u * Math.PI * 3.0 + bandIndex);
    const halfWidth = ORB_RADIUS * 0.215 * envelope * bulge;
    const halfThick = ORB_RADIUS * 0.095 * envelope * bulge;

    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      const phi = v * Math.PI * 2.0;
      const lx = Math.cos(phi) * halfWidth;
      const ly = Math.sin(phi) * halfThick;

      // Rotate cross-section by helical twist
      const rx = lx * ct - ly * st;
      const ry = lx * st + ly * ct;

      let vx = p.x + normal.x * rx + binormal.x * ry;
      let vy = p.y + normal.y * rx + binormal.y * ry;
      let vz = p.z + normal.z * rx + binormal.z * ry;

      // Keep strictly inside outer glass sphere
      const d = Math.hypot(vx, vy, vz);
      if (d > maxCavityR) {
        const k = maxCavityR / d;
        vx *= k;
        vy *= k;
        vz *= k;
      }

      positions.push(vx, vy, vz);
      uvs.push(u * 2.0, v);
    }
  }

  // Outward-facing CCW triangle winding: (d - a) x (b - a) points cleanly along +radialOut!
  const stride = segV + 1;
  for (let iu = 0; iu < segU; iu++) {
    for (let iv = 0; iv < segV; iv++) {
      const a = iu * stride + iv;
      const b = (iu + 1) * stride + iv;
      const c = (iu + 1) * stride + (iv + 1);
      const d = iu * stride + (iv + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Hand-inked irregular BackSide outline hull for each volumetric 3D liquid stream inside the orb
 * so every twisting ROYGBIV ribbon carries authentic 8fps boiled dark charcoal ink contours!
 */
function createStreamInkHullMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uInkColor: { value: new THREE.Color(PALETTE.inkDark) },
      uBoilFrame: { value: 0.0 },
      uThickness: { value: ORB_RADIUS * 0.021 },
    },
    vertexShader: /* glsl */ `
      uniform float uBoilFrame;
      uniform float uThickness;
      void main() {
        // Organic irregular 8fps hand-drawn line weight variation along stream
        float jitter = 0.78 + 0.44 * sin(position.x * 32.0 + position.y * 27.0 + uBoilFrame * 2.1);
        vec3 displaced = position + normal * (uThickness * jitter);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uInkColor;
      void main() {
        gl_FragColor = vec4(uInkColor, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: true,
  });
}

/**
 * Refractive / Fresnel storybook glass shell shader:
 * - Translucent crystalline ice-blue Fresnel rim + simulated curved refraction shading
 * - Subtle prismatic bottom internal caustic glow responding to collected ROYGBIV count
 * - Crisp hand-inked-edge upper-left curved crescent highlight + secondary sparkle + subtle lower-right rim reflection
 * - Cold-press paper tooth modulation & 8fps boil so glass feels hand-painted, NEVER plastic CGI!
 */
function createRefractiveOrbGlassMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uGlassTint: { value: new THREE.Color(PALETTE.orbGlassTint) },
      uRaindropTint: { value: new THREE.Color('#cfe1f5') },
      uPaperTint: { value: new THREE.Color(PALETTE.paperCream) },
      uColorFactor: { value: 0.0 },
      uRainbowRichness: { value: 0.0 },
      uBoilFrame: { value: 0.0 },
      uSloshDir: { value: new THREE.Vector3(0, 0, 0) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;

      void main() {
        vLocalPos = position;
        vViewNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uGlassTint;
      uniform vec3 uRaindropTint;
      uniform vec3 uPaperTint;
      uniform float uColorFactor;
      uniform float uRainbowRichness;
      uniform float uBoilFrame;
      uniform vec3 uSloshDir;

      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec3 N = normalize(vViewNormal);
        vec3 V = normalize(vViewPos);
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 2.35);

        // Cold-press watercolor paper tooth & 8fps hand-drawn dry-media wobble
        float tooth = vnoise(gl_FragCoord.xy * 0.42 + uBoilFrame * 3.7);
        float wobble = (vnoise(N.xy * 7.5 + vec2(uBoilFrame * 1.9, uBoilFrame * 0.8)) - 0.5) * 0.045;

        // Crisp storybook upper-left curved crescent highlight (soft dry-brush edge)
        vec2 nXY = N.xy + vec2(wobble * 0.65, -wobble * 0.5);
        float mainBlob = smoothstep(0.37, 0.14, length((nXY - vec2(-0.34, 0.43)) * vec2(1.05, 1.38)));
        float cutBlob = smoothstep(0.31, 0.12, length((nXY - vec2(-0.21, 0.28)) * vec2(1.12, 1.26)));
        float crescent = clamp(mainBlob - cutBlob * 0.76, 0.0, 1.0);
        float smallDot = smoothstep(0.135, 0.055, length(nXY - vec2(-0.07, 0.59)));
        // Delicate curved refracted caustic rim arc along lower-right glass meniscus
        float lowerArc = smoothstep(0.34, 0.78, fresnel)
                       * smoothstep(0.08, 0.68, nXY.x * 0.72 - nXY.y * 0.70)
                       * (0.72 + 0.28 * tooth);
        float highlight = clamp(crescent * 0.94 + smallDot * 0.88, 0.0, 1.0);

        // Subtle refractive dispersion / warm inner caustic glow at bottom of sphere
        vec3 causticHue = mix(
          vec3(0.96, 0.86, 0.80),
          vec3(0.92, 0.96, 1.00) + vec3(0.08 * sin(nXY.x * 6.0), 0.05, 0.08 * cos(nXY.y * 6.0)),
          uRainbowRichness
        );

        // Pure rainwater drop (0 colors, ref_02/03) is soft opaque pale blue;
        // colored marble (1..7 colors) is crystal-clear center so 3D liquid streams pop!
        vec3 baseCol = mix(uRaindropTint, uGlassTint, uColorFactor);
        vec3 rimCol = mix(vec3(0.66, 0.77, 0.91), vec3(0.75, 0.86, 0.96), uColorFactor);
        vec3 col = mix(baseCol, rimCol, fresnel * 0.88);
        col = mix(col, causticHue, lowerArc * (0.28 + 0.28 * uColorFactor));
        col = mix(col, vec3(1.0, 0.995, 0.98), highlight);

        // Paper grain harmony so glass sits naturally on the cream watercolor sheet
        col += (tooth - 0.5) * 0.045 * uPaperTint;

        float centerAlpha = mix(0.76, 0.16, uColorFactor);
        float alpha = clamp(
          centerAlpha + fresnel * 0.62 + lowerArc * 0.22 + highlight * 0.68,
          0.0,
          0.95
        );

        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
}

/**
 * Crisp irregular hand-inked outer silhouette ring (BackSide hull) synced to 8fps boil
 * as a reinforcing outer storybook contour for the glass bubble.
 */
function createOrbOutlineMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uInkColor: { value: new THREE.Color(PALETTE.inkDark) },
      uDropletInkColor: { value: new THREE.Color('#5a6782') },
      uColorFactor: { value: 0.0 },
      uBoilFrame: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uBoilFrame;
      void main() {
        float w1 = sin(position.x * 16.0 + uBoilFrame * 2.1) * cos(position.y * 17.0 - uBoilFrame * 1.6);
        float w2 = cos(position.z * 19.0 + uBoilFrame * 2.7);
        float wobble = (w1 + w2) * 0.0065;
        vec3 displaced = position + normal * wobble;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uInkColor;
      uniform vec3 uDropletInkColor;
      uniform float uColorFactor;
      void main() {
        vec3 col = mix(uDropletInkColor, uInkColor, uColorFactor);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: true,
  });
}

/**
 * Builds the upgraded #21 hero translucent refractive glass orb containing 7 volumetric 3D
 * swirling/twisting ROYGBIV liquid crayon streams, velocity-driven internal slosh, tactile
 * squash-and-stretch, and clean G-buffer background outline occlusion!
 */
export function buildOrb(ctx: BuildContext): SceneModuleHandle {
  const group = new THREE.Group();
  group.name = 'RainbowOrb';

  // 0. Invisible-in-Beauty G-Buffer Occluder Sphere!
  //    In Pass A (beauty): colorWrite=false & depthWrite=false -> 100% invisible.
  //    In Pass B (G-buffer): transparent=false -> renders smooth sphere depth & single silhouette partId,
  //    COMPLETELY occluding background brick/rail/snail outlines from bleeding through the glass orb!
  const orbPartId = ctx.allocatePartId();
  const gBufferOccluderMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    transparent: false,
    side: THREE.FrontSide,
  });
  gBufferOccluderMat.userData.partId = orbPartId;
  gBufferOccluderMat.userData.alwaysColored = true;
  gBufferOccluderMat.userData.outlineMode = 'silhouette';
  const gBufferOccluder = new THREE.Mesh(
    new THREE.SphereGeometry(ORB_RADIUS * 1.01, 28, 20),
    gBufferOccluderMat,
  );
  ctx.tagPartId(gBufferOccluder, orbPartId);
  gBufferOccluder.renderOrder = 17;
  group.add(gBufferOccluder);

  // 1. Hand-boiled charcoal-sepia outer silhouette ink ring (even ~1.052x storybook weight)
  const outlineGeom = new THREE.SphereGeometry(ORB_RADIUS * 1.052, 32, 24);
  const outlineMat = createOrbOutlineMaterial();
  const outlineMesh = new THREE.Mesh(outlineGeom, outlineMat);
  outlineMesh.renderOrder = 18;
  outlineMesh.userData.skipOutlinePass = true;
  group.add(outlineMesh);

  // 2. Soft luminous inner glass back-wall tint so internal volumetric rainbow streams pop crisply
  const innerBackGeom = new THREE.SphereGeometry(ORB_RADIUS * 0.96, 28, 20);
  const innerBackMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#f4f8fc'),
    side: THREE.BackSide,
    transparent: true,
    opacity: 0.90,
    depthWrite: false,
  });
  const innerBackMesh = new THREE.Mesh(innerBackGeom, innerBackMat);
  innerBackMesh.renderOrder = 19;
  innerBackMesh.userData.skipOutlinePass = true;
  group.add(innerBackMesh);

  // 3. Velocity-sloshing 3D Volumetric Swirling ROYGBIV Liquid Streams Pivot
  const sloshPivot = new THREE.Group();
  sloshPivot.name = 'OrbLiquidSlosh';
  group.add(sloshPivot);

  const vortexPivot = new THREE.Group();
  vortexPivot.name = 'OrbLiquidVortex';
  sloshPivot.add(vortexPivot);

  const streamInkMat = createStreamInkHullMaterial();
  const streamHolders: THREE.Group[] = [];

  // Rich, deeply saturated ROYGBIV crayon pigments (~20% deeper so streams glow vividly inside glass!)
  const ORB_RICH_COLORS: readonly [string, string][] = [
    ['#d42c2c', '#981818'], // Red (deep cherry, never pastel salmon!)
    ['#eb731c', '#b5460c'], // Orange
    ['#f0c320', '#c48d0c'], // Yellow
    ['#3da644', '#226d28'], // Green
    ['#2b82d6', '#1a5496'], // Blue
    ['#4b3fa8', '#2e2474'], // Indigo
    ['#8c47c4', '#5b258c'], // Violet
  ];

  for (let i = 0; i < 7; i++) {
    const holder = new THREE.Group();
    const geom = createVolumetricLiquidStreamGeometry(i);
    const partId = ctx.allocatePartId();
    const [richBase, richShadow] = ORB_RICH_COLORS[i] ?? [PALETTE.roygbiv[i], TIERS[i].shadowHex];

    // Uses the shared StyleKit colored-pencil shader for 100% hand-drawn consistency!
    const mat = ctx.createPencilMaterial({
      baseColor: richBase,
      shadowColor: richShadow,
      hatchScale: 14.0,
      hatchAngle: 0.35 + i * 0.32,
      hatchStrength: 0.36,
      pigmentRoughness: 0.42,
      grainStrength: 0.26,
      alwaysColored: true,
      doubleSided: false,
      partId,
    });

    const streamMesh = new THREE.Mesh(geom, mat);
    streamMesh.renderOrder = 20;
    streamMesh.userData.skipOutlinePass = true;
    ctx.tagPartId(streamMesh, partId);
    holder.add(streamMesh);

    // Crisp hand-drawn boiled dark ink outline wrapping the volumetric 3D liquid stream!
    const inkHull = new THREE.Mesh(geom, streamInkMat);
    inkHull.renderOrder = 20;
    inkHull.userData.skipOutlinePass = true;
    holder.add(inkHull);

    vortexPivot.add(holder);
    streamHolders.push(holder);
  }

  // 4. Translucent refractive Fresnel glass outer bubble with crescent highlight
  const glassGeom = new THREE.SphereGeometry(ORB_RADIUS, 36, 26);
  const glassMat = createRefractiveOrbGlassMaterial();
  const glassMesh = new THREE.Mesh(glassGeom, glassMat);
  glassMesh.renderOrder = 22;
  glassMesh.userData.skipOutlinePass = true;
  group.add(glassMesh);

  const _velNorm = new THREE.Vector3();

  function update(state: AnimationState): void {
    group.visible = state.orbVisible;
    group.position.copy(state.orbPos);
    group.scale.set(
      state.orbScale * state.orbSquash.x,
      state.orbScale * state.orbSquash.y,
      state.orbScale * state.orbSquash.z,
    );

    const colorFactor = smoothstep(0.0, 0.55, state.orbColorCount);
    const rainbowRichness = smoothstep(1.0, 7.0, state.orbColorCount);
    glassMat.uniforms.uColorFactor.value = colorFactor;
    glassMat.uniforms.uRainbowRichness.value = rainbowRichness;
    glassMat.uniforms.uBoilFrame.value = state.boilFrame;

    outlineMat.uniforms.uColorFactor.value = smoothstep(0.0, 0.35, state.orbColorCount);
    outlineMat.uniforms.uBoilFrame.value = state.boilFrame;
    streamInkMat.uniforms.uBoilFrame.value = state.boilFrame;
    innerBackMat.opacity = 0.72 + colorFactor * 0.21;

    // Velocity-driven internal liquid slosh!
    // Fast horizontal/vertical travel banks & shifts the viscous rainbow vortex slightly opposite to motion
    const speed = state.orbVel.length();
    const sloshMag = Math.min(1.0, speed / 8.5);
    if (speed > 0.05) {
      _velNorm.copy(state.orbVel).divideScalar(speed);
    } else {
      _velNorm.set(0, 0, 0);
    }
    glassMat.uniforms.uSloshDir.value.copy(_velNorm);

    // Bank & shift liquid cavity gently with velocity + impact squash rebound!
    const impactJitter = (1.0 - state.orbSquash.y) * 0.55;
    sloshPivot.position.set(
      -_velNorm.x * ORB_RADIUS * 0.075 * sloshMag,
      -_velNorm.y * ORB_RADIUS * 0.085 * sloshMag - impactJitter * ORB_RADIUS * 0.14,
      -_velNorm.z * ORB_RADIUS * 0.065 * sloshMag,
    );
    sloshPivot.rotation.set(
      _velNorm.z * 0.42 * sloshMag + impactJitter * 0.35,
      0,
      -_velNorm.x * 0.48 * sloshMag,
    );

    // Smooth continuous rolling + swirling liquid vortex tumble driven by liquidPhase + speed
    const p = state.orbLiquidPhase;
    vortexPivot.rotation.set(
      Math.sin(p * 0.82) * 0.55 + _velNorm.z * p * 0.18,
      p * 0.95,
      Math.cos(p * 0.68) * 0.52 - _velNorm.x * p * 0.18,
    );

    // Arrange active 0..7 volumetric twisting streams cleanly from solo red swirl -> full 7-band rainbow vortex!
    const activeCount = Math.max(1.0, state.orbColorCount);
    const centerIdx = (activeCount - 1.0) * 0.5;

    for (let i = 0; i < 7; i++) {
      const holder = streamHolders[i];
      const vis = smoothstep(i + 0.05, i + 0.42, state.orbColorCount);
      holder.visible = i < Math.ceil(state.orbColorCount - 0.02) && vis > 0.02;
      if (!holder.visible) continue;

      const offset = i - centerIdx;
      // Solo 1-2 bands swell slightly bolder; 5-7 bands nest tightly into a jewel-like swirling core
      const bandBoost = activeCount < 2.2 ? 1.12 : activeCount < 4.5 ? 1.0 : 0.91;
      const s = vis * bandBoost;
      // Subtle organic breathing & slosh undulation per individual stream
      const undulate = 1.0 + Math.sin(p * 2.1 + i * 1.15) * (0.045 + sloshMag * 0.04);
      holder.scale.set(s * undulate, s / Math.sqrt(undulate), s * undulate);

      holder.position.set(
        offset * ORB_RADIUS * 0.045,
        Math.sin(p * 1.45 + i * 0.95) * ORB_RADIUS * 0.042,
        offset * ORB_RADIUS * 0.038,
      );
      holder.rotation.set(
        offset * 0.28 + Math.sin(p * 1.15 + i * 0.8) * 0.18,
        offset * 0.52 + p * (0.14 * (i % 2 === 0 ? 1 : -1)),
        offset * 0.34 + Math.cos(p * 0.95 + i * 0.7) * 0.16,
      );
    }
  }

  return { group, update };
}
