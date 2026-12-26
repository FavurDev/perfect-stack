# Perfect Stack

A deterministic one-button precision stacking arcade game for Windows desktop, built with TypeScript and Electron.

## Prerequisites

- **Node.js 24.x** — verified on the host with `node --version` → `v24.19.0`.
- **npm** — bundled with Node 24; verified on the host with `npm --version` → `11.14.1`.

No native compilation toolchain is required: all dependencies are pure JavaScript/TypeScript.

## Setup

Install the locked dependency tree from the committed lockfile:

```bash
npm ci
```

`npm ci` is the canonical install command. It reproduces the exact dependency tree recorded in `package-lock.json` and never modifies the lockfile. Use `npm install` only when intentionally changing dependencies (it regenerates the lockfile).

## Canonical Commands

| Command                | What it does                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------ |
| `npm ci`               | Install the locked dependency tree from `package-lock.json`                                            |
| `npm run format:check` | Verify Prettier formatting (`prettier --check .`)                                                      |
| `npm run lint`         | Type-aware ESLint over the repository (`eslint .`)                                                     |
| `npm run typecheck`    | Strict TypeScript check without emitting (`tsc --noEmit`)                                              |
| `npm test`             | Run the Vitest suite once, non-interactively (`vitest run`)                                            |
| `npm run build`        | Compile `src/` to `dist/` and bundle the renderer (`tsc -p tsconfig.build.json && vite build`)         |
| `npm run dist`         | Build then package the Windows desktop app (`npm run build && electron-builder`, output in `release/`) |

Additional helper scripts:

| Command                 | What it does                                                     |
| ----------------------- | ---------------------------------------------------------------- |
| `npm run dev`           | Build and launch Electron (`npm run build && electron .`)        |
| `npm run format`        | Apply Prettier formatting (`prettier --write .`)                 |
| `npm run test:coverage` | Run Vitest with the v8 coverage report (`vitest run --coverage`) |

## Running the application

- **Development:** `npm run dev` builds the project and then launches Electron (`npm run build && electron .`).
- **Packaging:** `npm run dist` builds and then packages the Windows desktop app with electron-builder, producing `release/PerfectStack-portable.exe`.
- **Isolated per-user data:** pass `--user-data-dir=<path>` to Electron (for example `npx electron . --user-data-dir=C:	emp\perfect-stack-run1`) to launch against a dedicated temporary data directory without touching the host `%APPDATA%` profile.

## Controls

| Input                 | Action                                                               |
| --------------------- | -------------------------------------------------------------------- |
| `SPACE` or Left-Click | Start the run (from Title) or place the active slab (during Playing) |
| `R`                   | Restart the run (from Game Over)                                     |
| `M`                   | Toggle mute state                                                    |
| `D`                   | Toggle Demo Mode on or off (does not restart the current run)        |
| `Escape`              | Quit the application                                                 |

## Demo Mode

Demo Mode is a deterministic, geometry-driven autonomous player that demonstrates real gameplay
through the same validated `GameCommand` dispatcher as physical input. It never mutates simulation
state directly and never writes the normal-player `bests.json`.

Launch flags (passed to Electron after `.`):

| Flag                     | Effect                                                                                         |
| ------------------------ | ---------------------------------------------------------------------------------------------- |
| `--demo`                 | Start in Demo Mode (implies `--demo-loop` unless overridden)                                   |
| `--demo-miss-at=<level>` | Level at which the demo performs its deliberate complete miss (positive integer, default `20`) |
| `--demo-loop`            | Restart automatically after Game Over (default when `--demo` is set)                           |
| `--no-demo-loop`         | Stop after the first Game Over instead of restarting                                           |
| `--demo-loop=false`      | Equivalent to `--no-demo-loop`                                                                 |

Example:

```bash
npx electron . --user-data-dir=C:	emp\perfect-stack-demo --demo --demo-miss-at=20 --demo-loop
```

- **Runtime toggle:** press `D` during play to enable or disable Demo Mode. Disabling drops pending
  demo commands without restarting the current run, returning control to physical input.
- **Persistence isolation:** a `--demo` launch injects the no-write persistence port, and any run
  touched by a demo-origin command never updates normal-player bests (ADR-008). A fresh normal run
  started afterward saves normally.
- **Invalid options:** malformed `--demo-miss-at` / `--demo-loop` values or an unreachable level-1
  miss fail startup with `InvalidConfigError` before a run begins.

## Persistence

