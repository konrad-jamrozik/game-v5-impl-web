/**
 * TCOMBAT, Course of a Tactical combat: the state of a Tactical combat. It is one JSON value that holds everything
 * the rules of TCOMBAT and TAI read: the Combat map, the values of TacticalCombatParameters and TacticalAiParameters
 * at the start, the seed, the time, each Combatant with its values of Combat, its Weapon handling, the Tactical action
 * it is making, its Tactical order and its Stance, each Tactical input with its time, and the Tactical log. The next
 * state follows from the state, the values of Combat of the Game build, and the next Tactical input, so nothing here
 * keeps anything: the caller holds the state and hands it back.
 *
 * Every time is a whole number of Ticks. The time of a Tactical combat is counted from 0 at Begin. A Spread and a point
 * at which a shot ended measure the ground, so they are held as the floating-point numbers they are.
 */
import type {
  AgentParametersGdr,
  CombatParametersGdr,
  TacticalAiParametersGdr,
  TacticalCombatParametersGdr,
} from '../../../gdr/index.ts';
import { deepEqual, deepFreezeWhole, isPermittedSeed } from '../../../kernel/index.ts';
import type { CombatOutcome } from '../../state/types.ts';
import { effectiveSkill } from '../agents/agents.ts';
import { damageBounds, meetsIncapacitationCondition, type CombatantState } from '../combat/combat.ts';
import { TILE_VOXELS, type VoxelPoint } from './bodies.ts';
import {
  BLAST_LOOKS,
  DELIVERIES,
  EXPLOSIVES_CARRIED_MAX,
  type BlastLook,
  type BrokenPiece,
  type BurningTile,
  type Delivery,
  type Explosive,
  type ExplosiveUnderWay,
} from './explosives.ts';
import { FACINGS, type Facing } from './geometry.ts';
import {
  DIRECTIONS,
  SIDES,
  combatMapOfValue,
  combatMapShapeProblems,
  edgePieceOn,
  hasEdge,
  hasTile,
  layoutOf,
  sameCombatMap,
  type CombatMap,
  type Direction,
  type EdgePosition,
  type Layout,
  type Side,
  type TilePosition,
} from './map.ts';
import { STEP_TYPES, type StepType, type StepTypeTimes } from './movement.ts';
import type { PieceCatalog } from './pieces.ts';
import {
  EXACT,
  SHOT_TYPES,
  TICK,
  TIME_UNIT,
  floorDiv,
  shotTime,
  type ShotRules,
  type ShotType,
  type ShotTypeValues,
  type WeaponHandling,
} from './shots.ts';

/** The version of the shape of a Tactical combat state as a JSON value. */
export const TACTICAL_COMBAT_FORMAT = 13;

/** The values of Combat of the Game build that a Tactical combat reads, and its kinds of Piece. */
export interface TacticalBuild {
  readonly combatParameters: CombatParametersGdr;
  readonly agentParameters: AgentParametersGdr;
  /** TCOMBAT, PieceKind and PieceMaterial: the kinds of Piece of the Game build, with the Voxels of each. */
  readonly pieces: PieceCatalog;
}

/**
 * TCOMBAT, TacticalCombatParameters: the values a Tactical combat started with: each time a whole number of Ticks, and
 * each factor and each angle in hundredths.
 */
export interface TacticalRules extends ShotRules {
  /** The time of a Rotation. */
  readonly rotationTime: number;
  /** The time of a Kneel, of a Stand up, and of a Lean out or a Lean back. */
  readonly kneelTime: number;
  readonly standUpTime: number;
  readonly leanTime: number;
  /** TCOMBAT, Burning Tiles: the time from one burn of a Combatant on a Burning Tile to the next. */
  readonly burnInterval: number;
  /** The damage outcome of a burn. */
  readonly burnDamage: number;
  /** How long a Tile burns before a Door on one of its Edges burns through. */
  readonly doorBurnTime: number;
  /** TCOMBAT, End of a Tactical combat: the time at which a Tactical combat ends whatever its state. */
  readonly timeLimit: number;
}

/**
 * TAI, TacticalAiParameters: the values the Tactical AI of a Tactical combat started with. Each time is a whole number
 * of Ticks, and each weight and factor is in hundredths, but for `holdRadius`, `boundingOverwatchDistance`, and
 * `spacingDistance`, each a whole number of Tiles, `focusBonus`, a whole number of percent, and `cautiousReach`, a
 * whole number of Steps. `bodyOffenceShare` is a share from 0 to 1, i.e. at most 100 hundredths, and `expectedBurns`
 * is a whole number of burns from 0 to 20. `pinnedBounds`, `leastExplosiveTokens`, and
 * `combatantsPerExplosiveToken` are whole numbers, `flankAngle` a whole number of degrees, `pinnedGain` is in
 * hundredths of a Tile, and `coverValue` in hundredths of health.
 */
export interface TacticalAiRules {
  readonly reactionDelay: number;
  readonly unseenReactionDelay: number;
  readonly rethinkTime: number;
  /** TAI, Decisions: the least time from the start of one decision of a side to the start of its next. */
  readonly decisionInterval: number;
  /** TAI, Decisions: the most Candidate Tiles that a decision weighs in one Tick, for each combatantsPerTilesPerTick. */
  readonly tilesPerTick: number;
  /** TAI, Decisions: how many Combatants of a side Able to fight, or part of them, give its decisions tilesPerTick. */
  readonly combatantsPerTilesPerTick: number;
  readonly reachTime: number;
  /** TAI, Candidate Tiles: the longest time of a Path to a Tile that is weighed wherever it lies. */
  readonly fineReachTime: number;
  /** TAI, Fire teams: the most Combatants of a Fire team. */
  readonly fireTeamSize: number;
  /** TAI, Candidate Tiles: the greatest distance, in Tiles, from the Tile of its Team leader of a Tile that another Combatant of a Fire team weighs. */
  readonly teamRadius: number;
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
  /** TAI, Concealed way: how much more a Step counts for each opponent that would see the Tile it goes to. */
  readonly seenStepWeight: number;
  readonly spacingPenalty: number;
  readonly spacingDistance: number;
  readonly shelterBonus: number;
  readonly shelterReach: number;
  /** TAI, Sheltered Tiles: the least Field of fire of a Sheltered Tile, in hundredths. */
  readonly shelterFieldOfFire: number;
  /** TAI, Field of fire: the greatest distance of an Approach Tile from its Tile, a whole number of Tiles. */
  readonly approachDistance: number;
  /** TAI, Tile score: what a Field of fire of 1 adds to a Tile score, in hundredths. */
  readonly fieldOfFireWeight: number;
  /** TAI, Offence and Exposure: how many Tiles nearer an opponent counts a Damage rate a few Tiles on from. */
  readonly foresightDistance: number;
  /** TAI, Offence and Exposure: how much a Damage rate a few Tiles on weighs, in hundredths. */
  readonly foresightWeight: number;
  /** TAI, Candidate Tiles: how much greater the way left from a Sheltered Tile of a move of the Bound may be. */
  readonly boundDetour: number;
  readonly focusBonus: number;
  readonly friendlyFireWeight: number;
  readonly cautiousReach: number;
  readonly bodyOffenceShare: number;
  readonly expectedBurns: number;
  /** TAI, Flanking, Pinned: how many Bounds back a side looks to judge whether it is Pinned. */
  readonly pinnedBounds: number;
  /** TAI, Flanking, Pinned: the least distance by which those Bounds must have brought the side nearer. */
  readonly pinnedGain: number;
  /** TAI, Flanking, Flank Tile: the least angle at the flanked opponent between a Flank Tile and the rest of its side. */
  readonly flankAngle: number;
  /** TAI, Flanking, End: the longest time for which a Flank Tile stands. */
  readonly flankTime: number;
  /** TAI, Explosive tokens: the fewest Explosive tokens a side holds at Begin. */
  readonly leastExplosiveTokens: number;
  /** TAI, Explosive tokens: how many Combatants of a side give it one Explosive token at Begin, beyond the fewest. */
  readonly combatantsPerExplosiveToken: number;
  /** TAI, Explosive tokens: the time from the Release of an Explosive to when its Explosive token comes back. */
  readonly explosiveTokenTime: number;
  /** TAI, Tactical order of a decision: what a Blast value counts for an opponent whose cover the Blast brings down. */
  readonly coverValue: number;
}

/** TAI, Glossary: the Stances. */
export type Stance = 'advance' | 'flank' | 'holdPosition' | 'fallBack';

export const STANCES: readonly Stance[] = ['advance', 'flank', 'holdPosition', 'fallBack'];

/** The Stances as the Glossary names them. */
export const STANCE_NAMES: Readonly<Record<Stance, string>> = {
  advance: 'Advance',
  flank: 'Flank',
  holdPosition: 'Hold position',
  fallBack: 'Fall back',
};

/** TAI, Glossary: the Tasks. */
export type Task = 'advancing' | 'bounding' | 'overwatching' | 'flanking' | 'holding' | 'fallingBack';

export const TASKS: readonly Task[] = [
  'advancing',
  'bounding',
  'overwatching',
  'flanking',
  'holding',
  'fallingBack',
];

/** The Tasks as the Glossary names them. */
export const TASK_NAMES: Readonly<Record<Task, string>> = {
  advancing: 'Advancing',
  bounding: 'Bounding',
  overwatching: 'Overwatching',
  flanking: 'Flanking',
  holding: 'Holding',
  fallingBack: 'Falling back',
};

/** TAI, Glossary: a Fire team of a side, by its place among the Fire teams of the side, from 0 for the first. */
export type FireTeam = number;

/**
 * TAI, Fire teams: a half of the Fire teams of a side: 0 for the odd Fire teams, i.e. the first, the third, and so on,
 * and 1 for the even ones.
 */
export type FireTeamHalf = 0 | 1;

