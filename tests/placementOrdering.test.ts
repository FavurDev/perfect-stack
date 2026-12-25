/**
 * Behavioral suite for placement ordering, deterministic rejection, and cosmetic
 * overhang isolation (Sprint 1 Task 4, Suite 1).
 *
 * Covers authoritative-step sampling, the eleven-step placement resolution,
 * duplicate/stale/in-flight/wrong-state/no-active-slab rejection, complete-miss
 * GameOver with no new spawn, cosmetic overhang isolation from support and score,
 * and typed error paths.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIM_CONFIG,
  GeometryInvariantError,
  InvalidConfigError,
  InvalidNumericStateError,
  PERFECT_TOLERANCE_PX,
} from '../src/simulation/constants';
import { difficultyFor } from '../src/simulation/difficulty';
import { computeOverlap } from '../src/simulation/geometry';
import {
  appendCosmeticOverhangs,
  createRun,
  place,
  pruneExpiredOverhangs,
  startRun,
  step,
} from '../src/simulation/run';
import type {
  CosmeticOverhang,
  PlacementResult,
  RunState,
  SimConfig,
  Slab,
} from '../src/simulation/types';

/** Narrow-base configuration where a level-1 slab can completely miss the base. */
const MISS_CONFIG: SimConfig = {
  ...DEFAULT_SIM_CONFIG,
  baseWidthPx: 100,
  slabWidthPx: 80,
  baseCenterXPx: 360,
  travelMinX: 120,
  travelMaxX: 600,
};

/** Maximum number of fixed steps any bounded search helper may advance. */
const STEP_BUDGET = 2000;

/** Return the top slab of a tower, failing loudly when the tower is empty. */
function topSlab(state: RunState): Slab {
  const top = state.tower[state.tower.length - 1];
  if (top === undefined) {
    throw new Error('Expected the tower to contain at least one slab');
  }
  return top;
}

/** Return the active slab, failing loudly when none is present. */
function activeSlabOf(state: RunState): Slab {
  if (state.activeSlab === null) {
    throw new Error('Expected an active moving slab');
  }
  return state.activeSlab;
}

/** Narrow a placement outcome result away from the deterministic no-op variant. */
function resolvedResult(result: PlacementResult | { kind: 'noop' }): PlacementResult {
  if (result.kind === 'noop') {
    throw new Error('Expected a resolved placement result, received a noop');
  }
  return result;
}

/** Advance a run until its active slab satisfies the predicate, within a fixed budget. */
function stepUntil(
  state: RunState,
  config: SimConfig,
  predicate: (current: RunState) => boolean,
): RunState {
  let current = state;
  for (let steps = 0; steps < STEP_BUDGET; steps += 1) {
    if (predicate(current)) {
      return current;
    }
    current = step(current, config);
  }
  throw new Error(`stepUntil exceeded its ${String(STEP_BUDGET)}-step budget`);
}

/** Predicate for an ordinary sliced placement: overlapping, off-center, non-Perfect. */
function isOrdinarySlice(state: RunState): boolean {
  const active = activeSlabOf(state);
  const offset = Math.abs(active.centerX - topSlab(state).centerX);
  return (
    offset <= 30 &&
    offset > PERFECT_TOLERANCE_PX &&
    computeOverlap(topSlab(state), active).overlapWidth > 0
  );
}

/** Predicate for a Perfect placement: overlapping and within the inclusive tolerance. */
function isPerfectAlignment(state: RunState): boolean {
  const active = activeSlabOf(state);
  const offset = Math.abs(active.centerX - topSlab(state).centerX);
  return offset <= PERFECT_TOLERANCE_PX && computeOverlap(topSlab(state), active).overlapWidth > 0;
}

/** Build a clean Playing run at step 0 for the given seed and configuration. */
function startedRun(seed: number, config: SimConfig): RunState {
  return startRun(createRun(seed, config), config);
}

/** Advance a clean Playing run by an exact number of fixed steps. */
function advance(state: RunState, config: SimConfig, steps: number): RunState {
  let current = state;
  for (let index = 0; index < steps; index += 1) {
    current = step(current, config);
  }
  return current;
}

