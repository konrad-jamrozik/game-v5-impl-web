/**
 * TCOMBAT, Step: the Steps the ground allows, the Step types a Step is made by, and how long each Step lasts. The
 * Pieces handed in are those of the ground as it stands: an Open Door is a Piece of the kind its Door opens as, so
 * every Door among them is still closed. Each time is a whole number of Ticks.
 */
import type { StepTypeGdr } from '../../../gdr/index.ts';
import { standardPaceOf, type LevelRules } from './attributes.ts';
import { facingOfStep } from './geometry.ts';
import {
  edgePieceOn,
  hasTile,
  tileObjectAt,
  type EdgePosition,
  type Layout,
  type TilePosition,
} from './map.ts';

/** TCOMBAT, Glossary: a Tick, the unit in which every time is counted. */
export const TICK = 1;

/** TCOMBAT, Glossary: a Time Unit, in Ticks. */
export const TIME_UNIT = 10;

/** TCOMBAT, Glossary, Step type: the three ways a Step is made, from the slowest to the fastest. */
export const STEP_TYPES = ['cautious', 'standard', 'sprint'] as const;

export type StepType = (typeof STEP_TYPES)[number];

/** The Step types as the Glossary names them. */
export const STEP_TYPE_NAMES: Readonly<Record<StepType, string>> = {
  cautious: 'Cautious step',
  standard: 'Standard step',
  sprint: 'Sprint step',
};

/** TCOMBAT, TacticalCombatParameters: how fast the Steps go, by their Step type, and what opening a Door adds. */
export interface StepRules extends LevelRules {
  readonly cautiousStep: StepTypeGdr;
  readonly standardStep: StepTypeGdr;
  readonly sprintStep: StepTypeGdr;
  readonly doorOpeningTime: number;
}

/** What the content says of a Step type: its pace, and what its Steps leave. */
export const stepTypeRules = (rules: StepRules, stepType: StepType): StepTypeGdr =>
  stepType === 'cautious'
    ? rules.cautiousStep
    : stepType === 'standard'
      ? rules.standardStep
      : rules.sprintStep;

/**
 * TCOMBAT, Step, Time: how long the Steps of one Step type last: a straight one, a diagonal one, and how much longer
 * one that opens a Door does.
 */
export interface StepTimes {
  readonly straight: number;
  readonly diagonal: number;
  readonly door: number;
}

/** TCOMBAT, Step, Time: how many times as long as a straight Step a diagonal one is. */
export const DIAGONAL = Math.SQRT2;

/**
 * TCOMBAT, Step, Time: how long the Steps of a Step type last at a Standard pace in hundredths of a Tile for each Time
 * Unit, `slowed` times as long as that pace alone would give: each rounded to the nearest Tick, and at least one.
 * Opening a Door takes everybody as long.
 */
export function stepTimesAt(rules: StepRules, stepType: StepType, pace: number, slowed = 1): StepTimes {
  const straight = ((TIME_UNIT * 10_000) / (pace * stepTypeRules(rules, stepType).pace)) * slowed;
  return {
    straight: Math.max(1, Math.round(straight)),
    diagonal: Math.max(1, Math.round(straight * DIAGONAL)),
    door: rules.doorOpeningTime,
  };
}

/** The times of the Steps of a Step type for somebody of the `exact_level` whom nothing slows. */
export const plainStepTimes = (rules: StepRules, stepType: StepType): StepTimes =>
  stepTimesAt(rules, stepType, standardPaceOf(rules, rules.exactLevel));

/**
 * TCOMBAT, Step, Step type: whether a Combatant holds its weapon raised throughout a Step of the Step type: raised
 * for a Cautious step, and lowered for a Standard step and a Sprint step.
 */
export const madeRaised = (stepType: StepType): boolean => stepType === 'cautious';

/** One Step as the ground allows it, whatever its Step type: whether it is diagonal, and the Door it opens, if any. */
export interface AllowedStep {
  readonly diagonal: boolean;
  /** The Edge of the Door it opens, which only a straight Step does. */
  readonly opens: EdgePosition | null;
}

/** One Step of a Step type as the ground allows it: how long it lasts, and the Edge of the Door it opens, if any. */
export interface GroundStep {
  readonly time: number;
  readonly opens: EdgePosition | null;
}

/**
 * TCOMBAT, Step: the Step from a Tile to one of the eight Tiles around it, as far as the ground decides it, or null
 * when the ground does not allow it. Which Combatants stand where is for the caller, and the Step type changes
 * nothing of it.
 *
 * - Where a Step goes: to a Tile of the Combat map that holds no Tile object.
 * - Straight Step: across an Edge that holds no Edge piece or one whose Movement is Open.
 * - Diagonal Step: none of the Edges that meet at the corner holds an Edge piece, and neither of the two other Tiles
 *   at the corner holds a Tile object.
 * - Doors: a straight Step across an Edge with a Door, i.e. a Piece of a kind that names what it opens as, opens it.
 */
export function allowedStep(map: Layout, from: TilePosition, to: TilePosition): AllowedStep | null {
  if (facingOfStep(from, to) === null || !hasTile(map, from) || !hasTile(map, to)) {
    return null;
  }
  if (tileObjectAt(map, to) !== null) {
    return null;
  }
  if (from.x === to.x || from.y === to.y) {
    const edge: EdgePosition =
      from.y === to.y
        ? { line: 'west', x: Math.max(from.x, to.x), y: from.y }
        : { line: 'north', x: from.x, y: Math.max(from.y, to.y) };
    const piece = edgePieceOn(map, edge);
    if (piece !== null && piece.kind.movement === 'blocked') {
      return null;
    }
    return { diagonal: false, opens: piece !== null && piece.kind.opensAs !== null ? edge : null };
  }
  // The corner the two Tiles share, as a point of the grid, and the four Edges that meet there.
  const cornerX = Math.max(from.x, to.x);
  const cornerY = Math.max(from.y, to.y);
  const edges: EdgePosition[] = [
    { line: 'north', x: cornerX - 1, y: cornerY },
    { line: 'north', x: cornerX, y: cornerY },
    { line: 'west', x: cornerX, y: cornerY - 1 },
    { line: 'west', x: cornerX, y: cornerY },
  ];
  if (edges.some((edge) => edgePieceOn(map, edge) !== null)) {
    return null;
  }
  const others: TilePosition[] = [
    { x: from.x, y: to.y },
    { x: to.x, y: from.y },
  ];
  if (others.some((tile) => tileObjectAt(map, tile) !== null)) {
    return null;
  }
  return { diagonal: true, opens: null };
}

/**
 * TCOMBAT, Step: the Step of a Step type from a Tile to one of the eight Tiles around it, as far as the ground
 * decides it, with its time as `plainStepTimes` gives it, or null when the ground does not allow it; see
 * `allowedStep`.
 */
export function groundStep(
  map: Layout,
  from: TilePosition,
  to: TilePosition,
  rules: StepRules,
  stepType: StepType,
): GroundStep | null {
  const step = allowedStep(map, from, to);
  if (step === null) {
    return null;
  }
  const { straight, diagonal, door } = plainStepTimes(rules, stepType);
  return {
    time: (step.diagonal ? diagonal : straight) + (step.opens === null ? 0 : door),
    opens: step.opens,
  };
}
