/**
 * @fileoverview Bounded FIFO particle and cosmetic-overhang pool.
 *
 * Implements the manifest §4.6 particle primitives: deterministic emission
 * counts and lifetimes per placement family, a hard FIFO cap on live particles
 * (96) and on cosmetic overhangs (`MAX_TRANSIENT_OBJECTS`), strict expiry at
 * `ageMs >= lifetimeMs`, and the R5 2 px detachment gap for falling overhangs.
 * Particle state is presentation-only and never affects gameplay.
 *
 * Pure and headless: no DOM, Electron, `Math.random`, or wall-clock dependency.
 */

import {
  InvalidNumericStateError,
  MAX_TRANSIENT_OBJECTS,
  OVERHANG_LIFETIME_MS,
} from '../simulation/constants.js';
import type { CosmeticOverhang, PlacementResult } from '../simulation/types.js';
import { READABILITY_METRICS } from './palette.js';

/** Particle families emitted by the pool. */
export type ParticleFamily =
  'placement-spark' | 'perfect-ring-spark' | 'milestone-star' | 'miss-shard';

/** One live particle. */
export interface Particle {
  readonly family: ParticleFamily;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly gravity: number;
  readonly ageMs: number;
  readonly lifetimeMs: number;
  readonly sizePx: number;
  readonly alpha: number;
}

/** One live falling overhang piece. */
export interface FallingOverhang {
  readonly side: 'left' | 'right';
  readonly leftX: number;
  readonly width: number;
  readonly level: number;
  readonly yOffsetPx: number;
  readonly vyPxS: number;
  readonly rotationRad: number;
  readonly angularVelRadS: number;
  readonly ageMs: number;
  readonly lifetimeMs: number;
  readonly alpha: number;
}

/** Optional pool capacity overrides. */
export interface ParticlePoolConfig {
  readonly maxParticles?: number;
  readonly maxOverhangs?: number;
}

/** Bounded particle and overhang pool contract. */
export interface ParticlePool {
  /** Emit particles and overhangs for one placement descriptor (reads inputs only). */
  emitForPlacement(
    result: PlacementResult,
    anchorX: number,
    anchorY: number,
    incomingOverhangs: readonly CosmeticOverhang[],
  ): void;
  /**
   * Advance every particle and overhang by `dtMs`.
   *
   * @throws InvalidNumericStateError If `dtMs` is negative or non-finite (no mutation).
   */
  advance(dtMs: number): void;
  /** Clear all particles and overhangs. */
  reset(): void;
  /** Release all state; idempotent. */
  dispose(): void;
  /** Frozen snapshot of live particles. */
  getParticles(): readonly Particle[];
  /** Frozen snapshot of live overhangs. */
  getOverhangs(): readonly FallingOverhang[];
  /** Number of live particles. */
  getParticleCount(): number;
  /** Number of live overhangs. */
  getOverhangCount(): number;
  /** Whether {@link dispose} has been called. */
  isDisposed(): boolean;
}

/** Manifest §4.6 particle primitives and derived physics constants. */
export const PARTICLE_DEFAULTS = Object.freeze({
  MAX_PARTICLES: 96,
  DEFAULT_MAX_OVERHANGS: MAX_TRANSIENT_OBJECTS,
  PLACEMENT_SPARK_COUNT: 8,
  PLACEMENT_SPARK_LIFETIME_MS: 320,
  PERFECT_SPARK_COUNT: 16,
  PERFECT_SPARK_LIFETIME_MS: 480,
  MILESTONE_STAR_COUNT: 24,
  MILESTONE_STAR_LIFETIME_MS: 700,
  MISS_SHARD_COUNT: 20,
  MISS_SHARD_LIFETIME_MS: 600,
  SHARD_GRAVITY_PX_PER_S2: 900,
  OVERHANG_GRAVITY_PX_PER_S2: 1100,
  OVERHANG_ANGULAR_VEL_RAD_S: 1.6,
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

/** Validate a positive-integer capacity option. */
function requirePositiveInteger(field: string, value: number): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new InvalidNumericStateError(field, value);
  }
}

/**
 * Create a bounded FIFO particle and overhang pool.
 *
 * @param options Optional capacity overrides (defaults: 96 particles, 32 overhangs).
 * @returns A {@link ParticlePool}.
 * @throws InvalidNumericStateError If a capacity override is not a positive integer.
 */