- **Location:** best score and best combo are stored per user at `<Electron userData>/bests.json` (resolved from `app.getPath('userData')`). The file is never written to the repository, `release/`, or the install directory.
- **Schema:** version 1 JSON record `{ "version": 1, "bestScore": <int>, "bestCombo": <int> }`. Writes are atomic: a same-directory temporary file is written, `fsync`ed, and renamed over the target, so a crash never leaves a half-written record.
- **Failure behavior (PER-001):** missing, empty, corrupt, schema-incompatible, or unwritable storage is absorbed silently. Loads fall back to zero defaults (`bestScore: 0, bestCombo: 0`) and failed saves return `false`; the window still starts and gameplay continues without surfacing a storage error to the player. At most one `PER-001` warning is logged per operation type.
- **Sandbox boundary:** the renderer runs with `sandbox: true`, `contextIsolation: true`, and `nodeIntegration: false`. All filesystem access happens in the Electron main process and crosses the preload bridge synchronously (`shell:persistence-load` / `shell:persistence-save`), so the first Title frame shows loaded bests without async flicker.
- **Demo isolation:** a no-write persistence port (`createNoWritePersistencePort`) reads existing bests for display but never modifies the normal-player `bests.json`.

## Project Layout

```text
.
├── src/
│   ├── main.ts              # Electron main-process entry (window, IPC, lifecycle, per-user persistence)
│   ├── preload.ts           # Context-isolated preload bridge (quit, mute, synchronous persistence)
│   ├── renderer.ts          # Renderer composition root (dispatcher, persistence adapter, bootstrap)
│   ├── index.html           # Renderer HTML shell loaded by the main process
│   ├── logging.ts           # Project-owned logger seam
│   ├── spike-bridge.ts      # Spike-only diagnostic bridge (excluded from release presentation)
│   ├── simulation/          # Pure deterministic simulation core (11 modules: run, fsm, geometry, …)
│   ├── persistence/
│   │   ├── bestScore.ts     # Atomic per-user best-score/best-combo store and persistence ports
│   │   └── replay.ts        # Deterministic replay-backed mini-run behavior
│   ├── render/
│   │   └── canvas.ts        # Fixed-step first-light Canvas 2D renderer and readout
│   ├── input/
│   │   └── input.ts         # Physical SPACE / left-click / R / M / Escape input adapter
│   └── assets/              # Original Aurora Slate sprites, bundled Space Grotesk fonts + OFL.txt, and asset README
├── tests/                   # Vitest suites (tests/**/*.test.ts)
├── docs/                    # Design references: asset-ui-manifest.md, audio-direction.md, simulation-spikes.md
├── visual-proof/            # Retained captures (01-gui-window-spike.png, 02-first-light.png), manifest, packaging log
├── dist/                    # TypeScript + Vite build output (gitignored)
├── release/                 # electron-builder packaging output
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
- **Vitest** — `environment: 'node'`, `watch: false`, `include: ['tests/**/*.test.ts']`. Coverage uses the v8 provider over exactly `src/simulation/**` and `src/persistence/**` with 100% thresholds for statements, branches, functions and lines, reported to `coverage/`.
- **ESLint** — flat config applying `@eslint/js` recommended and `typescript-eslint` `strictTypeChecked` to `**/*.ts` with `parserOptions.projectService: true`, Node globals, and `eslint-config-prettier` last.
- **Prettier** — 100-column width, single quotes, semicolons, trailing commas, LF line endings. `sow.md`, `spec.md`, `package-lock.json`, `dist/`, `release/`, `coverage/` and `visual-proof/` are excluded via `.prettierignore`.
- **electron-builder** — Windows x64 `portable` and `nsis` targets, output to `release/`. The portable artifact is `release/PerfectStack-portable.exe`; the installer is `release/PerfectStack-Setup-<version>.exe`. `src/assets` is copied to the packaged `resources/assets` directory.

## Current Status

- **Milestone 1 (deterministic core):** the pure simulation core under `src/simulation/**` is complete and covered at 100% statements/branches/functions/lines.
- **Milestone 2 (first light):** the real Electron window (`Favur - Perfect Stack`, fixed 720×960 logical drawable area, non-resizable) runs the validated command dispatcher, fixed-step first-light renderer, physical input adapter, and per-user persistence wiring. `visual-proof/02-first-light.png` is captured from the running window after one real SPACE placement and one real left-click placement (`SCORE 2`, `LEVEL: 2`, `BEST: 0`, `BEST COMBO: 0`, `LAST: SUCCESS (width 120px)`, three settled slabs and one active slab); `visual-proof/01-gui-window-spike.png` is preserved unchanged.
- **Persistence:** safe per-user best-score/best-combo storage (`src/persistence/bestScore.ts`) and replay-backed mini-run behavior (`src/persistence/replay.ts`) are wired through the main-process IPC handlers and the sandboxed preload bridge; corrupt or unwritable storage is absorbed without blocking startup or play.
- **Coverage:** `npm run test:coverage` reports 100% statements, branches, functions and lines over `src/simulation/**` and `src/persistence/**` (the configured coverage scope).
- **Spike scaffolding:** the Sprint 1 spike palette and diagnostic readout remain spike-only and are excluded from later release presentation.
- **Packaging:** configured for Windows only (`release/PerfectStack-portable.exe`); macOS and Linux targets are out of scope for this baseline and are not built.

## Recorded Validation Results

Measured on the host on 2026-12-25 (Milestone 2):

| Command                 | Exit | Result                                                                                                       |
| ----------------------- | ---- | ------------------------------------------------------------------------------------------------------------ |
| `npm run typecheck`     | 0    | `tsc --noEmit` — no errors                                                                                   |
| `npm run lint`          | 0    | `eslint .` — no errors or warnings                                                                           |
| `npm test`              | 0    | `vitest run` — 15 files, 205 tests passed (includes `tests/persistenceIntegration.test.ts`)                  |
| `npm run test:coverage` | 0    | 205 tests passed; 100% statements/branches/functions/lines over `src/simulation/**` and `src/persistence/**` |
| `npm run build`         | 0    | emitted `dist/main.js`, `dist/preload.js`, and `dist/renderer/` (Vite bundle)                                |
| `npm run format:check`  | 0    | `prettier --check .` — all matched files use Prettier code style                                             |

Live real-window observations (each from its own isolated `--user-data-dir` launch):

- **Run 1 — real inputs:** SPACE started the run (Title → Playing) and a second SPACE placed the first slab (`SCORE 1`, `LEVEL: 1`, `LAST: SUCCESS (width 201px)`); one real left-click then placed the second slab (`SCORE 2`, `LEVEL: 2`, `LAST: SUCCESS (width 120px)`), each input producing exactly one placement. `visual-proof/02-first-light.png` was captured from this run.
- **Run 2 — fresh-load bests:** with a pre-seeded `bests.json` (`{"version":1,"bestScore":7,"bestCombo":4}`) in the isolated user-data directory, the initial Title frame displayed `BEST: 7`, `BEST COMBO: 4`, `SCORE 0`, `STATE: Title`.
- **Run 3 — corrupt storage:** with malformed JSON (`{corrupt-json`) in `bests.json`, the exact `Favur - Perfect Stack` window still started, showed `BEST: 0`, `BEST COMBO: 0`, `SCORE 0`, `STATE: Title`, accepted a real SPACE start and a real SPACE placement (`SCORE 1`, `LEVEL: 1`, `LAST: SUCCESS (width 216px)`), and exited cleanly with no storage error surfaced to the player; the malformed file was left untouched.

The proof manifest in `visual-proof/README.md` records the retained captures.

## Visual Identity & Asset Provenance

### Direction identity

**Selected direction: `Aurora Slate`** — edge-lit frosted glass slabs stacked against a deep indigo
night sky, with a warm amber cut face and a cyan Perfect pulse. The material story is _glass and
light_: every slab is a translucent pane with a bright top edge, an inner refraction band and a
crisp 2 px logical outline.

**Rejected directions** (recorded in `docs/asset-ui-manifest.md` §1–§2): `Stone Monolith` (low
active/settled contrast, no natural glow for Perfect feedback, ambiguous edges) and `Confection`
(pastel palette collides with HUD contrast, undercuts the precision-arcade tone, poor overhang
separation on a light field).

### Bundled-asset provenance

- **Sprites & UI art** (`src/assets/sprites/*.png` — 16 files): original work authored for Perfect
  Stack via deterministic procedural RGBA generation following `docs/asset-ui-manifest.md`. No
  third-party or protected art is bundled.
- **Typography** (`src/assets/fonts/`): **Space Grotesk** (Regular 400, Medium 500, Bold 700),
  unmodified static TTF binaries licensed under **SIL Open Font License 1.1 (OFL-1.1)**. Designer:
  Florian Karsten. Copyright: "Copyright 2020 The Space Grotesk Project Authors
  (https://github.com/floriankarsten/space-grotesk)". Accompanied by `src/assets/fonts/OFL.txt`.
- **Audio** (`src/assets/sfx/*.wav` and `src/assets/music/*.ogg`): original Aurora Slate audio slots
  defined in `docs/audio-direction.md` (produced in Sprint 3 Task 3).
- **Full asset tree and replacement rules**: see `src/assets/README.md`.

### Generated-media inspection limitations

Task 1 verifies every saved PNG individually via automated image analysis (dimensions, RGBA
transparency, subject bounds and Aurora Slate visual cohesion). In-window composited rendering,
animation and live Chromium rasterization are verified in the subsequent Sprint 3 integration and
visual-proof tasks (Tasks 2 and 5).
