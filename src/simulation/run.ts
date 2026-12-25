/**
 * Pure run orchestration for the deterministic Perfect Stack simulation.
 *
 * Owns run creation, start, fixed-step advance, eleven-step placement
 * resolution, restart, bounded cosmetic overhang pool helpers, and the
 * deterministic `simulate()` replay entry point. All state transitions are
 * pure: inputs are never mutated and every returned state is a new object.
 */
import {
  assertFiniteNumber,
  assertValidConfig,
  DEFAULT_SIM_CONFIG,
  GeometryInvariantError,
  InvalidConfigError,
} from './constants';
import { difficultyFor } from './difficulty';
import { canAcceptPlacement, transitionForCommand } from './fsm';
import type { PlacementGateOptions } from './fsm';
import { assertConservation, computeOverlap } from './geometry';
import { applyCombo, resolvePerfect } from './perfect';
import { assertScoreInvariant, scorePlacement } from './score';
import { createBaseSlab, createMovingSlab, intervalOf, stepSlab } from './slab';
import type {
  CosmeticOverhang,
  DifficultyState,
  NoopPlacementResult,
  OverlapResult,
  PlacementKind,
  PlacementResult,
  RunState,
  RunSummary,
  SimConfig,
  Slab,
  SlabDirection,
} from './types';

/** Complete outcome of a placement command: authoritative state plus cosmetic descriptors. */
export interface PlaceOutcome {
  readonly state: RunState;
  readonly result: PlacementResult | NoopPlacementResult;
  readonly overhangs: readonly CosmeticOverhang[];
  readonly difficulty: DifficultyState;
}

/**
 * Assert that a seed is a finite integer.
 *
 * @param seed Seed value to validate.
 * @throws InvalidNumericStateError If `seed` is non-finite.
 * @throws InvalidConfigError If `seed` is not an integer.
 */
function assertValidSeed(seed: number): void {
  assertFiniteNumber('seed', seed);
  if (!Number.isInteger(seed)) {
    throw new InvalidConfigError('seed', seed, 'must be a finite integer');
  }
}

/**
 * Assert that a run counter is a finite non-negative integer.
 *
 * @param name Field name reported in the thrown error.
 * @param value Counter value to validate.
 * @throws InvalidNumericStateError If `value` is non-finite.
 * @throws InvalidConfigError If `value` is negative or not an integer.
 */
function requireNonNegativeIntField(name: string, value: number): void {
  assertFiniteNumber(name, value);
  if (!Number.isInteger(value) || value < 0) {
    throw new InvalidConfigError(name, value, 'must be a non-negative integer');
  }
}

/**
 * Assert that every authoritative run counter is a finite non-negative integer.
 *
 * @param state Run state whose counters are validated.
 * @throws InvalidNumericStateError If any counter is non-finite.
 * @throws InvalidConfigError If any counter is negative or not an integer.
 */
function assertValidRunCounters(state: RunState): void {
  requireNonNegativeIntField('state.step', state.step);
  requireNonNegativeIntField('state.score', state.score);
  requireNonNegativeIntField('state.combo', state.combo);
  requireNonNegativeIntField('state.bestCombo', state.bestCombo);
  requireNonNegativeIntField('state.level', state.level);
}

/**
 * Derive the deterministic alternating horizontal travel direction for a level.
 *
 * Parity is `(|seed| + level) mod 2`: odd parity travels right (`1`), even
 * parity travels left (`-1`). Even seeds therefore spawn level 1 moving right
 * and alternate on each subsequent level; odd seeds start moving left.
 *
 * @param seed Finite integer run seed.
 * @param level Non-negative integer level.
 * @returns `1` for rightward travel, `-1` for leftward travel.
 * @throws InvalidNumericStateError If `seed` or `level` is non-finite.
 * @throws InvalidConfigError If `seed` is not an integer or `level` is negative/non-integer.
 */
