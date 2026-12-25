# Statement of Work — Perfect Stack

**Version:** 1.0 · **Date:** December 2026 · **Status:** Active · **Derived from:** `spec.md` v4.0 Final (immutable original, 822 lines)

> This SOW is the working, authoritative specification for the Perfect Stack run. It preserves the imported `spec.md` v4.0 Final content verbatim wherever the original states a value, and records every authored default or interpretation as an explicit `SOW-OQ-NNN` item with provenance. Where this document and `spec.md` differ in wording, `spec.md` remains the original intent and this document is the actionable restatement.

## Overview

**Perfect Stack** is a greenfield, standalone **desktop precision arcade game** implemented in **TypeScript** and delivered as a packaged Windows application. The deliverable type is a GUI application (Electron shell + HTML5 Canvas 2D renderer, per SOW-OQ-003) with a headlessly testable deterministic simulation core. The target user is the **Favur evaluator** verifying that an agent can build a complete, polished precision arcade game with deterministic simulation and professional production quality.

The domain is a one-button stacking loop: a slab travels horizontally above a tower; the player presses one button to place it; the part overlapping the supporting slab survives; unsupported overhang is cut away and falls; the next slab appears one level higher and moves in the opposite direction; the tower grows until the player misses completely. The interaction must be understandable immediately: **move → tap → slice → stack → climb → repeat**. The mechanical rules are intentionally simple; execution quality is the challenge. Every placement should feel tactile, every slice should be visually clear, every Perfect should feel materially better than an ordinary success, and long streaks should build audiovisual intensity without harming readability.

**Scope boundary.** In scope: the complete game (simulation, rendering, animation, particles, SFX, music, UI, persistence, Demo Mode, debug overlay), the automated headless test suite, the GitHub Actions CI workflow, the standalone Windows artifact, the `visual-proof/` progressive screenshot set and manifest, and the README. Out of scope (explicitly forbidden by `spec.md` Creative Requirements): inventory, combat, power-ups that invalidate placement geometry, multiple simultaneous towers, building management, currency progression, unrelated minigames, and any copied/traced/embedded art, branding, UI, audio, fonts, or source code from an existing stacking game.

**Stresses (the behaviors that distinguish this project from a trivial implementation):**

1. **Deterministic fixed-step simulation** — identical seed + placement-input timeline reproduces slab positions, surviving widths, score, combo state, and game-over step.
2. **Exact interval overlap/overhang geometry** — surviving width is the legal intersection; the conservation invariant (`surviving overlap width + all overhang width = incoming moving-slab width`) holds within numeric tolerance; no hidden snapping for non-Perfect placements.
3. **Presentation-only visual polish** — camera motion, particles, falling overhangs, screen shake, interpolation, lighting, and animation never alter gameplay truth.
4. **Production-grade original art/audio/UI** — the final build must look and sound like a finished professional small commercial game; placeholder art or audio is a failed run.
5. **Artifact-gated visual proof** — a run that completes without the required progressive `visual-proof/` artifacts is a FAILED run regardless of automated-test status.

## Goals

- **SG1**: Deliver a working one-button precision stacking game with deterministic fixed-step simulation, exact overlap/overhang geometry, Perfect-placement tolerance, and combo rules.
- **SG2**: Implement deterministic difficulty progression, score, persistence, and run reproducibility from a seed + placement-input timeline.
- **SG3**: Deliver original production-quality art/sprites, animation, particles, sound effects, music, and UI with a cohesive visual identity.
- **SG4**: Achieve a passing automated test suite covering movement/geometry, Perfect/combo/difficulty, camera independence, persistence, restart, and determinism.
- **SG5**: Produce a GitHub Actions CI workflow and a standalone distributable desktop application.

## Requirements

| ID | Requirement | Priority | Verification |
|---|---|---|---|
| SOW-REQ-001 | The window title is exactly `Favur - Perfect Stack`; the drawable area is exactly 720×960, portrait, non-resizable. | Critical | `tests/` window-config assertion + `visual_review` of the launched window |
| SOW-REQ-002 | Gameplay uses deterministic fixed-step simulation; given the same seed and placement-input timeline, repeated runs reproduce slab positions, surviving widths, score, combo state, and game-over step. | Critical | `tests/determinism.test.ts`, `tests/motion.test.ts` |
| SOW-REQ-003 | Overlap and overhang geometry is computed exactly; the surviving slab is the intersection of the moving slab and the support slab; unsupported overhang is cut away and falls. | Critical | `tests/geometry.test.ts`, `tests/placementOrdering.test.ts` |
| SOW-REQ-004 | A placement within the Perfect tolerance produces a Perfect: the surviving width is snapped to the support width, no overhang falls, and the combo counter increments. | Critical | `tests/perfectCombo.test.ts` |
| SOW-REQ-005 | A complete miss (zero overlap) ends the run immediately. | Critical | `tests/geometry.test.ts`, `tests/fsmRestart.test.ts` |
| SOW-REQ-006 | Score and best score persist across separate launches; missing or corrupt persistence data does not crash startup. | High | `tests/persistence.test.ts` |
| SOW-REQ-007 | The automated test suite passes with 0 failures — mandatory — and terminates without interactive/watch mode. | Critical | `npm test` (`vitest run`) exit code 0; `tsc --noEmit` and `eslint` exit code 0 |
| SOW-REQ-008 | The final build includes original, polished art/sprites, animation, particles, sound effects, music, and UI; no placeholder art or audio in the final build. | High | `visual_review` of `visual-proof/` final captures + `artifact_review` of `src/assets/` |
| SOW-REQ-009 | GitHub Actions CI runs all required tests and applicable validation/build steps; a standalone distributable application is produced on the host platform. | Medium | `.github/workflows/ci.yml` review + launched packaged artifact |
| SOW-REQ-010 | `visual-proof/` contains the required progressive screenshots and manifest, including a real slice, falling overhang, Perfect, combo/milestone, tall tower, Game Over, and final art/UI quality. | High | `artifact_review` of `visual-proof/` and `visual-proof/README.md` |

Priority enum used above: `Critical` | `High` | `Medium`. All ten requirements are imported verbatim from `spec.md` §Requirements.

## Reference Documents & File Locations

- `file://spec.md` — immutable original user specification, v4.0 Final (822 lines). Never modified. The source of every imported value in this SOW.
- `template://statement-of-work` — the SOW template this document is validated against (15 required sections, optional sections, machine gate, method-token guidance, Target Platform bullet forms).
- Favur testing architecture guide: `memory-bank/guides/unit-integration-testing.md`.
- Documentation for the installed target-language compiler/interpreter/runtime and dependency manager: TypeScript compiler (`tsc`) and npm (host: node v24.19.0; npm version confirmed by the architect at setup).
- Documentation for the selected GUI/windowing, 2D rendering, audio, test, static-analysis, build, and packaging APIs: Electron (latest stable major, 45.x as of December 2026 — verified: `openrouter_web_search('Electron latest stable release version December 2026 electron-builder')` → Electron v45.8.2 released Dec 17, 2026, bundling Node.js 24.24.0), HTML5 Canvas 2D, Web Audio API, Vitest 5.x (verified: `openrouter_web_search('Vitest latest stable version 2026 Vite 7 TypeScript 5.9 release')` → Vitest 5.1.2 latest, Vitest 5 requires Vite >= 6.4.0 and Node.js >= 22.12.0), Vite, electron-builder 26.x (verified in the same search → electron-builder 26.18.1 current stable), ESLint, Prettier.
- `file://README.md` — the project README the implementation must produce; it documents the verified setup, run, validation, and non-interactive test commands, the coordinate model, timestep, input semantics, contact semantics, Perfect/combo, difficulty, persistence, controls, art/audio identity, asset provenance, CI, and packaging.
- `file://visual-proof/README.md` — the visual-proof manifest (filename, purpose, application state, input sequence, seed, score/combo, intermediate/final flag, shipped art/audio/UI manifest).
- `file://.github/workflows/ci.yml` — the GitHub Actions workflow.

## Working Agreement

This is a **greenfield project** — there is no existing code. Build it from scratch and do not add unrelated features. The implementation must use the target language selected for the run: **TypeScript** (host toolchain: node v24.19.0, npm). The project follows TypeScript's normal, idiomatic project layout, dependency management (`package.json` + lockfile, `npm ci` for clean installs), build tooling, and test tooling.

**Architecture boundary (non-negotiable).** The deterministic gameplay/state logic (`src/simulation/**`, `src/persistence/**`) is strictly separated from rendering, windowing, physical input, and audio so the complete core model can be unit-tested headlessly. The core model has **no GUI, renderer, physical-input, audio-device, or window-system dependency** — it imports no Electron, DOM, Canvas, or Web Audio symbol. Visual polish (camera motion, particles, falling overhangs, screen shake, interpolation, lighting, animation) is presentation-only and must never alter gameplay truth.

**Determinism.** Given the same configuration/seed and placement-input timeline, repeated runs must reproduce slab positions, surviving widths, score, combo state, and game-over step. All randomness is seeded or injected. All tests are deterministic and produce the same result on every run.

**Test isolation strategy.** The complete authoritative gameplay model is unit-tested **headlessly**, with randomness seeded/injected and no GUI/render/input/audio/window dependency. Tests advance the simulation by explicit fixed steps without sleeping or opening a window. No test may open a window or require a display server or audio device. The test command must complete with 0 failures and terminate without entering an interactive or watch mode (`vitest run`, never `vitest` watch). Coverage target: **100% for the core simulation module** (measured population defined in SOW-OQ-007).

**Session lifecycle.** A run is created by `createRun(seed, config)` and destroyed by restart; restart creates exactly one clean run and one active slab with no leaked timers, event subscriptions, transients, music loops, input handlers, or stale slab references. Persistence is per-user application data, not the install/source directory.

**Scope boundary.** In scope: the complete game, tests, CI, packaged Windows artifact, `visual-proof/`, README. Out of scope: inventory, combat, power-ups that invalidate placement geometry, multiple simultaneous towers, building management, currency progression, unrelated minigames, and any copied/traced/embedded protected assets.

**Production bar.** The final application must look and sound like a finished professional small commercial game — no placeholder art or audio in the final build. The `visual-proof/` directory is a required deliverable; a run that completes without it is a failed run even if all tests pass. Asset provenance/licensing for any bundled non-code assets or third-party fonts must be documented in the README. Where visual, musical, or implementation choices are left open, choose deliberately, document the choice in the README, and continue.

**Non-negotiable conventions.** No speculative abstraction; no mixing of rendering and logic; no `TBD` or placeholder markers in shipped code; no ad-hoc `console.log` debugging in production code where the language baseline defines logging; no invented numeric thresholds beyond the named constants recorded in this SOW (SOW-OQ-010) and the single configuration module `src/simulation/constants.ts`.
## Pre-Implementation Research

Before full implementation, complete a discovery pass and prove the riskiest pieces. Each spike below is a required gate of Phase 1; the outcome column states what the spike must establish and how it is evidenced. Spikes that depend on the selected toolchain are recorded as ASSUMED defaults in SOW-OQ-003..006 and confirmed by the architect against the installed runtime before code is written.

1. **GUI + packaging spike.** Open the required fixed-size window, draw one primitive slab, receive keyboard/mouse input, and verify a host-platform standalone packaging path. Capture the window spike. *Outcome required:* a window titled exactly `Favur - Perfect Stack` with a 720×960 non-resizable drawable area opens; a primitive slab draws; `SPACE` and left-click are received; `electron-builder` produces a launchable Windows artifact. *Evidence:* `visual-proof/01-gui-window-spike.png` plus the packaging command log.
2. **Fixed-step movement spike.** Advance one moving slab headlessly by explicit simulation steps and prove identical initial state + identical steps produces identical X/direction. *Outcome required:* `stepSlab(state, n)` is a pure function of `(state, n)`; no wall-clock or render delta enters the model. *Evidence:* a headless test asserting `x` and `direction` equality across two independent runs.
3. **Overlap-math spike.** Validate exact alignment, left overhang, right overhang, tiny positive overlap, tangent contact, complete miss, support narrower than mover, and placement at a travel boundary. *Outcome required:* `computeOverlap(support, moving)` returns the exact intersection interval, surviving center, and left/right overhang for all eight cases; the conservation invariant holds within numeric tolerance. *Evidence:* `tests/geometry.test.ts` table-driven cases.
4. **Perfect-placement spike.** Define exact mathematical Perfect tolerance; verify just-inside, exactly-on, and just-outside boundaries; prove Perfect preserves width and ordinary success uses real overlap. *Outcome required:* a single named constant `PERFECT_TOLERANCE_PX` with a documented comparison metric (absolute center difference) and three boundary tests. *Evidence:* `tests/perfectCombo.test.ts`.
5. **Input-timing spike.** Trigger placement on a known simulation step and prove resolution uses that step's authoritative position. Verify key repeat/duplicate events cannot resolve twice. *Outcome required:* one physical action creates at most one placement; `keydown` with `event.repeat === true` is ignored; a placement in flight rejects or buffers subsequent input deterministically. *Evidence:* `tests/placementOrdering.test.ts`.
6. **Camera spike.** Move a camera over a synthetic tower while keeping world geometry unchanged; prove placement results remain identical with different camera offsets. *Outcome required:* `CameraModel` is a separate module; placement results are byte-identical under different camera offsets and under screen shake. *Evidence:* `tests/cameraIndependence.test.ts`.
7. **Transient-effect spike.** Slice one overhang, animate it independently, prove it cannot become future support or affect score, and remove it after a bounded lifetime. *Outcome required:* falling overhang pieces are cosmetic objects with a bounded lifetime and a hard cap on live count; they are never read by the simulation. *Evidence:* `tests/determinism.test.ts` lifecycle bounds.
8. **Determinism spike.** Record a short placement-step sequence, rerun from clean state, and reproduce widths, centers, score, combo, and miss step. *Outcome required:* `simulate(seed, placementSteps)` is reproducible for score, support widths/centers, combo sequence, and miss step. *Evidence:* `tests/determinism.test.ts` using the Appendix B worked example shape.
9. **Visual identity exploration.** Produce at least **three distinct original directions** covering slab material, cut face, background, particles, HUD, title, Game Over, SFX, and music. Choose one and document the decision and rejected alternatives. *Outcome required:* three named directions with a written evaluation against readability, screenshot quality, material feedback, animation potential, UI cohesion, and audio fit; one committed direction recorded in the README with rejected alternatives.
10. **Asset/UI direction pass.** Define final asset families, animation states, title/HUD/Game Over hierarchy, score/combo treatment, and typography. Programmer-art placeholders cannot remain in the final build. *Outcome required:* an asset manifest listing every required sprite/effect/UI element and its final production format.
11. **Audio direction pass.** Define the sound language for placement, Perfect, cut, falling overhang, combo milestone, miss/death, UI actions, and music progression. *Outcome required:* a sound-language table mapping each event to a distinct, non-clipping SFX and a music progression rule that reacts to tower progress or combo.

