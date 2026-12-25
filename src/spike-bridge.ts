/**
 * @fileoverview Shared contract for the GUI spike preload bridge.
 *
 * The preload script runs with `contextIsolation: true` and `sandbox: true`,
 * where only `electron` and a small set of Node built-ins are available at
 * runtime. This module therefore contains types and string constants only and
 * has no runtime imports, so both the preload script and the renderer bundle
 * can share the exact channel names and API shape.
 */

/** IPC channel carrying one observed spike input from renderer to main. */
export const SPIKE_INPUT_CHANNEL = 'spike:input-observed';

/** IPC channel requesting a clean application quit (Escape key). */
export const SHELL_QUIT_CHANNEL = 'shell:quit';

/** Physical input kinds the GUI spike observes. */
export type SpikeInputKind = 'space' | 'left-click';

/** Narrow API exposed to the renderer as `window.spikeBridge`. */
export interface SpikeBridgeApi {
  /**
   * Report one observed physical input to the main process for diagnostics.
   *
   * @param kind Which physical input was observed.
   * @param count Running observation count for that input kind (1-based).
   */
  reportSpikeInput(kind: SpikeInputKind, count: number): void;
  /** Ask the main process to quit the application cleanly. */
  requestQuit(): void;
}

declare global {
  interface Window {
    /** Present only when the Electron preload script has run. */
    spikeBridge?: SpikeBridgeApi;
  }
}
