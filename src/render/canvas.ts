/**
 * @fileoverview Bounded fixed-step clock and first-light Canvas 2D renderer.
 *
 * Two headless-testable adapters live here:
 *
 * - {@link createFixedStepClock} converts arbitrary wall-clock frame deltas into
 *   a bounded number of fixed `simTimestepMs` simulation steps. It validates the
 *   configuration, rejects negative or non-finite deltas before mutating any
 *   state, clamps large deltas to `maxFrameDeltaMs`, caps catch-up at
 *   `maxCatchupSteps`, reports every discarded millisecond in `droppedMs`, and
 *   exposes a presentation-only `interpolationAlpha` in `[0, 1)`. Render delta
 *   is never used as gameplay delta.
 * - {@link renderFirstLightFrame} / {@link createFirstLightRenderer} draw the
 *   authoritative tower/base, the active moving slab, a readable state/bests
 *   readout, and Title/GameOver prompts from a read-only snapshot. Final
 *   sprites, particles, full screens, and audio are out of scope (Milestone 3).
 *
 * The module has no DOM global dependency at import time: canvas and context
 * are narrow structural interfaces so Vitest runs the clock and renderer in
 * Node with recording fakes.
 */

import type { Logger } from '../logging.js';
import {
  assertValidConfig,
  cameraOffsetFor,
  DEFAULT_SIM_CONFIG,
  InvalidNumericStateError,
  PROMPT_BASELINE_Y_PX,
  step,
  WINDOW_HEIGHT_PX,
  WINDOW_WIDTH_PX,
  worldToScreen,
} from '../simulation/index.js';
import type { PlacementResult, RunState, SimConfig, Slab } from '../simulation/index.js';

/** Result of advancing the fixed-step clock by one rendered frame. */
export interface ClockAdvanceResult {
  /** Authoritative run state after the bounded fixed steps. */
  readonly state: RunState;
  /** Exact number of `step()` calls executed in this frame (`0..maxCatchupSteps`). */
  readonly stepsExecuted: number;
  /** Presentation-only fractional remainder `accumulatorMs / simTimestepMs` in `[0, 1)`. */
  readonly interpolationAlpha: number;
  /** Total wall time discarded by frame clamping or the catch-up cap. */
  readonly droppedMs: number;
}

/** Bounded fixed-step accumulator clock contract. */
export interface FixedStepClock {
  /**
   * Advance the accumulator by one frame delta and execute bounded fixed steps.
   *
   * @param frameDeltaMs Wall-clock delta in milliseconds; must be finite and non-negative.
   * @param state Authoritative run state to advance.
   * @param config Simulation configuration; defaults to `DEFAULT_SIM_CONFIG`.
   * @returns The advanced state, executed step count, interpolation alpha, and dropped time.
   * @throws InvalidConfigError If `config` is invalid.
   * @throws InvalidNumericStateError If `frameDeltaMs` is negative or non-finite (no mutation).
   */
  advance(frameDeltaMs: number, state: RunState, config?: SimConfig): ClockAdvanceResult;
  /** Current accumulated (unconsumed) wall time in milliseconds. */
  getAccumulatorMs(): number;
  /** Discard any accumulated wall time. */
  reset(): void;
}

/**
 * Create a bounded fixed-step accumulator clock.
 *
 * @returns A clock exposing `advance()`, `getAccumulatorMs()`, and `reset()`.
 */
