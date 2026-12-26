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
  applyShake,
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
import type {
  CosmeticOverhang,
  GameState,
  PlacementResult,
  RunState,
  SimConfig,
  Slab,
} from '../simulation/index.js';
import { createAnimationController } from './animation.js';
import type { AnimationView } from './animation.js';
import { drawDebugOverlay, drawHud } from './hud.js';
import type { DebugMetrics } from './hud.js';
import { LAYOUT_BANDS, READABILITY_METRICS } from './palette.js';
import { createParticlePool } from './particles.js';
import type { ParticlePool } from './particles.js';
import { drawGameOverScreen, drawTitleScreen } from './screens.js';
import type { CanvasImageSourceLike, SpriteAtlas } from './sprites.js';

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

// ---------------------------------------------------------------------------
// Aurora Slate presentation layer (Sprint 3 Task 2)
// ---------------------------------------------------------------------------

/** Structural 2D context for the Aurora Slate presentation layer. */
export interface PresentationCanvas2DContextLike extends Canvas2DContextLike {
  globalAlpha: number;
  globalCompositeOperation: string;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(radians: number): void;
  scale(x: number, y: number): void;
  drawImage(image: CanvasImageSourceLike, dx: number, dy: number, dw: number, dh: number): void;
}

/** Structural canvas element for the Aurora Slate presentation layer. */
export interface PresentationCanvasElementLike {
  width: number;
  height: number;
  style: { width: string; height: string };
  getContext(contextId: '2d'): PresentationCanvas2DContextLike | null;
}

/** Read-only snapshot consumed by the Aurora Slate renderer. */
export interface AuroraRenderSnapshot extends RenderSnapshot {
  /** Whether a synthetic demo client currently drives the run. */
  readonly demoActive?: boolean;
}

/** Options for {@link createAuroraRenderer}. */
export interface AuroraRendererOptions {
  readonly canvas: PresentationCanvasElementLike;
  readonly atlas: SpriteAtlas;
  readonly logger: Logger;
  readonly devicePixelRatio?: number;
  readonly debugEnabled?: boolean;
  readonly maxParticles?: number;
  readonly maxOverhangs?: number;
}

/** Presentation metrics reported by {@link AuroraRenderer.getStats}. */
export interface AuroraRenderStats {
  readonly particleCount: number;
  readonly overhangCount: number;
  readonly effectCount: number;
  readonly disposed: boolean;
}

/** Opt-in debug overlay payload for one frame. */
export interface AuroraDebugOptions {
  readonly enabled: boolean;
  readonly metrics: DebugMetrics;
}

/** Handle returned by {@link createAuroraRenderer}. */
export interface AuroraRenderer {
  /** Advance presentation timers by `dtMs` and draw one frame. */
  render(snapshot: AuroraRenderSnapshot, dtMs?: number): void;
  /** Select and emit effects for one placement descriptor (reads inputs only). */
  onPlacement(
    result: PlacementResult,
    anchorSlab: Slab | null,
    overhangs: readonly CosmeticOverhang[],
    cameraOffsetForAnchor: number,
    config: SimConfig,
  ): void;
  /** React to a game-state transition. */
  onStateTransition(prevState: GameState, nextState: GameState, isNewBest: boolean): void;
  /** Clear all transient presentation state. */
  reset(): void;
  /** Release all transient state; idempotent. */
  dispose(): void;
  /** Enable or disable the opt-in debug overlay. */
  setDebugEnabled(flag: boolean): void;
  /** Whether the debug overlay is enabled (off by default). */
  isDebugEnabled(): boolean;
  /** Current presentation pool counts and disposal flag. */
  getStats(): AuroraRenderStats;
}

/** Clamp a value into `[0, 1]`. */
function clampUnit(value: number): number {
  if (value < 0) {
    return 0;
  }
  if (value > 1) {
    return 1;
  }
  return value;
}

/** Ease-out cubic on a clamped `[0, 1]` progress value. */
function easeOutCubic(t: number): number {
  const clamped = clampUnit(t);
  const inverse = 1 - clamped;
  return 1 - inverse * inverse * inverse;
}

