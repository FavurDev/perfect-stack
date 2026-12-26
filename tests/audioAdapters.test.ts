/**
 * Headless fake-port suite for the Aurora Slate audio adapters (Sprint 3 Task 3, Part 1 of 2).
 *
 * Verifies the shared Web Audio port contracts, the guarded browser context factory, the
 * no-op adapters, and the AC-1 SFX behaviour: ten-event manifest mapping, per-event gain
 * staging, the 12-voice concurrency bound, suspended-context resume handling, and asset
 * validation. Part 2 appends the music, failure-degradation, and lifecycle cases.
 *
 * Headless: Vitest's Node environment, no DOM, no real AudioContext, no audio hardware, no
 * timers, no filesystem I/O. Every Web Audio node is an in-memory fake implementing the
 * structural ports from `src/audio/types`.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Logger } from '../src/logging';
import {
  AUDIO_INIT_RETRY,
  AUDIO_UNAVAILABLE_WARNING_COUNT,
  AssetLoadError,
  AudioUnavailableError,
  MUTE_GAIN,
  UNMUTE_GAIN,
  createBrowserAudioContext,
} from '../src/audio/types';
import type {
  AudioBufferLike,
  AudioBufferSourceNodeLike,
  AudioByteLoader,
  AudioContextFactory,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  AudioSnapshot,
  DynamicsCompressorNodeLike,
  GainNodeLike,
} from '../src/audio/types';
import {
  SFX_EVENT_NAMES,
  SFX_LIMITER_THRESHOLD_DBFS,
  SFX_MANIFEST,
  SFX_MASTER_GAIN,
  SFX_MAX_CONCURRENT_VOICES,
  createNoopSfxPlayer,
  createSfxPlayer,
  validateSfxAssets,
} from '../src/audio/sfx';
import type { SfxEvent, SfxPlayer } from '../src/audio/sfx';
import {
  MUSIC_BPM,
  MUSIC_DUCK_ON_MILESTONE,
  MUSIC_DUCK_RELEASE_MS,
  MUSIC_GAMEOVER_GAIN,
  MUSIC_GAMEPLAY_BASE_GAIN,
  MUSIC_GAMEPLAY_HARMONIC_GAIN,
  MUSIC_GAMEPLAY_PERCUSSION_GAIN,
  MUSIC_HARMONIC_LEVEL,
  MUSIC_KEY,
  MUSIC_LAYER_FADE_MS,
  MUSIC_LIMITER_THRESHOLD_DBFS,
  MUSIC_LOOP_CROSSFADE_MS,
  MUSIC_MANIFEST,
  MUSIC_MASTER_GAIN,
  MUSIC_MILESTONE_STINGS,
  MUSIC_MILESTONE_STING_GAIN,
  MUSIC_PERCUSSION_LEVEL,
  MUSIC_STATE_FADE_MS,
  MUSIC_TITLE_GAIN,
  createMusicPlayer,
  createNoopMusicPlayer,
  validateMusicAssets,
} from '../src/audio/music';
import type { MusicPlayer } from '../src/audio/music';
import {
  DEFAULT_SIM_CONFIG,
  PERFECT_TOLERANCE_PX,
  computeOverlap,
  createRun,
  place,
  simulate,
  startRun,
  step,
} from '../src/simulation';
import type {
  GameState,
  PlacementResult,
  RunState,
  RunSummary,
  SimConfig,
  Slab,
} from '../src/simulation';

/** Number of microtask ticks used to settle fire-and-forget adapter promises. */
const MICROTASK_TICKS = 8;

/** Recorded call on a fake `AudioParam`. */
interface ParamCall {
  readonly method: 'setValueAtTime' | 'linearRampToValueAtTime' | 'cancelScheduledValues';
  readonly value: number | null;
  readonly time: number;
}

/** Recorded `start()` call on a fake buffer source. */
interface StartCall {
  readonly when: number | undefined;
  readonly offset: number | undefined;
  readonly duration: number | undefined;
}

/** In-memory `AudioParamLike` that records every scheduling call. */
class FakeAudioParam implements AudioParamLike {
  value = 0;
  readonly calls: ParamCall[] = [];

  setValueAtTime(value: number, startTime: number): void {
    this.value = value;
    this.calls.push({ method: 'setValueAtTime', value, time: startTime });
  }

  linearRampToValueAtTime(value: number, endTime: number): void {
    this.value = value;
    this.calls.push({ method: 'linearRampToValueAtTime', value, time: endTime });
  }

  cancelScheduledValues(cancelTime: number): void {
    this.calls.push({ method: 'cancelScheduledValues', value: null, time: cancelTime });
  }
}

/** In-memory `GainNodeLike` recording its gain parameter and outgoing connections. */
class FakeGainNode implements GainNodeLike {
  readonly gain = new FakeAudioParam();
  readonly connections: AudioNodeLike[] = [];
  disconnectCount = 0;

  connect(destination: AudioNodeLike): void {
    this.connections.push(destination);
  }

  disconnect(): void {
    this.disconnectCount += 1;
  }
}

/** In-memory `DynamicsCompressorNodeLike` recording its limiter parameters. */
class FakeCompressorNode implements DynamicsCompressorNodeLike {
  readonly threshold = new FakeAudioParam();
  readonly knee = new FakeAudioParam();
  readonly ratio = new FakeAudioParam();
  readonly attack = new FakeAudioParam();
  readonly release = new FakeAudioParam();
  readonly connections: AudioNodeLike[] = [];
  disconnectCount = 0;

  connect(destination: AudioNodeLike): void {
    this.connections.push(destination);
  }

  disconnect(): void {
    this.disconnectCount += 1;
  }
}

/** Decoded buffer double tagged with the logical asset path it was decoded from. */
class FakeAudioBuffer implements AudioBufferLike {
  readonly tag: string;
  readonly duration: number;
  readonly sampleRate = 44100;
  readonly numberOfChannels = 1;
  readonly length: number;

  constructor(tag: string, duration = 0.5) {
    this.tag = tag;
    this.duration = duration;
    this.length = Math.round(duration * this.sampleRate);
  }
}

/** In-memory `AudioBufferSourceNodeLike` with deterministic completion control. */
class FakeAudioBufferSourceNode implements AudioBufferSourceNodeLike {
  buffer: AudioBufferLike | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  onended: (() => void) | null = null;
  readonly startCalls: StartCall[] = [];
  readonly stopCalls: (number | undefined)[] = [];
  readonly connections: AudioNodeLike[] = [];
  disconnectCount = 0;
  private readonly failStart: boolean;

  constructor(failStart = false) {
    this.failStart = failStart;
  }

  connect(destination: AudioNodeLike): void {
    this.connections.push(destination);
  }

  disconnect(): void {
    this.disconnectCount += 1;
  }

  start(when?: number, offset?: number, duration?: number): void {
    if (this.failStart) {
      throw new Error('AudioBufferSourceNode.start failed');
    }
    this.startCalls.push({ when, offset, duration });
  }

  stop(when?: number): void {
    this.stopCalls.push(when);
  }

  /** Simulate natural playback completion by invoking the registered `onended` handler. */
  triggerEnded(): void {
    this.onended?.();
  }
}

/** Maps decoded `ArrayBuffer` instances back to the logical asset path that produced them. */
class AssetTagRegistry {
  private readonly tags = new WeakMap<ArrayBuffer, string>();

  register(buffer: ArrayBuffer, tag: string): void {
    this.tags.set(buffer, tag);
  }

  tagOf(buffer: ArrayBuffer): string {
    return this.tags.get(buffer) ?? 'unknown-asset';
  }
}

/** Injectable failure hooks for `FakeAudioContext`. */
interface FakeAudioContextOptions {
  readonly state?: 'suspended' | 'running' | 'closed';
  readonly failDecode?: boolean;
  readonly failCreateSource?: boolean;
  readonly failStart?: boolean;
  readonly failResume?: boolean;
}

/** In-memory `AudioContextLike` with node registries and injectable failure hooks. */
class FakeAudioContext implements AudioContextLike {
  currentTime = 0;
  state: 'suspended' | 'running' | 'closed';
  readonly destination: AudioNodeLike = {
    connect: () => undefined,
    disconnect: () => undefined,
  };
  readonly registry = new AssetTagRegistry();
  readonly gains: FakeGainNode[] = [];
  readonly compressors: FakeCompressorNode[] = [];
  readonly sources: FakeAudioBufferSourceNode[] = [];
  resumeCalls = 0;
  closeCalls = 0;
  private readonly options: FakeAudioContextOptions;

  constructor(options: FakeAudioContextOptions = {}) {
    this.options = options;
    this.state = options.state ?? 'running';
  }