export function createFixedStepClock(): FixedStepClock {
  let accumulatorMs = 0;

  const advance = (
    frameDeltaMs: number,
    state: RunState,
    config: SimConfig = DEFAULT_SIM_CONFIG,
  ): ClockAdvanceResult => {
    assertValidConfig(config);
    // Validate before any mutation so a rejected delta leaves accumulator and state untouched.
    if (!Number.isFinite(frameDeltaMs) || frameDeltaMs < 0) {
      throw new InvalidNumericStateError('frameDeltaMs', frameDeltaMs);
    }

    const clampedDeltaMs = Math.min(frameDeltaMs, config.maxFrameDeltaMs);
    const droppedFromClampMs = Math.max(0, frameDeltaMs - clampedDeltaMs);

    if (state.state !== 'Playing' || state.activeSlab === null) {
      // Idle time on Title/GameOver must never burst into steps when play starts.
      accumulatorMs = 0;
      return { state, stepsExecuted: 0, interpolationAlpha: 0, droppedMs: droppedFromClampMs };
    }

    accumulatorMs += clampedDeltaMs;
    let currentState = state;
    let stepsExecuted = 0;

    // IMPLEMENTATION DECISION: compare the accumulator against the timestep with a
    // `numericEpsilon` tolerance. Rationale: equivalent frame chunkings that sum to
    // exactly N * simTimestepMs can land one floating-point ulp below the timestep
    // (e.g. 100.0002 ms = 6 * 16.6667 ms), which would otherwise execute one step
    // fewer than the equivalent explicit steps. The tolerance is far smaller than
    // any real frame remainder, so it never invents a step from a sub-step delta.
    // Alternatives: exact `>=` comparison (rejected: chunking-dependent step count).
    const stepThresholdMs = config.simTimestepMs - config.numericEpsilon;
    while (accumulatorMs >= stepThresholdMs && stepsExecuted < config.maxCatchupSteps) {
      currentState = step(currentState, config);
      accumulatorMs -= config.simTimestepMs;
      stepsExecuted += 1;
      if (currentState.state !== 'Playing' || currentState.activeSlab === null) {
        break;
      }
    }

    let droppedFromCapMs = 0;
    if (stepsExecuted >= config.maxCatchupSteps && accumulatorMs >= stepThresholdMs) {
      // Catch-up cap reached with at least one full step still pending: drop the remainder.
      droppedFromCapMs = accumulatorMs;
      accumulatorMs = 0;
    }

    // Guard against tiny negative floating-point drift after subtracting a step.
    if (accumulatorMs < 0) {
      accumulatorMs = 0;
    }

    const droppedMs = droppedFromClampMs + droppedFromCapMs;
    const rawAlpha = accumulatorMs / config.simTimestepMs;
    const interpolationAlpha = Math.max(0, Math.min(1 - config.numericEpsilon, rawAlpha));

    return { state: currentState, stepsExecuted, interpolationAlpha, droppedMs };
  };

  return {
    advance,
    getAccumulatorMs: (): number => accumulatorMs,
    reset: (): void => {
      accumulatorMs = 0;
    },
  };
}

/** Minimal structural 2D drawing context used by the first-light renderer. */
export interface Canvas2DContextLike {
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  font: string;
  textAlign: string;
  textBaseline: string;
  fillRect(x: number, y: number, width: number, height: number): void;
  strokeRect(x: number, y: number, width: number, height: number): void;
  fillText(text: string, x: number, y: number): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
}

/** Minimal structural canvas element used by the first-light renderer. */
export interface CanvasElementLike {
  width: number;
  height: number;
  style: { width: string; height: string };
  getContext(contextId: '2d'): Canvas2DContextLike | null;
}

/** Read-only bests view shown in the readout (subset of persisted data). */
export interface BestsView {
  readonly bestScore: number;
  readonly bestCombo: number;
}

/** Read-only snapshot consumed by the first-light renderer. */
export interface RenderSnapshot {
  /** Authoritative run state (never mutated by rendering). */
  readonly runState: RunState;
  /** Presentation-only interpolation alpha in `[0, 1]`. */
  readonly interpolationAlpha: number;
  /** Persisted bests shown in the readout. */
  readonly bests: BestsView;
  /** Current mute state shown in the readout. */
  readonly muted: boolean;
  /** Most recent resolved placement, or `null` before the first placement. */
  readonly lastPlacement: PlacementResult | null;
  /** Simulation configuration used for camera projection and travel bounds. */
  readonly config: SimConfig;
}

/** Handle returned by {@link createFirstLightRenderer}. */
export interface FirstLightRenderer {
  /** Draw one snapshot; a no-op after `dispose()`. */
  render(snapshot: RenderSnapshot): void;
  /** Stop drawing. Safe to call more than once. */
  dispose(): void;
}

