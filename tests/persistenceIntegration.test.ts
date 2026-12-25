/**
 * Headless shell persistence integration suite (Sprint 2 Task 3).
 *
 * Proves the composition-root persistence wiring end to end in Vitest's Node
 * environment: `resolvePersistencePath` -> `createShellPersistencePort` ->
 * `registerShellIpcHandlers` -> `createRendererPersistencePort` ->
 * `createCommandDispatcher` -> `createCommandClient` -> `renderFirstLightFrame`.
 *
 * The Electron module is replaced by inert stubs so importing `src/main.ts`
 * never loads Electron's binary or boots a window. Every filesystem test runs
 * inside an isolated per-test temporary directory; write failures are injected
 * through the `PersistenceFs` seam (elevated Windows shells bypass chmod
 * read-only bits) plus one real directory-collision rename case.
 */
import * as nodeFs from 'node:fs';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

import type { LogContext, Logger } from '../src/logging';
import {
  createShellPersistencePort,
  PERSISTENCE_FILE_NAME,
  registerShellIpcHandlers,
  resolvePersistencePath,
  SHELL_MUTE_CHANNEL,
  SHELL_PERSISTENCE_LOAD_CHANNEL,
  SHELL_PERSISTENCE_SAVE_CHANNEL,
} from '../src/main';
import type {
  IpcMainEventLike,
  IpcMainLike,
  ShellIpcDependencies,
  ShellPersistencePortOptions,
} from '../src/main';
import { createZeroPersistedData, isValidPersistedData } from '../src/persistence/bestScore';
import type { PersistenceFs, PersistencePort } from '../src/persistence/bestScore';
import type { ShellBridgeApi } from '../src/preload';
import { renderFirstLightFrame } from '../src/render/canvas';
import type { Canvas2DContextLike } from '../src/render/canvas';
import {
  createCommandClient,
  createCommandDispatcher,
  createRendererPersistencePort,
} from '../src/renderer';
import type { CommandClient, CommandDispatcher } from '../src/renderer';
import { DEFAULT_SIM_CONFIG, SIM_TIMESTEP_MS } from '../src/simulation/constants';
import { computeOverlap } from '../src/simulation/geometry';
import type { PersistedData, RunState, SimConfig, Slab } from '../src/simulation/types';
import { SHELL_QUIT_CHANNEL } from '../src/spike-bridge';

// Inert Electron stubs: `whenReady()` never resolves, so importing `src/main.ts`
// in Node never constructs a BrowserWindow or touches the Electron binary.
vi.mock('electron', () => {
  const neverReady = new Promise<never>(() => undefined);
  return {
    app: {
      whenReady: () => neverReady,
      on: () => undefined,
      getPath: () => '',
      getAppPath: () => '',
      isPackaged: false,
      quit: () => undefined,
      exit: () => undefined,
    },
    BrowserWindow: function BrowserWindowStub() {
      return undefined;
    },
    ipcMain: { on: () => undefined },
    Menu: { setApplicationMenu: () => undefined },
    contextBridge: { exposeInMainWorld: () => undefined },
    ipcRenderer: { send: () => undefined, sendSync: () => undefined },
  };
});

/** Fixed integer seed used by every dispatcher in this suite. */
const SEED = 42;

/** Maximum number of fixed steps any bounded search helper may advance. */
const STEP_BUDGET = 2000;

/** Narrow-base configuration where a level-1 slab can completely miss the base. */
const MISS_CONFIG: SimConfig = {
  ...DEFAULT_SIM_CONFIG,
  baseWidthPx: 100,
  slabWidthPx: 80,
  baseCenterXPx: 360,
  travelMinX: 120,
  travelMaxX: 600,
};

/** Per-test isolated temporary user-data directory. */
let tempDir = '';

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'perfect-stack-shell-'));
});

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

/** Structured logger double whose calls are observable without console output. */
interface SpyLogger extends Logger {
  readonly debug: Mock<Logger['debug']>;
  readonly info: Mock<Logger['info']>;
  readonly warn: Mock<Logger['warn']>;
  readonly error: Mock<Logger['error']>;
}

