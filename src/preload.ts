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

import type { PersistedData } from './simulation/index.js';

/** Must match `SHELL_QUIT_CHANNEL` in `src/main.ts` and `src/spike-bridge.ts`. */
const SHELL_QUIT_CHANNEL = 'shell:quit';
/** Must match `SHELL_MUTE_CHANNEL` in `src/main.ts`. */
const SHELL_MUTE_CHANNEL = 'shell:mute-changed';
/** Must match `SHELL_PERSISTENCE_LOAD_CHANNEL` in `src/main.ts`. */
const SHELL_PERSISTENCE_LOAD_CHANNEL = 'shell:persistence-load';
/** Must match `SHELL_PERSISTENCE_SAVE_CHANNEL` in `src/main.ts`. */
const SHELL_PERSISTENCE_SAVE_CHANNEL = 'shell:persistence-save';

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
};

contextBridge.exposeInMainWorld('shellBridge', shellBridge);