/** TAI, Fire teams: the half of the Fire teams of a side to which a Fire team belongs. */
export const halfOf = (team: FireTeam): FireTeamHalf => (team % 2 === 0 ? 0 : 1);

/** TAI, Tactician of a side: what the Tactician of a side has settled. */
export interface TacticalTactician {
  /** TAI, Pathfinder: the Pathfinder of the side, by its id; null while the side has none. */
  readonly pathfinder: string | null;
  /**
   * TAI, Bounding overwatch: the half of the Fire teams of the side that makes the Bound; null until the side is in
   * Bounding overwatch.
   */
  readonly bounding: FireTeamHalf | null;
  /**
   * When that half started its Bound; 0 until the side is in Bounding overwatch. While the side has Flanking Fire
   * teams, `bounding` is the half that made the last Bound, which starts the next once they cease to be.
   */
  readonly boundSince: number;
  /**
   * TAI, Flanking, Pinned: the mean distance from each Bounding and each Overwatching Combatant of the side to its
   * nearest opponent at the end of each of its last `pinned_bounds` Bounds since its Flanking Fire teams last ceased to
   * be, the oldest first, each in hundredths of a Tile and rounded down.
   */
  readonly bounds: readonly number[];
  /** TAI, Flanking: the half of the Fire teams of the side that are its Flanking Fire teams; null while it has none. */
  readonly flanking: FireTeamHalf | null;
  /** TAI, Flanking, Flank Tile: the opponent the side flanks, by its id; null while the side has no Flank Tile. */
  readonly flanked: string | null;
  /** TAI, Flanking: the Flank Tile of the side; null while it has none. */
  readonly flankTile: TilePosition | null;
  /** When the Tactician picked that Flank Tile; 0 while the side has none. */
  readonly flankSince: number;
  /**
   * TAI, Explosive tokens: when each Explosive token of the side whose Explosive was released comes back, in the order
   * of the Releases; only those that have not come back yet.
   */
  readonly tokensBack: readonly number[];
}

/** The Tactician of a side before the fight. */
export const NO_TACTICIAN: TacticalTactician = {
  pathfinder: null,
  bounding: null,
  boundSince: 0,
  bounds: [],
  flanking: null,
  flanked: null,
  flankTile: null,
  flankSince: 0,
  tokensBack: [],
};

/**
 * TAI, Explosive tokens: how many Explosive tokens a side of so many Combatants holds at Begin: the most of
 * least_explosive_tokens and its Combatants divided by combatants_per_explosive_token and rounded up.
 */
export const explosiveTokensAtBegin = (ai: TacticalAiRules, combatants: number): number =>
  Math.max(ai.leastExplosiveTokens, Math.ceil(combatants / ai.combatantsPerExplosiveToken));

/**
 * TAI, Explosive tokens: how many Explosive tokens a side holds at the time `time`: those it held at Begin, less each
 * that a Use explosive the Tactical AI gave spent and that has not come back, i.e. one whose Release has not taken
 * effect, or which comes back after `time`. A Use explosive that ended or failed before its Release took effect spent
 * none, so its Explosive token came back at once. `except` names a Combatant whose own Use explosive counts as having
 * spent none, so that a decision for it weighs the Explosive token which that Use explosive holds.
 */
export function explosiveTokensHeld(
  ai: TacticalAiRules,
  combatants: readonly TacticalCombatant[],
  side: Side,
  tactician: TacticalTactician,
  time: number,
  except: string | null = null,
): number {
  let held = explosiveTokensAtBegin(ai, combatants.filter((combatant) => combatant.side === side).length);
  for (const at of tactician.tokensBack) {
    if (at > time) {
      held -= 1;
    }
  }
  for (const combatant of combatants) {
    const order = combatant.order;
    if (
      combatant.side === side &&
      combatant.id !== except &&
      order !== null &&
      order.token === true &&
      !order.fired
    ) {
      held -= 1;
    }
  }
  return Math.max(0, held);
}

/**
 * TAI, Decisions: a decision under way, which thinks over several Ticks, weighing at most tiles_per_tick of its
 * Candidate Tiles in each. It holds all it has come to, so that a Tactical combat played again from its state goes the
 * same way.
 */
export interface TacticalThinking {
  /** The Combatant it is made for, by its id. */
  readonly combatant: string;
  /** The time of the Tick in which it started. */
  readonly started: number;
  /** Its Candidate Tiles as that Tick found them, in the order they are weighed: the nearest first. */
  readonly tiles: readonly TilePosition[];
  /**
   * The Tile score of each Tile weighed so far, in hundredths, in that order: as many as are weighed. It is null for a
   * Tile that was no Candidate Tile by the state of the Tick it was weighed in, which the decision passes over.
   */
  readonly scores: readonly (number | null)[];
}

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
  | (ActionTimes & { readonly kind: 'kneel' | 'standUp' | 'leanBack' | 'raise' | 'lower' | 'recover' })
  /** A Lean out toward `to`. */
  | (ActionTimes & { readonly kind: 'leanOut'; readonly to: Direction })
  | (ActionTimes & { readonly kind: 'aim'; readonly target: string; readonly shotType: ShotType })
  /** TCOMBAT, Release: the Release of an Explosive, by its identifier, to a Tile. */
  | (ActionTimes & { readonly kind: 'release'; readonly explosive: string; readonly tile: TilePosition })
  /** A Fire of a Shot type: `fire` is its place among the Fires of that Shot type, from 0 for the first. */
  | (ActionTimes & {
      readonly kind: 'fire';
      readonly target: string;
      readonly shotType: ShotType;
      readonly fire: number;
    });

export type TacticalActionKind = TacticalAction['kind'];

/** The Tactical actions as the Glossary names them. */
export const TACTICAL_ACTION_NAMES: Readonly<Record<TacticalActionKind, string>> = {
  step: 'Step',
  rotation: 'Rotation',
  kneel: 'Kneel',
  standUp: 'Stand up',
  leanOut: 'Lean out',
  leanBack: 'Lean back',
  raise: 'Raise',
  aim: 'Aim',
  fire: 'Fire',
  recover: 'Recover',
  lower: 'Lower',
  release: 'Release',
};

/** TCOMBAT, Tactical orders: a Tactical order as whoever gives it names it. */
export type TacticalOrderRequest =
  | { readonly kind: 'goTo'; readonly tile: TilePosition; readonly stepType: StepType }
  | { readonly kind: 'shoot'; readonly target: string; readonly shotType: ShotType }
  /** A Use explosive names an Explosive the Combatant carries, by its identifier, and a Tile. */
  | { readonly kind: 'bomb'; readonly explosive: string; readonly tile: TilePosition }
  /** A Face names a Facing, whether to be Kneeling, and a Lean or none. */
  | {
      readonly kind: 'face';
      readonly facing: Facing;
      readonly kneeling: boolean;
      readonly lean: Direction | null;
    };

/** TCOMBAT, Tactical orders: the Tactical order a Combatant carries out, who gave it, and how far it has come. */
export type TacticalOrder = TacticalOrderRequest & {
  readonly by: TacticalSource;
  /** The time it was given at. */
  readonly given: number;
  /**
   * Whether the last Fire of a Shoot order has been made, so that only its Recover is left of it, or the Release of a
   * Use explosive has taken effect, so that the Use explosive has ended.
   */
  readonly fired: boolean;
  /**
   * TAI, Decisions: true on a Use explosive that a decision gave, so that the next decision falls due once it ends or fails;
   * absent on any other Tactical order.
   */
  readonly decision?: true;
  /**
   * TAI, Explosive tokens: true on a Use explosive that the Tactical AI gave, which spent an Explosive token of its side;
   * absent on any other Tactical order.
   */
  readonly token?: true;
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
  /**
   * The least and the greatest damage outcome of a hit by one of its shots. They follow from its effective weapon
   * damage, and from the `pellets` of its Weapon handling, among which each Fire shares that damage.
   */
  readonly leastDamage: number;
  readonly greatestDamage: number;
  /**
   * TCOMBAT, Combatants, Explosives: how many of each Explosive it carries, by the identifier of the Explosive: a
   * whole number from 1 to 9 for each it carries, and no entry for one it carries none of.
   */
  readonly explosives: Readonly<Record<string, number>>;
  /**
   * TCOMBAT, Combatants, Invincible: true for a Combatant that whoever started the Tactical combat made invincible, whose
   * current armor and current health nothing changes; absent on any other.
   */
  readonly invincible?: true;
  /** The Tile it stands on. During a Step that is the Tile it leaves. */
  readonly tile: TilePosition;
  readonly facing: Facing;
  /** TCOMBAT, Glossary: whether it is Kneeling. */
  readonly kneeling: boolean;
  /** TCOMBAT, Glossary: the Lean it has; null while it has none. */
  readonly lean: Direction | null;
  /** Whether its weapon is raised; otherwise it is lowered. */
  readonly raised: boolean;
  /** The Tactical action it is making; null while it waits. */
  readonly action: TacticalAction | null;
  /**
   * TCOMBAT, Spread: the target on which its weapon is settled, with the Spread of the weapon, in degrees; null while
   * it is settled on none.
   */
  readonly settled: { readonly target: string; readonly spread: number } | null;
  /**
   * TCOMBAT, Unsteadiness: the Step type of its last Step with the time at which that Step took effect; null before
   * its first Step.
   */
  readonly lastStep: { readonly stepType: StepType; readonly at: number } | null;
  /**
   * The Tile its last Step left and the time at which that Step took effect, to which the Tactical AI does not send
   * it straight back; null before its first Step and once its Task changed.
   */
  readonly left: { readonly tile: TilePosition; readonly at: number } | null;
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
   * TAI, Bounding overwatch: the Tile from which its move of the Bound started, while it has not made that move; null
   * otherwise.
   */
  readonly boundFrom: TilePosition | null;
  /**
   * TAI, Bounding overwatch: the Tiles from which its last two moves of the Bound started, the earlier first; fewer
   * while it made fewer.
   */
  readonly boundStarts: readonly TilePosition[];
  /**
   * TAI, Decisions: the time of its last decision, and the time at which a decision falls due before `rethink_time`
   * after that; null when none does.
   */
  readonly ai: {
    readonly decided: number;
    readonly decideAt: number | null;
    /** TAI, Reflexes: the time at which a Reflex falls due; null when none does. */
    readonly reflexAt: number | null;
  };
}

