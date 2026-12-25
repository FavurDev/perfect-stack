/**
 * Canonical placement scoring and the successful-placement-count score invariant.
 *
 * Pure and headless: score is a deterministic function of prior score and placement kind.
 */
import { assertFiniteNumber, GeometryInvariantError, InvalidConfigError } from './constants';
import type { PlacementKind, RunState } from './types';

/**
 * Apply canonical placement scoring: `+1` for `'success'` or `'perfect'`, `+0` for `'miss'`.
 *
 * @param score Current score (non-negative integer).
 * @param kind Placement kind being scored.
 * @returns The updated score.
 * @throws InvalidConfigError If `score` is negative or non-integer.
 * @throws InvalidNumericStateError If `score` is non-finite.
 */
export function scorePlacement(score: number, kind: PlacementKind): number {
  assertFiniteNumber('score', score);
  if (!Number.isInteger(score) || score < 0) {
    throw new InvalidConfigError('score', score, 'must be a non-negative integer');
  }
  if (kind === 'success' || kind === 'perfect') {
    return score + 1;
  }
  return score;
}

/**
 * Assert that run state satisfies the successful-placement-count score invariant.
 *
 * @param state Run state to validate.
 * @throws InvalidConfigError If `state.score` is negative or non-integer.
 * @throws InvalidNumericStateError If `state.score` is non-finite.
 * @throws GeometryInvariantError If the base is scored, a placed slab is unscored, the score
 *   mismatches the scored placed slab count, or the active slab is pre-scored.
 */
export function assertScoreInvariant(state: RunState): void {
  assertFiniteNumber('state.score', state.score);
  if (!Number.isInteger(state.score) || state.score < 0) {
    throw new InvalidConfigError('state.score', state.score, 'must be a non-negative integer');
  }

  let placedSlabs = 0;
  let scoredPlacedSlabs = 0;
  let scoredBaseSlabs = 0;
  for (const slab of state.tower) {
    if (slab.role === 'placed') {
      placedSlabs += 1;
      if (slab.scored) {
        scoredPlacedSlabs += 1;
      }
    } else if (slab.role === 'base' && slab.scored) {
      scoredBaseSlabs += 1;
    }
  }

  if (scoredBaseSlabs > 0) {
    throw new GeometryInvariantError('Base slab must never be marked as scored');
  }
  if (placedSlabs !== scoredPlacedSlabs) {
    throw new GeometryInvariantError('Every placed slab in tower must be scored exactly once');
  }
  if (state.score !== scoredPlacedSlabs) {
    throw new GeometryInvariantError('Score must equal the count of successful placed slabs');
  }
  if (state.activeSlab !== null && state.activeSlab.scored) {
    throw new GeometryInvariantError(
      'Active moving slab must not be marked scored before placement',
    );
  }
}
