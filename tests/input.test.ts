/**
 * Integration suite for the physical input adapter (Sprint 2 Task 2, Suite 3).
 *
 * Verifies that SPACE, left-click, R, M, and Escape emit only their documented
 * GameCommand values, that OS key-repeat and held-key events cannot duplicate
 * placement, that window blur clears held-key latches, that non-primary mouse
 * buttons are ignored, that GameOver primary input emits 'place' (never
 * 'restart'), that unmapped keys emit nothing, and that dispose() removes every
 * listener idempotently.
 *
 * Headless: no DOM globals, no Electron, no timers. Event targets are narrow
 * in-memory structural fakes that record registered listeners per event type.
 */
import { describe, expect, it, vi } from 'vitest';
import { createInputAdapter } from '../src/input/input';
import type {
  KeyEventLike,
  KeyEventTarget,
  MouseEventLike,
  PointerEventTarget,
} from '../src/input/input';
import type { Logger } from '../src/logging';
import type { GameCommand, GameState } from '../src/simulation/types';

/** No-op structured logger so adapter diagnostics never touch the console. */
const noopLogger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** Listener signature accepted by the fake event targets. */
type FakeListener = (event: never) => void;

/** In-memory event target tracking registered listeners per event type. */
interface FakeEventTarget {
  readonly target: KeyEventTarget & PointerEventTarget;
  readonly listenerCount: () => number;
  readonly emit: (type: string, event: unknown) => void;
}

/** Build a structural fake event target that records listeners per event type. */
function createFakeEventTarget(): FakeEventTarget {
  const listeners = new Map<string, FakeListener[]>();
  const addEventListener = (type: string, listener: FakeListener): void => {
    const existing = listeners.get(type);
    if (existing === undefined) {
      listeners.set(type, [listener]);
      return;
    }
    existing.push(listener);
  };
  const removeEventListener = (type: string, listener: FakeListener): void => {
    const existing = listeners.get(type);
    if (existing === undefined) {
      return;
    }
    const index = existing.indexOf(listener);
    if (index >= 0) {
      existing.splice(index, 1);
    }
  };
  const target: KeyEventTarget & PointerEventTarget = {
    addEventListener,
    removeEventListener,
  };
  const listenerCount = (): number => {
    let total = 0;
    for (const entries of listeners.values()) {
      total += entries.length;
    }
    return total;
  };
  const emit = (type: string, event: unknown): void => {
    const existing = listeners.get(type);
    if (existing === undefined) {
      return;
    }
    for (const listener of [...existing]) {
      (listener as (payload: unknown) => void)(event);
    }
  };
  return { target, listenerCount, emit };
}

/** Build a key event double with a `preventDefault` spy. */
function keyEvent(
  code: string,
  key: string,
  repeat: boolean = false,
): KeyEventLike & { readonly preventDefault: ReturnType<typeof vi.fn<() => void>> } {
  return {
    code,
    key,
    repeat,
    preventDefault: vi.fn<() => void>(),
  };
}

/** Build a mouse event double with a `preventDefault` spy. */
function mouseEvent(
  button: number,
): MouseEventLike & { readonly preventDefault: ReturnType<typeof vi.fn<() => void>> } {
  return {
    button,
    preventDefault: vi.fn<() => void>(),
  };
}

/** Adapter fixture with mutable game state and an observable command recorder. */
interface InputFixture {
  readonly windowTarget: FakeEventTarget;
  readonly canvasTarget: FakeEventTarget;
  readonly commands: GameCommand[];
  readonly onCommand: ReturnType<typeof vi.fn<(command: GameCommand) => void>>;
  readonly setState: (state: GameState) => void;
  readonly dispose: () => void;
}

/** Create an input adapter wired to fake targets and a mutable game state. */
function createInputFixture(initialState: GameState): InputFixture {
  const windowTarget = createFakeEventTarget();
  const canvasTarget = createFakeEventTarget();
  const commands: GameCommand[] = [];
  const onCommand = vi.fn<(command: GameCommand) => void>((command) => {
    commands.push(command);
  });
  let currentState: GameState = initialState;
  const handle = createInputAdapter({
    windowTarget: windowTarget.target,
    canvasTarget: canvasTarget.target,
    logger: noopLogger,
    getState: () => currentState,
    onCommand,
  });
  return {
    windowTarget,
    canvasTarget,
    commands,
    onCommand,
    setState: (state: GameState): void => {
      currentState = state;
    },
    dispose: handle.dispose,
  };
}

