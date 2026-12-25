/**
 * Pure finite-state lifecycle for the deterministic Perfect Stack simulation.
 *
 * Owns Title/Playing/GameOver transition legality, command-to-transition mapping
 * (including quit requests), and the deterministic placement acceptance gate.
 * Nothing here mutates run state or reads any adapter, clock, or device.
 */
import { assertFiniteNumber } from './constants';
import type { GameCommand, GameState, RunState, Slab } from './types';

/** Result of evaluating a command against the current FSM state. */
export interface FsmTransitionResult {
  readonly accepted: boolean;
  readonly nextState: GameState;
  readonly quitRequested: boolean;
  readonly reason?: 'wrong-state';
}

/** Optional deterministic gating inputs for a placement command. */
export interface PlacementGateOptions {
  /** Authoritative step the command was sampled at; a mismatch is a stale command. */
  readonly expectedStep?: number;
  /** True while a placement is already being resolved; rejects re-entrant input. */
  readonly inFlight?: boolean;
}

/**
 * Deterministic placement gate outcome. The accepted variant carries the
 * narrowed non-null active slab so callers need no unreachable null check.
 */
export type PlacementGateResult =
  | { readonly accepted: true; readonly activeSlab: Slab }
  | {
      readonly accepted: false;
      readonly reason: 'wrong-state' | 'duplicate' | 'in-flight' | 'no-active-slab';
    };

/**
 * Determine whether a direct FSM state transition is legal.
 *
 * Legal transitions: `Title -> Playing`, `Playing -> GameOver`,
 * `Playing -> Playing`, and `GameOver -> Playing`. Every other pair is rejected.
 *
 * @param from Current game state.
 * @param to Candidate next game state.
 * @returns `true` when the transition is legal.
 */
export function canTransition(from: GameState, to: GameState): boolean {
  if (from === 'Title') {
    return to === 'Playing';
  }
  if (from === 'Playing') {
    return to === 'GameOver' || to === 'Playing';
  }
  return to === 'Playing';
}

/**
 * Evaluate a command against the current FSM state without mutating state.
 *
 * `quit` and `toggleMute` are legal in every state and leave `nextState`
 * unchanged. `start` is accepted only on `Title`, `place` only on `Playing`,
 * and `restart` on `Playing` or `GameOver`.
 *
 * @param currentState Current game state.
 * @param command Command to evaluate.
 * @returns The deterministic transition result; `reason` is omitted when accepted.
 */
export function transitionForCommand(
  currentState: GameState,
  command: GameCommand,
): FsmTransitionResult {
  switch (command) {
    case 'start':
      if (currentState === 'Title') {
        return { accepted: true, nextState: 'Playing', quitRequested: false };
      }
      return {
        accepted: false,
        nextState: currentState,
        quitRequested: false,
        reason: 'wrong-state',
      };
    case 'place':
      if (currentState === 'Playing') {
        return { accepted: true, nextState: 'Playing', quitRequested: false };
      }
      return {
        accepted: false,
        nextState: currentState,
        quitRequested: false,
        reason: 'wrong-state',
      };
    case 'restart':
      if (currentState === 'Playing' || currentState === 'GameOver') {
        return { accepted: true, nextState: 'Playing', quitRequested: false };
      }
      return {
        accepted: false,
        nextState: currentState,
        quitRequested: false,
        reason: 'wrong-state',
      };
    case 'quit':
      return { accepted: true, nextState: currentState, quitRequested: true };
    case 'toggleMute':
      return { accepted: true, nextState: currentState, quitRequested: false };
  }
}

/**
 * Deterministically gate a placement request.
 *
 * Rejection precedence is strict: `wrong-state` > `in-flight` >
 * `no-active-slab` > `duplicate` (stale expected step, same-step duplicate, or
 * a pre-scored active slab).
 *
 * @param state Current authoritative run state.
 * @param options Optional expected-step and in-flight gating inputs.
 * @returns The accepted variant with the narrowed active slab, or a rejection reason.
 * @throws InvalidNumericStateError If `options.expectedStep` is non-finite.
 */
export function canAcceptPlacement(
  state: RunState,
  options?: PlacementGateOptions,
): PlacementGateResult {
  if (state.state !== 'Playing') {
    return { accepted: false, reason: 'wrong-state' };
  }
  if (options?.inFlight === true) {
    return { accepted: false, reason: 'in-flight' };
  }
  if (state.activeSlab === null) {
    return { accepted: false, reason: 'no-active-slab' };
  }
  if (options?.expectedStep !== undefined) {
    assertFiniteNumber('options.expectedStep', options.expectedStep);
    if (options.expectedStep !== state.step) {
      return { accepted: false, reason: 'duplicate' };
    }
  }
  const lastPlacementStep = state.placementSteps[state.placementSteps.length - 1];
  if (lastPlacementStep !== undefined && lastPlacementStep === state.step) {
    return { accepted: false, reason: 'duplicate' };
  }
  if (state.activeSlab.scored) {
    return { accepted: false, reason: 'duplicate' };
  }
  return { accepted: true, activeSlab: state.activeSlab };
}
