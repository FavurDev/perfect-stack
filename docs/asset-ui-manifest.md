# Perfect Stack — Asset & UI Direction Manifest

**Version**: 1.0
**Date**: 2026-12-25
**Status**: Active — direction locked for Milestone M3
**Owner**: spec role (Sprint 1, Task 2, Phase 1)
**Companion document**: `docs/audio-direction.md` (sound language, music progression, gain staging)

This document is the production contract for the Aurora Slate presentation. Every value below is a
concrete primitive that implementation imports directly. Milestone M3 asset and UI work implements
this manifest without reopening any direction decision. No final media is produced by this task.

**Manifest locations**

| Artifact                                  | Path                                         | Produced by                         |
| ----------------------------------------- | -------------------------------------------- | ----------------------------------- |
| Asset & UI direction manifest (this file) | `docs/asset-ui-manifest.md`                  | spec role, Sprint 1 Task 2          |
| Audio direction manifest                  | `docs/audio-direction.md`                    | spec role, Sprint 1 Task 2          |
| Asset tree layout and replacement guide   | `src/assets/README.md`                       | develop task owning `src/assets/**` |
| Palette token module                      | `src/render/palette.ts`                      | render implementation               |
| Animation timing module                   | `src/render/animation.ts`                    | render implementation               |
| Sprite loader / procedural draw routines  | `src/render/sprites.ts`                      | render implementation               |
| HUD and screen renderers                  | `src/render/hud.ts`, `src/render/screens.ts` | render implementation               |

`src/assets/README.md` is authored by the develop task that owns `src/assets/**`; this spec task
records the tree layout and the manifest locations here so that task has a single source to copy
from.

---

## 1. Direction Record

**Selected direction: `Aurora Slate`** — status **SELECTED**.

Edge-lit frosted glass slabs stacked against a deep indigo night sky, with a warm amber cut face
and a cyan Perfect pulse. The material story is _glass and light_: every slab is a translucent pane
with a bright top edge, an inner refraction band, and a crisp 2 px outline. A slice exposes a warm
amber cut face that glows briefly before the overhang falls away. The tower reads as a lit
architectural stack against a slow parallax sky with two depth layers.

**Rejected directions**

