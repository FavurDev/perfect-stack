/**
 * Unit suite for the bounded fixed-step clock and the read-only first-light
 * snapshot renderer (Sprint 2 Task 2, Suite 2).
 *
 * Verifies that equivalent frame chunkings produce the same simulation state
 * and placement geometry as explicit fixed steps, that large frame deltas clamp
 * to `maxFrameDeltaMs` and report discarded time in `droppedMs`, that sustained
 * catch-up saturation caps steps at `maxCatchupSteps` and drops the remaining
 * accumulator, that negative/non-finite deltas throw without mutating state or
 * accumulator, that non-Playing states and `reset()` execute zero steps, and
 * that `renderFirstLightFrame` consumes snapshots read-only while obeying the
 * ADR-010 prompt band.
 *
 * Headless: no DOM, no Electron, no real timers, no wall-clock reads. Canvas
 * doubles are narrow structural fakes recording draw calls.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Logger } from '../src/logging';
import {
  createFirstLightRenderer,
  createFixedStepClock,
  renderFirstLightFrame,
} from '../src/render/canvas';
import type {
  Canvas2DContextLike,
  CanvasElementLike,
  FixedStepClock,
  RenderSnapshot,
} from '../src/render/canvas';
import {
  DEFAULT_SIM_CONFIG,
  InvalidNumericStateError,
  NUMERIC_EPSILON,
  PROMPT_BAND_TOP_PX,
  PROMPT_BASELINE_Y_PX,
  SIM_TIMESTEP_MS,
  WINDOW_HEIGHT_PX,
  WINDOW_WIDTH_PX,
} from '../src/simulation/constants';
import { computeOverlap } from '../src/simulation/geometry';
import { createRun, place, startRun, step } from '../src/simulation/run';
import type {
  PersistedData,
  PlacementResult,
  RunState,
  SimConfig,
  Slab,
} from '../src/simulation/types';

/** Fixed integer seed used by every run in this suite. */
const SEED = 7;

/** Narrow-base configuration where a level-1 slab can completely miss the base. */
const MISS_CONFIG: SimConfig = {
  ...DEFAULT_SIM_CONFIG,
  baseWidthPx: 100,
  slabWidthPx: 80,
  baseCenterXPx: 360,
  travelMinX: 120,
  travelMaxX: 600,
};

/** Maximum number of fixed steps any bounded search helper may advance. */
const STEP_BUDGET = 2000;

/** Zeroed persisted record used by the render snapshot fixture. */
const ZERO_PERSISTED: PersistedData = { version: 1, bestScore: 0, bestCombo: 0 };

/** No-op structured logger so renderer diagnostics never touch the console. */
const noopLogger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** Return the active slab, failing loudly when none is present. */
function activeSlabOf(state: RunState): Slab {
  if (state.activeSlab === null) {
    throw new Error('Expected an active moving slab');
  }
  return state.activeSlab;
}

/** Return the top slab of a tower, failing loudly when the tower is empty. */
function topSlab(state: RunState): Slab {
  const top = state.tower[state.tower.length - 1];
  if (top === undefined) {
    throw new Error('Expected the tower to contain at least one slab');
  }
  return top;
}

/** Narrow a placement result away from the deterministic no-op variant. */
function resolvedResult(result: PlacementResult | { kind: 'noop' }): PlacementResult {
  if (result.kind === 'noop') {
    throw new Error('Expected a resolved placement result, received a noop');
  }
  return result;
}

/** Advance a run until its active slab satisfies the predicate, within a fixed budget. */
function stepUntil(
  state: RunState,
  config: SimConfig,
  predicate: (current: RunState) => boolean,
): RunState {
  let current = state;
  for (let steps = 0; steps < STEP_BUDGET; steps += 1) {
    if (predicate(current)) {
      return current;
    }
    current = step(current, config);
  }
  throw new Error(`stepUntil exceeded its ${String(STEP_BUDGET)}-step budget`);
}