export function createParticlePool(options: ParticlePoolConfig = {}): ParticlePool {
  const maxParticles = options.maxParticles ?? PARTICLE_DEFAULTS.MAX_PARTICLES;
  const maxOverhangs = options.maxOverhangs ?? PARTICLE_DEFAULTS.DEFAULT_MAX_OVERHANGS;
  requirePositiveInteger('maxParticles', maxParticles);
  requirePositiveInteger('maxOverhangs', maxOverhangs);

  let disposed = false;
  let particles: Particle[] = [];
  let overhangs: FallingOverhang[] = [];
  let emissionCounter = 0;

  const enqueueParticle = (particle: Particle): void => {
    particles.push(particle);
    while (particles.length > maxParticles) {
      particles.shift();
    }
  };

  const emitBurst = (
    family: ParticleFamily,
    count: number,
    lifetimeMs: number,
    anchorX: number,
    anchorY: number,
    baseSpeedPxS: number,
    gravityPxS2: number,
  ): void => {
    emissionCounter += 1;
    for (let index = 0; index < count; index += 1) {
      const fraction = index / Math.max(1, count);
      let angleRad =
        -Math.PI * 0.85 + fraction * (Math.PI * 0.7) + ((emissionCounter * 0.13) % 0.2);
      if (family === 'milestone-star' || family === 'perfect-ring-spark') {
        angleRad = fraction * 2 * Math.PI + ((emissionCounter * 0.17) % 0.5);
      }
      const speedFactor = 0.75 + (0.5 * ((index * 7 + emissionCounter * 3) % 5)) / 4;
      const speed = baseSpeedPxS * speedFactor;
      enqueueParticle({
        family,
        x: anchorX,
        y: anchorY,
        vx: Math.cos(angleRad) * speed,
        vy: Math.sin(angleRad) * speed,
        gravity: gravityPxS2,
        ageMs: 0,
        lifetimeMs,
        sizePx: 12 + (index % 3) * 4,
        alpha: 1,
      });
    }
  };

  const emitForPlacement = (
    result: PlacementResult,
    anchorX: number,
    anchorY: number,
    incomingOverhangs: readonly CosmeticOverhang[],
  ): void => {
    if (disposed) {
      return;
    }

    if (result.kind === 'miss') {
      emitBurst(
        'miss-shard',
        PARTICLE_DEFAULTS.MISS_SHARD_COUNT,
        PARTICLE_DEFAULTS.MISS_SHARD_LIFETIME_MS,
        anchorX,
        anchorY,
        210,
        PARTICLE_DEFAULTS.SHARD_GRAVITY_PX_PER_S2,
      );
    } else if (result.kind === 'perfect') {
      emitBurst(
        'perfect-ring-spark',
        PARTICLE_DEFAULTS.PERFECT_SPARK_COUNT,
        PARTICLE_DEFAULTS.PERFECT_SPARK_LIFETIME_MS,
        anchorX,
        anchorY,
        240,
        0,
      );
    } else {
      emitBurst(
        'placement-spark',
        PARTICLE_DEFAULTS.PLACEMENT_SPARK_COUNT,
        PARTICLE_DEFAULTS.PLACEMENT_SPARK_LIFETIME_MS,
        anchorX,
        anchorY,
        160,
        120,
      );
    }

    if (result.milestoneFired) {
      emitBurst(
        'milestone-star',
        PARTICLE_DEFAULTS.MILESTONE_STAR_COUNT,
        PARTICLE_DEFAULTS.MILESTONE_STAR_LIFETIME_MS,
        anchorX,
        anchorY,
        280,
        60,
      );
    }

    for (const descriptor of incomingOverhangs) {
      const gapShift =
        descriptor.side === 'left'
          ? -READABILITY_METRICS.OVERHANG_GAP_PX
          : READABILITY_METRICS.OVERHANG_GAP_PX;
      const angularVel =
        descriptor.side === 'left'
          ? -PARTICLE_DEFAULTS.OVERHANG_ANGULAR_VEL_RAD_S
          : PARTICLE_DEFAULTS.OVERHANG_ANGULAR_VEL_RAD_S;
      overhangs.push({
        side: descriptor.side,
        leftX: descriptor.leftX + gapShift,
        width: descriptor.width,
        level: descriptor.level,
        yOffsetPx: 0,
        vyPxS: 40,
        rotationRad: 0,
        angularVelRadS: angularVel,
        ageMs: 0,
        lifetimeMs: descriptor.lifetimeMs > 0 ? descriptor.lifetimeMs : OVERHANG_LIFETIME_MS,
        alpha: 1,
      });
      while (overhangs.length > maxOverhangs) {
        overhangs.shift();
      }
    }
  };

  const advance = (dtMs: number): void => {
    if (disposed) {
      return;
    }
    if (!Number.isFinite(dtMs) || dtMs < 0) {
      throw new InvalidNumericStateError('dtMs', dtMs);
    }
    const dtSec = dtMs / 1000;

    const nextParticles: Particle[] = [];
    for (const particle of particles) {
      const nextAge = particle.ageMs + dtMs;
      if (nextAge < particle.lifetimeMs) {
        const nextVy = particle.vy + particle.gravity * dtSec;
        nextParticles.push({
          ...particle,
          x: particle.x + particle.vx * dtSec,
          y: particle.y + nextVy * dtSec,
          vy: nextVy,
          ageMs: nextAge,
          alpha: clamp01(1 - nextAge / particle.lifetimeMs),
        });
      }
    }
    particles = nextParticles;

    const nextOverhangs: FallingOverhang[] = [];
    for (const overhang of overhangs) {
      const nextAge = overhang.ageMs + dtMs;
      if (nextAge < overhang.lifetimeMs) {
        const nextVy = overhang.vyPxS + PARTICLE_DEFAULTS.OVERHANG_GRAVITY_PX_PER_S2 * dtSec;
        const fadeStart = overhang.lifetimeMs * 0.65;
        const nextAlpha =
          nextAge < fadeStart
            ? 1
            : clamp01(1 - (nextAge - fadeStart) / (overhang.lifetimeMs - fadeStart));
        nextOverhangs.push({
          ...overhang,
          yOffsetPx: overhang.yOffsetPx + nextVy * dtSec,
          vyPxS: nextVy,
          rotationRad: overhang.rotationRad + overhang.angularVelRadS * dtSec,
          ageMs: nextAge,
          alpha: nextAlpha,
        });
      }
    }
    overhangs = nextOverhangs;
  };

  const reset = (): void => {
    if (disposed) {
      return;
    }
    particles = [];
    overhangs = [];
  };

  const dispose = (): void => {
    particles = [];
    overhangs = [];
    disposed = true;
  };

  return {
    emitForPlacement,
    advance,
    reset,
    dispose,
    getParticles: () => Object.freeze(particles.map((particle) => Object.freeze({ ...particle }))),
    getOverhangs: () => Object.freeze(overhangs.map((overhang) => Object.freeze({ ...overhang }))),
    getParticleCount: () => particles.length,
    getOverhangCount: () => overhangs.length,
    isDisposed: () => disposed,
  };
}