  createGain(): GainNodeLike {
    const node = new FakeGainNode();
    this.gains.push(node);
    return node;
  }

  createDynamicsCompressor(): DynamicsCompressorNodeLike {
    const node = new FakeCompressorNode();
    this.compressors.push(node);
    return node;
  }

  createBufferSource(): AudioBufferSourceNodeLike {
    if (this.options.failCreateSource === true) {
      throw new Error('AudioContext.createBufferSource failed');
    }
    const node = new FakeAudioBufferSourceNode(this.options.failStart === true);
    this.sources.push(node);
    return node;
  }

  decodeAudioData(audioData: ArrayBuffer): Promise<AudioBufferLike> {
    if (this.options.failDecode === true) {
      return Promise.reject(new Error('AudioContext.decodeAudioData failed'));
    }
    return Promise.resolve(new FakeAudioBuffer(this.registry.tagOf(audioData)));
  }

  resume(): Promise<void> {
    this.resumeCalls += 1;
    if (this.options.failResume === true) {
      return Promise.reject(new Error('AudioContext.resume failed'));
    }
    this.state = 'running';
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.closeCalls += 1;
    this.state = 'closed';
    return Promise.resolve();
  }
}

/** Fault-injection options for `FakeAudioByteLoader`. */
interface FakeAudioByteLoaderOptions {
  readonly registry?: AssetTagRegistry;
  readonly missingAsset?: string;
  readonly emptyAsset?: string;
  readonly throwError?: Error;
}

/** In-memory `AudioByteLoader` returning tagged non-empty buffers for every manifest path. */
class FakeAudioByteLoader {
  readonly requested: string[] = [];
  readonly registry: AssetTagRegistry;
  readonly loadBytes: AudioByteLoader;
  private readonly options: FakeAudioByteLoaderOptions;

  constructor(options: FakeAudioByteLoaderOptions = {}) {
    this.options = options;
    this.registry = options.registry ?? new AssetTagRegistry();
    this.loadBytes = (assetPath) => this.resolve(assetPath);
  }

  private resolve(assetPath: string): Promise<ArrayBuffer> {
    this.requested.push(assetPath);
    if (this.options.throwError !== undefined) {
      return Promise.reject(this.options.throwError);
    }
    if (this.options.missingAsset === assetPath) {
      return Promise.reject(new Error(`Asset not found: ${assetPath}`));
    }
    if (this.options.emptyAsset === assetPath) {
      return Promise.resolve(new ArrayBuffer(0));
    }
    const buffer = new ArrayBuffer(8);
    this.registry.register(buffer, assetPath);
    return Promise.resolve(buffer);
  }
}

/** `Logger` port double whose four levels are observable spies. */
interface SpyLogger {
  readonly logger: Logger;
  readonly debug: ReturnType<typeof vi.fn<Logger['debug']>>;
  readonly info: ReturnType<typeof vi.fn<Logger['info']>>;
  readonly warn: ReturnType<typeof vi.fn<Logger['warn']>>;
  readonly error: ReturnType<typeof vi.fn<Logger['error']>>;
}

/** Create a `Logger` double with `vi.fn()` spies for every level. */
function createSpyLogger(): SpyLogger {
  const debug = vi.fn<Logger['debug']>();
  const info = vi.fn<Logger['info']>();
  const warn = vi.fn<Logger['warn']>();
  const error = vi.fn<Logger['error']>();
  return { logger: { debug, info, warn, error }, debug, info, warn, error };
}

/** Settle fire-and-forget adapter promises without real timers. */
async function flushMicrotasks(): Promise<void> {
  for (let tick = 0; tick < MICROTASK_TICKS; tick += 1) {
    await Promise.resolve();
  }
}

/** Await a promise expected to reject and return the rejection reason. */
async function captureRejection(promise: Promise<void>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected the promise to reject');
}

/** Return the first outgoing connection of a fake node, failing loudly when unconnected. */
function firstConnection(node: { readonly connections: readonly AudioNodeLike[] }): AudioNodeLike {
  const target = node.connections[0];
  if (target === undefined) {
    throw new Error('Expected the node to be connected to a destination');
  }
  return target;
}

/** Return the logical asset tag of the buffer assigned to a fake source node. */
function bufferTagOf(source: FakeAudioBufferSourceNode): string {
  const buffer = source.buffer;
  if (buffer === null) {
    throw new Error('Expected the source to have a decoded buffer');
  }
  if (!(buffer instanceof FakeAudioBuffer)) {
    throw new Error('Expected the source buffer to be a FakeAudioBuffer');
  }
  return buffer.tag;
}

/** Options accepted by the initialized SFX player fixture builder. */
interface SfxFixtureOptions {
  readonly contextOptions?: FakeAudioContextOptions;
  readonly loaderOptions?: FakeAudioByteLoaderOptions;
  readonly initialMuted?: boolean;
}

/** Initialized SFX player plus the fake ports it was built from. */
interface SfxFixture {
  readonly context: FakeAudioContext;
  readonly loader: FakeAudioByteLoader;
  readonly spy: SpyLogger;
  readonly player: SfxPlayer;
  readonly createContext: ReturnType<typeof vi.fn<AudioContextFactory>>;
}

/** Build and initialize an `SfxPlayer` over fake audio ports. */
async function createInitializedSfxPlayer(options: SfxFixtureOptions = {}): Promise<SfxFixture> {
  const context = new FakeAudioContext(options.contextOptions ?? {});
  const loader = new FakeAudioByteLoader({
    ...(options.loaderOptions ?? {}),
    registry: context.registry,
  });
  const spy = createSpyLogger();
  const createContext = vi.fn<AudioContextFactory>(() => context);
  const player = createSfxPlayer({
    logger: spy.logger,
    loadBytes: loader.loadBytes,
    createContext,
    ...(options.initialMuted === undefined ? {} : { initialMuted: options.initialMuted }),
  });
  await player.init();
  return { context, loader, spy, player, createContext };
}

describe('audio adapter shared ports and browser factory', () => {
  it('createBrowserAudioContext throws AudioUnavailableError when AudioContext is absent in Node', () => {
    // Arrange: headless Node exposes neither AudioContext constructor
    const audioGlobals = globalThis as unknown as {
      AudioContext?: unknown;
      webkitAudioContext?: unknown;
    };
    expect(audioGlobals.AudioContext).toBeUndefined();
    expect(audioGlobals.webkitAudioContext).toBeUndefined();

    // Act
    let caught: unknown;
    try {
      createBrowserAudioContext();
    } catch (error) {
      caught = error;
    }

    // Assert
    expect(caught).toBeInstanceOf(AudioUnavailableError);
    if (!(caught instanceof AudioUnavailableError)) {
      throw new Error('Expected createBrowserAudioContext to throw AudioUnavailableError');
    }
    expect(caught.name).toBe('AudioUnavailableError');
    expect(caught.code).toBe('AUD-001');
  });

  it('createNoopSfxPlayer and createNoopMusicPlayer are safe no-ops tracking mute state', async () => {
    // Arrange
    const sfx = createNoopSfxPlayer(false);
    const music = createNoopMusicPlayer(true);
    const sfxInitialMuted = sfx.isMuted();
    const musicInitialMuted = music.isMuted();

    // Act
    await sfx.init();
    await music.init();
    sfx.play('placement');
    music.update({ state: 'Playing', level: 6, combo: 3 });
    sfx.setMuted(true);
    music.setMuted(false);
    sfx.dispose();
    sfx.dispose();
    music.dispose();
    music.dispose();

    // Assert
    expect(sfxInitialMuted).toBe(false);
    expect(musicInitialMuted).toBe(true);
    expect(sfx.isAvailable()).toBe(false);
    expect(music.isAvailable()).toBe(false);
    expect(sfx.getActiveVoiceCount()).toBe(0);
    expect(music.getActiveLoopCount()).toBe(0);
    expect(sfx.isMuted()).toBe(true);
    expect(music.isMuted()).toBe(false);
  });
});

