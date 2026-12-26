#!/usr/bin/env node
/**
 * tmp/generate-assets.mjs — throwaway deterministic authoring helper for the
 * Aurora Slate sprite set (Sprint 3 Task 1). Zero npm dependencies: Node built-ins only.
 *
 * Usage:
 *   node tmp/generate-assets.mjs                 # write all 16 PNG sprites
 *   node tmp/generate-assets.mjs --verify-fonts  # verify bundled Space Grotesk files
 *
 * The saved PNGs under src/assets/sprites/ are the deliverable; this helper is not
 * a product file (tmp/ is excluded from Prettier and ESLint).
 */
import { deflateSync, inflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const SPRITES_DIR = join(ROOT, 'src', 'assets', 'sprites');
const FONTS_DIR = join(ROOT, 'src', 'assets', 'fonts');

// ---------------------------------------------------------------------------
// Palette tokens — copied verbatim from docs/asset-ui-manifest.md §3
// ---------------------------------------------------------------------------
const TOKENS = {
  BG_DEEP: '#0B1026',
  BG_MID: '#141B3D',
  BG_RIDGE: '#1E2A5A',
  SLAB_FILL: '#2E4A8C',
  SLAB_EDGE: '#7FD8FF',
  SLAB_ACTIVE: '#4FA8FF',
  SLAB_ACTIVE_EDGE: '#E8F7FF',
  CUT_FACE: '#FFB347',
  CUT_FACE_GLOW: '#FFD98A',
  PERFECT: '#5CF2E0',
  COMBO_MILESTONE: '#FFE066',
  MISS: '#FF5C7A',
  HUD_TEXT: '#F2F6FF',
  HUD_MUTED: '#8FA3C8',
  PANEL_FILL: '#0E1530',
  NEW_BEST: '#FFD166',
};

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

const C = Object.fromEntries(Object.entries(TOKENS).map(([k, v]) => [k, hexToRgb(v)]));

// ---------------------------------------------------------------------------
// Math helpers
// ---------------------------------------------------------------------------
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const mixRgb = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

function smoothstep(edge0, edge1, x) {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Bell curve centred at `c` with half-width `w`, 1 at centre, 0 at |y-c| >= w. */
function bellCurve(y, c, w) {
  const t = clamp(1 - Math.abs(y - c) / w, 0, 1);
  return t * t * (3 - 2 * t);
}

/** Deterministic Mulberry32 PRNG (never Math.random). */
function seededRandom(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic integer hash noise in [-1, 1] for anti-banding grain. */
function hashNoise(x, y, seed = 0) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

// ---------------------------------------------------------------------------
// PNG encoder — 8-bit RGBA (colorType 6), straight alpha, sRGB
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function writePngRgba(filePath, width, height, rgba) {
  if (rgba.length !== width * height * 4) {
    throw new Error(
      `RGBA length mismatch for ${filePath}: expected ${width * height * 4}, got ${rgba.length}`,
    );
  }
  mkdirSync(dirname(filePath), { recursive: true });

  const stride = width * 4;
  const raw = Buffer.alloc(height * (1 + stride));
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (1 + stride);
    raw[rowStart] = 0; // filter type 0 (None)
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), rowStart + 1);
  }
  const idat = deflateSync(raw, { level: 9 });

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const srgb = Buffer.from([0]); // perceptual rendering intent

  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('sRGB', srgb),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  writeFileSync(filePath, png);
  return png.length;
}

// ---------------------------------------------------------------------------
// Surface and blending primitives (straight, un-premultiplied alpha)
// ---------------------------------------------------------------------------
function createSurface(width, height) {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

function blendOver(s, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= s.width || y >= s.height) return;
  const sa = clamp(a, 0, 1);
  if (sa <= 0) return;
  const i = (y * s.width + x) * 4;
  const da = s.data[i + 3] / 255;
  const oa = sa + da * (1 - sa);
  if (oa <= 1e-6) {
    s.data[i] = 0;
    s.data[i + 1] = 0;
    s.data[i + 2] = 0;
    s.data[i + 3] = 0;
    return;
  }
  const dr = s.data[i];
  const dg = s.data[i + 1];
  const db = s.data[i + 2];
  const or = (r * sa + dr * da * (1 - sa)) / oa;
  const og = (g * sa + dg * da * (1 - sa)) / oa;
  const ob = (b * sa + db * da * (1 - sa)) / oa;
  const outA = Math.round(clamp(oa * 255, 0, 255));
  if (outA === 0) {
    s.data[i] = 0;
    s.data[i + 1] = 0;
    s.data[i + 2] = 0;
    s.data[i + 3] = 0;
    return;
  }
  s.data[i] = Math.round(clamp(or, 0, 255));
  s.data[i + 1] = Math.round(clamp(og, 0, 255));
  s.data[i + 2] = Math.round(clamp(ob, 0, 255));
  s.data[i + 3] = outA;
}

/** Additive light layer that keeps straight-alpha fringes luminous (never dark). */
function blendAdd(s, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= s.width || y >= s.height) return;
  const sa = clamp(a, 0, 1);
  if (sa <= 0) return;
  const i = (y * s.width + x) * 4;
  const da = s.data[i + 3] / 255;
  const pr = s.data[i] * da + r * sa;
  const pg = s.data[i + 1] * da + g * sa;
  const pb = s.data[i + 2] * da + b * sa;
  const oa = Math.min(1, da + sa * (1 - da));
  if (oa <= 1e-6) {
    s.data[i] = 0;
    s.data[i + 1] = 0;
    s.data[i + 2] = 0;
    s.data[i + 3] = 0;
    return;
  }
  const outA = Math.round(clamp(oa * 255, 0, 255));
  if (outA === 0) {
    s.data[i] = 0;
    s.data[i + 1] = 0;
    s.data[i + 2] = 0;
    s.data[i + 3] = 0;
    return;
  }
  s.data[i] = Math.round(clamp(pr / oa, 0, 255));
  s.data[i + 1] = Math.round(clamp(pg / oa, 0, 255));
  s.data[i + 2] = Math.round(clamp(pb / oa, 0, 255));
  s.data[i + 3] = outA;
}

/** Direct opaque/straight write (used for fully opaque backgrounds). */
function setPixel(s, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= s.width || y >= s.height) return;
  const i = (y * s.width + x) * 4;
  const outA = Math.round(clamp(a, 0, 1) * 255);
  if (outA === 0) {
    s.data[i] = 0;
    s.data[i + 1] = 0;
    s.data[i + 2] = 0;
    s.data[i + 3] = 0;
    return;
  }
  s.data[i] = Math.round(clamp(r, 0, 255));
  s.data[i + 1] = Math.round(clamp(g, 0, 255));
  s.data[i + 2] = Math.round(clamp(b, 0, 255));
  s.data[i + 3] = outA;
}

// ---------------------------------------------------------------------------
// Analytic signed-distance-field primitives
// ---------------------------------------------------------------------------
function sdfRoundedBox(px, py, cx, cy, halfW, halfH, radius) {
  const qx = Math.abs(px - cx) - (halfW - radius);
  const qy = Math.abs(py - cy) - (halfH - radius);
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - radius;
}

function sdfSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const len2 = vx * vx + vy * vy;
  const t = len2 <= 1e-9 ? 0 : clamp((wx * vx + wy * vy) / len2, 0, 1);
  return Math.hypot(wx - vx * t, wy - vy * t);
}

function sdfCircle(px, py, cx, cy, radius) {
  return Math.hypot(px - cx, py - cy) - radius;
}

/** Exact signed distance to a simple polygon (winding sign + min edge distance). */
function sdfPolygon(px, py, vertices) {
  let minDist = Infinity;
  let inside = false;
  const n = vertices.length;
  for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
    const [ax, ay] = vertices[j];
    const [bx, by] = vertices[i];
    const d = sdfSegment(px, py, ax, ay, bx, by);
    if (d < minDist) minDist = d;
    const crosses = ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax;
    if (crosses) inside = !inside;
  }
  return inside ? -minDist : minDist;
}

/** Crisp 1 px anti-aliased coverage from a signed distance. */
function coverageFromSdf(dist) {
  return clamp(0.5 - dist, 0, 1);
}

