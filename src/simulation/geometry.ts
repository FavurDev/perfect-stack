/**
 * Exact horizontal interval geometry: overlap, surviving center, overhangs,
 * tangent-as-miss classification, and width conservation invariants.
 *
 * Pure and headless: operates only on slab intervals and overlap results.
 */
import { assertFiniteNumber, GeometryInvariantError, NUMERIC_EPSILON } from './constants';
import { intervalOf } from './slab';
import type { OverlapResult, Slab } from './types';

export { GeometryInvariantError };

/**
 * Compute the exact horizontal intersection of a support and a moving slab.
 *
 * Tangent or non-overlapping intervals produce `overlapWidth: 0` and are
 * classified as misses by {@link isMiss}; any strictly positive overlap survives.
 *
 * @param support Stationary support slab.
 * @param moving Moving slab being placed.
 * @returns Raw interval intersection and overhang geometry.
 * @throws InvalidNumericStateError If slab numerics are non-finite.
 * @throws GeometryInvariantError If either slab width is not positive.
 */
export function computeOverlap(support: Slab, moving: Slab): OverlapResult {
  const [supportLeft, supportRight] = intervalOf(support);
  const [movingLeft, movingRight] = intervalOf(moving);

  const rawLeft = Math.max(supportLeft, movingLeft);
  const rawRight = Math.min(supportRight, movingRight);

  if (rawRight <= rawLeft) {
    const leftOverhang = movingRight <= supportLeft ? moving.width : 0;
    const rightOverhang = movingRight <= supportLeft ? 0 : moving.width;
    return {
      overlapLeft: rawLeft,
      overlapRight: rawLeft,
      overlapWidth: 0,
      survivingCenterX: rawLeft,
      leftOverhang,
      rightOverhang,
      overhangWidth: moving.width,
    };
  }

  const overlapWidth = rawRight - rawLeft;
  const survivingCenterX = (rawLeft + rawRight) / 2;
  const leftOverhang = Math.max(0, supportLeft - movingLeft);
  const rightOverhang = Math.max(0, movingRight - supportRight);
  const overhangWidth = leftOverhang + rightOverhang;

  return {
    overlapLeft: rawLeft,
    overlapRight: rawRight,
    overlapWidth,
    survivingCenterX,
    leftOverhang,
    rightOverhang,
    overhangWidth,
  };
}

/**
 * Classify an overlap result as a miss (zero or negative overlap width).
 *
 * @param result Overlap result to classify.
 * @returns `true` when `overlapWidth <= 0` (tangent contact or complete miss).
 * @throws InvalidNumericStateError If `overlapWidth` is non-finite.
 * @throws GeometryInvariantError If `overlapWidth` is negative.
 */
export function isMiss(result: OverlapResult): boolean {
  assertFiniteNumber('result.overlapWidth', result.overlapWidth);
  if (result.overlapWidth < 0) {
    throw new GeometryInvariantError('overlapWidth must not be negative');
  }
  return result.overlapWidth <= 0;
}

/**
 * Assert that surviving and overhang widths conserve the incoming moving width.
 *
 * @param movingWidth Incoming moving slab width (must be positive).
 * @param result Overlap result whose widths must be non-negative and conserve `movingWidth`.
 * @param epsilon Positive tolerance for the conservation check.
 * @throws InvalidNumericStateError If any numeric input is non-finite.
 * @throws GeometryInvariantError If widths are negative, inputs are non-positive, or drift exceeds `epsilon`.
 */
export function assertConservation(
  movingWidth: number,
  result: OverlapResult,
  epsilon: number = NUMERIC_EPSILON,
): void {
  assertFiniteNumber('movingWidth', movingWidth);
  assertFiniteNumber('result.overlapWidth', result.overlapWidth);
  assertFiniteNumber('result.leftOverhang', result.leftOverhang);
  assertFiniteNumber('result.rightOverhang', result.rightOverhang);
  assertFiniteNumber('result.overhangWidth', result.overhangWidth);
  assertFiniteNumber('epsilon', epsilon);

  if (movingWidth <= 0 || epsilon <= 0) {
    throw new GeometryInvariantError('movingWidth and epsilon must be positive');
  }
  if (
    result.overlapWidth < 0 ||
    result.leftOverhang < 0 ||
    result.rightOverhang < 0 ||
    result.overhangWidth < 0
  ) {
    throw new GeometryInvariantError('Authoritative geometry widths must not be negative');
  }

  const total = result.overlapWidth + result.overhangWidth;
  const drift = Math.abs(total - movingWidth);
  if (drift > epsilon) {
    throw new GeometryInvariantError(
      `Width conservation violated: movingWidth=${String(movingWidth)}, total=${String(total)}, drift=${String(drift)}, epsilon=${String(epsilon)}`,
    );
  }
}