/** Predicate for a complete miss: the active slab does not overlap the support at all. */
function isCompleteMiss(state: RunState): boolean {
  const active = activeSlabOf(state);
  return computeOverlap(topSlab(state), active).overlapWidth === 0;
}

/** Predicate for any overlapping placement: the active slab intersects the support. */
function isOverlapping(state: RunState): boolean {
  const active = activeSlabOf(state);
  return computeOverlap(topSlab(state), active).overlapWidth > 0;
}

/** Create a fresh `'Playing'` run for the fixed seed. */
function playingRun(config: SimConfig = DEFAULT_SIM_CONFIG): RunState {
  return startRun(createRun(SEED, config), config);
}

/** Advance a clock by a list of frame deltas, threading the returned state. */
function advanceChunks(
  clock: FixedStepClock,
  state: RunState,
  chunks: readonly number[],
  config: SimConfig = DEFAULT_SIM_CONFIG,
): RunState {
  let current = state;
  for (const chunk of chunks) {
    current = clock.advance(chunk, current, config).state;
  }
  return current;
}

/** Observable placement geometry compared across chunkings. */
interface GeometryProjection {
  readonly step: number;
  readonly centerX: number;
  readonly width: number;
  readonly direction: number;
  readonly placement: PlacementResult;
}

/** Project the active slab and resolved placement geometry of a placed state. */
function geometryOf(state: RunState, config: SimConfig): GeometryProjection {
  const active = activeSlabOf(state);
  const outcome = place(state, config);
  return {
    step: state.step,
    centerX: active.centerX,
    width: active.width,
    direction: active.direction,
    placement: resolvedResult(outcome.result),
  };
}

/** Recorded `fillRect` call captured by the fake 2D context. */
interface FillRectCall {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Recorded `fillText` call captured by the fake 2D context. */
interface FillTextCall {
  readonly text: string;
  readonly x: number;
  readonly y: number;
}

/** Recording fake 2D context plus the arrays it appends draw calls to. */
interface RecordingContext {
  readonly ctx: Canvas2DContextLike;
  readonly fillRects: FillRectCall[];
  readonly strokeRects: FillRectCall[];
  readonly fillTexts: FillTextCall[];
  readonly setTransform: ReturnType<typeof vi.fn<(a: number, b: number, c: number, d: number, e: number, f: number) => void>>;
}

/** Build a structural `Canvas2DContextLike` fake that records every draw call. */
function createRecordingContext(): RecordingContext {
  const fillRects: FillRectCall[] = [];
  const strokeRects: FillRectCall[] = [];
  const fillTexts: FillTextCall[] = [];
  const setTransform = vi.fn<(a: number, b: number, c: number, d: number, e: number, f: number) => void>();
  const ctx: Canvas2DContextLike = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'top',
    fillRect: (x: number, y: number, width: number, height: number): void => {
      fillRects.push({ x, y, width, height });
    },
    strokeRect: (x: number, y: number, width: number, height: number): void => {
      strokeRects.push({ x, y, width, height });
    },
    fillText: (text: string, x: number, y: number): void => {
      fillTexts.push({ text, x, y });
    },
    setTransform,
  };
  return { ctx, fillRects, strokeRects, fillTexts, setTransform };
}

/** Build a structural `CanvasElementLike` fake returning the supplied context. */
function createFakeCanvas(context: Canvas2DContextLike | null): CanvasElementLike {
  return {
    width: 0,
    height: 0,
    style: { width: '', height: '' },
    getContext: (): Canvas2DContextLike | null => context,
  };
}

/** Build a render snapshot for a run state. */
function snapshotOf(
  runState: RunState,
  interpolationAlpha: number,
  lastPlacement: PlacementResult | null = null,
): RenderSnapshot {
  return {
    runState,
    interpolationAlpha,
    bests: ZERO_PERSISTED,
    muted: false,
    lastPlacement,
    config: DEFAULT_SIM_CONFIG,
  };
}