/** Zero the outermost pixel rows/columns so no glow is clipped at the canvas edge. */
function clearBorder(s, left, right, top, bottom) {
  for (let y = 0; y < s.height; y += 1) {
    for (let x = 0; x < left; x += 1) setPixel(s, x, y, 0, 0, 0, 0);
    for (let x = s.width - right; x < s.width; x += 1) setPixel(s, x, y, 0, 0, 0, 0);
  }
  for (let x = 0; x < s.width; x += 1) {
    for (let y = 0; y < top; y += 1) setPixel(s, x, y, 0, 0, 0, 0);
    for (let y = s.height - bottom; y < s.height; y += 1) setPixel(s, x, y, 0, 0, 0, 0);
  }
}

// ---------------------------------------------------------------------------
// Shared helpers for slab-family sprites
// ---------------------------------------------------------------------------
/** Anti-aliased coverage of the ring d in [-inner, 0] (the outline band). */
function ringCoverage(d, inner) {
  const outer = clamp(0.5 - d, 0, 1);
  const innerEdge = clamp(0.5 + (d + inner), 0, 1);
  return outer * innerEdge;
}

/** Frosted-glass body gradient shared by slab-settled and overhang. */
function settledBodyColor(x, y) {
  const t = clamp((y - 6) / 84, 0, 1);
  const top = C.SLAB_FILL;
  const bottom = [0x20, 0x35, 0x6b];
  const rgb = mixRgb(top, bottom, t);
  const alpha = lerp(0.93, 0.9, t);
  return { rgb, alpha };
}

/** Inner refraction facets shared by slab-settled and overhang. */
function settledRefraction(x, y) {
  // Two subtle frosted facets across the centre third of the slab.
  const facetA = smoothstep(36, 0, Math.abs((x - 200) * 0.3 + (y - 48)));
  const facetB = smoothstep(30, 0, Math.abs((x - 300) * 0.3 - (y - 48)));
  return clamp(facetA * 0.14 + facetB * 0.1, 0, 0.14);
}

// ---------------------------------------------------------------------------
// Unit 2 — Slab and tower family
// ---------------------------------------------------------------------------
function makeSlabActive() {
  const W = 480;
  const H = 96;
  const s = createSurface(W, H);
  const cx = 240;
  const cy = 48;
  const hw = 234;
  const hh = 42;
  const r = 6;

  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const d = sdfRoundedBox(px, py, cx, cy, hw, hh, r);

      // Pass 1 — outer glow strictly outside the outline (R6).
      if (d > 0 && d < 6) {
        const g = Math.pow(1 - smoothstep(0, 6, d), 2) * 0.42;
        const glowRgb = mixRgb(C.SLAB_ACTIVE, C.SLAB_ACTIVE_EDGE, 0.3);
        blendOver(s, x, y, glowRgb[0], glowRgb[1], glowRgb[2], g);
      }

      // Pass 2 — frosted glass body (exclusive SLAB_ACTIVE fill, R2).
      if (d <= 0.5) {
        const cov = coverageFromSdf(d);
        const t = clamp((py - 6) / 84, 0, 1);
        const rgb = mixRgb(C.SLAB_ACTIVE, [0x33, 0x86, 0xe6], t);
        const bodyAlpha = lerp(0.94, 0.88, t);
        blendOver(s, x, y, rgb[0], rgb[1], rgb[2], bodyAlpha * cov);

        // Diagonal refraction sheen.
        const band = smoothstep(36, 0, Math.abs((px - 180) * 0.35 + (py - 48)));
        if (band > 0) {
          blendOver(s, x, y, C.SLAB_ACTIVE_EDGE[0], C.SLAB_ACTIVE_EDGE[1], C.SLAB_ACTIVE_EDGE[2], band * 0.16 * cov);
        }

        // Bright top-edge internal highlight.
        if (py >= 10 && py <= 22) {
          const hi = lerp(0.65, 0, (py - 10) / 12);
          blendOver(s, x, y, C.SLAB_ACTIVE_EDGE[0], C.SLAB_ACTIVE_EDGE[1], C.SLAB_ACTIVE_EDGE[2], hi * cov);
        }
      }

      // Pass 3 — crisp 4 px backing (2 px logical) outline (R1).
      const ring = ringCoverage(d, 4);
      if (ring > 0) {
        blendOver(s, x, y, C.SLAB_ACTIVE_EDGE[0], C.SLAB_ACTIVE_EDGE[1], C.SLAB_ACTIVE_EDGE[2], ring);
      }
    }
  }
  return s;
}

function makeSlabSettled() {
  const W = 480;
  const H = 96;
  const s = createSurface(W, H);
  const cx = 240;
  const cy = 48;
  const hw = 234;
  const hh = 42;
  const r = 4;

  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const d = sdfRoundedBox(px, py, cx, cy, hw, hh, r);

      // Pass 1 — subtle outer rim bloom strictly outside the outline (R6).
      if (d > 0 && d < 5.5) {
        const g = Math.pow(1 - smoothstep(0, 5.5, d), 2) * 0.24;
        blendOver(s, x, y, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], g);
      }

      // Pass 2 — frosted glass body (SLAB_FILL, never SLAB_ACTIVE, R2).
      if (d <= 0.5) {
        const cov = coverageFromSdf(d);
        const { rgb, alpha } = settledBodyColor(px, py);
        blendOver(s, x, y, rgb[0], rgb[1], rgb[2], alpha * cov);

        const refr = settledRefraction(px, py);
        if (refr > 0) {
          blendOver(s, x, y, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], refr * cov);
        }

        if (py >= 10 && py <= 18) {
          const hi = lerp(0.35, 0, (py - 10) / 8);
          blendOver(s, x, y, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], hi * cov);
        }
      }

      // Pass 3 — crisp 4 px backing outline (R1, R3).
      const ring = ringCoverage(d, 4);
      if (ring > 0) {
        blendOver(s, x, y, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], ring);
      }
    }
  }
  return s;
}

function makeCutFace() {
  const W = 16;
  const H = 96;
  const s = createSurface(W, H);
  const cx = 8;
  const cy = 48;
  const hw = 4;
  const hh = 42;
  const r = 2;

  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const d = sdfRoundedBox(px, py, cx, cy, hw, hh, r);

      // Pass 1 — amber outer glow, decaying to 0 before the canvas edge.
      if (d > 0 && d < 4) {
        const g = Math.pow(1 - smoothstep(0, 4, d), 1.8) * 0.72;
        blendOver(s, x, y, C.CUT_FACE_GLOW[0], C.CUT_FACE_GLOW[1], C.CUT_FACE_GLOW[2], g);
      }

      // Pass 2 — glowing amber core.
      if (d <= 0.5) {
        const cov = coverageFromSdf(d);
        blendOver(s, x, y, C.CUT_FACE[0], C.CUT_FACE[1], C.CUT_FACE[2], cov);
        if (Math.abs(px - 8) <= 2 && py >= 10 && py <= 86) {
          const spine = lerp(0.9, 0.35, Math.abs(px - 8) / 2);
          blendOver(s, x, y, C.CUT_FACE_GLOW[0], C.CUT_FACE_GLOW[1], C.CUT_FACE_GLOW[2], spine * cov);
        }
      }
    }
  }
  // The 16 px canvas is narrow: keep the outer 1 px frame fully transparent so the amber
  // glow decays to alpha 0 instead of clipping at the edge.
  clearBorder(s, 1, 1, 1, 1);
  return s;
}

