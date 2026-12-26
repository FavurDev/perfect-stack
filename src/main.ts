/**
 * @fileoverview Electron main-process entry for Perfect Stack.
 *
 * Owns the application lifecycle, the exact 720x960 non-resizable
 * `BrowserWindow` titled `Favur - Perfect Stack`, the narrow shell IPC handlers
 * for the preload bridge (`shell:quit`, `shell:mute-changed`,
 * `shell:persistence-load`, `shell:persistence-save`), per-user best-score
 * persistence at `<userData>/bests.json`, structured Pino diagnostics, and
 * WIN-001 fail-fast startup handling (ADR-003, ADR-005, ADR-006, ADR-011,
 * ADR-012).
 *
 * The composition helpers (`resolvePersistencePath`, `createShellPersistencePort`,
 * `registerShellIpcHandlers`) are exported and typed against narrow structural
 * seams so headless Node integration tests can exercise the exact production
 * validation and PER-001 failure absorption without launching Electron. The
 * Electron auto-bootstrap is guarded behind `process.versions.electron` so
 * importing this module in Vitest never opens a window.
 */

import path from 'node:path';

import { app, BrowserWindow, ipcMain, Menu } from 'electron';
import pino from 'pino';

import { DEFAULT_DEMO_MISS_AT_LEVEL, parseDemoLaunchOptions } from './demo/demoController.js';
import type { LaunchOptions } from './demo/demoController.js';
import type { Logger } from './logging.js';
import {
  createNoWritePersistencePort,
  createPersistencePort,
  createZeroPersistedData,
  DEFAULT_PERSISTENCE_FS,
  isValidPersistedData,
} from './persistence/bestScore.js';
import type { PersistenceFs, PersistencePort } from './persistence/bestScore.js';
import { DEFAULT_SIM_CONFIG, InvalidConfigError } from './simulation/index.js';
import { SHELL_QUIT_CHANNEL } from './spike-bridge.js';

/** Exact window title required by SOW-REQ-001. */
export const WINDOW_TITLE = 'Favur - Perfect Stack';
/** Exact logical drawable width in pixels. */
export const WINDOW_WIDTH_PX = 720;
/** Exact logical drawable height in pixels. */
export const WINDOW_HEIGHT_PX = 960;
/** Background color matching the spike canvas so no white flash appears. */
export const SPIKE_BG_COLOR = '#0B1026';

/** File name of the per-user bests record inside Electron's `userData` directory. */
export const PERSISTENCE_FILE_NAME = 'bests.json';

/** Must match `SHELL_MUTE_CHANNEL` in `src/preload.ts`. */
export const SHELL_MUTE_CHANNEL = 'shell:mute-changed';
/** Must match `SHELL_PERSISTENCE_LOAD_CHANNEL` in `src/preload.ts`. */
export const SHELL_PERSISTENCE_LOAD_CHANNEL = 'shell:persistence-load';
/** Must match `SHELL_PERSISTENCE_SAVE_CHANNEL` in `src/preload.ts`. */
export const SHELL_PERSISTENCE_SAVE_CHANNEL = 'shell:persistence-save';
/** Must match `SHELL_LAUNCH_OPTIONS_CHANNEL` in `src/preload.ts`. */
export const SHELL_LAUNCH_OPTIONS_CHANNEL = 'shell:launch-options';

/** Default launch options used when no demo flags were supplied. */
const DEFAULT_LAUNCH_OPTIONS: LaunchOptions = Object.freeze({
  demo: false,
  demoMissAt: DEFAULT_DEMO_MISS_AT_LEVEL,
  demoLoop: false,
});

/**
 * Window/display initialization failure (WIN-001).
 *
 * Thrown when the `BrowserWindow` cannot be constructed or the renderer bundle
 * cannot be loaded; the startup path logs it and exits non-zero so the app
 * never hangs silently.
 */
export class WindowInitError extends Error {
  readonly code = 'WIN-001';

  constructor(message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'WindowInitError';
  }
}

const pinoLogger = pino({ name: 'perfect-stack-main' });

