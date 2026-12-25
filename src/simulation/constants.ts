/**
 * Single source of truth for every named gameplay constant, the ADR-009/ADR-010
 * layout constants, `DEFAULT_SIM_CONFIG`, the three typed core errors, and the
 * configuration/numeric validators used by the pure simulation primitives.
 *
 * This module is pure and headless: it imports only types and never touches
 * Electron, DOM, Canvas, Web Audio, filesystem, logger, or wall-clock APIs.
 */
import type { SimConfig } from './types';

/** Replay/config compatibility identifier. */
export const CONFIG_VERSION = '1.0.0';

/** Fixed simulation timestep in milliseconds (approximately 60 Hz). */
export const SIM_TIMESTEP_MS = 16.6667;

/** Maximum wall-clock delta accepted from a single rendered frame. */
export const MAX_FRAME_DELTA_MS = 100;

/** Maximum fixed steps executed per rendered frame before dropping the remainder. */
export const MAX_CATCHUP_STEPS = 5;

/** Initial horizontal slab speed in pixels per fixed step. */
export const INITIAL_SLAB_SPEED_PX_PER_STEP = 4;

/** Deterministic per-level speed increment in pixels per fixed step. */
export const SPEED_INCREMENT_PER_LEVEL = 0.35;

/** Fairness upper bound for slab speed in pixels per fixed step. */
export const MAX_SLAB_SPEED_PX_PER_STEP = 12;

/** Inclusive absolute-center-difference threshold for a Perfect placement. */
export const PERFECT_TOLERANCE_PX = 4;

/** One-shot combo feedback thresholds. */
export const COMBO_MILESTONES: readonly number[] = Object.freeze([3, 5, 10]);

/** Initial moving slab width in logical pixels. */
export const SLAB_WIDTH_PX = 240;

/** Slab height in logical pixels. */
export const SLAB_HEIGHT_PX = 48;

/** Foundation slab width in logical pixels. */
export const BASE_WIDTH_PX = 300;

/** Foundation slab horizontal center on the playfield axis. */
export const BASE_CENTER_X_PX = 360;

/** Inclusive minimum horizontal center for a moving slab. */
export const TRAVEL_MIN_X = 120;

/** Inclusive maximum horizontal center for a moving slab. */
export const TRAVEL_MAX_X = 600;

/** Tower height at which upward camera tracking engages. */
export const CAMERA_TRACK_THRESHOLD_LEVEL = 8;

/** Hard cap on simultaneous cosmetic transient objects. */
export const MAX_TRANSIENT_OBJECTS = 32;

/** Bounded lifetime of a cosmetic falling overhang in milliseconds. */
export const OVERHANG_LIFETIME_MS = 900;

/** Conservation and outcome-comparison tolerance. */
export const NUMERIC_EPSILON = 1e-6;

/** Portrait window width in logical pixels. */
export const WINDOW_WIDTH_PX = 720;

/** Portrait window height in logical pixels. */
export const WINDOW_HEIGHT_PX = 960;

/** Top of the ADR-009 playfield band in screen pixels. */
export const PLAYFIELD_BAND_TOP_PX = 240;

/** Bottom of the ADR-009 playfield band in screen pixels. */
export const PLAYFIELD_BAND_BOTTOM_PX = 720;

/** Screen Y of the support top once camera tracking engages. */
export const TRACKED_SUPPORT_TOP_Y_PX = 720;

/** Screen Y of the base slab top edge (ADR-010). */
export const BASE_TOP_Y_PX = 880;

/** Screen Y of the base slab bottom edge (ADR-010). */
export const BASE_BOTTOM_Y_PX = 928;

/** Top of the bottom prompt overlay band (ADR-010). */
export const PROMPT_BAND_TOP_PX = 880;

/** Bottom of the bottom prompt overlay band (ADR-010). */
export const PROMPT_BAND_BOTTOM_PX = 960;

/** Screen Y of the prompt text baseline (ADR-010). */
export const PROMPT_BASELINE_Y_PX = 944;

/** Minimum clearance between the base slab bottom and the prompt baseline. */
export const PROMPT_CLEARANCE_PX = 16;

