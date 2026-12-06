/**
 * TCOMBAT, Course of a Tactical combat: the state of a Tactical combat. It is one JSON value that holds everything
 * the rules of TCOMBAT and TAI read: the Combat map, the values of TacticalCombatParameters and TacticalAiParameters
 * at the start, the seed, the time, each Combatant with its values of Combat, its Weapon handling, the Tactical action
 * it is making, its Tactical order and its Stance, each Tactical input with its time, and the Tactical log. The next
 * state follows from the state, the values of Combat of the Game build, and the next Tactical input, so nothing here
 * keeps anything: the caller holds the state and hands it back.
 *
 * Every time is held in hundredths of a Time Unit, as a Decimal quantity is, and is a whole number of Ticks. The time
 * of a Tactical combat is counted from 0 at Begin.
 */
import type {
  AgentParametersGdr,
  CombatParametersGdr,
  TacticalAiParametersGdr,
  TacticalCombatParametersGdr,
} from '../../../gdr/index.ts';
import { isPermittedSeed } from '../../../kernel/index.ts';
import type { CombatOutcome } from '../../state/types.ts';
import { effectiveSkill } from '../agents/agents.ts';
import { damageBounds, meetsIncapacitationCondition, type CombatantState } from '../combat/combat.ts';
import { FACINGS, type Facing } from './geometry.ts';
import {
  SIDES,
  combatMapOfValue,
  hasTile,
  type CombatMap,
  type EdgePosition,
  type Side,
  type TilePosition,
} from './map.ts';
import { STEP_TYPES, type StepRules, type StepType, type StepTypeTimes } from './movement.ts';
import {
  EXACT,
  SHOT_TYPES,
  TICK,
  TIME_UNIT,
  floorDiv,
  shotCycle,
  type ShotHandling,
  type ShotRules,
  type ShotType,
  type WeaponHandling,
} from './shots.ts';

/** The version of the shape of a Tactical combat state as a JSON value. */
export const TACTICAL_COMBAT_FORMAT = 6;

/** The values of Combat of the Game build that a Tactical combat reads. */
export interface TacticalBuild {
  readonly combatParameters: CombatParametersGdr;
  readonly agentParameters: AgentParametersGdr;
}

/**
 * TCOMBAT, TacticalCombatParameters: the values a Tactical combat started with, each in hundredths: a time in Time
 * Units, or a factor.
 */
export interface TacticalRules extends StepRules, ShotRules {
  /** The time of a Rotation. */
  readonly rotationTime: number;
  /** TCOMBAT, Glossary, Moving: how long after a Step a Combatant is still Moving. */
  readonly settleTime: number;
  /** TCOMBAT, End of a Tactical combat: the time at which a Tactical combat ends whatever its state. */
  readonly timeLimit: number;
}

/**
 * TAI, TacticalAiParameters: the values the Tactical AI of a Tactical combat started with. Each is in hundredths, a
 * time in Time Units or a weight or factor, but for `holdRadius` and `boundingOverwatchDistance`, each a whole number of
 * Tiles, and `focusBonus`, a whole number of percent.
 */
export interface TacticalAiRules {
  readonly reactionDelay: number;
  readonly unseenReactionDelay: number;
  readonly rethinkTime: number;
  readonly reachTime: number;
  readonly holdRadius: number;
  readonly boundingOverwatchDistance: number;
  readonly boundReach: number;
  readonly boundPause: number;
  readonly commitmentMargin: number;
  readonly fallBackHealthFraction: number;
  readonly caution: number;
  readonly woundedCaution: number;
  readonly advanceCaution: number;
  readonly holdPositionCaution: number;
  readonly fallBackCaution: number;
  readonly travelWeight: number;
  readonly routeExposureWeight: number;
  readonly pullWeight: number;
  readonly spacingPenalty: number;
  readonly spacingDistance: number;
  readonly shelterBonus: number;
  readonly shelterReach: number;
  readonly focusBonus: number;
}

/** TAI, Glossary: the Stances. */
export type Stance = 'advance' | 'holdPosition' | 'fallBack';

export const STANCES: readonly Stance[] = ['advance', 'holdPosition', 'fallBack'];

/** The Stances as the Glossary names them. */
export const STANCE_NAMES: Readonly<Record<Stance, string>> = {
  advance: 'Advance',
  holdPosition: 'Hold position',
  fallBack: 'Fall back',
};

/** TAI, Glossary: the Tasks. */
export type Task = 'advancing' | 'bounding' | 'overwatching' | 'holding' | 'fallingBack';

export const TASKS: readonly Task[] = ['advancing', 'bounding', 'overwatching', 'holding', 'fallingBack'];

/** The Tasks as the Glossary names them. */
export const TASK_NAMES: Readonly<Record<Task, string>> = {
  advancing: 'Advancing',
  bounding: 'Bounding',
  overwatching: 'Overwatching',
  holding: 'Holding',
  fallingBack: 'Falling back',
};

/** TAI, Glossary: a Fire team of a side, by its place: 0 for the first and 1 for the second. */
export type FireTeam = 0 | 1;

/** TAI, Tactician of a side: what the Tactician of a side has settled. */
export interface TacticalTactician {
  /** TAI, Pathfinder: the Pathfinder of the side, by its id; null while the side has none. */
  readonly pathfinder: string | null;
  /** TAI, Bounding overwatch: the Fire team that makes the Bound; null until the side is in Bounding overwatch. */
  readonly bounding: FireTeam | null;
  /** When that Fire team started its Bound; 0 until the side is in Bounding overwatch. */
  readonly boundSince: number;
}

