/**
 * Behavioral suite for exact horizontal interval geometry (Sprint 1 Task 3).
 *
 * Covers the table-driven overlap cases (exact, left/right overhang, tiny
 * positive overlap, tangent contact, complete miss, mover wider than support),
 * the SOW Appendix A worked example, width conservation within NUMERIC_EPSILON,
 * and invariant/numeric error rejections.
 */
import { describe, expect, it } from 'vitest';
import {
  GeometryInvariantError,
  InvalidNumericStateError,
  NUMERIC_EPSILON,
} from '../src/simulation/constants';
import { assertConservation, computeOverlap, isMiss } from '../src/simulation/geometry';
import { intervalOf } from '../src/simulation/slab';
import type { OverlapResult, Slab } from '../src/simulation/types';

/** Build a slab with explicit overrides for focused geometry cases. */
function makeSlab(overrides: Partial<Slab>): Slab {
  return {
    id: 1,
    level: 1,
    centerX: 360,
    width: 240,
    height: 48,
    role: 'placed',
    direction: 1,
    speed: 0,
    scored: false,
    ...overrides,
  };
}

interface GeometryRow {
  readonly name: string;
  readonly support: Slab;
  readonly moving: Slab;
  readonly overlapLeft: number;
  readonly overlapRight: number;
  readonly overlapWidth: number;
  readonly survivingCenterX: number;
  readonly leftOverhang: number;
  readonly rightOverhang: number;
  readonly overhangWidth: number;
  readonly miss: boolean;
}

const GEOMETRY_ROWS: readonly GeometryRow[] = [
  {
    name: 'exact alignment',
    support: makeSlab({ centerX: 360, width: 240 }),
    moving: makeSlab({ centerX: 360, width: 240 }),
    overlapLeft: 240,
    overlapRight: 480,
    overlapWidth: 240,
    survivingCenterX: 360,
    leftOverhang: 0,
    rightOverhang: 0,
    overhangWidth: 0,
    miss: false,
  },
  {
    name: 'left overhang',
    support: makeSlab({ centerX: 360, width: 240 }),
    moving: makeSlab({ centerX: 320, width: 240 }),
    overlapLeft: 240,
    overlapRight: 440,
    overlapWidth: 200,
    survivingCenterX: 340,
    leftOverhang: 40,
    rightOverhang: 0,
    overhangWidth: 40,
    miss: false,
  },
  {
    name: 'right overhang',
    support: makeSlab({ centerX: 360, width: 240 }),
    moving: makeSlab({ centerX: 390, width: 240 }),
    overlapLeft: 270,
    overlapRight: 480,
    overlapWidth: 210,
    survivingCenterX: 375,
    leftOverhang: 0,
    rightOverhang: 30,
    overhangWidth: 30,
    miss: false,
  },
  {
    name: 'tiny positive overlap',
    support: makeSlab({ centerX: 150, width: 100 }),
    moving: makeSlab({ centerX: 249.999, width: 100 }),
    overlapLeft: 199.999,
    overlapRight: 200,
    overlapWidth: 0.001,
    survivingCenterX: 199.9995,
    leftOverhang: 0,
    rightOverhang: 99.999,
    overhangWidth: 99.999,
    miss: false,
  },
  {
    name: 'tangent contact on the right',
    support: makeSlab({ centerX: 150, width: 100 }),
    moving: makeSlab({ centerX: 250, width: 100 }),
    overlapLeft: 200,
    overlapRight: 200,
    overlapWidth: 0,
    survivingCenterX: 200,
    leftOverhang: 0,
    rightOverhang: 100,
    overhangWidth: 100,
    miss: true,
  },
  {
    name: 'tangent contact on the left',
    support: makeSlab({ centerX: 150, width: 100 }),
    moving: makeSlab({ centerX: 50, width: 100 }),
    overlapLeft: 100,
    overlapRight: 100,
    overlapWidth: 0,
    survivingCenterX: 100,
    leftOverhang: 100,
    rightOverhang: 0,
    overhangWidth: 100,
    miss: true,
  },
  {
    name: 'complete miss on the right',
    support: makeSlab({ centerX: 150, width: 100 }),
    moving: makeSlab({ centerX: 300, width: 100 }),
    overlapLeft: 250,
    overlapRight: 250,
    overlapWidth: 0,
    survivingCenterX: 250,
    leftOverhang: 0,
    rightOverhang: 100,
    overhangWidth: 100,
    miss: true,
  },
  {
    name: 'complete miss on the left',
    support: makeSlab({ centerX: 150, width: 100 }),
    moving: makeSlab({ centerX: 0, width: 100 }),
    overlapLeft: 100,
    overlapRight: 100,
    overlapWidth: 0,
    survivingCenterX: 100,
    leftOverhang: 100,
    rightOverhang: 0,
    overhangWidth: 100,
    miss: true,
  },
  {
    name: 'mover wider than support',
    support: makeSlab({ centerX: 250, width: 100 }),
    moving: makeSlab({ centerX: 250, width: 180 }),
    overlapLeft: 200,
    overlapRight: 300,
    overlapWidth: 100,
    survivingCenterX: 250,
    leftOverhang: 40,
    rightOverhang: 40,
    overhangWidth: 80,
    miss: false,
  },
];

