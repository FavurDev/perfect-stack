/**
 * Headless presentation suite for the Aurora Slate Canvas 2D layer
 * (Sprint 3 Task 2, Suite 1).
 *
 * Covers the locked palette/typography/layout tokens, the manifest-defined visual
 * effect selection and timing for ordinary/sliced/Perfect/milestone/miss
 * descriptors with deep-frozen snapshot immutability, animation delta validation,
 * injected resource-root sprite/font loading with fail-visible `AssetLoadError`,
 * Title/Playing/GameOver frame composition (visibility matrix, layout bands,
 * z-order, debug-off default), presentation-session command/audio routing with
 * audio-callback isolation, and the renderer factory's null-context and DPR
 * behaviour.
 *
 * Headless: no DOM globals, no Electron, no real timers, no wall-clock reads, no
 * `Math.random`, and no filesystem I/O. Canvas, atlas, image/font loaders, audio
 * ports, and logger are narrow structural doubles defined in this file.
 */
import { describe, expect, it, vi } from 'vitest';

import type { MusicPlayer } from '../src/audio/music';
import type { SfxEvent, SfxPlayer } from '../src/audio/sfx';
import { AssetLoadError } from '../src/audio/types';
import type { AudioSnapshot } from '../src/audio/types';
import type { Logger } from '../src/logging';
import { ANIMATION_DURATIONS_MS, createAnimationController } from '../src/render/animation';
import type { ActiveVisualEffect, AnimationController } from '../src/render/animation';
import { createAuroraRenderer } from '../src/render/canvas';
import type {
  AuroraRenderer,
  AuroraRenderSnapshot,
  PresentationCanvas2DContextLike,
  PresentationCanvasElementLike,
} from '../src/render/canvas';
import {
  fontSpec,
  LAYOUT_BANDS,
  PALETTE,
  READABILITY_METRICS,
  TYPOGRAPHY,
} from '../src/render/palette';
import { createParticlePool } from '../src/render/particles';
import {
  FONT_MANIFEST,
  loadSpriteAtlas,
  resolveDefaultResourceRoot,
  resolveVisualAssetPath,
  SPRITE_MANIFEST,
} from '../src/render/sprites';
import type {
  CanvasImageSourceLike,
  FontAssetLoader,
  FontManifestEntry,
  SpriteAtlas,
  SpriteImageLoader,
} from '../src/render/sprites';
import { createCommandDispatcher, createPresentationSession } from '../src/renderer';
import type { CommandDispatcher, CommandResult, PresentationSession } from '../src/renderer';
import {
  DEFAULT_SIM_CONFIG,
  InvalidNumericStateError,
  OVERHANG_LIFETIME_MS,
  SIM_TIMESTEP_MS,
} from '../src/simulation/constants';
import { createRun, place, restart, startRun, step } from '../src/simulation/run';
import type {
  CosmeticOverhang,
  GameCommand,
  PlacementResult,
  RunState,
  SimConfig,
  Slab,
} from '../src/simulation/types';

/** Fixed integer seed used by every run in this suite. */
const SEED = 42;

/** Simulation configuration shared by every fixture. */
const CONFIG: SimConfig = DEFAULT_SIM_CONFIG;

/** Injected fake resource root used by the loader tests. */
const RESOURCE_ROOT = 'fake://resources/assets/';

/** Maximum number of fixed steps any bounded search helper may advance. */
const STEP_BUDGET = 2000;

/** Secondary key hint text shared by the Title and Game Over screens. */
const KEY_HINT_TEXT = 'M Mute  \u00b7  Esc Quit';

/** No-op structured logger so renderer diagnostics never touch the console. */
const noopLogger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** Recorded draw call captured by the fake 2D context. */
interface DrawLogEntry {
  readonly op: 'drawImage' | 'fillText' | 'fillRect' | 'strokeRect';
  readonly spriteId?: string;
  readonly text?: string;
  readonly x: number;
  readonly y: number;
  readonly width?: number;
  readonly height?: number;
  readonly alpha: number;
  readonly compositeOp: string;
  /** CSS `font` shorthand active when the call was recorded (fillText only). */
  readonly font?: string;
  /** `textBaseline` active when the call was recorded (fillText only). */
  readonly textBaseline?: string;
}

/**
 * Recording fake 2D context implementing the presentation context seam.
 *
 * Tracks `globalAlpha` and `globalCompositeOperation` through `save`/`restore`
 * so tests can assert blend modes and per-pass alpha without a real canvas.
 */
class FakePresentationContext implements PresentationCanvas2DContextLike {
  fillStyle: unknown = '';
  strokeStyle: unknown = '';
  lineWidth = 1;
  font = '';
  textAlign = 'left';
  textBaseline = 'top';
  globalAlpha = 1;
  globalCompositeOperation = 'source-over';

  readonly drawLog: DrawLogEntry[] = [];
  readonly setTransform =
    vi.fn<(a: number, b: number, c: number, d: number, e: number, f: number) => void>();

  private readonly stateStack: { alpha: number; compositeOp: string }[] = [];
  private readonly spriteIdOf: (image: CanvasImageSourceLike) => string;

  constructor(spriteIdOf: (image: CanvasImageSourceLike) => string) {
    this.spriteIdOf = spriteIdOf;
  }

  /** Clear the recorded draw log without touching the transform state. */
  reset(): void {
    this.drawLog.length = 0;
  }

  save(): void {
    this.stateStack.push({ alpha: this.globalAlpha, compositeOp: this.globalCompositeOperation });
  }

  restore(): void {
    const previous = this.stateStack.pop();
    if (previous !== undefined) {
      this.globalAlpha = previous.alpha;
      this.globalCompositeOperation = previous.compositeOp;
    }
  }

  translate(_x: number, _y: number): void {
    // Translation is not needed for draw-log assertions.
  }

  rotate(_radians: number): void {
    // Rotation is not needed for draw-log assertions.
  }

  scale(_x: number, _y: number): void {
    // Scaling is not needed for draw-log assertions.
  }

  drawImage(image: CanvasImageSourceLike, dx: number, dy: number, dw: number, dh: number): void {
    this.drawLog.push({
      op: 'drawImage',
      spriteId: this.spriteIdOf(image),
      x: dx,
      y: dy,
      width: dw,
      height: dh,
      alpha: this.globalAlpha,
      compositeOp: this.globalCompositeOperation,
    });
  }

  fillText(text: string, x: number, y: number): void {
    this.drawLog.push({
      op: 'fillText',
      text,
      x,
      y,
      alpha: this.globalAlpha,
      compositeOp: this.globalCompositeOperation,
      font: this.font,
      textBaseline: this.textBaseline,
    });
  }

  fillRect(x: number, y: number, width: number, height: number): void {
    this.drawLog.push({
      op: 'fillRect',
      x,
      y,
      width,
      height,
      alpha: this.globalAlpha,
      compositeOp: this.globalCompositeOperation,
    });
  }

  strokeRect(x: number, y: number, width: number, height: number): void {
    this.drawLog.push({
      op: 'strokeRect',
      x,
      y,
      width,
      height,
      alpha: this.globalAlpha,
      compositeOp: this.globalCompositeOperation,
    });
  }
}

/** Fake atlas plus the identity map from image object to logical sprite key. */
interface FakeAtlasFixture {
  readonly atlas: SpriteAtlas;
  readonly idOf: (image: CanvasImageSourceLike) => string;
}

