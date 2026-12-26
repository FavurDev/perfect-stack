/**
 * @fileoverview Renderer composition root: the single authoritative
 * `GameCommand` dispatcher, the shared normal/demo client contract, and the
 * guarded Electron renderer bootstrap.
 *
 * - {@link createCommandDispatcher} owns the authoritative `RunState` privately
 *   and delegates every gameplay transition to the pure simulation core
 *   (`startRun`, `place`, `restart`, `step`). Both the physical input path and a
 *   synthetic demo client created by {@link createCommandClient} go through the
 *   same `dispatch()` path, so identical legal, illegal, or duplicate commands
 *   receive identical acceptance/rejection results and neither can force score,
 *   width, combo, tower, or Game Over.
 * - Snapshots are deep-frozen copies (`Object.freeze`) so callers cannot mutate
 *   authoritative state.
 * - Demo-origin commands never write persistence and never overwrite normal
 *   player bests (ADR-008); only a normal-origin Game Over updates bests and
 *   invokes the injected `PersistencePortLike.save()`.
 * - {@link bootstrapRenderer} is invoked only when both `window` and `document`
 *   exist, so importing this module in Vitest's Node environment never touches
 *   DOM globals.
 */

import log from 'loglevel';

import {
  createDemoController,
  DEFAULT_DEMO_MISS_AT_LEVEL,
  validateDemoOptions,
} from './demo/demoController.js';
import type {
  DemoCommandRecord,
  DemoController,
  DemoOptions,
  LaunchOptions,
} from './demo/demoController.js';
import { createInputAdapter } from './input/input.js';
import type { KeyEventTarget, PointerEventTarget } from './input/input.js';
import type { Logger } from './logging.js';
import type { ShellBridgeApi } from './preload.js';
import { createMusicPlayer } from './audio/music.js';
import type { MusicPlayer } from './audio/music.js';
import { createSfxPlayer } from './audio/sfx.js';
import type { SfxPlayer } from './audio/sfx.js';
import { AssetLoadError } from './audio/types.js';
import type { AudioByteLoader, AudioSnapshot } from './audio/types.js';
import { createAuroraRenderer, createFixedStepClock } from './render/canvas.js';
import type {
  AuroraRenderer,
  AuroraRenderSnapshot,
  BestsView,
  ClockAdvanceResult,
  PresentationCanvas2DContextLike,
  PresentationCanvasElementLike,
} from './render/canvas.js';
import { loadSpriteAtlas, resolveDefaultResourceRoot } from './render/sprites.js';
import type {
  CanvasImageSourceLike,
  FontAssetLoader,
  FontManifestEntry,
  SpriteAtlas,
  SpriteImageLoader,
} from './render/sprites.js';
import {
  assertValidConfig,
  cameraOffsetFor,
  createRun,
  DEFAULT_SIM_CONFIG,
  place,
  restart,
  startRun,
  transitionForCommand,
} from './simulation/index.js';
import type {
  CosmeticOverhang,
  GameCommand,
  PersistedData,
  PlacementResult,
  RunState,
  SimConfig,
  Slab,
} from './simulation/index.js';

/** Origin of a command: normal physical play or a synthetic demo client. */
export type CommandOrigin = 'normal' | 'demo';

/** Deterministic rejection reasons returned by the dispatcher. */
export type CommandRejectionReason = 'wrong-state' | 'duplicate' | 'in-flight' | 'no-active-slab';

/** Context supplied with every dispatched command. */
export interface CommandContext {
  /** Selects normal persistence update vs demo no-write isolation. */
  readonly origin: CommandOrigin;
  /** Optional authoritative step the command was sampled at (stale/duplicate gate). */
  readonly expectedStep?: number;
}

/** Result of dispatching one command. */
export interface CommandResult {
  /** Whether the command was accepted by the FSM and placement gates. */
  readonly accepted: boolean;
  /** Deterministic rejection reason; omitted when accepted. */
  readonly reason?: CommandRejectionReason;
  /** Read-only authoritative snapshot after command evaluation. */
  readonly snapshot: RunState;
  /** Resolved placement result; present only for an accepted `place`. */
  readonly placement?: PlacementResult;
  /** Cosmetic overhang descriptors spawned by an accepted `place` (frozen copy). */
  readonly overhangs?: readonly CosmeticOverhang[];
}

/** Narrow persistence port injected by the composition root (Task 3 wiring). */
export interface PersistencePortLike {
  /** Load persisted bests; must return valid data (zero defaults on failure). */
  load(): PersistedData;
  /** Persist bests; returns `false` on write failure without throwing. */
  save(data: PersistedData): boolean;
}

/** Schema version accepted by the renderer persistence adapter (matches `PERSISTENCE_SCHEMA_VERSION`). */
const RENDERER_PERSISTENCE_SCHEMA_VERSION = 1;

/**
 * Safe zero defaults returned whenever persisted bests are missing, invalid, or
 * unreadable. Frozen so a caller cannot mutate the shared fallback.
 */
const ZERO_PERSISTED_DATA: PersistedData = Object.freeze({
  version: RENDERER_PERSISTENCE_SCHEMA_VERSION,
  bestScore: 0,
  bestCombo: 0,
});

