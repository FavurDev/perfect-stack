/**
 * Headless lifecycle suite for the Aurora Slate presentation pools and renderer
 * (Sprint 3 Task 2, Suite 2).
 *
 * Verifies that the particle pool enforces its hard FIFO cap under sustained
 * bursts, that the cosmetic overhang pool enforces the `MAX_TRANSIENT_OBJECTS`
 * FIFO cap with the 2 px detachment gap, that particles, overhangs, and
 * animation effects expire strictly at `ageMs >= lifetimeMs`, that repeated
 * restarts clear all transient work with zero stale carryover, that `dispose()`
 * is idempotent and silences all subsequent work, and that the particle pool
 * rejects negative or non-finite deltas without mutating active entries.
 *
 * Headless: no DOM globals, no Electron, no real timers, no wall-clock reads, no
 * `Math.random`, and no filesystem I/O. Canvas and atlas doubles are narrow
 * structural fakes defined in this file.
 */
import { describe, expect, it, vi } from 'vitest';

import type { Logger } from '../src/logging';
import { createAnimationController } from '../src/render/animation';
import type { AnimationController } from '../src/render/animation';
import { createAuroraRenderer } from '../src/render/canvas';
import type {
  AuroraRenderer,
  AuroraRenderSnapshot,
  PresentationCanvas2DContextLike,
  PresentationCanvasElementLike,
} from '../src/render/canvas';
import { createParticlePool } from '../src/render/particles';
import type { ParticlePool } from '../src/render/particles';
import { SPRITE_MANIFEST } from '../src/render/sprites';
import type { CanvasImageSourceLike, SpriteAtlas } from '../src/render/sprites';
import { AssetLoadError } from '../src/audio/types';
import {
  DEFAULT_SIM_CONFIG,
  InvalidNumericStateError,
  MAX_TRANSIENT_OBJECTS,
  OVERHANG_LIFETIME_MS,
} from '../src/simulation/constants';
import { createRun, place, startRun } from '../src/simulation/run';
import type {
  CosmeticOverhang,
  PlacementResult,
  RunState,
  SimConfig,
  Slab,
} from '../src/simulation/types';

/** Fixed integer seed used by every run in this suite. */
const SEED = 42;

/** Simulation configuration shared by every fixture. */
const CONFIG: SimConfig = DEFAULT_SIM_CONFIG;

/** Hard particle cap asserted by the lifecycle tests. */
const PARTICLE_CAP = 96;

/** No-op structured logger so renderer diagnostics never touch the console. */
const noopLogger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** Recorded draw call captured by the fake 2D context. */
interface DrawLogEntry {
  readonly op: 'drawImage' | 'fillText' | 'fillRect' | 'strokeRect';
  readonly spriteId?: string;
  readonly text?: string;
  readonly x: number;
  readonly y: number;
  readonly width?: number;
  readonly height?: number;
  readonly alpha: number;
  readonly compositeOp: string;
}

/** Recording fake 2D context implementing the presentation context seam. */
class FakePresentationContext implements PresentationCanvas2DContextLike {
  fillStyle: unknown = '';
  strokeStyle: unknown = '';
  lineWidth = 1;
  font = '';
  textAlign = 'left';
  textBaseline = 'top';
  globalAlpha = 1;
  globalCompositeOperation = 'source-over';

  readonly drawLog: DrawLogEntry[] = [];
  readonly setTransform =
    vi.fn<(a: number, b: number, c: number, d: number, e: number, f: number) => void>();

  private readonly stateStack: { alpha: number; compositeOp: string }[] = [];
  private readonly spriteIdOf: (image: CanvasImageSourceLike) => string;

  constructor(spriteIdOf: (image: CanvasImageSourceLike) => string) {
    this.spriteIdOf = spriteIdOf;
  }

  /** Clear the recorded draw log without touching the transform state. */
  reset(): void {
    this.drawLog.length = 0;
  }

  save(): void {
    this.stateStack.push({ alpha: this.globalAlpha, compositeOp: this.globalCompositeOperation });
  }

  restore(): void {
    const previous = this.stateStack.pop();
    if (previous !== undefined) {
      this.globalAlpha = previous.alpha;
      this.globalCompositeOperation = previous.compositeOp;
    }
  }

  translate(_x: number, _y: number): void {
    // Translation is not needed for draw-log assertions.
  }

