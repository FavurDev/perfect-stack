/**
 * Integrated asset/audio manifest validation suite (Sprint 3 Task 5).
 *
 * Proves that every shipped art/UI/font/SFX/music manifest entry resolves from an
 * injected resource root against the real `src/assets` tree, and that a missing
 * entry raises `AssetLoadError` naming the logical asset.
 *
 * Real filesystem byte loaders are injected into the production loaders
 * (`loadSpriteAtlas`, `validateSfxAssets`, `validateMusicAssets`); nothing under
 * `src/` is mocked. PNG headers, WAV RIFF chunks and Ogg page granule positions
 * are parsed directly from the shipped bytes so the locked manifest dimensions,
 * formats and durations are verified against the actual files.
 *
 * Headless: Vitest's Node environment, no Electron, no window, no audio hardware,
 * no timers. Missing-asset cases run against a per-test temporary copy of the
 * asset tree (removed in `afterEach`), never against the shipped tree.
 */
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  MUSIC_CUE_KEYS,
  MUSIC_MANIFEST,
  MUSIC_MILESTONE_STING_ASSET,
  validateMusicAssets,
} from '../src/audio/music';
import { SFX_EVENT_NAMES, SFX_MANIFEST, validateSfxAssets } from '../src/audio/sfx';
import { AssetLoadError } from '../src/audio/types';
import type { AudioByteLoader } from '../src/audio/types';
import {
  FONT_MANIFEST,
  SPRITE_MANIFEST,
  loadSpriteAtlas,
  resolveVisualAssetPath,
} from '../src/render/sprites';
import type {
  CanvasImageSourceLike,
  FontAssetLoader,
  SpriteImageLoader,
} from '../src/render/sprites';

/** Shipped asset tree injected as the resource root (ADR-012: never process.cwd() directly). */
const ASSET_ROOT = resolve(process.cwd(), 'src', 'assets');

/** Resource root with forward slashes, matching `resolveVisualAssetPath` normalization. */
const NORMALIZED_ROOT = ASSET_ROOT.replace(/\\/g, '/');

/** Repo-relative prefix used by the audio manifests for every shipped audio file. */
const AUDIO_REPO_PREFIX = 'src/assets/';

/** PNG 8-byte signature: 89 50 4E 47 0D 0A 1A 0A. */
const PNG_SIGNATURE: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * WAV duration tolerance in milliseconds. The shipped files are exact whole
 * milliseconds (dataBytes / (44100 * 2) * 1000), so ±1 ms absorbs only
 * floating-point rounding and never hides a wrong-length asset.
 */
const WAV_DURATION_TOLERANCE_MS = 1;

/** Locked backing pixel dimensions from docs/asset-ui-manifest.md §4.1–§4.4. */
const LOCKED_BACKING_DIMENSIONS: Readonly<
  Record<string, { readonly width: number; readonly height: number }>
> = {
  'slab-active': { width: 480, height: 96 },
  'slab-settled': { width: 480, height: 96 },
  'cut-face': { width: 16, height: 96 },
  overhang: { width: 480, height: 96 },
  base: { width: 600, height: 96 },
  'bg-sky': { width: 720, height: 960 },
  'bg-ridge-far': { width: 720, height: 960 },
  'bg-motes': { width: 720, height: 960 },
  'particle-placement': { width: 16, height: 16 },
  'fx-perfect': { width: 256, height: 256 },
  'fx-milestone': { width: 256, height: 256 },
  'fx-miss': { width: 256, height: 256 },
  'title-logo': { width: 1120, height: 440 },
  'hud-frame': { width: 1440, height: 192 },
  'panel-gameover': { width: 1120, height: 840 },
  'new-best': { width: 720, height: 192 },
};

/** Parsed PNG IHDR fields. */
interface PngHeader {
  readonly width: number;
  readonly height: number;
  readonly bitDepth: number;
  readonly colorType: number;
}

/** Parsed WAV RIFF fields needed to verify the locked SFX format. */
interface WavInfo {
  readonly riff: string;
  readonly wave: string;
  readonly audioFormat: number;
  readonly channels: number;
  readonly sampleRate: number;
  readonly bitsPerSample: number;
  readonly dataBytes: number;
  readonly durationMs: number;
}

