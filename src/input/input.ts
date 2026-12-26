/**
 * @fileoverview Physical input adapter mapping keyboard and primary mouse events
 * to documented `GameCommand` values.
 *
 * Mapping (Milestone 2):
 * - `SPACE` emits `'start'` on `'Title'` and `'place'` otherwise.
 * - Primary left-click (`mousedown` with `button === 0` only) emits `'start'` on
 *   `'Title'` and `'place'` otherwise.
 * - `R` emits `'restart'`, `M` emits `'toggleMute'`, `Escape` emits `'quit'`.
 * - Every other key (including `D`, `Enter`, arrows) is ignored in this milestone.
 *
 * One physical action produces at most one command: OS key-repeat
 * (`event.repeat`) and a per-key hold latch (cleared on `keyup` and window
 * `blur`) suppress duplicates, and mouse input listens only to `mousedown`
 * (never `click`). `dispose()` is idempotent and removes every listener.
 *
 * The adapter depends on narrow structural event-target interfaces rather than
 * DOM globals, so it runs headlessly in Vitest's Node environment and accepts
 * the real `Window`/`HTMLCanvasElement` in Electron without casts.
 */

import type { Logger } from '../logging.js';
import type { GameCommand, GameState } from '../simulation/index.js';

/**
 * Minimal structural keyboard event consumed by the adapter.
 *
 * `preventDefault` is a function-typed property (not a method declaration) so
 * callers and tests can pass or spy on it as a standalone function reference.
 */
export interface KeyEventLike {
  readonly code: string;
  readonly key: string;
  readonly repeat: boolean;
  readonly preventDefault: () => void;
}

/** Minimal structural mouse event consumed by the adapter. */
export interface MouseEventLike {
  readonly button: number;
  readonly preventDefault: () => void;
}

/**
 * Structural listener signature. `never` is the bottom type, so any concrete
 * handler `(event: KeyEventLike) => void` is assignable here, and real DOM
 * targets (`addEventListener(type: string, listener: (event: never) => void)`)
 * as well as in-memory fakes satisfy the interface without casts.
 */
type EventListenerLike = (event: never) => void;

/** Structural keyboard/blur event target (satisfied by `Window`). */
export interface KeyEventTarget {
  addEventListener(type: string, listener: EventListenerLike): void;
  removeEventListener(type: string, listener: EventListenerLike): void;
}

/** Structural pointer event target (satisfied by `HTMLCanvasElement`). */
export interface PointerEventTarget {
  addEventListener(type: string, listener: EventListenerLike): void;
  removeEventListener(type: string, listener: EventListenerLike): void;
}

/** Dependencies and callbacks for {@link createInputAdapter}. */
export interface InputAdapterOptions {
  /** Window-level target for keyboard and blur events. */
  readonly windowTarget: KeyEventTarget;
  /** Canvas target for primary mouse-button events. */
  readonly canvasTarget: PointerEventTarget;
  /** Structured logger for input diagnostics. */
  readonly logger: Logger;
  /** Read the current authoritative game state to resolve SPACE/click semantics. */
  readonly getState: () => GameState;
  /** Called once per emitted command. */
  readonly onCommand: (command: GameCommand) => void;
  /**
   * Optional Demo Mode toggle bound to the `D` key. When omitted, `D` is
   * ignored and emits no `GameCommand` (preserves the Milestone 2 contract).
   */
  readonly onToggleDemo?: () => void;
}

/** Handle returned by {@link createInputAdapter}. */
export interface InputAdapterHandle {
  /** Remove all listeners. Safe to call more than once. */
  readonly dispose: () => void;
}

/** True when the key event is the SPACE key. */
function isSpace(event: KeyEventLike): boolean {
  return event.code === 'Space' || event.key === ' ';
}

/** True when the key event is the R (restart) key. */
function isRestart(event: KeyEventLike): boolean {
  return event.code === 'KeyR' || event.key === 'r' || event.key === 'R';
}

/** True when the key event is the M (mute) key. */
function isMute(event: KeyEventLike): boolean {
  return event.code === 'KeyM' || event.key === 'm' || event.key === 'M';
}

/** True when the key event is the Escape (quit) key. */
function isEscape(event: KeyEventLike): boolean {
  return event.code === 'Escape' || event.key === 'Escape';
}

