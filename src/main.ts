/**
 * @fileoverview Electron main-process entry for the Perfect Stack GUI spike.
 *
 * Owns the application lifecycle, the exact 720x960 non-resizable
 * `BrowserWindow` titled `Favur - Perfect Stack`, the narrow IPC handlers for
 * the preload bridge, structured Pino diagnostics, and WIN-001 fail-fast
 * startup handling (ADR-003, ADR-005, ADR-011, ADR-012).
 */

import path from 'node:path';

import { app, BrowserWindow, ipcMain, Menu } from 'electron';
import pino from 'pino';

import type { Logger } from './logging.js';
import { SHELL_QUIT_CHANNEL, SPIKE_INPUT_CHANNEL, type SpikeInputKind } from './spike-bridge.js';

/** Exact window title required by SOW-REQ-001. */
export const WINDOW_TITLE = 'Favur - Perfect Stack';
/** Exact logical drawable width in pixels. */
export const WINDOW_WIDTH_PX = 720;
/** Exact logical drawable height in pixels. */
export const WINDOW_HEIGHT_PX = 960;
/** Background color matching the spike canvas so no white flash appears. */
export const SPIKE_BG_COLOR = '#0B1026';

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

/** Validated shape of a `spike:input-observed` IPC payload. */
interface SpikeInputPayload {
  kind: SpikeInputKind;
  count: number;
}

/**
 * Validate an untrusted IPC payload from the renderer.
 *
 * @param payload Raw value received on the IPC channel.
 * @returns True when the payload has a known kind and a finite positive integer count.
 */
function isValidSpikeInputPayload(payload: unknown): payload is SpikeInputPayload {
  if (typeof payload !== 'object' || payload === null) {
    return false;
  }
  const record = payload as Record<string, unknown>;
  const kind = record['kind'];
  const count = record['count'];
  const kindValid = kind === 'space' || kind === 'left-click';
  const countValid = typeof count === 'number' && Number.isInteger(count) && count > 0;
  return kindValid && countValid;
}

/** Register the narrow IPC handlers used by the preload bridge. */
function registerIpcHandlers(): void {
  ipcMain.on(SPIKE_INPUT_CHANNEL, (_event, payload: unknown) => {
    if (!isValidSpikeInputPayload(payload)) {
      logger.warn({ event: 'ipc-invalid-payload', channel: SPIKE_INPUT_CHANNEL });
      return;
    }
    logger.info({ event: 'spike-input-observed', kind: payload.kind, count: payload.count });
  });

  ipcMain.on(SHELL_QUIT_CHANNEL, () => {
    logger.info({ event: 'shell-quit-requested' });
    app.quit();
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

app.on('window-all-closed', () => {
  app.quit();
});

registerIpcHandlers();

void app
  .whenReady()
  .then(async () => {
    logger.info({ event: 'main-ready', title: WINDOW_TITLE, appPath: app.getAppPath() });
    await createMainWindow();
  })
  .catch((error: unknown) => {
    logger.error({ code: 'WIN-001', event: 'startup-fatal', error: String(error) });
    app.exit(1);
  });