/** Draw the parallax background layers (z-order 0..2). */
function drawBackgroundPasses(
  ctx: PresentationCanvas2DContextLike,
  atlas: SpriteAtlas,
  effectiveCameraOffset: number,
): void {
  ctx.save();
  ctx.drawImage(
    atlas.get('bg-sky'),
    0,
    0,
    LAYOUT_BANDS.VIEWPORT_WIDTH_PX,
    LAYOUT_BANDS.VIEWPORT_HEIGHT_PX,
  );
  ctx.restore();

  ctx.save();
  const ridgeY = (effectiveCameraOffset * 0.15) % LAYOUT_BANDS.VIEWPORT_HEIGHT_PX;
  ctx.drawImage(
    atlas.get('bg-ridge-far'),
    0,
    ridgeY,
    LAYOUT_BANDS.VIEWPORT_WIDTH_PX,
    LAYOUT_BANDS.VIEWPORT_HEIGHT_PX,
  );
  if (ridgeY > 0) {
    ctx.drawImage(
      atlas.get('bg-ridge-far'),
      0,
      ridgeY - LAYOUT_BANDS.VIEWPORT_HEIGHT_PX,
      LAYOUT_BANDS.VIEWPORT_WIDTH_PX,
      LAYOUT_BANDS.VIEWPORT_HEIGHT_PX,
    );
  }
  const motesY = (effectiveCameraOffset * 0.5) % LAYOUT_BANDS.VIEWPORT_HEIGHT_PX;
  ctx.drawImage(
    atlas.get('bg-motes'),
    0,
    motesY,
    LAYOUT_BANDS.VIEWPORT_WIDTH_PX,
    LAYOUT_BANDS.VIEWPORT_HEIGHT_PX,
  );
  if (motesY > 0) {
    ctx.drawImage(
      atlas.get('bg-motes'),
      0,
      motesY - LAYOUT_BANDS.VIEWPORT_HEIGHT_PX,
      LAYOUT_BANDS.VIEWPORT_WIDTH_PX,
      LAYOUT_BANDS.VIEWPORT_HEIGHT_PX,
    );
  }
  ctx.restore();
}

/** Draw the settled tower and base slabs (z-order 3..4). */
function drawTowerPass(
  ctx: PresentationCanvas2DContextLike,
  atlas: SpriteAtlas,
  runState: RunState,
  animationView: AnimationView,
  effectiveCameraOffset: number,
  config: SimConfig,
): void {
  const topLevel = runState.tower.length - 1;
  const settleEffect = animationView.effects.find((effect) => effect.kind === 'settle');
  for (let index = 0; index < runState.tower.length; index += 1) {
    const slab = runState.tower[index];
    if (slab === undefined) {
      continue;
    }
    const point = worldToScreen(slab, effectiveCameraOffset, config);
    if (
      point.y > LAYOUT_BANDS.VIEWPORT_HEIGHT_PX + slab.height ||
      point.y + slab.height < -slab.height
    ) {
      continue;
    }
    const spriteKey = slab.level === 0 ? 'base' : 'slab-settled';
    let drawHeight = slab.height;
    let drawY = point.y;
    if (index === topLevel && settleEffect !== undefined && settleEffect.level === slab.level) {
      const t = settleEffect.elapsedMs / settleEffect.durationMs;
      const scaleY = 0.94 + 0.06 * easeOutCubic(t);
      drawHeight = slab.height * scaleY;
      drawY = point.y + (slab.height - drawHeight);
    }
    ctx.drawImage(atlas.get(spriteKey), point.x - slab.width / 2, drawY, slab.width, drawHeight);
  }
}

/** Draw cut-face flashes and falling overhangs (z-order 5). */
function drawCutAndOverhangPass(
  ctx: PresentationCanvas2DContextLike,
  atlas: SpriteAtlas,
  animationView: AnimationView,
  particlePool: ParticlePool,
  effectiveCameraOffset: number,
  config: SimConfig,
): void {
  for (const effect of animationView.effects) {
    if (effect.kind !== 'cut-face-flash') {
      continue;
    }
    const alpha = clampUnit(1 - effect.elapsedMs / effect.durationMs);
    const yPos = config.baseTopYPx - effect.level * effect.height + effectiveCameraOffset;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    for (const side of effect.cutSides) {
      const cutX =
        side === 'left'
          ? effect.centerX - effect.width / 2
          : effect.centerX + effect.width / 2 - READABILITY_METRICS.CUT_FACE_WIDTH_PX;
      ctx.drawImage(
        atlas.get('cut-face'),
        cutX,
        yPos,
        READABILITY_METRICS.CUT_FACE_WIDTH_PX,
        effect.height,
      );
    }
    ctx.restore();
  }

  for (const overhang of particlePool.getOverhangs()) {
    const baseY =
      config.baseTopYPx -
      overhang.level * config.slabHeightPx +
      effectiveCameraOffset +
      overhang.yOffsetPx;
    const cx = overhang.leftX + overhang.width / 2;
    const cy = baseY + config.slabHeightPx / 2;
    ctx.save();
    ctx.globalAlpha = overhang.alpha;
    ctx.translate(cx, cy);
    ctx.rotate(overhang.rotationRad);
    ctx.drawImage(
      atlas.get('overhang'),
      -overhang.width / 2,
      -config.slabHeightPx / 2,
      overhang.width,
      config.slabHeightPx,
    );
    ctx.restore();
  }
}