const logger: Logger = {
  debug: (context, message) => {
    pinoLogger.debug(context, message);
  },
  info: (context, message) => {
    pinoLogger.info(context, message);
  },
  warn: (context, message) => {
    pinoLogger.warn(context, message);
  },
  error: (context, message) => {
    pinoLogger.error(context, message);
  },
};

/** Validated shape of a `shell:mute-changed` IPC payload. */
interface MutePayload {
  muted: boolean;
}

/**
 * Validate an untrusted mute-notification IPC payload from the renderer.
 *
 * @param payload Raw value received on the IPC channel.
 * @returns True when the payload is a non-null object with a boolean `muted` field.
 */
export function isValidMutePayload(payload: unknown): payload is MutePayload {
  if (typeof payload !== 'object' || payload === null) {
    return false;
  }
  const record = payload as Record<string, unknown>;
  return typeof record['muted'] === 'boolean';
}

/**
 * Narrow structural view of an Electron `IpcMainEvent` used by the synchronous
 * persistence handlers (`event.returnValue` carries the `sendSync` reply).
 */
export interface IpcMainEventLike {
  returnValue: unknown;
}

/**
 * Narrow structural view of Electron's `ipcMain` registration surface.
 *
 * Enables headless integration tests to register and emit the exact production
 * handlers through an in-memory double.
 */
export interface IpcMainLike {
  on(channel: string, listener: (event: IpcMainEventLike, ...args: unknown[]) => void): unknown;
}

/** Collaborators required to register the narrow shell IPC handlers. */
export interface ShellIpcDependencies {
  readonly ipcMain: IpcMainLike;
  readonly persistencePort: PersistencePort;
  readonly logger: Logger;
  readonly onQuit: () => void;
  /** Parsed demo launch options exposed to the renderer over IPC. */
  readonly launchOptions?: LaunchOptions;
}

/** Options selecting the persistence port flavour and filesystem seam. */
export interface ShellPersistencePortOptions {
  readonly noWrite?: boolean;
  readonly fsOps?: PersistenceFs;
}

/**
 * Resolve the per-user persistence file path from Electron's `userData` dir.
 *
 * Never resolves against `process.cwd()`, `release/`, or the install directory.
 * A blank or whitespace-only directory yields `''`, which the persistence store
 * safely absorbs as zero defaults (load) or `false` (save).
 *
 * @param userDataDir Directory returned by `app.getPath('userData')`.
 * @returns `<userDataDir>/bests.json`, or `''` when `userDataDir` is blank.
 */
export function resolvePersistencePath(userDataDir: string): string {
  const trimmed = userDataDir.trim();
  if (trimmed.length === 0) {
    return '';
  }
  return path.join(trimmed, PERSISTENCE_FILE_NAME);
}

/**
 * Create the shell persistence port bound to an injected per-user file path.
 *
 * @param filePath Injected persistence file path.
 * @param options Optional port flavour (`noWrite` for Demo Mode isolation) and
 *   filesystem seam (defaults to `DEFAULT_PERSISTENCE_FS`).
 * @returns A normal read/write port, or a read-only no-write port when
 *   `noWrite` is true.
 */
export function createShellPersistencePort(
  filePath: string,
  options?: ShellPersistencePortOptions,
): PersistencePort {
  const noWrite = options?.noWrite ?? false;
  const fsOps = options?.fsOps ?? DEFAULT_PERSISTENCE_FS;
  return noWrite
    ? createNoWritePersistencePort(filePath, fsOps)
    : createPersistencePort(filePath, fsOps);
}

/**
 * Register the narrow shell IPC handlers used by the preload bridge.
 *
 * Registers `shell:quit`, `shell:mute-changed`, `shell:persistence-load`, and
 * `shell:persistence-save`. Persistence load/save failures are absorbed and
 * reported through at most one `PER-001` warning per operation type per
 * registration; malformed save payloads are rejected with `false` before the
 * persistence port is touched.
 *
 * @param deps Injectable IPC main, persistence port, logger, and quit callback.
 */
