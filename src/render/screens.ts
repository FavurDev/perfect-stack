/**
 * @fileoverview Title and Game Over screen renderers for the Aurora Slate
 * presentation layer.
 *
 * Each screen renders only in its own game state (manifest visibility matrix,
 * docs/asset-ui-manifest.md §5.6) and places its primary prompt at the ADR-010
 * prompt baseline inside the Prompt Band. Both functions consume the snapshot
 * read-only and never mutate authoritative state.
 *
 * Pure and headless: the drawing context is a narrow structural interface so the
 * module has no DOM dependency and can be exercised with recording fakes.
 */

import type { AnimationView } from './animation.js';
import { fontSpec, LAYOUT_BANDS, PALETTE, TYPOGRAPHY } from './palette.js';
import type { CanvasImageSourceLike, SpriteAtlas } from './sprites.js';

/** Narrow 2D drawing surface required by the Title and Game Over screens. */
export interface ScreenDrawingContext {
  fillStyle: unknown;
  font: string;
  textAlign: string;
  textBaseline: string;
  globalAlpha: number;
  save(): void;
  restore(): void;
  drawImage(image: CanvasImageSourceLike, dx: number, dy: number, dw: number, dh: number): void;
  fillText(text: string, x: number, y: number): void;
}

/** Read-only run-state fields the screens consume. */
export interface ScreenRunStateLike {
  readonly state: 'Title' | 'Playing' | 'GameOver';
  readonly score: number;
}

/** Read-only snapshot subset consumed by the screens. */
export interface ScreenSnapshotLike {
  readonly runState: ScreenRunStateLike;
  readonly bests: { readonly bestScore: number; readonly bestCombo: number };
}

/** Title logo geometry (manifest §4.4: 560x220). */
const TITLE_LOGO_WIDTH = 560;
const TITLE_LOGO_HEIGHT = 220;
const TITLE_LOGO_Y = 190;

/** Game Over panel geometry (manifest §4.4: 560x420). */
const PANEL_WIDTH = 560;
const PANEL_HEIGHT = 420;
const PANEL_Y = 230;

/** New Best badge geometry (manifest §4.4: 360x96). */
const NEW_BEST_WIDTH = 360;
const NEW_BEST_HEIGHT = 96;

/**
 * Secondary key-hint baseline inside the Prompt Band.
 *
 * The 14px hint is drawn with `textBaseline = 'middle'`, so its glyph box spans
 * 903..917. The 20px primary prompt sits on the ADR-010 baseline (944) with a
 * glyph box of 934..954. Placing the hint above the prompt keeps both boxes
 * inside LAYOUT_BANDS.PROMPT_TOP_PX..PROMPT_BOTTOM_PX (880..960) with a 17px
 * gap, so the two lines never overlap on the Title or Game Over screens.
 */
const KEY_HINT_BASELINE_Y = 910;

/** Shared secondary key hint text. */
const KEY_HINT_TEXT = 'M Mute  \u00b7  Esc Quit';

/**
 * Draw the Title screen.
 *
 * Returns immediately unless the run is in the `'Title'` state, so Playing and
 * Game Over frames never show the logo, subtitle, or start prompt.
 *
 * @param ctx Structural 2D drawing context.
 * @param atlas Loaded sprite atlas providing `title-logo`.
 * @param snapshot Read-only snapshot subset.
 * @param animationView Current animation view (prompt pulse alpha).
 */
export function drawTitleScreen(
  ctx: ScreenDrawingContext,
  atlas: SpriteAtlas,
  snapshot: ScreenSnapshotLike,
  animationView: AnimationView,
): void {
  if (snapshot.runState.state !== 'Title') {
    return;
  }

  const centerX = LAYOUT_BANDS.VIEWPORT_WIDTH_PX / 2;

  ctx.save();

  // Wordmark centered in the upper playfield.
  ctx.drawImage(
    atlas.get('title-logo'),
    (LAYOUT_BANDS.VIEWPORT_WIDTH_PX - TITLE_LOGO_WIDTH) / 2,
    TITLE_LOGO_Y,
    TITLE_LOGO_WIDTH,
    TITLE_LOGO_HEIGHT,
  );

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Subtitle.
  ctx.font = fontSpec(TYPOGRAPHY.WEIGHT_MEDIUM, 18);
  ctx.fillStyle = PALETTE.HUD_MUTED;
  ctx.fillText('ONE BUTTON. PURE PRECISION.', centerX, 392);

  // Optional persisted best score readout.
  if (snapshot.bests.bestScore > 0) {
    ctx.fillText(`BEST ${String(snapshot.bests.bestScore)}`, centerX, 434);
  }

  // Primary prompt at the ADR-010 prompt baseline, pulsing with promptAlpha.
  ctx.globalAlpha = animationView.promptAlpha;
  ctx.font = fontSpec(TYPOGRAPHY.WEIGHT_BOLD, 20);
  ctx.fillStyle = PALETTE.HUD_TEXT;
  ctx.fillText('PRESS SPACE OR CLICK TO START', centerX, LAYOUT_BANDS.PROMPT_BASELINE_Y_PX);

  // Secondary key hint.
  ctx.globalAlpha = 1;
  ctx.font = fontSpec(TYPOGRAPHY.WEIGHT_REGULAR, 14);
  ctx.fillStyle = PALETTE.HUD_MUTED;
  ctx.fillText(KEY_HINT_TEXT, centerX, KEY_HINT_BASELINE_Y);

  ctx.restore();
}