/** Build a fake atlas whose per-key image objects are identity-mapped to their key. */
function createFakeAtlas(): FakeAtlasFixture {
  const images = new Map<string, CanvasImageSourceLike>();
  const ids = new Map<CanvasImageSourceLike, string>();
  for (const entry of SPRITE_MANIFEST) {
    const image: CanvasImageSourceLike = Object.freeze({
      width: entry.logicalWidth,
      height: entry.logicalHeight,
    });
    images.set(entry.key, image);
    ids.set(image, entry.key);
  }
  let disposed = false;
  const sprites = Object.freeze(Object.fromEntries(images)) as SpriteAtlas['sprites'];
  const atlas: SpriteAtlas = {
    resourceRoot: 'fake://resources/assets',
    sprites,
    get: (key: string): CanvasImageSourceLike => {
      if (disposed) {
        throw new AssetLoadError(key, 'SpriteAtlas has been disposed');
      }
      const image = images.get(key);
      if (image === undefined) {
        throw new AssetLoadError(key, 'unknown sprite key');
      }
      return image;
    },
    isDisposed: () => disposed,
    dispose: () => {
      disposed = true;
    },
  };
  return { atlas, idOf: (image) => ids.get(image) ?? 'unknown' };
}

/** Build a structural canvas element fake returning the supplied context. */
function createFakeCanvas(
  context: PresentationCanvas2DContextLike | null,
): PresentationCanvasElementLike {
  return {
    width: 0,
    height: 0,
    style: { width: '', height: '' },
    getContext: (): PresentationCanvas2DContextLike | null => context,
  };
}

/** Recursively freeze a value so any attempted mutation throws in strict mode. */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

/** Deep structural copy used to prove frozen inputs were not mutated. */
function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Return the active slab, failing loudly when none is present. */
function activeSlabOf(state: RunState): Slab {
  if (state.activeSlab === null) {
    throw new Error('Expected an active moving slab');
  }
  return state.activeSlab;
}

/** Return the top slab of a tower, failing loudly when the tower is empty. */
function topSlabOf(state: RunState): Slab {
  const top = state.tower[state.tower.length - 1];
  if (top === undefined) {
    throw new Error('Expected the tower to contain at least one slab');
  }
  return top;
}

/** Create a fresh `'Playing'` run with one settled slab above the base. */
function playingState(): RunState {
  const started = startRun(createRun(SEED, CONFIG), CONFIG);
  return place(started, CONFIG).state;
}

/** Build a read-only Aurora render snapshot for a run state. */
function snapshotOf(
  runState: RunState,
  overrides: Partial<AuroraRenderSnapshot> = {},
): AuroraRenderSnapshot {
  return {
    runState,
    interpolationAlpha: 0,
    bests: { bestScore: 0, bestCombo: 0 },
    muted: false,
    lastPlacement: null,
    config: CONFIG,
    ...overrides,
  };
}

/** Return the first active effect of a kind, failing loudly when absent. */
function effectOfKind(effects: readonly ActiveVisualEffect[], kind: string): ActiveVisualEffect {
  const found = effects.find((effect) => effect.kind === kind);
  if (found === undefined) {
    throw new Error(`Expected an active effect of kind '${kind}'`);
  }
  return found;
}

/** Collect the sprite ids of every `drawImage` call in order. */
function spriteIds(log: readonly DrawLogEntry[]): string[] {
  const ids: string[] = [];
  for (const entry of log) {
    if (entry.op === 'drawImage' && entry.spriteId !== undefined) {
      ids.push(entry.spriteId);
    }
  }
  return ids;
}

/** Count `drawImage` calls for one sprite id. */
function countSprite(log: readonly DrawLogEntry[], spriteId: string): number {
  return spriteIds(log).filter((id) => id === spriteId).length;
}

/** Index of the first `drawImage` call for one sprite id, or `-1`. */
function firstSpriteIndex(log: readonly DrawLogEntry[], spriteId: string): number {
  return log.findIndex((entry) => entry.op === 'drawImage' && entry.spriteId === spriteId);
}

/** Vertical extent of a text glyph box in logical pixels. */
interface GlyphBox {
  readonly top: number;
  readonly bottom: number;
}

/**
 * Parse the pixel size from a CSS `font` shorthand produced by `fontSpec`.
 *
 * @param font CSS font shorthand such as `"700 20px 'Space Grotesk', sans-serif"`.
 * @returns Font size in logical pixels.
 * @throws Error When the shorthand contains no `<number>px` size token.
 */
function fontSizePxOf(font: string): number {
  const match = /(\d+(?:\.\d+)?)px/.exec(font);
  if (match === null || match[1] === undefined) {
    throw new Error(`Expected a pixel font size in font shorthand '${font}'`);
  }
  return Number(match[1]);
}

/**
 * Derive the vertical glyph box of a recorded `fillText` call from its baseline,
 * font size, and `textBaseline` alignment.
 *
 * @param entry Recorded `fillText` draw-log entry.
 * @returns Glyph box top and bottom in logical pixels.
 * @throws Error When the entry is not a `fillText` call, lacks a recorded font
 *   or baseline, or uses an unsupported `textBaseline`.
 */
function glyphBoxOf(entry: DrawLogEntry): GlyphBox {
  if (entry.op !== 'fillText' || entry.font === undefined || entry.textBaseline === undefined) {
    throw new Error('Expected a fillText entry with recorded font and textBaseline');
  }
  const size = fontSizePxOf(entry.font);
  switch (entry.textBaseline) {
    case 'middle':
      return { top: entry.y - size / 2, bottom: entry.y + size / 2 };
    case 'top':
    case 'hanging':
      return { top: entry.y, bottom: entry.y + size };
    case 'bottom':
    case 'alphabetic':
    case 'ideographic':
      return { top: entry.y - size, bottom: entry.y };
    default:
      throw new Error(`Unsupported textBaseline '${entry.textBaseline}'`);
  }
}

/** Return the single `fillText` entry for one exact text string. */
function singleTextEntry(log: readonly DrawLogEntry[], text: string): DrawLogEntry {
  const matches = log.filter((entry) => entry.op === 'fillText' && entry.text === text);
  expect(matches).toHaveLength(1);
  const [entry] = matches;
  if (entry === undefined) {
    throw new Error(`Expected exactly one fillText entry for '${text}'`);
  }
  return entry;
}

/**
 * Assert the primary prompt and secondary key hint on one screen both sit inside
 * the Prompt Band and have non-overlapping vertical glyph boxes.
 */
function expectPromptAndKeyHintSeparated(
  log: readonly DrawLogEntry[],
  promptText: string,
  keyHintText: string,
): void {
  const prompt = singleTextEntry(log, promptText);
  const hint = singleTextEntry(log, keyHintText);

  for (const entry of [prompt, hint]) {
    expect(entry.y).toBeGreaterThanOrEqual(LAYOUT_BANDS.PROMPT_TOP_PX);
    expect(entry.y).toBeLessThanOrEqual(LAYOUT_BANDS.PROMPT_BOTTOM_PX);
  }

  const promptBox = glyphBoxOf(prompt);
  const hintBox = glyphBoxOf(hint);
  for (const box of [promptBox, hintBox]) {
    expect(box.top).toBeGreaterThanOrEqual(LAYOUT_BANDS.PROMPT_TOP_PX);
    expect(box.bottom).toBeLessThanOrEqual(LAYOUT_BANDS.PROMPT_BOTTOM_PX);
  }

  const separated = promptBox.top >= hintBox.bottom || hintBox.top >= promptBox.bottom;
  expect(
    separated,
    `prompt glyph box ${String(promptBox.top)}..${String(promptBox.bottom)} overlaps key-hint glyph box ${String(hintBox.top)}..${String(hintBox.bottom)}`,
  ).toBe(true);
}

/** Assert a list of indices is strictly increasing. */
function expectStrictlyIncreasing(values: readonly number[]): void {
  for (let index = 1; index < values.length; index += 1) {
    const previous = values[index - 1];
    const current = values[index];
    if (previous === undefined || current === undefined) {
      throw new Error('Expected a contiguous index list');
    }
    expect(current).toBeGreaterThan(previous);
  }
}

