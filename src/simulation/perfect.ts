/**
 * Inclusive Perfect classification, placement resolution, and combo/best/milestone
 * progression.
 *
 * Perfect is evaluated only after a non-miss is established, so a large tolerance
 * can never rescue a tangent or complete miss. Ordinary successes use true overlap
 * with no hidden snapping.
 */
import { assertFiniteNumber, assertValidConfig, InvalidConfigError } from './constants';
import { assertConservation, computeOverlap, isMiss } from './geometry';
import { scorePlacement } from './score';
import { intervalOf } from './slab';
import type {
  ComboUpdateResult,
  OverlapResult,
  PlacementKind,
  PlacementResult,
  SimConfig,
  Slab,
} from './types';

/**
 * Determine whether a placement is Perfect: a non-miss whose center offset is
 * within the inclusive `perfectTolerancePx` threshold.
 *
 * @param support Stationary support slab.
 * @param moving Moving slab being placed.
 * @param config Validated simulation configuration.
 * @returns `true` only when the placement is not a miss and the center offset is within tolerance.
 */
export function isPerfect(support: Slab, moving: Slab, config: SimConfig): boolean {
  assertValidConfig(config);
  const overlap = computeOverlap(support, moving);
  if (isMiss(overlap)) {
    return false;
  }
  const alignmentError = Math.abs(moving.centerX - support.centerX);
  return alignmentError <= config.perfectTolerancePx;
}

/**
 * Apply a placement kind to combo state, tracking run-best and one-shot milestones.
 *
 * `'perfect'` increments combo and updates run-best; `'success'` and `'miss'` reset
 * combo to 0 while preserving run-best. A milestone fires exactly when the new combo
 * equals a configured milestone value.
 *
 * @param currentCombo Current combo count (non-negative integer).
 * @param currentBestCombo Current run-best combo (non-negative integer).
 * @param kind Placement kind being applied.
 * @param config Validated simulation configuration.
 * @returns Updated combo, run-best combo, and milestone outcome.
 * @throws InvalidConfigError If combo state is negative or non-integer.
 * @throws InvalidNumericStateError If combo state is non-finite.
 */
export function applyCombo(
  currentCombo: number,
  currentBestCombo: number,
  kind: PlacementKind,
  config: SimConfig,
): ComboUpdateResult {
  assertValidConfig(config);
  assertFiniteNumber('currentCombo', currentCombo);
  assertFiniteNumber('currentBestCombo', currentBestCombo);
  if (!Number.isInteger(currentCombo) || currentCombo < 0) {
    throw new InvalidConfigError('currentCombo', currentCombo, 'must be a non-negative integer');
  }
  if (!Number.isInteger(currentBestCombo) || currentBestCombo < 0) {
    throw new InvalidConfigError(
      'currentBestCombo',
      currentBestCombo,
      'must be a non-negative integer',
    );
  }

  if (kind === 'perfect') {
    const nextCombo = currentCombo + 1;
    const nextBestCombo = Math.max(currentBestCombo, nextCombo);
    const matched = config.comboMilestones.includes(nextCombo) ? nextCombo : null;
    return {
      combo: nextCombo,
      bestCombo: nextBestCombo,
      milestoneFired: matched !== null,
      milestoneValue: matched,
    };
  }

  return { combo: 0, bestCombo: currentBestCombo, milestoneFired: false, milestoneValue: null };
}

/**
 * Resolve a placement into a miss, Perfect, or ordinary success result.
 *
 * @param support Stationary support slab.
 * @param moving Moving slab being placed.
 * @param overlap Precomputed overlap result for `support` and `moving`.
 * @param config Validated simulation configuration.
 * @param currentCombo Combo before this placement.
 * @param currentScore Score before this placement.
 * @param currentBestCombo Run-best combo before this placement.
 * @returns The resolved placement result.
 * @throws InvalidConfigError If configuration or combo/score state is invalid.
 * @throws InvalidNumericStateError If any numeric input is non-finite.
 * @throws GeometryInvariantError If overlap geometry violates conservation or widths.
 */
export function resolvePerfect(
  support: Slab,
  moving: Slab,
  overlap: OverlapResult,
  config: SimConfig,
  currentCombo: number = 0,
  currentScore: number = 0,
  currentBestCombo: number = 0,
): PlacementResult {
  assertValidConfig(config);
  intervalOf(support);
  intervalOf(moving);
  assertConservation(moving.width, overlap, config.numericEpsilon);

  if (isMiss(overlap)) {
    const comboState = applyCombo(currentCombo, currentBestCombo, 'miss', config);
    const scoreAfter = scorePlacement(currentScore, 'miss');
    return {
      kind: 'miss',
      survivingWidth: 0,
      survivingCenterX: overlap.survivingCenterX,
      leftOverhang: overlap.leftOverhang,
      rightOverhang: overlap.rightOverhang,
      overhangWidth: overlap.overhangWidth,
      comboAfter: comboState.combo,
      scoreAfter,
      milestoneFired: false,
    };
  }

  const perfect = Math.abs(moving.centerX - support.centerX) <= config.perfectTolerancePx;
  if (perfect) {
    const comboState = applyCombo(currentCombo, currentBestCombo, 'perfect', config);
    const scoreAfter = scorePlacement(currentScore, 'perfect');
    return {
      kind: 'perfect',
      survivingWidth: support.width,
      survivingCenterX: support.centerX,
      leftOverhang: 0,
      rightOverhang: 0,
      overhangWidth: 0,
      comboAfter: comboState.combo,
      scoreAfter,
      milestoneFired: comboState.milestoneFired,
    };
  }

  const comboState = applyCombo(currentCombo, currentBestCombo, 'success', config);
  const scoreAfter = scorePlacement(currentScore, 'success');
  return {
    kind: 'success',
    survivingWidth: overlap.overlapWidth,
    survivingCenterX: overlap.survivingCenterX,
    leftOverhang: overlap.leftOverhang,
    rightOverhang: overlap.rightOverhang,
    overhangWidth: overlap.overhangWidth,
    comboAfter: comboState.combo,
    scoreAfter,
    milestoneFired: false,
  };
}
