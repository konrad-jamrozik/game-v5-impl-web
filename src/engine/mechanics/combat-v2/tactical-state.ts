/**
 * TCOMBAT, Course of a Tactical combat: the state of a Tactical combat. It is one JSON value that holds everything the
 * rules of TCOMBAT, TDETECT, TSTRAIN, and TAI read: the Combat map, the parameter values at the start, the seed, the
 * time, each Combatant with its Attributes, its Weapon with its Weapon handling, its Armor, the Tactical action it is
 * making, its Tactical order and its Stance, what the fight has done to it, and what the other side knows of it, each
 * Tactical input with its time, and the Tactical log. The next state follows from the state, the CombatParameters of
 * the Game build, and the next Tactical input, so nothing here keeps anything: the caller holds the state and hands it
 * back.
 *
 * Every time is a whole number of Ticks. The time of a Tactical combat is counted from 0 at Begin. A Spread and a point
 * at which a shot ended measure the ground, so they are held as the floating-point numbers they are.
 */
import {
  tacticalDetectionParametersOfValue,
  tacticalStrainParametersOfValue,
  type CombatParametersGdr,
  type CombatantArchetypeGdr,
  type TacticalAiParametersGdr,
  type TacticalCombatParametersGdr,
  type TacticalDetectionParametersGdr,
  type TacticalStrainParametersGdr,
  type WeaponGdr,
} from '../../../gdr/index.ts';
import { deepEqual, deepFreezeWhole, isPermittedSeed } from '../../../kernel/index.ts';
import type { CombatOutcome } from '../../state/types.ts';
import { damageBounds } from '../combat/combat.ts';
import { ATTRIBUTES, ATTRIBUTE_MAX, TERROR_MAX, type Attribute, type Attributes } from './attributes.ts';
import { TILE_VOXELS, WEAPON_CARRIES, type VoxelPoint, type WeaponCarry } from './bodies.ts';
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
import { probeEnd, probeStart, probing } from './probes.ts';
import {
  SHOT_TYPES,
  TICK,
  TIME_UNIT,
  type ShotRules,
  type ShotType,
  type ShotTypeValues,
  type WeaponHandling,
} from './shots.ts';

/** The version of the shape of a Tactical combat state as a JSON value. */
export const TACTICAL_COMBAT_FORMAT = 31;

/** TCOMBAT, Glossary, Combat mode: whether both sides act at once, or one side after the other. */
export const COMBAT_MODES = ['simultaneous', 'turnBased'] as const;

export type CombatMode = (typeof COMBAT_MODES)[number];

/** The Combat modes as the Glossary names them. */
export const COMBAT_MODE_NAMES: Readonly<Record<CombatMode, string>> = {
  simultaneous: 'Simultaneous',
  turnBased: 'Turn-based',
};

/** The CombatParameters of the Game build, which a Tactical combat reads for the damage outcome, and its kinds of Piece. */
export interface TacticalBuild {
  readonly combatParameters: CombatParametersGdr;
  /** TCOMBAT, PieceKind and PieceMaterial: the kinds of Piece of the Game build, with the Voxels of each. */
  readonly pieces: PieceCatalog;
  /** The Weapons of the Game build, by their identifiers. */
  readonly weapons: ReadonlyMap<string, WeaponGdr>;
}

/**
 * TCOMBAT, TacticalCombatParameters: the values a Tactical combat started with: each time a whole number of Ticks, and
 * each factor and each angle in hundredths.
 */
export interface TacticalRules extends ShotRules {
  /** TCOMBAT, Combatants out of the fight: the share of its `health` that leaves a Combatant Incapacitated. */
  readonly incapacitatedHealthShare: number;
  /** The time of a Rotation. */
  readonly rotationTime: number;
  /** The time of a Kneel, of a Stand up, and of a Lean out or a Lean back. */
  readonly kneelTime: number;
  readonly standUpTime: number;
  readonly leanTime: number;
  /** TCOMBAT, Strikes: the time of a Blow, and the effective weapon damage one that hits has. */
  readonly blowTime: number;
  readonly blowDamage: number;
  /** The Strike chance between two of one melee skill, and the least and the greatest there are, in hundredths. */
  readonly strikeChance: number;
  readonly leastStrikeChance: number;
  readonly greatestStrikeChance: number;
  /** TCOMBAT, Release: the reach of the Throw scatter for each Tile of the distance thrown, in hundredths. */
  readonly throwScatter: number;
  /** TCOMBAT, Burning Tiles: the time from one burn of a Combatant on a Burning Tile to the next. */
  readonly burnInterval: number;
  /** The damage outcome of a burn. */
  readonly burnDamage: number;
  /** How long a Tile burns before a Door on one of its Edges burns through. */
  readonly doorBurnTime: number;
  /** TCOMBAT, Phases: how much time each Combatant has in a Phase of a Turn-based Tactical combat. */
  readonly phaseTime: number;
  /** TCOMBAT, Burning Tiles: for how many Combat rounds flames burn in a Turn-based Tactical combat. */
  readonly burnRounds: number;
  /** TCOMBAT, Held back: the share, in hundredths, of its time that a Combatant which was Ducking has in a Phase. */
  readonly duckingTimeShare: number;
  /**
   * TCOMBAT, Reaction shots: how many times what the Combatant that acts has of its Time left times its `reflexes` an
   * opponent must have to answer it, in hundredths.
   */
  readonly reactionLead: number;
  /** TCOMBAT, End of a Tactical combat: the time at which a Tactical combat ends whatever its state. */
  readonly timeLimit: number;
}

/**
 * TAI, TacticalAiParameters: the values with which the Tactical AI of a Tactical combat started. Each time is a whole
 * number of Ticks, each distance a whole number of Tiles, and each weight in hundredths. `expectedBurns` is a whole number
 * of burns from 0 to 20. `leastExplosiveTokens` and `combatantsPerExplosiveToken` are whole numbers, and `coverValue` is
 * in hundredths of health.
 */
export interface TacticalAiRules {
  readonly reactionDelay: number;
  readonly unseenReactionDelay: number;
  readonly rethinkTime: number;
  readonly holdRadius: number;
  /** TAI, Tactical order of a decision: how much hitting an opponent who is not Spotted counts, in hundredths. */
  readonly unspottedWeight: number;
  /** TAI, Tactical order of a decision: what a point of Suppression that a shot brings counts for, as health. */
  readonly suppressionValue: number;
  /** TAI, Tactical order of a decision: what a point of Stun counts for, as health. */
  readonly stunWeight: number;
  readonly friendlyFireWeight: number;
  readonly expectedBurns: number;
  /** TAI, Explosive tokens: the fewest Explosive tokens a side holds at Begin. */
  readonly leastExplosiveTokens: number;
  /** TAI, Explosive tokens: how many Combatants of a side give it one Explosive token at Begin, beyond the fewest. */
  readonly combatantsPerExplosiveToken: number;
  /** TAI, Explosive tokens: the time from the Release of an Explosive to when its Explosive token comes back. */
  readonly explosiveTokenTime: number;
  /** TAI, Tactical order of a decision: what a Blast value counts for an opponent whose cover the Blast brings down. */
  readonly coverValue: number;
  /** TAI, Fire teams: about how many Combatants a Fire team has. */
  readonly planTeamSize: number;
  /** TAI, Goal Tiles: how far apart, in Tiles, the Fire teams of a side keep at the most. */
  readonly planTeamDistance: number;
  /** TAI, Search: how long after an opponent was last seen or heard their side fights them, rather than looks for them. */
  readonly lostContactTime: number;
}

/**
 * TDETECT, TacticalDetectionParameters, and TSTRAIN, TacticalStrainParameters: the values a Tactical combat started
 * with, as their GDRs hold them.
 */
export type TacticalDetectionRules = Omit<TacticalDetectionParametersGdr, 'type' | 'id'>;
export type TacticalStrainRules = Omit<TacticalStrainParametersGdr, 'type' | 'id'>;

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

/** TAI, Stances that say where: on which side of its opponents a Combatant with the Stance Flank goes round them. */
export const FLANK_SIDES = ['left', 'right'] as const;

export type FlankSide = (typeof FLANK_SIDES)[number];

/** TAI, Stances that say where: what a Set Stance input said beside the Stance. */
export interface StanceGiven {
  /** The Tile on which the Combatant stood then. */
  readonly from: TilePosition;
  /** The Tile that the input named, around which the Combatant is to be; null where it named none. */
  readonly tile: TilePosition | null;
  /** The side on which it is to go round, as seen from `from` toward the opponents; null where the input named none. */
  readonly flank: FlankSide | null;
}

/** TAI, Glossary: the Tasks. */
export type Task = 'advancing' | 'overwatching' | 'flanking' | 'holding' | 'fallingBack';

export const TASKS: readonly Task[] = ['advancing', 'overwatching', 'flanking', 'holding', 'fallingBack'];

/** The Tasks as the Glossary names them. */
export const TASK_NAMES: Readonly<Record<Task, string>> = {
  advancing: 'Advancing',
  overwatching: 'Overwatching',
  flanking: 'Flanking',
  holding: 'Holding',
  fallingBack: 'Falling back',
};

/** TAI, Glossary: a Fire team of a side, by its place among the Fire teams of the side, from 0 for the first. */
export type FireTeam = number;

/** TAI, Search: the search of a side that knows of no opponent. */
export interface TacticalSearch {
  /** The Tile at which the search started. */
  readonly from: TilePosition;
  /** TAI, Glossary: the Search Tile. */
  readonly tile: TilePosition;
  /**
   * The Tiles that the side has had in sight since the search started: a hexadecimal digit for each four Tiles, in
   * the order of their indexes, the first of the four its highest bit.
   */
  readonly seen: string;
}

/** TAI, Glossary: what a Plan has its Fire team do. */
export const PLAN_KINDS = ['search', 'moveUp', 'hold', 'attack', 'flank', 'fallBack'] as const;

export type PlanKind = (typeof PLAN_KINDS)[number];

export const PLAN_KIND_NAMES: Readonly<Record<PlanKind, string>> = {
  search: 'Search',
  moveUp: 'Move up',
  hold: 'Hold',
  attack: 'Attack',
  flank: 'Flank',
  fallBack: 'Fall back',
};

