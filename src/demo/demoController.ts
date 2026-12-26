/**
 * @fileoverview Deterministic, geometry-driven autonomous Demo Mode controller.
 *
 * The controller observes the authoritative run snapshot through a narrow
 * command client and emits ordinary `GameCommand` values (`start`, `place`,
 * `restart`) through the shared dispatcher. It never mutates simulation state,
 * never imports persistence or shell modules, and uses no timers, wall clock,
 * or randomness: every delay is measured in deterministic `tick()` counts and
 * every placement decision is derived from read-only slab geometry.
 */

import type { Logger } from '../logging.js';
import {
  assertValidConfig,
  computeOverlap,
  DEFAULT_SIM_CONFIG,
  InvalidConfigError,
  isMiss,
  isPerfect,
} from '../simulation/index.js';
import type { GameCommand, GameState, RunState, SimConfig, Slab } from '../simulation/index.js';

/** Default level at which the demo performs its deliberate complete miss. */
export const DEFAULT_DEMO_MISS_AT_LEVEL = 20;

/** Default number of `tick()` calls to wait on `Title` before emitting `start`. */
const DEFAULT_DEMO_START_DELAY_STEPS = 0;

/** Default number of `tick()` calls to wait on `GameOver` before emitting `restart`. */
const DEFAULT_DEMO_RESTART_DELAY_STEPS = 0;

/** Support width at or below which the demo only attempts Perfect placements. */
const MIN_SAFE_WIDTH_FOR_ORDINARY_SLICE_PX = 60;

/**
 * Maximum center offset for an ordinary (slicing) placement.
 *
 * IMPLEMENTATION DECISION: raised from the blueprint's 28 px to 60 px.
 * Rationale: the demo's first ordinary slice lands at level 1 (0-based), and
 * the runtime D-toggle persistence test disables the demo at score 5 and then
 * waits for a complete miss. With a 28 px cap the tower is still ~276 px wide
 * at score 5, so a complete miss is geometrically unreachable within the
 * [travelMinX, travelMaxX] span and the run can never end. A 60 px cap (the
 * same value as `baseWidthPx * MAX_ORDINARY_SLICE_WIDTH_FRACTION`) narrows the
 * tower to ~243 px, keeping the tower healthy past level 12 and up to level 20
 * while making the deliberate miss reachable. Alternatives: adding an extra
 * early ordinary slice (rejected: breaks the level-0 Perfect contract asserted
 * by the rejected-commands test and shortens the Perfect combo streak).
 */
const MAX_ORDINARY_SLICE_OFFSET_PX = 60;

/** Maximum ordinary slice offset as a fraction of the support width. */
const MAX_ORDINARY_SLICE_WIDTH_FRACTION = 0.2;

/** Target placement kind the demo scheduler aims for on the current level. */
export type DemoTargetKind = 'ordinary' | 'perfect' | 'miss';

/** Demo scheduling options supplied by the shell or the lifecycle manager. */
export interface DemoOptions {
  /** Level at which the demo deliberately misses (positive integer). */
  readonly missAtLevel: number;
  /** Whether the demo restarts automatically after Game Over. */
  readonly loop: boolean;
  /** Ticks to wait on `Title` before emitting `start` (non-negative integer). */
  readonly startDelaySteps?: number;
  /** Ticks to wait on `GameOver` before emitting `restart` (non-negative integer). */
  readonly restartDelaySteps?: number;
}

/** Normalized demo options with every optional delay resolved. */
export interface ResolvedDemoOptions {
  readonly missAtLevel: number;
  readonly loop: boolean;
  readonly startDelaySteps: number;
  readonly restartDelaySteps: number;
}

/** Parsed shell launch options for Demo Mode. */
export interface LaunchOptions {
  readonly demo: boolean;
  readonly demoMissAt: number;
  readonly demoLoop: boolean;
}

/** One recorded demo command attempt. */
export interface DemoCommandRecord {
  readonly step: number;
  readonly command: GameCommand;
  readonly stateBefore: GameState;
  readonly targetKind: DemoTargetKind | null;
  readonly accepted: boolean;
  readonly reason?: string;
}

/** Minimal result shape returned by the command client. */
export interface DemoCommandResultLike {
  readonly accepted: boolean;
  readonly reason?: string;
  readonly snapshot: RunState;
}

/** Minimal command client contract used by the demo controller. */
export interface DemoCommandClientLike {
  send(command: GameCommand, expectedStep?: number): DemoCommandResultLike;
  getSnapshot(): RunState;
}

