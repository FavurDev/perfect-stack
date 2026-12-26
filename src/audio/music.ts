/**
 * @fileoverview Music manifest, asset validator, and reactive `MusicPlayer` for the
 * five locked Aurora Slate cues (docs/audio-direction.md §3, §4, §5).
 *
 * Signal graph: `stem -> per-layer gain -> duck (1) -> music master (0.7) -> limiter
 * (-1 dBFS) -> mute output (0/1) -> destination`. The three gameplay stems start at
 * one identical `startTime` and loop forever; layers enter and leave purely through
 * per-layer gain ramps, so a threshold crossing never causes a phase discontinuity.
 *
 * The player reads only `{ state, level, combo }` from a read-only snapshot. It never
 * controls the gameplay clock, never mutates a snapshot, and converts every context,
 * device, decode, or playback failure into a silent no-op with at most one `AUD-001`
 * availability warning per adapter per run.
 */

import type { Logger } from '../logging.js';
import type { GameState } from '../simulation/index.js';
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
  AudioNodeLike,
  AudioSnapshot,
  DynamicsCompressorNodeLike,
  GainNodeLike,
} from './types.js';

/** Tempo shared by all three gameplay stems. */
export const MUSIC_BPM = 96;

/** Key shared by every music cue. */
export const MUSIC_KEY = 'D minor';

/** Tower level at which the percussion layer enters. */
export const MUSIC_PERCUSSION_LEVEL = 3;

/** Tower level at which the harmonic layer enters. */
export const MUSIC_HARMONIC_LEVEL = 6;

/** Combo values that trigger a one-shot milestone sting. */
export const MUSIC_MILESTONE_STINGS: readonly number[] = [3, 5, 10];

/** Crossfade time when a gameplay layer enters or leaves, in milliseconds. */
export const MUSIC_LAYER_FADE_MS = 400;

/** Runtime loop crossfade; the loops are authored seamless, so this is zero. */
export const MUSIC_LOOP_CROSSFADE_MS = 0;

/** Fade time when switching between title, gameplay, and Game Over cues. */
export const MUSIC_STATE_FADE_MS = 250;

/** Title cue gain. */
export const MUSIC_TITLE_GAIN = 0.55;

/** Gameplay base layer gain. */
export const MUSIC_GAMEPLAY_BASE_GAIN = 0.5;

/** Gameplay percussion layer gain. */
export const MUSIC_GAMEPLAY_PERCUSSION_GAIN = 0.35;

/** Gameplay harmonic layer gain. */
export const MUSIC_GAMEPLAY_HARMONIC_GAIN = 0.3;

/** Game Over cue gain. */
export const MUSIC_GAMEOVER_GAIN = 0.6;

/** Milestone sting gain. */
export const MUSIC_MILESTONE_STING_GAIN = 0.45;

/** Master music bus gain. */
export const MUSIC_MASTER_GAIN = 0.7;

/** Music bus limiter threshold in dBFS. */
export const MUSIC_LIMITER_THRESHOLD_DBFS = -1;

/** Music bus gain multiplier while a milestone sting plays. */
export const MUSIC_DUCK_ON_MILESTONE = 0.5;

/** Time for the music bus to return to full gain after a sting, in milliseconds. */
export const MUSIC_DUCK_RELEASE_MS = 300;

/**
 * Milestone sting asset. The locked artifact set has ten WAV SFX and five OGG music
 * files, so the sting reuses the `comboMilestone` SFX rather than adding a sixth cue.
 */
export const MUSIC_MILESTONE_STING_ASSET = 'src/assets/sfx/combo-milestone.wav';

/** The five locked music cue keys, in manifest order. */
export type MusicCueKey =
  'gameplayBase' | 'gameplayPercussion' | 'gameplayHarmonic' | 'titleLoop' | 'gameOver';

/** The three gameplay layers mixed by per-layer gain. */
export type MusicLayer = 'base' | 'percussion' | 'harmonic';

/** One manifest row: the cue key, its file, loop rule, duration bounds, and gain. */
export interface MusicManifestEntry {
  readonly key: MusicCueKey;
  readonly file: string;
  readonly loop: boolean;
  readonly minDurationSec: number;
  readonly maxDurationSec: number;
  readonly gain: number;
}

/** The five locked music cue keys, in manifest order. */
export const MUSIC_CUE_KEYS: readonly MusicCueKey[] = [
  'gameplayBase',
  'gameplayPercussion',
  'gameplayHarmonic',
  'titleLoop',
  'gameOver',
];