/** TCOMBAT, Tactical inputs, and TAI, Combatants the Tactical AI decides for: a Tactical input. */
export type TacticalInput =
  /**
   * Place: puts a Combatant on a Tile of the Starting area of its side, with a Facing, Kneeling or not, and with a Lean
   * or none. Without `kneeling` it is not Kneeling, and without `lean` it has no Lean.
   */
  | {
      readonly kind: 'place';
      readonly combatant: string;
      readonly tile: TilePosition;
      readonly facing: Facing;
      readonly kneeling?: boolean;
      readonly lean?: Direction | null;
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

/** TCOMBAT, What a shot hits, What it hits: what a shot hit where it ended. */
export type TacticalShotHit = 'target' | 'combatant' | 'piece' | 'ground' | 'nothing';

/** TCOMBAT, Tactical log: one shot of a Fire. */
export interface TacticalShotRecord {
  /** The point at which the shot ended, in Voxels; see `bodies.ts`. */
  readonly at: VoxelPoint;
  /** What it hit there: its target, another Combatant, a Piece, the ground, or nothing at the rim of the Combat map. */
  readonly hit: TacticalShotHit;
  /** The Combatant it hit; null where it hit none. */
  readonly combatant: string | null;
  /** The kind of the Piece that stopped it; null where none did. */
  readonly piece: string | null;
  /** The damage outcome; null where it hit no Combatant. */
  readonly damage: number | null;
  readonly armorRemoved: number;
  readonly healthRemovedHundredths: number;
  /** What the shot left the Combatant it hit; null where it hit none. */
  readonly left: TacticalCondition | null;
  /** Whether that Combatant stopped being Able to fight by this shot. */
  readonly fell: boolean;
}

/** TCOMBAT, Tactical log: what the entry of a Fire holds. */
export interface TacticalFireRecord {
  readonly shooter: string;
  readonly target: string;
  readonly shotType: ShotType;
  /** The place of the Fire among the Fires of its Shot type, from 0 for the first. */
  readonly fire: number;
  /** The Tiles the shooter and the target stood on. */
  readonly from: TilePosition;
  readonly to: TilePosition;
  /** The middle of the Weapon voxel that the shots left, in Voxels; null for a Fire that made no shot. */
  readonly muzzle: VoxelPoint | null;
  /** The Spread of the shot, in degrees; null for a Fire that made no shot. */
  readonly spread: number | null;
  /** The Hit chance of the shot, in thousandths; null for a Fire that made no shot. */
  readonly hitChance: number | null;
  /** Each shot the Fire made: none for a Fire with nothing to shoot at, and several with `pellets`. */
  readonly shots: readonly TacticalShotRecord[];
}

/** TCOMBAT, Tactical log, Blasts: one Piece of which a Blast broke a Voxel column. */
export interface TacticalBlastPiece {
  /** Where the Piece stood: the Edge of an Edge piece, or the Tile of a Tile object; the other is null. */
  readonly edge: EdgePosition | null;
  readonly tile: TilePosition | null;
  readonly piece: string;
  /** The Voxel columns of it that the Blast broke, those that broke as it fell among them; see `BrokenPiece`. */
  readonly columns: readonly number[];
  /** Whether the Piece fell, so that it is on the Combat map no more. */
  readonly fell: boolean;
}

/** TCOMBAT, Tactical log, Blasts and Burns: what a Blast or a burn did to one Combatant, as a shot that hit it does. */
export interface TacticalHarmRecord {
  readonly combatant: string;
  /** The damage outcome. */
  readonly damage: number;
  readonly armorRemoved: number;
  readonly healthRemovedHundredths: number;
  /** What it left the Combatant. */
  readonly left: TacticalCondition;
  /** Whether the Combatant stopped being Able to fight by it. */
  readonly fell: boolean;
}

/** TCOMBAT, Tactical log, Releases: what the entry of a Release that took effect holds. */
export interface TacticalReleaseRecord {
  readonly combatant: string;
  /** The identifier of the Explosive. */
  readonly explosive: string;
  /** The Tile the Explosive was sent to. */
  readonly tile: TilePosition;
  /** The middle of the Weapon voxel it left, its Blast point, and the time at which it bursts. */
  readonly from: VoxelPoint;
  readonly point: VoxelPoint;
  readonly bursts: number;
}

/** TCOMBAT, Tactical log, Blasts: what the entry of a Blast holds. */
export interface TacticalBlastRecord {
  /** The identifier of the Explosive. */
  readonly explosive: string;
  /** The Combatant that sent it. */
  readonly by: string;
  /** TCOMBAT, Glossary: the Blast point, in Voxels. */
  readonly point: VoxelPoint;
  /** The Tile of the Blast point; see `ExplosiveUnderWay`. */
  readonly tile: TilePosition;
  /** Each Piece of which it broke a Voxel column. */
  readonly pieces: readonly TacticalBlastPiece[];
  /** Each Combatant it harmed, i.e. each that took a damage outcome above 0. */
  readonly harmed: readonly TacticalHarmRecord[];
  /** How many Tiles it set burning. */
  readonly tilesSetBurning: number;
}

/** TCOMBAT, Tactical log, and TAI, Combatants the Tactical AI decides for: one entry, with its time. */
export type TacticalLogEntry =
  | ({ readonly time: number; readonly kind: 'fire' } & TacticalFireRecord)
  | ({ readonly time: number; readonly kind: 'release' } & TacticalReleaseRecord)
  | ({ readonly time: number; readonly kind: 'blast' } & TacticalBlastRecord)
  /** A burn of a Combatant on a Burning Tile. */
  | ({ readonly time: number; readonly kind: 'burn' } & TacticalHarmRecord)
  /** A Tactical input from Begin on. */
  | { readonly time: number; readonly kind: 'input'; readonly input: TacticalInput }
  /** A change of the Task of a Combatant to or from Falling back that no Set Stance input made. */
  | { readonly time: number; readonly kind: 'task'; readonly combatant: string; readonly task: Task }
  /** The retreat that the Tactical AI started. */
  | { readonly time: number; readonly kind: 'retreat' }
  | { readonly time: number; readonly kind: 'end'; readonly outcome: CombatOutcome };

/**
 * TAI, Tactical AI in the Session API, Decision trace: what set the time at which a decision fell due: the fight
 * began, the Tactical AI of its side was turned on, Bounding overwatch said so, an Order input took its Tactical
 * order, its Use explosive ended or failed, its Go to failed, its Go to ended with no opponent in sight, an opponent
 * came into sight, it was the target of a Fire, its Tile came to be a Burning Tile, or its Task changed; or else
 * rethink_time passed.
 */
export type DueReason =
  | 'begin'
  | 'aiOn'
  | 'bound'
  | 'orderTaken'
  | 'explosiveEnded'
  | 'goToFailed'
  | 'goToEnded'
  | 'opponentSeen'
  | 'firedAt'
  | 'burning'
  | 'taskChanged'
  | 'rethink';

export const DUE_REASONS: readonly DueReason[] = [
  'begin',
  'aiOn',
  'bound',
  'orderTaken',
  'explosiveEnded',
  'goToFailed',
  'goToEnded',
  'opponentSeen',
  'firedAt',
  'burning',
  'taskChanged',
  'rethink',
];

/** TAI, Decision trace: one Candidate Tile of a decision, with its Tile score and each term of it, in hundredths. */
export interface TracedTile {
  readonly tile: TilePosition;
  /** The Tile score by which the decision weighed it. */
  readonly score: number;
  readonly offence: number;
  readonly exposure: number;
  readonly travel: number;
  readonly pull: number;
  readonly spacing: number;
  readonly shelter: number;
  readonly fieldOfFire: number;
  readonly kneeling: boolean;
  readonly lean: Direction | null;
}

/**
 * TAI, Decision trace: why a decision settled where it did: it kept its present Tile, which the greatest Tile score
 * exceeded by less than commitment_margin; it took a Tile that exceeded it by at least that; or it took the best since
 * its present Tile was no Candidate Tile.
 */
export type SettledBy = 'kept' | 'took' | 'tookBest';

/** TAI, Decision trace: one decision that ended. */
export interface TracedDecision {
  readonly kind: 'decision';
  /** The time of the Tick in which it ended. */
  readonly time: number;
  readonly started: number;
  readonly combatant: string;
  readonly side: Side;
  readonly task: Task;
  /** Its Caution, in hundredths. */
  readonly caution: number;
  readonly due: DueReason;
  /** How many Candidate Tiles it weighed. */
  readonly candidates: number;
  /** The Tile on which the Combatant stood when the decision ended. */
  readonly standing: TilePosition;
  /** Its present Tile: the Tile its Go to named, or the Tile it stood on. */
  readonly present: TilePosition;
  /** The Tile score of its present Tile; null where that was no Candidate Tile. */
  readonly presentScore: number | null;
  readonly settled: TilePosition;
  readonly settledBy: SettledBy;
  /** The five Candidate Tiles of the greatest Tile scores, the greatest first. */
  readonly best: readonly TracedTile[];
  /** The Tactical order it gave; null where it gave none. */
  readonly order: TacticalOrderRequest | null;
}

/** TAI, Decision trace: why the Flanking Fire teams of a side ceased to be (TAI, Flanking, End). */
export type FlankEnd = 'reached' | 'flankedDown' | 'timeUp' | 'noneFlanking' | 'otherOpponent';

/** TAI, Decision trace: one thing the Tactician of a side settled, with its time. */
export type TracedTactician = { readonly time: number; readonly side: Side } & (
  | { readonly kind: 'pathfinder'; readonly combatant: string | null }
  | { readonly kind: 'fireTeams'; readonly teams: number }
  | { readonly kind: 'boundingOverwatch' }
  | { readonly kind: 'bound'; readonly half: FireTeamHalf }
  | {
      readonly kind: 'boundEnd';
      readonly half: FireTeamHalf;
      /** The mean distance at the end of this Bound, in hundredths of a Tile. */
      readonly mean: number;
      /** The mean at the end of the Bound pinned_bounds Bounds before, in hundredths; null where there is none yet. */
      readonly against: number | null;
      readonly pinned: boolean;
    }
  | {
      readonly kind: 'flank';
      /** The half that are its Flanking Fire teams; null for a Flank Tile picked for a Combatant with the Stance Flank. */
      readonly half: FireTeamHalf | null;
      readonly flanked: string;
      readonly tile: TilePosition;
    }
  | { readonly kind: 'noFlankTile'; readonly half: FireTeamHalf | null }
  | { readonly kind: 'flankEnd'; readonly reason: FlankEnd }
);

/** TAI, Tactical AI in the Session API: one entry of a Decision trace. */
export type TacticalTraceEntry = TracedDecision | TracedTactician;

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
  /** TCOMBAT, Explosive: the Explosives the Tactical combat started with, in their authored order. */
  readonly explosives: readonly Explosive[];
  /** TCOMBAT, Pieces, Voxel columns: the broken Voxel columns of the Pieces, in the order the Pieces first broke. */
  readonly broken: readonly BrokenPiece[];
  /** TCOMBAT, Burning Tiles: the Burning Tiles, in the order they started to burn. */
  readonly burning: readonly BurningTile[];
  /** TCOMBAT, Release: the Explosives under way, in the order their Releases took effect. */
  readonly underWay: readonly ExplosiveUnderWay[];
  /** The Combatants of the Agents' side in their order, then those of the Enemies' side in theirs. */
  readonly combatants: readonly TacticalCombatant[];
  /** The Combatants as Begin found them, from which the Tactical combat plays again; null during Placement. */
  readonly begun: readonly TacticalCombatant[] | null;
  /** Whether the Tactical AI of each side is on. */
  readonly aiOn: Readonly<Record<Side, boolean>>;
  /** TAI, Tactician of a side: what the Tactician of each side has settled. */
  readonly tacticians: Readonly<Record<Side, TacticalTactician>>;
  /** TAI, Decisions: the time of the Tick in which the last decision of each side started; null until one starts. */
  readonly lastDecision: Readonly<Record<Side, number | null>>;
  /** TAI, Decisions: the decision each side has under way; null where it has none. */
  readonly thinking: Readonly<Record<Side, TacticalThinking | null>>;
  /** TCOMBAT, End of a Tactical combat: whether the Agents' side is retreating. */
  readonly retreating: boolean;
  /** TAI, Retreat of the Agents' side: whether the Tactical AI may still start a retreat. */
  readonly aiMayRetreat: boolean;
  /** The Combat rating the Agents' side had at Begin; 0 during Placement. */
  readonly startRating: number;
  /** The number of Fires made, from which the random outcomes of the shots of the next derive. */
  readonly shots: number;
  /** The Tactical inputs made after Placement, in order. */
  readonly inputs: readonly TacticalInputRecord[];
  /** TCOMBAT, End of a Tactical combat: the Combat outcome it ended with; null until then. */
  readonly outcome: CombatOutcome | null;
  readonly log: readonly TacticalLogEntry[];
  /**
   * TAI, Tactical AI in the Session API: the Decision trace, in the order of what it records; null where whoever
   * started the Tactical combat asked for none. No rule reads it.
   */
  readonly trace: readonly TacticalTraceEntry[] | null;
  /**
   * TAI, Decision trace: for each Combatant for which a decision falls due at a time kept for it, what set that time;
   * null where the Tactical combat keeps no Decision trace.
   */
  readonly traceDue: Readonly<Record<string, DueReason>> | null;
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
  /**
   * TCOMBAT, Combatants, Explosives: how many of each Explosive it carries, by the identifier of the Explosive, a
   * whole number from 0 to 9 for each, and none of one that is not named.
   */
  readonly explosives?: Readonly<Record<string, number>>;
  /**
   * TCOMBAT, Combatants, Invincible: whether it is invincible, so that nothing changes its current armor and current
   * health; it is not unless this says so.
   */
  readonly invincible?: boolean;
}

