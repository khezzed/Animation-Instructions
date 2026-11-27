# Rainbow Garden Marble Run — Pure-Code Three.js + Multi-Agent AI Swarm Recreation

A complete, deterministic **36.0-second seamless 1080×1080 @ 30fps storybook animation** built 100% from procedural TypeScript, **Three.js WebGL2**, a custom **hand-drawn colored-pencil GLSL `StyleKit`**, and a **100% procedural 48 kHz stereo soundtrack** — with **zero pre-rendered images, zero external 3D models, zero AI-generated textures, and zero external audio samples**.

Every brick, plank, petal, fur tuft, cloud puff, water ripple, swirling liquid marble ribbon, ink outline, and musical foley cue is generated from code by a coordinated 7-agent AI swarm gated by a strict 4-pass visual QA loop.

---

## Watch Both Videos

| Video | Description | Direct File |
| :--- | :--- | :--- |
| **Original Reference** | Source 36-second storybook marble-run reference | [`videos/original.mp4`](videos/original.mp4) |
| **Code-Rendered Recreation** | 100% procedural Three.js WebGL2 + GLSL `StyleKit` + procedural stereo audio (1080×1080 @ 30fps, H.264 + AAC 192 kbps) | [`videos/recreated.mp4`](videos/recreated.mp4) |

> **Archival Master:** `videos/recreated.mp4` is web-optimized for direct GitHub hosting (`< 50 MB`). Run `npm run capture:final && npm run encode` locally to reproduce the full CRF-16 archival master (`output/final.mp4`, ~113.6 MB) directly from source code.

---

## Side-by-Side 36-Second Comparison (Reference vs. Pure Code)

![Reference vs Recreated 36-second contact sheet comparison](assets/final_side_by_side.png)

### Final 6×6 Contact Sheet (`00:00` – `00:35`)

![Final 6x6 contact sheet](assets/final_contact_sheet.png)

### Hero 1080×1080 Stills (Zero Textures — Pure Procedural Geometry & GLSL)

| Establishing Wide (`00:00`) | Seamless Frog Puff & Squint (`00:19`) | Charming Whiskered Mole (`00:27`) |
| :---: | :---: | :---: |
| ![Establishing Wide](assets/hero_00_wide.png) | ![Frog Squint](assets/hero_19_frog.png) | ![Whiskered Mole](assets/hero_27_mole.png) |

| Pumpkin Catapult & Rainbow Streak (`00:32`) | Smooth Metaball Cloud & 7 Crayon Dots (`00:33`) |
| :---: | :---: |
| ![Central Well Climax](assets/hero_32_climax.png) | ![Cloud Finale](assets/hero_33_cloud.png) |

### Seamless Loop Proof (`t = 0.00s` vs. `t = 36.00s`)

Verified at **`SSIM = 0.9978`** (**`PSNR = 41.85 dB`**) across the exact loop seam — periodic 8fps line boil (`288` boil frames over `36.0s`), exact return camera framing, and cyclic-reverb stereo audio wrap seamlessly from `36.0s` back to `0.0s`:

![Seamless loop check t=0.00s vs t=36.00s with 5x absolute diff](assets/loop_check.png)

---

## Key Technical Highlights

