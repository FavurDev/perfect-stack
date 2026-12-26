# Perfect Stack

A deterministic one-button precision stacking arcade game for Windows desktop, built with TypeScript and Electron. Drop each moving slab onto the tower, keep as much width as you can, and chase Perfect placements and combo milestones.

## Prerequisites

- **Node.js 24.x** — `package.json` declares `engines.node: ">=24.0.0 <25.0.0"`. Verified on the host with `node --version` → `v24.19.0`.
- **npm** — bundled with Node 24; verified on the host with `npm --version` → `11.14.1`.
- **Windows 11 x64** — the host platform for the development launch, the test suite and the packaged Windows artifacts.

No native compilation toolchain is required: all dependencies are pure JavaScript/TypeScript.

## Setup

Install the locked dependency tree from the committed lockfile:

```bash
npm ci
```

`npm ci` is the canonical install command. It reproduces the exact dependency tree recorded in `package-lock.json` and never modifies the lockfile. Use `npm install` only when intentionally changing dependencies (it regenerates the lockfile).

## Canonical Commands

| Command                 | What it does                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------ |
| `npm ci`                | Install the locked dependency tree from `package-lock.json`                                            |
| `npm run format:check`  | Verify Prettier formatting across the tree (`prettier --check .`)                                      |
| `npm run lint`          | Type-aware ESLint over `src` and `tests` (`eslint src tests`)                                          |
| `npm run typecheck`     | Strict TypeScript check without emitting (`tsc --noEmit`)                                              |
| `npm test`              | Run the Vitest suite once, non-interactively (`vitest run`)                                            |
| `npm run test:coverage` | Run Vitest with the v8 coverage report (`vitest run --coverage`)                                       |
| `npm run build`         | Compile `src/` to `dist/` and bundle the renderer (`tsc -p tsconfig.build.json && vite build`)         |
| `npm run dist`          | Build then package the Windows desktop app (`npm run build && electron-builder`, output in `release/`) |

Additional helper scripts:

| Command          | What it does                                              |
| ---------------- | --------------------------------------------------------- |
| `npm run dev`    | Build and launch Electron (`npm run build && electron .`) |
| `npm run format` | Apply Prettier formatting (`prettier --write .`)          |

The `lint` script is scoped to `eslint src tests` (Sprint 3 Task 2, TD-013): a whole-tree `eslint .` exits 1 on the gitignored private runtime directory in this workspace, so the canonical command names the two source roots explicitly.

## Running the Application