export interface TacticalCombatSetup {
  readonly map: CombatMap;
  readonly agents: readonly TacticalCombatantSetup[];
  readonly enemies: readonly TacticalCombatantSetup[];
  /** A permitted Campaign seed. */
  readonly seed: string;
  /**
   * TCOMBAT, Tactical combat in the Session API: Weapon handlings that stand for this Tactical combat in place of
   * those of the Game build: each in place of the one of the Game build for the same Weapon, or as the Weapon handling
   * of a Weapon that has none in the Game build. Each is a value its GDR permits, and no two are of one Weapon.
   */
  readonly weaponHandlings?: readonly WeaponHandling[];
  /**
   * TCOMBAT, Tactical combat in the Session API: TacticalCombatParameters, with all its properties, that stand for
   * this Tactical combat in place of those of the Game build; a value its GDR permits.
   */
  readonly parameters?: TacticalRules;
  /**
   * TAI, Tactical AI in the Session API: TacticalAiParameters, with all its properties, that stand for this Tactical
   * combat in place of those of the Game build; a value its GDR permits.
   */
  readonly aiParameters?: TacticalAiRules;
  /** TAI, Tactical AI in the Session API: whether the Tactical combat keeps a Decision trace; it keeps none unless this says so. */
  readonly trace?: boolean;
}

/** The values of TacticalCombatParameters as a state holds them. */
export function tacticalRulesOf(parameters: TacticalCombatParametersGdr): TacticalRules {
  const stepTypeOf = (times: StepTypeTimes): StepTypeTimes => ({
    stepTime: times.stepTime,
    diagonalStepTime: times.diagonalStepTime,
    unsteadiness: times.unsteadiness,
  });
  const shotTypeOf = (values: ShotTypeValues): ShotTypeValues => ({ aim: values.aim, fires: values.fires });
  return {
    cautiousStep: stepTypeOf(parameters.cautiousStep),
    standardStep: stepTypeOf(parameters.standardStep),
    sprintStep: stepTypeOf(parameters.sprintStep),
    doorOpeningTime: parameters.doorOpeningTime,
    rotationTime: parameters.rotationTime,
    kneelTime: parameters.kneelTime,
    standUpTime: parameters.standUpTime,
    leanTime: parameters.leanTime,
    shotTypes: {
      hipShot: shotTypeOf(parameters.shotTypes.hipShot),
      snapShot: shotTypeOf(parameters.shotTypes.snapShot),
      aimedShot: shotTypeOf(parameters.shotTypes.aimedShot),
      scopedShot: shotTypeOf(parameters.shotTypes.scopedShot),
      burst: shotTypeOf(parameters.shotTypes.burst),
      fullAuto: shotTypeOf(parameters.shotTypes.fullAuto),
    },
    burstInterval: parameters.burstInterval,
    scopedSightAngle: parameters.scopedSightAngle,
    sightRange: parameters.sightRange,
    referenceSkill: parameters.referenceSkill,
    skillExponent: parameters.skillExponent,
    kneelingAimFactor: parameters.kneelingAimFactor,
    kneelingKickFactor: parameters.kneelingKickFactor,
    unseenAttackerSpread: parameters.unseenAttackerSpread,
    unsteadinessHalfTime: parameters.unsteadinessHalfTime,
    burnInterval: parameters.burnInterval,
    burnDamage: parameters.burnDamage,
    doorBurnTime: parameters.doorBurnTime,
    timeLimit: parameters.timeLimit,
  };
}