| Direction        | Status       | Rejection reason                                                                                                                                                                |
| ---------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Stone Monolith` | **REJECTED** | Low contrast between the active slab and settled slabs at 720×960; weak Perfect feedback because stone has no natural glow; heavy texture work risks ambiguous slab edges.      |
| `Confection`     | **REJECTED** | The pastel palette collides with score/HUD text contrast; the tone undercuts the precision-arcade feel; falling-overhang separation is hard to read against a light background. |

Only these three directions were evaluated. No direction is deferred, and no fourth direction is
permitted in M3. The selection is final: `Aurora Slate` is the committed identity for every sprite,
UI element, particle, font treatment, SFX and music cue in the shipped build.

**Direction identity primitives**

| Decision                   | Value                              | Type     | Usage                                                                            |
| -------------------------- | ---------------------------------- | -------- | -------------------------------------------------------------------------------- |
| `DIRECTION_ID`             | `"Aurora Slate"`                   | string   | Identity name recorded in README, `visual-proof/README.md`, and asset provenance |
| `DIRECTION_MATERIAL`       | `"frosted glass and light"`        | string   | Material language for slab, cut face, particles, SFX timbre                      |
| `DIRECTION_SKY`            | `"deep indigo night sky"`          | string   | Background base and parallax layers                                              |
| `DIRECTION_CUT_ACCENT`     | `"warm amber"`                     | string   | Cut-face colour family (`CUT_FACE`, `CUT_FACE_GLOW`)                             |
| `DIRECTION_PERFECT_ACCENT` | `"cyan"`                           | string   | Perfect pulse and combo aura (`PERFECT`)                                         |
| `REJECTED_DIRECTIONS`      | `["Stone Monolith", "Confection"]` | string[] | Rejected alternatives preserved in README                                        |

---

## 2. Direction Evaluation

All three directions were scored against the six criteria required by the SOW
(`spec.md` §Creative Requirements, line 430; `sow.md` Pre-Implementation Research spike 9). Each
criterion is scored for each direction on a 1–5 scale where 5 is strongest. The scores are the
recorded evaluation; the selected direction leads on every criterion except where noted.

### 2.1 Readability

Slab edges readable, active slab obvious, support width understandable, cut line clear, surviving
and falling geometry visibly separate, decoration never obscures the true placement boundary.

| Direction        | Score | Evaluation                                                                                                                                                                                                                                                               |
| ---------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Aurora Slate** | 5     | A 2 px `SLAB_EDGE` / `SLAB_ACTIVE_EDGE` outline on every slab, a unique `SLAB_ACTIVE` fill reserved for the moving slab, and a 4 px amber cut face at the exact overlap boundary. Glow is additive and drawn outside the outline, so the authoritative edge stays crisp. |
| Stone Monolith   | 2     | Chiselled granite edges and heavy texture compete with the true boundary; the active slab and settled slabs share a similar value range, so the moving slab is not obvious at a glance.                                                                                  |
| Confection       | 2     | Pastel slab fills sit close in value to the light background; the falling overhang separates poorly against a light field, and the cut line has no high-contrast accent.                                                                                                 |

### 2.2 Screenshot quality

The final screenshot must read as this project's own title, not an imitation of an existing stack
game, default primitives, or tutorial art.

| Direction        | Score | Evaluation                                                                                                                                                                                           |
| ---------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Aurora Slate** | 5     | A dark indigo field with a lit glass tower gives a high-contrast, immediately distinctive portrait composition; the amber cut face and cyan Perfect pulse give the capture a signature colour story. |
| Stone Monolith   | 3     | A monochrome grey tower on a grey field reads as generic carved blocks; the capture lacks a distinguishing accent colour.                                                                            |
| Confection       | 3     | Visually pleasant but reads as a casual dessert theme, not a precision arcade title; the light field washes out the tower silhouette in a still capture.                                             |

### 2.3 Material feedback

Whether a placement, a slice and a Perfect feel materially different from one another.

| Direction        | Score | Evaluation                                                                                                                                                                                                                        |
| ---------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Aurora Slate** | 5     | Three distinct material events: a glass-on-glass tap (ordinary placement), an amber glowing cut face (slice), and a cyan ring pulse (Perfect). Perfect is materially better than an ordinary success without any geometry change. |
| Stone Monolith   | 2     | Stone has no natural glow, so Perfect feedback depends on added effects that fight the material; dust particles read the same for a slice and an ordinary placement.                                                              |
| Confection       | 3     | Frosting and sprinkles give a soft, low-energy impact; a slice and a Perfect are distinguished mainly by colour, not by material behaviour.                                                                                       |

### 2.4 Animation potential

Continuous moving-slab animation, placement impact, cut/separation, falling overhang, Perfect
pulse, combo feedback, score increment, camera rise, Game Over miss, Title/Ready idle motion.

| Direction        | Score | Evaluation                                                                                                                                                                                                                                |
| ---------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Aurora Slate** | 5     | Translucent panes support refraction shimmer, additive glow, a bright top-edge highlight that can pulse on impact, and a cut face that glows before the overhang falls. Every required animation state has a natural material expression. |
| Stone Monolith   | 3     | Impact settling and dust suit the material, but glow-based states (Perfect, combo aura) have no native expression and must be faked.                                                                                                      |
| Confection       | 3     | Squash and sprinkle bursts animate well, but the light palette limits additive glow and makes the falling overhang hard to track.                                                                                                         |

### 2.5 UI cohesion

Deliberate spacing, hierarchy, typography, alignment, panel treatment, iconography, colour and
motion; gameplay UI minimal enough not to obscure the tower; no raw framework or debug text.

| Direction        | Score | Evaluation                                                                                                                                                                                                                                        |
| ---------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Aurora Slate** | 5     | The 16-token palette carries one accent per meaning (amber = cut, cyan = Perfect, gold = milestone, rose = miss) over a single indigo field; `PANEL_FILL` at 90 % alpha lets the Title and Game Over panels sit over the tower without hiding it. |
| Stone Monolith   | 3     | A neutral palette is easy to keep consistent but gives the HUD no semantic accent colours, so score, combo and miss states blur together.                                                                                                         |
| Confection       | 2     | The pastel palette collides with `HUD_TEXT` contrast; score and best-score text loses legibility over the light field.                                                                                                                            |

### 2.6 Audio fit

Whether the sound language matches the material and art direction, and whether the ten SFX events
and the music progression can be distinguished by ear.

| Direction        | Score | Evaluation                                                                                                                                                                                                                                                                                                                         |
| ---------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Aurora Slate** | 5     | Glass and light map directly to a sound language: bright glass taps, a bell-like chime for Perfect, a short glass shear for the slice, a descending whoosh for the falling overhang, and a low dull shatter for the miss. The music bed is a cool, airy synth pad that can add percussion and harmonic layers as the tower climbs. |
| Stone Monolith   | 3     | Stone thuds and chisel scrapes are distinguishable, but the palette of timbres is narrow and the Perfect chime has no material justification.                                                                                                                                                                                      |
| Confection       | 2     | Soft, sweet timbres blur together; the miss and the ordinary placement are hard to tell apart by ear, and the music tone undercuts the precision-arcade feel.                                                                                                                                                                      |

### 2.7 Evaluation summary

| Criterion           | Aurora Slate | Stone Monolith | Confection |
| ------------------- | ------------ | -------------- | ---------- |
| Readability         | 5            | 2              | 2          |
| Screenshot quality  | 5            | 3              | 3          |
| Material feedback   | 5            | 2              | 3          |
| Animation potential | 5            | 3              | 3          |
| UI cohesion         | 5            | 3              | 2          |
| Audio fit           | 5            | 3              | 2          |
| **Total (30)**      | **30**       | **16**         | **15**     |

**Outcome**: `Aurora Slate` is SELECTED. `Stone Monolith` and `Confection` are REJECTED. The
selection is recorded here and is carried into `README.md` and `visual-proof/README.md` by the
tasks that own those files.

---

## 3. Palette Tokens

Single source of truth: `src/render/palette.ts`. No other module hardcodes a colour. The 16 tokens
are the SOW Creative Requirements palette, unchanged.

| Token              | Hex       | Type | Usage                                          |
| ------------------ | --------- | ---- | ---------------------------------------------- |
| `BG_DEEP`          | `#0B1026` | hex  | Far background base                            |
| `BG_MID`           | `#141B3D` | hex  | Near background depth layer                    |
| `BG_RIDGE`         | `#1E2A5A` | hex  | Distant ridge silhouettes                      |
| `SLAB_FILL`        | `#2E4A8C` | hex  | Settled slab body                              |
| `SLAB_EDGE`        | `#7FD8FF` | hex  | Slab top edge / outline                        |
| `SLAB_ACTIVE`      | `#4FA8FF` | hex  | Active moving slab body                        |
| `SLAB_ACTIVE_EDGE` | `#E8F7FF` | hex  | Active slab outline (brightest edge on screen) |
| `CUT_FACE`         | `#FFB347` | hex  | Exposed cut face                               |
| `CUT_FACE_GLOW`    | `#FFD98A` | hex  | Cut-face glow                                  |
| `PERFECT`          | `#5CF2E0` | hex  | Perfect pulse and combo aura                   |
| `COMBO_MILESTONE`  | `#FFE066` | hex  | Milestone message and burst                    |
| `MISS`             | `#FF5C7A` | hex  | Miss / Game Over accent                        |
| `HUD_TEXT`         | `#F2F6FF` | hex  | Primary HUD and UI text                        |
| `HUD_MUTED`        | `#8FA3C8` | hex  | Secondary text, best score, hints              |
| `PANEL_FILL`       | `#0E1530` | hex  | Title / Game Over panel fill (90 % alpha)      |
| `NEW_BEST`         | `#FFD166` | hex  | New-best badge and text                        |