describe('fixed-step clock', () => {
  it('equivalent frame chunkings produce identical simulation state and placement geometry as explicit fixed steps', () => {
    // Arrange: three identical Playing runs
    const explicitRun = playingRun();
    const uniformClock = createFixedStepClock();
    const uniformRun = playingRun();
    const chunkedClock = createFixedStepClock();
    const chunkedRun = playingRun();

    // Act: (A) explicit step() x6, (B) 6 x SIM_TIMESTEP_MS, (C) variable sub-step chunks
    let explicitState = explicitRun;
    for (let index = 0; index < 6; index += 1) {
      explicitState = step(explicitState, DEFAULT_SIM_CONFIG);
    }
    const uniformState = advanceChunks(uniformClock, uniformRun, [
      SIM_TIMESTEP_MS,
      SIM_TIMESTEP_MS,
      SIM_TIMESTEP_MS,
      SIM_TIMESTEP_MS,
      SIM_TIMESTEP_MS,
      SIM_TIMESTEP_MS,
    ]);
    const chunkedState = advanceChunks(chunkedClock, chunkedRun, [10, 10, 10, 20, 20, 30.0002]);

    // Assert
    const explicitGeometry = geometryOf(explicitState, DEFAULT_SIM_CONFIG);
    const uniformGeometry = geometryOf(uniformState, DEFAULT_SIM_CONFIG);
    const chunkedGeometry = geometryOf(chunkedState, DEFAULT_SIM_CONFIG);
    expect(explicitGeometry.step).toBe(6);
    expect(uniformGeometry).toEqual(explicitGeometry);
    expect(chunkedGeometry).toEqual(explicitGeometry);
  });

  it('large frame deltas clamp to maxFrameDeltaMs and report discarded clamp time in droppedMs', () => {
    // Arrange
    const clock = createFixedStepClock();
    const state = playingRun();

    // Act
    const result = clock.advance(250, state, DEFAULT_SIM_CONFIG);

    // Assert
    expect(result.stepsExecuted).toBe(5);
    expect(result.droppedMs).toBeGreaterThanOrEqual(150);
    expect(result.state.step).toBe(5);
    expect(result.interpolationAlpha).toBeGreaterThanOrEqual(0);
    expect(result.interpolationAlpha).toBeLessThan(1);
  });

  it('sustained catch-up saturation caps steps at maxCatchupSteps and drops remaining accumulator', () => {
    // Arrange
    const clock = createFixedStepClock();
    const state = playingRun();

    // Act
    const frameOne = clock.advance(100, state, DEFAULT_SIM_CONFIG);
    const frameTwo = clock.advance(100, frameOne.state, DEFAULT_SIM_CONFIG);

    // Assert
    expect(frameOne.stepsExecuted).toBe(5);
    expect(frameOne.droppedMs).toBe(0);
    expect(frameTwo.stepsExecuted).toBe(5);
    expect(frameTwo.droppedMs).toBeGreaterThan(0);
    expect(frameTwo.droppedMs).toBeCloseTo(33.333, 2);
    expect(clock.getAccumulatorMs()).toBe(0);
    expect(frameTwo.interpolationAlpha).toBe(0);
  });

  it('negative and non-finite frame deltas throw InvalidNumericStateError without mutating state or accumulator', () => {
    // Arrange: clock pre-loaded with a 5 ms accumulator
    const clock = createFixedStepClock();
    const state = playingRun();
    const preload = clock.advance(5, state, DEFAULT_SIM_CONFIG);
    const accumulatorBefore = clock.getAccumulatorMs();
    const stepBefore = preload.state.step;

    // Act / Assert
    expect(() => clock.advance(-1, preload.state, DEFAULT_SIM_CONFIG)).toThrow(
      InvalidNumericStateError,
    );
    expect(() => clock.advance(Number.NaN, preload.state, DEFAULT_SIM_CONFIG)).toThrow(
      InvalidNumericStateError,
    );
    expect(() => clock.advance(Number.POSITIVE_INFINITY, preload.state, DEFAULT_SIM_CONFIG)).toThrow(
      InvalidNumericStateError,
    );
    expect(() => clock.advance(Number.NEGATIVE_INFINITY, preload.state, DEFAULT_SIM_CONFIG)).toThrow(
      InvalidNumericStateError,
    );
    expect(clock.getAccumulatorMs()).toBe(accumulatorBefore);
    expect(clock.getAccumulatorMs()).toBe(5);
    expect(preload.state.step).toBe(stepBefore);
  });

  it('non-Playing states and reset() execute zero steps and clear accumulator', () => {
    // Arrange
    const clock = createFixedStepClock();
    const titleState = createRun(SEED, DEFAULT_SIM_CONFIG);
    const playing = playingRun();
    clock.advance(5, playing, DEFAULT_SIM_CONFIG);
    const firstPlacement = place(playing, DEFAULT_SIM_CONFIG);
    // Step past the placement step: the next slab spawns clear of the support, so
    // placing at the same step would be rejected as a same-step duplicate.
    const missState = stepUntil(
      step(firstPlacement.state, DEFAULT_SIM_CONFIG),
      DEFAULT_SIM_CONFIG,
      isCompleteMiss,
    );
    const gameOverPlaced = place(missState, DEFAULT_SIM_CONFIG).state;

    // Act: Title
    const titleResult = clock.advance(50, titleState, DEFAULT_SIM_CONFIG);

    // Assert: Title
    expect(titleResult.stepsExecuted).toBe(0);
    expect(titleResult.interpolationAlpha).toBe(0);
    expect(clock.getAccumulatorMs()).toBe(0);
    expect(titleResult.state).toEqual(titleState);

    // Act: GameOver
    clock.advance(5, playing, DEFAULT_SIM_CONFIG);
    const gameOverResult = clock.advance(50, gameOverPlaced, DEFAULT_SIM_CONFIG);

    // Assert: GameOver
    expect(gameOverResult.stepsExecuted).toBe(0);
    expect(gameOverResult.interpolationAlpha).toBe(0);
    expect(clock.getAccumulatorMs()).toBe(0);
    expect(gameOverResult.state).toEqual(gameOverPlaced);

    // Act: reset()
    clock.advance(5, playing, DEFAULT_SIM_CONFIG);
    clock.reset();

    // Assert: reset()
    expect(clock.getAccumulatorMs()).toBe(0);
  });

  it('renderFirstLightFrame consumes snapshots read-only, obeys ADR-010 prompt band, and createFirstLightRenderer fails clearly on null 2D context', () => {
    // Arrange: Playing snapshot with a settled tower and an active slab
    const placed = place(playingRun(), DEFAULT_SIM_CONFIG);
    const placedState = placed.state;
    const placedResult = resolvedResult(placed.result);
    const snapshot = snapshotOf(placedState, 0.75, placedResult);
    const activeBefore = activeSlabOf(placedState);
    const towerBefore = placedState.tower.map((slab) => ({ ...slab }));
    const recording = createRecordingContext();

    // Act
    renderFirstLightFrame(recording.ctx, snapshot);

    // Assert: background, base/tower slabs, and active slab are drawn
    expect(recording.fillRects.length).toBeGreaterThanOrEqual(3);
    expect(recording.fillRects[0]).toEqual({
      x: 0,
      y: 0,
      width: WINDOW_WIDTH_PX,
      height: WINDOW_HEIGHT_PX,
    });
    expect(recording.fillRects.some((call) => call.width === activeBefore.width)).toBe(true);
    expect(recording.fillRects.some((call) => call.width === DEFAULT_SIM_CONFIG.baseWidthPx)).toBe(
      true,
    );

    // Assert: snapshot is consumed read-only
    expect(activeSlabOf(placedState)).toEqual(activeBefore);
    expect(placedState.tower).toEqual(towerBefore);

    // Assert: no prompt text in the bottom prompt band during Playing
    const promptBandTexts = recording.fillTexts.filter((call) => call.y >= PROMPT_BAND_TOP_PX);
    expect(promptBandTexts).toEqual([]);

    // Assert: readable HUD text is drawn
    expect(recording.fillTexts.some((call) => call.text.includes('SCORE'))).toBe(true);

    // Act / Assert: Title prompt is drawn at the ADR-010 baseline
    const titleRecording = createRecordingContext();
    renderFirstLightFrame(titleRecording.ctx, snapshotOf(createRun(SEED, DEFAULT_SIM_CONFIG), 0));
    expect(
      titleRecording.fillTexts.some((call) => call.y === PROMPT_BASELINE_Y_PX),
    ).toBe(true);

    // Act / Assert: null 2D context throws a clear Error
    const nullCanvas = createFakeCanvas(null);
    expect(() => createFirstLightRenderer(nullCanvas, noopLogger)).toThrow(Error);
  });
});

