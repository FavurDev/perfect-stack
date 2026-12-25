/**
 * Versioned best-score/best-combo persistence for the Perfect Stack core.
 *
 * Headless by design: this module depends only on Node's `node:fs`, `node:path`
 * and `node:crypto` built-ins plus type-only simulation types. It never resolves
 * a storage path itself (the caller injects one), never imports Electron, DOM,
 * renderer, input, audio, demo or logging modules, and never throws to gameplay:
 * every read or write failure is absorbed and reported through safe zero
 * defaults or a `false` save result.
 *
 * Storage contract (ADR-006):
 * - Schema version `PERSISTENCE_SCHEMA_VERSION` (1) with finite non-negative
 *   integer `bestScore` and `bestCombo` fields.
 * - Atomic replacement: unique same-directory temporary file opened with `wx`,
 *   written, flushed with `fsync`, closed, then renamed over the target.
 * - Any failure closes the descriptor and unlinks the temporary file (best
 *   effort) before returning `false`, leaving a pre-existing target untouched.
 * - `createNoWritePersistencePort` reads normally but always returns `false`
 *   from `save` without touching the filesystem (Demo Mode isolation).
 */
import { randomUUID } from 'node:crypto';
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { PersistedData } from '../simulation';

/** Schema version written to and accepted from the persistence file. */
export const PERSISTENCE_SCHEMA_VERSION = 1;

/**
 * Narrow read/write persistence contract shared by normal play and Demo Mode.
 *
 * `load` always returns safe zero defaults on any failure; `save` returns
 * `true` only when the data was atomically replaced on disk.
 */
export interface PersistencePort {
  load: () => PersistedData;
  save: (data: PersistedData) => boolean;
}

/**
 * Narrow synchronous filesystem seam used by the persistence store.
 *
 * Production callers use `DEFAULT_PERSISTENCE_FS`; tests inject a delegating
 * adapter to exercise deterministic failure and cleanup paths on platforms
 * where read-only permission bits are bypassed (elevated Windows shells).
 */
export interface PersistenceFs {
  readFileSync: (path: string, encoding: BufferEncoding) => string;
  mkdirSync: (path: string, options: { recursive?: boolean }) => void;
  openSync: (path: string, flags: string) => number;
  writeSync: (
    fd: number,
    content: string,
    position: number | null,
    encoding: BufferEncoding,
  ) => number;
  fsyncSync: (fd: number) => void;
  closeSync: (fd: number) => void;
  renameSync: (oldPath: string, newPath: string) => void;
  unlinkSync: (path: string) => void;
}

/** Default `PersistenceFs` delegating each operation directly to `node:fs`. */
export const DEFAULT_PERSISTENCE_FS: PersistenceFs = {
  readFileSync: (path: string, encoding: BufferEncoding): string => readFileSync(path, encoding),
  mkdirSync: (path: string, options: { recursive?: boolean }): void => {
    mkdirSync(path, options);
  },
  openSync: (path: string, flags: string): number => openSync(path, flags),
  writeSync: (
    fd: number,
    content: string,
    position: number | null,
    encoding: BufferEncoding,
  ): number => writeSync(fd, content, position, encoding),
  fsyncSync: (fd: number): void => {
    fsyncSync(fd);
  },
  closeSync: (fd: number): void => {
    closeSync(fd);
  },
  renameSync: (oldPath: string, newPath: string): void => {
    renameSync(oldPath, newPath);
  },
  unlinkSync: (path: string): void => {
    unlinkSync(path);
  },
};

/**
 * Internal persistence error carrying the operation that failed.
 *
 * Thrown by internal parsing/validation helpers and caught inside
 * `loadPersisted`; it never escapes to gameplay.
 */
export class PersistenceError extends Error {
  readonly operation: string;

  constructor(message: string, operation = 'persistence') {
    super(message);
    this.name = 'PersistenceError';
    this.operation = operation;
  }
}

/**
 * Internal error signalling an empty, malformed, or schema-incompatible
 * persistence payload. Always mapped to safe zero defaults by `loadPersisted`.
 */
export class CorruptPersistenceError extends PersistenceError {
  constructor(message: string) {
    super(message, 'load');
    this.name = 'CorruptPersistenceError';
  }
}