/** The Tactician of a side before the fight. */
export const NO_TACTICIAN: TacticalTactician = { pathfinder: null, bounding: null, boundSince: 0 };

/** Whether a Combatant is Able to fight, and what it is when it is not. */
export type TacticalCondition = 'ableToFight' | 'incapacitated' | 'dead';

/** Who gave a Combatant its Tactical order: the Tactical AI, or an Order input. */
export type TacticalSource = 'ai' | 'input';

/** When a Tactical action started and when it ends: it is under way from `started` until just before `ends`. */
interface ActionTimes {
  readonly started: number;
  readonly ends: number;
}

/**
 * TCOMBAT, Tactical actions: the Tactical action a Combatant is making. How far it has come at the time `time` is
 * (time − started) / (ends − started).
 */
export type TacticalAction =
  /**
   * The Combatant stands on its Tile until the Step ends, and goes to `to`. The Step is made by `stepType`, the Step
   * type of the Go to that started it, whatever Tactical order the Combatant is given before the Step ends. A Step
   * that opens a Door spends its first Ticks, until `doorOpensAt`, on opening it, and goes from then on.
   */
  | (ActionTimes & {
      readonly kind: 'step';
      readonly stepType: StepType;
      readonly to: TilePosition;
      readonly door: EdgePosition | null;
      readonly doorOpensAt: number | null;
    })
  /** 45° of a Rotation, to the Facing `to`. */
  | (ActionTimes & { readonly kind: 'rotation'; readonly to: Facing })
  | (ActionTimes & { readonly kind: 'raise' | 'lower' | 'recover' })
  | (ActionTimes & { readonly kind: 'aim' | 'fire'; readonly target: string; readonly shotType: ShotType });

export type TacticalActionKind = TacticalAction['kind'];

/** The Tactical actions as the Glossary names them. */
export const TACTICAL_ACTION_NAMES: Readonly<Record<TacticalActionKind, string>> = {
  step: 'Step',
  rotation: 'Rotation',
  raise: 'Raise',
  aim: 'Aim',
  fire: 'Fire',
  recover: 'Recover',
  lower: 'Lower',
};

/** TCOMBAT, Tactical orders: a Tactical order as whoever gives it names it. */
export type TacticalOrderRequest =
  | { readonly kind: 'goTo'; readonly tile: TilePosition; readonly stepType: StepType }
  | { readonly kind: 'shoot'; readonly target: string; readonly shotType: ShotType }
  | { readonly kind: 'face'; readonly facing: Facing };

/** TCOMBAT, Tactical orders: the Tactical order a Combatant carries out, who gave it, and how far it has come. */
export type TacticalOrder = TacticalOrderRequest & {
  readonly by: TacticalSource;
  /** The time it was given at. */
  readonly given: number;
  /** Whether the Fire of a Shoot order has been made. */
  readonly fired: boolean;
};

export interface TacticalCombatant {
  /** The side and the place in its order, e.g. `agents-1` for the first Agent. */
  readonly id: string;
  readonly side: Side;
  readonly name: string;
  /** The identifier of its Weapon. */
  readonly weapon: string;
  /** TCOMBAT, Glossary: the Weapon handling of its Weapon. */
  readonly handling: WeaponHandling;
  /** Its base skill, in hundredths. */
  readonly skillHundredths: number;
  /** Its current health, in hundredths of a health point. */
  readonly healthHundredths: number;
  /** Its effective max health. */
  readonly maxHealth: number;
  /** Its Exact exhaustion, in hundredths; nothing in a Tactical combat changes it. */
  readonly exhaustionHundredths: number;
  /** Its effective weapon damage. */
  readonly weaponDamage: number;
  /** Its effective armor. */
  readonly armor: number;
  /** Its current armor, which starts at the effective armor and only falls. */
  readonly currentArmor: number;
  /** AGENT, Effective skill, of its values as they stand. It follows from them. */
  readonly effectiveSkill: number;
  /** Dead at a current health of 0, Incapacitated by the Incapacitation condition of Combat. It follows too. */
  readonly condition: TacticalCondition;
  /** The least and the greatest damage outcome of a hit by it. They follow from its effective weapon damage. */
  readonly leastDamage: number;
  readonly greatestDamage: number;
  /** The Tile it stands on. During a Step that is the Tile it leaves. */
  readonly tile: TilePosition;
  readonly facing: Facing;
  /** Whether its weapon is raised; otherwise it is lowered. */
  readonly raised: boolean;
  /** The Tactical action it is making; null while it waits. */
  readonly action: TacticalAction | null;
  /** TCOMBAT, Glossary, Moving: it is Moving while the time is less than this. */
  readonly movingUntil: number;
  /**
   * The Tile its last Step left and the time at which that Step took effect, to which the Tactical AI does not send
   * it straight back; null before its first Step and once its Task changed.
   */
  readonly left: { readonly tile: TilePosition; readonly at: number } | null;
  /** The target of its last completed Aim, while its weapon has stayed raised since; null otherwise. */
  readonly aimedAt: string | null;
  readonly order: TacticalOrder | null;
  /** TAI, Glossary: the Stance it has. */
  readonly stance: Stance;
  /** The Stance a Set Stance input gave it; null while its Stance is left to the Tactical AI. */
  readonly stanceChoice: Stance | null;
  /** TAI, Glossary: the Task it has. */
  readonly task: Task;
  /**
   * The Tile it stood on when it last came to have its Task, near which Holding keeps it. A change among Advancing,
   * Bounding, and Overwatching leaves it.
   */
  readonly taskTile: TilePosition;
  /** TAI, Fire teams: the Fire team it belongs to. */
  readonly fireTeam: FireTeam;
  /**
   * TAI, Bounding overwatch: the Tile on which it stood when the Bound started, while it has not made its move of the Bound;
   * null otherwise.
   */
  readonly boundFrom: TilePosition | null;
  /**
   * TAI, Decisions: the time of its last decision, and the time at which a decision falls due before `rethink_time`
   * after that; null when none does.
   */
  readonly ai: { readonly decided: number; readonly decideAt: number | null };
}