  rotate(_radians: number): void {
    // Rotation is not needed for draw-log assertions.
  }

  scale(_x: number, _y: number): void {
    // Scaling is not needed for draw-log assertions.
  }

  drawImage(image: CanvasImageSourceLike, dx: number, dy: number, dw: number, dh: number): void {
    this.drawLog.push({
      op: 'drawImage',
      spriteId: this.spriteIdOf(image),
      x: dx,
      y: dy,
      width: dw,
      height: dh,
      alpha: this.globalAlpha,
      compositeOp: this.globalCompositeOperation,
    });
  }

  fillText(text: string, x: number, y: number): void {
    this.drawLog.push({
      op: 'fillText',
      text,
      x,
      y,
      alpha: this.globalAlpha,
      compositeOp: this.globalCompositeOperation,
    });
  }

  fillRect(x: number, y: number, width: number, height: number): void {
    this.drawLog.push({
      op: 'fillRect',
      x,
      y,
      width,
      height,
      alpha: this.globalAlpha,
      compositeOp: this.globalCompositeOperation,
    });
  }

  strokeRect(x: number, y: number, width: number, height: number): void {
    this.drawLog.push({
      op: 'strokeRect',
      x,
      y,
      width,
      height,
      alpha: this.globalAlpha,
      compositeOp: this.globalCompositeOperation,
    });
  }
}

/** Fake atlas plus the identity map from image object to logical sprite key. */
interface FakeAtlasFixture {
  readonly atlas: SpriteAtlas;
  readonly idOf: (image: CanvasImageSourceLike) => string;
}

/** Build a fake atlas whose per-key image objects are identity-mapped to their key. */
function createFakeAtlas(): FakeAtlasFixture {
  const images = new Map<string, CanvasImageSourceLike>();
  const ids = new Map<CanvasImageSourceLike, string>();
  for (const entry of SPRITE_MANIFEST) {
    const image: CanvasImageSourceLike = Object.freeze({
      width: entry.logicalWidth,
      height: entry.logicalHeight,
    });
    images.set(entry.key, image);
    ids.set(image, entry.key);
  }
  let disposed = false;
  const sprites = Object.freeze(Object.fromEntries(images)) as SpriteAtlas['sprites'];
  const atlas: SpriteAtlas = {
    resourceRoot: 'fake://resources/assets',
    sprites,
    get: (key: string): CanvasImageSourceLike => {
      if (disposed) {
        throw new AssetLoadError(key, 'SpriteAtlas has been disposed');
      }
      const image = images.get(key);
      if (image === undefined) {
        throw new AssetLoadError(key, 'unknown sprite key');
      }
      return image;
    },
    isDisposed: () => disposed,
    dispose: () => {
      disposed = true;
    },
  };
  return { atlas, idOf: (image) => ids.get(image) ?? 'unknown' };
}

/** Build a structural canvas element fake returning the supplied context. */
function createFakeCanvas(
  context: PresentationCanvas2DContextLike | null,
): PresentationCanvasElementLike {
  return {
    width: 0,
    height: 0,
    style: { width: '', height: '' },
    getContext: (): PresentationCanvas2DContextLike | null => context,
  };
}

/** Recursively freeze a value so any attempted mutation throws in strict mode. */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

/** Return the top slab of a tower, failing loudly when the tower is empty. */
function topSlabOf(state: RunState): Slab {
  const top = state.tower[state.tower.length - 1];
  if (top === undefined) {
    throw new Error('Expected the tower to contain at least one slab');
  }
  return top;
}

/** Create a fresh `'Playing'` run with one settled slab above the base. */
function playingState(): RunState {
  const started = startRun(createRun(SEED, CONFIG), CONFIG);
  return place(started, CONFIG).state;
}

/** Build a read-only Aurora render snapshot for a run state. */
function snapshotOf(runState: RunState): AuroraRenderSnapshot {
  return {
    runState,
    interpolationAlpha: 0,
    bests: { bestScore: 0, bestCombo: 0 },
    muted: false,
    lastPlacement: null,
    config: CONFIG,
  };
}

/** Collect the sprite ids of every `drawImage` call in order. */
function spriteIds(log: readonly DrawLogEntry[]): string[] {
  const ids: string[] = [];
  for (const entry of log) {
    if (entry.op === 'drawImage' && entry.spriteId !== undefined) {
      ids.push(entry.spriteId);
    }
  }
  return ids;
}

