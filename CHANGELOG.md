# Changelog

All notable changes to Perfect Stack are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Sprint 1 — Foundation and Deterministic Core (2026-12-25)

Milestone M1: a reproducible TypeScript/Electron toolchain, the confirmed Aurora Slate direction
manifests, the pure deterministic simulation core, and a real fixed-size Electron window with a
launchable Windows portable package.

#### Added

- Reproducible TypeScript/Electron toolchain: `package.json`, `package-lock.json`, strict
  `tsconfig.json` and `tsconfig.build.json`, `vitest.config.ts` (Node environment, watch disabled),
  `eslint.config.js` (`strictTypeChecked`), `.prettierrc`, `electron-builder.yml` (portable and NSIS
  targets to `release/`), a minimal `src/main.ts`, and `README.md` (commit `b8fb9fa`).
- Aurora Slate direction manifests `docs/asset-ui-manifest.md` and `docs/audio-direction.md`:
  Aurora Slate selected, Stone Monolith and Confection rejected; 16 sprite/effect families; the
  Title/HUD/Game Over hierarchy with the ADR-009/ADR-010 layout; ten SFX events and the
  title/gameplay/Game Over music rules (commit `4d2abff`).
- Pure deterministic simulation primitives under `src/simulation/` (`constants`, `types`, `slab`,
  `geometry`, `perfect`, `score`, `difficulty`, `camera`, `fsm`, `run`, `index`) with five headless
  Vitest suites: `motion`, `geometry`, `perfectCombo`, `scoreDifficulty`, `cameraIndependence`
  (commit `1ae9c9d`).
- Run orchestration, FSM lifecycle, restart, determinism and the import-graph guard
  (`src/simulation/fsm.ts`, `run.ts`, `index.ts`; `tests/placementOrdering.test.ts`,
  `tests/fsmRestart.test.ts`, `tests/determinism.test.ts`, `tests/importGraph.test.ts`) and
  `docs/simulation-spikes.md` §7–§10 (commit `957d1b7`).
- Real fixed-size Electron window spike: title `Favur - Perfect Stack`, 720×960 non-resizable
  drawable area, one primitive Canvas 2D slab, and exactly-once SPACE and left-click observation;
  Windows portable package `release/PerfectStack-portable.exe`, `visual-proof/01-gui-window-spike.png`,
  `visual-proof/README.md` and `visual-proof/packaging-spike.log` (commit `168d6d5`).

#### Changed

- `.gitignore` now excludes `release/` (commit `64b7eb7`).

#### Fixed

- No fixes in this sprint.

#### Known limitations

- `npm run dist` exceeded the 120 s command budget during 7z compression; the portable artifact was
  produced via `npx electron-builder --win portable -c.compression=store`.
- The NSIS installer is deferred to Milestone M4.
- `src/assets/README.md` is deferred (TD-007).
- `README.md` references a non-existent `docs/platform/toolchain-baseline.md` (TD-006).

#### Verification

- 141/141 tests passing, 100% aggregate coverage over `src/simulation/**`; build, typecheck, lint and
  format checks exit 0.