describe('computeOverlap table', () => {
  it.each(GEOMETRY_ROWS)(
    'matches expected interval, center, overhang, and conservation for $name',
    (row) => {
      // Arrange
      const { support, moving } = row;

      // Act
      const result = computeOverlap(support, moving);

      // Assert — interval and derived geometry
      expect(result.overlapLeft).toBeCloseTo(row.overlapLeft, 10);
      expect(result.overlapRight).toBeCloseTo(row.overlapRight, 10);
      expect(result.overlapWidth).toBeCloseTo(row.overlapWidth, 10);
      expect(result.survivingCenterX).toBeCloseTo(row.survivingCenterX, 10);
      expect(result.leftOverhang).toBeCloseTo(row.leftOverhang, 10);
      expect(result.rightOverhang).toBeCloseTo(row.rightOverhang, 10);
      expect(result.overhangWidth).toBeCloseTo(row.overhangWidth, 10);
      expect(isMiss(result)).toBe(row.miss);

      // Assert — no negative authoritative widths
      expect(result.overlapWidth).toBeGreaterThanOrEqual(0);
      expect(result.leftOverhang).toBeGreaterThanOrEqual(0);
      expect(result.rightOverhang).toBeGreaterThanOrEqual(0);
      expect(result.overhangWidth).toBeGreaterThanOrEqual(0);

      // Assert — conservation within NUMERIC_EPSILON
      expect(() => {
        assertConservation(moving.width, result);
      }).not.toThrow();
      expect(result.overlapWidth + result.overhangWidth).toBeCloseTo(moving.width, 10);
    },
  );
});

describe('SOW Appendix A worked geometry example', () => {
  it('reproduces the documented overlap, center, and overhang values', () => {
    // Arrange — support [60, 140], moving [75, 155]
    const support = makeSlab({ centerX: 100, width: 80 });
    const moving = makeSlab({ centerX: 115, width: 80 });
    expect(intervalOf(support)).toEqual([60, 140]);
    expect(intervalOf(moving)).toEqual([75, 155]);

    // Act
    const result = computeOverlap(support, moving);

    // Assert
    expect(result.overlapLeft).toBe(75);
    expect(result.overlapRight).toBe(140);
    expect(result.overlapWidth).toBe(65);
    expect(result.survivingCenterX).toBe(107.5);
    expect(result.leftOverhang).toBe(0);
    expect(result.rightOverhang).toBe(15);
    expect(result.overhangWidth).toBe(15);
    expect(isMiss(result)).toBe(false);
    expect(() => {
      assertConservation(80, result);
    }).not.toThrow();
  });
});

describe('geometry invariant and numeric error rejections', () => {
  it('rejects conservation drift and negative or non-positive widths', () => {
    // Arrange — a corrupted result whose widths exceed the incoming width by 0.01
    const drifted: OverlapResult = {
      overlapLeft: 0,
      overlapRight: 100,
      overlapWidth: 100,
      survivingCenterX: 50,
      leftOverhang: 0,
      rightOverhang: 0.01,
      overhangWidth: 0.01,
    };
    const negativeOverlap: OverlapResult = {
      overlapLeft: 0,
      overlapRight: 0,
      overlapWidth: -1,
      survivingCenterX: 0,
      leftOverhang: 0,
      rightOverhang: 0,
      overhangWidth: 0,
    };
    const negativeOverhang: OverlapResult = {
      overlapLeft: 0,
      overlapRight: 100,
      overlapWidth: 100,
      survivingCenterX: 50,
      leftOverhang: -1,
      rightOverhang: 0,
      overhangWidth: -1,
    };

    // Act / Assert — drift beyond NUMERIC_EPSILON
    expect(() => {
      assertConservation(100, drifted);
    }).toThrow(GeometryInvariantError);
    expect(() => {
      assertConservation(100, drifted, NUMERIC_EPSILON);
    }).toThrow(GeometryInvariantError);

    // Act / Assert — negative widths
    expect(() => {
      isMiss(negativeOverlap);
    }).toThrow(GeometryInvariantError);
    expect(() => {
      assertConservation(100, negativeOverlap);
    }).toThrow(GeometryInvariantError);
    expect(() => {
      assertConservation(100, negativeOverhang);
    }).toThrow(GeometryInvariantError);

    // Act / Assert — non-positive movingWidth or epsilon
    expect(() => {
      assertConservation(0, drifted);
    }).toThrow(GeometryInvariantError);
    expect(() => {
      assertConservation(100, drifted, 0);
    }).toThrow(GeometryInvariantError);

    // Act / Assert — non-positive slab widths are never clamped into valid-looking geometry
    expect(() => {
      intervalOf(makeSlab({ width: 0 }));
    }).toThrow(GeometryInvariantError);
    expect(() => {
      computeOverlap(makeSlab({ width: 0 }), makeSlab({ width: 100 }));
    }).toThrow(GeometryInvariantError);
  });

  it('rejects non-finite numeric fields with InvalidNumericStateError', () => {
    // Arrange
    const nonFiniteResult: OverlapResult = {
      overlapLeft: 0,
      overlapRight: Number.NaN,
      overlapWidth: Number.NaN,
      survivingCenterX: 0,
      leftOverhang: 0,
      rightOverhang: 0,
      overhangWidth: 0,
    };
    const infiniteResult: OverlapResult = {
      overlapLeft: 0,
      overlapRight: 100,
      overlapWidth: Number.POSITIVE_INFINITY,
      survivingCenterX: 50,
      leftOverhang: 0,
      rightOverhang: 0,
      overhangWidth: 0,
    };

    // Act / Assert
    expect(() => {
      isMiss(nonFiniteResult);
    }).toThrow(InvalidNumericStateError);
    expect(() => {
      assertConservation(100, nonFiniteResult);
    }).toThrow(InvalidNumericStateError);
    expect(() => {
      assertConservation(100, infiniteResult);
    }).toThrow(InvalidNumericStateError);
    expect(() => {
      assertConservation(Number.NaN, infiniteResult);
    }).toThrow(InvalidNumericStateError);
    expect(() => {
      computeOverlap(makeSlab({ centerX: Number.NaN }), makeSlab({ width: 100 }));
    }).toThrow(InvalidNumericStateError);
  });
});
