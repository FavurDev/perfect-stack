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
| `Escape`              | Quit the application                                                 |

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
│   └── assets/              # Packaged static assets (copied to resources/assets)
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
