/**
 * @fileoverview Deterministic controller, option-validation, and lifecycle tests
 * for the autonomous Demo Mode (Sprint 3 Task 4).
 *
 * Suite 1 (7 tests):
 * 1. CLI launch-option parsing defaults and flag combinations.
 * 2. Identical seed/config/options emit identical normal-command timelines.
 * 3. Autonomous sequence: ordinary slices, Perfect streaks, level-12+ tower,
 *    deliberate miss, and optional loop restart.
 * 4. Invalid demo options and CLI flags fail with `InvalidConfigError`.
 * 5. Rejected commands are handled deterministically without same-step retry.
 * 6. D toggle and disposal drop pending work, preserve the run, and bound
 *    listeners and timers across repeated cycles.
 * 7. Regression: input without `onToggleDemo` ignores KeyD and `onAfterStep`
 *    fires once per executed step.
 *
 * All tests run headlessly in Vitest's Node environment with no real timers,
 * no DOM globals, and no Electron launch.
 */

import { describe, expect, it, vi } from 'vitest';

import {
  createDemoController,
  DEFAULT_DEMO_MISS_AT_LEVEL,
  parseDemoLaunchOptions,
  validateDemoOptions,
} from '../src/demo/demoController.js';
import type { DemoCommandResultLike } from '../src/demo/demoController.js';
import { createInputAdapter } from '../src/input/input.js';
import type { KeyEventLike, KeyEventTarget, PointerEventTarget } from '../src/input/input.js';
import type { Logger } from '../src/logging.js';
import {
  createCommandClient,
  createCommandDispatcher,
  createDemoLifecycleManager,
} from '../src/renderer.js';
import type { CommandClient } from '../src/renderer.js';
import {
  CAMERA_TRACK_THRESHOLD_LEVEL,
  computeOverlap,
  DEFAULT_SIM_CONFIG,
  InvalidConfigError,
  isPerfect,
  SIM_TIMESTEP_MS,
} from '../src/simulation/index.js';
import type { GameCommand, GameState, Slab } from '../src/simulation/index.js';

/** No-op logger double so tests never write diagnostics. */
const noopLogger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/**
 * Narrow-base configuration where a level-1 slab can completely miss the base.
 * On `DEFAULT_SIM_CONFIG` a 300 px level-2 slab cannot clear a 300 px support
 * within the [120, 600] travel span, so a deliberate miss is unreachable.
 */
const NARROW_BASE_CONFIG = {
  ...DEFAULT_SIM_CONFIG,
  baseWidthPx: 100,
  slabWidthPx: 80,
  baseCenterXPx: 360,
  travelMinX: 120,
  travelMaxX: 600,
};

/** Structural view of one demo command-timeline record. */
interface DemoRecordLike {
  readonly step: number;
  readonly command: GameCommand;
  readonly stateBefore: GameState;
  readonly targetKind: string | null;
  readonly accepted: boolean;
  readonly reason?: string;
}

/** Snapshot type exposed by the command client. */
type Snapshot = ReturnType<CommandClient['getSnapshot']>;

/** Return the top slab of a snapshot's tower. */
function topSlab(snapshot: Snapshot): Slab {
  const top = snapshot.tower[snapshot.tower.length - 1];
  if (top === undefined) {
    throw new Error('Expected a non-empty tower');
  }
  return top;
}

/** Return the active slab of a Playing snapshot. */
function activeSlab(snapshot: Snapshot): Slab {
  const active = snapshot.activeSlab;
  if (active === null) {
    throw new Error('Expected an active slab in Playing state');
  }
  return active;
}

/** Build a structural keyboard event for the input adapter. */
function keyEvent(code: string, key: string, repeat = false): KeyEventLike {
  return { code, key, repeat, preventDefault: () => undefined };
}

/** In-memory event target that tracks listener counts and dispatches events. */
interface FakeTarget {
  readonly target: KeyEventTarget & PointerEventTarget;
  listenerCount(): number;
  emit(type: string, event: unknown): void;
}