/** TAI, Glossary: the Job kinds, i.e. what a Team leader may have a Combatant of its Fire team do. */
export const JOB_KINDS = [
  'attack',
  'pin',
  'goRound',
  'goIn',
  'watch',
  'hold',
  'moveUp',
  'search',
  'fallBack',
] as const;

export type JobKind = (typeof JOB_KINDS)[number];

/** TAI, Plans: what one Combatant does in a Plan. */
export interface TacticalJob {
  /** The Combatant, by their id. */
  readonly combatant: string;
  readonly kind: JobKind;
  /** The opponent whom it is about, by their id, e.g. the one who is to be pinned; null where it is about none. */
  readonly against: string | null;
  /**
   * The Tiles of the way that the Team leader has in mind for it, by their indexes, from the one on which the Combatant stood
   * when it was settled, e.g. the way round an opponent; that Tile alone where the Combatant finds their Tile themselves.
   */
  readonly way: readonly number[];
  /** Whether they Kneel at the end of that way, and which way they look there; null where that is up to them. */
  readonly kneeling: boolean;
  readonly facing: Facing | null;
  /**
   * Whether others cover them meanwhile: those who pin the opponent whom it is about, or who have their weapons trained on
   * the closed Door by which they go in. They wait for that before they come into view.
   */
  readonly covered: boolean;
  /** The current health they had when the Plan was last looked at, in hundredths, which tells whether they were hit since. */
  readonly health: number;
  /**
   * The Tiles on which they were at the start of the last Phases in which they went somewhere, by their indexes, the latest
   * first, so that they do not go back on themselves.
   */
  readonly trail: readonly number[];
  /**
   * When they last had something to do, i.e. made a Step, had a known opponent in sight, or was under fire, so that nobody
   * waits behind cover while the others fight.
   */
  readonly busy: number;
}

/** How many Tiles `TacticalJob.trail` holds at the most. */
export const TRAIL = 3;

/**
 * TAI, Decisions: what a Combatant has settled to do in a Simultaneous Tactical combat: where they go, with which body they
 * are there, and at whom they shoot from there. They do the whole of it, and weigh anew once it is done, or when
 * something happens that they did not count on.
 */
export interface TacticalPlay {
  /** Until when it holds at the latest. */
  readonly until: number;
  /** The Tiles of their way, by their indexes, from where they stood to where they go; one Tile for whoever stays. */
  readonly way: readonly number[];
  readonly stepType: StepType;
  /** Whether the last Step of the way is a Cautious one all the same, so that they come into view with their weapon up. */
  readonly cautious: boolean;
  readonly kneeling: boolean;
  readonly lean: Direction | null;
  /** At whom they shoot from there, how, and how often still; null and 0 where they shoot at nobody. */
  readonly target: string | null;
  readonly shotType: ShotType | null;
  readonly shots: number;
  /** A Strike or a Use explosive from where they stand; null for none. */
  readonly order: TacticalOrderRequest | null;
  /** Whether they have been given the next of these shots, or that Strike or Use explosive. */
  readonly given: boolean;
  /** Whether they reload once they are there. */
  readonly reloads: boolean;
  /** Whether they only wait for a while before they go somewhere. */
  readonly waits: boolean;
  /**
   * When they set out, or lean out, so that they come into the view of an opponent together with another of their side, and
   * who that one is; until then they wait. `along` is null for whoever does what they do alone, and at once.
   */
  readonly from: number;
  readonly along: string | null;
  /**
   * The Tile for which they have set out, and how much a Tile must draw them at the least to count as ahead, where they
   * stop on the way to look about first; null where they do not.
   */
  readonly ahead: { readonly tile: number; readonly least: number } | null;
  /** How often they have turned there to look about. */
  readonly looks: number;
  /** From which Tile they last looked past a corner, by its index, and when; null where they have not. */
  readonly looked: { readonly tile: number; readonly at: number } | null;
  /** What they counted on: what their Job was, their health, whether they were Ducking, and whom they had in sight. */
  readonly job: string;
  readonly health: number;
  readonly ducking: boolean;
  readonly sees: readonly string[];
  /** Whether none of the opponents who had them in sight could shoot at them for a while. */
  readonly quiet: boolean;
}

/** TAI, Plans: a Plan of the Tactician of a side for one Fire team. */
export interface TacticalPlan {
  readonly fireTeam: FireTeam;
  readonly kind: PlanKind;
  /** TAI, Goal Tiles: the index of the Goal Tile of the Fire team; null while it has somebody to fight. */
  readonly goal: number | null;
  /** TAI, Plans, Flank: on which side of the opponents it goes round; null where it goes round on none. */
  readonly round: FlankSide | null;
  /** When the Phase started for which it was made, and when it was last settled, i.e. in that Phase or at its start. */
  readonly made: number;
  readonly looked: number;
  /** When the Fire team last harmed an opponent or was harmed, from which its patience counts. */
  readonly engaged: number;
  /**
   * The opponents it was made against, by their ids, each with the index of the Tile on which the side took it to be,
   * whether the side took it to come on from there, and the health it had as far as the side knew.
   */
  readonly against: readonly {
    readonly combatant: string;
    readonly tile: number;
    readonly comes: boolean;
    readonly health: number;
  }[];
  readonly jobs: readonly TacticalJob[];
}

/** TAI, Tactician of a side: what the Tactician of a side has settled. */
export interface TacticalTactician {
  /**
   * TAI, Explosive tokens: when each Explosive token of the side whose Explosive was released comes back, in the order
   * of the Releases; only those that have not come back yet.
   */
  readonly tokensBack: readonly number[];
  /** TAI, Search: the search of the side; null while it has a Contact. */
  readonly search: TacticalSearch | null;
  /** TAI, Search: the Tile of the Contact of the side that ended last; null while none has ended. */
  readonly lost: TilePosition | null;
  /** TAI, Plans: the Plans of the side, one for each Fire team. */
  readonly plans: readonly TacticalPlan[];
}

/** The Tactician of a side before the fight. */
export const NO_TACTICIAN: TacticalTactician = {
  tokensBack: [],
  search: null,
  lost: null,
  plans: [],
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

/** Whether a Combatant is Able to fight, and what it is when it is not. */
export type TacticalCondition = 'ableToFight' | 'incapacitated' | 'dead';

/** TSTRAIN, Losing one's nerve: what an Unnerved Combatant does. */
export const UNNERVED_KINDS = ['freezing', 'fleeing', 'firingWildly'] as const;

export type UnnervedKind = (typeof UNNERVED_KINDS)[number];

/** What an Unnerved Combatant does, as the Glossary names it. */
export const UNNERVED_NAMES: Readonly<Record<UnnervedKind, string>> = {
  freezing: 'Freezing',
  fleeing: 'Fleeing',
  firingWildly: 'Firing wildly',
};

/** TDETECT, Detection in the state and the Tactical log: how a side came to have a Contact. */
export type ContactSense = 'saw' | 'heard';

/**
 * TDETECT, When a Detection roll is made: a Combatant whose Detection roll for a Combatant, or for the Tile of a Contact,
 * failed, with the greatest Detection chance it has had for it since, in percent.
 */
export interface TacticalLook {
  readonly combatant: string;
  readonly chance: number;
}

/**
 * TCOMBAT, Contacts: what a side knows of a Combatant of the other side that is not Spotted: what its Contact shows,
 * and how old it is. The Contact of a Combatant that is Spotted shows what is so, so the state holds none of it.
 */
export interface TacticalContact {
  readonly tile: TilePosition;
  readonly facing: Facing;
  readonly kneeling: boolean;
  readonly lean: Direction | null;
  readonly ducking: boolean;
  readonly healthHundredths: number;
  readonly currentArmor: number;
  /** When the side last saw or heard the Combatant, and by which of the two. */
  readonly at: number;
  readonly by: ContactSense;
  /** TDETECT, How a Contact ends, Found gone: those of the side that have looked at the Tile since. */
  readonly lookedBy: readonly TacticalLook[];
}

/**
 * Who gave a Combatant its Tactical order: the Tactical AI, an Order input, or the Combatant itself while it is
 * Unnerved (TSTRAIN, Losing one's nerve).
 */
export type TacticalSource = 'ai' | 'input' | 'nerve';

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
  /** A Refill lasts what of it an earlier one that was broken off has left to do. */
  | (ActionTimes & { readonly kind: 'kneel' | 'standUp' | 'leanBack' | 'recover' | 'refill' })
  /** A Raise or a Lower, which brings the weapon to the height `to`. */
  | (ActionTimes & { readonly kind: 'raise' | 'lower'; readonly to: WeaponCarry })
  /** A Lean out toward `to`. */
  | (ActionTimes & { readonly kind: 'leanOut'; readonly to: Direction })
  | (ActionTimes & {
      readonly kind: 'aim';
      readonly target: string;
      readonly shotType: ShotType;
      /**
       * TCOMBAT, Course of a Tactical combat: the Spread of a shot, in degrees, that a Fire would have had in the Tick
       * in which the Aim started; null where the state was kept before it was held.
       */
      readonly startSpread: number | null;
    })
  /** TCOMBAT, Strikes: a Blow at a Combatant. */
  | (ActionTimes & { readonly kind: 'blow'; readonly target: string })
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
  refill: 'Refill',
  lower: 'Lower',
  blow: 'Blow',
  release: 'Release',
};