/** Parsed Ogg Vorbis identification and granule-derived duration. */
interface OggInfo {
  readonly channels: number;
  readonly sampleRate: number;
  readonly durationSec: number;
  readonly lastGranule: bigint;
}

/** Temporary asset-tree copies created by a test, removed after each test. */
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Parse the PNG signature and IHDR chunk; throws when the bytes are not a PNG. */
function parsePngHeader(bytes: Buffer): PngHeader {
  if (bytes.byteLength < 33) {
    throw new Error(`PNG too short: ${String(bytes.byteLength)} bytes`);
  }
  for (let index = 0; index < PNG_SIGNATURE.length; index += 1) {
    if (bytes.readUInt8(index) !== PNG_SIGNATURE[index]) {
      throw new Error('missing PNG signature');
    }
  }
  const ihdrType = bytes.subarray(12, 16).toString('ascii');
  if (ihdrType !== 'IHDR') {
    throw new Error(`expected IHDR chunk, found '${ihdrType}'`);
  }
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    bitDepth: bytes.readUInt8(24),
    colorType: bytes.readUInt8(25),
  };
}

/** Walk the RIFF chunks of a WAV file and compute its PCM duration. */
function parseWav(bytes: Buffer): WavInfo {
  const riff = bytes.subarray(0, 4).toString('ascii');
  const wave = bytes.subarray(8, 12).toString('ascii');
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataBytes = -1;
  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const chunkId = bytes.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = bytes.readUInt32LE(offset + 4);
    if (chunkId === 'fmt ') {
      audioFormat = bytes.readUInt16LE(offset + 8);
      channels = bytes.readUInt16LE(offset + 10);
      sampleRate = bytes.readUInt32LE(offset + 12);
      bitsPerSample = bytes.readUInt16LE(offset + 22);
    } else if (chunkId === 'data') {
      dataBytes = chunkSize;
    }
    // RIFF chunks are word-aligned: an odd-sized chunk is followed by one pad byte.
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  if (dataBytes < 0 || sampleRate === 0 || channels === 0 || bitsPerSample === 0) {
    throw new Error('WAV is missing a fmt or data chunk');
  }
  const bytesPerSecond = sampleRate * channels * (bitsPerSample / 8);
  return {
    riff,
    wave,
    audioFormat,
    channels,
    sampleRate,
    bitsPerSample,
    dataBytes,
    durationMs: (dataBytes / bytesPerSecond) * 1000,
  };
}

/**
 * Walk the Ogg pages of a Vorbis file: read the identification header from the
 * first page and the final granule position, which yields the exact duration
 * without decoding any audio.
 */
function parseOgg(bytes: Buffer): OggInfo {
  let offset = 0;
  let pages = 0;
  let channels = 0;
  let sampleRate = 0;
  let lastGranule = -1n;
  while (
    offset + 27 <= bytes.byteLength &&
    bytes.subarray(offset, offset + 4).toString('ascii') === 'OggS'
  ) {
    const granule = bytes.readBigInt64LE(offset + 6);
    const pageSegments = bytes.readUInt8(offset + 26);
    let bodySize = 0;
    for (let segment = 0; segment < pageSegments; segment += 1) {
      bodySize += bytes.readUInt8(offset + 27 + segment);
    }
    if (pages === 0) {
      const body = offset + 27 + pageSegments;
      channels = bytes.readUInt8(body + 11);
      sampleRate = bytes.readUInt32LE(body + 12);
    }
    if (granule >= 0n) {
      lastGranule = granule;
    }
    pages += 1;
    offset += 27 + pageSegments + bodySize;
  }
  if (pages === 0 || sampleRate === 0) {
    throw new Error('not an Ogg Vorbis stream');
  }
  return { channels, sampleRate, durationSec: Number(lastGranule) / sampleRate, lastGranule };
}

/** Copy a Node Buffer into a standalone ArrayBuffer for the audio byte loader. */
function toArrayBuffer(bytes: Buffer): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/** Read one repo-relative asset path from the shipped tree as raw bytes. */
function readRepoAsset(assetPath: string): Buffer {
  return readFileSync(resolve(process.cwd(), assetPath));
}