/** Create a spy logger with one `vi.fn()` per level. */
function createSpyLogger(): SpyLogger {
  return {
    debug: vi.fn<Logger['debug']>(),
    info: vi.fn<Logger['info']>(),
    warn: vi.fn<Logger['warn']>(),
    error: vi.fn<Logger['error']>(),
  };
}

/** Return the context object of every `warn` call in order. */
function warnContexts(logger: SpyLogger): LogContext[] {
  return logger.warn.mock.calls.map((call) => call[0]);
}

/** Count `warn` calls whose context carries the given diagnostic code. */
function countWarningsWithCode(logger: SpyLogger, code: string): number {
  return warnContexts(logger).filter((context) => context['code'] === code).length;
}

/** Listener signature accepted by the narrow `IpcMainLike` seam. */
type IpcListener = (event: IpcMainEventLike, ...args: unknown[]) => void;

/** In-memory `IpcMainLike` double with a synchronous `emit()` helper. */
interface FakeIpcMain extends IpcMainLike {
  emit(channel: string, ...args: unknown[]): IpcMainEventLike;
}

/** Create a fake IPC main that stores listeners per channel and emits synchronously. */
function createFakeIpcMain(): FakeIpcMain {
  const listeners = new Map<string, IpcListener[]>();
  return {
    on(channel: string, listener: IpcListener): unknown {
      const registered = listeners.get(channel) ?? [];
      registered.push(listener);
      listeners.set(channel, registered);
      return undefined;
    },
    emit(channel: string, ...args: unknown[]): IpcMainEventLike {
      const event: IpcMainEventLike = { returnValue: undefined };
      for (const listener of listeners.get(channel) ?? []) {
        listener(event, ...args);
      }
      return event;
    },
  };
}

/**
 * Create a fake `ShellBridgeApi` that routes every call synchronously through
 * the handlers registered on the fake IPC main, mirroring the preload bridge.
 */
function createFakeShellBridge(ipcMain: FakeIpcMain): ShellBridgeApi {
  return {
    requestQuit(): void {
      ipcMain.emit(SHELL_QUIT_CHANNEL);
    },
    reportMuteChanged(muted: boolean): void {
      ipcMain.emit(SHELL_MUTE_CHANNEL, { muted });
    },
    loadPersisted(): PersistedData {
      const event = ipcMain.emit(SHELL_PERSISTENCE_LOAD_CHANNEL);
      return isValidPersistedData(event.returnValue)
        ? event.returnValue
        : createZeroPersistedData();
    },
    savePersisted(data: PersistedData): boolean {
      const event = ipcMain.emit(SHELL_PERSISTENCE_SAVE_CHANNEL, data);
      return event.returnValue === true;
    },
  };
}

/** Options accepted by {@link createShellHarness}. */
interface ShellHarnessOptions {
  readonly userDataDir: string;
  readonly config?: SimConfig;
  readonly noWrite?: boolean;
  readonly fsOps?: PersistenceFs;
  readonly persistencePort?: PersistencePort;
  readonly seed?: number;
}

/** Fully wired shell-to-dispatcher harness plus its observable collaborators. */
interface ShellHarness {
  readonly ipcMain: FakeIpcMain;
  readonly bridge: ShellBridgeApi;
  readonly dispatcher: CommandDispatcher;
  readonly client: CommandClient;
  readonly mainLogger: SpyLogger;
  readonly rendererLogger: SpyLogger;
  readonly onQuit: Mock<() => void>;
  readonly persistencePath: string;
  dispose(): void;
}