/** TCOMBAT, Tactical orders: a Tactical order as whoever gives it names it. */
export type TacticalOrderRequest =
  | { readonly kind: 'goTo'; readonly tile: TilePosition; readonly stepType: StepType }
  | { readonly kind: 'shoot'; readonly target: string; readonly shotType: ShotType }
  | { readonly kind: 'strike'; readonly target: string }
  | { readonly kind: 'reload' }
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
   * Whether the last Fire of a Shoot order has been made, so that only its Recover is left of it, or the Blow of a
   * Strike or the Release of a Use explosive has taken effect, so that the Tactical order has ended. A Reload ends once
   * the Magazine is full, whatever this says.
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
  /**
   * TAI, Plans: on a Go to of a Job, the Tiles of the way of the Job, by their indexes, which the Combatant follows as
   * far as the Tile that the Go to names; absent on any other Tactical order, for which it finds its own Path.
   */
  readonly way?: readonly number[];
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
  /** The identifier of its Armor. */
  readonly armor: string;
  /** ATTR, The twelve Attributes: its Attributes. */
  readonly attributes: Attributes;
  /** ATTR, CombatantArchetype: how much the first sight of it frightens an opponent. */
  readonly terror: number;
  /** Its current health, in hundredths of a health point, which starts at its `health` and only falls. */
  readonly healthHundredths: number;
  /** TSTRAIN, Exhaustion of a fight: its exhaustion, in hundredths, which only rises in a Tactical combat. */
  readonly exhaustionHundredths: number;
  /** Its effective weapon damage. */
  readonly weaponDamage: number;
  /** Its effective armor. */
  readonly effectiveArmor: number;
  /** Its current armor, which starts at the effective armor and only falls. */
  readonly currentArmor: number;
  /** TSTRAIN: its Energy, its Suppression, its Morale, and its Stun, each in hundredths. */
  readonly energyHundredths: number;
  readonly suppressionHundredths: number;
  readonly moraleHundredths: number;
  readonly stunHundredths: number;
  /** TSTRAIN, Energy: whether it is Winded. */
  readonly winded: boolean;
  /**
   * TSTRAIN, Suppression: whether its Suppression has it Ducking. One that is Freezing is Ducking too; see `isDucking`.
   */
  readonly ducking: boolean;
  /** TSTRAIN, Stun: whether it is Unconscious. */
  readonly unconscious: boolean;
  /** TSTRAIN, Losing one's nerve: what it does while it is Unnerved, and until when; null while it is not. */
  readonly unnerved: { readonly kind: UnnervedKind; readonly until: number } | null;
  /**
   * TDETECT, When a Detection roll is made: the opponents that have failed to notice it since a Step of it last took
   * effect; none while it is Spotted.
   */
  readonly overlookedBy: readonly TacticalLook[];
  /** TDETECT, Noticing: whether it is Spotted. */
  readonly spotted: boolean;
  /** TSTRAIN, Morale: whether it has been Spotted before. */
  readonly spottedBefore: boolean;
  /**
   * TCOMBAT, Contacts: the Contact that the other side has of it while it is not Spotted; null while it is, and
   * while that side has none.
   */
  readonly contact: TacticalContact | null;
  /** TCOMBAT, Combatants out of the fight: what it is. It follows from its other values; see `conditionOf`. */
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
  /** TCOMBAT, Raise and Lower: at which of the three heights they have their weapon. */
  readonly carry: WeaponCarry;
  /** The Tactical action it is making; null while it waits. */
  readonly action: TacticalAction | null;
  /**
   * TCOMBAT, Spread: the target on which its weapon is settled, with the Spread of the weapon, in degrees; null while
   * it is settled on none.
   */
  readonly settled: { readonly target: string; readonly spread: number } | null;
  /** TCOMBAT, Magazine: how many Fires the Magazine of their weapon still holds. */
  readonly magazine: number;
  /**
   * TCOMBAT, Magazine: how long they have worked on a Refill that they have not finished, in Ticks, from where the next
   * one goes on; 0 for none.
   */
  readonly refilled: number;
  /**
   * TCOMBAT, Unsteadiness: the Step type of its last Step with the time at which that Step took effect; null before
   * its first Step.
   */
  readonly lastStep: { readonly stepType: StepType; readonly at: number } | null;
  /**
   * The Tile its last Step left and the time at which that Step took effect, to which the Tactical AI does not send
   * it straight back; null before its first Step.
   */
  readonly left: { readonly tile: TilePosition; readonly at: number } | null;
  /**
   * TCOMBAT, Time left: how much of its last Phase the Combatant has not spent; absent in a Simultaneous Tactical
   * combat.
   */
  readonly timeLeft?: number;
  /**
   * TCOMBAT, Release: whether it has made a Release since the last Phase of its side started, so that it makes no
   * other in it; absent before its first.
   */
  readonly released?: boolean;
  readonly order: TacticalOrder | null;
  /** TAI, Glossary: the Stance it has. */
  readonly stance: Stance;
  /** The Stance a Set Stance input gave it; null while its Stance is left to the Tactical AI. */
  readonly stanceChoice: Stance | null;
  /** What that input said beside the Stance; null while its Stance is left to the Tactical AI. */
  readonly stanceGiven: StanceGiven | null;
  /** TAI, Glossary: the Task it has. */
  readonly task: Task;
  /** TAI, Fire teams: the Fire team it belongs to. */
  readonly fireTeam: FireTeam;
  /**
   * TAI, Decisions: the time of its last decision, and the time at which a decision falls due before `rethink_time`
   * after that; null when none does.
   */
  readonly ai: {
    readonly decided: number;
    readonly decideAt: number | null;
    /** TAI, Decisions: the same, for what a Combatant that does not go noticed. */
    readonly reactAt: number | null;
    /** What they have settled to do; null where that is done, and always in a Turn-based Tactical combat. */
    readonly play: TacticalPlay | null;
    /** Whether they took another body since they last went somewhere or shot, so that they do not take it back. */
    readonly turned: boolean;
    /**
     * On which Tiles, by their indexes, and with which bodies, by their places in `POSTURES`, and Facings they have been
     * since something new happened, and until when, the latest last; empty in a Turn-based Tactical combat.
     */
    readonly been: readonly {
      readonly tile: number;
      readonly body: number;
      readonly facing: Facing;
      readonly until: number;
    }[];
  };
}

/** What the Tactical AI has under way for a Combatant for whom it has settled nothing yet. */
export const UNDECIDED: TacticalCombatant['ai'] = {
  decided: 0,
  decideAt: null,
  reactAt: null,
  play: null,
  turned: false,
  been: [],
};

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
  /**
   * Set Stance: for one Combatant, for several at once, or for every Combatant of a side; null leaves the Stance to the
   * Tactical AI. Any Stance but Flank may name a Tile, and Flank a side on which to go round.
   */
  | ({
      readonly kind: 'setStance';
      readonly stance: Stance | null;
      readonly tile?: TilePosition;
      readonly flank?: FlankSide;
    } & (
      | { readonly combatant: string }
      | { readonly combatants: readonly string[] }
      | { readonly side: Side }
    ))
  /** Set Tactical AI: turns the Tactical AI of a side on or off. */
  | { readonly kind: 'setTacticalAi'; readonly side: Side; readonly on: boolean }
  /** End Phase: ends the Phase under way, where whoever plays its side does it and not its Tactical AI. */
  | { readonly kind: 'endPhase' };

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
  /** Whether it is a Fire of a Reaction shot; absent for any other. */
  readonly reaction?: true;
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

/**
 * TCOMBAT, Tactical log, Blows, Blasts, and Burns: what one of them did to one Combatant, as a shot that hit it does.
 */
export interface TacticalHarmRecord {
  readonly combatant: string;
  /** The damage outcome. */
  readonly damage: number;
  /** TSTRAIN, Stun: the Stun it added, a whole number. */
  readonly stun: number;
  readonly armorRemoved: number;
  readonly healthRemovedHundredths: number;
  /** What it left the Combatant. */
  readonly left: TacticalCondition;
  /** Whether the Combatant stopped being Able to fight by it. */
  readonly fell: boolean;
}

/** TCOMBAT, Tactical log, Blows: what the entry of a Blow holds. */
export interface TacticalBlowRecord {
  readonly striker: string;
  readonly target: string;
  /** The Tiles the striker and the target stood on. */
  readonly from: TilePosition;
  readonly to: TilePosition;
  /** The Strike chance, in thousandths; null for a Blow whose target was no longer there. */
  readonly strikeChance: number | null;
  /** What it did to the target; null where it hit nobody. */
  readonly harm: TacticalHarmRecord | null;
}

/** TCOMBAT, Tactical log, Releases: what the entry of a Release that took effect holds. */
export interface TacticalReleaseRecord {
  readonly combatant: string;
  /** The identifier of the Explosive. */
  readonly explosive: string;
  /** The Tile the Explosive was sent to. */
  readonly tile: TilePosition;
  /** The Tile on which a thrown Explosive comes down; null for one that is not thrown. */
  readonly landing: TilePosition | null;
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
  /** Each Combatant it harmed, i.e. each that took a damage outcome above 0 or to which it added Stun. */
  readonly harmed: readonly TacticalHarmRecord[];
  /** How many Tiles it set burning. */
  readonly tilesSetBurning: number;
}

/** TCOMBAT, Tactical log, and TAI, Combatants the Tactical AI decides for: one entry, with its time. */
export type TacticalLogEntry =
  | ({ readonly time: number; readonly kind: 'fire' } & TacticalFireRecord)
  | ({ readonly time: number; readonly kind: 'blow' } & TacticalBlowRecord)
  | ({ readonly time: number; readonly kind: 'release' } & TacticalReleaseRecord)
  | ({ readonly time: number; readonly kind: 'blast' } & TacticalBlastRecord)
  /** A burn of a Combatant on a Burning Tile. */
  | ({ readonly time: number; readonly kind: 'burn' } & TacticalHarmRecord)
  /** TDETECT: a Contact that `side` came to have of a Combatant of which it had none, and where it shows it. */
  | {
      readonly time: number;
      readonly kind: 'contact';
      readonly side: Side;
      readonly combatant: string;
      readonly by: ContactSense;
      /**
       * Where a Detection roll brought it: the first Combatant of `side` whose roll succeeded, with its Detection
       * chance in percent; null otherwise.
       */
      readonly noticed: { readonly combatant: string; readonly chance: number } | null;
      readonly tile: TilePosition;
    }
  /** TSTRAIN: a Nerve check, its Probability in thousandths, and what the Combatant does; null where nothing. */
  | {
      readonly time: number;
      readonly kind: 'nerve';
      readonly combatant: string;
      readonly probability: number;
      readonly outcome: UnnervedKind | null;
    }
  /** TSTRAIN: a Combatant fell Unconscious, came to, or was left Incapacitated by its exhaustion. */
  | {
      readonly time: number;
      readonly kind: 'unconscious' | 'cameTo' | 'collapsed';
      readonly combatant: string;
    }
  /** A Tactical input from Begin on. */
  | { readonly time: number; readonly kind: 'input'; readonly input: TacticalInput }
  /** The retreat that the Tactical AI started. */
  | { readonly time: number; readonly kind: 'retreat' }
  /** TCOMBAT, Phases: a Phase started, the `number`th of the Tactical combat, counted from 1. */
  | { readonly time: number; readonly kind: 'phase'; readonly side: Side; readonly number: number }
  | { readonly time: number; readonly kind: 'end'; readonly outcome: CombatOutcome };