/** Locked mapping from every `MusicCueKey` to its file, loop rule, and gain. */
export const MUSIC_MANIFEST: Readonly<Record<MusicCueKey, MusicManifestEntry>> = {
  gameplayBase: {
    key: 'gameplayBase',
    file: 'src/assets/music/gameplay-loop.ogg',
    loop: true,
    minDurationSec: 60,
    maxDurationSec: 120,
    gain: MUSIC_GAMEPLAY_BASE_GAIN,
  },
  gameplayPercussion: {
    key: 'gameplayPercussion',
    file: 'src/assets/music/gameplay-percussion.ogg',
    loop: true,
    minDurationSec: 60,
    maxDurationSec: 120,
    gain: MUSIC_GAMEPLAY_PERCUSSION_GAIN,
  },
  gameplayHarmonic: {
    key: 'gameplayHarmonic',
    file: 'src/assets/music/gameplay-harmonic.ogg',
    loop: true,
    minDurationSec: 60,
    maxDurationSec: 120,
    gain: MUSIC_GAMEPLAY_HARMONIC_GAIN,
  },
  titleLoop: {
    key: 'titleLoop',
    file: 'src/assets/music/title-loop.ogg',
    loop: true,
    minDurationSec: 20,
    maxDurationSec: 45,
    gain: MUSIC_TITLE_GAIN,
  },
  gameOver: {
    key: 'gameOver',
    file: 'src/assets/music/gameover.ogg',
    loop: false,
    minDurationSec: 3,
    maxDurationSec: 8,
    gain: MUSIC_GAMEOVER_GAIN,
  },
};

/** Dependencies for {@link createMusicPlayer}. */
export interface MusicPlayerOptions {
  /** Structured logger for the bounded `AUD-001` availability warning. */
  readonly logger: Logger;
  /** Loads the raw bytes of one logical asset path. */
  readonly loadBytes: AudioByteLoader;
  /** Audio context factory; defaults to the guarded browser factory. */
  readonly createContext?: AudioContextFactory;
  /** Initial mute state; defaults to unmuted. */
  readonly initialMuted?: boolean;
}

/** Renderer-facing music playback surface. */
export interface MusicPlayer {
  /** Create the bus graph and decode every cue. Never throws. */
  init(): Promise<void>;
  /** React to a read-only run snapshot. Safe no-op when unavailable. */
  update(snapshot: AudioSnapshot): void;
  /** Mute or unmute the output stage. */
  setMuted(muted: boolean): void;
  /** Current mute state. */
  isMuted(): boolean;
  /** Whether the adapter is initialized and able to play. */
  isAvailable(): boolean;
  /** Number of looping sources currently sounding (0, 1, or 3). */
  getActiveLoopCount(): number;
  /** Stop and release every source and close the context. Idempotent. */
  dispose(): void;
}

/**
 * Verify every music cue resolves to non-empty bytes.
 *
 * @param loadBytes Loader resolving a logical asset path to raw bytes.
 * @throws AssetLoadError Naming the exact cue that is missing or empty.
 */
