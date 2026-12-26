/**
 * @fileoverview Aurora Slate sprite/font manifest and resource-root loader.
 *
 * Declares the 16 sprite entries and 3 font entries from
 * `docs/asset-ui-manifest.md` (§4.1–§4.4, §6.1) in manifest order, resolves
 * every asset path from an injected resource root (never `process.cwd()`), and
 * loads a {@link SpriteAtlas} that fails visibly with {@link AssetLoadError}
 * naming the logical asset when any required asset is missing or invalid.
 *
 * Pure and headless: image and font loading are injected callbacks, so the
 * module has no DOM, Electron, or filesystem dependency at import time.
 */

import { AssetLoadError } from '../audio/types.js';

/** Logical sprite keys in manifest order. */
export type SpriteKey =
  | 'slab-active'
  | 'slab-settled'
  | 'cut-face'
  | 'overhang'
  | 'base'
  | 'bg-sky'
  | 'bg-ridge-far'
  | 'bg-motes'
  | 'particle-placement'
  | 'fx-perfect'
  | 'fx-milestone'
  | 'fx-miss'
  | 'title-logo'
  | 'hud-frame'
  | 'panel-gameover'
  | 'new-best';

/** One sprite manifest row: logical key, relative path, and logical size. */
export interface SpriteManifestEntry {
  readonly key: SpriteKey;
  readonly relativePath: string;
  readonly logicalWidth: number;
  readonly logicalHeight: number;
}

/** One font manifest row: logical key, relative path, and CSS weight. */
export interface FontManifestEntry {
  readonly key: string;
  readonly relativePath: string;
  readonly weight: number;
}

/** Structural image source: the only members the presentation layer reads. */
export interface CanvasImageSourceLike {
  readonly width: number;
  readonly height: number;
}

/** Loads one resolved sprite URL into an image source. */
export type SpriteImageLoader = (
  resolvedPath: string,
) => Promise<CanvasImageSourceLike | null | undefined>;

/** Loads one resolved font file, receiving its manifest entry and path. */
export type FontAssetLoader = (entry: FontManifestEntry, resolvedPath: string) => Promise<void>;

/** Loaded, disposable sprite atlas keyed by logical sprite key. */
export interface SpriteAtlas {
  /** Resource root the atlas was loaded from. */
  readonly resourceRoot: string;
  /** Frozen map of logical sprite key to loaded image source. */
  readonly sprites: Readonly<Record<string, CanvasImageSourceLike>>;
  /**
   * Resolve one logical sprite key.
   *
   * @throws AssetLoadError If the atlas is disposed or the key is unknown.
   */
  get(key: string): CanvasImageSourceLike;
  /** Whether {@link dispose} has been called. */
  isDisposed(): boolean;
  /** Release the atlas; idempotent. */
  dispose(): void;
}

/** Options for {@link loadSpriteAtlas}. */
export interface LoadSpriteAtlasOptions {
  /** Injected resource root (packaged `resources/assets` or dev `src/assets`). */
  readonly resourceRoot: string;
  /** Loader for one resolved sprite URL. */
  readonly imageLoader: SpriteImageLoader;
  /** Optional loader for the three bundled Space Grotesk font files. */
  readonly fontLoader?: FontAssetLoader;
}

/** The 16 sprite entries in manifest order (§4.1–§4.4). */
export const SPRITE_MANIFEST: readonly SpriteManifestEntry[] = Object.freeze([
  {
    key: 'slab-active',
    relativePath: 'sprites/slab-active.png',
    logicalWidth: 240,
    logicalHeight: 48,
  },
  {
    key: 'slab-settled',
    relativePath: 'sprites/slab-settled.png',
    logicalWidth: 240,
    logicalHeight: 48,
  },
  { key: 'cut-face', relativePath: 'sprites/cut-face.png', logicalWidth: 8, logicalHeight: 48 },
  { key: 'overhang', relativePath: 'sprites/overhang.png', logicalWidth: 240, logicalHeight: 48 },
  { key: 'base', relativePath: 'sprites/base.png', logicalWidth: 300, logicalHeight: 48 },
  { key: 'bg-sky', relativePath: 'sprites/bg-sky.png', logicalWidth: 720, logicalHeight: 960 },
  {
    key: 'bg-ridge-far',
    relativePath: 'sprites/bg-ridge-far.png',
    logicalWidth: 720,
    logicalHeight: 960,
  },
  { key: 'bg-motes', relativePath: 'sprites/bg-motes.png', logicalWidth: 720, logicalHeight: 960 },
  {
    key: 'particle-placement',
    relativePath: 'sprites/particle-placement.png',
    logicalWidth: 16,
    logicalHeight: 16,
  },
  {
    key: 'fx-perfect',
    relativePath: 'sprites/fx-perfect.png',
    logicalWidth: 256,
    logicalHeight: 256,
  },
  {
    key: 'fx-milestone',
    relativePath: 'sprites/fx-milestone.png',
    logicalWidth: 256,
    logicalHeight: 256,
  },
  { key: 'fx-miss', relativePath: 'sprites/fx-miss.png', logicalWidth: 256, logicalHeight: 256 },
  {
    key: 'title-logo',
    relativePath: 'sprites/title-logo.png',
    logicalWidth: 560,
    logicalHeight: 220,
  },
  { key: 'hud-frame', relativePath: 'sprites/hud-frame.png', logicalWidth: 720, logicalHeight: 96 },
  {
    key: 'panel-gameover',
    relativePath: 'sprites/panel-gameover.png',
    logicalWidth: 560,
    logicalHeight: 420,
  },
  { key: 'new-best', relativePath: 'sprites/new-best.png', logicalWidth: 360, logicalHeight: 96 },
]);