/**
 * TAI, Tactical AI in the Session API: one entry of a Decision trace, i.e. one thing the Tactician of a side settled,
 * with its time: a Fire team has another Plan, or other Jobs in the one it has.
 */
export interface TacticalTraceEntry {
  readonly time: number;
  readonly side: Side;
  readonly fireTeam: FireTeam;
  readonly plan: PlanKind;
  readonly round: FlankSide | null;
  readonly jobs: readonly Pick<TacticalJob, 'combatant' | 'kind' | 'against'>[];
}

/** What of a Turn-based Tactical combat, beside its Combatants, is shown only when the time for it has come. */
export type ShownField = 'broken' | 'burning' | 'stage' | 'outcome';

/**
 * TCOMBAT, Phases, Shown: one change that the rules of a Turn-based Tactical combat have made and that the state
 * does not show yet, e.g. a Step that a Combatant is still on its way to end. The rules make one Tactical action after
 * another, each by what the ones before it came to, and only then is it settled when each is shown, so that Tactical
 * actions which do not depend on each other are shown at the same time.
 */
export interface TacticalChange {
  /** The time of the Tactical combat from which it is shown. */
  readonly at: number;
  /**
   * The Combatants, by their places, and the Tiles, by their indices, that it concerns: whatever the rules make after it
   * with one of them is shown no sooner than it.
   */
  readonly units: readonly number[];
  readonly tiles: readonly number[];
  /** What it makes of Combatants, each with its place. */
  readonly combatants: readonly { readonly place: number; readonly now: Partial<TacticalCombatant> }[];
  /** What it makes of the Tactical combat, and the Edges of the Doors it opens. */
  readonly now: Partial<Pick<TacticalCombatState, ShownField>>;
  readonly doors: readonly EdgePosition[];
  /** The Explosive whose Release it is, under way from then on, and the one whose Blast it is, under way no more. */
  readonly sent: ExplosiveUnderWay | null;
  readonly burst: ExplosiveUnderWay | null;
  /** Its entries in the Tactical log, each with the time from which it is shown. */
  readonly log: readonly TacticalLogEntry[];
}

/** TCOMBAT, Phases, Time left: one Tactical action, or one whole Volley, on which a Combatant spent Time left. */
export interface PhaseAction {
  readonly combatant: string;
  /**
   * What they made, with the times of the Tactical combat from which and until which it is shown. That of a Volley is
   * its Aim, and lasts from its Raise to its Recover.
   */
  readonly action: TacticalAction;
  /** What of their Time left they spent on it. */
  readonly cost: number;
  /** Whether it is a Reaction shot, i.e. made in the Phase of the other side. */
  readonly reaction: boolean;
}

/** TCOMBAT, Phases: the Phase under way in a Turn-based Tactical combat. */
export interface TacticalPhase {
  /** The side whose Combatants act in it. */
  readonly side: Side;
  /** Its place among the Phases of the Tactical combat, 1 for the first. */
  readonly number: number;
  /** The time of the Tactical combat from which it is shown, and that at which something of it was shown last. */
  readonly started: number;
  readonly shown: number;
  /** Whether its side has ended it, so that the next one starts once all of it has been shown. */
  readonly ended: boolean;
  /** How many Tactical actions the rules have made; the random outcomes of the next derive from it. */
  readonly acts: number;
  /** How many Phases have gone by since a Combatant was last harmed, or since Begin. */
  readonly quiet: number;
  /** TAI, Phases: the Combatants of the side for which the Tactical AI has settled what they do in the Phase. */
  readonly done: readonly string[];
  /**
   * TAI, Phases: the Tiles that those of the side that have acted in the Phase had in sight in it, as `TacticalSearch`
   * holds them; empty for none and in Plain view. No opponent moves meanwhile, so nobody is there whom they did not see.
   */
  readonly looked: string;
  /** What the rules have made and the state does not show yet, in the order they made it. */
  readonly pending: readonly TacticalChange[];
}

export interface TacticalCombatState {
  readonly format: typeof TACTICAL_COMBAT_FORMAT;
  /** TCOMBAT, Combat mode. */
  readonly mode: CombatMode;
  /** The Phase under way; null in a Simultaneous Tactical combat and during Placement. */
  readonly turn: TacticalPhase | null;
  /**
   * TCOMBAT, Phases: what each Combatant has made since the last Phase of their own side started, i.e. of the Time left
   * that it gave them, in the order the rules made it, whether it has been shown yet or not; empty in a Simultaneous
   * Tactical combat. Only the Tactical AI reads it, for the Tile from which an opponent shot last. It stands beside
   * `turn`, which is another one at every Tick, so that it crosses from the Worker to the screen only when it has changed.
   */
  readonly made: readonly PhaseAction[];
  /** The Combat map as it was at the start: a Door on it that is an Open Door is listed in `openDoors`. */
  readonly map: CombatMap;
  readonly rules: TacticalRules;
  readonly ai: TacticalAiRules;
  readonly detection: TacticalDetectionRules;
  readonly strain: TacticalStrainRules;
  /** TDETECT, Glossary: whether it is in Plain view. */
  readonly plainView: boolean;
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
}

/** TCOMBAT, Combatants: one Combatant as whoever starts a Tactical combat supplies it. */
export interface TacticalCombatantSetup {
  readonly name: string;
  /**
   * Its Attributes, e.g. those of a Combatant archetype: its `health` always, and each other that is not supplied is
   * 100.
   */
  readonly attributes: Readonly<Partial<Record<Attribute, number>>> & { readonly health: number };
  /** Its `terror`, a whole number from 0 to 100; 0 unless this says otherwise. */
  readonly terror?: number;
  /** The identifier of its Weapon, which must have a Weapon handling. */
  readonly weapon: string;
  /** Its effective weapon damage; the `base_weapon_damage` of its Weapon unless this says otherwise. */
  readonly effectiveWeaponDamage?: number;
  /** The identifier of its Armor. */
  readonly armor: string;
  /** Its effective armor; the `base_armor` of its Armor unless this says otherwise. */
  readonly effectiveArmor?: number;
  /** Its current health and its exhaustion, each a Decimal quantity; its `health` and 0 unless these say otherwise. */
  readonly currentHealth?: number;
  readonly exhaustion?: number;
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

/**
 * ATTR, CombatantArchetype: a Combatant of a Combatant archetype as whoever starts a Tactical combat supplies it: with
 * the Attributes, the `terror`, the Weapon, the Armor, and the Explosives of the archetype, unhurt and rested.
 */
export const combatantOfArchetype = (
  archetype: CombatantArchetypeGdr,
  name: string,
): TacticalCombatantSetup => ({
  name,
  attributes: archetype.attributes,
  terror: archetype.terror,
  weapon: archetype.weapon,
  armor: archetype.armor,
  explosives: archetype.explosives,
});

export interface TacticalCombatSetup {
  readonly map: CombatMap;
  readonly agents: readonly TacticalCombatantSetup[];
  readonly enemies: readonly TacticalCombatantSetup[];
  /** A permitted Campaign seed. */
  readonly seed: string;
  /** TCOMBAT, Combat mode: Simultaneous unless this says otherwise. */
  readonly mode?: CombatMode;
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
  /**
   * TDETECT and TSTRAIN in the Session API: TacticalDetectionParameters and TacticalStrainParameters, each with all
   * its properties, that stand for this Tactical combat in place of those of the Game build.
   */
  readonly detectionParameters?: TacticalDetectionRules;
  readonly strainParameters?: TacticalStrainRules;
  /** TDETECT, Plain view: whether the Tactical combat is in Plain view; it is not unless this says so. */
  readonly plainView?: boolean;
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
    hipRaiseShare: parameters.hipRaiseShare,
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
    referenceAttribute: parameters.referenceAttribute,
    attributeExponent: parameters.attributeExponent,
    incapacitatedHealthShare: parameters.incapacitatedHealthShare,
    kneelingAimFactor: parameters.kneelingAimFactor,
    kneelingKickFactor: parameters.kneelingKickFactor,
    unseenAttackerSpread: parameters.unseenAttackerSpread,
    unspottedSpread: parameters.unspottedSpread,
    unsteadinessHalfTime: parameters.unsteadinessHalfTime,
    blowTime: parameters.blowTime,
    blowDamage: parameters.blowDamage,
    strikeChance: parameters.strikeChance,
    leastStrikeChance: parameters.leastStrikeChance,
    greatestStrikeChance: parameters.greatestStrikeChance,
    throwScatter: parameters.throwScatter,
    burnInterval: parameters.burnInterval,
    burnDamage: parameters.burnDamage,
    doorBurnTime: parameters.doorBurnTime,
    phaseTime: parameters.phaseTime,
    burnRounds: parameters.burnRounds,
    duckingTimeShare: parameters.duckingTimeShare,
    reactionLead: parameters.reactionLead,
    timeLimit: parameters.timeLimit,
  };
}

/** The values of TacticalDetectionParameters as a state holds them: all but the Type and the identifier. */
export function tacticalDetectionRulesOf(parameters: TacticalDetectionParametersGdr): TacticalDetectionRules {
  const { type: _type, id: _id, ...rules } = parameters;
  return rules;
}

/** The values of TacticalStrainParameters as a state holds them: all but the Type and the identifier. */
export function tacticalStrainRulesOf(parameters: TacticalStrainParametersGdr): TacticalStrainRules {
  const { type: _type, id: _id, ...rules } = parameters;
  return rules;
}

