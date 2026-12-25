/**
 * Static import-graph and forbidden-global guard for the pure simulation core
 * (Sprint 1 Task 4, Suite 4).
 *
 * Reads every `.ts` file under `src/simulation/` (read-only) and asserts that the
 * core depends only on intra-simulation relative modules and never references
 * Electron, DOM, Canvas, Web Audio, renderer, physical-input, audio, persistence,
 * logging, or demo adapters. Includes in-memory scanner self-tests.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SIMULATION_DIR = resolve(process.cwd(), 'src', 'simulation');

const EXPECTED_M1_FILES: readonly string[] = [
  'constants.ts',
  'types.ts',
  'slab.ts',
  'geometry.ts',
  'perfect.ts',
  'difficulty.ts',
  'score.ts',
  'camera.ts',
  'fsm.ts',
  'run.ts',
  'index.ts',
];

const FORBIDDEN_GLOBALS: readonly string[] = [
  'window',
  'document',
  'HTMLCanvasElement',
  'CanvasRenderingContext2D',
  'AudioContext',
  'webkitAudioContext',
  'requestAnimationFrame',
  'setTimeout',
  'setInterval',
  'performance',
  'Date.now',
  'Math.random',
  'process',
];

type ScanState = 'code' | 'line' | 'block' | 'single' | 'double' | 'template';

interface ScanResult {
  readonly specifiers: readonly string[];
  readonly violations: readonly string[];
}

/** Remove line and block comments while preserving string literal contents. */
function stripComments(source: string): string {
  let result = '';
  let index = 0;
  let state: ScanState = 'code';
  while (index < source.length) {
    const char = source.charAt(index);
    const next = source.charAt(index + 1);
    if (state === 'code') {
      if (char === '/' && next === '/') {
        state = 'line';
        index += 2;
        continue;
      }
      if (char === '/' && next === '*') {
        state = 'block';
        index += 2;
        continue;
      }
      if (char === "'") {
        state = 'single';
        result += char;
        index += 1;
        continue;
      }
      if (char === '"') {
        state = 'double';
        result += char;
        index += 1;
        continue;
      }
      if (char === '`') {
        state = 'template';
        result += char;
        index += 1;
        continue;
      }
      result += char;
      index += 1;
      continue;
    }
    if (state === 'line') {
      if (char === '\n') {
        state = 'code';
        result += char;
      }
      index += 1;
      continue;
    }
    if (state === 'block') {
      if (char === '*' && next === '/') {
        state = 'code';
        index += 2;
        continue;
      }
      index += 1;
      continue;
    }
    // Inside a string literal: preserve content and honour escapes.
    if (char === '\\') {
      result += char + next;
      index += 2;
      continue;
    }
    if (
      (state === 'single' && char === "'") ||
      (state === 'double' && char === '"') ||
      (state === 'template' && char === '`')
    ) {
      state = 'code';
      result += char;
      index += 1;
      continue;
    }
    result += char;
    index += 1;
  }
  return result;
}

/** Replace string literal contents with nothing so global scans ignore message text. */
function stripStrings(code: string): string {
  let result = '';
  let index = 0;
  let quote: "'" | '"' | '`' | null = null;
  while (index < code.length) {
    const char = code.charAt(index);
    if (quote === null) {
      if (char === "'" || char === '"' || char === '`') {
        quote = char;
        result += char;
        index += 1;
        continue;
      }
      result += char;
      index += 1;
      continue;
    }
    if (char === '\\') {
      index += 2;
      continue;
    }
    if (char === quote) {
      quote = null;
      result += char;
      index += 1;
      continue;
    }
    index += 1;
  }
  return result;
}