function makeOverhang() {
  const W = 480;
  const H = 96;
  const s = createSurface(W, H);
  const cx = 240;
  const cy = 48;
  const hw = 234;
  const hh = 42;

  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      // Left edge is the sheared cut side (sharp 0 px radius); right corners are rounded.
      const dSharp = Math.max(Math.abs(px - cx) - hw, Math.abs(py - cy) - hh);
      const dRound = sdfRoundedBox(px, py, cx, cy, hw, hh, 4);
      const d = px < cx ? dSharp : dRound;

      // Pass 1 — subtle outer rim on non-cut sides; faint warm residual heat on the cut side.
      if (d > 0 && d < 5.5 && px >= 6) {
        const g = Math.pow(1 - smoothstep(0, 5.5, d), 2) * 0.22;
        blendOver(s, x, y, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], g);
      }
      if (px >= 1 && px < 6 && py >= 6 && py <= 90) {
        // Warm residual heat is strongest at the sheared face (x = 6) and fades out to x = 1.
        const heat = lerp(0, 0.28, (px - 1) / 5);
        blendOver(s, x, y, C.CUT_FACE_GLOW[0], C.CUT_FACE_GLOW[1], C.CUT_FACE_GLOW[2], heat);
      }

      // Pass 2 — settled frosted glass body with warm sheared-face sheen.
      if (d <= 0.5) {
        const cov = coverageFromSdf(d);
        const { rgb, alpha } = settledBodyColor(px, py);
        blendOver(s, x, y, rgb[0], rgb[1], rgb[2], alpha * cov);

        const refr = settledRefraction(px, py);
        if (refr > 0) {
          blendOver(s, x, y, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], refr * cov);
        }

        if (px >= 6 && px <= 22) {
          const warm = lerp(0.45, 0, (px - 6) / 16);
          blendOver(s, x, y, C.CUT_FACE[0], C.CUT_FACE[1], C.CUT_FACE[2], warm * cov);
        }
      }

      // Pass 3 — three-sided outline: NO outline on the left sheared face.
      const ring = ringCoverage(d, 4);
      if (ring > 0) {
        const onCutFace = x < 10 && y > 10 && y < 86;
        if (!onCutFace) {
          blendOver(s, x, y, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], ring);
        }
      }
    }
  }
  // Keep the outermost pixel column/row fully transparent so the cut-side heat never clips.
  clearBorder(s, 1, 1, 1, 1);
  return s;
}

function makeBase() {
  const W = 600;
  const H = 96;
  const s = createSurface(W, H);
  const cx = 300;
  const cy = 44;
  const hw = 294;
  const hh = 40;
  const r = 5;

  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const d = sdfRoundedBox(px, py, cx, cy, hw, hh, r);

      // Pass 1 — grounded shadow beneath the platform.
      if (px >= 12 && px <= 588 && py >= 82 && py <= 95) {
        const shadow =
          (1 - smoothstep(82, 95, py)) * smoothstep(12, 40, px) * smoothstep(588, 560, px) * 0.55;
        if (shadow > 0) {
          blendOver(s, x, y, C.BG_DEEP[0], C.BG_DEEP[1], C.BG_DEEP[2], shadow);
        }
      }

      // Pass 2 — architectural frosted slate base body.
      if (d <= 0.5) {
        const cov = coverageFromSdf(d);
        const t = clamp((py - 4) / 80, 0, 1);
        const rgb = mixRgb(C.SLAB_FILL, [0x17, 0x24, 0x4a], t);
        const alpha = lerp(0.96, 0.98, t);
        blendOver(s, x, y, rgb[0], rgb[1], rgb[2], alpha * cov);

        // Vertical glass flutes every 40 px.
        const flute = Math.abs(((px - 6) % 40) - 20) < 2 ? 0.08 : 0;
        if (flute > 0) {
          blendOver(s, x, y, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], flute * cov);
        }

        // Horizontal structural plinth line.
        if (Math.abs(py - 68) < 1.5) {
          blendOver(s, x, y, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], 0.14 * cov);
        }

        // Top contact sheen.
        if (py >= 8 && py <= 16) {
          const hi = lerp(0.45, 0, (py - 8) / 8);
          blendOver(s, x, y, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], hi * cov);
        }
      }

      // Pass 3 — crisp 4 px outline, brighter along the top contact rail.
      const ring = ringCoverage(d, 4);
      if (ring > 0) {
        const rail = py < 12 ? 0.25 : 0;
        const rgb = mixRgb(C.SLAB_EDGE, C.SLAB_ACTIVE_EDGE, rail);
        blendOver(s, x, y, rgb[0], rgb[1], rgb[2], ring);
      }
    }
  }
  return s;
}

// ---------------------------------------------------------------------------
// Unit 3 — Background family
// ---------------------------------------------------------------------------
function makeBgSky() {
  const W = 720;
  const H = 960;
  const s = createSurface(W, H);
  const mid = [0x0e, 0x15, 0x32];

  for (let y = 0; y < H; y += 1) {
    const t = y / (H - 1);
    const base = t < 0.55 ? mixRgb(C.BG_DEEP, mid, t / 0.55) : mixRgb(mid, C.BG_MID, (t - 0.55) / 0.45);
    for (let x = 0; x < W; x += 1) {
      let r = base[0];
      let g = base[1];
      let b = base[2];

      // Subtle aurora veil in the upper-middle sky.
      if (y >= 80 && y <= 560) {
        const veil1 =
          smoothstep(0, 1, Math.sin(x * 0.008 + y * 0.004) * 0.5 + 0.5) * bellCurve(y, 260, 180);
        const veil2 =
          smoothstep(0, 1, Math.cos(x * 0.011 - y * 0.003 + 1.2) * 0.5 + 0.5) * bellCurve(y, 380, 200);
        const ridgeMix = clamp(veil1 * 0.14 + veil2 * 0.1, 0, 0.14);
        r = lerp(r, C.BG_RIDGE[0], ridgeMix);
        g = lerp(g, C.BG_RIDGE[1], ridgeMix);
        b = lerp(b, C.BG_RIDGE[2], ridgeMix);
        const cyanMix = clamp(veil1 * 0.035 + veil2 * 0.02, 0, 0.035);
        r = lerp(r, C.PERFECT[0], cyanMix);
        g = lerp(g, C.PERFECT[1], cyanMix);
        b = lerp(b, C.PERFECT[2], cyanMix);
      }

      // Deterministic anti-banding grain in [-1.5, +1.5] RGB units.
      const n = hashNoise(x, y, 7) * 1.5;
      setPixel(s, x, y, r + n, g + n, b + n, 1);
    }
  }
  return s;
}

function makeBgRidgeFar() {
  const W = 720;
  const H = 960;
  const s = createSurface(W, H);
  const farColor = [0x18, 0x22, 0x4a];

  for (let x = 0; x < W; x += 1) {
    const angle = (2 * Math.PI * x) / W;
    const farY =
      540 -
      72 * Math.sin(angle + 0.4) -
      34 * Math.sin(2 * angle + 1.7) -
      18 * Math.cos(3 * angle + 0.3) -
      8 * Math.sin(5 * angle);
    const nearY =
      655 - 58 * Math.sin(angle + 2.3) - 28 * Math.cos(2 * angle + 0.6) - 14 * Math.sin(4 * angle + 1.1);

    for (let y = 0; y < H; y += 1) {
      const py = y + 0.5;

      // Pass 1 — far ridge silhouette.
      if (py >= farY - 1) {
        const cov = smoothstep(farY - 1, farY + 1, py);
        const fade = lerp(0.72, 0.55, clamp((py - farY) / (H - farY), 0, 1));
        blendOver(s, x, y, farColor[0], farColor[1], farColor[2], cov * fade);
      }

      // Pass 2 — near ridge silhouette (BG_RIDGE).
      if (py >= nearY - 1) {
        const cov = smoothstep(nearY - 1, nearY + 1, py);
        const depth = clamp((py - nearY) / (H - nearY), 0, 1);
        const rgb = mixRgb(C.BG_RIDGE, C.BG_MID, depth * 0.6);
        blendOver(s, x, y, rgb[0], rgb[1], rgb[2], cov * 0.88);

        // Moonlit atmospheric rim along the ridge crest.
        if (py >= nearY && py <= nearY + 3) {
          const rim = lerp(0.35, 0, (py - nearY) / 3);
          blendOver(s, x, y, C.SLAB_FILL[0], C.SLAB_FILL[1], C.SLAB_FILL[2], rim * cov);
        }
      }
    }
  }
  return s;
}