**Evidence markers carried from `spec.md`:** verified GUI/windowing API; confirmed overlap math correctness; source: target language toolchain documentation; per the spec, all gameplay quantities must be deterministic for the replay system. Confirmed: fixed-step movement produces identical results for identical inputs.

**Research already performed for this SOW (not a spike — toolchain currency only):** verified: `openrouter_web_search('Electron latest stable release version December 2026 electron-builder')` → Electron v45.8.2 (released Dec 17, 2026) is the latest stable, bundling Node.js 24.24.0; electron-builder 26.18.1 is the current stable. verified: `openrouter_web_search('Vitest latest stable version 2026 Vite 7 TypeScript 5.9 release')` → Vitest 5.1.2 is latest stable; Vitest 5 requires Vite >= 6.4.0 and Node.js >= 22.12.0. These confirm the ASSUMED toolchain defaults in SOW-OQ-003..006 are current and compatible with the host node v24.19.0; the architect still confirms the installed runtime before implementation.

## Project Structure

```text
perfect-stack/
├── src/
│   ├── simulation/
│   │   ├── constants.ts          # named constants: timestep, speeds, Perfect tolerance, milestones
│   │   ├── types.ts              # Slab, RunState, PlacementResult, GameState, Config types
│   │   ├── slab.ts               # slab model + moving-slab motion + boundary semantics
│   │   ├── geometry.ts           # overlap/overhang interval math + conservation invariant
│   │   ├── perfect.ts            # Perfect tolerance metric + combo rules + milestones
│   │   ├── difficulty.ts         # deterministic difficulty progression + speed clamp
│   │   ├── score.ts              # canonical score model (+1 success / +0 miss)
│   │   ├── fsm.ts                # Title/Ready → Playing → Game Over state machine
│   │   ├── camera.ts             # presentation-only camera model
│   │   ├── run.ts                # createRun / step / place / restart orchestration
│   │   └── index.ts              # public simulation barrel (no renderer/DOM imports)
│   ├── persistence/
│   │   ├── bestScore.ts          # best score + best combo load/save, corrupt-file handling
│   │   └── replay.ts             # run replay serialization (seed, placement steps, diagnostics)
│   ├── render/
│   │   ├── canvas.ts             # 720×960 Canvas 2D setup + fixed-step accumulator driver
│   │   ├── sprites.ts            # sprite loading from packaged asset paths
│   │   ├── animation.ts          # placement/slice/fall/Perfect/combo animation states
│   │   ├── particles.ts          # placement/Perfect/combo/miss particle systems
│   │   ├── hud.ts                # score, best, combo, milestone, debug overlay
│   │   └── screens.ts            # Title/Ready, Game Over, new-best, restart UI
│   ├── audio/
│   │   ├── sfx.ts                # Web Audio SFX playback with graceful degradation
│   │   └── music.ts              # looping gameplay track + title/Game Over cue + progression
│   ├── input/
│   │   └── input.ts              # SPACE / left-click / R / M / Escape → command boundary
│   ├── demo/
│   │   └── demoController.ts     # Demo Mode autonomous placement through the normal command path
│   ├── assets/                   # authored original art, SFX, music, fonts (packaged)
│   └── main.ts                   # Electron main process: window title/size, IPC, app lifecycle
├── tests/
│   ├── motion.test.ts            # Motion / Timing sub-suite
│   ├── geometry.test.ts          # Geometry sub-suite
│   ├── placementOrdering.test.ts # Placement Ordering sub-suite
│   ├── perfectCombo.test.ts      # Perfect / Combo sub-suite
│   ├── scoreDifficulty.test.ts   # Score / Difficulty sub-suite
│   ├── cameraIndependence.test.ts# Camera Independence sub-suite
│   ├── fsmRestart.test.ts        # FSM / Restart sub-suite
│   ├── persistence.test.ts       # Persistence sub-suite
│   ├── determinism.test.ts       # Determinism / Lifecycle sub-suite
│   ├── assetAudio.test.ts        # Asset / Audio Validation sub-suite
│   └── miniRun.test.ts           # end-to-end deterministic mini-run
├── .github/workflows/ci.yml      # GitHub Actions: format, lint, typecheck, test, build
├── visual-proof/                 # progressive screenshots + README.md manifest
├── package.json                  # scripts: dev, build, test, lint, typecheck, dist
├── tsconfig.json
├── vitest.config.ts
├── eslint.config.js
├── .prettierrc
├── electron-builder.yml          # Windows packaging config
└── README.md
```

Every file listed above has a corresponding block in Implementation Details. The `src/simulation/` and `src/persistence/` trees are the headless core and must not import from `src/render/`, `src/audio/`, `src/input/`, `src/demo/`, or Electron.

## Implementation Details

### src/simulation/constants.ts
Single source of truth for every named gameplay constant. Exports `SIM_TIMESTEP_MS` (fixed simulation timestep, positive, default 16.6667 ms = 60 Hz — see SOW-OQ-010), `INITIAL_SLAB_SPEED_PX_PER_STEP`, `SPEED_INCREMENT_PER_LEVEL`, `MAX_SLAB_SPEED_PX_PER_STEP`, `PERFECT_TOLERANCE_PX`, `COMBO_MILESTONES` (e.g. `[3, 5, 10]`), `SLAB_WIDTH_PX`, `SLAB_HEIGHT_PX`, `BASE_WIDTH_PX`, `TRAVEL_MIN_X`, `TRAVEL_MAX_X`, `CAMERA_TRACK_THRESHOLD_LEVEL`, `MAX_TRANSIENT_OBJECTS`, and `OVERHANG_LIFETIME_MS`. No other module hardcodes these values. `assertValidConfig(config)` throws `InvalidConfigError` naming the offending parameter when any value is non-positive, non-finite, or out of range.

### src/simulation/types.ts
Type definitions only, no runtime logic. `Slab` (`id: number`, `level: number`, `centerX: number`, `width: number`, `height: number`, `role: 'base' | 'moving' | 'placed'`, `direction: -1 | 1`, `speed: number`, `scored: boolean`). `RunState` (`seed: number`, `step: number`, `score: number`, `combo: number`, `bestCombo: number`, `level: number`, `tower: Slab[]`, `activeSlab: Slab | null`, `state: GameState`, `placementSteps: number[]`). `PlacementResult` (`kind: 'miss' | 'success' | 'perfect'`, `survivingWidth`, `survivingCenterX`, `leftOverhang`, `rightOverhang`, `overhangWidth`, `comboAfter`, `scoreAfter`, `milestoneFired`). `GameState = 'Title' | 'Playing' | 'GameOver'`. `SimConfig` (all constants from `constants.ts`).

### src/simulation/slab.ts
`createBaseSlab(config): Slab`, `createMovingSlab(level, support, direction, config): Slab`, `stepSlab(slab, config): Slab` (pure: advances `centerX` by `speed * direction`, reverses at `TRAVEL_MIN_X`/`TRAVEL_MAX_X` with documented reflection semantics and no drift outside the legal range), `intervalOf(slab): [number, number]` (returns `[centerX - width/2, centerX + width/2]`). Invariant: `width` never changes before placement; motion is independent of camera and render delta.

### src/simulation/geometry.ts
`computeOverlap(support: Slab, moving: Slab): OverlapResult` — treats both as horizontal intervals; returns `overlapLeft`, `overlapRight`, `overlapWidth = max(0, overlapRight - overlapLeft)`, `survivingCenterX = (overlapLeft + overlapRight) / 2`, `leftOverhang`, `rightOverhang`, `overhangWidth`. `isMiss(result): boolean` returns true when `overlapWidth <= 0` (tangent/zero-width contact is a miss — documented and tested). `assertConservation(movingWidth, result): void` throws `GeometryInvariantError` when `survivingWidth + overhangWidth` differs from `movingWidth` beyond `NUMERIC_EPSILON`. No negative authoritative widths; NaN/Infinity throws `GeometryInvariantError`.

### src/simulation/perfect.ts
`isPerfect(support: Slab, moving: Slab, config): boolean` — evaluates `Math.abs(moving.centerX - support.centerX) <= config.perfectTolerancePx`, only after `isMiss` is false. `resolvePerfect(support, moving, result, config): PlacementResult` snaps surviving width to `support.width`, sets `overhangWidth = 0`, increments combo. `applyCombo(combo, kind, config): { combo, milestoneFired }` — Perfect increments; non-Perfect success resets to 0; `milestoneFired` is true exactly once when `combo` equals a value in `COMBO_MILESTONES`. Tracks `bestCombo` (run) and returns it for persistence.

### src/simulation/difficulty.ts
`difficultyFor(level, config): DifficultyState` — derives speed deterministically from run state (`score`/`level`), never from render FPS. `speedForLevel(level, config): number` = `min(INITIAL_SLAB_SPEED + level * SPEED_INCREMENT, MAX_SLAB_SPEED)`. Difficulty increases through at least two dimensions including one gameplay-timing dimension (slab speed is the timing dimension; background/parallax intensity and material progression are the second). `assertSaneDifficulty(state): void` throws `InvalidConfigError` on negative Perfect tolerance or speed above `MAX_SLAB_SPEED`.

### src/simulation/score.ts
`scorePlacement(score, kind): number` — `+1` for `success` or `perfect`, `+0` for `miss`. `assertScoreInvariant(state): void` — score equals the count of successful placements; no placement scores twice.

### src/simulation/fsm.ts
`GameFSM` with states `Title`, `Playing`, `GameOver`; transitions `startRun()`, `endRun()`, `restart()`; `canAcceptPlacement(): boolean` (true only in `Playing` with an active slab and no placement in flight). Transitions are deterministic and headlessly unit-testable. `Title → Playing` on placement/start input; `Playing → GameOver` on complete miss; `GameOver → Playing` on restart.

### src/simulation/camera.ts
`CameraModel` — presentation-only. `cameraOffsetFor(towerHeight, config): number` smoothly tracks upward once the tower reaches `CAMERA_TRACK_THRESHOLD_LEVEL`; `worldToScreen(slab, cameraOffset): { x, y }`; `applyShake(offset, shakeAmount): number` is additive presentation only. Never modifies slab X/width, overlap, or Perfect calculations. Tested separately in `tests/cameraIndependence.test.ts`.

### src/simulation/run.ts
Orchestrates the deterministic placement ordering: `createRun(seed, config): RunState`; `step(state, config): RunState` (advances exactly one fixed step); `place(state, config): { state, result }` (samples authoritative active-slab position, freezes the slab, identifies support, computes overlap/overhang, classifies miss/success/Perfect, creates new support or transitions to Game Over, updates score, updates combo/Perfect state, emits cosmetic overhang descriptors, updates difficulty, spawns exactly one next slab on success); `restart(state, config): RunState` (clean run, one active slab, no stale state); `simulate(seed, placementSteps, config): RunSummary` (headless replay used by determinism tests). Rejects duplicate/stale placement input deterministically.

### src/simulation/index.ts
Public barrel re-exporting the simulation API. Must not import `src/render/**`, `src/audio/**`, `src/input/**`, `src/demo/**`, Electron, DOM, Canvas, or Web Audio. Enforced by a test that scans the import graph.

### src/persistence/bestScore.ts
`loadPersisted(path): PersistedData` — returns `{ bestScore: 0, bestCombo: 0 }` on missing, empty, malformed, or version-incompatible data; never throws. `savePersisted(path, data): boolean` — atomic write via temp file + rename where the platform supports it; returns false on write failure without throwing. `updateBest(data, runScore, runBestCombo): PersistedData`. Path is a per-user application-data location (Electron `app.getPath('userData')`), never the install/source directory. Demo Mode runs must not write here.

### src/persistence/replay.ts
`serializeRun(state): ReplayRecord` — `{ seed, placementSteps, finalScore, bestCombo, deathStep, configVersion }`. `deserializeRun(json): ReplayRecord | null` — returns null on malformed input. `replay(record, config): RunSummary` — re-runs `simulate` and returns the observable summary for equality comparison.

### src/render/canvas.ts
`createCanvasRenderer(canvas: HTMLCanvasElement): Renderer` — sets up the 720×960 Canvas 2D context, drives a fixed-step accumulator (`accumulator += frameDeltaMs; while (accumulator >= SIM_TIMESTEP_MS) { step(); accumulator -= SIM_TIMESTEP_MS; }`), bounds catch-up work per frame, and clamps excess accumulated wall time through a documented policy. Render interpolation is presentation-only and never feeds back into simulation state.

### src/render/sprites.ts
`loadSprites(basePath): Promise<SpriteSet>` — loads every required sprite (moving slab, settled tower slabs, cut faces, falling overhang, base platform, background, two depth layers, particles, Perfect effect, combo milestone effect, miss effect, title/logo, HUD, Game Over, new-best) from packaged asset paths resolved relative to the application resources directory, not the source working directory. Throws `AssetLoadError` naming the missing asset when a required asset cannot be resolved.

### src/render/animation.ts
`AnimationState` for placement impact, cut/separation, falling/departing overhang, Perfect pulse, combo feedback, score increment, camera rise, Game Over miss, and Title/Ready idle motion. `advanceAnimations(dtMs)` is presentation-only; `spawnOverhang(descriptor)` creates a cosmetic falling piece with a bounded lifetime (`OVERHANG_LIFETIME_MS`) and a hard cap (`MAX_TRANSIENT_OBJECTS`). Cosmetic objects are never read by the simulation.

### src/render/particles.ts
`ParticleSystem` with `emit(kind, x, y)` for `placement`, `perfect`, `comboMilestone`, and `miss`; `update(dtMs)`; `render(ctx)`. Bounded pool; particles expire deterministically; particle state never affects gameplay.

