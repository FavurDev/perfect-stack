/**
 * Behavioral suite for presentation-only camera projection and ADR-009/ADR-010
 * layout regimes (Sprint 1 Task 3).
 *
 * Covers screen-only projection, camera-offset and shake independence from
 * authoritative geometry and Perfect results, the early (levels 0..7) and tracked
 * (levels >= 8) layout regimes, the ADR-010 base overlay inside the bottom prompt
 * band, and invalid camera inputs.
 */
import { describe, expect, it } from 'vitest';
import {
  BASE_BOTTOM_Y_PX,
  BASE_TOP_Y_PX,
  CAMERA_TRACK_THRESHOLD_LEVEL,
  DEFAULT_SIM_CONFIG,
  GeometryInvariantError,
  InvalidConfigError,
  InvalidNumericStateError,
  PLAYFIELD_BAND_BOTTOM_PX,
  PLAYFIELD_BAND_TOP_PX,
  PROMPT_BAND_BOTTOM_PX,
  PROMPT_BAND_TOP_PX,
  PROMPT_BASELINE_Y_PX,
  PROMPT_CLEARANCE_PX,
  TRACKED_SUPPORT_TOP_Y_PX,
} from '../src/simulation/constants';
import {
  applyShake,
  cameraOffsetFor,
  evaluateLayoutRegime,
  worldToScreen,
} from '../src/simulation/camera';
import { computeOverlap } from '../src/simulation/geometry';
import { isPerfect, resolvePerfect } from '../src/simulation/perfect';
import { createBaseSlab } from '../src/simulation/slab';
import type { Slab } from '../src/simulation/types';

/** Build a slab with explicit overrides for focused camera cases. */
function makeSlab(overrides: Partial<Slab>): Slab {
  return {
    id: 1,
    level: 1,
    centerX: 360,
    width: 200,
    height: 48,
    role: 'placed',
    direction: 1,
    speed: 0,
    scored: false,
    ...overrides,
  };
}

describe('camera and shake independence', () => {
  const offsets: readonly number[] = [0, 100, 320, 1200];
  const shakes: readonly number[] = [0, -14.5, 18.25];

  it('changes projected screen Y only and never alters authoritative geometry or Perfect results', () => {
    // Arrange
    const support = makeSlab({ level: 10, centerX: 360, width: 200 });
    const moving = makeSlab({ level: 11, centerX: 362, width: 200 });
    const supportSnapshot = { ...support };
    const movingSnapshot = { ...moving };

    // Act / Assert — every offset/shake combination
    for (const offset of offsets) {
      for (const shake of shakes) {
        const shakenOffset = applyShake(offset, shake);
        const screenPos = worldToScreen(moving, shakenOffset, DEFAULT_SIM_CONFIG);
        const overlap = computeOverlap(support, moving);
        const perfect = isPerfect(support, moving, DEFAULT_SIM_CONFIG);
        const placement = resolvePerfect(support, moving, overlap, DEFAULT_SIM_CONFIG);

        // Screen projection: X is untouched, Y shifts by exactly the shaken offset
        expect(screenPos.x).toBe(moving.centerX);
        expect(screenPos.x).toBe(362);
        expect(screenPos.y).toBeCloseTo(352 + shakenOffset, 10);

        // Authoritative geometry and Perfect results are identical across all offsets/shakes
        expect(overlap).toEqual(computeOverlap(supportSnapshot, movingSnapshot));
        expect(perfect).toBe(true);
        expect(placement.kind).toBe('perfect');
        expect(placement.survivingWidth).toBe(200);
        expect(placement.comboAfter).toBe(1);
        expect(placement.scoreAfter).toBe(1);
      }
    }

    // Inputs are never mutated
    expect(support).toEqual(supportSnapshot);
    expect(moving).toEqual(movingSnapshot);
  });
});

describe('ADR-009 early layout regime', () => {
  it('keeps cameraOffset at 0 for levels 0..7 with slabs near base y=880', () => {
    // Arrange
    const base = createBaseSlab(DEFAULT_SIM_CONFIG);
    const level1Active = makeSlab({ level: 1, centerX: 120, width: 240, role: 'moving' });

    // Act / Assert — every early level is untracked
    for (let level = 0; level < CAMERA_TRACK_THRESHOLD_LEVEL; level += 1) {
      expect(cameraOffsetFor(level, DEFAULT_SIM_CONFIG)).toBe(0);
    }

    // Base projects to the fixed base top
    expect(worldToScreen(base, 0, DEFAULT_SIM_CONFIG)).toEqual({ x: 360, y: 880 });

    // Early regime: base support at 880, active level 1 at 832..880
    const early = evaluateLayoutRegime(base, level1Active, DEFAULT_SIM_CONFIG);
    expect(early.regime).toBe('early');
    expect(early.cameraOffset).toBe(0);
    expect(early.supportTopY).toBe(880);
    expect(early.activeTopY).toBe(832);
    expect(early.activeBottomY).toBe(880);
    expect(early.withinPlayfieldBand).toBe(false);

    // Level 7 support is still early (untracked) even though it sits inside the band
    const level7Support = makeSlab({ level: 7, centerX: 360, width: 200 });
    const level8Active = makeSlab({ level: 8, centerX: 360, width: 200, role: 'moving' });
    const lateEarly = evaluateLayoutRegime(level7Support, level8Active, DEFAULT_SIM_CONFIG);
    expect(lateEarly.regime).toBe('early');
    expect(lateEarly.cameraOffset).toBe(0);
    expect(lateEarly.supportTopY).toBe(544);
    expect(lateEarly.activeTopY).toBe(496);
    expect(lateEarly.activeBottomY).toBe(544);
    expect(lateEarly.withinPlayfieldBand).toBe(true);
  });
});

