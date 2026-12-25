/**
 * Headless persistence suite for versioned best-score/best-combo storage
 * (Sprint 2 Task 1, Suite 1).
 *
 * Covers safe zero defaults on every load failure, atomic same-directory
 * save/replacement with fail-Nth-effect cleanup, monotonic `updateBest`
 * sanitization, internal error metadata, and Demo Mode no-write isolation.
 * Every filesystem test runs inside an isolated per-test temporary directory.
 */
import * as nodeFs from 'node:fs';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CorruptPersistenceError,
  createNoWritePersistencePort,
  createPersistencePort,
  loadPersisted,
  PERSISTENCE_SCHEMA_VERSION,
  PersistenceError,
  savePersisted,
  updateBest,
} from '../src/persistence/bestScore';
import type { PersistenceFs } from '../src/persistence/bestScore';
import type { PersistedData } from '../src/simulation';

/** Expected safe default record returned for every load failure. */
const ZERO_DEFAULTS: PersistedData = { version: 1, bestScore: 0, bestCombo: 0 };

/** Per-test isolated temporary directory. */
let tempDir = '';

/** Path of the primary persistence target inside the isolated directory. */
let targetPath = '';

/**
 * Build a `PersistenceFs` that delegates to real `node:fs` except for the
 * injected failing operations. This is the deterministic fault boundary on
 * elevated Windows shells where `chmod` read-only bits are bypassed.
 */
function makeFailingFs(overrides: Partial<PersistenceFs>): PersistenceFs {
  const base: PersistenceFs = {
    readFileSync: (path: string, encoding: BufferEncoding): string =>
      nodeFs.readFileSync(path, encoding),
    mkdirSync: (path: string, options: { recursive?: boolean }): void => {
      nodeFs.mkdirSync(path, options);
    },
    openSync: (path: string, flags: string): number => nodeFs.openSync(path, flags),
    writeSync: (
      fd: number,
      content: string,
      position: number | null,
      encoding: BufferEncoding,
    ): number => nodeFs.writeSync(fd, content, position, encoding),
    fsyncSync: (fd: number): void => {
      nodeFs.fsyncSync(fd);
    },
    closeSync: (fd: number): void => {
      nodeFs.closeSync(fd);
    },
    renameSync: (oldPath: string, newPath: string): void => {
      nodeFs.renameSync(oldPath, newPath);
    },
    unlinkSync: (path: string): void => {
      nodeFs.unlinkSync(path);
    },
  };
  return { ...base, ...overrides };
}

/** Build a `PersistenceFs` that throws at exactly one atomic-write boundary. */
function failingAt(
  boundary: 'mkdirSync' | 'openSync' | 'writeSync' | 'fsyncSync' | 'renameSync',
): PersistenceFs {
  const fail = (): never => {
    throw new Error(`injected ${boundary} failure`);
  };
  switch (boundary) {
    case 'mkdirSync':
      return makeFailingFs({ mkdirSync: fail });
    case 'openSync':
      return makeFailingFs({ openSync: fail });
    case 'writeSync':
      return makeFailingFs({ writeSync: fail });
    case 'fsyncSync':
      return makeFailingFs({ fsyncSync: fail });
    case 'renameSync':
      return makeFailingFs({ renameSync: fail });
  }
}

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'perfect-stack-'));
  targetPath = join(tempDir, 'bests.json');
});

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