Derived primitives (also in `src/render/palette.ts`):

| Decision               | Value  | Type    | Usage                                                          |
| ---------------------- | ------ | ------- | -------------------------------------------------------------- |
| `PANEL_FILL_ALPHA`     | `0.9`  | number  | Alpha applied to `PANEL_FILL` for Title/Game Over panels       |
| `OUTLINE_WIDTH_PX`     | `2`    | number  | Crisp outline on every slab and panel border                   |
| `CUT_FACE_WIDTH_PX`    | `4`    | number  | Logical width of the exposed cut face                          |
| `GLOW_OUTSIDE_OUTLINE` | `true` | boolean | Additive glow is drawn outside the 2 px outline, never over it |
| `OVERHANG_GAP_PX`      | `2`    | number  | Visible gap between surviving slab and detached overhang       |

### 3.1 Slab readability rules

The six rules below are non-negotiable regardless of theme (`sow.md` §Creative Requirements, lines
767–774). They are collected here as checkable statements; the values they cite are the primitives
already recorded in §3 and §4.1.

| #   | Rule                                                         | Checkable statement                                                                                                                                               | Primitives cited                                         |
| --- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| R1  | Slab edges are readable                                      | Every slab carries a `≥ 2 px` outline: `SLAB_EDGE` on settled slabs, `SLAB_ACTIVE_EDGE` on the active slab                                                        | `OUTLINE_WIDTH_PX = 2`, `SLAB_EDGE`, `SLAB_ACTIVE_EDGE`  |
| R2  | The active slab is obvious                                   | The active slab is the only slab drawn in `SLAB_ACTIVE`, with a `SLAB_ACTIVE_EDGE` outline and a subtle top-edge highlight; settled slabs never use `SLAB_ACTIVE` | `SLAB_ACTIVE`, `SLAB_ACTIVE_EDGE`                        |
| R3  | Support width is visually understandable                     | The support slab's left and right edges are drawn as full-height vertical lines, and the surviving overlap is visibly the intersection of the two intervals       | `slab-settled.png` 240×48, `slab-active.png` 240×48      |
| R4  | The cut line is clear                                        | The cut face is drawn in `CUT_FACE` at the exact overlap boundary, `4 px` wide, before the overhang separates                                                     | `CUT_FACE_WIDTH_PX = 4`, `CUT_FACE`, `cut-face.png` 8×48 |
| R5  | Surviving and falling geometry separate visibly              | The overhang piece detaches with a `2 px` gap and a downward acceleration and never overlaps the surviving slab                                                   | `OVERHANG_GAP_PX = 2`, `overhangFall` 900 ms             |
| R6  | Decoration never makes the true placement boundary ambiguous | Glow is additive and drawn outside the `2 px` outline; the authoritative edge is always the crisp outline                                                         | `GLOW_OUTSIDE_OUTLINE = true`, `OUTLINE_WIDTH_PX = 2`    |

---

## 4. Asset Manifest — Sprites and Effects

All 16 sprite/effect families required by `sow.md` §Art, Audio & UI Production → Sprite
Requirements are listed below with the exact file path, the production format, the pixel
dimensions, the animation state(s) the asset serves, and the quality constraint.

**Production format rule**: every sprite is authored as a **PNG, RGBA, 8-bit per channel, straight
(un-premultiplied) alpha, sRGB**. Logical dimensions are the on-screen size at 720×960; the 2×
backing dimensions are the authored pixel size for the slab-family assets. A sprite may instead be
drawn procedurally at runtime by an authored routine in `src/render/sprites.ts`, in which case the
routine must produce the same visual result as the table row. Default Canvas primitives are not
permitted in the release presentation.

### 4.1 Slab and tower family

| #   | Family                 | File                                  | Format         | Logical size | Backing size | Animation state(s)                           | Quality constraint                                                                                            |
| --- | ---------------------- | ------------------------------------- | -------------- | ------------ | ------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 1   | Moving slab            | `src/assets/sprites/slab-active.png`  | PNG RGBA 8-bit | 240×48       | 480×96       | `slabMove`, `placementImpact`, `perfectSnap` | `SLAB_ACTIVE` fill, `SLAB_ACTIVE_EDGE` 2 px outline, top-edge highlight; the only slab drawn in `SLAB_ACTIVE` |
| 2   | Settled tower slab     | `src/assets/sprites/slab-settled.png` | PNG RGBA 8-bit | 240×48       | 480×96       | `placementImpact`, `settle`                  | `SLAB_FILL` body, `SLAB_EDGE` 2 px outline, inner refraction band; never uses `SLAB_ACTIVE`                   |
| 3   | Exposed cut face       | `src/assets/sprites/cut-face.png`     | PNG RGBA 8-bit | 8×48         | 16×96        | `cutFlash`                                   | `CUT_FACE` core with `CUT_FACE_GLOW` edge, 4 px logical width, drawn at the exact overlap boundary            |
| 4   | Falling overhang piece | `src/assets/sprites/overhang.png`     | PNG RGBA 8-bit | 240×48       | 480×96       | `overhangFall`                               | Same material as settled slab, no outline on the cut side; detaches with a 2 px gap                           |
| 5   | Base platform          | `src/assets/sprites/base.png`         | PNG RGBA 8-bit | 300×48       | 600×96       | `idle`                                       | `SLAB_FILL` body, `SLAB_EDGE` outline, grounded shadow; spans x ∈ [210, 510]                                  |

### 4.2 Background family

| #   | Family               | File                                  | Format         | Logical size | Backing size | Animation state(s) | Quality constraint                                                                       |
| --- | -------------------- | ------------------------------------- | -------------- | ------------ | ------------ | ------------------ | ---------------------------------------------------------------------------------------- |
| 6   | Background sky       | `src/assets/sprites/bg-sky.png`       | PNG RGBA 8-bit | 720×960      | 720×960      | `idle`             | `BG_DEEP` → `BG_MID` vertical gradient with subtle grain                                 |
| 7   | Depth layer 1 (far)  | `src/assets/sprites/bg-ridge-far.png` | PNG RGBA 8-bit | 720×960      | 720×960      | `parallaxFar`      | `BG_RIDGE` silhouettes, low contrast, tileable horizontally, parallax 0.25× tower scroll |
| 8   | Depth layer 2 (near) | `src/assets/sprites/bg-motes.png`     | PNG RGBA 8-bit | 720×960      | 720×960      | `parallaxNear`     | Light motes, tileable, parallax 0.5× tower scroll                                        |

