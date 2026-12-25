/**
 * Behavioral suite for canonical scoring, the score invariant, and deterministic
 * two-dimension difficulty progression (Sprint 1 Task 3).
 *
 * Covers +1/+0 scoring, the successful-placement-count invariant, deterministic
 * speed/parallax/material-tier progression with the named speed clamp, FPS
 * independence, and InvalidConfigError parameter naming for invalid configuration.
 */
import { describe, expect, it } from 'vitest';
import {
  assertValidConfig,
  DEFAULT_SIM_CONFIG,
  GeometryInvariantError,
  InvalidConfigError,
  InvalidNumericStateError,
  MAX_SLAB_SPEED_PX_PER_STEP,
} from '../src/simulation/constants';
import { assertSaneDifficulty, difficultyFor, speedForLevel } from '../src/simulation/difficulty';
import { assertScoreInvariant, scorePlacement } from '../src/simulation/score';
import type { DifficultyState, RunState, SimConfig, Slab } from '../src/simulation/types';

/** Build a slab with explicit overrides for focused score/difficulty cases. */
function makeSlab(overrides: Partial<Slab>): Slab {
  return {
    id: 1,
    level: 1,
    centerX: 360,
    width: 240,
    height: 48,
    role: 'placed',
    direction: 1,
    speed: 0,
    scored: true,
    ...overrides,
  };
}

/** Build a RunState with explicit overrides for focused invariant cases. */
function makeRunState(overrides: Partial<RunState>): RunState {
  return {
    seed: 424242,
    step: 0,
    score: 0,
    combo: 0,
    bestCombo: 0,
    level: 0,
    tower: [],
    activeSlab: null,
    state: 'Playing',
    placementSteps: [],
    ...overrides,
  };
}

describe('scorePlacement', () => {
  it('applies +1 on success/perfect and +0 on miss', () => {
    // Arrange
    const start = 7;

    // Act
    const success = scorePlacement(start, 'success');
    const perfect = scorePlacement(start, 'perfect');
    const miss = scorePlacement(start, 'miss');

    // Assert
    expect(success).toBe(8);
    expect(perfect).toBe(8);
    expect(miss).toBe(7);
  });

  it('rejects negative, non-integer, and non-finite scores', () => {
    // Act / Assert
    expect(() => scorePlacement(-1, 'success')).toThrow(InvalidConfigError);
    expect(() => scorePlacement(1.5, 'success')).toThrow(InvalidConfigError);
    expect(() => scorePlacement(Number.NaN, 'success')).toThrow(InvalidNumericStateError);
    expect(() => scorePlacement(Number.POSITIVE_INFINITY, 'miss')).toThrow(
      InvalidNumericStateError,
    );
  });
});

