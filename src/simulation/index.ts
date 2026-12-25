/**
 * Public barrel for the pure, headless Perfect Stack simulation core.
 *
 * Re-exports the complete simulation surface from a single entry point with no
 * adapter, device, or Node dependency. Named re-exports are used deliberately so
 * the `GeometryInvariantError` re-exported by `geometry.ts` resolves to the single
 * class declared in `constants.ts` without star-export ambiguity.
 */

export type {
  ComboUpdateResult,
  CosmeticOverhang,
  DifficultyState,
  GameCommand,
  GameState,
  LayoutBandStatus,
  NoopPlacementResult,
  OverlapResult,
  PersistedData,
  PlacementKind,
  PlacementResult,
  ReplayRecord,
  RunState,
  RunSummary,
  ScreenPoint,
  SimConfig,
  Slab,
  SlabDirection,
  SlabRole,
} from './types';

export {
  assertFiniteNumber,
  assertValidConfig,
  BASE_BOTTOM_Y_PX,
  BASE_CENTER_X_PX,
  BASE_TOP_Y_PX,
  BASE_WIDTH_PX,
  CAMERA_TRACK_THRESHOLD_LEVEL,
  COMBO_MILESTONES,
  CONFIG_VERSION,
  DEFAULT_SIM_CONFIG,
  GeometryInvariantError,
  INITIAL_SLAB_SPEED_PX_PER_STEP,
  InvalidConfigError,
  InvalidNumericStateError,
  MAX_CATCHUP_STEPS,
  MAX_FRAME_DELTA_MS,
  MAX_SLAB_SPEED_PX_PER_STEP,
  MAX_TRANSIENT_OBJECTS,
  NUMERIC_EPSILON,
  OVERHANG_LIFETIME_MS,
  PERFECT_TOLERANCE_PX,
  PLAYFIELD_BAND_BOTTOM_PX,
  PLAYFIELD_BAND_TOP_PX,
  PROMPT_BAND_BOTTOM_PX,
  PROMPT_BAND_TOP_PX,
  PROMPT_BASELINE_Y_PX,
  PROMPT_CLEARANCE_PX,
  SIM_TIMESTEP_MS,
  SLAB_HEIGHT_PX,
  SLAB_WIDTH_PX,
  SPEED_INCREMENT_PER_LEVEL,
  TRACKED_SUPPORT_TOP_Y_PX,
  TRAVEL_MAX_X,
  TRAVEL_MIN_X,
  WINDOW_HEIGHT_PX,
  WINDOW_WIDTH_PX,
} from './constants';

export { advanceFixedSteps, createBaseSlab, createMovingSlab, intervalOf, stepSlab } from './slab';

export { assertConservation, computeOverlap, isMiss } from './geometry';

export { applyCombo, isPerfect, resolvePerfect } from './perfect';

export { assertSaneDifficulty, difficultyFor, speedForLevel } from './difficulty';

export { assertScoreInvariant, scorePlacement } from './score';

export { applyShake, cameraOffsetFor, evaluateLayoutRegime, worldToScreen } from './camera';

export { canAcceptPlacement, canTransition, transitionForCommand } from './fsm';
export type { FsmTransitionResult, PlacementGateOptions, PlacementGateResult } from './fsm';

export {
  appendCosmeticOverhangs,
  clearCosmeticOverhangs,
  createCosmeticOverhangs,
  createRun,
  initialDirectionForLevel,
  place,
  pruneExpiredOverhangs,
  restart,
  simulate,
  startRun,
  step,
} from './run';
export type { PlaceOutcome } from './run';
