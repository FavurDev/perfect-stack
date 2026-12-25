/**
 * Integration suite for the composition-root GameCommand dispatcher and the
 * shared normal/demo client contract (Sprint 2 Task 2, Suite 1).
 *
 * Verifies that a normal physical-input client and a synthetic demo-context
 * client receive identical acceptance/rejection results through one dispatcher,
 * that neither can force score, width, combo, tower, or Game Over, that demo
 * commands never write normal-player persistence, and that mute/quit shell
 * callbacks are accepted in every state without mutating RunState.
 *
 * Headless: no DOM, no Electron, no timers, no filesystem I/O. The persistence
 * boundary is an in-memory `PersistencePortLike` with `vi.fn()` spies.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Logger } from '../src/logging';
import { createCommandClient, createCommandDispatcher } from '../src/renderer';
import type {
  CommandClient,
  CommandDispatcher,
  CommandResult,
  PersistencePortLike,
} from '../src/renderer';
import {
  DEFAULT_SIM_CONFIG,
  InvalidConfigError,
  InvalidNumericStateError,
  SIM_TIMESTEP_MS,
} from '../src/simulation/constants';
import { computeOverlap } from '../src/simulation/geometry';
import { createRun, place, startRun, step } from '../src/simulation/run';
import type {
  GameCommand,
  PersistedData,
  RunState,
  SimConfig,
  Slab,
} from '../src/simulation/types';

/** Fixed integer seed used by every dispatcher in this suite. */
const SEED = 42;

/** Zeroed persisted record returned by the in-memory persistence port. */
const ZERO_PERSISTED: PersistedData = { version: 1, bestScore: 0, bestCombo: 0 };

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

/** No-op structured logger so adapter diagnostics never touch the console. */
const noopLogger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** In-memory persistence port double with observable spies. */
interface FakePersistence {
  readonly port: PersistencePortLike;
  readonly loadSpy: ReturnType<typeof vi.fn<() => PersistedData>>;
  readonly saveSpy: ReturnType<typeof vi.fn<(data: PersistedData) => boolean>>;
}

/** Create an in-memory persistence port returning zeroed bests and accepting saves. */
function createFakePersistence(loaded: PersistedData = ZERO_PERSISTED): FakePersistence {
  const loadSpy = vi.fn<() => PersistedData>(() => loaded);
  const saveSpy = vi.fn<(data: PersistedData) => boolean>(() => true);
  const port: PersistencePortLike = {
    load: loadSpy,
    save: saveSpy,
  };
  return { port, loadSpy, saveSpy };
}

/** Options accepted by the dispatcher fixture builder. */
interface DispatcherFixtureOptions {
  readonly config?: SimConfig;
  readonly persistence?: FakePersistence;
}

/** Dispatcher plus its observable shell callbacks. */
interface DispatcherFixture {
  readonly dispatcher: CommandDispatcher;
  readonly onQuit: ReturnType<typeof vi.fn<() => void>>;
  readonly onMuteChange: ReturnType<typeof vi.fn<(muted: boolean) => void>>;
}

/** Build a dispatcher with fixed seed, optional config, and spy callbacks. */
function createDispatcherFixture(options: DispatcherFixtureOptions = {}): DispatcherFixture {
  const onQuit = vi.fn<() => void>();
  const onMuteChange = vi.fn<(muted: boolean) => void>();
  const dispatcher = createCommandDispatcher({
    seed: SEED,
    config: options.config ?? DEFAULT_SIM_CONFIG,
    logger: noopLogger,
    onQuit,
    onMuteChange,
    ...(options.persistence === undefined ? {} : { persistencePort: options.persistence.port }),
  });
  return { dispatcher, onQuit, onMuteChange };
}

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

/** Predicate for an ordinary sliced placement: overlapping, off-center, non-Perfect. */
function isOrdinarySlice(state: RunState): boolean {
  const active = activeSlabOf(state);
  const offset = Math.abs(active.centerX - topSlab(state).centerX);
  return (
    offset <= 30 &&
    offset > DEFAULT_SIM_CONFIG.perfectTolerancePx &&
    computeOverlap(topSlab(state), active).overlapWidth > 0
  );
}

