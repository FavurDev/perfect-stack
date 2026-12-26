/**
 * @fileoverview Playing HUD and opt-in debug overlay for the Aurora Slate
 * presentation layer.
 *
 * `drawHud` renders the Top HUD band (0..96) only while the run is `'Playing'`,
 * following the manifest visibility matrix (docs/asset-ui-manifest.md §5.6):
 * score, best score, combo badge, demo marker, and mute indicator. `drawDebugOverlay`
 * is invoked only when the renderer's opt-in debug flag is enabled (off by default).
 *
 * Pure and headless: the drawing context is a narrow structural interface so the
 * module has no DOM dependency and can be exercised with recording fakes.
 */

import type { AnimationView } from './animation.js';
import { fontSpec, LAYOUT_BANDS, PALETTE, TYPOGRAPHY } from './palette.js';
import type { CanvasImageSourceLike, SpriteAtlas } from './sprites.js';

/** Narrow 2D drawing surface required by the HUD and debug overlay. */
export interface HudDrawingContext {
  fillStyle: unknown;
  font: string;
  textAlign: string;
  textBaseline: string;
  globalAlpha: number;
  save(): void;
  restore(): void;
  drawImage(image: CanvasImageSourceLike, dx: number, dy: number, dw: number, dh: number): void;
  fillText(text: string, x: number, y: number): void;
  fillRect(x: number, y: number, width: number, height: number): void;
}

/** Read-only run-state fields the HUD consumes. */
export interface HudRunStateLike {
  readonly state: 'Title' | 'Playing' | 'GameOver';
  readonly score: number;
  readonly combo: number;
}

/** Read-only snapshot subset consumed by the HUD. */
export interface HudSnapshotLike {
  readonly runState: HudRunStateLike;
  readonly bests: { readonly bestScore: number; readonly bestCombo: number };
  readonly muted: boolean;
  readonly demoActive?: boolean;
}

/** Presentation metrics shown by the opt-in debug overlay. */
export interface DebugMetrics {
  readonly state: string;
  readonly step: number;
  readonly lastDtMs: number;
  readonly cameraOffset: number;
  readonly activeSlabX: number;
  readonly activeSlabWidth: number;
  readonly particleCount: number;
  readonly overhangCount: number;
  readonly activeEffectCount: number;
  readonly shakeOffsetPx: number;
}

/** Format a number to one decimal place for compact debug output. */
function fixed1(value: number): string {
  return value.toFixed(1);
}

/**
 * Draw the Playing HUD inside the Top HUD band (0..96).
 *
 * Returns immediately unless the run is in the `'Playing'` state, so Title and
 * Game Over frames never show score, combo, or mute chrome.
 *
 * @param ctx Structural 2D drawing context.
 * @param atlas Loaded sprite atlas providing the `hud-frame` sprite.
 * @param snapshot Read-only snapshot subset.
 * @param animationView Current animation view (milestone highlight).
 */
export function drawHud(
  ctx: HudDrawingContext,
  atlas: SpriteAtlas,
  snapshot: HudSnapshotLike,
  animationView: AnimationView,
): void {
  if (snapshot.runState.state !== 'Playing') {
    return;
  }

  const hasMilestone = animationView.effects.some((effect) => effect.kind === 'milestone-burst');
  const centerX = LAYOUT_BANDS.VIEWPORT_WIDTH_PX / 2;
  const rightX = LAYOUT_BANDS.VIEWPORT_WIDTH_PX - 24;

  ctx.save();

  // Pass 7a: HUD frame strictly inside the Top HUD band.
  ctx.drawImage(
    atlas.get('hud-frame'),
    0,
    LAYOUT_BANDS.HUD_TOP_PX,
    LAYOUT_BANDS.VIEWPORT_WIDTH_PX,
    LAYOUT_BANDS.HUD_BOTTOM_PX,
  );

  ctx.textBaseline = 'middle';

  // Center: current score.
  ctx.font = fontSpec(TYPOGRAPHY.WEIGHT_BOLD, TYPOGRAPHY.HUD_SCORE_PX);
  ctx.textAlign = 'center';
  ctx.fillStyle = hasMilestone ? PALETTE.COMBO_MILESTONE : PALETTE.HUD_TEXT;
  ctx.fillText(String(snapshot.runState.score), centerX, 48);

  // Left: best score label and optional demo marker.
  ctx.font = fontSpec(TYPOGRAPHY.WEIGHT_MEDIUM, 16);
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.HUD_MUTED;
  ctx.fillText(`BEST ${String(snapshot.bests.bestScore)}`, 24, 38);

  if (snapshot.demoActive === true) {
    ctx.font = fontSpec(TYPOGRAPHY.WEIGHT_BOLD, 14);
    ctx.fillStyle = PALETTE.PERFECT;
    ctx.fillText('DEMO', 24, 66);
  }

  // Right: combo badge (only when combo >= 1) and mute indicator.
  ctx.textAlign = 'right';
  if (snapshot.runState.combo >= 1) {
    ctx.font = fontSpec(TYPOGRAPHY.WEIGHT_BOLD, 24);
    ctx.fillStyle = hasMilestone ? PALETTE.COMBO_MILESTONE : PALETTE.PERFECT;
    ctx.fillText(`x${String(snapshot.runState.combo)}`, rightX, 38);
  }

  ctx.font = fontSpec(TYPOGRAPHY.WEIGHT_MEDIUM, 14);
  ctx.fillStyle = PALETTE.HUD_MUTED;
  ctx.fillText(snapshot.muted ? 'MUTED' : 'AUDIO ON', rightX, 68);

  ctx.restore();
}

/**
 * Draw the opt-in debug overlay (z-order 8).
 *
 * Invoked only when the renderer's debug flag is enabled; it is never drawn by
 * default. The panel sits just below the Top HUD band.
 *
 * @param ctx Structural 2D drawing context.
 * @param metrics Presentation metrics for the current frame.
 */
export function drawDebugOverlay(ctx: HudDrawingContext, metrics: DebugMetrics): void {
  const panelX = 12;
  const panelY = LAYOUT_BANDS.PLAYFIELD_TOP_PX + 8;
  const panelWidth = 250;
  const panelHeight = 124;

  ctx.save();

  ctx.fillStyle = PALETTE.PANEL_FILL;
  ctx.fillRect(panelX, panelY, panelWidth, panelHeight);

  ctx.font = fontSpec(TYPOGRAPHY.WEIGHT_REGULAR, TYPOGRAPHY.DEBUG_OVERLAY_PX);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = PALETTE.PERFECT;

  const lines = [
    `DEBUG  state=${metrics.state} step=${String(metrics.step)}`,
    `dtMs=${fixed1(metrics.lastDtMs)} camY=${fixed1(metrics.cameraOffset)}`,
    `slabX=${fixed1(metrics.activeSlabX)} w=${fixed1(metrics.activeSlabWidth)}`,
    `particles=${String(metrics.particleCount)} overhangs=${String(metrics.overhangCount)}`,
    `fx=${String(metrics.activeEffectCount)} shake=${fixed1(metrics.shakeOffsetPx)}`,
  ];
  for (let index = 0; index < lines.length; index += 1) {
    ctx.fillText(lines[index] ?? '', panelX + 8, panelY + 8 + index * 20);
  }

  ctx.restore();
}
