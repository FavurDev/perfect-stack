/**
 * Authoritative slab factories, interval derivation, and fixed-step horizontal
 * motion with exact overshoot reflection.
 *
 * Pure and headless: no camera, render delta, wall clock, or device state is read.
 */
import {
  assertFiniteNumber,
  assertValidConfig,
  GeometryInvariantError,
  InvalidConfigError,
  InvalidNumericStateError,
} from './constants';
import { speedForLevel } from './difficulty';
import type { SimConfig, Slab, SlabDirection } from './types';

/**
 * Create the foundation slab at the base axis.
 *
 * @param config Validated simulation configuration.
 * @returns A new base slab (`id: 0`, `level: 0`, stationary).
 */
export function createBaseSlab(config: SimConfig): Slab {
  assertValidConfig(config);
  return {
    id: 0,
    level: 0,
    centerX: config.baseCenterXPx,
    width: config.baseWidthPx,
    height: config.slabHeightPx,
    role: 'base',
    direction: 1,
    speed: 0,
    scored: false,
  };
}

/**
 * Create the active moving slab for a level.
 *
 * Level 1 spawns with the configured slab width (capped by the support width);
 * later levels inherit the support width. The slab spawns at the travel bound
 * opposite its travel direction.
 *
 * @param level Positive integer level (`>= 1`).
 * @param support Current support slab whose width is inherited.
 * @param direction Initial travel direction (`1` spawns at `travelMinX`, `-1` at `travelMaxX`).
 * @param config Validated simulation configuration.
 * @param id Optional positive integer slab id; defaults to `level`.
 * @returns A new moving slab.
 * @throws InvalidConfigError If `level` or `id` is not a positive integer.
 * @throws InvalidNumericStateError If `level`, `id`, or support numerics are non-finite.
 * @throws GeometryInvariantError If the support width is not positive.
 */
export function createMovingSlab(
  level: number,
  support: Slab,
  direction: SlabDirection,
  config: SimConfig,
  id?: number,
): Slab {
  assertValidConfig(config);
  assertFiniteNumber('level', level);
  if (!Number.isInteger(level) || level < 1) {
    throw new InvalidConfigError('level', level, 'must be a positive integer');
  }
  assertFiniteNumber('support.centerX', support.centerX);
  assertFiniteNumber('support.width', support.width);
  if (support.width <= 0) {
    throw new GeometryInvariantError('support.width must be positive');
  }

  let slabId = level;
  if (id !== undefined) {
    assertFiniteNumber('id', id);
    if (!Number.isInteger(id) || id < 1) {
      throw new InvalidConfigError('id', id, 'must be a positive integer');
    }
    slabId = id;
  }

  const width = level === 1 ? Math.min(config.slabWidthPx, support.width) : support.width;
  const speed = speedForLevel(level, config);
  const centerX = direction === 1 ? config.travelMinX : config.travelMaxX;

  return {
    id: slabId,
    level,
    centerX,
    width,
    height: config.slabHeightPx,
    role: 'moving',
    direction,
    speed,
    scored: false,
  };
}

/**
 * Derive the inclusive horizontal interval `[left, right]` of a slab.
 *
 * @param slab Slab whose center and width define the interval.
 * @returns `[centerX - width / 2, centerX + width / 2]`.
 * @throws InvalidNumericStateError If `centerX` or `width` is non-finite.
 * @throws GeometryInvariantError If `width` is not positive.
 */
export function intervalOf(slab: Slab): readonly [number, number] {
  assertFiniteNumber('slab.centerX', slab.centerX);
  assertFiniteNumber('slab.width', slab.width);
  if (slab.width <= 0) {
    throw new GeometryInvariantError('Slab width must be positive');
  }
  const halfWidth = slab.width / 2;
  return [slab.centerX - halfWidth, slab.centerX + halfWidth];
}

