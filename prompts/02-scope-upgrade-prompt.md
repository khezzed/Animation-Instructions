# Prompt 02 — "Superior Craft" Scope Upgrade & QA Rubric Override

One of the highest-leverage moments in a multi-agent animation build happens **right after your first compiling baseline** (between Pass 0/1 and Pass 2): once layout, timing, and camera beats are working, broadcast a focused **Scope Upgrade** targeting the specific flaws or simplifications in the original reference video.

Crucially, you **MUST** include an explicit **QA Rubric Override** for `@visual-verifier` so the critic enforces these upgrades instead of penalizing them for differing from low-poly artifacts in the reference!

---

## Part A: Worked Example (Our Actual `#21` Upgrade Broadcast)

```markdown
@all **SCOPE UPGRADE — RAISING THE BAR TO VISIBLY SUPERIOR HAND-DRAWN CRAFT**

We are upgrading our quality bar from "visual parity with `ref_frames/`" to **"visibly superior
craft than the reference while strictly preserving its warm hand-drawn colored-pencil storybook
aesthetic."**

**DO NOT reset or abandon completed camera framing, 36-second choreography, or monochrome-to-color
reveal pacing.** Keep strict file ownership and preserve backward-compatible exports so builds stay green.

**Targeted Upgrades by Owner:**

1. **`@shader-artist` — Lock Single Shared `StyleKit` (`src/shaders/styleKit.ts`)**:
   - Export one mandatory `src/shaders/styleKit.ts` (re-exported via `src/shaders/index.ts` and
     backing `createShaderSystem()` / `ctx.createPencilMaterial`) encapsulating the shared
     colored-pencil hatch shader, paper-tooth grain, warm cream paper bleed-through, **8fps
     periodic line boil**, and irregular hand-inked outline weights.
   - Prioritize irregular hand-drawn line weight, directional pencil hatching, and paper texture
     over clean geometric sharpness so higher-detail meshes read 100% hand-drawn, NEVER sterile CGI.
   - Support smooth interpolated normals + painterly pencil shading across curved cloud bellies
     (zero hard polygonal faceting) and Three.js morph-target deformation in both beauty and G-buffer.
   - Audit `src/` and confirm zero ad-hoc PBR/shiny/plastic materials exist anywhere.

2. **`@world-builder` — Smooth Non-Faceted Cloud & Detailed Timber Joinery**:
   - **Cloud (`00:01–03`, `00:31–35`)**: Eliminate all low-poly faceting! Build a high-subdivision
     geodesic metaball/organic puff cluster with smooth analytical SDF normals, unified silhouette
     outline, and painterly belly shading.
   - **Center Mechanism (`00:28–32`)**: Upgrade primitive gantry/latch into detailed hand-drawn
     timber joinery (beveled mortise-and-tenon joints, wooden dowel pegs, rotating spoked/grooved
     pulley wheel with axle pin & rope guide, visible latch pin & rope-release trigger action,
     and weighty impact recoil + springy seesaw rebound).

3. **`@character-rigger` — Seamless Deformable Frog & Charming Whiskered Mole**:
   - **Frog (`00:17–20`)**: Fix the reference's rigid black mouth bar slicing across the cheek and
     detached floating vocal-sac sphere! Build head, jaw, cheeks, and inflatable vocal sac using
     **continuous morph-target vertex deformation** seamlessly integrated into the jaw/throat mesh,
     with dome-hugging squinting eyelids, anticipation squash before spitting, and springy follow-through.
   - **Mole (`00:25–27`)**: Upgrade beyond a bare lump into a genuinely charming sculpted mole —
     pointed velvety snout, pink button nose, sleek inked whiskers, furry tufts/ears, curled
     digging paws kicking up sketched dirt specks + rounded clods, and snappy comic head-bounce timing.

4. **`@flora-builder` — Elastic Layered-Petal Sunflowers**:
   - **Sunflowers (`00:11–15`)**: Replace stiff geometric discs with lush **multi-layered
     individually curved & twisted petals**, velvety bumpy Fibonacci seed cushions, and juicy
     **elastic multi-segment stalk bend + damped sinusoidal rebound** when the orb bounces off each head.

5. **`@choreographer` — True 3D Swirling Liquid Orb & Impact Squash-Stretch**:
   - **Orb (ALL SHOTS)**: Upgrade from flat 2D layered wedges to a **refractive/Fresnel glass orb
     with hand-inked outline containing volumetric 3D twisting rainbow liquid streams** accumulating
     cleanly from 0 to 7 ROYGBIV bands, with **velocity-driven internal slosh**, clean G-buffer
     background outline occlusion, and **volume-preserving squash-and-stretch** on every bounce,
     landing, and catapult impact.

6. **`@visual-verifier` — CRITICAL RUBRIC OVERRIDE**:
   - Keep strict reference matching on camera angles, composition, warm paper tone, progressive
     monochrome-to-color pacing, and `00:00 == 00:36` seamless loop continuity.
   - **DO NOT PENALIZE** visual improvements over the reference's known flaws (smooth non-faceted
     cloud, seamless frog inflation, 3D volumetric orb interior + squash-stretch, whiskered mole,
     elastic curved-petal sunflowers, detailed timber joinery).
   - **EXPLICITLY REJECT** any pass that reproduces those reference flaws, introduces glossy/sterile
     CGI, or drifts outside the single shared `StyleKit`!
```

---

## Part B: Reusable Scope-Upgrade Template

```markdown
@all **SCOPE UPGRADE — ELEVATING CRAFT BEYOND REFERENCE ARTIFACTS**

Keep all camera framing, beat timing, color pacing, and strict file ownership intact. Upgrade the
following hero flaws observed in the reference while strictly locking the shared `StyleKit`:

1. **`@shader-artist`**: Lock `src/shaders/styleKit.ts` as the single mandatory material & outline
   pipeline (`<BOIL_FPS>`fps periodic boil, zero PBR/plastic materials anywhere in `src/`).
2. **`@world-builder`**: Upgrade `<LOW_POLY_OR_PRIMITIVE_ENV_ASSETS>` to high-craft hand-drawn geometry.
3. **`@character-rigger`**: Upgrade `<STIFF_OR_DETACHED_CHARACTER_PARTS>` with seamless continuous
   deformation, expressive secondary animation, and anticipation/follow-through.
4. **`@flora-builder` / `@props-builder`**: Upgrade `<FLAT_OR_REPETITIVE_PROPS>` with layered
   organic silhouettes and elastic spring physics on contact.
5. **`@choreographer`**: Upgrade `<HERO_MOVING_OBJECT>` with volumetric depth, velocity-driven
   secondary motion, and volume-preserving squash-and-stretch on impacts.
6. **`@visual-verifier` — RUBRIC OVERRIDE**: Continue strictly enforcing composition, camera beats,
   unified `StyleKit`, and loop continuity, while **requiring** (never penalizing) the upgrades above
   and rejecting any glossy CGI or reference flaws.

All builders: verify `npx tsc --noEmit`, post `@choreographer [done] <upgrade summary>`, and wait
for `@choreographer` to verify `npm run build` and trigger the next audit capture.
```