describe('SFX event mapping, gain staging, voice cap, and asset validation (AC-1)', () => {
  it('SFX_MANIFEST locks the ten event names, files, and per-event gains from the audio direction', () => {
    // Arrange
    const expected: readonly (readonly [SfxEvent, string, number])[] = [
      ['placement', 'src/assets/sfx/placement.wav', 0.85],
      ['perfect', 'src/assets/sfx/perfect.wav', 0.95],
      ['slice', 'src/assets/sfx/slice.wav', 0.8],
      ['overhangFall', 'src/assets/sfx/overhang-fall.wav', 0.7],
      ['comboMilestone', 'src/assets/sfx/combo-milestone.wav', 0.9],
      ['miss', 'src/assets/sfx/miss.wav', 0.9],
      ['gameOver', 'src/assets/sfx/game-over.wav', 0.85],
      ['uiStart', 'src/assets/sfx/ui-start.wav', 0.75],
      ['uiRestart', 'src/assets/sfx/ui-restart.wav', 0.75],
      ['muteToggle', 'src/assets/sfx/mute-toggle.wav', 0.65],
    ];

    // Act
    const actual = SFX_EVENT_NAMES.map(
      (event) => [event, SFX_MANIFEST[event].file, SFX_MANIFEST[event].gain] as const,
    );

    // Assert
    expect(actual).toEqual(expected);
    expect(SFX_MASTER_GAIN).toBe(0.8);
    expect(SFX_LIMITER_THRESHOLD_DBFS).toBe(-1);
    expect(SFX_MAX_CONCURRENT_VOICES).toBe(12);
    expect(MUTE_GAIN).toBe(0);
    expect(UNMUTE_GAIN).toBe(1);
  });

  it('SfxPlayer maps each of the ten SfxEvent names to its distinct manifest asset and per-event gain', async () => {
    // Arrange
    const fixture = await createInitializedSfxPlayer();

    // Act
    for (const event of SFX_EVENT_NAMES) {
      fixture.player.play(event);
    }

    // Assert: ten sources started once each, none looping
    const startedSources = fixture.context.sources.filter((source) => source.startCalls.length > 0);
    expect(startedSources).toHaveLength(SFX_EVENT_NAMES.length);
    expect(startedSources.every((source) => !source.loop)).toBe(true);

    // Assert: bus chain eventGain -> master (0.8) -> limiter (-1) -> mute output (1) -> destination
    const masterGain = fixture.context.gains.find((gain) => gain.gain.value === SFX_MASTER_GAIN);
    if (masterGain === undefined) {
      throw new Error('Expected an SFX master gain node at SFX_MASTER_GAIN');
    }
    const limiter = firstConnection(masterGain);
    expect(limiter).toBeInstanceOf(FakeCompressorNode);
    if (!(limiter instanceof FakeCompressorNode)) {
      throw new Error('Expected the SFX master gain to feed a limiter');
    }
    expect(limiter.threshold.value).toBe(SFX_LIMITER_THRESHOLD_DBFS);

    const muteOutput = firstConnection(limiter);
    expect(muteOutput).toBeInstanceOf(FakeGainNode);
    if (!(muteOutput instanceof FakeGainNode)) {
      throw new Error('Expected the limiter to feed the mute output gain');
    }
    expect(muteOutput.gain.value).toBe(UNMUTE_GAIN);
    expect(firstConnection(muteOutput)).toBe(fixture.context.destination);

    // Assert: each event selects its own asset and per-event gain feeding the master bus
    const tags: string[] = [];
    for (const [index, event] of SFX_EVENT_NAMES.entries()) {
      const source = startedSources[index];
      if (source === undefined) {
        throw new Error(`Expected a started source for ${event}`);
      }
      tags.push(bufferTagOf(source));
      const eventGain = firstConnection(source);
      expect(eventGain).toBeInstanceOf(FakeGainNode);
      if (!(eventGain instanceof FakeGainNode)) {
        throw new Error(`Expected an event gain node for ${event}`);
      }
      expect(eventGain.gain.value).toBe(SFX_MANIFEST[event].gain);
      expect(eventGain.connections).toContain(masterGain);
    }
    expect(tags).toEqual(SFX_EVENT_NAMES.map((event) => SFX_MANIFEST[event].file));
    expect(new Set(tags).size).toBe(SFX_EVENT_NAMES.length);
  });

  it('SfxPlayer enforces SFX_MAX_CONCURRENT_VOICES (12) by evicting oldest voices', async () => {
    // Arrange
    const fixture = await createInitializedSfxPlayer();
    const counts: number[] = [];

    // Act: sixteen rapid plays while every source stays active
    for (let index = 0; index < 16; index += 1) {
      fixture.player.play('placement');
      counts.push(fixture.player.getActiveVoiceCount());
    }

    // Assert: the active count never exceeds the cap and saturates at 12
    expect(counts.every((count) => count <= SFX_MAX_CONCURRENT_VOICES)).toBe(true);
    expect(Math.max(...counts)).toBe(SFX_MAX_CONCURRENT_VOICES);
    expect(counts[11]).toBe(SFX_MAX_CONCURRENT_VOICES);
    expect(counts[15]).toBe(SFX_MAX_CONCURRENT_VOICES);

    // Assert: the four oldest voices were stopped and disconnected
    const sources = fixture.context.sources;
    expect(sources).toHaveLength(16);
    for (const evicted of sources.slice(0, 4)) {
      expect(evicted.stopCalls).toContain(0);
      expect(evicted.disconnectCount).toBeGreaterThan(0);
    }

    // Act: complete the remaining twelve voices deterministically
    for (const active of sources.slice(4)) {
      active.triggerEnded();
    }

    // Assert
    expect(fixture.player.getActiveVoiceCount()).toBe(0);
  });

  it('SfxPlayer resumes a suspended AudioContext on play and degrades if resume rejects', async () => {
    // Arrange: a suspended context whose resume resolves
    const resolving = await createInitializedSfxPlayer({ contextOptions: { state: 'suspended' } });

    // Act
    resolving.player.play('uiStart');
    await flushMicrotasks();

    // Assert: resume was requested once and the player stayed available
    expect(resolving.context.resumeCalls).toBe(1);
    expect(resolving.player.isAvailable()).toBe(true);
    expect(resolving.spy.warn).not.toHaveBeenCalled();
    expect(resolving.context.sources.filter((source) => source.startCalls.length > 0)).toHaveLength(
      1,
    );

    // Arrange: a suspended context whose resume rejects
    const rejecting = await createInitializedSfxPlayer({
      contextOptions: { state: 'suspended', failResume: true },
    });

    // Act
    rejecting.player.play('uiStart');
    await flushMicrotasks();

    // Assert: the adapter degrades to a no-op with exactly one AUD-001 warning
    expect(rejecting.context.resumeCalls).toBe(1);
    expect(rejecting.player.isAvailable()).toBe(false);
    expect(rejecting.spy.warn).toHaveBeenCalledTimes(1);
    const warnContext = rejecting.spy.warn.mock.calls[0]?.[0];
    expect(warnContext?.code).toBe('AUD-001');
    expect(warnContext?.errorName).toBe('AudioUnavailableError');
  });

  it('validateSfxAssets succeeds when all 10 files resolve and throws AssetLoadError naming a missing or empty asset', async () => {
    // Arrange
    const complete = new FakeAudioByteLoader();
    const missing = new FakeAudioByteLoader({ missingAsset: 'src/assets/sfx/slice.wav' });
    const empty = new FakeAudioByteLoader({ emptyAsset: 'src/assets/sfx/miss.wav' });

    // Act / Assert: every manifest file resolves
    await expect(validateSfxAssets(complete.loadBytes)).resolves.toBeUndefined();
    expect(complete.requested).toEqual(SFX_EVENT_NAMES.map((event) => SFX_MANIFEST[event].file));

    // Act / Assert: a missing asset is named by AssetLoadError
    const missingError = await captureRejection(validateSfxAssets(missing.loadBytes));
    expect(missingError).toBeInstanceOf(AssetLoadError);
    if (!(missingError instanceof AssetLoadError)) {
      throw new Error('Expected AssetLoadError for a missing SFX asset');
    }
    expect(missingError.code).toBe('AST-001');
    expect(missingError.asset).toBe('src/assets/sfx/slice.wav');

    // Act / Assert: an empty asset buffer is named by AssetLoadError
    const emptyError = await captureRejection(validateSfxAssets(empty.loadBytes));
    expect(emptyError).toBeInstanceOf(AssetLoadError);
    if (!(emptyError instanceof AssetLoadError)) {
      throw new Error('Expected AssetLoadError for an empty SFX asset');
    }
    expect(emptyError.code).toBe('AST-001');
    expect(emptyError.asset).toBe('src/assets/sfx/miss.wav');
  });
});

/** Music manifest paths are mapped by the shared loader so Part 2 can reuse the fixtures. */
const MUSIC_MANIFEST_FILES = Object.values(MUSIC_MANIFEST).map((entry) => entry.file);

