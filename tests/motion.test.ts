/**
 * Behavioral suite for deterministic fixed-step slab motion (Sprint 1 Task 3).
 *
 * Covers initial slab state, explicit one-step and multi-step movement, both
 * travel-boundary reflections with folded overshoot, exact boundary landing,
 * multi-bounce overshoot, frame-chunk independence with bounded catch-up, the
 * named speed clamp, and invalid motion inputs.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIM_CONFIG,
  GeometryInvariantError,
  InvalidConfigError,
  InvalidNumericStateError,
  MAX_CATCHUP_STEPS,
  MAX_SLAB_SPEED_PX_PER_STEP,
} from '../src/simulation/constants';
import {
  advanceFixedSteps,
  createBaseSlab,
  createMovingSlab,
  intervalOf,
  stepSlab,
} from '../src/simulation/slab';
import type { SimConfig, Slab } from '../src/simulation/types';

/** Build a moving slab with explicit overrides for focused motion cases. */
function makeSlab(overrides: Partial<Slab>): Slab {
  return {
    id: 1,
    level: 1,
    centerX: 360,
    width: 240,
    height: 48,
    role: 'moving',
    direction: 1,
    speed: 4,
    scored: false,
    ...overrides,
  };
}

describe('createBaseSlab', () => {
  it('initializes the foundation at the base axis', () => {
    // Arrange
    const config = DEFAULT_SIM_CONFIG;

    // Act
    const base = createBaseSlab(config);

    // Assert
    expect(base).toEqual({
      id: 0,
      level: 0,
      centerX: 360,
      width: 300,
      height: 48,
      role: 'base',
      direction: 1,
      speed: 0,
      scored: false,
    });
    expect(intervalOf(base)).toEqual([210, 510]);
  });
});

describe('createMovingSlab', () => {
  it('initializes level 1 and later levels with inherited support width', () => {
    // Arrange
    const base = createBaseSlab(DEFAULT_SIM_CONFIG);
    const narrowedSupport: Slab = { ...base, level: 2, width: 175, role: 'placed' };

    // Act
    const m1 = createMovingSlab(1, base, 1, DEFAULT_SIM_CONFIG);
    const m2 = createMovingSlab(3, narrowedSupport, -1, DEFAULT_SIM_CONFIG, 99);

    // Assert — level 1 spawns at the left travel bound with the default slab width
    expect(m1.id).toBe(1);
    expect(m1.level).toBe(1);
    expect(m1.centerX).toBe(120);
    expect(m1.width).toBe(240);
    expect(m1.height).toBe(48);
    expect(m1.role).toBe('moving');
    expect(m1.direction).toBe(1);
    expect(m1.speed).toBeCloseTo(4.35, 10);
    expect(m1.scored).toBe(false);

    // Assert — later levels inherit the support width and spawn at the right travel bound
    expect(m2.id).toBe(99);
    expect(m2.level).toBe(3);
    expect(m2.centerX).toBe(600);
    expect(m2.width).toBe(175);
    expect(m2.direction).toBe(-1);
    expect(m2.role).toBe('moving');
    expect(m2.scored).toBe(false);
  });

  it('clamps moving slab speed at the named maximum', () => {
    // Arrange
    const base = createBaseSlab(DEFAULT_SIM_CONFIG);

    // Act
    const fast = createMovingSlab(100, base, 1, DEFAULT_SIM_CONFIG);

    // Assert
    expect(fast.speed).toBe(MAX_SLAB_SPEED_PX_PER_STEP);
    expect(fast.speed).toBe(12);
  });
});

