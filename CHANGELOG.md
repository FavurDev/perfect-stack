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

### Sprint 2 — Persistence, Replay, and First Light (2026-12-25)

Milestone M2: safe versioned best-score/best-combo persistence, public-simulation replay and a
headless mini-run, normal validated commands with a fixed-step clock and basic authoritative
rendering, and a real-application first-light capture with preserved earlier proof.

#### Added

- Versioned atomic bests persistence (`src/persistence/bestScore.ts`) and validated replay
  (`src/persistence/replay.ts`): missing, empty, corrupt, incompatible or unreadable records load
  safe zero defaults without throwing; both bests save through a same-directory temp-and-rename
  replacement, and a failed write returns `false` with temp data cleaned up; a demo-context save
  never touches the normal-player file (commit `6263027`).
- Core acceptance suites: `tests/persistence.test.ts`, `tests/determinism.test.ts`,
  `tests/miniRun.test.ts` (Title → ordinary → Perfect/combo → miss/Game Over → single bests update
  → replay match → clean restart) and `tests/importGraph.test.ts` (forbidden-import scan over
  `src/simulation/**` and `src/persistence/**`) (commit `6263027`).
- One validated `GameCommand` dispatcher shared by normal and synthetic demo clients, a physical
  input adapter (`src/input/input.ts`) mapping SPACE, left-click, R, M and Escape to their
  documented events, a bounded fixed-step Canvas clock and basic authoritative slab/tower/placement
  rendering (`src/render/canvas.ts`, `src/renderer.ts`), with `tests/commandDispatch.test.ts`,
  `tests/clock.test.ts` and `tests/input.test.ts` (commit `b9a4a23`).
- Per-user persistence wired into the Electron shell (`src/main.ts`, `src/preload.ts`): a fresh
  launch displays persisted best score and best combo, and corrupt or unwritable storage still
  starts the exact titled window and accepts play; `tests/persistenceIntegration.test.ts` covers
  the write-then-relaunch path headlessly (commits `224c0ad`, `30e62b2`, `24350f9`).
- First-light proof: live runs in the real `Favur - Perfect Stack` 720×960 non-resizable window
  (real SPACE and left-click placements, fresh-load bests, corrupt-storage play),
  `visual-proof/02-first-light.png` with a complete manifest row and supplementary captures in
  `visual-proof/README.md`, and `visual-proof/01-gui-window-spike.png` retained intact
  (commits `224c0ad`, `30e62b2`, `24350f9`).

#### Changed

- `README.md` now records the three performed live verification runs and the actual launch command,
  resolving TD-006 (commit `224c0ad`).
- Prettier-only reflow of `src/render/canvas.ts`, `tests/clock.test.ts` and
  `tests/commandDispatch.test.ts` so `format:check` exits 0 (commit `24350f9`).

#### Fixed

- `format:check` failed on three Task 2 files (`src/render/canvas.ts`, `tests/clock.test.ts`,
  `tests/commandDispatch.test.ts`); the formatting gate is green again (commit `24350f9`).

#### Known limitations

- Fresh-load bests were observed from a pre-seeded `bests.json` because Run 1 hit the 600 s
  visual-harness budget before Game Over; the write-then-relaunch path is covered headlessly by
  `tests/persistenceIntegration.test.ts`.
- Capture metadata for the Task 2/Task 3 captures is `capture_status: unverified`
  (`source_receipt_unavailable` / `application_scope_unknown`) — a corroboration gap only.
- Live Game Over → restart in the real window was not observed; carried to M3/M4 real-play
  verification.
- `src/simulation/index.ts` and `src/simulation/types.ts` report 0% coverage as type-only/re-export
  modules (same accepted treatment as Sprint 1).
- Open technical debt: TD-008 (replay-suite dynamic import), TD-009 (test suite length/helper
  duplication), TD-010 (`src/renderer.ts` length and duplicated persistence constants across
  main/preload/renderer).

#### Verification

- 205/205 tests passing across 15 files (`npm test`, vitest run, non-watch, Node environment);
  100% statements, branches, functions and lines over exactly `src/simulation/**` and
  `src/persistence/**`; `npm run build`, `npm run typecheck`, `npm run lint` and
  `npm run format:check` exit 0.

### Sprint 3 — Finished Presentation and Autonomous Demonstration (2026-12-26)

Milestone M3: original Aurora Slate assets and provenance, the finished Canvas 2D presentation and UI,
reactive audio, a deterministic autonomous Demo Mode, and progressive real-window proof.

#### Added

- 16 original Aurora Slate sprites under `src/assets/sprites/` and three Space Grotesk weights
  (Regular/Medium/Bold) plus `OFL.txt` under `src/assets/fonts/`, with provenance recorded in
  `src/assets/README.md` and `README.md`, resolving TD-007 (commits `f3e95d0`, `6f8ec9c`).
- Finished Aurora Slate Canvas 2D presentation and UI: `src/render/palette.ts`, `sprites.ts`,
  `animation.ts`, `particles.ts`, `hud.ts` and `screens.ts` plus `src/render/canvas.ts` and
  `src/renderer.ts`, with `tests/renderPresentation.test.ts` and `tests/renderLifecycle.test.ts`
  (commit `8c50092`).
- Reactive audio: `src/audio/types.ts`, `sfx.ts` and `music.ts`, `tests/audioAdapters.test.ts`
  (21 tests), 10 WAV SFX under `src/assets/sfx/` and 5 OGG music tracks under `src/assets/music/`
  (commit `5034d21`).