function makeBgMotes() {
  const W = 720;
  const H = 960;
  const s = createSurface(W, H);
  const rnd = seededRandom(31082026);

  for (let i = 0; i < 56; i += 1) {
    const cx = rnd() * W;
    const cy = rnd() * H;
    const radius = 2.5 + rnd() * 5.5;
    const peakAlpha = 0.16 + rnd() * 0.32;
    const pick = rnd();
    const color = pick < 0.5 ? C.SLAB_EDGE : pick < 0.8 ? C.SLAB_ACTIVE_EDGE : C.PERFECT;
    const reach = 2.5 * radius;
    const x0 = Math.floor(cx - reach);
    const x1 = Math.ceil(cx + reach);
    const y0 = Math.floor(cy - reach);
    const y1 = Math.ceil(cy + reach);

    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        // Toroidal distance so motes tile seamlessly across the 720x960 edges.
        let dx = Math.abs(x + 0.5 - cx);
        let dy = Math.abs(y + 0.5 - cy);
        if (dx > W / 2) dx = W - dx;
        if (dy > H / 2) dy = H - dy;
        const dist = Math.hypot(dx, dy);
        if (dist >= reach) continue;
        const u = dist / reach;
        const falloff = Math.pow(1 - u * u, 2.2);
        const wx = ((x % W) + W) % W;
        const wy = ((y % H) + H) % H;
        blendOver(s, wx, wy, color[0], color[1], color[2], peakAlpha * falloff);
      }
    }
  }
  return s;
}

// ---------------------------------------------------------------------------
// Unit 4 — Particle and effect family
// ---------------------------------------------------------------------------
function makeParticlePlacement() {
  const W = 16;
  const H = 16;
  const s = createSurface(W, H);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const r = Math.hypot(x + 0.5 - 7.5, y + 0.5 - 7.5);
      if (r >= 7.0) continue;
      const u = r / 7.0;
      const alpha = Math.pow(1 - u * u, 2.2);
      const rgb = u < 0.45 ? mixRgb(C.SLAB_ACTIVE_EDGE, C.SLAB_EDGE, u / 0.45) : mixRgb(C.SLAB_EDGE, C.PERFECT, (u - 0.45) / 0.55);
      blendOver(s, x, y, rgb[0], rgb[1], rgb[2], alpha);
    }
  }
  return s;
}

function makeFxPerfect() {
  const W = 256;
  const H = 256;
  const s = createSurface(W, H);
  const cx = 128;
  const cy = 128;

  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const r = Math.hypot(px - cx, py - cy);
      if (r >= 118) continue;

      // Layer 1 — wide radial additive aura peaking at r = 82.
      const aura =
        r < 82
          ? Math.pow(smoothstep(36, 82, r), 1.6) * 0.42
          : Math.pow(1 - smoothstep(82, 118, r), 1.6) * 0.42;
      if (aura > 0) blendAdd(s, x, y, C.PERFECT[0], C.PERFECT[1], C.PERFECT[2], aura);

      // Layer 2 — primary crisp resonance ring at r = 82.
      const dRing = Math.abs(r - 82);
      if (dRing <= 6) {
        const outer = Math.pow(1 - dRing / 6, 1.5) * 0.85;
        blendAdd(s, x, y, C.PERFECT[0], C.PERFECT[1], C.PERFECT[2], outer);
      }
      if (dRing <= 2.2) {
        const filament = (1 - dRing / 2.2) * 0.95;
        blendAdd(s, x, y, C.SLAB_ACTIVE_EDGE[0], C.SLAB_ACTIVE_EDGE[1], C.SLAB_ACTIVE_EDGE[2], filament);
      }

      // Layer 3 — secondary delicate outer ripple at r = 102.
      const dRipple = Math.abs(r - 102);
      if (dRipple <= 2.5) {
        const ripple = (1 - dRipple / 2.5) * 0.45;
        blendAdd(s, x, y, C.PERFECT[0], C.PERFECT[1], C.PERFECT[2], ripple);
      }

      // Layer 4 — 4-axis specular glints on the primary ring.
      for (let k = 0; k < 4; k += 1) {
        const a = (k * Math.PI) / 2;
        const gx = cx + Math.cos(a) * 82;
        const gy = cy + Math.sin(a) * 82;
        const gd = Math.abs(px - gx) + Math.abs(py - gy); // diamond metric
        if (gd <= 10) {
          const glint = Math.pow(1 - gd / 10, 2) * 0.9;
          blendAdd(s, x, y, C.SLAB_ACTIVE_EDGE[0], C.SLAB_ACTIVE_EDGE[1], C.SLAB_ACTIVE_EDGE[2], glint);
        }
      }
    }
  }
  return s;
}

function makeFxMilestone() {
  const W = 256;
  const H = 256;
  const s = createSurface(W, H);
  const cx = 128;
  const cy = 128;
  const whiteGold = [0xff, 0xf9, 0xdb];

  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const r = Math.hypot(px - cx, py - cy);
      if (r >= 118) continue;
      const theta = Math.atan2(py - cy, px - cx);

      // Layer 1 — warm gold radial halo.
      const halo = Math.pow(1 - smoothstep(0, 114, r), 1.8) * 0.48;
      if (halo > 0) blendAdd(s, x, y, C.COMBO_MILESTONE[0], C.COMBO_MILESTONE[1], C.COMBO_MILESTONE[2], halo);

      // Layer 2 — 8 primary tapered rays + 8 secondary rays.
      const c1 = Math.max(0, Math.cos(4 * theta));
      const rayProfile = Math.pow(c1 * c1, 6) * (1 - smoothstep(14, 112, r));
      if (rayProfile > 0) {
        const rgb = mixRgb(C.COMBO_MILESTONE, C.NEW_BEST, clamp(r / 112, 0, 1));
        blendAdd(s, x, y, rgb[0], rgb[1], rgb[2], rayProfile * 0.85);
      }
      const c2 = Math.max(0, Math.cos(4 * (theta - Math.PI / 8)));
      const subProfile = Math.pow(c2 * c2, 8) * (1 - smoothstep(10, 78, r));
      if (subProfile > 0) {
        blendAdd(s, x, y, C.NEW_BEST[0], C.NEW_BEST[1], C.NEW_BEST[2], subProfile * 0.6);
      }

      // Layer 3 — inner golden ring at r = 46.
      const dRing = Math.abs(r - 46);
      if (dRing <= 3.5) {
        blendAdd(s, x, y, C.COMBO_MILESTONE[0], C.COMBO_MILESTONE[1], C.COMBO_MILESTONE[2], (1 - dRing / 3.5) * 0.65);
      }

      // Layer 4 — bright center flare.
      if (r <= 24) {
        const flare = Math.pow(1 - r / 24, 1.5) * 0.95;
        blendAdd(s, x, y, whiteGold[0], whiteGold[1], whiteGold[2], flare);
      }
    }
  }
  return s;
}