/** Frozen default simulation configuration assembling every named constant. */
export const DEFAULT_SIM_CONFIG: SimConfig = Object.freeze({
  configVersion: CONFIG_VERSION,
  simTimestepMs: SIM_TIMESTEP_MS,
  maxFrameDeltaMs: MAX_FRAME_DELTA_MS,
  maxCatchupSteps: MAX_CATCHUP_STEPS,
  initialSlabSpeedPxPerStep: INITIAL_SLAB_SPEED_PX_PER_STEP,
  speedIncrementPerLevel: SPEED_INCREMENT_PER_LEVEL,
  maxSlabSpeedPxPerStep: MAX_SLAB_SPEED_PX_PER_STEP,
  perfectTolerancePx: PERFECT_TOLERANCE_PX,
  comboMilestones: COMBO_MILESTONES,
  slabWidthPx: SLAB_WIDTH_PX,
  slabHeightPx: SLAB_HEIGHT_PX,
  baseWidthPx: BASE_WIDTH_PX,
  baseCenterXPx: BASE_CENTER_X_PX,
  travelMinX: TRAVEL_MIN_X,
  travelMaxX: TRAVEL_MAX_X,
  cameraTrackThresholdLevel: CAMERA_TRACK_THRESHOLD_LEVEL,
  trackedSupportTopYPx: TRACKED_SUPPORT_TOP_Y_PX,
  baseTopYPx: BASE_TOP_Y_PX,
  playfieldBandTopPx: PLAYFIELD_BAND_TOP_PX,
  playfieldBandBottomPx: PLAYFIELD_BAND_BOTTOM_PX,
  maxTransientObjects: MAX_TRANSIENT_OBJECTS,
  overhangLifetimeMs: OVERHANG_LIFETIME_MS,
  numericEpsilon: NUMERIC_EPSILON,
});

/**
 * Thrown when configuration or a configuration-like parameter is invalid.
 *
 * @param parameter Name of the offending parameter.
 * @param value The rejected value.
 * @param detail Human-readable explanation of the violated rule.
 */
export class InvalidConfigError extends Error {
  readonly parameter: string;
  readonly value: unknown;

  constructor(parameter: string, value: unknown, detail: string) {
    super(`Invalid configuration for '${parameter}' (${String(value)}): ${detail}`);
    this.name = 'InvalidConfigError';
    this.parameter = parameter;
    this.value = value;
  }
}

/**
 * Thrown when an authoritative geometry or state invariant is violated.
 *
 * @param detail Human-readable explanation of the violated invariant.
 */
export class GeometryInvariantError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = 'GeometryInvariantError';
  }
}

/**
 * Thrown when an authoritative numeric field is `NaN` or `±Infinity`.
 *
 * @param field Name of the offending numeric field.
 * @param value The non-finite value.
 */
export class InvalidNumericStateError extends Error {
  readonly field: string;
  readonly value: number;

  constructor(field: string, value: number) {
    super(`Non-finite numeric state for '${field}': ${String(value)}`);
    this.name = 'InvalidNumericStateError';
    this.field = field;
    this.value = value;
  }
}

/**
 * Assert that a numeric value is finite.
 *
 * @param name Field name reported in the thrown error.
 * @param value Value to validate.
 * @throws InvalidNumericStateError If `value` is `NaN` or `±Infinity`.
 */
export function assertFiniteNumber(name: string, value: number): void {
  if (!Number.isFinite(value)) {
    throw new InvalidNumericStateError(name, value);
  }
}

function requireFinitePositive(parameter: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new InvalidConfigError(parameter, value, 'must be a finite positive number');
  }
}

function requireFiniteNonNegative(parameter: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new InvalidConfigError(parameter, value, 'must be a finite non-negative number');
  }
}

function requirePositiveInteger(parameter: string, value: number): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new InvalidConfigError(parameter, value, 'must be a positive integer');
  }
}

function requireNonNegativeInteger(parameter: string, value: number): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new InvalidConfigError(parameter, value, 'must be a non-negative integer');
  }
}

/**
 * Validate a complete simulation configuration, naming the first invalid parameter.
 *
 * @param config Configuration to validate.
 * @throws InvalidConfigError Naming the offending parameter when any rule is violated.
 */
