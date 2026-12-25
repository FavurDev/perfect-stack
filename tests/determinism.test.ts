/**
 * Deterministic replay and transient-lifecycle spike suite (Sprint 1 Task 4, Suite 3).
 *
 * Imports exclusively from the public simulation barrel (`../src/simulation`) to verify
 * barrel exports and deterministic replay equality. Covers identical `RunSummary`
 * observables for identical seed and placement steps, duplicate/stale/trailing step
 * handling, seeded spawn-direction determinism, bounded cosmetic overhang pools with
 * FIFO eviction, simulation-time expiry, and cosmetic isolation from authoritative state.
 */
import { describe, expect, it } from 'vitest';
import {
  appendCosmeticOverhangs,
  clearCosmeticOverhangs,
  computeOverlap,
  CONFIG_VERSION,
  createCosmeticOverhangs,
  createRun,
  DEFAULT_SIM_CONFIG,
  initialDirectionForLevel,
  InvalidConfigError,
  InvalidNumericStateError,
  MAX_TRANSIENT_OBJECTS,
  OVERHANG_LIFETIME_MS,
  PERFECT_TOLERANCE_PX,
  place,
  pruneExpiredOverhangs,
  SIM_TIMESTEP_MS,
  simulate,
  startRun,
  step,
} from '../src/simulation';
import type {
  CosmeticOverhang,
  ReplayRecord,
  RunState,
  RunSummary,
  SimConfig,
  Slab,
} from '../src/simulation';

const SEED = 424242;
const CLEAN_MISS_STEPS: readonly number[] = [30, 80, 121, 171, 207, 247, 248];
const CLEAN_NON_MISS_STEPS: readonly number[] = [30, 80, 121];
const NOISY_STEPS: readonly number[] = [30, 30, 80, 40, 121, 171, 207, 247, 248, 300];

/** Build a presentation-only overhang descriptor stamped at `index * SIM_TIMESTEP_MS`. */
function makeOverhang(index: number): CosmeticOverhang {
  return {
    side: 'left',
    leftX: 0,
    rightX: 10,
    width: 10,
    level: 1,
    createdAtMs: index * SIM_TIMESTEP_MS,
    lifetimeMs: OVERHANG_LIFETIME_MS,
  };
}

/** Derive a single left-side overhang descriptor created at `stepIndex`. */
function singleOverhangAt(stepIndex: number): readonly CosmeticOverhang[] {
  const support: Slab = {
    id: 0,
    level: 0,
    centerX: 360,
    width: 300,
    height: 48,
    role: 'base',
    direction: 1,
    speed: 0,
    scored: false,
  };
  const moving: Slab = {
    id: 1,
    level: 1,
    centerX: 320,
    width: 240,
    height: 48,
    role: 'moving',
    direction: 1,
    speed: 0,
    scored: false,
  };
  return createCosmeticOverhangs(
    moving,
    computeOverlap(support, moving),
    'success',
    stepIndex,
    DEFAULT_SIM_CONFIG,
  );
}

/**
 * Replay a schedule while tracking, capping, and pruning cosmetic overhangs alongside
 * the authoritative placements, returning both the summary and the retained pool.
 */
function runWithOverhangTracking(
  seed: number,
  placementSteps: readonly number[],
  config: SimConfig,
): { summary: RunSummary; overhangs: readonly CosmeticOverhang[] } {
  let current: RunState = startRun(createRun(seed, config), config);
  let overhangs: readonly CosmeticOverhang[] = [];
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
    const result = outcome.result;
    current = outcome.state;
    overhangs = appendCosmeticOverhangs(overhangs, outcome.overhangs, config);
    overhangs = pruneExpiredOverhangs(overhangs, current.step, config);
    if (result.kind !== 'noop') {
      comboSequence.push(result.comboAfter);
      if (result.kind === 'miss') {
        deathStep = current.step;
      }
    }
  }

  const summary: RunSummary = {
    seed: current.seed,
    finalScore: current.score,
    bestCombo: current.bestCombo,
    deathStep,
    supportWidths: current.tower.map((slab) => slab.width),
    supportCenters: current.tower.map((slab) => slab.centerX),
    comboSequence,
    configVersion: config.configVersion,
  };
  return { summary, overhangs };
}

