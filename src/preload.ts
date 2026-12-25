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
 * two string constants).
 */

import { contextBridge, ipcRenderer } from 'electron';

/** Must match `SHELL_QUIT_CHANNEL` in `src/main.ts` and `src/spike-bridge.ts`. */
const SHELL_QUIT_CHANNEL = 'shell:quit';
/** Must match `SHELL_MUTE_CHANNEL` in `src/main.ts`. */
const SHELL_MUTE_CHANNEL = 'shell:mute-changed';

/** Narrow shell bridge exposed to the renderer on `window.shellBridge`. */
export interface ShellBridgeApi {
  /** Ask the main process to quit the application. */
  requestQuit(): void;
  /** Notify the main process that the mute state changed. */
  reportMuteChanged(muted: boolean): void;
}

declare global {
  interface Window {
    /** Narrow shell bridge injected by the sandboxed preload script. */
    shellBridge?: ShellBridgeApi;
  }
}

const shellBridge: ShellBridgeApi = {
  requestQuit(): void {
    ipcRenderer.send(SHELL_QUIT_CHANNEL);
  },
  reportMuteChanged(muted: boolean): void {
    ipcRenderer.send(SHELL_MUTE_CHANNEL, { muted });
  },
};

contextBridge.exposeInMainWorld('shellBridge', shellBridge);
