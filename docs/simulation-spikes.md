# Perfect Stack — Sprint 1 Simulation Spikes

## 1. Title & Provenance

This document records the calibrated named constants and the Task 3 research-spike outcomes for the pure simulation primitives under `src/simulation/`:

- `src/simulation/types.ts` — type-only domain types (zero runtime code)
- `src/simulation/constants.ts` — named constants, `DEFAULT_SIM_CONFIG`, typed core errors, validators
- `src/simulation/slab.ts` — slab factories, `intervalOf`, `stepSlab`, `advanceFixedSteps`
- `src/simulation/geometry.ts` — `computeOverlap`, `isMiss`, `assertConservation`
- `src/simulation/perfect.ts` — `isPerfect`, `applyCombo`, `resolvePerfect`
- `src/simulation/difficulty.ts` — `speedForLevel`, `difficultyFor`, `assertSaneDifficulty`
- `src/simulation/score.ts` — `scorePlacement`, `assertScoreInvariant`
- `src/simulation/camera.ts` — `cameraOffsetFor`, `worldToScreen`, `applyShake`, `evaluateLayoutRegime`

The five headless behavioral suites (`tests/motion.test.ts`, `tests/geometry.test.ts`, `tests/perfectCombo.test.ts`, `tests/scoreDifficulty.test.ts`, `tests/cameraIndependence.test.ts`) run under Vitest's Node environment with no display, DOM, Electron, Canvas, Web Audio, filesystem, sleep, or wall-clock dependency. Task 4 appends its orchestration spikes (input timing, transient lifecycle, determinism/replay, public barrel contract) in Wave 3; see §7.

Sources: `sow.md` Implementation Details and Appendix A; `registry://docs/phase-1-architecture.md` (ADR-001, ADR-002, ADR-007, ADR-009, ADR-010); `docs/asset-ui-manifest.md` §5.7.

## 2. Calibrated Constants Table

Every named constant below is exported from `src/simulation/constants.ts` and assembled into the frozen `DEFAULT_SIM_CONFIG`. No other module hardcodes these values.

| Constant                         | Value                 | Unit          | Rationale                                                                     |
| -------------------------------- | --------------------- | ------------- | ----------------------------------------------------------------------------- |
| `CONFIG_VERSION`                 | `'1.0.0'`             | —             | Replay/config compatibility identifier.                                       |
| `SIM_TIMESTEP_MS`                | `16.6667`             | ms            | Fixed simulation timestep, approximately 60 Hz (SOW-OQ-010).                  |
| `MAX_FRAME_DELTA_MS`             | `100`                 | ms            | Prevents a stalled frame from injecting unbounded wall time (ADR-001).        |
| `MAX_CATCHUP_STEPS`              | `5`                   | steps/frame   | Bounds per-frame work; remaining accumulator is dropped at the cap (ADR-001). |
| `INITIAL_SLAB_SPEED_PX_PER_STEP` | `4`                   | px/step       | Initial timing difficulty.                                                    |
| `SPEED_INCREMENT_PER_LEVEL`      | `0.35`                | px/step/level | Deterministic level-based acceleration.                                       |
| `MAX_SLAB_SPEED_PX_PER_STEP`     | `12`                  | px/step       | Fairness upper bound for slab speed.                                          |
| `PERFECT_TOLERANCE_PX`           | `4`                   | px            | Inclusive absolute-center-difference threshold for Perfect.                   |
| `COMBO_MILESTONES`               | `[3, 5, 10]` (frozen) | combo         | One-shot combo feedback thresholds.                                           |
| `SLAB_WIDTH_PX`                  | `240`                 | px            | Initial moving slab width.                                                    |
| `SLAB_HEIGHT_PX`                 | `48`                  | px            | Slab height.                                                                  |
| `BASE_WIDTH_PX`                  | `300`                 | px            | Foundation slab width (spans x=210..510 on axis x=360).                       |
| `BASE_CENTER_X_PX`               | `360`                 | px            | Foundation slab horizontal center.                                            |
| `TRAVEL_MIN_X`                   | `120`                 | px            | Inclusive minimum horizontal center for a moving slab.                        |
| `TRAVEL_MAX_X`                   | `600`                 | px            | Inclusive maximum horizontal center for a moving slab.                        |
| `CAMERA_TRACK_THRESHOLD_LEVEL`   | `8`                   | level         | Tower height at which upward camera tracking engages (ADR-009).               |
| `MAX_TRANSIENT_OBJECTS`          | `32`                  | objects       | Hard cap on simultaneous cosmetic transient objects (ADR-007).                |
| `OVERHANG_LIFETIME_MS`           | `900`                 | ms            | Bounded lifetime of a cosmetic falling overhang (ADR-007).                    |
| `NUMERIC_EPSILON`                | `1e-6`                | px            | Conservation and outcome-comparison tolerance.                                |
| `WINDOW_WIDTH_PX`                | `720`                 | px            | Portrait window width.                                                        |
| `WINDOW_HEIGHT_PX`               | `960`                 | px            | Portrait window height.                                                       |
| `PLAYFIELD_BAND_TOP_PX`          | `240`                 | px            | Top of the ADR-009 playfield band.                                            |
| `PLAYFIELD_BAND_BOTTOM_PX`       | `720`                 | px            | Bottom of the ADR-009 playfield band.                                         |
| `TRACKED_SUPPORT_TOP_Y_PX`       | `720`                 | px            | Screen Y of the support top once tracking engages.                            |
| `BASE_TOP_Y_PX`                  | `880`                 | px            | Screen Y of the base slab top edge (ADR-010).                                 |
| `BASE_BOTTOM_Y_PX`               | `928`                 | px            | Screen Y of the base slab bottom edge (ADR-010).                              |
| `PROMPT_BAND_TOP_PX`             | `880`                 | px            | Top of the bottom prompt overlay band (ADR-010).                              |
| `PROMPT_BAND_BOTTOM_PX`          | `960`                 | px            | Bottom of the bottom prompt overlay band (ADR-010).                           |
| `PROMPT_BASELINE_Y_PX`           | `944`                 | px            | Screen Y of the prompt text baseline (ADR-010).                               |
| `PROMPT_CLEARANCE_PX`            | `16`                  | px            | Minimum clearance between the base slab bottom and the prompt baseline.       |