describe('deterministic replay equality', () => {
  it('produces identical RunSummary observables for identical seed and placement steps', () => {
    // Arrange
    const seed = SEED;
    const placementSteps = CLEAN_MISS_STEPS;

    // Act
    const summaryA = simulate(seed, placementSteps, DEFAULT_SIM_CONFIG);
    const summaryB = simulate(seed, placementSteps, DEFAULT_SIM_CONFIG);

    // Assert — full observable equality
    expect(summaryA).toEqual(summaryB);
    expect(summaryA.seed).toBe(seed);
    expect(summaryA.configVersion).toBe(CONFIG_VERSION);
    expect(summaryA.finalScore).toBe(6);
    expect(summaryA.bestCombo).toBe(3);
    expect(summaryA.deathStep).toBe(248);
    expect(summaryA.comboSequence).toEqual([0, 0, 1, 2, 3, 0, 0]);
    expect(summaryA.supportWidths).toHaveLength(7);
    expect(summaryA.supportCenters).toHaveLength(7);
    expect(summaryA.supportWidths[0]).toBeCloseTo(300, 6);
    expect(summaryA.supportWidths[1]).toBeCloseTo(160.5, 6);
    expect(summaryA.supportWidths[2]).toBeCloseTo(85.75, 6);
    expect(summaryA.supportWidths[3]).toBeCloseTo(85.75, 6);
    expect(summaryA.supportWidths[4]).toBeCloseTo(85.75, 6);
    expect(summaryA.supportWidths[5]).toBeCloseTo(85.75, 6);
    expect(summaryA.supportWidths[6]).toBeCloseTo(57.375, 6);
    expect(summaryA.supportCenters[0]).toBeCloseTo(360, 6);
    expect(summaryA.supportCenters[1]).toBeCloseTo(290.25, 6);
    expect(summaryA.supportCenters[2]).toBeCloseTo(327.625, 6);
    expect(summaryA.supportCenters[3]).toBeCloseTo(327.625, 6);
    expect(summaryA.supportCenters[4]).toBeCloseTo(327.625, 6);
    expect(summaryA.supportCenters[5]).toBeCloseTo(327.625, 6);
    expect(summaryA.supportCenters[6]).toBeCloseTo(341.8125, 6);
  });

  it('reports deathStep null for a non-miss run', () => {
    // Arrange
    const placementSteps = CLEAN_NON_MISS_STEPS;

    // Act
    const summary = simulate(SEED, placementSteps, DEFAULT_SIM_CONFIG);

    // Assert
    expect(summary.deathStep).toBeNull();
    expect(summary.finalScore).toBe(3);
    expect(summary.bestCombo).toBe(1);
    expect(summary.comboSequence).toEqual([0, 0, 1]);
    expect(summary.supportWidths).toHaveLength(4);
    expect(summary.supportCenters).toHaveLength(4);
  });

  it('handles duplicate, stale, and trailing-after-GameOver steps deterministically', () => {
    // Arrange
    const clean = simulate(SEED, CLEAN_MISS_STEPS, DEFAULT_SIM_CONFIG);

    // Act
    const noisyA = simulate(SEED, NOISY_STEPS, DEFAULT_SIM_CONFIG);
    const noisyB = simulate(SEED, NOISY_STEPS, DEFAULT_SIM_CONFIG);

    // Assert — noisy schedule matches the clean schedule and is itself deterministic
    expect(noisyA).toEqual(noisyB);
    expect(noisyA).toEqual(clean);
    expect(noisyA.finalScore).toBe(6);
    expect(noisyA.deathStep).toBe(248);
    expect(noisyA.supportWidths).toHaveLength(7);
  });
});

