/**
 * @fileoverview Deterministic, presentation-only animation controller.
 *
 * Selects and times the manifest-defined visual effects (settle, cut-face
 * flash, Perfect pulse, milestone burst, miss shatter), the bounded camera
 * shake, and the screen entrances from `docs/asset-ui-manifest.md` §4.5. Every
 * timer advances only through an explicit `dtMs`; nothing reads the wall clock
 * or `Math.random`, and no input snapshot is ever mutated.
 *
 * Pure and headless: no DOM, Electron, or filesystem dependency.
 */

import { InvalidNumericStateError } from '../simulation/constants.js';
import type { CosmeticOverhang, GameState, PlacementResult, Slab } from '../simulation/types.js';

/** Visual effect kinds emitted by the animation controller. */
export type AnimationEffectKind =
  'settle' | 'cut-face-flash' | 'perfect-pulse' | 'milestone-burst' | 'miss-shatter';

/** Side of a surviving slab that exposes a cut face. */
export type CutSide = 'left' | 'right';

/** One active, timed visual effect. */
export interface ActiveVisualEffect {
  readonly kind: AnimationEffectKind;
  readonly elapsedMs: number;
  readonly durationMs: number;
  readonly centerX: number;
  readonly level: number;
  readonly width: number;
  readonly height: number;
  readonly cutSides: readonly CutSide[];
}

/** Immutable read-only view of the animation state for one frame. */
export interface AnimationView {
  readonly effects: readonly ActiveVisualEffect[];
  readonly shimmerAlpha: number;
  readonly promptAlpha: number;
  readonly cameraOffset: number;
  readonly shakeOffsetPx: number;
  readonly gameOverAlpha: number;
  readonly gameOverOffsetY: number;
  readonly newBestVisible: boolean;
  readonly newBestProgress: number;
}

/** Presentation-only animation controller contract. */
export interface AnimationController {
  /**
   * Select effects for one placement descriptor. Reads inputs only.
   *
   * @param result Placement outcome descriptor.
   * @param anchorSlab Slab the effects anchor to, or `null` for the tower axis.
   * @param overhangs Cosmetic overhang descriptors spawned by the placement.
   */
  onPlacement(
    result: PlacementResult,
    anchorSlab: Slab | null,
    overhangs: readonly CosmeticOverhang[],
  ): void;
  /** React to a game-state transition (Game Over entrance, resets). */
  onStateTransition(prevState: GameState, nextState: GameState, isNewBest: boolean): void;
  /**
   * Advance every timer by `dtMs`.
   *
   * @throws InvalidNumericStateError If `dtMs` is negative/non-finite or
   *   `targetCameraOffset` is non-finite (no state mutation).
   */
  advance(dtMs: number, targetCameraOffset: number): void;
  /** Snapshot the current animation state for rendering. */
  getView(): AnimationView;
  /** Clear all transient effects and entrances, resetting the camera offset. */
  reset(initialOffset?: number): void;
  /** Release all transient state; idempotent. */
  dispose(): void;
  /** Whether {@link dispose} has been called. */
  isDisposed(): boolean;
}

/** Manifest §4.5 timings and derived presentation constants (milliseconds). */
export const ANIMATION_DURATIONS_MS = Object.freeze({
  SETTLE_MS: 120,
  CUT_FACE_FLASH_MS: 180,
  PERFECT_PULSE_MS: 400,
  MILESTONE_BURST_MS: 900,
  MISS_SHATTER_MS: 600,
  MISS_SHAKE_MS: 180,
  MISS_SHAKE_AMPLITUDE_PX: 6,
  CAMERA_EASE_MS: 180,
  GAME_OVER_ENTRANCE_MS: 240,
  NEW_BEST_ENTRANCE_MS: 360,
  SHIMMER_CYCLE_MS: 1200,
  PROMPT_PULSE_CYCLE_MS: 1800,
  MAX_ACTIVE_EFFECTS: 16,
} as const);

/** Clamp a value into `[0, 1]`. */
function clamp01(value: number): number {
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
  const clamped = clamp01(t);
  const inverse = 1 - clamped;
  return 1 - inverse * inverse * inverse;
}

/** Derive the unique cut sides for a sliced placement. */
function cutSidesFor(result: PlacementResult, overhangs: readonly CosmeticOverhang[]): CutSide[] {
  const sides: CutSide[] = [];
  for (const overhang of overhangs) {
    if (!sides.includes(overhang.side)) {
      sides.push(overhang.side);
    }
  }
  if (sides.length === 0) {
    if (result.leftOverhang > 0) {
      sides.push('left');
    }
    if (result.rightOverhang > 0) {
      sides.push('right');
    }
  }
  if (sides.length === 0) {
    sides.push('right');
  }
  return sides;
}

/**
 * Create a deterministic animation controller.
 *
 * @param initialCameraOffset Initial presentation-only camera offset in pixels.
 * @returns An {@link AnimationController}.
 * @throws InvalidNumericStateError If `initialCameraOffset` is non-finite.
 */