describe('place — authoritative-step sampling', () => {
  it('resolves an accepted placement against the exact sampled step position', () => {
    // Arrange
    const config = DEFAULT_SIM_CONFIG;
    const state = advance(startedRun(424242, config), config, 50);
    const sampled = activeSlabOf(state);
    const expectedOverlap = computeOverlap(topSlab(state), sampled);

    // Act
    const outcome = place(state, config);
    const result = resolvedResult(outcome.result);

    // Assert — sampled position is authoritative
    expect(state.step).toBe(50);
    expect(sampled.centerX).toBeCloseTo(337.5, 6);
    expect(sampled.level).toBe(1);
    expect(sampled.width).toBe(240);
    expect(result.kind).toBe('success');
    expect(result.survivingWidth).toBeCloseTo(expectedOverlap.overlapWidth, 6);
    expect(result.survivingCenterX).toBeCloseTo(expectedOverlap.survivingCenterX, 6);
    expect(result.leftOverhang).toBe(0);
    expect(result.rightOverhang).toBe(0);
    expect(result.overhangWidth).toBe(0);
    expect(result.comboAfter).toBe(0);
    expect(result.scoreAfter).toBe(1);
    expect(result.milestoneFired).toBe(false);

    // Assert — exactly one score change and one next slab
    expect(outcome.state.placementSteps).toEqual([50]);
    expect(outcome.state.score).toBe(1);
    expect(outcome.state.tower).toHaveLength(2);
    const placedSlab = outcome.state.tower[1];
    expect(placedSlab).toBeDefined();
    if (placedSlab === undefined) {
      throw new Error('Expected a placed slab at tower index 1');
    }
    expect(placedSlab).toMatchObject({
      id: 1,
      level: 1,
      height: 48,
      role: 'placed',
      direction: 1,
      speed: 0,
      scored: true,
    });
    expect(placedSlab.centerX).toBeCloseTo(337.5, 6);
    expect(placedSlab.width).toBeCloseTo(240, 6);
    const nextSlab = activeSlabOf(outcome.state);
    expect(nextSlab).toMatchObject({
      id: 2,
      level: 2,
      centerX: 600,
      height: 48,
      role: 'moving',
      direction: -1,
      scored: false,
    });
    expect(nextSlab.width).toBeCloseTo(240, 6);
    expect(nextSlab.speed).toBeCloseTo(4.7, 6);
    expect(outcome.state.state).toBe('Playing');
    expect(outcome.state.step).toBe(50);
    expect(outcome.state.level).toBe(1);
    expect(outcome.state.combo).toBe(0);
    expect(outcome.state.bestCombo).toBe(0);
    expect(outcome.state.seed).toBe(424242);

    // Assert — no overhang at this centered position, and difficulty follows the new level
    expect(outcome.overhangs).toEqual([]);
    expect(outcome.difficulty).toEqual(difficultyFor(1, config));
    expect(outcome.difficulty).toEqual({
      level: 1,
      speedPxPerStep: 4.35,
      parallaxIntensity: 0.05,
      materialTier: 0,
    });
  });

  it('accepts a placement whose expectedStep matches the authoritative step', () => {
    // Arrange
    const config = DEFAULT_SIM_CONFIG;
    const state = advance(startedRun(424242, config), config, 50);

    // Act
    const outcome = place(state, config, { expectedStep: 50 });
    const result = resolvedResult(outcome.result);

    // Assert
    expect(result.kind).toBe('success');
    expect(outcome.state.score).toBe(1);
    expect(outcome.state.tower).toHaveLength(2);
    expect(outcome.state.placementSteps).toEqual([50]);
  });
});

describe('place — Perfect placement', () => {
  it('preserves support width, emits zero overhangs, increments combo, and fires milestone at 3', () => {
    // Arrange
    const config = DEFAULT_SIM_CONFIG;
    let state = startedRun(424242, config);
    const milestones: boolean[] = [];

    // Act — three consecutive aligned placements
    for (let index = 0; index < 3; index += 1) {
      const aligned = stepUntil(state, config, isPerfectAlignment);
      const supportWidth = topSlab(aligned).width;
      const outcome = place(aligned, config);
      const result = resolvedResult(outcome.result);

      // Assert — each aligned placement is Perfect and preserves support width
      expect(result.kind).toBe('perfect');
      expect(result.survivingWidth).toBe(supportWidth);
      expect(result.survivingCenterX).toBe(topSlab(aligned).centerX);
      expect(result.leftOverhang).toBe(0);
      expect(result.rightOverhang).toBe(0);
      expect(result.overhangWidth).toBe(0);
      expect(outcome.overhangs).toEqual([]);
      milestones.push(result.milestoneFired);
      state = outcome.state;
    }

    // Assert — combo, best combo, score, and milestone progression
    expect(milestones).toEqual([false, false, true]);
    expect(state.combo).toBe(3);
    expect(state.bestCombo).toBe(3);
    expect(state.score).toBe(3);
    expect(state.level).toBe(3);
    expect(state.tower).toHaveLength(4);
    expect(state.placementSteps).toEqual([55, 106, 153]);

    // Assert — support width is preserved into the next moving slab
    expect(activeSlabOf(state).width).toBe(topSlab(state).width);
    expect(topSlab(state).width).toBe(config.baseWidthPx);
  });
});