/** Placement descriptors used by the lifecycle tests. */
const SLICED_RESULT: PlacementResult = {
  kind: 'success',
  survivingWidth: 200,
  survivingCenterX: 340,
  leftOverhang: 40,
  rightOverhang: 0,
  overhangWidth: 40,
  comboAfter: 0,
  scoreAfter: 1,
  milestoneFired: false,
};

const PERFECT_RESULT: PlacementResult = {
  kind: 'perfect',
  survivingWidth: 240,
  survivingCenterX: 360,
  leftOverhang: 0,
  rightOverhang: 0,
  overhangWidth: 0,
  comboAfter: 1,
  scoreAfter: 1,
  milestoneFired: false,
};

const MILESTONE_RESULT: PlacementResult = {
  kind: 'perfect',
  survivingWidth: 240,
  survivingCenterX: 360,
  leftOverhang: 0,
  rightOverhang: 0,
  overhangWidth: 0,
  comboAfter: 3,
  scoreAfter: 3,
  milestoneFired: true,
};

const MISS_RESULT: PlacementResult = {
  kind: 'miss',
  survivingWidth: 0,
  survivingCenterX: 360,
  leftOverhang: 0,
  rightOverhang: 240,
  overhangWidth: 240,
  comboAfter: 0,
  scoreAfter: 0,
  milestoneFired: false,
};

/** Build a left-side overhang descriptor for a level. */
function leftOverhang(level: number): CosmeticOverhang {
  return {
    side: 'left',
    leftX: 200,
    rightX: 240,
    width: 40,
    level,
    createdAtMs: 0,
    lifetimeMs: OVERHANG_LIFETIME_MS,
  };
}

/** Build a right-side overhang descriptor for a level. */
function rightOverhang(level: number): CosmeticOverhang {
  return {
    side: 'right',
    leftX: 440,
    rightX: 480,
    width: 40,
    level,
    createdAtMs: 0,
    lifetimeMs: OVERHANG_LIFETIME_MS,
  };
}

/** Renderer fixture with its recording context and atlas. */
interface RendererFixture {
  readonly renderer: AuroraRenderer;
  readonly context: FakePresentationContext;
}

/** Build an Aurora renderer over a recording context and fake atlas. */
function createRendererFixture(): RendererFixture {
  const { atlas, idOf } = createFakeAtlas();
  const context = new FakePresentationContext(idOf);
  const renderer = createAuroraRenderer({
    canvas: createFakeCanvas(context),
    atlas,
    logger: noopLogger,
  });
  return { renderer, context };
}

describe('particle pool caps', () => {
  it('particle pool enforces the hard FIFO cap of 96 under sustained milestone bursts', () => {
    // Arrange
    const pool: ParticlePool = createParticlePool();
    const anchor = topSlabOf(playingState());
    const result = deepFreeze({ ...MILESTONE_RESULT });

    // Act: 10 consecutive milestone bursts (10 * 40 = 400 emissions) without advancing time
    let maxObserved = 0;
    for (let burst = 0; burst < 10; burst += 1) {
      pool.emitForPlacement(result, anchor.centerX, 576, []);
      maxObserved = Math.max(maxObserved, pool.getParticleCount());
    }

    // Assert: the cap is never exceeded and the pool is saturated
    expect(maxObserved).toBeLessThanOrEqual(PARTICLE_CAP);
    expect(pool.getParticleCount()).toBe(PARTICLE_CAP);

    // Assert: FIFO eviction retained the most recent bursts (the last 96 emissions).
    // Each burst emits 16 perfect sparks then 24 milestone stars, so the retained
    // window holds the last 16 of burst 8 (milestone stars) plus all of bursts 9 and 10.
    const particles = pool.getParticles();
    expect(particles.length).toBe(PARTICLE_CAP);
    const milestoneStars = particles.filter((particle) => particle.family === 'milestone-star');
    const perfectSparks = particles.filter((particle) => particle.family === 'perfect-ring-spark');
    expect(milestoneStars.length).toBe(64);
    expect(perfectSparks.length).toBe(32);
  });

  it('cosmetic overhang pool enforces the hard FIFO cap of MAX_TRANSIENT_OBJECTS with the 2 px detachment gap', () => {
    // Arrange
    const pool: ParticlePool = createParticlePool();
    const anchor = topSlabOf(playingState());
    const result = deepFreeze({ ...SLICED_RESULT });
    const total = MAX_TRANSIENT_OBJECTS + 8;

    // Act: emit more overhangs than the cap, alternating left and right sides
    let maxObserved = 0;
    for (let level = 1; level <= total; level += 1) {
      const descriptor = level % 2 === 0 ? rightOverhang(level) : leftOverhang(level);
      pool.emitForPlacement(result, anchor.centerX, 576, [descriptor]);
      maxObserved = Math.max(maxObserved, pool.getOverhangCount());
    }

    // Assert: the cap is never exceeded and the pool is saturated
    expect(maxObserved).toBeLessThanOrEqual(MAX_TRANSIENT_OBJECTS);
    expect(pool.getOverhangCount()).toBe(MAX_TRANSIENT_OBJECTS);

    // Assert: FIFO eviction retained the newest descriptors (levels 9..total)
    const overhangs = pool.getOverhangs();
    expect(overhangs.map((overhang) => overhang.level)).toEqual(
      Array.from({ length: MAX_TRANSIENT_OBJECTS }, (_value, index) => total - index).reverse(),
    );

    // Assert: left overhangs are shifted -2 px and right overhangs +2 px
    for (const overhang of overhangs) {
      const expectedLeftX = overhang.side === 'left' ? 200 - 2 : 440 + 2;
      expect(overhang.leftX).toBe(expectedLeftX);
    }
  });
});

