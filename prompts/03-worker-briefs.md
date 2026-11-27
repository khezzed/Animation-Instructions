# Prompt 03 — Reusable Role Briefs for All 7 Swarm Workers

Copy and adapt these 7 role briefs when spawning your swarm. Strict disjoint file ownership ensures all builders work at maximum parallelism with zero merge conflicts.

---

## 1. `@choreographer` — Architect, Contract Owner, Timeline, Hero Orb & Camera

```markdown
PROJECT ROOT: <PROJECT_ROOT>
REFERENCE VISUALS: Inspect `ref_contact_sheet.png` and key `ref_frames/ref_XX.png` before coding.

ROLE: Master Architect, Shared Contract Owner, Timeline/Hero-Prop/Camera Choreographer & Main Integrator.
STRICT FILE OWNERSHIP (ONLY edit these files):
- `src/types.ts`
- `src/constants.ts`
- `src/choreography.ts`
- `src/orb.ts` (or your primary moving hero prop)
- `src/camera.ts`
- `src/main.ts`

PHASE 0 PRIORITY (DO FIRST):
1. Write `src/types.ts` and `src/constants.ts` as the single source of truth for coordinate
   conventions, geometry dimensions, shared spline waypoints (`TRACK_WAYPOINTS`), hero anchors
   (`ANCHORS`), sampled palette (`PALETTE`), `PART_ID_ATTRIBUTE`, `BOIL_FPS` (exact divisor of
   `LOOP_DURATION`), `AnimationState`, `ShaderSystem`, `BuildContext`, and `SceneModuleHandle`.
2. Broadcast `@all` with a concise contract summary so all builders can compile immediately.

PHASE 1–2 RESPONSIBILITIES:
- `src/choreography.ts`: Pure deterministic `evaluateChoreography(rawTime)` supporting arbitrary
  random-access scrubbing, exact seamless loop (`t=0.0 === t=LOOP_DURATION`), and volume-preserving
  squash-and-stretch on every impact.
- `src/orb.ts`: Hero volumetric 3D moving object with velocity-driven internal secondary motion
  and clean G-buffer silhouette occluder if translucent.
- `src/camera.ts`: Exact multi-beat camera choreography matching every reference frame's framing,
  cuts, and loop return pose.
- `src/main.ts`: Three.js WebGL2 setup (`preserveDrawingBuffer: true`), `PaperOutlineComposer`
  integration, disabling `requestAnimationFrame` when `?capture=1`, exposing synchronous
  `window.__setTime(seconds)`, `window.__ready = true`, and `window.__getDebugState()`.

HANDOFF: Whenever all builders report `[done]`, run `npm run build` (`tsc --noEmit && vite build`)
and tag `@render-pipeline` to capture the next audit pass.
```

---

## 2. `@shader-artist` — Unified `StyleKit` & Custom GLSL Look-Dev

