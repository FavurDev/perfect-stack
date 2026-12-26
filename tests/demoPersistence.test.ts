/**
 * @fileoverview Persistence-isolation and static boundary tests for Demo Mode
 * (Sprint 3 Task 4).
 *
 * Suite 2 (3 tests):
 * 1. `--demo` shell launch options and the no-write persistence port leave a
 *    pre-existing `bests.json` byte-identical.
 * 2. A runtime D-toggle demo run leaves `bests.json` byte-identical, while a
 *    subsequent fresh normal run saves normally.
 * 3. Static guard: `src/demo/demoController.ts` imports no persistence/fs/
 *    electron/shell modules, never calls simulation internals directly, uses no
 *    timers or randomness, and routes every command through the dispatcher.
 *
 * Runs headlessly in Vitest's Node environment with an inert `electron` mock
 * and an isolated temp directory; no Electron launch occurs.
 */

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: {
    on: () => undefined,
    whenReady: () => Promise.resolve(),
    getPath: () => '',
    getAppPath: () => '',
    isPackaged: false,
    quit: () => undefined,
    exit: () => undefined,
  },
  BrowserWindow: () => undefined,
  ipcMain: { on: () => undefined },
  Menu: { setApplicationMenu: () => undefined },
  contextBridge: { exposeInMainWorld: () => undefined },
  ipcRenderer: { send: () => undefined, sendSync: () => undefined },
}));

import { createDemoController, parseDemoLaunchOptions } from '../src/demo/demoController.js';
import type { LaunchOptions } from '../src/demo/demoController.js';
import type { Logger } from '../src/logging.js';
import {
  createShellPersistencePort,
  registerShellIpcHandlers,
  SHELL_LAUNCH_OPTIONS_CHANNEL,
} from '../src/main.js';
import type { IpcMainEventLike, IpcMainLike } from '../src/main.js';
import type { ShellBridgeApi } from '../src/preload.js';
import {
  createCommandClient,
  createCommandDispatcher,
  createDemoLifecycleManager,
  createRendererPersistencePort,
} from '../src/renderer.js';
import {
  computeOverlap,
  DEFAULT_SIM_CONFIG,
  isPerfect,
  SIM_TIMESTEP_MS,
} from '../src/simulation/index.js';
import type { PersistedData, Slab } from '../src/simulation/index.js';

/** No-op logger double so tests never write diagnostics. */
const noopLogger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** Initial raw bytes of the seeded player persistence file. */
const SEEDED_BESTS_JSON = '{"version":1,"bestScore":2,"bestCombo":1}';

/** Temp directories created by tests, removed in afterEach. */
const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

/** Create an isolated temp directory containing a seeded `bests.json`. */
function createSeededTempDir(): { dir: string; filePath: string; initialBytes: Buffer } {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'perfect-stack-demo-'));
  tempDirs.push(dir);
  const filePath = path.join(dir, 'bests.json');
  writeFileSync(filePath, SEEDED_BESTS_JSON, 'utf8');
  return { dir, filePath, initialBytes: readFileSync(filePath) };
}

/** In-memory `ipcMain` double that records handlers and emits synchronously. */
function createFakeIpcMain(): {
  ipcMain: IpcMainLike;
  emit: (channel: string, ...args: unknown[]) => unknown;
} {
  const handlers = new Map<string, (event: IpcMainEventLike, ...args: unknown[]) => void>();
  return {
    ipcMain: {
      on(channel, listener) {
        handlers.set(channel, listener);
        return undefined;
      },
    },
    emit: (channel, ...args) => {
      const listener = handlers.get(channel);
      if (listener === undefined) {
        throw new Error(`No handler registered for ${channel}`);
      }
      const event: IpcMainEventLike = { returnValue: undefined };
      listener(event, ...args);
      return event.returnValue;
    },
  };
}

/** Fake preload bridge whose `getLaunchOptions` is required for direct assertions. */
interface FakeShellBridge extends ShellBridgeApi {
  getLaunchOptions(): LaunchOptions;
}

