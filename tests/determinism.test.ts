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
  place,
  pruneExpiredOverhangs,
  SIM_TIMESTEP_MS,
  simulate,
  startRun,
  step,
} from '../src/simulation';
import type { CosmeticOverhang, RunState, RunSummary, SimConfig, Slab } from '../src/simulation';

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