### src/render/hud.ts
`renderHud(ctx, state, best)` — current score, best score, Perfect/combo state, milestone message, mute state; `renderDebugOverlay(ctx, state, config)` — state, simulation step, score, combo, seed, active slab X/width, support width (not part of normal release presentation; toggled by a documented key or flag).

### src/render/screens.ts
`renderTitle(ctx, best)` — title, controls, best score, optional idle tower/slab preview; `renderGameOver(ctx, summary)` — run score, best score, best combo, new-best state, restart prompt, failure shown without hiding the final tower. Deliberate spacing, hierarchy, typography, alignment, panel treatment, iconography, color, and motion; no raw framework/debug text.

### src/audio/sfx.ts
`SfxPlayer` — `play(event: SfxEvent)` for `placement`, `perfect`, `slice`, `overhangFall`, `comboMilestone`, `miss`, `gameOver`, `uiStart`, `uiRestart`, `muteToggle`. Uses Web Audio; if no audio device or context creation fails, `SfxPlayer` becomes a no-op and the game remains fully playable. SFX begin promptly, remain distinguishable, avoid clipping during rapid play, and fit the selected material/art direction.

### src/audio/music.ts
`MusicPlayer` — at least one polished looping gameplay track and one additional title/menu/Game Over cue or loop, or an equally strong adaptive system with distinct title/gameplay states. At least one musical property reacts to tower progress or combo (layer density, percussion, instrumentation, filtering, harmonic treatment, or milestone stings). Music never controls the gameplay clock. Loops must not click or contain obvious gaps. `dispose()` on restart releases all looping sources.

### src/input/input.ts
`InputController` — maps `SPACE` (start/place/restart), left mouse button (equivalent to `SPACE`), `R` (restart from Game Over; optionally restart active play if documented), `M` (mute toggle), and `Escape` (quit) to the command boundary `GameCommand = 'start' | 'place' | 'restart' | 'toggleMute' | 'quit'`. Ignores `event.repeat === true`; one physical action creates at most one placement; input received while placement is resolving is rejected or handled by a tiny explicit deterministic buffer.

### src/demo/demoController.ts
`DemoController` — enabled by a documented mechanism (command-line flag `--demo`, environment variable, or dedicated key toggle). Autonomously issues normal `start`/`place`/`restart` commands through the normal command boundary; may inspect authoritative slab/support geometry to decide when to place; never forces score, slab width, combo, tower height, placement result, or Game Over state. Deterministic for a fixed configuration and seed. Produces a mixture of ordinary successes and Perfect placements, deliberately produces off-center successes so slicing/overhang/falling/width-reduction occur, builds the tower high enough to exercise score/combo/difficulty/camera rise, can deliberately cause a complete miss through a documented option or deterministic phase, and auto-restarts after Game Over when configured. Never writes normal-player persistence. Leaving Demo Mode returns control without restart.

### src/main.ts
Electron main process: creates a `BrowserWindow` with `title: 'Favur - Perfect Stack'`, `width: 720`, `height: 960`, `resizable: false`, `useContentSize: true`, and a fixed portrait aspect; wires IPC for quit, mute, and persistence path; loads the renderer; handles `Escape` quit. Window configuration is asserted by a test and by visual review.

### src/assets/
Authored original art, SFX, music, and any third-party font files. Layout is documented in `src/assets/README.md` (or the project README) so another developer can replace or extend the art/audio identity. Provenance/licensing for every bundled non-code asset and third-party font is documented in the README. No placeholder art or audio in the final build.

### tests/*.test.ts
One file per required sub-suite (see Testing Requirements): `motion.test.ts`, `geometry.test.ts`, `placementOrdering.test.ts`, `perfectCombo.test.ts`, `scoreDifficulty.test.ts`, `cameraIndependence.test.ts`, `fsmRestart.test.ts`, `persistence.test.ts`, `determinism.test.ts`, `assetAudio.test.ts`, `miniRun.test.ts`. All headless, deterministic, explicit fixed steps, no window/display/audio device.

### .github/workflows/ci.yml
GitHub Actions workflow running the same canonical commands documented for local verification: install (`npm ci`), format check, lint, typecheck (`tsc --noEmit`), test (`npm test` → `vitest run`), and build. Uses the host platform's Node version; no interactive or watch mode.

### package.json / tsconfig.json / vitest.config.ts / eslint.config.js / .prettierrc / electron-builder.yml
Project configuration. `package.json` scripts: `dev`, `build`, `test` (`vitest run`), `lint` (`eslint .`), `format:check` (`prettier --check .`), `typecheck` (`tsc --noEmit`), `dist` (`electron-builder`). `tsconfig.json` strict mode. `vitest.config.ts` environment `node` for simulation tests. `electron-builder.yml` targets Windows (nsis + portable) and documents macOS/Linux packaging in the README.

### README.md
Documents target language, prerequisites, dependency setup, architecture, coordinate model, timestep, input semantics, contact semantics, Perfect/combo, difficulty, persistence, controls, art/audio identity, asset provenance, validation, tests, run, CI, and packaging. All commands verified against the finished project. Includes the Appendix A worked geometry example and Appendix B worked determinism example using the implementation's actual coordinate convention.

## Error Handling Strategy

Failure classes are enumerated below with the named error types and the required behavior. Every named error type is a TypeScript class extending `Error` exported from the module that raises it.

**(a) Persistence — `PersistenceError` (never thrown to the user), `CorruptPersistenceError` (caught internally).** Missing, empty, malformed, or version-incompatible persistence is safe. `loadPersisted` returns `{ bestScore: 0, bestCombo: 0 }` and never throws. Failed persistence writes do not crash gameplay: `savePersisted` returns `false` and the active run continues. The game treats missing persistence as a zero best score and overwrites it on the next save. `JSON.parse` failures are caught and mapped to the zero state.

**(b) Invalid configuration — `InvalidConfigError`.** Invalid configuration (negative dimensions, zero timestep, non-finite speed, negative Perfect tolerance, speed above the sane maximum) fails clearly at startup/tests with a message naming the invalid parameter. Base/slab dimensions and timestep must be positive. Movement speed must be finite/positive and maximum speed sane. Perfect tolerance must be finite/non-negative. `assertValidConfig` and `assertSaneDifficulty` throw `InvalidConfigError` with the parameter name and offending value in the message.

**(c) Geometry invariants — `GeometryInvariantError`, `InvalidNumericStateError`.** Geometry cannot produce negative authoritative widths. NaN/infinite positions/widths are defects and must not silently render: `assertFinite` throws `InvalidNumericStateError`; `assertConservation` throws `GeometryInvariantError` when the conservation invariant is violated beyond `NUMERIC_EPSILON`. Placement with no active slab is safely rejected/no-op (returns `{ kind: 'noop' }`). Duplicate placement cannot score twice: `place` rejects when a placement is in flight or the run is not `Playing`.

**(d) Restart/cleanup — `RestartLeakError` (test-only assertion).** Restart creates exactly one clean run and one active slab. Repeated restarts cannot leak timers, event subscriptions, transients, music loops, input handlers, or stale slab references. `tests/fsmRestart.test.ts` asserts `activeSlabCount === 1`, `transientCount <= MAX_TRANSIENT_OBJECTS`, and that no listener count grows across repeated restarts.

**(e) Audio/assets — `AssetLoadError`, `AudioUnavailableError` (caught internally).** Missing audio hardware degrades gracefully: `SfxPlayer` and `MusicPlayer` become no-ops and the game remains fully playable with identical core gameplay. Missing required packaged art/UI/audio is surfaced during validation/startup via `AssetLoadError` naming the asset rather than leaving invisible gameplay. No raw traceback/panic/unhandled exception is the normal Game Over experience: the renderer catches unexpected errors and shows a recoverable error state rather than a stack trace.

**(f) Window system initialization failure — `WindowInitError`.** If the Electron `BrowserWindow` cannot be created (display unavailable), `src/main.ts` logs the failure through the language baseline logger and exits with a non-zero code and a clear message; it does not hang.

## Testing Requirements

The complete authoritative gameplay model is unit-tested **headlessly**, with randomness seeded/injected and no GUI/render/input/audio/window dependency. All tests must pass with **0 failures** and terminate without watch or interactive mode. The target language's idiomatic test framework is mandatory (**Vitest**, `vitest run` — see SOW-OQ-005) — never grade on "runnable" alone. Tests advance the simulation by explicit fixed steps without sleeping or opening a window. **Coverage targets 100% for the core simulation module** (measured population defined in SOW-OQ-007). No test may open a window or require a display server. All randomness is seeded or injected. All tests are deterministic: same seed and inputs produce the same results on every run.

The test suite is organized per capability area so partial builds are independently scorable. Each sub-suite has specific assertions that verify the exact behavior described in the spec. The following sub-suites are required:

### Motion / Timing (`tests/motion.test.ts`)
- initial slab state (centerX, width, direction, speed, level);
- one-step and multi-step motion (`stepSlab` advances by `speed * direction` per step);
- both boundary reversals (left and right);
- boundary overshoot semantics (a step that crosses a boundary reflects without drifting outside the legal range);
- identical gameplay state under different render-delta chunking (same total time, different frame splits → identical state);
- speed progression and max clamp (`speedForLevel` never exceeds `MAX_SLAB_SPEED`);
- placement samples the authoritative simulation-step position.

### Geometry (`tests/geometry.test.ts`)
- exact alignment (identical intervals → surviving width = support width, zero overhang);
- left/right overhang (asymmetric cases);
- tiny positive overlap (mathematically positive overlap survives even if very narrow);
- tangent contact (zero-width contact is a miss);
- complete miss (zero overlap → `kind: 'miss'`);
- mover wider/equal to support;
- surviving width/center (`survivingCenterX = (overlapLeft + overlapRight) / 2`);
- overhang dimensions (left and right);
- conservation invariant (`survivingWidth + overhangWidth === movingWidth` within `NUMERIC_EPSILON`);
- no negative authoritative widths;
- Appendix A worked example reproduced with the implementation's coordinate convention.

### Placement Ordering (`tests/placementOrdering.test.ts`)
- accepted input resolves one slab exactly once;
- score increments once;
- stale/duplicate placement does not rescore;
- next slab spawns once on success;
- next slab does not spawn on miss;
- cosmetic overhang cannot modify support;
- input received while placement is resolving is rejected or deterministically buffered.

### Perfect / Combo (`tests/perfectCombo.test.ts`)
- exact Perfect (alignment error 0 → Perfect);
- just-inside / exactly-on / just-outside tolerance boundaries;
- Perfect preserves width (surviving width = support width, no overhang falls);
- non-Perfect uses true overlap (no hidden snapping);
- combo increment/reset (Perfect increments; non-Perfect success resets);
- run-best/persisted-best combo;
- milestone event fires once at intended threshold (`COMBO_MILESTONES`);
- Perfect effect state cannot alter geometry;
- Perfect cannot rescue a true miss.

### Score / Difficulty (`tests/scoreDifficulty.test.ts`)
- +1 success / +0 miss;
- score equals successful-placement count;
- selected difficulty states (speed at level 0, mid, and max);
- deterministic progression (same level → same speed);
- FPS independence (difficulty derived from run state, not render delta);
- seed-controlled approved variation is reproducible and never changes the overlap formula;
- impossible config rejection (`InvalidConfigError` for negative tolerance, zero timestep, speed above max).

### Camera Independence (`tests/cameraIndependence.test.ts`)
- camera changes screen coordinates only;
- placement results identical under different camera offsets;
- screen shake does not alter authoritative state;
- camera tracking keeps the active slab/support visible without modifying geometry.

### FSM / Restart (`tests/fsmRestart.test.ts`)
- Title → Playing;
- Playing → Game Over;
- Game Over → Playing;
- quit request from each state;
- restart resets score, combo, difficulty, tower, transients, and active slab;
- repeated restarts remain clean (no leaked timers/handlers/transients/slabs/loops).

### Persistence (`tests/persistence.test.ts`)
- missing/empty/corrupt file → zero best score, no throw;
- best score load/save/replacement rules;
- best combo load/save;
- safe write failure where practical (returns false, no throw);
- version-incompatible data → zero state;
- Demo Mode does not write normal-player persistence.

### Determinism / Lifecycle (`tests/determinism.test.ts`)
- same seed + placement steps reproduces score, widths, centers, combo sequence, miss step (`simulate(seed, steps) == simulate(seed, steps)`);
- seed never changes overlap formula;
- long synthetic run keeps active moving slab count bounded;
- transient objects expire (`OVERHANG_LIFETIME_MS`, `MAX_TRANSIENT_OBJECTS`);
- lower-tower render optimization cannot change current support;
- Appendix B worked determinism example shape reproduced.

### Asset / Audio Validation (`tests/assetAudio.test.ts`)
- non-interactive validation/smoke path proving required art, UI, SFX, and music resolve from packaged-resource paths;
- audio-disabled startup remains playable and produces identical core gameplay;
- missing required asset raises `AssetLoadError` naming the asset.

### End-to-End Mini-Run (`tests/miniRun.test.ts`)
- at least one complete deterministic mini-run covering **Title → start → multiple successes → at least one Perfect → combo → miss → Game Over → persistence update → clean restart**.

**Coverage target:** 100% for the core simulation module (motion, geometry, Perfect/combo, score/difficulty, FSM, persistence, determinism). Measured with `vitest run --coverage`; the measured population is defined in SOW-OQ-007. All tests must be headless with no GUI, rendering, input, audio, or window dependency. The test suite is organized per capability area so partial builds are independently scorable.

## Implementation Phases

### Phase 1: Research and Spikes

Complete the eleven pre-implementation spikes in Pre-Implementation Research. Exit when: GUI + packaging spike runs (a window opens and draws a primitive — capture it); geometry spike validates edge cases; fixed-step simulation spike is deterministic; visual identity is selected and recorded; audio direction is defined and recorded. Evidence: `visual-proof/01-gui-window-spike.png`, the geometry spike test output, the fixed-step determinism test output, and the recorded visual-identity and audio-direction decisions in the README.

### Phase 2: Core Simulation and Tests