/** The values of TacticalAiParameters as a state holds them. */
export function tacticalAiRulesOf(parameters: TacticalAiParametersGdr): TacticalAiRules {
  return {
    reactionDelay: parameters.reactionDelay,
    unseenReactionDelay: parameters.unseenReactionDelay,
    rethinkTime: parameters.rethinkTime,
    decisionInterval: parameters.decisionInterval,
    tilesPerTick: parameters.tilesPerTick,
    combatantsPerTilesPerTick: parameters.combatantsPerTilesPerTick,
    reachTime: parameters.reachTime,
    fineReachTime: parameters.fineReachTime,
    fireTeamSize: parameters.fireTeamSize,
    teamRadius: parameters.teamRadius,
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
    seenStepWeight: parameters.seenStepWeight,
    spacingPenalty: parameters.spacingPenalty,
    spacingDistance: parameters.spacingDistance,
    shelterBonus: parameters.shelterBonus,
    shelterReach: parameters.shelterReach,
    shelterFieldOfFire: parameters.shelterFieldOfFire,
    approachDistance: parameters.approachDistance,
    fieldOfFireWeight: parameters.fieldOfFireWeight,
    foresightDistance: parameters.foresightDistance,
    foresightWeight: parameters.foresightWeight,
    boundDetour: parameters.boundDetour,
    focusBonus: parameters.focusBonus,
    friendlyFireWeight: parameters.friendlyFireWeight,
    cautiousReach: parameters.cautiousReach,
    bodyOffenceShare: parameters.bodyOffenceShare,
    expectedBurns: parameters.expectedBurns,
    pinnedBounds: parameters.pinnedBounds,
    pinnedGain: parameters.pinnedGain,
    flankAngle: parameters.flankAngle,
    flankTime: parameters.flankTime,
    leastExplosiveTokens: parameters.leastExplosiveTokens,
    combatantsPerExplosiveToken: parameters.combatantsPerExplosiveToken,
    explosiveTokenTime: parameters.explosiveTokenTime,
    coverValue: parameters.coverValue,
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

/**
 * TCOMBAT, What a shot hits: the bounds of the damage outcome of one shot of a Combatant: those of an attack with its
 * effective weapon damage, divided by the `pellets` of its Weapon handling where it has them. Where that leaves no
 * whole number from `lo` to `hi`, the damage outcome is `lo`.
 */
export function shotDamageBounds(
  weaponDamage: number,
  handling: Pick<WeaponHandling, 'pellets'>,
  build: TacticalBuild,
): { lo: number; hi: number } {
  return damageBounds(weaponDamage, build.combatParameters, handling.pellets ?? 1);
}

/**
 * What follows from the values of a Combatant and its Weapon handling: its effective skill, its condition, and the
 * damage outcomes of one of its shots.
 */
export function derivedValues(
  values: CombatantState,
  handling: Pick<WeaponHandling, 'pellets'>,
  build: TacticalBuild,
): Pick<TacticalCombatant, 'effectiveSkill' | 'condition' | 'leastDamage' | 'greatestDamage'> {
  const bounds = shotDamageBounds(values.weaponDamage, handling, build);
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
    greatestDamage: Math.max(bounds.lo, bounds.hi),
  };
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isWhole = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;

export const isFacing = (value: unknown): value is Facing => FACINGS.includes(value as Facing);

export const isDirection = (value: unknown): value is Direction => DIRECTIONS.includes(value as Direction);

/** A Lean a value names: a direction, or null for none. */
export const isLean = (value: unknown): value is Direction | null => value === null || isDirection(value);

/** A measure of the ground, e.g. a Spread or a place in Voxels: a floating-point number from `min` to `max`. */
export const isMeasure = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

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

/** The greatest factor or angle a state holds, in hundredths. */
const FACTOR_MAX = 1_000_000_000;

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
  const { stepTime, diagonalStepTime, unsteadiness } = value;
  return isTime(stepTime, TICK, SPAN_MAX) &&
    isTime(diagonalStepTime, stepTime, SPAN_MAX) &&
    isWhole(unsteadiness, 100, FACTOR_MAX)
    ? { stepTime, diagonalStepTime, unsteadiness }
    : null;
}

/** TCOMBAT, TacticalCombatParameters, Shot type: the two numbers of one Shot type a value holds, or null. */
function shotTypeValuesOf(value: unknown): ShotTypeValues | null {
  if (!isRecord(value)) {
    return null;
  }
  const { aim, fires } = value;
  return isWhole(aim, 0, 20) && isWhole(fires, 1, 50) ? { aim, fires } : null;
}

/** The sight range of a state made before Tactical combat had one: past the farthest two Tiles of any Combat map. */
const SIGHT_RANGE_OF_OLD = 1000;

function rulesOf(value: unknown): TacticalRules | null {
  if (!isRecord(value)) {
    return null;
  }
  const cautiousStep = stepTypeTimesOf(value['cautiousStep']);
  const standardStep = stepTypeTimesOf(value['standardStep']);
  const sprintStep = stepTypeTimesOf(value['sprintStep']);
  const { doorOpeningTime, rotationTime, kneelTime, standUpTime, leanTime, timeLimit } = value;
  const { burnInterval, burnDamage, doorBurnTime } = value;
  const { burstInterval, scopedSightAngle, referenceSkill, kneelingAimFactor } = value;
  const { kneelingKickFactor, unseenAttackerSpread, unsteadinessHalfTime } = value;
  // A state made before Tactical combat had a sight_range and a skill_exponent is played by the rules it was made by:
  // sight that reaches across any Combat map, and skill that counts in full.
  const sightRange = value['sightRange'] ?? SIGHT_RANGE_OF_OLD;
  const skillExponent = value['skillExponent'] ?? 100;
  const given = isRecord(value['shotTypes']) ? value['shotTypes'] : {};
  const hipShot = shotTypeValuesOf(given['hipShot']);
  const snapShot = shotTypeValuesOf(given['snapShot']);
  const aimedShot = shotTypeValuesOf(given['aimedShot']);
  const scopedShot = shotTypeValuesOf(given['scopedShot']);
  const burst = shotTypeValuesOf(given['burst']);
  const fullAuto = shotTypeValuesOf(given['fullAuto']);
  // Each value is bounded as TacticalCombatParameters bounds it. A Tactical action that lasts no time would let a
  // Combatant act without end in one Tick.
  if (
    cautiousStep === null ||
    standardStep === null ||
    sprintStep === null ||
    hipShot === null ||
    snapShot === null ||
    aimedShot === null ||
    scopedShot === null ||
    burst === null ||
    fullAuto === null ||
    // Each time of the Standard step is at most that of the Cautious step and at least that of the Sprint step.
    standardStep.stepTime > cautiousStep.stepTime ||
    standardStep.stepTime < sprintStep.stepTime ||
    standardStep.diagonalStepTime > cautiousStep.diagonalStepTime ||
    standardStep.diagonalStepTime < sprintStep.diagonalStepTime ||
    !isTime(doorOpeningTime, 0, SPAN_MAX) ||
    !isTime(rotationTime, TICK, SPAN_MAX) ||
    !isTime(kneelTime, TICK, SPAN_MAX) ||
    !isTime(standUpTime, TICK, SPAN_MAX) ||
    !isTime(leanTime, TICK, SPAN_MAX) ||
    !isTime(burstInterval, TICK, SPAN_MAX) ||
    !isTime(unsteadinessHalfTime, TICK, SPAN_MAX) ||
    !isTime(burnInterval, TICK, SPAN_MAX) ||
    !isWhole(burnDamage, 0, 1_000_000_000) ||
    !isTime(doorBurnTime, TICK, SPAN_MAX) ||
    !isTime(timeLimit, TICK) ||
    !isWhole(scopedSightAngle, 1, 6000) ||
    !isWhole(referenceSkill, 1, 1_000_000_000) ||
    !isWhole(sightRange, 1, 1_000_000_000) ||
    !isWhole(skillExponent, 1, 100) ||
    !isWhole(kneelingAimFactor, 100, FACTOR_MAX) ||
    !isWhole(kneelingKickFactor, 0, 100) ||
    !isWhole(unseenAttackerSpread, 1, 100)
  ) {
    return null;
  }
  return {
    cautiousStep,
    standardStep,
    sprintStep,
    doorOpeningTime,
    rotationTime,
    kneelTime,
    standUpTime,
    leanTime,
    shotTypes: { hipShot, snapShot, aimedShot, scopedShot, burst, fullAuto },
    burstInterval,
    scopedSightAngle,
    sightRange,
    referenceSkill,
    skillExponent,
    kneelingAimFactor,
    kneelingKickFactor,
    unseenAttackerSpread,
    unsteadinessHalfTime,
    burnInterval,
    burnDamage,
    doorBurnTime,
    timeLimit,
  };
}

/** TCOMBAT, Explosive: the greatest radius of an Explosive, in hundredths of a Tile. */
const RADIUS_MAX = 2000;

/** TCOMBAT, Explosive: the Explosive a value holds, bounded as an Explosive GDR is, or null. */
function explosiveOfValue(value: unknown): Explosive | null {
  if (!isRecord(value)) {
    return null;
  }
  const { id, name, delivery, range, releaseTime, flightTime, fuse } = value;
  const { breachRadius, blastRadius, damage, burnRadius, burnTime, blast } = value;
  const sent = delivery !== 'set';
  if (
    typeof id !== 'string' ||
    id === '' ||
    typeof name !== 'string' ||
    name === '' ||
    !DELIVERIES.includes(delivery as Delivery) ||
    (sent ? !isWhole(range, 1, 100) : range !== null) ||
    !isTime(releaseTime, TICK, SPAN_MAX) ||
    (sent ? !isTime(flightTime, 0, SPAN_MAX) : flightTime !== null) ||
    !isTime(fuse, 0, SPAN_MAX) ||
    !isWhole(breachRadius, 0, RADIUS_MAX) ||
    !isWhole(blastRadius, 1, RADIUS_MAX) ||
    !isWhole(damage, 0, 1000) ||
    (burnRadius === null
      ? burnTime !== null
      : !isWhole(burnRadius, 1, RADIUS_MAX) || !isTime(burnTime, TICK, SPAN_MAX)) ||
    !BLAST_LOOKS.includes(blast as BlastLook)
  ) {
    return null;
  }
  return {
    id,
    name,
    delivery: delivery as Delivery,
    range: sent ? (range as number) : null,
    releaseTime,
    flightTime: sent ? (flightTime as number) : null,
    fuse,
    breachRadius,
    blastRadius,
    damage,
    burnRadius: burnRadius as number | null,
    burnTime: burnTime as number | null,
    blast: blast as BlastLook,
  };
}

/** The Explosives a value holds, each with an identifier of its own, or null. */
function explosivesOfValue(value: unknown): Explosive[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const explosives: Explosive[] = [];
  for (const entry of value as unknown[]) {
    const explosive = explosiveOfValue(entry);
    if (explosive === null || explosives.some((other) => other.id === explosive.id)) {
      return null;
    }
    explosives.push(explosive);
  }
  return explosives;
}

/**
 * TCOMBAT, Combatants, Explosives: how many of each Explosive a value has a Combatant carry, or null. `min` is the
 * least number an entry may hold: 0 as a setup supplies them, and 1 as a state holds them. An entry of 0 is left out.
 */
export function carriedOfValue(
  value: unknown,
  explosives: readonly Explosive[],
  min: 0 | 1,
): Record<string, number> | null {
  if (!isRecord(value)) {
    return null;
  }
  const carried: Record<string, number> = {};
  for (const [id, count] of Object.entries(value)) {
    if (
      !explosives.some((explosive) => explosive.id === id) ||
      !isWhole(count, min, EXPLOSIVES_CARRIED_MAX)
    ) {
      return null;
    }
    if (count > 0) {
      carried[id] = count;
    }
  }
  return carried;
}

/** A place in Voxels a value holds, on a Combat map or within a Tile of its rim, or null. */
export function pointOfValue(value: unknown, map: CombatMap): VoxelPoint | null {
  if (!isRecord(value)) {
    return null;
  }
  const { x, y, z } = value;
  const reach = TILE_VOXELS;
  return isMeasure(x, -reach, (map.width + 1) * reach) &&
    isMeasure(y, -reach, (map.height + 1) * reach) &&
    isMeasure(z, 0, 1000)
    ? { x, y, z }
    : null;
}

/**
 * TCOMBAT, Pieces, Voxel columns: the broken Voxel columns of the Pieces a value holds, or null. Each entry is of a
 * Piece that the Combat map holds, and each of its Voxel columns a number of the frame of the kind of that Piece.
 */
export function brokenOfValue(
  value: unknown,
  map: CombatMap,
  layout: Layout,
  pieces: PieceCatalog,
): BrokenPiece[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const broken: BrokenPiece[] = [];
  const seen = new Set<string>();
  for (const entry of value as unknown[]) {
    if (!isRecord(entry) || !Array.isArray(entry['columns'])) {
      return null;
    }
    const edge = entry['edge'] === undefined ? null : edgeOfValue(entry['edge']);
    const tile = entry['tile'] === undefined ? null : tileOf(entry['tile'], map);
    if ((edge === null) === (tile === null) || (edge !== null && !hasEdge(map, edge))) {
      return null;
    }
    const piece: BrokenPiece =
      edge !== null
        ? { edge, columns: entry['columns'] as number[] }
        : { tile: tile as TilePosition, columns: entry['columns'] as number[] };
    const kind =
      edge !== null
        ? edgePieceOn(layout, edge)?.kind
        : layout.objects.find((object) => object.x === tile?.x && object.y === tile.y)?.kind;
    if (kind === undefined) {
      return null;
    }
    const most = pieces.form(kind.id).filled.length;
    // The Voxel columns stand in ascending order, each at most once, and each Piece has one entry.
    const ascending = piece.columns.every(
      (column, place, all) =>
        isWhole(column, 0, most - 1) && (place === 0 || (all[place - 1] as number) < column),
    );
    const key =
      'edge' in piece
        ? `${piece.edge.line} ${piece.edge.x} ${piece.edge.y}`
        : `tile ${piece.tile.x} ${piece.tile.y}`;
    if (!ascending || seen.has(key)) {
      return null;
    }
    seen.add(key);
    broken.push(piece);
  }
  return broken;
}

/** TCOMBAT, Burning Tiles: the Burning Tiles a value holds, no Tile twice, or null. */
function burningOfValue(value: unknown, map: CombatMap): BurningTile[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const burning: BurningTile[] = [];
  const seen = new Set<number>();
  for (const entry of value as unknown[]) {
    const tile = isRecord(entry) ? tileOf(entry['tile'], map) : null;
    if (!isRecord(entry) || tile === null) {
      return null;
    }
    const { since, until } = entry;
    const place = tile.y * map.width + tile.x;
    if (!isTime(since, 0) || !isTime(until, since + TICK) || seen.has(place)) {
      return null;
    }
    seen.add(place);
    burning.push({ tile, since, until });
  }
  return burning;
}

/** TCOMBAT, Release: the Explosives under way a value holds, or null. */
function underWayOfValue(
  value: unknown,
  map: CombatMap,
  explosives: readonly Explosive[],
): ExplosiveUnderWay[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const underWay: ExplosiveUnderWay[] = [];
  for (const entry of value as unknown[]) {
    if (!isRecord(entry)) {
      return null;
    }
    const { explosive, by, released, bursts } = entry;
    const tile = tileOf(entry['tile'], map);
    const over = tileOf(entry['over'], map);
    const from = pointOfValue(entry['from'], map);
    const point = pointOfValue(entry['point'], map);
    if (
      !explosives.some((other) => other.id === explosive) ||
      typeof by !== 'string' ||
      tile === null ||
      over === null ||
      from === null ||
      point === null ||
      !isTime(released, 0) ||
      !isTime(bursts, released)
    ) {
      return null;
    }
    underWay.push({ explosive: explosive as string, by, tile, from, point, over, released, bursts });
  }
  return underWay;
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
  'fieldOfFireWeight',
  'friendlyFireWeight',
] as const;

function aiRulesOf(value: unknown): TacticalAiRules | null {
  if (!isRecord(value)) {
    return null;
  }
  const { reactionDelay, unseenReactionDelay, rethinkTime, reachTime, holdRadius } = value;
  const { fallBackHealthFraction, focusBonus, boundingOverwatchDistance, boundReach, boundPause } = value;
  const { spacingDistance, shelterReach, cautiousReach, bodyOffenceShare, expectedBurns } = value;
  const { decisionInterval, tilesPerTick, fineReachTime, fireTeamSize, teamRadius } = value;
  const { shelterFieldOfFire, approachDistance, foresightDistance, foresightWeight, boundDetour } = value;
  const { pinnedBounds, pinnedGain, flankAngle, flankTime, leastExplosiveTokens } = value;
  const { combatantsPerExplosiveToken, explosiveTokenTime, coverValue } = value;
  // A state made before the Concealed way weighs every way by its time alone.
  const seenStepWeight = value['seenStepWeight'] ?? 0;
  // A state made before it weighs tilesPerTick in a Tick for a side of any size.
  const combatantsPerTilesPerTick = value['combatantsPerTilesPerTick'] ?? 1000;
  if (
    !isWhole(seenStepWeight, 0, 10_000) ||
    !isWhole(combatantsPerTilesPerTick, 1, 1000) ||
    !isWhole(pinnedBounds, 1, 1000) ||
    !isWhole(pinnedGain, 0, 100_000) ||
    !isWhole(flankAngle, 0, 180) ||
    !isTime(flankTime, TICK, 100_000) ||
    !isWhole(leastExplosiveTokens, 0, 1000) ||
    !isWhole(combatantsPerExplosiveToken, 1, 1000) ||
    !isTime(explosiveTokenTime, 0, 100_000) ||
    !isWhole(coverValue, 0, 100_000) ||
    !isWhole(shelterFieldOfFire, 0, 100) ||
    !isWhole(approachDistance, 1, 1000) ||
    !isWhole(foresightDistance, 0, 1000) ||
    !isWhole(foresightWeight, 0, 100) ||
    !isTime(boundDetour, 0, 100_000) ||
    // TAI, TacticalAiParameters: decision_interval and tiles_per_tick are at least 1, and fine_reach_time from 0 to
    // reach_time.
    !isTime(decisionInterval, TICK, 100_000) ||
    !isWhole(tilesPerTick, 1, 100_000) ||
    !isTime(reachTime, TICK, 100_000) ||
    !isTime(fineReachTime, 0, reachTime) ||
    !isWhole(cautiousReach, 0, 100_000) ||
    !isWhole(bodyOffenceShare, 0, 100) ||
    !isWhole(expectedBurns, 0, 20) ||
    // A Combatant that decided again in no time would decide without end in one Tick.
    !isTime(reactionDelay, TICK, 100_000) ||
    !isTime(unseenReactionDelay, reactionDelay, 100_000) ||
    !isTime(rethinkTime, TICK, 100_000) ||
    !isWhole(holdRadius, 0, 1000) ||
    !isWhole(fireTeamSize, 1, 1000) ||
    !isWhole(teamRadius, 0, 1000) ||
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
    decisionInterval,
    tilesPerTick,
    combatantsPerTilesPerTick,
    reachTime,
    fineReachTime,
    fireTeamSize,
    teamRadius,
    holdRadius,
    boundingOverwatchDistance,
    boundReach,
    boundPause,
    spacingDistance,
    shelterReach,
    shelterFieldOfFire,
    approachDistance,
    foresightDistance,
    foresightWeight,
    boundDetour,
    fallBackHealthFraction,
    focusBonus,
    cautiousReach,
    bodyOffenceShare,
    expectedBurns,
    pinnedBounds,
    pinnedGain,
    flankAngle,
    flankTime,
    leastExplosiveTokens,
    combatantsPerExplosiveToken,
    explosiveTokenTime,
    coverValue,
    seenStepWeight,
    ...(Object.fromEntries(AI_WEIGHTS.map((name) => [name, value[name]])) as Record<
      (typeof AI_WEIGHTS)[number],
      number
    >),
  };
}

/** TCOMBAT, WeaponHandling: the Weapon handling a value holds, bounded as a WeaponHandling GDR is, or null. */
function handlingOfValue(value: unknown): WeaponHandling | null {
  if (!isRecord(value)) {
    return null;
  }
  const { weapon, raise, lower, recover, startSpread, bestSpread, aimHalfTime, kick, tracking } = value;
  const { range, shotTypes, pellets, pelletSpread } = value;
  if (
    typeof weapon !== 'string' ||
    !isTime(raise, TICK, SPAN_MAX) ||
    !isTime(lower, TICK, SPAN_MAX) ||
    !isTime(recover, TICK, SPAN_MAX) ||
    !isTime(aimHalfTime, TICK, SPAN_MAX) ||
    !isWhole(startSpread, 1, 9000) ||
    !isWhole(bestSpread, 1, startSpread) ||
    !isWhole(kick, 0, FACTOR_MAX) ||
    !isWhole(tracking, 1, FACTOR_MAX) ||
    !isWhole(range, 1, 100_000) ||
    !Array.isArray(shotTypes) ||
    shotTypes.length === 0 ||
    // The Shot types it offers stand in the order of the Shot types, each at most once.
    !(shotTypes as unknown[]).every(
      (shotType, place, all) =>
        isShotType(shotType) &&
        (place === 0 || SHOT_TYPES.indexOf(all[place - 1] as ShotType) < SHOT_TYPES.indexOf(shotType)),
    ) ||
    (pellets === null ? pelletSpread !== null : !isWhole(pellets, 2, 30) || !isWhole(pelletSpread, 1, 9000))
  ) {
    return null;
  }
  return {
    weapon,
    raise,
    lower,
    recover,
    startSpread,
    bestSpread,
    aimHalfTime,
    kick,
    tracking,
    range,
    shotTypes: shotTypes as ShotType[],
    pellets: pellets as number | null,
    pelletSpread: pelletSpread as number | null,
  };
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
    case 'leanOut':
      return isDirection(value['to']) ? { kind, started, ends, to: value['to'] } : null;
    case 'kneel':
    case 'standUp':
    case 'leanBack':
    case 'raise':
    case 'lower':
    case 'recover':
      return { kind, started, ends };
    case 'aim': {
      const { target, shotType } = value;
      return typeof target === 'string' && isShotType(shotType)
        ? { kind, started, ends, target, shotType }
        : null;
    }
    case 'fire': {
      const { target, shotType, fire } = value;
      return typeof target === 'string' && isShotType(shotType) && isWhole(fire, 0, 49)
        ? { kind, started, ends, target, shotType, fire }
        : null;
    }
    case 'release': {
      const tile = tileOf(value['tile'], map);
      const { explosive } = value;
      return typeof explosive === 'string' && tile !== null ? { kind, started, ends, explosive, tile } : null;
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
    case 'bomb': {
      const tile = tileOf(value['tile'], map);
      const { explosive } = value;
      return typeof explosive === 'string' && tile !== null ? { kind: 'bomb', explosive, tile } : null;
    }
    case 'face': {
      const { facing, kneeling, lean } = value;
      return isFacing(facing) && typeof kneeling === 'boolean' && isLean(lean)
        ? { kind: 'face', facing, kneeling, lean }
        : null;
    }
    default:
      return null;
  }
}

function orderOfValue(value: unknown, map: CombatMap): TacticalOrder | null {
  const request = orderRequestOf(value, map);
  if (request === null || !isRecord(value)) {
    return null;
  }
  const { by, given, fired, decision, token } = value;
  if ((by !== 'ai' && by !== 'input') || !isTime(given, 0) || typeof fired !== 'boolean') {
    return null;
  }
  // Only a Use explosive that the Tactical AI gave is marked as given by a decision or as one that spent an Explosive
  // token.
  const marked = by === 'ai' && request.kind === 'bomb';
  if (
    (decision !== undefined && (decision !== true || !marked)) ||
    (token !== undefined && (token !== true || !marked))
  ) {
    return null;
  }
  return {
    ...request,
    by,
    given,
    fired,
    ...(decision === true ? { decision } : {}),
    ...(token === true ? { token } : {}),
  };
}

function combatantOfValue(
  entry: unknown,
  map: CombatMap,
  build: TacticalBuild,
  explosives: readonly Explosive[],
): TacticalCombatant | null {
  if (!isRecord(entry)) {
    return null;
  }
  const carried = carriedOfValue(entry['explosives'], explosives, 1);
  // A Release and a Use explosive name an Explosive of the Tactical combat.
  const names = (value: unknown): boolean =>
    !isRecord(value) ||
    !('explosive' in value) ||
    explosives.some((explosive) => explosive.id === value['explosive']);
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
  const { id, side, name, weapon, facing, kneeling, lean, raised, stance, stanceChoice, task, ai } = entry;
  const { skillHundredths, healthHundredths, maxHealth, exhaustionHundredths, weaponDamage, armor } = entry;
  const { currentArmor, fireTeam, invincible } = entry;
  const boundFrom = entry['boundFrom'] === null ? null : tileOf(entry['boundFrom'], map);
  // A state kept before the Tiles on which the last Bounds started were held has none of them.
  const boundStartsValue = entry['boundStarts'] ?? [];
  const boundStarts =
    Array.isArray(boundStartsValue) && boundStartsValue.length <= 2
      ? boundStartsValue.map((each: unknown) => tileOf(each, map))
      : null;
  const settledValue = entry['settled'];
  const settled =
    isRecord(settledValue) &&
    typeof settledValue['target'] === 'string' &&
    isMeasure(settledValue['spread'], 0, Number.MAX_VALUE)
      ? { target: settledValue['target'], spread: settledValue['spread'] }
      : null;
  const lastStepValue = entry['lastStep'];
  const lastStep =
    isRecord(lastStepValue) && isStepType(lastStepValue['stepType']) && isTime(lastStepValue['at'], 0)
      ? { stepType: lastStepValue['stepType'], at: lastStepValue['at'] }
      : null;
  if (
    carried === null ||
    (invincible !== undefined && invincible !== true) ||
    !names(entry['action']) ||
    !names(entry['order']) ||
    tile === null ||
    taskTile === null ||
    !isWhole(fireTeam, 0, 1_000_000) ||
    (entry['boundFrom'] !== null && boundFrom === null) ||
    boundStarts === null ||
    boundStarts.some((each) => each === null) ||
    handling === null ||
    (entry['action'] !== null && action === null) ||
    (entry['order'] !== null && order === null) ||
    (leftValue !== null && left === null) ||
    (settledValue !== null && settled === null) ||
    (lastStepValue !== null && lastStep === null) ||
    typeof id !== 'string' ||
    typeof name !== 'string' ||
    typeof weapon !== 'string' ||
    !isSide(side) ||
    !isFacing(facing) ||
    typeof kneeling !== 'boolean' ||
    !isLean(lean) ||
    typeof raised !== 'boolean' ||
    !isStance(stance) ||
    !isTask(task) ||
    (stanceChoice !== null && !isStance(stanceChoice)) ||
    !isRecord(ai) ||
    !isTime(ai['decided'], 0) ||
    (ai['decideAt'] !== null && !isTime(ai['decideAt'], 0)) ||
    (ai['reflexAt'] !== null && !isTime(ai['reflexAt'], 0)) ||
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
    ...derivedValues(combatValuesOf(values), handling, build),
    explosives: carried,
    ...(invincible === true ? { invincible } : {}),
    tile,
    facing,
    kneeling,
    lean,
    raised,
    action,
    settled,
    lastStep,
    left,
    order,
    stance,
    stanceChoice,
    task,
    taskTile,
    fireTeam,
    boundFrom,
    boundStarts: boundStarts.filter((each): each is TilePosition => each !== null),
    ai: { decided: ai['decided'], decideAt: ai['decideAt'], reflexAt: ai['reflexAt'] },
  };
}

/** What the Tactician of a side has settled, as a value holds it, or null. */
function tacticianOfValue(value: unknown, map: CombatMap | null): TacticalTactician | null {
  if (!isRecord(value)) {
    return null;
  }
  const { pathfinder, bounding, boundSince, bounds, flanking, flanked, flankSince, tokensBack } = value;
  const flankTile = value['flankTile'] === null || map === null ? null : tileOf(value['flankTile'], map);
  if (
    (pathfinder !== null && typeof pathfinder !== 'string') ||
    (bounding !== null && bounding !== 0 && bounding !== 1) ||
    !isTime(boundSince, 0) ||
    !Array.isArray(bounds) ||
    bounds.length > 1000 ||
    !bounds.every((mean) => isWhole(mean, 0)) ||
    (flanking !== null && flanking !== 0 && flanking !== 1) ||
    (value['flankTile'] !== null && flankTile === null) ||
    // A side has a flanked opponent and Flanking Fire teams only while it has a Flank Tile, and Flanking Fire teams
    // only in Bounding overwatch.
    (flankTile === null
      ? flanked !== null || flanking !== null || flankSince !== 0
      : typeof flanked !== 'string') ||
    (flanking !== null && bounding === null) ||
    !isTime(flankSince, 0) ||
    !Array.isArray(tokensBack) ||
    tokensBack.length > 100_000 ||
    !tokensBack.every((at) => isTime(at, 0))
  ) {
    return null;
  }
  return {
    pathfinder,
    bounding,
    boundSince,
    bounds: bounds,
    flanking,
    flanked: flanked as string | null,
    flankTile,
    flankSince,
    tokensBack: tokensBack,
  };
}

/**
 * TAI, Decisions: the decision under way of a side that a value holds, or undefined where it is none: one for a
 * Combatant of that side that is Able to fight, started no later than the time, with Tiles of the Combat map, and with
 * fewer Tile scores than Tiles but at least one, since a decision weighs at least one Tile in the Tick it starts and
 * ends in the Tick in which it weighs the last.
 */
function thinkingOfValue(
  value: unknown,
  side: Side,
  map: CombatMap,
  combatants: readonly TacticalCombatant[],
  time: number,
): TacticalThinking | null | undefined {
  if (value === null) {
    return null;
  }
  if (!isRecord(value)) {
    return undefined;
  }
  const { combatant, started, tiles, scores } = value;
  const thinker = combatants.find((item) => item.id === combatant);
  if (
    thinker === undefined ||
    thinker.side !== side ||
    thinker.condition !== 'ableToFight' ||
    typeof combatant !== 'string' ||
    !isTime(started, 0, time) ||
    !Array.isArray(tiles) ||
    !Array.isArray(scores) ||
    scores.length < 1 ||
    scores.length >= tiles.length ||
    !scores.every(
      (score: unknown) => score === null || (typeof score === 'number' && Number.isSafeInteger(score)),
    )
  ) {
    return undefined;
  }
  const read: TilePosition[] = [];
  for (const tile of tiles as unknown[]) {
    const position = tileOf(tile, map);
    if (position === null) {
      return undefined;
    }
    read.push(position);
  }
  return { combatant, started, tiles: read, scores: scores as (number | null)[] };
}

/**
 * The lists of the Combatants at Begin that `begunOfValue` read, each with what it was read against. A state that
 * holds such a list again, e.g. one the Combat simulator V2 made of the changes the Worker sent and the state it holds,
 * has it taken as it is: it is frozen, so nobody changed it, and it was read against the same Game build, Combat map,
 * Explosives, and rules, so it would be read to the same list again.
 */
const begunRead = new WeakMap<
  object,
  {
    readonly build: TacticalBuild;
    readonly map: CombatMap;
    readonly explosives: readonly Explosive[];
    readonly rules: ShotRules;
    readonly ai: TacticalAiRules;
  }
>();

/** The Combatants at Begin a value holds, read as `combatantsOfValue` reads them and weighed exactly; else null. */
function begunOfValue(
  value: unknown,
  map: CombatMap,
  build: TacticalBuild,
  explosives: readonly Explosive[],
  rules: ShotRules,
  ai: TacticalAiRules,
): TacticalCombatant[] | null {
  const read = typeof value === 'object' && value !== null ? begunRead.get(value) : undefined;
  if (
    read !== undefined &&
    Object.isFrozen(value) &&
    read.build === build &&
    read.map === map &&
    deepEqual(read.explosives, explosives) &&
    deepEqual(read.rules, rules) &&
    deepEqual(read.ai, ai)
  ) {
    return value as TacticalCombatant[];
  }
  const begun = combatantsOfValue(value, map, build, explosives);
  if (begun === null || !weighedExactly(rules, ai, begun)) {
    return null;
  }
  begunRead.set(begun, { build, map, explosives, rules, ai });
  return begun;
}

function combatantsOfValue(
  value: unknown,
  map: CombatMap,
  build: TacticalBuild,
  explosives: readonly Explosive[],
): TacticalCombatant[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const list: TacticalCombatant[] = [];
  const ids = new Set<string>();
  const taken = new Set<number>();
  for (const entry of value as unknown[]) {
    const combatant = combatantOfValue(entry, map, build, explosives);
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
 * The states the engine handed out, each with the Game build it was made for. Each is frozen in depth, so nobody can
 * change it, and the Session API takes it back with no copy and no check. A state that a caller built or changed, e.g.
 * one read back from a save or spread into a new object, is not among them and is checked in full, since the rules
 * act on what it holds without a defect only once it passed.
 */
const issued = new WeakMap<object, TacticalBuild>();

/**
 * Hands a state out of the engine: freezes it in depth and keeps that it was made for this Game build. Only the state
 * itself is kept as frozen, as `deepFreezeWhole` keeps it, and not each value within it: a state is handed back whole,
 * and the screen takes one from its Worker at every frame, whose check makes about 200 values anew, e.g. its
 * Combatants. Keeping each of them made the set of what is kept as frozen grow so fast that adding to it held up a
 * frame for 20 to 60 ms every few seconds. A value within a state that is handed back on its own is copied.
 */
export function issue(state: TacticalCombatState, build: TacticalBuild): TacticalCombatState {
  deepFreezeWhole(state);
  issued.set(state, build);
  return state;
}

/** The Combat map that `mapInOrder` found in order last, with the kinds of Piece it was found so for. */
let mapKept: { readonly map: CombatMap; readonly pieces: PieceCatalog } | null = null;

/**
 * The Combat map read from a value, where it names only kinds of Piece of the Game build and no two of its Tile
 * objects fill one Tile; else null. A Tactical combat hands the same Combat map to one operation after another, so
 * where the value holds again what the last one held, that Combat map itself is handed back: what the engine keeps
 * for a Combat map, e.g. where its Pieces stand, is then formed once for a Tactical combat and not for each operation.
 */
function mapInOrder(read: CombatMap | null, pieces: PieceCatalog): CombatMap | null {
  if (read === null) {
    return null;
  }
  if (
    mapKept !== null &&
    mapKept.pieces === pieces &&
    mapKept.map.id === read.id &&
    sameCombatMap(mapKept.map, read)
  ) {
    return mapKept.map;
  }
  if (combatMapShapeProblems(read, pieces).length > 0) {
    return null;
  }
  mapKept = { map: read, pieces };
  return read;
}

/**
 * The Tactical combat state a value handed to an operation is, or null when it is not one. It checks what the rules
 * rely on, e.g. that every Combatant stands on a Tile of the Combat map and no two that are Able to fight on one, so
 * that a state that passes can be acted on without a defect. What follows from other values, e.g. the effective skill
 * of a Combatant, is worked out again and not believed.
 */
export function tacticalCombatStateOf(value: unknown, build: TacticalBuild): TacticalCombatState | null {
  if (typeof value === 'object' && value !== null && issued.get(value) === build) {
    // A state that the engine handed out for this Game build is one it checked or made by the rules, and nobody can
    // have changed it since, so it is not checked again.
    return value as TacticalCombatState;
  }
  if (!isRecord(value) || value['format'] !== TACTICAL_COMBAT_FORMAT) {
    return null;
  }
  // The Combat map names only kinds of Piece of the Game build, and no two of its Tile objects fill one Tile.
  const map = mapInOrder(combatMapOfValue(value['map']), build.pieces);
  const rules = rulesOf(value['rules']);
  const ai = aiRulesOf(value['ai']);
  const log = timedOf(value['log'], null) as TacticalLogEntry[] | null;
  const inputs = timedOf(value['inputs'], 'input') as TacticalInputRecord[] | null;
  const { seed, openDoors, stage, time, aiOn, retreating, aiMayRetreat, startRating, shots, outcome } = value;
  const tacticians = isRecord(value['tacticians']) ? value['tacticians'] : {};
  const agentsTactician = tacticianOfValue(tacticians['agents'], map);
  const enemiesTactician = tacticianOfValue(tacticians['enemies'], map);
  const lastDecision = isRecord(value['lastDecision']) ? value['lastDecision'] : {};
  const decidedAt = (side: Side): number | null | undefined => {
    const at = lastDecision[side];
    return at === null ? null : isTime(at, 0, isTime(time, 0) ? time : 0) ? at : undefined;
  };
  const agentsDecided = decidedAt('agents');
  const enemiesDecided = decidedAt('enemies');
  if (
    agentsDecided === undefined ||
    enemiesDecided === undefined ||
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
  const explosives = explosivesOfValue(value['explosives']);
  const broken = brokenOfValue(value['broken'], map, layoutOf(map, build.pieces), build.pieces);
  const burning = burningOfValue(value['burning'], map);
  const underWay = explosives === null ? null : underWayOfValue(value['underWay'], map, explosives);
  if (explosives === null || broken === null || burning === null || underWay === null) {
    return null;
  }
  const combatants = combatantsOfValue(value['combatants'], map, build, explosives);
  const begun =
    value['begun'] === null ? null : begunOfValue(value['begun'], map, build, explosives, rules, ai);
  if (
    combatants === null ||
    (value['begun'] !== null && begun === null) ||
    !weighedExactly(rules, ai, combatants)
  ) {
    return null;
  }
  const thinking = isRecord(value['thinking']) ? value['thinking'] : {};
  const agentsThinking = thinkingOfValue(thinking['agents'], 'agents', map, combatants, time);
  const enemiesThinking = thinkingOfValue(thinking['enemies'], 'enemies', map, combatants, time);
  if (agentsThinking === undefined || enemiesThinking === undefined) {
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
    explosives,
    broken,
    burning,
    underWay,
    combatants,
    begun,
    aiOn: { agents: aiOn['agents'], enemies: aiOn['enemies'] },
    tacticians: { agents: agentsTactician, enemies: enemiesTactician },
    lastDecision: { agents: agentsDecided, enemies: enemiesDecided },
    thinking: { agents: agentsThinking, enemies: enemiesThinking },
    retreating,
    aiMayRetreat,
    startRating,
    shots,
    inputs,
    outcome: ended ? (outcome as CombatOutcome) : null,
    log,
    // The Decision trace steers no rule, so only its shape is checked.
    trace: Array.isArray(value['trace']) ? (value['trace'] as TacticalTraceEntry[]) : null,
    traceDue:
      Array.isArray(value['trace']) && isRecord(value['traceDue'])
        ? (value['traceDue'] as Record<string, DueReason>)
        : Array.isArray(value['trace'])
          ? {}
          : null,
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
  rules: ShotRules,
  ai: TacticalAiRules,
  combatants: readonly Pick<TacticalCombatant, 'side' | 'handling' | 'weaponDamage'>[],
): boolean {
  const taskFactor = Math.max(ai.advanceCaution, ai.holdPositionCaution, ai.fallBackCaution);
  // Caution is at most caution × (1 + wounded_caution) × Task factor, here in hundredths and rounded up.
  const caution = floorDiv(ai.caution * taskFactor * (100 + ai.woundedCaution), 10_000) + 1;
  return SIDES.every((side) => {
    // The Damage rates of a side together, each at the greatest Hit chance of every Fire, in hundredths and rounded
    // up.
    let rates = 0;
    for (const combatant of combatants) {
      if (combatant.side === side) {
        rates += damageRateBound(rules, combatant.handling, combatant.weaponDamage);
      }
    }
    return caution * rates * Math.max(1, ai.routeExposureWeight) * ai.reachTime < EXACT / 4;
  });
}

/**
 * TAI, Damage rate: a number that no Damage rate of a Combatant exceeds, in hundredths: the Damage rate of the Shot
 * type that gives the greatest when every Fire has the greatest Hit chance, rounded up.
 */
export function damageRateBound(rules: ShotRules, handling: WeaponHandling, weaponDamage: number): number {
  let greatest = 0;
  for (const shotType of handling.shotTypes) {
    const hits = 1000 * rules.shotTypes[shotType].fires;
    greatest = Math.max(greatest, floorDiv(hits * weaponDamage, shotTime(rules, handling, shotType)) + 1);
  }
  return greatest;
}

/** TCOMBAT, Time: a time in whole Time Units, rounded down, e.g. 55 for 552 Ticks. */
export function timeUnitsOf(time: number): number {
  return Math.floor(time / TIME_UNIT);
}
