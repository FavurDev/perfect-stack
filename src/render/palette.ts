/**
 * @fileoverview Locked Aurora Slate presentation tokens.
 *
 * Single source of truth for the 16 palette tokens, Space Grotesk typography
 * constants, the 720x960 layout bands, and the slab readability metrics defined
 * in `docs/asset-ui-manifest.md` (§3, §5.1, §6.2). Render modules should
 * reference these tokens and bands rather than hardcoding colours; some
 * screen/HUD modules still place elements with local coordinates.
 *
 * Pure and headless: no DOM, Electron, or filesystem dependency.
 */

/** Frozen Aurora Slate palette — the 16 locked tokens from manifest §3. */
export const PALETTE = Object.freeze({
  BG_DEEP: '#0B1026',
  BG_MID: '#141B3D',
  BG_RIDGE: '#1E2A5A',
  SLAB_FILL: '#2E4A8C',
  SLAB_EDGE: '#7FD8FF',
  SLAB_ACTIVE: '#4FA8FF',
  SLAB_ACTIVE_EDGE: '#E8F7FF',
  CUT_FACE: '#FFB347',
  CUT_FACE_GLOW: '#FFD98A',
  PERFECT: '#5CF2E0',
  COMBO_MILESTONE: '#FFE066',
  MISS: '#FF5C7A',
  NEW_BEST: '#FFD166',
  HUD_TEXT: '#F2F6FF',
  HUD_MUTED: '#8FA3C8',
  PANEL_FILL: '#0E1530',
} as const);

/** Frozen Space Grotesk typography primitives from manifest §6.2. */
export const TYPOGRAPHY = Object.freeze({
  FONT_FAMILY: "'Space Grotesk', sans-serif",
  WEIGHT_REGULAR: 400,
  WEIGHT_MEDIUM: 500,
  WEIGHT_BOLD: 700,
  HUD_SCORE_PX: 48,
  DEBUG_OVERLAY_PX: 12,
} as const);

/** Frozen 720x960 layout bands from manifest §5.1 and ADR-010. */
export const LAYOUT_BANDS = Object.freeze({
  VIEWPORT_WIDTH_PX: 720,
  VIEWPORT_HEIGHT_PX: 960,
  HUD_TOP_PX: 0,
  HUD_BOTTOM_PX: 96,
  PLAYFIELD_TOP_PX: 96,
  PLAYFIELD_BOTTOM_PX: 880,
  PROMPT_TOP_PX: 880,
  PROMPT_BOTTOM_PX: 960,
  PROMPT_BASELINE_Y_PX: 944,
} as const);

/** Frozen slab readability metrics from manifest §3 (R1–R6). */
export const READABILITY_METRICS = Object.freeze({
  SLAB_OUTLINE_PX: 2,
  CUT_FACE_WIDTH_PX: 4,
  OVERHANG_GAP_PX: 2,
} as const);

/**
 * Build a CSS `font` shorthand string for the locked Space Grotesk family.
 *
 * @param weight Font weight (e.g. `TYPOGRAPHY.WEIGHT_BOLD`).
 * @param sizePx Font size in logical pixels.
 * @returns A CSS font shorthand such as `"700 48px 'Space Grotesk', sans-serif"`.
 */
export function fontSpec(weight: number, sizePx: number): string {
  return `${String(weight)} ${String(sizePx)}px ${TYPOGRAPHY.FONT_FAMILY}`;
}