describe('seeded spawn direction and input validation', () => {
  it('derives deterministic alternating directions from seed parity', () => {
    // Arrange / Act / Assert — even seed starts level 1 moving right
    expect(initialDirectionForLevel(424242, 1)).toBe(1);
    expect(initialDirectionForLevel(424242, 2)).toBe(-1);
    expect(initialDirectionForLevel(424242, 3)).toBe(1);
    expect(initialDirectionForLevel(424242, 4)).toBe(-1);

    // Odd seed starts level 1 moving left
    expect(initialDirectionForLevel(424243, 1)).toBe(-1);
    expect(initialDirectionForLevel(424243, 2)).toBe(1);
    expect(initialDirectionForLevel(424243, 3)).toBe(-1);

    // Negative seeds use absolute parity
    expect(initialDirectionForLevel(-424242, 1)).toBe(1);
    expect(initialDirectionForLevel(-424243, 1)).toBe(-1);
  });

  it('rejects invalid seeds and placement steps with typed errors', () => {
    // Arrange / Act / Assert
    expect(() => initialDirectionForLevel(1.5, 1)).toThrow(InvalidConfigError);
    expect(() => initialDirectionForLevel(Number.NaN, 1)).toThrow(InvalidNumericStateError);
    expect(() => createRun(1.5)).toThrow(InvalidConfigError);
    expect(() => createRun(Number.NaN)).toThrow(InvalidNumericStateError);
    expect(() => simulate(SEED, [-1])).toThrow(InvalidConfigError);
    expect(() => simulate(SEED, [2.5])).toThrow(InvalidConfigError);
    expect(() => simulate(SEED, [Number.POSITIVE_INFINITY])).toThrow(InvalidNumericStateError);
  });

  it('executes default-config overloads cleanly', () => {
    // Arrange / Act
    const title = createRun(SEED);
    const playing = startRun(title);
    const empty = simulate(SEED, []);
    const direction = initialDirectionForLevel(SEED, 1);

    // Assert
    expect(title.state).toBe('Title');
    expect(title.activeSlab).toBeNull();
    expect(title.tower).toHaveLength(1);
    expect(playing.state).toBe('Playing');
    expect(playing.activeSlab?.level).toBe(1);
    expect(direction).toBe(1);
    expect(empty).toEqual({
      seed: SEED,
      finalScore: 0,
      bestCombo: 0,
      deathStep: null,
      supportWidths: [300],
      supportCenters: [360],
      comboSequence: [],
      configVersion: CONFIG_VERSION,
    });
  });
});