/** Return `true` when `value` is a finite non-negative integer. */
function isNonNegativeInteger(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * Type predicate validating an unknown decoded value against the versioned
 * `PersistedData` contract.
 *
 * @param value Decoded JSON value to validate.
 * @returns `true` when `value` is a schema-version-1 record with finite
 *   non-negative integer `bestScore` and `bestCombo` fields.
 */
export function isValidPersistedData(value: unknown): value is PersistedData {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  if (record.version !== PERSISTENCE_SCHEMA_VERSION) {
    return false;
  }
  if (!isNonNegativeInteger(record.bestScore)) {
    return false;
  }
  if (!isNonNegativeInteger(record.bestCombo)) {
    return false;
  }
  return true;
}

/**
 * Construct fresh safe zero defaults for a first run or any load failure.
 *
 * @returns `{ version: PERSISTENCE_SCHEMA_VERSION, bestScore: 0, bestCombo: 0 }`.
 */
export function createZeroPersistedData(): PersistedData {
  return { version: PERSISTENCE_SCHEMA_VERSION, bestScore: 0, bestCombo: 0 };
}

/**
 * Parse and validate raw persistence file text.
 *
 * @param raw UTF-8 file contents.
 * @returns The validated canonical `PersistedData` record.
 * @throws CorruptPersistenceError When the text is empty, malformed JSON, or
 *   fails schema/version validation.
 */
function parsePersistedData(raw: string): PersistedData {
  if (raw.trim().length === 0) {
    throw new CorruptPersistenceError('Persistence file is empty');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CorruptPersistenceError('Persistence file contains malformed JSON');
  }
  if (!isValidPersistedData(parsed)) {
    throw new CorruptPersistenceError('Persistence data failed schema or version validation');
  }
  return {
    version: parsed.version,
    bestScore: parsed.bestScore,
    bestCombo: parsed.bestCombo,
  };
}

/**
 * Load persisted bests from an injected path, absorbing every failure.
 *
 * Missing, empty, corrupt, version-incompatible, unreadable, or blank-path
 * inputs all resolve to safe zero defaults without throwing.
 *
 * @param filePath Injected persistence file path.
 * @param fsOps Optional filesystem seam; defaults to `DEFAULT_PERSISTENCE_FS`.
 * @returns Validated persisted bests, or safe zero defaults on any failure.
 */
export function loadPersisted(
  filePath: string,
  fsOps: PersistenceFs = DEFAULT_PERSISTENCE_FS,
): PersistedData {
  if (filePath.trim().length === 0) {
    return createZeroPersistedData();
  }
  try {
    const raw = fsOps.readFileSync(filePath, 'utf8');
    return parsePersistedData(raw);
  } catch {
    return createZeroPersistedData();
  }
}

/**
 * Atomically persist validated bests to an injected path.
 *
 * Writes a unique same-directory temporary file (`wx`), flushes with `fsync`,
 * closes the descriptor, then renames over the target. On any failure the
 * descriptor is closed and the temporary file unlinked (best effort) before
 * returning `false`; a pre-existing target is left untouched.
 *
 * @param filePath Injected persistence file path.
 * @param data Bests to persist; must satisfy `isValidPersistedData`.
 * @param fsOps Optional filesystem seam; defaults to `DEFAULT_PERSISTENCE_FS`.
 * @returns `true` when the target was atomically replaced, otherwise `false`.
 */
export function savePersisted(
  filePath: string,
  data: PersistedData,
  fsOps: PersistenceFs = DEFAULT_PERSISTENCE_FS,
): boolean {
  if (filePath.trim().length === 0 || !isValidPersistedData(data)) {
    return false;
  }

  const payload: PersistedData = {
    version: PERSISTENCE_SCHEMA_VERSION,
    bestScore: data.bestScore,
    bestCombo: data.bestCombo,
  };
  const serialized = `${JSON.stringify(payload, null, 2)}\n`;

  const targetDir = dirname(filePath);
  const targetBase = basename(filePath);
  const tempPath = join(targetDir, `.${targetBase}.${randomUUID()}.tmp`);

  let fd: number | null = null;
  let tempCreated = false;

  try {
    fsOps.mkdirSync(targetDir, { recursive: true });
    fd = fsOps.openSync(tempPath, 'wx');
    tempCreated = true;
    fsOps.writeSync(fd, serialized, null, 'utf8');
    fsOps.fsyncSync(fd);
    fsOps.closeSync(fd);
    fd = null;
    fsOps.renameSync(tempPath, filePath);
    tempCreated = false;
    return true;
  } catch {
    if (fd !== null) {
      try {
        fsOps.closeSync(fd);
      } catch {
        // Best-effort cleanup: a secondary close failure must not escape.
      }
    }
    if (tempCreated) {
      try {
        fsOps.unlinkSync(tempPath);
      } catch {
        // Best-effort cleanup: a secondary unlink failure must not escape.
      }
    }
    return false;
  }
}

/**
 * Compute monotonically non-decreasing bests from a completed run.
 *
 * Invalid `current` data falls back to zero defaults; invalid run counters are
 * ignored (treated as zero).
 *
 * @param current Previously persisted bests.
 * @param runScore Score achieved by the completed run.
 * @param runBestCombo Best combo achieved by the completed run.
 * @returns New bests retaining the maximum of valid values.
 */
export function updateBest(
  current: PersistedData,
  runScore: number,
  runBestCombo: number,
): PersistedData {
  const safeCurrent = isValidPersistedData(current) ? current : createZeroPersistedData();
  const candidateScore = isNonNegativeInteger(runScore) ? runScore : 0;
  const candidateCombo = isNonNegativeInteger(runBestCombo) ? runBestCombo : 0;
  return {
    version: PERSISTENCE_SCHEMA_VERSION,
    bestScore: Math.max(safeCurrent.bestScore, candidateScore),
    bestCombo: Math.max(safeCurrent.bestCombo, candidateCombo),
  };
}

/**
 * Create a normal read/write persistence port bound to an injected path.
 *
 * @param filePath Injected persistence file path.
 * @param fsOps Optional filesystem seam; defaults to `DEFAULT_PERSISTENCE_FS`.
 * @returns Port whose `load` and `save` delegate to `loadPersisted`/`savePersisted`.
 */
export function createPersistencePort(
  filePath: string,
  fsOps: PersistenceFs = DEFAULT_PERSISTENCE_FS,
): PersistencePort {
  return {
    load: () => loadPersisted(filePath, fsOps),
    save: (data: PersistedData) => savePersisted(filePath, data, fsOps),
  };
}

/**
 * Create a Demo Mode persistence port that reads normally but never writes.
 *
 * @param filePath Injected persistence file path.
 * @param fsOps Optional filesystem seam; defaults to `DEFAULT_PERSISTENCE_FS`.
 * @returns Port whose `load` reads normally and whose `save` always returns
 *   `false` without touching the filesystem.
 */
export function createNoWritePersistencePort(
  filePath: string,
  fsOps: PersistenceFs = DEFAULT_PERSISTENCE_FS,
): PersistencePort {
  return {
    load: () => loadPersisted(filePath, fsOps),
    save: () => false,
  };
}
