/**
 * End-to-end deterministic mini-run suite (Sprint 2 Task 1, Suite 3).
 *
 * Joins the public simulation barrel with the persistence best-score and replay
 * modules: Title -> start -> two ordinary successes -> three Perfect/combo
 * placements -> complete miss/GameOver -> single persisted bests update ->
 * replay reproduction -> clean restart that preserves persisted bests.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPersistencePort, updateBest } from '../src/persistence/bestScore';
import {
  deserializeRun,
  replay,
  serializeReplayRecord,
  serializeRun,
} from '../src/persistence/replay';
import {
  appendCosmeticOverhangs,
  clearCosmeticOverhangs,
  computeOverlap,
  createRun,
  DEFAULT_SIM_CONFIG,
  PERFECT_TOLERANCE_PX,
  place,
  restart,
  startRun,
  step,
} from '../src/simulation';
import type {
  CosmeticOverhang,
  PersistedData,
  PlacementResult,
  RunState,
  SimConfig,
  Slab,
} from '../src/simulation';

/** Seed used for the deterministic mini-run. */
const SEED = 424242;

/** Maximum number of fixed steps any bounded search helper may advance. */
const STEP_BUDGET = 2000;

/** Per-test isolated temporary directory. */
let tempDir = '';

/** Path of the persisted bests file inside the isolated directory. */
let bestsPath = '';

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

/** Narrow a nullable deserialized replay record, failing loudly when it is null. */
function requireRecord<T>(record: T | null): T {
  if (record === null) {
    throw new Error('Expected a deserialized replay record');
  }
  return record;
}

/**
 * Advance a run by at least one fixed step until the active slab satisfies the
 * predicate, within a fixed step budget. Stepping at least once guarantees each
 * placement occurs at a strictly later authoritative step than the previous one.
 */
function advanceUntil(
  state: RunState,
  config: SimConfig,
  predicate: (current: RunState) => boolean,
): RunState {
  let current = step(state, config);
  for (let steps = 1; steps <= STEP_BUDGET; steps += 1) {
    if (predicate(current)) {
      return current;
    }
    current = step(current, config);
  }
  throw new Error(`advanceUntil exceeded its ${String(STEP_BUDGET)}-step budget`);
}

/** Predicate for an ordinary sliced placement: off-center, overlapping, with overhang. */
function isOrdinarySuccess(state: RunState): boolean {
  const active = activeSlabOf(state);
  const support = topSlab(state);
  const offset = Math.abs(active.centerX - support.centerX);
  const overlap = computeOverlap(support, active);
  return (
    offset > PERFECT_TOLERANCE_PX &&
    offset <= 60 &&
    overlap.overlapWidth > 0 &&
    overlap.overhangWidth > 0
  );
}

/** Predicate for a Perfect placement: overlapping and within the inclusive tolerance. */
function isPerfectAlignment(state: RunState): boolean {
  const active = activeSlabOf(state);
  const support = topSlab(state);
  const offset = Math.abs(active.centerX - support.centerX);
  return offset <= PERFECT_TOLERANCE_PX && computeOverlap(support, active).overlapWidth > 0;
}

/** Predicate for a complete miss: the active slab does not overlap the support at all. */
function isCompleteMiss(state: RunState): boolean {
  const active = activeSlabOf(state);
  return computeOverlap(topSlab(state), active).overlapWidth === 0;
}

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'perfect-stack-minirun-'));
  bestsPath = join(tempDir, 'bests.json');
});

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