export function initialDirectionForLevel(seed: number, level: number): SlabDirection {
  assertValidSeed(seed);
  requireNonNegativeIntField('level', level);
  const parity = (Math.abs(seed) + level) % 2;
  return parity === 1 ? 1 : -1;
}

/**
 * Construct a clean initial run in `'Title'` state with the base slab and zeroed counters.
 *
 * @param seed Finite integer run seed.
 * @param config Simulation configuration; defaults to `DEFAULT_SIM_CONFIG`.
 * @returns A new `'Title'` run state with `activeSlab: null`.
 * @throws InvalidConfigError If configuration or seed is invalid.
 * @throws InvalidNumericStateError If `seed` is non-finite.
 */
export function createRun(seed: number, config: SimConfig = DEFAULT_SIM_CONFIG): RunState {
  assertValidConfig(config);
  assertValidSeed(seed);
  const baseSlab = createBaseSlab(config);
  return {
    seed,
    step: 0,
    score: 0,
    combo: 0,
    bestCombo: 0,
    level: 0,
    tower: [baseSlab],
    activeSlab: null,
    state: 'Title',
    placementSteps: [],
  };
}

/**
 * Transition a `'Title'` run to `'Playing'` and spawn the single level-1 moving slab.
 *
 * Any other state is returned unchanged (a deterministic no-op).
 *
 * @param state Current run state.
 * @param config Simulation configuration; defaults to `DEFAULT_SIM_CONFIG`.
 * @returns The `'Playing'` state with one active level-1 slab, or `state` unchanged.
 * @throws InvalidConfigError If configuration or seed is invalid.
 * @throws InvalidNumericStateError If `seed` is non-finite.
 * @throws GeometryInvariantError If the tower contains no support slab.
 */
export function startRun(state: RunState, config: SimConfig = DEFAULT_SIM_CONFIG): RunState {
  assertValidConfig(config);
  assertValidSeed(state.seed);
  const transition = transitionForCommand(state.state, 'start');
  if (!transition.accepted) {
    return state;
  }
  const support = state.tower[state.tower.length - 1];
  if (support === undefined) {
    throw new GeometryInvariantError('Tower must contain at least a base support slab');
  }
  const direction = initialDirectionForLevel(state.seed, 1);
  const firstSlab = createMovingSlab(1, support, direction, config, 1);
  return { ...state, state: transition.nextState, activeSlab: firstSlab };
}

/**
 * Advance an active `'Playing'` run by exactly one fixed simulation step.
 *
 * `'Title'`, `'GameOver'`, and missing-active-slab states are returned unchanged.
 *
 * @param state Current run state.
 * @param config Validated simulation configuration.
 * @returns The advanced state, or `state` unchanged when no slab is active.
 * @throws InvalidConfigError If configuration or `state.step` is invalid.
 * @throws InvalidNumericStateError If `state.step` is non-finite.
 */
export function step(state: RunState, config: SimConfig): RunState {
  assertValidConfig(config);
  requireNonNegativeIntField('state.step', state.step);
  if (state.state !== 'Playing') {
    return state;
  }
  if (state.activeSlab === null) {
    return state;
  }
  const nextActiveSlab = stepSlab(state.activeSlab, config);
  return { ...state, step: state.step + 1, activeSlab: nextActiveSlab };
}

/**
 * Derive presentation-only cosmetic overhang descriptors from a resolved placement.
 *
 * Descriptors are stamped with simulation time `stepIndex * simTimestepMs` and
 * never enter authoritative state. Perfect placements emit no descriptors.
 *
 * @param moving The frozen moving slab that was placed.
 * @param overlap Overlap geometry for the placement.
 * @param kind Resolved placement kind.
 * @param stepIndex Authoritative step index at which the placement resolved.
 * @param config Validated simulation configuration.
 * @returns Zero, one, or two cosmetic overhang descriptors.
 * @throws InvalidConfigError If configuration or `stepIndex` is invalid.
 * @throws InvalidNumericStateError If `stepIndex` or slab numerics are non-finite.
 */
