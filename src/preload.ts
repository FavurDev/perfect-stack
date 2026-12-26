/**
 * @fileoverview Sandboxed Electron preload script exposing the narrow
 * `window.shellBridge` API (ADR-011) without granting the renderer Node.js or
 * raw `ipcRenderer` access.
 *
 * IMPLEMENTATION DECISION: the IPC channel names are inlined as literals here
 * instead of imported from a shared module. Rationale: a sandboxed preload
 * (`sandbox: true`) can only `require('electron')` and a small set of Node
 * built-ins, so a runtime `require('./spike-bridge.js')` throws and the bridge
 * is never exposed. Alternatives: disabling the sandbox (rejected: weakens
 * isolation) or bundling the preload (rejected: adds a second bundler step for
 * a few string constants).
 *
 * Persistence crosses the bridge synchronously (`ipcRenderer.sendSync`) so the
 * renderer's first Title frame can display loaded bests without async flicker
 * (ADR-002, ADR-006). The `PersistedData` import is type-only and erased at
 * compile time, so no runtime local `require` is emitted.
 */

import { contextBridge, ipcRenderer } from 'electron';

import type { LaunchOptions } from './demo/demoController.js';
import type { PersistedData } from './simulation/index.js';

/** Must match `SHELL_QUIT_CHANNEL` in `src/main.ts` and `src/spike-bridge.ts`. */
const SHELL_QUIT_CHANNEL = 'shell:quit';
/** Must match `SHELL_MUTE_CHANNEL` in `src/main.ts`. */
const SHELL_MUTE_CHANNEL = 'shell:mute-changed';
/** Must match `SHELL_PERSISTENCE_LOAD_CHANNEL` in `src/main.ts`. */
const SHELL_PERSISTENCE_LOAD_CHANNEL = 'shell:persistence-load';
/** Must match `SHELL_PERSISTENCE_SAVE_CHANNEL` in `src/main.ts`. */
const SHELL_PERSISTENCE_SAVE_CHANNEL = 'shell:persistence-save';
/** Must match `SHELL_LAUNCH_OPTIONS_CHANNEL` in `src/main.ts`. */
const SHELL_LAUNCH_OPTIONS_CHANNEL = 'shell:launch-options';

/** Default demo miss level (matches `DEFAULT_DEMO_MISS_AT_LEVEL`). */
const DEFAULT_DEMO_MISS_AT_LEVEL = 20;

/** Safe default launch options returned when the shell reply is invalid. */
const DEFAULT_LAUNCH_OPTIONS: LaunchOptions = Object.freeze({
  demo: false,
  demoMissAt: DEFAULT_DEMO_MISS_AT_LEVEL,
  demoLoop: false,
});

/** Schema version accepted by the persistence bridge (matches `PERSISTENCE_SCHEMA_VERSION`). */
const PERSISTENCE_SCHEMA_VERSION = 1;

/** Narrow shell bridge exposed to the renderer on `window.shellBridge`. */
export interface ShellBridgeApi {
  /** Ask the main process to quit the application. */
  requestQuit(): void;
  /** Notify the main process that the mute state changed. */
  reportMuteChanged(muted: boolean): void;
  /**
   * Synchronously load persisted bests from the main process.
   *
   * @returns Validated persisted bests, or zero defaults when the reply is
   *   missing or malformed.
   */
  loadPersisted(): PersistedData;
  /**
   * Synchronously persist bests through the main process.
   *
   * @param data Bests to persist.
   * @returns `true` only when the main process confirmed the atomic write.
   */
  savePersisted(data: PersistedData): boolean;
  /**
   * Synchronously read the parsed demo launch options from the main process.
   *
   * Optional so pre-existing bridge doubles that predate Demo Mode remain
   * structurally compatible; the renderer falls back to safe defaults when the
   * method is absent.
   *
   * @returns Validated launch options, or safe defaults when the reply is
   *   missing or malformed.
   */
  getLaunchOptions?(): LaunchOptions;
}

declare global {
  interface Window {
    /** Narrow shell bridge injected by the sandboxed preload script. */
    shellBridge?: ShellBridgeApi;
  }
}

/** Return `true` when `value` is a finite non-negative integer. */
function isNonNegativeInteger(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * Validate an untrusted `sendSync` reply against the schema-v1 contract.
 *
 * Inlined here (rather than imported) because the sandboxed preload cannot load
 * local modules at runtime.
 *
 * @param value Raw reply from `ipcRenderer.sendSync`.
 * @returns `true` when `value` is a schema-v1 record with finite non-negative
 *   integer `bestScore` and `bestCombo` fields.
 */
function isValidPersistedReply(value: unknown): value is PersistedData {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  if (record['version'] !== PERSISTENCE_SCHEMA_VERSION) {
    return false;
  }
  if (!isNonNegativeInteger(record['bestScore'])) {
    return false;
  }
  if (!isNonNegativeInteger(record['bestCombo'])) {
    return false;
  }
  return true;
}

/**
 * Validate an untrusted launch-options reply from the main process.
 *
 * @param value Raw reply from `ipcRenderer.sendSync`.
 * @returns `true` when `value` carries boolean `demo`/`demoLoop` and a positive
 *   integer `demoMissAt`.
 */
function isValidLaunchOptionsReply(value: unknown): value is LaunchOptions {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  if (typeof record['demo'] !== 'boolean') {
    return false;
  }
  if (typeof record['demoLoop'] !== 'boolean') {
    return false;
  }
  const demoMissAt = record['demoMissAt'];
  return typeof demoMissAt === 'number' && Number.isInteger(demoMissAt) && demoMissAt >= 1;
}

const shellBridge: ShellBridgeApi = {
  requestQuit(): void {
    ipcRenderer.send(SHELL_QUIT_CHANNEL);
  },
  reportMuteChanged(muted: boolean): void {
    ipcRenderer.send(SHELL_MUTE_CHANNEL, { muted });
  },
  loadPersisted(): PersistedData {
    const rawResult: unknown = ipcRenderer.sendSync(SHELL_PERSISTENCE_LOAD_CHANNEL);
    if (isValidPersistedReply(rawResult)) {
      return {
        version: rawResult.version,
        bestScore: rawResult.bestScore,
        bestCombo: rawResult.bestCombo,
      };
    }
    return { version: PERSISTENCE_SCHEMA_VERSION, bestScore: 0, bestCombo: 0 };
  },
  savePersisted(data: PersistedData): boolean {
    const rawResult: unknown = ipcRenderer.sendSync(SHELL_PERSISTENCE_SAVE_CHANNEL, data);
    return rawResult === true;
  },
  getLaunchOptions(): LaunchOptions {
    const rawResult: unknown = ipcRenderer.sendSync(SHELL_LAUNCH_OPTIONS_CHANNEL);
    if (isValidLaunchOptionsReply(rawResult)) {
      return {
        demo: rawResult.demo,
        demoMissAt: rawResult.demoMissAt,
        demoLoop: rawResult.demoLoop,
      };
    }
    return { ...DEFAULT_LAUNCH_OPTIONS };
  },
};

contextBridge.exposeInMainWorld('shellBridge', shellBridge);