/** Create an in-memory event target mirroring tests/input.test.ts. */
function createFakeTarget(): FakeTarget {
  const listeners = new Map<string, Set<(event: never) => void>>();
  const target: KeyEventTarget & PointerEventTarget = {
    addEventListener(type, listener) {
      let set = listeners.get(type);
      if (set === undefined) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
  };
  return {
    target,
    listenerCount: () => {
      let total = 0;
      for (const set of listeners.values()) {
        total += set.size;
      }
      return total;
    },
    emit: (type, event) => {
      const set = listeners.get(type);
      if (set === undefined) {
        return;
      }
      for (const listener of [...set]) {
        (listener as (event: unknown) => void)(event);
      }
    },
  };
}

/** Project a timeline to the fields compared for determinism. */
function projectTimeline(timeline: readonly DemoRecordLike[]): Array<{
  step: number;
  command: GameCommand;
  stateBefore: GameState;
  targetKind: string | null;
  accepted: boolean;
}> {
  return timeline.map((record) => ({
    step: record.step,
    command: record.command,
    stateBefore: record.stateBefore,
    targetKind: record.targetKind,
    accepted: record.accepted,
  }));
}

/** Assert that `fn` throws `InvalidConfigError` naming `parameter`. */
function expectInvalidConfig(fn: () => unknown, parameter: string): void {
  let caught: unknown;
  try {
    fn();
  } catch (error: unknown) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(InvalidConfigError);
  expect((caught as Error).message).toContain(parameter);
}

describe('demoController', () => {
  it('parseDemoLaunchOptions resolves valid defaults and flag combinations while ignoring unrelated Electron flags', () => {
    // Arrange
    expect(DEFAULT_DEMO_MISS_AT_LEVEL).toBe(20);
    const cases: Array<{
      argv: string[];
      expected: { demo: boolean; demoMissAt: number; demoLoop: boolean };
    }> = [
      { argv: ['electron', '.'], expected: { demo: false, demoMissAt: 20, demoLoop: false } },
      {
        argv: ['electron', '.', '--demo'],
        expected: { demo: true, demoMissAt: 20, demoLoop: true },
      },
      {
        argv: ['--demo', '--demo-miss-at=14'],
        expected: { demo: true, demoMissAt: 14, demoLoop: true },
      },
      {
        argv: ['--demo', '--no-demo-loop'],
        expected: { demo: true, demoMissAt: 20, demoLoop: false },
      },
      {
        argv: ['--demo', '--demo-loop=false'],
        expected: { demo: true, demoMissAt: 20, demoLoop: false },
      },
      {
        argv: ['--demo=false', '--demo-loop=true'],
        expected: { demo: false, demoMissAt: 20, demoLoop: true },
      },
      {
        argv: ['--user-data-dir=C:\\temp\\run', '--demo'],
        expected: { demo: true, demoMissAt: 20, demoLoop: true },
      },
    ];

    // Act + Assert
    for (const { argv, expected } of cases) {
      expect(parseDemoLaunchOptions(argv, DEFAULT_SIM_CONFIG)).toEqual(expected);
    }
  });

  it('identical seed, config, and demo options emit identical normal-command timelines and run summaries', () => {
    // Arrange
    const runOnce = (): { timeline: readonly DemoRecordLike[]; snapshot: Snapshot } => {
      const dispatcher = createCommandDispatcher({
        seed: 42,
        config: DEFAULT_SIM_CONFIG,
        logger: noopLogger,
      });
      const controller = createDemoController({
        client: createCommandClient(dispatcher, 'demo'),
        config: DEFAULT_SIM_CONFIG,
        demoOptions: { missAtLevel: 15, loop: false },
      });
      for (let i = 0; i < 6000; i++) {
        controller.tick();
        if (dispatcher.getSnapshot().state === 'GameOver') {
          break;
        }
        dispatcher.advanceClock(SIM_TIMESTEP_MS);
      }
      return { timeline: controller.getTimeline(), snapshot: dispatcher.getSnapshot() };
    };

    // Act
    const first = runOnce();
    const second = runOnce();

    // Assert
    expect(projectTimeline(first.timeline)).toEqual(projectTimeline(second.timeline));
    expect(first.snapshot.state).toBe('GameOver');
    expect(first.snapshot.score).toEqual(second.snapshot.score);
    expect(first.snapshot.level).toEqual(second.snapshot.level);
    expect(first.snapshot.bestCombo).toEqual(second.snapshot.bestCombo);
    expect(first.snapshot.placementSteps).toEqual(second.snapshot.placementSteps);
    expect(first.snapshot.tower).toEqual(second.snapshot.tower);
  });

  it('autonomous demo sequence produces ordinary slices, Perfect combo streaks, a tower of at least level 12, a deliberate miss, and an optional loop restart', () => {
    // Arrange
    const dispatcher = createCommandDispatcher({
      seed: 42,
      config: DEFAULT_SIM_CONFIG,
      logger: noopLogger,
    });
    const controller = createDemoController({
      client: createCommandClient(dispatcher, 'demo'),
      config: DEFAULT_SIM_CONFIG,
      demoOptions: { missAtLevel: 14, loop: true, restartDelaySteps: 2 },
    });

    // Act — drive until the deliberate miss ends the run
    let maxLevel = 0;
    let lastTowerLength = dispatcher.getSnapshot().tower.length;
    const topWidths: number[] = [];
    const initialTop = dispatcher.getSnapshot().tower[lastTowerLength - 1];
    if (initialTop !== undefined) {
      topWidths.push(initialTop.width);
    }
    let gameOverSnapshot: Snapshot | undefined;
    let gameOverTimeline: readonly DemoRecordLike[] = [];
    for (let i = 0; i < 6000; i++) {
      controller.tick();
      const snap = dispatcher.getSnapshot();
      maxLevel = Math.max(maxLevel, snap.level);
      const top = snap.tower[snap.tower.length - 1];
      if (snap.tower.length > lastTowerLength && top !== undefined) {
        topWidths.push(top.width);
        lastTowerLength = snap.tower.length;
      }
      if (snap.state === 'GameOver') {
        gameOverSnapshot = snap;
        gameOverTimeline = [...controller.getTimeline()];
        break;
      }
      dispatcher.advanceClock(SIM_TIMESTEP_MS);
    }

    // Assert — required sequence up to the deliberate miss
    expect(gameOverSnapshot).toBeDefined();
    expect(gameOverTimeline.some((r) => r.command === 'start' && r.stateBefore === 'Title')).toBe(
      true,
    );
    expect(maxLevel).toBeGreaterThanOrEqual(12);
    expect(maxLevel).toBeGreaterThan(CAMERA_TRACK_THRESHOLD_LEVEL);
    expect(topWidths.some((w, idx) => idx > 0 && w < (topWidths[idx - 1] ?? 0))).toBe(true);
    expect(gameOverTimeline.some((r) => r.accepted && r.targetKind === 'perfect')).toBe(true);
    expect(gameOverSnapshot?.bestCombo).toBeGreaterThanOrEqual(3);
    const lastRecord = gameOverTimeline[gameOverTimeline.length - 1];
    expect(lastRecord?.command).toBe('place');
    expect(lastRecord?.targetKind).toBe('miss');
    expect(lastRecord?.accepted).toBe(true);
    expect(lastRecord?.stateBefore).toBe('Playing');
    expect(gameOverSnapshot?.level).toBeGreaterThanOrEqual(12);

    // Act — continue ticking to observe the optional loop restart
    let restartIndex = -1;
    let sawPlaceAfterRestart = false;
    for (let i = 0; i < 6000; i++) {
      controller.tick();
      const timeline = controller.getTimeline();
      if (restartIndex === -1) {
        const idx = timeline.findIndex((r) => r.command === 'restart' && r.accepted);
        if (idx !== -1) {
          restartIndex = idx;
          const snapAfterRestart = dispatcher.getSnapshot();
          expect(snapAfterRestart.state).toBe('Playing');
          expect(snapAfterRestart.score).toBe(0);
        }
      }
      if (
        restartIndex !== -1 &&
        timeline.some((r, idx) => idx > restartIndex && r.command === 'place' && r.accepted)
      ) {
        sawPlaceAfterRestart = true;
        break;
      }
      dispatcher.advanceClock(SIM_TIMESTEP_MS);
    }

    // Assert — restart occurred and play resumed
    expect(restartIndex).toBeGreaterThanOrEqual(0);
    expect(controller.getTimeline()[restartIndex]?.stateBefore).toBe('GameOver');
    expect(sawPlaceAfterRestart).toBe(true);

    // Arrange — a non-looping controller stops after GameOver
    const dispatcherB = createCommandDispatcher({
      seed: 42,
      config: DEFAULT_SIM_CONFIG,
      logger: noopLogger,
    });
    const controllerB = createDemoController({
      client: createCommandClient(dispatcherB, 'demo'),
      config: DEFAULT_SIM_CONFIG,
      demoOptions: { missAtLevel: 14, loop: false },
    });

    // Act
    for (let i = 0; i < 6000; i++) {
      controllerB.tick();
      if (dispatcherB.getSnapshot().state === 'GameOver') {
        break;
      }
      dispatcherB.advanceClock(SIM_TIMESTEP_MS);
    }
    expect(dispatcherB.getSnapshot().state).toBe('GameOver');
    const lengthAtGameOver = controllerB.getTimeline().length;
    for (let i = 0; i < 20; i++) {
      controllerB.tick();
    }

    // Assert
    expect(controllerB.getTimeline().length).toBe(lengthAtGameOver);
    expect(dispatcherB.getSnapshot().state).toBe('GameOver');
  });

  it('invalid demo options and CLI flags fail with InvalidConfigError before a run begins', () => {
    // Arrange
    const dispatcher = createCommandDispatcher({
      seed: 42,
      config: DEFAULT_SIM_CONFIG,
      logger: noopLogger,
    });

    // Act + Assert — option validation
    expectInvalidConfig(
      () => validateDemoOptions({ missAtLevel: 0, loop: false }, DEFAULT_SIM_CONFIG),
      'missAtLevel',
    );
    expectInvalidConfig(
      () => validateDemoOptions({ missAtLevel: -5, loop: false }, DEFAULT_SIM_CONFIG),
      'missAtLevel',
    );
    expectInvalidConfig(
      () => validateDemoOptions({ missAtLevel: 1.5, loop: false }, DEFAULT_SIM_CONFIG),
      'missAtLevel',
    );
    expectInvalidConfig(
      () => validateDemoOptions({ missAtLevel: Number.NaN, loop: false }, DEFAULT_SIM_CONFIG),
      'missAtLevel',
    );
    expectInvalidConfig(
      () => validateDemoOptions({ missAtLevel: 1, loop: false }, DEFAULT_SIM_CONFIG),
      'missAtLevel',
    );
    expectInvalidConfig(
      () =>
        validateDemoOptions(
          { missAtLevel: 12, loop: 'yes' as unknown as boolean },
          DEFAULT_SIM_CONFIG,
        ),
      'loop',
    );
    expectInvalidConfig(
      () =>
        validateDemoOptions(
          { missAtLevel: 12, loop: false, startDelaySteps: -1 },
          DEFAULT_SIM_CONFIG,
        ),
      'startDelaySteps',
    );
    expectInvalidConfig(
      () =>
        validateDemoOptions(
          { missAtLevel: 12, loop: false, restartDelaySteps: 1.5 },
          DEFAULT_SIM_CONFIG,
        ),
      'restartDelaySteps',
    );
    expect(() =>
      validateDemoOptions({ missAtLevel: 12, loop: false }, DEFAULT_SIM_CONFIG),
    ).not.toThrow();

    // Act + Assert — CLI flag validation
    expectInvalidConfig(
      () => parseDemoLaunchOptions(['--demo', '--demo-miss-at=0'], DEFAULT_SIM_CONFIG),
      '--demo-miss-at',
    );
    expectInvalidConfig(
      () => parseDemoLaunchOptions(['--demo', '--demo-miss-at=abc'], DEFAULT_SIM_CONFIG),
      '--demo-miss-at',
    );
    expectInvalidConfig(
      () => parseDemoLaunchOptions(['--demo', '--demo-miss-at'], DEFAULT_SIM_CONFIG),
      '--demo-miss-at',
    );
    expectInvalidConfig(
      () => parseDemoLaunchOptions(['--demo', '--demo-miss-at=12.5'], DEFAULT_SIM_CONFIG),
      '--demo-miss-at',
    );
    expectInvalidConfig(
      () => parseDemoLaunchOptions(['--demo', '--demo-loop=maybe'], DEFAULT_SIM_CONFIG),
      '--demo-loop',
    );
    expectInvalidConfig(
      () => parseDemoLaunchOptions(['--demo=invalid'], DEFAULT_SIM_CONFIG),
      '--demo',
    );
    expectInvalidConfig(
      () => parseDemoLaunchOptions(['--demo', '--demo-miss-at=1'], DEFAULT_SIM_CONFIG),
      'missAtLevel',
    );

    // Act + Assert — factories reject invalid options before any run begins
    expectInvalidConfig(
      () =>
        createDemoController({
          client: createCommandClient(dispatcher, 'demo'),
          config: DEFAULT_SIM_CONFIG,
          demoOptions: { missAtLevel: 0, loop: false },
        }),
      'missAtLevel',
    );
    expectInvalidConfig(
      () =>
        createDemoLifecycleManager({
          dispatcher,
          config: DEFAULT_SIM_CONFIG,
          demoOptions: { missAtLevel: 0, loop: false },
          logger: noopLogger,
        }),
      'missAtLevel',
    );
    expect(dispatcher.getSnapshot().state).toBe('Title');
    expect(dispatcher.getSnapshot().step).toBe(0);
    expect(dispatcher.getSnapshot().score).toBe(0);
  });

  it('rejected commands are handled deterministically without forcing state or retrying in the same step', () => {
    // Arrange — build a real aligned Playing snapshot through the public dispatcher
    const producer = createCommandDispatcher({
      seed: 42,
      config: DEFAULT_SIM_CONFIG,
      logger: noopLogger,
    });
    const producerClient = createCommandClient(producer, 'normal');
    producerClient.send('start', 0);
    let aligned = producer.getSnapshot();
    for (
      let i = 0;
      i < 2000 && !isPerfect(topSlab(aligned), activeSlab(aligned), DEFAULT_SIM_CONFIG);
      i++
    ) {
      producer.advanceClock(SIM_TIMESTEP_MS);
      aligned = producer.getSnapshot();
    }
    expect(isPerfect(topSlab(aligned), activeSlab(aligned), DEFAULT_SIM_CONFIG)).toBe(true);
    const originalStep = aligned.step;
    const originalTower = aligned.tower;

    let currentSnapshot = aligned;
    const sendSpy = vi.fn<(command: GameCommand, expectedStep?: number) => DemoCommandResultLike>(
      () => ({
        accepted: false,
        reason: 'duplicate',
        snapshot: currentSnapshot,
      }),
    );
    const stubClient = {
      origin: 'demo',
      getSnapshot: () => currentSnapshot,
      send: sendSpy,
    } as unknown as CommandClient;
    const controller = createDemoController({
      client: stubClient,
      config: DEFAULT_SIM_CONFIG,
      demoOptions: { missAtLevel: 15, loop: false },
    });

    // Act — two ticks at the same step
    controller.tick();
    controller.tick();

    // Assert — one attempt at step N, no same-step retry
    expect(sendSpy).toHaveBeenCalledTimes(1);
    expect(sendSpy.mock.calls[0]).toEqual(['place', originalStep]);
    expect(controller.getTimeline()).toHaveLength(1);
    expect(controller.getTimeline()[0]?.accepted).toBe(false);
    expect(controller.getTimeline()[0]?.reason).toBe('duplicate');

    // Act — a new step allows a new attempt
    currentSnapshot = { ...aligned, step: originalStep + 1 };
    controller.tick();

    // Assert
    expect(sendSpy).toHaveBeenCalledTimes(2);
    expect(sendSpy.mock.calls[1]).toEqual(['place', originalStep + 1]);
    expect(controller.getTimeline()).toHaveLength(2);
    expect(aligned.step).toBe(originalStep);
    expect(aligned.tower).toBe(originalTower);
  });

  it('D toggle and disposal drop pending work, preserve the current run, and bound listeners and timers across repeated cycles', () => {
    // Arrange
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    try {
      const windowFake = createFakeTarget();
      const canvasFake = createFakeTarget();
      const onCommandSent = vi.fn();
      const dispatcher = createCommandDispatcher({
        seed: 42,
        config: DEFAULT_SIM_CONFIG,
        logger: noopLogger,
        onAfterStep: () => {
          demoManager.tick();
        },
      });
      const normalClient = createCommandClient(dispatcher, 'normal');
      const demoManager = createDemoLifecycleManager({
        dispatcher,
        config: DEFAULT_SIM_CONFIG,
        demoOptions: { missAtLevel: 20, loop: false },
        logger: noopLogger,
        onCommandSent,
      });
      const input = createInputAdapter({
        windowTarget: windowFake.target,
        canvasTarget: canvasFake.target,
        logger: noopLogger,
        getState: () => normalClient.getSnapshot().state,
        onCommand: (command) => {
          normalClient.send(command, normalClient.getSnapshot().step);
        },
        onToggleDemo: () => {
          demoManager.toggle();
        },
      });
      const pressD = (): void => {
        windowFake.emit('keydown', keyEvent('KeyD', 'd'));
        windowFake.emit('keyup', keyEvent('KeyD', 'd'));
      };

      // Act — enable demo and drive until the demo has scored
      pressD();
      expect(demoManager.isEnabled()).toBe(true);
      for (let i = 0; i < 4000; i++) {
        const before = dispatcher.getSnapshot().step;
        dispatcher.advanceClock(SIM_TIMESTEP_MS);
        if (dispatcher.getSnapshot().step === before) {
          demoManager.tick();
        }
        const snap = dispatcher.getSnapshot();
        if (snap.state === 'Playing' && snap.score >= 3) {
          break;
        }
      }
      const snapAfterEnable = dispatcher.getSnapshot();
      expect(snapAfterEnable.state).toBe('Playing');
      expect(snapAfterEnable.score).toBeGreaterThanOrEqual(3);

      // Act — disable mid-run
      pressD();
      expect(demoManager.isEnabled()).toBe(false);
      const sentCountAtDisable = onCommandSent.mock.calls.length;
      const scoreAtDisable = dispatcher.getSnapshot().score;
      const towerLengthAtDisable = dispatcher.getSnapshot().tower.length;
      const seedAtDisable = dispatcher.getSnapshot().seed;

      // Assert — OS key-repeat does not re-enable
      windowFake.emit('keydown', keyEvent('KeyD', 'd', true));
      expect(demoManager.isEnabled()).toBe(false);

      // Act — advance 30 fixed steps with demo disabled
      dispatcher.advanceClock(SIM_TIMESTEP_MS * 30);

      // Assert — the current run is preserved and no demo commands are sent
      expect(dispatcher.getSnapshot().state).toBe('Playing');
      expect(dispatcher.getSnapshot().score).toBe(scoreAtDisable);
      expect(dispatcher.getSnapshot().tower.length).toBe(towerLengthAtDisable);
      expect(onCommandSent.mock.calls.length).toBe(sentCountAtDisable);

      // Act — advance until a non-perfect overlap, then place with physical SPACE
      let placed = false;
      for (let i = 0; i < 2000; i++) {
        const snap = dispatcher.getSnapshot();
        if (snap.state !== 'Playing') {
          break;
        }
        const top = topSlab(snap);
        const active = activeSlab(snap);
        const overlap = computeOverlap(top, active).overlapWidth;
        if (overlap > 0 && !isPerfect(top, active, DEFAULT_SIM_CONFIG)) {
          windowFake.emit('keydown', keyEvent('Space', ' '));
          windowFake.emit('keyup', keyEvent('Space', ' '));
          placed = true;
          break;
        }
        dispatcher.advanceClock(SIM_TIMESTEP_MS);
      }

      // Assert — the physical placement lands on the same run
      expect(placed).toBe(true);
      const snapAfterPlace = dispatcher.getSnapshot();
      expect(snapAfterPlace.state).toBe('Playing');
      expect(snapAfterPlace.score).toBe(scoreAtDisable + 1);
      expect(snapAfterPlace.tower.length).toBe(towerLengthAtDisable + 1);
      expect(snapAfterPlace.seed).toBe(seedAtDisable);

      // Act — 20 consecutive D toggle cycles
      const windowCountBefore = windowFake.listenerCount();
      const canvasCountBefore = canvasFake.listenerCount();
      for (let i = 0; i < 20; i++) {
        pressD();
      }

      // Assert — listener counts stay bounded
      expect(windowFake.listenerCount()).toBe(windowCountBefore);
      expect(canvasFake.listenerCount()).toBe(canvasCountBefore);

      // Act — dispose twice, then dispose input
      demoManager.dispose();
      demoManager.dispose();
      input.dispose();

      // Assert — disposal drops pending work and timers were never used
      expect(demoManager.isEnabled()).toBe(false);
      expect(demoManager.tick()).toBeNull();
      expect(windowFake.listenerCount()).toBe(0);
      expect(canvasFake.listenerCount()).toBe(0);
      expect(setTimeoutSpy).not.toHaveBeenCalled();
      expect(setIntervalSpy).not.toHaveBeenCalled();
    } finally {
      setTimeoutSpy.mockRestore();
      setIntervalSpy.mockRestore();
    }
  });

  it('regression: input without onToggleDemo ignores KeyD and onAfterStep fires once per executed step', () => {
    // Arrange — input adapter without onToggleDemo
    const windowFake = createFakeTarget();
    const canvasFake = createFakeTarget();
    const onCommand = vi.fn();
    const input = createInputAdapter({
      windowTarget: windowFake.target,
      canvasTarget: canvasFake.target,
      logger: noopLogger,
      getState: () => 'Playing',
      onCommand,
    });

    // Act
    windowFake.emit('keydown', keyEvent('KeyD', 'd'));
    windowFake.emit('keyup', keyEvent('KeyD', 'd'));

    // Assert
    expect(onCommand).not.toHaveBeenCalled();
    input.dispose();

    // Arrange — dispatcher with onAfterStep spy
    const onAfterStep = vi.fn();
    const dispatcher = createCommandDispatcher({
      seed: 42,
      config: NARROW_BASE_CONFIG,
      logger: noopLogger,
      onAfterStep,
    });
    const client = createCommandClient(dispatcher, 'normal');

    // Act — Title: no steps execute
    dispatcher.advanceClock(SIM_TIMESTEP_MS * 2);
    expect(onAfterStep).toHaveBeenCalledTimes(0);

    // Act — Playing: two steps execute
    client.send('start', 0);
    dispatcher.advanceClock(SIM_TIMESTEP_MS * 2);
    expect(onAfterStep).toHaveBeenCalledTimes(2);

    // Act — drive to GameOver
    let snap = dispatcher.getSnapshot();
    for (
      let i = 0;
      i < 2000 && !isPerfect(topSlab(snap), activeSlab(snap), NARROW_BASE_CONFIG);
      i++
    ) {
      dispatcher.advanceClock(SIM_TIMESTEP_MS);
      snap = dispatcher.getSnapshot();
    }
    client.send('place', snap.step);
    dispatcher.advanceClock(SIM_TIMESTEP_MS);
    snap = dispatcher.getSnapshot();
    for (
      let i = 0;
      i < 2000 && computeOverlap(topSlab(snap), activeSlab(snap)).overlapWidth > 0;
      i++
    ) {
      dispatcher.advanceClock(SIM_TIMESTEP_MS);
      snap = dispatcher.getSnapshot();
    }
    client.send('place', snap.step);
    expect(dispatcher.getSnapshot().state).toBe('GameOver');

    // Assert — no additional steps after GameOver
    const countAtGameOver = onAfterStep.mock.calls.length;
    dispatcher.advanceClock(SIM_TIMESTEP_MS * 2);
    expect(onAfterStep.mock.calls.length).toBe(countAtGameOver);
  });
});