// First-light palette: intermediate Milestone 2 clarity, not final Milestone 3 sprites.
const BG_COLOR = '#0B1026';
const FRAME_COLOR = '#1E2A5A';
const BASE_FILL = '#334155';
const BASE_STROKE = '#94A3B8';
const PLACED_FILL_EVEN = '#0EA5E9';
const PLACED_FILL_ODD = '#38BDF8';
const PLACED_STROKE = '#E0F2FE';
const ACTIVE_FILL = '#F59E0B';
const ACTIVE_STROKE = '#FEF3C7';
const TEXT_PRIMARY = '#F8FAFC';
const TEXT_SECONDARY = '#CBD5E1';
const TEXT_ACCENT = '#38BDF8';

/** Draw one settled tower/base slab at its camera-projected screen position. */
function drawTowerSlab(
  ctx: Canvas2DContextLike,
  slab: Slab,
  cameraOffset: number,
  config: SimConfig,
): void {
  const screenPos = worldToScreen(slab, cameraOffset, config);
  // Presentation-only culling: off-screen lower slabs are skipped, never removed from state.
  if (screenPos.y > WINDOW_HEIGHT_PX || screenPos.y + slab.height < 0) {
    return;
  }
  const leftX = screenPos.x - slab.width / 2;
  const fill =
    slab.role === 'base' ? BASE_FILL : slab.level % 2 === 0 ? PLACED_FILL_EVEN : PLACED_FILL_ODD;
  const stroke = slab.role === 'base' ? BASE_STROKE : PLACED_STROKE;
  ctx.fillStyle = fill;
  ctx.fillRect(leftX, screenPos.y, slab.width, slab.height);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2;
  ctx.strokeRect(leftX, screenPos.y, slab.width, slab.height);
}

/** Draw the active moving slab with a presentation-only interpolated X preview. */
function drawActiveSlab(
  ctx: Canvas2DContextLike,
  activeSlab: Slab,
  cameraOffset: number,
  interpolationAlpha: number,
  config: SimConfig,
): void {
  const activeScreen = worldToScreen(activeSlab, cameraOffset, config);
  // Presentation-only preview: the authoritative slab is never mutated.
  const clampedAlpha = Math.max(0, Math.min(1, interpolationAlpha));
  const predictedX = activeSlab.centerX + activeSlab.speed * activeSlab.direction * clampedAlpha;
  const visualCenterX = Math.max(config.travelMinX, Math.min(config.travelMaxX, predictedX));
  const activeLeftX = visualCenterX - activeSlab.width / 2;
  ctx.fillStyle = ACTIVE_FILL;
  ctx.fillRect(activeLeftX, activeScreen.y, activeSlab.width, activeSlab.height);
  ctx.strokeStyle = ACTIVE_STROKE;
  ctx.lineWidth = 2;
  ctx.strokeRect(activeLeftX, activeScreen.y, activeSlab.width, activeSlab.height);
}

/** Draw the top HUD readout band (score, state, bests, last placement). */
function drawReadout(ctx: Canvas2DContextLike, snapshot: RenderSnapshot): void {
  const { runState, bests, muted, lastPlacement } = snapshot;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = TEXT_PRIMARY;
  ctx.font = 'bold 20px Consolas, monospace';
  ctx.fillText(`SCORE ${String(runState.score)}`, 24, 20);
  ctx.font = '14px Consolas, monospace';
  ctx.fillStyle = TEXT_SECONDARY;
  ctx.fillText(
    `STATE: ${runState.state}   LEVEL: ${String(runState.level)}   COMBO: ${String(runState.combo)}`,
    24,
    48,
  );
  ctx.fillText(
    `BEST: ${String(bests.bestScore)}   BEST COMBO: ${String(bests.bestCombo)}   MUTE: ${muted ? 'ON' : 'OFF'}`,
    24,
    70,
  );
  if (lastPlacement !== null) {
    ctx.fillStyle = TEXT_ACCENT;
    ctx.fillText(
      `LAST: ${lastPlacement.kind.toUpperCase()} (width ${String(Math.round(lastPlacement.survivingWidth))}px)`,
      24,
      92,
    );
  }
}