/** Build an in-memory image map for every manifest sprite keyed by relative path. */
function manifestImageMap(): Map<string, CanvasImageSourceLike> {
  const map = new Map<string, CanvasImageSourceLike>();
  for (const entry of SPRITE_MANIFEST) {
    map.set(entry.relativePath, { width: entry.logicalWidth, height: entry.logicalHeight });
  }
  return map;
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

/** Spy logger double with observable `vi.fn()` members. */
interface SpyLoggerFixture {
  readonly logger: Logger;
  readonly debug: ReturnType<typeof vi.fn<Logger['debug']>>;
  readonly info: ReturnType<typeof vi.fn<Logger['info']>>;
  readonly warn: ReturnType<typeof vi.fn<Logger['warn']>>;
  readonly error: ReturnType<typeof vi.fn<Logger['error']>>;
}

/** Build a logger double that records every structured call. */
function createSpyLogger(): SpyLoggerFixture {
  const debug = vi.fn<Logger['debug']>();
  const info = vi.fn<Logger['info']>();
  const warn = vi.fn<Logger['warn']>();
  const error = vi.fn<Logger['error']>();
  return { logger: { debug, info, warn, error }, debug, info, warn, error };
}

/** Spy SFX player double with optional throwing event. */
interface SpySfxFixture {
  readonly player: SfxPlayer;
  readonly play: ReturnType<typeof vi.fn<(event: SfxEvent) => void>>;
  readonly setMuted: ReturnType<typeof vi.fn<(muted: boolean) => void>>;
  readonly dispose: ReturnType<typeof vi.fn<() => void>>;
}

/** Build an `SfxPlayer` double that records calls and can throw on one event. */
function createSpySfxPlayer(options: { readonly throwOn?: SfxEvent } = {}): SpySfxFixture {
  const play = vi.fn<(event: SfxEvent) => void>((event) => {
    if (options.throwOn === event) {
      throw new Error(`sfx failure for ${event}`);
    }
  });
  const setMuted = vi.fn<(muted: boolean) => void>();
  const dispose = vi.fn<() => void>();
  const player: SfxPlayer = {
    init: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    play,
    setMuted,
    isMuted: () => false,
    isAvailable: () => true,
    getActiveVoiceCount: () => 0,
    dispose,
  };
  return { player, play, setMuted, dispose };
}

/** Spy music player double. */
interface SpyMusicFixture {
  readonly player: MusicPlayer;
  readonly update: ReturnType<typeof vi.fn<(snapshot: AudioSnapshot) => void>>;
  readonly setMuted: ReturnType<typeof vi.fn<(muted: boolean) => void>>;
  readonly dispose: ReturnType<typeof vi.fn<() => void>>;
}

/** Build a `MusicPlayer` double that records every snapshot and mute call. */
function createSpyMusicPlayer(): SpyMusicFixture {
  const update = vi.fn<(snapshot: AudioSnapshot) => void>();
  const setMuted = vi.fn<(muted: boolean) => void>();
  const dispose = vi.fn<() => void>();
  const player: MusicPlayer = {
    init: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    update,
    setMuted,
    isMuted: () => false,
    isAvailable: () => true,
    getActiveLoopCount: () => 0,
    dispose,
  };
  return { player, update, setMuted, dispose };
}

/** Advance the dispatcher clock until the active slab is Perfect-aligned. */
function advanceToPerfectAlignment(dispatcher: CommandDispatcher): number {
  for (let steps = 0; steps < STEP_BUDGET; steps += 1) {
    const snapshot = dispatcher.getSnapshot();
    const active = snapshot.activeSlab;
    const support = snapshot.tower[snapshot.tower.length - 1];
    if (
      active !== null &&
      support !== undefined &&
      Math.abs(active.centerX - support.centerX) <= CONFIG.perfectTolerancePx
    ) {
      return steps;
    }
    dispatcher.advanceClock(SIM_TIMESTEP_MS);
  }
  throw new Error(`No Perfect alignment found within the ${String(STEP_BUDGET)}-step budget`);
}

/** Placement descriptors injected by the effect-selection tests. */
const ORDINARY_RESULT: PlacementResult = {
  kind: 'success',
  survivingWidth: 240,
  survivingCenterX: 360,
  leftOverhang: 0,
  rightOverhang: 0,
  overhangWidth: 0,
  comboAfter: 0,
  scoreAfter: 1,
  milestoneFired: false,
};

const SLICED_RESULT: PlacementResult = {
  kind: 'success',
  survivingWidth: 200,
  survivingCenterX: 340,
  leftOverhang: 40,
  rightOverhang: 0,
  overhangWidth: 40,
  comboAfter: 0,
  scoreAfter: 1,
  milestoneFired: false,
};

const PERFECT_RESULT: PlacementResult = {
  kind: 'perfect',
  survivingWidth: 240,
  survivingCenterX: 360,
  leftOverhang: 0,
  rightOverhang: 0,
  overhangWidth: 0,
  comboAfter: 1,
  scoreAfter: 1,
  milestoneFired: false,
};

const MILESTONE_RESULT: PlacementResult = {
  kind: 'perfect',
  survivingWidth: 240,
  survivingCenterX: 360,
  leftOverhang: 0,
  rightOverhang: 0,
  overhangWidth: 0,
  comboAfter: 3,
  scoreAfter: 3,
  milestoneFired: true,
};

const MISS_RESULT: PlacementResult = {
  kind: 'miss',
  survivingWidth: 0,
  survivingCenterX: 360,
  leftOverhang: 0,
  rightOverhang: 240,
  overhangWidth: 240,
  comboAfter: 0,
  scoreAfter: 0,
  milestoneFired: false,
};

/** Left-side cosmetic overhang descriptor matching the sliced fixture. */
const LEFT_OVERHANG: CosmeticOverhang = {
  side: 'left',
  leftX: 200,
  rightX: 240,
  width: 40,
  level: 1,
  createdAtMs: 0,
  lifetimeMs: OVERHANG_LIFETIME_MS,
};

/** Observations captured after driving one descriptor through the presentation layer. */
interface DescriptorRun {
  readonly controller: AnimationController;
  readonly pool: ReturnType<typeof createParticlePool>;
  readonly renderer: AuroraRenderer;
  readonly context: FakePresentationContext;
}

/** Drive one descriptor through the animation controller, particle pool, and renderer. */
function runDescriptor(
  result: PlacementResult,
  overhangs: readonly CosmeticOverhang[],
  anchor: Slab,
  snapshot: AuroraRenderSnapshot,
): DescriptorRun {
  const controller = createAnimationController(0);
  const pool = createParticlePool();
  const { atlas, idOf } = createFakeAtlas();
  const context = new FakePresentationContext(idOf);
  const renderer = createAuroraRenderer({
    canvas: createFakeCanvas(context),
    atlas,
    logger: noopLogger,
  });
  controller.onPlacement(result, anchor, overhangs);
  pool.emitForPlacement(result, anchor.centerX, 576, overhangs);
  renderer.onPlacement(result, anchor, overhangs, 0, CONFIG);
  renderer.render(snapshot, 16);
  return { controller, pool, renderer, context };
}

describe('Aurora Slate palette and layout tokens', () => {
  it('palette exports all 16 locked Aurora Slate tokens, typography helpers, layout bands, and readability metrics', () => {
    // Arrange / Act: read the frozen token records and build one font spec.
    const tokens = PALETTE;
    const spec = fontSpec(TYPOGRAPHY.WEIGHT_BOLD, TYPOGRAPHY.HUD_SCORE_PX);

    // Assert: all 16 locked palette tokens.
    expect(Object.keys(tokens).length).toBe(16);
    expect(tokens.BG_DEEP).toBe('#0B1026');
    expect(tokens.BG_MID).toBe('#141B3D');
    expect(tokens.BG_RIDGE).toBe('#1E2A5A');
    expect(tokens.SLAB_FILL).toBe('#2E4A8C');
    expect(tokens.SLAB_EDGE).toBe('#7FD8FF');
    expect(tokens.SLAB_ACTIVE).toBe('#4FA8FF');
    expect(tokens.SLAB_ACTIVE_EDGE).toBe('#E8F7FF');
    expect(tokens.CUT_FACE).toBe('#FFB347');
    expect(tokens.CUT_FACE_GLOW).toBe('#FFD98A');
    expect(tokens.PERFECT).toBe('#5CF2E0');
    expect(tokens.COMBO_MILESTONE).toBe('#FFE066');
    expect(tokens.MISS).toBe('#FF5C7A');
    expect(tokens.NEW_BEST).toBe('#FFD166');
    expect(tokens.HUD_TEXT).toBe('#F2F6FF');
    expect(tokens.HUD_MUTED).toBe('#8FA3C8');
    expect(tokens.PANEL_FILL).toBe('#0E1530');

    // Assert: typography constants and the font spec helper.
    expect(TYPOGRAPHY.FONT_FAMILY).toBe("'Space Grotesk', sans-serif");
    expect(TYPOGRAPHY.WEIGHT_REGULAR).toBe(400);
    expect(TYPOGRAPHY.WEIGHT_MEDIUM).toBe(500);
    expect(TYPOGRAPHY.WEIGHT_BOLD).toBe(700);
    expect(TYPOGRAPHY.HUD_SCORE_PX).toBe(48);
    expect(TYPOGRAPHY.DEBUG_OVERLAY_PX).toBe(12);
    expect(spec).toBe("700 48px 'Space Grotesk', sans-serif");

    // Assert: layout bands and readability metrics.
    expect(LAYOUT_BANDS.VIEWPORT_WIDTH_PX).toBe(720);
    expect(LAYOUT_BANDS.VIEWPORT_HEIGHT_PX).toBe(960);
    expect(LAYOUT_BANDS.HUD_TOP_PX).toBe(0);
    expect(LAYOUT_BANDS.HUD_BOTTOM_PX).toBe(96);
    expect(LAYOUT_BANDS.PLAYFIELD_TOP_PX).toBe(96);
    expect(LAYOUT_BANDS.PLAYFIELD_BOTTOM_PX).toBe(880);
    expect(LAYOUT_BANDS.PROMPT_TOP_PX).toBe(880);
    expect(LAYOUT_BANDS.PROMPT_BOTTOM_PX).toBe(960);
    expect(LAYOUT_BANDS.PROMPT_BASELINE_Y_PX).toBe(944);
    expect(READABILITY_METRICS.SLAB_OUTLINE_PX).toBe(2);
    expect(READABILITY_METRICS.CUT_FACE_WIDTH_PX).toBe(4);
    expect(READABILITY_METRICS.OVERHANG_GAP_PX).toBe(2);
  });
});

describe('placement descriptor effects', () => {
  it('ordinary placement descriptor triggers settle and placement sparks without mutating frozen inputs', () => {
    // Arrange
    const state = deepFreeze(playingState());
    const anchor = deepFreeze(topSlabOf(state));
    const result = deepFreeze({ ...ORDINARY_RESULT });
    const overhangs = deepFreeze<readonly CosmeticOverhang[]>([]);
    const snapshot = deepFreeze(snapshotOf(state));
    const before = cloneJson({ state, anchor, result, overhangs, snapshot });

    // Act
    const run = runDescriptor(result, overhangs, anchor, snapshot);

    // Assert: effect selection and timing
    const effects = run.controller.getView().effects;
    expect(effects.map((effect) => effect.kind)).toEqual(['settle']);
    expect(effectOfKind(effects, 'settle').durationMs).toBe(120);
    expect(effectOfKind(effects, 'settle').elapsedMs).toBe(0);

    // Assert: particle count, family, and lifetime
    expect(run.pool.getParticleCount()).toBe(8);
    expect(run.pool.getParticles().every((particle) => particle.family === 'placement-spark')).toBe(
      true,
    );
    expect(run.pool.getParticles().every((particle) => particle.lifetimeMs === 320)).toBe(true);
    expect(run.pool.getOverhangCount()).toBe(0);

    // Assert: no slice, Perfect, milestone, or miss effect is drawn
    const ids = spriteIds(run.context.drawLog);
    expect(ids).not.toContain('cut-face');
    expect(ids).not.toContain('fx-perfect');
    expect(ids).not.toContain('fx-milestone');
    expect(ids).not.toContain('fx-miss');
    expect(ids).not.toContain('overhang');
    expect(countSprite(run.context.drawLog, 'particle-placement')).toBe(8);

    // Assert: the effect expires exactly at its manifest duration
    run.controller.advance(120, 0);
    expect(run.controller.getView().effects).toEqual([]);

    // Assert: frozen inputs are unchanged
    expect(cloneJson({ state, anchor, result, overhangs, snapshot })).toEqual(before);
  });

  it('sliced placement descriptor triggers cut-face flash and a detached falling overhang without mutating frozen inputs', () => {
    // Arrange
    const state = deepFreeze(playingState());
    const anchor = deepFreeze(topSlabOf(state));
    const result = deepFreeze({ ...SLICED_RESULT });
    const overhangs = deepFreeze<readonly CosmeticOverhang[]>([{ ...LEFT_OVERHANG }]);
    const snapshot = deepFreeze(snapshotOf(state));
    const before = cloneJson({ state, anchor, result, overhangs, snapshot });

    // Act
    const run = runDescriptor(result, overhangs, anchor, snapshot);

    // Assert: effect selection and timing
    const effects = run.controller.getView().effects;
    expect(effects.map((effect) => effect.kind)).toEqual(['settle', 'cut-face-flash']);
    expect(effectOfKind(effects, 'settle').durationMs).toBe(120);
    const cutFace = effectOfKind(effects, 'cut-face-flash');
    expect(cutFace.durationMs).toBe(180);
    expect(cutFace.cutSides).toEqual(['left']);

    // Assert: particles and the detached overhang
    expect(run.pool.getParticleCount()).toBe(8);
    expect(run.pool.getOverhangCount()).toBe(1);
    const falling = run.pool.getOverhangs()[0];
    expect(falling?.leftX).toBe(LEFT_OVERHANG.leftX - READABILITY_METRICS.OVERHANG_GAP_PX);
    expect(falling?.width).toBe(LEFT_OVERHANG.width);

    // Assert: cut face is drawn 4 px wide with additive blending, overhang is drawn
    const cutFaceDraws = run.context.drawLog.filter(
      (entry) => entry.op === 'drawImage' && entry.spriteId === 'cut-face',
    );
    expect(cutFaceDraws.length).toBe(1);
    expect(cutFaceDraws[0]?.width).toBe(READABILITY_METRICS.CUT_FACE_WIDTH_PX);
    expect(cutFaceDraws[0]?.compositeOp).toBe('lighter');
    expect(countSprite(run.context.drawLog, 'overhang')).toBe(1);
    expect(countSprite(run.context.drawLog, 'particle-placement')).toBe(8);
    expect(spriteIds(run.context.drawLog)).not.toContain('fx-perfect');

    // Assert: the effects expire exactly at their manifest durations
    run.controller.advance(180, 0);
    expect(run.controller.getView().effects).toEqual([]);

    // Assert: frozen inputs are unchanged
    expect(cloneJson({ state, anchor, result, overhangs, snapshot })).toEqual(before);
  });

  it('Perfect placement descriptor triggers a cyan pulse and perfect sparks without mutating frozen inputs', () => {
    // Arrange
    const state = deepFreeze(playingState());
    const anchor = deepFreeze(topSlabOf(state));
    const result = deepFreeze({ ...PERFECT_RESULT });
    const overhangs = deepFreeze<readonly CosmeticOverhang[]>([]);
    const snapshot = deepFreeze(snapshotOf(state));
    const before = cloneJson({ state, anchor, result, overhangs, snapshot });

    // Act
    const run = runDescriptor(result, overhangs, anchor, snapshot);

    // Assert: effect selection and timing
    const effects = run.controller.getView().effects;
    expect(effects.map((effect) => effect.kind)).toEqual(['settle', 'perfect-pulse']);
    expect(effectOfKind(effects, 'perfect-pulse').durationMs).toBe(400);

    // Assert: particle count, family, and lifetime
    expect(run.pool.getParticleCount()).toBe(16);
    expect(
      run.pool.getParticles().every((particle) => particle.family === 'perfect-ring-spark'),
    ).toBe(true);
    expect(run.pool.getParticles().every((particle) => particle.lifetimeMs === 480)).toBe(true);

    // Assert: the Perfect pulse is drawn additively and no cut face is drawn
    const fxDraws = run.context.drawLog.filter(
      (entry) => entry.op === 'drawImage' && entry.spriteId === 'fx-perfect',
    );
    expect(fxDraws.length).toBe(1);
    expect(fxDraws[0]?.compositeOp).toBe('lighter');
    expect(spriteIds(run.context.drawLog)).not.toContain('cut-face');
    expect(countSprite(run.context.drawLog, 'particle-placement')).toBe(16);

    // Assert: the effects expire exactly at their manifest durations
    run.controller.advance(400, 0);
    expect(run.controller.getView().effects).toEqual([]);

    // Assert: frozen inputs are unchanged
    expect(cloneJson({ state, anchor, result, overhangs, snapshot })).toEqual(before);
  });

  it('milestone placement descriptor triggers a Perfect pulse plus a milestone burst without mutating frozen inputs', () => {
    // Arrange
    const state = deepFreeze(playingState());
    const anchor = deepFreeze(topSlabOf(state));
    const result = deepFreeze({ ...MILESTONE_RESULT });
    const overhangs = deepFreeze<readonly CosmeticOverhang[]>([]);
    const snapshot = deepFreeze(snapshotOf(state));
    const before = cloneJson({ state, anchor, result, overhangs, snapshot });

    // Act
    const run = runDescriptor(result, overhangs, anchor, snapshot);

    // Assert: effect selection and timing
    const effects = run.controller.getView().effects;
    expect(effects.map((effect) => effect.kind)).toEqual([
      'settle',
      'perfect-pulse',
      'milestone-burst',
    ]);
    expect(effectOfKind(effects, 'perfect-pulse').durationMs).toBe(400);
    expect(effectOfKind(effects, 'milestone-burst').durationMs).toBe(900);

    // Assert: both particle families are emitted with their manifest counts and lifetimes
    expect(run.pool.getParticleCount()).toBe(40);
    const particles = run.pool.getParticles();
    expect(particles.filter((particle) => particle.family === 'perfect-ring-spark').length).toBe(
      16,
    );
    expect(particles.filter((particle) => particle.family === 'milestone-star').length).toBe(24);
    expect(
      particles
        .filter((particle) => particle.family === 'milestone-star')
        .every((particle) => particle.lifetimeMs === 700),
    ).toBe(true);

    // Assert: both additive effects are drawn
    expect(countSprite(run.context.drawLog, 'fx-perfect')).toBe(1);
    expect(countSprite(run.context.drawLog, 'fx-milestone')).toBe(1);
    const milestoneDraw = run.context.drawLog.find(
      (entry) => entry.op === 'drawImage' && entry.spriteId === 'fx-milestone',
    );
    expect(milestoneDraw?.compositeOp).toBe('lighter');
    expect(countSprite(run.context.drawLog, 'particle-placement')).toBe(40);

    // Assert: the effects expire exactly at their manifest durations
    run.controller.advance(900, 0);
    expect(run.controller.getView().effects).toEqual([]);

    // Assert: frozen inputs are unchanged
    expect(cloneJson({ state, anchor, result, overhangs, snapshot })).toEqual(before);
  });

  it('miss placement descriptor triggers a shatter, bounded camera shake, and miss shards without mutating frozen inputs', () => {
    // Arrange
    const state = deepFreeze(playingState());
    const anchor = deepFreeze(topSlabOf(state));
    const result = deepFreeze({ ...MISS_RESULT });
    const overhangs = deepFreeze<readonly CosmeticOverhang[]>([]);
    const snapshot = deepFreeze(snapshotOf(state));
    const before = cloneJson({ state, anchor, result, overhangs, snapshot });

    // Act
    const run = runDescriptor(result, overhangs, anchor, snapshot);

    // Assert: effect selection and timing
    const effects = run.controller.getView().effects;
    expect(effects.map((effect) => effect.kind)).toEqual(['miss-shatter']);
    expect(effectOfKind(effects, 'miss-shatter').durationMs).toBe(600);

    // Assert: particle count, family, and lifetime
    expect(run.pool.getParticleCount()).toBe(20);
    expect(run.pool.getParticles().every((particle) => particle.family === 'miss-shard')).toBe(
      true,
    );
    expect(run.pool.getParticles().every((particle) => particle.lifetimeMs === 600)).toBe(true);

    // Assert: the miss shatter is drawn additively and no Perfect pulse is drawn
    const fxDraws = run.context.drawLog.filter(
      (entry) => entry.op === 'drawImage' && entry.spriteId === 'fx-miss',
    );
    expect(fxDraws.length).toBe(1);
    expect(fxDraws[0]?.compositeOp).toBe('lighter');
    expect(spriteIds(run.context.drawLog)).not.toContain('fx-perfect');
    expect(countSprite(run.context.drawLog, 'particle-placement')).toBe(20);

    // Assert: camera shake is non-zero during the 180 ms window and bounded by 6 px
    run.controller.advance(15, 0);
    const shake = run.controller.getView().shakeOffsetPx;
    expect(Math.abs(shake)).toBeGreaterThan(0);
    expect(Math.abs(shake)).toBeLessThanOrEqual(ANIMATION_DURATIONS_MS.MISS_SHAKE_AMPLITUDE_PX);
    run.controller.advance(165, 0);
    expect(run.controller.getView().shakeOffsetPx).toBe(0);

    // Assert: the shatter expires exactly at its manifest duration
    run.controller.advance(600, 0);
    expect(run.controller.getView().effects).toEqual([]);

    // Assert: frozen inputs are unchanged
    expect(cloneJson({ state, anchor, result, overhangs, snapshot })).toEqual(before);
  });
});

describe('animation controller validation', () => {
  it('animation controller rejects negative and non-finite dtMs with InvalidNumericStateError without corrupting an active effect', () => {
    // Arrange: an active Perfect pulse advanced to 50 ms
    const anchor = deepFreeze(topSlabOf(playingState()));
    const controller = createAnimationController(0);
    controller.onPlacement(deepFreeze({ ...PERFECT_RESULT }), anchor, []);
    controller.advance(50, 0);
    const before = controller
      .getView()
      .effects.map((effect) => ({ kind: effect.kind, elapsedMs: effect.elapsedMs }));
    expect(before.length).toBeGreaterThan(0);

    // Act / Assert: every invalid delta is rejected
    expect(() => controller.advance(-1, 0)).toThrow(InvalidNumericStateError);
    expect(() => controller.advance(Number.NaN, 0)).toThrow(InvalidNumericStateError);
    expect(() => controller.advance(Number.POSITIVE_INFINITY, 0)).toThrow(InvalidNumericStateError);
    expect(() => controller.advance(Number.NEGATIVE_INFINITY, 0)).toThrow(InvalidNumericStateError);

    // Assert: the active effect is untouched
    const after = controller
      .getView()
      .effects.map((effect) => ({ kind: effect.kind, elapsedMs: effect.elapsedMs }));
    expect(after).toEqual(before);
    expect(effectOfKind(controller.getView().effects, 'perfect-pulse').elapsedMs).toBe(50);
  });
});

describe('resource-root sprite and font loading', () => {
  it('loadSpriteAtlas resolves all 16 sprites and 3 fonts from the injected resource root and resolveDefaultResourceRoot handles packaged and dev URLs', async () => {
    // Arrange: in-memory loaders keyed by manifest relative path
    const images = manifestImageMap();
    const imageLoader = vi.fn<SpriteImageLoader>((resolvedPath: string) => {
      const relative = resolvedPath.slice(RESOURCE_ROOT.length);
      const image = images.get(relative);
      if (image === undefined) {
        return Promise.reject(new Error(`ENOENT: ${resolvedPath}`));
      }
      return Promise.resolve(image);
    });
    const fontLoader = vi.fn<FontAssetLoader>((_entry: FontManifestEntry, _path: string) =>
      Promise.resolve(),
    );

    // Act
    const atlas = await loadSpriteAtlas({
      resourceRoot: RESOURCE_ROOT,
      imageLoader,
      fontLoader,
    });

    // Assert: all 16 manifest sprites resolve with their logical dimensions
    expect(SPRITE_MANIFEST.length).toBe(16);
    for (const entry of SPRITE_MANIFEST) {
      const image = atlas.get(entry.key);
      expect(image.width).toBe(entry.logicalWidth);
      expect(image.height).toBe(entry.logicalHeight);
    }

    // Assert: every requested URL is rooted at the injected root with a normalized slash
    const requestedUrls = imageLoader.mock.calls.map(([url]) => url);
    expect(requestedUrls.length).toBe(16);
    expect(requestedUrls.every((url) => url.startsWith('fake://resources/assets/sprites/'))).toBe(
      true,
    );
    expect(requestedUrls.every((url) => !url.includes('assets//'))).toBe(true);
    expect(requestedUrls.every((url) => !url.includes(process.cwd()))).toBe(true);

    // Assert: all 3 fonts load with their manifest weights
    expect(fontLoader).toHaveBeenCalledTimes(3);
    expect(FONT_MANIFEST.map((entry) => entry.weight)).toEqual([400, 500, 700]);
    const fontPaths = fontLoader.mock.calls.map(([, path]) => path);
    expect(fontPaths.every((path) => path.startsWith('fake://resources/assets/fonts/'))).toBe(true);

    // Assert: path resolution normalizes a trailing slash and a leading relative slash
    expect(resolveVisualAssetPath('fake://resources/assets/', 'sprites/base.png', 'base')).toBe(
      'fake://resources/assets/sprites/base.png',
    );
    expect(resolveVisualAssetPath('fake://resources/assets', '/sprites/base.png', 'base')).toBe(
      'fake://resources/assets/sprites/base.png',
    );

    // Assert: default resource root for packaged and development URLs
    const packagedRoot = resolveDefaultResourceRoot(
      'file:///C:/app/resources/app.asar/dist/renderer/index.html',
    );
    expect(packagedRoot.endsWith('/resources/assets')).toBe(true);
    expect(packagedRoot).not.toContain('app.asar');
    const devRoot = resolveDefaultResourceRoot('file:///C:/app/dist/renderer/index.html');
    expect(devRoot.endsWith('/src/assets')).toBe(true);
  });

  it('missing, zero-dimension, blank-root, and post-dispose atlas access reject with AssetLoadError naming the logical asset', async () => {
    // Arrange: a complete image map, then a loader missing fx-perfect
    const complete = manifestImageMap();
    const missingLoader = vi.fn<SpriteImageLoader>((resolvedPath: string) => {
      const relative = resolvedPath.slice(RESOURCE_ROOT.length);
      if (relative === 'sprites/fx-perfect.png') {
        return Promise.reject(new Error('ENOENT: no such file'));
      }
      const image = complete.get(relative);
      return image === undefined
        ? Promise.reject(new Error(`ENOENT: ${resolvedPath}`))
        : Promise.resolve(image);
    });

    // Act / Assert: missing asset names the logical key
    const missingError = await captureAssetLoadError(
      loadSpriteAtlas({ resourceRoot: RESOURCE_ROOT, imageLoader: missingLoader }),
    );
    expect(missingError).toBeInstanceOf(AssetLoadError);
    expect(missingError.name).toBe('AssetLoadError');
    expect(missingError.code).toBe('AST-001');
    expect(missingError.asset).toBe('fx-perfect');

    // Arrange: a loader returning zero dimensions for slab-active
    const corruptLoader = vi.fn<SpriteImageLoader>((resolvedPath: string) => {
      const relative = resolvedPath.slice(RESOURCE_ROOT.length);
      if (relative === 'sprites/slab-active.png') {
        return Promise.resolve({ width: 0, height: 0 });
      }
      const image = complete.get(relative);
      return image === undefined
        ? Promise.reject(new Error(`ENOENT: ${resolvedPath}`))
        : Promise.resolve(image);
    });

    // Act / Assert: corrupt dimensions name the logical key
    const corruptError = await captureAssetLoadError(
      loadSpriteAtlas({ resourceRoot: RESOURCE_ROOT, imageLoader: corruptLoader }),
    );
    expect(corruptError).toBeInstanceOf(AssetLoadError);
    expect(corruptError.code).toBe('AST-001');
    expect(corruptError.asset).toBe('slab-active');

    // Act / Assert: a blank resource root names the first manifest asset and never loads
    const blankLoader = vi.fn<SpriteImageLoader>(() => Promise.resolve({ width: 1, height: 1 }));
    const blankError = await captureAssetLoadError(
      loadSpriteAtlas({ resourceRoot: '   ', imageLoader: blankLoader }),
    );
    expect(blankError).toBeInstanceOf(AssetLoadError);
    expect(blankError.asset).toBe('slab-active');
    expect(blankLoader).not.toHaveBeenCalled();

    // Arrange: a complete atlas, then dispose it
    const okLoader = vi.fn<SpriteImageLoader>((resolvedPath: string) => {
      const image = complete.get(resolvedPath.slice(RESOURCE_ROOT.length));
      return image === undefined
        ? Promise.reject(new Error(`ENOENT: ${resolvedPath}`))
        : Promise.resolve(image);
    });
    const atlas = await loadSpriteAtlas({ resourceRoot: RESOURCE_ROOT, imageLoader: okLoader });
    atlas.dispose();

    // Act / Assert: post-dispose access throws AssetLoadError naming the key
    expect(atlas.isDisposed()).toBe(true);
    expect(() => atlas.get('bg-sky')).toThrow(AssetLoadError);
    let postDisposeError: unknown;
    try {
      atlas.get('bg-sky');
    } catch (error) {
      postDisposeError = error;
    }
    expect(postDisposeError).toBeInstanceOf(AssetLoadError);
    expect((postDisposeError as AssetLoadError).asset).toBe('bg-sky');
  });
});

describe('Aurora Slate frame composition', () => {
  it('Title, Playing, and Game Over frames obey the visibility matrix, layout bands, z-order 0..8, and debug-off default', () => {
    // Arrange: Title frame with a persisted best score
    const titleState = createRun(SEED, CONFIG);
    const titleSnapshot = snapshotOf(titleState, { bests: { bestScore: 5, bestCombo: 2 } });
    const titleAtlas = createFakeAtlas();
    const titleContext = new FakePresentationContext(titleAtlas.idOf);
    const titleRenderer = createAuroraRenderer({
      canvas: createFakeCanvas(titleContext),
      atlas: titleAtlas.atlas,
      logger: noopLogger,
    });

    // Act: Title frame
    titleRenderer.render(titleSnapshot, 0);

    // Assert: Title visibility matrix and layout bands
    const titleIds = spriteIds(titleContext.drawLog);
    expect(titleIds).toContain('bg-sky');
    expect(titleIds).toContain('bg-ridge-far');
    expect(titleIds).toContain('bg-motes');
    expect(titleIds).toContain('base');
    expect(titleIds).toContain('title-logo');
    expect(titleIds).not.toContain('hud-frame');
    expect(titleIds).not.toContain('slab-active');
    expect(titleIds).not.toContain('panel-gameover');
    expect(titleIds).not.toContain('new-best');
    const logo = titleContext.drawLog.find(
      (entry) => entry.op === 'drawImage' && entry.spriteId === 'title-logo',
    );
    expect(logo?.x).toBe((LAYOUT_BANDS.VIEWPORT_WIDTH_PX - 560) / 2);
    expect(logo?.y).toBe(190);
    expect(logo?.width).toBe(560);
    expect(logo?.height).toBe(220);
    const titlePrompt = titleContext.drawLog.find(
      (entry) => entry.op === 'fillText' && entry.y === LAYOUT_BANDS.PROMPT_BASELINE_Y_PX,
    );
    expect(titlePrompt?.text).toBe('PRESS SPACE OR CLICK TO START');
    expect(
      titleContext.drawLog.some(
        (entry) => entry.op === 'fillText' && (entry.text ?? '').startsWith('DEBUG'),
      ),
    ).toBe(false);

    // Arrange: Playing frame with a sliced and a Perfect placement in flight
    const playingStateValue: RunState = { ...playingState(), score: 4, combo: 2 };
    const playingSnapshot = deepFreeze(snapshotOf(playingStateValue));
    const playingAtlas = createFakeAtlas();
    const playingContext = new FakePresentationContext(playingAtlas.idOf);
    const playingRenderer = createAuroraRenderer({
      canvas: createFakeCanvas(playingContext),
      atlas: playingAtlas.atlas,
      logger: noopLogger,
    });
    const anchor = topSlabOf(playingStateValue);
    playingRenderer.onPlacement(
      deepFreeze({ ...SLICED_RESULT }),
      anchor,
      [LEFT_OVERHANG],
      0,
      CONFIG,
    );
    playingRenderer.onPlacement(deepFreeze({ ...PERFECT_RESULT }), anchor, [], 0, CONFIG);

    // Act: Playing frame
    playingRenderer.render(playingSnapshot, 16);

    // Assert: strict z-order 0..8 across the composed passes
    const playingLog = playingContext.drawLog;
    const zOrder = [
      'bg-sky',
      'bg-ridge-far',
      'bg-motes',
      'base',
      'slab-settled',
      'overhang',
      'slab-active',
      'particle-placement',
      'fx-perfect',
      'hud-frame',
    ];
    const indices = zOrder.map((spriteId) => firstSpriteIndex(playingLog, spriteId));
    for (const index of indices) {
      expect(index).toBeGreaterThanOrEqual(0);
    }
    expectStrictlyIncreasing(indices);

    // Assert: every Playing HUD text lies inside the Top HUD band and none in the prompt band
    const playingTexts = playingLog.filter((entry) => entry.op === 'fillText');
    expect(playingTexts.length).toBeGreaterThan(0);
    expect(
      playingTexts.every(
        (entry) => entry.y >= LAYOUT_BANDS.HUD_TOP_PX && entry.y <= LAYOUT_BANDS.HUD_BOTTOM_PX,
      ),
    ).toBe(true);
    expect(playingTexts.filter((entry) => entry.y >= LAYOUT_BANDS.PROMPT_TOP_PX)).toEqual([]);
    expect(playingTexts.some((entry) => entry.text === '4')).toBe(true);
    expect(playingTexts.some((entry) => entry.text === 'BEST 0')).toBe(true);
    expect(playingTexts.some((entry) => entry.text === 'x2')).toBe(true);

    // Assert: Playing hides the Title and Game Over overlays
    const playingIds = spriteIds(playingLog);
    expect(playingIds).not.toContain('title-logo');
    expect(playingIds).not.toContain('panel-gameover');
    expect(playingIds).not.toContain('new-best');

    // Arrange: Game Over frame with a new best, then without
    const gameOverState: RunState = {
      ...playingState(),
      state: 'GameOver',
      activeSlab: null,
      score: 9,
      bestCombo: 4,
    };
    const gameOverSnapshot = snapshotOf(gameOverState, {
      bests: { bestScore: 9, bestCombo: 4 },
    });
    const newBestAtlas = createFakeAtlas();
    const newBestContext = new FakePresentationContext(newBestAtlas.idOf);
    const newBestRenderer = createAuroraRenderer({
      canvas: createFakeCanvas(newBestContext),
      atlas: newBestAtlas.atlas,
      logger: noopLogger,
    });
    newBestRenderer.onStateTransition('Playing', 'GameOver', true);

    // Act: Game Over frame with a new best
    newBestRenderer.render(gameOverSnapshot, 16);

    // Assert: Game Over visibility matrix, panel geometry, and prompt baseline
    const newBestIds = spriteIds(newBestContext.drawLog);
    expect(newBestIds).toContain('panel-gameover');
    expect(newBestIds).toContain('new-best');
    expect(newBestIds).not.toContain('hud-frame');
    expect(newBestIds).not.toContain('slab-active');
    expect(newBestIds).not.toContain('title-logo');
    const panel = newBestContext.drawLog.find(
      (entry) => entry.op === 'drawImage' && entry.spriteId === 'panel-gameover',
    );
    expect(panel?.width).toBe(560);
    expect(panel?.height).toBe(420);
    const gameOverTexts = newBestContext.drawLog.filter((entry) => entry.op === 'fillText');
    expect(gameOverTexts.some((entry) => entry.text === 'GAME OVER')).toBe(true);
    expect(gameOverTexts.some((entry) => entry.text === '9')).toBe(true);
    expect(gameOverTexts.some((entry) => (entry.text ?? '').includes('BEST 9'))).toBe(true);
    expect(
      gameOverTexts.some(
        (entry) =>
          entry.y === LAYOUT_BANDS.PROMPT_BASELINE_Y_PX && entry.text === 'PRESS R TO RESTART',
      ),
    ).toBe(true);

    // Arrange: Game Over frame without a new best
    const noNewBestAtlas = createFakeAtlas();
    const noNewBestContext = new FakePresentationContext(noNewBestAtlas.idOf);
    const noNewBestRenderer = createAuroraRenderer({
      canvas: createFakeCanvas(noNewBestContext),
      atlas: noNewBestAtlas.atlas,
      logger: noopLogger,
    });
    noNewBestRenderer.onStateTransition('Playing', 'GameOver', false);

    // Act: Game Over frame without a new best
    noNewBestRenderer.render(gameOverSnapshot, 16);

    // Assert: the new-best badge is omitted
    expect(spriteIds(noNewBestContext.drawLog)).not.toContain('new-best');
    expect(spriteIds(noNewBestContext.drawLog)).toContain('panel-gameover');

    // Arrange: debug-off default and opt-in debug overlay
    const debugAtlas = createFakeAtlas();
    const debugContext = new FakePresentationContext(debugAtlas.idOf);
    const debugRenderer = createAuroraRenderer({
      canvas: createFakeCanvas(debugContext),
      atlas: debugAtlas.atlas,
      logger: noopLogger,
    });

    // Assert: debug is off by default and no DEBUG text is drawn
    expect(debugRenderer.isDebugEnabled()).toBe(false);
    debugRenderer.render(playingSnapshot, 16);
    expect(
      debugContext.drawLog.some(
        (entry) => entry.op === 'fillText' && (entry.text ?? '').startsWith('DEBUG'),
      ),
    ).toBe(false);

    // Act: opt-in debug overlay
    debugRenderer.setDebugEnabled(true);
    expect(debugRenderer.isDebugEnabled()).toBe(true);
    debugContext.reset();
    debugRenderer.render(playingSnapshot, 16);

    // Assert: DEBUG text is drawn after the UI layer
    const debugIndex = debugContext.drawLog.findIndex(
      (entry) => entry.op === 'fillText' && (entry.text ?? '').startsWith('DEBUG'),
    );
    const hudIndex = firstSpriteIndex(debugContext.drawLog, 'hud-frame');
    expect(debugIndex).toBeGreaterThan(hudIndex);
  });

  it('Title and Game Over prompts and key hints occupy non-overlapping glyph boxes inside the 880..960 prompt band', () => {
    // Arrange: Title frame with a persisted best score
    const titleAtlas = createFakeAtlas();
    const titleContext = new FakePresentationContext(titleAtlas.idOf);
    const titleRenderer = createAuroraRenderer({
      canvas: createFakeCanvas(titleContext),
      atlas: titleAtlas.atlas,
      logger: noopLogger,
    });
    const titleSnapshot = snapshotOf(createRun(SEED, CONFIG), {
      bests: { bestScore: 5, bestCombo: 2 },
    });

    // Act: Title frame
    titleRenderer.render(titleSnapshot, 0);

    // Assert: Title prompt and key hint are separated inside the prompt band
    expectPromptAndKeyHintSeparated(
      titleContext.drawLog,
      'PRESS SPACE OR CLICK TO START',
      KEY_HINT_TEXT,
    );

    // Arrange: Game Over frame with a new best
    const gameOverState: RunState = {
      ...playingState(),
      state: 'GameOver',
      activeSlab: null,
      score: 9,
      bestCombo: 4,
    };
    const gameOverAtlas = createFakeAtlas();
    const gameOverContext = new FakePresentationContext(gameOverAtlas.idOf);
    const gameOverRenderer = createAuroraRenderer({
      canvas: createFakeCanvas(gameOverContext),
      atlas: gameOverAtlas.atlas,
      logger: noopLogger,
    });
    gameOverRenderer.onStateTransition('Playing', 'GameOver', true);

    // Act: Game Over frame
    gameOverRenderer.render(
      snapshotOf(gameOverState, { bests: { bestScore: 9, bestCombo: 4 } }),
      16,
    );

    // Assert: Game Over prompt and key hint are separated inside the prompt band
    expectPromptAndKeyHintSeparated(gameOverContext.drawLog, 'PRESS R TO RESTART', KEY_HINT_TEXT);
  });
});

describe('presentation session wiring', () => {
  it('createPresentationSession routes commands to the renderer and audio ports, isolates a throwing SfxPlayer, and leaves RunState identical to the pure simulation', () => {
    // Arrange: real dispatcher, real Aurora renderer, spy audio ports and logger
    const logger = createSpyLogger();
    const sfx = createSpySfxPlayer({ throwOn: 'perfect' });
    const music = createSpyMusicPlayer();
    const { atlas, idOf } = createFakeAtlas();
    const context = new FakePresentationContext(idOf);
    const renderer = createAuroraRenderer({
      canvas: createFakeCanvas(context),
      atlas,
      logger: logger.logger,
    });
    const dispatcher = createCommandDispatcher({
      seed: SEED,
      config: CONFIG,
      logger: logger.logger,
    });
    const session: PresentationSession = createPresentationSession({
      dispatcher,
      renderer,
      sfxPlayer: sfx.player,
      musicPlayer: music.player,
      logger: logger.logger,
    });
    const send = (command: GameCommand): CommandResult => {
      const prevState = dispatcher.getSnapshot();
      const result = dispatcher.dispatch(command, { origin: 'normal' });
      session.handleCommandResult(command, prevState, result);
      return result;
    };

    // Act: start, advance to a Perfect alignment, place, mute, restart
    const startResult = send('start');
    expect(startResult.accepted).toBe(true);
    const stepsAdvanced = advanceToPerfectAlignment(dispatcher);
    const placeResult = send('place');
    expect(placeResult.accepted).toBe(true);
    expect(placeResult.placement?.kind).toBe('perfect');
    send('toggleMute');
    send('restart');

    // Assert: SFX routing in command order
    expect(sfx.play.mock.calls.map(([event]) => event)).toEqual([
      'uiStart',
      'perfect',
      'muteToggle',
      'uiRestart',
    ]);

    // Assert: music routing with read-only AudioSnapshot values
    const musicSnapshots = music.update.mock.calls.map(([snapshot]) => snapshot);
    expect(musicSnapshots[0]).toEqual({ state: 'Playing', level: 0, combo: 0 });
    expect(musicSnapshots[1]).toEqual({ state: 'Playing', level: 1, combo: 1 });
    expect(musicSnapshots[2]).toEqual({ state: 'Playing', level: 0, combo: 0 });
    expect(music.setMuted).toHaveBeenCalledWith(true);

    // Assert: the throwing SfxPlayer is isolated and logged
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'audio-callback-error' }),
    );

    // Assert: rendering continues after the audio failure
    const drawsBefore = context.drawLog.length;
    renderer.render(snapshotOf(dispatcher.getSnapshot()), 16);
    expect(context.drawLog.length).toBeGreaterThan(drawsBefore);

    // Assert: authoritative RunState matches the pure simulation exactly
    let pure = startRun(createRun(SEED, CONFIG), CONFIG);
    for (let index = 0; index < stepsAdvanced; index += 1) {
      pure = step(pure, CONFIG);
    }
    const purePlaced = place(pure, CONFIG);
    expect(purePlaced.result.kind).toBe('perfect');
    const pureRestarted = restart(purePlaced.state, CONFIG);
    expect(dispatcher.getSnapshot()).toEqual(pureRestarted);
    expect(activeSlabOf(dispatcher.getSnapshot()).level).toBe(1);

    // Act: dispose the session
    session.dispose();

    // Assert: dispose tears down the renderer and both audio ports
    expect(sfx.dispose).toHaveBeenCalled();
    expect(music.dispose).toHaveBeenCalled();
    expect(renderer.getStats().disposed).toBe(true);
  });
});

describe('Aurora renderer factory', () => {
  it('createAuroraRenderer throws a clear Error on a null 2D context and applies the device pixel ratio transform', () => {
    // Arrange: a canvas whose 2D context is unavailable
    const { atlas } = createFakeAtlas();
    const nullCanvas = createFakeCanvas(null);

    // Act / Assert: null context throws
    expect(() => createAuroraRenderer({ canvas: nullCanvas, atlas, logger: noopLogger })).toThrow(
      Error,
    );

    // Arrange: a canvas with dpr 2
    const dprAtlas = createFakeAtlas();
    const context = new FakePresentationContext(dprAtlas.idOf);
    const canvas = createFakeCanvas(context);
    const renderer = createAuroraRenderer({
      canvas,
      atlas: dprAtlas.atlas,
      logger: noopLogger,
      devicePixelRatio: 2,
    });

    // Act
    renderer.render(snapshotOf(playingState()), 0);

    // Assert: backing store and transform reflect the device pixel ratio
    expect(canvas.width).toBe(LAYOUT_BANDS.VIEWPORT_WIDTH_PX * 2);
    expect(canvas.height).toBe(LAYOUT_BANDS.VIEWPORT_HEIGHT_PX * 2);
    expect(context.setTransform).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0);
  });
});
