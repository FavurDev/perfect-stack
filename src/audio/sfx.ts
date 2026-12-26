/**
 * @fileoverview SFX manifest, asset validator, and gain-staged `SfxPlayer` for the
 * ten locked Aurora Slate sound effects (docs/audio-direction.md §1, §2, §4, §5).
 *
 * Signal graph: `source -> per-event gain -> SFX master (0.8) -> limiter (-1 dBFS)
 * -> mute output (0/1) -> destination`. A voice cap of 12 evicts the oldest voice
 * before a new one starts, so rapid play never clips.
 *
 * Audio is a strictly one-way, fail-safe presentation adapter: it reads no
 * simulation state, never advances the gameplay clock, and converts every
 * context, device, decode, or playback failure into a silent no-op with at most
 * one `AUD-001` availability warning per adapter per run.
 */

import type { Logger } from '../logging.js';
import {
  AUDIO_UNAVAILABLE_WARNING_COUNT,
  AssetLoadError,
  AudioUnavailableError,
  MUTE_GAIN,
  UNMUTE_GAIN,
  configureLimiter,
  createBrowserAudioContext,
  disconnectQuietly,
} from './types.js';
import type {
  AudioBufferLike,
  AudioBufferSourceNodeLike,
  AudioByteLoader,
  AudioContextFactory,
  AudioContextLike,
  DynamicsCompressorNodeLike,
  GainNodeLike,
} from './types.js';

/** Sample rate shared by all ten SFX files. */
export const SFX_SAMPLE_RATE_HZ = 44100;

/** Channel count shared by all ten SFX files (mono). */
export const SFX_CHANNELS = 1;

/** Bit depth shared by all ten SFX files (16-bit PCM). */
export const SFX_BIT_DEPTH = 16;

/** Container format shared by all ten SFX files. */
export const SFX_CONTAINER = 'WAV';

/** Peak normalization target for every SFX file, in dBFS. */
export const SFX_PEAK_DBFS = -3;

/** Maximum latency from trigger to audible onset, in milliseconds. */
export const SFX_ONSET_MAX_MS = 20;

/** Master SFX bus gain applied before the limiter. */
export const SFX_MASTER_GAIN = 0.8;

/** Bus limiter threshold in dBFS; prevents clipping during rapid play. */
export const SFX_LIMITER_THRESHOLD_DBFS = -1;

/** Maximum number of simultaneously active SFX voices. */
export const SFX_MAX_CONCURRENT_VOICES = 12;

/** The ten locked SFX event names, in manifest order. */
export const SFX_EVENT_NAMES = [
  'placement',
  'perfect',
  'slice',
  'overhangFall',
  'comboMilestone',
  'miss',
  'gameOver',
  'uiStart',
  'uiRestart',
  'muteToggle',
] as const;

/** Union of the ten locked SFX event names consumed by `SfxPlayer.play`. */
export type SfxEvent = (typeof SFX_EVENT_NAMES)[number];

/** One manifest row: the event, its file, its authored duration, and its gain. */
export interface SfxManifestEntry {
  readonly event: SfxEvent;
  readonly file: string;
  readonly durationMs: number;
  readonly gain: number;
}

/** Locked mapping from every `SfxEvent` to its file, duration, and per-event gain. */
export const SFX_MANIFEST: Readonly<Record<SfxEvent, SfxManifestEntry>> = {
  placement: {
    event: 'placement',
    file: 'src/assets/sfx/placement.wav',
    durationMs: 140,
    gain: 0.85,
  },
  perfect: {
    event: 'perfect',
    file: 'src/assets/sfx/perfect.wav',
    durationMs: 320,
    gain: 0.95,
  },
  slice: {
    event: 'slice',
    file: 'src/assets/sfx/slice.wav',
    durationMs: 200,
    gain: 0.8,
  },
  overhangFall: {
    event: 'overhangFall',
    file: 'src/assets/sfx/overhang-fall.wav',
    durationMs: 420,
    gain: 0.7,
  },
  comboMilestone: {
    event: 'comboMilestone',
    file: 'src/assets/sfx/combo-milestone.wav',
    durationMs: 520,
    gain: 0.9,
  },
  miss: {
    event: 'miss',
    file: 'src/assets/sfx/miss.wav',
    durationMs: 450,
    gain: 0.9,
  },
  gameOver: {
    event: 'gameOver',
    file: 'src/assets/sfx/game-over.wav',
    durationMs: 900,
    gain: 0.85,
  },
  uiStart: {
    event: 'uiStart',
    file: 'src/assets/sfx/ui-start.wav',
    durationMs: 120,
    gain: 0.75,
  },
  uiRestart: {
    event: 'uiRestart',
    file: 'src/assets/sfx/ui-restart.wav',
    durationMs: 160,
    gain: 0.75,
  },
  muteToggle: {
    event: 'muteToggle',
    file: 'src/assets/sfx/mute-toggle.wav',
    durationMs: 100,
    gain: 0.65,
  },
};