/** TCOMBAT, Tactical inputs, and TAI, Combatants the Tactical AI decides for: a Tactical input. */
export type TacticalInput =
  /** Place: puts a Combatant on a Tile of the Starting area of its side, with a Facing. */
  | {
      readonly kind: 'place';
      readonly combatant: string;
      readonly tile: TilePosition;
      readonly facing: Facing;
    }
  /** Begin: ends Placement and starts the fight. */
  | { readonly kind: 'begin' }
  /** Order: gives a Combatant a Tactical order, or with null takes from it the one it has. */
  | { readonly kind: 'order'; readonly combatant: string; readonly order: TacticalOrderRequest | null }
  | { readonly kind: 'startRetreat' }
  | { readonly kind: 'cancelRetreat' }
  /** Set Stance: for one Combatant, or for every Combatant of a side; null leaves the Stance to the Tactical AI. */
  | { readonly kind: 'setStance'; readonly combatant: string; readonly stance: Stance | null }
  | { readonly kind: 'setStance'; readonly side: Side; readonly stance: Stance | null }
  /** Set Tactical AI: turns the Tactical AI of a side on or off. */
  | { readonly kind: 'setTacticalAi'; readonly side: Side; readonly on: boolean };

/** A Tactical input made after Placement, with the time it was made at. */
export interface TacticalInputRecord {
  readonly time: number;
  readonly input: TacticalInput;
}

/** TCOMBAT, Tactical log: what the entry of a Fire holds. */
export interface TacticalShotRecord {
  readonly shooter: string;
  readonly target: string;
  readonly shotType: ShotType;
  /** The Tiles the shooter and the target stood on. */
  readonly from: TilePosition;
  readonly to: TilePosition;
  /** The Hit chance, in thousandths. */
  readonly hitChance: number;
  /** The Hit roll, in thousandths: below the Hit chance for a hit, and at least it for a miss. */
  readonly hitRoll: number;
  readonly hit: boolean;
  /** The damage outcome, null for a miss. */
  readonly damage: number | null;
  readonly armorRemoved: number;
  readonly healthRemovedHundredths: number;
  /** What the shot left the target. */
  readonly left: TacticalCondition;
  /** Whether the target stopped being Able to fight by this shot. */
  readonly fell: boolean;
}

/** TCOMBAT, Tactical log, and TAI, Combatants the Tactical AI decides for: one entry, with its time. */
export type TacticalLogEntry =
  | ({ readonly time: number; readonly kind: 'fire' } & TacticalShotRecord)
  /** A Tactical input from Begin on. */
  | { readonly time: number; readonly kind: 'input'; readonly input: TacticalInput }
  /** A change of the Task of a Combatant to or from Falling back that no Set Stance input made. */
  | { readonly time: number; readonly kind: 'task'; readonly combatant: string; readonly task: Task }
  /** The retreat that the Tactical AI started. */
  | { readonly time: number; readonly kind: 'retreat' }
  | { readonly time: number; readonly kind: 'end'; readonly outcome: CombatOutcome };

export interface TacticalCombatState {
  readonly format: typeof TACTICAL_COMBAT_FORMAT;
  /** The Combat map as it was at the start: a Door on it that is an Open Door is listed in `openDoors`. */
  readonly map: CombatMap;
  readonly rules: TacticalRules;
  readonly ai: TacticalAiRules;
  /** TCOMBAT, Tactical log, Seed: what every random outcome derives from. */
  readonly seed: string;
  /** How far the Tactical combat has come: Placement, the fight after Begin, or its end. */
  readonly stage: 'placement' | 'fight' | 'ended';
  /** The time, counted from 0 at Begin. After the end, the time it ended at. */
  readonly time: number;
  /** TCOMBAT, Glossary: the Edges of the Open Doors, in the order they were opened. */
  readonly openDoors: readonly EdgePosition[];
  /** The Combatants of the Agents' side in their order, then those of the Enemies' side in theirs. */
  readonly combatants: readonly TacticalCombatant[];
  /** The Combatants as Begin found them, from which the Tactical combat plays again; null during Placement. */
  readonly begun: readonly TacticalCombatant[] | null;
  /** Whether the Tactical AI of each side is on. */
  readonly aiOn: Readonly<Record<Side, boolean>>;
  /** TAI, Tactician of a side: what the Tactician of each side has settled. */
  readonly tacticians: Readonly<Record<Side, TacticalTactician>>;
  /** TCOMBAT, End of a Tactical combat: whether the Agents' side is retreating. */
  readonly retreating: boolean;
  /** TAI, Retreat of the Agents' side: whether the Tactical AI may still start a retreat. */
  readonly aiMayRetreat: boolean;
  /** The Combat rating the Agents' side had at Begin; 0 during Placement. */
  readonly startRating: number;
  /** The number of shots made, from which the random outcomes of the next derive. */
  readonly shots: number;
  /** The Tactical inputs made after Placement, in order. */
  readonly inputs: readonly TacticalInputRecord[];
  /** TCOMBAT, End of a Tactical combat: the Combat outcome it ended with; null until then. */
  readonly outcome: CombatOutcome | null;
  readonly log: readonly TacticalLogEntry[];
}