describe('place — cosmetic overhang descriptors', () => {
  it('emits a left cosmetic overhang descriptor when the sampled slab overhangs the support', () => {
    // Arrange
    const config = DEFAULT_SIM_CONFIG;
    const state = advance(startedRun(424242, config), config, 48);
    const sampled = activeSlabOf(state);

    // Act
    const outcome = place(state, config);
    const result = resolvedResult(outcome.result);

    // Assert — geometry of the sliced left overhang
    expect(sampled.centerX).toBeCloseTo(328.8, 6);
    expect(result.kind).toBe('success');
    expect(result.survivingWidth).toBeCloseTo(238.8, 6);
    expect(result.survivingCenterX).toBeCloseTo(329.4, 6);
    expect(result.leftOverhang).toBeCloseTo(1.2, 6);
    expect(result.rightOverhang).toBe(0);

    // Assert — exactly one left descriptor with exact sliced bounds
    expect(outcome.overhangs).toHaveLength(1);
    const overhang = outcome.overhangs[0];
    expect(overhang).toBeDefined();
    if (overhang === undefined) {
      throw new Error('Expected one cosmetic overhang descriptor');
    }
    expect(overhang.side).toBe('left');
    expect(overhang.leftX).toBeCloseTo(208.8, 6);
    expect(overhang.rightX).toBeCloseTo(210, 6);
    expect(overhang.width).toBeCloseTo(1.2, 6);
    expect(overhang.level).toBe(1);
    expect(overhang.createdAtMs).toBeCloseTo(800.0016, 4);
    expect(overhang.lifetimeMs).toBe(900);
    expect(overhang.rightX - overhang.leftX).toBeCloseTo(overhang.width, 6);

    // Assert — the descriptor never enters the authoritative tower
    expect(outcome.state.tower).toHaveLength(2);
    for (const slab of outcome.state.tower) {
      expect(Object.keys(slab)).not.toContain('side');
    }
  });
});

describe('place — deterministic rejection', () => {
  it('rejects a duplicate same-step placement with exactly one score change and one next slab', () => {
    // Arrange
    const config = DEFAULT_SIM_CONFIG;
    const state = advance(startedRun(424242, config), config, 50);
    const first = place(state, config);
    expect(resolvedResult(first.result).kind).toBe('success');

    // Act
    const second = place(first.state, config);

    // Assert — the duplicate is a deterministic no-op
    expect(second.result).toStrictEqual({ kind: 'noop', reason: 'duplicate' });
    expect(second.state).toEqual(first.state);
    expect(second.overhangs).toEqual([]);
    expect(second.difficulty).toEqual(difficultyFor(1, config));

    // Assert — exactly one score change and one next slab overall
    expect(second.state.score).toBe(1);
    expect(second.state.tower).toHaveLength(2);
    expect(activeSlabOf(second.state).id).toBe(2);
    expect(second.state.placementSteps).toEqual([50]);
  });

  it('rejects a stale expectedStep command as duplicate without mutating state', () => {
    // Arrange
    const config = DEFAULT_SIM_CONFIG;
    const state = advance(startedRun(424242, config), config, 55);

    // Act
    const outcome = place(state, config, { expectedStep: 50 });

    // Assert
    expect(outcome.result).toStrictEqual({ kind: 'noop', reason: 'duplicate' });
    expect(outcome.state).toEqual(state);
    expect(outcome.state.score).toBe(0);
    expect(outcome.state.tower).toHaveLength(1);
    expect(outcome.state.activeSlab).toEqual(state.activeSlab);
    expect(outcome.overhangs).toEqual([]);
    expect(outcome.difficulty).toEqual(difficultyFor(0, config));
  });

  it('rejects an in-flight placement command with no score change or spawn', () => {
    // Arrange
    const config = DEFAULT_SIM_CONFIG;
    const state = advance(startedRun(424242, config), config, 55);

    // Act
    const outcome = place(state, config, { inFlight: true });

    // Assert
    expect(outcome.result).toStrictEqual({ kind: 'noop', reason: 'in-flight' });
    expect(outcome.state.score).toBe(0);
    expect(outcome.state.tower).toHaveLength(1);
    expect(outcome.state.activeSlab).toEqual(state.activeSlab);
    expect(outcome.overhangs).toEqual([]);
  });
});