/**
 * Draw the Game Over screen.
 *
 * Returns immediately unless the run is in the `'GameOver'` state. The panel
 * fades and slides in through `animationView.gameOverAlpha`/`gameOverOffsetY`,
 * and the New Best badge appears only when `animationView.newBestVisible` is set.
 *
 * @param ctx Structural 2D drawing context.
 * @param atlas Loaded sprite atlas providing `panel-gameover` and `new-best`.
 * @param snapshot Read-only snapshot subset.
 * @param animationView Current animation view (entrance and New Best progress).
 */
export function drawGameOverScreen(
  ctx: ScreenDrawingContext,
  atlas: SpriteAtlas,
  snapshot: ScreenSnapshotLike,
  animationView: AnimationView,
): void {
  if (snapshot.runState.state !== 'GameOver') {
    return;
  }

  const centerX = LAYOUT_BANDS.VIEWPORT_WIDTH_PX / 2;
  const panelX = (LAYOUT_BANDS.VIEWPORT_WIDTH_PX - PANEL_WIDTH) / 2;
  const panelY = PANEL_Y + animationView.gameOverOffsetY;

  ctx.save();

  // Panel entrance: fade and vertical slide.
  ctx.globalAlpha = animationView.gameOverAlpha;
  ctx.drawImage(atlas.get('panel-gameover'), panelX, panelY, PANEL_WIDTH, PANEL_HEIGHT);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Heading.
  ctx.font = fontSpec(TYPOGRAPHY.WEIGHT_BOLD, 36);
  ctx.fillStyle = PALETTE.HUD_TEXT;
  ctx.fillText('GAME OVER', centerX, panelY + 64);

  // Final score.
  ctx.font = fontSpec(TYPOGRAPHY.WEIGHT_MEDIUM, 16);
  ctx.fillStyle = PALETTE.HUD_MUTED;
  ctx.fillText('SCORE', centerX, panelY + 128);

  ctx.font = fontSpec(TYPOGRAPHY.WEIGHT_BOLD, 48);
  ctx.fillStyle = PALETTE.HUD_TEXT;
  ctx.fillText(String(snapshot.runState.score), centerX, panelY + 174);

  // Best score and best combo.
  ctx.font = fontSpec(TYPOGRAPHY.WEIGHT_MEDIUM, 20);
  ctx.fillStyle = PALETTE.HUD_MUTED;
  ctx.fillText(
    `BEST ${String(snapshot.bests.bestScore)}   \u00b7   BEST COMBO ${String(snapshot.bests.bestCombo)}`,
    centerX,
    panelY + 244,
  );

  // Conditional New Best badge, scaled by entrance progress.
  if (animationView.newBestVisible) {
    const scale = 0.75 + 0.25 * animationView.newBestProgress;
    const badgeWidth = NEW_BEST_WIDTH * scale;
    const badgeHeight = NEW_BEST_HEIGHT * scale;
    ctx.drawImage(
      atlas.get('new-best'),
      centerX - badgeWidth / 2,
      panelY + 328 - badgeHeight / 2,
      badgeWidth,
      badgeHeight,
    );
  }

  // Restart prompt at the ADR-010 prompt baseline, pulsing with promptAlpha.
  ctx.globalAlpha = animationView.promptAlpha;
  ctx.font = fontSpec(TYPOGRAPHY.WEIGHT_BOLD, 20);
  ctx.fillStyle = PALETTE.HUD_TEXT;
  ctx.fillText('PRESS R TO RESTART', centerX, LAYOUT_BANDS.PROMPT_BASELINE_Y_PX);

  // Secondary key hint.
  ctx.globalAlpha = 1;
  ctx.font = fontSpec(TYPOGRAPHY.WEIGHT_REGULAR, 14);
  ctx.fillStyle = PALETTE.HUD_MUTED;
  ctx.fillText(KEY_HINT_TEXT, centerX, KEY_HINT_BASELINE_Y);

  ctx.restore();
}