Slab model, overlap/overhang geometry, Perfect/combo rules, difficulty progression, score, FSM, and camera model; all core tests pass headlessly; no renderer/window dependency exists in the model. Exit when: `tests/motion.test.ts`, `tests/geometry.test.ts`, `tests/placementOrdering.test.ts`, `tests/perfectCombo.test.ts`, `tests/scoreDifficulty.test.ts`, `tests/cameraIndependence.test.ts`, and `tests/fsmRestart.test.ts` pass with 0 failures; the import-graph test proves `src/simulation/**` imports no renderer/DOM/Electron symbol; `tsc --noEmit` and `eslint .` exit 0.

### Phase 3: Persistence and Determinism

Best score; run replay serialization; corrupt/missing-file handling; determinism tests pass. Exit when: `tests/persistence.test.ts` and `tests/determinism.test.ts` pass with 0 failures; `simulate(seed, steps)` reproduces score, widths, centers, combo sequence, and miss step; core simulation coverage is 100% (SOW-OQ-007).

### Phase 4: First Light (screenshot-gated)

Real titled 720×960 window; real slab and tower; real placement input; capture first-light screenshot before advancing. Exit when: the Electron window opens with title `Favur - Perfect Stack`, 720×960, non-resizable; a real slab and tower render; `SPACE` and left-click place a slab; `visual-proof/02-first-light.png` is captured from the running application and recorded in the manifest.

### Phase 5: Full Gameplay Render (screenshot-gated)

Selected visual identity; finished sprites/art assets; animation; particles; HUD and polished UI; score feedback; slice/fall feedback; Perfect/combo feedback; Title and Game Over screens; capture required screenshots. Exit when: all required art/sprites, animation states, particles, HUD, Title/Ready, Game Over, and new-best screens are present with no placeholder art; `visual-proof/` contains captures for ordinary placement, left/right slice, falling overhang, Perfect, combo, combo milestone, nonzero score, tall tower with elevated camera, and Game Over.

### Phase 6: Audio Integration and Polish (screenshot-gated)

Sound effects and music integration; final animation polish; confirm audio-disabled operation remains playable; capture polished showcase screenshot. Exit when: all required SFX and the music loop/cue are integrated; at least one musical property reacts to tower progress or combo; audio-disabled startup remains playable with identical core gameplay; `visual-proof/` contains the polished showcase screenshot.

### Phase 7: Visual-Proof Sweep

Exercise every visible acceptance criterion; capture any missing progressive evidence; finalize `visual-proof/README.md`. Exit when: every item in the Visual Verification Protocol required-proof list exists in `visual-proof/`; `visual-proof/README.md` lists filename, purpose, application state, input sequence, seed, score/combo, intermediate/final flag, and the shipped art/audio/UI manifest; no intermediate proof was overwritten by final screenshots.

### Phase 8: CI and Packaging

