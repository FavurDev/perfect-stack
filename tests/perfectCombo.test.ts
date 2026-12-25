/**
 * Behavioral suite for inclusive Perfect classification and combo rules (Sprint 1 Task 3).
 *
 * Covers the inclusive PERFECT_TOLERANCE_PX boundaries (just inside, exactly on,
 * just outside), no miss rescue under a large tolerance, Perfect width preservation
 * with combo increment, ordinary true-overlap placement without hidden snapping,
 * run-best combo tracking, ordinary reset, one-shot milestones, and invalid inputs.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIM_CONFIG,
  InvalidConfigError,
  InvalidNumericStateError,
  PERFECT_TOLERANCE_PX,
} from '../src/simulation/constants';
import { computeOverlap } from '../src/simulation/geometry';
import { applyCombo, isPerfect, resolvePerfect } from '../src/simulation/perfect';
import type { ComboUpdateResult, SimConfig, Slab } from '../src/simulation/types';

/** Build a slab with explicit overrides for focused Perfect/combo cases. */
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
    scored: false,
    ...overrides,
  };
}

describe('isPerfect inclusive tolerance boundaries', () => {
  const offsets: readonly { readonly offset: number; readonly expected: boolean }[] = [
    { offset: 0, expected: true },
    { offset: 3.9999, expected: true },
    { offset: -3.9999, expected: true },
    { offset: 4, expected: true },
    { offset: -4, expected: true },
    { offset: 4.0001, expected: false },
    { offset: -4.0001, expected: false },
  ];

  it.each(offsets)(
    'classifies center offset $offset as Perfect=$expected',
    ({ offset, expected }) => {
      // Arrange
      const support = makeSlab({ centerX: 360, width: 240 });
      const moving = makeSlab({ centerX: 360 + offset, width: 240 });

      // Act
      const perfect = isPerfect(support, moving, DEFAULT_SIM_CONFIG);

      // Assert
      expect(perfect).toBe(expected);
      expect(PERFECT_TOLERANCE_PX).toBe(4);
    },
  );
});

describe('Perfect cannot rescue a miss', () => {
  it('returns false and resolves as a miss even with a large tolerance', () => {
    // Arrange — tolerance far exceeds the center distance, but overlap is zero
    const config: SimConfig = { ...DEFAULT_SIM_CONFIG, perfectTolerancePx: 500 };
    const support = makeSlab({ centerX: 150, width: 100 });
    const tangent = makeSlab({ centerX: 250, width: 100 });
    const completeMiss = makeSlab({ centerX: 300, width: 100 });

    // Act
    const tangentPerfect = isPerfect(support, tangent, config);
    const missPerfect = isPerfect(support, completeMiss, config);
    const tangentOverlap = computeOverlap(support, tangent);
    const missOverlap = computeOverlap(support, completeMiss);
    const tangentResult = resolvePerfect(support, tangent, tangentOverlap, config, 5, 7, 5);
    const missResult = resolvePerfect(support, completeMiss, missOverlap, config, 5, 7, 5);

    // Assert
    expect(tangentPerfect).toBe(false);
    expect(missPerfect).toBe(false);
    expect(tangentResult.kind).toBe('miss');
    expect(tangentResult.survivingWidth).toBe(0);
    expect(tangentResult.comboAfter).toBe(0);
    expect(tangentResult.scoreAfter).toBe(7);
    expect(tangentResult.milestoneFired).toBe(false);
    expect(missResult.kind).toBe('miss');
    expect(missResult.survivingWidth).toBe(0);
    expect(missResult.comboAfter).toBe(0);
    expect(missResult.scoreAfter).toBe(7);
    expect(missResult.milestoneFired).toBe(false);
  });
});

describe('resolvePerfect on a non-miss Perfect placement', () => {
  it('preserves support width, emits zero overhang, and increments combo', () => {
    // Arrange — offset 3 <= 4, so the placement is Perfect
    const support = makeSlab({ centerX: 360, width: 200 });
    const moving = makeSlab({ centerX: 363, width: 200 });
    const overlap = computeOverlap(support, moving);

    // Act
    const result = resolvePerfect(support, moving, overlap, DEFAULT_SIM_CONFIG, 2, 10, 2);

    // Assert — support width is preserved (200, not the 197 raw overlap)
    expect(result.kind).toBe('perfect');
    expect(result.survivingWidth).toBe(200);
    expect(result.survivingCenterX).toBe(360);
    expect(result.leftOverhang).toBe(0);
    expect(result.rightOverhang).toBe(0);
    expect(result.overhangWidth).toBe(0);
    expect(result.comboAfter).toBe(3);
    expect(result.scoreAfter).toBe(11);
    expect(result.milestoneFired).toBe(true);
  });
});