/** Dependencies for {@link createSfxPlayer}. */
export interface SfxPlayerOptions {
  /** Structured logger for the bounded `AUD-001` availability warning. */
  readonly logger: Logger;
  /** Loads the raw bytes of one logical asset path. */
  readonly loadBytes: AudioByteLoader;
  /** Audio context factory; defaults to the guarded browser factory. */
  readonly createContext?: AudioContextFactory;
  /** Initial mute state; defaults to unmuted. */
  readonly initialMuted?: boolean;
}

/** Renderer-facing SFX playback surface. */
export interface SfxPlayer {
  /** Create the bus graph and decode every manifest asset. Never throws. */
  init(): Promise<void>;
  /** Play one event through its manifest gain. Safe no-op when unavailable. */
  play(event: SfxEvent): void;
  /** Mute or unmute the output stage. */
  setMuted(muted: boolean): void;
  /** Current mute state. */
  isMuted(): boolean;
  /** Whether the adapter is initialized and able to play. */
  isAvailable(): boolean;
  /** Number of voices currently sounding. */
  getActiveVoiceCount(): number;
  /** Stop and release every voice and close the context. Idempotent. */
  dispose(): void;
}

/**
 * Verify every manifest entry resolves to non-empty bytes.
 *
 * @param loadBytes Loader resolving a logical asset path to raw bytes.
 * @throws AssetLoadError Naming the exact asset that is missing or empty.
 */
export async function validateSfxAssets(loadBytes: AudioByteLoader): Promise<void> {
  for (const event of SFX_EVENT_NAMES) {
    const entry = SFX_MANIFEST[event];
    try {
      const bytes = await loadBytes(entry.file);
      if (bytes.byteLength === 0) {
        throw new AssetLoadError(entry.file, 'asset buffer is empty');
      }
    } catch (error) {
      if (error instanceof AssetLoadError) {
        throw error;
      }
      throw new AssetLoadError(entry.file, describeError(error));
    }
  }
}

/**
 * Create a permanently unavailable SFX player that tracks mute state only.
 *
 * @param initialMuted Initial mute state; defaults to unmuted.
 * @returns A safe no-op `SfxPlayer`.
 */
export function createNoopSfxPlayer(initialMuted = false): SfxPlayer {
  let muted = initialMuted;
  return {
    init: () => Promise.resolve(),
    play: () => undefined,
    setMuted: (nextMuted: boolean) => {
      muted = nextMuted;
    },
    isMuted: () => muted,
    isAvailable: () => false,
    getActiveVoiceCount: () => 0,
    dispose: () => undefined,
  };
}

/**
 * Create a gain-staged, voice-capped SFX player over injected audio ports.
 *
 * @param options Logger, byte loader, and optional context factory / mute state.
 * @returns An `SfxPlayer` that degrades to a no-op on any audio failure.
 */