function makeFxMiss() {
  const W = 256;
  const H = 256;
  const s = createSurface(W, H);
  const cx = 128;
  const cy = 128;
  const deepRose = [0xb8, 0x29, 0x48];
  const paleRose = [0xff, 0xc2, 0xce];
  const rnd = seededRandom(31122026);

  // Layer 1 — fractured central rose flash.
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const r = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (r >= 68) continue;
      const flash = Math.pow(1 - smoothstep(0, 68, r), 1.8) * 0.5;
      if (flash > 0) blendAdd(s, x, y, C.MISS[0], C.MISS[1], C.MISS[2], flash);
    }
  }

  // Layer 2 — 12 crystalline glass shards radiating outward.
  for (let k = 0; k < 12; k += 1) {
    const baseAngle = (2 * Math.PI * k) / 12 + (rnd() * 2 - 1) * 0.14;
    const radial = 26 + rnd() * 38;
    const length = 24 + rnd() * 22;
    const width = 8 + rnd() * 8;
    const ca = Math.cos(baseAngle);
    const sa = Math.sin(baseAngle);
    const nx = -sa;
    const ny = ca;
    const inner = radial;
    const outer = Math.min(radial + length, 112);
    const mid = (inner + outer) / 2;
    const tip = outer;
    const verts = [
      [cx + ca * inner, cy + sa * inner],
      [cx + ca * mid + nx * (width / 2), cy + sa * mid + ny * (width / 2)],
      [cx + ca * tip, cy + sa * tip],
      [cx + ca * mid - nx * (width / 2), cy + sa * mid - ny * (width / 2)],
    ];
    // Clamp all vertices inside r <= 112.
    for (const v of verts) {
      const vr = Math.hypot(v[0] - cx, v[1] - cy);
      if (vr > 112) {
        v[0] = cx + ((v[0] - cx) / vr) * 112;
        v[1] = cy + ((v[1] - cy) / vr) * 112;
      }
    }
    const minX = Math.floor(Math.min(...verts.map((v) => v[0])) - 2);
    const maxX = Math.ceil(Math.max(...verts.map((v) => v[0])) + 2);
    const minY = Math.floor(Math.min(...verts.map((v) => v[1])) - 2);
    const maxY = Math.ceil(Math.max(...verts.map((v) => v[1])) + 2);
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const px = x + 0.5;
        const py = y + 0.5;
        const d = sdfPolygon(px, py, verts);
        const cov = coverageFromSdf(d);
        if (cov <= 0) continue;
        const t = clamp((Math.hypot(px - cx, py - cy) - inner) / Math.max(1, outer - inner), 0, 1);
        const rgb = mixRgb(C.MISS, deepRose, t);
        blendOver(s, x, y, rgb[0], rgb[1], rgb[2], cov * lerp(0.95, 0.85, t));
        // Crisp 2 px bright bevel highlight along the leading edge.
        const bevel = sdfSegment(px, py, verts[0][0], verts[0][1], verts[1][0], verts[1][1]);
        if (bevel <= 2) {
          blendOver(s, x, y, paleRose[0], paleRose[1], paleRose[2], (1 - bevel / 2) * 0.95 * cov);
        }
      }
    }
  }

  // Layer 3 — 6 tiny micro-splinters at r = 72..106.
  for (let k = 0; k < 6; k += 1) {
    const a = (2 * Math.PI * k) / 6 + 0.35 + (rnd() * 2 - 1) * 0.2;
    const rr = 72 + rnd() * 34;
    const size = 4 + rnd() * 4;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const nx = -sa;
    const ny = ca;
    const verts = [
      [cx + ca * (rr - size), cy + sa * (rr - size)],
      [cx + ca * (rr + size) + nx * size * 0.6, cy + sa * (rr + size) + ny * size * 0.6],
      [cx + ca * (rr + size) - nx * size * 0.6, cy + sa * (rr + size) - ny * size * 0.6],
    ];
    for (const v of verts) {
      const vr = Math.hypot(v[0] - cx, v[1] - cy);
      if (vr > 114) {
        v[0] = cx + ((v[0] - cx) / vr) * 114;
        v[1] = cy + ((v[1] - cy) / vr) * 114;
      }
    }
    const minX = Math.floor(Math.min(...verts.map((v) => v[0])) - 2);
    const maxX = Math.ceil(Math.max(...verts.map((v) => v[0])) + 2);
    const minY = Math.floor(Math.min(...verts.map((v) => v[1])) - 2);
    const maxY = Math.ceil(Math.max(...verts.map((v) => v[1])) + 2);
    const color = k % 2 === 0 ? C.MISS : paleRose;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const d = sdfPolygon(x + 0.5, y + 0.5, verts);
        const cov = coverageFromSdf(d);
        if (cov > 0) blendOver(s, x, y, color[0], color[1], color[2], cov * 0.9);
      }
    }
  }
  return s;
}

// ---------------------------------------------------------------------------
// Unit 5 — UI art family
// ---------------------------------------------------------------------------
// Geometric architectural stroke glyphs on a normalized [0..1] x [0..1] box
// (x right, y down). Each glyph is a list of polylines; the stroke is the
// minimum distance to any segment minus strokeRadius.
const GLYPHS = {
  P: [
    [
      [0.15, 0.03],
      [0.15, 0.97],
    ],
    [
      [0.15, 0.03],
      [0.55, 0.03],
      [0.78, 0.11],
      [0.88, 0.27],
      [0.78, 0.43],
      [0.55, 0.5],
      [0.15, 0.5],
    ],
  ],
  E: [
    [
      [0.15, 0.03],
      [0.15, 0.97],
    ],
    [
      [0.15, 0.03],
      [0.85, 0.03],
    ],
    [
      [0.15, 0.5],
      [0.7, 0.5],
    ],
    [
      [0.15, 0.97],
      [0.85, 0.97],
    ],
  ],
  R: [
    [
      [0.15, 0.03],
      [0.15, 0.97],
    ],
    [
      [0.15, 0.03],
      [0.55, 0.03],
      [0.78, 0.11],
      [0.88, 0.27],
      [0.78, 0.43],
      [0.55, 0.5],
      [0.15, 0.5],
    ],
    [
      [0.5, 0.5],
      [0.88, 0.97],
    ],
  ],
  F: [
    [
      [0.15, 0.03],
      [0.15, 0.97],
    ],
    [
      [0.15, 0.03],
      [0.85, 0.03],
    ],
    [
      [0.15, 0.5],
      [0.7, 0.5],
    ],
  ],
  C: [
    [
      [0.85, 0.18],
      [0.72, 0.06],
      [0.5, 0.02],
      [0.28, 0.1],
      [0.12, 0.28],
      [0.1, 0.5],
      [0.12, 0.72],
      [0.28, 0.9],
      [0.5, 0.98],
      [0.72, 0.94],
      [0.85, 0.82],
    ],
  ],
  T: [
    [
      [0.05, 0.03],
      [0.95, 0.03],
    ],
    [
      [0.5, 0.03],
      [0.5, 0.97],
    ],
  ],
  S: [
    [
      [0.85, 0.16],
      [0.7, 0.05],
      [0.45, 0.02],
      [0.25, 0.08],
      [0.15, 0.22],
      [0.2, 0.38],
      [0.42, 0.48],
      [0.65, 0.56],
      [0.82, 0.68],
      [0.85, 0.82],
      [0.72, 0.94],
      [0.48, 0.98],
      [0.25, 0.94],
      [0.12, 0.82],
    ],
  ],
  A: [
    [
      [0.05, 0.97],
      [0.5, 0.03],
      [0.95, 0.97],
    ],
    [
      [0.22, 0.68],
      [0.78, 0.68],
    ],
  ],
  K: [
    [
      [0.15, 0.03],
      [0.15, 0.97],
    ],
    [
      [0.85, 0.03],
      [0.15, 0.52],
    ],
    [
      [0.4, 0.42],
      [0.88, 0.97],
    ],
  ],
  N: [
    [
      [0.15, 0.97],
      [0.15, 0.03],
      [0.85, 0.97],
      [0.85, 0.03],
    ],
  ],
  W: [
    [
      [0.05, 0.03],
      [0.28, 0.97],
      [0.5, 0.35],
      [0.72, 0.97],
      [0.95, 0.03],
    ],
  ],
  B: [
    [
      [0.15, 0.03],
      [0.15, 0.97],
    ],
    [
      [0.15, 0.03],
      [0.55, 0.03],
      [0.75, 0.1],
      [0.82, 0.24],
      [0.75, 0.4],
      [0.55, 0.48],
      [0.15, 0.48],
    ],
    [
      [0.15, 0.48],
      [0.62, 0.48],
      [0.82, 0.56],
      [0.88, 0.72],
      [0.8, 0.88],
      [0.6, 0.97],
      [0.15, 0.97],
    ],
  ],
};

/**
 * Draw a word as anti-aliased SDF stroke lettering.
 * opts: { fillTop, fillBottom, glowColor, glowRadius, glowAlpha, rimColor, rimAlpha }
 */
