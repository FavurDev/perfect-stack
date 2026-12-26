# Perfect Stack — Assets

This directory holds every non-code asset bundled with Perfect Stack: the original **Aurora Slate**
sprite set, the bundled **Space Grotesk** typography with its license, and the audio slots defined by
the audio direction manifest. It is the single source of truth for the asset tree, replacement rules,
original-work provenance and font licensing (resolves technical debt item `TD-007`).

**Locked manifests**

- `docs/asset-ui-manifest.md` — visual direction, palette tokens, sprite manifest, typography.
- `docs/audio-direction.md` — sound language, SFX and music formats.

---

## 1. Direction Identity

**Selected direction: `Aurora Slate`** — status **SELECTED**.

| Decision                   | Value                          |
| -------------------------- | ------------------------------ |
| `DIRECTION_ID`             | `Aurora Slate`                 |
| `DIRECTION_MATERIAL`       | `frosted glass and light`      |
| `DIRECTION_SKY`            | `deep indigo night sky`        |
| `DIRECTION_CUT_ACCENT`     | `warm amber`                   |
| `DIRECTION_PERFECT_ACCENT` | `cyan`                         |
| `REJECTED_DIRECTIONS`      | `Stone Monolith`, `Confection` |

Edge-lit frosted glass slabs stacked against a deep indigo night sky, with a warm amber cut face
and a cyan Perfect pulse. Every slab is a translucent pane with a bright top edge, an inner
refraction band and a crisp 2 px logical outline. A slice exposes a warm amber cut face that glows
briefly before the overhang falls away.

**Rejected directions** (recorded in `docs/asset-ui-manifest.md` §1–§2):

- **`Stone Monolith`** — low contrast between the active slab and settled slabs at 720×960; weak
  Perfect feedback because stone has no natural glow; heavy texture risks ambiguous slab edges.
- **`Confection`** — the pastel palette collides with score/HUD text contrast; the tone undercuts
  the precision-arcade feel; falling-overhang separation is hard to read against a light background.

---

## 2. Complete Asset Tree

The layout below is the verbatim tree from `docs/asset-ui-manifest.md` §4.7.