/** TCOMBAT, Combatants: one Combatant as whoever starts a Tactical combat supplies it. */
export interface TacticalCombatantSetup {
  readonly name: string;
  /** The explicit values of a Combatant of a Detached Combat (COMBAT, Detached Combat). */
  readonly baseSkill: number;
  readonly currentHealth: number;
  readonly effectiveMaxHealth: number;
  readonly exhaustion: number;
  readonly effectiveWeaponDamage: number;
  readonly effectiveArmor?: number;
  /** The identifier of its Weapon, which must have a Weapon handling. */
  readonly weapon: string;
}

export interface TacticalCombatSetup {
  readonly map: CombatMap;
  readonly agents: readonly TacticalCombatantSetup[];
  readonly enemies: readonly TacticalCombatantSetup[];
  /** A permitted Campaign seed. */
  readonly seed: string;
}

/** The values of TacticalCombatParameters as a state holds them. */
export function tacticalRulesOf(parameters: TacticalCombatParametersGdr): TacticalRules {
  const stepTypeOf = (times: StepTypeTimes): StepTypeTimes => ({
    stepTime: times.stepTime,
    diagonalStepTime: times.diagonalStepTime,
  });
  return {
    cautiousStep: stepTypeOf(parameters.cautiousStep),
    standardStep: stepTypeOf(parameters.standardStep),
    sprintStep: stepTypeOf(parameters.sprintStep),
    doorOpeningTime: parameters.doorOpeningTime,
    rotationTime: parameters.rotationTime,
    settleTime: parameters.settleTime,
    timeLimit: parameters.timeLimit,
    distancePenalty: parameters.distancePenalty,
    halfCover: parameters.halfCover,
    fullCover: parameters.fullCover,
    adjacentCoverFactor: parameters.adjacentCoverFactor,
    unseenAttackerFactor: parameters.unseenAttackerFactor,
    movingShooterFactor: parameters.movingShooterFactor,
    movingTargetFactor: parameters.movingTargetFactor,
  };
}

/** The values of TacticalAiParameters as a state holds them. */
export function tacticalAiRulesOf(parameters: TacticalAiParametersGdr): TacticalAiRules {
  return {
    reactionDelay: parameters.reactionDelay,
    unseenReactionDelay: parameters.unseenReactionDelay,
    rethinkTime: parameters.rethinkTime,
    reachTime: parameters.reachTime,
    holdRadius: parameters.holdRadius,
    boundingOverwatchDistance: parameters.boundingOverwatchDistance,
    boundReach: parameters.boundReach,
    boundPause: parameters.boundPause,
    commitmentMargin: parameters.commitmentMargin,
    fallBackHealthFraction: parameters.fallBackHealthFraction,
    caution: parameters.caution,
    woundedCaution: parameters.woundedCaution,
    advanceCaution: parameters.advanceCaution,
    holdPositionCaution: parameters.holdPositionCaution,
    fallBackCaution: parameters.fallBackCaution,
    travelWeight: parameters.travelWeight,
    routeExposureWeight: parameters.routeExposureWeight,
    pullWeight: parameters.pullWeight,
    spacingPenalty: parameters.spacingPenalty,
    spacingDistance: parameters.spacingDistance,
    shelterBonus: parameters.shelterBonus,
    shelterReach: parameters.shelterReach,
    focusBonus: parameters.focusBonus,
  };
}

/** The values of a Combatant as the rules of Combat read them. */
export function combatValuesOf(
  combatant: Pick<
    TacticalCombatant,
    'skillHundredths' | 'healthHundredths' | 'maxHealth' | 'exhaustionHundredths' | 'weaponDamage' | 'armor'
  >,
): CombatantState {
  return {
    skillHundredths: combatant.skillHundredths,
    currentHealthHundredths: combatant.healthHundredths,
    maxHealth: combatant.maxHealth,
    exactExhaustionHundredths: combatant.exhaustionHundredths,
    weaponDamage: combatant.weaponDamage,
    armor: combatant.armor,
  };
}