/** Draw the active moving slab preview (z-order 6, Playing only). */
function drawActiveSlabPass(
  ctx: PresentationCanvas2DContextLike,
  atlas: SpriteAtlas,
  snapshot: AuroraRenderSnapshot,
  animationView: AnimationView,
  effectiveCameraOffset: number,
  config: SimConfig,
): void {
  const runState = snapshot.runState;
  if (runState.state !== 'Playing' || runState.activeSlab === null) {
    return;
  }
  const active = runState.activeSlab;
  const clampedAlpha = Number.isFinite(snapshot.interpolationAlpha)
    ? clampUnit(snapshot.interpolationAlpha)
    : 0;
  const predictedX =
    active.centerX + active.direction * active.speed * (config.simTimestepMs / 1000) * clampedAlpha;
  const previewCenterX = Math.max(config.travelMinX, Math.min(config.travelMaxX, predictedX));
  const point = worldToScreen(active, effectiveCameraOffset, config);
  ctx.save();
  ctx.globalAlpha = animationView.shimmerAlpha;
  ctx.drawImage(
    atlas.get('slab-active'),
    previewCenterX - active.width / 2,
    point.y,
    active.width,
    active.height,
  );
  ctx.restore();
}

/** Draw additive particles (z-order 7a, before the FX rings). */
function drawParticlePass(
  ctx: PresentationCanvas2DContextLike,
  atlas: SpriteAtlas,
  particlePool: ParticlePool,
): void {
  const particles = particlePool.getParticles();
  if (particles.length === 0) {
    return;
  }
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const particleSprite = atlas.get('particle-placement');
  for (const particle of particles) {
    ctx.globalAlpha = particle.alpha;
    ctx.drawImage(
      particleSprite,
      particle.x - particle.sizePx / 2,
      particle.y - particle.sizePx / 2,
      particle.sizePx,
      particle.sizePx,
    );
  }
  ctx.restore();
}

/** Draw additive FX rings and bursts (z-order 7b). */
function drawFxRingPass(
  ctx: PresentationCanvas2DContextLike,
  atlas: SpriteAtlas,
  animationView: AnimationView,
  effectiveCameraOffset: number,
  config: SimConfig,
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const effect of animationView.effects) {
    if (
      effect.kind !== 'perfect-pulse' &&
      effect.kind !== 'milestone-burst' &&
      effect.kind !== 'miss-shatter'
    ) {
      continue;
    }
    const t = clampUnit(effect.elapsedMs / effect.durationMs);
    const spriteKey =
      effect.kind === 'perfect-pulse'
        ? 'fx-perfect'
        : effect.kind === 'milestone-burst'
          ? 'fx-milestone'
          : 'fx-miss';
    const minScale = effect.kind === 'milestone-burst' ? 0.5 : 0.6;
    const maxScale =
      effect.kind === 'perfect-pulse' ? 1.8 : effect.kind === 'milestone-burst' ? 2.1 : 1.6;
    const size = 256 * (minScale + (maxScale - minScale) * easeOutCubic(t));
    const yCenter =
      config.baseTopYPx - effect.level * effect.height + effectiveCameraOffset + effect.height / 2;
    ctx.globalAlpha = clampUnit(1 - t);
    ctx.drawImage(atlas.get(spriteKey), effect.centerX - size / 2, yCenter - size / 2, size, size);
  }
  ctx.restore();
}

/**
 * Compose one Aurora Slate frame in manifest z-order 0..8.
 *
 * Consumes the snapshot, animation view, and particle pool read-only; never
 * mutates authoritative state.
 *
 * @param ctx Structural presentation 2D context.
 * @param atlas Loaded sprite atlas.
 * @param snapshot Read-only render snapshot.
 * @param animationView Current animation view.
 * @param particlePool Bounded particle and overhang pool.
 * @param debugOptions Opt-in debug overlay payload (disabled by default).
 */
export function renderAuroraFrame(
  ctx: PresentationCanvas2DContextLike,
  atlas: SpriteAtlas,
  snapshot: AuroraRenderSnapshot,
  animationView: AnimationView,
  particlePool: ParticlePool,
  debugOptions: AuroraDebugOptions,
): void {
  const config = snapshot.config;
  const runState = snapshot.runState;
  const effectiveCameraOffset = applyShake(animationView.cameraOffset, animationView.shakeOffsetPx);

  drawBackgroundPasses(ctx, atlas, effectiveCameraOffset);
  drawTowerPass(ctx, atlas, runState, animationView, effectiveCameraOffset, config);
  drawCutAndOverhangPass(ctx, atlas, animationView, particlePool, effectiveCameraOffset, config);
  drawActiveSlabPass(ctx, atlas, snapshot, animationView, effectiveCameraOffset, config);
  drawParticlePass(ctx, atlas, particlePool);
  drawFxRingPass(ctx, atlas, animationView, effectiveCameraOffset, config);

  if (runState.state === 'Title') {
    drawTitleScreen(ctx, atlas, snapshot, animationView);
  } else if (runState.state === 'Playing') {
    drawHud(ctx, atlas, snapshot, animationView);
  } else {
    // GameState is a closed union of Title | Playing | GameOver.
    drawGameOverScreen(ctx, atlas, snapshot, animationView);
  }

  if (debugOptions.enabled) {
    drawDebugOverlay(ctx, debugOptions.metrics);
  }
}