```text
src/assets/
├── README.md                 # tree layout + replacement guide (this file)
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

**Status by family**

| Family  | Files | Status                                   |
| ------- | ----- | ---------------------------------------- |
| sprites | 16    | Authored in Sprint 3 Task 1 (this task)  |
| fonts   | 4     | Bundled in Sprint 3 Task 1 (this task)   |
| sfx     | 10    | Authored in Sprint 3 Task 3 (audio task) |
| music   | 5     | Authored in Sprint 3 Task 3 (audio task) |

---

## 3. Resolution and Packaging Contract (ADR-012)

Every path in the tree above resolves from the **injected resource root**, never `process.cwd()`:

- **Packaged application** — `process.resourcesPath`. `electron-builder.yml` copies `src/assets/**/*`
  to the packaged `resources/assets` directory.
- **Development** — `app.getAppPath()`.

**Fail-visible behavior**: a missing required manifest asset raises `AssetLoadError` naming the
logical asset. There is no silent fallback sprite and no silent audio skip — a missing asset is a
visible failure, never a degraded render.

---

## 4. Replacement Rules

### 4.1 Sprites (`src/assets/sprites/`)

**Format**: PNG, RGBA, 8-bit per channel, straight (un-premultiplied) alpha, sRGB.

| #   | File                     | Logical size | Backing size | Key visual constraints                                                  |
| --- | ------------------------ | ------------ | ------------ | ----------------------------------------------------------------------- |
| 1   | `slab-active.png`        | 240×48       | 480×96       | `SLAB_ACTIVE` fill, `SLAB_ACTIVE_EDGE` 2 px outline, top-edge highlight |
| 2   | `slab-settled.png`       | 240×48       | 480×96       | `SLAB_FILL` body, `SLAB_EDGE` 2 px outline, inner refraction band       |
| 3   | `cut-face.png`           | 8×48         | 16×96        | `CUT_FACE` core with `CUT_FACE_GLOW` edge, 4 px logical width           |
| 4   | `overhang.png`           | 240×48       | 480×96       | Settled material, no outline on the cut side, detaches with a 2 px gap  |
| 5   | `base.png`               | 300×48       | 600×96       | `SLAB_FILL` body, `SLAB_EDGE` outline, grounded shadow                  |
| 6   | `bg-sky.png`             | 720×960      | 720×960      | `BG_DEEP` → `BG_MID` vertical gradient with subtle grain, fully opaque  |
| 7   | `bg-ridge-far.png`       | 720×960      | 720×960      | `BG_RIDGE` silhouettes, low contrast, tileable horizontally             |
| 8   | `bg-motes.png`           | 720×960      | 720×960      | Light motes, tileable, parallax 0.5× tower scroll                       |
| 9   | `particle-placement.png` | 16×16        | 16×16        | Soft white-cyan dot, additive                                           |
| 10  | `fx-perfect.png`         | 256×256      | 256×256      | `PERFECT` ring + radial glow, additive                                  |
| 11  | `fx-milestone.png`       | 256×256      | 256×256      | `COMBO_MILESTONE` burst                                                 |
| 12  | `fx-miss.png`            | 256×256      | 256×256      | `MISS` shard burst                                                      |
| 13  | `title-logo.png`         | 560×220      | 1120×440     | Aurora Slate wordmark with glass slab motif                             |
| 14  | `hud-frame.png`          | 720×96       | 1440×192     | Subtle top band, no opaque block over the playfield                     |
| 15  | `panel-gameover.png`     | 560×420      | 1120×840     | `PANEL_FILL` at 90 % alpha, 2 px `SLAB_EDGE` border                     |
| 16  | `new-best.png`           | 360×96       | 720×192      | `NEW_BEST` badge and text treatment                                     |

**Non-negotiable slab readability rules (R1–R6)**

- **R1** — Every slab carries a crisp 2 px logical (4 px backing) outline.
- **R2** — `SLAB_ACTIVE` is exclusive to the moving slab; settled slabs never use it.
- **R3** — Slab left and right vertical edges are full-height and unmistakable.
- **R4** — The exposed cut face is 4 px logical (8 px backing) wide in warm amber.
- **R5** — The falling overhang detaches with a 2 px gap and has no outline on its cut side.
- **R6** — Glow is additive and drawn strictly outside the outline; the authoritative edge stays
  crisp.

**Tileability and alpha/bounds rules**

- `bg-ridge-far.png` is horizontally tileable (period 720 px); `bg-motes.png` is toroidally tileable
  so parallax scroll never shows a seam.
- `bg-sky.png` is fully opaque (alpha 255 on every pixel).
- Every other sprite has a transparent surround with glow decaying to alpha 0 before the canvas
  edge — no opaque bounding boxes and no clipped subjects.
- `slab-active.png` and `slab-settled.png` share identical inset margins so the active → settled
  swap has zero visual jump.

**Replacing a sprite**: keep the exact filename, backing dimensions, RGBA 8-bit straight-alpha
format, palette tokens and the rules above. Do not introduce third-party or copied art.

### 4.2 SFX (`src/assets/sfx/`)

**Format**: WAV, 44.1 kHz, mono, 16-bit PCM, peak-normalized to −3 dBFS, onset ≤ 20 ms, matching the
durations in `docs/audio-direction.md` §2 and the Aurora Slate glass-and-light sound language.

**Replacing an SFX**: keep the filename, format, duration and onset constraints; the sound must
remain original work authored for this project.

### 4.3 Music (`src/assets/music/`)

**Format**: OGG Vorbis, 44.1 kHz, stereo, 96 BPM, D minor.

- The three gameplay stems (`gameplay-loop.ogg`, `gameplay-percussion.ogg`,
  `gameplay-harmonic.ogg`) share identical length (60–120 s) and a phase-locked bar grid.
- `title-loop.ogg` is a 20–45 s seamless loop.
- `gameover.ogg` is a 3–8 s one-shot.

**Replacing a music stem**: preserve the format, tempo, key, stem length and phase-locked grid so
the stems stay mixable.

### 4.4 Fonts (`src/assets/fonts/`)

Static TTF weights 400 / 500 / 700 plus `OFL.txt`. The font files are **not modified, renamed or
re-licensed**. Any replacement typeface must remain bundled with its full license text and satisfy
`docs/asset-ui-manifest.md` §6.

---

## 5. Original-Work Provenance and Font Licensing

Every sprite, SFX and music file in `src/assets/` is **original work authored specifically for
Perfect Stack**. No third-party art or audio is bundled, and no protected or copied assets are
permitted. The 16 sprites were produced by deterministic procedural RGBA generation following
`docs/asset-ui-manifest.md`.

**Space Grotesk** (the only third-party asset bundled):

| Field               | Value                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------- |
| Family              | Space Grotesk                                                                                      |
| License             | SIL Open Font License 1.1 (OFL-1.1)                                                                |
| Designer            | Florian Karsten                                                                                    |
| Copyright           | Copyright 2020 The Space Grotesk Project Authors (https://github.com/floriankarsten/space-grotesk) |
| Location            | `src/assets/fonts/` (accompanied by unmodified `src/assets/fonts/OFL.txt`)                         |
| Modification status | Unmodified static TTF files; no Reserved Font Name used by a derivative                            |

The OFL requires the copyright notice and the license text to accompany every copy of the font; a
link does not satisfy the condition, so `OFL.txt` ships beside the font files in the packaged
application.
