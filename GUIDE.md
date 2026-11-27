# Multi-Agent AI Swarm Playbook: Recreating Any Stylized 3D Animation in Pure Code

This playbook documents the exact architecture, workflow, visual QA gates, and technical fixes we used to recreate a 36-second hand-drawn storybook animation (**Rainbow Garden Marble Run**) in pure **Three.js + WebGL2 + GLSL + procedural audio** — achieving visual craft **superior** to the source reference while preserving its exact hand-drawn colored-pencil charm and `00:00 == 00:36` seamless loop (`SSIM = 0.9978`).

You can follow this guide verbatim to reproduce this project, or swap in any reference video of your own (see Section 8).

---

## 1. Prerequisites & Reference Extraction

Before spawning a single coding agent, convert the target reference video into **visual ground truth** that every multimodal agent can inspect directly with image reads.

### Required Tools
- **Node.js 18+** & **npm**
- **FFmpeg** + **ffprobe** (on `PATH`)
- **Playwright Chromium** (`npx playwright install chromium`)

### Step 1: Probe Duration, Resolution & FPS
```bash
ffprobe -v error -select_streams v:0 \
  -show_entries stream=width,height,r_frame_rate,nb_frames,duration \
  -of default=noprint_wrappers=1 video_1.mp4
```

### Step 2: Extract 1fps Reference Frames (`ref_frames/ref_00.png..ref_35.png`)
```bash
mkdir -p ref_frames
ffmpeg -y -i video_1.mp4 -vf "fps=1,scale=1080:1080:flags=lanczos" -start_number 0 ref_frames/ref_%02d.png
```

### Step 3: Build a Labeled 6×6 Reference Contact Sheet (`ref_contact_sheet.png`)
Giving every agent ONE single high-level contact sheet plus full-resolution close-ups prevents "tunnel vision" and keeps every camera beat synchronized:

```bash
ffmpeg -y -framerate 1 -start_number 0 -i ref_frames/ref_%02d.png \
  -vf "scale=360:360:flags=lanczos,drawbox=x=0:y=0:w=96:h=30:color=0x282624@0.82:t=fill,drawtext=fontfile='C\:/Windows/Fonts/arialbd.ttf':text='00\:%{eif\:n\:d\:2}':x=10:y=6:fontsize=19:fontcolor=white,tile=6x6" \
  -frames:v 1 ref_contact_sheet.png
```
*(On macOS/Linux, point `fontfile` to e.g. `/System/Library/Fonts/Supplemental/Arial Bold.ttf` or `/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf`.)*

---

## 2. Swarm Roster Design & Strict Disjoint File Ownership

The #1 killer of multi-agent coding projects is **two agents editing the same file** or disagreeing on 3D coordinates. We eliminated merge conflicts completely by splitting the codebase into **7 specialized workers** with **100% disjoint file ownership**, plus one **strictly read-only Visual QA Director**:

| Agent | Role | Strict File Ownership (Exclusive) |
| :--- | :--- | :--- |
| **`@choreographer`** | Master Architect, Contract Owner, Timeline, Hero Orb, Camera & Integrator | `src/types.ts`, `src/constants.ts`, `src/choreography.ts`, `src/orb.ts`, `src/camera.ts`, `src/main.ts` |
| **`@shader-artist`** | Look-Dev, Single Shared `StyleKit`, Colored-Pencil GLSL & Outline Composer | `src/shaders/*` |
| **`@world-builder`** | 3D Architecture, Spline Tracks, Mechanical Props & Sky Geometry | `src/world/*` |
| **`@flora-builder`** | All 7 Tiers of Sculpted Procedural Botanicals, Pond & Splash FX | `src/flora/*` |
| **`@character-rigger`** | All 5 Sculpted, Articulated, Expressive Storybook Creatures | `src/characters/*` |
| **`@render-pipeline`** | Tooling, Headless WebGL2 Capture, Procedural Audio & FFmpeg Encoding | `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `scripts/*` |
| **`@visual-verifier`** | **READ-ONLY** Brutal Visual QA Gatekeeper (0 code edits, 4 mandatory passes) | *(Read-only — inspects PNGs/MP4s and issues frame-specific fix lists)* |

### Why Read-Only `@visual-verifier` Is Non-Negotiable
When the author of a shader or character evaluates their own render, they subconsciously rationalize flaws ("that's close enough"). A **dedicated read-only critic** that can ONLY compare our side-by-side contact sheets and 1080×1080 hero stills against `ref_frames/` — and holds hard veto power over advancing to the next pass — catches subtle winding bugs, clipping rails, floating eyes, and style drift immediately.

---

## 3. Phase 0: Shared Contract First (`src/types.ts` + `src/constants.ts`)

Before ANY parallel geometry or shader coding starts, `@choreographer` inspects `ref_contact_sheet.png` + key `ref_frames/` and publishes TWO single-source-of-truth files, then broadcasts `@all`:

1. **`src/types.ts`** — Locks every interface across the swarm:
   - `TierIndex` (`0..6`), `SurfacePattern` (`'none'|'brick'|'wood'|'earth'|'water'|'fur'|'foliage'`), `PencilMaterialOptions` (including `localColorProgress?`, `alwaysColored?`, `outlineWeight?`, `partId?`).
   - `AnimationState` — every single deterministic channel driving world, flora, characters, sky, orb, and shaders (`t`, `globalSaturation`, `tierProgress[7]`, `bellflowerProgress[5]`, `fernCurlProgress`, `orbPos`, `orbVel`, `orbScale`, `orbSquash`, `orbColorCount`, `foxWake`, `foxTailFlick`, `sunflowerBounces[3]`, `frogMouthOpen/Puff/Squint/Spit`, `fishBreach`, `molePop/Clods`, `snailEyeTrack`, `gateBump`, `seesawAngle`, `pumpkinY`, `launchStreakProgress`, `boilFrame`, etc.).
   - `ShaderSystem`, `BuildContext`, and `SceneModuleHandle` (`{ group: THREE.Group; update(state: AnimationState): void }`).

2. **`src/constants.ts`** — Eliminates coordinate drift between builders:
   - Exact coordinate convention: semicircular 7-tier amphitheater facing `+Z`, flat cutaway at `z = 0`, extending into `-Z`, with shared `tierPos(r, theta, y)` polar helper (`theta = 0` right `+X`, `PI/2` back `-Z`, `PI` left `-X`).
   - Exact `TIERS[0..6]` radii, heights, and sampled ROYGBIV colors (`PALETTE`).
   - Exact `ANCHORS` for every hero mushroom, fox tail catch point, 3 sunflower disk centers, frog pad & mouth, pond splash & fish forehead boop, 5 bellflower angles, mole nose, snail head, spout tip, seesaw dish, and sky elements.
   - **Exact `TRACK_WAYPOINTS`** (`tier1ToTier2`, `tier3ToTier4`, `tier5ToTier6`, `snailSpiralChute`, `tier7ToSpout`) consumed identically by:
     * `src/world/tracks.ts` (mesh extrusion)
     * `src/characters/snail.ts` (carved spiral shell groove)
     * `src/choreography.ts` (orb spline rolling)
   - Shared `PART_ID_ATTRIBUTE = 'aPartId'` so every merged brick, plank, petal, and character part automatically receives hand-inked contours from the outline pass.

**Result:** On our very first integrated build across 36 TypeScript modules written in parallel by 5 agents, `tsc --noEmit && vite build` passed with **ZERO errors** on attempt #1!

---

## 4. Phase 1: Locking One Shared `StyleKit` (`src/shaders/styleKit.ts`)

The biggest risk when upgrading geometry detail (smooth geodesic clouds, 39-petal sunflowers, morph-target frogs, volumetric glass orbs) is **accidentally drifting into sterile/glossy CGI**.

The fix is architectural: **centralize the entire visual language inside ONE mandatory `StyleKit` (`src/shaders/styleKit.ts`)** backed by `createShaderSystem()` and forbid all ad-hoc PBR materials (`MeshStandardMaterial`, `MeshPhysicalMaterial`, `MeshPhongMaterial`, `MeshLambertMaterial`) across the entire codebase:

- **Waxy Colored-Pencil Hatching (`paperPencilMaterial.ts`)**: Triplanar + 46% screen-space anisotropic lead-fiber hatching blended over warm cold-press watercolor paper (`#efe9db`) with paper-tooth bleed-through (`0.15`), zero specular highlights, and 7 specialized surface patterns (`brick`, `wood`, `earth`, `water`, `fur`, `foliage`, `none`).
- **Progressive Monochrome-to-Color Awakening**: Every surface shares global uniforms (`uGlobalSaturation`, `uTierProgress[7]`, `uWaveOrigin`, `uWaveRadius`) plus optional per-material `uLocalColorProgress` (used so the 5 drooping bellflowers on Tier 6 awaken one-by-one as the marble rolls under them). Uncolored surfaces render as delicate warm-graphite pencil sketches (`#837a6f` outlines); awakened surfaces fill with rich waxy pigment and deep charcoal-sepia ink (`#2e261f`).
- **Periodic 8fps Line Boil (`BOIL_FPS = 8`)**: `36.0s × 8fps = 288` exact integer boil frames over the loop — giving authentic hand-animated "on threes" wobble while guaranteeing **pixel-identical `t = 0.0` and `t = 36.0`**.
- **3-Pass WebGL2 MRT `PaperOutlineComposer` (`outlinePass.ts`)**:
  1. **Pass A**: 4× MSAA beauty render.
  2. **Pass B**: GLSL3 MRT G-buffer (`Attachment 0`: octahedral view-normal + 16-bit linear depth; `Attachment 1`: 16-bit Part-ID + live color awakening progress + encoded outline weight), with full Three.js morph-target support (`<morphtarget_vertex>`) so deforming meshes keep razor-sharp outlines.
  3. **Pass C**: Full-screen composite sampling 8 boil-wobbled taps for weighted anti-aliased Part-ID, depth, and normal-crease ink contours + adaptive close-up cream-paper atmospheric haze + unified cold-press watercolor paper grain across sky, 3D geometry, and ink lines.

---

## 5. Phase 2: Parallel Construction

Once Phase 0 (`types.ts` + `constants.ts`) and tooling (`render-pipeline`) are live, all 5 production workers build simultaneously:

- **`@world-builder`**: 7-tier running-bond beveled brick amphitheater + pebbled cutaway earth slab + uniform arc-length plank-by-plank tracks & trestle chute + mortise-and-tenon pulley gantry with spoked sheave, dowel pegs, latch-pin release & giant 9-ribbed pumpkin + geodesic $C^2$ smooth-min 9-puff metaball cloud, 7-band crayon rainbow arch, 11-ray sun, and 10.5° diagonal rain streaks.
- **`@flora-builder`**: All 7 tiers of sculpted botanicals (conformal-spot fly-agaric toadstools, cupped red tulips, orange mushrooms & mini-pumpkins, 3 elastic 3-crown bouncing sunflowers with velvety Fibonacci seed cushions, 22 uncurling pinnate fern fronds, 32-pebble blue pond with cattails/water lily/rounded 3D splash drops, 5 smooth shepherd's-crook drooping bellflowers, and violet lupines).
- **`@character-rigger`**: All 5 expressive storybook creatures (curled-to-vertical-flick orange fox, seamless continuous-mesh morph-target deformable frog with dome-hugging squint creases, breaching cobalt scalloped-fin fish, whiskered furry dome mole bursting warm earth clods, and giant purple snail with carved spiral groove & tracking eye-stalks).
- **`@choreographer`**: Pure deterministic `evaluateChoreography(t)` (supports arbitrary random-access scrubbing via `window.__setTime(t)`), refractive Fresnel glass orb containing 7 volumetric 3D swirling liquid ROYGBIV streams with velocity slosh and volume-preserving squash-and-stretch, exact 12-beat camera choreography (`src/camera.ts`), and `src/main.ts`.
- **`@render-pipeline`**: Headless Playwright WebGL2 capture harness (`scripts/capture.mjs`) with automatic blank/black-frame detection and `pageerror` fast-fail, 100% procedural 48 kHz stereo synthesizer (`scripts/synth-audio.mjs`) with cyclic loop reverb, and FFmpeg H.264/AAC encoder (`scripts/encode.mjs`).

---

## 6. Phase 3: The 4-Pass Visual QA Loop & Scope Upgrade Pattern

Never stop after Pass 1 ("it compiles and renders!"). Every visual recreation needs a structured multi-pass critique loop where `@visual-verifier` inspects BOTH the 6×6 side-by-side contact sheet AND 15 full-resolution 1080×1080 hero close-ups.

### The "Superior Craft" Scope Upgrade Pattern
After establishing a clean baseline build, we injected a targeted **Scope Upgrade** (`prompts/02-scope-upgrade-prompt.md`) explicitly telling builders where to **exceed** the reference's weaknesses (faceted cloud, rigid black frog mouth bar + detached vocal sac, flat 2D orb wedges, primitive lump mole, stiff sunflower discs, primitive gantry latch) AND issuing a **QA Rubric Override** to `@visual-verifier` so improvements were enforced rather than penalized as deviations!

### Real Before/After Bug Case Studies From Our 4 Passes

| Pass | Gate Focus | Real Bugs Caught by `@visual-verifier` | Exact Fixes Applied |
| :--- | :--- | :--- | :--- |
| **Pass 1** | Blockout, Layout, Timing & Core Upgrades | 1. **Inside-out orb tube winding**: Elliptical liquid ribbon triangles used `(a,b,d)`/`(b,c,d)`, pointing normals inward so the `BackSide` ink hull painted every rainbow stream solid dark charcoal!<br>2. **U-turn soil clipping (`hero_08`, `frame_16`)**: Ramp waypoints dipped below upper terrace `y` before clearing `rInner`, letting red/yellow soil slice straight through the wood track.<br>3. **Frog belly Z-fighting & protruding squint bars (`hero_18/19`)**: Overlapping pale cheek mesh poked green triangles through during inflation.<br>4. **Sunflower #0 vertical collision (`hero_13`)**: Cumulative 4-segment rotation tilted the top sunflower 90° into sunflower #1.<br>5. **Tall cylinder mole & pointy snail horn (`hero_27/28`)**. | 1. Flipped tube winding to `(a,d,b)`/`(b,d,c)` & deepened ROYGBIV pigments.<br>2. Kept `TRACK_WAYPOINTS` flat at/above `upperTier.y + floor` until clearing `rInner` + switched `tracks.ts` to uniform arc-length continuous ribbons.<br>3. Matched `44×28` belly resolution with live deformed-normal outward lift + `polygonOffset`.<br>4. Counter-stabilized sunflower head pivot & unified seed `aPartId`.<br>5. Resculpted mole into cozy half-emerged furry dome & tucked snail shell skirt cleanly. |
| **Pass 2** | Shader, Paper, Silhouettes & Framing | 1. **Critical regression (`frame_24`)**: Beat 9b camera landed `0.2` units behind the left wooden gantry knee brace, occluding 90% of the trestle chute!<br>2. **Snail eyeball photobomb (`hero_26`)**: Tier 6 camera sat low enough for snail eyes to peek at the bottom edge.<br>3. **Missing frog squint creases (`hero_19`)**: Removing Pass 1's protruding bars left featureless green eye domes.<br>4. **Brick-joint `V`-notches (`hero_10/18`)** along top brick bevel seams. | 1. Moved Beat 9b camera cleanly to left-front `(-4.85, 5.75, -0.85)`, `>2.5u` clear of the gantry post.<br>2. Moved Beat 10 camera inside gantry `z` and up to `y = 5.18` (snail eyeballs `0.43u` below frame).<br>3. Sculpted dome-hugging curved crease arcs (`±49°` span) + recessed eyeballs.<br>4. Extended terrace soil overhang `+0.015` radially over top brick seams. |
| **Pass 3** | Hero Craft, Acting & Micro-Polish | Verified ALL 36 frames + ALL 15 1080×1080 heroes cleanly: unobstructed `frame_24`, vibrant 3D swirling orb, dome-hugging frog squint creases, velvety Fibonacci sunflowers, cozy whiskered mole, 10.5° slanted graphite rain, flush toadstool spots. | **PASS 3 PASSED!** Cleared for final 1,080-frame 1080×1080 @ 30fps render & encode. |
| **Pass 4** | Final Encoded MP4, Audio & Seamless Loop | Independent `ffprobe` + visual audit of `output/final.mp4`, `final_contact_sheet.png`, 7 extracted 1080p MP4 frames, and `loop_check.png`. | **FINAL QA PASSED!** `1080×1080`, `30fps`, `36.000s`, `aac 48kHz stereo`, loop `SSIM = 0.997810` (`PSNR = 41.85 dB`). |

---

## 7. Hard-Won Technical Gotchas

Save yourself hours of debugging by applying these lessons upfront:

1. **Windows ANGLE-Vulkan vs. D3D11 FXC Shader Compilation**:
   On Windows headless Playwright Chromium, ANGLE's default D3D11 backend invokes legacy FXC to compile complex procedural GLSL shaders, causing massive compile stalls and slow frame times. Probing `--use-angle=vulkan` first (falling back `Vulkan -> GL -> D3D11 -> SwiftShader`) cut our 51-frame audit pass from `~35s+` down to **`17–21s`** on integrated Intel Iris Xe GPU, and let 4 parallel worker tabs render all 1,080 full-res 1080×1080 frames cleanly in ~8.5 minutes!
2. **Transparent Glass Orbs vs. Post-Process Outline G-Buffers**:
   If a translucent glass orb uses `transparent: true, depthWrite: false` and is skipped in the outline G-buffer pass, background brick/track/character outlines bleed straight through the middle of the glass! **Fix:** add an invisible-in-beauty **G-buffer Occluder Sphere** (`colorWrite: false, depthWrite: false, transparent: false`, `outlineMode = 'silhouette'`, unique `partId`). Pass A ignores it; Pass B renders smooth sphere depth + silhouette ID, cleanly occluding all background edges behind the marble while drawing one crisp 8fps-boiled ink ring!
3. **Exact Loop-Periodic Line Boil (`LOOP_DURATION × BOIL_FPS ∈ ℤ`)**:
   If your boil cadence doesn't divide the loop length evenly (or if shader boil seeds don't wrap modulo `totalBoilFrames`), `t = 0.0` and `t = 36.0` will show subtle line-wobble jumps. Using `BOIL_FPS = 8` on a `36.0s` loop gives `288` exact boil steps (`boilFrame % 288`), yielding `SSIM = 0.9978` across the loop seam.
4. **Morph-Target Parity in Custom G-Buffer Passes**:
   When a character uses Three.js `morphTargets` (like our continuous-mesh frog), BOTH the beauty shader AND the outline G-buffer override shader MUST include `#include <morphtarget_pars_vertex>`, `#include <morphnormal_vertex>`, and `#include <morphtarget_vertex>` — otherwise the ink outline stays frozen on the un-inflated rest pose while the colored mesh inflates out of it!
5. **Uniform Arc-Length Spline Extrusion**:
   Never extrude curved marble tracks with raw `getPoint(t)` (which bunches vertices near tight control points and creates corner folds on 180° U-turns). Sample strictly with uniform arc-length `getPointAt(u)` + Gaussian-smoothed Frenet/up frames, and keep ramp `y` at or above `upperTier.y + floorThickness` until the centerline radially clears `upperTier.rInner`.
6. **Procedural Stereo Audio Seamless Loop Wrapping**:
   Reverb tails ringing past `36.0s` cause an audible click at `0.0s` if simply truncated. In `scripts/synth-audio.mjs`, wrap every reverb/echo delay tap modulo `totalSamples` (`(idx + delay) % totalSamples`) so warm chord shimmer at `35.5s` wraps smoothly into `0.0s` with zero seam click!
7. **Always Enable `preserveDrawingBuffer: true` for Headless Capture**:
   Without `preserveDrawingBuffer: true` on `THREE.WebGLRenderer`, Playwright `page.screenshot()` can race Chromium's compositor swap and capture blank frames. Also disable `requestAnimationFrame` when `?capture=1` is present so `window.__setTime(t)` renders synchronously and deterministically.

---

## 8. Adapting This Playbook to Any New Reference Video

To recreate a completely different 15–60 second stylized animation using this exact pipeline:

1. **Extract Ground Truth:** Drop your video into a fresh workspace as `video_1.mp4` and run the two FFmpeg commands in Section 1 to create `ref_frames/ref_XX.png` and `ref_contact_sheet.png`.
2. **Customize the Master Prompt:** Open [`prompts/01-master-swarm-prompt.md`](prompts/01-master-swarm-prompt.md), copy the reusable template at the bottom, and fill in the `<PLACEHOLDERS>` (duration, resolution, FPS, visual art style, world coordinate system, beat-by-beat timeline, and hero characters/props).
3. **Adapt Worker Briefs:** Copy [`prompts/03-worker-briefs.md`](prompts/03-worker-briefs.md) and assign each worker disjoint folders so zero file overlaps exist. Keep **`@visual-verifier` strictly read-only**.
4. **Enforce Phase 0 First:** Wait for `@choreographer` to land `src/types.ts` + `src/constants.ts` and broadcast `@all` before builders finalize imports.
5. **Run at Least 3–4 Visual QA Passes:** Inspect every pass's `output/pass_N_side_by_side.png` and 1080×1080 hero stills. If your reference has artistic rough spots you want to elevate, fire the **Scope Upgrade + QA Rubric Override** from [`prompts/02-scope-upgrade-prompt.md`](prompts/02-scope-upgrade-prompt.md) between Pass 1 and Pass 2.
6. **Verify `loop_check.png` & `ffprobe` Before Shipping:** Confirm `SSIM >= 0.99` on looping videos, zero console errors, synced procedural stereo audio, and target bitrate/size for sharing!