export function createSfxPlayer(options: SfxPlayerOptions): SfxPlayer {
  const {
    logger,
    loadBytes,
    createContext = createBrowserAudioContext,
    initialMuted = false,
  } = options;

  let muted = initialMuted;
  let available = false;
  let initAttempted = false;
  let disposed = false;
  let warningsEmitted = 0;
  let context: AudioContextLike | null = null;
  let sfxMasterGain: GainNodeLike | null = null;
  let limiter: DynamicsCompressorNodeLike | null = null;
  let muteOutputGain: GainNodeLike | null = null;
  const buffers = new Map<SfxEvent, AudioBufferLike>();
  const activeVoices: ActiveVoice[] = [];

  // Read through a call so TypeScript does not narrow `disposed` across an await:
  // `dispose()` may run while `init()` is suspended on a decode.
  const isDisposed = (): boolean => disposed;

  /** Release one voice: detach its handler, stop its source, drop its nodes. */
  const stopVoice = (voice: ActiveVoice): void => {
    const index = activeVoices.indexOf(voice);
    if (index >= 0) {
      activeVoices.splice(index, 1);
    }
    voice.source.onended = null;
    try {
      voice.source.stop(0);
    } catch {
      // Already-stopped sources throw; the voice is being released regardless.
    }
    disconnectQuietly(voice.source);
    disconnectQuietly(voice.eventGain);
  };

  /** Switch to no-op behaviour, release every voice, and warn at most once. */
  const degradeToNoop = (reason: string, error?: unknown): void => {
    available = false;
    for (const voice of [...activeVoices]) {
      stopVoice(voice);
    }
    activeVoices.length = 0;
    if (warningsEmitted < AUDIO_UNAVAILABLE_WARNING_COUNT) {
      warningsEmitted += 1;
      const failure =
        error instanceof AudioUnavailableError ? error : new AudioUnavailableError(reason, error);
      logger.warn({
        code: failure.code,
        event: 'audio-unavailable',
        adapter: 'sfx',
        errorName: failure.name,
        reason: failure.reason,
      });
    }
  };

  const init = async (): Promise<void> => {
    // AUDIO_INIT_RETRY = false: a failed context is never retried.
    if (disposed || initAttempted) {
      return;
    }
    initAttempted = true;
    try {
      const ctx = createContext();
      if (ctx.state === 'closed') {
        throw new AudioUnavailableError('AudioContext is closed');
      }
      context = ctx;

      const master = ctx.createGain();
      master.gain.setValueAtTime(SFX_MASTER_GAIN, ctx.currentTime);
      const compressor = ctx.createDynamicsCompressor();
      configureLimiter(compressor, SFX_LIMITER_THRESHOLD_DBFS, ctx.currentTime);
      const output = ctx.createGain();
      output.gain.setValueAtTime(muted ? MUTE_GAIN : UNMUTE_GAIN, ctx.currentTime);
      master.connect(compressor);
      compressor.connect(output);
      output.connect(ctx.destination);
      sfxMasterGain = master;
      limiter = compressor;
      muteOutputGain = output;

      for (const event of SFX_EVENT_NAMES) {
        if (isDisposed()) {
          break;
        }
        const entry = SFX_MANIFEST[event];
        const rawBytes = await loadBytes(entry.file);
        if (rawBytes.byteLength === 0) {
          throw new AudioUnavailableError(`Empty SFX asset: ${entry.file}`);
        }
        buffers.set(event, await ctx.decodeAudioData(rawBytes));
      }

      if (isDisposed()) {
        dispose();
        return;
      }
      available = true;
    } catch (error) {
      degradeToNoop('SFX initialization failed', error);
    }
  };

  const play = (event: SfxEvent): void => {
    if (disposed || !available || context === null || sfxMasterGain === null) {
      return;
    }
    const entry = SFX_MANIFEST[event];
    const buffer = buffers.get(event);
    if (buffer === undefined) {
      return;
    }
    const ctx = context;
    const master = sfxMasterGain;
    try {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch((error: unknown) => {
          degradeToNoop('AudioContext resume failed', error);
        });
      }
      while (activeVoices.length >= SFX_MAX_CONCURRENT_VOICES) {
        const oldest = activeVoices[0];
        if (oldest === undefined) {
          break;
        }
        stopVoice(oldest);
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = false;
      const eventGain = ctx.createGain();
      eventGain.gain.setValueAtTime(entry.gain, ctx.currentTime);
      source.connect(eventGain);
      eventGain.connect(master);
      const voice: ActiveVoice = { source, eventGain, event };
      activeVoices.push(voice);
      source.onended = () => {
        stopVoice(voice);
      };
      source.start(0);
    } catch (error) {
      degradeToNoop('SFX playback failed', error);
    }
  };

  const setMuted = (nextMuted: boolean): void => {
    muted = nextMuted;
    if (disposed || !available || context === null || muteOutputGain === null) {
      return;
    }
    try {
      muteOutputGain.gain.setValueAtTime(muted ? MUTE_GAIN : UNMUTE_GAIN, context.currentTime);
    } catch (error) {
      degradeToNoop('SFX mute update failed', error);
    }
  };

  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    available = false;
    for (const voice of [...activeVoices]) {
      stopVoice(voice);
    }
    activeVoices.length = 0;
    disconnectQuietly(sfxMasterGain);
    disconnectQuietly(limiter);
    disconnectQuietly(muteOutputGain);
    buffers.clear();
    const ctx = context;
    if (ctx !== null && ctx.state !== 'closed') {
      void ctx.close().catch(() => undefined);
    }
    context = null;
    sfxMasterGain = null;
    limiter = null;
    muteOutputGain = null;
  };

  return {
    init,
    play,
    setMuted,
    isMuted: () => muted,
    isAvailable: () => available,
    getActiveVoiceCount: () => activeVoices.length,
    dispose,
  };
}

/** One sounding voice: its source, its per-event gain, and the event it plays. */
interface ActiveVoice {
  readonly source: AudioBufferSourceNodeLike;
  readonly eventGain: GainNodeLike;
  readonly event: SfxEvent;
}

/** Render an unknown failure as a short human-readable detail string. */
function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === 'string' ? error : 'unrecognized failure';
}
