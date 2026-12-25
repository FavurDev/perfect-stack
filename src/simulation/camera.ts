/**
 * Presentation-only vertical camera tracking, world-to-screen projection, additive
 * screen shake, and ADR-009 / ADR-010 layout regime evaluation.
 *
 * Camera and shake never alter authoritative slab X, width, overlap, or Perfect
 * results; they only shift projected screen Y.
 */
import {
  assertFiniteNumber,
  assertValidConfig,
  DEFAULT_SIM_CONFIG,
  GeometryInvariantError,
  InvalidConfigError,
} from './constants';
import { intervalOf } from './slab';
import type { LayoutBandStatus, ScreenPoint, SimConfig, Slab } from './types';

/**
 * Compute the vertical camera offset for a tower height.
 *
 * Below `cameraTrackThresholdLevel` the early regime returns `0`. At or above the
 * threshold the offset keeps the support top at `trackedSupportTopYPx`.
 *
 * @param towerHeight Non-negative integer tower height (support level).
 * @param config Validated simulation configuration.
 * @returns Non-negative vertical camera offset in screen pixels.
 * @throws InvalidConfigError If `towerHeight` is negative or non-integer.
 * @throws InvalidNumericStateError If `towerHeight` is non-finite.
 */
export function cameraOffsetFor(towerHeight: number, config: SimConfig): number {
  assertValidConfig(config);
  assertFiniteNumber('towerHeight', towerHeight);
  if (!Number.isInteger(towerHeight) || towerHeight < 0) {
    throw new InvalidConfigError('towerHeight', towerHeight, 'must be a non-negative integer');
  }
  if (towerHeight < config.cameraTrackThresholdLevel) {
    return 0;
  }
  const targetOffset =
    towerHeight * config.slabHeightPx - (config.baseTopYPx - config.trackedSupportTopYPx);
  return Math.max(0, targetOffset);
}

/**
 * Project a slab's world position to screen coordinates.
 *
 * X is always the slab's authoritative `centerX`; Y is the untracked level position
 * plus the camera offset. The base (`level = 0`, offset `0`) projects to `baseTopYPx`.
 *
 * @param slab Slab to project.
 * @param cameraOffset Vertical camera offset in screen pixels.
 * @param config Validated simulation configuration.
 * @returns The projected screen point.
 * @throws InvalidConfigError If `slab.level` is negative or non-integer.
 * @throws InvalidNumericStateError If slab numerics or `cameraOffset` are non-finite.
 * @throws GeometryInvariantError If `slab.width` or `slab.height` is not positive.
 */
export function worldToScreen(
  slab: Slab,
  cameraOffset: number,
  config: SimConfig = DEFAULT_SIM_CONFIG,
): ScreenPoint {
  assertValidConfig(config);
  intervalOf(slab);
  assertFiniteNumber('slab.level', slab.level);
  assertFiniteNumber('slab.height', slab.height);
  assertFiniteNumber('cameraOffset', cameraOffset);
  if (!Number.isInteger(slab.level) || slab.level < 0) {
    throw new InvalidConfigError('slab.level', slab.level, 'must be a non-negative integer');
  }
  if (slab.height <= 0) {
    throw new GeometryInvariantError('slab.height must be positive');
  }
  const x = slab.centerX;
  const y = config.baseTopYPx - slab.level * slab.height + cameraOffset;
  return { x, y };
}

/**
 * Apply additive screen shake to a camera offset (presentation only).
 *
 * @param offset Base camera offset.
 * @param shakeAmount Additive shake displacement.
 * @returns `offset + shakeAmount`.
 * @throws InvalidNumericStateError If either input is non-finite.
 */
export function applyShake(offset: number, shakeAmount: number): number {
  assertFiniteNumber('offset', offset);
  assertFiniteNumber('shakeAmount', shakeAmount);
  return offset + shakeAmount;
}

/**
 * Evaluate the ADR-009 / ADR-010 layout regime for a support and active slab pair.
 *
 * @param support Current support slab.
 * @param active Active moving slab above the support.
 * @param config Validated simulation configuration.
 * @returns Regime, camera offset, projected Y positions, and playfield-band membership.
 */
export function evaluateLayoutRegime(
  support: Slab,
  active: Slab,
  config: SimConfig,
): LayoutBandStatus {
  assertValidConfig(config);
  const offset = cameraOffsetFor(support.level, config);
  const supportPoint = worldToScreen(support, offset, config);
  const activePoint = worldToScreen(active, offset, config);
  const activeBottomY = activePoint.y + active.height;
  const regime = support.level < config.cameraTrackThresholdLevel ? 'early' : 'tracked';
  const withinPlayfieldBand =
    supportPoint.y >= config.playfieldBandTopPx &&
    supportPoint.y <= config.playfieldBandBottomPx &&
    activePoint.y >= config.playfieldBandTopPx &&
    activeBottomY <= config.playfieldBandBottomPx;
  return {
    regime,
    cameraOffset: offset,
    supportTopY: supportPoint.y,
    activeTopY: activePoint.y,
    activeBottomY,
    withinPlayfieldBand,
  };
}
