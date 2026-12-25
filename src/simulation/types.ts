/**
 * Pure, serializable domain types for the deterministic Perfect Stack simulation.
 *
 * This module is type-only: it emits zero runtime code. Every field is `readonly`
 * so authoritative state is treated as immutable and can be compared by value.
 */

/** Top-level game state machine states. */
export type GameState = 'Title' | 'Playing' | 'GameOver';

/** Role of a slab within the tower. */
export type SlabRole = 'base' | 'moving' | 'placed';

/** Horizontal travel direction of an active slab. */
export type SlabDirection = -1 | 1;

/** Outcome classification of a placement. */
export type PlacementKind = 'miss' | 'success' | 'perfect';

/** Commands accepted by the application command boundary. */
export type GameCommand = 'start' | 'place' | 'restart' | 'toggleMute' | 'quit';

/** A single horizontal slab in the tower. */
export interface Slab {
  readonly id: number;
  readonly level: number;
  readonly centerX: number;
  readonly width: number;
  readonly height: number;
  readonly role: SlabRole;
  readonly direction: SlabDirection;
  readonly speed: number;
  readonly scored: boolean;
}

/** Complete authoritative run state. */
export interface RunState {
  readonly seed: number;
  readonly step: number;
  readonly score: number;
  readonly combo: number;
  readonly bestCombo: number;
  readonly level: number;
  readonly tower: readonly Slab[];
  readonly activeSlab: Slab | null;
  readonly state: GameState;
  readonly placementSteps: readonly number[];
}

/** Raw horizontal interval intersection between a support and a moving slab. */
export interface OverlapResult {
  readonly overlapLeft: number;
  readonly overlapRight: number;
  readonly overlapWidth: number;
  readonly survivingCenterX: number;
  readonly leftOverhang: number;
  readonly rightOverhang: number;
  readonly overhangWidth: number;
}

/** Resolved placement outcome. */
export interface PlacementResult {
  readonly kind: PlacementKind;
  readonly survivingWidth: number;
  readonly survivingCenterX: number;
  readonly leftOverhang: number;
  readonly rightOverhang: number;
  readonly overhangWidth: number;
  readonly comboAfter: number;
  readonly scoreAfter: number;
  readonly milestoneFired: boolean;
}

/** Deterministic rejection result for a placement command that did not run. */
export interface NoopPlacementResult {
  readonly kind: 'noop';
  readonly reason: 'wrong-state' | 'duplicate' | 'in-flight' | 'no-active-slab';
}

/** Result of applying a placement kind to combo state. */
export interface ComboUpdateResult {
  readonly combo: number;
  readonly bestCombo: number;
  readonly milestoneFired: boolean;
  readonly milestoneValue: number | null;
}

/** Complete simulation configuration; every gameplay constant lives here. */
export interface SimConfig {
  readonly configVersion: string;
  readonly simTimestepMs: number;
  readonly maxFrameDeltaMs: number;
  readonly maxCatchupSteps: number;
  readonly initialSlabSpeedPxPerStep: number;
  readonly speedIncrementPerLevel: number;
  readonly maxSlabSpeedPxPerStep: number;
  readonly perfectTolerancePx: number;
  readonly comboMilestones: readonly number[];
  readonly slabWidthPx: number;
  readonly slabHeightPx: number;
  readonly baseWidthPx: number;
  readonly baseCenterXPx: number;
  readonly travelMinX: number;
  readonly travelMaxX: number;
  readonly cameraTrackThresholdLevel: number;
  readonly trackedSupportTopYPx: number;
  readonly baseTopYPx: number;
  readonly playfieldBandTopPx: number;
  readonly playfieldBandBottomPx: number;
  readonly maxTransientObjects: number;
  readonly overhangLifetimeMs: number;
  readonly numericEpsilon: number;
}

/** Deterministic difficulty descriptors derived from the run level. */
export interface DifficultyState {
  readonly level: number;
  readonly speedPxPerStep: number;
  readonly parallaxIntensity: number;
  readonly materialTier: number;
}

/** Projected screen-space point (origin top-left, +Y down). */
export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/** Layout regime evaluation for ADR-009 / ADR-010. */
export interface LayoutBandStatus {
  readonly regime: 'early' | 'tracked';
  readonly cameraOffset: number;
  readonly supportTopY: number;
  readonly activeTopY: number;
  readonly activeBottomY: number;
  readonly withinPlayfieldBand: boolean;
}

/** Serializable replay record for deterministic re-execution. */
export interface ReplayRecord {
  readonly seed: number;
  readonly placementSteps: readonly number[];
  readonly finalScore: number;
  readonly bestCombo: number;
  readonly deathStep: number | null;
  readonly configVersion: string;
}

/** Versioned persisted best-score data. */
export interface PersistedData {
  readonly version: number;
  readonly bestScore: number;
  readonly bestCombo: number;
}

/** Presentation-only descriptor for a falling overhang piece. */
export interface CosmeticOverhang {
  readonly side: 'left' | 'right';
  readonly leftX: number;
  readonly rightX: number;
  readonly width: number;
  readonly level: number;
  readonly createdAtMs: number;
  readonly lifetimeMs: number;
}

/** Observable summary of a completed run, used for replay equality. */
export interface RunSummary {
  readonly seed: number;
  readonly finalScore: number;
  readonly bestCombo: number;
  readonly deathStep: number | null;
  readonly supportWidths: readonly number[];
  readonly supportCenters: readonly number[];
  readonly comboSequence: readonly number[];
  readonly configVersion: string;
}