### 4.3 Particle and effect family

| #   | Family                 | File                                        | Format         | Logical size | Backing size | Animation state(s) | Quality constraint                     |
| --- | ---------------------- | ------------------------------------------- | -------------- | ------------ | ------------ | ------------------ | -------------------------------------- |
| 9   | Placement particles    | `src/assets/sprites/particle-placement.png` | PNG RGBA 8-bit | 16×16        | 16×16        | `placementBurst`   | Soft white-cyan dot, additive          |
| 10  | Perfect effect         | `src/assets/sprites/fx-perfect.png`         | PNG RGBA 8-bit | 256×256      | 256×256      | `perfectPulse`     | `PERFECT` ring + radial glow, additive |
| 11  | Combo milestone effect | `src/assets/sprites/fx-milestone.png`       | PNG RGBA 8-bit | 256×256      | 256×256      | `milestoneBurst`   | `COMBO_MILESTONE` burst                |
| 12  | Miss / failure effect  | `src/assets/sprites/fx-miss.png`            | PNG RGBA 8-bit | 256×256      | 256×256      | `missBurst`        | `MISS` shard burst                     |

### 4.4 UI art family

| #   | Family                 | File                                    | Format         | Logical size | Backing size | Animation state(s) | Quality constraint                                  |
| --- | ---------------------- | --------------------------------------- | -------------- | ------------ | ------------ | ------------------ | --------------------------------------------------- |
| 13  | Title / logo treatment | `src/assets/sprites/title-logo.png`     | PNG RGBA 8-bit | 560×220      | 1120×440     | `titleIdle`        | Aurora Slate wordmark with glass slab motif         |
| 14  | Score / HUD frame      | `src/assets/sprites/hud-frame.png`      | PNG RGBA 8-bit | 720×96       | 1440×192     | `idle`             | Subtle top band, no opaque block over the playfield |
| 15  | Game Over panel        | `src/assets/sprites/panel-gameover.png` | PNG RGBA 8-bit | 560×420      | 1120×840     | `panelEnter`       | `PANEL_FILL` at 90 % alpha, 2 px `SLAB_EDGE` border |
| 16  | New-best treatment     | `src/assets/sprites/new-best.png`       | PNG RGBA 8-bit | 360×96       | 720×192      | `newBestReveal`    | `NEW_BEST` badge and text treatment                 |

**Coverage check**: all 16 SOW sprite rows are present, in the same order and under the same file
paths. No SOW row is missing, renamed or merged.

### 4.5 Animation state catalogue

Every animation state named in the sprite table is defined here with its timing primitive. Timings
live in `src/render/animation.ts`; they are presentation-only and never feed the simulation.

| State             | Trigger                                                       | Duration (ms)                | Easing      | Visual behaviour                                                                                               |
| ----------------- | ------------------------------------------------------------- | ---------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------- |
| `slabMove`        | Active slab exists in `Playing`                               | continuous                   | linear      | Slab translates horizontally at the authoritative `centerX`; no independent motion                             |
| `placementImpact` | `PlacementResult.kind` is `success` or `perfect`              | 120                          | ease-out    | 2 px vertical squash then settle; top-edge highlight brightens once                                            |
| `cutFlash`        | `PlacementResult.kind === 'success'` with `overhangWidth > 0` | 180                          | ease-out    | Cut face drawn at the overlap boundary, glows `CUT_FACE_GLOW` then fades to `CUT_FACE`                         |
| `overhangFall`    | Cosmetic overhang descriptor spawned                          | 900 (`OVERHANG_LIFETIME_MS`) | ease-in     | Overhang detaches with a 2 px gap and falls with downward acceleration; expires at 900 ms                      |
| `perfectPulse`    | `PlacementResult.kind === 'perfect'`                          | 400                          | ease-out    | `PERFECT` ring expands from the slab centre and fades                                                          |
| `perfectSnap`     | `PlacementResult.kind === 'perfect'`                          | 90                           | ease-out    | Active slab snaps to exact support alignment after Perfect is determined; no overhang is spawned               |
| `placementBurst`  | `PlacementResult.kind` is `success` or `perfect`              | 320                          | ease-out    | `PARTICLE_COUNT_PLACEMENT` particles emit from the contact line and fade over `PARTICLE_LIFETIME_PLACEMENT_MS` |
| `missBurst`       | `PlacementResult.kind === 'miss'`                             | 600                          | ease-out    | `PARTICLE_COUNT_MISS` particles emit from the active slab position and fade over `PARTICLE_LIFETIME_MISS_MS`   |
| `comboAura`       | `combo >= 2`                                                  | continuous while combo holds | linear      | Subtle `PERFECT` aura on the support slab; intensity scales with combo                                         |
| `milestoneBurst`  | `PlacementResult.milestoneFired === true`                     | 900                          | ease-out    | `COMBO_MILESTONE` burst at the support centre; milestone message fades within 900 ms                           |
| `scoreIncrement`  | `scoreAfter > scoreBefore`                                    | 200                          | ease-out    | Score numeral punches to 1.08× scale and returns                                                               |
| `cameraRise`      | `cameraOffsetFor` changes                                     | continuous                   | ease-in-out | Screen Y only; never changes slab X or width                                                                   |
| `gameOverMiss`    | `GameState` becomes `GameOver`                                | 600                          | ease-out    | Miss effect plays; final tower stays visible behind the dimmed panel                                           |
| `titleIdle`       | `GameState === 'Title'`                                       | continuous                   | ease-in-out | Slow vertical float of the idle slab preview; simulation does not advance                                      |
| `panelEnter`      | `GameState` becomes `GameOver`                                | 220                          | ease-out    | Game Over panel fades in from 0 to 90 % alpha                                                                  |
| `newBestReveal`   | `runScore > persistedBestScore` on Game Over                  | 300                          | ease-out    | `NEW_BEST` badge scales in inside the Game Over panel                                                          |
| `parallaxFar`     | Camera offset changes                                         | continuous                   | linear      | Far ridge layer scrolls at 0.25× tower scroll                                                                  |
| `parallaxNear`    | Camera offset changes                                         | continuous                   | linear      | Light-mote layer scrolls at 0.5× tower scroll                                                                  |
| `settle`          | Slab becomes `placed`                                         | 120                          | ease-out    | Settled slab holds its outline; no further motion                                                              |
| `idle`            | Static asset                                                  | 0                            | none        | No animation; drawn once per frame                                                                             |

