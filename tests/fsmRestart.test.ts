/**
 * Behavioral suite for FSM transitions, quit requests, and restart reset stability
 * (Sprint 1 Task 4, Suite 2).
 *
 * Covers the nine-pair transition matrix, every command across every state,
 * the Title -> Playing -> GameOver -> Playing lifecycle with step freeze outside
 * Playing, ten repeated restart cycles with full core/transient reset, and the
 * empty-tower start invariant.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIM_CONFIG,
  GeometryInvariantError,
  PERFECT_TOLERANCE_PX,
  SLAB_WIDTH_PX,
} from '../src/simulation/constants';
import { difficultyFor } from '../src/simulation/difficulty';
import { canTransition, transitionForCommand } from '../src/simulation/fsm';
import { computeOverlap } from '../src/simulation/geometry';
import {
  appendCosmeticOverhangs,
  clearCosmeticOverhangs,
  createRun,
  place,
  restart,
  startRun,
  step,
} from '../src/simulation/run';
import type {
  CosmeticOverhang,
  GameState,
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

/** Predicate for a complete miss: the active slab does not overlap the support at all. */
function isCompleteMiss(state: RunState): boolean {
  const active = activeSlabOf(state);
  return computeOverlap(topSlab(state), active).overlapWidth === 0;
}

describe('canTransition', () => {
  it('enforces the exact nine-pair transition matrix', () => {
    // Arrange
    const states: readonly GameState[] = ['Title', 'Playing', 'GameOver'];
    const allowed: readonly (readonly [GameState, GameState])[] = [
      ['Title', 'Playing'],
      ['Playing', 'GameOver'],
      ['Playing', 'Playing'],
      ['GameOver', 'Playing'],
    ];

    // Act / Assert
    for (const from of states) {
      for (const to of states) {
        const expected = allowed.some(([a, b]) => a === from && b === to);
        expect(canTransition(from, to)).toBe(expected);
      }
    }
  });
});

describe('transitionForCommand', () => {
  it('evaluates every command across every state, including quit requests', () => {
    // Arrange
    const states: readonly GameState[] = ['Title', 'Playing', 'GameOver'];

    // Act / Assert — quit and toggleMute are legal everywhere and leave state unchanged
    for (const state of states) {
      expect(transitionForCommand(state, 'quit')).toStrictEqual({
        accepted: true,
        nextState: state,
        quitRequested: true,
      });
      expect(transitionForCommand(state, 'toggleMute')).toStrictEqual({
        accepted: true,
        nextState: state,
        quitRequested: false,
      });
    }

    // Assert — start is accepted only on Title
    expect(transitionForCommand('Title', 'start')).toStrictEqual({
      accepted: true,
      nextState: 'Playing',
      quitRequested: false,
    });
    expect(transitionForCommand('Playing', 'start')).toStrictEqual({
      accepted: false,
      nextState: 'Playing',
      quitRequested: false,
      reason: 'wrong-state',
    });
    expect(transitionForCommand('GameOver', 'start')).toStrictEqual({
      accepted: false,
      nextState: 'GameOver',
      quitRequested: false,
      reason: 'wrong-state',
    });

    // Assert — place is accepted only on Playing
    expect(transitionForCommand('Playing', 'place')).toStrictEqual({
      accepted: true,
      nextState: 'Playing',
      quitRequested: false,
    });
    expect(transitionForCommand('Title', 'place')).toStrictEqual({
      accepted: false,
      nextState: 'Title',
      quitRequested: false,
      reason: 'wrong-state',
    });
    expect(transitionForCommand('GameOver', 'place')).toStrictEqual({
      accepted: false,
      nextState: 'GameOver',
      quitRequested: false,
      reason: 'wrong-state',
    });

    // Assert — restart is accepted on Playing and GameOver, rejected on Title
    expect(transitionForCommand('Playing', 'restart')).toStrictEqual({
      accepted: true,
      nextState: 'Playing',
      quitRequested: false,
    });
    expect(transitionForCommand('GameOver', 'restart')).toStrictEqual({
      accepted: true,
      nextState: 'Playing',
      quitRequested: false,
    });
    expect(transitionForCommand('Title', 'restart')).toStrictEqual({
      accepted: false,
      nextState: 'Title',
      quitRequested: false,
      reason: 'wrong-state',
    });
  });
});
describe('run lifecycle', () => {
  it('runs Title -> Playing -> GameOver -> Playing with step freeze outside Playing', () => {
    // Arrange
    const config = MISS_CONFIG;
    const title = createRun(100, config);

    // Assert — clean Title state
    expect(title.state).toBe('Title');
    expect(title.activeSlab).toBeNull();
    expect(title.tower).toHaveLength(1);
    expect(topSlab(title).role).toBe('base');
    expect(title.step).toBe(0);
    expect(title.score).toBe(0);
    expect(title.level).toBe(0);
    expect(title.placementSteps).toEqual([]);

    // Act / Assert — Title is frozen for step and restart
    expect(step(title, config)).toEqual(title);
    expect(restart(title, config)).toEqual(title);

    // Act — Title -> Playing spawns exactly one level-1 slab
    const playing = startRun(title, config);

    // Assert
    expect(playing.state).toBe('Playing');
    expect(playing.activeSlab).toEqual({
      id: 1,
      level: 1,
      centerX: 120,
      width: 80,
      height: 48,
      role: 'moving',
      direction: 1,
      speed: 4.35,
      scored: false,
    });
    expect(playing.tower).toHaveLength(1);
    expect(playing.step).toBe(0);

    // Act / Assert — a second start is a no-op
    expect(startRun(playing, config)).toEqual(playing);

    // Act — advance five steps and miss completely
    let advanced = playing;
    for (let index = 0; index < 5; index += 1) {
      advanced = step(advanced, config);
    }
    const missOutcome = place(advanced, config);
    const gameOver = missOutcome.state;

    // Assert — Playing -> GameOver with no active slab and no new spawn
    expect(resolvedResult(missOutcome.result).kind).toBe('miss');
    expect(gameOver.state).toBe('GameOver');
    expect(gameOver.activeSlab).toBeNull();
    expect(gameOver.tower).toHaveLength(1);
    expect(gameOver.score).toBe(0);
    expect(gameOver.step).toBe(5);
    expect(gameOver.placementSteps).toEqual([5]);

    // Act / Assert — GameOver is frozen for step
    expect(step(gameOver, config)).toEqual(gameOver);

    // Act — GameOver -> Playing via restart
    const restarted = restart(gameOver, config);

    // Assert — clean Playing state with a single level-1 slab
    expect(restarted.state).toBe('Playing');
    expect(activeSlabOf(restarted).level).toBe(1);
    expect(restarted.score).toBe(0);
    expect(restarted.combo).toBe(0);
    expect(restarted.bestCombo).toBe(0);
    expect(restarted.level).toBe(0);
    expect(restarted.step).toBe(0);
    expect(restarted.tower).toHaveLength(1);
    expect(topSlab(restarted).role).toBe('base');
    expect(restarted.placementSteps).toEqual([]);

    // Act / Assert — restart is idempotent on a fresh Playing state
    expect(restart(restarted, config)).toEqual(restarted);
  });
});