describe('loadPersisted safe zero defaults', () => {
  it('loadPersisted returns zero defaults when file is missing', () => {
    // Arrange — targetPath does not exist in tempDir

    // Act
    const result = loadPersisted(targetPath);

    // Assert
    expect(result).toEqual(ZERO_DEFAULTS);
    expect(PERSISTENCE_SCHEMA_VERSION).toBe(1);
  });

  it('loadPersisted returns zero defaults when file is empty or whitespace-only', () => {
    // Arrange
    const emptyPath = join(tempDir, 'empty.json');
    const wsPath = join(tempDir, 'ws.json');
    writeFileSync(emptyPath, '', 'utf8');
    writeFileSync(wsPath, '  \n\t ', 'utf8');

    // Act / Assert
    expect(loadPersisted(emptyPath)).toEqual(ZERO_DEFAULTS);
    expect(loadPersisted(wsPath)).toEqual(ZERO_DEFAULTS);
  });

  it('loadPersisted returns zero defaults on corrupt or non-object JSON', () => {
    // Arrange
    const payloads: readonly string[] = ['{invalid', 'null', '[]', '42', '"text"'];

    // Act / Assert
    for (const [index, payload] of payloads.entries()) {
      const path = join(tempDir, `corrupt-${String(index)}.json`);
      writeFileSync(path, payload, 'utf8');
      expect(loadPersisted(path)).toEqual(ZERO_DEFAULTS);
    }
  });

  it('loadPersisted returns zero defaults on incompatible schema version', () => {
    // Arrange
    const payloads: readonly string[] = [
      JSON.stringify({ version: 2, bestScore: 10, bestCombo: 3 }),
      JSON.stringify({ version: 0, bestScore: 10, bestCombo: 3 }),
      JSON.stringify({ bestScore: 10, bestCombo: 3 }),
    ];

    // Act / Assert
    for (const [index, payload] of payloads.entries()) {
      const path = join(tempDir, `version-${String(index)}.json`);
      writeFileSync(path, payload, 'utf8');
      expect(loadPersisted(path)).toEqual(ZERO_DEFAULTS);
    }
  });

  it('loadPersisted returns zero defaults on negative, fractional, or non-numeric fields', () => {
    // Arrange
    const payloads: readonly string[] = [
      JSON.stringify({ version: 1, bestScore: -1, bestCombo: 0 }),
      JSON.stringify({ version: 1, bestScore: 2.5, bestCombo: 0 }),
      JSON.stringify({ version: 1, bestScore: 5, bestCombo: -2 }),
      JSON.stringify({ version: 1, bestScore: 5, bestCombo: '3' }),
    ];

    // Act / Assert
    for (const [index, payload] of payloads.entries()) {
      const path = join(tempDir, `fields-${String(index)}.json`);
      writeFileSync(path, payload, 'utf8');
      expect(loadPersisted(path)).toEqual(ZERO_DEFAULTS);
    }
  });

  it('loadPersisted returns zero defaults when path is unreadable or blank', () => {
    // Arrange — (1) real directory at path (EISDIR); (2) injected EACCES; (3) blank path
    const eaccesFs = makeFailingFs({
      readFileSync: () => {
        throw new Error('EACCES');
      },
    });

    // Act / Assert
    expect(loadPersisted(tempDir)).toEqual(ZERO_DEFAULTS);
    expect(loadPersisted(targetPath, eaccesFs)).toEqual(ZERO_DEFAULTS);
    expect(loadPersisted('   ')).toEqual(ZERO_DEFAULTS);
  });
});