describe('shared fixture sanity', () => {
  it('FakeAudioByteLoader tags every SFX and music manifest path with a distinct non-empty buffer', async () => {
    // Arrange
    const loader = new FakeAudioByteLoader();

    // Act
    const sfxBuffers = await Promise.all(
      SFX_EVENT_NAMES.map((event) => loader.loadBytes(SFX_MANIFEST[event].file)),
    );
    const musicBuffers = await Promise.all(
      MUSIC_MANIFEST_FILES.map((file) => loader.loadBytes(file)),
    );

    // Assert
    expect(sfxBuffers.every((buffer) => buffer.byteLength > 0)).toBe(true);
    expect(musicBuffers.every((buffer) => buffer.byteLength > 0)).toBe(true);
    expect(new Set(sfxBuffers).size).toBe(SFX_EVENT_NAMES.length);
    expect(new Set(musicBuffers).size).toBe(MUSIC_MANIFEST_FILES.length);
    expect(loader.registry.tagOf(sfxBuffers[0] ?? new ArrayBuffer(0))).toBe(
      SFX_MANIFEST.placement.file,
    );
  });
});
// -----------------------------------------------------------------------------
// Part 2 of 2 — music reactive layers, failure degradation, and lifecycle cases.
// -----------------------------------------------------------------------------

/** Options accepted by the initialized music player fixture builder. */
interface MusicFixtureOptions {
  readonly contextOptions?: FakeAudioContextOptions;
  readonly loaderOptions?: FakeAudioByteLoaderOptions;
  readonly initialMuted?: boolean;
}

/** Initialized music player plus the fake ports it was built from. */
interface MusicFixture {
  readonly context: FakeAudioContext;
  readonly loader: FakeAudioByteLoader;
  readonly spy: SpyLogger;
  readonly player: MusicPlayer;
  readonly createContext: ReturnType<typeof vi.fn<AudioContextFactory>>;
}

/** Build and initialize a `MusicPlayer` over fake audio ports. */
async function createInitializedMusicPlayer(
  options: MusicFixtureOptions = {},
): Promise<MusicFixture> {
  const context = new FakeAudioContext(options.contextOptions ?? {});
  const loader = new FakeAudioByteLoader({
    ...(options.loaderOptions ?? {}),
    registry: context.registry,
  });
  const spy = createSpyLogger();
  const createContext = vi.fn<AudioContextFactory>(() => context);
  const player = createMusicPlayer({
    logger: spy.logger,
    loadBytes: loader.loadBytes,
    createContext,
    ...(options.initialMuted === undefined ? {} : { initialMuted: options.initialMuted }),
  });
  await player.init();
  return { context, loader, spy, player, createContext };
}

/** Resolved music bus nodes: duck -> master -> limiter -> mute output -> destination. */
interface MusicBus {
  readonly duck: FakeGainNode;
  readonly master: FakeGainNode;
  readonly limiter: FakeCompressorNode;
  readonly muteOutput: FakeGainNode;
}

/** Locate the music bus nodes created during `MusicPlayer.init()`. */
function findMusicBus(context: FakeAudioContext): MusicBus {
  const master = context.gains.find((gain) => gain.gain.value === MUSIC_MASTER_GAIN);
  if (master === undefined) {
    throw new Error('Expected a music master gain node at MUSIC_MASTER_GAIN');
  }
  const limiter = firstConnection(master);
  if (!(limiter instanceof FakeCompressorNode)) {
    throw new Error('Expected the music master gain to feed a limiter');
  }
  const muteOutput = firstConnection(limiter);
  if (!(muteOutput instanceof FakeGainNode)) {
    throw new Error('Expected the music limiter to feed the mute output gain');
  }
  // The duck gain is created during init before any one-shot gain, so the first gain
  // feeding the master is the duck bus.
  const duck = context.gains.find((gain) => gain.connections.includes(master));
  if (duck === undefined) {
    throw new Error('Expected a music duck gain feeding the music master gain');
  }
  return { duck, master, limiter, muteOutput };
}

/** Resolved SFX bus nodes: master -> limiter -> mute output -> destination. */
interface SfxBus {
  readonly master: FakeGainNode;
  readonly limiter: FakeCompressorNode;
  readonly muteOutput: FakeGainNode;
}

/** Locate the SFX bus nodes created during `SfxPlayer.init()`. */
function findSfxBus(context: FakeAudioContext): SfxBus {
  const master = context.gains.find((gain) => gain.gain.value === SFX_MASTER_GAIN);
  if (master === undefined) {
    throw new Error('Expected an SFX master gain node at SFX_MASTER_GAIN');
  }
  const limiter = firstConnection(master);
  if (!(limiter instanceof FakeCompressorNode)) {
    throw new Error('Expected the SFX master gain to feed a limiter');
  }
  const muteOutput = firstConnection(limiter);
  if (!(muteOutput instanceof FakeGainNode)) {
    throw new Error('Expected the SFX limiter to feed the mute output gain');
  }
  return { master, limiter, muteOutput };
}

/** Return the gain node a fake source feeds, failing loudly when it feeds something else. */
function gainOf(source: FakeAudioBufferSourceNode): FakeGainNode {
  const target = firstConnection(source);
  if (!(target instanceof FakeGainNode)) {
    throw new Error('Expected the source to feed a gain node');
  }
  return target;
}

/** Return only the `linearRampToValueAtTime` calls recorded on a fake param. */
function rampCalls(param: FakeAudioParam): ParamCall[] {
  return param.calls.filter((call) => call.method === 'linearRampToValueAtTime');
}

/** Return only the `setValueAtTime` calls recorded on a fake param. */
function setValueCalls(param: FakeAudioParam): ParamCall[] {
  return param.calls.filter((call) => call.method === 'setValueAtTime');
}

/** Return a recorded param call by index, failing loudly when the index is absent. */
function callAt(calls: readonly ParamCall[], index: number): ParamCall {
  const call = calls[index];
  if (call === undefined) {
    throw new Error(`Expected a param call at index ${String(index)}`);
  }
  return call;
}

/** Return the most recent `setValueAtTime` call recorded on a fake param. */
function lastSetValue(param: FakeAudioParam): ParamCall {
  const calls = setValueCalls(param);
  return callAt(calls, calls.length - 1);
}

/** Return a recorded source by index, failing loudly when the index is absent. */
function sourceAt(
  sources: readonly FakeAudioBufferSourceNode[],
  index: number,
): FakeAudioBufferSourceNode {
  const source = sources[index];
  if (source === undefined) {
    throw new Error(`Expected a source at index ${String(index)}`);
  }
  return source;
}

/** Return the single recorded source, failing loudly when there is not exactly one. */
function onlySource(sources: readonly FakeAudioBufferSourceNode[]): FakeAudioBufferSourceNode {
  if (sources.length !== 1) {
    throw new Error(`Expected exactly one source, received ${String(sources.length)}`);
  }
  return sourceAt(sources, 0);
}

/** A promise plus its externally callable resolver. */
interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
}

/** Create a deferred promise resolved explicitly by the test. */
function createDeferred<T>(): Deferred<T> {
  let resolveFn: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => {
    resolveFn = resolve;
  });
  return {
    promise,
    resolve: (value: T): void => {
      if (resolveFn === undefined) {
        throw new Error('Deferred resolver is unavailable');
      }
      resolveFn(value);
    },
  };
}

/** Loader whose every request waits on a shared gate before resolving tagged bytes. */
interface DeferredLoader {
  readonly loadBytes: AudioByteLoader;
  readonly requested: string[];
}

/** Create an `AudioByteLoader` that blocks on `gate` before returning tagged bytes. */
function createDeferredLoader(registry: AssetTagRegistry, gate: Promise<void>): DeferredLoader {
  const requested: string[] = [];
  const loadBytes: AudioByteLoader = async (assetPath) => {
    requested.push(assetPath);
    await gate;
    const buffer = new ArrayBuffer(8);
    registry.register(buffer, assetPath);
    return buffer;
  };
  return { loadBytes, requested };
}

/** Maximum number of fixed steps any bounded search helper may advance. */
const STEP_BUDGET = 5000;

/** Return the top slab of a tower, failing loudly when the tower is empty. */
function topSlab(state: RunState): Slab {
  const top = state.tower[state.tower.length - 1];
  if (top === undefined) {
    throw new Error('Expected the tower to contain at least one slab');
  }
  return top;
}

/** Return the active slab, failing loudly when none is present. */
function activeSlabOf(state: RunState): Slab {
  if (state.activeSlab === null) {
    throw new Error('Expected an active moving slab');
  }
  return state.activeSlab;
}

/** Narrow a placement outcome result away from the deterministic no-op variant. */
function resolvedResult(result: PlacementResult | { readonly kind: 'noop' }): PlacementResult {
  if (result.kind === 'noop') {
    throw new Error('Expected a resolved placement result, received a noop');
  }
  return result;
}

/**
 * Advance a run by at least one fixed step until the active slab satisfies the
 * predicate, within a fixed step budget.
 */