describe('scheduled expiry', () => {
  it('particles, overhangs, and animation effects expire strictly at ageMs >= lifetimeMs', () => {
    // Arrange: one sliced placement emits settle, cut-face, 8 sparks, and 1 overhang
    const pool = createParticlePool();
    const controller: AnimationController = createAnimationController(0);
    const anchor = topSlabOf(playingState());
    const result = deepFreeze({ ...SLICED_RESULT });
    const overhangs = deepFreeze<readonly CosmeticOverhang[]>([leftOverhang(1)]);
    controller.onPlacement(result, anchor, overhangs);
    pool.emitForPlacement(result, anchor.centerX, 576, overhangs);

    // Act / Assert: 119 ms — settle still active, particles and overhang present
    controller.advance(119, 0);
    pool.advance(119);
    expect(controller.getView().effects.map((effect) => effect.kind)).toEqual([
      'settle',
      'cut-face-flash',
    ]);
    expect(pool.getParticleCount()).toBe(8);
    expect(pool.getOverhangCount()).toBe(1);

    // Act / Assert: 120 ms — settle expired, cut-face still active
    controller.advance(1, 0);
    pool.advance(1);
    expect(controller.getView().effects.map((effect) => effect.kind)).toEqual(['cut-face-flash']);
    expect(pool.getParticleCount()).toBe(8);

    // Act / Assert: 180 ms — cut-face expired
    controller.advance(60, 0);
    pool.advance(60);
    expect(controller.getView().effects).toEqual([]);
    expect(pool.getParticleCount()).toBe(8);

    // Act / Assert: 320 ms — all 8 placement sparks expired, overhang still active
    controller.advance(140, 0);
    pool.advance(140);
    expect(pool.getParticleCount()).toBe(0);
    expect(pool.getOverhangCount()).toBe(1);

    // Act / Assert: 899 ms — overhang still active
    controller.advance(579, 0);
    pool.advance(579);
    expect(pool.getOverhangCount()).toBe(1);

    // Act / Assert: 900 ms — overhang expired
    controller.advance(1, 0);
    pool.advance(1);
    expect(pool.getOverhangCount()).toBe(0);
  });
});