/** What follows from the values of a Combatant: its effective skill, its condition, and its damage outcomes. */
export function derivedValues(
  values: CombatantState,
  build: TacticalBuild,
): Pick<TacticalCombatant, 'effectiveSkill' | 'condition' | 'leastDamage' | 'greatestDamage'> {
  const bounds = damageBounds(values.weaponDamage, build.combatParameters);
  return {
    effectiveSkill: effectiveSkill(values, build.agentParameters),
    // TCOMBAT, Combatants: dead at a current health of 0, Incapacitated by the Incapacitation condition of Combat.
    // Neither is ever undone, because in a Tactical combat the current health only falls and nothing else changes.
    condition:
      values.currentHealthHundredths === 0
        ? 'dead'
        : meetsIncapacitationCondition(values, build.combatParameters, build.agentParameters)
          ? 'incapacitated'
          : 'ableToFight',
    leastDamage: bounds.lo,
    greatestDamage: bounds.hi,
  };
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isWhole = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;

export const isFacing = (value: unknown): value is Facing => FACINGS.includes(value as Facing);

export const isSide = (value: unknown): value is Side => SIDES.includes(value as Side);

export const isShotType = (value: unknown): value is ShotType => SHOT_TYPES.includes(value as ShotType);

export const isStepType = (value: unknown): value is StepType => STEP_TYPES.includes(value as StepType);

export const isStance = (value: unknown): value is Stance => STANCES.includes(value as Stance);

export const isTask = (value: unknown): value is Task => TASKS.includes(value as Task);

const OUTCOMES: readonly CombatOutcome[] = ['Won', 'Wiped', 'Retreated'];

/** The greatest time a state holds, so that no sum of times leaves the whole numbers. */
const TIME_MAX = 1_000_000_000;

/** The greatest time of one Tactical action, so that the time of no Path leaves the whole numbers a search holds. */
const SPAN_MAX = 10_000;

/** TCOMBAT, Time: a time, a whole number of Ticks from `min` to `max`. */
export const isTime = (value: unknown, min: number, max = TIME_MAX): value is number =>
  isWhole(value, min, max) && value % TICK === 0;

/** A Tile of the Combat map a value names, or null. */
export function tileOf(value: unknown, map: CombatMap): TilePosition | null {
  if (!isRecord(value) || !isWhole(value['x'], 0) || !isWhole(value['y'], 0)) {
    return null;
  }
  const tile = { x: value['x'], y: value['y'] };
  return hasTile(map, tile) ? tile : null;
}

function edgeOfValue(value: unknown): EdgePosition | null {
  if (
    !isRecord(value) ||
    (value['line'] !== 'north' && value['line'] !== 'west') ||
    !isWhole(value['x'], 0) ||
    !isWhole(value['y'], 0)
  ) {
    return null;
  }
  return { line: value['line'], x: value['x'], y: value['y'] };
}

/**
 * TCOMBAT, TacticalCombatParameters, Step type: the times of the Steps of one Step type a value holds, or null. A
 * Step that lasts no time would let a Combatant act without end in one Tick.
 */
function stepTypeTimesOf(value: unknown): StepTypeTimes | null {
  if (!isRecord(value)) {
    return null;
  }
  const { stepTime, diagonalStepTime } = value;
  return isTime(stepTime, TICK, SPAN_MAX) && isTime(diagonalStepTime, stepTime, SPAN_MAX)
    ? { stepTime, diagonalStepTime }
    : null;
}

function rulesOf(value: unknown): TacticalRules | null {
  if (!isRecord(value)) {
    return null;
  }
  const cautiousStep = stepTypeTimesOf(value['cautiousStep']);
  const standardStep = stepTypeTimesOf(value['standardStep']);
  const sprintStep = stepTypeTimesOf(value['sprintStep']);
  const { doorOpeningTime, rotationTime, settleTime, timeLimit } = value;
  const { distancePenalty, halfCover, fullCover, adjacentCoverFactor, unseenAttackerFactor } = value;
  const { movingShooterFactor, movingTargetFactor } = value;
  // Each value is bounded as TacticalCombatParameters bounds it, and so that no product leaves the whole numbers a
  // rule is computed in. A Rotation that lasts no time would let a Combatant act without end in one Tick.
  if (
    cautiousStep === null ||
    standardStep === null ||
    sprintStep === null ||
    // Each time of the Standard step is at most that of the Cautious step and at least that of the Sprint step.
    standardStep.stepTime > cautiousStep.stepTime ||
    standardStep.stepTime < sprintStep.stepTime ||
    standardStep.diagonalStepTime > cautiousStep.diagonalStepTime ||
    standardStep.diagonalStepTime < sprintStep.diagonalStepTime ||
    !isTime(doorOpeningTime, 0, SPAN_MAX) ||
    !isTime(rotationTime, TICK, SPAN_MAX) ||
    !isTime(settleTime, 0, SPAN_MAX) ||
    !isTime(timeLimit, TICK) ||
    !isWhole(distancePenalty, 0, 1_000_000) ||
    !isWhole(halfCover, 0, 100) ||
    !isWhole(fullCover, halfCover, 100) ||
    !isWhole(adjacentCoverFactor, 100, 1000) ||
    !isWhole(unseenAttackerFactor, 100, 1000) ||
    !isWhole(movingShooterFactor, 0, 100) ||
    !isWhole(movingTargetFactor, 0, 100)
  ) {
    return null;
  }
  return {
    cautiousStep,
    standardStep,
    sprintStep,
    doorOpeningTime,
    rotationTime,
    settleTime,
    timeLimit,
    distancePenalty,
    halfCover,
    fullCover,
    adjacentCoverFactor,
    unseenAttackerFactor,
    movingShooterFactor,
    movingTargetFactor,
  };
}

const AI_WEIGHTS = [
  'commitmentMargin',
  'caution',
  'woundedCaution',
  'advanceCaution',
  'holdPositionCaution',
  'fallBackCaution',
  'travelWeight',
  'routeExposureWeight',
  'pullWeight',
  'spacingPenalty',
  'shelterBonus',
] as const;

function aiRulesOf(value: unknown): TacticalAiRules | null {
  if (!isRecord(value)) {
    return null;
  }
  const { reactionDelay, unseenReactionDelay, rethinkTime, reachTime, holdRadius } = value;
  const { fallBackHealthFraction, focusBonus, boundingOverwatchDistance, boundReach, boundPause } = value;
  const { spacingDistance, shelterReach } = value;
  if (
    // A Combatant that decided again in no time would decide without end in one Tick.
    !isTime(reactionDelay, TICK, 100_000) ||
    !isTime(unseenReactionDelay, reactionDelay, 100_000) ||
    !isTime(rethinkTime, TICK, 100_000) ||
    !isTime(reachTime, TICK, 100_000) ||
    !isWhole(holdRadius, 0, 1000) ||
    !isWhole(boundingOverwatchDistance, 0, 1000) ||
    !isTime(boundReach, TICK, 100_000) ||
    // With no pause a side would have a Fire team start its Bound in every Tick.
    !isTime(boundPause, TICK, 100_000) ||
    !isWhole(spacingDistance, 1, 1000) ||
    !isTime(shelterReach, TICK, 100_000) ||
    !isWhole(fallBackHealthFraction, 0, 100) ||
    !isWhole(focusBonus, 0, 10_000) ||
    !AI_WEIGHTS.every((name) => isWhole(value[name], 0, 10_000))
  ) {
    return null;
  }
  return {
    reactionDelay,
    unseenReactionDelay,
    rethinkTime,
    reachTime,
    holdRadius,
    boundingOverwatchDistance,
    boundReach,
    boundPause,
    spacingDistance,
    shelterReach,
    fallBackHealthFraction,
    focusBonus,
    ...(Object.fromEntries(AI_WEIGHTS.map((name) => [name, value[name]])) as Record<
      (typeof AI_WEIGHTS)[number],
      number
    >),
  };
}

function shotHandlingOfValue(value: unknown): ShotHandling | null {
  if (
    !isRecord(value) ||
    !isTime(value['aim'], TICK, SPAN_MAX) ||
    !isTime(value['aimAgain'], TICK, value['aim']) ||
    !isWhole(value['accuracy'], 1, 500) ||
    !isWhole(value['range'], 1, 100_000)
  ) {
    return null;
  }
  return {
    aim: value['aim'],
    aimAgain: value['aimAgain'],
    accuracy: value['accuracy'],
    range: value['range'],
  };
}

function handlingOfValue(value: unknown): WeaponHandling | null {
  if (!isRecord(value)) {
    return null;
  }
  const { weapon, raise, lower, recover, aimedShot } = value;
  const standardShot = shotHandlingOfValue(value['standardShot']);
  const aimed = aimedShot === null ? null : shotHandlingOfValue(aimedShot);
  if (
    typeof weapon !== 'string' ||
    !isTime(raise, TICK, SPAN_MAX) ||
    !isTime(lower, TICK, SPAN_MAX) ||
    !isTime(recover, TICK, SPAN_MAX) ||
    standardShot === null ||
    (aimedShot !== null && aimed === null)
  ) {
    return null;
  }
  return { weapon, raise, lower, recover, standardShot, aimedShot: aimed };
}

function actionOfValue(value: unknown, map: CombatMap): TacticalAction | null {
  if (!isRecord(value)) {
    return null;
  }
  const { kind, started, ends } = value;
  if (!isTime(started, 0) || !isTime(ends, started + TICK)) {
    return null;
  }
  switch (kind) {
    case 'step': {
      const to = tileOf(value['to'], map);
      const door = value['door'] === null ? null : edgeOfValue(value['door']);
      const { stepType, doorOpensAt } = value;
      if (
        !isStepType(stepType) ||
        to === null ||
        (value['door'] !== null && door === null) ||
        (door === null ? doorOpensAt !== null : !isTime(doorOpensAt, started, ends))
      ) {
        return null;
      }
      return {
        kind,
        started,
        ends,
        stepType,
        to,
        door,
        doorOpensAt: door === null ? null : (doorOpensAt as number),
      };
    }
    case 'rotation':
      return isFacing(value['to']) ? { kind, started, ends, to: value['to'] } : null;
    case 'raise':
    case 'lower':
    case 'recover':
      return { kind, started, ends };
    case 'aim':
    case 'fire': {
      const { target, shotType } = value;
      return typeof target === 'string' && isShotType(shotType)
        ? { kind, started, ends, target, shotType }
        : null;
    }
    default:
      return null;
  }
}

/** A Tactical order as whoever gives it names it, or null when the value names none. */
export function orderRequestOf(value: unknown, map: CombatMap): TacticalOrderRequest | null {
  if (!isRecord(value)) {
    return null;
  }
  switch (value['kind']) {
    case 'goTo': {
      const tile = tileOf(value['tile'], map);
      const { stepType } = value;
      return tile === null || !isStepType(stepType) ? null : { kind: 'goTo', tile, stepType };
    }
    case 'shoot': {
      const { target, shotType } = value;
      return typeof target === 'string' && isShotType(shotType) ? { kind: 'shoot', target, shotType } : null;
    }
    case 'face':
      return isFacing(value['facing']) ? { kind: 'face', facing: value['facing'] } : null;
    default:
      return null;
  }
}

function orderOfValue(value: unknown, map: CombatMap): TacticalOrder | null {
  const request = orderRequestOf(value, map);
  if (request === null || !isRecord(value)) {
    return null;
  }
  const { by, given, fired } = value;
  if ((by !== 'ai' && by !== 'input') || !isTime(given, 0) || typeof fired !== 'boolean') {
    return null;
  }
  return { ...request, by, given, fired };
}

function combatantOfValue(entry: unknown, map: CombatMap, build: TacticalBuild): TacticalCombatant | null {
  if (!isRecord(entry)) {
    return null;
  }
  const tile = tileOf(entry['tile'], map);
  const taskTile = tileOf(entry['taskTile'], map);
  const handling = handlingOfValue(entry['handling']);
  const action = entry['action'] === null ? null : actionOfValue(entry['action'], map);
  const order = entry['order'] === null ? null : orderOfValue(entry['order'], map);
  const leftValue = entry['left'];
  const leftTile = isRecord(leftValue) ? tileOf(leftValue['tile'], map) : null;
  const left =
    isRecord(leftValue) && leftTile !== null && isTime(leftValue['at'], 0)
      ? { tile: leftTile, at: leftValue['at'] }
      : null;
  const { id, side, name, weapon, facing, raised, movingUntil, aimedAt, stance, stanceChoice, task, ai } =
    entry;
  const { skillHundredths, healthHundredths, maxHealth, exhaustionHundredths, weaponDamage, armor } = entry;
  const { currentArmor, fireTeam } = entry;
  const boundFrom = entry['boundFrom'] === null ? null : tileOf(entry['boundFrom'], map);
  if (
    tile === null ||
    taskTile === null ||
    (fireTeam !== 0 && fireTeam !== 1) ||
    (entry['boundFrom'] !== null && boundFrom === null) ||
    handling === null ||
    (entry['action'] !== null && action === null) ||
    (entry['order'] !== null && order === null) ||
    (leftValue !== null && left === null) ||
    typeof id !== 'string' ||
    typeof name !== 'string' ||
    typeof weapon !== 'string' ||
    !isSide(side) ||
    !isFacing(facing) ||
    typeof raised !== 'boolean' ||
    !isTime(movingUntil, 0) ||
    (aimedAt !== null && typeof aimedAt !== 'string') ||
    !isStance(stance) ||
    !isTask(task) ||
    (stanceChoice !== null && !isStance(stanceChoice)) ||
    !isRecord(ai) ||
    !isTime(ai['decided'], 0) ||
    (ai['decideAt'] !== null && !isTime(ai['decideAt'], 0)) ||
    !isWhole(skillHundredths, 0, 1_000_000_000) ||
    !isWhole(maxHealth, 1, 1_000_000_000) ||
    !isWhole(healthHundredths, 0, maxHealth * 100) ||
    !isWhole(exhaustionHundredths, 0, 1_000_000_000) ||
    !isWhole(weaponDamage, 1, 1_000_000_000) ||
    !isWhole(armor, 0, 1_000_000_000) ||
    !isWhole(currentArmor, 0, armor)
  ) {
    return null;
  }
  const values = { skillHundredths, healthHundredths, maxHealth, exhaustionHundredths, weaponDamage, armor };
  return {
    id,
    side,
    name,
    weapon,
    handling,
    ...values,
    currentArmor,
    ...derivedValues(combatValuesOf(values), build),
    tile,
    facing,
    raised,
    action,
    movingUntil,
    left,
    aimedAt,
    order,
    stance,
    stanceChoice,
    task,
    taskTile,
    fireTeam,
    boundFrom,
    ai: { decided: ai['decided'], decideAt: ai['decideAt'] },
  };
}

/** What the Tactician of a side has settled, as a value holds it, or null. */
function tacticianOfValue(value: unknown): TacticalTactician | null {
  if (!isRecord(value)) {
    return null;
  }
  const { pathfinder, bounding, boundSince } = value;
  if (
    (pathfinder !== null && typeof pathfinder !== 'string') ||
    (bounding !== null && bounding !== 0 && bounding !== 1) ||
    !isTime(boundSince, 0)
  ) {
    return null;
  }
  return { pathfinder, bounding, boundSince };
}

function combatantsOfValue(value: unknown, map: CombatMap, build: TacticalBuild): TacticalCombatant[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const list: TacticalCombatant[] = [];
  const ids = new Set<string>();
  const taken = new Set<number>();
  for (const entry of value as unknown[]) {
    const combatant = combatantOfValue(entry, map, build);
    if (combatant === null || ids.has(combatant.id)) {
      return null;
    }
    ids.add(combatant.id);
    // Combatants: a Tile holds at most one Combatant Able to fight.
    if (combatant.condition === 'ableToFight') {
      const place = combatant.tile.y * map.width + combatant.tile.x;
      if (taken.has(place)) {
        return null;
      }
      taken.add(place);
    }
    list.push(combatant);
  }
  return list;
}

/**
 * The entries of a list a value holds, each an object with a time, or null. The rules read no entry of the Tactical
 * log back, and a Tactical input is checked again when the Tactical combat is played again.
 */
function timedOf(value: unknown, property: string | null): unknown[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const entries = value as unknown[];
  const wellFormed = entries.every(
    (entry) =>
      isRecord(entry) &&
      isTime(entry['time'], 0) &&
      (property === null ? typeof entry['kind'] === 'string' : isRecord(entry[property])),
  );
  return wellFormed ? entries : null;
}

/**
 * The Tactical combat state a value handed to an operation is, or null when it is not one. It checks what the rules
 * rely on, e.g. that every Combatant stands on a Tile of the Combat map and no two that are Able to fight on one, so
 * that a state that passes can be acted on without a defect. What follows from other values, e.g. the effective skill
 * of a Combatant, is worked out again and not believed.
 */
export function tacticalCombatStateOf(value: unknown, build: TacticalBuild): TacticalCombatState | null {
  if (!isRecord(value) || value['format'] !== TACTICAL_COMBAT_FORMAT) {
    return null;
  }
  const map = combatMapOfValue(value['map']);
  const rules = rulesOf(value['rules']);
  const ai = aiRulesOf(value['ai']);
  const log = timedOf(value['log'], null) as TacticalLogEntry[] | null;
  const inputs = timedOf(value['inputs'], 'input') as TacticalInputRecord[] | null;
  const { seed, openDoors, stage, time, aiOn, retreating, aiMayRetreat, startRating, shots, outcome } = value;
  const tacticians = isRecord(value['tacticians']) ? value['tacticians'] : {};
  const agentsTactician = tacticianOfValue(tacticians['agents']);
  const enemiesTactician = tacticianOfValue(tacticians['enemies']);
  if (
    map === null ||
    rules === null ||
    ai === null ||
    log === null ||
    inputs === null ||
    agentsTactician === null ||
    enemiesTactician === null ||
    !isPermittedSeed(seed) ||
    !Array.isArray(openDoors) ||
    !isTime(time, 0) ||
    !isRecord(aiOn) ||
    typeof aiOn['agents'] !== 'boolean' ||
    typeof aiOn['enemies'] !== 'boolean' ||
    typeof retreating !== 'boolean' ||
    typeof aiMayRetreat !== 'boolean' ||
    !isWhole(startRating, 0) ||
    !isWhole(shots, 0)
  ) {
    return null;
  }
  const doors: EdgePosition[] = [];
  for (const door of openDoors as unknown[]) {
    const edge = edgeOfValue(door);
    if (edge === null) {
      return null;
    }
    doors.push(edge);
  }
  const combatants = combatantsOfValue(value['combatants'], map, build);
  const begun = value['begun'] === null ? null : combatantsOfValue(value['begun'], map, build);
  if (
    combatants === null ||
    (value['begun'] !== null && begun === null) ||
    !weighedExactly(ai, combatants) ||
    (begun !== null && !weighedExactly(ai, begun))
  ) {
    return null;
  }
  const placing = stage === 'placement' && time === 0 && begun === null && outcome === null;
  const fighting = stage === 'fight' && begun !== null && outcome === null;
  const ended = stage === 'ended' && begun !== null && OUTCOMES.includes(outcome as CombatOutcome);
  if (
    (!placing && !fighting && !ended) ||
    (begun !== null &&
      (begun.length !== combatants.length ||
        begun.some((combatant, place) => combatant.id !== combatants[place]?.id)))
  ) {
    return null;
  }
  return {
    format: TACTICAL_COMBAT_FORMAT,
    map,
    rules,
    ai,
    seed,
    stage: placing ? 'placement' : fighting ? 'fight' : 'ended',
    time,
    openDoors: doors,
    combatants,
    begun,
    aiOn: { agents: aiOn['agents'], enemies: aiOn['enemies'] },
    tacticians: { agents: agentsTactician, enemies: enemiesTactician },
    retreating,
    aiMayRetreat,
    startRating,
    shots,
    inputs,
    outcome: ended ? (outcome as CombatOutcome) : null,
    log,
  };
}

/**
 * TAI, Tile score: whether every Tile score of these Combatants is worked out in whole numbers a machine holds
 * exactly. It bounds the greatest Caution, the greatest Exposure a side can bring about, and with them the two
 * greatest products of a Tile score: Caution × Exposure, and the Exposure along a Path in Travel. It holds for every
 * value a Game build has, and fails only for Combatants far stronger or far more numerous than any of them, which a
 * Tactical combat therefore does not take.
 */
export function weighedExactly(
  ai: TacticalAiRules,
  combatants: readonly Pick<TacticalCombatant, 'side' | 'handling' | 'weaponDamage'>[],
): boolean {
  const taskFactor = Math.max(ai.advanceCaution, ai.holdPositionCaution, ai.fallBackCaution);
  // Caution is at most caution × (1 + wounded_caution) × Task factor, here in hundredths and rounded up.
  const caution = floorDiv(ai.caution * taskFactor * (100 + ai.woundedCaution), 10_000) + 1;
  return SIDES.every((side) => {
    // The Damage rates of a side together, each at the greatest Hit chance, in hundredths and rounded up.
    let rates = 0;
    for (const combatant of combatants) {
      if (combatant.side === side) {
        const { handling } = combatant;
        const cycle = Math.min(
          shotCycle(handling, handling.standardShot),
          handling.aimedShot === null ? Infinity : shotCycle(handling, handling.aimedShot),
        );
        rates += floorDiv(999 * combatant.weaponDamage, cycle) + 1;
      }
    }
    return caution * rates * Math.max(1, ai.routeExposureWeight) * ai.reachTime < EXACT / 4;
  });
}

/** TCOMBAT, Time: a time in whole Time Units, rounded down, e.g. 55 for 552 Ticks. */
export function timeUnitsOf(time: number): number {
  return Math.floor(time / TIME_UNIT);
}