Run formatting/static validation/build; run full automated test suite; GitHub Actions workflow; produce standalone artifact on host platform; launch packaged artifact and verify basic interaction; document Windows/macOS/Linux packaging approach. Exit when: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build`, and `npm test` all exit 0; `.github/workflows/ci.yml` runs the same canonical commands; a standalone Windows artifact is produced, launched, and performs a basic real play sequence with packaged assets resolving outside the repository working directory; the README documents Windows/macOS/Linux packaging.

## Acceptance Criteria

**Gating requirement (graded first):** required progressive `visual-proof/` screenshots and manifest must exist. **Completion without them is failure even if automated tests pass.**

**Window, input, and simulation foundation:**

- [ ] Opens with exact title `Favur - Perfect Stack`, 720×960 drawable area, non-resizable (SG1, SOW-REQ-001) [method:visual_review; check:launched window title bar reads exactly "Favur - Perfect Stack" and the drawable area measures 720x960 with resize disabled]
- [ ] Title shows controls and persisted best score; `SPACE` and left-click support the primary one-button interaction (SG1) [method:visual_review; check:Title screen shows controls text and the persisted best score, and both SPACE and left-click start the run]
- [ ] One physical input produces at most one placement; OS repeat/duplicates cannot multi-place (SG1) [method:test; check:placementOrdering test asserts a repeated keydown with event.repeat=true produces zero additional placements]
- [ ] Gameplay is fixed-step and frame-rate independent (SG1, SOW-REQ-002) [method:test; check:motion test asserts identical state under different render-delta chunking]
- [ ] Moving-slab motion and both travel boundaries follow documented deterministic rules (SG1) [method:test; check:motion test asserts left and right boundary reversal and overshoot reflection]
- [ ] Placement uses the authoritative slab position for the accepted simulation step (SG1, SOW-REQ-002) [method:test; check:placementOrdering test asserts the resolved position equals the step's authoritative centerX]
- [ ] Exact, left, right, tiny-positive, tangent, and miss overlap cases follow documented/tested math (SG1, SOW-REQ-003) [method:test; check:geometry test table covers all six cases with expected intervals]
- [ ] Surviving overlap and overhang widths conserve the incoming slab width within numeric tolerance (SG1, SOW-REQ-003) [method:test; check:geometry test asserts survivingWidth + overhangWidth == movingWidth within NUMERIC_EPSILON]
- [ ] Cosmetic falling overhang cannot affect future support, score, or tower geometry (SG1, SOW-REQ-003) [method:test; check:placementOrdering test asserts a spawned overhang never becomes a support slab]
- [ ] Complete miss ends the run immediately and spawns no next slab (SG1, SOW-REQ-005) [method:test; check:geometry and fsm tests assert miss transitions to GameOver and activeSlab is null]
- [ ] Successful placement scores exactly once and creates exactly one next slab (SG1) [method:test; check:placementOrdering test asserts score delta of 1 and exactly one spawned slab]
- [ ] Perfect uses a named deterministic tolerance with tested boundary semantics (SG1, SOW-REQ-004) [method:test; check:perfectCombo test asserts just-inside, exactly-on, and just-outside tolerance boundaries]
- [ ] Perfect preserves support width; non-Perfect success uses true overlap without hidden snapping (SG1, SOW-REQ-004) [method:test; check:perfectCombo test asserts Perfect survivingWidth == support.width and non-Perfect survivingWidth == true overlap]
- [ ] Combo, run-best combo, persisted-best combo, reset behavior, and configured milestones work correctly (SG2) [method:test; check:perfectCombo test asserts increment, reset, best tracking, and one-shot milestone firing]
- [ ] Difficulty increases deterministically through at least two dimensions, including one gameplay-timing dimension, and remains clamped/fair (SG2) [method:test; check:scoreDifficulty test asserts speed progression, max clamp, and a second difficulty dimension]
- [ ] Seed-controlled approved variation is reproducible and never changes the fundamental overlap formula (SG2, SOW-REQ-002) [method:test; check:determinism test asserts two runs with the same seed produce identical overlap results]
- [ ] Same seed + placement timeline reproduces score, support widths/centers, combo sequence, and miss step (SG2, SOW-REQ-002) [method:test; check:determinism test asserts simulate(seed, steps) equals simulate(seed, steps) for all five observables]
- [ ] Camera tracking keeps tall-tower play readable without changing authoritative geometry (SG1) [method:test; check:cameraIndependence test asserts placement results are identical under different camera offsets]
- [ ] Render interpolation/screen shake are presentation-only (SG1) [method:test; check:cameraIndependence test asserts screen shake does not alter authoritative state]
- [ ] Title → Playing → Game Over → clean restart transitions are deterministic and headlessly tested (SG1) [method:test; check:fsmRestart test asserts each transition and its deterministic outcome]
- [ ] Restart resets score, combo, difficulty, tower, transients, and active slab with no stale state (SG1) [method:test; check:fsmRestart test asserts all six reset to initial values after restart]
- [ ] Repeated restart cycles do not leak timers, handlers, transients, slabs, or looping audio (SG1) [method:test; check:fsmRestart test asserts stable listener, transient, and slab counts across repeated restarts]

**Persistence and failure paths:**

- [ ] Best score and best combo persist across separate launches/model loads (SG2, SOW-REQ-006) [method:test; check:persistence test asserts save then fresh load returns the saved best score and best combo]
- [ ] Missing, empty, corrupt, or incompatible persistence does not crash startup (SG2, SOW-REQ-006) [method:test; check:persistence test asserts loadPersisted returns zero state for each of the four cases without throwing]
- [ ] Failed persistence writes do not crash gameplay (SG2, SOW-REQ-006) [method:test; check:persistence test asserts savePersisted returns false on a read-only path and the run continues]
- [ ] Invalid geometry/timing configuration fails clearly rather than producing NaN/infinite/negative authoritative state (SG4) [method:test; check:scoreDifficulty test asserts InvalidConfigError names the invalid parameter]
- [ ] Active transient/falling objects remain bounded during long play (SG4) [method:test; check:determinism test asserts transient count never exceeds MAX_TRANSIENT_OBJECTS and expires]

**Art, audio, and UI quality:**

- [ ] Final build contains original professional-quality active/settled slab, cut-face, overhang, base, and background art (SG3, SOW-REQ-008) [method:visual_review; check:final gameplay capture shows original slab, cut-face, overhang, base, and background art with no placeholder primitives]
- [ ] Final presentation contains polished Title, HUD, score, combo, Game Over, new-best, and restart UI (SG3, SOW-REQ-008) [method:visual_review; check:captures show polished Title, HUD, score, combo, Game Over, new-best, and restart UI]
- [ ] No programmer-art/debug presentation remains in the normal release UI (SG3, SOW-REQ-008) [method:visual_review; check:release captures contain no debug overlay, raw text, or placeholder art]
- [ ] Required normal-placement, Perfect, cut, overhang, combo, miss/Game Over, and core UI SFX are present and responsive (SG3, SOW-REQ-008) [method:artifact_review; check:src/assets contains a distinct SFX file for each required event and SfxPlayer maps each event]
- [ ] At least one polished gameplay music loop plus an additional title/menu/Game Over treatment or equivalent adaptive structure is present (SG3, SOW-REQ-008) [method:artifact_review; check:src/assets contains a gameplay loop and a title/Game Over cue, and MusicPlayer wires both]
- [ ] At least one music/audio property deliberately reacts to tower progress or combo (SG3, SOW-REQ-008) [method:source_review; check:src/audio/music.ts reads tower progress or combo to change a musical property]
- [ ] Music/SFX never control authoritative simulation timing (SG1) [method:source_review; check:src/simulation imports no audio module and no audio callback mutates simulation state]
- [ ] Audio-unavailable or muted operation remains fully playable and does not change gameplay results (SG3, SOW-REQ-008) [method:test; check:assetAudio test asserts audio-disabled startup produces identical core gameplay]
- [ ] Asset provenance/licensing for bundled non-code assets and third-party fonts is documented (SG3) [method:source_review; check:README lists provenance/licensing for every bundled non-code asset and third-party font]

**Testing, CI, and build:**

- [ ] Core gameplay is testable headlessly with no GUI/render/input/audio/window dependency (SG4, SOW-REQ-007) [method:test; check:import-graph test asserts src/simulation imports no render, audio, input, or Electron symbol]
- [ ] Automated tests cover motion, geometry, placement ordering, Perfect/combo, difficulty, camera independence, FSM, persistence, determinism, lifecycle bounds, and asset/audio smoke paths (SG4, SOW-REQ-007) [method:test; check:npm test runs all eleven sub-suites and exits 0]
- [ ] At least one end-to-end deterministic mini-run covers start → successes → Perfect → combo → miss → persistence → restart (SG4, SOW-REQ-007) [method:test; check:miniRun test asserts the full sequence and its deterministic outcome]
- [ ] The selected language's baseline formatter/static analyzer/type checker/build validation completes with **0 errors — mandatory** (SOW-REQ-007) [method:metric_check; check:npm run format:check, npm run lint, npm run typecheck, and npm run build each exit 0]
- [ ] The selected language's normal automated test command passes with **0 failures — mandatory** and terminates without watch/interactive mode (SG4, SOW-REQ-007) [method:metric_check; check:npm test (vitest run) exits 0 with 0 failures and terminates]
- [ ] The documented run command launches the real application without errors (SOW-REQ-001) [method:visual_review; check:the README run command opens the titled 720x960 window without console errors]
- [ ] GitHub Actions runs all required test and applicable validation/build steps (SG5, SOW-REQ-009) [method:artifact_review; check:.github/workflows/ci.yml runs install, format check, lint, typecheck, test, and build]
- [ ] README documents target language, prerequisites, dependency setup, architecture, coordinate model, timestep, input semantics, contact semantics, Perfect/combo, difficulty, persistence, controls, art/audio identity, asset provenance, validation, tests, run, CI, and packaging (SOW-REQ-007) [method:source_review; check:README contains a section for each of the listed topics]
- [ ] README commands are verified against the finished project (SOW-REQ-007) [method:artifact_review; check:each README command was executed on the finished project and its observed result recorded]

**Packaging and visual proof:**

- [ ] Packaged assets resolve correctly outside the repository working directory (SG5, SOW-REQ-009) [method:artifact_review; check:the launched packaged artifact loads all art, SFX, and music from resources outside the source tree]
- [ ] A standalone host-platform application artifact is produced and successfully launched (SG5, SOW-REQ-009) [method:artifact_review; check:a Windows artifact exists in the release output and launches]
- [ ] The packaged build performs a basic real play sequence without missing assets/startup errors (SG5, SOW-REQ-009) [method:visual_review; check:the packaged build starts a run, places slabs, and reaches Game Over with no missing-asset error]
- [ ] Visual proof includes distinct intermediate and final rendering states (SG3, SOW-REQ-010) [method:artifact_review; check:visual-proof/ contains both intermediate and final captures listed in the manifest]
- [ ] Visual proof includes a real slice, falling overhang, Perfect, combo/milestone, tall tower, Game Over, new best, final art/UI quality, and polished showcase (SG3, SOW-REQ-010) [method:artifact_review; check:visual-proof/ contains a capture for each of the nine named proof items]
## Design Decisions

### [SOW-ADR-001] Deterministic fixed-step simulation for reproducibility

**Status**: Accepted
**Context**: The game requires deterministic reproducibility: given the same seed and placement-input timeline, repeated runs must reproduce slab positions, surviving widths, score, combo state, and game-over step.
**Decision**: Gameplay runs on a fixed simulation timestep independent of rendering framerate. Placement samples the moving slab's position at the exact simulation step when the input is consumed.
**Rationale**: Fixed-step simulation is the only way to guarantee deterministic reproducibility. Sampling at the exact simulation step ensures placement is not affected by rendering framerate.

### [SOW-ADR-002] Visual polish is presentation-only — never alters gameplay truth

**Status**: Accepted
**Context**: Camera motion, particles, falling overhangs, screen shake, interpolation, lighting, and animation are presentation-only. They must not alter gameplay truth.
**Decision**: The camera model is independent of the simulation model. Visual effects are applied after the simulation step and do not feed back into gameplay state.
**Rationale**: Separating presentation from gameplay truth ensures the game is fair and deterministic. A camera that changes placement results or a particle system that affects collision would be a defect.

### [SOW-ADR-003] Original visual identity — no copying of protected assets

**Status**: Accepted
**Context**: The fixture requires original production-quality assets. Copying protected assets from an existing stacking game would violate copyright and defeat the purpose of the creative requirement.
**Decision**: The game uses an original visual identity with original sprites, sound effects, music, and UI. At least three distinct original visual directions are explored during pre-implementation research; one is selected and recorded in the README with rejected alternatives.
**Rationale**: Original assets demonstrate the agent's ability to produce a complete, polished game with a distinct identity.

### [SOW-ADR-004] Electron + HTML5 Canvas 2D + Web Audio render/audio stack

**Status**: Accepted
**Context**: The project is a TypeScript desktop GUI application that must open a fixed 720×960 non-resizable window titled `Favur - Perfect Stack`, render a 2D scene at 60 Hz, play original SFX and music, and ship as a standalone Windows artifact. The host toolchain is node v24.19.0 with npm; no native compilation toolchain is assumed.
**Decision**: Use Electron (latest stable major, 45.x — verified: `openrouter_web_search('Electron latest stable release version December 2026 electron-builder')` → Electron v45.8.2, released Dec 17, 2026) as the windowing shell, HTML5 Canvas 2D as the renderer, and the Web Audio API as the audio backend. The renderer is a single Canvas 2D context driven by a fixed-step accumulator (`src/render/canvas.ts`); audio is `AudioContext`-based (`src/audio/sfx.ts`, `src/audio/music.ts`).
**Rationale**: Electron is the only option that satisfies all four constraints at once: exact window title/size control (`BrowserWindow` `title`/`width`/`height`/`resizable`/`useContentSize`), a 2D immediate-mode renderer with no native build step, a real audio graph, and a first-class Windows packaging path via electron-builder. Rejected alternatives: **Tauri** — requires a Rust toolchain that is not part of the TypeScript baseline and its WebView2 rendering differs across Windows builds, which risks non-reproducible visual proof; **SDL2 bindings** (`sdl2`/`node-sdl`) — native addons require a C++ build toolchain and prebuilt binaries that are not guaranteed on the host, and they provide no audio-graph or text-layout support; **native `node-canvas`** — draws to an offscreen surface with no window, so it cannot satisfy the titled-window requirement, and it is also a native addon. Canvas 2D is chosen over WebGL because the scene is a small number of axis-aligned quads plus particles, where Canvas 2D's deterministic draw order and absence of shader compilation make the visual-proof captures reproducible.

### [SOW-ADR-005] Vitest headless test runner with TypeScript strict mode

**Status**: Accepted
**Context**: The complete authoritative gameplay model must be unit-tested headlessly with no GUI, renderer, input, audio-device, or window-system dependency; the suite must pass with 0 failures, terminate without watch mode, and measure 100% coverage of the core simulation module (SOW-OQ-007). The language baseline is TypeScript with `tsc` and ESLint.
**Decision**: Use Vitest 5.x (`vitest run`, verified: `openrouter_web_search('Vitest latest stable version 2026 Vite 7 TypeScript 5.9 release')` → Vitest 5.1.2 latest stable, requiring Vite >= 6.4.0 and Node.js >= 22.12.0, compatible with host node v24.19.0) as the test runner with `environment: 'node'` in `vitest.config.ts`, and enable TypeScript `strict` (plus `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`) in `tsconfig.json`. Coverage is measured with `vitest run --coverage`.
**Rationale**: Vitest runs TypeScript directly through the Vite transform, so the headless simulation tests need no separate compile step and no `ts-jest`-style transformer configuration; its `node` environment guarantees no DOM or window is available to the core model, which makes the no DOM/Electron import requirement enforceable by a test that scans the import graph. Rejected alternatives: **Jest** — needs `ts-jest` or `babel-jest` plus a separate transform configuration, defaults to a jsdom environment that would mask accidental DOM dependencies, and its watch-mode default conflicts with the non-interactive requirement; **`node:test`** — no built-in coverage instrumentation for the population defined in SOW-OQ-007 and no TypeScript transform without an extra loader. TypeScript `strict` is non-negotiable because the numeric invariants (finite widths, non-negative tolerances, exhaustive `GameState` switches) are only enforced by the compiler at this level.

## Risk Assessment

**Technical risk 1 — geometry computation producing incorrect results for edge cases (Perfect tolerance boundary, asymmetric overhang, zero overlap).** Likelihood: High; Impact: High. Mitigation: the geometry spike during pre-implementation research validates all eight edge cases (exact alignment, left overhang, right overhang, tiny positive overlap, tangent contact, complete miss, support narrower than mover, placement at a travel boundary) before building the full system; `tests/geometry.test.ts` is table-driven over those cases and asserts the conservation invariant directly.

**Technical risk 2 — visual identity exploration producing assets that are inconsistent or placeholder-quality.** Likelihood: Medium; Impact: Medium. Mitigation: the visual identity exploration during pre-implementation research commits to one direction before asset production begins; the committed direction is recorded in the README with the rejected alternatives, and Phase 5 is screenshot-gated so inconsistent art is caught before audio integration.

**Technical risk 3 — audio device unavailability in CI environments.** Likelihood: Low; Impact: Low. Mitigation: audio playback failure degrades gracefully and the game remains playable without audio; `SfxPlayer` and `MusicPlayer` become no-ops when `AudioContext` creation fails, and `tests/assetAudio.test.ts` asserts audio-disabled startup produces identical core gameplay.

**Technical risk 4 — duplicate placement scoring twice due to input timing issues.** Likelihood: Low; Impact: High. Mitigation: the input-timing spike validates that duplicate placement events cannot score twice before building the full system; `InputController` ignores `event.repeat === true`, `GameFSM.canAcceptPlacement()` is false while a placement is in flight, and `tests/placementOrdering.test.ts` asserts one physical action resolves one slab exactly once.

**Timeline risk — the visual identity exploration is the critical path.** Likelihood: Low; Impact: High. Mitigation: the visual identity exploration is the first deliverable; all other work is blocked until the direction is committed. Phase 1 exit criteria require the selected identity and audio direction to be recorded before Phase 2 begins.

**Packaging risk — the packaged Windows artifact resolves assets relative to the source working directory instead of the application resources directory.** Likelihood: Medium; Impact: High. Mitigation: `src/render/sprites.ts` resolves every asset path relative to the application resources directory (`process.resourcesPath` / `app.getAppPath()`), never `process.cwd()`; the Phase 1 GUI + packaging spike produces a launchable artifact before asset production; Phase 8 launches the packaged artifact from outside the repository and performs a real play sequence; `tests/assetAudio.test.ts` exercises the packaged-resource resolution path non-interactively.

**Asset-production risk — authored art, SFX, and music consume more time than the phase budget allows, leaving placeholder art in the final build.** Likelihood: Medium; Impact: High. Mitigation: the Phase 1 asset/UI direction pass and audio direction pass fix the complete asset manifest (every sprite, effect, UI element, SFX event, and music cue with its production format) before production starts, so the remaining work is execution rather than exploration; the manifest is the Phase 5 and Phase 6 exit checklist; `AssetLoadError` names any missing required asset so an incomplete asset set fails validation rather than shipping invisibly.

## Open Questions & Assumptions

| ID | Question | Status |
|---|---|---|
| SOW-OQ-001 | What visual identity should be used for the game? | RESOLVED |
| SOW-OQ-002 | What Perfect tolerance and difficulty progression constants produce good game feel? | RESOLVED |
| SOW-OQ-003 | Which GUI/windowing shell should the TypeScript desktop application use? | ASSUMED |
| SOW-OQ-004 | Which 2D renderer should draw the 720×960 scene? | ASSUMED |
| SOW-OQ-005 | Which audio backend should play SFX and music? | ASSUMED |
| SOW-OQ-006 | Which test runner should execute the headless simulation suite? | ASSUMED |
| SOW-OQ-007 | What is the measured population for the 100% core-simulation coverage target? | ASSUMED |
| SOW-OQ-008 | What is the canonical non-interactive test command and CI matrix? | ASSUMED |
| SOW-OQ-009 | Which packaging tool produces the standalone Windows artifact? | ASSUMED |
| SOW-OQ-010 | What are the named gameplay constants (timestep, speeds, Perfect tolerance, milestones, slab/base dimensions, travel bounds)? | ASSUMED |

### Resolved

#### [SOW-OQ-001] Visual identity selection

**Status**: RESOLVED
**Question**: What visual identity should be used for the game?
**Impact**: The visual identity affects every sprite, UI element, and audio direction. A poor choice produces an incoherent product.
**Resolution**: The visual identity is selected during pre-implementation research by producing at least three distinct original visual directions and evaluating them against the cohesion and quality bar. The committed identity is recorded in the README with rejected alternatives. The exact identity is instance-specific and determined by the implementer.
**Provenance**: imported
**Source Text**: "The visual identity is selected during pre-implementation research by producing at least three distinct original visual directions and evaluating them against the cohesion and quality bar. The committed identity is recorded in the README with rejected alternatives. The exact identity is instance-specific and determined by the implementer." (spec.md §Open Questions & Assumptions, SOW-OQ-001 Resolution, line 744)

#### [SOW-OQ-002] Perfect tolerance and difficulty progression calibration

**Status**: RESOLVED
**Question**: What Perfect tolerance and difficulty progression constants produce good game feel?
**Impact**: Constants that are too extreme make the game unplayable; constants that are too forgiving make it trivial.
**Resolution**: Constants are calibrated during the geometry and simulation spikes. The implementer tunes them for feel, documents them as named constants in one clear configuration location, and covers them with tests. The exact values are instance-specific and determined by the implementer.
**Provenance**: imported
**Source Text**: "Constants are calibrated during the geometry and simulation spikes. The implementer tunes them for feel, documents them as named constants in one clear configuration location, and covers them with tests. The exact values are instance-specific and determined by the implementer." (spec.md §Open Questions & Assumptions, SOW-OQ-002 Resolution, line 751)

#### [SOW-OQ-003] GUI/windowing shell — Electron

**Status**: ASSUMED
**Question**: Which GUI/windowing shell should the TypeScript desktop application use?
**Impact**: The window shell determines how the exact title `Favur - Perfect Stack`, the 720×960 non-resizable drawable area, keyboard/mouse input, and the standalone Windows artifact are produced. Every render, input, and packaging module depends on it.
**Resolution**: Electron (latest stable major, 45.x). Verified: `openrouter_web_search('Electron latest stable release version December 2026 electron-builder')` → Electron v45.8.2 (released Dec 17, 2026), bundling Node.js 24.24.0, compatible with host node v24.19.0. `src/main.ts` creates the `BrowserWindow` with `title: 'Favur - Perfect Stack'`, `width: 720`, `height: 960`, `resizable: false`, `useContentSize: true`. Authored default — architect confirms against installed runtime before code is written. Rejected: Tauri (Rust toolchain outside the TypeScript baseline), SDL2 bindings (native addon, no window-title control path).
**Provenance**: interpretation
**Disposition**: provisional
**Source Text**: "Choose an appropriate GUI/windowing and 2D drawing approach for the selected language and environment." (spec.md §Working Agreement preamble, line 11)

#### [SOW-OQ-004] 2D renderer — HTML5 Canvas 2D

**Status**: ASSUMED
**Question**: Which 2D renderer should draw the 720×960 scene?
**Impact**: The renderer determines the draw order, the sprite pipeline, and whether the visual-proof captures are reproducible. `src/render/canvas.ts`, `sprites.ts`, `animation.ts`, `particles.ts`, `hud.ts`, and `screens.ts` all depend on it.
**Resolution**: HTML5 Canvas 2D, one context on a 720×960 canvas, driven by a fixed-step accumulator in `src/render/canvas.ts`. Authored default — architect confirms against installed runtime before code is written. Rejected: WebGL (shader compilation and GPU-dependent rasterization make visual-proof captures non-reproducible for a scene of axis-aligned quads plus particles); native `node-canvas` (offscreen only, no window).
**Provenance**: interpretation
**Disposition**: provisional
**Source Text**: "Use an appropriate GUI/windowing and 2D renderer." (spec.md §Technical Requirements, line 401)

#### [SOW-OQ-005] Audio backend — Web Audio API

**Status**: ASSUMED
**Question**: Which audio backend should play SFX and music?
**Impact**: The audio backend determines how `SfxPlayer` and `MusicPlayer` schedule, loop, and mix sound, and how audio-unavailable operation degrades. It must never control the gameplay clock.
**Resolution**: Web Audio API (`AudioContext`), wrapped by `src/audio/sfx.ts` (`SfxPlayer.play(event)`) and `src/audio/music.ts` (`MusicPlayer`). If `AudioContext` creation fails or no audio device exists, both become no-ops and the game remains fully playable with identical core gameplay. Authored default — architect confirms against installed runtime before code is written. Rejected: HTML5 `<audio>` elements (no sample-accurate scheduling or gain graph, audible gaps at loop points); native audio addons (build toolchain not assumed on the host).
**Provenance**: interpretation
**Disposition**: provisional
**Source Text**: "Audio playback failure or absence of an audio device must not make the game unusable." (spec.md §Rendering and Audio, line 143)

#### [SOW-OQ-006] Test runner — Vitest

**Status**: ASSUMED
**Question**: Which test runner should execute the headless simulation suite?
**Impact**: The test runner determines the non-interactive test command, the coverage instrumentation, and the guarantee that no DOM or window is available to the core model.
**Resolution**: Vitest 5.x with `environment: 'node'` in `vitest.config.ts`, invoked as `vitest run` (never watch mode). Verified: `openrouter_web_search('Vitest latest stable version 2026 Vite 7 TypeScript 5.9 release')` → Vitest 5.1.2 latest stable, requiring Vite >= 6.4.0 and Node.js >= 22.12.0, compatible with host node v24.19.0. Authored default — architect confirms against installed runtime before code is written. Rejected: Jest (needs `ts-jest`/`babel-jest`, jsdom default masks DOM dependencies, watch-mode default); `node:test` (no built-in coverage instrumentation for the SOW-OQ-007 population).
**Provenance**: interpretation
**Disposition**: provisional
**Source Text**: "pytest (or the target language's idiomatic test framework) is mandatory — never grade on \"runnable\" alone." (spec.md §Testing Requirements, line 492)

#### [SOW-OQ-007] Coverage population definition for the 100% core-simulation target

**Status**: ASSUMED
**Question**: What is the measured population for the 100% core-simulation coverage target?
**Impact**: The coverage target is meaningless until the measured file population is named. Phase 3 exit criteria and the coverage AC depend on it.
**Resolution**: The measured population is the `src/simulation/**` and `src/persistence/**` trees only — `constants.ts`, `types.ts`, `slab.ts`, `geometry.ts`, `perfect.ts`, `difficulty.ts`, `score.ts`, `fsm.ts`, `camera.ts`, `run.ts`, `index.ts`, `bestScore.ts`, `replay.ts` — measured with `vitest run --coverage`. `src/render/**`, `src/audio/**`, `src/input/**`, `src/demo/**`, and `src/main.ts` are excluded from the 100% target because they require a window, an audio device, or a DOM. The imported target remains 100% for the core simulation module; this row only names the population it is measured over. Authored default — architect confirms against installed runtime before code is written.
**Provenance**: interpretation
**Disposition**: provisional
**Source Text**: "Coverage target: 100% for the core simulation module (motion, geometry, Perfect/combo, score/difficulty, FSM, persistence, determinism)." (spec.md §Testing Requirements, line 581)

#### [SOW-OQ-008] Canonical non-interactive test command and CI matrix

**Status**: ASSUMED
**Question**: What is the canonical non-interactive test command and CI matrix?
**Impact**: The README, the CI workflow, and the acceptance criteria must name the same commands; a mismatch makes the CI/build AC unverifiable.
**Resolution**: Canonical commands: `npm ci` (install), `npm run format:check` (`prettier --check .`), `npm run lint` (`eslint .`), `npm run typecheck` (`tsc --noEmit`), `npm test` (`vitest run`), `npm run build`, `npm run dist` (`electron-builder`). `.github/workflows/ci.yml` runs those same commands on `windows-latest` with the host Node version (node 24.x), no watch mode, no interactive step. Authored default — architect confirms against installed runtime before code is written.
**Provenance**: interpretation
**Disposition**: provisional
**Source Text**: "**GitHub Actions CI** runs tests plus all applicable format/static/type/build validation." and "CI should use the same canonical commands documented for local verification." (spec.md §Build & Tooling Requirements, lines 418–419)

#### [SOW-OQ-009] Packaging tool — electron-builder

**Status**: ASSUMED
**Question**: Which packaging tool produces the standalone Windows artifact?
**Impact**: The standalone artifact AC, the packaged-asset-resolution AC, and the Phase 8 exit criteria all depend on the packaging tool and its output path.
**Resolution**: electron-builder 26.x (`electron-builder.yml`, `npm run dist`), targeting Windows `nsis` and `portable`. Verified: `openrouter_web_search('Electron latest stable release version December 2026 electron-builder')` → electron-builder 26.18.1 is the current stable. Output under `release/`. Authored default — architect confirms against installed runtime before code is written. Rejected: Electron Forge (heavier scaffold, less direct control of the portable target); manual zip of the unpacked app (no installer, no resources-path guarantee).
**Provenance**: interpretation
**Disposition**: provisional
**Source Text**: "Actually produce and launch a standalone host-platform artifact when feasible." and "Packaged asset resolution must work outside the repository/source working directory." (spec.md §Build & Tooling Requirements, lines 422–423)

#### [SOW-OQ-010] Named gameplay constants

**Status**: ASSUMED
**Question**: What are the named gameplay constants (timestep, speeds, Perfect tolerance, milestones, slab/base dimensions, travel bounds)?
**Impact**: Every simulation module reads these values; tests assert against them; the README documents them. Without a single named set, the geometry, motion, Perfect, and difficulty tests cannot be written.
**Resolution**: All constants live in `src/simulation/constants.ts` and nowhere else: `SIM_TIMESTEP_MS = 16.6667` (60 Hz), `INITIAL_SLAB_SPEED_PX_PER_STEP = 4`, `SPEED_INCREMENT_PER_LEVEL = 0.35`, `MAX_SLAB_SPEED_PX_PER_STEP = 12`, `PERFECT_TOLERANCE_PX = 4`, `COMBO_MILESTONES = [3, 5, 10]`, `SLAB_WIDTH_PX = 240`, `SLAB_HEIGHT_PX = 48`, `BASE_WIDTH_PX = 300`, `TRAVEL_MIN_X = 120`, `TRAVEL_MAX_X = 600`, `CAMERA_TRACK_THRESHOLD_LEVEL = 8`, `MAX_TRANSIENT_OBJECTS = 32`, `OVERHANG_LIFETIME_MS = 900`, `NUMERIC_EPSILON = 1e-6`. These are authored defaults calibrated for feel; the implementer may tune them during the geometry and simulation spikes provided they stay named in this one module, are covered by tests, and are documented in the README. Authored default — architect confirms against installed runtime before code is written.
**Provenance**: interpretation
**Disposition**: provisional
**Source Text**: "Constants are calibrated during the geometry and simulation spikes. The implementer tunes them for feel, documents them as named constants in one clear configuration location, and covers them with tests. The exact values are instance-specific and determined by the implementer." (spec.md §Open Questions & Assumptions, SOW-OQ-002 Resolution, line 751)

## Domain / Simulation Model

The authoritative model is a headless, pure-function simulation over a one-dimensional stacking world. Every type named below is defined in `src/simulation/types.ts`; every numeric value is a named constant in `src/simulation/constants.ts` (SOW-OQ-010). Nothing in this model imports a renderer, DOM, input, audio, or Electron symbol.

### Entities and fields

**`Slab`** — one authoritative slab. Fields: `id: number` (stable, unique, monotonically assigned within a run); `level: number` (integer world level; `0` is the base, and each successful placement adds exactly `1`); `centerX: number` (horizontal centre, world pixels); `width: number` (pixels); `height: number` (pixels); `role: 'base' | 'moving' | 'placed'` (base = foundation, moving = active slab, placed = settled support); `direction: -1 | 1` (movement direction while active); `speed: number` (pixels per simulation step while active); `scored: boolean` (true once this slab has been counted in the score).

**`RunState`** — the complete authoritative state of one run: `seed: number`; `step: number` (count of fixed simulation steps executed in this run); `score: number`; `combo: number`; `bestCombo: number`; `level: number`; `tower: Slab[]` (settled slabs, base first); `activeSlab: Slab | null`; `state: GameState`; `placementSteps: number[]` (simulation-step index of every accepted placement, in order).

**`PlacementResult`** — the outcome of one accepted placement: `kind: 'miss' | 'success' | 'perfect'`; `survivingWidth`; `survivingCenterX`; `leftOverhang`; `rightOverhang`; `overhangWidth`; `comboAfter`; `scoreAfter`; `milestoneFired: boolean`.

**`OverlapResult`** — the raw interval-math output: `overlapLeft`, `overlapRight`, `overlapWidth`, `survivingCenterX`, `leftOverhang`, `rightOverhang`, `overhangWidth`.

**`SimConfig`** — the complete named constant set (see `src/simulation/constants.ts` and SOW-OQ-010).

**`GameState`** — `'Title' | 'Playing' | 'GameOver'`.

**`DifficultyState`** — `{ level, speedPxPerStep, parallaxIntensity, materialTier }`, derived deterministically from run state.

**`ReplayRecord`** — `{ seed, placementSteps, finalScore, bestCombo, deathStep, configVersion }`.

**`PersistedData`** — `{ bestScore, bestCombo }` (the minimum persisted set).

**Relationships.** `tower` is an append-only list of `placed` slabs whose last element is the current support. `activeSlab` is the single `moving` slab one level above that support. `PlacementResult` is derived from the support and the active slab and is never stored as authority. Cosmetic falling-overhang objects are derived from `PlacementResult` and are never read back by the simulation.

### Coordinate conventions

- **Screen space**: origin `(0, 0)` at the top-left of the 720×960 drawable area; `+X` right; `+Y` down; logical pixels.
- **World space**: `+X` right in pixels; vertical position is the integer `level`, increasing upward. A slab at `level` occupies the world vertical band `[level * SLAB_HEIGHT_PX, level * SLAB_HEIGHT_PX + SLAB_HEIGHT_PX]` measured upward from the top of the base platform.
- **Slab horizontal representation**: centre-based. A slab's interval is `[centerX - width / 2, centerX + width / 2]`; `intervalOf(slab)` returns it.
- **Camera offset**: a non-negative vertical world offset subtracted from world Y to obtain screen Y. Presentation only; it never enters `centerX`, `width`, overlap, or Perfect evaluation.
- **Units**: pixels for X, width, and height; integer levels for Y; milliseconds for time; pixels per simulation step for speed.
- **Numeric model**: IEEE-754 double precision. Outcome-deciding comparisons use `NUMERIC_EPSILON = 1e-6`; `NaN` and `Infinity` are defects and raise `InvalidNumericStateError`. Tests use exact equality only where the arithmetic is exact.

### Fixed-step clock and bounded catch-up

- `SIM_TIMESTEP_MS = 16.6667` (60 Hz) is the only clock the simulation knows. `step(state, config)` advances exactly one timestep and is a pure function of `(state, config)`.
- The renderer feeds a fixed-step accumulator: `accumulator += min(frameDeltaMs, MAX_FRAME_DELTA_MS)`; then `while (accumulator >= SIM_TIMESTEP_MS && stepsThisFrame < MAX_CATCHUP_STEPS) { step(); accumulator -= SIM_TIMESTEP_MS; stepsThisFrame++; }`.
- **Bounded catch-up policy**: at most `MAX_CATCHUP_STEPS = 5` simulation steps are executed per rendered frame. When that cap is reached, the remaining accumulated time is dropped (`accumulator = 0`) rather than carried forward. `MAX_FRAME_DELTA_MS = 100` caps a single frame delta before accumulation. Both values are authored defaults (provisional) recorded in `src/simulation/constants.ts` alongside the SOW-OQ-010 set; they never change the result of a given sequence of simulation steps.
- Rendering may run faster or slower than 60 Hz. Wall-clock frame duration cannot change slab X, direction, difficulty, placement result, score, or combo. Render interpolation is presentation-only and never feeds back into the model.
- Tests advance the model by explicit `step()` calls; no test sleeps or opens a window.

### Placement resolution ordering (11 steps)

An accepted placement performs these steps in this effective order; the ordering is documented in `src/simulation/run.ts` and asserted by `tests/placementOrdering.test.ts`:

1. sample the authoritative active-slab position at the accepted simulation step;
2. stop/freeze the active slab for resolution;
3. identify the support slab (top of `tower`);
4. compute overlap and overhang (`computeOverlap`);
5. classify miss / success / Perfect;
6. create the new support slab, or transition to Game Over on a miss;
7. update the canonical score (+1 success or Perfect, +0 miss);
8. update combo / Perfect state (`applyCombo`);
9. create cosmetic overhang and effect descriptors (never authoritative);
10. update difficulty from the new run state;
11. spawn exactly one next moving slab if the run continues.

### Contact semantics and overlap geometry

- `overlapLeft = max(supportLeft, movingLeft)`; `overlapRight = min(supportRight, movingRight)`; `overlapWidth = max(0, overlapRight - overlapLeft)`; `survivingCenterX = (overlapLeft + overlapRight) / 2`.
- **Zero-width (tangent) contact is a miss**: `isMiss(result)` is true when `overlapWidth <= 0`. A complete miss ends the run immediately, transitions to `GameOver`, sets `activeSlab = null`, and spawns no next slab.
- Any strictly positive overlap survives, however narrow. No hidden positive minimum overlap is invented.
- **Conservation invariant**: `survivingWidth + overhangWidth = movingWidth` within `NUMERIC_EPSILON`, asserted by `assertConservation`.
- An ordinary successful placement creates a new support whose width is exactly the legal overlap width. Authoritative widths are never negative.

### Perfect metric and combo milestones

- **Metric**: `isPerfect(support, moving, config)` is `Math.abs(moving.centerX - support.centerX) <= PERFECT_TOLERANCE_PX` (default `4` px), evaluated only after the placement is confirmed not to be a miss. Perfect cannot rescue a true miss.
- **Perfect effect**: surviving width is snapped to `support.width`; `overhangWidth = 0`; no overhang is spawned; combo increments; the rendered slab may snap into exact alignment only after Perfect has been determined.
- **Non-Perfect success**: surviving width is the true overlap width; combo resets to `0`.
- **Milestones**: `COMBO_MILESTONES = [3, 5, 10]`. `milestoneFired` is true exactly once when the new combo equals a milestone value. Tracked values: current `combo`, run `bestCombo`, and persisted `bestCombo`.

### Difficulty dimensions

- `speedForLevel(level, config) = min(INITIAL_SLAB_SPEED_PX_PER_STEP + level * SPEED_INCREMENT_PER_LEVEL, MAX_SLAB_SPEED_PX_PER_STEP)` — the gameplay-timing dimension.
- A second dimension advances with the same deterministic state: background/parallax intensity and slab material tier (`DifficultyState.parallaxIntensity`, `DifficultyState.materialTier`) — presentation-only, never altering geometry.
- Difficulty is derived only from run state (`level` / `score`), never from render delta or FPS; speed is clamped at `MAX_SLAB_SPEED_PX_PER_STEP`; `PERFECT_TOLERANCE_PX` is never negative; no difficulty state may produce impossible placement geometry.

### Seeded reproducibility model

- Every run carries a deterministic `seed`. The seed may influence background variation, particles, material variation, and any approved deterministic motion/difficulty variation. It never alters the fundamental overlap formula.
- Diagnostic metadata retained per run: `seed`, accepted placement simulation-step indices (`placementSteps`), final score, best combo, miss/death step, and `configVersion`.
- Headless equality requirement: `simulate(seed, placementSteps, config)` must equal `simulate(seed, placementSteps, config)` for score, support widths, support centres, combo sequence, and miss step.
- **Model invariants**: conservation holds within `NUMERIC_EPSILON`; no negative authoritative widths; no `NaN`/`Infinity`; at most one moving slab and at most one placement in flight; a placement scores at most once; exactly one next slab spawns per success and none on a miss; cosmetic transients are bounded by `MAX_TRANSIENT_OBJECTS = 32` and expire after `OVERHANG_LIFETIME_MS = 900` ms.

## Visual Layout Requirements

- **Window title**: exactly `Favur - Perfect Stack`.
- **Drawable area**: exactly **720×960** logical pixels, portrait, non-resizable (`BrowserWindow` `width: 720`, `height: 960`, `resizable: false`, `useContentSize: true`). There is no responsive reflow; the layout is authored once for 720×960. The canvas backing store may be scaled by `devicePixelRatio`, but every layout coordinate below is a logical pixel.
- **Origin convention**: `(0, 0)` at the top-left of the drawable area; `+X` right; `+Y` down.
- **Central tower axis**: `x = 360`. The base platform and every settled slab are horizontally centred on this axis when aligned; the base platform spans `x ∈ [210, 510]` (`BASE_WIDTH_PX = 300`).
- **Base platform**: top edge at `y = 880`, height `SLAB_HEIGHT_PX = 48`, so it occupies `y ∈ [880, 928]`.
- **Active slab travel range**: `centerX ∈ [TRAVEL_MIN_X, TRAVEL_MAX_X] = [120, 600]`, one world level above the current support. `SLAB_WIDTH_PX = 240`, `SLAB_HEIGHT_PX = 48`.
- **HUD band**: `y ∈ [0, 96]`, horizontal margin `32` px. Current score: top-left, left-aligned at `(32, 24)`, 48 px bold tabular numerals. Best score: top-right, right-aligned to `x = 688`, baseline `y = 24`, 24 px medium. Perfect/combo state: horizontally centred on `x = 360`, `y ∈ [24, 64]`, 24 px bold. Milestone message: centred on `x = 360`, `y = 112`, 28 px bold, brief fade.
- **Playfield band**: `y ∈ [96, 880]`. The active slab and its support must remain inside the vertical band `y ∈ [240, 720]` at all times.
- **Camera tracking region**: the camera begins tracking upward once the tower reaches `CAMERA_TRACK_THRESHOLD_LEVEL = 8`, keeping the support top near `y = 720` and the active slab inside the playfield band. Camera motion moves screen Y only; it never changes slab X or width.
- **Bottom prompt band**: `y ∈ [880, 960]` — restart prompt and control hints on Title and Game Over; empty during play.
- **Z-ordering** (back to front): (1) far background depth layer; (2) near background depth layer; (3) base platform; (4) settled tower slabs; (5) exposed cut faces; (6) falling overhang pieces; (7) active moving slab; (8) placement particles; (9) Perfect / combo / miss effects; (10) HUD; (11) Title, Game Over, and new-best overlays; (12) debug overlay (development only, never in release presentation).
- **State-by-state layout**:
  - **Title / Ready** — title/logo treatment centred on `x = 360` around `y = 300`; controls text beneath it; persisted best score below the controls; optional idle tower/slab preview on the tower axis; bottom prompt band shows the start prompt. Gameplay simulation does not advance.
  - **Playing** — HUD band plus playfield; UI stays minimal and never obscures the tower or the active slab.
  - **Game Over** — a dimmed panel overlays the playfield but leaves the final tower visible; shows run score, best score, best combo, new-best treatment when applicable, and the restart prompt in the bottom band.
- **Debug overlay**: top-left corner, 12 px monospace, showing state, simulation step, score, combo, seed, active slab X/width, and support width. Toggled by a documented key or flag; excluded from normal release presentation and from all release screenshots.

## Creative Requirements

**Committed identity — "Aurora Slate".** Edge-lit frosted glass slabs stacked against a deep indigo night sky, with a warm amber cut face and a cyan Perfect pulse. The material story is *glass and light*: every slab is a translucent pane with a bright top edge, an inner refraction band, and a crisp 2 px outline; a slice exposes a warm amber cut face that glows briefly before the overhang falls away. The tower reads as a lit architectural stack against a slow parallax sky with two depth layers (distant ridge silhouettes and drifting light motes).

**Rejected alternatives (evaluated during pre-implementation research, not used):**

1. **"Stone Monolith"** — matte carved granite blocks with chiselled edges and dust particles. Rejected: low contrast between the active slab and settled slabs at 720×960, weak Perfect feedback (stone has no natural glow), and heavy texture work that risks ambiguous slab edges.
2. **"Confection"** — pastel frosted-cake slabs with sprinkle particles. Rejected: the palette collides with the score/HUD text contrast, the tone undercuts the precision-arcade feel, and the falling-overhang separation is hard to read against a light background.

**Palette (authored defaults, provisional — single source `src/render/palette.ts`):**

| Token | Hex | Use |
|---|---|---|
| `BG_DEEP` | `#0B1026` | Far background base |
| `BG_MID` | `#141B3D` | Near background depth layer |
| `BG_RIDGE` | `#1E2A5A` | Distant ridge silhouettes |
| `SLAB_FILL` | `#2E4A8C` | Settled slab body |
| `SLAB_EDGE` | `#7FD8FF` | Slab top edge / outline |
| `SLAB_ACTIVE` | `#4FA8FF` | Active moving slab body |
| `SLAB_ACTIVE_EDGE` | `#E8F7FF` | Active slab outline (brightest edge on screen) |
| `CUT_FACE` | `#FFB347` | Exposed cut face |
| `CUT_FACE_GLOW` | `#FFD98A` | Cut-face glow |
| `PERFECT` | `#5CF2E0` | Perfect pulse and combo aura |
| `COMBO_MILESTONE` | `#FFE066` | Milestone message and burst |
| `MISS` | `#FF5C7A` | Miss / Game Over accent |
| `HUD_TEXT` | `#F2F6FF` | Primary HUD and UI text |
| `HUD_MUTED` | `#8FA3C8` | Secondary text, best score, hints |
| `PANEL_FILL` | `#0E1530` | Title / Game Over panel fill (90% alpha) |
| `NEW_BEST` | `#FFD166` | New-best badge and text |

**Typography:** UI and HUD use **Space Grotesk** (SIL Open Font License 1.1 — verified: `openrouter_web_search('Space Grotesk font license SIL Open Font License 1.1 Google Fonts')` → OFL 1.1 per `github.com/google/fonts/ofl/spacegrotesk/OFL.txt` and `github.com/floriankarsten/space-grotesk`), bundled under `src/assets/fonts/` with its license file and documented in the README provenance list. Weights: 700 (title, score, milestone), 500 (labels, best score), 400 (controls, hints). Score numerals use tabular figures. Debug overlay uses the system monospace stack at 12 px. Sizes are the layout sizes in Visual Layout Requirements (48 / 28 / 24 px).

**Slab readability rules (non-negotiable regardless of theme):**

- Slab edges are readable: every slab carries a ≥2 px outline in `SLAB_EDGE` (settled) or `SLAB_ACTIVE_EDGE` (active).
- The active slab is obvious: it is the only slab drawn in `SLAB_ACTIVE` with a `SLAB_ACTIVE_EDGE` outline and a subtle top-edge highlight; settled slabs never use that fill.
- Support width is visually understandable: the support slab's left and right edges are drawn as full-height vertical lines, and the surviving overlap is visibly the intersection of the two intervals.
- The cut line is clear: the cut face is drawn in `CUT_FACE` at the exact overlap boundary, 4 px wide, before the overhang separates.
- Surviving and falling geometry separate visibly: the overhang piece detaches with a 2 px gap and a downward acceleration, never overlapping the surviving slab.
- Decorative bevels, glows, and textures never make the true placement boundary ambiguous: glow is additive and drawn outside the 2 px outline; the authoritative edge is always the crisp outline.

**Uniqueness pressure.** The final screenshot must read as this project's own title — the Aurora Slate glass-and-light identity, not an imitation of an existing stack game, default primitives, or tutorial art. No default Canvas primitives remain in the release presentation; every slab, cut face, overhang, particle, and panel is authored art or an authored procedural treatment in this palette.

**Short-form readability.** A viewer of a screen recording must immediately identify, without explanation: the active slab, the tower/support, the slice, the score, the Perfect/combo state, and the miss. UI stays text-light: at most the score, best score, combo state, and a short milestone word are visible during play.

**Mechanic purity.** No inventory, combat, power-ups that invalidate placement geometry, multiple simultaneous towers, building management, currency progression, or unrelated minigames.

## Art, Audio & UI Production

All assets are original and authored for this project (Aurora Slate identity). They live under `src/assets/` with the layout documented in `src/assets/README.md` so another developer can replace or extend the identity. Every file's provenance and license is listed in the README. Placeholder art or audio must not remain in the final build. Formats below are authored defaults (provisional); the Phase 1 asset/UI direction pass fixes the final manifest.

### Sprite Requirements

| Asset | File | Format / size | Minimum | Quality constraint |
|---|---|---|---|---|
| Moving slab | `src/assets/sprites/slab-active.png` | PNG, 240×48 (2× backing 480×96) | 1 | `SLAB_ACTIVE` fill, `SLAB_ACTIVE_EDGE` 2 px outline, top-edge highlight |
| Settled tower slab | `src/assets/sprites/slab-settled.png` | PNG, 240×48 (2× backing 480×96) | 1 | `SLAB_FILL` body, `SLAB_EDGE` 2 px outline, inner refraction band |
| Exposed cut face | `src/assets/sprites/cut-face.png` | PNG, 8×48 (2× backing 16×96) | 1 | `CUT_FACE` core with `CUT_FACE_GLOW` edge, 4 px logical width |
| Falling overhang piece | `src/assets/sprites/overhang.png` | PNG, 240×48 (2× backing 480×96) | 1 | Same material as settled slab, no outline on the cut side |
| Base platform | `src/assets/sprites/base.png` | PNG, 300×48 (2× backing 600×96) | 1 | `SLAB_FILL` body, `SLAB_EDGE` outline, grounded shadow |
| Background | `src/assets/sprites/bg-sky.png` | PNG, 720×960 | 1 | `BG_DEEP` → `BG_MID` vertical gradient with subtle grain |
| Depth layer 1 (far) | `src/assets/sprites/bg-ridge-far.png` | PNG, 720×960, tileable horizontally | 1 | `BG_RIDGE` silhouettes, low contrast |
| Depth layer 2 (near) | `src/assets/sprites/bg-motes.png` | PNG, 720×960, tileable | 1 | Light motes, parallax at 0.5× tower scroll |
| Placement particles | `src/assets/sprites/particle-placement.png` | PNG, 16×16 | 1 | Soft white-cyan dot, additive |
| Perfect effect | `src/assets/sprites/fx-perfect.png` | PNG, 256×256 | 1 | `PERFECT` ring + radial glow, additive |
| Combo milestone effect | `src/assets/sprites/fx-milestone.png` | PNG, 256×256 | 1 | `COMBO_MILESTONE` burst |
| Miss / failure effect | `src/assets/sprites/fx-miss.png` | PNG, 256×256 | 1 | `MISS` shard burst |
| Title / logo treatment | `src/assets/sprites/title-logo.png` | PNG, 560×220 | 1 | Aurora Slate wordmark with glass slab motif |
| Score / HUD frame | `src/assets/sprites/hud-frame.png` | PNG, 720×96 | 1 | Subtle top band, no opaque block over the playfield |
| Game Over panel | `src/assets/sprites/panel-gameover.png` | PNG, 560×420 | 1 | `PANEL_FILL` at 90% alpha, 2 px `SLAB_EDGE` border |
| New-best treatment | `src/assets/sprites/new-best.png` | PNG, 360×96 | 1 | `NEW_BEST` badge and text treatment |

Sprites may be raster, vector, or authored procedural visuals; if a sprite is drawn procedurally at runtime, the equivalent authored draw routine lives in `src/render/sprites.ts` and must produce the same visual result as the table above. No default Canvas primitives in the release presentation.

### Sound-Effect Requirements

| Event | File | Format | Duration | Quality constraint |
|---|---|---|---|---|
| Normal placement | `src/assets/sfx/placement.wav` | WAV 44.1 kHz mono 16-bit | 80–200 ms | Soft glass-on-glass tap, prompt attack |
| Perfect placement | `src/assets/sfx/perfect.wav` | WAV 44.1 kHz mono 16-bit | 200–450 ms | Bright bell-like chime, clearly distinct from placement |
| Slice / cut | `src/assets/sfx/slice.wav` | WAV 44.1 kHz mono 16-bit | 120–300 ms | Short glass shear |
| Overhang fall / whoosh / impact | `src/assets/sfx/overhang-fall.wav` | WAV 44.1 kHz mono 16-bit | 250–600 ms | Descending whoosh ending in a soft impact |
| Combo milestone | `src/assets/sfx/combo-milestone.wav` | WAV 44.1 kHz mono 16-bit | 300–700 ms | Rising arpeggio sting |
| Complete miss | `src/assets/sfx/miss.wav` | WAV 44.1 kHz mono 16-bit | 300–600 ms | Dull shatter, low pitch |
| Game Over / death | `src/assets/sfx/game-over.wav` | WAV 44.1 kHz mono 16-bit | 600–1200 ms | Falling two-note cadence |
| UI start / confirm | `src/assets/sfx/ui-start.wav` | WAV 44.1 kHz mono 16-bit | 80–200 ms | Crisp click |
| Restart | `src/assets/sfx/ui-restart.wav` | WAV 44.1 kHz mono 16-bit | 80–250 ms | Rising click |
| Mute / toggle feedback | `src/assets/sfx/mute-toggle.wav` | WAV 44.1 kHz mono 16-bit | 60–150 ms | Short tick |

Quality constraints: every SFX begins within 20 ms of the trigger; all ten are distinguishable by ear; peak level is normalized to −3 dBFS and no SFX clips when several play in rapid succession (gain staging in `src/audio/sfx.ts`); each SFX fits the Aurora Slate glass-and-light material language. `SfxPlayer.play(event)` maps one event to one file; a missing file raises `AssetLoadError` at validation.

### Music Requirements

| Cue | File | Format | Duration | Quality constraint |
|---|---|---|---|---|
| Gameplay loop | `src/assets/music/gameplay-loop.ogg` | OGG Vorbis 44.1 kHz stereo | 60–120 s, seamless loop | Polished looping track; loop point click-free with no gap |
| Title / menu cue | `src/assets/music/title-loop.ogg` | OGG Vorbis 44.1 kHz stereo | 20–45 s, seamless loop | Calm, distinct from gameplay |
| Game Over cue | `src/assets/music/gameover.ogg` | OGG Vorbis 44.1 kHz stereo | 3–8 s, one-shot | Resolving cadence, no loop |

Progression: at least one musical property reacts to tower progress or combo — the gameplay loop adds a percussion layer at `level >= 3`, a harmonic layer at `level >= 6`, and a milestone sting at each `COMBO_MILESTONES` value (3 / 5 / 10). Music never controls the gameplay clock; `MusicPlayer` reads run state only to choose layers. `dispose()` on restart releases all looping sources.

### UI Requirements

| Element | Location | Content | Quality constraint |
|---|---|---|---|
| Title / Ready | Centred, `y ≈ 300` | Title/logo, controls (`SPACE` / click to start, `R` restart, `M` mute, `Esc` quit), persisted best score | Deliberate hierarchy and spacing; no raw text |
| Controls hint | Title and bottom prompt band | One-line control legend | ≤ 2 lines, `HUD_MUTED` |
| Current score | Top-left `(32, 24)` | Integer score, 48 px bold tabular | Legible during motion |
| Best score | Top-right, right-aligned `x = 688` | Persisted best, 24 px medium | `HUD_MUTED` |
| Perfect / combo state | Centred `x = 360`, `y ∈ [24, 64]` | Combo count and Perfect flash | Noticeable but brief (≤ 400 ms) |
| Milestone message | Centred `x = 360`, `y = 112` | Short word (e.g. `COMBO ×3`) | Fades within 900 ms |
| Game Over panel | Centred, 560×420 | Run score, best score, best combo, restart prompt | Leaves the final tower visible |
| New best | Inside Game Over panel | `NEW_BEST` badge and text | Distinct from ordinary Game Over |
| Restart prompt | Bottom prompt band | `SPACE` / `R` to restart | Visible in Game Over only |
| Mute state | HUD top-right, below best score | Speaker icon on/off | Present only when audio controls exist |
| Debug overlay | Top-left, 12 px monospace | State, step, score, combo, seed, active slab X/width, support width | Development only; never in release presentation |

UI quality constraints: deliberate spacing, hierarchy, typography, alignment, panel treatment, iconography, color, and motion; normal gameplay UI stays minimal enough not to obscure the tower; no raw framework or debug text in release presentation; all UI text uses Space Grotesk.

## Demo Mode

Demo Mode is a lightweight testing/accessibility feature of the product, not a separate simulation. It runs the same authoritative slab movement, placement resolution, overlap geometry, Perfect/combo logic, scoring, difficulty progression, camera behavior, rendering, animation, effects, and audio used by normal play.

**Enable / disable mechanism.** Demo Mode is enabled by the command-line flag `--demo` passed to the application (`npm run dev -- --demo`, or `PerfectStack.exe --demo` for the packaged artifact), forwarded by `src/main.ts` to the renderer as a launch option. It is also toggleable at runtime with the dedicated key `D` (documented in the README and on the Title screen when enabled). Disabling is the same `D` toggle or launching without `--demo`. The mechanism is documented in the README under Controls.

**What the demo controller does (`src/demo/demoController.ts`).**

- Starts a run automatically from Title/Ready by issuing the normal `start` command.
- Autonomously issues normal `place` commands through the same command boundary (`GameCommand`) used by `InputController`; it never calls simulation internals directly.
- May inspect authoritative slab/support geometry to decide *when* to place; the resulting placement is resolved by the normal gameplay rules.
- Produces a mixture of ordinary successful placements and Perfect placements rather than one repeated outcome: the controller targets the support centre for Perfect placements on a deterministic schedule and targets an offset for ordinary placements.
- Deliberately produces off-centre successful placements so slicing, overhang, falling-piece, and width-reduction behaviour occurs during the demo.
- Builds the tower high enough to exercise score progression, combo feedback, difficulty progression, and camera rise (at least `level 12`, above `CAMERA_TRACK_THRESHOLD_LEVEL = 8`).
- Can deliberately cause a complete miss through a documented demo option or deterministic phase so Game Over is reached easily: the option is `--demo-miss-at=<level>` (default `20`), and the controller issues a `place` command when the active slab is fully outside the support interval.
- Automatically restarts after Game Over when configured for continuous demonstration: `--demo-loop` (default on when `--demo` is set), issuing the normal `restart` command.

**What it must NOT do.**

- It may not directly force score, slab width, combo, tower height, placement result, or Game Over state.
- It may not bypass the normal command/input path, skip validation, or use a different code path from normal play.
- It may not write, overwrite, or contaminate normal-player best score, best combo, or other persistent progression.
- It may not alter the simulation timestep, overlap formula, Perfect tolerance, or difficulty derivation.
- It may not leave timers, listeners, or transients behind when disabled.

**Determinism.** Demo behaviour is deterministic for a fixed configuration and seed: the same seed, config, and `--demo` options produce the same placement-step sequence, score, combo sequence, and miss step. `tests/determinism.test.ts` asserts the demo controller's command sequence is reproducible.

**Persistence isolation.** Demo runs never call `savePersisted`; `loadPersisted` is still read to display the normal best score, but no demo result is written. `tests/persistence.test.ts` asserts Demo Mode does not write normal-player persistence.

**Exit behaviour.** Leaving Demo Mode (the `D` toggle or a launch without `--demo`) returns control to the normal player interaction model without requiring an application restart: the demo controller is disposed, its pending commands are dropped, and the current run continues under player input. `Escape` quits normally from any state, including Demo Mode.

## Visual Verification Protocol

Visual verification is **continuous and artifact-gated** — not a final step. Screenshots are captured progressively throughout development, not only at the end.

### Rules

- Capture the real GUI/window spike.
- Capture first light as soon as real slab/support/placement rendering works, before final polish.
- Capture every meaningful rendering/art/UI phase progressively.
- Use real running-application state, never fabricated mockups.
- Do not overwrite all intermediate proof with final screenshots.
- Store all proof in `visual-proof/`.

### Required Proof

At minimum, `visual-proof/` must contain a capture for each of the following seventeen items:

1. GUI/window spike (`01-gui-window-spike.png`)
2. Polished Title/Ready
3. First-light gameplay (`02-first-light.png`)
4. Ordinary successful placement
5. Clear left/right slice
6. Falling overhang
7. Perfect effect
8. Combo state
9. Combo milestone
10. Nonzero score
11. Tall tower with camera elevated
12. Final slab/material-quality showcase
13. Final background/environment showcase
14. Final HUD/UI showcase
15. Game Over from complete miss
16. New-best state
17. Final polished gameplay showcase suitable for a short-form demo

### Manifest (`visual-proof/README.md`)

`visual-proof/README.md` must list, for every artifact: filename; purpose; application state; input sequence; seed when relevant; score/combo when relevant; whether the artifact is intermediate or final; and a brief shipped art/audio/UI manifest.

**A run that completes without these artifacts is a FAILED run regardless of automated-test status.**

## Target Platform and Deliverables

- **Target Platform**: windows
- **Deliverable**: release/PerfectStack-portable.exe
- **Deliverable (dir)**: visual-proof
- **Install**: npm ci
- **Build**: npm run build
- **Test**: npm test

The standalone artifact is produced by `npm run dist` (electron-builder 26.x, SOW-OQ-009) with the Windows `portable` target; `electron-builder.yml` sets `artifactName: PerfectStack-portable.exe` so the output path is exactly `release/PerfectStack-portable.exe`. The `nsis` installer target is also produced under `release/`. The three command bullets above are the canonical commands recorded in SOW-OQ-008 and are run in the order Install → Build → Test.

## Appendices

### Appendix A — Worked Geometry Example

README or tests must include at least one worked example using the implementation's actual coordinate convention. Conceptually:

```text
support:
  center_x = 100
  width = 80
  interval = [60, 140]

moving:
  center_x = 115
  width = 80
  interval = [75, 155]

result:
  overlap = [75, 140]
  surviving_width = 65
  surviving_center_x = 107.5
  right_overhang = [140, 155]
  overhang_width = 15
```

These values are illustrative only; use actual implementation semantics and numeric/contact rules.

### Appendix B — Worked Determinism Example

README or tests must include one small recorded run example. Conceptually:

```text
seed: 424242
placement_steps: [31, 84, 139, 195, 247, 301]
final_score: 5
best_combo: 2
death_step: 301
surviving_widths: [240, 219, 219, 187, 171, 149]
```

A fresh simulation with the same seed/configuration/input timeline must reproduce the recorded observable result. The values above are examples only.

### Appendix C — Completion Bar

A run is **Complete** only when all of the following are simultaneously true:

- deterministic movement/geometry tests are green;
- Perfect/combo/difficulty tests are green;
- camera independence is green;
- persistence/restart/determinism tests are green;
- the real application launches and is playable;
- normal placement, cut/fall, Perfect, combo, tall tower, and Game Over visibly work;
- professional art/sprites, SFX, music, and UI are present and cohesive;
- audio-disabled operation remains playable;
- progressive visual proof is complete;
- applicable formatting/static/type/build validation passes;
- CI is present and valid;
- standalone host artifact is produced and launched;
- packaged assets resolve;
- README commands are verified.

A mechanically correct game shipping placeholder art/audio/UI is incomplete.

A beautiful game with inaccurate overlap math is incomplete.

A game whose camera or interpolation changes placement results is incomplete.

A combo system that silently snaps bad placements into Perfect is incomplete.

A passing headless suite with no progressive visual proof is incomplete.

A packaged build that only runs correctly from the source-tree working directory is incomplete.

## Document Control

| Version | Date | Change |
|---|---|---|
| 1.0 | December 2026 | Initial SOW derived from spec.md v4.0 Final |
| 1.1 | December 2026 | Completion pass: required sections completed and optional sections appended (Domain / Simulation Model, Visual Layout Requirements, Creative Requirements, Art, Audio & UI Production, Demo Mode, Visual Verification Protocol, Target Platform and Deliverables, Appendices, Document Control) |

## Completion Judgment

- Depth review passed: YES - all 15 required sections and the nine appended optional sections carry concrete, implementation-ready content: named files, named error types, test sub-suites with assertions, phase exit criteria, SOW-ADR-001..005 in Accepted state, a 10-row Open Questions register with zero OPEN rows, the entity/field model, exact 720x960 layout coordinates, a named art/audio identity with hex palette and typography, four asset tables, the demo controller contract, the 17-item visual-proof list with the failed-run statement, the exact Target Platform/Deliverable bullets, Appendices A/B/C carried verbatim from spec.md, and the Document Control table.
- Required sections checked: the 15 required sections name files and modules (src/simulation/*, src/render/*, src/audio/*, tests/*.test.ts), named error types (InvalidConfigError, GeometryInvariantError, InvalidNumericStateError, AssetLoadError, WindowInitError, RestartLeakError), eleven test sub-suites with specific assertions, eight phases with verifiable exit criteria, SOW-ADR-001..005 all in Accepted state, and a 10-row Open Questions register (SOW-OQ-001..010) with zero OPEN rows.
- Optional sections checked: Domain / Simulation Model (Slab/RunState/PlacementResult/OverlapResult/SimConfig fields, coordinate conventions, fixed-step clock and bounded catch-up, 11-step placement ordering, contact semantics, Perfect metric, combo milestones, difficulty dimensions, seeded reproducibility); Visual Layout Requirements (title, 720x960 non-resizable, origin, HUD band, tower axis x = 360, camera tracking region, z-ordering, state-by-state layout); Creative Requirements (Aurora Slate identity, two rejected alternatives, 16-token hex palette, Space Grotesk typography, slab readability rules, uniqueness pressure, short-form readability); Art, Audio & UI Production (Sprite / Sound-Effect / Music / UI Requirements blocks with formats, sizes, durations, quality constraints); Demo Mode (enable/disable, controller behaviour, prohibitions, determinism, persistence isolation, exit behaviour); Visual Verification Protocol (progressive rules, 17 required proof items, manifest fields, failed-run statement); Target Platform and Deliverables (exact bullets); Appendices A/B/C; Document Control (1.0 and 1.1 rows).
- Source fidelity checked: Appendices A/B/C match spec.md lines 753-822 verbatim; the Target Platform bullets match the template bullet forms and the SOW-OQ-008 command names (npm ci / npm run build / npm test); the 17-item proof list matches spec.md line 598; the Demo Mode section matches spec.md lines 470-488.
- Authored provisional values that remain interpretation, not imported spec text: the Aurora Slate identity and its two rejected alternatives, the palette hex table, Space Grotesk typography, the layout coordinates, MAX_CATCHUP_STEPS = 5, MAX_FRAME_DELTA_MS = 100, and the demo options --demo-miss-at=<level> / --demo-loop. Each is labelled provisional in its section.
- Implementation note 1 (Visual Layout Requirements): the playfield-band sentence states the active slab and its support must remain inside y in [240, 720] at all times, while the base platform top edge is at y = 880 and camera tracking only begins at CAMERA_TRACK_THRESHOLD_LEVEL = 8. The band constraint applies once camera tracking is engaged; early levels sit lower. The implementer resolves this inside the provisional layout values.
- Implementation note 2 (Visual Layout Requirements): the base platform occupies y in [880, 928], inside the bottom prompt band y in [880, 960] described as empty during play. The prompt band is a text overlay region drawn above the base platform; the implementer keeps prompt text clear of the base platform.
- Pre-existing lint note: the file reports an unclosed square bracket at line 404 (an acceptance-criterion line outside this review's scope); left untouched.