describe('place — wrong-state and missing-slab rejection', () => {
  it('rejects wrong-state, missing active slab, and pre-scored slab placements deterministically', () => {
    // Arrange
    const config = DEFAULT_SIM_CONFIG;
    const title = createRun(424242, config);
    const missConfig = MISS_CONFIG;
    const gameOver = place(startedRun(424242, missConfig), missConfig).state;
    expect(gameOver.state).toBe('GameOver');
    const playing = startedRun(424242, config);
    const noActive: RunState = { ...playing, activeSlab: null };
    const preScored: RunState = {
      ...playing,
      activeSlab: { ...activeSlabOf(playing), scored: true },
    };

    // Act
    const titleOutcome = place(title, config);
    const gameOverOutcome = place(gameOver, config);
    const noActiveOutcome = place(noActive, config);
    const preScoredOutcome = place(preScored, config);

    // Assert — deterministic reasons with zero mutation
    expect(titleOutcome.result).toStrictEqual({ kind: 'noop', reason: 'wrong-state' });
    expect(titleOutcome.state).toEqual(title);
    expect(titleOutcome.overhangs).toEqual([]);
    expect(titleOutcome.difficulty).toEqual(difficultyFor(0, config));

    expect(gameOverOutcome.result).toStrictEqual({ kind: 'noop', reason: 'wrong-state' });
    expect(gameOverOutcome.state).toEqual(gameOver);
    expect(gameOverOutcome.overhangs).toEqual([]);

    expect(noActiveOutcome.result).toStrictEqual({ kind: 'noop', reason: 'no-active-slab' });
    expect(noActiveOutcome.state).toEqual(noActive);
    expect(noActiveOutcome.overhangs).toEqual([]);

    expect(preScoredOutcome.result).toStrictEqual({ kind: 'noop', reason: 'duplicate' });
    expect(preScoredOutcome.state).toEqual(preScored);
    expect(preScoredOutcome.overhangs).toEqual([]);
  });
});

describe('place — complete miss', () => {
  it('enters GameOver immediately on a complete miss with no active slab and no new spawn', () => {
    // Arrange — narrow base so a level-1 slab can miss completely
    const config = MISS_CONFIG;
    const leftState = startedRun(424242, config);
    const rightState = startedRun(424243, config);
    expect(activeSlabOf(leftState).centerX).toBe(120);
    expect(activeSlabOf(leftState).width).toBe(80);
    expect(activeSlabOf(rightState).centerX).toBe(600);
    expect(activeSlabOf(rightState).width).toBe(80);

    // Act
    const leftOutcome = place(leftState, config);
    const rightOutcome = place(rightState, config);
    const leftResult = resolvedResult(leftOutcome.result);
    const rightResult = resolvedResult(rightOutcome.result);

    // Assert — left miss
    expect(leftResult.kind).toBe('miss');
    expect(leftResult.survivingWidth).toBe(0);
    expect(leftResult.survivingCenterX).toBe(310);
    expect(leftResult.leftOverhang).toBe(80);
    expect(leftResult.rightOverhang).toBe(0);
    expect(leftResult.overhangWidth).toBe(80);
    expect(leftResult.comboAfter).toBe(0);
    expect(leftResult.scoreAfter).toBe(0);
    expect(leftResult.milestoneFired).toBe(false);
    expect(leftOutcome.state.state).toBe('GameOver');
    expect(leftOutcome.state.activeSlab).toBeNull();
    expect(leftOutcome.state.tower).toHaveLength(1);
    expect(leftOutcome.state.score).toBe(0);
    expect(leftOutcome.state.level).toBe(0);
    expect(leftOutcome.state.step).toBe(0);
    expect(leftOutcome.state.placementSteps).toEqual([0]);
    expect(leftOutcome.state.combo).toBe(0);
    expect(leftOutcome.state.bestCombo).toBe(0);
    expect(leftOutcome.overhangs).toEqual([
      {
        side: 'left',
        leftX: 80,
        rightX: 160,
        width: 80,
        level: 1,
        createdAtMs: 0,
        lifetimeMs: 900,
      },
    ]);
    expect(leftOutcome.difficulty).toEqual(difficultyFor(0, config));

    // Assert — right miss
    expect(rightResult.kind).toBe('miss');
    expect(rightResult.survivingCenterX).toBe(560);
    expect(rightResult.leftOverhang).toBe(0);
    expect(rightResult.rightOverhang).toBe(80);
    expect(rightResult.overhangWidth).toBe(80);
    expect(rightOutcome.state.state).toBe('GameOver');
    expect(rightOutcome.state.activeSlab).toBeNull();
    expect(rightOutcome.state.tower).toHaveLength(1);
    expect(rightOutcome.state.score).toBe(0);
    expect(rightOutcome.overhangs).toEqual([
      {
        side: 'right',
        leftX: 560,
        rightX: 640,
        width: 80,
        level: 1,
        createdAtMs: 0,
        lifetimeMs: 900,
      },
    ]);
  });
});