describe('stepSlab determinism', () => {
  it('produces identical positions and directions for identical states and explicit steps', () => {
    // Arrange — two independently created level-1 moving slabs
    const base = createBaseSlab(DEFAULT_SIM_CONFIG);
    const a = createMovingSlab(1, base, 1, DEFAULT_SIM_CONFIG);
    const b = createMovingSlab(1, base, 1, DEFAULT_SIM_CONFIG);

    // Act — one explicit step
    const aAfterOne = stepSlab(a, DEFAULT_SIM_CONFIG);
    const bAfterOne = stepSlab(b, DEFAULT_SIM_CONFIG);

    // Assert — one step
    expect(aAfterOne.centerX).toBeCloseTo(124.35, 10);
    expect(bAfterOne.centerX).toBeCloseTo(124.35, 10);
    expect(aAfterOne.centerX).toBe(bAfterOne.centerX);
    expect(aAfterOne.direction).toBe(1);
    expect(bAfterOne.direction).toBe(1);
    expect(aAfterOne.width).toBe(240);

    // Act — 250 further explicit steps
    let aFinal = aAfterOne;
    let bFinal = bAfterOne;
    for (let i = 0; i < 250; i += 1) {
      aFinal = stepSlab(aFinal, DEFAULT_SIM_CONFIG);
      bFinal = stepSlab(bFinal, DEFAULT_SIM_CONFIG);
    }

    // Assert — multi-step
    expect(aFinal.centerX).toBe(bFinal.centerX);
    expect(aFinal.direction).toBe(bFinal.direction);
    expect(aFinal.width).toBe(bFinal.width);
    expect(aFinal.speed).toBe(bFinal.speed);
    expect(aFinal).toEqual(bFinal);
    expect(aFinal.centerX).toBeGreaterThanOrEqual(DEFAULT_SIM_CONFIG.travelMinX);
    expect(aFinal.centerX).toBeLessThanOrEqual(DEFAULT_SIM_CONFIG.travelMaxX);
    expect(Math.abs(aFinal.direction)).toBe(1);
  });
});

describe('stepSlab boundary reflection', () => {
  it('reflects at the right travel boundary with folded overshoot', () => {
    // Arrange
    const slab = makeSlab({ centerX: 598, direction: 1, speed: 5 });

    // Act
    const next = stepSlab(slab, DEFAULT_SIM_CONFIG);

    // Assert — 598 + 5 = 603 crosses 600 by 3, folded back to 597
    expect(next.centerX).toBe(597);
    expect(next.direction).toBe(-1);
    expect(next.width).toBe(slab.width);
  });

  it('reflects at the left travel boundary with folded overshoot', () => {
    // Arrange
    const slab = makeSlab({ centerX: 122, direction: -1, speed: 7 });

    // Act
    const next = stepSlab(slab, DEFAULT_SIM_CONFIG);

    // Assert — 122 - 7 = 115 crosses 120 by 5, folded back to 125
    expect(next.centerX).toBe(125);
    expect(next.direction).toBe(1);
  });

  it('reverses direction on exact boundary landing without stalling or drifting', () => {
    // Arrange
    const atRight = makeSlab({ centerX: 596, direction: 1, speed: 4 });
    const atLeft = makeSlab({ centerX: 124, direction: -1, speed: 4 });

    // Act
    const rightFirst = stepSlab(atRight, DEFAULT_SIM_CONFIG);
    const rightSecond = stepSlab(rightFirst, DEFAULT_SIM_CONFIG);
    const leftFirst = stepSlab(atLeft, DEFAULT_SIM_CONFIG);
    const leftSecond = stepSlab(leftFirst, DEFAULT_SIM_CONFIG);

    // Assert — right boundary touch reverses and the next step moves inward
    expect(rightFirst.centerX).toBe(600);
    expect(rightFirst.direction).toBe(-1);
    expect(rightSecond.centerX).toBe(596);
    expect(rightSecond.direction).toBe(-1);

    // Assert — left boundary touch reverses and the next step moves inward
    expect(leftFirst.centerX).toBe(120);
    expect(leftFirst.direction).toBe(1);
    expect(leftSecond.centerX).toBe(124);
    expect(leftSecond.direction).toBe(1);
  });

  it('folds multi-bounce overshoot when speed exceeds the travel span', () => {
    // Arrange — travel span is 10 px while the slab moves 25 px per step
    const customConfig: SimConfig = {
      ...DEFAULT_SIM_CONFIG,
      travelMinX: 100,
      travelMaxX: 110,
      baseCenterXPx: 105,
      maxSlabSpeedPxPerStep: 25,
    };
    const slab = makeSlab({ centerX: 102, direction: 1, speed: 25 });

    // Act
    const next = stepSlab(slab, customConfig);

    // Assert — 102 + 25 = 127 -> 93 -> 107 with two reflections
    expect(next.centerX).toBe(107);
    expect(next.direction).toBe(1);
    expect(next.centerX).toBeGreaterThanOrEqual(customConfig.travelMinX);
    expect(next.centerX).toBeLessThanOrEqual(customConfig.travelMaxX);
  });
});