/** The values of TacticalAiParameters as a state holds them: all but the Type and the identifier. */
export function tacticalAiRulesOf(parameters: TacticalAiParametersGdr): TacticalAiRules {
  const { type: _type, id: _id, ...rules } = parameters;
  return rules;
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

/** The least and the greatest damage outcome of a hit by one of the shots of a Combatant, by `shotDamageBounds`. */
export function damageOutcomesOf(
  combatant: Pick<TacticalCombatant, 'weaponDamage' | 'handling'>,
  build: TacticalBuild,
): Pick<TacticalCombatant, 'leastDamage' | 'greatestDamage'> {
  const bounds = shotDamageBounds(combatant.weaponDamage, combatant.handling, build);
  return { leastDamage: bounds.lo, greatestDamage: Math.max(bounds.lo, bounds.hi) };
}

/**
 * TCOMBAT, Combatants out of the fight: dead at a current health of 0, and Incapacitated by its wounds, by its
 * exhaustion, or while Unconscious. Only the last is ever undone, because in a Tactical combat the current health only
 * falls and the exhaustion only rises.
 */
export function conditionOf(
  combatant: Pick<
    TacticalCombatant,
    'attributes' | 'healthHundredths' | 'exhaustionHundredths' | 'unconscious'
  >,
  { rules, strain }: { readonly rules: TacticalRules; readonly strain: TacticalStrainRules },
): TacticalCondition {
  if (combatant.healthHundredths === 0) {
    return 'dead';
  }
  // The share is in hundredths, and so is the current health: health ≤ share × `health`, in whole numbers.
  return combatant.unconscious ||
    combatant.healthHundredths <= rules.incapacitatedHealthShare * combatant.attributes.health ||
    combatant.exhaustionHundredths >= 100 * strain.collapseExhaustion
    ? 'incapacitated'
    : 'ableToFight';
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isWhole = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;

export const isFacing = (value: unknown): value is Facing => FACINGS.includes(value as Facing);

export const isDirection = (value: unknown): value is Direction => DIRECTIONS.includes(value as Direction);

export const isWeaponCarry = (value: unknown): value is WeaponCarry =>
  WEAPON_CARRIES.includes(value as WeaponCarry);

/** A Lean a value names: a direction, or null for none. */
export const isLean = (value: unknown): value is Direction | null => value === null || isDirection(value);

/** A measure of the ground, e.g. a Spread or a place in Voxels: a floating-point number from `min` to `max`. */
export const isMeasure = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

export const isSide = (value: unknown): value is Side => SIDES.includes(value as Side);

export const isShotType = (value: unknown): value is ShotType => SHOT_TYPES.includes(value as ShotType);

export const isStepType = (value: unknown): value is StepType => STEP_TYPES.includes(value as StepType);

export const isStance = (value: unknown): value is Stance => STANCES.includes(value as Stance);

export const isFlankSide = (value: unknown): value is FlankSide => FLANK_SIDES.includes(value as FlankSide);

/** What a Set Stance input said beside the Stance, as a value holds it, or null. */
function stanceGivenOfValue(value: unknown, map: CombatMap): StanceGiven | null {
  if (!isRecord(value)) {
    return null;
  }
  const from = tileOf(value['from'], map);
  const tile = value['tile'] === null ? null : tileOf(value['tile'], map);
  const { flank } = value;
  return from === null || (value['tile'] !== null && tile === null) || (flank !== null && !isFlankSide(flank))
    ? null
    : { from, tile, flank };
}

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

function rulesOf(value: unknown): TacticalRules | null {
  if (!isRecord(value)) {
    return null;
  }
  const cautiousStep = stepTypeTimesOf(value['cautiousStep']);
  const standardStep = stepTypeTimesOf(value['standardStep']);
  const sprintStep = stepTypeTimesOf(value['sprintStep']);
  const { doorOpeningTime, rotationTime, kneelTime, standUpTime, leanTime, timeLimit } = value;
  const { burnInterval, burnDamage, doorBurnTime, phaseTime, burnRounds, duckingTimeShare, reactionLead } =
    value;
  const { hipRaiseShare, burstInterval, scopedSightAngle, sightRange, referenceAttribute } = value;
  const { attributeExponent } = value;
  const { incapacitatedHealthShare } = value;
  const { kneelingAimFactor, kneelingKickFactor, unseenAttackerSpread, unspottedSpread } = value;
  const { unsteadinessHalfTime, blowTime, blowDamage, strikeChance, leastStrikeChance } = value;
  const { greatestStrikeChance, throwScatter } = value;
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
    !isWhole(hipRaiseShare, 0, 100) ||
    !isTime(burstInterval, TICK, SPAN_MAX) ||
    !isTime(unsteadinessHalfTime, TICK, SPAN_MAX) ||
    !isTime(burnInterval, TICK, SPAN_MAX) ||
    !isWhole(burnDamage, 0, 1_000_000_000) ||
    !isTime(doorBurnTime, TICK, SPAN_MAX) ||
    !isTime(timeLimit, TICK) ||
    !isWhole(scopedSightAngle, 1, 6000) ||
    !isWhole(referenceAttribute, 1, 1_000_000_000) ||
    !isWhole(sightRange, 1, 1_000_000_000) ||
    !isWhole(attributeExponent, 1, 100) ||
    !isWhole(incapacitatedHealthShare, 0, 99) ||
    !isWhole(kneelingAimFactor, 100, FACTOR_MAX) ||
    !isWhole(kneelingKickFactor, 0, 100) ||
    !isWhole(unseenAttackerSpread, 1, 100) ||
    !isWhole(unspottedSpread, 100, 10_000) ||
    !isTime(blowTime, TICK, SPAN_MAX) ||
    !isTime(phaseTime, TICK, SPAN_MAX) ||
    !isWhole(burnRounds, 1, SPAN_MAX) ||
    !isWhole(duckingTimeShare, 0, 100) ||
    !isWhole(reactionLead, 100, FACTOR_MAX) ||
    !isWhole(blowDamage, 0, 1000) ||
    !isWhole(strikeChance, 0, 100) ||
    !isWhole(leastStrikeChance, 0, strikeChance) ||
    !isWhole(greatestStrikeChance, strikeChance, 100) ||
    !isWhole(throwScatter, 0, 100)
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
    hipRaiseShare,
    shotTypes: { hipShot, snapShot, aimedShot, scopedShot, burst, fullAuto },
    burstInterval,
    scopedSightAngle,
    sightRange,
    referenceAttribute,
    attributeExponent,
    incapacitatedHealthShare,
    kneelingAimFactor,
    kneelingKickFactor,
    unseenAttackerSpread,
    unspottedSpread,
    unsteadinessHalfTime,
    blowTime,
    blowDamage,
    strikeChance,
    leastStrikeChance,
    greatestStrikeChance,
    throwScatter,
    burnInterval,
    burnDamage,
    doorBurnTime,
    phaseTime,
    burnRounds,
    duckingTimeShare,
    reactionLead,
    timeLimit,
  };
}

/**
 * The parameter values read from each value that `parametersRead` was handed, e.g. the TacticalStrainParameters of a
 * state. A state that holds such a value again, e.g. one the Combat simulator V2 made of the changes the Worker sent
 * and the state it holds, has it taken as it is: it is frozen, so nobody changed it.
 */
const parametersKept = new WeakMap<object, unknown>();

/** Parameter values that `read` reads from a value of a state, or null. */
function parametersRead<T extends object>(value: unknown, read: (value: unknown) => T | null): T | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  if (Object.isFrozen(value) && parametersKept.has(value)) {
    return value as T;
  }
  const parameters = read(value);
  if (parameters !== null) {
    parametersKept.set(parameters, true);
  }
  return parameters;
}

/** The TacticalDetectionParameters a value of a state holds, or null. */
const detectionRulesOfValue = (value: unknown): TacticalDetectionRules | null =>
  parametersRead(value, (given) => {
    const parameters = tacticalDetectionParametersOfValue(given);
    return 'problem' in parameters ? null : tacticalDetectionRulesOf(parameters);
  });

/** The TacticalStrainParameters a value of a state holds, or null. */
const strainRulesOfValue = (value: unknown): TacticalStrainRules | null =>
  parametersRead(value, (given) => {
    const parameters = tacticalStrainParametersOfValue(given);
    return 'problem' in parameters ? null : tacticalStrainRulesOf(parameters);
  });

/** TCOMBAT, Explosive: the greatest radius of an Explosive, in hundredths of a Tile. */
const RADIUS_MAX = 2000;

/** The greatest weight of a Weapon or an Explosive a state holds, in hundredths of a kilogram. */
const WEIGHT_MAX = 1_000_000;