### 4.6 Particle system primitives

`src/render/particles.ts` owns a bounded pool. Particle state never affects gameplay.

| Decision                         | Value                                                | Type     | Usage                                                         |
| -------------------------------- | ---------------------------------------------------- | -------- | ------------------------------------------------------------- |
| `PARTICLE_KINDS`                 | `["placement", "perfect", "comboMilestone", "miss"]` | string[] | Emit kinds accepted by `ParticleSystem.emit`                  |
| `PARTICLE_POOL_MAX`              | `96`                                                 | number   | Hard cap on live particles                                    |
| `PARTICLE_LIFETIME_PLACEMENT_MS` | `320`                                                | number   | Placement particle lifetime                                   |
| `PARTICLE_LIFETIME_PERFECT_MS`   | `480`                                                | number   | Perfect particle lifetime                                     |
| `PARTICLE_LIFETIME_MILESTONE_MS` | `700`                                                | number   | Combo milestone particle lifetime                             |
| `PARTICLE_LIFETIME_MISS_MS`      | `600`                                                | number   | Miss particle lifetime                                        |
| `PARTICLE_COUNT_PLACEMENT`       | `8`                                                  | number   | Particles emitted per ordinary placement                      |
| `PARTICLE_COUNT_PERFECT`         | `16`                                                 | number   | Particles emitted per Perfect                                 |
| `PARTICLE_COUNT_MILESTONE`       | `24`                                                 | number   | Particles emitted per combo milestone                         |
| `PARTICLE_COUNT_MISS`            | `20`                                                 | number   | Particles emitted per miss                                    |
| `PARTICLE_BLEND_MODE`            | `"lighter"`                                          | enum     | Additive blend for placement, Perfect and milestone particles |

### 4.7 Asset tree layout

```text
src/assets/
├── README.md                 # tree layout + replacement guide (develop task owning src/assets/**)
├── sprites/
│   ├── slab-active.png
│   ├── slab-settled.png
│   ├── cut-face.png
│   ├── overhang.png
│   ├── base.png
│   ├── bg-sky.png
│   ├── bg-ridge-far.png
│   ├── bg-motes.png
│   ├── particle-placement.png
│   ├── fx-perfect.png
│   ├── fx-milestone.png
│   ├── fx-miss.png
│   ├── title-logo.png
│   ├── hud-frame.png
│   ├── panel-gameover.png
│   └── new-best.png
├── sfx/
│   ├── placement.wav
│   ├── perfect.wav
│   ├── slice.wav
│   ├── overhang-fall.wav
│   ├── combo-milestone.wav
│   ├── miss.wav
│   ├── game-over.wav
│   ├── ui-start.wav
│   ├── ui-restart.wav
│   └── mute-toggle.wav
├── music/
│   ├── gameplay-loop.ogg
│   ├── gameplay-percussion.ogg
│   ├── gameplay-harmonic.ogg
│   ├── title-loop.ogg
│   └── gameover.ogg
└── fonts/
    ├── SpaceGrotesk-Regular.ttf
    ├── SpaceGrotesk-Medium.ttf
    ├── SpaceGrotesk-Bold.ttf
    └── OFL.txt
```

**Resolution rule (ADR-012)**: every path above resolves from the injected resource root —
`process.resourcesPath` in the packaged application, `app.getAppPath()` in development — never
`process.cwd()`. A missing required asset raises `AssetLoadError` naming the logical asset; there
is no silent fallback sprite or silent audio skip.

---

## 5. UI Manifest

### 5.1 Layout bands (720×960 logical pixels)

Origin `(0, 0)` at the top-left of the drawable area; `+X` right; `+Y` down. The layout is authored
once for 720×960; there is no responsive reflow. The canvas backing store may be scaled by
`devicePixelRatio`, but every coordinate below is a logical pixel.

| Band               | Vertical range   | Horizontal rule          | Content                                                                               |
| ------------------ | ---------------- | ------------------------ | ------------------------------------------------------------------------------------- |
| HUD band           | `y ∈ [0, 96]`    | margin `32` px each side | Current score, best score, Perfect/combo state, mute state                            |
| Playfield band     | `y ∈ [96, 880]`  | full width               | Background layers, base, tower, active slab, cut faces, overhangs, particles, effects |
| Bottom prompt band | `y ∈ [880, 960]` | full width               | Restart prompt and control hints on Title and Game Over; empty during Playing         |
| Central tower axis | —                | `x = 360`                | Base and aligned settled slabs are centred on this axis                               |

### 5.2 Z-ordering (back to front)

| Order | Layer                                                                                           |
| ----- | ----------------------------------------------------------------------------------------------- |
| 1     | Far background depth layer (`bg-sky.png` + `bg-ridge-far.png`)                                  |
| 2     | Near background depth layer (`bg-motes.png`)                                                    |
| 3     | Base platform (`base.png`)                                                                      |
| 4     | Settled tower slabs (`slab-settled.png`)                                                        |
| 5     | Exposed cut faces (`cut-face.png`)                                                              |
| 6     | Falling overhang pieces (`overhang.png`)                                                        |
| 7     | Active moving slab (`slab-active.png`)                                                          |
| 8     | Placement particles (`particle-placement.png`)                                                  |
| 9     | Perfect / combo / miss effects (`fx-perfect.png`, `fx-milestone.png`, `fx-miss.png`)            |
| 10    | HUD (`hud-frame.png` + HUD text)                                                                |
| 11    | Title, Game Over and new-best overlays (`title-logo.png`, `panel-gameover.png`, `new-best.png`) |
| 12    | Debug overlay (development only; never in release presentation)                                 |