describe('savePersisted atomic replacement and cleanup', () => {
  it('savePersisted creates nested parent directories, writes atomically, and reloads both bests', () => {
    // Arrange
    const nestedPath = join(tempDir, 'nested', 'dir', 'bests.json');
    const data: PersistedData = { version: 1, bestScore: 14, bestCombo: 5 };

    // Act
    const saved = savePersisted(nestedPath, data);
    const loaded = loadPersisted(nestedPath);

    // Assert
    expect(saved).toBe(true);
    expect(loaded).toEqual(data);
    expect(readdirSync(dirname(nestedPath))).toEqual(['bests.json']);
  });

  it('savePersisted atomically replaces an existing target file with updated bests', () => {
    // Arrange
    expect(savePersisted(targetPath, { version: 1, bestScore: 5, bestCombo: 2 })).toBe(true);

    // Act
    const saved = savePersisted(targetPath, { version: 1, bestScore: 18, bestCombo: 6 });
    const loaded = loadPersisted(targetPath);

    // Assert
    expect(saved).toBe(true);
    expect(loaded).toEqual({ version: 1, bestScore: 18, bestCombo: 6 });
    expect(readdirSync(tempDir)).toEqual(['bests.json']);
  });

  it('savePersisted rejects invalid data or blank path without touching filesystem', () => {
    // Arrange
    const invalidCases: readonly (readonly [string, PersistedData])[] = [
      [targetPath, { version: 2, bestScore: 1, bestCombo: 1 }],
      [targetPath, { version: 1, bestScore: -1, bestCombo: 1 }],
      [targetPath, { version: 1, bestScore: 1, bestCombo: 2.5 }],
      ['  ', { version: 1, bestScore: 1, bestCombo: 1 }],
    ];

    // Act / Assert
    for (const [path, data] of invalidCases) {
      expect(savePersisted(path, data)).toBe(false);
    }
    expect(readdirSync(tempDir)).toEqual([]);
  });

  it('savePersisted fail-Nth-effect cleanup on mkdirSync, openSync, writeSync, fsyncSync, and renameSync', () => {
    // Arrange — pre-save a valid target that must survive every failed write
    const prior: PersistedData = { version: 1, bestScore: 7, bestCombo: 3 };
    expect(savePersisted(targetPath, prior)).toBe(true);
    const boundaries = ['mkdirSync', 'openSync', 'writeSync', 'fsyncSync', 'renameSync'] as const;

    // Act / Assert
    for (const boundary of boundaries) {
      const result = savePersisted(
        targetPath,
        { version: 1, bestScore: 99, bestCombo: 99 },
        failingAt(boundary),
      );
      expect(result).toBe(false);
      expect(loadPersisted(targetPath)).toEqual(prior);
      expect(readdirSync(tempDir)).toEqual(['bests.json']);
    }
  });

  it('savePersisted absorbs secondary closeSync and unlinkSync errors during cleanup', () => {
    // Arrange
    const failingFs = makeFailingFs({
      openSync: () => 99,
      writeSync: () => {
        throw new Error('write failed');
      },
      closeSync: () => {
        throw new Error('close failed');
      },
      unlinkSync: () => {
        throw new Error('unlink failed');
      },
    });

    // Act
    const result = savePersisted(targetPath, { version: 1, bestScore: 1, bestCombo: 1 }, failingFs);

    // Assert
    expect(result).toBe(false);
  });

  it('savePersisted returns false and cleans temp file when real rename fails against an existing non-empty directory', () => {
    // Arrange
    const dirTarget = join(tempDir, 'occupied');
    mkdirSync(dirTarget);
    writeFileSync(join(dirTarget, 'child.txt'), 'x', 'utf8');

    // Act
    const result = savePersisted(dirTarget, { version: 1, bestScore: 3, bestCombo: 1 });

    // Assert
    expect(result).toBe(false);
    expect(readdirSync(tempDir)).toEqual(['occupied']);
  });

  it('updateBest preserves higher existing bests and sanitizes invalid inputs', () => {
    // Arrange
    const current: PersistedData = { version: 1, bestScore: 10, bestCombo: 4 };

    // Act / Assert — monotonic max of valid non-negative integers
    expect(updateBest(current, 7, 2)).toEqual({ version: 1, bestScore: 10, bestCombo: 4 });
    expect(updateBest(current, 15, 6)).toEqual({ version: 1, bestScore: 15, bestCombo: 6 });
    expect(updateBest(current, 10, 4)).toEqual({ version: 1, bestScore: 10, bestCombo: 4 });

    // Invalid current falls back to zero defaults before applying the run
    expect(updateBest({ version: 99, bestScore: 50, bestCombo: 9 }, 3, 2)).toEqual({
      version: 1,
      bestScore: 3,
      bestCombo: 2,
    });

    // Invalid run counters are ignored
    expect(updateBest(current, -1, 2.5)).toEqual({ version: 1, bestScore: 10, bestCombo: 4 });
    expect(updateBest(ZERO_DEFAULTS, Number.NaN, Number.NaN)).toEqual(ZERO_DEFAULTS);
  });

  it('internal PersistenceError and CorruptPersistenceError preserve name and operation metadata', () => {
    // Arrange / Act
    const defaultError = new PersistenceError('msg');
    const saveError = new PersistenceError('msg', 'save');
    const corruptError = new CorruptPersistenceError('bad');

    // Assert
    expect(defaultError).toBeInstanceOf(Error);
    expect(defaultError.name).toBe('PersistenceError');
    expect(defaultError.operation).toBe('persistence');
    expect(saveError.operation).toBe('save');
    expect(corruptError).toBeInstanceOf(PersistenceError);
    expect(corruptError).toBeInstanceOf(Error);
    expect(corruptError.name).toBe('CorruptPersistenceError');
    expect(corruptError.operation).toBe('load');
  });
});

describe('demo no-write isolation', () => {
  it('demo no-write port returns false on save and leaves normal-player file byte-identical', () => {
    // Arrange
    const normalPort = createPersistencePort(targetPath);
    expect(normalPort.save({ version: 1, bestScore: 12, bestCombo: 4 })).toBe(true);
    const beforeRaw = readFileSync(targetPath, 'utf8');
    const demoPort = createNoWritePersistencePort(targetPath);

    // Act
    const demoLoaded = demoPort.load();
    const demoSaved = demoPort.save({ version: 1, bestScore: 99, bestCombo: 25 });

    // Assert
    expect(demoLoaded).toEqual({ version: 1, bestScore: 12, bestCombo: 4 });
    expect(demoSaved).toBe(false);
    expect(readFileSync(targetPath, 'utf8')).toBe(beforeRaw);
    expect(normalPort.load()).toEqual({ version: 1, bestScore: 12, bestCombo: 4 });
    expect(readdirSync(tempDir)).toEqual(['bests.json']);
  });
});