/**
 * Advance a moving slab by exactly one fixed step, reflecting at travel bounds.
 *
 * Overshoot past a boundary is folded back across that boundary and the direction
 * is reversed; the fold repeats until the center lies within `[travelMinX, travelMaxX]`.
 * Landing exactly on a boundary reverses direction so the next step moves inward.
 * Stationary or non-moving slabs are returned as new copies.
 *
 * @param slab Slab to advance.
 * @param config Validated simulation configuration.
 * @returns A new slab with updated `centerX` and `direction` (all other fields unchanged).
 * @throws InvalidConfigError If `slab.speed` is negative.
 * @throws InvalidNumericStateError If slab numerics are non-finite.
 * @throws GeometryInvariantError If `slab.width` is not positive.
 */
export function stepSlab(slab: Slab, config: SimConfig): Slab {
  assertValidConfig(config);
  assertFiniteNumber('slab.centerX', slab.centerX);
  assertFiniteNumber('slab.width', slab.width);
  assertFiniteNumber('slab.height', slab.height);
  assertFiniteNumber('slab.speed', slab.speed);
  if (slab.width <= 0) {
    throw new GeometryInvariantError('Slab width must be positive');
  }
  if (slab.speed < 0) {
    throw new InvalidConfigError('slab.speed', slab.speed, 'must be non-negative');
  }
  if (slab.role !== 'moving' || slab.speed === 0) {
    return { ...slab };
  }

  let nextX = slab.centerX + slab.speed * slab.direction;
  let nextDirection: SlabDirection = slab.direction;

  while (nextX > config.travelMaxX || nextX < config.travelMinX) {
    if (nextX > config.travelMaxX) {
      const overshoot = nextX - config.travelMaxX;
      nextX = config.travelMaxX - overshoot;
      nextDirection = -1;
    } else {
      const overshoot = config.travelMinX - nextX;
      nextX = config.travelMinX + overshoot;
      nextDirection = 1;
    }
  }

  // Exact boundary landing: reverse so the next step moves inward instead of stalling.
  if (nextX === config.travelMaxX && nextDirection === 1) {
    nextDirection = -1;
  } else if (nextX === config.travelMinX && nextDirection === -1) {
    nextDirection = 1;
  }

  return { ...slab, centerX: nextX, direction: nextDirection };
}

/**
 * Advance a slab by a sequence of frame deltas using a fixed-step accumulator.
 *
 * Each delta is clamped to `maxFrameDeltaMs`; at most `maxCatchupSteps` steps run
 * per frame, and any remaining accumulator at the cap is dropped and reported.
 *
 * @param slab Initial slab state.
 * @param frameDeltasMs Frame deltas in milliseconds (each finite and non-negative).
 * @param config Validated simulation configuration.
 * @returns The advanced slab, executed step count, dropped milliseconds, and remaining accumulator.
 * @throws InvalidNumericStateError If a delta is non-finite or negative.
 */
export function advanceFixedSteps(
  slab: Slab,
  frameDeltasMs: readonly number[],
  config: SimConfig,
): { slab: Slab; stepsExecuted: number; droppedMs: number; remainingAccumulatorMs: number } {
  assertValidConfig(config);
  let current = slab;
  let accumulator = 0;
  let stepsExecuted = 0;
  let droppedMs = 0;

  for (const deltaMs of frameDeltasMs) {
    assertFiniteNumber('frameDeltaMs', deltaMs);
    if (deltaMs < 0) {
      throw new InvalidNumericStateError('frameDeltaMs', deltaMs);
    }
    const clampedDelta = Math.min(deltaMs, config.maxFrameDeltaMs);
    accumulator += clampedDelta;
    let stepsThisFrame = 0;
    while (accumulator >= config.simTimestepMs && stepsThisFrame < config.maxCatchupSteps) {
      current = stepSlab(current, config);
      accumulator -= config.simTimestepMs;
      stepsThisFrame += 1;
      stepsExecuted += 1;
    }
    if (stepsThisFrame === config.maxCatchupSteps && accumulator > 0) {
      droppedMs += accumulator;
      accumulator = 0;
    }
  }

  return { slab: current, stepsExecuted, droppedMs, remainingAccumulatorMs: accumulator };
}