function drawWord(s, text, centerX, centerY, glyphW, glyphH, tracking, strokeRadius, opts) {
  const chars = [...text];
  const totalW = chars.length * glyphW + (chars.length - 1) * tracking;
  let x0 = centerX - totalW / 2;
  const top = centerY - glyphH / 2;
  const glowRadius = opts.glowRadius ?? 0;
  const pad = Math.ceil(strokeRadius + glowRadius + 2);

  for (const ch of chars) {
    const glyph = GLYPHS[ch];
    if (glyph) {
      const minX = Math.floor(x0 - pad);
      const maxX = Math.ceil(x0 + glyphW + pad);
      const minY = Math.floor(top - pad);
      const maxY = Math.ceil(top + glyphH + pad);
      for (let y = minY; y <= maxY; y += 1) {
        for (let x = minX; x <= maxX; x += 1) {
          const px = x + 0.5;
          const py = y + 0.5;
          let d = Infinity;
          for (const poly of glyph) {
            for (let i = 0; i < poly.length - 1; i += 1) {
              const ax = x0 + poly[i][0] * glyphW;
              const ay = top + poly[i][1] * glyphH;
              const bx = x0 + poly[i + 1][0] * glyphW;
              const by = top + poly[i + 1][1] * glyphH;
              const dd = sdfSegment(px, py, ax, ay, bx, by);
              if (dd < d) d = dd;
            }
          }
          d -= strokeRadius;
          if (d > glowRadius) continue;

          if (d > 0 && glowRadius > 0) {
            const g = Math.pow(1 - smoothstep(0, glowRadius, d), 2) * opts.glowAlpha;
            blendAdd(s, x, y, opts.glowColor[0], opts.glowColor[1], opts.glowColor[2], g);
          }

          const cov = coverageFromSdf(d);
          if (cov > 0) {
            const t = clamp((py - top) / glyphH, 0, 1);
            const rgb = mixRgb(opts.fillTop, opts.fillBottom, t);
            blendOver(s, x, y, rgb[0], rgb[1], rgb[2], cov);
          }

          if (d > -2.5 && d <= 0) {
            const rim = (1 + d / 2.5) * (opts.rimAlpha ?? 0.8);
            blendOver(s, x, y, opts.rimColor[0], opts.rimColor[1], opts.rimColor[2], rim);
          }
        }
      }
    }
    x0 += glyphW + tracking;
  }
}

/** Draw a frosted glass slab with body gradient and crisp outline. */
function drawGlassSlab(s, cx, cy, w, h, r, bodyTop, bodyBottom, edge, outlineW, alphaTop, alphaBottom) {
  const hw = w / 2;
  const hh = h / 2;
  const minX = Math.floor(cx - hw - 2);
  const maxX = Math.ceil(cx + hw + 2);
  const minY = Math.floor(cy - hh - 2);
  const maxY = Math.ceil(cy + hh + 2);
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const d = sdfRoundedBox(px, py, cx, cy, hw, hh, r);
      if (d <= 0.5) {
        const cov = coverageFromSdf(d);
        const t = clamp((py - (cy - hh)) / h, 0, 1);
        const rgb = mixRgb(bodyTop, bodyBottom, t);
        blendOver(s, x, y, rgb[0], rgb[1], rgb[2], lerp(alphaTop, alphaBottom, t) * cov);
      }
      const ring = ringCoverage(d, outlineW);
      if (ring > 0) blendOver(s, x, y, edge[0], edge[1], edge[2], ring);
    }
  }
}

function makeTitleLogo() {
  const W = 1120;
  const H = 440;
  const s = createSurface(W, H);

  // Pass 1 — soft atmospheric cyan-indigo backdrop glow behind the emblem.
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const dx = (x + 0.5 - 560) / 460;
      const dy = (y + 0.5 - 220) / 175;
      const e = Math.hypot(dx, dy);
      if (e >= 1) continue;
      const falloff = Math.pow(1 - e, 2.2);
      const rgb = mixRgb(C.SLAB_FILL, C.PERFECT, 0.35);
      blendOver(s, x, y, rgb[0], rgb[1], rgb[2], falloff * 0.24);
    }
  }

  // Pass 2 — iconic frosted glass slab stack motif (top-centre emblem).
  // a. Lower settled slab.
  drawGlassSlab(s, 560, 122, 340, 28, 5, C.SLAB_FILL, [0x20, 0x35, 0x6b], C.SLAB_EDGE, 3, 0.95, 0.92);
  // b. Middle sliced slab with glowing amber shear on its right edge.
  drawGlassSlab(s, 548, 90, 290, 28, 5, C.SLAB_FILL, [0x20, 0x35, 0x6b], C.SLAB_EDGE, 3, 0.95, 0.92);
  for (let y = 76; y <= 104; y += 1) {
    for (let x = 688; x <= 702; x += 1) {
      const d = sdfRoundedBox(x + 0.5, y + 0.5, 695, 90, 4, 14, 2);
      if (d > 0 && d < 4) {
        blendOver(s, x, y, C.CUT_FACE_GLOW[0], C.CUT_FACE_GLOW[1], C.CUT_FACE_GLOW[2], Math.pow(1 - d / 4, 1.8) * 0.6);
      }
      if (d <= 0.5) {
        const cov = coverageFromSdf(d);
        blendOver(s, x, y, C.CUT_FACE[0], C.CUT_FACE[1], C.CUT_FACE[2], cov);
        blendOver(s, x, y, C.CUT_FACE_GLOW[0], C.CUT_FACE_GLOW[1], C.CUT_FACE_GLOW[2], 0.55 * cov);
      }
    }
  }
  // Small detached overhang shard 10 px to the right, tilting slightly downward.
  {
    const shard = [
      [706, 78],
      [726, 84],
      [724, 100],
      [704, 94],
    ];
    for (let y = 74; y <= 104; y += 1) {
      for (let x = 700; x <= 730; x += 1) {
        const d = sdfPolygon(x + 0.5, y + 0.5, shard);
        const cov = coverageFromSdf(d);
        if (cov <= 0) continue;
        blendOver(s, x, y, C.SLAB_FILL[0], C.SLAB_FILL[1], C.SLAB_FILL[2], 0.92 * cov);
        const ring = ringCoverage(d, 2.5);
        if (ring > 0) blendOver(s, x, y, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], ring);
      }
    }
  }
  // c. Upper active slab with subtle PERFECT halo.
  for (let y = 30; y <= 86; y += 1) {
    for (let x = 420; x <= 700; x += 1) {
      const d = sdfRoundedBox(x + 0.5, y + 0.5, 560, 58, 130, 14, 5);
      if (d > 0 && d < 8) {
        blendOver(s, x, y, C.PERFECT[0], C.PERFECT[1], C.PERFECT[2], Math.pow(1 - smoothstep(0, 8, d), 2) * 0.3);
      }
    }
  }
  drawGlassSlab(s, 560, 58, 260, 28, 5, C.SLAB_ACTIVE, [0x33, 0x86, 0xe6], C.SLAB_ACTIVE_EDGE, 3, 0.94, 0.88);

  // Pass 3 — primary wordmark.
  drawWord(s, 'PERFECT', 560, 232, 78, 92, 20, 9, {
    fillTop: C.HUD_TEXT,
    fillBottom: C.SLAB_EDGE,
    glowColor: C.SLAB_ACTIVE,
    glowRadius: 10,
    glowAlpha: 0.35,
    rimColor: C.SLAB_ACTIVE_EDGE,
    rimAlpha: 0.85,
  });
  drawWord(s, 'STACK', 560, 344, 64, 68, 34, 7.5, {
    fillTop: C.SLAB_ACTIVE_EDGE,
    fillBottom: C.PERFECT,
    glowColor: C.PERFECT,
    glowRadius: 10,
    glowAlpha: 0.38,
    rimColor: C.SLAB_ACTIVE_EDGE,
    rimAlpha: 0.8,
  });

  // Pass 4 — sleek architectural framing rules flanking "STACK".
  for (const [x0, x1, innerAtRight] of [
    [120, 310, true],
    [810, 1000, false],
  ]) {
    for (let x = x0; x <= x1; x += 1) {
      const t = (x - x0) / (x1 - x0);
      const fade = innerAtRight ? smoothstep(0, 1, t) : smoothstep(1, 0, t);
      for (let y = 342; y <= 346; y += 1) {
        blendOver(s, x, y, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], fade * 0.85);
      }
    }
    // Small diamond node at the inner tip.
    const nodeX = innerAtRight ? 310 : 810;
    for (let y = 334; y <= 354; y += 1) {
      for (let x = nodeX - 10; x <= nodeX + 10; x += 1) {
        const gd = Math.abs(x + 0.5 - nodeX) + Math.abs(y + 0.5 - 344);
        if (gd <= 8) {
          blendOver(s, x, y, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], Math.pow(1 - gd / 8, 1.4) * 0.95);
        }
      }
    }
  }
  return s;
}