- **Single Shared Hand-Drawn `StyleKit` (`src/shaders/styleKit.ts`)**: Triplanar + screen-blended anisotropic waxy colored-pencil hatching, warm cold-press watercolor paper bleed-through (`#efe9db`), exact periodic **8fps line boil**, progressive monochrome-graphite-to-color awakening (per-tier, spatial wavefront, and per-flower), and a 3-pass WebGL2 MRT `PaperOutlineComposer` (`normal + 16-bit depth + 16-bit Part-ID`) producing anti-aliased, variable-pressure hand-inked contours.
- **Superior Hand-Drawn Craft Over Reference**:
  - **Smooth Non-Faceted Cloud**: Level-4 geodesic sphere (`2,562` verts / `5,120` tris) ray-projected onto a $C^2$ smooth-min 9-puff metaball SDF with analytical gradient normals and painterly belly shading.
  - **Refractive Volumetric Swirling Rainbow Orb**: Translucent Fresnel glass shell with a clean G-buffer occluder (zero background lines bleeding through glass), 7 volumetric 3D twisting helical ROYGBIV liquid streams, velocity-driven internal slosh, and volume-preserving squash-and-stretch on every impact.
  - **Seamless Continuous-Mesh Deformable Frog**: Unified morph-target head/snout/cheek/throat inflation (eliminating detached vocal-sac spheres and rigid mouth seams) with dome-hugging `\` `/` straining squint creases.
  - **Whiskered Mole, Elastic 3-Crown Sunflowers & Mortise-and-Tenon Timber Joinery**: 39-petal 3-crown elastic sunflowers with velvety Fibonacci dimple cushions, whiskered furry dome mole bursting warm earth clods, and hand-hewn pulley carpentry with rotating spoked sheave, dowel pegs, and latch-pin rope release.
- **100% Deterministic Capture & Procedural Audio**: Exposes `window.__setTime(seconds)` + `window.__ready` so Playwright + Chromium renders frame-exact 1080×1080 PNGs in parallel tabs, paired with a zero-dependency Node.js procedural synthesizer (`scripts/synth-audio.mjs`) frame-locked to every beat of `src/choreography.ts`.

---

## Quickstart (Run & Re-Render Locally)

### Prerequisites
- **Node.js** 18+ (tested with Node 20/22)
- **FFmpeg** on `PATH` (for contact sheets and MP4 encoding)
- **Playwright Chromium** (installed once for headless WebGL2 rendering)

### 1. Install Dependencies
```bash
npm install
npx playwright install chromium
```

### 2. Interactive Live Preview (Real-Time WebGL2)
```bash
npm run dev
```
Open the local Vite URL in any WebGL2 browser to watch the 36-second loop live. You can also scrub deterministically in DevTools with `window.__setTime(19.0)`.

### 3. Typecheck & Production Build
```bash
npm run typecheck
npm run build
```

### 4. Headless Visual Audit Capture (36 Frames + 15×1080p Hero Stills + Contact Sheet)
```bash
npm run capture:audit -- --pass=1
```

### 5. Full 1080×1080 @ 30fps Render, Procedural Audio & MP4 Encode
```bash
npm run capture:final
npm run encode
```
Or synthesize just the procedural 36.0s 48 kHz stereo soundtrack (`output/audio.wav`):
```bash
npm run synth:audio
```

---

## Repository Map

```text
.
├── README.md                          # Project overview, showcase & quickstart
├── GUIDE.md                           # Full step-by-step Multi-Agent AI Swarm Playbook
├── prompts/
│   ├── 01-master-swarm-prompt.md      # Ready-to-run Master Swarm Prompt + blank template
│   ├── 02-scope-upgrade-prompt.md     # "Superior Craft" upgrade prompt + QA rubric override
│   └── 03-worker-briefs.md            # Reusable role briefs for all 7 specialized agents
├── assets/                            # Showcase contact sheets, loop proof & 1080p hero stills
├── videos/
│   ├── original.mp4                   # Original 36s reference video
│   └── recreated.mp4                  # Pure-code Three.js + procedural audio recreation
├── index.html                         # Square WebGL2 canvas viewport (#canvas)
├── package.json                       # Scripts & minimal dependencies (three, vite, playwright)
├── tsconfig.json                      # Strict TypeScript config (ES2022 + bundler)
├── vite.config.ts                     # Vite build config
├── scripts/
│   ├── capture.mjs                    # Deterministic headless WebGL2 capture (audit & 1080p final)
│   ├── synth-audio.mjs                # 100% procedural 48kHz stereo foley & music synthesizer
│   └── encode.mjs                     # FFmpeg H.264/AAC MP4 encoder + contact sheet generator
└── src/
    ├── types.ts                       # Shared contracts (AnimationState, ShaderSystem, BuildContext)
    ├── constants.ts                   # Single source of truth: 7 tiers, splines, anchors, palette
    ├── choreography.ts                # Pure deterministic 36.0s timeline (t=0.0 === t=36.0)
    ├── orb.ts                         # Refractive Fresnel glass orb w/ 7 volumetric 3D liquid streams
    ├── camera.ts                      # 12-beat cinematic camera choreography
    ├── main.ts                        # WebGL2 bootstrap, composer wiring & window.__setTime API
    ├── shaders/
    │   ├── styleKit.ts                # Single shared StyleKit (8fps boil, paper tooth, ink weights)
    │   ├── paperPencilMaterial.ts     # Triplanar colored-pencil hatching + progressive color wave
    │   ├── outlinePass.ts             # 3-pass WebGL2 MRT G-buffer anti-aliased ink outline composer
    │   ├── skyShaders.ts              # Paper sky, crayon rainbow, sun, cloud dots, rain, launch streak
    │   ├── waterShader.ts             # Crayon pond water + concentric splash ripples
    │   └── index.ts                   # ShaderSystem factory & StyleKit exports
    ├── world/
    │   ├── amphitheater.ts            # 7-tier beveled brick amphitheater, ROYGBIV soil, earth cutaway
    │   ├── tracks.ts                  # Uniform arc-length plank tracks, U-turns, trestle chute, spout
    │   ├── wellMechanism.ts           # Mortise-and-tenon gantry, spoked pulley, seesaw, pumpkin, streak
    │   ├── skyElements.ts             # Geodesic metaball cloud, rainbow arch, sun, diagonal rain
    │   └── index.ts                   # buildWorld(ctx)
    ├── flora/
    │   ├── helpers.ts                 # Reusable organic botanical geometry builders + Part-ID merger
    │   ├── tier1Red.ts                # Spotted fly-agaric toadstools, red tulips, flanking poppies
    │   ├── tier2Orange.ts             # Orange round mushrooms, ribbed mini-pumpkins, marigolds
    │   ├── tier3Yellow.ts             # 3 elastic 3-crown bouncing sunflowers, 7 daisies, daffodils
    │   ├── tier4Green.ts              # 22 uncurling pinnate fern fronds, rosettes, cabbages
    │   ├── tier5BluePond.ts           # 32-pebble blue pond, cattails, water lily, 3D splash drops
    │   ├── tier6Indigo.ts             # 5 sequentially awakening drooping bellflowers + bluebells
    │   ├── tier7Violet.ts             # Flanking violet lupines & lavender clusters
    │   └── index.ts                   # buildFlora(ctx)
    └── characters/
        ├── fox.ts                     # Curled sleeping orange fox -> vertical tail whip & wake rig
        ├── frog.ts                    # Seamless morph-target deformable frog (gulp/puff/squint/spit)
        ├── fish.ts                    # Breaching cobalt-blue scalloped-fin fish + snout boop
        ├── mole.ts                    # Whiskered furry mole bursting earthy mound + dirt clods
        ├── snail.ts                   # Giant purple snail w/ carved spiral chute & tracking eye-stalks
        └── index.ts                   # buildCharacters(ctx)
```

---

## Recreate This (or Any Video!) With an AI Swarm

Want to reproduce this exact build — or point a multi-agent AI swarm at **your own reference animation**?

1. **Read the Playbook:** [`GUIDE.md`](GUIDE.md) documents our entire multi-agent architecture, Phase 0 contract strategy, `StyleKit` locking, real Pass 1–4 visual bug post-mortems, and hard-won WebGL2/Windows gotchas.
2. **Copy-Paste Ready Prompts:**
   - [`prompts/01-master-swarm-prompt.md`](prompts/01-master-swarm-prompt.md) — Kickoff coordinator prompt (worked example + reusable `<PLACEHOLDER>` template).
   - [`prompts/02-scope-upgrade-prompt.md`](prompts/02-scope-upgrade-prompt.md) — Mid-flight "Superior Craft" upgrade prompt + QA rubric override.
   - [`prompts/03-worker-briefs.md`](prompts/03-worker-briefs.md) — Copy-paste briefs for all 7 specialized swarm workers.