- **Development launch:** `npm run dev` builds the project and then launches Electron (`npm run build && electron .`). The window is titled `Favur - Perfect Stack`, has an exact 720×960 logical drawable area, and is non-resizable.
- **Isolated per-user data:** pass `--user-data-dir=<path>` through to Electron, for example `npm run dev -- --user-data-dir=C:\temp\perfect-stack-run1`, to launch against a dedicated temporary data directory without touching the host `%APPDATA%` profile.
- **Demo Mode launch:** `npm run dev -- --user-data-dir=C:\temp\perfect-stack-demo --demo --demo-miss-at=20 --demo-loop` (see [Demo Mode](#demo-mode)).
- **Packaged launch:** run `release/PerfectStack-portable.exe` directly, or install `release/PerfectStack-Setup-0.1.0.exe` (see [Packaging](#packaging)).
- **Debug overlay:** the renderer enables its debug overlay when the page URL carries `?debug=1` (`src/renderer.ts`); normal launches do not set it.

## Controls

| Input                 | Action                                                               |
| --------------------- | -------------------------------------------------------------------- |
| `SPACE` or Left-Click | Start the run (from Title) or place the active slab (during Playing) |
| `R`                   | Restart the run (from Game Over)                                     |
| `M`                   | Toggle mute state                                                    |
| `D`                   | Toggle Demo Mode on or off (does not restart the current run)        |
| `Escape`              | Quit the application                                                 |

## Demo Mode

Demo Mode is a deterministic, geometry-driven autonomous player that demonstrates real gameplay through the same validated `GameCommand` dispatcher as physical input. It never mutates simulation state directly and never writes the normal-player `bests.json`.

Launch flags (passed to Electron after `.`):

| Flag                     | Effect                                                                                         |
| ------------------------ | ---------------------------------------------------------------------------------------------- |
| `--demo`                 | Start in Demo Mode (implies `--demo-loop` unless overridden)                                   |
| `--demo=true`/`false`    | Explicitly enable or disable Demo Mode                                                         |
| `--demo-miss-at=<level>` | Level at which the demo performs its deliberate complete miss (positive integer, default `20`) |
| `--demo-loop`            | Restart automatically after Game Over (default when `--demo` is set)                           |
| `--no-demo-loop`         | Stop after the first Game Over instead of restarting                                           |
| `--demo-loop=false`      | Equivalent to `--no-demo-loop`                                                                 |

Example:

```bash
npm run dev -- --user-data-dir=C:\temp\perfect-stack-demo --demo --demo-miss-at=20 --demo-loop
```

- **Placement schedule:** the demo aims for an ordinary slice at levels 1, 5 and 11, Perfect streaks otherwise, an ordinary slice every fourth level from level 12, and a deliberate complete miss at or beyond `missAtLevel`. When the support width is at or below 60 px it only attempts Perfect placements to preserve width.
- **Runtime toggle:** press `D` during play to enable or disable Demo Mode. Disabling drops pending demo commands without restarting the current run, returning control to physical input.
- **Persistence isolation:** a `--demo` launch injects the no-write persistence port, and any run touched by a demo-origin command never updates normal-player bests (ADR-008). A fresh normal run started afterward saves normally.
- **Invalid options:** malformed `--demo-miss-at` / `--demo-loop` values or an unreachable level-1 miss fail startup with `InvalidConfigError` before a run begins.

## Persistence

- **Location:** best score and best combo are stored per user at `<Electron userData>/bests.json` (resolved from `app.getPath('userData')`). The file is never written to the repository, `release/`, or the install directory.
- **Schema:** version 1 JSON record `{ "version": 1, "bestScore": <int>, "bestCombo": <int> }`. Writes are atomic: a same-directory temporary file is opened with `wx`, written, `fsync`ed, closed, and renamed over the target, so a crash never leaves a half-written record.
- **Failure behavior (PER-001):** missing, empty, corrupt, schema-incompatible, or unwritable storage is absorbed silently. Loads fall back to zero defaults (`bestScore: 0, bestCombo: 0`) and failed saves return `false`; the window still starts and gameplay continues without surfacing a storage error to the player. At most one `PER-001` warning is logged per operation type.
- **Sandbox boundary:** the renderer runs with `sandbox: true`, `contextIsolation: true`, and `nodeIntegration: false`. All filesystem access happens in the Electron main process and crosses the preload bridge synchronously (`shell:persistence-load` / `shell:persistence-save`), so the first Title frame shows loaded bests without async flicker.
- **Demo isolation:** a no-write persistence port (`createNoWritePersistencePort`) reads existing bests for display but never modifies the normal-player `bests.json`.

## Architecture

Perfect Stack is a TypeScript/Electron desktop application with a pure, headless simulation core and a thin presentation shell. The dependency direction is one-way: the simulation core imports nothing from render, audio, input, demo, persistence or Electron (enforced by `tests/importGraph.test.ts`).

| Layer            | Modules                                     | Responsibility                                                                                                                                                                                                                                          |
| ---------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Simulation core  | `src/simulation/**` (11 modules)            | Pure deterministic state machine: constants, slab motion, interval geometry, Perfect/combo, score, difficulty, camera, FSM, run orchestration, replay simulation. No DOM, Canvas, Web Audio, filesystem, logger or wall-clock access.                   |
| Persistence      | `src/persistence/bestScore.ts`, `replay.ts` | Versioned atomic bests store and validated replay records; headless, injected filesystem seam.                                                                                                                                                          |
| Shell            | `src/main.ts`, `src/preload.ts`             | Electron main process: the fixed 720×960 window, narrow IPC handlers, per-user `bests.json`, structured Pino logs, WIN-001 fail-fast startup. The sandboxed preload exposes `window.shellBridge` (quit, mute, synchronous persistence, launch options). |
| Composition root | `src/renderer.ts`                           | Builds the single validated `GameCommand` dispatcher, the persistence adapter, the presentation session, the input adapter and the Demo Mode lifecycle manager.                                                                                         |
| Input            | `src/input/input.ts`                        | Physical keyboard/pointer adapter mapping SPACE, left-click, R, M, D and Escape to `GameCommand` values.                                                                                                                                                |
| Presentation     | `src/render/**` (7 modules)                 | Aurora Slate Canvas 2D renderer: palette, sprite atlas, animation, particles, HUD, Title/Game Over screens, bounded fixed-step clock (`canvas.ts`).                                                                                                     |
| Audio            | `src/audio/**` (3 modules)                  | Fail-safe SFX and music adapters over Web Audio; missing hardware degrades to silent no-ops.                                                                                                                                                            |
| Demo             | `src/demo/demoController.ts`                | Deterministic autonomous player emitting ordinary `GameCommand` values through the shared dispatcher.                                                                                                                                                   |
| Logging          | `src/logging.ts`                            | Project-owned logger seam (Pino in main, loglevel in renderer).                                                                                                                                                                                         |

All gameplay commands — physical input and Demo Mode alike — pass through one validated dispatcher (`createCommandDispatcher` in `src/renderer.ts`), which owns the authoritative `RunState` and rejects invalid commands with a typed reason.

## Coordinate Model

All gameplay geometry is in logical pixels on the fixed 720×960 portrait playfield (`WINDOW_WIDTH_PX = 720`, `WINDOW_HEIGHT_PX = 960`). X increases to the right, Y increases downward. Every slab is an axis-aligned horizontal interval `[centerX − width/2, centerX + width/2]` with a fixed height of 48 px.

| Constant                                             | Value     | Meaning                                              |
| ---------------------------------------------------- | --------- | ---------------------------------------------------- |
| `BASE_WIDTH_PX`                                      | 300       | Foundation slab width                                |
| `BASE_CENTER_X_PX`                                   | 360       | Foundation slab center on the playfield axis         |
| `SLAB_WIDTH_PX`                                      | 240       | Initial moving slab width                            |
| `SLAB_HEIGHT_PX`                                     | 48        | Slab height                                          |
| `TRAVEL_MIN_X` / `TRAVEL_MAX_X`                      | 120 / 600 | Inclusive horizontal center range of a moving slab   |
| `BASE_TOP_Y_PX` / `BASE_BOTTOM_Y_PX`                 | 880 / 928 | Base slab top and bottom screen Y                    |
| `PLAYFIELD_BAND_TOP_PX` / `PLAYFIELD_BAND_BOTTOM_PX` | 240 / 720 | Playfield band                                       |
| `CAMERA_TRACK_THRESHOLD_LEVEL`                       | 8         | Tower height at which upward camera tracking engages |
| `TRACKED_SUPPORT_TOP_Y_PX`                           | 720       | Screen Y of the support top once tracking engages    |
| `PROMPT_BAND_TOP_PX` / `PROMPT_BAND_BOTTOM_PX`       | 880 / 960 | Bottom prompt overlay band                           |
| `PROMPT_BASELINE_Y_PX`                               | 944       | Prompt text baseline                                 |
| `OVERHANG_LIFETIME_MS`                               | 900       | Cosmetic falling-overhang lifetime                   |
| `MAX_TRANSIENT_OBJECTS`                              | 32        | Cap on simultaneous cosmetic transients              |
| `NUMERIC_EPSILON`                                    | 1e-6      | Conservation and outcome-comparison tolerance        |

The camera is presentation-only: it shifts the rendered tower upward once the tower passes level 8, but never changes authoritative geometry.

## Timestep

The simulation advances in fixed steps of `SIM_TIMESTEP_MS = 16.6667` ms (approximately 60 Hz). The renderer's fixed-step clock (`createFixedStepClock` in `src/render/canvas.ts`) converts wall-clock frame deltas into a bounded number of fixed steps:

- A single frame delta is clamped to `MAX_FRAME_DELTA_MS = 100` ms.
- At most `MAX_CATCHUP_STEPS = 5` fixed steps run per rendered frame; any remainder is dropped and reported in `droppedMs`.
- Render delta is never used as gameplay delta; the renderer exposes a presentation-only `interpolationAlpha` in `[0, 1)`.

Because the simulation is a pure function of `(seed, config, placement steps)`, identical inputs always produce identical results.

## Input Semantics

The physical input adapter (`src/input/input.ts`) maps events to `GameCommand` values:

- `SPACE` emits `start` on `Title` and `place` otherwise.
- Primary left-click (`mousedown` with `button === 0` only, never `click`) emits `start` on `Title` and `place` otherwise.
- `R` emits `restart`, `M` emits `toggleMute`, `Escape` emits `quit`, `D` toggles Demo Mode.
- One physical action produces at most one command: OS key-repeat (`event.repeat`) and a per-key hold latch (cleared on `keyup` and window `blur`) suppress duplicates, and mouse input listens only to `mousedown`.
- Commands are validated by the dispatcher: a `place` while not `Playing`, a `restart` while not `GameOver`, or a `start` while not `Title` is rejected with a typed reason and changes nothing.

## Contact Semantics

Placement resolves the horizontal intersection of the stationary support slab and the moving slab (`computeOverlap` in `src/simulation/geometry.ts`):

- `overlapLeft = max(supportLeft, movingLeft)`, `overlapRight = min(supportRight, movingRight)`.
- `overlapWidth = overlapRight − overlapLeft`; `survivingCenterX = (overlapLeft + overlapRight) / 2`.
- `leftOverhang = max(0, supportLeft − movingLeft)`, `rightOverhang = max(0, movingRight − supportRight)`, `overhangWidth = leftOverhang + rightOverhang`.
- **Miss:** `overlapWidth <= 0` (tangent contact or no overlap) is a complete miss. A miss ends the run in `GameOver` and scores nothing.
- **Success:** any strictly positive overlap survives as the new support slab with width `overlapWidth` and center `survivingCenterX`; the overhang detaches as a cosmetic falling piece (900 ms lifetime) and is not part of the tower.
- **Conservation:** `overlapWidth + overhangWidth` must equal the incoming moving width within `NUMERIC_EPSILON`; `assertConservation` throws `GeometryInvariantError` otherwise.

## Perfect and Combo

- **Perfect:** a non-miss placement whose center offset `|moving.centerX − support.centerX|` is within the inclusive `PERFECT_TOLERANCE_PX = 4` px threshold (`isPerfect` in `src/simulation/perfect.ts`). Perfect is evaluated only after a non-miss is established, so a large tolerance can never rescue a tangent or complete miss. Ordinary successes use true overlap with no hidden snapping.
- **Score:** `+1` for a `success` or `perfect` placement, `+0` for a `miss` (`scorePlacement` in `src/simulation/score.ts`). The score always equals the count of scored placed slabs.
- **Combo:** a `perfect` increments the combo and updates the run-best combo; a `success` or `miss` resets the combo to 0 while preserving the run-best combo (`applyCombo` in `src/simulation/perfect.ts`).
- **Milestones:** `COMBO_MILESTONES = [3, 5, 10]`. A milestone fires exactly when the new combo equals a configured milestone value, driving the one-shot milestone burst and sting.

## Difficulty

Difficulty is a deterministic, clamped function of the run level (`src/simulation/difficulty.ts`); nothing reads FPS, wall clock or random device state.

- **Slab speed:** `min(INITIAL_SLAB_SPEED_PX_PER_STEP + level × SPEED_INCREMENT_PER_LEVEL, MAX_SLAB_SPEED_PX_PER_STEP)` = `min(4 + 0.35 × level, 12)` px per fixed step.
- **Parallax intensity (presentation-only):** `min(1, level / 20)`.
- **Material tier (presentation-only):** 0 for levels 0–4, 1 for 5–9, 2 for 10–19, 3 for 20+.
- **Camera tracking:** engages at `CAMERA_TRACK_THRESHOLD_LEVEL = 8`.

## Worked Examples

### Appendix A — Worked geometry example

Using the implementation's actual coordinate convention (`computeOverlap` in `src/simulation/geometry.ts`, asserted by `tests/geometry.test.ts`):

```text
support: centerX = 100, width = 80  -> interval [60, 140]
moving:  centerX = 115, width = 80  -> interval [75, 155]

result:
  overlapLeft       = 75
  overlapRight      = 140
  overlapWidth      = 65
  survivingCenterX  = 107.5
  leftOverhang      = 0
  rightOverhang     = 15
  overhangWidth     = 15
  isMiss            = false
```

### Appendix B — Worked determinism example

A recorded run from `tests/determinism.test.ts` (`simulate(seed, placementSteps, DEFAULT_SIM_CONFIG)`):

```text
seed:            424242
placementSteps:  [30, 80, 121, 171, 207, 247, 248]
finalScore:      6
bestCombo:       3
deathStep:       248
comboSequence:   [0, 0, 1, 2, 3, 0, 0]
supportWidths:   [300, 160.5, 85.75, 85.75, 85.75, 85.75, 57.375]
supportCenters:  [360, 290.25, 327.625, 327.625, 327.625, 327.625, 341.8125]
configVersion:   1.0.0
```

A fresh simulation with the same seed, configuration and placement steps reproduces this observable result exactly; the replay record round-trips through `serializeReplayRecord`/`deserializeRun`/`replay` to the same summary.

## Art and Audio Identity

**Selected direction: `Aurora Slate`** — edge-lit frosted glass slabs stacked against a deep indigo night sky, with a warm amber cut face and a cyan Perfect pulse. Every slab is a translucent pane with a bright top edge, an inner refraction band and a crisp 2 px logical outline; a slice exposes a warm amber cut face that glows briefly before the overhang falls away.

**Rejected directions** (recorded in `docs/asset-ui-manifest.md` §1–§2): `Stone Monolith` (low active/settled contrast, no natural glow for Perfect feedback, ambiguous edges) and `Confection` (pastel palette collides with HUD contrast, undercuts the precision-arcade tone, poor overhang separation on a light field).

**Audio direction** (`docs/audio-direction.md`): a glass-and-light sound language — ten SFX events (WAV, 44.1 kHz mono 16-bit PCM) and five music cues (OGG Vorbis, 44.1 kHz stereo, 96 BPM, D minor). The three gameplay stems (`gameplay-loop`, `gameplay-percussion`, `gameplay-harmonic`) start at one identical `startTime` and loop forever; the percussion layer enters at tower level 3 and the harmonic layer at level 6, and combo milestones 3, 5 and 10 trigger a one-shot sting. Audio is a strictly one-way, fail-safe presentation adapter: missing hardware degrades to silent no-ops and never affects gameplay.

## Asset Provenance and Licensing

- **Sprites and UI art** (`src/assets/sprites/*.png` — 16 files): original work authored for Perfect Stack via deterministic procedural RGBA generation following `docs/asset-ui-manifest.md`. No third-party or protected art is bundled.
- **Typography** (`src/assets/fonts/`): **Space Grotesk** (Regular 400, Medium 500, Bold 700), unmodified static TTF binaries licensed under **SIL Open Font License 1.1 (OFL-1.1)**. Designer: Florian Karsten. Copyright: "Copyright 2020 The Space Grotesk Project Authors (https://github.com/floriankarsten/space-grotesk)". Accompanied by `src/assets/fonts/OFL.txt`, which ships beside the font files in the packaged application.
- **SFX** (`src/assets/sfx/*.wav` — 10 files): original Aurora Slate sound effects authored for this project (`placement`, `perfect`, `slice`, `overhang-fall`, `combo-milestone`, `miss`, `game-over`, `ui-start`, `ui-restart`, `mute-toggle`).
- **Music** (`src/assets/music/*.ogg` — 5 files): original Aurora Slate cues authored for this project (`gameplay-loop`, `gameplay-percussion`, `gameplay-harmonic`, `title-loop`, `gameover`).
- **Full asset tree, replacement rules and licensing**: see `src/assets/README.md`.

Assets resolve from the injected resource root, never `process.cwd()` (ADR-012): `process.resourcesPath` in the packaged application (`electron-builder.yml` copies `src/assets/**/*` to `resources/assets`) and `app.getAppPath()` in development. A missing required asset raises `AssetLoadError` naming the logical asset and paints a visible `ASSET LOAD FAILED` notice — there is no silent fallback sprite or silent audio skip.

## Project Layout

```text
.
├── src/
│   ├── main.ts              # Electron main-process entry (window, IPC, lifecycle, per-user persistence)
│   ├── preload.ts           # Context-isolated preload bridge (quit, mute, synchronous persistence, launch options)
│   ├── renderer.ts          # Renderer composition root (dispatcher, persistence adapter, presentation session, demo lifecycle)
│   ├── index.html           # Renderer HTML shell loaded by the main process
│   ├── logging.ts           # Project-owned logger seam
│   ├── spike-bridge.ts      # Spike-only diagnostic bridge (excluded from release presentation)
│   ├── simulation/          # Pure deterministic simulation core (11 modules: constants, types, slab, geometry, perfect, score, difficulty, camera, fsm, run, index)
│   ├── persistence/
│   │   ├── bestScore.ts     # Atomic per-user best-score/best-combo store and persistence ports
│   │   └── replay.ts        # Deterministic replay records and replay-backed mini-run behavior
│   ├── render/
│   │   ├── canvas.ts        # Bounded fixed-step clock and Aurora Slate Canvas 2D renderer
│   │   ├── palette.ts       # Aurora Slate palette tokens
│   │   ├── sprites.ts       # Sprite atlas loading and font loading
│   │   ├── animation.ts     # Placement, slice, Perfect and milestone animation
│   │   ├── particles.ts     # Bounded cosmetic particle system
│   │   ├── hud.ts           # HUD band (score, BEST, combo badge, DEMO marker, AUDIO readout)
│   │   └── screens.ts       # Title and Game Over screens
│   ├── audio/
│   │   ├── types.ts         # Shared audio adapter types and Web Audio helpers
│   │   ├── sfx.ts           # Ten-event SFX manifest, validator and gain-staged player
│   │   └── music.ts         # Five-cue music manifest, validator and reactive layer player
│   ├── demo/
│   │   └── demoController.ts # Deterministic autonomous Demo Mode controller and launch-flag parser
│   ├── input/
│   │   └── input.ts         # Physical SPACE / left-click / R / M / D / Escape input adapter
│   └── assets/              # Original Aurora Slate sprites, SFX, music, bundled Space Grotesk fonts + OFL.txt, and asset README
├── tests/                   # Vitest suites (21 files, tests/**/*.test.ts)
├── docs/                    # Design and validation records: asset-ui-manifest.md, audio-direction.md, simulation-spikes.md, ci-validation.md, packaged-play-validation.md, readme-command-verification.md
├── visual-proof/            # Retained captures 01–13 and 17-packaged-showcase.png, manifest (README.md), packaging-spike.log
├── dist/                    # TypeScript + Vite build output (gitignored)
├── release/                 # electron-builder packaging output (gitignored)
├── .github/workflows/ci.yml # Windows GitHub Actions workflow
├── package.json             # Manifest, scripts and dependency ranges
├── package-lock.json        # Locked dependency tree
├── tsconfig.json            # Strict typecheck project (src + tests + config)
├── tsconfig.build.json      # Build project (src only → dist)
├── vite.config.ts           # Vite renderer bundle configuration
├── vitest.config.ts         # Vitest Node configuration and coverage thresholds
├── eslint.config.js         # Flat ESLint config (type-aware, strictTypeChecked)
├── .prettierrc              # Prettier formatting rules
├── .prettierignore          # Paths excluded from formatting checks
└── electron-builder.yml     # Windows packaging configuration
```

## Toolchain Configuration

- **TypeScript** — `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters`. The package is CommonJS (no `"type": "module"`), so `module: NodeNext` emits CommonJS for the Electron main process.
- **Vitest** — `environment: 'node'`, `watch: false`, `include: ['tests/**/*.test.ts']`. Coverage uses the v8 provider over exactly `src/simulation/**` and `src/persistence/**` with 100% thresholds for statements, branches, functions and lines, reported to `coverage/` (`text`, `json-summary`, `html`).
- **ESLint** — flat config applying `@eslint/js` recommended and `typescript-eslint` `strictTypeChecked` to `**/*.ts` with `parserOptions.projectService: true`, Node globals, and `eslint-config-prettier` last. The `lint` script runs `eslint src tests`.
- **Prettier** — 100-column width, single quotes, semicolons, trailing commas, LF line endings. `node_modules/`, `dist/`, `release/`, `coverage/`, `visual-proof/`, `package-lock.json`, `sow.md`, `spec.md`, `tmp/` and `verification/` are excluded via `.prettierignore`.
- **electron-builder** — Windows x64 `portable` and `nsis` targets, output to `release/`. The portable artifact is `release/PerfectStack-portable.exe`; the installer is `release/PerfectStack-Setup-${version}.exe` (here `release/PerfectStack-Setup-0.1.0.exe`), with `oneClick: false`, `perMachine: false` and `allowToChangeInstallationDirectory: true`. `src/assets` is copied to the packaged `resources/assets` directory.

## Validation and Tests

The automated suite is headless, deterministic and non-interactive: `npm test` runs `vitest run` in the Node environment with no window, display or audio device. It covers 21 test files and 261 tests:

| Suite                                  | Covers                                                                                   |
| -------------------------------------- | ---------------------------------------------------------------------------------------- |
| `tests/motion.test.ts`                 | Slab motion, travel bounds and direction                                                 |
| `tests/geometry.test.ts`               | Overlap, overhang, tangent-as-miss, conservation, Appendix A example                     |
| `tests/placementOrdering.test.ts`      | Placement ordering and rejection rules                                                   |
| `tests/perfectCombo.test.ts`           | Perfect tolerance, combo, milestones                                                     |
| `tests/scoreDifficulty.test.ts`        | Scoring invariant, speed/difficulty derivation                                           |
| `tests/cameraIndependence.test.ts`     | Camera is presentation-only                                                              |
| `tests/fsmRestart.test.ts`             | FSM lifecycle, restart cleanup, no leaks                                                 |
| `tests/persistence.test.ts`            | Versioned atomic bests store, failure absorption                                         |
| `tests/persistenceIntegration.test.ts` | Main/preload/renderer persistence wiring headlessly                                      |
| `tests/determinism.test.ts`            | Replay equality, Appendix B example, replay records                                      |
| `tests/miniRun.test.ts`                | End-to-end deterministic mini-run (start → Perfect/combo → miss → persistence → restart) |
| `tests/importGraph.test.ts`            | Simulation/persistence import isolation guard                                            |
| `tests/clock.test.ts`                  | Bounded fixed-step clock                                                                 |
| `tests/commandDispatch.test.ts`        | Validated command dispatcher                                                             |
| `tests/input.test.ts`                  | Physical input adapter semantics                                                         |
| `tests/renderLifecycle.test.ts`        | Renderer lifecycle bounds                                                                |
| `tests/renderPresentation.test.ts`     | Aurora Slate presentation and UI layout                                                  |
| `tests/audioAdapters.test.ts`          | SFX and music adapters, fail-safe behavior                                               |
| `tests/assetAudio.test.ts`             | Asset/audio manifest and asset validity                                                  |
| `tests/demoController.test.ts`         | Demo Mode controller and launch flags                                                    |
| `tests/demoPersistence.test.ts`        | Demo Mode persistence isolation                                                          |

Coverage is measured over exactly `src/simulation/**` and `src/persistence/**` (13 files) with 100% thresholds for statements, branches, functions and lines; `src/simulation/index.ts` and `src/simulation/types.ts` are type-only/re-export modules with zero executable statements.

## Recorded Validation Results

Measured on the finished tree on 2026-12-26 (Sprint 4 Task 3, `docs/ci-validation.md`):

| Command                 | Exit | Result                                                                                                                           |
| ----------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci`                | 0    | Installed from `package-lock.json` (424 packages)                                                                                |
| `npm run format:check`  | 0    | Prettier check clean across the tree (including `.github/workflows/ci.yml`)                                                      |
| `npm run lint`          | 0    | `eslint src tests` — clean (scoped script per TD-013)                                                                            |
| `npm run typecheck`     | 0    | `tsc --noEmit` — no errors                                                                                                       |
| `npm test`              | 0    | `vitest run` — 21 test files, 261 tests passed, noninteractive                                                                   |
| `npm run test:coverage` | 0    | 21 test files, 261 tests passed; 100% statements (614/614), branches (391/391), functions (79/79), lines (613/613) over 13 files |
| `npm run build`         | 0    | `tsc -p tsconfig.build.json && vite build` emitted `dist/`                                                                       |

Every command documented in this README has an observed result recorded in `docs/readme-command-verification.md`, with its date, evidence reference and limitation.

## Visual Proof

`visual-proof/` holds the retained real-window captures and the manifest `visual-proof/README.md` (seventeen-item SOW proof mapping, per-capture application state, input sequence, seed, score/combo, intermediate/final status, and the shipped art/audio/UI manifest):

- `01-gui-window-spike.png` — Sprint 1 GUI spike (intermediate)
- `02-first-light.png` — Sprint 2 first light (intermediate), plus supplementary `02-first-light-before.png` and `02-first-light-after-start.png`
- `03-title-aurora.png` — finished Aurora Slate Title
- `04-ordinary-placement.png` — ordinary placement
- `05-left-slice.png` — left-side slice
- `06-right-slice-overhang.png` — right-side slice with falling overhang
- `07-perfect-combo.png` — Perfect placement with combo milestone
- `08-tall-tower.png` — tall tower with camera tracking
- `09-game-over-new-best.png` — Game Over with New Best badge
- `10-restart.png` — clean run after restart
- `11-slab-material.png` — final slab/material showcase
- `12-background-environment.png` — final background/environment showcase
- `13-hud-ui.png` — final HUD/UI showcase
- `17-packaged-showcase.png` — final polished gameplay showcase from the packaged Windows portable build launched outside the repository
- `packaging-spike.log` — Sprint 1 packaging spike log

## CI

`.github/workflows/ci.yml` defines one job, `windows` (name `Windows Node 24 validation`), on `windows-latest` with Node `24.x` (`actions/setup-node@v4`, `cache: npm`) and `CI: 'true'` at job level. It runs the same canonical commands documented above, in order:

1. `npm ci`
2. `npm run format:check`
3. `npm run lint`
4. `npm run typecheck`
5. `npm test`
6. `npm run test:coverage`
7. `npm run build`

The workflow triggers on `push` to `trunk`/`main`, on `pull_request`, and on `workflow_dispatch`; it has `contents: read` permissions, a 30-minute timeout, and cancels superseded runs. The coverage report is uploaded as the `coverage-report` artifact (`path: coverage/`, `if: always()`, `if-no-files-found: warn`, `retention-days: 14`).

**Hosted execution is unverified:** this workspace has no configured git remote, so the workflow has not been pushed or dispatched and no hosted run log exists. The workflow source review and the local canonical results in `docs/ci-validation.md` are the retained evidence.

## Packaging

`electron-builder.yml` configures Windows x64 `portable` and `nsis` targets, output to `release/`, with `src/assets` copied to the packaged `resources/assets` directory.

| Artifact                               | Target           | Notes                                                                                                                                             |
| -------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `release/PerfectStack-portable.exe`    | `portable` (x64) | Single-file portable executable (380,010,980 bytes from the finished tree)                                                                        |
| `release/PerfectStack-Setup-0.1.0.exe` | `nsis` (x64)     | Per-user installer (`oneClick: false`, `perMachine: false`, `allowToChangeInstallationDirectory: true`; 380,953,062 bytes from the finished tree) |

**Canonical packaging command:** `npm run dist` (`npm run build && electron-builder`). On the finished tree this command was terminated by the 120 s command budget during NSIS 7z compression (`-mx=9`) after `vite build` and `win-unpacked` had completed; it produced no final artifact (`docs/packaged-play-validation.md` §1.1). Both artifacts were produced by the CLI-only override, with `electron-builder.yml` unchanged:

```bash
npm exec -- electron-builder --win -c.compression=store -c.nsis.differentialPackage=false
```

This override exited 0 in 17 s and produced both artifacts from the finished tree. The same compression limitation was recorded for the Sprint 1 spike (`visual-proof/packaging-spike.log`).

**Packaged play validation** (`docs/packaged-play-validation.md`): `release/PerfectStack-portable.exe` was launched from a working directory outside the repository with isolated user data; it started without missing-asset or startup errors, resolved art, SFX and music from packaged `resources/assets`, and played through a real SPACE/left-click sequence to a complete-miss Game Over and an `R` restart. The NSIS installer was silently installed to an isolated temp directory, launched to the Title screen, and silently uninstalled with its shortcuts removed.

**macOS and Linux packaging approach (not built):** the project is configured for Windows only; no macOS or Linux artifacts exist. To package for another platform, add the corresponding electron-builder target (for example `mac: { target: [dmg] }` or `linux: { target: [AppImage] }`) to `electron-builder.yml` and run `npm run dist` on that platform; the renderer bundle and `extraResources` asset copy are platform-independent, and `src/main.ts` uses only cross-platform Electron and Node APIs. Building on macOS would also require signing/notarization configuration, which is not present.

## Current Status

- **Milestone M1 (deterministic core):** complete — pure simulation core under `src/simulation/**` covered at 100%.
- **Milestone M2 (persistence and first light):** complete — versioned atomic bests persistence, replay, validated dispatcher, fixed-step clock, physical input and per-user persistence wiring.
- **Milestone M3 (finished presentation and Demo Mode):** complete — original Aurora Slate sprites, Space Grotesk fonts, finished Canvas 2D presentation and UI, reactive audio, deterministic Demo Mode, and progressive real-window proof captures 03–10.
- **Milestone M4 (visual proof, CI and Windows release):** complete — seventeen-item proof mapping with captures 01–13 and `17-packaged-showcase.png`, Windows GitHub Actions workflow with retained local canonical validation, portable and NSIS Windows artifacts with outside-repository packaged play through Game Over, and this reconciled README with its command-verification record.
- **Known limitations:** hosted GitHub Actions execution is unverified (no git remote); macOS and Linux artifacts are not built; canonical `npm run dist` exceeds the 120 s command budget during NSIS 7z compression and the CLI-only compression override is used; no live audio-device listening was performed (audio asset validity is covered by `tests/assetAudio.test.ts`); capture metadata reports `capture_status: unverified` (a corroboration gap, not a product failure).
- **Open technical debt:** see the project technical-debt register (TD-002 through TD-019; TD-017's README part is resolved by this document).