export async function validateMusicAssets(loadBytes: AudioByteLoader): Promise<void> {
  for (const key of MUSIC_CUE_KEYS) {
    const entry = MUSIC_MANIFEST[key];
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
 * Create a permanently unavailable music player that tracks mute state only.
 *
 * @param initialMuted Initial mute state; defaults to unmuted.
 * @returns A safe no-op `MusicPlayer`.
 */
export function createNoopMusicPlayer(initialMuted = false): MusicPlayer {
  let muted = initialMuted;
  return {
    init: () => Promise.resolve(),
    update: () => undefined,
    setMuted: (nextMuted: boolean) => {
      muted = nextMuted;
    },
    isMuted: () => muted,
    isAvailable: () => false,
    getActiveLoopCount: () => 0,
    dispose: () => undefined,
  };
}

/** One source paired with the gain node that mixes it. */
interface StemPair {
  readonly source: AudioBufferSourceNodeLike;
  readonly gain: GainNodeLike;
}

/** The three phase-locked gameplay stems. */
interface GameplayStems {
  readonly base: StemPair;
  readonly percussion: StemPair;
  readonly harmonic: StemPair;
}

/** Render an unknown failure as a short human-readable detail string. */
function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === 'string' ? error : 'unrecognized failure';
}

/**
 * Create a reactive, phase-locked music player over injected audio ports.
 *
 * @param options Logger, byte loader, and optional context factory / mute state.
 * @returns A `MusicPlayer` that degrades to a no-op on any audio failure.
 */
export function createMusicPlayer(options: MusicPlayerOptions): MusicPlayer {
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
  let musicDuckGain: GainNodeLike | null = null;
  let musicMasterGain: GainNodeLike | null = null;
  let limiter: DynamicsCompressorNodeLike | null = null;
  let muteOutputGain: GainNodeLike | null = null;
  const cueBuffers = new Map<MusicCueKey, AudioBufferLike>();
  let stingBuffer: AudioBufferLike | null = null;
  let currentState: GameState | null = null;
  let lastLevel = -1;
  let percussionActive = false;
  let harmonicActive = false;
  const firedMilestones = new Set<number>();
  let titleLoopNode: StemPair | null = null;
  let gameplayStems: GameplayStems | null = null;
  const activeOneShots = new Set<StemPair>();

  // Read through a call so TypeScript does not narrow `disposed` across an await:
  // `dispose()` may run while `init()` is suspended on a decode.
  const isDisposed = (): boolean => disposed;

  /** Detach a source/gain pair: clear its handler, stop it, drop its nodes. */
  const stopNodePair = (pair: StemPair | null): void => {
    if (pair === null) {
      return;
    }
    pair.source.onended = null;
    try {
      pair.source.stop(0);
    } catch {
      // Already-stopped sources throw; the node is being released regardless.
    }
    disconnectQuietly(pair.source);
    disconnectQuietly(pair.gain);
  };

  const stopTitleLoop = (): void => {
    stopNodePair(titleLoopNode);
    titleLoopNode = null;
  };

  const stopGameplayStems = (): void => {
    const stems = gameplayStems;
    if (stems !== null) {
      stopNodePair(stems.base);
      stopNodePair(stems.percussion);
      stopNodePair(stems.harmonic);
      gameplayStems = null;
    }
    percussionActive = false;
    harmonicActive = false;
  };

  const stopAllOneShots = (): void => {
    for (const pair of [...activeOneShots]) {
      stopNodePair(pair);
    }
    activeOneShots.clear();
  };

  const stopAllSources = (): void => {
    stopTitleLoop();
    stopGameplayStems();
    stopAllOneShots();
  };

  /** Switch to no-op behaviour, release every source, and warn at most once. */
  const degradeToNoop = (reason: string, error?: unknown): void => {
    available = false;
    stopAllSources();
    if (warningsEmitted < AUDIO_UNAVAILABLE_WARNING_COUNT) {
      warningsEmitted += 1;
      const failure =
        error instanceof AudioUnavailableError ? error : new AudioUnavailableError(reason, error);
      logger.warn({
        code: failure.code,
        event: 'audio-unavailable',
        adapter: 'music',
        errorName: failure.name,
        reason: failure.reason,
      });
    }
  };

  /** Cancel pending automation and ramp a gain from `fromValue` to `toValue`. */
  const rampGain = (
    ctx: AudioContextLike,
    gainNode: GainNodeLike,
    fromValue: number,
    toValue: number,
    durationMs: number,
  ): void => {
    const now = ctx.currentTime;
    const durationSec = durationMs / 1000;
    gainNode.gain.cancelScheduledValues(now);
    gainNode.gain.setValueAtTime(fromValue, now);
    if (durationSec > 0) {
      gainNode.gain.linearRampToValueAtTime(toValue, now + durationSec);
    } else {
      gainNode.gain.setValueAtTime(toValue, now);
    }
  };

  /** Build one looping stem source wired into the duck bus. */
  const createStem = (
    ctx: AudioContextLike,
    duck: GainNodeLike,
    buffer: AudioBufferLike,
  ): StemPair => {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = ctx.createGain();
    source.connect(gain);
    gain.connect(duck);
    return { source, gain };
  };

  const startTitleLoop = (ctx: AudioContextLike, duck: GainNodeLike): void => {
    stopTitleLoop();
    const buffer = cueBuffers.get('titleLoop');
    if (buffer === undefined) {
      return;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = ctx.createGain();
    source.connect(gain);
    gain.connect(duck);
    rampGain(ctx, gain, 0, MUSIC_TITLE_GAIN, MUSIC_STATE_FADE_MS);
    source.start(ctx.currentTime);
    titleLoopNode = { source, gain };
  };

  const startGameplayStems = (ctx: AudioContextLike, duck: GainNodeLike, level: number): void => {
    stopGameplayStems();
    const baseBuffer = cueBuffers.get('gameplayBase');
    const percussionBuffer = cueBuffers.get('gameplayPercussion');
    const harmonicBuffer = cueBuffers.get('gameplayHarmonic');
    if (
      baseBuffer === undefined ||
      percussionBuffer === undefined ||
      harmonicBuffer === undefined
    ) {
      return;
    }

    // One shared start time keeps the three stems phase-locked on the 96 BPM grid.
    const startTime = ctx.currentTime;
    const base = createStem(ctx, duck, baseBuffer);
    const percussion = createStem(ctx, duck, percussionBuffer);
    const harmonic = createStem(ctx, duck, harmonicBuffer);

    const wantPercussion = level >= MUSIC_PERCUSSION_LEVEL;
    const wantHarmonic = level >= MUSIC_HARMONIC_LEVEL;

    rampGain(ctx, base.gain, 0, MUSIC_GAMEPLAY_BASE_GAIN, MUSIC_STATE_FADE_MS);
    rampGain(
      ctx,
      percussion.gain,
      0,
      wantPercussion ? MUSIC_GAMEPLAY_PERCUSSION_GAIN : 0,
      wantPercussion ? MUSIC_LAYER_FADE_MS : 0,
    );
    rampGain(
      ctx,
      harmonic.gain,
      0,
      wantHarmonic ? MUSIC_GAMEPLAY_HARMONIC_GAIN : 0,
      wantHarmonic ? MUSIC_LAYER_FADE_MS : 0,
    );

    base.source.start(startTime);
    percussion.source.start(startTime);
    harmonic.source.start(startTime);

    gameplayStems = { base, percussion, harmonic };
    percussionActive = wantPercussion;
    harmonicActive = wantHarmonic;
  };

  /** Start a one-shot cue at a fixed gain into the given bus destination. */
  const playOneShotCue = (
    ctx: AudioContextLike,
    buffer: AudioBufferLike,
    targetGain: number,
    destination: AudioNodeLike,
  ): void => {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = false;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(targetGain, ctx.currentTime);
    source.connect(gain);
    gain.connect(destination);
    const pair: StemPair = { source, gain };
    activeOneShots.add(pair);
    source.onended = () => {
      activeOneShots.delete(pair);
      stopNodePair(pair);
    };
    source.start(ctx.currentTime);
  };

  /** Fire the milestone sting and duck the music bus for its duration. */
  const triggerMilestoneSting = (
    ctx: AudioContextLike,
    master: GainNodeLike,
    duck: GainNodeLike,
    combo: number,
  ): void => {
    const buffer = stingBuffer;
    if (buffer === null) {
      return;
    }
    firedMilestones.add(combo);
    // The sting bypasses the duck bus so it stays at full level while the bed dips.
    playOneShotCue(ctx, buffer, MUSIC_MILESTONE_STING_GAIN, master);
    const now = ctx.currentTime;
    const stingDurationSec = buffer.duration > 0 ? buffer.duration : 0.52;
    const releaseSec = MUSIC_DUCK_RELEASE_MS / 1000;
    duck.gain.cancelScheduledValues(now);
    duck.gain.setValueAtTime(MUSIC_DUCK_ON_MILESTONE, now);
    duck.gain.setValueAtTime(MUSIC_DUCK_ON_MILESTONE, now + stingDurationSec);
    duck.gain.linearRampToValueAtTime(1, now + stingDurationSec + releaseSec);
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

      const duck = ctx.createGain();
      duck.gain.setValueAtTime(1, ctx.currentTime);
      const master = ctx.createGain();
      master.gain.setValueAtTime(MUSIC_MASTER_GAIN, ctx.currentTime);
      const compressor = ctx.createDynamicsCompressor();
      configureLimiter(compressor, MUSIC_LIMITER_THRESHOLD_DBFS, ctx.currentTime);
      const output = ctx.createGain();
      output.gain.setValueAtTime(muted ? MUTE_GAIN : UNMUTE_GAIN, ctx.currentTime);
      duck.connect(master);
      master.connect(compressor);
      compressor.connect(output);
      output.connect(ctx.destination);
      musicDuckGain = duck;
      musicMasterGain = master;
      limiter = compressor;
      muteOutputGain = output;

      for (const key of MUSIC_CUE_KEYS) {
        if (isDisposed()) {
          break;
        }
        const entry = MUSIC_MANIFEST[key];
        const rawBytes = await loadBytes(entry.file);
        if (rawBytes.byteLength === 0) {
          throw new AudioUnavailableError(`Empty music asset: ${entry.file}`);
        }
        cueBuffers.set(key, await ctx.decodeAudioData(rawBytes));
      }

      if (!isDisposed()) {
        try {
          const stingBytes = await loadBytes(MUSIC_MILESTONE_STING_ASSET);
          if (stingBytes.byteLength > 0) {
            stingBuffer = await ctx.decodeAudioData(stingBytes);
          }
        } catch (stingError) {
          degradeToNoop('Milestone sting decode failed', stingError);
          return;
        }
      }

      if (isDisposed()) {
        dispose();
        return;
      }
      available = true;
    } catch (error) {
      degradeToNoop('Music initialization failed', error);
    }
  };

  const update = (snapshot: AudioSnapshot): void => {
    if (
      disposed ||
      !available ||
      context === null ||
      musicDuckGain === null ||
      musicMasterGain === null
    ) {
      return;
    }
    const ctx = context;
    const duck = musicDuckGain;
    const master = musicMasterGain;
    const nextState = snapshot.state;
    const level = snapshot.level;
    const combo = snapshot.combo;
    try {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch((error: unknown) => {
          degradeToNoop('AudioContext resume failed', error);
        });
      }

      if (nextState !== currentState) {
        const previousState = currentState;
        currentState = nextState;
        lastLevel = level;
        if (nextState === 'Title') {
          stopAllOneShots();
          stopGameplayStems();
          startTitleLoop(ctx, duck);
          firedMilestones.clear();
        } else if (nextState === 'Playing') {
          stopAllOneShots();
          stopTitleLoop();
          firedMilestones.clear();
          // GameOver -> Playing restarts the loop from the top with the base layer only.
          startGameplayStems(ctx, duck, previousState === 'GameOver' ? 0 : level);
        } else {
          stopTitleLoop();
          stopGameplayStems();
          stopAllOneShots();
          firedMilestones.clear();
          const gameOverBuffer = cueBuffers.get('gameOver');
          if (gameOverBuffer !== undefined) {
            playOneShotCue(ctx, gameOverBuffer, MUSIC_GAMEOVER_GAIN, duck);
          }
        }
        return;
      }

      if (nextState === 'Playing') {
        // A level drop inside Playing is a mid-run restart: rebuild the stems.
        if (level < lastLevel) {
          firedMilestones.clear();
          stopAllOneShots();
          startGameplayStems(ctx, duck, level);
          lastLevel = level;
          return;
        }
        lastLevel = level;

        const stems = gameplayStems;
        if (stems !== null) {
          const wantPercussion = level >= MUSIC_PERCUSSION_LEVEL;
          if (wantPercussion !== percussionActive) {
            percussionActive = wantPercussion;
            rampGain(
              ctx,
              stems.percussion.gain,
              wantPercussion ? 0 : MUSIC_GAMEPLAY_PERCUSSION_GAIN,
              wantPercussion ? MUSIC_GAMEPLAY_PERCUSSION_GAIN : 0,
              MUSIC_LAYER_FADE_MS,
            );
          }
          const wantHarmonic = level >= MUSIC_HARMONIC_LEVEL;
          if (wantHarmonic !== harmonicActive) {
            harmonicActive = wantHarmonic;
            rampGain(
              ctx,
              stems.harmonic.gain,
              wantHarmonic ? 0 : MUSIC_GAMEPLAY_HARMONIC_GAIN,
              wantHarmonic ? MUSIC_GAMEPLAY_HARMONIC_GAIN : 0,
              MUSIC_LAYER_FADE_MS,
            );
          }
        }

        if (combo === 0) {
          firedMilestones.clear();
        } else if (MUSIC_MILESTONE_STINGS.includes(combo) && !firedMilestones.has(combo)) {
          triggerMilestoneSting(ctx, master, duck, combo);
        }
      }
    } catch (error) {
      degradeToNoop('Music update failed', error);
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
      degradeToNoop('Music mute update failed', error);
    }
  };

  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    available = false;
    stopAllSources();
    currentState = null;
    lastLevel = -1;
    firedMilestones.clear();
    disconnectQuietly(musicDuckGain);
    disconnectQuietly(musicMasterGain);
    disconnectQuietly(limiter);
    disconnectQuietly(muteOutputGain);
    cueBuffers.clear();
    stingBuffer = null;
    const ctx = context;
    if (ctx !== null && ctx.state !== 'closed') {
      void ctx.close().catch(() => undefined);
    }
    context = null;
    musicDuckGain = null;
    musicMasterGain = null;
    limiter = null;
    muteOutputGain = null;
  };

  return {
    init,
    update,
    setMuted,
    isMuted: () => muted,
    isAvailable: () => available,
    getActiveLoopCount: () => {
      let count = 0;
      if (titleLoopNode !== null) {
        count += 1;
      }
      if (gameplayStems !== null) {
        count += 3;
      }
      return count;
    },
    dispose,
  };
}
