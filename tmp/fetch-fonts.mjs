#!/usr/bin/env node
/**
 * tmp/fetch-fonts.mjs — throwaway helper that downloads the unmodified Space Grotesk
 * static TTF weights and OFL.txt into src/assets/fonts/ (Sprint 3 Task 1, Unit 6).
 *
 * Primary source: google/fonts ofl/spacegrotesk. Fallback: floriankarsten/space-grotesk.
 * Verifies each file before writing; aborts without fabricating a substitute on failure.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const FONTS_DIR = join(ROOT, 'src', 'assets', 'fonts');

const FILES = [
  {
    name: 'SpaceGrotesk-Regular.ttf',
    primary: 'https://raw.githubusercontent.com/google/fonts/main/ofl/spacegrotesk/static/SpaceGrotesk-Regular.ttf',
    fallback:
      'https://raw.githubusercontent.com/floriankarsten/space-grotesk/master/fonts/ttf/static/SpaceGrotesk-Regular.ttf',
    kind: 'ttf',
  },
  {
    name: 'SpaceGrotesk-Medium.ttf',
    primary: 'https://raw.githubusercontent.com/google/fonts/main/ofl/spacegrotesk/static/SpaceGrotesk-Medium.ttf',
    fallback:
      'https://raw.githubusercontent.com/floriankarsten/space-grotesk/master/fonts/ttf/static/SpaceGrotesk-Medium.ttf',
    kind: 'ttf',
  },
  {
    name: 'SpaceGrotesk-Bold.ttf',
    primary: 'https://raw.githubusercontent.com/google/fonts/main/ofl/spacegrotesk/static/SpaceGrotesk-Bold.ttf',
    fallback:
      'https://raw.githubusercontent.com/floriankarsten/space-grotesk/master/fonts/ttf/static/SpaceGrotesk-Bold.ttf',
    kind: 'ttf',
  },
  {
    name: 'OFL.txt',
    primary: 'https://raw.githubusercontent.com/google/fonts/main/ofl/spacegrotesk/OFL.txt',
    fallback: 'https://raw.githubusercontent.com/floriankarsten/space-grotesk/master/OFL.txt',
    kind: 'ofl',
  },
];

const OFL_COPYRIGHT =
  'Copyright 2020 The Space Grotesk Project Authors (https://github.com/floriankarsten/space-grotesk)';
const OFL_HEADER = 'SIL OPEN FONT LICENSE Version 1.1';

async function fetchBuffer(url) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

function validate(buf, kind) {
  if (kind === 'ttf') {
    const sfnt = buf.length >= 4 && buf[0] === 0x00 && buf[1] === 0x01 && buf[2] === 0x00 && buf[3] === 0x00;
    if (!sfnt) throw new Error('not a TrueType sfnt (expected 00 01 00 00)');
    if (buf.length <= 20000) throw new Error(`too small (${buf.length} bytes) — likely an error page`);
    return `sfnt=00 01 00 00 bytes=${buf.length}`;
  }
  const text = buf.toString('utf8');
  if (!text.includes(OFL_COPYRIGHT)) throw new Error('missing Space Grotesk copyright line');
  if (!text.includes(OFL_HEADER)) throw new Error('missing SIL OPEN FONT LICENSE Version 1.1 header');
  return `bytes=${buf.length} copyright+license OK`;
}

async function main() {
  mkdirSync(FONTS_DIR, { recursive: true });
  let failures = 0;
  for (const f of FILES) {
    let buf = null;
    let used = null;
    let lastErr = null;
    for (const [label, url] of [
      ['primary', f.primary],
      ['fallback', f.fallback],
    ]) {
      try {
        const candidate = await fetchBuffer(url);
        validate(candidate, f.kind);
        buf = candidate;
        used = label;
        break;
      } catch (err) {
        lastErr = err;
        console.error(`  ${f.name}: ${label} failed — ${err.message}`);
      }
    }
    if (!buf) {
      console.error(`FAIL ${f.name}: both sources failed (${lastErr?.message})`);
      failures += 1;
      continue;
    }
    writeFileSync(join(FONTS_DIR, f.name), buf);
    console.log(`OK   ${f.name.padEnd(28)} via ${used} — ${validate(buf, f.kind)}`);
  }
  if (failures > 0) {
    console.error(`\n${failures} font file(s) could not be fetched. No substitute was created.`);
    process.exitCode = 1;
    return;
  }
  console.log('\nAll 4 font bundle files fetched and verified.');
}

main().catch((err) => {
  console.error(`Fatal: ${err.message}`);
  process.exitCode = 1;
});