/** TCOMBAT, Explosive: the Explosive a value holds, bounded as an Explosive GDR is, or null. */
function explosiveOfValue(value: unknown): Explosive | null {
  if (!isRecord(value)) {
    return null;
  }
  const { id, name, delivery, range, releaseTime, flightTime, fuse } = value;
  const { breachRadius, blastRadius, damage, stun, weight, burnRadius, burnTime, blast } = value;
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
    (stun !== null && !isWhole(stun, 1, 1000)) ||
    !isWhole(weight, 0, WEIGHT_MAX) ||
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
    stun,
    weight,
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

function aiRulesOf(value: unknown): TacticalAiRules | null {
  if (!isRecord(value)) {
    return null;
  }
  const { reactionDelay, unseenReactionDelay, rethinkTime, holdRadius, unspottedWeight } = value;
  const { suppressionValue, stunWeight, friendlyFireWeight, expectedBurns, coverValue } = value;
  const { leastExplosiveTokens, combatantsPerExplosiveToken, explosiveTokenTime } = value;
  const { planTeamSize, planTeamDistance, lostContactTime } = value;
  if (
    // A Combatant who decided again in no time would decide without end in one Tick.
    !isTime(reactionDelay, TICK, 100_000) ||
    !isTime(unseenReactionDelay, reactionDelay, 100_000) ||
    !isTime(rethinkTime, TICK, 100_000) ||
    !isWhole(holdRadius, 0, 1000) ||
    !isWhole(unspottedWeight, 0, 100) ||
    !isWhole(suppressionValue, 0, 10_000) ||
    !isWhole(stunWeight, 0, 10_000) ||
    !isWhole(friendlyFireWeight, 0, 10_000) ||
    !isWhole(expectedBurns, 0, 20) ||
    !isWhole(leastExplosiveTokens, 0, 1000) ||
    !isWhole(combatantsPerExplosiveToken, 1, 1000) ||
    !isTime(explosiveTokenTime, 0, 100_000) ||
    !isWhole(coverValue, 0, 100_000) ||
    !isWhole(planTeamSize, 1, 20) ||
    !isWhole(planTeamDistance, 0, 1000) ||
    !isTime(lostContactTime, 0, 100_000)
  ) {
    return null;
  }
  return {
    reactionDelay,
    unseenReactionDelay,
    rethinkTime,
    holdRadius,
    unspottedWeight,
    suppressionValue,
    stunWeight,
    friendlyFireWeight,
    expectedBurns,
    leastExplosiveTokens,
    combatantsPerExplosiveToken,
    explosiveTokenTime,
    coverValue,
    planTeamSize,
    planTeamDistance,
    lostContactTime,
  };
}

/** TCOMBAT, WeaponHandling: the Weapon handling a value holds, bounded as a WeaponHandling GDR is, or null. */
function handlingOfValue(value: unknown): WeaponHandling | null {
  if (!isRecord(value)) {
    return null;
  }
  const { weapon, raise, lower, recover, startSpread, bestSpread, aimHalfTime, kick, tracking } = value;
  const { range, shotTypes, shotCosts, weight, pellets, pelletSpread } = value;
  const { magazine, refillTime, refillFires } = value;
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
    !isWhole(magazine, 1, 10_000) ||
    !isTime(refillTime, TICK, SPAN_MAX) ||
    (refillFires !== null && !isWhole(refillFires, 1, magazine)) ||
    !isWhole(weight, 0, WEIGHT_MAX) ||
    !Array.isArray(shotTypes) ||
    shotTypes.length === 0 ||
    // The Shot types it offers stand in the order of the Shot types, each at most once.
    !(shotTypes as unknown[]).every(
      (shotType, place, all) =>
        isShotType(shotType) &&
        (place === 0 || SHOT_TYPES.indexOf(all[place - 1] as ShotType) < SHOT_TYPES.indexOf(shotType)),
    ) ||
    (shotCosts !== undefined &&
      (!Array.isArray(shotCosts) ||
        shotCosts.length !== shotTypes.length ||
        !(shotCosts as unknown[]).every((cost) => isTime(cost, TICK, SPAN_MAX)))) ||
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
    ...(shotCosts === undefined ? {} : { shotCosts: shotCosts as number[] }),
    magazine,
    refillTime,
    refillFires,
    weight,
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
    case 'recover':
    case 'refill':
      return { kind, started, ends };
    case 'raise':
    case 'lower':
      return isWeaponCarry(value['to']) ? { kind, started, ends, to: value['to'] } : null;
    case 'aim': {
      const { target, shotType } = value;
      // A state kept before the Spread of a shot at the start of an Aim was held has none.
      const startSpread = value['startSpread'] ?? null;
      return typeof target === 'string' &&
        isShotType(shotType) &&
        (startSpread === null || isMeasure(startSpread, 0, Number.MAX_VALUE))
        ? { kind, started, ends, target, shotType, startSpread }
        : null;
    }
    case 'blow': {
      const { target } = value;
      return typeof target === 'string' ? { kind, started, ends, target } : null;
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
    case 'strike': {
      const { target } = value;
      return typeof target === 'string' ? { kind: 'strike', target } : null;
    }
    case 'reload':
      return { kind: 'reload' };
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
  if ((by !== 'ai' && by !== 'input' && by !== 'nerve') || !isTime(given, 0) || typeof fired !== 'boolean') {
    return null;
  }
  const way = value['way'] === undefined ? undefined : wayOfValue(value['way'], map);
  if (
    way === null ||
    (way !== undefined &&
      (by !== 'ai' || request.kind !== 'goTo' || !way.includes(request.tile.y * map.width + request.tile.x)))
  ) {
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
    ...(way === undefined ? {} : { way }),
  };
}

/** TAI, Decisions: where and how a Combatant has been, as a value holds it, or null. */
function beenOfValue(value: unknown, map: CombatMap): TacticalCombatant['ai']['been'] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const been = value.flatMap((each: unknown) => {
    if (!isRecord(each)) {
      return [];
    }
    const { tile, body, facing, until } = each;
    return isWhole(tile, 0, map.width * map.height - 1) &&
      isWhole(body, 0, 9) &&
      isFacing(facing) &&
      isTime(until, 0)
      ? [{ tile, body, facing, until }]
      : [];
  });
  return been.length === value.length ? been : null;
}

/** TAI, Decisions: what a Combatant has settled to do, as a value holds it, or null. */
function playOfValue(value: unknown, map: CombatMap): TacticalPlay | null {
  if (!isRecord(value)) {
    return null;
  }
  const { until, stepType, kneeling, lean, target, shotType, shots, given, reloads, looks, job } = value;
  const { cautious, waits, from, along, health, ducking, sees, quiet } = value;
  const way = wayOfValue(value['way'], map);
  const order = value['order'] === null ? null : orderRequestOf(value['order'], map);
  const aheadValue = value['ahead'];
  const ahead =
    isRecord(aheadValue) &&
    isWhole(aheadValue['tile'], 0, map.width * map.height - 1) &&
    typeof aheadValue['least'] === 'number' &&
    Number.isFinite(aheadValue['least'])
      ? { tile: aheadValue['tile'], least: aheadValue['least'] }
      : null;
  const lookedValue = value['looked'];
  const looked =
    isRecord(lookedValue) &&
    isWhole(lookedValue['tile'], 0, map.width * map.height - 1) &&
    isTime(lookedValue['at'], 0)
      ? { tile: lookedValue['tile'], at: lookedValue['at'] }
      : null;
  return way === null ||
    (value['order'] !== null && order === null) ||
    (aheadValue !== null && ahead === null) ||
    (lookedValue !== null && looked === null) ||
    !isTime(until, 0) ||
    !isStepType(stepType) ||
    typeof cautious !== 'boolean' ||
    typeof kneeling !== 'boolean' ||
    !isLean(lean) ||
    (target !== null && typeof target !== 'string') ||
    (shotType !== null && !isShotType(shotType)) ||
    (target === null) !== (shotType === null) ||
    !isWhole(shots, 0, 1000) ||
    typeof given !== 'boolean' ||
    typeof reloads !== 'boolean' ||
    typeof waits !== 'boolean' ||
    !isTime(from, 0) ||
    (along !== null && typeof along !== 'string') ||
    !isWhole(looks, 0, 1000) ||
    typeof job !== 'string' ||
    !isWhole(health, 0, 1_000_000_000) ||
    typeof ducking !== 'boolean' ||
    !Array.isArray(sees) ||
    !sees.every((each) => typeof each === 'string') ||
    typeof quiet !== 'boolean'
    ? null
    : {
        until,
        way,
        stepType,
        cautious,
        kneeling,
        lean,
        target,
        shotType,
        shots,
        order,
        given,
        reloads,
        waits,
        from,
        along,
        ahead,
        looks,
        looked,
        job,
        health,
        ducking,
        sees: [...sees],
        quiet,
      };
}

/** TAI, Plans: the Tiles of a way, as a value holds them by their indexes, or null. */
function wayOfValue(value: unknown, map: CombatMap): readonly number[] | null {
  const tiles = map.width * map.height;
  return Array.isArray(value) &&
    value.length > 0 &&
    value.length <= tiles &&
    value.every((tile) => isWhole(tile, 0, tiles - 1))
    ? value
    : null;
}

/**
 * The twelve Attributes a value holds, each a whole number from 1 to ATTRIBUTE_MAX, or null. One it lacks is
 * `missing`, and no value may lack one where that is null, or its `health`.
 */
export function attributesOfValue(value: unknown, missing: number | null): Attributes | null {
  if (!isRecord(value) || Object.keys(value).some((key) => !ATTRIBUTES.includes(key as Attribute))) {
    return null;
  }
  const attributes: Partial<Record<Attribute, number>> = {};
  for (const attribute of ATTRIBUTES) {
    const given = value[attribute] ?? (attribute === 'health' ? null : missing);
    if (!isWhole(given, 1, ATTRIBUTE_MAX)) {
      return null;
    }
    attributes[attribute] = given;
  }
  return attributes as Attributes;
}

/** A `terror` a value names: a whole number from 0 to TERROR_MAX. */
export const isTerror = (value: unknown): value is number => isWhole(value, 0, TERROR_MAX);

/** The greatest share a state holds in hundredths of 100, e.g. of a Suppression or a Morale. */
const FULL = 10_000;

/** The greatest Energy and the greatest Stun a state holds, in hundredths. */
const STRAIN_MAX = 1_000_000_000;

/** TDETECT, When a Detection roll is made: the failed looks a value holds, each of another Combatant, or null. */
function looksOfValue(value: unknown): readonly TacticalLook[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const looks: TacticalLook[] = [];
  for (const each of value as unknown[]) {
    if (!isRecord(each) || typeof each['combatant'] !== 'string' || !isWhole(each['chance'], 0, 100)) {
      return null;
    }
    looks.push({ combatant: each['combatant'], chance: each['chance'] });
  }
  return new Set(looks.map((each) => each.combatant)).size === looks.length ? looks : null;
}

/** TCOMBAT, Contacts: the Contact a value holds, or null. */
function contactOfValue(value: unknown, map: CombatMap): TacticalContact | null {
  const tile = isRecord(value) ? tileOf(value['tile'], map) : null;
  if (!isRecord(value) || tile === null) {
    return null;
  }
  const { facing, kneeling, lean, ducking, healthHundredths, currentArmor, at, by } = value;
  const lookedBy = looksOfValue(value['lookedBy']);
  return isFacing(facing) &&
    typeof kneeling === 'boolean' &&
    isLean(lean) &&
    typeof ducking === 'boolean' &&
    isWhole(healthHundredths, 0) &&
    isWhole(currentArmor, 0) &&
    isTime(at, 0) &&
    (by === 'saw' || by === 'heard') &&
    lookedBy !== null
    ? { tile, facing, kneeling, lean, ducking, healthHundredths, currentArmor, at, by, lookedBy }
    : null;
}

/** TSTRAIN, Losing one's nerve: what an Unnerved Combatant does and until when, as a value holds it, or null. */
function unnervedOfValue(value: unknown): TacticalCombatant['unnerved'] {
  if (!isRecord(value)) {
    return null;
  }
  const { kind, until } = value;
  return UNNERVED_KINDS.includes(kind as UnnervedKind) && isTime(until, 0)
    ? { kind: kind as UnnervedKind, until }
    : null;
}

/** What a Combatant that a value holds is read with. */
interface CombatantReading {
  readonly map: CombatMap;
  readonly build: TacticalBuild;
  readonly explosives: readonly Explosive[];
  readonly rules: TacticalRules;
  readonly strain: TacticalStrainRules;
  readonly mode: CombatMode;
}

function combatantOfValue(entry: unknown, reading: CombatantReading): TacticalCombatant | null {
  const { map, build, explosives } = reading;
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
  const handling = handlingOfValue(entry['handling']);
  const action = entry['action'] === null ? null : actionOfValue(entry['action'], map);
  const order = entry['order'] === null ? null : orderOfValue(entry['order'], map);
  const leftValue = entry['left'];
  const leftTile = isRecord(leftValue) ? tileOf(leftValue['tile'], map) : null;
  const left =
    isRecord(leftValue) && leftTile !== null && isTime(leftValue['at'], 0)
      ? { tile: leftTile, at: leftValue['at'] }
      : null;
  const { id, side, name, weapon, facing, kneeling, lean, carry, stance, stanceChoice, task, ai } = entry;
  const { healthHundredths, exhaustionHundredths, weaponDamage, armor, effectiveArmor } = entry;
  const { currentArmor, fireTeam, invincible, terror, timeLeft, released } = entry;
  const { energyHundredths, suppressionHundredths, moraleHundredths, stunHundredths } = entry;
  const { winded, ducking, unconscious, spotted, spottedBefore, magazine, refilled } = entry;
  const overlookedBy = looksOfValue(entry['overlookedBy']);
  // TCOMBAT, Phases, Shown: of what the rules have made, the later may be shown first, so what is shown of a
  // Combatant may hold together only once all of it is shown. It is read as it is, or the rules would go on from less.
  const partlyShown = reading.mode === 'turnBased';
  const play = isRecord(ai) && ai['play'] !== null ? playOfValue(ai['play'], map) : null;
  const been = isRecord(ai) ? beenOfValue(ai['been'], map) : null;
  const attributes = attributesOfValue(entry['attributes'], null);
  const contact = contactOfValue(entry['contact'], map);
  const unnerved = unnervedOfValue(entry['unnerved']);
  const stanceGiven = entry['stanceGiven'] === null ? null : stanceGivenOfValue(entry['stanceGiven'], map);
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
    attributes === null ||
    !isTerror(terror) ||
    !isWhole(energyHundredths, 0, STRAIN_MAX) ||
    !isWhole(suppressionHundredths, 0, FULL) ||
    !isWhole(moraleHundredths, 0, FULL) ||
    !isWhole(stunHundredths, 0, STRAIN_MAX) ||
    overlookedBy === null ||
    typeof winded !== 'boolean' ||
    typeof ducking !== 'boolean' ||
    typeof unconscious !== 'boolean' ||
    typeof spotted !== 'boolean' ||
    typeof spottedBefore !== 'boolean' ||
    (entry['unnerved'] !== null && unnerved === null) ||
    (entry['contact'] !== null && contact === null) ||
    // The Contact of one that is Spotted shows what is so.
    (spotted && contact !== null && !partlyShown) ||
    (invincible !== undefined && invincible !== true) ||
    (timeLeft === undefined) !== (reading.mode === 'simultaneous') ||
    (timeLeft !== undefined && !isTime(timeLeft, 0, reading.rules.phaseTime)) ||
    (released !== undefined && (typeof released !== 'boolean' || reading.mode === 'simultaneous')) ||
    !names(entry['action']) ||
    !names(entry['order']) ||
    tile === null ||
    !isWhole(fireTeam, 0, 1_000_000) ||
    handling === null ||
    !isWhole(magazine, 0, handling.magazine) ||
    !isTime(refilled, 0, handling.refillTime - TICK) ||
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
    !isWeaponCarry(carry) ||
    !isStance(stance) ||
    !isTask(task) ||
    (stanceChoice !== null && !isStance(stanceChoice)) ||
    (stanceChoice === null) !== (stanceGiven === null) ||
    !isRecord(ai) ||
    !isTime(ai['decided'], 0) ||
    (ai['decideAt'] !== null && !isTime(ai['decideAt'], 0)) ||
    (ai['reactAt'] !== null && !isTime(ai['reactAt'], 0)) ||
    (ai['play'] !== null && (play === null || reading.mode === 'turnBased')) ||
    !names(play?.order) ||
    typeof ai['turned'] !== 'boolean' ||
    been === null ||
    (been.length > 0 && reading.mode === 'turnBased') ||
    typeof armor !== 'string' ||
    !isWhole(healthHundredths, 0, attributes.health * 100) ||
    !isWhole(exhaustionHundredths, 0, 1_000_000_000) ||
    !isWhole(weaponDamage, 1, 1_000_000_000) ||
    !isWhole(effectiveArmor, 0, 1_000_000_000) ||
    !isWhole(currentArmor, 0, effectiveArmor)
  ) {
    return null;
  }
  const values = { attributes, healthHundredths, exhaustionHundredths, unconscious };
  const condition = conditionOf(values, reading);
  // TDETECT, Noticing: only a Combatant Able to fight is Spotted, and only one that is not is overlooked.
  const able = condition === 'ableToFight';
  return {
    id,
    side,
    name,
    weapon,
    handling,
    armor,
    ...values,
    terror,
    weaponDamage,
    effectiveArmor,
    currentArmor,
    energyHundredths,
    suppressionHundredths,
    moraleHundredths,
    stunHundredths,
    winded,
    ducking,
    unnerved,
    overlookedBy: partlyShown || (able && !spotted) ? overlookedBy : [],
    spotted: spotted && (partlyShown || able),
    spottedBefore,
    contact,
    condition,
    ...damageOutcomesOf({ weaponDamage, handling }, build),
    explosives: carried,
    ...(invincible === true ? { invincible } : {}),
    tile,
    facing,
    kneeling,
    lean,
    carry,
    action,
    settled,
    magazine,
    refilled,
    lastStep,
    left,
    ...(timeLeft === undefined ? {} : { timeLeft }),
    ...(released === undefined ? {} : { released }),
    order,
    stance,
    stanceChoice,
    stanceGiven,
    task,
    fireTeam,
    ai: {
      decided: ai['decided'],
      decideAt: ai['decideAt'],
      reactAt: ai['reactAt'],
      play,
      turned: ai['turned'],
      been,
    },
  };
}