/** Extract every static, dynamic, and CommonJS module specifier from comment-free code. */
function extractSpecifiers(code: string): string[] {
  const specifiers: string[] = [];
  const patterns: readonly RegExp[] = [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\s+['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    let match = pattern.exec(code);
    while (match !== null) {
      const specifier = match[1];
      if (specifier !== undefined) {
        specifiers.push(specifier);
      }
      match = pattern.exec(code);
    }
  }
  return specifiers;
}

/** Find every forbidden global token referenced in comment-free code. */
function findForbiddenGlobals(code: string): string[] {
  const withoutStrings = stripStrings(code);
  const found: string[] = [];
  for (const token of FORBIDDEN_GLOBALS) {
    const escaped = token.replace(/\./g, '\\.');
    const pattern = new RegExp(`\\b${escaped}\\b`);
    if (pattern.test(withoutStrings)) {
      found.push(token);
    }
  }
  return found;
}

/** Scan one source string for non-relative imports and forbidden globals. */
function scanSource(source: string): ScanResult {
  const withoutComments = stripComments(source);
  const specifiers = extractSpecifiers(withoutComments);
  const violations: string[] = [];
  for (const specifier of specifiers) {
    if (!specifier.startsWith('./')) {
      violations.push(`forbidden import specifier: ${specifier}`);
    }
  }
  for (const global of findForbiddenGlobals(withoutComments)) {
    violations.push(`forbidden global: ${global}`);
  }
  return { specifiers, violations };
}

/** Recursively list every `.ts` file under a directory. */
function listSimulationFiles(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listSimulationFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('simulation import-graph guard', () => {
  it('contains only intra-simulation relative imports and zero forbidden references', () => {
    // Arrange — enumerate every .ts file under src/simulation
    const files = listSimulationFiles(SIMULATION_DIR);
    const fileNames = files.map((file) => relative(SIMULATION_DIR, file).replace(/\\/g, '/'));

    // Assert — all 11 M1 files exist
    const missing = EXPECTED_M1_FILES.filter((expected) => !fileNames.includes(expected));
    expect(missing).toEqual([]);

    // Act / Assert — scan every file for forbidden imports, globals, and unresolved paths
    const allViolations: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      const result = scanSource(source);
      const relativePath = relative(SIMULATION_DIR, file).replace(/\\/g, '/');
      for (const violation of result.violations) {
        allViolations.push(`${relativePath}: ${violation}`);
      }
      for (const specifier of result.specifiers) {
        if (specifier.startsWith('./')) {
          const resolved = resolve(dirname(file), `${specifier}.ts`);
          const insideSimulation = !relative(SIMULATION_DIR, resolved).startsWith('..');
          if (!insideSimulation || !existsSync(resolved)) {
            allViolations.push(`${relativePath}: unresolved intra-simulation import: ${specifier}`);
          }
        }
      }
    }
    expect(allViolations).toEqual([]);
  });
});

describe('import-graph scanner self-test', () => {
  it('rejects every forbidden import category', () => {
    // Arrange
    const forbiddenSpecifiers = [
      'electron',
      'node:fs',
      '../render/canvas',
      '../input/input',
      '../audio/sfx',
      '../demo/demoController',
      '../persistence/bestScore',
      '../logging',
      'pino',
      'loglevel',
    ];

    // Act / Assert
    for (const specifier of forbiddenSpecifiers) {
      const source = `import { thing } from '${specifier}';\nexport const value = thing;\n`;
      const result = scanSource(source);
      expect(result.violations.some((violation) => violation.includes(specifier))).toBe(true);
    }
  });

  it('rejects every forbidden global reference', () => {
    // Arrange
    const forbiddenGlobals = [
      'window',
      'document',
      'HTMLCanvasElement',
      'AudioContext',
      'Date.now',
      'Math.random',
    ];

    // Act / Assert
    for (const global of forbiddenGlobals) {
      const source = `export function use() { return ${global}; }\n`;
      const result = scanSource(source);
      expect(result.violations.some((violation) => violation.includes(global))).toBe(true);
    }
  });

  it('accepts a clean intra-simulation import', () => {
    // Arrange
    const source =
      "import { DEFAULT_SIM_CONFIG } from './constants';\nexport const config = DEFAULT_SIM_CONFIG;\n";

    // Act
    const result = scanSource(source);

    // Assert
    expect(result.violations).toEqual([]);
    expect(result.specifiers).toEqual(['./constants']);
  });
});

const PERSISTENCE_DIR = resolve(process.cwd(), 'src', 'persistence');

const EXPECTED_M2_PERSISTENCE_FILES: readonly string[] = ['bestScore.ts', 'replay.ts'];

const ALLOWED_PERSISTENCE_BUILTINS: ReadonlySet<string> = new Set([
  'node:fs',
  'node:path',
  'node:crypto',
]);

const ALLOWED_SIMULATION_BARREL_SPECIFIERS: ReadonlySet<string> = new Set([
  '../simulation',
  '../simulation/index',
]);

/**
 * Scan one persistence source string for forbidden imports and globals.
 * Allows `./` intra-persistence imports, the declared Node builtins, and the
 * simulation barrel; flags every other specifier and every forbidden global.
 */
function scanPersistenceSource(source: string): ScanResult {
  const withoutComments = stripComments(source);
  const specifiers = extractSpecifiers(withoutComments);
  const violations: string[] = [];
  for (const specifier of specifiers) {
    const allowed =
      specifier.startsWith('./') ||
      ALLOWED_PERSISTENCE_BUILTINS.has(specifier) ||
      ALLOWED_SIMULATION_BARREL_SPECIFIERS.has(specifier);
    if (!allowed) {
      violations.push(`forbidden import specifier: ${specifier}`);
    }
  }
  for (const global of findForbiddenGlobals(withoutComments)) {
    violations.push(`forbidden global: ${global}`);
  }
  return { specifiers, violations };
}

describe('persistence import-graph guard', () => {
  it('contains only intra-persistence, allowed-builtin, or simulation-barrel imports and zero forbidden references', () => {
    // Arrange — the persistence tree must exist before enumeration
    expect(existsSync(PERSISTENCE_DIR)).toBe(true);
    const files = listSimulationFiles(PERSISTENCE_DIR);
    const fileNames = files.map((file) => relative(PERSISTENCE_DIR, file).replace(/\\/g, '/'));

    // Assert — both M2 persistence files exist
    const missing = EXPECTED_M2_PERSISTENCE_FILES.filter(
      (expected) => !fileNames.includes(expected),
    );
    expect(missing).toEqual([]);

    // Act / Assert — scan every file for forbidden imports, globals, and unresolved paths
    const allViolations: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      const result = scanPersistenceSource(source);
      const relativePath = relative(PERSISTENCE_DIR, file).replace(/\\/g, '/');
      for (const violation of result.violations) {
        allViolations.push(`${relativePath}: ${violation}`);
      }
      for (const specifier of result.specifiers) {
        if (specifier.startsWith('./')) {
          const resolved = resolve(dirname(file), `${specifier}.ts`);
          const insidePersistence = !relative(PERSISTENCE_DIR, resolved).startsWith('..');
          if (!insidePersistence || !existsSync(resolved)) {
            allViolations.push(
              `${relativePath}: unresolved intra-persistence import: ${specifier}`,
            );
          }
        }
      }
    }
    expect(allViolations).toEqual([]);
  });
});

