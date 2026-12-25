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

## Project Layout

```text
.
├── src/
│   ├── main.ts              # Electron main-process entry point (window, IPC, lifecycle)
│   ├── preload.ts           # Context-isolated preload bridge exposed to the renderer
│   ├── renderer.ts          # Renderer entry point (canvas and input wiring)
│   ├── index.html           # Renderer HTML shell loaded by the main process
│   ├── logging.ts           # Project-owned logger seam
│   ├── spike-bridge.ts      # Spike-only diagnostic bridge (excluded from release presentation)
│   ├── render/
│   │   └── canvas.ts        # Canvas 2D renderer for the primitive slab and spike readout
│   └── input/
│       └── input.ts         # SPACE and left-click input observation
├── tests/                   # Vitest suites (tests/**/*.test.ts)
├── docs/                    # Architecture, specs and platform runbooks
├── visual-proof/            # Retained visual-proof captures, manifest and packaging log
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

- The real Electron window is implemented: the window title is exactly `Favur - Perfect Stack` and the drawable area is a fixed 720×960 logical pixels, non-resizable, set via `useContentSize`.
- The GUI/packaging spike is complete: `visual-proof/01-gui-window-spike.png` is captured from the running window, and `release/PerfectStack-portable.exe` is produced and launches without a startup error.
- The spike's primitive slab, spike palette and diagnostic readout are spike-only scaffolding and are excluded from later release presentation.
- `npm test` currently runs the simulation suites owned by Task 3/4 (5 files, 109 tests passing at the time of the last run). This GUI/packaging spike task added no tests of its own, so the spike itself has no automated test coverage.
- Coverage thresholds (100% over `src/simulation/**` and `src/persistence/**`) are configured. `src/simulation/**` now exists with suites from Task 3/4, while `src/persistence/**` does not exist yet; coverage was not measured by this spike task.
- Packaging is configured for Windows only. macOS and Linux targets are documented as out of scope for this baseline and are not built.

## Recorded Setup Results

Measured on the host on 2026-12-25:

| Command                | Exit | Result                                                              |
| ---------------------- | ---- | ------------------------------------------------------------------- |
| `node --version`       | 0    | `v24.19.0`                                                          |
| `npm --version`        | 0    | `11.14.1`                                                           |
| `npm ci`               | 0    | `added 424 packages in 8s`; `package-lock.json` unchanged           |
| `npm run format:check` | 1    | Task 1 files pass; two Task 2 docs still unformatted at time of run |
| `npm run lint`         | 0    | no errors                                                           |
| `npm run typecheck`    | 0    | no errors                                                           |
| `npm run build`        | 0    | emitted `dist/main.js` and `dist/main.js.map`                       |
| `npm test`             | 1    | `vitest run` ran non-interactively: "No test files found"           |

Full command output, process references and the resolved dependency versions are recorded in `docs/platform/toolchain-baseline.md`.