/** Return `true` when `value` is a finite non-negative integer. */
function isNonNegativeInteger(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * Validate an untrusted persisted record against the schema-v1 contract.
 *
 * Inlined here (rather than imported from `src/persistence/bestScore.ts`)
 * because the renderer bundle must never pull in Node's `node:fs`; validation
 * is the only persistence logic the renderer needs.
 *
 * @param value Candidate record from the shell bridge or an injected port.
 * @returns `true` when `value` is a schema-v1 record with finite non-negative
 *   integer `bestScore` and `bestCombo` fields.
 */
function isValidRendererPersistedData(value: unknown): value is PersistedData {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  if (record['version'] !== RENDERER_PERSISTENCE_SCHEMA_VERSION) {
    return false;
  }
  if (!isNonNegativeInteger(record['bestScore'])) {
    return false;
  }
  if (!isNonNegativeInteger(record['bestCombo'])) {
    return false;
  }
  return true;
}

/**
 * Adapt the optional `window.shellBridge` into a fail-safe `PersistencePortLike`.
 *
 * A missing bridge, a malformed reply, or a throwing bridge call all degrade to
 * safe zero defaults (load) or `false` (save) without throwing to gameplay
 * (ADR-006, PER-001). At most one `PER-001` warning is emitted per operation
 * type so a persistently failing bridge cannot flood the log.
 *
 * @param shellBridge Optional preload bridge exposing synchronous persistence.
 * @param logger Structured logger for bounded `PER-001` diagnostics.
 * @returns A port whose `load()` never throws and whose `save()` never throws.
 */
export function createRendererPersistencePort(
  shellBridge: Pick<ShellBridgeApi, 'loadPersisted' | 'savePersisted'> | undefined,
  logger: Logger,
): PersistencePortLike {
  let loadWarningEmitted = false;
  let saveWarningEmitted = false;

  const load = (): PersistedData => {
    if (shellBridge === undefined) {
      return { ...ZERO_PERSISTED_DATA };
    }
    try {
      const loaded: unknown = shellBridge.loadPersisted();
      if (isValidRendererPersistedData(loaded)) {
        return {
          version: loaded.version,
          bestScore: loaded.bestScore,
          bestCombo: loaded.bestCombo,
        };
      }
      if (!loadWarningEmitted) {
        loadWarningEmitted = true;
        logger.warn({ code: 'PER-001', event: 'renderer-persistence-load-invalid' });
      }
      return { ...ZERO_PERSISTED_DATA };
    } catch (error: unknown) {
      if (!loadWarningEmitted) {
        loadWarningEmitted = true;
        logger.warn({
          code: 'PER-001',
          event: 'renderer-persistence-load-failed',
          error: String(error),
        });
      }
      return { ...ZERO_PERSISTED_DATA };
    }
  };

  const save = (data: PersistedData): boolean => {
    if (shellBridge === undefined) {
      return false;
    }
    try {
      const saved = shellBridge.savePersisted(data);
      if (!saved && !saveWarningEmitted) {
        saveWarningEmitted = true;
        logger.warn({ code: 'PER-001', event: 'renderer-persistence-save-failed' });
      }
      return saved;
    } catch (error: unknown) {
      if (!saveWarningEmitted) {
        saveWarningEmitted = true;
        logger.warn({
          code: 'PER-001',
          event: 'renderer-persistence-save-failed',
          error: String(error),
        });
      }
      return false;
    }
  };

  return { load, save };
}

/** Options for {@link createCommandDispatcher}. */
export interface DispatcherOptions {
  /** Finite integer run seed. */
  readonly seed: number;
  /** Simulation configuration; defaults to `DEFAULT_SIM_CONFIG`. */
  readonly config?: SimConfig;
  /** Structured logger for dispatcher diagnostics. */
  readonly logger: Logger;
  /** Optional persistence port; demo-origin commands never call `save()`. */
  readonly persistencePort?: PersistencePortLike;
  /** Called with the new mute state after an accepted `toggleMute`. */
  readonly onMuteChange?: (muted: boolean) => void;
  /** Called after an accepted `quit`. */
  readonly onQuit?: () => void;
  /**
   * Called `stepsExecuted` times per `advanceClock` call with the frozen
   * snapshot after the batch (the same final snapshot for multi-step frames).
   * Never called on `Title` or `GameOver` (zero steps run).
   */
  readonly onAfterStep?: (snapshot: RunState) => void;
}

/** Single authoritative command dispatcher contract. */
export interface CommandDispatcher {
  /** Dispatch one command through the shared acceptance/rejection path. */
  dispatch(command: GameCommand, context: CommandContext): CommandResult;
  /** Return a frozen read-only snapshot of the authoritative run state. */
  getSnapshot(): RunState;
  /** Return the frozen bests shown in the readout. */
  getBests(): BestsView;
  /** Current mute state. */
  isMuted(): boolean;
  /** Most recent resolved placement, or `null`. */
  getLastPlacement(): PlacementResult | null;
  /** Advance the bounded fixed-step clock and return the frozen snapshot. */
  advanceClock(frameDeltaMs: number): ClockAdvanceResult;
  /**
   * Register a listener invoked `stepsExecuted` times per `advanceClock` call
   * with the frozen snapshot after the batch (the same final snapshot for
   * multi-step frames).
   *
   * @param listener Callback receiving the frozen snapshot after the batch.
   * @returns An unsubscribe function that removes the listener.
   */
  onStep(listener: (snapshot: RunState) => void): () => void;
  /** Stop accepting commands and reset the clock. */
  dispose(): void;
}

/** Shared client wrapper bound to one dispatcher and one origin. */
export interface CommandClient {
  /** Origin this client dispatches with. */
  readonly origin: CommandOrigin;
  /** Send a command through the shared dispatcher. */
  send(command: GameCommand, expectedStep?: number): CommandResult;
  /** Read the current frozen snapshot. */
  getSnapshot(): RunState;
}

const VALID_COMMANDS: ReadonlySet<string> = new Set<GameCommand>([
  'start',
  'place',
  'restart',
  'toggleMute',
  'quit',
]);

/** Deep-freeze a copy of the authoritative run state so callers cannot mutate it. */
function freezeSnapshot(state: RunState): RunState {
  const frozenTower: readonly Slab[] = Object.freeze(
    state.tower.map((slab) => Object.freeze({ ...slab })),
  );
  const frozenActive: Slab | null =
    state.activeSlab === null ? null : Object.freeze({ ...state.activeSlab });
  const frozenPlacementSteps: readonly number[] = Object.freeze([...state.placementSteps]);
  return Object.freeze({
    seed: state.seed,
    step: state.step,
    score: state.score,
    combo: state.combo,
    bestCombo: state.bestCombo,
    level: state.level,
    tower: frozenTower,
    activeSlab: frozenActive,
    state: state.state,
    placementSteps: frozenPlacementSteps,
  });
}

/**
 * Create the single composition-root command dispatcher.
 *
 * @param options Seed, configuration, logger, optional persistence port, and shell callbacks.
 * @returns A dispatcher exposing `dispatch()`, snapshot/bests accessors, `advanceClock()`, and `dispose()`.
 * @throws InvalidConfigError If `config` is invalid.
 * @throws InvalidNumericStateError If `seed` is non-finite.
 */
export function createCommandDispatcher(options: DispatcherOptions): CommandDispatcher {
  const config: SimConfig = options.config ?? DEFAULT_SIM_CONFIG;
  assertValidConfig(config);
  let currentState: RunState = createRun(options.seed, config);
  const clock = createFixedStepClock();

  let bests: PersistedData = { ...ZERO_PERSISTED_DATA };
  if (options.persistencePort !== undefined) {
    try {
      const loaded: unknown = options.persistencePort.load();
      if (isValidRendererPersistedData(loaded)) {
        bests = {
          version: loaded.version,
          bestScore: loaded.bestScore,
          bestCombo: loaded.bestCombo,
        };
      } else {
        options.logger.warn({ code: 'PER-001', event: 'persistence-load-invalid' });
      }
    } catch (error: unknown) {
      options.logger.warn({
        code: 'PER-001',
        event: 'persistence-load-failed',
        error: String(error),
      });
    }
  }

  let muted = false;
  let lastPlacement: PlacementResult | null = null;
  let inFlight = false;
  let disposed = false;
  let saveWarningEmitted = false;
  // True once any accepted demo-origin command touched the current run. Only a
  // fresh normal-origin start/restart resets it, so a demo-touched run finished
  // manually still never writes normal-player bests (ADR-008).
  let runTouchedByDemo = false;
  const stepListeners = new Set<(snapshot: RunState) => void>();

  const getSnapshot = (): RunState => freezeSnapshot(currentState);

  const getBests = (): BestsView =>
    Object.freeze({ bestScore: bests.bestScore, bestCombo: bests.bestCombo });

  const dispatch = (command: GameCommand, context: CommandContext): CommandResult => {
    if (disposed) {
      return { accepted: false, reason: 'wrong-state', snapshot: getSnapshot() };
    }

    if (!VALID_COMMANDS.has(command)) {
      return { accepted: false, reason: 'wrong-state', snapshot: getSnapshot() };
    }

    const transition = transitionForCommand(currentState.state, command);

    switch (command) {
      case 'start': {
        if (!transition.accepted) {
          return { accepted: false, reason: 'wrong-state', snapshot: getSnapshot() };
        }
        currentState = startRun(currentState, config);
        lastPlacement = null;
        clock.reset();
        runTouchedByDemo = context.origin === 'demo';
        return { accepted: true, snapshot: getSnapshot() };
      }

      case 'place': {
        if (!transition.accepted) {
          return { accepted: false, reason: 'wrong-state', snapshot: getSnapshot() };
        }
        const gateOptions =
          context.expectedStep === undefined
            ? inFlight
              ? { inFlight: true }
              : undefined
            : inFlight
              ? { inFlight: true, expectedStep: context.expectedStep }
              : { expectedStep: context.expectedStep };
        inFlight = true;
        try {
          const outcome = place(currentState, config, gateOptions);
          if (outcome.result.kind === 'noop') {
            return { accepted: false, reason: outcome.result.reason, snapshot: getSnapshot() };
          }
          currentState = outcome.state;
          lastPlacement = outcome.result;
          if (context.origin === 'demo') {
            runTouchedByDemo = true;
          }
          if (
            currentState.state === 'GameOver' &&
            context.origin === 'normal' &&
            !runTouchedByDemo
          ) {
            const nextBestScore = Math.max(bests.bestScore, currentState.score);
            const nextBestCombo = Math.max(bests.bestCombo, currentState.bestCombo);
            if (nextBestScore > bests.bestScore || nextBestCombo > bests.bestCombo) {
              bests = {
                version: RENDERER_PERSISTENCE_SCHEMA_VERSION,
                bestScore: nextBestScore,
                bestCombo: nextBestCombo,
              };
              if (options.persistencePort !== undefined) {
                // PER-001: a failed or throwing save is absorbed so Game Over and
                // restart stay unblocked; at most one warning per dispatcher.
                try {
                  const saved = options.persistencePort.save({
                    version: RENDERER_PERSISTENCE_SCHEMA_VERSION,
                    bestScore: nextBestScore,
                    bestCombo: nextBestCombo,
                  });
                  if (!saved && !saveWarningEmitted) {
                    saveWarningEmitted = true;
                    options.logger.warn({ code: 'PER-001', event: 'persistence-save-failed' });
                  }
                } catch (error: unknown) {
                  if (!saveWarningEmitted) {
                    saveWarningEmitted = true;
                    options.logger.warn({
                      code: 'PER-001',
                      event: 'persistence-save-failed',
                      error: String(error),
                    });
                  }
                }
              }
            }
          }
          const frozenOverhangs: readonly CosmeticOverhang[] = Object.freeze(
            outcome.overhangs.map((overhang) => Object.freeze({ ...overhang })),
          );
          return {
            accepted: true,
            snapshot: getSnapshot(),
            placement: outcome.result,
            overhangs: frozenOverhangs,
          };
        } finally {
          inFlight = false;
        }
      }

      case 'restart': {
        if (!transition.accepted) {
          return { accepted: false, reason: 'wrong-state', snapshot: getSnapshot() };
        }
        currentState = restart(currentState, config);
        lastPlacement = null;
        clock.reset();
        runTouchedByDemo = context.origin === 'demo';
        return { accepted: true, snapshot: getSnapshot() };
      }

      case 'toggleMute': {
        muted = !muted;
        options.onMuteChange?.(muted);
        return { accepted: true, snapshot: getSnapshot() };
      }

      case 'quit': {
        options.onQuit?.();
        return { accepted: true, snapshot: getSnapshot() };
      }
    }
  };

  const advanceClock = (frameDeltaMs: number): ClockAdvanceResult => {
    if (disposed) {
      return { state: getSnapshot(), stepsExecuted: 0, interpolationAlpha: 0, droppedMs: 0 };
    }
    const result = clock.advance(frameDeltaMs, currentState, config);
    currentState = result.state;
    if (result.stepsExecuted > 0) {
      // The fixed-step clock executes steps internally; notify once per executed
      // step so the demo controller can observe each step deterministically.
      for (let stepIndex = 0; stepIndex < result.stepsExecuted; stepIndex += 1) {
        const snapshot = getSnapshot();
        options.onAfterStep?.(snapshot);
        for (const listener of [...stepListeners]) {
          listener(snapshot);
        }
      }
    }
    return {
      state: getSnapshot(),
      stepsExecuted: result.stepsExecuted,
      interpolationAlpha: result.interpolationAlpha,
      droppedMs: result.droppedMs,
    };
  };

  const onStep = (listener: (snapshot: RunState) => void): (() => void) => {
    stepListeners.add(listener);
    return (): void => {
      stepListeners.delete(listener);
    };
  };

  const dispose = (): void => {
    disposed = true;
    stepListeners.clear();
    clock.reset();
  };

  return {
    dispatch,
    getSnapshot,
    getBests,
    isMuted: (): boolean => muted,
    getLastPlacement: (): PlacementResult | null => lastPlacement,
    advanceClock,
    onStep,
    dispose,
  };
}

/**
 * Create a client bound to one dispatcher and one origin.
 *
 * @param dispatcher Shared authoritative dispatcher.
 * @param origin `'normal'` for physical play or `'demo'` for a synthetic demo client.
 * @returns A client exposing `origin`, `send()`, and `getSnapshot()`.
 */
export function createCommandClient(
  dispatcher: CommandDispatcher,
  origin: CommandOrigin,
): CommandClient {
  return {
    origin,
    send: (command: GameCommand, expectedStep?: number): CommandResult =>
      expectedStep === undefined
        ? dispatcher.dispatch(command, { origin })
        : dispatcher.dispatch(command, { origin, expectedStep }),
    getSnapshot: (): RunState => dispatcher.getSnapshot(),
  };
}

/** Options for {@link createDemoLifecycleManager}. */
export interface DemoLifecycleManagerOptions {
  /** Shared authoritative dispatcher the demo client routes through. */
  readonly dispatcher: CommandDispatcher;
  /** Simulation configuration; defaults to `DEFAULT_SIM_CONFIG`. */
  readonly config?: SimConfig;
  /** Demo scheduling options validated eagerly at creation. */
  readonly demoOptions: DemoOptions;
  /** Optional structured logger for lifecycle diagnostics. */
  readonly logger?: Logger;
  /** Optional observer invoked once per emitted demo command record. */
  readonly onCommandSent?: (record: DemoCommandRecord) => void;
}

/** Handle returned by {@link createDemoLifecycleManager}. */
export interface DemoLifecycleManager {
  /** Whether a demo controller is currently enabled and active. */
  isEnabled(): boolean;
  /** Enable Demo Mode; returns `false` when already enabled or disposed. */
  enable(): boolean;
  /** Disable Demo Mode and drop pending work without touching the run. */
  disable(): boolean;
  /** Toggle Demo Mode; returns the new enabled state. */
  toggle(): boolean;
  /** Tick the active demo controller, or `null` when disabled. */
  tick(): DemoCommandRecord | null;
  /** Permanently disable and drop the controller. Safe to call repeatedly. */
  dispose(): void;
}

/**
 * Create a lifecycle manager that enables, disables, and disposes a demo
 * controller over the shared dispatcher without timers or extra listeners.
 *
 * @param options Dispatcher, configuration, demo options, and optional hooks.
 * @returns A manager exposing `isEnabled()`, `enable()`, `disable()`, `toggle()`, `tick()`, and `dispose()`.
 * @throws InvalidConfigError If configuration or demo options are invalid.
 */
export function createDemoLifecycleManager(
  options: DemoLifecycleManagerOptions,
): DemoLifecycleManager {
  const config: SimConfig = options.config ?? DEFAULT_SIM_CONFIG;
  assertValidConfig(config);
  const validatedOptions = validateDemoOptions(options.demoOptions, config);

  let activeController: DemoController | null = null;
  let unsubscribeStep: (() => void) | null = null;
  let disposed = false;

  const isEnabled = (): boolean => activeController !== null && activeController.isActive();

  const enable = (): boolean => {
    if (disposed || isEnabled()) {
      return false;
    }
    const demoClient = createCommandClient(options.dispatcher, 'demo');
    activeController = createDemoController({
      client: demoClient,
      config,
      demoOptions: validatedOptions,
      ...(options.logger === undefined ? {} : { logger: options.logger }),
      ...(options.onCommandSent === undefined ? {} : { onCommandSent: options.onCommandSent }),
    });
    // Tick the demo once per executed fixed step so it observes every step
    // deterministically without timers or extra listeners on the window.
    unsubscribeStep = options.dispatcher.onStep(() => {
      activeController?.tick();
    });
    options.logger?.info({
      event: 'demo-enabled',
      missAtLevel: validatedOptions.missAtLevel,
      loop: validatedOptions.loop,
    });
    return true;
  };

  const disable = (): boolean => {
    if (activeController === null) {
      return false;
    }
    unsubscribeStep?.();
    unsubscribeStep = null;
    activeController.dispose();
    activeController = null;
    options.logger?.info({ event: 'demo-disabled' });
    return true;
  };

  const toggle = (): boolean => {
    if (isEnabled()) {
      disable();
      return false;
    }
    enable();
    return true;
  };

  const tick = (): DemoCommandRecord | null => {
    if (activeController === null) {
      return null;
    }
    return activeController.tick();
  };

  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    disable();
  };

  return { isEnabled, enable, disable, toggle, tick, dispose };
}