### 5.3 Title / Ready hierarchy

State: `GameState === 'Title'`. The gameplay simulation does not advance. The idle tower/slab
preview is optional and, when present, sits on the tower axis `x = 360`.

| Rank | Element              | Position                                     | Size / weight                                        | Colour            | Content                                                             |
| ---- | -------------------- | -------------------------------------------- | ---------------------------------------------------- | ----------------- | ------------------------------------------------------------------- |
| 1    | Title / logo         | Centred on `x = 360`, image top at `y = 190` | `title-logo.png` 560×220 (occupies `y ∈ [190, 410]`) | Full-colour asset | Aurora Slate wordmark with glass slab motif                         |
| 2    | Controls legend      | Centred on `x = 360`, baseline `y = 470`     | 24 px, weight 400, Space Grotesk                     | `HUD_MUTED`       | `SPACE / click — place` · `R — restart` · `M — mute` · `Esc — quit` |
| 3    | Persisted best score | Centred on `x = 360`, baseline `y = 520`     | 24 px, weight 500, Space Grotesk                     | `HUD_MUTED`       | `BEST <bestScore>`                                                  |
| 4    | Start prompt         | Centred on `x = 360`, baseline `y = 944`     | 24 px, weight 500, Space Grotesk                     | `HUD_TEXT`        | `SPACE / click to start`                                            |

The controls legend is at most two lines. The start prompt sits in the bottom prompt band and is
kept clear of the base platform per ADR-010 (§5.7).

### 5.4 HUD hierarchy (Playing)

State: `GameState === 'Playing'`. The HUD stays minimal and never obscures the tower or the active
slab. `hud-frame.png` is a subtle top band with no opaque block over the playfield.

| Rank | Element               | Position                                      | Size / weight                                      | Colour                                          | Content                                                             |
| ---- | --------------------- | --------------------------------------------- | -------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------- |
| 1    | Current score         | Left-aligned at `(32, 24)`                    | 48 px, weight 700, tabular numerals, Space Grotesk | `HUD_TEXT`                                      | Integer score; legible during motion; punches to 1.08× on increment |
| 2    | Best score            | Right-aligned to `x = 688`, baseline `y = 24` | 24 px, weight 500, Space Grotesk                   | `HUD_MUTED`                                     | `BEST <bestScore>`                                                  |
| 3    | Perfect / combo state | Centred on `x = 360`, `y ∈ [24, 64]`          | 24 px, weight 700, Space Grotesk                   | `PERFECT`                                       | `COMBO ×<combo>` and Perfect flash; visible ≤ 400 ms                |
| 4    | Milestone message     | Centred on `x = 360`, baseline `y = 112`      | 28 px, weight 700, Space Grotesk                   | `COMBO_MILESTONE`                               | Short word, e.g. `COMBO ×3`; fades within 900 ms                    |
| 5    | Mute state            | Right-aligned to `x = 688`, baseline `y = 64` | 20 px icon glyph                                   | `HUD_MUTED` when muted, `HUD_TEXT` when audible | Speaker icon on/off; shown only when audio controls exist           |

HUD text is limited to the score, best score, combo state and a short milestone word. No other text
appears during play.

### 5.5 Game Over hierarchy

State: `GameState === 'GameOver'`. The authoritative simulation is stopped. The Game Over panel is
centred, 560×420, occupying `x ∈ [80, 640]`, `y ∈ [270, 690]`, drawn with `panel-gameover.png` at
90 % alpha so the final tower remains visible behind it.

| Rank | Element            | Position                                     | Size / weight                                      | Colour            | Content                                                                    |
| ---- | ------------------ | -------------------------------------------- | -------------------------------------------------- | ----------------- | -------------------------------------------------------------------------- |
| 1    | Game Over heading  | Centred on `x = 360`, baseline `y = 320`     | 36 px, weight 700, Space Grotesk                   | `MISS`            | `GAME OVER`                                                                |
| 2    | Run score          | Centred on `x = 360`, baseline `y = 400`     | 48 px, weight 700, tabular numerals, Space Grotesk | `HUD_TEXT`        | `<score>`                                                                  |
| 3    | Best score         | Centred on `x = 360`, baseline `y = 452`     | 24 px, weight 500, Space Grotesk                   | `HUD_MUTED`       | `BEST <bestScore>`                                                         |
| 4    | Best combo         | Centred on `x = 360`, baseline `y = 492`     | 24 px, weight 500, Space Grotesk                   | `HUD_MUTED`       | `BEST COMBO ×<bestCombo>`                                                  |
| 5    | New-best treatment | Centred on `x = 360`, image top at `y = 530` | `new-best.png` 360×96 (occupies `y ∈ [530, 626]`)  | Full-colour asset | `NEW_BEST` badge and text; shown only when `runScore > persistedBestScore` |
| 6    | Restart prompt     | Centred on `x = 360`, baseline `y = 944`     | 24 px, weight 500, Space Grotesk                   | `HUD_TEXT`        | `SPACE / R to restart`                                                     |

The restart prompt sits in the bottom prompt band and is visible in Game Over only. The panel
leaves the final tower visible; the miss effect plays behind the panel.

### 5.6 State-by-state visibility matrix