describe('assertScoreInvariant', () => {
  it('accepts a valid state where score equals the scored placed slab count', () => {
    // Arrange
    const valid = makeRunState({
      score: 3,
      tower: [
        makeSlab({ id: 0, level: 0, role: 'base', scored: false }),
        makeSlab({ id: 1, level: 1, scored: true }),
        makeSlab({ id: 2, level: 2, scored: true }),
        makeSlab({ id: 3, level: 3, scored: true }),
      ],
      activeSlab: makeSlab({ id: 4, level: 4, role: 'moving', scored: false }),
    });

    // Act / Assert
    expect(() => {
      assertScoreInvariant(valid);
    }).not.toThrow();
  });

  it('rejects negative and non-integer state.score', () => {
    // Arrange
    const negative = makeRunState({ score: -1 });
    const fractional = makeRunState({ score: 1.5 });

    // Act / Assert
    expect(() => {
      assertScoreInvariant(negative);
    }).toThrow(InvalidConfigError);
    expect(() => {
      assertScoreInvariant(fractional);
    }).toThrow(InvalidConfigError);
  });

  it('rejects base-scored, unscored-placed, score-mismatch, and pre-scored-active states', () => {
    // Arrange
    const baseScored = makeRunState({
      score: 3,
      tower: [
        makeSlab({ id: 0, level: 0, role: 'base', scored: true }),
        makeSlab({ id: 1, level: 1, scored: true }),
        makeSlab({ id: 2, level: 2, scored: true }),
        makeSlab({ id: 3, level: 3, scored: true }),
      ],
    });
    const unscoredPlaced = makeRunState({
      score: 3,
      tower: [
        makeSlab({ id: 0, level: 0, role: 'base', scored: false }),
        makeSlab({ id: 1, level: 1, scored: true }),
        makeSlab({ id: 2, level: 2, scored: false }),
        makeSlab({ id: 3, level: 3, scored: true }),
      ],
    });
    const scoreMismatch = makeRunState({
      score: 4,
      tower: [
        makeSlab({ id: 0, level: 0, role: 'base', scored: false }),
        makeSlab({ id: 1, level: 1, scored: true }),
        makeSlab({ id: 2, level: 2, scored: true }),
        makeSlab({ id: 3, level: 3, scored: true }),
      ],
    });
    const preScoredActive = makeRunState({
      score: 3,
      tower: [
        makeSlab({ id: 0, level: 0, role: 'base', scored: false }),
        makeSlab({ id: 1, level: 1, scored: true }),
        makeSlab({ id: 2, level: 2, scored: true }),
        makeSlab({ id: 3, level: 3, scored: true }),
      ],
      activeSlab: makeSlab({ id: 4, level: 4, role: 'moving', scored: true }),
    });

    // Act / Assert
    expect(() => {
      assertScoreInvariant(baseScored);
    }).toThrow(GeometryInvariantError);
    expect(() => {
      assertScoreInvariant(unscoredPlaced);
    }).toThrow(GeometryInvariantError);
    expect(() => {
      assertScoreInvariant(scoreMismatch);
    }).toThrow(GeometryInvariantError);
    expect(() => {
      assertScoreInvariant(preScoredActive);
    }).toThrow(GeometryInvariantError);
  });
});

describe('difficulty progression', () => {
  const cases: readonly {
    readonly level: number;
    readonly speed: number;
    readonly parallax: number;
    readonly tier: number;
  }[] = [
    { level: 0, speed: 4, parallax: 0, tier: 0 },
    { level: 4, speed: 5.4, parallax: 0.2, tier: 0 },
    { level: 5, speed: 5.75, parallax: 0.25, tier: 1 },
    { level: 10, speed: 7.5, parallax: 0.5, tier: 2 },
    { level: 20, speed: 11, parallax: 1, tier: 3 },
    { level: 23, speed: 12, parallax: 1, tier: 3 },
    { level: 100, speed: 12, parallax: 1, tier: 3 },
  ];

  it.each(cases)(
    'derives deterministic speed, parallax, and material tier at level $level',
    ({ level, speed, parallax, tier }) => {
      // Arrange
      const config = DEFAULT_SIM_CONFIG;

      // Act — call twice to prove determinism and FPS independence
      const first = difficultyFor(level, config);
      const second = difficultyFor(level, config);
      const speedValue = speedForLevel(level, config);

      // Assert
      expect(first).toEqual(second);
      expect(first.level).toBe(level);
      expect(first.speedPxPerStep).toBeCloseTo(speed, 10);
      expect(speedValue).toBeCloseTo(speed, 10);
      expect(first.parallaxIntensity).toBeCloseTo(parallax, 10);
      expect(first.materialTier).toBe(tier);
      expect(first.speedPxPerStep).toBeLessThanOrEqual(MAX_SLAB_SPEED_PX_PER_STEP);
    },
  );

  it('rejects negative and non-integer levels', () => {
    // Arrange
    const config = DEFAULT_SIM_CONFIG;

    // Act / Assert
    expect(() => speedForLevel(-1, config)).toThrow(InvalidConfigError);
    expect(() => speedForLevel(1.5, config)).toThrow(InvalidConfigError);
  });

  it('clamps speed at the named maximum for very high levels', () => {
    // Arrange
    const config = DEFAULT_SIM_CONFIG;

    // Act
    const level23 = speedForLevel(23, config);
    const level100 = speedForLevel(100, config);

    // Assert
    expect(level23).toBe(MAX_SLAB_SPEED_PX_PER_STEP);
    expect(level100).toBe(MAX_SLAB_SPEED_PX_PER_STEP);
    expect(level100).toBe(12);
  });
});