describe('ADR-009 tracked layout regime', () => {
  const supportLevels: readonly number[] = [8, 12, 25, 60];

  it('keeps support top at y=720 and active slab within playfield band [240, 720]', () => {
    // Arrange / Act / Assert — each tracked support level
    for (const supportLevel of supportLevels) {
      const support = makeSlab({ level: supportLevel, centerX: 360, width: 200 });
      const active = makeSlab({
        level: supportLevel + 1,
        centerX: 360,
        width: 200,
        role: 'moving',
      });

      const layout = evaluateLayoutRegime(support, active, DEFAULT_SIM_CONFIG);

      expect(layout.regime).toBe('tracked');
      expect(layout.cameraOffset).toBeGreaterThan(0);
      expect(layout.supportTopY).toBe(TRACKED_SUPPORT_TOP_Y_PX);
      expect(layout.supportTopY).toBe(720);
      expect(layout.activeTopY).toBe(672);
      expect(layout.activeBottomY).toBe(720);
      expect(layout.withinPlayfieldBand).toBe(true);
      expect(layout.activeTopY).toBeGreaterThanOrEqual(PLAYFIELD_BAND_TOP_PX);
      expect(layout.activeBottomY).toBeLessThanOrEqual(PLAYFIELD_BAND_BOTTOM_PX);
    }

    // Camera offset engages at level 8 and grows by 48 px per level
    expect(cameraOffsetFor(8, DEFAULT_SIM_CONFIG)).toBe(224);
    expect(cameraOffsetFor(12, DEFAULT_SIM_CONFIG)).toBe(416);
    expect(cameraOffsetFor(12, DEFAULT_SIM_CONFIG) - cameraOffsetFor(8, DEFAULT_SIM_CONFIG)).toBe(
      4 * 48,
    );
  });
});

describe('ADR-010 base overlay region', () => {
  it('places the base inside the bottom prompt band with 16 px prompt clearance', () => {
    // Arrange
    const base = createBaseSlab(DEFAULT_SIM_CONFIG);

    // Act
    const baseTop = worldToScreen(base, 0, DEFAULT_SIM_CONFIG).y;
    const baseBottom = baseTop + base.height;

    // Assert
    expect(baseTop).toBe(BASE_TOP_Y_PX);
    expect(baseTop).toBe(880);
    expect(baseBottom).toBe(BASE_BOTTOM_Y_PX);
    expect(baseBottom).toBe(928);
    expect(baseTop).toBeGreaterThanOrEqual(PROMPT_BAND_TOP_PX);
    expect(baseBottom).toBeLessThanOrEqual(PROMPT_BAND_BOTTOM_PX);
    expect(PROMPT_BAND_TOP_PX).toBe(880);
    expect(PROMPT_BAND_BOTTOM_PX).toBe(960);
    expect(PROMPT_BASELINE_Y_PX - baseBottom).toBe(PROMPT_CLEARANCE_PX);
    expect(PROMPT_BASELINE_Y_PX - baseBottom).toBe(16);
  });
});

describe('camera invalid input rejections', () => {
  it('rejects invalid towerHeight, offsets, shake, and slab geometry', () => {
    // Arrange
    const validSlab = makeSlab({ level: 10, centerX: 360, width: 200, height: 48 });

    // Act / Assert — invalid towerHeight
    expect(() => cameraOffsetFor(-1, DEFAULT_SIM_CONFIG)).toThrow(InvalidConfigError);
    expect(() => cameraOffsetFor(1.5, DEFAULT_SIM_CONFIG)).toThrow(InvalidConfigError);
    expect(() => cameraOffsetFor(Number.NaN, DEFAULT_SIM_CONFIG)).toThrow(InvalidNumericStateError);

    // Act / Assert — non-finite camera offset and shake
    expect(() => worldToScreen(validSlab, Number.NaN, DEFAULT_SIM_CONFIG)).toThrow(
      InvalidNumericStateError,
    );
    expect(() => applyShake(0, Number.POSITIVE_INFINITY)).toThrow(InvalidNumericStateError);
    expect(() => applyShake(Number.NaN, 0)).toThrow(InvalidNumericStateError);

    // Act / Assert — invalid slab level and non-positive dimensions
    expect(() => worldToScreen(makeSlab({ level: -1 }), 0, DEFAULT_SIM_CONFIG)).toThrow(
      InvalidConfigError,
    );
    expect(() => worldToScreen(makeSlab({ height: 0 }), 0, DEFAULT_SIM_CONFIG)).toThrow(
      GeometryInvariantError,
    );
    expect(() => worldToScreen(makeSlab({ width: 0 }), 0, DEFAULT_SIM_CONFIG)).toThrow(
      GeometryInvariantError,
    );
  });
});