export function createCosmeticOverhangs(
  moving: Slab,
  overlap: OverlapResult,
  kind: PlacementKind,
  stepIndex: number,
  config: SimConfig,
): readonly CosmeticOverhang[] {
  assertValidConfig(config);
  requireNonNegativeIntField('stepIndex', stepIndex);
  if (kind === 'perfect') {
    return [];
  }
  const [movingLeft, movingRight] = intervalOf(moving);
  const createdAtMs = stepIndex * config.simTimestepMs;
  const lifetimeMs = config.overhangLifetimeMs;
  if (kind === 'miss') {
    if (overlap.leftOverhang > 0) {
      return [
        {
          side: 'left',
          leftX: movingLeft,
          rightX: movingRight,
          width: overlap.leftOverhang,
          level: moving.level,
          createdAtMs,
          lifetimeMs,
        },
      ];
    }
    return [
      {
        side: 'right',
        leftX: movingLeft,
        rightX: movingRight,
        width: overlap.rightOverhang,
        level: moving.level,
        createdAtMs,
        lifetimeMs,
      },
    ];
  }
  const descriptors: CosmeticOverhang[] = [];
  if (overlap.leftOverhang > 0) {
    descriptors.push({
      side: 'left',
      leftX: movingLeft,
      rightX: movingLeft + overlap.leftOverhang,
      width: overlap.leftOverhang,
      level: moving.level,
      createdAtMs,
      lifetimeMs,
    });
  }
  if (overlap.rightOverhang > 0) {
    descriptors.push({
      side: 'right',
      leftX: movingRight - overlap.rightOverhang,
      rightX: movingRight,
      width: overlap.rightOverhang,
      level: moving.level,
      createdAtMs,
      lifetimeMs,
    });
  }
  return descriptors;
}

/**
 * Append cosmetic descriptors to a pool, enforcing the FIFO `maxTransientObjects` cap.
 *
 * When capacity is exceeded the oldest descriptors are evicted first.
 *
 * @param existing Current cosmetic pool.
 * @param incoming Newly emitted descriptors.
 * @param config Validated simulation configuration.
 * @returns A new bounded pool containing the newest descriptors.
 * @throws InvalidConfigError If configuration is invalid.
 */
export function appendCosmeticOverhangs(
  existing: readonly CosmeticOverhang[],
  incoming: readonly CosmeticOverhang[],
  config: SimConfig,
): readonly CosmeticOverhang[] {
  assertValidConfig(config);
  const combined = [...existing, ...incoming];
  if (combined.length <= config.maxTransientObjects) {
    return combined;
  }
  return combined.slice(combined.length - config.maxTransientObjects);
}

/**
 * Remove cosmetic descriptors whose simulation-time age has reached their lifetime.
 *
 * @param overhangs Cosmetic pool to prune.
 * @param currentStep Authoritative current step index.
 * @param config Validated simulation configuration.
 * @returns A new pool retaining only unexpired descriptors.
 * @throws InvalidConfigError If configuration or `currentStep` is invalid.
 * @throws InvalidNumericStateError If `currentStep` is non-finite.
 */
export function pruneExpiredOverhangs(
  overhangs: readonly CosmeticOverhang[],
  currentStep: number,
  config: SimConfig,
): readonly CosmeticOverhang[] {
  assertValidConfig(config);
  requireNonNegativeIntField('currentStep', currentStep);
  const nowMs = currentStep * config.simTimestepMs;
  return overhangs.filter((item) => nowMs - item.createdAtMs < item.lifetimeMs);
}

/**
 * Return an empty cosmetic pool, used to reset transients on restart.
 *
 * @returns A new empty descriptor list.
 */
export function clearCosmeticOverhangs(): readonly CosmeticOverhang[] {
  return [];
}