/** True when the key event is the D (demo toggle) key. */
function isDemoToggle(event: KeyEventLike): boolean {
  return event.code === 'KeyD' || event.key.toLowerCase() === 'd';
}

/**
 * Attach physical input listeners and emit validated `GameCommand` values.
 *
 * @param options Targets, logger, state reader, and command callback.
 * @returns A handle exposing an idempotent `dispose()`.
 */
export function createInputAdapter(options: InputAdapterOptions): InputAdapterHandle {
  let spaceDown = false;
  let restartDown = false;
  let muteDown = false;
  let quitDown = false;
  let demoToggleDown = false;
  let disposed = false;

  const resolvePrimaryActionCommand = (): GameCommand =>
    options.getState() === 'Title' ? 'start' : 'place';

  const handleKeyDown = (event: KeyEventLike): void => {
    if (disposed) {
      return;
    }

    if (isSpace(event)) {
      event.preventDefault();
      if (event.repeat || spaceDown) {
        return;
      }
      spaceDown = true;
      const command = resolvePrimaryActionCommand();
      options.logger.debug({ event: 'input-command', source: 'space', command });
      options.onCommand(command);
      return;
    }

    if (isRestart(event)) {
      event.preventDefault();
      if (event.repeat || restartDown) {
        return;
      }
      restartDown = true;
      options.logger.debug({ event: 'input-command', source: 'key-r', command: 'restart' });
      options.onCommand('restart');
      return;
    }

    if (isMute(event)) {
      event.preventDefault();
      if (event.repeat || muteDown) {
        return;
      }
      muteDown = true;
      options.logger.debug({ event: 'input-command', source: 'key-m', command: 'toggleMute' });
      options.onCommand('toggleMute');
      return;
    }

    if (isEscape(event)) {
      event.preventDefault();
      if (event.repeat || quitDown) {
        return;
      }
      quitDown = true;
      options.logger.info({ event: 'input-command', source: 'escape', command: 'quit' });
      options.onCommand('quit');
      return;
    }

    if (isDemoToggle(event)) {
      // D toggles Demo Mode locally and never emits a GameCommand (ADR-008).
      if (options.onToggleDemo === undefined) {
        return;
      }
      event.preventDefault();
      if (event.repeat || demoToggleDown) {
        return;
      }
      demoToggleDown = true;
      options.logger.debug({ event: 'input-demo-toggle' });
      options.onToggleDemo();
      return;
    }

    // All other keys (including Enter and arrows) are ignored.
  };

  const handleKeyUp = (event: KeyEventLike): void => {
    if (isSpace(event)) {
      spaceDown = false;
    }
    if (isRestart(event)) {
      restartDown = false;
    }
    if (isMute(event)) {
      muteDown = false;
    }
    if (isEscape(event)) {
      quitDown = false;
    }
    if (isDemoToggle(event)) {
      demoToggleDown = false;
    }
  };

  const handleBlur = (): void => {
    // Clear every latch so a key held across focus loss is not stuck on return.
    spaceDown = false;
    restartDown = false;
    muteDown = false;
    quitDown = false;
    demoToggleDown = false;
  };

  const handleMouseDown = (event: MouseEventLike): void => {
    if (disposed) {
      return;
    }
    if (event.button !== 0) {
      // Ignore middle, right, and auxiliary buttons entirely.
      return;
    }
    event.preventDefault();
    const command = resolvePrimaryActionCommand();
    options.logger.debug({ event: 'input-command', source: 'left-click', command });
    options.onCommand(command);
  };

  options.windowTarget.addEventListener('keydown', handleKeyDown);
  options.windowTarget.addEventListener('keyup', handleKeyUp);
  options.windowTarget.addEventListener('blur', handleBlur);
  options.canvasTarget.addEventListener('mousedown', handleMouseDown);

  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    handleBlur();
    options.windowTarget.removeEventListener('keydown', handleKeyDown);
    options.windowTarget.removeEventListener('keyup', handleKeyUp);
    options.windowTarget.removeEventListener('blur', handleBlur);
    options.canvasTarget.removeEventListener('mousedown', handleMouseDown);
  };

  return { dispose };
}