/** Real-filesystem sprite image loader: parses the PNG header at the resolved path. */
function createFsImageLoader(requestedPaths: string[]): SpriteImageLoader {
  return (resolvedPath: string): Promise<CanvasImageSourceLike> => {
    requestedPaths.push(resolvedPath);
    try {
      const header = parsePngHeader(readFileSync(resolvedPath));
      return Promise.resolve({ width: header.width, height: header.height });
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  };
}

/** Real-filesystem font loader: rejects when the TTF is absent, empty, or not sfnt. */
function createFsFontLoader(requestedPaths: string[]): FontAssetLoader {
  return (entry, resolvedPath: string): Promise<void> => {
    requestedPaths.push(resolvedPath);
    try {
      const bytes = readFileSync(resolvedPath);
      if (bytes.byteLength === 0) {
        return Promise.reject(new Error(`empty font file for ${entry.key}: ${resolvedPath}`));
      }
      const tag = bytes.subarray(0, 4).toString('ascii');
      const sfnt = bytes.readUInt32BE(0) === 0x00010000 || tag === 'OTTO' || tag === 'true';
      if (!sfnt) {
        return Promise.reject(new Error(`invalid sfnt signature for ${entry.key}: ${tag}`));
      }
      return Promise.resolve();
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  };
}

/** Real-filesystem audio byte loader for repo-relative manifest paths. */
function createRepoAudioLoader(): AudioByteLoader {
  return (assetPath: string): Promise<ArrayBuffer> => {
    try {
      return Promise.resolve(toArrayBuffer(readRepoAsset(assetPath)));
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  };
}

/** Create a temporary copy of the shipped asset tree and register it for cleanup. */
function createTempAssetRoot(): string {
  const tempRoot = mkdtempSync(join(tmpdir(), 'perfect-stack-assets-'));
  tempDirs.push(tempRoot);
  cpSync(ASSET_ROOT, tempRoot, { recursive: true });
  return tempRoot;
}

/** Audio byte loader that resolves repo-relative paths against a temporary asset root. */
function createTempAudioLoader(tempRoot: string): AudioByteLoader {
  return (assetPath: string): Promise<ArrayBuffer> => {
    const relative = assetPath.startsWith(AUDIO_REPO_PREFIX)
      ? assetPath.slice(AUDIO_REPO_PREFIX.length)
      : assetPath;
    try {
      return Promise.resolve(toArrayBuffer(readFileSync(join(tempRoot, relative))));
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  };
}

/** Await a loader promise and return the `AssetLoadError` it rejected with. */
async function captureAssetLoadError(promise: Promise<unknown>): Promise<AssetLoadError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AssetLoadError) {
      return error;
    }
    throw error;
  }
  throw new Error('Expected the loader to reject with AssetLoadError');
}
describe('integrated visual manifest resolution from the injected resource root', () => {
  it('loadSpriteAtlas resolves all 16 sprites and 3 fonts from the shipped asset root with locked backing dimensions and RGBA 8-bit PNG headers', async () => {
    // Arrange
    const requestedImages: string[] = [];
    const requestedFonts: string[] = [];
    const imageLoader = createFsImageLoader(requestedImages);
    const fontLoader = createFsFontLoader(requestedFonts);

    // Act
    const atlas = await loadSpriteAtlas({
      resourceRoot: ASSET_ROOT,
      imageLoader,
      fontLoader,
    });

    // Assert: every manifest sprite resolves with its locked backing dimensions
    expect(SPRITE_MANIFEST.length).toBe(16);
    for (const entry of SPRITE_MANIFEST) {
      const locked = LOCKED_BACKING_DIMENSIONS[entry.key];
      expect(locked).toBeDefined();
      const image = atlas.get(entry.key);
      expect(image.width).toBe(locked?.width);
      expect(image.height).toBe(locked?.height);
    }

    // Assert: every requested URL is rooted at the injected root with a normalized slash
    expect(requestedImages.length).toBe(16);
    expect(requestedImages.every((url) => url.startsWith(`${NORMALIZED_ROOT}/sprites/`))).toBe(
      true,
    );
    expect(requestedImages.every((url) => !url.includes('assets//'))).toBe(true);
    expect(requestedImages.every((url) => !url.includes(process.cwd()))).toBe(true);

    // Assert: every shipped PNG is 8-bit RGBA (color type 6)
    for (const entry of SPRITE_MANIFEST) {
      const header = parsePngHeader(readFileSync(join(ASSET_ROOT, entry.relativePath)));
      expect(header.bitDepth).toBe(8);
      expect(header.colorType).toBe(6);
    }

    // Assert: all 3 fonts load from the injected root with their manifest weights
    expect(FONT_MANIFEST.length).toBe(3);
    expect(FONT_MANIFEST.map((entry) => entry.weight)).toEqual([400, 500, 700]);
    expect(requestedFonts.length).toBe(3);
    expect(requestedFonts.every((path) => path.startsWith(`${NORMALIZED_ROOT}/fonts/`))).toBe(true);

    // Assert: each TTF is non-empty with a valid sfnt signature, and OFL.txt ships beside them
    for (const entry of FONT_MANIFEST) {
      const fontPath = join(ASSET_ROOT, entry.relativePath);
      const bytes = readFileSync(fontPath);
      expect(bytes.byteLength).toBeGreaterThan(0);
      const tag = bytes.subarray(0, 4).toString('ascii');
      const sfnt = bytes.readUInt32BE(0) === 0x00010000 || tag === 'OTTO' || tag === 'true';
      expect(sfnt).toBe(true);
    }
    const licensePath = join(ASSET_ROOT, 'fonts', 'OFL.txt');
    expect(existsSync(licensePath)).toBe(true);
    expect(statSync(licensePath).size).toBeGreaterThan(0);

    // Assert: path resolution normalizes a trailing slash and a leading relative slash
    expect(resolveVisualAssetPath(`${NORMALIZED_ROOT}/`, 'sprites/base.png', 'base')).toBe(
      `${NORMALIZED_ROOT}/sprites/base.png`,
    );
    expect(resolveVisualAssetPath(NORMALIZED_ROOT, '/sprites/base.png', 'base')).toBe(
      `${NORMALIZED_ROOT}/sprites/base.png`,
    );
  });
});

describe('integrated audio manifest resolution from the shipped asset tree', () => {
  it('validateSfxAssets resolves all 10 SFX files and each WAV is 44.1 kHz mono 16-bit PCM matching its manifest duration', async () => {
    // Arrange
    const loadBytes = createRepoAudioLoader();

    // Act
    await expect(validateSfxAssets(loadBytes)).resolves.toBeUndefined();

    // Assert: every manifest entry maps to a parseable WAV with the locked format and duration
    expect(SFX_EVENT_NAMES.length).toBe(10);
    for (const event of SFX_EVENT_NAMES) {
      const entry = SFX_MANIFEST[event];
      const wav = parseWav(readRepoAsset(entry.file));
      expect(wav.riff).toBe('RIFF');
      expect(wav.wave).toBe('WAVE');
      expect(wav.audioFormat).toBe(1);
      expect(wav.channels).toBe(1);
      expect(wav.sampleRate).toBe(44100);
      expect(wav.bitsPerSample).toBe(16);
      expect(Math.abs(wav.durationMs - entry.durationMs)).toBeLessThanOrEqual(
        WAV_DURATION_TOLERANCE_MS,
      );
    }
  });

  it('validateMusicAssets resolves all 5 cues, each OGG is stereo 44.1 kHz Vorbis within its duration bounds, and the three gameplay stems share one duration', async () => {
    // Arrange
    const loadBytes = createRepoAudioLoader();

    // Act
    await expect(validateMusicAssets(loadBytes)).resolves.toBeUndefined();

    // Assert: every cue is an Ogg Vorbis stream with the locked format and duration bounds
    expect(MUSIC_CUE_KEYS.length).toBe(5);
    for (const key of MUSIC_CUE_KEYS) {
      const entry = MUSIC_MANIFEST[key];
      const bytes = readRepoAsset(entry.file);
      expect(bytes.subarray(0, 4).toString('ascii')).toBe('OggS');
      const ogg = parseOgg(bytes);
      expect(ogg.channels).toBe(2);
      expect(ogg.sampleRate).toBe(44100);
      expect(ogg.durationSec).toBeGreaterThanOrEqual(entry.minDurationSec);
      expect(ogg.durationSec).toBeLessThanOrEqual(entry.maxDurationSec);
    }

    // Assert: the milestone sting asset resolves to a non-empty file
    const stingBytes = readRepoAsset(MUSIC_MILESTONE_STING_ASSET);
    expect(stingBytes.byteLength).toBeGreaterThan(0);

    // Assert: the three gameplay stems are phase-locked — identical granule-derived duration.
    // IMPLEMENTATION DECISION: compare granule-derived duration, not compressed byte length.
    // Rationale: Vorbis is variable-rate, so the shipped stems differ in bytes (457990 / 642303 /
    // 614743) while sharing granule position 3528000 at 44100 Hz (80 s). Alternatives: byte-length
    // equality (false for compressed audio), full Vorbis decode (unavailable in Node).
    const stemDurations = (['gameplayBase', 'gameplayPercussion', 'gameplayHarmonic'] as const).map(
      (key) => parseOgg(readRepoAsset(MUSIC_MANIFEST[key].file)).lastGranule,
    );
    expect(stemDurations[1]).toBe(stemDurations[0]);
    expect(stemDurations[2]).toBe(stemDurations[0]);
  });
});

describe('missing-asset behavior raises AssetLoadError naming the asset', () => {
  it('a missing sprite or font in the injected resource root rejects loadSpriteAtlas with AssetLoadError naming the logical key', async () => {
    // Arrange: a temporary copy of the shipped tree with one sprite and one font removed
    const tempRoot = createTempAssetRoot();
    unlinkSync(join(tempRoot, 'sprites', 'fx-perfect.png'));
    const requestedImages: string[] = [];
    const imageLoader = createFsImageLoader(requestedImages);

    // Act / Assert: the missing sprite names its logical key
    const spriteError = await captureAssetLoadError(
      loadSpriteAtlas({ resourceRoot: tempRoot, imageLoader }),
    );
    expect(spriteError).toBeInstanceOf(AssetLoadError);
    expect(spriteError.name).toBe('AssetLoadError');
    expect(spriteError.code).toBe('AST-001');
    expect(spriteError.asset).toBe('fx-perfect');

    // Arrange: restore the sprite, remove one font instead
    cpSync(
      join(ASSET_ROOT, 'sprites', 'fx-perfect.png'),
      join(tempRoot, 'sprites', 'fx-perfect.png'),
    );
    unlinkSync(join(tempRoot, 'fonts', 'SpaceGrotesk-Medium.ttf'));
    const requestedFonts: string[] = [];
    const fontLoader = createFsFontLoader(requestedFonts);

    // Act / Assert: the missing font names its logical key
    const fontError = await captureAssetLoadError(
      loadSpriteAtlas({ resourceRoot: tempRoot, imageLoader, fontLoader }),
    );
    expect(fontError).toBeInstanceOf(AssetLoadError);
    expect(fontError.code).toBe('AST-001');
    expect(fontError.asset).toBe('font-medium');
  });

  it('a missing SFX or music file in the injected resource root rejects validation with AssetLoadError naming the repo-relative file', async () => {
    // Arrange: a temporary copy of the shipped tree with one SFX and one music cue removed
    const tempRoot = createTempAssetRoot();
    unlinkSync(join(tempRoot, 'sfx', 'slice.wav'));
    unlinkSync(join(tempRoot, 'music', 'title-loop.ogg'));
    const loadBytes = createTempAudioLoader(tempRoot);

    // Act / Assert: the missing SFX names its manifest file path
    const sfxError = await captureAssetLoadError(validateSfxAssets(loadBytes));
    expect(sfxError).toBeInstanceOf(AssetLoadError);
    expect(sfxError.name).toBe('AssetLoadError');
    expect(sfxError.code).toBe('AST-001');
    expect(sfxError.asset).toBe('src/assets/sfx/slice.wav');

    // Act / Assert: the missing music cue names its manifest file path
    const musicError = await captureAssetLoadError(validateMusicAssets(loadBytes));
    expect(musicError).toBeInstanceOf(AssetLoadError);
    expect(musicError.code).toBe('AST-001');
    expect(musicError.asset).toBe('src/assets/music/title-loop.ogg');
  });

  it('an empty-buffer byte loader rejects validateSfxAssets with AssetLoadError naming the first SFX file', async () => {
    // Arrange
    const emptyLoader: AudioByteLoader = () => Promise.resolve(new ArrayBuffer(0));

    // Act
    const error = await captureAssetLoadError(validateSfxAssets(emptyLoader));

    // Assert
    expect(error).toBeInstanceOf(AssetLoadError);
    expect(error.code).toBe('AST-001');
    expect(error.asset).toBe(SFX_MANIFEST[SFX_EVENT_NAMES[0]].file);
  });
});