/**
 * Execute the authoritative eleven-step placement resolution on an accepted command.
 *
 * Effective order: (1) sample the active slab position; (2) freeze it; (3) identify
 * the top-of-tower support; (4) compute overlap/overhang and assert conservation;
 * (5) classify miss/success/Perfect and update combo; (6) create the new support or
 * enter `'GameOver'`; (7) score once; (8) update combo/best/milestone; (9) emit
 * cosmetic descriptors; (10) derive difficulty; (11) spawn exactly one next slab on
 * success and none on miss.
 *
 * Rejected commands return `{ kind: 'noop', reason }` with no score, spawn, or tower
 * mutation.
 *
 * @param state Current authoritative run state.
 * @param config Validated simulation configuration.
 * @param options Optional expected-step and in-flight gating inputs.
 * @returns The next state, placement result, cosmetic descriptors, and difficulty.
 * @throws InvalidConfigError If configuration, seed, or counters are invalid.
 * @throws InvalidNumericStateError If authoritative numerics are non-finite.
 * @throws GeometryInvariantError If the tower is empty or geometry/score invariants fail.
 */
export function place(
  state: RunState,
  config: SimConfig,
  options?: PlacementGateOptions,
): PlaceOutcome {
  assertValidConfig(config);
  assertValidSeed(state.seed);
  assertValidRunCounters(state);
  const gate = canAcceptPlacement(state, options);
  if (!gate.accepted) {
    return {
      state,
      result: { kind: 'noop', reason: gate.reason },
      overhangs: [],
      difficulty: difficultyFor(state.level, config),
    };
  }

  // Step 1 (Sample): the gate guarantees a non-null active slab.
  const sampledSlab = gate.activeSlab;
  intervalOf(sampledSlab);

  // Step 2 (Freeze): the sampled position is authoritative and no longer moves.
  const frozenSlab: Slab = { ...sampledSlab, speed: 0 };

  // Step 3 (Identify Support): the top of the tower is the current support.
  const support = state.tower[state.tower.length - 1];
  if (support === undefined) {
    throw new GeometryInvariantError('Tower must contain at least a base support slab');
  }

  // Step 4 (Compute Overlap & Overhang): exact interval intersection plus conservation.
  const overlap = computeOverlap(support, frozenSlab);
  assertConservation(frozenSlab.width, overlap, config.numericEpsilon);

  // Step 5 (Classify Miss / Success / Perfect): Perfect is evaluated only after non-miss.
  const resolution = resolvePerfect(
    support,
    frozenSlab,
    overlap,
    config,
    state.combo,
    state.score,
    state.bestCombo,
  );
  const comboUpdate = applyCombo(state.combo, state.bestCombo, resolution.kind, config);

  // Step 6 (Create New Support or Enter GameOver).
  const nextPlacementSteps = [...state.placementSteps, state.step];
  let nextTower: readonly Slab[];
  let nextLevel: number;
  let nextGameState: RunState['state'];
  let placedSlab: Slab | null = null;
  if (resolution.kind === 'miss') {
    nextTower = state.tower;
    nextLevel = state.level;
    nextGameState = 'GameOver';
  } else {
    nextLevel = state.level + 1;
    placedSlab = {
      id: frozenSlab.id,
      level: nextLevel,
      centerX: resolution.survivingCenterX,
      width: resolution.survivingWidth,
      height: config.slabHeightPx,
      role: 'placed',
      direction: frozenSlab.direction,
      speed: 0,
      scored: true,
    };
    nextTower = [...state.tower, placedSlab];
    nextGameState = 'Playing';
  }

  // Step 7 (Update Canonical Score): +1 for success/Perfect, +0 for miss.
  const nextScore = scorePlacement(state.score, resolution.kind);

  // Step 8 (Update Combo / Best / Milestone).
  const nextCombo = comboUpdate.combo;
  const nextBestCombo = comboUpdate.bestCombo;

  // Step 9 (Create Cosmetic Overhang Descriptors): presentation-only, never authoritative.
  const overhangs = createCosmeticOverhangs(
    frozenSlab,
    overlap,
    resolution.kind,
    state.step,
    config,
  );

  // Step 10 (Update Difficulty from New Run State).
  const nextDifficulty = difficultyFor(nextLevel, config);

  // Step 11 (Spawn Exactly One Next Moving Slab on Success; None on Miss).
  let nextActiveSlab: Slab | null;
  if (placedSlab === null) {
    nextActiveSlab = null;
  } else {
    const nextSpawnLevel = nextLevel + 1;
    const nextDirection = initialDirectionForLevel(state.seed, nextSpawnLevel);
    nextActiveSlab = createMovingSlab(
      nextSpawnLevel,
      placedSlab,
      nextDirection,
      config,
      nextSpawnLevel,
    );
  }

  const nextState: RunState = {
    seed: state.seed,
    step: state.step,
    score: nextScore,
    combo: nextCombo,
    bestCombo: nextBestCombo,
    level: nextLevel,
    tower: nextTower,
    activeSlab: nextActiveSlab,
    state: nextGameState,
    placementSteps: nextPlacementSteps,
  };
  assertScoreInvariant(nextState);
  return { state: nextState, result: resolution, overhangs, difficulty: nextDifficulty };
}