describe('persistence import-graph scanner self-test', () => {
  it('rejects every forbidden persistence import category', () => {
    // Arrange
    const forbiddenSpecifiers = [
      'electron',
      '../render/canvas',
      '../input/input',
      '../audio/sfx',
      '../demo/demoController',
      '../main',
      '../preload',
      '../renderer',
      '../logging',
      'pino',
      'loglevel',
      '../simulation/run',
    ];

    // Act / Assert
    for (const specifier of forbiddenSpecifiers) {
      const source = `import { thing } from '${specifier}';\nexport const value = thing;\n`;
      const result = scanPersistenceSource(source);
      expect(result.violations.some((violation) => violation.includes(specifier))).toBe(true);
    }
  });

  it('rejects every forbidden global reference in persistence sources', () => {
    // Arrange
    const forbiddenGlobals = ['window', 'document', 'process', 'Date.now', 'Math.random'];

    // Act / Assert
    for (const global of forbiddenGlobals) {
      const source = `export function use() { return ${global}; }\n`;
      const result = scanPersistenceSource(source);
      expect(result.violations.some((violation) => violation.includes(global))).toBe(true);
    }
  });

  it('accepts allowed builtins, the simulation barrel, and intra-persistence imports', () => {
    // Arrange
    const source = [
      "import { readFileSync } from 'node:fs';",
      "import { join } from 'node:path';",
      "import { randomUUID } from 'node:crypto';",
      "import { CONFIG_VERSION } from '../simulation';",
      "import { isValidPersistedData } from './bestScore';",
      'export const value = [readFileSync, join, randomUUID, CONFIG_VERSION, isValidPersistedData];',
      '',
    ].join('\n');

    // Act
    const result = scanPersistenceSource(source);

    // Assert
    expect(result.violations).toEqual([]);
  });
});