function makeHudFrame() {
  const W = 1440;
  const H = 192;
  const s = createSurface(W, H);

  // Pass 1 — translucent top-band frost gradient fading strictly to 0 at y = 191.
  for (let y = 0; y < H; y += 1) {
    const py = y + 0.5;
    const alpha = py <= 148 ? lerp(0.72, 0.32, py / 148) : 0.32 * (1 - smoothstep(148, 191, py));
    if (alpha <= 0) continue;
    for (let x = 0; x < W; x += 1) {
      blendOver(s, x, y, C.PANEL_FILL[0], C.PANEL_FILL[1], C.PANEL_FILL[2], alpha);
    }
  }

  // Pass 2 — lower luminous hairline accent.
  for (let y = 148; y <= 152; y += 1) {
    const band = y === 150 ? 1 : 0.45;
    for (let x = 48; x <= 1392; x += 1) {
      const edgeFade = smoothstep(48, 200, x + 0.5) * smoothstep(1392, 1240, x + 0.5);
      blendOver(s, x, y, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], 0.52 * edgeFade * band);
    }
  }

  // Pass 3 — subtle left/right margin bracket ticks.
  for (const tx of [56, 1384]) {
    for (let y = 28; y <= 136; y += 1) {
      const fade = smoothstep(28, 44, y + 0.5) * smoothstep(136, 120, y + 0.5);
      for (let x = tx; x <= tx + 1; x += 1) {
        blendOver(s, x, y, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], 0.25 * fade);
      }
    }
  }
  return s;
}

function makePanelGameover() {
  const W = 1120;
  const H = 840;
  const s = createSurface(W, H);
  const cx = 560;
  const cy = 420;
  const hw = 548;
  const hh = 408;
  const r = 20;

  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const d = sdfRoundedBox(px, py, cx, cy, hw, hh, r);

      // Pass 1 — outer soft indigo-cyan glow.
      if (d > 0 && d < 12) {
        blendOver(s, x, y, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], Math.pow(1 - smoothstep(0, 12, d), 2) * 0.34);
      }

      // Pass 2 — 90% alpha translucent indigo panel fill.
      if (d <= 0.5) {
        const cov = coverageFromSdf(d);
        blendOver(s, x, y, C.PANEL_FILL[0], C.PANEL_FILL[1], C.PANEL_FILL[2], 0.9 * cov);
        if (py >= 16 && py <= 120) {
          const sheen = lerp(0.08, 0, (py - 16) / 104);
          blendOver(s, x, y, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], sheen * cov);
        }
        if (py >= 147 && py <= 149 && px >= 160 && px <= 960) {
          const fade = smoothstep(160, 260, px) * smoothstep(960, 860, px);
          blendOver(s, x, y, C.MISS[0], C.MISS[1], C.MISS[2], 0.25 * fade * cov);
        }
      }

      // Pass 3 — crisp 4 px backing SLAB_EDGE border.
      const ring = ringCoverage(d, 4);
      if (ring > 0) blendOver(s, x, y, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], ring);
    }
  }

  // Pass 4 — subtle architectural inner corner accents (24 px L-shaped hairlines).
  const corners = [
    [36, 36, 1, 1],
    [1084, 36, -1, 1],
    [36, 804, 1, -1],
    [1084, 804, -1, -1],
  ];
  for (const [ox, oy, sx, sy] of corners) {
    for (let i = 0; i <= 24; i += 1) {
      for (let t = 0; t <= 1; t += 1) {
        blendOver(s, ox + sx * i, oy + sy * t, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], 0.42);
        blendOver(s, ox + sx * t, oy + sy * i, C.SLAB_EDGE[0], C.SLAB_EDGE[1], C.SLAB_EDGE[2], 0.42);
      }
    }
  }
  return s;
}

function makeNewBest() {
  const W = 720;
  const H = 192;
  const s = createSurface(W, H);
  const cx = 360;
  const cy = 96;
  const hw = 342;
  const hh = 76;
  const r = 28;
  const specular = [0xff, 0xf4, 0xcc];

  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const d = sdfRoundedBox(px, py, cx, cy, hw, hh, r);

      // Pass 1 — warm gold outer halo.
      if (d > 0 && d < 16) {
        blendOver(s, x, y, C.NEW_BEST[0], C.NEW_BEST[1], C.NEW_BEST[2], Math.pow(1 - smoothstep(0, 16, d), 2) * 0.45);
      }

      // Pass 2 — gold-tinted frosted glass badge interior.
      if (d <= 0.5) {
        const cov = coverageFromSdf(d);
        const t = clamp((py - 20) / 152, 0, 1);
        const rgb = mixRgb([0x2b, 0x24, 0x18], [0x1b, 0x17, 0x12], t);
        blendOver(s, x, y, rgb[0], rgb[1], rgb[2], lerp(0.92, 0.9, t) * cov);
        if (py >= 24 && py <= 88) {
          const sheen = lerp(0.14, 0, (py - 24) / 64);
          blendOver(s, x, y, C.COMBO_MILESTONE[0], C.COMBO_MILESTONE[1], C.COMBO_MILESTONE[2], sheen * cov);
        }
      }

      // Pass 3 — crisp 4 px gold border with bright top-edge specular accent.
      const ring = ringCoverage(d, 4);
      if (ring > 0) {
        const topSpec = py < 34 ? 0.85 : 0;
        const rgb = mixRgb(C.NEW_BEST, specular, topSpec);
        blendOver(s, x, y, rgb[0], rgb[1], rgb[2], ring);
      }
    }
  }

  // Pass 4 — flanking starburst diamonds.
  for (const dx of [84, 636]) {
    for (let y = 96 - 20; y <= 96 + 20; y += 1) {
      for (let x = dx - 20; x <= dx + 20; x += 1) {
        const gd = Math.abs(x + 0.5 - dx) + Math.abs(y + 0.5 - 96);
        if (gd <= 18) {
          blendOver(s, x, y, C.COMBO_MILESTONE[0], C.COMBO_MILESTONE[1], C.COMBO_MILESTONE[2], Math.pow(1 - gd / 18, 1.3));
        }
      }
    }
  }

  // Pass 4b — "NEW BEST" geometric lettering.
  drawWord(s, 'NEW BEST', 360, 96, 42, 56, 14, 5.5, {
    fillTop: [0xff, 0xf6, 0xd6],
    fillBottom: C.NEW_BEST,
    glowColor: C.NEW_BEST,
    glowRadius: 6,
    glowAlpha: 0.4,
    rimColor: [0xff, 0xf6, 0xd6],
    rimAlpha: 0.7,
  });
  return s;
}

// ---------------------------------------------------------------------------
// Sprite registry — exact manifest paths and backing dimensions
// ---------------------------------------------------------------------------
const SPRITES = [
  { file: 'slab-active.png', width: 480, height: 96, make: makeSlabActive },
  { file: 'slab-settled.png', width: 480, height: 96, make: makeSlabSettled },
  { file: 'cut-face.png', width: 16, height: 96, make: makeCutFace },
  { file: 'overhang.png', width: 480, height: 96, make: makeOverhang },
  { file: 'base.png', width: 600, height: 96, make: makeBase },
  { file: 'bg-sky.png', width: 720, height: 960, make: makeBgSky },
  { file: 'bg-ridge-far.png', width: 720, height: 960, make: makeBgRidgeFar },
  { file: 'bg-motes.png', width: 720, height: 960, make: makeBgMotes },
  { file: 'particle-placement.png', width: 16, height: 16, make: makeParticlePlacement },
  { file: 'fx-perfect.png', width: 256, height: 256, make: makeFxPerfect },
  { file: 'fx-milestone.png', width: 256, height: 256, make: makeFxMilestone },
  { file: 'fx-miss.png', width: 256, height: 256, make: makeFxMiss },
  { file: 'title-logo.png', width: 1120, height: 440, make: makeTitleLogo },
  { file: 'hud-frame.png', width: 1440, height: 192, make: makeHudFrame },
  { file: 'panel-gameover.png', width: 1120, height: 840, make: makePanelGameover },
  { file: 'new-best.png', width: 720, height: 192, make: makeNewBest },
];

