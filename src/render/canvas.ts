/**
 * @fileoverview Minimal 720x960 logical Canvas 2D renderer for the GUI spike.
 *
 * Draws exactly one primitive slab centered on the tower axis and shows
 * immediate visible feedback when `SPACE` or a left-click is observed. The
 * palette and diagnostic readout are spike-only and are excluded from later
 * release presentation (no production art, HUD, or gameplay placement).
 *
 * Logical coordinates stay in `[0..720] x [0..960]` on high-DPI displays by
 * scaling the backing store by `devicePixelRatio` and applying
 * `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)`.
 */

import type { SpikeInputEvent } from '../input/input.js';
import type { Logger } from '../logging.js';
import type { SpikeInputKind } from '../spike-bridge.js';

/** Logical drawable width in pixels (exact window content width). */
export const LOGICAL_WIDTH = 720;
/** Logical drawable height in pixels (exact window content height). */
export const LOGICAL_HEIGHT = 960;
/** Primitive slab width in logical pixels. */
export const SPIKE_SLAB_WIDTH = 240;
/** Primitive slab height in logical pixels. */
export const SPIKE_SLAB_HEIGHT = 48;
/** Primitive slab left edge: centered on x = 360 (360 - 240 / 2). */
export const SPIKE_SLAB_LEFT_X = 240;
/** Primitive slab top edge: centered vertically in the playfield (456..504). */
export const SPIKE_SLAB_TOP_Y = 456;
/** Duration of the visible input pulse in milliseconds. */
export const PULSE_DURATION_MS = 220;

// Spike-only palette; excluded from future release presentation.
const BG_COLOR = '#0B1026';
const FRAME_COLOR = '#1E2A5A';
const SLAB_REST_FILL = '#38BDF8';
const SLAB_SPACE_FILL = '#7DD3FC';
const SLAB_CLICK_FILL = '#FCD34D';
const SLAB_STROKE = '#E0F2FE';
const TEXT_PRIMARY = '#E2E8F0';
const TEXT_MUTED = '#94A3B8';

/** Handle returned by {@link createSpikeCanvasRenderer}. */
export interface SpikeCanvasRenderer {
  /** Record one observed input and repaint with pulse feedback. */
  recordInput: (event: SpikeInputEvent) => void;
  /** Cancel any pending animation frame. Safe to call more than once. */
  dispose: () => void;
}

/**
 * Create the spike Canvas 2D renderer and paint the initial frame immediately
 * so the primitive slab is visible on `ready-to-show`.
 *
 * @param canvas The 720x960 spike canvas element.
 * @param logger Structured logger for renderer diagnostics.
 * @returns A handle exposing `recordInput()` and `dispose()`.
 * @throws Error If a 2D rendering context cannot be acquired.
 */
export function createSpikeCanvasRenderer(
  canvas: HTMLCanvasElement,
  logger: Logger,
): SpikeCanvasRenderer {
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    throw new Error('Failed to acquire 2D canvas context for GUI spike');
  }

  const dpr = Math.max(1, window.devicePixelRatio || 1);
  canvas.width = Math.round(LOGICAL_WIDTH * dpr);
  canvas.height = Math.round(LOGICAL_HEIGHT * dpr);
  canvas.style.width = '720px';
  canvas.style.height = '960px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  let spaceCount = 0;
  let leftClickCount = 0;
  let lastInput = 'none';
  let pulseKind: SpikeInputKind | null = null;
  let pulseUntilMs = 0;
  let rafId: number | null = null;
  let disposed = false;

  const renderFrame = (nowMs: number): void => {
    if (disposed) {
      return;
    }

    // 1. Background fill.
    ctx.fillStyle = BG_COLOR;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // 2. Subtle 1px logical boundary frame confirming exact 720x960 drawable edges.
    ctx.strokeStyle = FRAME_COLOR;
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, LOGICAL_WIDTH - 1, LOGICAL_HEIGHT - 1);

    // 3. Single primitive slab.
    const isPulsing = nowMs < pulseUntilMs;
    let fillColor = SLAB_REST_FILL;
    if (isPulsing && pulseKind === 'space') {
      fillColor = SLAB_SPACE_FILL;
    } else if (isPulsing && pulseKind === 'left-click') {
      fillColor = SLAB_CLICK_FILL;
    }
    ctx.fillStyle = fillColor;
    ctx.fillRect(SPIKE_SLAB_LEFT_X, SPIKE_SLAB_TOP_Y, SPIKE_SLAB_WIDTH, SPIKE_SLAB_HEIGHT);
    ctx.strokeStyle = SLAB_STROKE;
    ctx.lineWidth = 2;
    ctx.strokeRect(SPIKE_SLAB_LEFT_X, SPIKE_SLAB_TOP_Y, SPIKE_SLAB_WIDTH, SPIKE_SLAB_HEIGHT);

    // 4. Minimal spike diagnostic readout (not production HUD or gameplay score).
    ctx.fillStyle = TEXT_PRIMARY;
    ctx.font = 'bold 14px Consolas, monospace';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText('PERFECT STACK \u2014 GUI SPIKE (720x960)', 24, 24);
    ctx.font = '14px Consolas, monospace';
    ctx.fillText(`SPACE count: ${String(spaceCount)}`, 24, 52);
    ctx.fillText(`LEFT-CLICK count: ${String(leftClickCount)}`, 24, 74);
    ctx.fillText(`Last input: ${lastInput}`, 24, 96);

    ctx.fillStyle = TEXT_MUTED;
    ctx.font = '12px Consolas, monospace';
    ctx.fillText('Primitive spike only \u2014 press SPACE, left-click, or ESC to quit', 24, 932);

    // 5. Schedule a settle frame only while the pulse is active.
    if (isPulsing) {
      rafId = window.requestAnimationFrame(renderFrame);
    } else {
      rafId = null;
    }
  };

  const recordInput = (event: SpikeInputEvent): void => {
    if (disposed) {
      return;
    }
    if (event.kind === 'space') {
      spaceCount = event.count;
      lastInput = `SPACE (#${String(event.count)})`;
    } else {
      leftClickCount = event.count;
      lastInput = `LEFT-CLICK (#${String(event.count)})`;
    }
    pulseKind = event.kind;
    pulseUntilMs = performance.now() + PULSE_DURATION_MS;
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    renderFrame(performance.now());
  };

  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  // Paint the initial frame immediately so the slab is visible on ready-to-show.
  renderFrame(performance.now());
  logger.info({ event: 'spike-canvas-ready', width: LOGICAL_WIDTH, height: LOGICAL_HEIGHT, dpr });

  return { recordInput, dispose };
}