export function registerShellIpcHandlers(deps: ShellIpcDependencies): void {
  let loadWarningEmitted = false;
  let saveWarningEmitted = false;
  const resolvedLaunchOptions: LaunchOptions = deps.launchOptions ?? DEFAULT_LAUNCH_OPTIONS;

  deps.ipcMain.on(SHELL_LAUNCH_OPTIONS_CHANNEL, (event: IpcMainEventLike) => {
    event.returnValue = {
      demo: resolvedLaunchOptions.demo,
      demoMissAt: resolvedLaunchOptions.demoMissAt,
      demoLoop: resolvedLaunchOptions.demoLoop,
    };
  });

  deps.ipcMain.on(SHELL_QUIT_CHANNEL, () => {
    deps.logger.info({ event: 'shell-quit-requested' });
    deps.onQuit();
  });

  deps.ipcMain.on(SHELL_MUTE_CHANNEL, (_event: IpcMainEventLike, payload: unknown) => {
    if (!isValidMutePayload(payload)) {
      deps.logger.warn({ event: 'ipc-invalid-payload', channel: SHELL_MUTE_CHANNEL });
      return;
    }
    deps.logger.info({ event: 'shell-mute-changed', muted: payload.muted });
  });

  deps.ipcMain.on(SHELL_PERSISTENCE_LOAD_CHANNEL, (event: IpcMainEventLike) => {
    try {
      const loaded = deps.persistencePort.load();
      if (isValidPersistedData(loaded)) {
        event.returnValue = {
          version: loaded.version,
          bestScore: loaded.bestScore,
          bestCombo: loaded.bestCombo,
        };
        return;
      }
      if (!loadWarningEmitted) {
        loadWarningEmitted = true;
        deps.logger.warn({
          code: 'PER-001',
          event: 'persistence-load-invalid',
          pathCategory: 'userData',
        });
      }
      event.returnValue = createZeroPersistedData();
    } catch (error: unknown) {
      if (!loadWarningEmitted) {
        loadWarningEmitted = true;
        deps.logger.warn({
          code: 'PER-001',
          event: 'persistence-load-failed',
          pathCategory: 'userData',
          errorName: error instanceof Error ? error.name : 'Error',
        });
      }
      event.returnValue = createZeroPersistedData();
    }
  });

  deps.ipcMain.on(SHELL_PERSISTENCE_SAVE_CHANNEL, (event: IpcMainEventLike, payload: unknown) => {
    if (!isValidPersistedData(payload)) {
      deps.logger.warn({ event: 'ipc-invalid-payload', channel: SHELL_PERSISTENCE_SAVE_CHANNEL });
      event.returnValue = false;
      return;
    }
    try {
      const saved = deps.persistencePort.save(payload);
      if (!saved && !saveWarningEmitted) {
        saveWarningEmitted = true;
        deps.logger.warn({
          code: 'PER-001',
          event: 'persistence-save-failed',
          pathCategory: 'userData',
        });
      }
      event.returnValue = saved;
    } catch (error: unknown) {
      if (!saveWarningEmitted) {
        saveWarningEmitted = true;
        deps.logger.warn({
          code: 'PER-001',
          event: 'persistence-save-failed',
          pathCategory: 'userData',
          errorName: error instanceof Error ? error.name : 'Error',
        });
      }
      event.returnValue = false;
    }
  });
}

/**
 * Create the exact-contract spike window and load the static renderer bundle.
 *
 * @returns The created window once `loadFile` has resolved.
 * @throws WindowInitError If window construction or renderer loading fails.
 */
