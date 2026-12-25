/**
 * @fileoverview Project-owned logging port (ADR-011).
 *
 * Every module logs through this narrow `Logger` interface so the backend can
 * change (Pino in the Electron main process, loglevel in the renderer) without
 * touching call sites. This module intentionally has no runtime imports: it is
 * type-only so the sandboxed preload script can reference it without loading a
 * local file at runtime.
 */

/** Structured log context. Values are serialized by the active backend. */
export type LogContext = Record<string, unknown>;

/**
 * Narrow structured logger port shared by main-process and renderer modules.
 *
 * Implementations must never throw for ordinary log calls; logging is
 * diagnostic and must not alter application control flow.
 */
export interface Logger {
  /** Detailed development diagnostics. */
  debug(context: LogContext, message?: string): void;
  /** Key application events and state changes. */
  info(context: LogContext, message?: string): void;
  /** Potential problems that do not stop execution. */
  warn(context: LogContext, message?: string): void;
  /** Critical failures. */
  error(context: LogContext, message?: string): void;
}
