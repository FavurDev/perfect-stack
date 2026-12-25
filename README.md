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

| Command                | What it does                                                       |
| ---------------------- | ------------------------------------------------------------------ |
| `npm ci`               | Install the locked dependency tree from `package-lock.json`        |
| `npm run format:check` | Verify Prettier formatting (`prettier --check .`)                  |
| `npm run lint`         | Type-aware ESLint over the repository (`eslint .`)                 |
| `npm run typecheck`    | Strict TypeScript check without emitting (`tsc --noEmit`)          |
| `npm test`             | Run the Vitest suite once, non-interactively (`vitest run`)        |
| `npm run build`        | Compile `src/` to `dist/` (`tsc -p tsconfig.build.json`)           |
| `npm run dist`         | Package the Windows desktop app with electron-builder (`release/`) |

Additional helper scripts:

| Command                 | What it does                                                     |
| ----------------------- | ---------------------------------------------------------------- |
| `npm run dev`           | Build and launch Electron (`npm run build && electron .`)        |
| `npm run format`        | Apply Prettier formatting (`prettier --write .`)                 |
| `npm run test:coverage` | Run Vitest with the v8 coverage report (`vitest run --coverage`) |

## Project Layout

```text
.
├── src/
│   └── main.ts              # Electron main-process entry point (minimal baseline)
├── tests/                   # Vitest suites (tests/**/*.test.ts)
├── docs/                    # Architecture, specs and platform runbooks
├── dist/                    # TypeScript build output (gitignored)
├── release/                 # electron-builder packaging output
├── package.json             # Manifest, scripts and dependency ranges
├── package-lock.json        # Locked dependency tree
├── tsconfig.json            # Strict typecheck project (src + tests + config)
├── tsconfig.build.json      # Build project (src only → dist)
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

- `npm test` currently reports an empty suite (no `tests/**/*.test.ts` files exist yet). This is expected at the baseline and is **not** behavioral coverage.
- Coverage thresholds (100% over `src/simulation/**` and `src/persistence/**`) are configured but cannot be exercised until those modules and their suites exist.
- `src/main.ts` is a minimal entry point sufficient for build and tooling probes; the real Electron window is owned by a later task.
- `npm run dist` requires `src/assets/` to exist (created by the asset manifest task) and is verified by the packaging task.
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