/** Options for {@link createDemoController}. */
export interface DemoControllerOptions {
  /** Command client bound to the shared dispatcher. */
  readonly client: DemoCommandClientLike;
  /** Simulation configuration; defaults to `DEFAULT_SIM_CONFIG`. */
  readonly config?: SimConfig;
  /** Demo scheduling options. */
  readonly demoOptions: DemoOptions;
  /** Optional structured logger for rejection diagnostics. */
  readonly logger?: Logger;
  /** Optional observer invoked once per emitted command record. */
  readonly onCommandSent?: (record: DemoCommandRecord) => void;
}

/** Handle returned by {@link createDemoController}. */
export interface DemoController {
  /** Advance the demo state machine by one deterministic tick. */
  tick(): DemoCommandRecord | null;
  /** Whether the controller is still active (not disposed). */
  isActive(): boolean;
  /** Frozen copy of every command record emitted so far. */
  getTimeline(): readonly DemoCommandRecord[];
  /** Stop emitting commands and drop pending work without touching the run. */
  dispose(): void;
}

/**
 * Validate and normalize demo options, naming the first invalid parameter.
 *
 * @param options Demo options to validate.
 * @param config Optional simulation configuration used for reachability checks.
 * @returns Frozen normalized options with every optional delay resolved.
 * @throws InvalidConfigError If any option is invalid or a level-1 miss is unreachable.
 */
export function validateDemoOptions(options: DemoOptions, config?: SimConfig): ResolvedDemoOptions {
  if (config !== undefined) {
    assertValidConfig(config);
  }

  if (!Number.isInteger(options.missAtLevel) || options.missAtLevel < 1) {
    throw new InvalidConfigError('missAtLevel', options.missAtLevel, 'must be a positive integer');
  }

  if (typeof options.loop !== 'boolean') {
    throw new InvalidConfigError('loop', options.loop, 'must be a boolean');
  }

  const startDelaySteps = options.startDelaySteps ?? DEFAULT_DEMO_START_DELAY_STEPS;
  if (!Number.isInteger(startDelaySteps) || startDelaySteps < 0) {
    throw new InvalidConfigError(
      'startDelaySteps',
      startDelaySteps,
      'must be a non-negative integer',
    );
  }

  const restartDelaySteps = options.restartDelaySteps ?? DEFAULT_DEMO_RESTART_DELAY_STEPS;
  if (!Number.isInteger(restartDelaySteps) || restartDelaySteps < 0) {
    throw new InvalidConfigError(
      'restartDelaySteps',
      restartDelaySteps,
      'must be a non-negative integer',
    );
  }

  if (config !== undefined && options.missAtLevel === 1) {
    const maxReachFromBase = Math.max(
      config.baseCenterXPx - config.travelMinX,
      config.travelMaxX - config.baseCenterXPx,
    );
    const requiredHalfSpan = (config.baseWidthPx + config.slabWidthPx) / 2;
    if (maxReachFromBase < requiredHalfSpan) {
      throw new InvalidConfigError(
        'missAtLevel',
        options.missAtLevel,
        'complete miss is geometrically unreachable at level 1 for the given simulation configuration',
      );
    }
  }

  return Object.freeze({
    missAtLevel: options.missAtLevel,
    loop: options.loop,
    startDelaySteps,
    restartDelaySteps,
  });
}

/** Parse a strict integer string, returning `null` when the text is not an integer. */
function parseStrictInteger(raw: string): number | null {
  if (!/^[+-]?\d+$/.test(raw)) {
    return null;
  }
  const parsed = Number(raw);
  return Number.isInteger(parsed) ? parsed : null;
}

/**
 * Parse Demo Mode launch flags from an Electron `argv` array.
 *
 * Unrelated flags (such as `--user-data-dir=...`) are ignored. `--demo` enables
 * Demo Mode and defaults `demoLoop` to the same value unless an explicit loop
 * flag is supplied.
 *
 * @param argv Process argument vector.
 * @param config Optional simulation configuration for option validation.
 * @returns Frozen launch options.
 * @throws InvalidConfigError If a demo flag has an invalid value or options are invalid.
 */