| Element               | Title          | Playing              | Game Over                   |
| --------------------- | -------------- | -------------------- | --------------------------- |
| `title-logo.png`      | visible        | hidden               | hidden                      |
| Controls legend       | visible        | hidden               | hidden                      |
| Start prompt          | visible        | hidden               | hidden                      |
| Current score (48 px) | hidden         | visible              | hidden (shown inside panel) |
| Best score (24 px)    | visible        | visible              | visible (inside panel)      |
| Perfect / combo state | hidden         | visible              | hidden                      |
| Milestone message     | hidden         | visible on milestone | hidden                      |
| Mute state            | hidden         | visible              | visible                     |
| `panel-gameover.png`  | hidden         | hidden               | visible                     |
| `new-best.png`        | hidden         | hidden               | visible when new best       |
| Restart prompt        | hidden         | hidden               | visible                     |
| Debug overlay         | off by default | off by default       | off by default              |

### 5.7 Recorded layout interpretations

**ADR-009 — Playfield band applies after camera tracking engages.**

| Decision                       | Value            | Type   | Usage                                                                                                                |
| ------------------------------ | ---------------- | ------ | -------------------------------------------------------------------------------------------------------------------- |
| `PLAYFIELD_BAND_TOP_PX`        | `240`            | number | Top of the tracked active/support band                                                                               |
| `PLAYFIELD_BAND_BOTTOM_PX`     | `720`            | number | Bottom of the tracked active/support band                                                                            |
| `CAMERA_TRACK_THRESHOLD_LEVEL` | `8`              | number | Level at which upward camera tracking engages                                                                        |
| `TRACKED_SUPPORT_TOP_Y_PX`     | `720`            | number | Support top target once tracking engages                                                                             |
| `EARLY_LEVEL_REGIME`           | `"pre-tracking"` | enum   | Levels `0..7`: active slab and support sit near the base at `y = 880` and are not required to be inside `[240, 720]` |

The band `y ∈ [240, 720]` is a **post-tracking** constraint. Before `CAMERA_TRACK_THRESHOLD_LEVEL`
(level 8) the active slab and its support legitimately sit lower, near the base platform top edge
at `y = 880`. Once tracking engages, the camera keeps the support top near `y = 720` and the active
slab inside `y ∈ [240, 720]`. Camera motion moves screen Y only; it never changes slab X or width.
Layout tests distinguish the early-level regime from the tracked regime.

**ADR-010 — Base platform overlays the bottom prompt band.**

| Decision                | Value     | Type   | Usage                                                                 |
| ----------------------- | --------- | ------ | --------------------------------------------------------------------- |
| `BASE_TOP_Y_PX`         | `880`     | number | Top edge of the base platform                                         |
| `BASE_BOTTOM_Y_PX`      | `928`     | number | Bottom edge of the base platform (`880 + 48`)                         |
| `PROMPT_BAND_TOP_PX`    | `880`     | number | Top of the bottom prompt band                                         |
| `PROMPT_BAND_BOTTOM_PX` | `960`     | number | Bottom of the bottom prompt band                                      |
| `PROMPT_BASELINE_Y_PX`  | `944`     | number | Baseline of Title and Game Over prompt text                           |
| `PROMPT_CLEARANCE_PX`   | `16`      | number | Minimum vertical clearance between prompt text and `BASE_BOTTOM_Y_PX` |
| `PROMPT_BAND_PLAYING`   | `"empty"` | enum   | No prompt text is drawn in the bottom band during `Playing`           |

The base platform occupies `y ∈ [880, 928]`, inside the bottom prompt band `y ∈ [880, 960]`. The
band is an overlay region: prompt text is drawn above the base platform and kept clear of it. The
prompt baseline at `y = 944` leaves 16 px of clearance below `BASE_BOTTOM_Y_PX = 928`. During
`Playing` the band is empty. Title, Game Over and Playing captures are inspected for prompt/base
clearance.

### 5.8 Debug overlay (development only)

| Decision                | Value                                                                                           | Type     | Usage                                                                                       |
| ----------------------- | ----------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------- |
| `DEBUG_OVERLAY_FONT`    | `"monospace"`                                                                                   | string   | System monospace stack                                                                      |
| `DEBUG_OVERLAY_SIZE_PX` | `12`                                                                                            | number   | Debug overlay text size                                                                     |
| `DEBUG_OVERLAY_ORIGIN`  | `[8, 8]`                                                                                        | number[] | Top-left corner of the debug overlay                                                        |
| `DEBUG_OVERLAY_FIELDS`  | `["state", "step", "score", "combo", "seed", "activeSlabX", "activeSlabWidth", "supportWidth"]` | string[] | Fields rendered by `renderDebugOverlay`                                                     |
| `DEBUG_OVERLAY_DEFAULT` | `false`                                                                                         | boolean  | Off by default; opt-in key or flag; excluded from release presentation and release captures |

---

## 6. Typography and Font Provenance