function advanceUntil(
  state: RunState,
  config: SimConfig,
  predicate: (current: RunState) => boolean,
): RunState {
  let current = step(state, config);
  for (let steps = 1; steps <= STEP_BUDGET; steps += 1) {
    if (predicate(current)) {
      return current;
    }
    current = step(current, config);
  }
  throw new Error(`advanceUntil exceeded its ${String(STEP_BUDGET)}-step budget`);
}

/** Predicate for an ordinary sliced placement: off-center, overlapping, with overhang. */
function isOrdinarySuccess(state: RunState): boolean {
  const active = activeSlabOf(state);
  const support = topSlab(state);
  const offset = Math.abs(active.centerX - support.centerX);
  const overlap = computeOverlap(support, active);
  return (
    offset > PERFECT_TOLERANCE_PX &&
    offset <= 60 &&
    overlap.overlapWidth > 0 &&
    overlap.overhangWidth > 0
  );
}

/** Predicate for a Perfect placement: overlapping and within the inclusive tolerance. */
function isPerfectAlignment(state: RunState): boolean {
  const active = activeSlabOf(state);
  const support = topSlab(state);
  const offset = Math.abs(active.centerX - support.centerX);
  return offset <= PERFECT_TOLERANCE_PX && computeOverlap(support, active).overlapWidth > 0;
}

/** Predicate for a complete miss: the active slab does not overlap the support at all. */
function isCompleteMiss(state: RunState): boolean {
  const active = activeSlabOf(state);
  return computeOverlap(topSlab(state), active).overlapWidth === 0;
}

/** Placement kinds the deterministic replay schedule can request. */
type PlacementPlan = 'ordinary' | 'perfect' | 'miss';

/** Deterministic placement schedule plus the resolved kind of each placement. */
interface PlacementSchedule {
  readonly placementSteps: readonly number[];
  readonly kinds: readonly PlacementResult['kind'][];
}

/** Select the alignment predicate for a planned placement kind. */
function predicateForPlan(planned: PlacementPlan): (current: RunState) => boolean {
  if (planned === 'ordinary') {
    return isOrdinarySuccess;
  }
  if (planned === 'perfect') {
    return isPerfectAlignment;
  }
  return isCompleteMiss;
}

/** Build a deterministic placement-step schedule for a seed and placement plan. */
function buildPlacementSchedule(
  seed: number,
  plan: readonly PlacementPlan[],
  config: SimConfig = DEFAULT_SIM_CONFIG,
): PlacementSchedule {
  let state = startRun(createRun(seed, config), config);
  const placementSteps: number[] = [];
  const kinds: PlacementResult['kind'][] = [];
  for (const planned of plan) {
    state = advanceUntil(state, config, predicateForPlan(planned));
    const outcome = place(state, config, { expectedStep: state.step });
    const result = resolvedResult(outcome.result);
    placementSteps.push(state.step);
    kinds.push(result.kind);
    state = outcome.state;
  }
  return { placementSteps, kinds };
}

/** Read-only audio snapshot derived from authoritative run state. */
function audioSnapshotOf(state: RunState): AudioSnapshot {
  return { state: state.state, level: state.level, combo: state.combo };
}

/** Build a read-only audio snapshot from explicit fields. */
function snapshotOf(state: GameState, level: number, combo: number): AudioSnapshot {
  return { state, level, combo };
}

/** Initialized SFX + Music adapters sharing one fake context, plus their ports. */
interface AudioPair {
  readonly sfx: SfxPlayer;
  readonly music: MusicPlayer;
  readonly context: FakeAudioContext;
  readonly spy: SpyLogger;
  readonly createContext: ReturnType<typeof vi.fn<AudioContextFactory>>;
}

/** Options accepted by the audio pair fixture builder. */
interface AudioPairOptions {
  readonly initialMuted?: boolean;
}

/** Build and initialize an SFX + Music pair over one shared fake context. */
async function createAudioPair(options: AudioPairOptions = {}): Promise<AudioPair> {
  const context = new FakeAudioContext();
  const loader = new FakeAudioByteLoader({ registry: context.registry });
  const spy = createSpyLogger();
  const createContext = vi.fn<AudioContextFactory>(() => context);
  const shared = {
    logger: spy.logger,
    loadBytes: loader.loadBytes,
    createContext,
    ...(options.initialMuted === undefined ? {} : { initialMuted: options.initialMuted }),
  };
  const sfx = createSfxPlayer(shared);
  const music = createMusicPlayer(shared);
  await sfx.init();
  await music.init();
  return { sfx, music, context, spy, createContext };
}

/** Build an SFX + Music pair whose context factory always throws. */
async function createFailingAudioPair(): Promise<AudioPair> {
  const context = new FakeAudioContext();
  const loader = new FakeAudioByteLoader({ registry: context.registry });
  const spy = createSpyLogger();
  const createContext = vi.fn<AudioContextFactory>(() => {
    throw new AudioUnavailableError('AudioContext creation failed');
  });
  const shared = { logger: spy.logger, loadBytes: loader.loadBytes, createContext };
  const sfx = createSfxPlayer(shared);
  const music = createMusicPlayer(shared);
  await sfx.init();
  await music.init();
  return { sfx, music, context, spy, createContext };
}

/**
 * Run the public simulation loop for a placement schedule while feeding read-only
 * snapshots and placement events to the audio adapters, returning the run summary.
 */
function runWithAudio(
  seed: number,
  placementSteps: readonly number[],
  audio: AudioPair,
  config: SimConfig = DEFAULT_SIM_CONFIG,
): RunSummary {
  let state = startRun(createRun(seed, config), config);
  audio.music.update(audioSnapshotOf(state));
  audio.sfx.play('uiStart');
  const comboSequence: number[] = [];
  let deathStep: number | null = null;
  for (const targetStep of placementSteps) {
    if (state.state === 'GameOver') {
      break;
    }
    while (state.step < targetStep) {
      state = step(state, config);
    }
    const outcome = place(state, config, { expectedStep: targetStep });
    state = outcome.state;
    if (outcome.result.kind !== 'noop') {
      const result = outcome.result;
      comboSequence.push(result.comboAfter);
      if (result.kind === 'miss') {
        deathStep = state.step;
        audio.sfx.play('miss');
        audio.sfx.play('gameOver');
      } else if (result.kind === 'perfect') {
        audio.sfx.play('perfect');
        if (result.milestoneFired) {
          audio.sfx.play('comboMilestone');
        }
      } else {
        audio.sfx.play('placement');
        if (result.overhangWidth > 0) {
          audio.sfx.play('slice');
        }
      }
    }
    audio.music.update(audioSnapshotOf(state));
  }
  return {
    seed: state.seed,
    finalScore: state.score,
    bestCombo: state.bestCombo,
    deathStep,
    supportWidths: state.tower.map((slab) => slab.width),
    supportCenters: state.tower.map((slab) => slab.centerX),
    comboSequence,
    configVersion: config.configVersion,
  };
}

/** Injected audio fault used to verify no-op degradation. */
interface FaultCase {
  readonly name: string;
  readonly contextOptions?: FakeAudioContextOptions;
  readonly failCreateContext?: boolean;
}

/** The four injected faults required by AC-3. */
const FAULT_CASES: readonly FaultCase[] = [
  { name: 'createContext throws', failCreateContext: true },
  { name: 'context state is closed', contextOptions: { state: 'closed' } },
  { name: 'decodeAudioData rejects', contextOptions: { failDecode: true } },
  { name: 'createBufferSource throws', contextOptions: { failCreateSource: true } },
];

/** Adapter options accepted by the faulty-adapter fixture builder. */
interface FaultyAdapterOptions {
  readonly logger: Logger;
  readonly loadBytes: AudioByteLoader;
  readonly createContext: AudioContextFactory;
}

/** Faulty adapter plus the fake ports it was built from. */
interface FaultyAdapter<T> {
  readonly context: FakeAudioContext;
  readonly spy: SpyLogger;
  readonly createContext: ReturnType<typeof vi.fn<AudioContextFactory>>;
  readonly player: T;
}

/** Build and initialize one adapter over ports configured to fail with `fault`. */
async function createFaultyAdapter<T extends SfxPlayer | MusicPlayer>(
  fault: FaultCase,
  build: (options: FaultyAdapterOptions) => T,
): Promise<FaultyAdapter<T>> {
  const context = new FakeAudioContext(fault.contextOptions ?? {});
  const loader = new FakeAudioByteLoader({ registry: context.registry });
  const spy = createSpyLogger();
  const createContext = vi.fn<AudioContextFactory>(() => {
    if (fault.failCreateContext === true) {
      throw new AudioUnavailableError('AudioContext creation failed');
    }
    return context;
  });
  const player = build({ logger: spy.logger, loadBytes: loader.loadBytes, createContext });
  await player.init();
  return { context, spy, createContext, player };
}