describe('deterministic mini-run', () => {
  it('covers Title -> ordinary successes -> Perfect/combo -> miss/GameOver -> single persistence update -> replay match -> clean restart', () => {
    // Arrange — fresh persistence port and a Title run
    const port = createPersistencePort(bestsPath);
    const initialBests: PersistedData = port.load();
    expect(initialBests).toEqual({ version: 1, bestScore: 0, bestCombo: 0 });

    let state = createRun(SEED, DEFAULT_SIM_CONFIG);
    let overhangs: readonly CosmeticOverhang[] = [];

    // Assert — Title state invariants
    expect(state.state).toBe('Title');
    expect(state.score).toBe(0);
    expect(state.activeSlab).toBeNull();
    expect(state.tower).toHaveLength(1);

    // Act — start the run
    state = startRun(state, DEFAULT_SIM_CONFIG);

    // Assert — Playing with a single level-1 moving slab
    expect(state.state).toBe('Playing');
    expect(state.activeSlab?.level).toBe(1);

    // Act — two ordinary successes
    for (let index = 0; index < 2; index += 1) {
      state = advanceUntil(state, DEFAULT_SIM_CONFIG, isOrdinarySuccess);
      const outcome = place(state, DEFAULT_SIM_CONFIG, { expectedStep: state.step });
      const result = resolvedResult(outcome.result);
      state = outcome.state;
      overhangs = appendCosmeticOverhangs(overhangs, outcome.overhangs, DEFAULT_SIM_CONFIG);

      // Assert — ordinary success semantics
      expect(result.kind).toBe('success');
      expect(result.overhangWidth).toBeGreaterThan(0);
      expect(result.comboAfter).toBe(0);
      expect(outcome.overhangs.length).toBeGreaterThan(0);
    }
    expect(state.score).toBe(2);
    expect(state.combo).toBe(0);
    expect(overhangs.length).toBeGreaterThan(0);

    // Act — three consecutive Perfect placements
    const milestoneFlags: boolean[] = [];
    const combos: number[] = [];
    for (let index = 0; index < 3; index += 1) {
      state = advanceUntil(state, DEFAULT_SIM_CONFIG, isPerfectAlignment);
      const support = topSlab(state);
      const outcome = place(state, DEFAULT_SIM_CONFIG, { expectedStep: state.step });
      const result = resolvedResult(outcome.result);
      state = outcome.state;

      // Assert — Perfect semantics
      expect(result.kind).toBe('perfect');
      expect(result.overhangWidth).toBe(0);
      expect(result.survivingWidth).toBe(support.width);
      combos.push(result.comboAfter);
      milestoneFlags.push(result.milestoneFired);
    }
    expect(combos).toEqual([1, 2, 3]);
    expect(milestoneFlags).toEqual([false, false, true]);
    expect(state.score).toBe(5);
    expect(state.bestCombo).toBe(3);

    // Act — complete miss ends the run
    state = advanceUntil(state, DEFAULT_SIM_CONFIG, isCompleteMiss);
    const missOutcome = place(state, DEFAULT_SIM_CONFIG, { expectedStep: state.step });
    const missResult = resolvedResult(missOutcome.result);
    state = missOutcome.state;

    // Assert — GameOver invariants
    expect(missResult.kind).toBe('miss');
    expect(state.state).toBe('GameOver');
    expect(state.activeSlab).toBeNull();
    expect(state.score).toBe(5);
    expect(state.bestCombo).toBe(3);

    // Act — duplicate post-GameOver placement is rejected without mutation
    const duplicate = place(state, DEFAULT_SIM_CONFIG);

    // Assert — deterministic wrong-state noop, no score/tower mutation
    expect(duplicate.result).toEqual({ kind: 'noop', reason: 'wrong-state' });
    expect(duplicate.state.score).toBe(5);
    expect(duplicate.state.tower).toHaveLength(state.tower.length);

    // Act — single persistence update from the completed run
    const updated = updateBest(initialBests, state.score, state.bestCombo);
    const saved = port.save(updated);

    // Assert — persisted bests updated exactly once and reloaded
    expect(saved).toBe(true);
    expect(port.load()).toEqual({ version: 1, bestScore: 5, bestCombo: 3 });

    // Act — replay the serialized run through the public simulation API
    const record = serializeRun(state, DEFAULT_SIM_CONFIG);
    const restored = deserializeRun(
      serializeReplayRecord(record),
      DEFAULT_SIM_CONFIG.configVersion,
    );
    expect(restored).not.toBeNull();
    const summary = replay(requireRecord(restored), DEFAULT_SIM_CONFIG);

    // Assert — replay reproduces every required observable
    expect(summary.finalScore).toBe(5);
    expect(summary.bestCombo).toBe(3);
    expect(summary.deathStep).toBe(record.deathStep);
    expect(summary.supportWidths).toEqual(state.tower.map((slab) => slab.width));
    expect(summary.supportCenters).toEqual(state.tower.map((slab) => slab.centerX));

    // Act — clean restart clears the run while preserving persisted bests
    const restarted = restart(state, DEFAULT_SIM_CONFIG);
    const clearedOverhangs = clearCosmeticOverhangs();

    // Assert — restarted run is clean
    expect(restarted.state).toBe('Playing');
    expect(restarted.score).toBe(0);
    expect(restarted.combo).toBe(0);
    expect(restarted.bestCombo).toBe(0);
    expect(restarted.level).toBe(0);
    expect(restarted.tower).toHaveLength(1);
    expect(restarted.activeSlab?.level).toBe(1);
    expect(restarted.placementSteps).toHaveLength(0);
    expect(clearedOverhangs).toEqual([]);

    // Assert — persisted bests survive the restart
    expect(port.load()).toEqual({ version: 1, bestScore: 5, bestCombo: 3 });
  });
});
