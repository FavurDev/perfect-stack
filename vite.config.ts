/**
 * @fileoverview Vite configuration for the static Electron renderer bundle.
 *
 * Compiles `src/index.html` + `src/renderer.ts` into `dist/renderer/` with
 * relative `./assets/...` URLs so the same bundle loads via `loadFile` in both
 * development (`npm run dev`) and the packaged `.asar` (ADR-003, ADR-012).
 * `emptyOutDir` clears only `dist/renderer/`, leaving `dist/main.js` and
 * `dist/preload.js` emitted by `tsc -p tsconfig.build.json` intact.
 */

import path from 'node:path';

import { defineConfig } from 'vite';

export default defineConfig({
  root: path.resolve(__dirname, 'src'),
  base: './',
  build: {
    outDir: path.resolve(__dirname, 'dist', 'renderer'),
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2023',
  },
});