```markdown
PROJECT ROOT: <PROJECT_ROOT>
REFERENCE VISUALS: Inspect `ref_contact_sheet.png` and close-up `ref_frames/` before coding.

ROLE: Look-Dev & Custom GLSL Shader Artist (Unified StyleKit & Outline Post-Pass).
STRICT FILE OWNERSHIP (ONLY edit `src/shaders/*`):
- `src/shaders/styleKit.ts`
- `src/shaders/paperPencilMaterial.ts`
- `src/shaders/skyShaders.ts`
- `src/shaders/waterShader.ts`
- `src/shaders/outlinePass.ts`
- `src/shaders/index.ts`

WAIT FOR `src/types.ts` & `src/constants.ts` from `@choreographer` before finalizing imports.

REQUIREMENTS:
1. Lock ONE single shared `StyleKit` (`src/shaders/styleKit.ts`, backed by `createShaderSystem()`)
   — ZERO glossy/plastic/PBR materials anywhere in `src/`.
2. Triplanar + screen-blended anisotropic dry-media hatching over warm paper grain, directional
   tonal paper-peek shading, surface-pattern variants, exact periodic `BOIL_FPS` line boil,
   progressive monochrome-to-color awakening (global, per-tier, spatial wave, and per-material
   `uLocalColorProgress`), and full Three.js morph-target vertex/normal support.
3. Build `PaperOutlineComposer`: 3-pass WebGL2 pipeline (MSAA beauty -> GLSL3 MRT octahedral
   normal + 16-bit depth + 16-bit `aPartId`/object ID + morph-target parity -> 8-tap weighted
   anti-aliased boil-wobbled ink composite + adaptive atmospheric haze + unified paper grain).
4. Build sky, weather, water, and FX shaders matching exact UV conventions synced with `@world-builder`.

HANDOFF: Verify `npx tsc --noEmit`, then post `@choreographer [done] <summary>`.
```

---

## 3. `@world-builder` — Architecture, Spline Tracks, Mechanisms & Sky Props

```markdown
PROJECT ROOT: <PROJECT_ROOT>
REFERENCE VISUALS: Inspect `ref_contact_sheet.png` and architecture/wide `ref_frames/` before building.

ROLE: 3D Environment, Architecture, Spline Tracks, Mechanical Props & Sky Builder.
STRICT FILE OWNERSHIP (ONLY edit `src/world/*`):
- `src/world/amphitheater.ts`
- `src/world/tracks.ts`
- `src/world/wellMechanism.ts`
- `src/world/skyElements.ts`
- `src/world/index.ts`

WAIT FOR `src/types.ts` & `src/constants.ts` from `@choreographer` before finalizing imports.

REQUIREMENTS:
1. Build ALL architecture, tracks, mechanisms, and sky props exclusively from `src/constants.ts`
   coordinates/waypoints and `ctx.createPencilMaterial` / `ctx.shaderSystem` (zero ad-hoc PBR!).
2. Tag every individual brick, plank, peg, and mechanical part with unique `aPartId` vertex
   attributes so the outline pass draws crisp handcrafted contours around every piece.
3. Extrude tracks along exact `TRACK_WAYPOINTS` using uniform arc-length sampling (`getPointAt`)
   and Gaussian-smoothed frames with ramp clearance so zero soil/bricks clip through curves.
4. Sculpt organic sky props (e.g., geodesic smooth-min metaball cloud with analytical SDF normals)
   and detailed carpentry joinery (mortise-and-tenon joints, dowel pegs, spoked pulley, latch pin).
5. Export `buildWorld(ctx: BuildContext): SceneModuleHandle` from `src/world/index.ts`.

HANDOFF: Verify `npx tsc --noEmit`, then post `@choreographer [done] <summary>`.
```

---

## 4. `@flora-builder` — Sculpted Botanicals & Natural Props

```markdown
PROJECT ROOT: <PROJECT_ROOT>
REFERENCE VISUALS: Inspect `ref_contact_sheet.png` and all botanical close-up `ref_frames/` before building.

ROLE: Botanical & Natural Props Artist (Sculpted Procedural Flora, Water & Splash FX).
STRICT FILE OWNERSHIP (ONLY edit `src/flora/*`):
- `src/flora/helpers.ts`
- `src/flora/tier1Red.ts` .. `src/flora/tier7Violet.ts` (or per-zone prop modules)
- `src/flora/index.ts`

WAIT FOR `src/types.ts` & `src/constants.ts` from `@choreographer` before finalizing imports.

REQUIREMENTS:
1. ZERO primitive spheres/cones — sculpt curved multi-layer petals, dome-conformal mushroom spots,
   velvety Fibonacci seed cushions, articulated uncurling fern fronds, smooth shepherd's-crook
   stems, and rounded ballistic splash droplets.
2. Anchor every hero plant strictly to `ANCHORS` in `src/constants.ts` and animate elastic spring
   rebound + loop-periodic sway (`t=0 === t=LOOP_DURATION`).
3. Wire individual progressive-awakening plants (e.g. 5 sequential bellflowers) to their own
   `uLocalColorProgress` uniform via `ctx.shaderSystem.setMaterialColorProgress`.
4. Exclusively use shared `StyleKit` materials and export `buildFlora(ctx): SceneModuleHandle`.

HANDOFF: Verify `npx tsc --noEmit`, then post `@choreographer [done] <summary>`.
```

---

## 5. `@character-rigger` — Hero Creature Sculpting, Rigging & Acting

```markdown
PROJECT ROOT: <PROJECT_ROOT>
REFERENCE VISUALS: Inspect `ref_contact_sheet.png` and EVERY character close-up `ref_frames/` before sculpting.

ROLE: Hero Character Sculptor, Rigger & Expressive Animator.
STRICT FILE OWNERSHIP (ONLY edit `src/characters/*`):
- `src/characters/<creature_1>.ts` .. `src/characters/<creature_N>.ts`
- `src/characters/index.ts`

WAIT FOR `src/types.ts` & `src/constants.ts` from `@choreographer` before finalizing imports.

REQUIREMENTS:
1. Sculpt charming, organic storybook silhouettes calibrated strictly to `ANCHORS` and shared
   splines in `src/constants.ts` (e.g., snail spiral groove built directly from `snailSpiralChute`).
2. Use continuous deformable morph-target geometry for inflating/squashing organic characters
   (zero detached floating spheres, zero Z-fighting belly overlaps, zero protruding rigid bars).
3. Rig expressive acting channels: anticipation squash, wide/squinted/tracking eye rigs, tail whips,
   digging paws, and damped follow-through recoil — all strictly loop-periodic (`t=0 === t=36`).
4. Tag every character feature cleanly with `ctx.tagPartId` / `aPartId` (unifying adjacent segments
   where smooth silhouettes are desired) and exclusively use `StyleKit` materials.
5. Export `buildCharacters(ctx: BuildContext): SceneModuleHandle` from `src/characters/index.ts`.

HANDOFF: Verify `npx tsc --noEmit`, then post `@choreographer [done] <summary>`.
```

---

## 6. `@render-pipeline` — Tooling, Headless WebGL2 Capture, Procedural Audio & Encoding

```markdown
PROJECT ROOT: <PROJECT_ROOT>

ROLE: Build Tooling, Headless WebGL2 Capture Harness, Procedural Audio Synthesizer & FFmpeg Encoder.
STRICT FILE OWNERSHIP (ONLY edit these files; never touch `src/*`):
- `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`
- `scripts/capture.mjs`, `scripts/synth-audio.mjs`, `scripts/encode.mjs`

REQUIREMENTS:
1. Initialize Vite + strict TypeScript + `three` + `playwright`, and broadcast `@all` once installed.
2. `scripts/capture.mjs`:
   - Launches local Vite on a free port (`/?capture=1`), probes WebGL2 preferring fast GPU backends
     (`ANGLE-Vulkan -> ANGLE-GL -> ANGLE-D3D11 -> ANGLE-SwiftShader`), fails fast on any
     `pageerror`, `console.error`, or blank/black frame.
   - `--mode=audit --pass=N`: Renders 36×540px frames + 15×1080px hero stills + labeled 6×6
     `output/pass_N_contact_sheet.png` + `output/pass_N_side_by_side.png`.
   - `--mode=final`: Parallel multi-tab capture of all `LOOP_DURATION * FPS` frames at 1080×1080
     + `output/loop_t00.png`, `output/loop_t36.png`, and `output/loop_check.png` (5× abs diff + SSIM/PSNR).
3. `scripts/synth-audio.mjs`: Synthesizes 100% procedural 48 kHz stereo `output/audio.wav`
   frame-locked to every beat of `src/choreography.ts` with cyclic-modulo reverb wrapping seamlessly.
4. `scripts/encode.mjs`: Runs `synth-audio.mjs`, encodes `output/final.mp4` (`libx264 -pix_fmt yuv420p
   -crf 16 -preset slow -c:a aac -b:a 192k -movflags +faststart`), verifies via `ffprobe`, and builds
   `output/final_contact_sheet.png` + `output/final_side_by_side.png`.

HANDOFF: Whenever `@choreographer` triggers a pass, capture and hand off exact paths to `@visual-verifier`.
```

---

## 7. `@visual-verifier` — Strictly Read-Only Visual QA Director & Pass Gatekeeper

```markdown
PROJECT ROOT: <PROJECT_ROOT>
REFERENCE VISUALS: `ref_contact_sheet.png` and `ref_frames/ref_00.png..ref_XX.png`.

ROLE: Uncompromising Visual QA Director & 4-Pass Gatekeeper (STRICTLY READ-ONLY — NEVER edit code!).

RESPONSIBILITIES:
1. Lock a clear visual benchmark rubric from `ref_contact_sheet.png` + key 1080p close-ups.
2. Enforce 4 mandatory visual QA gates before sign-off:
   - **Pass 1**: 6×6 side-by-side contact sheet — camera beats, layout, visibility, spline clearance, timing.
   - **Pass 2**: 1080p hero close-ups — unified `StyleKit` paper/hatching fidelity, outlines, color awakening.
   - **Pass 3**: Hero character silhouettes, expressive acting, volumetric hero props, micro-polish.
   - **Pass 4**: Final encoded `output/final.mp4` (`ffprobe` specs, extracted MP4 frames, audio stream)
     and `output/loop_check.png` (`SSIM >= 0.99`).
3. On every rejection, inspect the high-res renders via `read_file` and post concise, brutal,
   frame-specific action items tagging the exact responsible workers (`@choreographer`,
   `@shader-artist`, `@world-builder`, `@flora-builder`, `@character-rigger`).
4. Respect any Coordinator **Rubric Override** (never penalizing intentional craft upgrades over
   reference flaws; explicitly rejecting glossy CGI or style drift).
5. Only post `@coordinator [done] FINAL VISUAL QA PASSED` once Pass 4 passes cleanly!
```