describe('bounded cosmetic overhang pool', () => {
  it('enforces MAX_TRANSIENT_OBJECTS via FIFO eviction', () => {
    // Arrange
    const descriptors: CosmeticOverhang[] = [];
    for (let index = 0; index < 50; index += 1) {
      descriptors.push(makeOverhang(index));
    }

    // Act — incremental append never exceeds the cap
    let pool: readonly CosmeticOverhang[] = [];
    for (const descriptor of descriptors) {
      pool = appendCosmeticOverhangs(pool, [descriptor], DEFAULT_SIM_CONFIG);
      expect(pool.length).toBeLessThanOrEqual(MAX_TRANSIENT_OBJECTS);
    }

    // Assert — retained 32 are the newest (oldest 18 evicted)
    expect(pool).toHaveLength(MAX_TRANSIENT_OBJECTS);
    expect(pool[0]?.createdAtMs).toBeCloseTo(18 * SIM_TIMESTEP_MS, 6);
    expect(pool[pool.length - 1]?.createdAtMs).toBeCloseTo(49 * SIM_TIMESTEP_MS, 6);

    // Bulk append produces the same retained window
    const bulk = appendCosmeticOverhangs([], descriptors, DEFAULT_SIM_CONFIG);
    expect(bulk).toEqual(pool);

    // Appending below the cap keeps every descriptor
    const small = appendCosmeticOverhangs([], descriptors.slice(0, 10), DEFAULT_SIM_CONFIG);
    expect(small).toHaveLength(10);
  });

  it('emits left and right descriptors for a wider mover and none for Perfect', () => {
    // Arrange — wider mover over a narrower support
    const support: Slab = {
      id: 0,
      level: 0,
      centerX: 250,
      width: 100,
      height: 48,
      role: 'base',
      direction: 1,
      speed: 0,
      scored: false,
    };
    const widerMover: Slab = {
      id: 1,
      level: 1,
      centerX: 250,
      width: 180,
      height: 48,
      role: 'moving',
      direction: 1,
      speed: 0,
      scored: false,
    };
    const widerOverlap = computeOverlap(support, widerMover);

    // Act
    const widerDescriptors = createCosmeticOverhangs(
      widerMover,
      widerOverlap,
      'success',
      5,
      DEFAULT_SIM_CONFIG,
    );
    const perfectDescriptors = createCosmeticOverhangs(
      widerMover,
      widerOverlap,
      'perfect',
      5,
      DEFAULT_SIM_CONFIG,
    );

    // Assert — both sides emitted with exact sliced bounds
    expect(widerDescriptors).toHaveLength(2);
    expect(widerDescriptors[0]).toMatchObject({
      side: 'left',
      leftX: 160,
      rightX: 200,
      width: 40,
      level: 1,
    });
    expect(widerDescriptors[1]).toMatchObject({
      side: 'right',
      leftX: 300,
      rightX: 340,
      width: 40,
      level: 1,
    });
    expect(widerDescriptors[0]?.createdAtMs).toBeCloseTo(5 * SIM_TIMESTEP_MS, 6);
    expect(widerDescriptors[0]?.lifetimeMs).toBe(OVERHANG_LIFETIME_MS);
    expect(perfectDescriptors).toEqual([]);
  });

  it('emits a single side descriptor for a complete miss on either side', () => {
    // Arrange
    const support: Slab = {
      id: 0,
      level: 0,
      centerX: 360,
      width: 100,
      height: 48,
      role: 'base',
      direction: 1,
      speed: 0,
      scored: false,
    };
    const leftMover: Slab = {
      id: 1,
      level: 1,
      centerX: 120,
      width: 80,
      height: 48,
      role: 'moving',
      direction: 1,
      speed: 0,
      scored: false,
    };
    const rightMover: Slab = {
      id: 1,
      level: 1,
      centerX: 600,
      width: 80,
      height: 48,
      role: 'moving',
      direction: -1,
      speed: 0,
      scored: false,
    };

    // Act
    const leftDescriptors = createCosmeticOverhangs(
      leftMover,
      computeOverlap(support, leftMover),
      'miss',
      7,
      DEFAULT_SIM_CONFIG,
    );
    const rightDescriptors = createCosmeticOverhangs(
      rightMover,
      computeOverlap(support, rightMover),
      'miss',
      7,
      DEFAULT_SIM_CONFIG,
    );

    // Assert
    expect(leftDescriptors).toHaveLength(1);
    expect(leftDescriptors[0]).toMatchObject({
      side: 'left',
      leftX: 80,
      rightX: 160,
      width: 80,
      level: 1,
    });
    expect(rightDescriptors).toHaveLength(1);
    expect(rightDescriptors[0]).toMatchObject({
      side: 'right',
      leftX: 560,
      rightX: 640,
      width: 80,
      level: 1,
    });
  });

  it('expires descriptors at OVERHANG_LIFETIME_MS and rejects invalid steps', () => {
    // Arrange — descriptor created at step 10
    const pool = singleOverhangAt(10);
    expect(pool).toHaveLength(1);
    expect(pool[0]?.createdAtMs).toBeCloseTo(10 * SIM_TIMESTEP_MS, 6);

    // Act / Assert — retained at 53 elapsed steps, expired at 54
    expect(pruneExpiredOverhangs(pool, 63, DEFAULT_SIM_CONFIG)).toHaveLength(1);
    expect(pruneExpiredOverhangs(pool, 64, DEFAULT_SIM_CONFIG)).toHaveLength(0);

    // Invalid currentStep
    expect(() => pruneExpiredOverhangs(pool, -1, DEFAULT_SIM_CONFIG)).toThrow(InvalidConfigError);
    expect(() => pruneExpiredOverhangs(pool, Number.NaN, DEFAULT_SIM_CONFIG)).toThrow(
      InvalidNumericStateError,
    );

    // clearCosmeticOverhangs returns an empty pool
    expect(clearCosmeticOverhangs()).toEqual([]);
  });

  it('never lets cosmetic overhangs alter support widths or final score', () => {
    // Arrange
    const authoritative = simulate(SEED, CLEAN_MISS_STEPS, DEFAULT_SIM_CONFIG);

    // Act — track, cap, and prune overhangs alongside the same placements
    const tracked = runWithOverhangTracking(SEED, CLEAN_MISS_STEPS, DEFAULT_SIM_CONFIG);

    // Assert — authoritative observables are identical and the pool stays bounded
    expect(tracked.summary).toEqual(authoritative);
    expect(tracked.overhangs.length).toBeLessThanOrEqual(MAX_TRANSIENT_OBJECTS);
    expect(pruneExpiredOverhangs(tracked.overhangs, 1000, DEFAULT_SIM_CONFIG)).toEqual([]);
  });
});