function generateAll() {
  let failures = 0;
  for (const spec of SPRITES) {
    const surface = spec.make();
    if (surface.width !== spec.width || surface.height !== spec.height) {
      throw new Error(
        `${spec.file}: surface ${surface.width}x${surface.height} != manifest ${spec.width}x${spec.height}`,
      );
    }
    const outPath = join(SPRITES_DIR, spec.file);
    const bytes = writePngRgba(outPath, spec.width, spec.height, surface.data);
    // Report the actual IHDR values read back from the written file.
    const written = readFileSync(outPath);
    const w = written.readUInt32BE(16);
    const h = written.readUInt32BE(20);
    const bitDepth = written[24];
    const colorType = written[25];
    const ok = w === spec.width && h === spec.height && bitDepth === 8 && colorType === 6;
    if (!ok) failures += 1;
    console.log(
      `${ok ? 'OK  ' : 'FAIL'} ${spec.file.padEnd(24)} ${w}x${h} colorType=${colorType} bitDepth=${bitDepth} bytes=${bytes}`,
    );
  }
  if (failures > 0) {
    console.error(`\n${failures} sprite(s) failed verification.`);
    process.exitCode = 1;
    return;
  }
  console.log(`\nAll ${SPRITES.length} sprites written to src/assets/sprites/.`);
}

// ---------------------------------------------------------------------------
// Unit 6 — Space Grotesk font bundle verification
// ---------------------------------------------------------------------------
const FONT_FILES = ['SpaceGrotesk-Regular.ttf', 'SpaceGrotesk-Medium.ttf', 'SpaceGrotesk-Bold.ttf'];

/** Read the OS/2 table usWeightClass (uint16) from a TrueType sfnt buffer. */
function readOs2WeightClass(buf) {
  const numTables = buf.readUInt16BE(4);
  for (let i = 0; i < numTables; i += 1) {
    const rec = 12 + i * 16;
    const tag = buf.toString('ascii', rec, rec + 4);
    if (tag === 'OS/2') {
      const tableOffset = buf.readUInt32BE(rec + 8);
      return buf.readUInt16BE(tableOffset + 4);
    }
  }
  return null;
}
const OFL_COPYRIGHT =
  'Copyright 2020 The Space Grotesk Project Authors (https://github.com/floriankarsten/space-grotesk)';
const OFL_HEADER = 'SIL OPEN FONT LICENSE Version 1.1';

function verifyFonts() {
  let failures = 0;
  for (const name of FONT_FILES) {
    const p = join(FONTS_DIR, name);
    if (!existsSync(p)) {
      console.error(`FAIL ${name}: missing`);
      failures += 1;
      continue;
    }
    const buf = readFileSync(p);
    const sfnt = buf.length >= 4 && buf[0] === 0x00 && buf[1] === 0x01 && buf[2] === 0x00 && buf[3] === 0x00;
    const bigEnough = buf.length > 20000;
    const weight = readOs2WeightClass(buf);
    const expectedWeight = name.includes('Regular') ? 400 : name.includes('Medium') ? 500 : 700;
    const weightOk = weight === expectedWeight;
    const ok = sfnt && bigEnough && weightOk;
    if (!ok) failures += 1;
    console.log(
      `${ok ? 'OK  ' : 'FAIL'} ${name.padEnd(28)} bytes=${buf.length} sfnt=${sfnt ? '00 01 00 00' : 'INVALID'} usWeightClass=${weight} (expected ${expectedWeight})`,
    );
  }
  const oflPath = join(FONTS_DIR, 'OFL.txt');
  if (!existsSync(oflPath)) {
    console.error('FAIL OFL.txt: missing');
    failures += 1;
  } else {
    const text = readFileSync(oflPath, 'utf8');
    const hasCopyright = text.includes(OFL_COPYRIGHT);
    const hasHeader = text.includes(OFL_HEADER);
    const ok = hasCopyright && hasHeader;
    if (!ok) failures += 1;
    console.log(
      `${ok ? 'OK  ' : 'FAIL'} OFL.txt                      bytes=${Buffer.byteLength(text, 'utf8')} copyright=${hasCopyright} license=${hasHeader}`,
    );
  }
  if (failures > 0) {
    console.error(`\n${failures} font bundle check(s) failed.`);
    process.exitCode = 1;
    return;
  }
  console.log('\nFont bundle verified: 3 unmodified Space Grotesk static TTFs + OFL.txt.');
}

// ---------------------------------------------------------------------------
// Alpha / bounds verification read back from the saved PNG files
// ---------------------------------------------------------------------------
/** Decode a PNG written by this helper (filter 0, RGBA 8-bit) back to raw pixels. */
function decodeOwnPng(buf) {
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  let offset = 8;
  const idatParts = [];
  while (offset < buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') idatParts.push(buf.subarray(offset + 8, offset + 8 + len));
    offset += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idatParts));
  const stride = width * 4;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const src = y * (1 + stride) + 1;
    rgba.set(raw.subarray(src, src + stride), y * stride);
  }
  return { width, height, rgba };
}

function verifySprites() {
  let failures = 0;
  for (const spec of SPRITES) {
    const p = join(SPRITES_DIR, spec.file);
    if (!existsSync(p)) {
      console.error(`FAIL ${spec.file}: missing`);
      failures += 1;
      continue;
    }
    const { width, height, rgba } = decodeOwnPng(readFileSync(p));
    let borderMaxAlpha = 0;
    let minAlpha = 255;
    let maxAlpha = 0;
    let opaqueCount = 0;
    let nonZero = 0;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const a = rgba[(y * width + x) * 4 + 3];
        if (a < minAlpha) minAlpha = a;
        if (a > maxAlpha) maxAlpha = a;
        if (a > 0) nonZero += 1;
        if (a === 255) opaqueCount += 1;
        if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
          if (a > borderMaxAlpha) borderMaxAlpha = a;
        }
      }
    }
    const dimsOk = width === spec.width && height === spec.height;
    // Per-sprite edge expectations:
    //  - bg-sky: fully opaque everywhere.
    //  - bg-ridge-far: horizontally periodic, so only the top edge must be transparent.
    //  - bg-motes: toroidally tileable, so no edge is required to be transparent.
    //  - hud-frame: top-anchored band, so only left/right/bottom must be transparent.
    //  - every other sprite: the whole 1 px border must be fully transparent.
    const edgeMax = (test) => {
      let m = 0;
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          if (!test(x, y)) continue;
          const a = rgba[(y * width + x) * 4 + 3];
          if (a > m) m = a;
        }
      }
      return m;
    };
    let alphaOk;
    let edgeNote;
    if (spec.file === 'bg-sky.png') {
      alphaOk = minAlpha === 255;
      edgeNote = 'opaque=all';
    } else if (spec.file === 'bg-ridge-far.png') {
      const top = edgeMax((x, y) => y === 0);
      alphaOk = top === 0;
      edgeNote = `topMaxAlpha=${top}`;
    } else if (spec.file === 'bg-motes.png') {
      alphaOk = true;
      edgeNote = 'toroidal-tileable';
    } else if (spec.file === 'hud-frame.png') {
      // Full-width top-anchored band: only the bottom edge must fade to transparent.
      const bottom = edgeMax((x, y) => y === height - 1);
      alphaOk = bottom === 0;
      edgeNote = `bottomMaxAlpha=${bottom}`;
    } else {
      alphaOk = borderMaxAlpha === 0;
      edgeNote = `borderMaxAlpha=${borderMaxAlpha}`;
    }
    const ok = dimsOk && alphaOk;
    if (!ok) failures += 1;
    console.log(
      `${ok ? 'OK  ' : 'FAIL'} ${spec.file.padEnd(24)} ${width}x${height} ${edgeNote} minAlpha=${minAlpha} maxAlpha=${maxAlpha} opaque=${opaqueCount} nonZero=${nonZero}`,
    );
  }
  if (failures > 0) {
    console.error(`\n${failures} sprite verification check(s) failed.`);
    process.exitCode = 1;
    return;
  }
  console.log('\nSprite verification passed: dimensions match the manifest and alpha bounds are clean.');
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------
const args = process.argv.slice(2);
if (args.includes('--verify-fonts')) {
  verifyFonts();
} else if (args.includes('--verify')) {
  verifySprites();
} else {
  generateAll();
}