## 3. Spike 1 — Fixed-Step Movement and Reflection

`stepSlab(slab, config)` advances a moving slab by exactly `speed * direction` per fixed step. When the new center crosses `travelMaxX` or `travelMinX`, the overshoot is folded back across the crossed boundary (`travelMaxX - (nextX - travelMaxX)` or `travelMinX + (travelMinX - nextX)`) and the direction is negated; the fold repeats in a bounded loop until the center lies within `[travelMinX, travelMaxX]`. Landing exactly on a boundary reverses direction so the next step moves inward without stalling or drifting. Stationary and non-moving slabs are returned as new copies.

`advanceFixedSteps(slab, frameDeltasMs, config)` clamps each frame delta to `MAX_FRAME_DELTA_MS = 100`, accumulates it, executes at most `MAX_CATCHUP_STEPS = 5` fixed steps per frame, and drops any remaining accumulator at the cap (reported as `droppedMs`). Identical total time split into different frame chunkings produces identical authoritative state.

Outcomes verified by `tests/motion.test.ts`:

- One step from level 1: `centerX = 124.35`, `direction = 1`, `width = 240`; 250 further steps produce deep-equal state for two independently created slabs.
- Right reflection: `598 + 5 = 603` crosses `600` by 3, folded to `597`, `direction = -1`.
- Left reflection: `122 - 7 = 115` crosses `120` by 5, folded to `125`, `direction = 1`.
- Exact boundary landing: `596 + 4 = 600` reverses to `direction = -1`, next step `596`; `124 - 4 = 120` reverses to `direction = 1`, next step `124`.
- Multi-bounce overshoot (span 10, speed 25): `102 + 25 = 127 -> 93 -> 107`, `direction = 1`.
- Frame-chunk independence: six frames of `16.6667 ms` and two frames of `50.0001 ms` each execute 6 steps with identical `centerX`/`direction`; a stalled `250 ms` frame clamps to `100 ms`, executes `MAX_CATCHUP_STEPS = 5` steps, drops the remainder (`droppedMs > 0`, `remainingAccumulatorMs = 0`).
- Speed clamp: level 100 spawns at `MAX_SLAB_SPEED_PX_PER_STEP = 12`.

## 4. Spike 2 — Exact Interval Overlap and Conservation

`computeOverlap(support, moving)` treats both slabs as horizontal intervals `[centerX - width/2, centerX + width/2]` and returns the exact intersection, surviving center, and left/right/total overhang. Tangent contact (`overlapWidth = 0`) and complete misses are classified as misses by `isMiss` (`overlapWidth <= 0`); any strictly positive overlap survives with no invented minimum-width threshold. A mover wider than the support produces both positive `leftOverhang` and positive `rightOverhang`. `assertConservation` enforces `overlapWidth + overhangWidth = movingWidth` within `NUMERIC_EPSILON = 1e-6` and rejects negative authoritative widths rather than clamping.

Outcomes verified by `tests/geometry.test.ts`:

- Table cases: exact alignment (`overlapWidth = 240`, center `360`, zero overhang), left overhang (`overlap [240, 440]`, width `200`, center `340`, `leftOverhang = 40`), right overhang (`overlap [270, 480]`, width `210`, center `375`, `rightOverhang = 30`), tiny positive overlap (`overlapWidth = 0.001`, `isMiss = false`, `rightOverhang = 99.999`), tangent contact on the right and left (`overlapWidth = 0`, `isMiss = true`, `overhangWidth = 100`), complete miss on the right and left (`overlapWidth = 0`, `isMiss = true`), and mover wider than support (`overlap [200, 300]`, width `100`, `leftOverhang = 40`, `rightOverhang = 40`, `overhangWidth = 80`).
- SOW Appendix A worked example: support `[60, 140]`, moving `[75, 155]` -> `overlapLeft = 75`, `overlapRight = 140`, `overlapWidth = 65`, `survivingCenterX = 107.5`, `leftOverhang = 0`, `rightOverhang = 15`, `overhangWidth = 15`, `isMiss = false`, conservation holds for `movingWidth = 80`.
- Conservation drift of `0.01` beyond `NUMERIC_EPSILON`, negative widths, non-positive `movingWidth`/`epsilon`, and non-finite fields are rejected with `GeometryInvariantError` or `InvalidNumericStateError`.

## 5. Spike 3 — Inclusive Perfect Boundaries and Combo Milestones

`isPerfect(support, moving, config)` evaluates `Math.abs(moving.centerX - support.centerX) <= PERFECT_TOLERANCE_PX` only after `isMiss` is false, so a large custom tolerance can never rescue a tangent or complete miss. `resolvePerfect` preserves the support width (`support.width`) and emits zero overhang on a non-miss Perfect placement, while an ordinary non-Perfect success uses the true overlap with no hidden snapping. `applyCombo` increments combo on Perfect, resets combo to 0 on ordinary success or miss while preserving run-best combo, and fires a milestone exactly once when the new combo equals a configured `COMBO_MILESTONES` value.

Outcomes verified by `tests/perfectCombo.test.ts`:

- Inclusive boundaries with `PERFECT_TOLERANCE_PX = 4`: offsets `0`, `±3.9999`, and `±4` are Perfect; offsets `±4.0001` are not.
- No miss rescue: with `perfectTolerancePx = 500`, tangent and complete-miss placements return `isPerfect = false` and resolve as `kind: 'miss'` with `survivingWidth = 0`, `comboAfter = 0`, `scoreAfter` unchanged, `milestoneFired = false`.
- Perfect width preservation: support `centerX = 360`, `width = 200`, moving `centerX = 363` (offset 3) -> `kind: 'perfect'`, `survivingWidth = 200`, `survivingCenterX = 360`, zero overhang, `comboAfter = 3`, `scoreAfter = 11`, `milestoneFired = true`.
- Ordinary true overlap: offset `4.5` -> `kind: 'success'`, `survivingWidth = 195.5`, `survivingCenterX = 362.25`, `rightOverhang = 4.5`, `comboAfter = 0`, `scoreAfter = 11`, `milestoneFired = false`.
- Combo sequence: 11 consecutive Perfect placements fire milestones exactly at `3`, `5`, and `10`; one ordinary success resets combo to `0` while `bestCombo` stays `11`; a new streak reaching `3` fires the milestone again while `bestCombo` stays `11`.

## 6. Spike 4 — Presentation-Only Camera and ADR-009/010 Layout Regimes

`camera.ts` is a pure projection helper. `worldToScreen` adds `cameraOffset` to Y only and leaves X equal to `slab.centerX`; `applyShake` is additive on the offset only. Camera and shake never enter overlap, Perfect, score, or motion math.

- Early regime (ADR-009): for levels `0..7`, `cameraOffsetFor` returns `0`. The base (`level = 0`, offset `0`) projects to `{ x: 360, y: 880 }`; a level-1 active slab projects to `y = 832` with bottom `880`. Level-7 support sits at `y = 544` (still untracked).
- Tracked regime (ADR-009): at `towerHeight >= 8`, `cameraOffsetFor` returns `max(0, towerHeight * slabHeightPx - (baseTopYPx - trackedSupportTopYPx))`; with defaults, level 8 -> `224` and level 12 -> `416` (48 px per level). Support top stays at `TRACKED_SUPPORT_TOP_Y_PX = 720`, active slab at `y = 672` (bottom `720`), both inside the playfield band `[240, 720]`.
- Base overlay (ADR-010): base top `BASE_TOP_Y_PX = 880`, bottom `BASE_BOTTOM_Y_PX = 928`, inside the bottom prompt band `[880, 960]`, with `PROMPT_BASELINE_Y_PX - baseBottom = 944 - 928 = 16 = PROMPT_CLEARANCE_PX`.
- Independence: across camera offsets `[0, 100, 320, 1200]` and shakes `[0, -14.5, 18.25]`, projected screen Y shifts by exactly the shaken offset while `computeOverlap`, `isPerfect`, and `resolvePerfect` results remain identical and inputs are unmutated.

Outcomes verified by `tests/cameraIndependence.test.ts`.

## 7. Reserved for Task 4 (Wave 3)

Task 4 (`src/simulation/fsm.ts`, `src/simulation/run.ts`, `src/simulation/index.ts`, and the remaining M1 suites) will append its orchestration spike outcomes here: input-timing and placement ordering, transient-lifecycle bounds, determinism/replay equality, and the public core barrel contract.