export async function createMainWindow(): Promise<BrowserWindow> {
  try {
    // Without a null application menu, Electron's default Windows menu bar
    // consumes ~20 px of vertical content height and breaks the 720x960 contract.
    Menu.setApplicationMenu(null);

    const preloadPath = path.join(__dirname, 'preload.js');
    const rendererHtmlPath = path.join(__dirname, 'renderer', 'index.html');

    const win = new BrowserWindow({
      title: WINDOW_TITLE,
      width: WINDOW_WIDTH_PX,
      height: WINDOW_HEIGHT_PX,
      useContentSize: true,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      autoHideMenuBar: true,
      backgroundColor: SPIKE_BG_COLOR,
      show: false,
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    win.setMenuBarVisibility(false);

    // IMPLEMENTATION DECISION: re-assert the exact content size after hiding the
    // menu bar. Rationale: on Windows, `setMenuBarVisibility(false)` on a
    // `useContentSize: true` window grows the content area by the removed menu
    // bar height (observed `getContentSize()` = [720, 962] instead of [720, 960];
    // Electron issue #28777). Setting the content size explicitly restores the
    // exact 720x960 drawable contract. Alternatives: omit the call (rejected:
    // the blueprint requires it and it guards against a late menu bar).
    win.setContentSize(WINDOW_WIDTH_PX, WINDOW_HEIGHT_PX);

    // Lock the title so Chromium can never mutate it away from WINDOW_TITLE.
    win.on('page-title-updated', (event) => {
      event.preventDefault();
    });

    win.once('ready-to-show', () => {
      win.show();
      const [contentWidth, contentHeight] = win.getContentSize();
      logger.info({
        event: 'window-ready',
        title: win.getTitle(),
        contentWidth,
        contentHeight,
        resizable: win.isResizable(),
        packaged: app.isPackaged,
      });
    });

    win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
      logger.error({
        code: 'WIN-001',
        event: 'renderer-load-failed',
        errorCode,
        errorDescription,
        validatedURL,
      });
    });

    await win.loadFile(rendererHtmlPath);
    return win;
  } catch (error) {
    const wrapped = new WindowInitError('Failed to initialize Perfect Stack window', error);
    logger.error({
      code: 'WIN-001',
      event: 'window-init-failed',
      message: wrapped.message,
      errorName: wrapped.name,
    });
    throw wrapped;
  }
}

/**
 * Parse demo launch flags, exiting the process with code 1 on invalid flags.
 *
 * @returns Parsed launch options, or `null` when startup already exited.
 */
function resolveLaunchOptionsOrExit(): LaunchOptions | null {
  try {
    return parseDemoLaunchOptions(process.argv, DEFAULT_SIM_CONFIG);
  } catch (error: unknown) {
    if (error instanceof InvalidConfigError) {
      logger.error({
        event: 'invalid-launch-options',
        parameter: error.parameter,
        value: error.value,
        detail: error.message,
      });
      process.stderr.write(`${error.message}\n`);
      app.exit(1);
      return null;
    }
    throw error;
  }
}

// Guard Electron auto-bootstrap so headless Node Vitest imports of this module
// never touch Electron's lifecycle or open a window. `@types/node` types every
// `process.versions` entry as `string`, so test key presence instead of
// comparing a value the compiler believes is always defined.
function bootstrapElectronApp(): void {
  app.on('window-all-closed', () => {
    app.quit();
  });

  // Parse demo launch flags before any window or run begins; invalid flags exit
  // non-zero with a typed InvalidConfigError diagnostic (QAC-3.1000017).
  const launchOptions = resolveLaunchOptionsOrExit();
  if (launchOptions === null) {
    return;
  }

  void app
    .whenReady()
    .then(async () => {
      // Resolve the per-user path only after `whenReady()` so any
      // `--user-data-dir` launch flag is reflected before the renderer loads.
      const userDataDir = app.getPath('userData');
      const persistencePath = resolvePersistencePath(userDataDir);
      // Demo launches inject the no-write persistence port so bests.json is
      // never modified by autonomous play (ADR-008).
      const persistencePort = createShellPersistencePort(persistencePath, {
        noWrite: launchOptions.demo,
      });
      registerShellIpcHandlers({
        ipcMain,
        persistencePort,
        logger,
        onQuit: () => {
          app.quit();
        },
        launchOptions,
      });
      logger.info({
        event: 'main-ready',
        title: WINDOW_TITLE,
        appPath: app.getAppPath(),
        persistencePathCategory: 'userData',
      });
      await createMainWindow();
    })
    .catch((error: unknown) => {
      logger.error({ code: 'WIN-001', event: 'startup-fatal', error: String(error) });
      app.exit(1);
    });
}

if (Object.hasOwn(process.versions, 'electron')) {
  bootstrapElectronApp();
}