describe('assertSaneDifficulty', () => {
  it('rejects out-of-range speed, parallax, level, and material tier', () => {
    // Arrange
    const config = DEFAULT_SIM_CONFIG;
    const tooFast: DifficultyState = {
      level: 10,
      speedPxPerStep: 12.1,
      parallaxIntensity: 0.5,
      materialTier: 2,
    };
    const zeroSpeed: DifficultyState = {
      level: 10,
      speedPxPerStep: 0,
      parallaxIntensity: 0.5,
      materialTier: 2,
    };
    const parallaxHigh: DifficultyState = {
      level: 10,
      speedPxPerStep: 7.5,
      parallaxIntensity: 1.1,
      materialTier: 2,
    };
    const parallaxLow: DifficultyState = {
      level: 10,
      speedPxPerStep: 7.5,
      parallaxIntensity: -0.1,
      materialTier: 2,
    };
    const negativeTier: DifficultyState = {
      level: 10,
      speedPxPerStep: 7.5,
      parallaxIntensity: 0.5,
      materialTier: -1,
    };
    const negativeLevel: DifficultyState = {
      level: -1,
      speedPxPerStep: 7.5,
      parallaxIntensity: 0.5,
      materialTier: 2,
    };
    const nanSpeed: DifficultyState = {
      level: 10,
      speedPxPerStep: Number.NaN,
      parallaxIntensity: 0.5,
      materialTier: 2,
    };

    // Act / Assert
    expect(() => {
      assertSaneDifficulty(tooFast, config);
    }).toThrow(InvalidConfigError);
    expect(() => {
      assertSaneDifficulty(zeroSpeed, config);
    }).toThrow(InvalidConfigError);
    expect(() => {
      assertSaneDifficulty(parallaxHigh, config);
    }).toThrow(InvalidConfigError);
    expect(() => {
      assertSaneDifficulty(parallaxLow, config);
    }).toThrow(InvalidConfigError);
    expect(() => {
      assertSaneDifficulty(negativeTier, config);
    }).toThrow(InvalidConfigError);
    expect(() => {
      assertSaneDifficulty(negativeLevel, config);
    }).toThrow(InvalidConfigError);
    expect(() => {
      assertSaneDifficulty(nanSpeed, config);
    }).toThrow(InvalidNumericStateError);
  });
});