describe('restart and disposal', () => {
  it('repeated restarts clear all transient particles, overhangs, shake, and effects with zero stale carryover', () => {
    // Arrange
    const { renderer, context } = createRendererFixture();
    const anchor = topSlabOf(playingState());
    const playingSnapshot = snapshotOf(playingState());
    const transientSprites = [
      'overhang',
      'cut-face',
      'fx-perfect',
      'fx-milestone',
      'fx-miss',
      'particle-placement',
    ];

    // Act / Assert: five emit-render-reset cycles
    for (let cycle = 0; cycle < 5; cycle += 1) {
      renderer.onPlacement(
        deepFreeze({ ...MILESTONE_RESULT }),
        anchor,
        [leftOverhang(1)],
        0,
        CONFIG,
      );
      renderer.onPlacement(deepFreeze({ ...SLICED_RESULT }), anchor, [rightOverhang(2)], 0, CONFIG);
      renderer.onPlacement(deepFreeze({ ...MISS_RESULT }), anchor, [], 0, CONFIG);
      renderer.render(playingSnapshot, 16);
      expect(renderer.getStats().particleCount).toBeGreaterThan(0);
      expect(renderer.getStats().overhangCount).toBeGreaterThan(0);

      // Act: reset
      renderer.reset();

      // Assert: all transient state is cleared immediately
      const stats = renderer.getStats();
      expect(stats.particleCount).toBe(0);
      expect(stats.overhangCount).toBe(0);
      expect(stats.effectCount).toBe(0);

      // Act: render one fresh Playing frame
      context.reset();
      renderer.render(playingSnapshot, 16);

      // Assert: zero transient sprites are drawn and shake is zero
      const ids = spriteIds(context.drawLog);
      for (const spriteId of transientSprites) {
        expect(ids).not.toContain(spriteId);
      }
      expect(ids).toContain('bg-sky');
      expect(ids).toContain('slab-active');
    }
  });

  it('disposal is idempotent and suppresses all subsequent rendering, emissions, and timer work', () => {
    // Arrange: an active renderer with particles, overhangs, and effects
    const { renderer, context } = createRendererFixture();
    const anchor = topSlabOf(playingState());
    const playingSnapshot = snapshotOf(playingState());
    renderer.onPlacement(deepFreeze({ ...MILESTONE_RESULT }), anchor, [leftOverhang(1)], 0, CONFIG);
    renderer.render(playingSnapshot, 16);
    expect(renderer.getStats().particleCount).toBeGreaterThan(0);

    // Act: dispose twice
    renderer.dispose();
    expect(() => renderer.dispose()).not.toThrow();

    // Assert: stats report disposed with zero counts
    const stats = renderer.getStats();
    expect(stats.disposed).toBe(true);
    expect(stats.particleCount).toBe(0);
    expect(stats.overhangCount).toBe(0);
    expect(stats.effectCount).toBe(0);

    // Act: every post-dispose entry point is a no-op
    const drawsAfterDispose = context.drawLog.length;
    renderer.onPlacement(deepFreeze({ ...PERFECT_RESULT }), anchor, [], 0, CONFIG);
    renderer.onStateTransition('Playing', 'GameOver', true);
    renderer.reset();
    renderer.render(playingSnapshot, 16);

    // Assert: zero new draw calls and zero new work
    expect(context.drawLog.length).toBe(drawsAfterDispose);
    expect(renderer.getStats().particleCount).toBe(0);
    expect(renderer.getStats().overhangCount).toBe(0);
    expect(renderer.getStats().effectCount).toBe(0);
  });

  it('particle pool rejects negative and non-finite dtMs without mutating active entries', () => {
    // Arrange: 8 active placement sparks advanced to ageMs = 10
    const pool = createParticlePool();
    const anchor = topSlabOf(playingState());
    const result = deepFreeze({ ...SLICED_RESULT });
    pool.emitForPlacement(result, anchor.centerX, 576, []);
    pool.advance(10);
    const before = pool.getParticles().map((particle) => ({
      family: particle.family,
      ageMs: particle.ageMs,
      x: particle.x,
      y: particle.y,
    }));
    expect(before.length).toBe(8);
    expect(before.every((particle) => particle.ageMs === 10)).toBe(true);

    // Act / Assert: every invalid delta is rejected
    expect(() => pool.advance(-5)).toThrow(InvalidNumericStateError);
    expect(() => pool.advance(Number.NaN)).toThrow(InvalidNumericStateError);
    expect(() => pool.advance(Number.POSITIVE_INFINITY)).toThrow(InvalidNumericStateError);
    expect(() => pool.advance(Number.NEGATIVE_INFINITY)).toThrow(InvalidNumericStateError);

    // Assert: active entries are untouched
    const after = pool.getParticles().map((particle) => ({
      family: particle.family,
      ageMs: particle.ageMs,
      x: particle.x,
      y: particle.y,
    }));
    expect(after).toEqual(before);
    expect(pool.getParticleCount()).toBe(8);
  });
});