/** TAI, Search: the search a value holds, or null. */
function searchOfValue(value: unknown, map: CombatMap): TacticalSearch | null {
  if (!isRecord(value)) {
    return null;
  }
  const from = tileOf(value['from'], map);
  const tile = tileOf(value['tile'], map);
  const { seen } = value;
  return from !== null &&
    tile !== null &&
    typeof seen === 'string' &&
    seen.length === Math.ceil((map.width * map.height) / 4) &&
    /^[0-9a-f]*$/.test(seen)
    ? { from, tile, seen }
    : null;
}

/** The Jobs of a Plan, as a value holds them, or null. */
function jobsOfValue(value: unknown, map: CombatMap): readonly TacticalJob[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const jobs: TacticalJob[] = [];
  for (const one of value as unknown[]) {
    if (!isRecord(one)) {
      return null;
    }
    const { combatant, kind, against, kneeling, facing, covered, health, trail, busy } = one;
    const way = wayOfValue(one['way'], map);
    if (
      typeof combatant !== 'string' ||
      !JOB_KINDS.includes(kind as JobKind) ||
      (against !== null && typeof against !== 'string') ||
      way === null ||
      typeof kneeling !== 'boolean' ||
      (facing !== null && !FACINGS.includes(facing as Facing)) ||
      typeof covered !== 'boolean' ||
      !isWhole(health, 0) ||
      !Array.isArray(trail) ||
      trail.length > TRAIL ||
      !trail.every((each) => isWhole(each, 0, map.width * map.height - 1)) ||
      !isTime(busy, 0)
    ) {
      return null;
    }
    jobs.push({
      combatant,
      kind: kind as JobKind,
      against,
      way,
      kneeling,
      facing: facing as Facing | null,
      covered,
      health,
      trail: [...trail],
      busy,
    });
  }
  return jobs;
}

/** The Plans of a side, as a value holds them, or null. */
function plansOfValue(value: unknown, map: CombatMap | null): readonly TacticalPlan[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const plans: TacticalPlan[] = [];
  for (const one of value as unknown[]) {
    if (!isRecord(one) || map === null) {
      return null;
    }
    const { fireTeam, kind, goal, round, made, looked, engaged, against } = one;
    const jobs = jobsOfValue(one['jobs'], map);
    if (
      jobs === null ||
      !isWhole(fireTeam, 0, 1_000_000) ||
      plans.some((other) => other.fireTeam === fireTeam) ||
      !PLAN_KINDS.includes(kind as PlanKind) ||
      (goal !== null && !isWhole(goal, 0, map.width * map.height - 1)) ||
      (round !== null && !FLANK_SIDES.includes(round as FlankSide)) ||
      !isTime(made, 0) ||
      !isTime(looked, 0) ||
      !isTime(engaged, 0) ||
      !Array.isArray(against) ||
      !against.every(
        (foe) =>
          isRecord(foe) &&
          typeof foe['combatant'] === 'string' &&
          typeof foe['comes'] === 'boolean' &&
          isWhole(foe['health'], 0, 1_000_000) &&
          isWhole(foe['tile'], 0, map.width * map.height - 1),
      )
    ) {
      return null;
    }
    plans.push({
      fireTeam,
      kind: kind as PlanKind,
      goal,
      round: round as FlankSide | null,
      made,
      looked,
      engaged,
      against: (against as TacticalPlan['against']).map(({ combatant, tile, comes, health }) => ({
        combatant,
        tile,
        comes,
        health,
      })),
      jobs,
    });
  }
  return plans;
}

/** What the Tactician of a side has settled, as a value holds it, or null. */
function tacticianOfValue(value: unknown, map: CombatMap | null): TacticalTactician | null {
  if (!isRecord(value)) {
    return null;
  }
  const { tokensBack } = value;
  const plans = plansOfValue(value['plans'], map);
  const search = value['search'] === null || map === null ? null : searchOfValue(value['search'], map);
  const lost = value['lost'] === null || map === null ? null : tileOf(value['lost'], map);
  if (
    (value['search'] !== null && search === null) ||
    (value['lost'] !== null && lost === null) ||
    plans === null ||
    !Array.isArray(tokensBack) ||
    tokensBack.length > 100_000 ||
    !tokensBack.every((at) => isTime(at, 0))
  ) {
    return null;
  }
  return {
    tokensBack,
    search,
    lost,
    plans,
  };
}

