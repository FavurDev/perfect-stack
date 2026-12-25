/**
 * @fileoverview Sandboxed Electron preload script for the GUI spike.
 *
 * Exposes a narrow `window.spikeBridge` API (ADR-011) without granting the
 * renderer Node.js or raw `ipcRenderer` access.
 *
 * IMPLEMENTATION DECISION: the IPC channel names are inlined as literals here
 * instead of imported from `./spike-bridge.js`. Rationale: a sandboxed preload
 * (`sandbox: true`) can only `require('electron')` and a small set of Node
 * built-ins, so a runtime `require('./spike-bridge.js')` throws and the bridge
 * is never exposed. The type-only import is erased at compile time and keeps
 * the API shape checked against the shared contract. Alternatives: disabling
 * the sandbox (rejected: weakens isolation) or bundling the preload (rejected:
 * adds a second bundler step for two string constants).
 */

import { contextBridge, ipcRenderer } from 'electron';

import type { SpikeBridgeApi } from './spike-bridge.js';

/** Must match `SPIKE_INPUT_CHANNEL` in `src/spike-bridge.ts`. */
const SPIKE_INPUT_CHANNEL = 'spike:input-observed';
/** Must match `SHELL_QUIT_CHANNEL` in `src/spike-bridge.ts`. */
const SHELL_QUIT_CHANNEL = 'shell:quit';

const spikeBridge: SpikeBridgeApi = {
  reportSpikeInput(kind, count): void {
    ipcRenderer.send(SPIKE_INPUT_CHANNEL, { kind, count });
  },
  requestQuit(): void {
    ipcRenderer.send(SHELL_QUIT_CHANNEL);
  },
};

contextBridge.exposeInMainWorld('spikeBridge', spikeBridge);