/**
 * Reset an active or ended run back to a clean `'Playing'` state.
 *
 * `'Playing'` and `'GameOver'` restart to a fresh run with the base slab, a single
 * level-1 moving slab, and zeroed counters. `'Title'` is returned unchanged.
 *
 * @param state Current run state.
 * @param config Validated simulation configuration.
 * @returns A clean `'Playing'` state, or `state` unchanged from `'Title'`.
 * @throws InvalidConfigError If configuration or seed is invalid.
 * @throws InvalidNumericStateError If `seed` is non-finite.
 */
export function restart(state: RunState, config: SimConfig): RunState {
  assertValidConfig(config);
  assertValidSeed(state.seed);
  const transition = transitionForCommand(state.state, 'restart');
  if (!transition.accepted) {
    return state;
  }
  return startRun(createRun(state.seed, config), config);
}

/**
 * Execute a complete headless deterministic replay and return the observable summary.
 *
 * Steps advance to each target placement step, then place with `expectedStep`
 * gating so duplicate or stale steps are deterministic no-ops. Trailing steps
 * after a miss are ignored because the run is already in `'GameOver'`.
 *
 * @param seed Finite integer run seed.
 * @param placementSteps Ordered authoritative placement-step schedule.
 * @param config Simulation configuration; defaults to `DEFAULT_SIM_CONFIG`.
 * @returns Observable run summary for replay equality.
 * @throws InvalidConfigError If configuration, seed, or a placement step is invalid.
 * @throws InvalidNumericStateError If `seed` or a placement step is non-finite.
 */
export function simulate(
  seed: number,
  placementSteps: readonly number[],
  config: SimConfig = DEFAULT_SIM_CONFIG,
): RunSummary {
  assertValidConfig(config);
  assertValidSeed(seed);
  for (const targetStep of placementSteps) {
    requireNonNegativeIntField('placementSteps', targetStep);
  }
  let current = startRun(createRun(seed, config), config);
  const comboSequence: number[] = [];
  let deathStep: number | null = null;
  for (const targetStep of placementSteps) {
    if (current.state === 'GameOver') {
      break;
    }
    while (current.step < targetStep) {
      current = step(current, config);
    }
    const outcome = place(current, config, { expectedStep: targetStep });
    current = outcome.state;
    if (outcome.result.kind !== 'noop') {
      comboSequence.push(outcome.result.comboAfter);
      if (outcome.result.kind === 'miss') {
        deathStep = current.step;
      }
    }
  }
  return {
    seed: current.seed,
    finalScore: current.score,
    bestCombo: current.bestCombo,
    deathStep,
    supportWidths: current.tower.map((slab) => slab.width),
    supportCenters: current.tower.map((slab) => slab.centerX),
    comboSequence,
    configVersion: config.configVersion,
  };
}