describe('place — cosmetic isolation', () => {
  it('keeps cosmetic overhangs isolated from support, score, and tower state', () => {
    // Arrange — two identical runs; only run A accumulates cosmetic descriptors
    const config = DEFAULT_SIM_CONFIG;
    let stateA = startedRun(424242, config);
    let stateB = startedRun(424242, config);
    let collected: readonly CosmeticOverhang[] = [];
    let collectedCount = 0;

    // Act — five ordinary sliced placements in each run
    for (let index = 0; index < 5; index += 1) {
      const alignedA = stepUntil(stateA, config, isOrdinarySlice);
      const outcomeA = place(alignedA, config);
      expect(resolvedResult(outcomeA.result).kind).toBe('success');
      collected = appendCosmeticOverhangs(collected, outcomeA.overhangs, config);
      collected = pruneExpiredOverhangs(collected, outcomeA.state.step, config);
      collectedCount += outcomeA.overhangs.length;
      stateA = outcomeA.state;

      const alignedB = stepUntil(stateB, config, isOrdinarySlice);
      const outcomeB = place(alignedB, config);
      expect(resolvedResult(outcomeB.result).kind).toBe('success');
      stateB = outcomeB.state;
    }

    // Assert — authoritative state is identical regardless of cosmetic handling
    expect(stateA).toEqual(stateB);
    expect(stateA.tower).toHaveLength(6);
    expect(stateA.score).toBe(5);
    expect(stateA.combo).toBe(0);
    expect(activeSlabOf(stateA).level).toBe(6);

    // Assert — no cosmetic descriptor ever enters the tower
    const slabKeys = [
      'centerX',
      'direction',
      'height',
      'id',
      'level',
      'role',
      'scored',
      'speed',
      'width',
    ];
    for (const slab of stateA.tower) {
      expect(Object.keys(slab).sort()).toEqual(slabKeys);
    }
    expect(collectedCount).toBeGreaterThan(0);
  });
});

describe('place — typed error paths', () => {
  it('throws typed errors for invalid configuration, seed, counters, empty tower, and non-finite expectedStep', () => {
    // Arrange
    const config = DEFAULT_SIM_CONFIG;
    const started = startedRun(424242, config);
    const invalidConfig: SimConfig = { ...config, slabWidthPx: -1 };
    const invalidTravel: SimConfig = { ...config, travelMinX: 600 };

    // Act / Assert — invalid configuration
    expect(() => place(started, invalidConfig)).toThrow(InvalidConfigError);
    expect(() => createRun(424242, invalidTravel)).toThrow(InvalidConfigError);

    // Act / Assert — invalid seed
    expect(() => createRun(1.5, config)).toThrow(InvalidConfigError);
    try {
      createRun(1.5, config);
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidConfigError);
      expect((error as InvalidConfigError).parameter).toBe('seed');
    }
    expect(() => createRun(Number.NaN, config)).toThrow(InvalidNumericStateError);

    // Act / Assert — invalid counters
    expect(() => place({ ...started, step: -1 }, config)).toThrow(InvalidConfigError);
    expect(() => place({ ...started, score: Number.NaN }, config)).toThrow(
      InvalidNumericStateError,
    );

    // Act / Assert — empty tower
    expect(() => place({ ...started, tower: [] }, config)).toThrow(GeometryInvariantError);

    // Act / Assert — non-finite expectedStep
    expect(() => place(started, config, { expectedStep: Number.NaN })).toThrow(
      InvalidNumericStateError,
    );
    expect(() => place(started, config, { expectedStep: Number.POSITIVE_INFINITY })).toThrow(
      InvalidNumericStateError,
    );
  });
});
