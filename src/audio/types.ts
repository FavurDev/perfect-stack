/**
 * @fileoverview Shared narrow structural Web Audio ports, typed audio errors, and
 * the guarded browser `AudioContext` factory for the Perfect Stack audio adapters.
 *
 * The ports mirror only the subset of the Web Audio API the adapters use, so
 * `SfxPlayer` and `MusicPlayer` behave identically against Chromium's real
 * `AudioContext` in Electron and against in-memory fakes in Vitest's Node
 * environment. No browser global is touched at module import time: the
 * constructor is resolved lazily inside {@link createBrowserAudioContext}, which
 * keeps headless imports side-effect free.
 */

import type { GameState } from '../simulation/index.js';

/** Output gain applied to the mute stage while audio is muted. */
export const MUTE_GAIN = 0;

/** Output gain applied to the mute stage while audio is audible. */
export const UNMUTE_GAIN = 1;

/** A failed `AudioContext` creation is never retried (audio direction §5). */
export const AUDIO_INIT_RETRY = false;

/** At most one availability warning is emitted per adapter per run. */
export const AUDIO_UNAVAILABLE_WARNING_COUNT = 1;

/**
 * Raised when Web Audio is unavailable, a context cannot be created, or a
 * decode/playback call fails. Adapters catch it internally and degrade to
 * no-ops; it never reaches the player as an error state.
 */
export class AudioUnavailableError extends Error {
  /** Stable diagnostic code recorded in the availability warning. */
  readonly code = 'AUD-001';

  /** Human-readable reason the audio path became unavailable. */
  readonly reason: string;

  constructor(reason: string, cause?: unknown) {
    super(`Audio unavailable: ${reason}`);
    this.name = 'AudioUnavailableError';
    this.reason = reason;
    if (cause !== undefined) {
      this.cause = cause;
    }
  }
}

/**
 * Raised by the asset validators when a manifest entry cannot be resolved to
 * non-empty bytes. It names the exact logical asset so a missing file is never
 * silently skipped.
 */
export class AssetLoadError extends Error {
  /** Stable diagnostic code recorded by asset validation. */
  readonly code = 'AST-001';

  /** Logical asset path that failed to load. */
  readonly asset: string;

  /** Underlying failure detail. */
  readonly detail: string;

  constructor(asset: string, detail: string) {
    super(`Failed to load required asset '${asset}': ${detail}`);
    this.name = 'AssetLoadError';
    this.asset = asset;
    this.detail = detail;
  }
}

/** Structural `AudioParam` covering the scheduling calls the adapters use. */
export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, startTime: number): void;
  linearRampToValueAtTime(value: number, endTime: number): void;
  cancelScheduledValues(cancelTime: number): void;
}

/** Structural `AudioNode` covering connection and teardown. */
export interface AudioNodeLike {
  connect(destination: AudioNodeLike): void;
  disconnect(): void;
}

/** Structural `GainNode`: a node with a single gain parameter. */
export interface GainNodeLike extends AudioNodeLike {
  readonly gain: AudioParamLike;
}

/** Structural `DynamicsCompressorNode` used as the bus limiter. */
export interface DynamicsCompressorNodeLike extends AudioNodeLike {
  readonly threshold: AudioParamLike;
  readonly knee: AudioParamLike;
  readonly ratio: AudioParamLike;
  readonly attack: AudioParamLike;
  readonly release: AudioParamLike;
}

/** Structural decoded `AudioBuffer` metadata. */
export interface AudioBufferLike {
  readonly duration: number;
  readonly sampleRate: number;
  readonly numberOfChannels: number;
  readonly length: number;
}

/** Structural `AudioBufferSourceNode` covering one-shot and looping playback. */
export interface AudioBufferSourceNodeLike extends AudioNodeLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  loopStart: number;
  loopEnd: number;
  onended: (() => void) | null;
  start(when?: number, offset?: number, duration?: number): void;
  stop(when?: number): void;
}

/** Structural `AudioContext` covering the graph, decode, and lifecycle surface. */
export interface AudioContextLike {
  readonly currentTime: number;
  readonly state: 'suspended' | 'running' | 'closed';
  readonly destination: AudioNodeLike;
  createGain(): GainNodeLike;
  createDynamicsCompressor(): DynamicsCompressorNodeLike;
  createBufferSource(): AudioBufferSourceNodeLike;
  decodeAudioData(audioData: ArrayBuffer): Promise<AudioBufferLike>;
  resume(): Promise<void>;
  close(): Promise<void>;
}

/** Factory producing an audio context, injected so tests can substitute fakes. */
export type AudioContextFactory = () => AudioContextLike;

/** Loads the raw bytes of one logical asset path. */
export type AudioByteLoader = (assetPath: string) => Promise<ArrayBuffer>;

/**
 * Read-only view of the run state the music adapter reacts to.
 *
 * Structurally assignable from `RunState`, so callers pass the authoritative
 * state without copying or widening it. The adapter never mutates a snapshot.
 */
export interface AudioSnapshot {
  readonly state: GameState;
  readonly level: number;
  readonly combo: number;
}

/**
 * Resolve the browser `AudioContext` constructor and instantiate it.
 *
 * @returns A live audio context.
 * @throws AudioUnavailableError If no Web Audio constructor exists in this
 *   environment, or if instantiation throws (blocked device or policy).
 */
export function createBrowserAudioContext(): AudioContextLike {
  const scope = globalThis as unknown as {
    AudioContext?: new () => AudioContextLike;
    webkitAudioContext?: new () => AudioContextLike;
  };
  const Constructor = scope.AudioContext ?? scope.webkitAudioContext;
  if (Constructor === undefined) {
    throw new AudioUnavailableError('Web Audio API is not available in this environment');
  }
  try {
    return new Constructor();
  } catch (error) {
    throw new AudioUnavailableError('AudioContext creation failed', error);
  }
}

/**
 * Configure a compressor node as a transparent brick-wall bus limiter.
 *
 * @param compressor Compressor node to configure.
 * @param thresholdDbfs Limiter threshold in dBFS (negative values attenuate).
 * @param currentTime Context time at which the parameters take effect.
 */
export function configureLimiter(
  compressor: DynamicsCompressorNodeLike,
  thresholdDbfs: number,
  currentTime: number,
): void {
  compressor.threshold.setValueAtTime(thresholdDbfs, currentTime);
  compressor.knee.setValueAtTime(0, currentTime);
  compressor.ratio.setValueAtTime(20, currentTime);
  compressor.attack.setValueAtTime(0.001, currentTime);
  compressor.release.setValueAtTime(0.05, currentTime);
}

/**
 * Disconnect a node during teardown, ignoring failures.
 *
 * Teardown runs on paths where the graph may already be partially released, so
 * a disconnect error must never escape and mask the original failure.
 *
 * @param node Node to disconnect, or `null` when the node was never created.
 */
export function disconnectQuietly(node: AudioNodeLike | null): void {
  if (node === null) {
    return;
  }
  try {
    node.disconnect();
  } catch {
    // Disconnect failures are non-fatal during teardown.
  }
}