describe('resolvePerfect on an ordinary non-Perfect placement', () => {
  it('uses true overlap with zero hidden snapping and resets combo', () => {
    // Arrange — offset 4.5 > 4, so the placement is an ordinary success
    const support = makeSlab({ centerX: 360, width: 200 });
    const moving = makeSlab({ centerX: 364.5, width: 200 });
    const overlap = computeOverlap(support, moving);

    // Act
    const result = resolvePerfect(support, moving, overlap, DEFAULT_SIM_CONFIG, 4, 10, 4);

    // Assert — surviving width is the exact overlap (195.5), not a snapped 200
    expect(result.kind).toBe('success');
    expect(result.survivingWidth).toBeCloseTo(195.5, 10);
    expect(result.survivingCenterX).toBeCloseTo(362.25, 10);
    expect(result.leftOverhang).toBe(0);
    expect(result.rightOverhang).toBeCloseTo(4.5, 10);
    expect(result.overhangWidth).toBeCloseTo(4.5, 10);
    expect(result.comboAfter).toBe(0);
    expect(result.scoreAfter).toBe(11);
    expect(result.milestoneFired).toBe(false);
  });
});

describe('applyCombo run-best tracking, reset, and one-shot milestones', () => {
  it('fires milestones only at 3, 5, and 10 and preserves run-best across resets', () => {
    // Arrange
    const milestones = new Set<number>([3, 5, 10]);
    let combo = 0;
    let bestCombo = 0;
    const firedAt: number[] = [];

    // Act — 11 consecutive Perfect placements
    for (let i = 0; i < 11; i += 1) {
      const update: ComboUpdateResult = applyCombo(combo, bestCombo, 'perfect', DEFAULT_SIM_CONFIG);
      combo = update.combo;
      bestCombo = update.bestCombo;
      expect(update.milestoneFired).toBe(milestones.has(combo));
      expect(update.milestoneValue).toBe(milestones.has(combo) ? combo : null);
      if (update.milestoneFired) {
        firedAt.push(combo);
      }
    }

    // Assert — milestones fired exactly at 3, 5, and 10
    expect(firedAt).toEqual([3, 5, 10]);
    expect(combo).toBe(11);
    expect(bestCombo).toBe(11);

    // Act — one ordinary success resets combo but keeps run-best
    const afterSuccess = applyCombo(combo, bestCombo, 'success', DEFAULT_SIM_CONFIG);

    // Assert
    expect(afterSuccess.combo).toBe(0);
    expect(afterSuccess.bestCombo).toBe(11);
    expect(afterSuccess.milestoneFired).toBe(false);
    expect(afterSuccess.milestoneValue).toBeNull();

    // Act — a new streak reaching 3 fires the milestone again while best stays 11
    combo = afterSuccess.combo;
    bestCombo = afterSuccess.bestCombo;
    const streak: ComboUpdateResult[] = [];
    for (let i = 0; i < 3; i += 1) {
      const update = applyCombo(combo, bestCombo, 'perfect', DEFAULT_SIM_CONFIG);
      combo = update.combo;
      bestCombo = update.bestCombo;
      streak.push(update);
    }

    // Assert
    expect(streak.map((entry) => entry.combo)).toEqual([1, 2, 3]);
    expect(streak.map((entry) => entry.milestoneFired)).toEqual([false, false, true]);
    expect(streak.map((entry) => entry.milestoneValue)).toEqual([null, null, 3]);
    expect(bestCombo).toBe(11);
  });
});

describe('applyCombo invalid input rejections', () => {
  it('rejects negative, non-integer, and non-finite combo state', () => {
    // Arrange
    const config = DEFAULT_SIM_CONFIG;

    // Act / Assert
    expect(() => applyCombo(-1, 0, 'perfect', config)).toThrow(InvalidConfigError);
    expect(() => applyCombo(1.5, 0, 'perfect', config)).toThrow(InvalidConfigError);
    expect(() => applyCombo(0, -1, 'perfect', config)).toThrow(InvalidConfigError);
    expect(() => applyCombo(0, 1.5, 'perfect', config)).toThrow(InvalidConfigError);
    expect(() => applyCombo(Number.NaN, 0, 'perfect', config)).toThrow(InvalidNumericStateError);
    expect(() => applyCombo(0, Number.NaN, 'perfect', config)).toThrow(InvalidNumericStateError);
  });
});