/** Wire the real composition-root helpers against a fake IPC main and bridge. */
function createShellHarness(options: ShellHarnessOptions): ShellHarness {
  const ipcMain = createFakeIpcMain();
  const mainLogger = createSpyLogger();
  const rendererLogger = createSpyLogger();
  const onQuit = vi.fn<() => void>();
  const persistencePath = resolvePersistencePath(options.userDataDir);
  const portOptions: ShellPersistencePortOptions = {
    noWrite: options.noWrite ?? false,
    ...(options.fsOps === undefined ? {} : { fsOps: options.fsOps }),
  };
  const persistencePort =
    options.persistencePort ?? createShellPersistencePort(persistencePath, portOptions);
  const deps: ShellIpcDependencies = {
    ipcMain,
    persistencePort,
    logger: mainLogger,
    onQuit,
  };
  registerShellIpcHandlers(deps);
  const bridge = createFakeShellBridge(ipcMain);
  const rendererPort = createRendererPersistencePort(bridge, rendererLogger);
  const dispatcher = createCommandDispatcher({
    seed: options.seed ?? SEED,
    config: options.config ?? DEFAULT_SIM_CONFIG,
    logger: rendererLogger,
    persistencePort: rendererPort,
    onQuit: () => {
      bridge.requestQuit();
    },
    onMuteChange: (muted) => {
      bridge.reportMuteChanged(muted);
    },
  });
  const client = createCommandClient(dispatcher, 'normal');
  return {
    ipcMain,
    bridge,
    dispatcher,
    client,
    mainLogger,
    rendererLogger,
    onQuit,
    persistencePath,
    dispose: () => {
      dispatcher.dispose();
    },
  };
}

/** Build a `PersistenceFs` delegating to real `node:fs` except for injected failures. */
function makeFailingFs(overrides: Partial<PersistenceFs>): PersistenceFs {
  const base: PersistenceFs = {
    readFileSync: (path: string, encoding: BufferEncoding): string =>
      nodeFs.readFileSync(path, encoding),
    mkdirSync: (path: string, options: { recursive?: boolean }): void => {
      nodeFs.mkdirSync(path, options);
    },
    openSync: (path: string, flags: string): number => nodeFs.openSync(path, flags),
    writeSync: (
      fd: number,
      content: string,
      position: number | null,
      encoding: BufferEncoding,
    ): number => nodeFs.writeSync(fd, content, position, encoding),
    fsyncSync: (fd: number): void => {
      nodeFs.fsyncSync(fd);
    },
    closeSync: (fd: number): void => {
      nodeFs.closeSync(fd);
    },
    renameSync: (oldPath: string, newPath: string): void => {
      nodeFs.renameSync(oldPath, newPath);
    },
    unlinkSync: (path: string): void => {
      nodeFs.unlinkSync(path);
    },
  };
  return { ...base, ...overrides };
}

/** Build a `PersistenceFs` that throws at exactly one atomic-write boundary. */
function failingAt(boundary: 'openSync' | 'renameSync'): PersistenceFs {
  const fail = (): never => {
    throw new Error(`injected ${boundary} failure`);
  };
  return boundary === 'openSync'
    ? makeFailingFs({ openSync: fail })
    : makeFailingFs({ renameSync: fail });
}

/** Read and validate the persisted record on disk, failing loudly when invalid. */
function readPersistedFile(filePath: string): PersistedData {
  const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as unknown;
  if (!isValidPersistedData(parsed)) {
    throw new Error(`Expected a valid persisted record at ${filePath}`);
  }
  return parsed;
}

/** Recording `Canvas2DContextLike` fake that captures every `fillText` string. */
interface RecordingContext extends Canvas2DContextLike {
  readonly texts: string[];
}

