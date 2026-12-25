/**
 * Deterministic, clamped difficulty derivation from run level.
 *
 * Dimension 1 (gameplay timing) is slab speed; Dimension 2 (presentation-only)
 * is parallax intensity and material tier. Nothing here reads FPS, wall clock,
 * or random device state.
 */
import { assertFiniteNumber, assertValidConfig, InvalidConfigError } from './constants';
import type { DifficultyState, SimConfig } from './types';

/**
 * Compute the clamped slab speed for a level.
 *
 * @param level Non-negative integer level.
 * @param config Validated simulation configuration.
 * @returns `min(initialSlabSpeedPxPerStep + level * speedIncrementPerLevel, maxSlabSpeedPxPerStep)`.
 * @throws InvalidConfigError If `level` is negative or non-integer.
 * @throws InvalidNumericStateError If `level` is non-finite.
 */
export function speedForLevel(level: number, config: SimConfig): number {
  assertValidConfig(config);
  assertFiniteNumber('level', level);
  if (!Number.isInteger(level) || level < 0) {
    throw new InvalidConfigError('level', level, 'must be a non-negative integer');
  }
  const rawSpeed = config.initialSlabSpeedPxPerStep + level * config.speedIncrementPerLevel;
  return Math.min(rawSpeed, config.maxSlabSpeedPxPerStep);
}

/**
 * Derive the complete deterministic difficulty state for a level.
 *
 * @param level Non-negative integer level.
 * @param config Validated simulation configuration.
 * @returns Speed, parallax intensity (`min(1, level / 20)`), and material tier (`0..3`).
 * @throws InvalidConfigError If `level` is negative or non-integer.
 * @throws InvalidNumericStateError If `level` is non-finite.
 */
export function difficultyFor(level: number, config: SimConfig): DifficultyState {
  const speedPxPerStep = speedForLevel(level, config);
  const parallaxIntensity = Math.min(1, level / 20);

  let materialTier: number;
  if (level < 5) {
    materialTier = 0;
  } else if (level < 10) {
    materialTier = 1;
  } else if (level < 20) {
    materialTier = 2;
  } else {
    materialTier = 3;
  }

  const state: DifficultyState = { level, speedPxPerStep, parallaxIntensity, materialTier };
  assertSaneDifficulty(state, config);
  return state;
}

/**
 * Assert that a difficulty state is internally consistent and within configured bounds.
 *
 * @param state Difficulty state to validate.
 * @param config Validated simulation configuration.
 * @throws InvalidConfigError If level, speed, parallax, or material tier is out of range.
 * @throws InvalidNumericStateError If any numeric field is non-finite.
 */
export function assertSaneDifficulty(state: DifficultyState, config: SimConfig): void {
  assertValidConfig(config);
  assertFiniteNumber('state.level', state.level);
  assertFiniteNumber('state.speedPxPerStep', state.speedPxPerStep);
  assertFiniteNumber('state.parallaxIntensity', state.parallaxIntensity);
  assertFiniteNumber('state.materialTier', state.materialTier);

  if (!Number.isInteger(state.level) || state.level < 0) {
    throw new InvalidConfigError('state.level', state.level, 'must be a non-negative integer');
  }
  if (state.speedPxPerStep <= 0 || state.speedPxPerStep > config.maxSlabSpeedPxPerStep) {
    throw new InvalidConfigError(
      'state.speedPxPerStep',
      state.speedPxPerStep,
      'must be in (0, maxSlabSpeedPxPerStep]',
    );
  }
  if (state.parallaxIntensity < 0 || state.parallaxIntensity > 1) {
    throw new InvalidConfigError(
      'state.parallaxIntensity',
      state.parallaxIntensity,
      'must be in [0, 1]',
    );
  }
  if (!Number.isInteger(state.materialTier) || state.materialTier < 0) {
    throw new InvalidConfigError(
      'state.materialTier',
      state.materialTier,
      'must be a non-negative integer',
    );
  }
}