/** Maximum number of fixed steps any bounded search helper may advance. */
const STEP_BUDGET = 2000;

/**
 * Structural contract of the persistence replay module under test.
 *
 * Declared locally so the Sprint 1 tests in this file keep loading while the
 * persistence module is still absent (TDD red phase): the module is resolved
 * through a non-literal specifier inside each new test instead of a static import.
 */
interface ReplayModule {
  serializeRun: (state: RunState, config?: SimConfig) => ReplayRecord;
  serializeReplayRecord: (record: ReplayRecord) => string;
  deserializeRun: (json: string, expectedConfigVersion?: string) => ReplayRecord | null;
  replay: (record: ReplayRecord, config?: SimConfig) => RunSummary;
  matchesReplayRecord: (record: ReplayRecord, summary: RunSummary) => boolean;
}

/**
 * Load the persistence replay module at test time.
 *
 * The import is dynamic (not a static top-level import) so the Sprint 1 tests in
 * this file keep loading while the persistence module is still absent.
 */
async function loadReplayModule(): Promise<ReplayModule> {
  // The `.js` extension satisfies NodeNext resolution; Vite maps it to the `.ts` source.
  const loaded: unknown = await import('../src/persistence/replay.js');
  return loaded as ReplayModule;
}

/** Return the top slab of a tower, failing loudly when the tower is empty. */
function topSlabOf(state: RunState): Slab {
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

/** Narrow a nullable deserialized record, failing loudly when it is null. */
function requireRecord<T>(record: T | null): T {
  if (record === null) {
    throw new Error('Expected a deserialized replay record');
  }
  return record;
}

/** Advance a run by at least one fixed step until the active slab satisfies the predicate. */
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
function isOrdinarySlice(state: RunState): boolean {
  const active = activeSlabOf(state);
  const support = topSlabOf(state);
  const offset = Math.abs(active.centerX - support.centerX);
  const overlap = computeOverlap(support, active);
  const maxOffset = active.level === 1 ? 40 : 12;
  return (
    offset > PERFECT_TOLERANCE_PX &&
    offset <= maxOffset &&
    overlap.overlapWidth > 0 &&
    overlap.overhangWidth > 0
  );
}

/** Predicate for a Perfect placement: overlapping and within the inclusive tolerance. */
function isPerfectAlignment(state: RunState): boolean {
  const active = activeSlabOf(state);
  const support = topSlabOf(state);
  const offset = Math.abs(active.centerX - support.centerX);
  return offset <= PERFECT_TOLERANCE_PX && computeOverlap(support, active).overlapWidth > 0;
}

/** Drive a clean run through a placement schedule, returning the final state. */
function driveRun(seed: number, placementSteps: readonly number[], config: SimConfig): RunState {
  let current: RunState = startRun(createRun(seed, config), config);
  for (const targetStep of placementSteps) {
    if (current.state === 'GameOver') {
      break;
    }
    while (current.step < targetStep) {
      current = step(current, config);
    }
    const outcome = place(current, config, { expectedStep: targetStep });
    current = outcome.state;
  }
  return current;
}

describe('replay record serialization and public-API replay', () => {
  it('serializeRun, deserializeRun, and replay reproduce every observable for a GameOver run', async () => {
    // Arrange
    const { serializeRun, serializeReplayRecord, deserializeRun, replay, matchesReplayRecord } =
      await loadReplayModule();
    const state = driveRun(SEED, CLEAN_MISS_STEPS, DEFAULT_SIM_CONFIG);

    // Act
    const record = serializeRun(state, DEFAULT_SIM_CONFIG);
    const json = serializeReplayRecord(record);
    const restored = requireRecord(deserializeRun(json));
    const summary = replay(restored, DEFAULT_SIM_CONFIG);

    // Assert
    expect(restored).toEqual(record);
    expect(record.deathStep).toBe(248);
    expect(matchesReplayRecord(record, summary)).toBe(true);
    expect(summary).toEqual(simulate(SEED, CLEAN_MISS_STEPS, DEFAULT_SIM_CONFIG));
  });

  it('serializeRun handles a non-miss in-progress run and a GameOver state with empty placementSteps', async () => {
    // Arrange
    const { serializeRun, deserializeRun, replay, matchesReplayRecord } = await loadReplayModule();
    const inProgress = driveRun(SEED, CLEAN_NON_MISS_STEPS, DEFAULT_SIM_CONFIG);
    const emptyGameOver: RunState = {
      ...createRun(SEED, DEFAULT_SIM_CONFIG),
      state: 'GameOver',
      step: 15,
      placementSteps: [],
    };

    // Act
    const inProgressRecord = serializeRun(inProgress, DEFAULT_SIM_CONFIG);
    const emptyRecord = serializeRun(emptyGameOver, DEFAULT_SIM_CONFIG);
    const restored = requireRecord(deserializeRun(JSON.stringify(inProgressRecord)));
    const summary = replay(restored, DEFAULT_SIM_CONFIG);
    const mismatched = matchesReplayRecord(
      { ...inProgressRecord, finalScore: inProgressRecord.finalScore + 1 },
      summary,
    );

    // Assert
    expect(inProgressRecord.deathStep).toBeNull();
    expect(emptyRecord.deathStep).toBe(15);
    expect(mismatched).toBe(false);
  });

  it('reproduces the Appendix B worked determinism example shape', async () => {
    // Arrange
    const { serializeRun, serializeReplayRecord, deserializeRun, replay } =
      await loadReplayModule();
    const state = driveRun(SEED, CLEAN_MISS_STEPS, DEFAULT_SIM_CONFIG);
    const json = serializeReplayRecord(serializeRun(state, DEFAULT_SIM_CONFIG));

    // Act
    const first = replay(requireRecord(deserializeRun(json)), DEFAULT_SIM_CONFIG);
    const second = replay(requireRecord(deserializeRun(json)), DEFAULT_SIM_CONFIG);

    // Assert
    expect(first).toEqual(second);
    expect(first.seed).toBe(SEED);
    expect(first.finalScore).toBe(6);
    expect(first.bestCombo).toBe(3);
    expect(first.deathStep).toBe(248);
    expect(first.supportWidths).toHaveLength(7);
    expect(first.supportCenters).toHaveLength(7);
    expect(first.comboSequence).toEqual([0, 0, 1, 2, 3, 0, 0]);
    expect(first.configVersion).toBe(CONFIG_VERSION);
  });

  it('seed parity changes spawn direction without changing fundamental overlap geometry', () => {
    // Arrange
    const support: Slab = {
      id: 0,
      level: 0,
      centerX: 360,
      width: 300,
      height: 48,
      role: 'base',
      direction: 1,
      speed: 0,
      scored: false,
    };
    const moving: Slab = {
      id: 1,
      level: 1,
      centerX: 320,
      width: 240,
      height: 48,
      role: 'moving',
      direction: 1,
      speed: 0,
      scored: false,
    };

    // Act
    const evenDirection = initialDirectionForLevel(424242, 1);
    const oddDirection = initialDirectionForLevel(424243, 1);
    const overlap = computeOverlap(support, moving);

    // Assert
    expect(evenDirection).toBe(1);
    expect(oddDirection).toBe(-1);
    expect(overlap.overlapWidth).toBeCloseTo(230, 6);
    expect(overlap.survivingCenterX).toBeCloseTo(325, 6);
    expect(overlap.leftOverhang).toBeCloseTo(10, 6);
    expect(overlap.rightOverhang).toBeCloseTo(0, 6);
  });

  it('long run maintains a single active slab, MAX_TRANSIENT_OBJECTS bound, and OVERHANG_LIFETIME_MS expiry', () => {
    // Arrange — deterministic config keeps Perfect alignment reachable at high levels
    const config: SimConfig = { ...DEFAULT_SIM_CONFIG, maxSlabSpeedPxPerStep: 4 };
    let state: RunState = startRun(createRun(SEED, config), config);
    let overhangs: readonly CosmeticOverhang[] = [];
    const placements = 40;

    // Act / Assert
    for (let index = 0; index < placements; index += 1) {
      for (let wait = 0; wait < 26; wait += 1) {
        state = step(state, config);
      }
      const wantOrdinary = index % 4 === 0;
      state = advanceUntil(state, config, wantOrdinary ? isOrdinarySlice : isPerfectAlignment);
      const outcome = place(state, config, { expectedStep: state.step });
      state = outcome.state;
      overhangs = appendCosmeticOverhangs(overhangs, outcome.overhangs, config);
      overhangs = pruneExpiredOverhangs(overhangs, state.step, config);

      expect(state.activeSlab).not.toBeNull();
      expect(state.tower).toHaveLength(index + 2);
      expect(overhangs.length).toBeLessThanOrEqual(MAX_TRANSIENT_OBJECTS);
    }

    // Assert — advanced past 1000 steps and the pool expires after OVERHANG_LIFETIME_MS
    expect(state.step).toBeGreaterThan(1000);
    expect(pruneExpiredOverhangs(overhangs, state.step + 60, config)).toEqual([]);
  });

  it('deserializeRun returns null for empty, malformed, invalid-field, and version-incompatible records', async () => {
    // Arrange
    const { deserializeRun } = await loadReplayModule();
    const invalidInputs: readonly string[] = [
      '',
      '{bad',
      'null',
      '[]',
      JSON.stringify({
        seed: 1.5,
        placementSteps: [],
        finalScore: 0,
        bestCombo: 0,
        deathStep: null,
        configVersion: CONFIG_VERSION,
      }),
      JSON.stringify({
        seed: 1,
        placementSteps: 'nope',
        finalScore: 0,
        bestCombo: 0,
        deathStep: null,
        configVersion: CONFIG_VERSION,
      }),
      JSON.stringify({
        seed: 1,
        placementSteps: [-1],
        finalScore: 0,
        bestCombo: 0,
        deathStep: null,
        configVersion: CONFIG_VERSION,
      }),
      JSON.stringify({
        seed: 1,
        placementSteps: [2.5],
        finalScore: 0,
        bestCombo: 0,
        deathStep: null,
        configVersion: CONFIG_VERSION,
      }),
      JSON.stringify({
        seed: 1,
        placementSteps: [],
        finalScore: -1,
        bestCombo: 0,
        deathStep: null,
        configVersion: CONFIG_VERSION,
      }),
      JSON.stringify({
        seed: 1,
        placementSteps: [],
        finalScore: 0,
        bestCombo: 1.5,
        deathStep: null,
        configVersion: CONFIG_VERSION,
      }),
      JSON.stringify({
        seed: 1,
        placementSteps: [],
        finalScore: 0,
        bestCombo: 0,
        deathStep: -1,
        configVersion: CONFIG_VERSION,
      }),
      JSON.stringify({
        seed: 1,
        placementSteps: [],
        finalScore: 0,
        bestCombo: 0,
        deathStep: null,
        configVersion: '',
      }),
      JSON.stringify({
        seed: 1,
        placementSteps: [],
        finalScore: 0,
        bestCombo: 0,
        deathStep: null,
        configVersion: '9.9.9',
      }),
    ];

    // Act / Assert
    for (const input of invalidInputs) {
      expect(deserializeRun(input)).toBeNull();
    }
  });

  it('replay throws InvalidConfigError for an incompatible or invalid ReplayRecord', async () => {
    // Arrange
    const { replay } = await loadReplayModule();
    const badRecord = {
      seed: SEED,
      placementSteps: CLEAN_MISS_STEPS,
      finalScore: 6,
      bestCombo: 3,
      deathStep: 248,
      configVersion: '9.9.9',
    };

    // Act / Assert
    expect(() => replay(badRecord, DEFAULT_SIM_CONFIG)).toThrow(InvalidConfigError);
  });

  it('serializeRun and replay default to DEFAULT_SIM_CONFIG when no config is supplied', async () => {
    // Arrange
    const { serializeRun, replay } = await loadReplayModule();
    const state = driveRun(SEED, CLEAN_MISS_STEPS, DEFAULT_SIM_CONFIG);

    // Act
    const defaultRecord = serializeRun(state);
    const explicitRecord = serializeRun(state, DEFAULT_SIM_CONFIG);
    const defaultSummary = replay(defaultRecord);
    const explicitSummary = replay(explicitRecord, DEFAULT_SIM_CONFIG);

    // Assert
    expect(defaultRecord).toEqual(explicitRecord);
    expect(defaultSummary).toEqual(explicitSummary);
  });
});