describe('assertValidConfig', () => {
  it('accepts the default configuration', () => {
    // Act / Assert
    expect(() => {
      assertValidConfig(DEFAULT_SIM_CONFIG);
    }).not.toThrow();
  });

  const invalidRows: readonly {
    readonly name: string;
    readonly parameter: string;
    readonly overrides: Partial<SimConfig>;
  }[] = [
    { name: 'empty configVersion', parameter: 'configVersion', overrides: { configVersion: '' } },
    {
      name: 'whitespace configVersion',
      parameter: 'configVersion',
      overrides: { configVersion: '   ' },
    },
    { name: 'zero simTimestepMs', parameter: 'simTimestepMs', overrides: { simTimestepMs: 0 } },
    {
      name: 'negative simTimestepMs',
      parameter: 'simTimestepMs',
      overrides: { simTimestepMs: -1 },
    },
    {
      name: 'maxFrameDeltaMs below simTimestepMs',
      parameter: 'maxFrameDeltaMs',
      overrides: { maxFrameDeltaMs: 10 },
    },
    {
      name: 'zero maxCatchupSteps',
      parameter: 'maxCatchupSteps',
      overrides: { maxCatchupSteps: 0 },
    },
    {
      name: 'fractional maxCatchupSteps',
      parameter: 'maxCatchupSteps',
      overrides: { maxCatchupSteps: 1.5 },
    },
    {
      name: 'zero initialSlabSpeedPxPerStep',
      parameter: 'initialSlabSpeedPxPerStep',
      overrides: { initialSlabSpeedPxPerStep: 0 },
    },
    {
      name: 'initialSlabSpeedPxPerStep above max',
      parameter: 'initialSlabSpeedPxPerStep',
      overrides: { initialSlabSpeedPxPerStep: 15 },
    },
    {
      name: 'negative speedIncrementPerLevel',
      parameter: 'speedIncrementPerLevel',
      overrides: { speedIncrementPerLevel: -0.1 },
    },
    {
      name: 'zero maxSlabSpeedPxPerStep',
      parameter: 'maxSlabSpeedPxPerStep',
      overrides: { maxSlabSpeedPxPerStep: 0 },
    },
    {
      name: 'negative perfectTolerancePx',
      parameter: 'perfectTolerancePx',
      overrides: { perfectTolerancePx: -1 },
    },
    {
      name: 'empty comboMilestones',
      parameter: 'comboMilestones',
      overrides: { comboMilestones: [] },
    },
    {
      name: 'non-ascending comboMilestones',
      parameter: 'comboMilestones',
      overrides: { comboMilestones: [5, 3] },
    },
    {
      name: 'duplicate comboMilestones',
      parameter: 'comboMilestones',
      overrides: { comboMilestones: [3, 3] },
    },
    {
      name: 'non-positive comboMilestones',
      parameter: 'comboMilestones',
      overrides: { comboMilestones: [0] },
    },
    {
      name: 'fractional comboMilestones',
      parameter: 'comboMilestones',
      overrides: { comboMilestones: [3, 2.5] },
    },
    { name: 'zero slabWidthPx', parameter: 'slabWidthPx', overrides: { slabWidthPx: 0 } },
    {
      name: 'slabWidthPx above baseWidthPx',
      parameter: 'slabWidthPx',
      overrides: { slabWidthPx: 350 },
    },
    { name: 'zero slabHeightPx', parameter: 'slabHeightPx', overrides: { slabHeightPx: 0 } },
    { name: 'zero baseWidthPx', parameter: 'baseWidthPx', overrides: { baseWidthPx: 0 } },
    {
      name: 'travelMinX equal to travelMaxX',
      parameter: 'travelMinX',
      overrides: { travelMinX: 600 },
    },
    {
      name: 'baseCenterXPx outside travel range',
      parameter: 'baseCenterXPx',
      overrides: { baseCenterXPx: 50 },
    },
    {
      name: 'negative cameraTrackThresholdLevel',
      parameter: 'cameraTrackThresholdLevel',
      overrides: { cameraTrackThresholdLevel: -1 },
    },
    {
      name: 'fractional cameraTrackThresholdLevel',
      parameter: 'cameraTrackThresholdLevel',
      overrides: { cameraTrackThresholdLevel: 1.5 },
    },
    { name: 'zero baseTopYPx', parameter: 'baseTopYPx', overrides: { baseTopYPx: 0 } },
    {
      name: 'playfieldBandTopPx at or above bottom',
      parameter: 'playfieldBandTopPx',
      overrides: { playfieldBandTopPx: 800 },
    },
    {
      name: 'zero playfieldBandBottomPx',
      parameter: 'playfieldBandBottomPx',
      overrides: { playfieldBandBottomPx: 0 },
    },
    {
      name: 'trackedSupportTopYPx outside playfield band',
      parameter: 'trackedSupportTopYPx',
      overrides: { trackedSupportTopYPx: 100 },
    },
    {
      name: 'zero maxTransientObjects',
      parameter: 'maxTransientObjects',
      overrides: { maxTransientObjects: 0 },
    },
    {
      name: 'zero overhangLifetimeMs',
      parameter: 'overhangLifetimeMs',
      overrides: { overhangLifetimeMs: 0 },
    },
    { name: 'zero numericEpsilon', parameter: 'numericEpsilon', overrides: { numericEpsilon: 0 } },
    {
      name: 'numericEpsilon of one',
      parameter: 'numericEpsilon',
      overrides: { numericEpsilon: 1 },
    },
    {
      name: 'negative numericEpsilon',
      parameter: 'numericEpsilon',
      overrides: { numericEpsilon: -0.5 },
    },
    {
      name: 'NaN simTimestepMs',
      parameter: 'simTimestepMs',
      overrides: { simTimestepMs: Number.NaN },
    },
    {
      name: 'NaN maxFrameDeltaMs',
      parameter: 'maxFrameDeltaMs',
      overrides: { maxFrameDeltaMs: Number.NaN },
    },
    {
      name: 'NaN maxCatchupSteps',
      parameter: 'maxCatchupSteps',
      overrides: { maxCatchupSteps: Number.NaN },
    },
    {
      name: 'NaN initialSlabSpeedPxPerStep',
      parameter: 'initialSlabSpeedPxPerStep',
      overrides: { initialSlabSpeedPxPerStep: Number.NaN },
    },
    {
      name: 'NaN speedIncrementPerLevel',
      parameter: 'speedIncrementPerLevel',
      overrides: { speedIncrementPerLevel: Number.NaN },
    },
    {
      name: 'NaN maxSlabSpeedPxPerStep',
      parameter: 'maxSlabSpeedPxPerStep',
      overrides: { maxSlabSpeedPxPerStep: Number.NaN },
    },
    {
      name: 'NaN perfectTolerancePx',
      parameter: 'perfectTolerancePx',
      overrides: { perfectTolerancePx: Number.NaN },
    },
    {
      name: 'NaN comboMilestones entry',
      parameter: 'comboMilestones',
      overrides: { comboMilestones: [3, Number.NaN] },
    },
    {
      name: 'NaN slabWidthPx',
      parameter: 'slabWidthPx',
      overrides: { slabWidthPx: Number.NaN },
    },
    {
      name: 'negative slabHeightPx',
      parameter: 'slabHeightPx',
      overrides: { slabHeightPx: -1 },
    },
    {
      name: 'NaN baseWidthPx',
      parameter: 'baseWidthPx',
      overrides: { baseWidthPx: Number.NaN },
    },
    {
      name: 'NaN baseCenterXPx',
      parameter: 'baseCenterXPx',
      overrides: { baseCenterXPx: Number.NaN },
    },
    {
      name: 'NaN travelMinX',
      parameter: 'travelMinX',
      overrides: { travelMinX: Number.NaN },
    },
    {
      name: 'NaN travelMaxX',
      parameter: 'travelMaxX',
      overrides: { travelMaxX: Number.NaN },
    },
    {
      name: 'NaN trackedSupportTopYPx',
      parameter: 'trackedSupportTopYPx',
      overrides: { trackedSupportTopYPx: Number.NaN },
    },
    {
      name: 'NaN cameraTrackThresholdLevel',
      parameter: 'cameraTrackThresholdLevel',
      overrides: { cameraTrackThresholdLevel: Number.NaN },
    },
    {
      name: 'NaN maxTransientObjects',
      parameter: 'maxTransientObjects',
      overrides: { maxTransientObjects: Number.NaN },
    },
    {
      name: 'Infinite overhangLifetimeMs',
      parameter: 'overhangLifetimeMs',
      overrides: { overhangLifetimeMs: Number.POSITIVE_INFINITY },
    },
    {
      name: 'NaN numericEpsilon',
      parameter: 'numericEpsilon',
      overrides: { numericEpsilon: Number.NaN },
    },
  ];

  it.each(invalidRows)(
    'throws InvalidConfigError naming $parameter for $name',
    ({ parameter, overrides }) => {
      // Arrange
      const badConfig: SimConfig = { ...DEFAULT_SIM_CONFIG, ...overrides };

      // Act
      let caught: unknown;
      try {
        assertValidConfig(badConfig);
      } catch (error) {
        caught = error;
      }

      // Assert — the error is an InvalidConfigError naming the offending parameter
      expect(caught).toBeInstanceOf(InvalidConfigError);
      const named = caught as { readonly parameter?: unknown; readonly message?: unknown };
      expect(named.parameter).toBe(parameter);
      expect(String(named.message)).toContain(parameter);
    },
  );
});