export function parseDemoLaunchOptions(argv: readonly string[], config?: SimConfig): LaunchOptions {
  let demo = false;
  let demoMissAt = DEFAULT_DEMO_MISS_AT_LEVEL;
  let explicitLoop: boolean | undefined;

  for (const rawArg of argv) {
    if (rawArg === '--demo') {
      demo = true;
      continue;
    }

    if (rawArg.startsWith('--demo=')) {
      const rawValue = rawArg.slice('--demo='.length);
      if (rawValue === 'true') {
        demo = true;
      } else if (rawValue === 'false') {
        demo = false;
      } else {
        throw new InvalidConfigError('--demo', rawValue, "must be a flag or 'true'/'false'");
      }
      continue;
    }

    if (rawArg === '--demo-miss-at') {
      throw new InvalidConfigError(
        '--demo-miss-at',
        rawArg,
        'must use --demo-miss-at=<positive integer>',
      );
    }

    if (rawArg.startsWith('--demo-miss-at=')) {
      const rawLevel = rawArg.slice('--demo-miss-at='.length);
      const parsedLevel = parseStrictInteger(rawLevel);
      if (parsedLevel === null || parsedLevel < 1) {
        throw new InvalidConfigError('--demo-miss-at', rawLevel, 'must be a positive integer');
      }
      demoMissAt = parsedLevel;
      continue;
    }

    if (rawArg === '--demo-loop') {
      explicitLoop = true;
      continue;
    }

    if (rawArg === '--no-demo-loop') {
      explicitLoop = false;
      continue;
    }

    if (rawArg.startsWith('--demo-loop=')) {
      const rawLoop = rawArg.slice('--demo-loop='.length);
      if (rawLoop === 'true') {
        explicitLoop = true;
      } else if (rawLoop === 'false') {
        explicitLoop = false;
      } else {
        throw new InvalidConfigError('--demo-loop', rawLoop, "must be 'true' or 'false'");
      }
      continue;
    }
  }

  const demoLoop = explicitLoop ?? demo;
  validateDemoOptions({ missAtLevel: demoMissAt, loop: demoLoop }, config);
  return Object.freeze({ demo, demoMissAt, demoLoop });
}

/**
 * Choose the deterministic target placement kind for a level.
 *
 * Schedule: ordinary slice at levels 1, 5, and 11; Perfect streaks otherwise;
 * an ordinary slice every fourth level from level 12; and a deliberate miss at
 * or beyond `missAtLevel`. Narrow supports switch to Perfect to preserve width.
 *
 * @param level Current run level (0-based tower height).
 * @param missAtLevel Level at which the demo deliberately misses.
 * @param supportWidth Width of the current support slab.
 * @returns The target placement kind.
 */
export function selectDemoTargetKind(
  level: number,
  missAtLevel: number,
  supportWidth: number,
): DemoTargetKind {
  if (level >= missAtLevel) {
    return 'miss';
  }
  if (supportWidth <= MIN_SAFE_WIDTH_FOR_ORDINARY_SLICE_PX) {
    return 'perfect';
  }
  if (level === 1 || level === 5 || level === 11) {
    return 'ordinary';
  }
  if (level >= 12 && level % 4 === 3) {
    return 'ordinary';
  }
  return 'perfect';
}

/**
 * Decide whether the active slab should be placed now for the target kind.
 *
 * @param targetKind Target placement kind for the current level.
 * @param support Stationary support slab (top of tower).
 * @param active Moving active slab.
 * @param config Validated simulation configuration.
 * @param stepsOnLevel Number of ticks spent on the current level.
 * @returns `true` when the geometry satisfies the target predicate.
 */
export function shouldPlaceNow(
  targetKind: DemoTargetKind,
  support: Slab,
  active: Slab,
  config: SimConfig,
  stepsOnLevel: number,
): boolean {
  const overlap = computeOverlap(support, active);
  const centerDelta = Math.abs(active.centerX - support.centerX);

  if (targetKind === 'miss') {
    return isMiss(overlap);
  }

  if (overlap.overlapWidth <= 0) {
    return false;
  }

  if (targetKind === 'perfect') {
    if (isPerfect(support, active, config)) {
      return true;
    }
    const travelSpan = config.travelMaxX - config.travelMinX;
    const safeSpeed = Math.max(active.speed, config.numericEpsilon);
    const maxSearchSteps = Math.ceil((2 * travelSpan) / safeSpeed) + 2;
    if (stepsOnLevel >= maxSearchSteps) {
      const closestThreshold = active.speed / 2 + config.numericEpsilon;
      return centerDelta <= closestThreshold;
    }
    return false;
  }

  const widthCappedOffset = Math.min(
    MAX_ORDINARY_SLICE_OFFSET_PX,
    support.width * MAX_ORDINARY_SLICE_WIDTH_FRACTION,
  );
  const minGuaranteedBandUpper = config.perfectTolerancePx + active.speed + config.numericEpsilon;
  const ordinaryUpperBound = Math.max(widthCappedOffset, minGuaranteedBandUpper);
  return centerDelta > config.perfectTolerancePx && centerDelta <= ordinaryUpperBound;
}