describe('physical input adapter', () => {
  it("SPACE emits 'start' on Title and 'place' on Playing, at most once per physical press", () => {
    // Arrange
    const fixture = createInputFixture('Title');
    const titleDown = keyEvent('Space', ' ');
    const titleUp = keyEvent('Space', ' ');

    // Act: Title press
    fixture.windowTarget.emit('keydown', titleDown);
    fixture.windowTarget.emit('keyup', titleUp);

    // Act: Playing press
    fixture.setState('Playing');
    const playingDown = keyEvent('Space', ' ');
    const playingUp = keyEvent('Space', ' ');
    fixture.windowTarget.emit('keydown', playingDown);
    fixture.windowTarget.emit('keyup', playingUp);

    // Assert
    expect(fixture.commands).toEqual(['start', 'place']);
    expect(titleDown.preventDefault).toHaveBeenCalledTimes(1);
    expect(playingDown.preventDefault).toHaveBeenCalledTimes(1);
  });

  it('repeated keydown and held-key events for SPACE cannot duplicate placement', () => {
    // Arrange
    const fixture = createInputFixture('Playing');

    // Act: press, three OS repeats, a second non-repeat keydown without keyup, keyup, fresh press
    fixture.windowTarget.emit('keydown', keyEvent('Space', ' ', false));
    fixture.windowTarget.emit('keydown', keyEvent('Space', ' ', true));
    fixture.windowTarget.emit('keydown', keyEvent('Space', ' ', true));
    fixture.windowTarget.emit('keydown', keyEvent('Space', ' ', true));
    fixture.windowTarget.emit('keydown', keyEvent('Space', ' ', false));
    fixture.windowTarget.emit('keyup', keyEvent('Space', ' ', false));
    fixture.windowTarget.emit('keydown', keyEvent('Space', ' ', false));

    // Assert
    expect(fixture.commands).toEqual(['place', 'place']);
  });

  it('window blur clears held key latches', () => {
    // Arrange
    const fixture = createInputFixture('Playing');
    fixture.windowTarget.emit('keydown', keyEvent('Space', ' ', false));

    // Act
    fixture.windowTarget.emit('blur', undefined);
    fixture.windowTarget.emit('keydown', keyEvent('Space', ' ', false));

    // Assert
    expect(fixture.commands).toEqual(['place', 'place']);
  });

  it('left-click emits at most one command per mousedown and ignores middle/right buttons', () => {
    // Arrange
    const fixture = createInputFixture('Playing');
    const primary = mouseEvent(0);
    const middle = mouseEvent(1);
    const right = mouseEvent(2);

    // Act
    fixture.canvasTarget.emit('mousedown', primary);
    fixture.canvasTarget.emit('mousedown', middle);
    fixture.canvasTarget.emit('mousedown', right);
    fixture.setState('Title');
    const titlePrimary = mouseEvent(0);
    fixture.canvasTarget.emit('mousedown', titlePrimary);

    // Assert
    expect(fixture.commands).toEqual(['place', 'start']);
    expect(primary.preventDefault).toHaveBeenCalledTimes(1);
    expect(middle.preventDefault).toHaveBeenCalledTimes(0);
    expect(right.preventDefault).toHaveBeenCalledTimes(0);
    expect(titlePrimary.preventDefault).toHaveBeenCalledTimes(1);
  });

  it("R, M, and Escape map to 'restart', 'toggleMute', and 'quit' without repeated-key duplication", () => {
    // Arrange
    const fixture = createInputFixture('Playing');
    const mappings: readonly (readonly [string, string])[] = [
      ['KeyR', 'r'],
      ['KeyM', 'm'],
      ['Escape', 'Escape'],
    ];

    // Act
    for (const [code, key] of mappings) {
      fixture.windowTarget.emit('keydown', keyEvent(code, key, false));
      fixture.windowTarget.emit('keydown', keyEvent(code, key, true));
      fixture.windowTarget.emit('keyup', keyEvent(code, key, false));
    }

    // Assert
    expect(fixture.commands).toEqual(['restart', 'toggleMute', 'quit']);
  });

  it("SPACE and left-click on GameOver emit 'place' (never 'restart') and unmapped keys emit nothing", () => {
    // Arrange
    const fixture = createInputFixture('GameOver');

    // Act
    fixture.windowTarget.emit('keydown', keyEvent('Space', ' ', false));
    fixture.canvasTarget.emit('mousedown', mouseEvent(0));
    fixture.windowTarget.emit('keydown', keyEvent('KeyD', 'd', false));
    fixture.windowTarget.emit('keydown', keyEvent('Enter', 'Enter', false));

    // Assert
    expect(fixture.commands).toEqual(['place', 'place']);
  });

  it('dispose removes all listeners and is idempotent', () => {
    // Arrange
    const fixture = createInputFixture('Playing');

    // Act
    fixture.dispose();
    fixture.dispose();
    fixture.windowTarget.emit('keydown', keyEvent('Space', ' ', false));
    fixture.windowTarget.emit('keydown', keyEvent('KeyR', 'r', false));
    fixture.canvasTarget.emit('mousedown', mouseEvent(0));

    // Assert
    expect(fixture.onCommand).toHaveBeenCalledTimes(0);
    expect(fixture.windowTarget.listenerCount()).toBe(0);
    expect(fixture.canvasTarget.listenerCount()).toBe(0);
  });
});
