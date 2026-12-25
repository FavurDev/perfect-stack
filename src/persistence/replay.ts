/**
 * Deterministic replay record validation, serialization, and public-API replay.
 *
 * Headless by design: this module imports exclusively from the public
 * simulation barrel (`../simulation`) and never from internal simulation
 * submodules, Electron, DOM, renderer, input, audio, demo, or logging modules.
 * Replay execution is delegated to `simulate` so identical seed, configuration,
 * and placement steps reproduce every observable.
 */
import { CONFIG_VERSION, DEFAULT_SIM_CONFIG, InvalidConfigError, simulate } from '../simulation';
import type { ReplayRecord, RunState, RunSummary, SimConfig } from '../simulation';

/** Return `true` when `value` is a finite non-negative integer. */
function isNonNegativeInteger(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * Type predicate validating an unknown decoded value against `ReplayRecord`.
 *
 * @param value Decoded JSON value to validate.
 * @param expectedConfigVersion When provided, `configVersion` must match it.
 * @returns `true` when `value` is a well-formed `ReplayRecord` compatible with
 *   the expected configuration version.
 */
export function isValidReplayRecord(
  value: unknown,
  expectedConfigVersion?: string,
): value is ReplayRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.seed !== 'number' || !Number.isInteger(record.seed)) {
    return false;
  }
  if (!Array.isArray(record.placementSteps)) {
    return false;
  }
  for (const stepValue of record.placementSteps as readonly unknown[]) {
    if (!isNonNegativeInteger(stepValue)) {
      return false;
    }
  }
  if (!isNonNegativeInteger(record.finalScore)) {
    return false;
  }
  if (!isNonNegativeInteger(record.bestCombo)) {
    return false;
  }
  if (record.deathStep !== null && !isNonNegativeInteger(record.deathStep)) {
    return false;
  }
  if (typeof record.configVersion !== 'string' || record.configVersion.trim().length === 0) {
    return false;
  }
  if (expectedConfigVersion !== undefined && record.configVersion !== expectedConfigVersion) {
    return false;
  }
  return true;
}

/**
 * Build a `ReplayRecord` from an authoritative run state.
 *
 * For a `GameOver` run the death step is the last recorded placement step, or
 * `state.step` when no placement steps were recorded.
 *
 * @param state Authoritative run state to serialize.
 * @param config Configuration whose `configVersion` is recorded; defaults to
 *   `DEFAULT_SIM_CONFIG`.
 * @returns Replay record capturing seed, placement steps, score, combo, death
 *   step, and configuration version.
 */
export function serializeRun(
  state: RunState,
  config: SimConfig = DEFAULT_SIM_CONFIG,
): ReplayRecord {
  let deathStep: number | null = null;
  if (state.state === 'GameOver') {
    const lastStep = state.placementSteps[state.placementSteps.length - 1];
    deathStep = lastStep ?? state.step;
  }
  return {
    seed: state.seed,
    placementSteps: [...state.placementSteps],
    finalScore: state.score,
    bestCombo: state.bestCombo,
    deathStep,
    configVersion: config.configVersion,
  };
}

/**
 * Serialize a replay record to compact JSON text.
 *
 * @param record Replay record to serialize.
 * @returns JSON string representation of `record`.
 */
export function serializeReplayRecord(record: ReplayRecord): string {
  return JSON.stringify(record);
}

/**
 * Parse and validate a replay record from JSON text.
 *
 * @param json JSON text produced by `serializeReplayRecord`.
 * @param expectedConfigVersion Required `configVersion`; defaults to
 *   `CONFIG_VERSION`.
 * @returns The validated record, or `null` when the text is empty, malformed,
 *   invalid, or version-incompatible.
 */
export function deserializeRun(
  json: string,
  expectedConfigVersion: string = CONFIG_VERSION,
): ReplayRecord | null {
  if (json.trim().length === 0) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isValidReplayRecord(parsed, expectedConfigVersion)) {
    return null;
  }
  return {
    seed: parsed.seed,
    placementSteps: [...parsed.placementSteps],
    finalScore: parsed.finalScore,
    bestCombo: parsed.bestCombo,
    deathStep: parsed.deathStep,
    configVersion: parsed.configVersion,
  };
}

/**
 * Re-execute a replay record through the public simulation API.
 *
 * @param record Replay record to execute.
 * @param config Configuration to replay under; defaults to `DEFAULT_SIM_CONFIG`.
 * @returns Observable run summary produced by `simulate`.
 * @throws InvalidConfigError When the record is invalid or its `configVersion`
 *   does not match `config.configVersion`.
 */
export function replay(record: ReplayRecord, config: SimConfig = DEFAULT_SIM_CONFIG): RunSummary {
  // Validate through an `unknown` view so the type predicate does not narrow the
  // already-typed `record` parameter to `never` in the rejection branch.
  const candidate: unknown = record;
  if (!isValidReplayRecord(candidate, config.configVersion)) {
    throw new InvalidConfigError(
      'record',
      record.configVersion,
      'ReplayRecord is invalid or incompatible with configVersion',
    );
  }
  return simulate(candidate.seed, candidate.placementSteps, config);
}

/**
 * Compare a replay record against a produced run summary.
 *
 * @param record Replay record that was executed.
 * @param summary Summary produced by `replay`.
 * @returns `true` when seed, final score, best combo, death step, and
 *   configuration version all match.
 */
export function matchesReplayRecord(record: ReplayRecord, summary: RunSummary): boolean {
  return (
    summary.seed === record.seed &&
    summary.finalScore === record.finalScore &&
    summary.bestCombo === record.bestCombo &&
    summary.deathStep === record.deathStep &&
    summary.configVersion === record.configVersion
  );
}