/** Build a fake preload bridge backed by the fake IPC main. */
function createFakeBridge(emit: (channel: string, ...args: unknown[]) => unknown): FakeShellBridge {
  return {
    requestQuit: () => undefined,
    reportMuteChanged: () => undefined,
    loadPersisted: () => emit('shell:persistence-load') as PersistedData,
    savePersisted: (data) => emit('shell:persistence-save', data) === true,
    getLaunchOptions: () => emit(SHELL_LAUNCH_OPTIONS_CHANNEL) as LaunchOptions,
  };
}

/** Return the top slab of a snapshot's tower. */
function topSlab(
  snapshot: ReturnType<ReturnType<typeof createCommandClient>['getSnapshot']>,
): Slab {
  const top = snapshot.tower[snapshot.tower.length - 1];
  if (top === undefined) {
    throw new Error('Expected a non-empty tower');
  }
  return top;
}

/** Return the active slab of a Playing snapshot. */
function activeSlab(
  snapshot: ReturnType<ReturnType<typeof createCommandClient>['getSnapshot']>,
): Slab {
  const active = snapshot.activeSlab;
  if (active === null) {
    throw new Error('Expected an active slab in Playing state');
  }
  return active;
}

/** Strip comments and string-literal contents (mirrors tests/importGraph.test.ts). */
function stripCommentsAndStrings(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/'(?:[^'\\]|\\.)*'/g, "''")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .replace(/`(?:[^`\\]|\\.)*`/g, '``');
}