/** The 3 bundled Space Grotesk font entries in manifest order (§6.1). */
export const FONT_MANIFEST: readonly FontManifestEntry[] = Object.freeze([
  { key: 'font-regular', relativePath: 'fonts/SpaceGrotesk-Regular.ttf', weight: 400 },
  { key: 'font-medium', relativePath: 'fonts/SpaceGrotesk-Medium.ttf', weight: 500 },
  { key: 'font-bold', relativePath: 'fonts/SpaceGrotesk-Bold.ttf', weight: 700 },
]);

/** First manifest sprite key, named when the resource root itself is blank. */
const FIRST_SPRITE_KEY: SpriteKey = 'slab-active';

/**
 * Resolve one manifest-relative asset path against an injected resource root.
 *
 * Normalizes backslashes and collapses duplicate boundary slashes so the result
 * is always `<root>/<relative>` with a single separator.
 *
 * @param resourceRoot Injected resource root (trailing slash optional).
 * @param relativePath Manifest-relative path (leading slash optional).
 * @param logicalAsset Logical asset key named in the thrown error.
 * @returns The resolved asset URL/path.
 * @throws AssetLoadError If `resourceRoot` is blank.
 */
export function resolveVisualAssetPath(
  resourceRoot: string,
  relativePath: string,
  logicalAsset: string,
): string {
  const trimmedRoot = resourceRoot.trim();
  if (trimmedRoot.length === 0) {
    throw new AssetLoadError(logicalAsset, 'resourceRoot must be a non-empty path or URL');
  }
  const normalizedRoot = trimmedRoot.replace(/\\/g, '/').replace(/\/+$/, '');
  const normalizedRelative = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  return `${normalizedRoot}/${normalizedRelative}`;
}

/**
 * Derive the default resource root from the renderer document URL.
 *
 * Packaged builds load from `resources/app.asar/dist/renderer/index.html` and
 * resolve to `resources/assets`; development builds resolve to `src/assets`.
 *
 * @param locationHref The renderer document URL (`window.location.href`).
 * @returns The resolved resource root with no trailing slash.
 */
export function resolveDefaultResourceRoot(locationHref: string): string {
  const href = locationHref.trim();
  const relative = href.includes('app.asar') ? '../../../assets' : '../../src/assets';
  try {
    return new URL(relative, href).href.replace(/\/+$/, '');
  } catch {
    // Non-URL location strings fall back to a plain directory join.
    const withoutQuery = href.replace(/[?#].*$/, '');
    const lastSlash = withoutQuery.lastIndexOf('/');
    const directory = lastSlash >= 0 ? withoutQuery.slice(0, lastSlash + 1) : '';
    return `${directory}${relative}`.replace(/\/+$/, '');
  }
}

/** Narrow a loaded image to one with finite, positive dimensions. */
function hasValidDimensions(
  image: CanvasImageSourceLike | null | undefined,
): image is CanvasImageSourceLike {
  if (image === null || image === undefined) {
    return false;
  }
  return (
    Number.isFinite(image.width) &&
    image.width > 0 &&
    Number.isFinite(image.height) &&
    image.height > 0
  );
}

/** Extract a human-readable message from an unknown thrown value. */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Load every manifest sprite (and optionally every font) from an injected root.
 *
 * @param options Resource root plus injected image/font loaders.
 * @returns A disposable {@link SpriteAtlas} keyed by logical sprite key.
 * @throws AssetLoadError Naming the logical asset when the root is blank, an
 *   asset fails to load, or an image has invalid dimensions.
 */
export async function loadSpriteAtlas(options: LoadSpriteAtlasOptions): Promise<SpriteAtlas> {
  if (options.resourceRoot.trim().length === 0) {
    throw new AssetLoadError(FIRST_SPRITE_KEY, 'resourceRoot must be a non-empty path or URL');
  }

  const loaded = new Map<SpriteKey, CanvasImageSourceLike>();
  for (const entry of SPRITE_MANIFEST) {
    const resolvedPath = resolveVisualAssetPath(
      options.resourceRoot,
      entry.relativePath,
      entry.key,
    );
    let image: CanvasImageSourceLike | null | undefined;
    try {
      image = await options.imageLoader(resolvedPath);
    } catch (error) {
      throw new AssetLoadError(
        entry.key,
        `failed to load ${resolvedPath}: ${describeError(error)}`,
      );
    }
    if (!hasValidDimensions(image)) {
      throw new AssetLoadError(entry.key, `invalid or empty image dimensions at ${resolvedPath}`);
    }
    loaded.set(entry.key, image);
  }

  const fontLoader = options.fontLoader;
  if (fontLoader !== undefined) {
    for (const fontEntry of FONT_MANIFEST) {
      const resolvedFontPath = resolveVisualAssetPath(
        options.resourceRoot,
        fontEntry.relativePath,
        fontEntry.key,
      );
      try {
        await fontLoader(fontEntry, resolvedFontPath);
      } catch (error) {
        throw new AssetLoadError(
          fontEntry.key,
          `failed to load font ${resolvedFontPath}: ${describeError(error)}`,
        );
      }
    }
  }

  const sprites = Object.freeze(Object.fromEntries(loaded)) as Readonly<
    Record<string, CanvasImageSourceLike>
  >;
  let disposed = false;

  return {
    resourceRoot: options.resourceRoot,
    sprites,
    get(key: string): CanvasImageSourceLike {
      if (disposed) {
        throw new AssetLoadError(key, 'SpriteAtlas has been disposed');
      }
      const image = sprites[key];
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
}