/** Options for {@link createPresentationSession}. */
export interface PresentationSessionOptions {
  /** Shared authoritative dispatcher. */
  readonly dispatcher: CommandDispatcher;
  /** Aurora Slate renderer receiving placement and transition events. */
  readonly renderer: AuroraRenderer;
  /** Narrow SFX port (Task 3). */
  readonly sfxPlayer: SfxPlayer;
  /** Narrow music port (Task 3). */
  readonly musicPlayer: MusicPlayer;
  /** Structured logger for absorbed audio callback errors. */
  readonly logger: Logger;
  /** Simulation configuration; defaults to `DEFAULT_SIM_CONFIG`. */
  readonly config?: SimConfig;
}

/** Presentation session bridging command outcomes to renderer and audio ports. */
export interface PresentationSession {
  /** Route one dispatched command result to the renderer and audio ports. */
  handleCommandResult(command: GameCommand, prevState: RunState, result: CommandResult): void;
  /** Dispose the renderer and both audio ports; idempotent. */
  dispose(): void;
}

/**
 * Create a presentation session that routes accepted command results to the
 * Aurora renderer and the narrow audio ports.
 *
 * Every audio call is isolated in a try/catch so a throwing adapter can never
 * abort rendering or mutate authoritative state.
 *
 * @param options Dispatcher, renderer, audio ports, logger, and optional config.
 * @returns A {@link PresentationSession}.
 */