/**
 * Create a deterministic demo controller bound to one command client.
 *
 * @param options Command client, configuration, demo options, and optional hooks.
 * @returns A controller exposing `tick()`, `isActive()`, `getTimeline()`, and `dispose()`.
 * @throws InvalidConfigError If configuration or demo options are invalid.
 */
export function createDemoController(options: DemoControllerOptions): DemoController {
  const config: SimConfig = options.config ?? DEFAULT_SIM_CONFIG;
  assertValidConfig(config);
  const validatedOptions = validateDemoOptions(options.demoOptions, config);

  let active = true;
  let lastAttemptedPlaceStep: number | null = null;
  let lastObservedState: GameState | null = null;
  let ticksInCurrentState = 0;
  let trackedLevel: number | null = null;
  let stepsOnTrackedLevel = 0;
  let restartSentForStep: number | null = null;
  const timeline: DemoCommandRecord[] = [];

  const recordAndEmit = (
    command: GameCommand,
    snapshotBefore: RunState,
    targetKind: DemoTargetKind | null,
    expectedStep?: number,
  ): DemoCommandRecord => {
    const commandResult =
      expectedStep === undefined
        ? options.client.send(command)
        : options.client.send(command, expectedStep);

    const record: DemoCommandRecord =
      commandResult.reason === undefined
        ? {
            step: snapshotBefore.step,
            command,
            stateBefore: snapshotBefore.state,
            targetKind,
            accepted: commandResult.accepted,
          }
        : {
            step: snapshotBefore.step,
            command,
            stateBefore: snapshotBefore.state,
            targetKind,
            accepted: commandResult.accepted,
            reason: commandResult.reason,
          };
    timeline.push(record);
    options.onCommandSent?.(record);
    if (!commandResult.accepted && options.logger !== undefined) {
      options.logger.debug({
        event: 'demo-command-rejected',
        command,
        step: snapshotBefore.step,
        reason: commandResult.reason,
      });
    }
    return record;
  };

  const tick = (): DemoCommandRecord | null => {
    if (!active) {
      return null;
    }

    const snapshot = options.client.getSnapshot();

    if (snapshot.state !== lastObservedState) {
      lastObservedState = snapshot.state;
      ticksInCurrentState = 0;
      restartSentForStep = null;
      if (snapshot.state !== 'Playing') {
        trackedLevel = null;
        stepsOnTrackedLevel = 0;
      }
    } else {
      ticksInCurrentState += 1;
    }

    if (snapshot.state === 'Title') {
      if (ticksInCurrentState < validatedOptions.startDelaySteps) {
        return null;
      }
      return recordAndEmit('start', snapshot, null);
    }

    if (snapshot.state === 'Playing') {
      const support = snapshot.tower[snapshot.tower.length - 1];
      const activeSlab = snapshot.activeSlab;
      if (activeSlab === null || support === undefined) {
        return null;
      }
      if (lastAttemptedPlaceStep === snapshot.step) {
        return null;
      }

      if (trackedLevel !== snapshot.level) {
        trackedLevel = snapshot.level;
        stepsOnTrackedLevel = 0;
      } else {
        stepsOnTrackedLevel += 1;
      }

      const targetKind = selectDemoTargetKind(
        snapshot.level,
        validatedOptions.missAtLevel,
        support.width,
      );
      const readyToPlace = shouldPlaceNow(
        targetKind,
        support,
        activeSlab,
        config,
        stepsOnTrackedLevel,
      );
      if (!readyToPlace) {
        return null;
      }

      lastAttemptedPlaceStep = snapshot.step;
      return recordAndEmit('place', snapshot, targetKind, snapshot.step);
    }

    // Title and Playing returned above, so the only remaining state is GameOver.
    if (!validatedOptions.loop) {
      return null;
    }
    if (ticksInCurrentState < validatedOptions.restartDelaySteps) {
      return null;
    }
    if (restartSentForStep === snapshot.step) {
      return null;
    }
    restartSentForStep = snapshot.step;
    return recordAndEmit('restart', snapshot, null);
  };

  const isActive = (): boolean => active;

  const getTimeline = (): readonly DemoCommandRecord[] => Object.freeze([...timeline]);

  const dispose = (): void => {
    if (!active) {
      return;
    }
    active = false;
    lastAttemptedPlaceStep = null;
    lastObservedState = null;
    ticksInCurrentState = 0;
    trackedLevel = null;
    stepsOnTrackedLevel = 0;
    restartSentForStep = null;
  };

  return { tick, isActive, getTimeline, dispose };
}