**Family**: Space Grotesk. **License**: SIL Open Font License 1.1 (OFL-1.1). **Designer**: Florian
Karsten. **Copyright**: "Copyright 2020 The Space Grotesk Project Authors
(https://github.com/floriankarsten/space-grotesk)".

Verified this session: `openrouter_web_search('Space Grotesk Google Fonts weights 300 400 500 600
700 variable font woff2 OFL.txt license file')` → `github.com/google/fonts/blob/main/ofl/spacegrotesk/METADATA.pb`
lists `license: "OFL"`, `designer: "Florian Karsten"`, a variable `wght` axis `300–700`, static
files `SpaceGrotesk-Regular.ttf`, `SpaceGrotesk-Medium.ttf`, `SpaceGrotesk-Light.ttf`,
`SpaceGrotesk-Bold.ttf`, and `OFL.txt`; Fontsource confirms `OFL-1.1` and weights 300–700.

### 6.1 Font files

| File                                        | Weight | Format      | Usage                                       |
| ------------------------------------------- | ------ | ----------- | ------------------------------------------- |
| `src/assets/fonts/SpaceGrotesk-Regular.ttf` | 400    | TTF, static | Controls legend, hints                      |
| `src/assets/fonts/SpaceGrotesk-Medium.ttf`  | 500    | TTF, static | Labels, best score, prompts                 |
| `src/assets/fonts/SpaceGrotesk-Bold.ttf`    | 700    | TTF, static | Title, score, milestone, Game Over heading  |
| `src/assets/fonts/OFL.txt`                  | —      | plain text  | License text, bundled beside the font files |

### 6.2 Typography primitives

| Decision              | Value             | Type   | Usage                                                   |
| --------------------- | ----------------- | ------ | ------------------------------------------------------- |
| `FONT_FAMILY`         | `"Space Grotesk"` | string | CSS font family for all UI and HUD text                 |
| `FONT_WEIGHT_REGULAR` | `400`             | number | Controls, hints                                         |
| `FONT_WEIGHT_MEDIUM`  | `500`             | number | Labels, best score, prompts                             |
| `FONT_WEIGHT_BOLD`    | `700`             | number | Title, score, milestone, Game Over heading              |
| `FONT_SIZE_SCORE`     | `48`              | number | Current score and run score                             |
| `FONT_SIZE_MILESTONE` | `28`              | number | Milestone message                                       |
| `FONT_SIZE_BODY`      | `24`              | number | Best score, combo state, controls, prompts              |
| `FONT_SIZE_HEADING`   | `36`              | number | Game Over heading                                       |
| `FONT_SIZE_MUTE_ICON` | `20`              | number | Mute state glyph                                        |
| `SCORE_NUMERALS`      | `"tabular"`       | enum   | `font-variant-numeric: tabular-nums` for score numerals |
| `DEBUG_FONT_FAMILY`   | `"monospace"`     | string | Debug overlay only                                      |

### 6.3 Provenance and license requirements

1. `src/assets/fonts/OFL.txt` is bundled beside the font files and shipped in the packaged
   application. The OFL requires the copyright notice and the license text to accompany every copy
   of the font; a link does not satisfy the condition.
2. `README.md` lists Space Grotesk with its license (SIL OFL 1.1), designer, copyright line and
   the `src/assets/fonts/` location, alongside the provenance entry for every other bundled
   non-code asset.
3. Every sprite, SFX and music file in `src/assets/` is original work authored for this project and
   is listed in the README provenance section. No third-party art, audio or font other than Space
   Grotesk is bundled.
4. The font files are not modified, renamed or re-licensed. No Reserved Font Name is used by a
   derivative because no derivative is produced.
5. `src/assets/README.md` (authored by the develop task owning `src/assets/**`) records the same
   provenance statement and the replacement guide for the tree in §4.7.

---

## 7. Implementation Handoff

| Consumer                  | Reads from this manifest                           | Produces                                           |
| ------------------------- | -------------------------------------------------- | -------------------------------------------------- |
| `src/render/palette.ts`   | §3 palette tokens and derived primitives           | Typed colour and layout constants                  |
| `src/render/sprites.ts`   | §4.1–§4.4 sprite paths, formats, sizes             | `loadSprites(basePath)` + procedural draw routines |
| `src/render/animation.ts` | §4.5 animation state catalogue                     | `AnimationState` timings and transitions           |
| `src/render/particles.ts` | §4.6 particle primitives                           | `ParticleSystem` pool and emit counts              |
| `src/render/hud.ts`       | §5.4 HUD hierarchy, §5.8 debug overlay             | `renderHud`, `renderDebugOverlay`                  |
| `src/render/screens.ts`   | §5.3 Title, §5.5 Game Over, §5.6 visibility matrix | `renderTitle`, `renderGameOver`                    |
| `src/render/canvas.ts`    | §5.1 bands, §5.2 z-order, §5.7 ADR-009/010         | Draw order and camera projection                   |
| `src/assets/README.md`    | §4.7 tree layout, §6.3 provenance                  | Asset tree documentation                           |
| `README.md`               | §1 direction record, §6.3 provenance               | Identity and provenance sections                   |

**Unresolved assumptions carried forward**: none. Every value in this manifest is a concrete
primitive. The SOW's provisional palette, sprite sizes, typography and layout coordinates are
confirmed unchanged; the only additions are the derived primitives (outline width, panel alpha,
animation timings, particle counts, prompt baseline and clearance) that the SOW left to the Phase 1
asset/UI direction pass. Those additions are authored defaults for this manifest and are recorded
here as the final values for M3.

---

## Completion Judgment

- Depth review passed: YES - every section carries concrete primitives that M3 can import without reopening a direction decision: the direction record names Aurora Slate as SELECTED and Stone Monolith and Confection as REJECTED with reasons (§1); all three directions are scored against all six SOW criteria - readability, screenshot quality, material feedback, animation potential, UI cohesion and audio fit (§2); the 16 SOW palette tokens plus derived primitives and the six non-negotiable slab readability rules are stated as checkable values (§3, §3.1); all 16 SOW sprite/effect families appear in SOW order with file path, PNG RGBA 8-bit format, logical and backing sizes, named animation states and quality constraints (§4.1-§4.4), backed by a 20-state animation catalogue with millisecond timings (§4.5), particle primitives (§4.6) and the asset tree with the ADR-012 resolution rule (§4.7); the UI manifest gives ranked Title, HUD and Game Over hierarchies with coordinates, sizes, weights and colours (§5.3-§5.5), a state-by-state visibility matrix (§5.6), and both recorded layout interpretations with their values - ADR-009 playfield band y in [240,720] applying only once camera tracking engages at level 8 with the pre-tracking regime near y = 880, and ADR-010 base platform y in [880,928] overlaying the bottom prompt band y in [880,960] with prompt baseline y = 944, 16 px clearance and the band empty during Playing (§5.7); typography records Space Grotesk weights 400/500/700, the four font files and the SIL OFL 1.1 provenance requirement (§6). No section is thin and no value is left as TBD.

Checked sections: §1 Direction Record, §2 Direction Evaluation (2.1-2.7), §3 Palette Tokens and §3.1 Slab readability rules, §4 Asset Manifest (4.1-4.7), §5 UI Manifest (5.1-5.8), §6 Typography and Font Provenance, §7 Implementation Handoff.

Limitations recorded honestly: this review is a document inspection of the manifest against `sow.md`; no sprite, font or UI asset exists yet, so no rendered capture or visual check was performed and none is claimed. The manifest is the artifact under review, not the product.
