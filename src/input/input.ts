/**
 * @fileoverview Physical DOM input adapter for the GUI spike.
 *
 * Captures real `SPACE`, primary left-click, and `Escape` events in the spike
 * window and guarantees each physical `SPACE` press and each physical
 * left-click is observed exactly once:
 * - `SPACE` ignores OS key-repeat (`event.repeat`) and uses a `spaceDown`
 *   latch cleared on `keyup` and on window `blur`.
 * - Left-click listens only to `mousedown` with `event.button === 0` (never
 *   both `mousedown` and `click`), ignoring middle/right/auxiliary buttons.
 * - `dispose()` is idempotent and removes every listener.
 */

import type { Logger } from '../logging.js';
import type { SpikeInputKind } from '../spike-bridge.js';

/** Physical input kinds the GUI spike observes. */
export type { SpikeInputKind };

/** One observed physical input with its running 1-based count. */
export interface SpikeInputEvent {
  kind: SpikeInputKind;
  count: number;
  timestampMs: number;
}

/** Dependencies and callbacks for {@link createSpikeInput}. */
export interface SpikeInputOptions {
  /** Window-level target for keyboard and blur events. */
  windowTarget: Window;
  /** Canvas target for primary mouse-button events. */
  canvasTarget: HTMLCanvasElement;
  /** Structured logger for input diagnostics. */
  logger: Logger;
  /** Called once per observed physical input. */
  onInput: (event: SpikeInputEvent) => void;
  /** Called when the user requests a clean quit (Escape). */
  onQuit: () => void;
}

/** Handle returned by {@link createSpikeInput}. */
export interface SpikeInputHandle {
  /** Remove all listeners. Safe to call more than once. */
  dispose: () => void;
  /** Current observation counts per input kind. */
  getCounts: () => { space: number; leftClick: number };
}

/**
 * Attach physical input listeners for the GUI spike.
 *
 * @param options Targets, logger and callbacks.
 * @returns A handle exposing `dispose()` and `getCounts()`.
 */
export function createSpikeInput(options: SpikeInputOptions): SpikeInputHandle {
  let spaceCount = 0;
  let leftClickCount = 0;
  let spaceDown = false;
  let disposed = false;

  const isSpaceEvent = (event: KeyboardEvent): boolean =>
    event.code === 'Space' || event.key === ' ';

  const handleKeyDown = (event: KeyboardEvent): void => {
    if (disposed) {
      return;
    }

    if (event.code === 'Escape' && !event.repeat) {
      event.preventDefault();
      options.logger.info({ event: 'spike-quit-input', key: 'Escape' });
      options.onQuit();
      return;
    }

    if (isSpaceEvent(event)) {
      // Suppress page scroll and default button activation for SPACE.
      event.preventDefault();
      if (event.repeat || spaceDown) {
        return;
      }
      spaceDown = true;
      spaceCount += 1;
      const payload: SpikeInputEvent = {
        kind: 'space',
        count: spaceCount,
        timestampMs: event.timeStamp,
      };
      options.logger.info({ event: 'spike-input-observed', kind: 'space', count: spaceCount });
      options.onInput(payload);
    }
  };

  const handleKeyUp = (event: KeyboardEvent): void => {
    if (isSpaceEvent(event)) {
      spaceDown = false;
    }
  };

  const handleWindowBlur = (): void => {
    // Reset the latch if focus leaves the window while SPACE is held.
    spaceDown = false;
  };

  const handleMouseDown = (event: MouseEvent): void => {
    if (disposed) {
      return;
    }
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    leftClickCount += 1;
    const payload: SpikeInputEvent = {
      kind: 'left-click',
      count: leftClickCount,
      timestampMs: event.timeStamp,
    };
    options.logger.info({
      event: 'spike-input-observed',
      kind: 'left-click',
      count: leftClickCount,
    });
    options.onInput(payload);
  };

  options.windowTarget.addEventListener('keydown', handleKeyDown);
  options.windowTarget.addEventListener('keyup', handleKeyUp);
  options.windowTarget.addEventListener('blur', handleWindowBlur);
  options.canvasTarget.addEventListener('mousedown', handleMouseDown);

  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    options.windowTarget.removeEventListener('keydown', handleKeyDown);
    options.windowTarget.removeEventListener('keyup', handleKeyUp);
    options.windowTarget.removeEventListener('blur', handleWindowBlur);
    options.canvasTarget.removeEventListener('mousedown', handleMouseDown);
  };

  const getCounts = (): { space: number; leftClick: number } => ({
    space: spaceCount,
    leftClick: leftClickCount,
  });

  return { dispose, getCounts };
}
