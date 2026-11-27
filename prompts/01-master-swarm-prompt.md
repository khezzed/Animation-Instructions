# Prompt 01 — Master Multi-Agent Swarm Kickoff Prompt

Use this prompt with your Swarm Coordinator (e.g., `/swarm` in Antigravity or any multi-agent coding orchestrator) right after placing `video_1.mp4` in your project directory and extracting `ref_contact_sheet.png` + `ref_frames/ref_00.png..ref_XX.png`.

This file contains:
1. **[Part A](#part-a-worked-example-rainbow-garden-marble-run)** — The exact worked kickoff prompt for recreating **Rainbow Garden Marble Run**.
2. **[Part B](#part-b-reusable-template-for-any-reference-video)** — A blank `<PLACEHOLDER>` template you can adapt to recreate any other stylized animation.

---

## Part A: Worked Example (Rainbow Garden Marble Run)

```markdown
Recreate the 36-second 1080×1080 @ 30fps seamless looping animation in `video_1.mp4`
(frames already extracted in `ref_frames/ref_00.png..ref_35.png` and `ref_contact_sheet.png`)
using 100% pure code: Three.js WebGL2, custom GLSL shaders, procedural 3D geometry, and a
100% procedural 48 kHz stereo soundtrack (ZERO external images, models, textures, or audio files).

Spawn a 7-worker swarm with STRICT DISJOINT FILE OWNERSHIP (no two agents ever edit the same file):
1. `@choreographer` (`src/types.ts`, `src/constants.ts`, `src/choreography.ts`, `src/orb.ts`, `src/camera.ts`, `src/main.ts`)
2. `@shader-artist` (`src/shaders/*`)
3. `@world-builder` (`src/world/*`)
4. `@flora-builder` (`src/flora/*`)
5. `@character-rigger` (`src/characters/*`)
6. `@render-pipeline` (`package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `scripts/*`)
7. `@visual-verifier` (STRICTLY READ-ONLY — zero code edits; hard veto power across 4 QA passes)

MANDATORY ARCHITECTURE RULES:
- **Phase 0 First**: `@choreographer` inspects `ref_contact_sheet.png` + key close-ups and
  immediately writes `src/types.ts` and `src/constants.ts` as the single source of truth for
  coordinate conventions (`tierPos(r, theta, y)`), exact 7-tier amphitheater radii/heights,
  shared track spline waypoints (`TRACK_WAYPOINTS`), hero anchors (`ANCHORS`), sampled
  colored-pencil palette (`PALETTE`), `PART_ID_ATTRIBUTE = 'aPartId'`, and `AnimationState`,
  then broadcasts `@all`.
- **Single Hand-Drawn Aesthetic**: ZERO glossy/plastic/PBR Three.js materials! Every surface
  uses custom GLSL waxy colored-pencil hatching over warm cream cold-press watercolor paper
  (`#efe9db`), subtle periodic 8fps line boil, progressive monochrome-graphite-to-color
  awakening, and a 3-pass WebGL2 MRT `PaperOutlineComposer` drawing crisp hand-wobbled dark
  charcoal-sepia outlines (`#2e261f`) around every individual brick, plank, petal, and character part.
- **Deterministic Random-Access Rendering**: `src/main.ts` exposes `window.__setTime(seconds)`
  and `window.__ready = true` so `scripts/capture.mjs` renders any timestamp cleanly via
  Playwright Chromium WebGL2 with `preserveDrawingBuffer: true`, failing fast on any
  `pageerror`, `console.error`, or blank/black frame.
- **Exact Seamless Loop**: Frame `t = 0.0` MUST match `t = 36.0` (verified via `loop_check.png`
  with SSIM >= 0.99 and cyclic-reverb stereo audio wrap).

MANDATORY 4-PASS VISUAL QA GATES:
- Pass 1 (540px 36-frame contact sheet + 15×1080p heroes): Blockout, layout, 12-beat camera & timing.
- Pass 2 (1080p hero inspection): Paper tooth, waxy pencil grain, outlines & progressive color waves.
- Pass 3 (1080p character & hero acting): Character silhouettes, volumetric 0->7 rainbow orb, micro-polish.
- Pass 4 (Final 1,080-frame 1080×1080 @ 30fps MP4 + procedural stereo audio): `ffprobe` verification,
  `loop_check.png` SSIM check, and final MP4 visual inspection before declaring `[done]`.
```

---

## Part B: Reusable Template for Any Reference Video

Replace every `<PLACEHOLDER>` below with details from your own reference video:

```markdown
Recreate the <DURATION_SEC>-second <WIDTH>×<HEIGHT> @ <FPS>fps <LOOPING_OR_ONESHOT> animation in
`<VIDEO_FILENAME>` (reference frames already extracted in `ref_frames/ref_00.png..ref_<LAST>.png`
and `ref_contact_sheet.png`) using 100% pure code: Three.js WebGL2, custom GLSL shaders,
procedural 3D geometry, and a 100% procedural 48 kHz stereo soundtrack (zero external assets).

TARGET VISUAL STYLE:
- Medium & Aesthetic: <e.g., "waxy colored-pencil & ink on warm cream watercolor paper #efe9db" /
  "risograph cel-shaded gouache with halftone grain" / "stop-motion felt & clay miniature">
- Line Boil & Outlines: <e.g., "8fps periodic line boil, variable-weight charcoal-sepia outlines">
- Special Visual Mechanic: <e.g., "progressive monochrome-sketch-to-color awakening trailing the hero">

WORLD COORDINATE CONVENTION:
- <Define origin (0,0,0), facing axis (+Z), ground plane (y=0), key zones/tiers, and major anchors>

SHOT-BY-SHOT TIMELINE BEATS:
- `00:00 – <T1>`: <Beat 1 camera framing & action>
- `<T1> – <T2>`: <Beat 2 camera framing & action>
- ...
- `<TN> – <DURATION_SEC>`: <Final beat & exact loop return condition if looping>

SWARM ROSTER & STRICT DISJOINT FILE OWNERSHIP:
1. `@choreographer` (`src/types.ts`, `src/constants.ts`, `src/choreography.ts`, `src/<hero_prop>.ts`, `src/camera.ts`, `src/main.ts`)
2. `@shader-artist` (`src/shaders/*` — MUST expose one unified `StyleKit` + post-process composer)
3. `@world-builder` (`src/world/*` — environment, architecture, paths, sky/lighting props)
4. `@<props_or_flora_builder>` (`src/<props_dir>/*` — secondary organic props & FX)
5. `@character-rigger` (`src/characters/*` — all sculpted & articulated hero characters)
6. `@render-pipeline` (`package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `scripts/*`)
7. `@visual-verifier` (READ-ONLY — compares `output/pass_N_side_by_side.png` + 1080p heroes against `ref_frames/` across 4 mandatory QA gates)

EXECUTION PROTOCOL:
1. Phase 0: `@choreographer` lands `src/types.ts` + `src/constants.ts` (shared anchors, splines,
   palette, `AnimationState`) and broadcasts `@all` while `@render-pipeline` sets up Vite,
   Playwright WebGL2 capture, procedural audio synth, and FFmpeg encoding.
2. Phase 1: `@shader-artist` locks a single shared `StyleKit` (`src/shaders/styleKit.ts`);
   zero ad-hoc PBR/plastic materials permitted anywhere in `src/`.
3. Phase 2: All builders implement their modules against `src/constants.ts`, verify `tsc --noEmit`,
   and hand off to `@choreographer` for integrated `npm run build`.
4. Phase 3: Run 4 iterative visual QA passes (`--mode=audit --pass=1..3`, then `--mode=final` +
   `scripts/encode.mjs` for Pass 4). Do NOT declare completion until `@visual-verifier` approves
   Pass 4 on the final encoded MP4 and loop diff (`SSIM >= 0.99`).
```