export function assertValidConfig(config: SimConfig): void {
  if (typeof config.configVersion !== 'string' || config.configVersion.trim().length === 0) {
    throw new InvalidConfigError(
      'configVersion',
      config.configVersion,
      'must be a non-empty string',
    );
  }

  requireFinitePositive('simTimestepMs', config.simTimestepMs);
  requireFinitePositive('maxFrameDeltaMs', config.maxFrameDeltaMs);
  if (config.maxFrameDeltaMs < config.simTimestepMs) {
    throw new InvalidConfigError(
      'maxFrameDeltaMs',
      config.maxFrameDeltaMs,
      'must be >= simTimestepMs',
    );
  }
  requirePositiveInteger('maxCatchupSteps', config.maxCatchupSteps);

  requireFinitePositive('initialSlabSpeedPxPerStep', config.initialSlabSpeedPxPerStep);
  requireFiniteNonNegative('speedIncrementPerLevel', config.speedIncrementPerLevel);
  requireFinitePositive('maxSlabSpeedPxPerStep', config.maxSlabSpeedPxPerStep);
  if (config.initialSlabSpeedPxPerStep > config.maxSlabSpeedPxPerStep) {
    throw new InvalidConfigError(
      'initialSlabSpeedPxPerStep',
      config.initialSlabSpeedPxPerStep,
      'must be <= maxSlabSpeedPxPerStep',
    );
  }

  requireFiniteNonNegative('perfectTolerancePx', config.perfectTolerancePx);
  if (config.comboMilestones.length === 0) {
    throw new InvalidConfigError('comboMilestones', config.comboMilestones, 'must not be empty');
  }
  let previousMilestone = 0;
  for (const milestone of config.comboMilestones) {
    if (!Number.isInteger(milestone) || milestone < 1) {
      throw new InvalidConfigError(
        'comboMilestones',
        milestone,
        'every milestone must be a positive integer',
      );
    }
    if (milestone <= previousMilestone) {
      throw new InvalidConfigError(
        'comboMilestones',
        milestone,
        'milestones must be strictly ascending',
      );
    }
    previousMilestone = milestone;
  }

  requireFinitePositive('slabWidthPx', config.slabWidthPx);
  requireFinitePositive('slabHeightPx', config.slabHeightPx);
  requireFinitePositive('baseWidthPx', config.baseWidthPx);
  if (config.slabWidthPx > config.baseWidthPx) {
    throw new InvalidConfigError('slabWidthPx', config.slabWidthPx, 'must be <= baseWidthPx');
  }
  if (!Number.isFinite(config.baseCenterXPx)) {
    throw new InvalidConfigError('baseCenterXPx', config.baseCenterXPx, 'must be finite');
  }
  if (!Number.isFinite(config.travelMinX)) {
    throw new InvalidConfigError('travelMinX', config.travelMinX, 'must be finite');
  }
  if (!Number.isFinite(config.travelMaxX)) {
    throw new InvalidConfigError('travelMaxX', config.travelMaxX, 'must be finite');
  }
  if (config.travelMinX >= config.travelMaxX) {
    throw new InvalidConfigError(
      'travelMinX',
      config.travelMinX,
      'must be strictly less than travelMaxX',
    );
  }
  if (config.baseCenterXPx < config.travelMinX || config.baseCenterXPx > config.travelMaxX) {
    throw new InvalidConfigError(
      'baseCenterXPx',
      config.baseCenterXPx,
      'must lie within [travelMinX, travelMaxX]',
    );
  }

  requireNonNegativeInteger('cameraTrackThresholdLevel', config.cameraTrackThresholdLevel);
  requireFinitePositive('baseTopYPx', config.baseTopYPx);
  requireFiniteNonNegative('playfieldBandTopPx', config.playfieldBandTopPx);
  requireFinitePositive('playfieldBandBottomPx', config.playfieldBandBottomPx);
  if (config.playfieldBandTopPx >= config.playfieldBandBottomPx) {
    throw new InvalidConfigError(
      'playfieldBandTopPx',
      config.playfieldBandTopPx,
      'must be < playfieldBandBottomPx',
    );
  }
  if (
    !Number.isFinite(config.trackedSupportTopYPx) ||
    config.trackedSupportTopYPx < config.playfieldBandTopPx ||
    config.trackedSupportTopYPx > config.playfieldBandBottomPx
  ) {
    throw new InvalidConfigError(
      'trackedSupportTopYPx',
      config.trackedSupportTopYPx,
      'must lie within [playfieldBandTopPx, playfieldBandBottomPx]',
    );
  }

  requirePositiveInteger('maxTransientObjects', config.maxTransientObjects);
  requireFinitePositive('overhangLifetimeMs', config.overhangLifetimeMs);
  requireFinitePositive('numericEpsilon', config.numericEpsilon);
  if (config.numericEpsilon >= 1) {
    throw new InvalidConfigError('numericEpsilon', config.numericEpsilon, 'must be < 1');
  }
}