/** Predicate for a Perfect placement: overlapping and within the inclusive tolerance. */
function isPerfectAlignment(state: RunState): boolean {
  const active = activeSlabOf(state);
  const offset = Math.abs(active.centerX - topSlab(state).centerX);
  return offset <= DEFAULT_SIM_CONFIG.perfectTolerancePx && computeOverlap(topSlab(state), active).overlapWidth > 0;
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

/** Observable projection of a CommandResult used for cross-client parity checks. */
interface ResultProjection {
  readonly accepted: boolean;
  readonly reason: string | undefined;
  readonly placement: CommandResult['placement'];
  readonly state: RunState['state'];
  readonly step: number;
  readonly score: number;
  readonly combo: number;
  readonly bestCombo: number;
  readonly level: number;
  readonly tower: readonly Slab[];
  readonly activeSlab: Slab | null;
  readonly placementSteps: readonly number[];
}

/** Project a CommandResult onto the fields that must match across both clients. */
function project(result: CommandResult): ResultProjection {
  return {
    accepted: result.accepted,
    reason: result.reason,
    placement: result.placement,
    state: result.snapshot.state,
    step: result.snapshot.step,
    score: result.snapshot.score,
    combo: result.snapshot.combo,
    bestCombo: result.snapshot.bestCombo,
    level: result.snapshot.level,
    tower: result.snapshot.tower,
    activeSlab: result.snapshot.activeSlab,
    placementSteps: result.snapshot.placementSteps,
  };
}

/** Run a scripted sequence of commands through one client and collect projections. */
function runScript(
  client: CommandClient,
  script: readonly { readonly command: GameCommand; readonly expectedStep?: number }[],
): readonly ResultProjection[] {
  return script.map((entry) =>
    project(
      entry.expectedStep === undefined
        ? client.send(entry.command)
        : client.send(entry.command, entry.expectedStep),
    ),
  );
}

/** Advance a dispatcher's clock by exactly one fixed simulation step. */
function advanceOneStep(dispatcher: CommandDispatcher): void {
  dispatcher.advanceClock(SIM_TIMESTEP_MS);
}

/** Advance a dispatcher's clock one fixed step at a time until the predicate holds. */
function advanceUntil(
  client: CommandClient,
  dispatcher: CommandDispatcher,
  predicate: (current: RunState) => boolean,
): void {
  let current = client.getSnapshot();
  for (let steps = 0; steps < STEP_BUDGET; steps += 1) {
    if (predicate(current)) {
      return;
    }
    advanceOneStep(dispatcher);
    current = client.getSnapshot();
  }
  throw new Error(`advanceUntil exceeded its ${String(STEP_BUDGET)}-step budget`);
}

/**
 * Drive a client to Game Over under `MISS_CONFIG`: one Perfect placement
 * (score 1, combo 1, bestCombo 1) followed by a deliberate complete miss.
 *
 * The clock is advanced one fixed step at a time until the active slab is
 * aligned within the Perfect tolerance and then until it is clear of the
 * support. Both predicates are deterministic for the fixed seed.
 */
function driveToGameOver(client: CommandClient, dispatcher: CommandDispatcher): void {
  client.send('start');
  advanceUntil(client, dispatcher, isPerfectAlignment);
  client.send('place');
  // The next slab spawns clear of the support, so one step past the placement step
  // is already a complete miss; advancing avoids a same-step duplicate rejection.
  advanceOneStep(dispatcher);
  advanceUntil(client, dispatcher, isCompleteMiss);
  client.send('place');
}

describe('command dispatcher parity (normal vs synthetic demo client)', () => {
  it('normal and synthetic demo clients receive identical results for legal lifecycle commands', () => {
    // Arrange
    const normalFixture = createDispatcherFixture({ persistence: createFakePersistence() });
    const demoFixture = createDispatcherFixture({ persistence: createFakePersistence() });
    const normalClient = createCommandClient(normalFixture.dispatcher, 'normal');
    const demoClient = createCommandClient(demoFixture.dispatcher, 'demo');

    // Act: start, one fixed step, place, one fixed step, deliberate miss, restart
    const normalStart = project(normalClient.send('start'));
    const demoStart = project(demoClient.send('start'));
    advanceOneStep(normalFixture.dispatcher);
    advanceOneStep(demoFixture.dispatcher);
    const normalPlace = project(normalClient.send('place'));
    const demoPlace = project(demoClient.send('place'));
    advanceOneStep(normalFixture.dispatcher);
    advanceOneStep(demoFixture.dispatcher);
    const normalSecondPlace = project(normalClient.send('place'));
    const demoSecondPlace = project(demoClient.send('place'));
    const normalRestart = project(normalClient.send('restart'));
    const demoRestart = project(demoClient.send('restart'));

    // Assert
    expect(normalStart).toEqual(demoStart);
    expect(normalPlace).toEqual(demoPlace);
    expect(normalSecondPlace).toEqual(demoSecondPlace);
    expect(normalRestart).toEqual(demoRestart);
    expect(normalStart.accepted).toBe(true);
    expect(normalPlace.accepted).toBe(true);
    expect(normalSecondPlace.accepted).toBe(true);
    expect(normalRestart.accepted).toBe(true);
    expect(normalRestart.state).toBe('Playing');
    expect(normalRestart.score).toBe(0);
  });

  it('normal and synthetic demo clients receive identical rejections for illegal and duplicate commands', () => {
    // Arrange
    const normalFixture = createDispatcherFixture();
    const demoFixture = createDispatcherFixture();
    const normalClient = createCommandClient(normalFixture.dispatcher, 'normal');
    const demoClient = createCommandClient(demoFixture.dispatcher, 'demo');

    // Act: Title state illegal commands
    const normalTitleIllegal = runScript(normalClient, [
      { command: 'place' },
      { command: 'restart' },
    ]);
    const demoTitleIllegal = runScript(demoClient, [
      { command: 'place' },
      { command: 'restart' },
    ]);

    // Act: Playing state illegal start, same-step duplicate, and stale expectedStep
    normalClient.send('start');
    demoClient.send('start');
    const normalPlayingIllegal = runScript(normalClient, [{ command: 'start' }]);
    const demoPlayingIllegal = runScript(demoClient, [{ command: 'start' }]);
    const normalDuplicate = runScript(normalClient, [
      { command: 'place' },
      { command: 'place' },
      { command: 'place', expectedStep: 0 },
    ]);
    const demoDuplicate = runScript(demoClient, [
      { command: 'place' },
      { command: 'place' },
      { command: 'place', expectedStep: 0 },
    ]);

    // Act: GameOver state illegal start and place
    advanceOneStep(normalFixture.dispatcher);
    advanceOneStep(demoFixture.dispatcher);
    advanceUntil(normalClient, normalFixture.dispatcher, isCompleteMiss);
    advanceUntil(demoClient, demoFixture.dispatcher, isCompleteMiss);
    normalClient.send('place');
    demoClient.send('place');
    const normalGameOverIllegal = runScript(normalClient, [
      { command: 'start' },
      { command: 'place' },
    ]);
    const demoGameOverIllegal = runScript(demoClient, [
      { command: 'start' },
      { command: 'place' },
    ]);

    // Assert
    expect(normalTitleIllegal).toEqual(demoTitleIllegal);
    expect(normalTitleIllegal.map((entry) => entry.reason)).toEqual([
      'wrong-state',
      'wrong-state',
    ]);
    expect(normalPlayingIllegal).toEqual(demoPlayingIllegal);
    expect(normalPlayingIllegal[0]?.reason).toBe('wrong-state');
    expect(normalDuplicate).toEqual(demoDuplicate);
    expect(normalDuplicate[0]?.accepted).toBe(true);
    expect(normalDuplicate[1]?.reason).toBe('duplicate');
    expect(normalDuplicate[2]?.reason).toBe('duplicate');
    expect(normalDuplicate[2]?.score).toBe(1);
    expect(normalGameOverIllegal).toEqual(demoGameOverIllegal);
    expect(normalGameOverIllegal.map((entry) => entry.reason)).toEqual([
      'wrong-state',
      'wrong-state',
    ]);
    expect(normalGameOverIllegal[0]?.state).toBe('GameOver');
  });

  it('normal and demo clients sharing one dispatcher cannot bypass acceptance or double-score on the same step', () => {
    // Arrange
    const fixture = createDispatcherFixture();
    const normalClient = createCommandClient(fixture.dispatcher, 'normal');
    const demoClient = createCommandClient(fixture.dispatcher, 'demo');
    normalClient.send('start');
    advanceOneStep(fixture.dispatcher);

    // Act
    const first = normalClient.send('place');
    const second = demoClient.send('place');

    // Assert
    expect(first.accepted).toBe(true);
    expect(first.snapshot.score).toBe(1);
    expect(second.accepted).toBe(false);
    expect(second.reason).toBe('duplicate');
    expect(second.snapshot.score).toBe(1);
    expect(second.snapshot.tower.length).toBe(first.snapshot.tower.length);
  });

  it('neither client can mutate returned snapshots or force score, width, combo, tower, or Game Over', () => {
    // Arrange
    const fixture = createDispatcherFixture();
    const normalClient = createCommandClient(fixture.dispatcher, 'normal');
    const demoClient = createCommandClient(fixture.dispatcher, 'demo');
    normalClient.send('start');
    const snapshot = normalClient.getSnapshot();
    const before = project({ accepted: true, snapshot });
    const active = activeSlabOf(snapshot);

    // Act / Assert: frozen snapshot writes throw TypeError
    expect(() => {
      (snapshot as unknown as { score: number }).score = 999;
    }).toThrow(TypeError);
    expect(() => {
      (snapshot as unknown as { combo: number }).combo = 999;
    }).toThrow(TypeError);
    expect(() => {
      (snapshot as unknown as { state: string }).state = 'GameOver';
    }).toThrow(TypeError);
    expect(() => {
      (snapshot.tower as unknown as Slab[]).push(active);
    }).toThrow(TypeError);
    expect(() => {
      (active as unknown as { width: number }).width = 1;
    }).toThrow(TypeError);

    // Act: unknown cast command through both clients
    const unknownCommand = 'forceGameOver' as unknown as GameCommand;
    const normalUnknown = normalClient.send(unknownCommand);
    const demoUnknown = demoClient.send(unknownCommand);

    // Assert
    expect(normalUnknown.accepted).toBe(false);
    expect(normalUnknown.reason).toBe('wrong-state');
    expect(demoUnknown.accepted).toBe(false);
    expect(demoUnknown.reason).toBe('wrong-state');
    expect(project({ accepted: true, snapshot: normalClient.getSnapshot() })).toEqual(before);
    expect(project({ accepted: true, snapshot: demoClient.getSnapshot() })).toEqual(before);
  });

  it('demo client never writes normal-player persistence on Game Over while normal client saves bests', () => {
    // Arrange
    const normalPersistence = createFakePersistence();
    const demoPersistence = createFakePersistence();
    const normalFixture = createDispatcherFixture({
      config: MISS_CONFIG,
      persistence: normalPersistence,
    });
    const demoFixture = createDispatcherFixture({
      config: MISS_CONFIG,
      persistence: demoPersistence,
    });
    const normalClient = createCommandClient(normalFixture.dispatcher, 'normal');
    const demoClient = createCommandClient(demoFixture.dispatcher, 'demo');

    // Act
    driveToGameOver(normalClient, normalFixture.dispatcher);
    driveToGameOver(demoClient, demoFixture.dispatcher);

    // Assert
    expect(normalClient.getSnapshot().state).toBe('GameOver');
    expect(demoClient.getSnapshot().state).toBe('GameOver');
    expect(normalPersistence.saveSpy).toHaveBeenCalledTimes(1);
    expect(normalPersistence.saveSpy).toHaveBeenCalledWith({
      version: 1,
      bestScore: 1,
      bestCombo: 1,
    });
    expect(demoPersistence.saveSpy).toHaveBeenCalledTimes(0);
    expect(demoFixture.dispatcher.getBests()).toEqual({ bestScore: 0, bestCombo: 0 });
  });

  it('toggleMute and quit are accepted in all states and invoke shell callbacks without mutating RunState', () => {
    // Arrange
    const fixture = createDispatcherFixture();
    const client = createCommandClient(fixture.dispatcher, 'normal');
    const titleSnapshot = client.getSnapshot();

    // Act: Title
    const titleMuteOn = client.send('toggleMute');
    const titleMuteOff = client.send('toggleMute');
    const titleQuit = client.send('quit');

    // Act: Playing
    client.send('start');
    const playingSnapshot = client.getSnapshot();
    const playingMute = client.send('toggleMute');
    const playingQuit = client.send('quit');

    // Act: GameOver
    client.send('place');
    advanceOneStep(fixture.dispatcher);
    advanceUntil(client, fixture.dispatcher, isCompleteMiss);
    client.send('place');
    const gameOverSnapshot = client.getSnapshot();
    const gameOverMute = client.send('toggleMute');
    const gameOverQuit = client.send('quit');

    // Assert
    expect(titleMuteOn.accepted).toBe(true);
    expect(titleMuteOff.accepted).toBe(true);
    expect(titleQuit.accepted).toBe(true);
    expect(playingMute.accepted).toBe(true);
    expect(playingQuit.accepted).toBe(true);
    expect(gameOverMute.accepted).toBe(true);
    expect(gameOverQuit.accepted).toBe(true);
    expect(fixture.onMuteChange.mock.calls).toEqual([[true], [false], [true], [false]]);
    expect(fixture.onQuit).toHaveBeenCalledTimes(3);
    expect(titleMuteOn.snapshot).toEqual(titleSnapshot);
    expect(titleQuit.snapshot).toEqual(titleSnapshot);
    expect(playingMute.snapshot).toEqual(playingSnapshot);
    expect(playingQuit.snapshot).toEqual(playingSnapshot);
    expect(gameOverMute.snapshot).toEqual(gameOverSnapshot);
    expect(gameOverQuit.snapshot).toEqual(gameOverSnapshot);
  });

  it('invalid seed/config throws at creation and post-dispose calls reject safely', () => {
    // Arrange
    const invalidSeed = Number.NaN;
    const invalidConfig: SimConfig = { ...DEFAULT_SIM_CONFIG, simTimestepMs: 0 };

    // Act / Assert: invalid seed and invalid config throw at creation
    expect(() =>
      createCommandDispatcher({
        seed: invalidSeed,
        config: DEFAULT_SIM_CONFIG,
        logger: noopLogger,
      }),
    ).toThrow(InvalidNumericStateError);
    expect(() =>
      createCommandDispatcher({ seed: SEED, config: invalidConfig, logger: noopLogger }),
    ).toThrow(InvalidConfigError);

    // Arrange: valid dispatcher then dispose
    const fixture = createDispatcherFixture();
    const client = createCommandClient(fixture.dispatcher, 'normal');
    fixture.dispatcher.dispose();

    // Act
    const startAfterDispose = client.send('start');
    const clockAfterDispose = fixture.dispatcher.advanceClock(SIM_TIMESTEP_MS);

    // Assert
    expect(startAfterDispose.accepted).toBe(false);
    expect(startAfterDispose.reason).toBe('wrong-state');
    expect(clockAfterDispose.stepsExecuted).toBe(0);
  });
});

describe('simulation baseline helpers used by the dispatcher suite', () => {
  it('MISS_CONFIG reaches Game Over with a deliberate miss after one successful placement', () => {
    // Arrange
    const started = startRun(createRun(SEED, MISS_CONFIG), MISS_CONFIG);

    // Act: advance into overlap for one successful placement, then out to a complete miss
    const overlapState = stepUntil(started, MISS_CONFIG, isOverlapping);
    const firstPlacement = place(overlapState, MISS_CONFIG);
    // Step past the placement step: the next slab spawns clear of the support, so
    // placing at the same step would be rejected as a same-step duplicate.
    const missState = stepUntil(step(firstPlacement.state, MISS_CONFIG), MISS_CONFIG, isCompleteMiss);
    const missPlacement = place(missState, MISS_CONFIG);

    // Assert
    expect(firstPlacement.result.kind).not.toBe('noop');
    expect(missPlacement.result.kind).toBe('miss');
    expect(missPlacement.state.state).toBe('GameOver');
    expect(missPlacement.state.score).toBe(1);
  });

  it('ordinary slice predicate finds a non-Perfect overlapping placement on DEFAULT_SIM_CONFIG', () => {
    // Arrange
    const started = startRun(createRun(SEED, DEFAULT_SIM_CONFIG), DEFAULT_SIM_CONFIG);

    // Act
    const sliceState = stepUntil(started, DEFAULT_SIM_CONFIG, isOrdinarySlice);
    const outcome = place(sliceState, DEFAULT_SIM_CONFIG);

    // Assert
    expect(outcome.result.kind).toBe('success');
  });
});