/**
 * The lists of the Combatants at Begin that `begunOfValue` read, each with what it was read against. A state that
 * holds such a list again, e.g. one the Combat simulator V2 made of the changes the Worker sent and the state it holds,
 * has it taken as it is: it is frozen, so nobody changed it, and it was read against the same Game build, Combat map,
 * Explosives, and rules, so it would be read to the same list again.
 */
const begunRead = new WeakMap<object, CombatantReading>();

/** The Combatants at Begin a value holds, read as `combatantsOfValue` reads them, or null. */
function begunOfValue(value: unknown, reading: CombatantReading): TacticalCombatant[] | null {
  const read = typeof value === 'object' && value !== null ? begunRead.get(value) : undefined;
  if (
    read !== undefined &&
    Object.isFrozen(value) &&
    read.build === reading.build &&
    read.map === reading.map &&
    read.mode === reading.mode &&
    deepEqual(read.explosives, reading.explosives) &&
    deepEqual(read.rules, reading.rules) &&
    deepEqual(read.strain, reading.strain)
  ) {
    return value as TacticalCombatant[];
  }
  const begun = combatantsOfValue(value, reading);
  if (begun === null) {
    return null;
  }
  begunRead.set(begun, reading);
  return begun;
}

function combatantsOfValue(value: unknown, reading: CombatantReading): TacticalCombatant[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const { map } = reading;
  const list: TacticalCombatant[] = [];
  const ids = new Set<string>();
  const taken = new Set<number>();
  for (const entry of value as unknown[]) {
    const combatant = combatantOfValue(entry, reading);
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
  const freezing = probing.on ? probeStart('state.freeze') : 0;
  deepFreezeWhole(state);
  if (probing.on) {
    probeEnd('state.freeze', freezing);
  }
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
function mapInOrder(value: unknown, pieces: PieceCatalog): CombatMap | null {
  if (mapKept !== null && mapKept.map === value && mapKept.pieces === pieces && Object.isFrozen(value)) {
    // It is that Combat map itself, e.g. in a state made of the changes the Worker sent and the state before, and was
    // handed out with a state, which is frozen whole, so nobody changed it since.
    return mapKept.map;
  }
  const read = combatMapOfValue(value);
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
 * The Phase a value holds, or null. What it holds that is still to be shown is checked by its shape alone, since a
 * screen takes a state at every frame and reads none of it; the rules check the Tactical combat that comes of it, as a
 * state is checked, before they go on from it (`turns.ts`).
 */
function phaseOfValue(value: unknown): TacticalPhase | null {
  if (!isRecord(value)) {
    return null;
  }
  const { side, number, started, shown, ended, acts, quiet, done, looked, pending } = value;
  const names = (list: unknown): list is string[] =>
    Array.isArray(list) && (list as unknown[]).every((id) => typeof id === 'string');
  const places = (list: unknown): boolean =>
    Array.isArray(list) && (list as unknown[]).every((place) => isWhole(place, 0));
  if (
    !isSide(side) ||
    !isWhole(number, 1) ||
    !isTime(started, 0) ||
    !isTime(shown, 0) ||
    typeof ended !== 'boolean' ||
    !isWhole(acts, 0) ||
    !isWhole(quiet, 0) ||
    !names(done) ||
    typeof looked !== 'string' ||
    !/^[0-9a-f]*$/.test(looked) ||
    !Array.isArray(pending) ||
    !(pending as unknown[]).every(
      (change) =>
        isRecord(change) &&
        isTime(change['at'], 0) &&
        places(change['units']) &&
        places(change['tiles']) &&
        isRecord(change['now']) &&
        Array.isArray(change['doors']) &&
        Array.isArray(change['log']) &&
        Array.isArray(change['combatants']) &&
        (change['combatants'] as unknown[]).every(
          (each) => isRecord(each) && isWhole(each['place'], 0) && isRecord(each['now']),
        ),
    )
  ) {
    return null;
  }
  return {
    side,
    number,
    started,
    shown,
    ended,
    acts,
    quiet,
    done,
    looked,
    pending: pending as TacticalChange[],
  };
}

/** What the Combatants made of their Time left as a value holds it, or null. */
function madeOfValue(value: unknown, map: CombatMap | null): PhaseAction[] | null {
  const wellFormed =
    map !== null &&
    Array.isArray(value) &&
    (value as unknown[]).every(
      (each) =>
        isRecord(each) &&
        typeof each['combatant'] === 'string' &&
        actionOfValue(each['action'], map) !== null &&
        isWhole(each['cost'], 0) &&
        typeof each['reaction'] === 'boolean',
    );
  return wellFormed ? (value as PhaseAction[]) : null;
}

/**
 * The Tactical combat state a value handed to an operation is, or null when it is not one. It checks what the rules
 * rely on, e.g. that every Combatant stands on a Tile of the Combat map and no two that are Able to fight on one, so
 * that a state that passes can be acted on without a defect. What follows from other values, e.g. whether a Combatant
 * is Able to fight, is worked out again and not believed.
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
  const map = mapInOrder(value['map'], build.pieces);
  const rules = rulesOf(value['rules']);
  const ai = aiRulesOf(value['ai']);
  const detection = detectionRulesOfValue(value['detection']);
  const strain = strainRulesOfValue(value['strain']);
  const log = timedOf(value['log'], null) as TacticalLogEntry[] | null;
  const inputs = timedOf(value['inputs'], 'input') as TacticalInputRecord[] | null;
  const { seed, openDoors, stage, time, aiOn, retreating, aiMayRetreat, startRating, shots, outcome } = value;
  const { plainView, mode } = value;
  const turn = value['turn'] === null ? null : phaseOfValue(value['turn']);
  const tacticians = isRecord(value['tacticians']) ? value['tacticians'] : {};
  const made = madeOfValue(value['made'], map);
  const agentsTactician = tacticianOfValue(tacticians['agents'], map);
  const enemiesTactician = tacticianOfValue(tacticians['enemies'], map);
  if (
    map === null ||
    rules === null ||
    ai === null ||
    detection === null ||
    strain === null ||
    typeof plainView !== 'boolean' ||
    !COMBAT_MODES.some((each) => each === mode) ||
    (value['turn'] !== null && turn === null) ||
    // A Phase is under way exactly from Begin on in a Turn-based Tactical combat.
    (turn !== null) !== (mode === 'turnBased' && stage !== 'placement') ||
    made === null ||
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
  const reading: CombatantReading = { map, build, explosives, rules, strain, mode: mode as CombatMode };
  const combatants = combatantsOfValue(value['combatants'], reading);
  const begun = value['begun'] === null ? null : begunOfValue(value['begun'], reading);
  if (combatants === null || (value['begun'] !== null && begun === null)) {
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
    mode: mode as CombatMode,
    turn,
    made,
    map,
    rules,
    ai,
    detection,
    strain,
    plainView,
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
    retreating,
    aiMayRetreat,
    startRating,
    shots,
    inputs,
    outcome: ended ? (outcome as CombatOutcome) : null,
    log,
    // The Decision trace steers no rule, so only its shape is checked.
    trace: Array.isArray(value['trace']) ? (value['trace'] as TacticalTraceEntry[]) : null,
  };
}

/**
 * TCOMBAT, Held back: whether a Combatant is Ducking: its Suppression has it so, or it is Freezing (TSTRAIN, Losing
 * one's nerve).
 */
export const isDucking = (combatant: Pick<TacticalCombatant, 'ducking' | 'unnerved'>): boolean =>
  combatant.ducking || combatant.unnerved?.kind === 'freezing';

/**
 * TCOMBAT, Volley: the Combatant that a Combatant aims at from the start of an Aim to the end of the Recover after it:
 * the target of the Aim or the Fire it is making, or the one on which its weapon is settled while it makes a Recover;
 * null at every other time.
 */
export function aimTargetOf({
  action,
  settled,
}: Pick<TacticalCombatant, 'action' | 'settled'>): string | null {
  switch (action?.kind) {
    case 'aim':
    case 'fire':
      return action.target;
    case 'recover':
      return settled?.target ?? null;
    default:
      return null;
  }
}

/**
 * TCOMBAT, Phases: the time of the rules in a Turn-based Tactical combat at the start of the Phase under way,
 * which grows by `phase_time` with each Phase; the time of the Tactical combat itself in a Simultaneous one.
 * How long ago something was that a state holds with its time, e.g. when a Contact was seen last, is counted from it.
 */
export const rulesTimeOf = (state: Pick<TacticalCombatState, 'mode' | 'turn' | 'time' | 'rules'>): number =>
  state.mode === 'simultaneous' ? state.time : ((state.turn?.number ?? 1) - 1) * state.rules.phaseTime;

/** TCOMBAT, Phases: how long the time still goes on after the last that was shown, so that it is seen to its end. */
const PLAYS_ON = 10 * TIME_UNIT;

/** Whether a Phase waits at a time for whoever plays its side, whose Tactical AI is on or off; see `isWaiting`. */
export const phaseWaits = (
  turn: Pick<TacticalPhase, 'started' | 'shown' | 'ended' | 'pending'>,
  aiOn: boolean,
  time: number,
): boolean =>
  !aiOn && !turn.ended && turn.pending.length === 0 && time >= Math.max(turn.started, turn.shown + PLAYS_ON);

/**
 * TCOMBAT, Phases: whether a Turn-based Tactical combat waits for whoever plays the side that acts: its Tactical AI
 * is off, it has not ended its Phase, and everything it did has been shown. Its time does not go on then.
 */
export const isWaiting = ({ turn, stage, aiOn, time }: TacticalCombatState): boolean =>
  turn !== null && stage === 'fight' && phaseWaits(turn, aiOn[turn.side], time);

/** TCOMBAT, Time: a time in whole Time Units, rounded down, e.g. 55 for 552 Ticks. */
export function timeUnitsOf(time: number): number {
  return Math.floor(time / TIME_UNIT);
}