export function createPresentationSession(
  options: PresentationSessionOptions,
): PresentationSession {
  const config: SimConfig = options.config ?? DEFAULT_SIM_CONFIG;
  let disposed = false;
  let previousBestScore = options.dispatcher.getBests().bestScore;
  let previousBestCombo = options.dispatcher.getBests().bestCombo;

  const safeAudio = (action: string, fn: () => void): void => {
    try {
      fn();
    } catch (error: unknown) {
      options.logger.warn({
        event: 'audio-callback-error',
        action,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const buildAudioSnapshot = (state: RunState): AudioSnapshot => ({
    state: state.state,
    level: state.level,
    combo: state.combo,
  });

  const handleCommandResult = (
    command: GameCommand,
    prevState: RunState,
    result: CommandResult,
  ): void => {
    if (disposed || !result.accepted) {
      return;
    }
    const nextState = result.snapshot;

    if (command === 'start') {
      previousBestScore = options.dispatcher.getBests().bestScore;
      previousBestCombo = options.dispatcher.getBests().bestCombo;
      options.renderer.reset();
      options.renderer.onStateTransition(prevState.state, nextState.state, false);
      safeAudio('sfx-start', () => {
        options.sfxPlayer.play('uiStart');
      });
      safeAudio('music-sync', () => {
        options.musicPlayer.update(buildAudioSnapshot(nextState));
      });
      return;
    }

    if (command === 'restart') {
      previousBestScore = options.dispatcher.getBests().bestScore;
      previousBestCombo = options.dispatcher.getBests().bestCombo;
      options.renderer.reset();
      options.renderer.onStateTransition(prevState.state, nextState.state, false);
      safeAudio('sfx-restart', () => {
        options.sfxPlayer.play('uiRestart');
      });
      safeAudio('music-sync', () => {
        options.musicPlayer.update(buildAudioSnapshot(nextState));
      });
      return;
    }

    if (command === 'toggleMute') {
      const muted = options.dispatcher.isMuted();
      safeAudio('sfx-mute', () => {
        options.sfxPlayer.setMuted(muted);
      });
      safeAudio('music-mute', () => {
        options.musicPlayer.setMuted(muted);
      });
      safeAudio('sfx-mute-toggle', () => {
        options.sfxPlayer.play('muteToggle');
      });
      return;
    }

    if (command === 'place' && result.placement !== undefined) {
      const placement = result.placement;
      const anchorSlab =
        placement.kind === 'miss'
          ? prevState.activeSlab
          : (nextState.tower[nextState.tower.length - 1] ?? null);
      const overhangs = result.overhangs ?? [];
      const camOffset = cameraOffsetFor(nextState.level, config);
      options.renderer.onPlacement(placement, anchorSlab, overhangs, camOffset, config);

      if (placement.kind === 'perfect') {
        safeAudio('sfx-perfect', () => {
          options.sfxPlayer.play('perfect');
        });
      } else if (placement.kind === 'success') {
        if (placement.overhangWidth > 0) {
          safeAudio('sfx-slice', () => {
            options.sfxPlayer.play('slice');
          });
          if (overhangs.length > 0) {
            safeAudio('sfx-overhang', () => {
              options.sfxPlayer.play('overhangFall');
            });
          }
        } else {
          safeAudio('sfx-placement', () => {
            options.sfxPlayer.play('placement');
          });
        }
      } else {
        // PlacementResult.kind is a closed union of perfect | success | miss.
        safeAudio('sfx-miss', () => {
          options.sfxPlayer.play('miss');
        });
        safeAudio('sfx-gameover', () => {
          options.sfxPlayer.play('gameOver');
        });
        const isNewBest =
          nextState.score > previousBestScore || nextState.bestCombo > previousBestCombo;
        options.renderer.onStateTransition(prevState.state, nextState.state, isNewBest);
      }

      if (placement.milestoneFired) {
        safeAudio('sfx-milestone', () => {
          options.sfxPlayer.play('comboMilestone');
        });
      }
      safeAudio('music-sync', () => {
        options.musicPlayer.update(buildAudioSnapshot(nextState));
      });
    }
  };

  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    options.renderer.dispose();
    safeAudio('sfx-dispose', () => {
      options.sfxPlayer.dispose();
    });
    safeAudio('music-dispose', () => {
      options.musicPlayer.dispose();
    });
  };

  return { handleCommandResult, dispose };
}

const loglevelLogger = log.getLogger('perfect-stack-renderer');
loglevelLogger.setLevel('info');

const rendererLogger: Logger = {
  debug: (context, message) => {
    loglevelLogger.debug(context, message ?? '');
  },
  info: (context, message) => {
    loglevelLogger.info(context, message ?? '');
  },
  warn: (context, message) => {
    loglevelLogger.warn(context, message ?? '');
  },
  error: (context, message) => {
    loglevelLogger.error(context, message ?? '');
  },
};

/** Safe default launch options used when the shell bridge is absent or invalid. */
const DEFAULT_LAUNCH_OPTIONS: LaunchOptions = Object.freeze({
  demo: false,
  demoMissAt: DEFAULT_DEMO_MISS_AT_LEVEL,
  demoLoop: false,
});

/**
 * Read validated launch options from the optional preload bridge.
 *
 * @param shellBridge Optional preload bridge exposing `getLaunchOptions()`.
 * @returns Validated launch options, or safe defaults when unavailable.
 */
function readLaunchOptions(
  shellBridge: Pick<ShellBridgeApi, 'getLaunchOptions'> | undefined,
): LaunchOptions {
  if (shellBridge === undefined || shellBridge.getLaunchOptions === undefined) {
    return DEFAULT_LAUNCH_OPTIONS;
  }
  try {
    const raw: unknown = shellBridge.getLaunchOptions();
    if (typeof raw !== 'object' || raw === null) {
      return DEFAULT_LAUNCH_OPTIONS;
    }
    const record = raw as Record<string, unknown>;
    const demo = record['demo'];
    const demoMissAt = record['demoMissAt'];
    const demoLoop = record['demoLoop'];
    if (
      typeof demo === 'boolean' &&
      typeof demoMissAt === 'number' &&
      Number.isInteger(demoMissAt) &&
      demoMissAt >= 1 &&
      typeof demoLoop === 'boolean'
    ) {
      return { demo, demoMissAt, demoLoop };
    }
    return DEFAULT_LAUNCH_OPTIONS;
  } catch {
    return DEFAULT_LAUNCH_OPTIONS;
  }
}

/** Render plain recoverable error text into the document body (no raw stack trace). */
function renderRecoverableError(): void {
  const message = document.createElement('p');
  message.textContent = 'Perfect Stack could not initialize its renderer. Restart the application.';
  message.style.color = '#E2E8F0';
  message.style.font = '14px Consolas, monospace';
  message.style.padding = '24px';
  document.body.replaceChildren(message);
}

/**
 * Adapt a real `HTMLCanvasElement` to the structural presentation canvas seam.
 */
function adaptPresentationCanvasElement(canvas: HTMLCanvasElement): PresentationCanvasElementLike {
  return {
    get width(): number {
      return canvas.width;
    },
    set width(value: number) {
      canvas.width = value;
    },
    get height(): number {
      return canvas.height;
    },
    set height(value: number) {
      canvas.height = value;
    },
    style: canvas.style,
    // IMPLEMENTATION DECISION: narrow the real CanvasRenderingContext2D to the
    // structural presentation seam at this single composition-root boundary.
    // Rationale: the seam types `drawImage` with the structural
    // `CanvasImageSourceLike`, which the DOM overload does not accept directly.
    // Alternatives: widening the seam to DOM types (rejected: breaks headless fakes).
    getContext: (contextId: '2d'): PresentationCanvas2DContextLike | null =>
      canvas.getContext(contextId) as unknown as PresentationCanvas2DContextLike | null,
  };
}

/** Browser image loader for the sprite atlas (resolves one manifest URL). */
function createBrowserImageLoader(): SpriteImageLoader {
  return (resolvedPath: string): Promise<CanvasImageSourceLike> =>
    new Promise<CanvasImageSourceLike>((resolve, reject) => {
      const image = new Image();
      image.onload = (): void => {
        resolve(image);
      };
      image.onerror = (): void => {
        reject(new Error(`failed to load image ${resolvedPath}`));
      };
      image.src = resolvedPath;
    });
}

/** Browser font loader registering each bundled Space Grotesk weight. */
function createBrowserFontLoader(): FontAssetLoader {
  return async (entry: FontManifestEntry, resolvedPath: string): Promise<void> => {
    const face = new FontFace('Space Grotesk', `url(${resolvedPath})`, {
      weight: String(entry.weight),
    });
    await face.load();
    document.fonts.add(face);
  };
}

/** Resolve an audio manifest path against the injected resource root. */
function resolveAudioAssetUrl(resourceRoot: string, assetPath: string): string {
  const normalizedRoot = resourceRoot.replace(/\/+$/, '');
  const marker = 'assets/';
  const markerIndex = assetPath.lastIndexOf(marker);
  const relative = markerIndex >= 0 ? assetPath.slice(markerIndex + marker.length) : assetPath;
  return `${normalizedRoot}/${relative}`;
}

/** Fetch-based byte loader for the audio adapters. */
function createFetchByteLoader(resourceRoot: string): AudioByteLoader {
  return async (assetPath: string): Promise<ArrayBuffer> => {
    const url = resolveAudioAssetUrl(resourceRoot, assetPath);
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`failed to fetch ${url}: ${String(response.status)}`);
    }
    return response.arrayBuffer();
  };
}

/** Paint a visible, fail-visible asset error notice on the canvas. */
function paintAssetErrorNotice(canvas: HTMLCanvasElement, error: AssetLoadError): void {
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    return;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0B1026';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FF5C7A';
  ctx.font = "700 24px 'Space Grotesk', sans-serif";
  ctx.fillText('ASSET LOAD FAILED', canvas.width / 2, canvas.height / 2 - 24);
  ctx.fillStyle = '#F2F6FF';
  ctx.font = "500 16px 'Space Grotesk', sans-serif";
  ctx.fillText(`Missing asset: ${error.asset}`, canvas.width / 2, canvas.height / 2 + 16);
}

/** Minimal DOM event-target surface satisfied by `Window` and `HTMLCanvasElement`. */
interface DomEventTargetLike {
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
}

/**
 * Adapt a real DOM event target to the narrow structural input-adapter targets.
 *
 * IMPLEMENTATION DECISION: the input adapter types its listener as
 * `(event: never) => void` so in-memory test fakes and real DOM targets are both
 * assignable at the adapter boundary. Real DOM `addEventListener` overloads are
 * not structurally compatible with that signature, so this wrapper narrows the
 * listener to `EventListener` at the single composition-root seam.
 * Alternatives: widening the adapter listener type (rejected: breaks the
 * headless fake targets in `tests/input.test.ts`).
 */
function adaptEventTarget(target: DomEventTargetLike): KeyEventTarget & PointerEventTarget {
  return {
    addEventListener: (type: string, listener: (event: never) => void): void => {
      target.addEventListener(type, listener as EventListener);
    },
    removeEventListener: (type: string, listener: (event: never) => void): void => {
      target.removeEventListener(type, listener as EventListener);
    },
  };
}

/**
 * Browser bootstrap: wire the dispatcher, first-light renderer, fixed-step
 * clock, and physical input adapter to the real window and canvas.
 *
 * Only invoked when `window` and `document` exist (see the guard at the bottom
 * of this module), so headless Node imports never touch DOM globals.
 */
export function bootstrapRenderer(): void {
  const canvas = document.getElementById('spike-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    rendererLogger.error({ event: 'canvas-missing' });
    renderRecoverableError();
    return;
  }

  const resourceRoot = resolveDefaultResourceRoot(window.location.href);
  const debugEnabled = new URLSearchParams(window.location.search).get('debug') === '1';

  void (async (): Promise<void> => {
    let atlas: SpriteAtlas;
    try {
      atlas = await loadSpriteAtlas({
        resourceRoot,
        imageLoader: createBrowserImageLoader(),
        fontLoader: createBrowserFontLoader(),
      });
    } catch (error: unknown) {
      if (error instanceof AssetLoadError) {
        rendererLogger.error({
          code: error.code,
          event: 'asset-load-failed',
          asset: error.asset,
          detail: error.detail,
        });
        paintAssetErrorNotice(canvas, error);
        return;
      }
      rendererLogger.error({ event: 'renderer-init-failed', error: String(error) });
      renderRecoverableError();
      return;
    }

    try {
      const persistencePort = createRendererPersistencePort(window.shellBridge, rendererLogger);
      const launchOptions: LaunchOptions = readLaunchOptions(window.shellBridge);
      const dispatcher = createCommandDispatcher({
        seed: 1,
        config: DEFAULT_SIM_CONFIG,
        logger: rendererLogger,
        persistencePort,
        onQuit: () => {
          window.shellBridge?.requestQuit();
        },
        onMuteChange: (muted) => {
          window.shellBridge?.reportMuteChanged(muted);
        },
        onAfterStep: () => {
          demoManager.tick();
        },
      });
      const auroraRenderer = createAuroraRenderer({
        canvas: adaptPresentationCanvasElement(canvas),
        atlas,
        logger: rendererLogger,
        devicePixelRatio: window.devicePixelRatio || 1,
        debugEnabled,
      });
      const loadBytes = createFetchByteLoader(resourceRoot);
      const sfxPlayer = createSfxPlayer({ logger: rendererLogger, loadBytes });
      const musicPlayer = createMusicPlayer({ logger: rendererLogger, loadBytes });
      const session = createPresentationSession({
        dispatcher,
        renderer: auroraRenderer,
        sfxPlayer,
        musicPlayer,
        logger: rendererLogger,
        config: DEFAULT_SIM_CONFIG,
      });
      void sfxPlayer.init();
      void musicPlayer.init();

      // Route demo-origin command results through the same presentation session.
      const demoDispatcher: CommandDispatcher = {
        ...dispatcher,
        dispatch: (command, context) => {
          const prevState = dispatcher.getSnapshot();
          const result = dispatcher.dispatch(command, context);
          session.handleCommandResult(command, prevState, result);
          return result;
        },
      };
      const demoManager: DemoLifecycleManager = createDemoLifecycleManager({
        dispatcher: demoDispatcher,
        config: DEFAULT_SIM_CONFIG,
        demoOptions: {
          missAtLevel: launchOptions.demoMissAt,
          loop: launchOptions.demoLoop,
          startDelaySteps: 18,
          restartDelaySteps: 90,
        },
        logger: rendererLogger,
      });
      if (launchOptions.demo) {
        demoManager.enable();
      }
      const normalClient = createCommandClient(dispatcher, 'normal');
      const input = createInputAdapter({
        windowTarget: adaptEventTarget(window),
        canvasTarget: adaptEventTarget(canvas),
        logger: rendererLogger,
        getState: () => normalClient.getSnapshot().state,
        onCommand: (command) => {
          const prevState = dispatcher.getSnapshot();
          const result = normalClient.send(command);
          session.handleCommandResult(command, prevState, result);
        },
        onToggleDemo: () => {
          demoManager.toggle();
        },
      });

      let rafId: number | null = null;
      let lastTimestampMs: number | null = null;
      let stopped = false;

      const renderCurrent = (interpolationAlpha: number, frameDeltaMs: number): void => {
        const snapshot: AuroraRenderSnapshot = {
          runState: dispatcher.getSnapshot(),
          interpolationAlpha,
          bests: dispatcher.getBests(),
          muted: dispatcher.isMuted(),
          lastPlacement: dispatcher.getLastPlacement(),
          config: DEFAULT_SIM_CONFIG,
          demoActive: demoManager.isEnabled(),
        };
        auroraRenderer.render(snapshot, frameDeltaMs);
      };

      const tick = (nowMs: number): void => {
        if (stopped) {
          return;
        }
        try {
          const frameDeltaMs = lastTimestampMs === null ? 0 : Math.max(0, nowMs - lastTimestampMs);
          lastTimestampMs = nowMs;
          const clockResult = dispatcher.advanceClock(frameDeltaMs);
          // Title and GameOver execute zero simulation steps, so tick the demo once
          // per frame there to drive start/restart delays deterministically.
          if (clockResult.stepsExecuted === 0) {
            demoManager.tick();
          }
          renderCurrent(clockResult.interpolationAlpha, frameDeltaMs);
          rafId = window.requestAnimationFrame(tick);
        } catch (error) {
          stopped = true;
          rendererLogger.error({ event: 'renderer-frame-failed', error: String(error) });
          renderRecoverableError();
        }
      };

      // Paint the initial Title frame immediately so ready-to-show displays the real scene.
      renderCurrent(0, 0);
      rafId = window.requestAnimationFrame(tick);

      window.addEventListener('beforeunload', () => {
        stopped = true;
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
        }
        demoManager.dispose();
        input.dispose();
        session.dispose();
        atlas.dispose();
        dispatcher.dispose();
      });
    } catch (error) {
      rendererLogger.error({ event: 'renderer-init-failed', error: String(error) });
      renderRecoverableError();
    }
  })();
}

// Guard auto-bootstrap so headless Node Vitest imports do not access DOM globals.
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  bootstrapRenderer();
}