describe('Music Reactive Layers, State Machine, Milestone Stings, and Asset Validation (AC-2)', () => {
  it('MUSIC_MANIFEST and music constants lock the five cues, thresholds, and gain staging', () => {
    // Arrange / Act
    const cueFiles = [
      MUSIC_MANIFEST.gameplayBase.file,
      MUSIC_MANIFEST.gameplayPercussion.file,
      MUSIC_MANIFEST.gameplayHarmonic.file,
      MUSIC_MANIFEST.titleLoop.file,
      MUSIC_MANIFEST.gameOver.file,
    ];

    // Assert
    expect(cueFiles).toEqual([
      'src/assets/music/gameplay-loop.ogg',
      'src/assets/music/gameplay-percussion.ogg',
      'src/assets/music/gameplay-harmonic.ogg',
      'src/assets/music/title-loop.ogg',
      'src/assets/music/gameover.ogg',
    ]);
    expect(MUSIC_MANIFEST.gameplayBase.loop).toBe(true);
    expect(MUSIC_MANIFEST.gameplayPercussion.loop).toBe(true);
    expect(MUSIC_MANIFEST.gameplayHarmonic.loop).toBe(true);
    expect(MUSIC_MANIFEST.titleLoop.loop).toBe(true);
    expect(MUSIC_MANIFEST.gameOver.loop).toBe(false);
    expect(MUSIC_BPM).toBe(96);
    expect(MUSIC_KEY).toBe('D minor');
    expect(MUSIC_PERCUSSION_LEVEL).toBe(3);
    expect(MUSIC_HARMONIC_LEVEL).toBe(6);
    expect(MUSIC_MILESTONE_STINGS).toEqual([3, 5, 10]);
    expect(MUSIC_LAYER_FADE_MS).toBe(400);
    expect(MUSIC_LOOP_CROSSFADE_MS).toBe(0);
    expect(MUSIC_STATE_FADE_MS).toBe(250);
    expect(MUSIC_TITLE_GAIN).toBe(0.55);
    expect(MUSIC_GAMEPLAY_BASE_GAIN).toBe(0.5);
    expect(MUSIC_GAMEPLAY_PERCUSSION_GAIN).toBe(0.35);
    expect(MUSIC_GAMEPLAY_HARMONIC_GAIN).toBe(0.3);
    expect(MUSIC_GAMEOVER_GAIN).toBe(0.6);
    expect(MUSIC_MILESTONE_STING_GAIN).toBe(0.45);
    expect(MUSIC_MASTER_GAIN).toBe(0.7);
    expect(MUSIC_LIMITER_THRESHOLD_DBFS).toBe(-1);
    expect(MUSIC_DUCK_ON_MILESTONE).toBe(0.5);
    expect(MUSIC_DUCK_RELEASE_MS).toBe(300);
  });

  it('MusicPlayer follows Title -> Playing -> GameOver -> Playing -> Title state machine transitions', async () => {
    // Arrange
    const fixture = await createInitializedMusicPlayer();
    const bus = findMusicBus(fixture.context);
    expect(bus.master.gain.value).toBe(MUSIC_MASTER_GAIN);
    expect(bus.limiter.threshold.value).toBe(MUSIC_LIMITER_THRESHOLD_DBFS);
    expect(bus.muteOutput.gain.value).toBe(UNMUTE_GAIN);
    expect(firstConnection(bus.muteOutput)).toBe(fixture.context.destination);
    expect(bus.duck.gain.value).toBe(1);
    const loopCounts: number[] = [];

    // Act: Title
    fixture.player.update(snapshotOf('Title', 0, 0));
    loopCounts.push(fixture.player.getActiveLoopCount());

    // Assert: title loop is a looping source ramped to MUSIC_TITLE_GAIN over MUSIC_STATE_FADE_MS
    expect(fixture.player.getActiveLoopCount()).toBe(1);
    const titleSource = onlySource(fixture.context.sources);
    expect(bufferTagOf(titleSource)).toBe(MUSIC_MANIFEST.titleLoop.file);
    expect(titleSource.loop).toBe(true);
    const titleGain = gainOf(titleSource);
    expect(titleGain.connections).toContain(bus.duck);
    const titleRamp = callAt(rampCalls(titleGain.gain), 0);
    expect(titleRamp.value).toBe(MUSIC_TITLE_GAIN);
    expect(titleRamp.time).toBeCloseTo(MUSIC_STATE_FADE_MS / 1000, 10);

    // Act: Title -> Playing
    fixture.player.update(snapshotOf('Playing', 0, 0));
    loopCounts.push(fixture.player.getActiveLoopCount());

    // Assert: title loop stopped, three phase-locked stems started at one startTime
    expect(titleSource.stopCalls).toContain(0);
    expect(titleSource.disconnectCount).toBeGreaterThan(0);
    expect(fixture.player.getActiveLoopCount()).toBe(3);
    const stems = fixture.context.sources.slice(1);
    expect(stems).toHaveLength(3);
    expect(stems.map((source) => bufferTagOf(source))).toEqual([
      MUSIC_MANIFEST.gameplayBase.file,
      MUSIC_MANIFEST.gameplayPercussion.file,
      MUSIC_MANIFEST.gameplayHarmonic.file,
    ]);
    expect(stems.every((source) => source.loop)).toBe(true);
    expect(stems.map((source) => source.startCalls[0]?.when)).toEqual([0, 0, 0]);
    const baseGain = gainOf(sourceAt(stems, 0));
    const percGain = gainOf(sourceAt(stems, 1));
    const harmGain = gainOf(sourceAt(stems, 2));
    expect(baseGain.connections).toContain(bus.duck);
    expect(percGain.connections).toContain(bus.duck);
    expect(harmGain.connections).toContain(bus.duck);
    const baseRamp = callAt(rampCalls(baseGain.gain), 0);
    expect(baseRamp.value).toBe(MUSIC_GAMEPLAY_BASE_GAIN);
    expect(baseRamp.time).toBeCloseTo(MUSIC_STATE_FADE_MS / 1000, 10);
    expect(percGain.gain.value).toBe(0);
    expect(harmGain.gain.value).toBe(0);

    // Act: Playing -> GameOver
    fixture.player.update(snapshotOf('GameOver', 5, 0));
    loopCounts.push(fixture.player.getActiveLoopCount());

    // Assert: stems stopped, gameover one-shot routed through the duck bus
    expect(fixture.player.getActiveLoopCount()).toBe(0);
    expect(stems.every((source) => source.stopCalls.includes(0))).toBe(true);
    const gameOverSource = sourceAt(fixture.context.sources, 4);
    expect(bufferTagOf(gameOverSource)).toBe(MUSIC_MANIFEST.gameOver.file);
    expect(gameOverSource.loop).toBe(false);
    const gameOverGain = gainOf(gameOverSource);
    expect(gameOverGain.gain.value).toBe(MUSIC_GAMEOVER_GAIN);
    expect(gameOverGain.connections).toContain(bus.duck);

    // Act: GameOver -> Playing
    fixture.player.update(snapshotOf('Playing', 0, 0));
    loopCounts.push(fixture.player.getActiveLoopCount());

    // Assert: gameover one-shot stopped, fresh stems with base only
    expect(gameOverSource.stopCalls).toContain(0);
    expect(fixture.player.getActiveLoopCount()).toBe(3);
    const restartedStems = fixture.context.sources.slice(5);
    expect(restartedStems).toHaveLength(3);
    expect(restartedStems.every((source) => source.loop)).toBe(true);
    expect(gainOf(sourceAt(restartedStems, 0)).gain.value).toBe(MUSIC_GAMEPLAY_BASE_GAIN);
    expect(gainOf(sourceAt(restartedStems, 1)).gain.value).toBe(0);
    expect(gainOf(sourceAt(restartedStems, 2)).gain.value).toBe(0);

    // Act: Playing -> Title
    fixture.player.update(snapshotOf('Title', 0, 0));
    loopCounts.push(fixture.player.getActiveLoopCount());

    // Assert: stems stopped, a fresh title loop started
    expect(restartedStems.every((source) => source.stopCalls.includes(0))).toBe(true);
    expect(fixture.player.getActiveLoopCount()).toBe(1);
    const secondTitle = sourceAt(fixture.context.sources, 8);
    expect(bufferTagOf(secondTitle)).toBe(MUSIC_MANIFEST.titleLoop.file);
    expect(secondTitle.loop).toBe(true);
    expect(gainOf(secondTitle).gain.value).toBe(MUSIC_TITLE_GAIN);

    // Assert: loop counts follow the state machine exactly
    expect(loopCounts).toEqual([1, 3, 0, 3, 1]);
  });

  it('MusicPlayer activates percussion at level >= 3 and harmonic at level >= 6 with 400 ms ramps without mutating snapshots', async () => {
    // Arrange
    const fixture = await createInitializedMusicPlayer();
    const snapshotAt = (level: number): AudioSnapshot =>
      Object.freeze<AudioSnapshot>({ state: 'Playing', level, combo: 0 });
    const snapshots = [2, 3, 5, 6, 10].map(snapshotAt);
    const before = snapshots.map((snapshot) => ({ ...snapshot }));

    // Act: enter Playing at level 2
    fixture.player.update(snapshotAt(2));
    const stems = fixture.context.sources.slice(0, 3);
    const percGain = gainOf(sourceAt(stems, 1));
    const harmGain = gainOf(sourceAt(stems, 2));

    // Assert: no layer ramp at level 2
    expect(rampCalls(percGain.gain)).toHaveLength(0);
    expect(rampCalls(harmGain.gain)).toHaveLength(0);

    // Act: level 2 again (no threshold crossing)
    fixture.player.update(snapshotAt(2));

    // Assert
    expect(rampCalls(percGain.gain)).toHaveLength(0);
    expect(rampCalls(harmGain.gain)).toHaveLength(0);

    // Act: level 3 enables percussion exactly once
    fixture.player.update(snapshotAt(3));

    // Assert
    expect(rampCalls(percGain.gain)).toHaveLength(1);
    const percRamp = callAt(rampCalls(percGain.gain), 0);
    expect(percRamp.value).toBe(MUSIC_GAMEPLAY_PERCUSSION_GAIN);
    expect(percRamp.time).toBeCloseTo(MUSIC_LAYER_FADE_MS / 1000, 10);
    expect(rampCalls(harmGain.gain)).toHaveLength(0);

    // Act: level 5 does not re-ramp percussion
    fixture.player.update(snapshotAt(5));

    // Assert
    expect(rampCalls(percGain.gain)).toHaveLength(1);
    expect(rampCalls(harmGain.gain)).toHaveLength(0);

    // Act: level 6 enables harmonic exactly once
    fixture.player.update(snapshotAt(6));

    // Assert
    expect(rampCalls(harmGain.gain)).toHaveLength(1);
    const harmRamp = callAt(rampCalls(harmGain.gain), 0);
    expect(harmRamp.value).toBe(MUSIC_GAMEPLAY_HARMONIC_GAIN);
    expect(harmRamp.time).toBeCloseTo(MUSIC_LAYER_FADE_MS / 1000, 10);
    expect(rampCalls(percGain.gain)).toHaveLength(1);

    // Act: level 10 adds no further ramps
    fixture.player.update(snapshotAt(10));

    // Assert
    expect(rampCalls(percGain.gain)).toHaveLength(1);
    expect(rampCalls(harmGain.gain)).toHaveLength(1);

    // Assert: frozen snapshots were never mutated
    expect(snapshots).toEqual(before);
    expect(Object.isFrozen(snapshots[0])).toBe(true);
  });

  it('MusicPlayer fires one-shot milestone stings at combos 3, 5, and 10 and ducks music bus to 0.5 with 300 ms release', async () => {
    // Arrange
    const fixture = await createInitializedMusicPlayer();
    const bus = findMusicBus(fixture.context);
    const stingFile = SFX_MANIFEST.comboMilestone.file;
    const stingDurationSec = 0.5;

    // Act: enter Playing at combo 2
    fixture.player.update(snapshotOf('Playing', 3, 2));
    const sourcesBefore = fixture.context.sources.length;

    // Act: combos 3, 3 (duplicate), 5, 10, 0, 3 (new streak)
    for (const combo of [3, 3, 5, 10, 0, 3]) {
      fixture.player.update(snapshotOf('Playing', 3, combo));
    }

    // Assert: exactly four one-shot sting sources, routed to the master bypassing the duck
    const oneShots = fixture.context.sources.slice(sourcesBefore);
    expect(oneShots).toHaveLength(4);
    for (const sting of oneShots) {
      expect(bufferTagOf(sting)).toBe(stingFile);
      expect(sting.loop).toBe(false);
      const stingGain = gainOf(sting);
      expect(stingGain.gain.value).toBe(MUSIC_MILESTONE_STING_GAIN);
      expect(stingGain.connections).toContain(bus.master);
      expect(stingGain.connections).not.toContain(bus.duck);
    }

    // Assert: each sting ducks to 0.5 for the sting duration and ramps back to 1 over 300 ms
    const duckRamps = rampCalls(bus.duck.gain);
    expect(duckRamps).toHaveLength(4);
    for (const ramp of duckRamps) {
      expect(ramp.value).toBe(1);
      expect(ramp.time).toBeCloseTo(stingDurationSec + MUSIC_DUCK_RELEASE_MS / 1000, 10);
    }
    const duckSets = setValueCalls(bus.duck.gain).filter(
      (call) => call.value === MUSIC_DUCK_ON_MILESTONE,
    );
    expect(duckSets).toHaveLength(8);
    expect(duckSets.every((call) => call.time === 0 || call.time === stingDurationSec)).toBe(true);
  });

  it('validateMusicAssets succeeds when all 5 cues resolve and throws AssetLoadError naming a missing or empty cue', async () => {
    // Arrange
    const complete = new FakeAudioByteLoader();
    const missing = new FakeAudioByteLoader({
      missingAsset: 'src/assets/music/gameplay-harmonic.ogg',
    });
    const empty = new FakeAudioByteLoader({ emptyAsset: 'src/assets/music/gameover.ogg' });
    const expectedOrder = [
      MUSIC_MANIFEST.gameplayBase.file,
      MUSIC_MANIFEST.gameplayPercussion.file,
      MUSIC_MANIFEST.gameplayHarmonic.file,
      MUSIC_MANIFEST.titleLoop.file,
      MUSIC_MANIFEST.gameOver.file,
    ];

    // Act / Assert: every cue resolves in manifest order
    await expect(validateMusicAssets(complete.loadBytes)).resolves.toBeUndefined();
    expect(complete.requested).toEqual(expectedOrder);

    // Act / Assert: a missing cue is named by AssetLoadError
    const missingError = await captureRejection(validateMusicAssets(missing.loadBytes));
    expect(missingError).toBeInstanceOf(AssetLoadError);
    if (!(missingError instanceof AssetLoadError)) {
      throw new Error('Expected AssetLoadError for a missing music cue');
    }
    expect(missingError.code).toBe('AST-001');
    expect(missingError.asset).toBe('src/assets/music/gameplay-harmonic.ogg');

    // Act / Assert: an empty cue buffer is named by AssetLoadError
    const emptyError = await captureRejection(validateMusicAssets(empty.loadBytes));
    expect(emptyError).toBeInstanceOf(AssetLoadError);
    if (!(emptyError instanceof AssetLoadError)) {
      throw new Error('Expected AssetLoadError for an empty music cue');
    }
    expect(emptyError.code).toBe('AST-001');
    expect(emptyError.asset).toBe('src/assets/music/gameover.ogg');
  });
});