/**
 * Create the Aurora Slate Canvas 2D renderer and configure its backing store.
 *
 * @param options Canvas, atlas, logger, and optional DPR/debug/pool overrides.
 * @returns An {@link AuroraRenderer}.
 * @throws Error If a 2D rendering context cannot be acquired.
 */
export function createAuroraRenderer(options: AuroraRendererOptions): AuroraRenderer {
  const ctx = options.canvas.getContext('2d');
  if (ctx === null) {
    throw new Error('Failed to acquire 2D rendering context');
  }

  const dpr =
    options.devicePixelRatio !== undefined &&
    Number.isFinite(options.devicePixelRatio) &&
    options.devicePixelRatio >= 1
      ? options.devicePixelRatio
      : 1;
  options.canvas.width = LAYOUT_BANDS.VIEWPORT_WIDTH_PX * dpr;
  options.canvas.height = LAYOUT_BANDS.VIEWPORT_HEIGHT_PX * dpr;
  options.canvas.style.width = `${String(LAYOUT_BANDS.VIEWPORT_WIDTH_PX)}px`;
  options.canvas.style.height = `${String(LAYOUT_BANDS.VIEWPORT_HEIGHT_PX)}px`;

  const animation = createAnimationController(0);
  const particlePool = createParticlePool({
    ...(options.maxParticles === undefined ? {} : { maxParticles: options.maxParticles }),
    ...(options.maxOverhangs === undefined ? {} : { maxOverhangs: options.maxOverhangs }),
  });
  let debugEnabled = options.debugEnabled ?? false;
  let disposed = false;

  const render = (snapshot: AuroraRenderSnapshot, dtMs = 0): void => {
    if (disposed) {
      return;
    }
    const targetCamera = cameraOffsetFor(snapshot.runState.level, snapshot.config);
    animation.advance(dtMs, targetCamera);
    particlePool.advance(dtMs);
    const view = animation.getView();

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderAuroraFrame(ctx, options.atlas, snapshot, view, particlePool, {
      enabled: debugEnabled,
      metrics: {
        state: snapshot.runState.state,
        step: snapshot.runState.step,
        lastDtMs: dtMs,
        cameraOffset: view.cameraOffset,
        activeSlabX: snapshot.runState.activeSlab?.centerX ?? 0,
        activeSlabWidth: snapshot.runState.activeSlab?.width ?? 0,
        particleCount: particlePool.getParticleCount(),
        overhangCount: particlePool.getOverhangCount(),
        activeEffectCount: view.effects.length,
        shakeOffsetPx: view.shakeOffsetPx,
      },
    });
  };

  const onPlacement = (
    result: PlacementResult,
    anchorSlab: Slab | null,
    overhangs: readonly CosmeticOverhang[],
    cameraOffsetForAnchor: number,
    config: SimConfig,
  ): void => {
    if (disposed) {
      return;
    }
    animation.onPlacement(result, anchorSlab, overhangs);
    const anchorX = anchorSlab === null ? 360 : anchorSlab.centerX;
    const anchorY =
      anchorSlab === null ? 576 : worldToScreen(anchorSlab, cameraOffsetForAnchor, config).y;
    particlePool.emitForPlacement(result, anchorX, anchorY, overhangs);
  };

  const onStateTransition = (
    prevState: GameState,
    nextState: GameState,
    isNewBest: boolean,
  ): void => {
    if (disposed) {
      return;
    }
    if (nextState === 'Title' || (nextState === 'Playing' && prevState === 'GameOver')) {
      particlePool.reset();
    }
    animation.onStateTransition(prevState, nextState, isNewBest);
  };

  const reset = (): void => {
    if (disposed) {
      return;
    }
    animation.reset(0);
    particlePool.reset();
  };

  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    animation.dispose();
    particlePool.dispose();
  };

  return {
    render,
    onPlacement,
    onStateTransition,
    reset,
    dispose,
    setDebugEnabled: (flag: boolean): void => {
      debugEnabled = flag;
    },
    isDebugEnabled: (): boolean => debugEnabled,
    getStats: (): AuroraRenderStats => ({
      particleCount: particlePool.getParticleCount(),
      overhangCount: particlePool.getOverhangCount(),
      effectCount: animation.getView().effects.length,
      disposed,
    }),
  };
}