/** Create a recording 2D context fake for readout assertions. */
function createRecordingContext(): RecordingContext {
  const texts: string[] = [];
  return {
    fillStyle: undefined,
    strokeStyle: undefined,
    lineWidth: 0,
    font: '',
    textAlign: 'left',
    textBaseline: 'top',
    fillRect: () => undefined,
    strokeRect: () => undefined,
    fillText: (text: string) => {
      texts.push(text);
    },
    setTransform: () => undefined,
    texts,
  };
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

/** Predicate for a Perfect placement: overlapping and within the inclusive tolerance. */
function isPerfectAlignment(state: RunState): boolean {
  const active = activeSlabOf(state);
  const offset = Math.abs(active.centerX - topSlab(state).centerX);
  return (
    offset <= DEFAULT_SIM_CONFIG.perfectTolerancePx &&
    computeOverlap(topSlab(state), active).overlapWidth > 0
  );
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

/** Advance a dispatcher's clock by exactly one fixed simulation step. */
function advanceOneStep(dispatcher: CommandDispatcher): void {
  dispatcher.advanceClock(SIM_TIMESTEP_MS);
}

/** Advance a dispatcher one fixed step at a time until the predicate holds. */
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
 * (score 1, combo 1) followed by a deliberate complete miss.
 */
function driveToGameOver(client: CommandClient, dispatcher: CommandDispatcher): void {
  client.send('start');
  advanceUntil(client, dispatcher, isPerfectAlignment);
  client.send('place');
  // The next slab spawns clear of the support, so one step past the placement
  // step is already a complete miss; advancing avoids a same-step duplicate.
  advanceOneStep(dispatcher);
  advanceUntil(client, dispatcher, isCompleteMiss);
  client.send('place');
}

describe('shell persistence integration (Sprint 2 Task 3)', () => {
  it('resolvePersistencePath joins bests.json under the injected userDataDir and rejects blank input', () => {
    // Arrange
    const userDataDir = tempDir;

    // Act
    const resolved = resolvePersistencePath(userDataDir);
    const blank = resolvePersistencePath('   ');

    // Assert
    expect(PERSISTENCE_FILE_NAME).toBe('bests.json');
    expect(resolved).toBe(join(tempDir, 'bests.json'));
    expect(blank).toBe('');
  });

  it('fresh load displays previously saved bests in the dispatcher and first-light Canvas readout', () => {
    // Arrange
    writeFileSync(
      join(tempDir, 'bests.json'),
      JSON.stringify({ version: 1, bestScore: 7, bestCombo: 4 }),
      'utf8',
    );
    const harness = createShellHarness({ userDataDir: tempDir });
    const ctx = createRecordingContext();

    // Act
    const bests = harness.dispatcher.getBests();
    renderFirstLightFrame(ctx, {
      runState: harness.dispatcher.getSnapshot(),
      interpolationAlpha: 0,
      bests,
      muted: false,
      lastPlacement: null,
      config: DEFAULT_SIM_CONFIG,
    });

    // Assert
    expect(bests).toEqual({ bestScore: 7, bestCombo: 4 });
    expect(ctx.texts).toContain('BEST: 7   BEST COMBO: 4   MUTE: OFF');
    harness.dispose();
  });

  it('normal play updates bests on GameOver and survives a simulated fresh relaunch', () => {
    // Arrange
    const harness1 = createShellHarness({ userDataDir: tempDir, config: MISS_CONFIG });

    // Act
    driveToGameOver(harness1.client, harness1.dispatcher);
    const finalSnapshot = harness1.client.getSnapshot();
    harness1.dispose();
    const harness2 = createShellHarness({ userDataDir: tempDir, config: MISS_CONFIG });

    // Assert
    expect(finalSnapshot.state).toBe('GameOver');
    expect(finalSnapshot.score).toBe(1);
    expect(readPersistedFile(join(tempDir, 'bests.json'))).toEqual({
      version: 1,
      bestScore: 1,
      bestCombo: finalSnapshot.bestCombo,
    });
    expect(harness2.dispatcher.getBests()).toEqual({
      bestScore: 1,
      bestCombo: finalSnapshot.bestCombo,
    });
    harness2.dispose();
  });

  it('corrupt, empty, or incompatible storage at startup loads zero defaults and accepts normal play', () => {
    const payloads = [
      '{not-valid-json',
      '',
      JSON.stringify({ version: 99, bestScore: 5, bestCombo: 2 }),
      JSON.stringify({ version: 1, bestScore: -3, bestCombo: 1 }),
    ];

    for (const payload of payloads) {
      // Arrange
      writeFileSync(join(tempDir, 'bests.json'), payload, 'utf8');

      // Act
      const harness = createShellHarness({ userDataDir: tempDir });
      const initialBests = harness.dispatcher.getBests();
      const start = harness.client.send('start');
      advanceUntil(harness.client, harness.dispatcher, isOverlapping);
      const placement = harness.client.send('place');

      // Assert
      expect(initialBests).toEqual({ bestScore: 0, bestCombo: 0 });
      expect(start.accepted).toBe(true);
      expect(placement.accepted).toBe(true);
      expect(placement.snapshot.score).toBe(1);
      expect(placement.snapshot.tower.length).toBe(2);
      harness.dispose();
    }
  });

  it('unwritable storage at startup and GameOver absorbs failure, leaves no temp files, and allows play and restart', () => {
    for (const boundary of ['openSync', 'renameSync'] as const) {
      // Arrange
      const fsOps = failingAt(boundary);
      const harness = createShellHarness({
        userDataDir: tempDir,
        config: MISS_CONFIG,
        fsOps,
      });

      // Act
      const start = harness.client.send('start');
      advanceUntil(harness.client, harness.dispatcher, isPerfectAlignment);
      const firstPlacement = harness.client.send('place');
      advanceOneStep(harness.dispatcher);
      advanceUntil(harness.client, harness.dispatcher, isCompleteMiss);
      const missPlacement = harness.client.send('place');
      const gameOverBests = harness.dispatcher.getBests();
      const restartResult = harness.client.send('restart');
      advanceUntil(harness.client, harness.dispatcher, isPerfectAlignment);
      const postRestartPlacement = harness.client.send('place');

      // Assert
      expect(start.accepted).toBe(true);
      expect(firstPlacement.accepted).toBe(true);
      expect(missPlacement.accepted).toBe(true);
      expect(missPlacement.snapshot.state).toBe('GameOver');
      expect(gameOverBests.bestScore).toBe(1);
      expect(restartResult.accepted).toBe(true);
      expect(restartResult.snapshot.score).toBe(0);
      expect(postRestartPlacement.accepted).toBe(true);
      expect(postRestartPlacement.snapshot.score).toBe(1);
      expect(countWarningsWithCode(harness.mainLogger, 'PER-001')).toBeLessThanOrEqual(1);
      expect(readdirSync(tempDir).filter((name) => name.endsWith('.tmp'))).toEqual([]);
      harness.dispose();
    }
  });

  it('no-write shell persistence port reads existing bests without modifying disk', () => {
    // Arrange
    writeFileSync(
      join(tempDir, 'bests.json'),
      JSON.stringify({ version: 1, bestScore: 2, bestCombo: 1 }),
      'utf8',
    );
    const harness = createShellHarness({
      userDataDir: tempDir,
      noWrite: true,
      config: MISS_CONFIG,
    });

    // Act
    const initialBests = harness.dispatcher.getBests();
    const saved = harness.bridge.savePersisted({ version: 1, bestScore: 99, bestCombo: 50 });

    // Assert
    expect(initialBests).toEqual({ bestScore: 2, bestCombo: 1 });
    expect(saved).toBe(false);
    expect(readPersistedFile(join(tempDir, 'bests.json'))).toEqual({
      version: 1,
      bestScore: 2,
      bestCombo: 1,
    });
    harness.dispose();
  });

  it('malformed IPC save payloads are rejected by the main-process handler before reaching persistence', () => {
    // Arrange
    const saveSpy = vi.fn<(data: PersistedData) => boolean>(() => true);
    const loadSpy = vi.fn<() => PersistedData>(() => createZeroPersistedData());
    const persistencePort: PersistencePort = { load: loadSpy, save: saveSpy };
    const harness = createShellHarness({ userDataDir: tempDir, persistencePort });
    const invalidPayloads: unknown[] = [
      null,
      'bad',
      { version: 2, bestScore: 1, bestCombo: 1 },
      { version: 1, bestScore: -1, bestCombo: 0 },
    ];

    // Act
    const returnValues = invalidPayloads.map(
      (payload) => harness.ipcMain.emit(SHELL_PERSISTENCE_SAVE_CHANNEL, payload).returnValue,
    );

    // Assert
    expect(returnValues).toEqual([false, false, false, false]);
    expect(saveSpy).toHaveBeenCalledTimes(0);
    expect(
      warnContexts(harness.mainLogger).some(
        (context) => context['event'] === 'ipc-invalid-payload',
      ),
    ).toBe(true);
    harness.dispose();
  });

  it('createRendererPersistencePort degrades safely when shellBridge is undefined or throws', () => {
    // Arrange
    const loggerA = createSpyLogger();
    const portA = createRendererPersistencePort(undefined, loggerA);
    const loggerB = createSpyLogger();
    const throwingBridge: Pick<ShellBridgeApi, 'loadPersisted' | 'savePersisted'> = {
      loadPersisted: () => {
        throw new Error('ipc-disconnected');
      },
      savePersisted: () => {
        throw new Error('ipc-disconnected');
      },
    };
    const portB = createRendererPersistencePort(throwingBridge, loggerB);
    const data: PersistedData = { version: 1, bestScore: 3, bestCombo: 2 };

    // Act
    const aLoad1 = portA.load();
    const aLoad2 = portA.load();
    const aSave1 = portA.save(data);
    const aSave2 = portA.save(data);
    const bLoad1 = portB.load();
    const bLoad2 = portB.load();
    const bSave1 = portB.save(data);
    const bSave2 = portB.save(data);

    // Assert
    expect(aLoad1).toEqual({ version: 1, bestScore: 0, bestCombo: 0 });
    expect(aLoad2).toEqual({ version: 1, bestScore: 0, bestCombo: 0 });
    expect(aSave1).toBe(false);
    expect(aSave2).toBe(false);
    expect(bLoad1).toEqual({ version: 1, bestScore: 0, bestCombo: 0 });
    expect(bLoad2).toEqual({ version: 1, bestScore: 0, bestCombo: 0 });
    expect(bSave1).toBe(false);
    expect(bSave2).toBe(false);
    expect(countWarningsWithCode(loggerA, 'PER-001')).toBe(0);
    expect(countWarningsWithCode(loggerB, 'PER-001')).toBeLessThanOrEqual(2);
    expect(countWarningsWithCode(loggerB, 'PER-001')).toBeGreaterThanOrEqual(1);
  });

  it('registerShellIpcHandlers preserves shell:quit and shell:mute-changed behavior', () => {
    // Arrange
    const harness = createShellHarness({ userDataDir: tempDir });

    // Act
    harness.ipcMain.emit(SHELL_QUIT_CHANNEL);
    harness.ipcMain.emit(SHELL_MUTE_CHANNEL, { muted: true });
    harness.ipcMain.emit(SHELL_MUTE_CHANNEL, { muted: 'invalid' });

    // Assert
    expect(harness.onQuit).toHaveBeenCalledTimes(1);
    expect(
      harness.mainLogger.info.mock.calls.some(
        (call) => call[0]['event'] === 'shell-mute-changed' && call[0]['muted'] === true,
      ),
    ).toBe(true);
    expect(
      warnContexts(harness.mainLogger).some(
        (context) =>
          context['event'] === 'ipc-invalid-payload' && context['channel'] === SHELL_MUTE_CHANNEL,
      ),
    ).toBe(true);
    harness.dispose();
  });

  it('a directory at the target path makes rename fail, and the failure is absorbed without temp leftovers', () => {
    // Arrange
    mkdirSync(join(tempDir, 'bests.json'));
    const harness = createShellHarness({ userDataDir: tempDir, config: MISS_CONFIG });

    // Act
    driveToGameOver(harness.client, harness.dispatcher);
    const gameOverState = harness.client.getSnapshot().state;
    const gameOverBests = harness.dispatcher.getBests();
    const restartResult = harness.client.send('restart');

    // Assert
    expect(gameOverState).toBe('GameOver');
    expect(gameOverBests.bestScore).toBe(1);
    expect(restartResult.accepted).toBe(true);
    expect(restartResult.snapshot.score).toBe(0);
    expect(countWarningsWithCode(harness.mainLogger, 'PER-001')).toBeLessThanOrEqual(1);
    expect(readdirSync(tempDir).filter((name) => name.endsWith('.tmp'))).toEqual([]);
    harness.dispose();
  });
});