- Deterministic autonomous Demo Mode: `src/demo/demoController.ts`, `--demo`/`--demo-miss-at`/
  `--demo-loop` launch wiring, the D toggle lifecycle, a no-write persistence port,
  `tests/demoController.test.ts` and `tests/demoPersistence.test.ts` (commit `5dea733`).
- Integrated asset/audio manifest suite `tests/assetAudio.test.ts` (6 tests) and progressive
  real-window proof captures `visual-proof/03-title-aurora.png` through
  `visual-proof/10-restart.png` with manifest rows in `visual-proof/README.md` (commit `886e0a8`).

#### Changed

- The Title and Game Over secondary key hint moved clear of the primary prompt
  (`KEY_HINT_BASELINE_Y` 934 → 910 in `src/render/screens.ts`), a no-overlap render test added to
  `tests/renderPresentation.test.ts`, and captures 03 and 09 re-captured (commit `2dd139f`).

#### Fixed

- The Title and Game Over screens drew the secondary key hint overlapping the primary prompt
  (RF-246c184e1276fb46a0ae, HIGH); resolved in commit `2dd139f`.

#### Known limitations

- Capture metadata reports `capture_status: unverified` (`source_receipt_unavailable` /
  `application_scope_unknown`) — a corroboration gap only.
- No live audio-device listening; the OGG music tracks were analyzed via WAV conversions capped at
  60 s.
- Restart was observed via the `--demo-loop` normal restart command rather than a physical R keypress.
- The 09 re-capture came from a Demo Mode run and shows BEST 0 · BEST COMBO 0 with the New Best
  badge.
- Open technical debt: TD-002, TD-008, TD-011, TD-017 (MEDIUM) and the LOW items TD-003..TD-016,
  TD-018, TD-019.

#### Verification

- 261/261 tests passing (`npm test`, vitest run, non-watch, Node environment); 100% statements,
  branches, functions and lines over exactly `src/simulation/**` and `src/persistence/**`;
  `npm run build`, `npm run typecheck`, `npm run lint` and `npm run format:check` exit 0.

### Sprint 4 — Visual Proof, CI, and Windows Release (2026-12-26)

Milestone M4: the seventeen-item real-application proof set reconciled, reproducible Windows CI,
the finished-project README and command verification, portable and NSIS Windows artifacts,
outside-repository packaged play through Game Over, and final release traceability.

#### Added

- `visual-proof/README.md` rewritten with manifest rows 01–13 plus supplementary captures, the
  seventeen-item SOW Required Proof mapping, the shipped art/audio/UI manifest, launch details,
  observation IDs and limitations; three new real-window showcase captures
  `visual-proof/11-slab-material.png`, `visual-proof/12-background-environment.png` and
  `visual-proof/13-hud-ui.png` (captures 01–10 unmodified) (commit `65d61b7`).
- `.github/workflows/ci.yml` — a `windows-latest` job on Node 24.x with steps `npm ci` →
  `format:check` → `lint` → `typecheck` → `npm test` → `test:coverage` → `build`, coverage
  artifact upload, `CI=true` and a 30-minute timeout — and `docs/ci-validation.md` recording all
  seven canonical local runs (commit `eeb36f2`).
- Windows artifacts `release/PerfectStack-portable.exe` (380,010,980 bytes) and
  `release/PerfectStack-Setup-0.1.0.exe` (380,953,062 bytes) built with a CLI-only
  store-compression override after canonical `npm run dist` exceeded the 120 s budget;
  `visual-proof/17-packaged-showcase.png` and its manifest row; `docs/packaged-play-validation.md`
  (commit `a35eaf4`).
- `docs/release-traceability.md` — eight pending requirements mapped to delivered artifacts and
  retained evidence, the seventeen-item proof reconciliation 17/17, AC-10/AC-11 reconciliation,
  product gaps none, evidence gaps E1–E12, and the accepted Sprint 1–3 limitations preserved as
  accepted historical scope (commit `c7acf5a`).

#### Changed

- `README.md` rewritten to the finished release state (all SOW.44 topics, the current layout,
  scoped `eslint src tests`, 21 files / 261 tests, the complete proof tree, and CI and packaging
  matching the delivered configuration) and `docs/readme-command-verification.md` added
  (commit `ee1f53a`).

#### Fixed

- `docs/release-traceability.md` was not Prettier-formatted, so `npm run format:check` exited 1 on
  the finished tree (RF-679e84ec2ae7059bbb4f, HIGH); resolved in commit `13b7eaf` with a
  formatting-only change (5 Markdown table delimiter rows, 52 insertions / 52 deletions, content
  unchanged).

#### Known limitations

- Hosted GitHub Actions execution is unverified (no git remote configured).
- `release/` is gitignored, so the Windows artifacts are absent from the working tree.
- Capture metadata reports `capture_status: unverified`.
- No live audio-device listening.
- Canonical `npm run dist` exceeded the 120 s budget; the artifacts were built with the CLI
  store-compression override.
- macOS/Linux packaging is documented only.
- Open technical debt: TD-020 (documentation-accuracy findings, 2 MEDIUM + 10 LOW) and TD-017's
  register entry still reads OPEN.

#### Verification

- 261/261 tests passing (`npm test`, vitest run, non-watch, Node environment); 100% statements,
  branches, functions and lines over exactly `src/simulation/**` and `src/persistence/**`;
  `npm run build`, `npm run typecheck`, `npm run lint` and `npm run format:check` all exit 0 on
  the finished tree.