describe('Unavailable Audio No-Op Degradation and Replay Equivalence (AC-3)', () => {
  it.each(FAULT_CASES)('SfxPlayer and MusicPlayer degrade to no-ops when $name', async (fault) => {
    // Arrange
    const sfx = await createFaultyAdapter(fault, createSfxPlayer);
    const music = await createFaultyAdapter(fault, createMusicPlayer);

    // Act: second init (no retry), repeated play/update, mute, dispose
    await sfx.player.init();
    await music.player.init();
    for (let index = 0; index < 3; index += 1) {
      sfx.player.play('placement');
      music.player.update(snapshotOf('Playing', 6, 3));
    }
    sfx.player.setMuted(true);
    music.player.setMuted(true);
    const sfxAvailableAfterCalls = sfx.player.isAvailable();
    const musicAvailableAfterCalls = music.player.isAvailable();
    sfx.player.dispose();
    music.player.dispose();

    // Assert: both adapters are no-ops with zero active voices or loops
    expect(sfxAvailableAfterCalls).toBe(false);
    expect(musicAvailableAfterCalls).toBe(false);
    expect(sfx.player.isAvailable()).toBe(false);
    expect(music.player.isAvailable()).toBe(false);
    expect(sfx.player.getActiveVoiceCount()).toBe(0);
    expect(music.player.getActiveLoopCount()).toBe(0);

    // Assert: no retry and at most one AUD-001 warning per adapter
    expect(AUDIO_INIT_RETRY).toBe(false);
    expect(AUDIO_UNAVAILABLE_WARNING_COUNT).toBe(1);
    expect(sfx.createContext).toHaveBeenCalledTimes(1);
    expect(music.createContext).toHaveBeenCalledTimes(1);
    expect(sfx.spy.warn).toHaveBeenCalledTimes(1);
    expect(music.spy.warn).toHaveBeenCalledTimes(1);
    const sfxWarn = sfx.spy.warn.mock.calls[0]?.[0];
    expect(sfxWarn?.code).toBe('AUD-001');
    expect(sfxWarn?.errorName).toBe('AudioUnavailableError');
    const musicWarn = music.spy.warn.mock.calls[0]?.[0];
    expect(musicWarn?.code).toBe('AUD-001');
    expect(musicWarn?.errorName).toBe('AudioUnavailableError');
  });

  it('Identical core replay summaries with enabled, muted, and unavailable audio', async () => {
    // Arrange
    const seed = 42;
    const plan: readonly PlacementPlan[] = [
      'ordinary',
      'ordinary',
      'perfect',
      'perfect',
      'perfect',
      'perfect',
      'perfect',
      'perfect',
      'miss',
    ];
    const schedule = buildPlacementSchedule(seed, plan);
    expect(schedule.kinds).toEqual([
      'success',
      'success',
      'perfect',
      'perfect',
      'perfect',
      'perfect',
      'perfect',
      'perfect',
      'miss',
    ]);
    const enabled = await createAudioPair();
    const muted = await createAudioPair({ initialMuted: true });
    const failing = await createFailingAudioPair();

    // Act
    const baseline = simulate(seed, schedule.placementSteps, DEFAULT_SIM_CONFIG);
    const enabledSummary = runWithAudio(seed, schedule.placementSteps, enabled);
    const mutedSummary = runWithAudio(seed, schedule.placementSteps, muted);
    const failingSummary = runWithAudio(seed, schedule.placementSteps, failing);

    // Assert: all four summaries are strictly deep-equal
    expect(enabledSummary).toEqual(baseline);
    expect(mutedSummary).toEqual(baseline);
    expect(failingSummary).toEqual(baseline);
    expect(baseline.finalScore).toBe(8);
    expect(baseline.bestCombo).toBe(6);
    expect(baseline.deathStep).not.toBeNull();
  });
});