describe('advanceFixedSteps', () => {
  it('produces identical state under different frame chunking and bounds catch-up', () => {
    // Arrange — identical initial slab, three different frame-delta chunkings
    const base = createBaseSlab(DEFAULT_SIM_CONFIG);
    const s0 = createMovingSlab(1, base, 1, DEFAULT_SIM_CONFIG);
    const chunkingA = [16.6667, 16.6667, 16.6667, 16.6667, 16.6667, 16.6667];
    const chunkingB = [50.0001, 50.0001];
    const stallFrame = [250];

    // Act
    const resultA = advanceFixedSteps(s0, chunkingA, DEFAULT_SIM_CONFIG);
    const resultB = advanceFixedSteps(s0, chunkingB, DEFAULT_SIM_CONFIG);
    const resultC = advanceFixedSteps(s0, stallFrame, DEFAULT_SIM_CONFIG);

    // Assert — same total time, different splits, identical authoritative state
    expect(resultA.stepsExecuted).toBe(6);
    expect(resultB.stepsExecuted).toBe(6);
    expect(resultA.slab.centerX).toBe(resultB.slab.centerX);
    expect(resultA.slab.direction).toBe(resultB.slab.direction);

    // Assert — a stalled frame is clamped to 100 ms, capped at 5 steps, and drops the remainder
    expect(resultC.stepsExecuted).toBe(MAX_CATCHUP_STEPS);
    expect(resultC.droppedMs).toBeGreaterThan(0);
    expect(resultC.remainingAccumulatorMs).toBe(0);
  });
});

describe('stepSlab stationary and error paths', () => {
  it('returns stationary slabs unchanged as new copies', () => {
    // Arrange
    const base = createBaseSlab(DEFAULT_SIM_CONFIG);
    const stopped = makeSlab({ speed: 0, centerX: 300 });

    // Act
    const baseNext = stepSlab(base, DEFAULT_SIM_CONFIG);
    const stoppedNext = stepSlab(stopped, DEFAULT_SIM_CONFIG);

    // Assert
    expect(baseNext).toEqual(base);
    expect(baseNext).not.toBe(base);
    expect(stoppedNext).toEqual(stopped);
    expect(stoppedNext).not.toBe(stopped);
  });

  it('rejects non-finite, non-positive, and invalid motion inputs', () => {
    // Arrange
    const base = createBaseSlab(DEFAULT_SIM_CONFIG);
    const stopped = makeSlab({ speed: 0 });

    // Act / Assert — non-finite numerics
    expect(() => {
      stepSlab(makeSlab({ centerX: Number.NaN }), DEFAULT_SIM_CONFIG);
    }).toThrow(InvalidNumericStateError);
    expect(() => {
      intervalOf(makeSlab({ centerX: Number.POSITIVE_INFINITY }));
    }).toThrow(InvalidNumericStateError);
    expect(() => {
      advanceFixedSteps(stopped, [-1], DEFAULT_SIM_CONFIG);
    }).toThrow(InvalidNumericStateError);
    expect(() => {
      advanceFixedSteps(stopped, [Number.NaN], DEFAULT_SIM_CONFIG);
    }).toThrow(InvalidNumericStateError);

    // Act / Assert — non-positive widths
    expect(() => {
      intervalOf(makeSlab({ width: 0 }));
    }).toThrow(GeometryInvariantError);
    expect(() => {
      stepSlab(makeSlab({ width: -10 }), DEFAULT_SIM_CONFIG);
    }).toThrow(GeometryInvariantError);
    expect(() => {
      createMovingSlab(1, makeSlab({ width: 0 }), 1, DEFAULT_SIM_CONFIG);
    }).toThrow(GeometryInvariantError);

    // Act / Assert — invalid configuration and identifiers
    expect(() => {
      stepSlab(makeSlab({ speed: -1 }), DEFAULT_SIM_CONFIG);
    }).toThrow(InvalidConfigError);
    expect(() => {
      createMovingSlab(0, base, 1, DEFAULT_SIM_CONFIG);
    }).toThrow(InvalidConfigError);
    expect(() => {
      createMovingSlab(1, base, 1, DEFAULT_SIM_CONFIG, 0);
    }).toThrow(InvalidConfigError);
    expect(() => {
      createMovingSlab(Number.NaN, base, 1, DEFAULT_SIM_CONFIG);
    }).toThrow(InvalidNumericStateError);
  });
});