describe('restart reset stability', () => {
  it('resets all core state and transients across ten repeated restart cycles', () => {
    // Arrange
    const config = DEFAULT_SIM_CONFIG;
    const seed = 424242;
    let transients: readonly CosmeticOverhang[] = [];
    let baseline: RunState | null = null;

    // Act / Assert — ten cycles of ordinary + Perfect play, then restart
    for (let cycle = 0; cycle < 10; cycle += 1) {
      let state = startRun(createRun(seed, config), config);

      // Two ordinary sliced placements
      for (let index = 0; index < 2; index += 1) {
        const aligned = stepUntil(state, config, isOrdinarySlice);
        const outcome = place(aligned, config);
        expect(resolvedResult(outcome.result).kind).toBe('success');
        transients = appendCosmeticOverhangs(transients, outcome.overhangs, config);
        state = outcome.state;
      }

      // Three Perfect placements (fires the combo-3 milestone)
      for (let index = 0; index < 3; index += 1) {
        const aligned = stepUntil(state, config, isPerfectAlignment);
        const outcome = place(aligned, config);
        expect(resolvedResult(outcome.result).kind).toBe('perfect');
        transients = appendCosmeticOverhangs(transients, outcome.overhangs, config);
        state = outcome.state;
      }

      // Mid-run state before restart
      expect(state.score).toBe(5);
      expect(state.combo).toBe(3);
      expect(state.bestCombo).toBe(3);
      expect(state.level).toBe(5);
      expect(state.tower).toHaveLength(6);
      expect(transients.length).toBeGreaterThan(0);

      // Even cycles end in a complete miss; odd cycles restart mid-Playing.
      // Advance past the last placement step (a same-step placement is a duplicate
      // command) until the freshly spawned slab no longer overlaps the support.
      if (cycle % 2 === 0) {
        const missReady = stepUntil(step(state, config), config, isCompleteMiss);
        const missOutcome = place(missReady, config);
        expect(resolvedResult(missOutcome.result).kind).toBe('miss');
        expect(missOutcome.state.state).toBe('GameOver');
        state = missOutcome.state;
      }

      // Act — restart and clear transients
      const restarted = restart(state, config);
      transients = clearCosmeticOverhangs();

      // Assert — full reset with no stale core state
      expect(restarted.score).toBe(0);
      expect(restarted.combo).toBe(0);
      expect(restarted.bestCombo).toBe(0);
      expect(restarted.level).toBe(0);
      expect(restarted.step).toBe(0);
      expect(restarted.tower).toHaveLength(1);
      expect(topSlab(restarted).role).toBe('base');
      expect(restarted.activeSlab).not.toBeNull();
      expect(activeSlabOf(restarted).level).toBe(1);
      expect(activeSlabOf(restarted).width).toBe(SLAB_WIDTH_PX);
      expect(restarted.placementSteps).toHaveLength(0);
      expect(restarted.state).toBe('Playing');
      expect(difficultyFor(restarted.level, config)).toEqual(difficultyFor(0, config));
      expect(transients).toHaveLength(0);

      // Assert — stable counts across cycles (no drift)
      if (baseline === null) {
        baseline = restarted;
      } else {
        expect(restarted).toEqual(baseline);
      }
    }
  });
});

describe('startRun invariants', () => {
  it('throws GeometryInvariantError when starting a Title run with an empty tower', () => {
    // Arrange
    const brokenTitle: RunState = { ...createRun(100, DEFAULT_SIM_CONFIG), tower: [] };

    // Act / Assert
    expect(() => startRun(brokenTitle, DEFAULT_SIM_CONFIG)).toThrow(GeometryInvariantError);
  });
});

describe('step invariants', () => {
  it('returns a Playing state with no active slab unchanged', () => {
    // Arrange
    const playing = startRun(createRun(100, DEFAULT_SIM_CONFIG), DEFAULT_SIM_CONFIG);
    const noActive: RunState = { ...playing, activeSlab: null };

    // Act
    const advanced = step(noActive, DEFAULT_SIM_CONFIG);

    // Assert
    expect(advanced).toEqual(noActive);
    expect(advanced.step).toBe(0);
  });
});