describe('first-light renderer factory', () => {
  it('createFirstLightRenderer applies the device pixel ratio transform and renders snapshots', () => {
    // Arrange
    const recording = createRecordingContext();
    const canvas = createFakeCanvas(recording.ctx);
    const renderer = createFirstLightRenderer(canvas, noopLogger, 2);
    const snapshot = snapshotOf(playingRun(), 0);

    // Act
    renderer.render(snapshot);

    // Assert
    expect(recording.setTransform).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0);
    expect(canvas.width).toBe(WINDOW_WIDTH_PX * 2);
    expect(canvas.height).toBe(WINDOW_HEIGHT_PX * 2);
    expect(recording.fillRects.length).toBeGreaterThan(0);
  });

  it('renderer stops drawing after dispose', () => {
    // Arrange
    const recording = createRecordingContext();
    const canvas = createFakeCanvas(recording.ctx);
    const renderer = createFirstLightRenderer(canvas, noopLogger, 1);
    renderer.dispose();
    const snapshot = snapshotOf(playingRun(), 0);

    // Act
    renderer.render(snapshot);

    // Assert
    expect(recording.fillRects).toEqual([]);
  });
});

describe('clock and renderer baseline helpers', () => {
  it('MISS_CONFIG reaches Game Over with a deliberate miss after one successful placement', () => {
    // Arrange
    const started = startRun(createRun(SEED, MISS_CONFIG), MISS_CONFIG);

    // Act: advance into overlap for one successful placement, then one step past the
    // placement step (the next slab spawns clear of the support) to a complete miss
    const overlapState = stepUntil(started, MISS_CONFIG, isOverlapping);
    const firstPlacement = place(overlapState, MISS_CONFIG);
    const missState = stepUntil(
      step(firstPlacement.state, MISS_CONFIG),
      MISS_CONFIG,
      isCompleteMiss,
    );
    const missPlacement = place(missState, MISS_CONFIG);

    // Assert
    expect(firstPlacement.result.kind).not.toBe('noop');
    expect(missPlacement.result.kind).toBe('miss');
    expect(missPlacement.state.state).toBe('GameOver');
    expect(missPlacement.state.score).toBe(1);
  });

  it('interpolationAlpha stays strictly below one for a full-step remainder', () => {
    // Arrange
    const clock = createFixedStepClock();
    const state = playingRun();

    // Act
    const result = clock.advance(SIM_TIMESTEP_MS, state, DEFAULT_SIM_CONFIG);

    // Assert
    expect(result.stepsExecuted).toBe(1);
    expect(result.interpolationAlpha).toBeLessThan(1);
    expect(result.interpolationAlpha).toBeGreaterThanOrEqual(0);
    expect(result.interpolationAlpha).toBeLessThanOrEqual(1 - NUMERIC_EPSILON);
  });
});