/** Extract import specifiers and named bindings from stripped source. */
function extractImports(stripped: string): {
  specifiers: string[];
  namedBindings: string[];
  namespaceSpecifiers: string[];
} {
  const specifiers: string[] = [];
  const namedBindings: string[] = [];
  const namespaceSpecifiers: string[] = [];
  const importRe = /import\s+(?:type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g;
  let match: RegExpExecArray | null = importRe.exec(stripped);
  while (match !== null) {
    const clause = match[1] ?? '';
    const specifier = match[2] ?? '';
    specifiers.push(specifier);
    if (/^\*\s+as\s+/.test(clause.trim())) {
      namespaceSpecifiers.push(specifier);
    }
    const named = /\{([\s\S]*?)\}/.exec(clause);
    if (named !== null) {
      for (const part of (named[1] ?? '').split(',')) {
        const cleaned = part.replace(/^\s*type\s+/, '').trim();
        const alias = cleaned.split(/\s+as\s+/)[0]?.trim() ?? '';
        if (alias.length > 0) {
          namedBindings.push(alias);
        }
      }
    }
    match = importRe.exec(stripped);
  }
  return { specifiers, namedBindings, namespaceSpecifiers };
}

describe('demoPersistence', () => {
  it('--demo shell launch options and no-write persistence port leave pre-existing bests.json byte-identical', () => {
    // Arrange
    const { dir, filePath, initialBytes } = createSeededTempDir();
    const launchOptions = parseDemoLaunchOptions(
      ['--demo', '--demo-miss-at=14', '--no-demo-loop'],
      DEFAULT_SIM_CONFIG,
    );
    expect(launchOptions).toEqual({ demo: true, demoMissAt: 14, demoLoop: false });
    const fakeIpc = createFakeIpcMain();
    const persistencePort = createShellPersistencePort(filePath, { noWrite: launchOptions.demo });
    registerShellIpcHandlers({
      ipcMain: fakeIpc.ipcMain,
      persistencePort,
      logger: noopLogger,
      onQuit: () => undefined,
      launchOptions,
    });
    const bridge = createFakeBridge(fakeIpc.emit);
    expect(bridge.getLaunchOptions()).toEqual(launchOptions);
    const rendererPort = createRendererPersistencePort(bridge, noopLogger);
    const dispatcher = createCommandDispatcher({
      seed: 42,
      config: DEFAULT_SIM_CONFIG,
      logger: noopLogger,
      persistencePort: rendererPort,
    });
    const controller = createDemoController({
      client: createCommandClient(dispatcher, 'demo'),
      config: DEFAULT_SIM_CONFIG,
      demoOptions: { missAtLevel: launchOptions.demoMissAt, loop: launchOptions.demoLoop },
    });

    // Act — drive the demo to GameOver
    for (let i = 0; i < 6000; i++) {
      controller.tick();
      if (dispatcher.getSnapshot().state === 'GameOver') {
        break;
      }
      dispatcher.advanceClock(SIM_TIMESTEP_MS);
    }

    // Assert
    const finalSnapshot = dispatcher.getSnapshot();
    expect(finalSnapshot.state).toBe('GameOver');
    expect(finalSnapshot.score).toBeGreaterThanOrEqual(13);
    expect(finalSnapshot.bestCombo).toBeGreaterThanOrEqual(3);
    expect(dispatcher.getBests()).toEqual({ bestScore: 2, bestCombo: 1 });
    expect(Buffer.compare(readFileSync(filePath), initialBytes)).toBe(0);
    expect(readdirSync(dir).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('runtime D-toggle demo run leaves bests.json byte-identical, while a subsequent fresh normal run saves normally', () => {
    // Arrange
    const { filePath, initialBytes } = createSeededTempDir();
    const fakeIpc = createFakeIpcMain();
    const persistencePort = createShellPersistencePort(filePath, { noWrite: false });
    registerShellIpcHandlers({
      ipcMain: fakeIpc.ipcMain,
      persistencePort,
      logger: noopLogger,
      onQuit: () => undefined,
    });
    const bridge = createFakeBridge(fakeIpc.emit);
    const rendererPort = createRendererPersistencePort(bridge, noopLogger);
    const dispatcher = createCommandDispatcher({
      seed: 42,
      config: DEFAULT_SIM_CONFIG,
      logger: noopLogger,
      persistencePort: rendererPort,
    });
    const normalClient = createCommandClient(dispatcher, 'normal');
    const demoManager = createDemoLifecycleManager({
      dispatcher,
      config: DEFAULT_SIM_CONFIG,
      demoOptions: { missAtLevel: 20, loop: false },
      logger: noopLogger,
    });

    // Act — enable demo, drive to a score, then disable mid-run
    demoManager.enable();
    for (let i = 0; i < 4000; i++) {
      const before = dispatcher.getSnapshot().step;
      dispatcher.advanceClock(SIM_TIMESTEP_MS);
      if (dispatcher.getSnapshot().step === before) {
        demoManager.tick();
      }
      const snap = dispatcher.getSnapshot();
      if (snap.state === 'Playing' && snap.score >= 5) {
        break;
      }
    }
    expect(dispatcher.getSnapshot().score).toBeGreaterThanOrEqual(5);
    demoManager.disable();

    // Act — finish the demo-touched run with normal play
    dispatcher.advanceClock(SIM_TIMESTEP_MS);
    let snap = dispatcher.getSnapshot();
    for (
      let i = 0;
      i < 2000 && computeOverlap(topSlab(snap), activeSlab(snap)).overlapWidth > 0;
      i++
    ) {
      dispatcher.advanceClock(SIM_TIMESTEP_MS);
      snap = dispatcher.getSnapshot();
    }
    normalClient.send('place', snap.step);

    // Assert — the demo-touched run never wrote player bests
    expect(dispatcher.getSnapshot().state).toBe('GameOver');
    expect(Buffer.compare(readFileSync(filePath), initialBytes)).toBe(0);
    expect(dispatcher.getBests()).toEqual({ bestScore: 2, bestCombo: 1 });

    // Act — a fresh normal run with three Perfect placements
    normalClient.send('restart', dispatcher.getSnapshot().step);
    for (let placement = 0; placement < 3; placement++) {
      snap = dispatcher.getSnapshot();
      for (
        let i = 0;
        i < 2000 && !isPerfect(topSlab(snap), activeSlab(snap), DEFAULT_SIM_CONFIG);
        i++
      ) {
        dispatcher.advanceClock(SIM_TIMESTEP_MS);
        snap = dispatcher.getSnapshot();
      }
      normalClient.send('place', snap.step);
    }
    // Act — one ordinary off-center slice narrows the 300 px support to a sliver.
    // A complete miss from a full-width support is unreachable on the discrete
    // step grid (the active center never lands exactly on 120 or 600), so the
    // run is ended by slicing the support down and then missing the sliver.
    // The level-4 slab spawns at the far travel bound (600) moving left, so one
    // step after the third Perfect leaves it at the extreme with a ~65 px overlap.
    dispatcher.advanceClock(SIM_TIMESTEP_MS);
    snap = dispatcher.getSnapshot();
    normalClient.send('place', snap.step);
    expect(dispatcher.getSnapshot().state).toBe('Playing');
    expect(topSlab(dispatcher.getSnapshot()).width).toBeLessThan(100);

    // Act — the next slab spawns clear of the sliver, so a complete miss ends the run
    dispatcher.advanceClock(SIM_TIMESTEP_MS);
    snap = dispatcher.getSnapshot();
    expect(computeOverlap(topSlab(snap), activeSlab(snap)).overlapWidth).toBe(0);
    normalClient.send('place', snap.step);

    // Assert — the fresh normal run saved normally
    const finalSnapshot = dispatcher.getSnapshot();
    expect(finalSnapshot.state).toBe('GameOver');
    const saved = JSON.parse(readFileSync(filePath, 'utf8')) as {
      version: number;
      bestScore: number;
      bestCombo: number;
    };
    expect(saved).toEqual({
      version: 1,
      bestScore: finalSnapshot.score,
      bestCombo: finalSnapshot.bestCombo,
    });
    expect(saved.bestScore).toBeGreaterThanOrEqual(3);
    expect(saved.bestCombo).toBeGreaterThanOrEqual(3);
    expect(Buffer.compare(readFileSync(filePath), initialBytes)).not.toBe(0);
  });

  it('static dispatcher-only and no-forced-outcome boundary guard on src/demo/demoController.ts', () => {
    // Arrange
    const source = readFileSync(
      path.join(process.cwd(), 'src', 'demo', 'demoController.ts'),
      'utf8',
    );
    const stripped = stripCommentsAndStrings(source);
    const { specifiers, namedBindings, namespaceSpecifiers } = extractImports(stripped);

    // Assert — no persistence, filesystem, electron, or shell imports
    const forbiddenSpecifierFragments = [
      'persistence',
      'electron',
      'node:fs',
      'node:path',
      'node:crypto',
      '../renderer',
      '../main',
      '../preload',
      '../input',
      '../render/canvas',
    ];
    for (const specifier of specifiers) {
      for (const fragment of forbiddenSpecifierFragments) {
        expect(specifier.includes(fragment)).toBe(false);
      }
    }

    // Assert — no simulation internals or persistence writers imported
    const forbiddenBindings = [
      'createRun',
      'startRun',
      'place',
      'restart',
      'step',
      'simulate',
      'savePersisted',
      'loadPersisted',
      'createPersistencePort',
      'createNoWritePersistencePort',
      'writeFileSync',
    ];
    for (const binding of namedBindings) {
      expect(forbiddenBindings).not.toContain(binding);
    }
    expect(namespaceSpecifiers.filter((s) => s.includes('simulation'))).toEqual([]);

    // Assert — no timers, wall clock, randomness, or performance APIs
    for (const token of ['setTimeout', 'setInterval', 'Date.now', 'Math.random', 'performance']) {
      expect(stripped.includes(token)).toBe(false);
    }

    // Assert — commands flow through the dispatcher client only
    expect(stripped.includes('client.send') || stripped.includes('.send(')).toBe(true);
  });
});