/** Draw the concise Title/GameOver prompt at the ADR-010 baseline; nothing during Playing. */
function drawPrompt(ctx: Canvas2DContextLike, runState: RunState): void {
  if (runState.state === 'Title') {
    ctx.fillStyle = TEXT_PRIMARY;
    ctx.font = 'bold 16px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(
      'SPACE or Left-Click to Start  |  ESC to Quit',
      WINDOW_WIDTH_PX / 2,
      PROMPT_BASELINE_Y_PX,
    );
  } else if (runState.state === 'GameOver') {
    ctx.fillStyle = TEXT_PRIMARY;
    ctx.font = 'bold 16px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(
      'GAME OVER \u2014 Press R to Restart  |  ESC to Quit',
      WINDOW_WIDTH_PX / 2,
      PROMPT_BASELINE_Y_PX,
    );
  }
  // During 'Playing': intentionally draw nothing in the bottom prompt band (ADR-010).
}

/**
 * Render one authoritative snapshot onto the 720x960 logical Canvas 2D surface.
 *
 * The snapshot is consumed read-only: tower slabs and the active slab are
 * projected through the pure camera helpers and never mutated.
 *
 * @param ctx Structural 2D drawing context.
 * @param snapshot Read-only render snapshot.
 */
export function renderFirstLightFrame(ctx: Canvas2DContextLike, snapshot: RenderSnapshot): void {
  const { runState, interpolationAlpha, config } = snapshot;

  // Pass 1: background and 720x960 logical boundary.
  ctx.fillStyle = BG_COLOR;
  ctx.fillRect(0, 0, WINDOW_WIDTH_PX, WINDOW_HEIGHT_PX);
  ctx.strokeStyle = FRAME_COLOR;
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, WINDOW_WIDTH_PX - 1, WINDOW_HEIGHT_PX - 1);

  // Pass 2: read-only camera projection (ADR-007, ADR-009).
  const topSupport = runState.tower[runState.tower.length - 1];
  const supportLevel = topSupport !== undefined ? topSupport.level : 0;
  const cameraOffset = cameraOffsetFor(supportLevel, config);

  // Pass 3: settled tower and base slabs, bottom to top.
  for (const slab of runState.tower) {
    drawTowerSlab(ctx, slab, cameraOffset, config);
  }

  // Pass 4: active moving slab.
  if (runState.activeSlab !== null) {
    drawActiveSlab(ctx, runState.activeSlab, cameraOffset, interpolationAlpha, config);
  }

  // Pass 5: readable state and bests readout.
  drawReadout(ctx, snapshot);

  // Pass 6: state prompt respecting ADR-010.
  drawPrompt(ctx, runState);
}

/**
 * Create the first-light Canvas 2D renderer and configure its backing store.
 *
 * @param canvas Structural canvas element (real `HTMLCanvasElement` or a fake).
 * @param logger Structured logger for renderer diagnostics.
 * @param devicePixelRatio Device pixel ratio; values below 1 or non-finite fall back to 1.
 * @returns A handle exposing `render()` and `dispose()`.
 * @throws Error If a 2D rendering context cannot be acquired.
 */
export function createFirstLightRenderer(
  canvas: CanvasElementLike,
  logger: Logger,
  devicePixelRatio: number = 1,
): FirstLightRenderer {
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    throw new Error('Failed to acquire 2D canvas context');
  }

  const dpr = Math.max(1, Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1);
  canvas.width = Math.round(WINDOW_WIDTH_PX * dpr);
  canvas.height = Math.round(WINDOW_HEIGHT_PX * dpr);
  canvas.style.width = '720px';
  canvas.style.height = '960px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  let disposed = false;

  logger.info({
    event: 'first-light-canvas-ready',
    width: WINDOW_WIDTH_PX,
    height: WINDOW_HEIGHT_PX,
    dpr,
  });

  return {
    render: (snapshot: RenderSnapshot): void => {
      if (disposed) {
        return;
      }
      renderFirstLightFrame(ctx, snapshot);
    },
    dispose: (): void => {
      disposed = true;
    },
  };
}