export function createAnimationController(initialCameraOffset = 0): AnimationController {
  if (!Number.isFinite(initialCameraOffset)) {
    throw new InvalidNumericStateError('initialCameraOffset', initialCameraOffset);
  }

  let disposed = false;
  let effects: ActiveVisualEffect[] = [];
  let shimmerPhaseMs = 0;
  let promptPhaseMs = 0;
  let cameraOffset = initialCameraOffset;
  let cameraStartOffset = initialCameraOffset;
  let cameraTargetOffset = initialCameraOffset;
  let cameraEaseElapsedMs: number = ANIMATION_DURATIONS_MS.CAMERA_EASE_MS;
  let shakeElapsedMs: number = ANIMATION_DURATIONS_MS.MISS_SHAKE_MS;
  let gameOverElapsedMs: number = ANIMATION_DURATIONS_MS.GAME_OVER_ENTRANCE_MS;
  let gameOverActive = false;
  let newBestElapsedMs: number = ANIMATION_DURATIONS_MS.NEW_BEST_ENTRANCE_MS;
  let newBestActive = false;

  const pushEffect = (effect: ActiveVisualEffect): void => {
    effects.push(effect);
    while (effects.length > ANIMATION_DURATIONS_MS.MAX_ACTIVE_EFFECTS) {
      effects.shift();
    }
  };

  const onPlacement = (
    result: PlacementResult,
    anchorSlab: Slab | null,
    overhangs: readonly CosmeticOverhang[],
  ): void => {
    if (disposed) {
      return;
    }
    const centerX = anchorSlab === null ? 360 : anchorSlab.centerX;
    const level = anchorSlab === null ? 0 : anchorSlab.level;
    const width = anchorSlab === null ? 0 : anchorSlab.width;
    const height = anchorSlab === null ? 48 : anchorSlab.height;

    const base = { elapsedMs: 0, centerX, level, width, height } as const;

    if (result.kind === 'miss') {
      pushEffect({
        ...base,
        kind: 'miss-shatter',
        durationMs: ANIMATION_DURATIONS_MS.MISS_SHATTER_MS,
        cutSides: [],
      });
      shakeElapsedMs = 0;
      return;
    }

    pushEffect({
      ...base,
      kind: 'settle',
      durationMs: ANIMATION_DURATIONS_MS.SETTLE_MS,
      cutSides: [],
    });

    if (result.kind === 'success' && result.overhangWidth > 0) {
      pushEffect({
        ...base,
        kind: 'cut-face-flash',
        durationMs: ANIMATION_DURATIONS_MS.CUT_FACE_FLASH_MS,
        cutSides: cutSidesFor(result, overhangs),
      });
    }

    if (result.kind === 'perfect') {
      pushEffect({
        ...base,
        kind: 'perfect-pulse',
        durationMs: ANIMATION_DURATIONS_MS.PERFECT_PULSE_MS,
        cutSides: [],
      });
    }

    if (result.milestoneFired) {
      pushEffect({
        ...base,
        kind: 'milestone-burst',
        durationMs: ANIMATION_DURATIONS_MS.MILESTONE_BURST_MS,
        cutSides: [],
      });
    }
  };

  const reset = (initialOffset = 0): void => {
    if (disposed) {
      return;
    }
    if (!Number.isFinite(initialOffset)) {
      throw new InvalidNumericStateError('initialOffset', initialOffset);
    }
    effects = [];
    cameraOffset = initialOffset;
    cameraStartOffset = initialOffset;
    cameraTargetOffset = initialOffset;
    cameraEaseElapsedMs = ANIMATION_DURATIONS_MS.CAMERA_EASE_MS;
    shakeElapsedMs = ANIMATION_DURATIONS_MS.MISS_SHAKE_MS;
    gameOverActive = false;
    gameOverElapsedMs = ANIMATION_DURATIONS_MS.GAME_OVER_ENTRANCE_MS;
    newBestActive = false;
    newBestElapsedMs = ANIMATION_DURATIONS_MS.NEW_BEST_ENTRANCE_MS;
  };

  const onStateTransition = (
    prevState: GameState,
    nextState: GameState,
    isNewBest: boolean,
  ): void => {
    if (disposed) {
      return;
    }
    if (nextState === 'GameOver' && prevState !== 'GameOver') {
      gameOverActive = true;
      gameOverElapsedMs = 0;
      newBestActive = isNewBest;
      newBestElapsedMs = 0;
    } else if (nextState === 'Title') {
      reset(0);
    } else if (nextState === 'Playing' && prevState === 'GameOver') {
      reset(0);
    }
  };

  const advance = (dtMs: number, targetCameraOffset: number): void => {
    if (disposed) {
      return;
    }
    if (!Number.isFinite(dtMs) || dtMs < 0) {
      throw new InvalidNumericStateError('dtMs', dtMs);
    }
    if (!Number.isFinite(targetCameraOffset)) {
      throw new InvalidNumericStateError('targetCameraOffset', targetCameraOffset);
    }

    shimmerPhaseMs = (shimmerPhaseMs + dtMs) % ANIMATION_DURATIONS_MS.SHIMMER_CYCLE_MS;
    promptPhaseMs = (promptPhaseMs + dtMs) % ANIMATION_DURATIONS_MS.PROMPT_PULSE_CYCLE_MS;

    if (targetCameraOffset !== cameraTargetOffset) {
      cameraStartOffset = cameraOffset;
      cameraTargetOffset = targetCameraOffset;
      cameraEaseElapsedMs = 0;
    }
    if (cameraEaseElapsedMs < ANIMATION_DURATIONS_MS.CAMERA_EASE_MS) {
      cameraEaseElapsedMs = Math.min(
        cameraEaseElapsedMs + dtMs,
        ANIMATION_DURATIONS_MS.CAMERA_EASE_MS,
      );
      const t = easeOutCubic(cameraEaseElapsedMs / ANIMATION_DURATIONS_MS.CAMERA_EASE_MS);
      cameraOffset = cameraStartOffset + (cameraTargetOffset - cameraStartOffset) * t;
    } else {
      cameraOffset = cameraTargetOffset;
    }

    if (shakeElapsedMs < ANIMATION_DURATIONS_MS.MISS_SHAKE_MS) {
      shakeElapsedMs = Math.min(shakeElapsedMs + dtMs, ANIMATION_DURATIONS_MS.MISS_SHAKE_MS);
    }

    if (gameOverActive && gameOverElapsedMs < ANIMATION_DURATIONS_MS.GAME_OVER_ENTRANCE_MS) {
      gameOverElapsedMs = Math.min(
        gameOverElapsedMs + dtMs,
        ANIMATION_DURATIONS_MS.GAME_OVER_ENTRANCE_MS,
      );
    }
    if (newBestActive && newBestElapsedMs < ANIMATION_DURATIONS_MS.NEW_BEST_ENTRANCE_MS) {
      newBestElapsedMs = Math.min(
        newBestElapsedMs + dtMs,
        ANIMATION_DURATIONS_MS.NEW_BEST_ENTRANCE_MS,
      );
    }

    const nextEffects: ActiveVisualEffect[] = [];
    for (const effect of effects) {
      const nextElapsed = effect.elapsedMs + dtMs;
      if (nextElapsed < effect.durationMs) {
        nextEffects.push({ ...effect, elapsedMs: nextElapsed });
      }
    }
    effects = nextEffects;
  };

  const getView = (): AnimationView => {
    const shimmerNormalized =
      0.5 +
      0.5 * Math.sin((shimmerPhaseMs / ANIMATION_DURATIONS_MS.SHIMMER_CYCLE_MS) * 2 * Math.PI);
    const shimmerAlpha = 0.85 + 0.15 * shimmerNormalized;
    const promptNormalized =
      0.5 +
      0.5 * Math.sin((promptPhaseMs / ANIMATION_DURATIONS_MS.PROMPT_PULSE_CYCLE_MS) * 2 * Math.PI);
    const promptAlpha = 0.55 + 0.45 * promptNormalized;

    let shakeOffsetPx = 0;
    if (shakeElapsedMs < ANIMATION_DURATIONS_MS.MISS_SHAKE_MS) {
      const shakeT = shakeElapsedMs / ANIMATION_DURATIONS_MS.MISS_SHAKE_MS;
      shakeOffsetPx =
        ANIMATION_DURATIONS_MS.MISS_SHAKE_AMPLITUDE_PX *
        (1 - shakeT) *
        Math.sin(shakeT * 6 * Math.PI);
    }

    const gameOverProgress = gameOverActive
      ? easeOutCubic(gameOverElapsedMs / ANIMATION_DURATIONS_MS.GAME_OVER_ENTRANCE_MS)
      : 1;
    const newBestProgress = newBestActive
      ? easeOutCubic(newBestElapsedMs / ANIMATION_DURATIONS_MS.NEW_BEST_ENTRANCE_MS)
      : 0;

    return Object.freeze({
      effects: Object.freeze(effects.map((effect) => Object.freeze({ ...effect }))),
      shimmerAlpha,
      promptAlpha,
      cameraOffset,
      shakeOffsetPx,
      gameOverAlpha: gameOverProgress,
      gameOverOffsetY: (1 - gameOverProgress) * 18,
      newBestVisible: newBestActive,
      newBestProgress,
    });
  };

  const dispose = (): void => {
    effects = [];
    gameOverActive = false;
    newBestActive = false;
    shakeElapsedMs = ANIMATION_DURATIONS_MS.MISS_SHAKE_MS;
    disposed = true;
  };

  return {
    onPlacement,
    onStateTransition,
    advance,
    getView,
    reset,
    dispose,
    isDisposed: () => disposed,
  };
}