describe('Mute Toggle, Restart Lifecycle, and Clean Disposal (AC-4)', () => {
  it('Mute toggle sets muteOutputGain to MUTE_GAIN (0) and UNMUTE_GAIN (1) on both adapters', async () => {
    // Arrange
    const sfx = await createInitializedSfxPlayer();
    const music = await createInitializedMusicPlayer();
    const sfxBus = findSfxBus(sfx.context);
    const musicBus = findMusicBus(music.context);
    expect(sfxBus.muteOutput.gain.value).toBe(UNMUTE_GAIN);
    expect(musicBus.muteOutput.gain.value).toBe(UNMUTE_GAIN);

    // Act: mute
    sfx.player.setMuted(true);
    music.player.setMuted(true);

    // Assert: both adapters schedule their output gain to MUTE_GAIN
    expect(sfx.player.isMuted()).toBe(true);
    expect(music.player.isMuted()).toBe(true);
    expect(lastSetValue(sfxBus.muteOutput.gain).value).toBe(MUTE_GAIN);
    expect(lastSetValue(musicBus.muteOutput.gain).value).toBe(MUTE_GAIN);
    expect(lastSetValue(sfxBus.muteOutput.gain).time).toBe(0);
    expect(lastSetValue(musicBus.muteOutput.gain).time).toBe(0);

    // Act: unmute
    sfx.player.setMuted(false);
    music.player.setMuted(false);

    // Assert: both adapters restore UNMUTE_GAIN
    expect(sfx.player.isMuted()).toBe(false);
    expect(music.player.isMuted()).toBe(false);
    expect(lastSetValue(sfxBus.muteOutput.gain).value).toBe(UNMUTE_GAIN);
    expect(lastSetValue(musicBus.muteOutput.gain).value).toBe(UNMUTE_GAIN);
  });

  it('Repeated restarts and dispose cycles stop every looping source and leave zero stale loops or voices', async () => {
    // Arrange
    const music = await createInitializedMusicPlayer();
    const sfx = await createInitializedSfxPlayer();
    const loopCounts: number[] = [];

    // Act: 20 cycles of Title -> Playing(0 -> 3 -> 6) -> mid-run restart -> GameOver -> Playing
    for (let cycle = 0; cycle < 20; cycle += 1) {
      music.player.update(snapshotOf('Title', 0, 0));
      loopCounts.push(music.player.getActiveLoopCount());
      music.player.update(snapshotOf('Playing', 0, 0));
      loopCounts.push(music.player.getActiveLoopCount());
      music.player.update(snapshotOf('Playing', 3, 0));
      loopCounts.push(music.player.getActiveLoopCount());
      music.player.update(snapshotOf('Playing', 6, 0));
      loopCounts.push(music.player.getActiveLoopCount());
      music.player.update(snapshotOf('Playing', 0, 0));
      loopCounts.push(music.player.getActiveLoopCount());
      music.player.update(snapshotOf('GameOver', 0, 0));
      loopCounts.push(music.player.getActiveLoopCount());
      music.player.update(snapshotOf('Playing', 0, 0));
      loopCounts.push(music.player.getActiveLoopCount());
      sfx.player.play('placement');
      sfx.player.play('perfect');
    }

    // Assert: the loop count never exceeds 3 and follows the state machine
    expect(Math.max(...loopCounts)).toBe(3);
    expect(loopCounts.every((count) => count <= 3)).toBe(true);
    for (let cycle = 0; cycle < 20; cycle += 1) {
      const base = cycle * 7;
      expect(loopCounts[base]).toBe(1);
      expect(loopCounts[base + 1]).toBe(3);
      expect(loopCounts[base + 5]).toBe(0);
      expect(loopCounts[base + 6]).toBe(3);
    }

    // Act: dispose twice on both adapters
    music.player.dispose();
    music.player.dispose();
    sfx.player.dispose();
    sfx.player.dispose();

    // Assert: zero active loops or voices and both adapters unavailable
    expect(music.player.getActiveLoopCount()).toBe(0);
    expect(sfx.player.getActiveVoiceCount()).toBe(0);
    expect(music.player.isAvailable()).toBe(false);
    expect(sfx.player.isAvailable()).toBe(false);

    // Assert: every looping source created was stopped and disconnected
    const loopingSources = music.context.sources.filter((source) => source.loop);
    expect(loopingSources.length).toBeGreaterThan(0);
    for (const source of loopingSources) {
      expect(source.stopCalls).toContain(0);
      expect(source.disconnectCount).toBeGreaterThan(0);
    }

    // Act: post-dispose calls
    const musicSourcesAfterDispose = music.context.sources.length;
    const sfxSourcesAfterDispose = sfx.context.sources.length;
    music.player.update(snapshotOf('Playing', 6, 3));
    sfx.player.play('placement');

    // Assert: post-dispose calls are safe no-ops creating zero new sources
    expect(music.context.sources).toHaveLength(musicSourcesAfterDispose);
    expect(sfx.context.sources).toHaveLength(sfxSourcesAfterDispose);
  });

  it('Calling dispose() while async init() is still in flight cleans up without leaking loops or becoming available', async () => {
    // Arrange
    const gate = createDeferred<undefined>();
    const sfxContext = new FakeAudioContext();
    const musicContext = new FakeAudioContext();
    const sfxLoader = createDeferredLoader(sfxContext.registry, gate.promise);
    const musicLoader = createDeferredLoader(musicContext.registry, gate.promise);
    const sfxSpy = createSpyLogger();
    const musicSpy = createSpyLogger();
    const sfx = createSfxPlayer({
      logger: sfxSpy.logger,
      loadBytes: sfxLoader.loadBytes,
      createContext: () => sfxContext,
    });
    const music = createMusicPlayer({
      logger: musicSpy.logger,
      loadBytes: musicLoader.loadBytes,
      createContext: () => musicContext,
    });

    // Act: start init, dispose before the loader resolves, then release the gate
    const sfxInit = sfx.init();
    const musicInit = music.init();
    await flushMicrotasks();
    sfx.dispose();
    music.dispose();
    gate.resolve(undefined);
    await sfxInit;
    await musicInit;

    // Assert: neither adapter becomes available and both contexts were closed once
    expect(sfx.isAvailable()).toBe(false);
    expect(music.isAvailable()).toBe(false);
    expect(sfx.getActiveVoiceCount()).toBe(0);
    expect(music.getActiveLoopCount()).toBe(0);
    expect(sfxContext.closeCalls).toBe(1);
    expect(musicContext.closeCalls).toBe(1);
  });
});
