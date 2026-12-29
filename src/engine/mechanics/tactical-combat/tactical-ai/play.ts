/**
 * TAI, How a Combatant does their Job: what one Combatant does next, in either Combat mode. They weigh every Tile that they
 * reach with every body that they may have there: what their shots from there come to, i.e. what these do to an opponent and
 * that they have that one Ducking, where they are once the shots are made, i.e. there or a Step back behind cover, what the
 * shots of the opponents cost them on the way and later, and how far each Tile lies from where their Job has them be. The
 * Job says what they are there for, and all else they decide by themselves, e.g. whether they go through a Doorway now or
 * wait beside it.
 *
 * In a Phase a Combatant weighs what to do with their Time left, and the opponents answer by Reaction shots. In a
 * Simultaneous Tactical combat, where a `Weighing` has a `live`, everybody acts at once, so that such a sum tells only which
 * plays are likely. Of these each is foreseen (`tactical-ai/forecast.ts`), and the best of them by that is made.
 *
 * Every worth is a share of one Combatant put out of the fight (`tactical-ai/weigh.ts`).
 */
import { exp, hypot, log2, pow } from '../../../../kernel/index.ts';
import { hadEnoughOf, mayTake } from './been.ts';
import { directionStep, type WeaponCarry } from '../bodies.ts';
import {
  LYING_LOW,
  OPEN_STEPS,
  chanceAtPart,
  estimateOf,
  lengthPlaceOf,
  openChance,
  seenEstimateOf,
  seenShare,
  tableInTheOpen,
  type Estimate,
} from './estimate.ts';
import { FACINGS, facingNearest, inFront, type Facing } from '../geometry.ts';
import {
  POSTURES,
  areaOf,
  hasSight,
  leanOutAllowed,
  postureIndex,
  seenFrom,
  seerOn,
  stepTimeAt,
  tileAt,
  tileIndex,
  waysFrom,
  type Ground,
} from '../ground.ts';
import {
  FIGHTERS,
  LOOK_AHEAD,
  forecastOf,
  foresee,
  shifted,
  type Doing,
  type Fighter,
  type Forecast,
  type Foreseen,
} from './forecast.ts';
import { comesAlong, type Along } from './together.ts';
import { DIRECTIONS, type Direction, type TilePosition } from '../map.ts';
import type { StepType } from '../movement.ts';
import {
  KNEELING,
  UPRIGHT,
  bodyTime,
  isFresh,
  offFrom,
  posturesAt,
  setsOutIn,
  stepPlace,
  turnsToward,
} from './moves.ts';
import { Openness, SafeWays, closeness, openRatesSeenOf, watchedGround } from './ways.ts';
import { isLookedFor, markInSight, marksOf } from './search.ts';
import {
  TICK,
  TIME_UNIT,
  carryOfShot,
  carryTime,
  fullest,
  isFromHip,
  refilledOnce,
  reloadTime,
  shotTime,
  type ShotType,
} from '../shots.ts';
import { pressedShare, spreadFactor, stepTimesOf } from '../strain.ts';
import { strikeChance, strikingTiles } from '../strikes.ts';
import {
  bestExplosiveOf,
  bestStrikeOf,
  haveHipShot,
  plansOf,
  ownChancesOf,
  shotChoices,
  type ShotChoice,
  type ShotPlan,
  type StrikePlan,
} from './attacks.ts';
import {
  inFrontOf,
  lineOfFire,
  pictureOf,
  picturedWith,
  postureOf,
  isSpotted,
  tilesInUse,
  timeLeftOf,
  type Sim,
  type Unit,
} from '../tactical-sim.ts';
import type { JobKind, TacticalJob, TacticalOrderRequest, TacticalPlan } from '../tactical-state.ts';
import { phasesApart, type Course } from './course.ts';
import { apartOf, type Apart } from './told-where.ts';
import {
  IN_VIEW,
  WEIGHTS,
  approachTo,
  barest,
  comesIntoView,
  downAt,
  fadeOf,
  drawToFight,
  fadesIn,
  hipReachOf,
  drawToPin,
  livesOf,
  phasesTo,
  pressOf,
  reactionAt,
  reactionCost,
  shownFrom,
  spanOf,
  threatAt,
  worstPost,
  toughnessOf,
  weighedFoesOf,
  unsteadyBy,
  worthOf,
  type Pressing,
  type Round,
  type WeighedFoe,
} from './weigh.ts';

/** How much a Combatant weighs before they settle what they do. */
interface Breadth {
  /** How many opponents are weighed one by one, i.e. the nearest. */
  readonly foes: number;
  /**
   * How many of the best shots from elsewhere are weighed again by what a Combatant really sees, and how many are asked
   * about for that.
   */
  readonly lookedAt: number;
  readonly askedAbout: number;
  /** How many opponents and how many others of the side take part in a Forecast. */
  readonly foreseenFoes: number;
  readonly foreseenOwn: number;
  /**
   * How many shots from where they are, and from elsewhere, are foreseen, for whoever has nothing to shoot with how many
   * places to strike from, and how many places to go to for each time to go there.
   */
  readonly shotsHere: number;
  readonly shotsThere: number;
  readonly moves: number;
  /** How many of the best places to go to are foreseen again for whoever waits, or shoots, before they go there. */
  readonly later: number;
}
const USUAL: Breadth = {
  foes: 14,
  lookedAt: 8,
  askedAbout: 24,
  foreseenFoes: 8,
  foreseenOwn: 6,
  shotsHere: 4,
  shotsThere: 6,
  moves: 3,
  later: 3,
};
/**
 * A Simultaneous Tactical combat that begins with more Combatants than this is a large fight. No Tactical AI test has more,
 * so that the Test run judges the Tactical AI by all that it weighs.
 */
const CROWD = 26;
/**
 * How much a Combatant weighs in a large fight: there so many weigh something in the same time that with the usual breadth
 * the fight would fall far behind its Speed.
 */
const IN_A_CROWD: Breadth = {
  foes: 5,
  lookedAt: 2,
  askedAbout: 6,
  foreseenFoes: 2,
  foreseenOwn: 1,
  shotsHere: 1,
  shotsThere: 2,
  moves: 1,
  later: 1,
};
/** How many Steps ahead on the way that their leader found they look there: more than they go at a time. */
const LEADS_BY = 16;
/** How far off an opponent may be who is weighed, in Tiles. */
const FAR = 46;
/** How many Tiles are weighed as places to go to: about as many as a Phase of Sprint steps reaches. */
const TILES = 1000;
/**
 * What of its shots a Combatant hits with after a Step, and after a Sprint step, for the first of them; in a Simultaneous
 * Tactical combat what is left of them, since the opponents do something meanwhile.
 */
const UNSTEADY = 0.85;
const OUT_OF_BREATH = 0.7;
const MEANWHILE = 0.95;
/** How much more another body on the same Tile must be worth, so that nobody kneels and stands up for nothing. */
const RISES = 0.03;
/**
 * What of a hit counts at one who shows only their head over their cover, or lies low behind it, i.e. of whom no more
 * shows than so many hundredths; and what at any other who lies low.
 */
const LOW_COVERED = 0.05;
const LOW_OPEN = 0.75;
const COVERED = 45;
/** For how long after a shot of theirs an opponent is taken to be in the middle of shooting, in Ticks. */
const GOES_ON = 100;

/**
 * How many Tiles that nobody has looked at must come into view with a Step for a Combatant to look about before it goes
 * on, and how many Rotations it takes for that, about.
 */
const LOOKS = 4;
const LOOK_TURNS = 3;
/** From how many Steps away somebody hidden is taken to step out and shoot. */
const STEPS_OUT = 4;
/** How far on, as a share of the furthest, the places ahead are that a Combatant chooses from. */
const AHEAD = 0.5;
/** With how much less of a lead than `reaction_lead` an opponent is taken to answer, to be on the safe side. */
const LESS_LEAD = 0.05;
const leadOf = ({ rules }: Sim): number => rules.reactionLead / 100 - LESS_LEAD;
/** The Job kinds that lead a Combatant somewhere. */
const GOES: ReadonlySet<JobKind> = new Set(['goRound', 'goIn', 'moveUp', 'search', 'watch', 'fallBack']);
/** The Job kinds of whom nobody may count on to keep an opponent down, since they go on. */
const PASSES: ReadonlySet<JobKind> = new Set(['goRound', 'goIn', 'fallBack']);
/** The Job kinds that do so only for a Combatant who has had nothing to do. */
const LEAVES: ReadonlySet<JobKind> = new Set(['attack', 'pin']);
/** The Job kinds that have a Combatant face the opponents and draw their fire. */
const FACES: ReadonlySet<JobKind> = new Set(['attack', 'pin', 'hold', 'watch']);
/** What it costs to be Ducking, besides the harm: half of the next Phase. */
const STUCK = 0.08;
/** What a shot counts for where one of its own stands in the way, and how wide the way is, right here and further off. */
const IN_THE_WAY = 0.1;
const WAY_WIDE = 0.8;
const WAY_WIDER = 0.06;
/**
 * In a Simultaneous Tactical combat, where those shots are looked at again exactly, what they count for until then; and for
 * how long ahead, in Ticks, the others are taken to be where they are on their way to when somebody makes a Hip shot past
 * them, and any other shot.
 */
const MAY_PASS = 0.6;
const SOON = { fromHip: 12, aimed: 60 };
/** What shots must come to at the least, as a share of putting an opponent out of the fight or of having it Ducking. */
const TELLS = 0.02;
const PRESSES = 0.1;
/** Up to how many times what puts somebody out of the fight more harm counts for more. */
const MOST_HARM = 8;
/** How likely a shot may be to hit one of its own, in thousandths, and what the harm of that counts for. */
const OWN_MOST = 50;
const OWN_COUNTS = 4;

/** What a Combatant does with its Time left, as far as it is weighed: where it goes, and what it does there. */
export interface Play {
  readonly worth: number;
  readonly tile: number;
  /** The body it has there to shoot, or where it does not shoot, to rest. */
  readonly posture: number;
  /** Whom it shoots at from there, how, and how often; null and 0 where it does not. */
  readonly foe: WeighedFoe | null;
  readonly shotType: ShotType | null;
  readonly shots: number;
  /** Whether it goes there by Sprint steps. */
  readonly runs: boolean;
  /** Whether the last Step is a Cautious one all the same, so that they come into view with their weapon raised. */
  readonly cautious?: boolean;
  /** A Strike or a Use explosive from where it stands. */
  readonly order: TacticalOrderRequest | null;
  /** Whether they go there to strike somebody, having nothing to shoot with. */
  readonly strikes?: boolean;
  /** How long, in Ticks, whoever rests does so before they weigh anew, and whether they reload, where that is foreseen. */
  readonly rests?: number;
  readonly reloads?: boolean;
  /** Who comes along, and in how many Ticks this Combatant and that one set out, so that both come into view together. */
  readonly along?: { readonly how: Along; readonly waits: number; readonly theirs: number };
}

/** A play as it is foreseen. */
interface Weighed {
  readonly play: Play;
  readonly doing: Doing;
  readonly worth: number;
}

/** What a decision of a Combatant came from. */
export interface Decided {
  readonly weighing: Weighing;
  /** What they do, and all that they weighed by estimates. */
  readonly play: Play;
  readonly all: readonly Play[];
  /** What they foresaw, with the Forecast by which they did; null where they went by estimates alone. */
  readonly foreseen: { readonly forecast: Forecast; readonly weighed: readonly Weighed[] } | null;
}

/**
 * TAITEST, Working on the Tactical AI: is told of every decision while a script has set `tell`, e.g. `npm run ai:look`, to
 * show why a Combatant does something. It changes nothing of a fight.
 */
export const watching: { tell: ((decided: Decided) => void) | null } = { tell: null };

/** Lists for Combat maps of one size, filled anew for each Combatant. */
interface Lists {
  readonly size: number;
  readonly ways: SafeWays;
  readonly open: Openness;
  /**
   * For each Tile reached: the time it is there, whether only Sprint steps get there in time, the times by Standard steps
   * alone and by Sprint steps alone, its place, the harm of the Reaction shots on the way, how likely one of them has it Ducking before it is there,
   * and what it then comes to that it is where it was hit, times how likely that is.
   */
  readonly time: Int32Array;
  readonly runs: Uint8Array;
  readonly walked: Int32Array;
  readonly ran: Int32Array;
  /** While `uncoveredTo` names somebody: for how much of `ran` the way there is in sight of one of them. */
  readonly bared: Int32Array;
  readonly nth: Int32Array;
  readonly hurt: Float64Array;
  /** How likely somebody whom nobody knows of waits for it on the way, and whether it stops on a Tile to look about. */
  readonly lurk: Float64Array;
  readonly looks: Uint8Array;
  readonly stopped: Float64Array;
  readonly stuck: Float64Array;
  /** What it comes to that a Combatant rests on a Tile, by `2 × tile` and one more for a Kneeling one. */
  readonly stamp: Int32Array;
  readonly harm: Float64Array;
  /** In a Simultaneous Tactical combat: the same once every opponent who keeps their head down has looked out again. */
  readonly later: Float64Array;
  readonly other: Float64Array;
  /** What of it only one gets that lives to use the place: how much further on it is there. */
  readonly gains: Float64Array;
  /** How likely somebody steps out to shoot at whoever rests on a Tile, from 0 to 1. */
  readonly darkStamp: Int32Array;
  readonly dark: Float32Array;
  /** How much hidden ground lies within a few Steps of a Tile, and which Tiles have been counted for one. */
  readonly aboutStamp: Int32Array;
  readonly about: Float32Array;
  readonly counted: Int32Array;
  counts: number;
  now: number;
}
let lists: Lists | null = null;

function listsFor(size: number): Lists {
  if (lists === null || lists.size !== size) {
    lists = {
      size,
      ways: new SafeWays(size),
      open: new Openness(size),
      time: new Int32Array(size),
      runs: new Uint8Array(size),
      walked: new Int32Array(size),
      ran: new Int32Array(size),
      bared: new Int32Array(size),
      nth: new Int32Array(size),
      hurt: new Float64Array(size),
      lurk: new Float64Array(size),
      looks: new Uint8Array(size),
      stopped: new Float64Array(size),
      stuck: new Float64Array(size),
      stamp: new Int32Array(2 * size),
      harm: new Float64Array(2 * size),
      later: new Float64Array(2 * size),
      other: new Float64Array(2 * size),
      gains: new Float64Array(2 * size),
      darkStamp: new Int32Array(size),
      dark: new Float32Array(size),
      aboutStamp: new Int32Array(size),
      about: new Float32Array(size),
      counted: new Int32Array(size),
      counts: 0,
      now: 0,
    };
  }
  lists.now += 1;
  return lists;
}

export const ownOf = (sim: Sim, side: Unit['c']['side']): Unit[] =>
  sim.units.filter((unit) => unit.able && unit.c.side === side);

/** The opponents that a side knows of or looks for, the one on the Search Tile among them. */
export const foesOf = (picture: Sim, side: Unit['c']['side']): Unit[] =>
  picture.units.filter((unit) => unit.able && unit.c.side !== side);

export const squareOf = (a: Unit, b: Unit): number =>
  (a.c.tile.x - b.c.tile.x) ** 2 + (a.c.tile.y - b.c.tile.y) ** 2;

/** What is left of the care that a side takes: less and less while nobody is harmed, so that it comes on in the end. */
function careOf({ sim, side, quiet }: Course, fights: boolean): number {
  const begins = side === 'agents' && sim.shots === 0 && !(fights && !sim.turnBased) ? WEIGHTS.begins : 1;
  const long = Math.max(0, quiet - WEIGHTS.patience);
  return begins * Math.max(WEIGHTS.boldest, pow(WEIGHTS.bolder, long));
}

/**
 * For how many Phases a Combatant has had nothing to do, those of both sides counted, as `quiet` counts them. In a
 * Turn-based Tactical combat the first of its side does not count: there nobody can do anything until the next.
 */
const idlesOf = ({ sim, number }: Course, job: TacticalJob | null): number =>
  job === null
    ? 0
    : 2 *
      Math.max(
        0,
        Math.ceil(((number - 1) * sim.rules.phaseTime - job.busy) / phasesApart(sim)) -
          (sim.turnBased ? 1 : 0),
      );

/** Whether a side that knows of no opponent has lost sight of one a few Phases ago. */
export const isGone = ({ sim, side, quiet }: Course): boolean =>
  sim.tacticians[side].lost !== null && quiet <= 2 * WEIGHTS.patience;

/** Whether a Tactical combat is a large fight. */
export const isCrowded = ({ turnBased, from }: Sim): boolean => !turnBased && from.combatants.length > CROWD;

const breadthOf = (sim: Sim): Breadth => (isCrowded(sim) ? IN_A_CROWD : USUAL);

/**
 * Whether a Combatant minds ground that nobody of their side has looked at, and who may wait there. In a large fight nobody
 * does: to weigh all of that ground, and to stop at each corner to look, would take most of the time there is.
 */
const mindsUnseen = (sim: Sim): boolean => !sim.from.plainView && !isCrowded(sim);

/** The opponents that a Combatant weighs one by one: the nearest. */
export const nearFoesOf = (sim: Sim, unit: Unit, foes: readonly Unit[]): Unit[] =>
  foes
    .filter((foe) => squareOf(unit, foe) <= FAR ** 2)
    .sort((a, b) => squareOf(unit, a) - squareOf(unit, b) || a.place - b.place)
    .slice(0, breadthOf(sim).foes);

/** Whether opponents answer it that a Combatant comes from one body to another, i.e. that it leans out or stands up. */
function isExposing(from: number, to: number): boolean {
  const { lean } = POSTURES[to] as (typeof POSTURES)[number];
  return (
    (lean !== null && lean !== (POSTURES[from] as (typeof POSTURES)[number]).lean) ||
    (from >= KNEELING && to < KNEELING)
  );
}

/** What counts as a place ahead for a Combatant whose Job leads it on over ground that nobody has looked at. */
export interface Ahead {
  /** How much a Tile must draw it at the least. */
  readonly least: number;
  /** The Tile for which it has set out already, i.e. where it stopped on its way only to look; -1 for none. */
  readonly tile: number;
}

/**
 * What counts besides in a Simultaneous Tactical combat, where the opponents shoot while a Combatant goes and shoots, and
 * not in between.
 */
interface Live {
  /** For each opponent: how long, in Ticks, until they shoot at the Combatant once they have them in sight. */
  readonly delays: Float64Array;
  /** For each opponent: for how much of that they have had them in sight already, where they are now. */
  readonly seen: Float64Array;
  /** The same for each Tile reached, by its place among them and the opponent. */
  readonly seenAt: Float32Array;
  /** For each opponent: what of their shots counts after the time that is weighed: less for one whom somebody else pins. */
  readonly after: Float64Array;
  /** Whether the Combatant goes by Sprint steps. */
  readonly runs: boolean;
  /** The Tiles to which others of the side are on their way. */
  readonly taken: ReadonlySet<number>;
  /** Where the Combatant is on their way to already, so that they do not turn back for a place that is as good; or -1. */
  readonly goal: number;
  /**
   * Whom the Combatant goes round, out of whose sight they are, and who is up yet, while others pin that one, and what it
   * costs to come into the view of that one; null for none.
   */
  readonly unpinned: { readonly foe: WeighedFoe; readonly price: number } | null;
  /** By how many places of a table of Open Hit chances their Composure damage widens their shots. */
  readonly nerves: number;
  /** What `glimpsedAt` gave so far, by `tile × 10 + posture`. */
  readonly glimpses: Map<number, number>;
  /** The fight with each of the others of the side where they are soon, for a Hip shot and for any other; see `soonOf`. */
  readonly soon: { readonly fromHip: Sim; readonly aimed: Sim };
  /** The Tiles on which they are now and soon. */
  readonly passes: readonly { readonly x: number; readonly y: number }[];
  /** From where the others shoot at whom, or are about to. */
  readonly aims: readonly { readonly from: TilePosition; readonly at: TilePosition }[];
  /** With which Shot types the Combatant may shoot at each opponent from where they are, as they stand or Kneel now. */
  readonly offers: Map<WeighedFoe, readonly ShotType[]>;
  /** What `ownsFrom` gave so far, by the Tile, the body, the opponent, and the Step type. */
  readonly owns: Map<string, readonly number[]>;
}

/** The line from an opponent to one who pins them: where it starts, one Step along it, and how long it is, in Tiles. */
interface Lane {
  readonly x: number;
  readonly y: number;
  readonly dx: number;
  readonly dy: number;
  readonly length: number;
}

/** What weighing the plays of one Combatant reads. */
export interface Weighing {
  readonly picture: Sim;
  readonly breadth: Breadth;
  readonly unit: Unit;
  readonly job: TacticalJob | null;
  /** The Jobs of all of the side. */
  readonly jobs: readonly TacticalJob[];
  /** How long what is weighed lasts, i.e. a Phase, and how much of it the Combatant has left. */
  readonly span: number;
  readonly left: number;
  /** How far off, in Ticks, a Tile may be to go to it: farther than `left` in a Simultaneous Tactical combat for some Jobs. */
  readonly reach: number;
  /** Null in a Turn-based Tactical combat. */
  readonly live: Live | null;
  readonly foes: readonly WeighedFoe[];
  readonly near: readonly Unit[];
  /** What the fall of one of its own counts for, and what it costs to be Ducking, besides the harm. */
  readonly caution: number;
  readonly halts: number;
  readonly tough: number;
  /** For each opponent: the squares of the harm it may do to each of the others of the side, added up. */
  readonly shared: Float64Array;
  /** For each opponent: what it is worth that it comes to be Ducking. */
  readonly pins: Float64Array;
  /** For each opponent: what it is worth to shoot at them at all, so that they mind the Combatant and not another. */
  readonly draws: Float64Array;
  /** How much a Tile draws it on, and how much the one does on which it stands. */
  readonly draw: (tile: number) => number;
  readonly drawn: number;
  /** How far a Tile is from where the Combatant was told to be, and whether they are to go there first of all. */
  readonly apart: Apart | null;
  readonly sent: boolean;
  readonly others: readonly Unit[];
  /** Where each of the others is, or is to be. */
  readonly stands: readonly { readonly x: number; readonly y: number }[];
  /** The lines along which others pin the opponent whom the Combatant goes round, for one who does. */
  readonly lanes: readonly Lane[];
  readonly closed: Uint8Array;
  readonly lists: Lists;
  /**
   * How likely somebody whom nobody of the side sees is on each Tile, as a weight: 0 for a Tile that the side has in
   * sight, or has had in sight since it searches; null in Plain view, which hides nobody.
   */
  readonly hidden: Float32Array | null;
  /** For each Tile the most that `hidden` has for a Tile that is a Step away. */
  readonly edges: Float32Array | null;
  /** The weights of `hidden` added up. */
  readonly unknown: number;
  /**
   * Null for a Combatant whom neither its Job nor that it has had nothing to do leads on, and for one that neither sets
   * out nor goes on after a look.
   */
  ahead: Ahead | null;
  /**
   * Whether the Job leads the Combatant somewhere, and what it costs them to stay where they are once nobody has fought for
   * long.
   */
  readonly leads: boolean;
  readonly impatience: number;
  readonly care: number;
  /** What Time left is worth here once it is no longer spent, up to `reserve`: a Reaction shot and a Rotation. */
  readonly reserve: number;
  readonly watch: number;
  /** How many Fires its Magazine holds when it is full, how many of them a Phase takes, and what an empty one costs. */
  readonly full: number;
  readonly uses: number;
  readonly empty: number;
  /** What the rest of its time is worth, by the Fires that its Magazine then holds and by its Time left. */
  readonly idle: Float64Array[];
  /** What it costs to leave its place, besides the Steps. */
  readonly leaves: number;
  /** What its shots count for, besides that they keep opponents from shooting at it. */
  readonly fights: number;
  /** Whether it has changed its body since it last went somewhere or shot, so that it does not change it back. */
  readonly turned: boolean;
  /** Whether it is Ducking, and so goes on to where it does nothing. */
  readonly ducking: boolean;
  /** The opponents who have the Combatant in plain sight while there is cover near by to shoot from; none otherwise. */
  uncoveredTo: readonly WeighedFoe[];
}

/**
 * What the opponents do to a Combatant who rests, where `harm` is what they would do in a Phase as they are now, and
 * `later` what they would once all of them are up. In a Turn-based Tactical combat that is what they do in their next
 * Phase. In a Simultaneous one it is what they do for as long as is left of the time, and for some time after it, since
 * whoever goes somewhere is not done with being there.
 */
const takenIn = ({ live, span }: Weighing, harm: number, later: number, left: number): number =>
  live === null ? harm : (harm * Math.max(0, left)) / span + WEIGHTS.after * later;

/** The same at a place of the lists. */
const takenAt = (weighing: Weighing, place: number, left: number): number =>
  takenIn(weighing, weighing.lists.harm[place] as number, weighing.lists.later[place] as number, left);

/** How long the shots of an opponent take to tell on somebody some Tiles away, in Ticks. */
const tellsAt = ({ hipReach, tells }: WeighedFoe, dx: number, dy: number): number =>
  dx * dx + dy * dy <= hipReach ? tells.near : tells.far;

/** What it costs the Combatant to be in plain sight of an opponent on a Tile where one could shoot at them. */
function bareOn(
  { lists: kept, picture, foes, care, live }: Weighing,
  tile: number,
  kneeling: boolean,
): number {
  const place = 2 * tile + (kneeling ? 1 : 0);
  return (kept.harm[place] as number) > 0 || (kept.later[place] as number) > 0
    ? care *
        (live === null ? WEIGHTS.bare : WEIGHTS.plain) *
        barest(picture.ground, foes, tile, kneeling ? KNEELING : UPRIGHT)
    : 0;
}

/** Up to what share of their body somebody may show who is behind cover. */
const COVERS = 0.5;

/**
 * The opponents who are up, further off than what is close by, and have the Combatant in plain sight where they are, if
 * there is a Tile near by with cover against all of them from which one of them can be shot at; none otherwise.
 */
function uncoveredToOf(weighing: Weighing): readonly WeighedFoe[] {
  const { picture, foes, unit, live, ducking, job, lists: kept } = weighing;
  const { ground } = picture;
  const { width } = ground;
  const { ways, ran, bared } = kept;
  const x = unit.at % width;
  const y = Math.floor(unit.at / width);
  // In a Turn-based Tactical combat whoever keeps their head down now is up again in their next Phase.
  const up = foes.filter(
    (foe) =>
      (live === null || foe.wakes <= 0) &&
      !foe.unit.standIn &&
      (foe.x - x) ** 2 + (foe.y - y) ** 2 > WEIGHTS.coverFrom ** 2 &&
      hasSight(ground, foe.at, unit.at, foe.range),
  );
  if (
    ducking ||
    job?.kind === 'fallBack' ||
    up.length === 0 ||
    barest(ground, up, unit.at, postureIndex(postureOf(unit))) <= COVERS
  ) {
    return [];
  }
  for (let place = 1; place < ways.count; place += 1) {
    const tile = ways.reached[place] as number;
    if ((ran[tile] as number) > WEIGHTS.coverNear || live?.taken.has(tile) === true) {
      continue;
    }
    for (const posture of posturesAt(ground, tile)) {
      if (
        barest(ground, up, tile, posture) <= COVERS &&
        up.some(
          (foe) =>
            estimateOf(ground, tile, posture, foe.at, foe.posture, 'target', unit.sightRange).shown > 0,
        )
      ) {
        bared[unit.at] = 0;
        for (let nth = 1; nth < ways.count; nth += 1) {
          const to = ways.reached[nth] as number;
          const from = ways.from[to] as number;
          const isBare = up.some((foe) => hasSight(ground, foe.at, to, foe.range));
          bared[to] = (bared[from] as number) + (isBare ? (ran[to] as number) - (ran[from] as number) : 0);
        }
        return up;
      }
    }
  }
  return [];
}

/**
 * What it costs that a play shoots from a Tile in plain sight of opponents while there is cover near by, or goes past that
 * cover on in their sight.
 */
const uncoveredBy = (
  { uncoveredTo, picture, unit, lists: kept }: Weighing,
  { tile, posture, foe }: Pick<Play, 'tile' | 'posture' | 'foe'>,
): number =>
  uncoveredTo.length > 0 &&
  ((tile !== unit.at && (kept.bared[tile] as number) > WEIGHTS.coverNear) ||
    (foe !== null && barest(picture.ground, uncoveredTo, tile, posture) > COVERS))
    ? WEIGHTS.uncovered
    : 0;

/** What it comes to that the Combatant rests on a Tile, upright or Kneeling; gives its place in the lists. */
function restOn(weighing: Weighing, tile: number, kneeling: boolean): number {
  const { lists: kept, picture, unit, stands, job } = weighing;
  const place = 2 * tile + (kneeling ? 1 : 0);
  if (kept.stamp[place] === kept.now) {
    return place;
  }
  const { ground, rules } = picture;
  const { width } = ground;
  kept.stamp[place] = kept.now;
  kept.harm[place] = harmOn(weighing, tile, kneeling ? KNEELING : UPRIGHT);
  kept.later[place] = weighing.live === null ? 0 : laterOn(weighing, tile, kneeling ? KNEELING : UPRIGHT);

  const x = tile % width;
  const y = Math.floor(tile / width);
  let beside = 0;
  for (const other of stands) {
    const square = (other.x - x) ** 2 + (other.y - y) ** 2;
    beside +=
      WEIGHTS.beside * closeness(square, WEIGHTS.apart) + WEIGHTS.near * closeness(square, WEIGHTS.nearby);
  }
  const gains = weighing.draw(tile) - weighing.drawn;
  kept.gains[place] = Math.max(0, gains);
  let worth = Math.min(0, gains) - beside - WEIGHTS.open * kept.open.at(tile);
  if (tile !== unit.at) {
    worth -= (weighing.live === null ? WEIGHTS.back : WEIGHTS.returns) * backTo(weighing, x, y);
  }
  worth -= bareOn(weighing, tile, kneeling);
  if (weighing.hidden !== null) {
    worth -= weighing.care * WEIGHTS.dark * darkAt(weighing, tile);
  }
  if (picture.flames[tile] === 1) {
    worth -= ((weighing.span / rules.burnInterval) * rules.burnDamage * 100) / weighing.tough;
  }
  worth -= elsewhere(weighing, tile);
  if (weighing.lanes.some((lane) => isInLane(lane, x, y))) {
    worth -= WEIGHTS.masks;
  }
  if (job?.kind === 'watch' && tile === job.way.at(-1) && kneeling === job.kneeling) {
    worth += WEIGHTS.asTold;
  }
  kept.other[place] = worth;
  return place;
}

/** Whether somebody on a Tile would hide an opponent from one who pins them, or be hit by what is meant for them. */
function isInLane(lane: Lane, x: number, y: number): boolean {
  const along = (x - lane.x) * lane.dx + (y - lane.y) * lane.dy;
  const aside = Math.abs((x - lane.x) * lane.dy - (y - lane.y) * lane.dx);
  return along > 0 && along < lane.length - WEIGHTS.lane && aside < WEIGHTS.lane;
}

/**
 * The lines along which the others pin the opponent whom a Combatant goes round, from where they have that one in sight or
 * are about to.
 */
function lanesOf(
  { byId, ground, turnBased }: Sim,
  job: TacticalJob | null,
  jobs: readonly TacticalJob[],
): readonly Lane[] {
  const foe = job?.kind === 'goRound' || job?.kind === 'goIn' ? byId.get(job.against ?? '') : undefined;
  if (foe === undefined || turnBased) {
    return [];
  }
  const { x, y } = foe.c.tile;
  return jobs.flatMap(({ kind, against, combatant }) => {
    const other = byId.get(combatant);
    if (kind !== 'pin' || against !== foe.c.id || other?.able !== true) {
      return [];
    }
    const from = [goalOf(other), other.at].find((at) => hasSight(ground, at, foe.at, other.sightRange));
    if (from === undefined) {
      return [];
    }
    const tile = tileAt(ground, from);
    const length = Math.max(1, hypot(tile.x - x, tile.y - y));
    return [{ x, y, dx: (tile.x - x) / length, dy: (tile.y - y) / length, length }];
  });
}

/** What it costs to be on a Tile for a Combatant whose Stance says where they are to be: they go there first of all. */
function elsewhere({ apart, unit, live }: Weighing, tile: number): number {
  const off = apart === null ? 0 : apart(tile, tile === unit.at);
  if (off === 0) {
    return 0;
  }
  return live === null ? 1 + 0.05 * Math.sqrt(off) : WEIGHTS.told + WEIGHTS.toldOff * Math.sqrt(off);
}

/** How near a Tile is to where the Combatant came from in its last Phases, from 0 to 1. */
function backTo({ picture, job, live }: Weighing, x: number, y: number): number {
  const { width } = picture.ground;
  const within = live === null ? WEIGHTS.trail : WEIGHTS.returnsTo;
  let nearest = 0;
  for (const from of job?.kind === 'fallBack' ? [] : (job?.trail ?? [])) {
    if (from === job?.way[0]) {
      // It has come back to where it is, and so goes on from there again.
      continue;
    }
    const square = ((from % width) - x) ** 2 + (Math.floor(from / width) - y) ** 2;
    nearest = Math.max(nearest, closeness(square, within));
  }
  return nearest;
}

/**
 * How much hidden ground lies within `STEPS_OUT` Steps of a Tile, by the weights of `hidden`: the more Steps away, the
 * less it counts, since whoever steps out from there has the less time left to shoot and to step back.
 */
function hiddenAbout({ picture, lists: kept }: Weighing, hidden: Float32Array, tile: number): number {
  if (kept.aboutStamp[tile] !== kept.now) {
    kept.aboutStamp[tile] = kept.now;
    const { stepTo } = picture.ground;
    const { counted } = kept;
    kept.counts += 1;
    const { counts } = kept;
    counted[tile] = counts;
    let sum = hidden[tile] as number;
    let edge = [tile];
    for (let step = 1; step <= STEPS_OUT; step += 1) {
      const share = 1 - step / (STEPS_OUT + 1);
      const next: number[] = [];
      for (const from of edge) {
        for (let place = from * 8; place < from * 8 + 8; place += 1) {
          const to = stepTo[place] as number;
          if (to >= 0 && counted[to] !== counts) {
            counted[to] = counts;
            sum += share * (hidden[to] as number);
            next.push(to);
          }
        }
      }
      edge = next;
    }
    kept.about[tile] = sum;
  }
  return kept.about[tile] as number;
}

/**
 * How likely somebody whom nobody of the side sees steps out to shoot at whoever rests on a Tile, from 0 to 1. One Tile in
 * view of it is enough for that, e.g. one behind a Doorway, if it lies a Step from ground that nobody has looked at and
 * that is not in view of it either: the more such ground lies about it, the likelier somebody is there, and the nearer it
 * is, the more it counts, since shots from close by are the deadlier.
 */
function darkAt(weighing: Weighing, tile: number): number {
  const { picture, lists: kept, hidden, edges, unknown } = weighing;
  if (hidden === null || edges === null) {
    return 0;
  }
  if (kept.darkStamp[tile] !== kept.now) {
    kept.darkStamp[tile] = kept.now;
    const { ground } = picture;
    const { width, stepTo } = ground;
    const x = tile % width;
    const y = Math.floor(tile / width);
    let most = 0;
    for (const beyond of seenFrom(ground, seerOn(ground, tile, IN_VIEW))) {
      if (edges[beyond] === 0) {
        continue;
      }
      const square = ((beyond % width) - x) ** 2 + (Math.floor(beyond / width) - y) ** 2;
      const near = closeness(square, IN_VIEW + 1);
      if (near * hiddenAbout(weighing, hidden, beyond) <= most) {
        continue;
      }
      for (let place = beyond * 8; place < beyond * 8 + 8; place += 1) {
        const from = stepTo[place] as number;
        if (from >= 0 && (hidden[from] as number) > 0 && !hasSight(ground, tile, from, IN_VIEW + 2)) {
          most = near * hiddenAbout(weighing, hidden, beyond);
          break;
        }
      }
    }
    kept.dark[tile] = 1 - exp((-WEIGHTS.lurkers * most) / unknown);
  }
  return kept.dark[tile] as number;
}

/**
 * What it is worth to rest at a place of the lists, where the Combatant takes some harm in all. In a Simultaneous Tactical
 * combat harm beyond what puts them out counts a little as well, so that of places that all look deadly the least deadly
 * are foreseen.
 */
function restWorth({ lists: kept, caution, tough, live }: Weighing, place: number, harm: number): number {
  const share = harm / tough;
  const beyond = live === null || share <= 1 ? 0 : WEIGHTS.beyond * (Math.min(MOST_HARM, share) - 1);
  return (
    (kept.other[place] as number) +
    (kept.gains[place] as number) * livesOf(share) -
    caution * (worthOf(share) + beyond)
  );
}

/** The harm that the opponents are taken to do in their next Phase to the Combatant on a Tile with a body. */
function harmOn({ picture, span, live, foes, shared }: Weighing, tile: number, posture: number): number {
  let sum = 0;
  if (live !== null) {
    for (let k = 0; k < foes.length; k += 1) {
      const foe = foes[k] as WeighedFoe;
      if (foe.fit > 0) {
        sum += (shareOf(picture, span, foe, shared[k] as number, tile, posture) * foe.fit) / foe.later;
      }
    }
    return sum;
  }
  for (let k = 0; k < foes.length; k += 1) {
    const foe = foes[k] as WeighedFoe;
    const harm = threatAt(picture.ground, span, foe, tile, posture) * foe.certainty;
    if (harm > 0) {
      // An opponent shoots at one at a time: the one it can do the most to, most likely.
      sum += (harm * harm * harm) / (harm * harm + (shared[k] as number));
    }
  }
  return sum;
}

/**
 * The harm that one opponent does in a Phase to the Combatant on a Tile with a body once they are up, where `shared` is
 * what they may do to the others: they shoot at one at a time, most likely the one to whom they can do the most.
 */
function shareOf(
  picture: Sim,
  span: number,
  foe: WeighedFoe,
  shared: number,
  tile: number,
  posture: number,
): number {
  const harm = threatAt(picture.ground, span, foe, tile, posture, foe.later) * foe.certainty;
  return harm <= 0 ? 0 : (harm * harm * harm) / (harm * harm + shared);
}

/** How likely it is the Combatant on a Tile with a body at whom one opponent shoots, and none of the others. */
function chosenBy(
  { picture, span, foes, shared }: Weighing,
  k: number,
  tile: number,
  posture: number,
): number {
  const foe = foes[k] as WeighedFoe;
  const harm = threatAt(picture.ground, span, foe, tile, posture, foe.later) * foe.certainty;
  return harm <= 0 ? 0 : (harm * harm) / (harm * harm + (shared[k] as number));
}

/** The harm that the opponents do in a Phase to the Combatant on a Tile with a body once all of them are up. */
function laterOn({ picture, span, live, foes, shared }: Weighing, tile: number, posture: number): number {
  let sum = 0;
  for (let k = 0; k < foes.length; k += 1) {
    const counts = live?.after[k] ?? 0;
    if (counts > 0) {
      sum += counts * shareOf(picture, span, foes[k] as WeighedFoe, shared[k] as number, tile, posture);
    }
  }
  return sum;
}

/**
 * What Time left is worth once the Combatant rests: enough of it for a Reaction shot. In a Simultaneous Tactical combat
 * whoever rests may always shoot.
 */
const watchWorth = ({ watch, reserve, live }: Weighing, left: number): number =>
  live === null ? watch * Math.min(1, left / reserve) : watch;

/**
 * TCOMBAT, Magazine: what comes of the Fires that a Magazine holds once the Phase is over: nothing where it is as full as
 * the Spare rounds allow, and the worse the fewer they are, above all where they would not last for the next Phase.
 */
const heldWorth = ({ full, uses, empty }: Weighing, held: number): number =>
  full === 0
    ? 0
    : -empty * (WEIGHTS.lacks * (1 - held / full) + (1 - WEIGHTS.lacks) * (1 - Math.min(1, held / uses)));

/** The most that the Magazine of the Combatant, which then holds some Fires, comes to hold with their Spare rounds. */
const fullestFrom = ({ unit: { c } }: Weighing, held: number): number =>
  fullest(c.handling, held, c.spareRounds);

/** What it is worth to rest without a Reload: whoever has a Fire left, and is not Ducking, may make a Reaction shot. */
const waitWorth = (weighing: Weighing, left: number, held: number, watches: boolean): number =>
  heldWorth(weighing, held) + (watches && held > 0 ? watchWorth(weighing, left) : 0);

/** What it costs in a Simultaneous Tactical combat to begin a Reload now, and not to go on with one. */
const reloadCost = ({ unit: { c } }: Weighing): number => (c.refilled > 0 ? 0 : WEIGHTS.reloads);

/** What it is worth to reload with all of the Time left, or until the Magazine is full, and then to wait. */
function reloadWorth(weighing: Weighing, left: number, held: number, watches: boolean): number {
  const { handling, magazine, refilled, spareRounds } = weighing.unit.c;
  const { refillTime } = handling;
  const full = fullestFrom(weighing, held);
  if (weighing.live !== null) {
    // It goes on until the Magazine is full, however long that takes, and until then they shoot at nobody.
    const time = reloadTime(handling, held, held === magazine ? refilled : 0, spareRounds);
    return (
      waitWorth(weighing, left, full, watches) -
      (watches ? (weighing.watch * time) / weighing.span : 0) -
      (held === magazine ? reloadCost(weighing) : WEIGHTS.reloads)
    );
  }
  let time = left + (held === magazine ? refilled : 0);
  let holds = held;
  const refills = (now: number): number => Math.min(full, refilledOnce(handling, now, null));
  while (holds < full && time >= refillTime) {
    time -= refillTime;
    holds = refills(holds);
  }
  const worth =
    waitWorth(weighing, holds < full ? 0 : time, holds, watches) -
    (held === magazine && refilled > 0 ? 0 : WEIGHTS.reloads);
  return holds < full
    ? worth +
        ((heldWorth(weighing, refills(holds)) - heldWorth(weighing, holds)) * WEIGHTS.begun * time) /
          refillTime
    : worth;
}

/** How near somebody of the side counts as one who comes along, in Tiles. */
const ALONG = 4;

/** What the rest of its time is worth to a Combatant who is not Ducking, whose Magazine holds some Fires. */
function idleWorth(weighing: Weighing, left: number, held: number): number {
  const { idle, span } = weighing;
  const known = (idle[held] ??= new Float64Array(span + 1).fill(NaN));
  let worth = known[left] as number;
  if (Number.isNaN(worth)) {
    worth = Math.max(
      waitWorth(weighing, left, held, true),
      held < fullestFrom(weighing, held) ? reloadWorth(weighing, left, held, true) : -Infinity,
    );
    known[left] = worth;
  }
  return worth;
}

/** Whether a Combatant who has nothing better to do reloads with what is left of its time. */
export function reloadsNow(weighing: Weighing, left = weighing.left): boolean {
  const { magazine, ducking } = weighing.unit.c;
  return (
    left > 0 &&
    magazine < weighing.full &&
    reloadWorth(weighing, left, magazine, !ducking) > waitWorth(weighing, left, magazine, !ducking)
  );
}

/**
 * The most that it is worth to rest from a Tile and a body with some Time left: as it is, behind its corner again,
 * Kneeling, or a Step away. `harm` is what it takes besides, `spared` what of the threat of the opponent `foe` its shots
 * take away, i.e. how likely that one is out by then or Ducking, and `held` how many Fires its Magazine still holds.
 */
function bestRest(
  weighing: Weighing,
  tile: number,
  posture: number,
  left: number,
  harm: number,
  foe: WeighedFoe | null,
  spared: number,
  held: number,
): number {
  const { picture, closed, foes, shared, span, live } = weighing;
  const { ground, rules } = picture;
  const { leanTime, kneelTime, standUpTime } = rules;
  const k = foe === null ? -1 : foes.indexOf(foe);
  let most = -Infinity;
  const sparedAt = (at: number, body: number, time: number): number => {
    if (foe === null || spared <= 0) {
      return 0;
    }
    if (live !== null) {
      const harm = spared * shareOf(picture, span, foe, shared[k] as number, at, body);
      return takenIn(weighing, (harm * foe.fit) / foe.later, harm * (live.after[k] as number), time);
    }
    const its = threatAt(ground, span, foe, at, body) * foe.certainty;
    return its <= 0 ? 0 : (spared * its * its * its) / (its * its + (shared[k] as number));
  };
  const weigh = (at: number, kneeling: boolean, time: number, extra = 0): void => {
    if (time > left) {
      return;
    }
    const place = restOn(weighing, at, kneeling);
    const takes = Math.max(
      0,
      takenAt(weighing, place, left - time) - sparedAt(at, kneeling ? KNEELING : UPRIGHT, left - time),
    );
    const worth = restWorth(weighing, place, takes + harm) + idleWorth(weighing, left - time, held) - extra;
    if (worth > most) {
      most = worth;
    }
  };
  const body = POSTURES[posture] as (typeof POSTURES)[number];
  let ready = 0;
  if (body.lean === null) {
    weigh(tile, body.kneeling, 0);
  } else {
    // It stays leaning past the corner, where it is seen.
    const place = restOn(weighing, tile, body.kneeling);
    const takes = Math.max(0, takenBy(weighing, tile, posture, left) - sparedAt(tile, posture, left));
    most = restWorth(weighing, place, takes + harm) + waitWorth(weighing, left, held, true);
    ready = leanTime;
    weigh(tile, body.kneeling, ready);
  }
  if (!body.kneeling) {
    weigh(tile, true, ready + kneelTime);
  } else {
    ready += standUpTime;
  }
  const steps = ground.steps.standard;
  if (left >= ready + steps.straight) {
    // Without a Phase that ends, whoever leaves where they are to be to shoot has left it, although they come back.
    const left = live === null ? 0 : elsewhere(weighing, tile);
    for (let place = tile * 8; place < tile * 8 + 8; place += 1) {
      const next = ground.stepTo[place] as number;
      if (next >= 0 && closed[next] === 0 && picture.flames[next] !== 1 && live?.taken.has(next) !== true) {
        const time = ready + stepTimeAt(ground, steps, place);
        const extra = WEIGHTS.step + (left === 0 ? 0 : Math.max(0, left - elsewhere(weighing, next)));
        weigh(next, false, time, extra);
        weigh(next, true, time + kneelTime, extra);
      }
    }
  }
  return most;
}

/** What a Combatant takes who rests on a Tile with some body, e.g. leaning past a corner. */
const takenBy = (weighing: Weighing, tile: number, posture: number, left: number): number =>
  takenIn(
    weighing,
    harmOn(weighing, tile, posture),
    weighing.live === null ? 0 : laterOn(weighing, tile, posture),
    left,
  );

/**
 * What one shot of each Shot type does by an estimate, in hundredths of health; null for one that has nothing to shoot
 * at, e.g. a Hip shot of a Combatant who is Kneeling behind a Half-wall.
 */
function harmsOf(
  { turnBased }: Sim,
  plans: readonly ShotPlan[],
  damage: number,
  { table, length, shown, hipShown }: Estimate,
): (number | null)[] {
  return plans.map(({ places, fromHip }) => {
    const sees = fromHip ? hipShown : shown;
    if (sees === 0) {
      return null;
    }
    let hits = 0;
    for (let fire = 0; fire < places.length; fire += 1) {
      const open = openChance(table, (places[fire] as number) + length);
      hits += turnBased ? open : chanceAtPart(open, sees);
    }
    return turnBased ? (hits * sees * damage) / 1000 : (hits * damage) / 10;
  });
}

/**
 * Whether one of its own stands in the way from a Tile to an opponent, or right behind that one, or in a Simultaneous
 * Tactical combat, is about to.
 */
function isInTheWay({ others, live }: Weighing, x: number, y: number, foe: WeighedFoe): boolean {
  const isIn = (tile: TilePosition): boolean => isOnLine({ x, y }, foe, tile);
  return live === null ? others.some(({ c }) => isIn(c.tile)) : live.passes.some(isIn);
}

/** Whether somebody on a Tile is likely to be hit by shots from one place at another. */
function isOnLine(from: TilePosition, to: TilePosition, tile: TilePosition): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = hypot(dx, dy);
  const along = ((tile.x - from.x) * dx + (tile.y - from.y) * dy) / length;
  const aside = Math.abs((tile.x - from.x) * dy - (tile.y - from.y) * dx) / length;
  return along > 0.5 && along < length + 3 && aside < WAY_WIDE + WAY_WIDER * along;
}

/** Where a Combatant is after so many Ticks in a Simultaneous Tactical combat, by the way that they have settled to go. */
function tileAfter(picture: Sim, { at, c }: Unit, within: number): number {
  const { ground, time } = picture;
  const { action, ai } = c;
  let tile = at;
  let left = within - Math.max(0, (ai.play?.from ?? 0) - time);
  if (action !== null && action.kind === 'step') {
    left -= action.ends - time;
    if (left < 0) {
      return tile;
    }
    tile = action.to.y * ground.width + action.to.x;
  }
  const way = ai.play?.way ?? [];
  const steps = ground.steps[ai.play?.stepType ?? 'standard'];
  for (let place = way.indexOf(tile) + 1; place > 0 && place < way.length; place += 1) {
    const next = way[place] as number;
    left -= stepTimeAt(ground, steps, stepPlace(ground, tile, next));
    if (left < 0) {
      break;
    }
    tile = next;
  }
  return tile;
}

/**
 * The fight with each of the others of the side of a Combatant where they are after so many Ticks, so that nobody aims past
 * somebody who is about to step into the way.
 */
function soonOf(picture: Sim, unit: Unit, within: number): Sim {
  const { ground } = picture;
  let moves = false;
  const units = picture.units.map((other) => {
    const at =
      other === unit || !other.able || other.c.side !== unit.c.side
        ? other.at
        : tileAfter(picture, other, within);
    if (at === other.at) {
      return other;
    }
    moves = true;
    return { ...other, at, c: { ...other.c, tile: tileAt(ground, at), kneeling: false, lean: null } };
  });
  return moves ? picturedWith(picture, units) : picture;
}

/**
 * The shots that a Combatant may make at an opponent in a Simultaneous Tactical combat, as they are once the others are
 * where they go: whoever aims past somebody who is on their way out of the line shoots when they are gone. Only a Hip shot,
 * which goes off at once, must not hit them where they are now either.
 */
function pastOthers(
  { soon }: Pick<Live, 'soon'>,
  picture: Sim,
  unit: Unit,
  foe: Unit,
  offered: readonly ShotChoice[],
): ShotChoice[] {
  const aimed = soon.aimed === picture ? offered : shotChoices(soon.aimed, unit, foe, false);
  const fromHip = soon.fromHip === picture ? offered : shotChoices(soon.fromHip, unit, foe, false);
  return [
    ...aimed.filter(({ shotType }) => !isFromHip(shotType)),
    ...fromHip.flatMap((choice) => {
      const now = isFromHip(choice.shotType)
        ? offered.find(({ shotType }) => shotType === choice.shotType)
        : undefined;
      return now === undefined ? [] : [{ ...choice, own: Math.max(choice.own, now.own) }];
    }),
  ];
}

/** How long after their last Step somebody makes a Hip shot, about, in Ticks. */
const AFTER_STEP = 20;

/**
 * How likely a shot of each Shot type from another Tile hits one of their own in a Simultaneous Tactical combat, in
 * thousandths, once the others are where they go; as many as there are where somebody would hide the opponent.
 */
function ownsFrom(
  { picture, unit, live }: Weighing,
  tile: number,
  posture: number,
  foe: WeighedFoe,
  stepType: StepType,
): readonly number[] {
  const key = `${tile} ${posture} ${foe.unit.place} ${stepType}`;
  const known = live?.owns.get(key);
  if (known !== undefined) {
    return known;
  }
  const { ground } = picture;
  const { x, y } = tileAt(ground, tile);
  const { kneeling, lean } = POSTURES[posture] as (typeof POSTURES)[number];
  const there: Unit = {
    ...unit,
    at: tile,
    c: {
      ...unit.c,
      tile: { x, y },
      kneeling,
      lean,
      facing: facingNearest(foe.x - x, foe.y - y),
      settled: null,
      carry: 'raised',
      action: null,
      // Whoever has just come there is not steady yet.
      lastStep: tile === unit.at ? unit.c.lastStep : { stepType, at: picture.time - AFTER_STEP },
    },
  };
  const then = live?.soon.aimed ?? picture;
  const units = then.units.map((each) => (each === unit ? there : each));
  const chances = ownChancesOf(picturedWith(then, units), there, foe.unit);
  const owns = unit.c.handling.shotTypes.map((each) => chances.get(each) ?? 1000);
  live?.owns.set(key, owns);
  return owns;
}

/** The Reaction shots that shots from one Tile with one body draw, as `bestShots` counts them. */
interface Answer {
  readonly foe: WeighedFoe;
  readonly harm: number;
  /** How likely one of them has the Combatant Ducking, so that it does nothing more. */
  readonly stops: number;
  /** What the opponent has to answer with, i.e. their Time left times their Reflexes, and what each answer takes of it. */
  readonly score: number;
  readonly each: number;
  /** How many it has given before the first shot. */
  readonly given: number;
  /**
   * In a Simultaneous Tactical combat: how long the opponent has had the Combatant in sight, how long it takes until their
   * shots tell, and how long each lasts.
   */
  readonly seen: number;
  readonly delay: number;
  readonly takes: number;
  /** And what of the harm of those shots is left once the Combatant keeps their head down. */
  readonly low: number;
}

/** The last Step of a Combatant before they shoot in a Simultaneous Tactical combat. */
interface LastStep {
  /** Null for one who has made none. */
  readonly stepType: StepType | null;
  /** How long ago it ended, in Ticks; less than 0 for one that they still have to make. */
  readonly since: number;
  /** Whether what one shot does is told as it is after that Step already. */
  readonly told: boolean;
}

/** How many shots an opponent makes at a Combatant whom they have had in sight for some time. */
const shotsIn = ({ seen, delay, takes }: Answer, time: number): number =>
  Math.max(0, seen + time - delay) / takes;

/** How likely a Reaction shot of an opponent has the Combatant Ducking on a Tile. */
function stopsOn({ picture, unit }: Weighing, foe: WeighedFoe, tile: number): number {
  if (foe.answer === null) {
    return 0;
  }
  const { width } = picture.ground;
  const off = hypot(foe.x - (tile % width), foe.y - Math.floor(tile / width));
  return (
    foe.certainty * downAt(unit.c.ducking ? 0 : pressedShare(unit), pressOf(picture, foe.answer, unit, off))
  );
}

/** What of the harm that an opponent does to somebody on a Tile is left once that one keeps their head down. */
function lowOn({ ground }: Sim, foe: WeighedFoe, tile: number): number {
  const dx = foe.x - (tile % ground.width);
  const dy = foe.y - Math.floor(tile / ground.width);
  return shownFrom(ground, foe.at, tile, dx, dy, KNEELING) <= COVERED ? LOW_COVERED : LOW_OPEN;
}

/** What it comes to that the Combatant is Ducking on a Tile until its next Phase, after some harm. */
function stuckOn(weighing: Weighing, tile: number, harm: number): number {
  const place = restOn(weighing, tile, true);
  return (
    restWorth(weighing, place, takenAt(weighing, place, weighing.left / 2) + harm) -
    weighing.halts +
    heldWorth(weighing, weighing.unit.c.magazine)
  );
}

/**
 * The best that the Combatant does with shots at one opponent from a Tile with a body, where `harms` is what one shot of
 * each Shot type does to that opponent as they are, null for one that cannot be made, `low` what of that is left once
 * the opponent is Ducking, and `left` the Time left once the Combatant is ready to shoot there. `exposes` tells whether
 * the Combatant leans out or stands up for that, which opponents answer. They make no more Fires than their Magazine holds.
 * `carry` is where they have their weapon then, `ready` how long each opponent has had them in sight, less than 0 for one
 * who keeps their head down for a while yet, and `lastStep` their last Step before that, which count in a Simultaneous
 * Tactical combat.
 */
function bestShots(
  weighing: Weighing,
  tile: number,
  posture: number,
  foe: WeighedFoe,
  harms: readonly (number | null)[],
  low: number,
  plans: readonly ShotPlan[],
  left: number,
  first: number,
  before: number,
  exposes: boolean,
  carry: WeaponCarry,
  ready: (opponent: number) => number,
  lastStep: LastStep,
  owns: readonly number[] | null = null,
  begunBy: (shot: number) => number = () => 0,
): { readonly worth: number; readonly shot: number; readonly shots: number } | null {
  const { picture, unit, foes, live, span } = weighing;
  const { width } = picture.ground;
  const lead = leadOf(picture);
  const { reflexes } = unit.c.attributes;
  const { magazine } = unit.c;
  // In a Simultaneous Tactical combat Hip shots are so quick that they would press somebody from any distance.
  const hipReach = live === null ? Infinity : hipReachOf(plansOf(picture, unit));
  const answers: Answer[] = [];
  let harm = before;
  // How likely no Reaction shot has it Ducking before its first shot.
  let begins = 1;
  for (const [k, other] of foes.entries()) {
    if (other.answer !== null) {
      // In a Simultaneous Tactical combat they shoot at whom they like, whoever shoots at them.
      const chosen = live === null ? 1 : chosenBy(weighing, k, tile, posture);
      const takes = reactionAt(picture, other, tile, posture) * other.certainty * chosen;
      if (takes > 0) {
        const stops = stopsOn(weighing, other, tile) * chosen;
        const score = other.left * other.unit.c.attributes.reflexes;
        const answersFirst = live === null && exposes && score > lead * left * reflexes;
        if (answersFirst) {
          harm += begins * takes;
          begins *= 1 - stops;
        }
        answers.push({
          foe: other,
          harm: takes,
          stops,
          score,
          each: other.answer.time * other.unit.c.attributes.reflexes,
          given: answersFirst ? 1 : 0,
          seen: live === null ? 0 : ready(k),
          delay:
            live === null
              ? 0
              : (live.delays[k] as number) +
                tellsAt(other, other.x - (tile % width), other.y - Math.floor(tile / width)),
          takes: other.answer.time,
          low: live === null ? 0 : lowOn(picture, other, tile),
        });
      }
    }
  }
  const pin = weighing.pins[foes.indexOf(foe)] as number;
  const drawn = weighing.draws[foes.indexOf(foe)] as number;
  const off = hypot(foe.x - (tile % width), foe.y - Math.floor(tile / width));
  // One who has the Composure damage for it already is not pinned any better by more shots. In a Simultaneous Tactical
  // combat it goes meanwhile, so whoever would keep them down has to go on.
  const pressedAfter = (time: number): number =>
    live === null ? foe.pressed : Math.max(0, foe.pressed - fadeOf(picture) * Math.min(span, time));
  // How likely one who keeps their head down for so long still does so at the end.
  const keepsDown = (wakes: number): number => Math.max(0, Math.min(1, (2 * wakes) / span - 1));
  const wasDown = live !== null && foe.down ? keepsDown(foe.wakes) : downAt(pressedAfter(span), 0);
  const inTheOpen = tableInTheOpen(UPRIGHT);
  const length = lengthPlaceOf((foe.x - (tile % width)) ** 2 + (foe.y - Math.floor(tile / width)) ** 2);
  let best: { worth: number; shot: number; shots: number } | null = null;
  for (let shot = 0; shot < plans.length; shot += 1) {
    const plan = plans[shot] as ShotPlan;
    const { time } = plan;
    const own = owns === null ? 0 : (owns[shot] as number);
    const does = harms[shot] as number | null;
    const isOutdone =
      live !== null &&
      plans.some(
        (other, nth) =>
          goesOnAfter(plan, other, magazine) &&
          (harms[nth] ?? null) !== null &&
          (owns?.[nth] ?? 0) <= OWN_MOST,
      );
    if (does === null || own > OWN_MOST || isOutdone || (plan.fromHip && off * off > hipReach)) {
      continue;
    }
    const ownHarm = (OWN_COUNTS * own * unit.c.weaponDamage * 100) / (1000 * weighing.tough);
    const each = does * WEIGHTS.deals;
    const press = pressOf(picture, plan, foe.unit, off);
    const volley = plan.places.length;
    // A shot goes on however long it takes where no Phase ends it. What of it is done already takes no more time.
    const brings = live === null ? 0 : bringTime(weighing, carry, shot) - begunBy(shot);
    const fit = live === null ? Math.floor(left / time) : Math.max(1, Math.floor((left - brings) / time));
    const most = Math.min(5, fit, Math.ceil(magazine / volley));
    /** When the first shot is over, from now on. */
    const begun = span - left + brings;
    const isLow = foe.down && (live === null || foe.wakes > begun + time);
    let dealt = 0;
    let pressed = 0;
    let down = isLow ? 1 : 0;
    let taken = harm;
    let out = 0;
    // How likely no Reaction shot has it Ducking yet.
    let goesOn = begins;
    /** What the Hit chance of a shot that is fired so long from now is, as told by how steady the shooter is then. */
    const chanceAt = (time: number): number =>
      openChance(
        inTheOpen,
        (plan.places[0] as number) +
          length +
          (live as Live).nerves +
          unsteadyBy(picture.rules, lastStep.stepType, lastStep.since + time),
      );
    const told =
      live === null
        ? 1
        : Math.max(
            1,
            lastStep.told
              ? chanceAt(begun + time - unit.c.handling.recover)
              : openChance(inTheOpen, (plan.places[0] as number) + length),
          );
    for (let shots = 1; shots <= most; shots += 1) {
      let steadies = 1;
      // How likely that shot is made at all.
      let made = 1;
      if (live !== null) {
        // What the opponents do until this shot is fired comes before it.
        const fires = (count: number): number =>
          count === 0 ? 0 : brings + count * time - unit.c.handling.recover;
        const before = goesOn;
        for (const answer of answers) {
          const many = shotsIn(answer, fires(shots)) - shotsIn(answer, fires(shots - 1));
          const tells = many * (answer.foe === foe ? (1 - out) * (1 - down) : 1);
          taken += answer.harm * tells * (before + (1 - before) * answer.low);
          goesOn = Math.max(0, goesOn - before * tells * answer.stops);
        }
        // Whoever is out of the fight by then makes no shot, and one right after a Step or under fire goes wide.
        const lives = livesOf(taken / weighing.tough);
        steadies = (lives * chanceAt(begun + shots * time - unit.c.handling.recover)) / told;
        made = goesOn * lives;
      }
      const steady =
        (shots === 1 ? first : 1) * steadies * goesOn * Math.min(1, magazine / volley - shots + 1);
      dealt += each * steady * (foe.down ? 1 : 1 - down + down * low);
      // What shots press counts as a whole where they are made, and not a little where they may be.
      pressed += live === null ? press * steady : press * (shots === 1 ? first : 1);
      const over = begun + shots * time;
      const isDown =
        live === null
          ? downAt(pressedAfter(over), pressed)
          : made *
              (isLow
                ? keepsDown(
                    Math.max(
                      foe.wakes,
                      over +
                        fadesIn(
                          picture,
                          pressedAfter(over) + (pressed * picture.strain.duckingComposureShare) / 100,
                        ),
                    ),
                  )
                : downAt(pressedAfter(over), pressed)) +
            (1 - made) * wasDown;
      down = Math.max(down, isDown);
      const share = dealt / foe.tough;
      out = share <= 0 ? 0 : 1 - exp(-pow(share, WEIGHTS.sure));
      const fightsOn = (1 - out) * (1 - down);
      for (const answer of live === null ? answers : []) {
        const has = answer.score - (shots - 1 + answer.given) * answer.each;
        if (has >= answer.each && has > lead * (left - shots * time) * reflexes) {
          const answers = goesOn * (answer.foe === foe ? fightsOn : 1);
          taken += answer.harm * answers;
          goesOn -= answers * answer.stops;
        }
      }
      const held = isDown - wasDown;
      if (share < TELLS && held < PRESSES) {
        // It would shoot for nothing.
        continue;
      }
      const spared = out + (1 - out) * held * (1 - (live === null ? WEIGHTS.pressed : WEIGHTS.downs));
      const rests = bestRest(
        weighing,
        tile,
        posture,
        Math.max(0, left - brings - shots * time),
        taken,
        foe,
        spared,
        Math.max(0, magazine - shots * volley),
      );
      // In a Simultaneous Tactical combat whoever does nothing would be Ducking as well.
      const worth =
        weighing.fights * foe.certainty * (worthOf(share) + pin * (1 - out) * held + drawn * goesOn) -
        ownHarm * shots +
        (live === null ? goesOn : 1) * rests +
        (live === null && goesOn < 1 ? (1 - goesOn) * stuckOn(weighing, tile, taken) : 0);
      if (best === null || worth > best.worth) {
        best = { worth, shot, shots };
      }
    }
  }
  return best;
}

/**
 * How much of a shot at an opponent, by the place of its Shot type, a Combatant has done already in a Simultaneous Tactical
 * combat, in Ticks: of the Aim, or of bringing the weapon to where the shot is made.
 */
const begunOf =
  ({ picture, unit, live }: Weighing, foe: WeighedFoe) =>
  (shot: number): number => {
    const { action, handling } = unit.c;
    const shotType = handling.shotTypes[shot];
    return live !== null &&
      action !== null &&
      shotType !== undefined &&
      ((action.kind === 'aim' && action.target === foe.unit.c.id && action.shotType === shotType) ||
        ((action.kind === 'raise' || action.kind === 'lower') && action.to === carryOfShot(shotType)))
      ? picture.time - action.started
      : 0;
  };

/** How long it takes to bring the weapon from one height to the one at which a shot is made, by its place. */
function bringTime({ picture, unit }: Weighing, from: WeaponCarry, shot: number): number {
  const { handling } = unit.c;
  return carryTime(picture.rules, handling, from, carryOfShot(handling.shotTypes[shot] as ShotType));
}

/** The middle of where some Combatants stand; where `unit` stands for none. */
function middleOf(units: readonly Unit[], unit: Unit): { readonly x: number; readonly y: number } {
  if (units.length === 0) {
    return unit.c.tile;
  }
  let x = 0;
  let y = 0;
  for (const { c } of units) {
    x += c.tile.x;
    y += c.tile.y;
  }
  return { x: x / units.length, y: y / units.length };
}

/** The Tile of a way that lies so many Steps on from where somebody on it, or beside it, is; its end where it is shorter. */
function furtherOn({ width }: Ground, at: number, way: readonly number[], steps: number): number {
  let on = 0;
  let least = Infinity;
  way.forEach((tile, place) => {
    const off =
      ((tile % width) - (at % width)) ** 2 + (Math.floor(tile / width) - Math.floor(at / width)) ** 2;
    if (off <= least) {
      on = place;
      least = off;
    }
  });
  return way[Math.min(way.length - 1, on + steps)] as number;
}

/** TAI, Jobs: how much each Tile draws a Combatant on toward what its Job has it do. */
function drawOf(
  picture: Sim,
  unit: Unit,
  job: TacticalJob | null,
  plan: TacticalPlan | null,
  round: Round | null,
  foes: readonly WeighedFoe[],
  known: readonly WeighedFoe[],
  caution: number,
  together: number,
  eager: number,
): (tile: number) => number {
  const { ground } = picture;
  const span = spanOf(picture);
  const fights = known.length > 0 ? known : foes;
  const about = known.find((foe) => foe.unit.c.id === job?.against);
  let away: ReturnType<typeof waysFrom> | null = null;
  const phasesOff = (tile: number): number => {
    away ??= waysFrom(ground, [unit.at]);
    return Math.min(away.at(tile), 100_000) / span;
  };
  const stays = (tile: number): number => -WEIGHTS.astray * phasesOff(tile);
  const toFight = (weight: number): ((tile: number) => number) => {
    if (fights.length === 0) {
      return () => 0;
    }
    const { worth } = drawToFight(picture, unit, fights, about, caution, together);
    return (tile) => weight * (worth[tile] as number);
  };
  const toward = (goals: readonly number[], weight = WEIGHTS.goes): ((tile: number) => number) => {
    const ways = waysFrom(ground, goals);
    return (tile) => (-weight * Math.min(ways.at(tile), 100_000)) / span;
  };
  switch (job?.kind) {
    case 'goRound':
    case 'goIn': {
      if (isCrowded(picture)) {
        // In a large fight they go by the way that the leader of their Fire team found, and look for none of their own.
        return job.way.length > 1
          ? toward([furtherOn(ground, unit.at, job.way, LEADS_BY)], WEIGHTS.pulls)
          : toFight(WEIGHTS.ahead);
      }
      const approach =
        about === undefined
          ? null
          : (approachTo(picture, unit, about, known, round, job.way) ??
            approachTo(picture, unit, about, known, null, job.way));
      const pull = picture.turnBased ? WEIGHTS.pull : WEIGHTS.pulls;
      return approach === null ? toFight(WEIGHTS.ahead) : (tile) => -pull * phasesTo(picture, approach, tile);
    }
    case 'pin': {
      if (about === undefined) {
        return toFight(WEIGHTS.ahead);
      }
      // A post far off, or one where it would be shot, is worth less than where it is: it stays and covers the others.
      const { worth } = drawToPin(picture, unit, about, known, caution, together);
      return (tile) =>
        Math.max(WEIGHTS.leastPost + stays(tile), (worth[tile] as number) - WEIGHTS.toPost * phasesOff(tile));
    }
    case 'moveUp':
    case 'search': {
      const goal = plan?.goal ?? null;
      if (goal === null) {
        return toFight(WEIGHTS.ahead);
      }
      // Whoever looks for somebody need not go to where they may be: to look in there, e.g. by a window, does as well.
      return toward(job.kind === 'moveUp' ? [goal] : [goal, ...viewsOf(ground, goal)]);
    }
    case 'fallBack': {
      const home = homeOf(ground, unit);
      if (picture.turnBased) {
        return toward(home, WEIGHTS.home);
      }
      const ways = waysFrom(ground, home);
      return (tile) => {
        const off = Math.min(ways.at(tile), 100_000);
        return (
          eager * ((off === 0 ? WEIGHTS.arrived : 0) - (WEIGHTS.homeward * off) / picture.rules.phaseTime)
        );
      };
    }
    case 'watch':
      return toward([job.way.at(-1) as number], WEIGHTS.home);
    case 'hold':
      return stays;
    default:
      return toFight(WEIGHTS.ahead);
  }
}

/** The Tiles near a Tile from which it is in sight. */
export const viewsOf = (ground: Ground, tile: number): number[] =>
  [...seenFrom(ground, seerOn(ground, tile, IN_VIEW))].filter((from) => ground.open[from] === 1);

/** Where a Combatant falls back to: the Tile that its Stance names, or the Starting area of its side. */
export function homeOf(ground: Ground, { at, c }: Unit): readonly number[] {
  const named = c.stanceGiven?.tile ?? null;
  if (named !== null) {
    return [named.y * ground.width + named.x];
  }
  const home: number[] = [];
  for (let tile = 0; tile < ground.size; tile += 1) {
    if (ground.open[tile] === 1 && areaOf(ground, tile) === c.side) {
      home.push(tile);
    }
  }
  return home.length === 0 ? [at] : home;
}

/** What it is worth to a side that an opponent comes to be Ducking: what it then does not do to the side. */
function pinWorthOf(
  picture: Sim,
  foe: WeighedFoe,
  own: readonly { readonly unit: Unit; readonly tough: number }[],
  job: TacticalJob | null,
  others: readonly TacticalJob[],
): number {
  let most = 0;
  for (const { unit, tough } of own) {
    const harm = threatAt(
      picture.ground,
      spanOf(picture),
      foe,
      unit.at,
      postureIndex(postureOf(unit)),
      foe.later,
    );
    most = Math.max(most, harm / tough);
  }
  const { id } = foe.unit.c;
  const isPinned = job?.kind === 'pin' && job.against === id;
  // What it covers are those who go round the opponent, or who fall back from it.
  const isCover = others.some((other) =>
    other.kind === 'fallBack'
      ? job?.kind === 'pin'
      : (other.kind === 'goRound' || other.kind === 'goIn') && other.against === id,
  );
  return WEIGHTS.pins * WEIGHTS.caution * worthOf(most) + (isPinned ? 0.15 : 0) + (isCover ? 0.15 : 0);
}

/** Whether somebody who has gone round an opponent waits for the Combatant with a Job to pin that one. */
const isOpening = (
  { turnBased }: Sim,
  { unit }: WeighedFoe,
  job: TacticalJob | null,
  others: readonly TacticalJob[],
): boolean =>
  !turnBased &&
  job?.kind === 'pin' &&
  job.against === unit.c.id &&
  others.some(({ kind, against, covered }) => kind === 'goIn' && against === unit.c.id && covered);

/**
 * What a Combatant weighs their plays by, as the fight stands. `ahead` is undefined where they are still where they were
 * when their Phase began: only then do they take upon themselves what may wait ahead. Where they stopped on their way only
 * to look, it is that of the `Weighing` by which they set out, and otherwise null: once they have gone some way, with less
 * Time left to do anything about it, going on must be worth the risk. `goal` is where they are on their way to in a
 * Simultaneous Tactical combat, or -1.
 */
export function weighingOf(
  course: Course,
  unit: Unit,
  job: TacticalJob | null,
  plan: TacticalPlan | null,
  round: Round | null,
  {
    turned,
    ducking,
    ahead,
    goal: under = -1,
  }: Pick<Weighing, 'turned' | 'ducking'> & {
    readonly ahead: Ahead | null | undefined;
    readonly goal?: number;
  },
): Weighing {
  const { sim, side } = course;
  const picture = pictureOf(sim, side);
  const { ground, rules } = picture;
  const { width } = ground;
  const { c } = unit;
  const span = spanOf(picture);
  const kept = listsFor(ground.size);
  // Whoever has had nothing to do takes the less care, the longer it was so, whatever the others of its side do.
  const idles = idlesOf(course, job);
  const all = foesOf(picture, side);
  const bold =
    careOf(
      course,
      all.some((foe) => !isLookedFor(picture, foe)),
    ) * pow(WEIGHTS.bolder, idles);
  // Whoever falls back grows bolder only on the way there, and never comes out again to fight.
  const isLeaving = job?.kind === 'fallBack' && !picture.turnBased;
  const care = isLeaving ? 1 : Math.max(WEIGHTS.boldest, bold);
  const caution = WEIGHTS.caution * care;
  const near = nearFoesOf(sim, unit, all);
  const own = ownOf(sim, side);
  const others = own.filter((other) => other !== unit);
  const pressing = picture.turnBased ? undefined : pressedBy(picture, others);
  const foes = weighedFoesOf(picture, near, isGone(course), course.made, pressing);
  const shared = new Float64Array(foes.length);
  for (const other of others) {
    const posture = postureIndex(postureOf(other));
    foes.forEach((foe, k) => {
      const harm = threatAt(ground, span, foe, other.at, posture) * foe.certainty;
      shared[k] = (shared[k] as number) + harm * harm;
    });
  }
  const { closed } = tilesInUse(picture, unit);
  if (!picture.turnBased && picture.flames[unit.at] !== 1) {
    for (const tile of hadEnoughOf(picture, unit)) {
      closed[tile] = 1;
    }
  }
  const known = foes.filter(({ unit: foe }) => !isLookedFor(picture, foe));
  const middle = middleOf(known.length > 0 ? known.map((foe) => foe.unit) : all, unit);
  const goal = plan?.goal ?? null;
  const goes = job !== null && (job.kind === 'moveUp' || job.kind === 'search') && goal !== null;
  const look = goes ? tileAt(ground, goal) : middle;
  kept.open.toward(ground, Math.round(look.x), Math.round(look.y));
  const nearest = all.reduce((least, foe) => Math.min(least, squareOf(unit, foe)), Infinity);
  const toughs = own.map((each) => ({ unit: each, tough: toughnessOf(picture, each) }));
  const jobs = sim.tacticians[side].plans.flatMap((each) => each.jobs);
  const together = jobs.filter(
    ({ kind, combatant }) => FACES.has(kind) && sim.byId.get(combatant)?.able === true,
  ).length;
  const draw = drawOf(
    picture,
    unit,
    job,
    plan,
    round,
    foes,
    known,
    caution,
    Math.max(1, together),
    isLeaving ? 1 / Math.max(WEIGHTS.leavesBold, bold) : 1,
  );
  const { handling } = c;
  // How many Fires a Phase takes, but not so many that a Magazine is hardly ever full enough.
  const uses = Math.min(
    handling.magazine / 3,
    handling.shotTypes.reduce(
      (most, shotType) =>
        Math.max(
          most,
          Math.floor(span / shotTime(rules, handling, shotType)) * rules.shotTypes[shotType].fires,
        ),
      1,
    ),
  );
  const hidden = mindsUnseen(picture) ? hiddenOf(course, picture, own, all) : null;
  const goals = picture.turnBased ? [] : others.map((other) => goalOf(other));
  const apart =
    (c.stance === 'advance' && c.stanceGiven === null) ||
    // Whoever covers the others while they fall back goes only once it is their turn.
    (c.stance === 'fallBack' && (job?.kind === 'pin' || !picture.turnBased))
      ? null
      : apartOf(picture, unit, middle);
  const sent = apart !== null && apart(unit.at, true) > 0;
  const weighing: Weighing = {
    picture,
    breadth: breadthOf(sim),
    unit,
    job,
    jobs,
    span,
    left: picture.turnBased ? timeLeftOf(unit) : span,
    live: picture.turnBased
      ? null
      : liveOf(picture, unit, foes, coveredBy(sim, unit, foes), known.length > 0, new Set(goals), under, job),
    foes,
    near,
    caution,
    halts: STUCK * care,
    tough: toughnessOf(picture, unit),
    shared,
    pins: Float64Array.from(foes, (foe) => pinWorthOf(picture, foe, toughs, job, jobs)),
    draws: Float64Array.from(foes, (foe) => (isOpening(picture, foe, job, jobs) ? WEIGHTS.opens : 0)),
    draw,
    drawn: draw(unit.at),
    apart,
    sent,
    others,
    stands: others.map((other, place) =>
      goals[place] === undefined
        ? other.c.tile
        : { x: goals[place] % width, y: Math.floor(goals[place] / width) },
    ),
    lanes: lanesOf(picture, job, jobs),
    closed,
    lists: kept,
    hidden,
    edges: hidden === null ? null : edgesOf(ground, hidden),
    unknown: hidden === null ? 0 : hidden.reduce((sum, likely) => sum + likely, 0),
    ahead: null,
    care,
    reserve: reactionCost(rules) + unit.stats.rotationTime,
    watch:
      (job?.kind === 'goRound' ? 0.2 : 1) *
      care *
      WEIGHTS.watch *
      Math.max(0.2, Math.min(1, (36 - Math.sqrt(nearest)) / 12)),
    full: fullest(handling, c.magazine, c.spareRounds),
    uses,
    empty: Math.min(WEIGHTS.emptiest, (WEIGHTS.empty * reloadTime(handling, 0, 0, null)) / span),
    idle: [],
    leaves: leavesOf(picture, unit, job, known),
    leads: job !== null && GOES.has(job.kind),
    impatience:
      job !== null && GOES.has(job.kind)
        ? WEIGHTS.impatient * Math.max(0, Math.max(course.quiet, idles) - WEIGHTS.patience)
        : 0,
    fights: job?.kind === 'fallBack' && picture.turnBased ? WEIGHTS.leaving : 1,
    reach: picture.turnBased ? timeLeftOf(unit) : sent || job?.kind === 'fallBack' ? WEIGHTS.farOff : span,
    turned,
    ducking,
    uncoveredTo: [],
  };
  reachOf(weighing);
  weighing.uncoveredTo = uncoveredToOf(weighing);
  if (hidden !== null && job !== null && (GOES.has(job.kind) || (idles > 0 && LEAVES.has(job.kind)))) {
    weighing.ahead = ahead === undefined ? aheadOf(weighing) : ahead;
  }
  if (weighing.live === null) {
    answersOf(weighing);
  } else {
    harmOnWays(weighing, weighing.live);
  }
  lurkersOf(weighing);
  return weighing;
}

/** What some Combatants are about to do to each opponent at whom they shoot in a Simultaneous Tactical combat. */
function pressedBy(picture: Sim, units: readonly Unit[]): Map<string, Pressing> {
  const by = new Map<string, Pressing>();
  for (const unit of units) {
    const { ai, handling, ducking } = unit.c;
    const { play } = ai;
    if (play === null || play.target === null || play.shotType === null || ducking) {
      continue;
    }
    const foe = picture.byId.get(play.target);
    const plans = plansOf(picture, unit);
    const plan = (play.kneeling ? plans.kneeling : plans.standing)[handling.shotTypes.indexOf(play.shotType)];
    if (foe === undefined || plan === undefined || play.way.at(-1) !== unit.at) {
      continue;
    }
    const before = by.get(play.target);
    by.set(play.target, {
      time: Math.max(before?.time ?? 0, play.shots * plan.time),
      adds: (before?.adds ?? 0) + play.shots * pressOf(picture, plan, foe, Math.sqrt(squareOf(unit, foe))),
    });
  }
  return by;
}

/** Where a Combatant is, or where they are on their way to in a Simultaneous Tactical combat. */
const goalOf = ({ at, c }: Unit): number => c.ai.play?.way.at(-1) ?? at;

/** The opponents that keep their heads down and whom others of the side pin, by their ids. */
function coveredBy(sim: Sim, unit: Unit, foes: readonly WeighedFoe[]): Set<string> {
  const covered = new Set<string>();
  const byId = new Map(foes.map((foe) => [foe.unit.c.id, foe]));
  for (const { jobs } of sim.tacticians[unit.c.side].plans) {
    for (const { combatant, kind, against } of jobs) {
      const other = sim.byId.get(combatant);
      const foe = against === null ? undefined : byId.get(against);
      if (
        foe?.down === true &&
        (kind === 'pin' || kind === 'hold') &&
        other !== undefined &&
        other !== unit &&
        other.able &&
        !other.c.ducking &&
        other.c.magazine > 0 &&
        hasSight(sim.ground, foe.at, other.at, other.sightRange)
      ) {
        covered.add(foe.unit.c.id);
      }
    }
  }
  return covered;
}

/**
 * Whether an opponent whom others pin while a Combatant goes round them minds where that one is to come out in front of
 * them, i.e. the end of the way of the Job: `down` for one who keeps their head down, `away` for one who looks elsewhere,
 * e.g. at those who shoot at them, and else `up`.
 */
export function attentionOf({ ground }: Sim, { c }: Unit, { way }: TacticalJob): 'up' | 'away' | 'down' {
  if (c.ducking || c.unnerved !== null) {
    return 'down';
  }
  const { x, y } = tileAt(ground, way.at(-1) as number);
  const off = offFrom(c.facing, x - c.tile.x, y - c.tile.y);
  return Math.min(off, 8 - off) >= 2 ? 'away' : 'up';
}

/** Whether a Combatant takes another body where they are; in a Simultaneous Tactical combat not again and again. */
const takesOn = ({ picture, unit }: Weighing, body: number): boolean =>
  picture.turnBased || mayTake(picture, unit, body);

/** Those who have made a shot a short while ago, by their ids. */
function shootingOf({ log, time }: Sim): Set<string> {
  const shooting = new Set<string>();
  for (let place = log.length - 1; place >= 0; place -= 1) {
    const entry = log[place] as (typeof log)[number];
    if (entry.time < time - GOES_ON) {
      break;
    }
    if (entry.kind === 'fire') {
      shooting.add(entry.shooter);
    }
  }
  return shooting;
}

/** What counts besides for a Combatant in a Simultaneous Tactical combat. */
function liveOf(
  picture: Sim,
  unit: Unit,
  foes: readonly WeighedFoe[],
  covered: ReadonlySet<string>,
  fights: boolean,
  taken: ReadonlySet<number>,
  goal: number,
  job: TacticalJob | null,
): Live {
  const { ground, ai } = picture;
  const { x, y } = unit.c.tile;
  const here = postureIndex(postureOf(unit));
  const delays = new Float64Array(foes.length);
  const seen = new Float64Array(foes.length);
  const after = Float64Array.from(foes, (foe) => (covered.has(foe.unit.c.id) ? WEIGHTS.covered : 1));
  const shooting = shootingOf(picture);
  foes.forEach((foe, k) => {
    const { c } = foe.unit;
    const facing = facingNearest(x - foe.x, y - foe.y);
    const off = foe.certainty < 1 ? 0 : offFrom(c.facing, x - foe.x, y - foe.y);
    const turns = Math.min(off, 8 - off);
    const notices = turns > 2 ? ai.unseenReactionDelay : ai.reactionDelay;
    delays[k] = notices * foe.unit.stats.quickness + foe.unit.stats.rotationTime * turns;
    // Whoever looks right at them needs no time to notice them, and has them in their sights where they shoot already.
    seen[k] =
      foe.answer !== null && !foe.down && reactionAt(picture, foe, unit.at, here) > 0
        ? (foe.certainty === 1 && c.facing === facing ? 1 : 0.5) *
          (delays[k] + (shooting.has(c.id) ? tellsAt(foe, x - foe.x, y - foe.y) : 0))
        : 0;
  });
  // Whoever waits for others to pin an opponent does so out of their sight, but not for ever.
  const awaited =
    job === null || !job.covered
      ? undefined
      : foes.find(
          (foe) =>
            foe.unit.c.id === job.against &&
            attentionOf(picture, foe.unit, job) === 'up' &&
            !hasSight(ground, foe.at, unit.at, foe.range),
        );
  const waited = (picture.time - (unit.c.lastStep?.at ?? 0)) / WEIGHTS.waits;
  const soon = {
    fromHip: soonOf(picture, unit, SOON.fromHip),
    aimed: soonOf(picture, unit, SOON.aimed),
  };
  return {
    delays,
    seen,
    after,
    seenAt: new Float32Array(foes.length * Math.min(TILES, ground.size)),
    runs: fights && isFresh(unit),
    taken,
    goal,
    unpinned:
      awaited === undefined || waited >= 1 ? null : { foe: awaited, price: WEIGHTS.unpinned * (1 - waited) },
    nerves: OPEN_STEPS * log2(spreadFactor(picture, unit)),
    glimpses: new Map(),
    soon,
    passes: [picture, soon.fromHip, soon.aimed].flatMap((sim) =>
      sim.units
        .filter((other) => other !== unit && other.able && other.c.side === unit.c.side)
        .map((other) => other.c.tile),
    ),
    aims: picture.units.flatMap((other) => {
      const target = picture.byId.get(other.c.ai.play?.target ?? '');
      return other === unit ||
        !other.able ||
        other.c.side !== unit.c.side ||
        other.c.ducking ||
        target?.able !== true
        ? []
        : [{ from: tileAt(ground, goalOf(other)), at: target.c.tile }];
    }),
    offers: new Map(),
    owns: new Map(),
  };
}

/** How far a Lean brings the body of a Combatant toward the next Tile, in Tiles. */
const LEANS_BY = 0.4;

/** Whether a Combatant comes into the line of fire of one of the others by a play. */
function comesInLine({ live, picture, unit }: Weighing, { tile, posture }: Play): boolean {
  if (live === null || (tile === unit.at && posture === postureIndex(postureOf(unit)))) {
    return false;
  }
  const { x, y } = tileAt(picture.ground, tile);
  const { lean } = POSTURES[posture] as (typeof POSTURES)[number];
  const by = lean === null ? { x: 0, y: 0 } : directionStep(lean);
  const body = { x: x + LEANS_BY * by.x, y: y + LEANS_BY * by.y };
  return live.aims.some(({ from, at }) => (from.x !== x || from.y !== y) && isOnLine(from, at, body));
}

/**
 * From how far off opponents are asked what they really see of a Combatant, in Tiles, how much more of them counts, and
 * what is counted at the least of one whom they can hit, in hundredths, since they aim at the middle of what they see; and
 * from how near they are taken to see something of whoever is right behind a corner.
 */
const GLIMPSED = 24;
const GLIMPSE = 5;
const LEAST_SHOWN = 40;
const AT_CORNER = 12;

/**
 * What it costs a Combatant in a Simultaneous Tactical combat that opponents see more of them on a Tile with a body than the
 * Cover table tells, e.g. past the end of a wall, where they would take themselves to be out of sight. It takes long to
 * tell, so it is asked only of the places that come out best.
 */
function glimpsedAt(weighing: Weighing, tile: number, posture: number): number {
  const { live, picture, unit, foes, shared, span, caution, tough } = weighing;
  if (live === null) {
    return 0;
  }
  const isHere = tile === unit.at && posture === postureIndex(postureOf(unit));
  const key = tile * 10 + posture;
  const known = live.glimpses.get(key);
  if (known !== undefined) {
    return known;
  }
  const { ground } = picture;
  const x = tile % ground.width;
  const y = Math.floor(tile / ground.width);
  let now = 0;
  let later = 0;
  for (let k = 0; k < foes.length; k += 1) {
    const foe = foes[k] as WeighedFoe;
    const dx = foe.x - x;
    const dy = foe.y - y;
    const square = dx * dx + dy * dy;
    if (foe.unit.standIn || foe.answer === null || square === 0 || square > GLIMPSED ** 2) {
      continue;
    }
    const sees = hasSight(ground, foe.at, tile, foe.range);
    if (!sees && !isBesideSight(ground, foe, tile)) {
      continue;
    }
    const table = sees ? shownFrom(ground, foe.at, tile, dx, dy, posture) : 0;
    let shows = seenShare(ground, foe.at, foe.posture, tile, posture);
    if (!sees) {
      // Of whoever is right behind a corner they may see an arm or the weapon, and shoot at that.
      const isSeen =
        isHere && foe.certainty === 1
          ? lineOfFire(picture, foe.unit, unit).visible
          : square <= AT_CORNER ** 2 || shows > 0;
      shows = isSeen ? Math.max(LEAST_SHOWN, shows) : 0;
    }
    const more = shows - table;
    if (more > GLIMPSE) {
      const harm = ((foe.open[square] as number) * more * foe.certainty * span) / (100 * TIME_UNIT);
      const does = (harm * harm * harm) / (harm * harm + (shared[k] as number));
      now += does * foe.fit;
      later += does * foe.later * (live.after[k] as number);
    }
  }
  const costs = now + later === 0 ? 0 : caution * worthOf(takenIn(weighing, now, later, span) / tough);
  live.glimpses.set(key, costs);
  return costs;
}

/** Whether an opponent has a Tile beside a Tile in sight. */
function isBesideSight(ground: Ground, foe: WeighedFoe, tile: number): boolean {
  const { width, height } = ground;
  const x = tile % width;
  const y = Math.floor(tile / width);
  for (let ty = Math.max(0, y - 1); ty <= Math.min(height - 1, y + 1); ty += 1) {
    for (let tx = Math.max(0, x - 1); tx <= Math.min(width - 1, x + 1); tx += 1) {
      if (hasSight(ground, foe.at, ty * width + tx, foe.range)) {
        return true;
      }
    }
  }
  return false;
}

/** What it costs to come out in front of an opponent before others have pinned them. */
const unpinnedAt = ({ live, picture }: Weighing, tile: number): number =>
  live !== null &&
  live.unpinned !== null &&
  hasSight(picture.ground, live.unpinned.foe.at, tile, live.unpinned.foe.range)
    ? live.unpinned.price
    : 0;

/**
 * How much a Tile that counts as a place ahead draws a Combatant: at least half as much more than their own as any to which
 * they dare to go. Where that is hardly any way ahead, i.e. less than half of what half of their Time left does, e.g. since
 * they stand beside a Doorway already, it is half of that. Null where nothing that they reach draws them any more.
 */
function aheadOf({ lists: kept, left, draw, drawn }: Weighing): Ahead | null {
  const { ways, time, lurk } = kept;
  let halfway = 0;
  let daring = 0;
  for (let place = 1; place < ways.count; place += 1) {
    const tile = ways.reached[place] as number;
    const spent = time[tile] as number;
    if (spent <= left) {
      const gains = draw(tile) - drawn;
      halfway = spent <= left / 2 ? Math.max(halfway, gains) : halfway;
      daring = (lurk[tile] as number) <= WEIGHTS.dares ? Math.max(daring, gains) : daring;
    }
  }
  const most = daring >= AHEAD * halfway ? daring : halfway;
  return most <= 0 ? null : { least: drawn + AHEAD * most, tile: -1 };
}

/** What it costs a Combatant to leave their Tile: nothing where their Job leads them on, the most where they can do it there. */
function leavesOf(sim: Sim, unit: Unit, job: TacticalJob | null, known: readonly WeighedFoe[]): number {
  if (job === null) {
    return WEIGHTS.leaves;
  }
  if (GOES.has(job.kind)) {
    return 0;
  }
  const about = job.kind === 'pin' ? known.find((foe) => foe.unit.c.id === job.against) : undefined;
  return about !== undefined && hasSight(sim.ground, unit.at, about.at, unit.sightRange)
    ? WEIGHTS.leavesPost
    : WEIGHTS.leaves;
}

/**
 * How likely somebody whom nobody of a side sees is on each Tile, as a weight: the nearer to one of the opponents that the
 * side knows of or looks for, the more. 0 for a Tile that the side has in sight, has had in sight in its Phase, or has had
 * in sight since it searches.
 */
function hiddenOf(
  { side, looked }: Course,
  sim: Sim,
  units: readonly Unit[],
  foes: readonly Unit[],
): Float32Array {
  const { ground } = sim;
  const { width, size } = ground;
  const seen = marksOf(looked, size);
  marksOf(sim.tacticians[side].search?.seen ?? '', size).forEach((mark, tile) => {
    seen[tile] = (seen[tile] as number) | mark;
  });
  for (const unit of units) {
    if (sim.turnBased) {
      for (const tile of seenFrom(ground, seerOn(ground, unit.at, unit.sightRange))) {
        if (seen[tile] === 0 && inFrontOf(sim, unit, tileAt(ground, tile))) {
          seen[tile] = 1;
        }
      }
    } else {
      markInSight(sim, unit, seen);
    }
  }
  const hidden = new Float32Array(size);
  for (let tile = 0; tile < size; tile += 1) {
    if (seen[tile] === 0) {
      const x = tile % width;
      const y = Math.floor(tile / width);
      let likely = WEIGHTS.anywhere;
      for (const { c } of foes) {
        likely = Math.max(likely, closeness((c.tile.x - x) ** 2 + (c.tile.y - y) ** 2, WEIGHTS.about));
      }
      hidden[tile] = likely;
    }
  }
  return hidden;
}

/**
 * The Facing in which a Combatant sees the most of what came into view with its last Step but lies aside of it, where that
 * is as much as it would stop for; null for none.
 */
export function facingUnseen(course: Course, unit: Unit, came: readonly number[]): Facing | null {
  const { sim, side } = course;
  const picture = pictureOf(sim, side);
  if (!mindsUnseen(picture)) {
    return null;
  }
  const { ground } = picture;
  const hidden = hiddenOf(course, picture, ownOf(sim, side), foesOf(picture, side));
  const unseen = came.filter((tile) => (hidden[tile] as number) > 0).map((tile) => tileAt(ground, tile));
  let best: Facing | null = null;
  let most = LOOKS - 1;
  let least = 0;
  FACINGS.forEach((facing, place) => {
    const off = Math.abs(place - FACINGS.indexOf(unit.c.facing));
    const rotations = Math.min(off, 8 - off);
    const count = unseen.filter((tile) => inFront(unit.c.tile, facing, tile)).length;
    if (count > most || (best !== null && count === most && rotations < least)) {
      best = facing;
      most = count;
      least = rotations;
    }
  });
  return best;
}

/** For each Tile the most that `hidden` has for a Tile that is a Step away. */
function edgesOf({ size, stepTo }: Ground, hidden: Float32Array): Float32Array {
  const edges = new Float32Array(size);
  for (let tile = 0; tile < size; tile += 1) {
    const likely = hidden[tile] as number;
    if (likely > 0) {
      for (let place = tile * 8; place < tile * 8 + 8; place += 1) {
        const next = stepTo[place] as number;
        if (next >= 0 && likely > (edges[next] as number)) {
          edges[next] = likely;
        }
      }
    }
  }
  return edges;
}

/**
 * Where a Combatant may go with its Time left, by ways that keep out of what those watch who can still react, and how
 * likely somebody whom nobody knows of waits for it on the way.
 */
function reachOf(weighing: Weighing): void {
  const { picture, unit, left, reach, live, foes, closed, lists: kept, hidden, job } = weighing;
  const { ground, rules } = picture;
  const { width } = ground;
  const { ways, time, runs, walked, ran, nth, lurk, looks } = kept;
  const { c } = unit;
  const steps = stepTimesOf(picture, unit, 'standard');
  const sprint = stepTimesOf(picture, unit, 'sprint');
  const fresh = isFresh(unit);
  const lead =
    live !== null
      ? setsOutIn(picture, unit)
      : (c.kneeling ? rules.standUpTime : 0) + (c.lean === null ? 0 : rules.leanTime);
  const reacting = foes.filter((foe) => foe.left > 0 && foe.wakes < left / 2);
  const { harm } = watchedGround(
    picture,
    reacting.map((foe) => ({
      key: foe.unit.place,
      at: foe.at,
      toward: -1,
      sightRange: foe.range,
      rates: openRatesSeenOf(picture, foe.unit),
    })),
  );
  ways.search(ground, {
    start: unit.at,
    steps: live?.runs === true ? sprint : steps,
    harm,
    weight: WEIGHTS.watched,
    closed,
    flames: picture.flames,
    // A Step onto ground that many watch counts for many Steps, and is to be weighed all the same.
    limit: live === null ? Math.round(2.4 * left) : Infinity,
    most: TILES,
    within: live === null ? Infinity : reach,
  });
  const run = new Int32Array(ways.count);
  time[unit.at] = 0;
  runs[unit.at] = 0;
  walked[unit.at] = 0;
  ran[unit.at] = 0;
  lurk[unit.at] = 0;
  looks[unit.at] = 0;
  nth[unit.at] = 0;
  const { reflexes } = c.attributes;
  for (let place = 1; place < ways.count; place += 1) {
    const tile = ways.reached[place] as number;
    const from = ways.from[tile] as number;
    const before = nth[from] as number;
    nth[tile] = place;
    const step = stepPlace(ground, from, tile);
    const start = before === 0 ? lead : looks[from] === 1 ? LOOK_TURNS * unit.stats.rotationTime : 0;
    const walk = (walked[from] as number) + start + stepTimeAt(ground, steps, step);
    walked[tile] = walk;
    run[place] = (run[before] as number) + start + stepTimeAt(ground, sprint, step);
    ran[tile] = fresh ? (run[place] as number) : walk;
    const isRun = live === null ? walk > left && fresh : live.runs;
    time[tile] = isRun ? (run[place] as number) : walk;
    runs[tile] = isRun ? 1 : 0;
    // Somebody whom nobody knows of may wait where nobody has looked, with all of its time.
    let waits = lurk[from] as number;
    looks[tile] = 0;
    if (hidden !== null && time[tile] <= left) {
      const x = tile % width;
      const y = Math.floor(tile / width);
      let unseen = 0;
      let count = 0;
      for (const beyond of comesIntoView(ground, from, tile)) {
        const likely = hidden[beyond] as number;
        if (likely > 0) {
          const square = ((beyond % width) - x) ** 2 + (Math.floor(beyond / width) - y) ** 2;
          unseen += likely * closeness(square, IN_VIEW + 1);
          count += 1;
        }
      }
      looks[tile] = count >= LOOKS ? 1 : 0;
      if (
        unseen > 0 &&
        (live !== null ||
          rules.phaseTime * rules.exactLevel > leadOf(picture) * (left - time[tile]) * reflexes)
      ) {
        // Whoever waits there shoots at one at a time, and those who come along shoot back.
        const along =
          live === null
            ? 0
            : weighing.stands.filter((at) => (at.x - x) ** 2 + (at.y - y) ** 2 <= ALONG ** 2).length;
        const beats =
          live === null
            ? 1
            : WEIGHTS.surprises * (job?.kind === 'search' && job.covered ? WEIGHTS.covered : 1);
        waits +=
          ((1 - waits) *
            Math.min(1, 2 * weighing.care) *
            beats *
            (1 - exp((-WEIGHTS.lurkers * unseen) / weighing.unknown))) /
          (1 + along);
      }
    }
    lurk[tile] = waits;
  }
}

/**
 * What the shots of the opponents make of each Tile that a Combatant reaches in a Simultaneous Tactical combat: each
 * shoots at them for as long as they have them in sight on their way, but for the time it takes until the first shot, and
 * one who keeps their head down does not before they look out again.
 */
function harmOnWays(weighing: Weighing, { delays, seen, seenAt }: Live): void {
  const { picture, unit, foes, lists: kept } = weighing;
  const { ways, time, nth, hurt, stopped, stuck } = kept;
  const { width } = picture.ground;
  const m = foes.length;
  hurt[unit.at] = 0;
  stopped[unit.at] = 0;
  stuck[unit.at] = 0;
  for (let k = 0; k < m; k += 1) {
    seenAt[k] = seen[k] as number;
  }
  for (let place = 1; place < ways.count; place += 1) {
    const tile = ways.reached[place] as number;
    const from = ways.from[tile] as number;
    const before = nth[from] as number;
    const arrives = time[tile] as number;
    const took = arrives - (time[from] as number);
    let sum = hurt[from] as number;
    for (let k = 0; k < m; k += 1) {
      const foe = foes[k] as WeighedFoe;
      const once = foe.answer === null ? 0 : reactionAt(picture, foe, tile, UPRIGHT);
      if (foe.answer === null || once <= 0) {
        seenAt[place * m + k] = 0;
        continue;
      }
      const was = seenAt[before * m + k] as number;
      const is = was + Math.max(0, Math.min(took, arrives - foe.wakes));
      seenAt[place * m + k] = is;
      const delay =
        (delays[k] as number) + tellsAt(foe, foe.x - (tile % width), foe.y - Math.floor(tile / width));
      const under = Math.max(0, is - delay) - Math.max(0, was - delay);
      if (under > 0) {
        sum += (chosenBy(weighing, k, tile, UPRIGHT) * once * foe.certainty * under) / foe.answer.time;
      }
    }
    hurt[tile] = sum;
    stopped[tile] = 0;
    stuck[tile] = 0;
  }
}

/** What the Reaction shots of the opponents make of each Tile that a Combatant reaches. */
function answersOf(weighing: Weighing): void {
  const { picture, unit, left, foes, lists: kept } = weighing;
  const { ways, time, nth, hurt, stopped, stuck } = kept;
  const reacting = foes.filter((foe) => foe.left > 0);
  const m = reacting.length;
  const used = new Uint8Array(m * ways.count);
  const { reflexes } = unit.c.attributes;
  hurt[unit.at] = 0;
  stopped[unit.at] = 0;
  stuck[unit.at] = 0;
  for (let place = 1; place < ways.count; place += 1) {
    const tile = ways.reached[place] as number;
    const from = ways.from[tile] as number;
    const before = nth[from] as number;
    if ((time[tile] as number) > left) {
      hurt[tile] = 0;
      stopped[tile] = 0;
      stuck[tile] = 0;
      continue;
    }
    let sum = hurt[from] as number;
    let halted = stopped[from] as number;
    let lies = stuck[from] as number;
    const mine = leadOf(picture) * (left - (time[tile] as number)) * reflexes;
    for (let k = 0; k < m; k += 1) {
      const foe = reacting[k] as WeighedFoe;
      const spent = used[before * m + k] as number;
      const answer = (foe.answer as ShotPlan).time;
      const has = foe.left - spent * answer;
      used[place * m + k] = spent;
      if (has >= answer && has * foe.unit.c.attributes.reflexes > mine) {
        const takes = reactionAt(picture, foe, tile, UPRIGHT);
        if (takes > 0) {
          sum += takes * foe.certainty * (1 - halted);
          used[place * m + k] = spent + 1;
          const stops = (1 - halted) * stopsOn(weighing, foe, tile);
          if (stops > 0) {
            halted += stops;
            lies += stops * stuckOn(weighing, tile, sum);
          }
        }
      }
    }
    hurt[tile] = sum;
    stopped[tile] = halted;
    stuck[tile] = lies;
  }
}

/** Whoever waits unknown to anybody on the way to a Tile is taken to put out whoever comes there. */
function lurkersOf(weighing: Weighing): void {
  const { unit, left, lists: kept } = weighing;
  const { ways, time, lurk, stopped, stuck } = kept;
  if (weighing.hidden === null) {
    return;
  }
  stopped[unit.at] = 0;
  for (let place = 1; place < ways.count; place += 1) {
    const tile = ways.reached[place] as number;
    const waits = (1 - (stopped[tile] as number)) * (lurk[tile] as number);
    if (waits > 0 && (time[tile] as number) <= left) {
      stopped[tile] = (stopped[tile] as number) + waits;
      stuck[tile] = (stuck[tile] as number) + waits * stuckOn(weighing, tile, weighing.tough);
    }
  }
}

/** Weighs every play and gives the best. */
export function bestPlay(weighing: Weighing): Play {
  const { play, all, foreseen } = decidedOn(weighing);
  watching.tell?.({ weighing, play, all, foreseen });
  return play;
}

function decidedOn(weighing: Weighing): Omit<Decided, 'weighing'> {
  const { picture, unit, left, reach, live, foes, near, lists: kept, turned } = weighing;
  const { ground, rules } = picture;
  const { width } = ground;
  const { c } = unit;
  const here = postureIndex(postureOf(unit));
  const { ways, time, runs, hurt, stopped, stuck } = kept;
  // Whoever is Ducking in a Simultaneous Tactical combat shoots at nobody until they are so no more.
  const keepsDown = live !== null && weighing.ducking;
  const plans = plansOf(picture, unit);
  const least = plans.standing.reduce((time, each) => Math.min(time, each.time), Infinity);

  // To stay as they are, or to rest elsewhere. Whoever is Ducking gets down where they are, unless they go.
  const stays = keepsDown ? KNEELING : here;
  let best: Play = {
    worth: worthHere(weighing, stays) - glimpsedAt(weighing, unit.at, stays),
    tile: unit.at,
    posture: stays,
    foe: null,
    shotType: null,
    shots: 0,
    runs: false,
    order: null,
  };
  let furthers: Play | null = null;
  const { ahead } = weighing;
  let further = -Infinity;
  /** In a Simultaneous Tactical combat, or for a script: all that is weighed. There the likely ones of it are foreseen. */
  const keepsAll = live !== null || watching.tell !== null;
  const all: Play[] = keepsAll ? [best] : [];
  /** There too: the best with which whoever has waited for long does not wait any longer. */
  let onward = null as Play | null;
  const isOnward = ({ tile, posture, foe, order }: Play): boolean =>
    foe !== null || order !== null || !isIdleOn(weighing, restOn(weighing, tile, posture >= KNEELING), foe);
  const consider = (weighed: Play): void => {
    if (keepsAll) {
      all.push(weighed);
    }
    const keeps = ahead !== null && weighed.tile === ahead.tile ? WEIGHTS.keeps : 0;
    const isFurther = ahead !== null && weighing.draw(weighed.tile) >= ahead.least;
    const goes = live !== null && weighing.impatience > 0 && weighed.worth > (onward?.worth ?? -Infinity);
    if (weighed.worth <= best.worth + 1e-9 && !(isFurther && weighed.worth + keeps > further) && !goes) {
      return;
    }
    const costs = glimpsedAt(weighing, weighed.tile, weighed.posture);
    const play = costs === 0 ? weighed : { ...weighed, worth: weighed.worth - costs };
    if (play.worth > best.worth + 1e-9) {
      best = play;
    }
    if (goes && play.worth > (onward?.worth ?? -Infinity) && isOnward(play)) {
      onward = play;
    }
    if (isFurther && play.worth + keeps > further) {
      furthers = play;
      further = play.worth + keeps;
    }
  };
  const settle = (tile: number, posture: number, ready: number): void => {
    if (ready > reach || (tile !== unit.at && live?.taken.has(tile) === true)) {
      return;
    }
    const place = restOn(weighing, tile, posture >= KNEELING);
    const then = Math.max(0, left - ready);
    const takes = takenAt(weighing, place, then);
    consider({
      worth:
        (1 - (stopped[tile] as number)) *
          (restWorth(weighing, place, takes + (hurt[tile] as number)) +
            idleWorth(weighing, then, c.magazine)) +
        (stuck[tile] as number) +
        goesOnTo(weighing, tile) -
        unpinnedAt(weighing, tile) -
        uncoveredBy(weighing, { tile, posture, foe: null }) -
        (tile === unit.at
          ? RISES
          : weighing.leaves + WEIGHTS.step * (1 + stepsTo(ways, tile)) + (runs[tile] === 1 ? 0.01 : 0)),
      tile,
      posture,
      foe: null,
      shotType: null,
      shots: 0,
      runs: runs[tile] === 1,
      order: null,
    });
  };
  if (!turned && !keepsDown) {
    for (const other of c.kneeling ? [KNEELING, UPRIGHT] : [UPRIGHT, KNEELING]) {
      if (here !== other && takesOn(weighing, other)) {
        settle(unit.at, other, bodyTime(picture, here, other));
      }
    }
  }
  for (let place = 1; place < ways.count; place += 1) {
    const tile = ways.reached[place] as number;
    const arrives = time[tile] as number;
    if (arrives <= reach) {
      settle(tile, UPRIGHT, arrives);
      settle(tile, KNEELING, arrives + rules.kneelTime);
    }
  }

  // Shots from where it stands, by what it really sees.
  const visible = c.magazine === 0 || keepsDown ? [] : foes.filter((foe) => !foe.unit.standIn);
  if (left >= least) {
    const shoots = here >= KNEELING ? plans.kneeling : plans.standing;
    const { shotTypes } = c.handling;
    const lastStep: LastStep = { ...lastStepOf(picture, unit), told: true };
    for (const foe of visible) {
      const found = shotChoices(picture, unit, foe.unit, false);
      const offered = live === null ? found : pastOthers(live, picture, unit, foe.unit, found);
      if (offered.length === 0) {
        continue;
      }
      // One for each plan, in their order.
      const choices = shotTypes.map((each) => offered.find(({ shotType }) => shotType === each) ?? null);
      const turning =
        unit.stats.rotationTime *
        turnsToward(c.facing, foe.x - (unit.at % width), foe.y - Math.floor(unit.at / width));
      const shown = seenShare(ground, unit.at, here, foe.at, foe.posture);
      const shots = bestShots(
        weighing,
        unit.at,
        here,
        foe,
        choices.map((choice) => (choice === null ? null : Math.max(0, choice.worth * 100) / foe.certainty)),
        shown === 0 ? 0 : Math.min(1, seenShare(ground, unit.at, here, foe.at, LYING_LOW) / shown),
        shoots,
        left - turning,
        1,
        0,
        false,
        c.carry,
        (k) => (live?.seen[k] ?? 0) + turning - (foes[k] as WeighedFoe).wakes,
        lastStep,
        choices.map((choice) => choice?.own ?? 0),
        begunOf(weighing, foe),
      );
      if (live !== null) {
        const hipReach = hipReachOf(plans);
        const off = squareOf(unit, foe.unit);
        const planOf = (shotType: ShotType): ShotPlan => shoots[shotTypes.indexOf(shotType)] as ShotPlan;
        const makes = offered.filter(
          ({ shotType, own }) => own <= OWN_MOST && !(isFromHip(shotType) && off > hipReach),
        );
        live.offers.set(
          foe,
          makes
            .filter(
              ({ shotType }) =>
                !makes.some((other) => goesOnAfter(planOf(shotType), planOf(other.shotType), c.magazine)),
            )
            .map(({ shotType }) => shotType),
        );
      }
      if (shots !== null) {
        consider({
          worth: shots.worth - uncoveredBy(weighing, { tile: unit.at, posture: here, foe }),
          tile: unit.at,
          posture: here,
          foe,
          shotType: shotTypes[shots.shot] ?? null,
          shots: shots.shots,
          runs: false,
          order: null,
        });
      }
    }
  }
  if (!keepsDown) {
    weighHandToHand(weighing, near, here, consider);
  }
  if (plans.strikes !== null) {
    weighStrikesElsewhere(weighing, plans.strikes, consider);
  }
  weighShotsElsewhere(weighing, here, visible, least, consider, () => best.worth);
  const found = live === null ? null : foreseenBest(weighing, live, all);
  if (found !== null) {
    return { play: found.best, all, foreseen: found };
  }
  const weighed = goesOn(weighing, best, furthers);
  // Where there is nobody to fight, whoever has waited for long goes on as well, e.g. through a closed Door.
  const goes = onward !== null && !isOnward(weighed) && onward.worth > weighed.worth - weighing.impatience;
  return { play: goes ? (onward as Play) : weighed, all, foreseen: null };
}

/** From how near the others of the side take part in a Forecast, in Tiles, wherever the opponents are. */
const FORESEEN_NEAR = 10;

/** How much further on a place must bring whoever goes there, so that it costs them nothing to leave where they are. */
const GAINS = 0.02;
/** Of the places to go to, so and so many are foreseen for each so many Ticks that it takes to go there. */
const MOVES_EACH = 80;
/** Of two places side by side only one is foreseen where what opponents do there differs by less, as a share of being out. */
const ALIKE = 0.15;
/** For how long, in Ticks, somebody may wait before they go. */
const WAITS = [60, 120];
/** The Shot types that nobody has at an opponent who keeps their head down. */
const TAKES_LONG: ReadonlySet<ShotType> = new Set(['aimedShot', 'scopedShot']);
const FIRST = 2;
/**
 * How long, in Ticks, a Combatant who has settled to stay where they are does so at the most and at the least, and how
 * long before an opponent looks out again they weigh anew, i.e. in time to shoot.
 */
const RESTS = 200;
const LEAST_REST = 40;
const BEFORE = 110;

/**
 * Where an opponent goes who can shoot at none of `against` from where they are, and has only just come there or begun the
 * fight there: most likely to the nearest Tile beside it from which they can. Null for one who stays.
 */
function comesTo(
  picture: Sim,
  unit: Unit,
  against: readonly Unit[],
): { readonly tile: number; readonly takes: number } | null {
  const { ground, time } = picture;
  const { c, at } = unit;
  if (time - (c.lastStep?.at ?? 0) > WEIGHTS.comesUp) {
    return null;
  }
  const couldShoot = (tile: number, posture: number): boolean =>
    against.some(
      (other) =>
        seenEstimateOf(
          ground,
          tile,
          posture,
          other.at,
          postureIndex(postureOf(other)),
          'target',
          unit.sightRange,
          false,
        ).shown > 0,
    );
  if (couldShoot(at, postureIndex(postureOf(unit)))) {
    return null;
  }
  const steps = stepTimesOf(picture, unit, 'sprint');
  let best: { tile: number; takes: number } | null = null;
  for (let place = at * 8; place < at * 8 + 8; place += 1) {
    const tile = ground.stepTo[place] as number;
    if (tile < 0) {
      continue;
    }
    const takes = stepTimeAt(ground, steps, place);
    if ((best === null || takes < best.takes) && couldShoot(tile, KNEELING)) {
      best = { tile, takes };
    }
  }
  return best;
}

/**
 * What somebody does as far as the side can tell: what they are doing now, and for one of its own, their play. Whoever
 * `leaves`, i.e. one of its own whose Job leads them on, shoots at nobody once that is done, since they go on then: nobody
 * may count on them to keep an opponent down. For an opponent, `against` are those of the side who take part.
 */
function doingNow(
  picture: Sim,
  unit: Unit,
  places: ReadonlyMap<string, number>,
  leaves: boolean,
  against: readonly Unit[] = [],
): Doing {
  const { ground, time } = picture;
  const { c } = unit;
  const { action, handling } = c;
  const here = postureIndex(postureOf(unit));
  const isOwn = places.get(c.id) !== undefined && (places.get(c.id) as number) < 0;
  const tells = isSpotted(picture, unit) || isOwn;
  // An opponent who refills their Magazine breaks that off as soon as somebody comes into view.
  const isFree = action === null || !tells || (action.kind === 'refill' && !isOwn);
  const ends = isFree ? 0 : Math.max(0, action.ends - time);
  let way: readonly number[] = [unit.at];
  let times: readonly number[] = [0];
  let setsOut = 0;
  let after = here;
  let settled = 0;
  let free = ends;
  let target = -1;
  let plan = -1;
  let shots = 0;
  let fires = -1;
  let fire = 0;
  if (tells && action !== null && (action.kind === 'aim' || action.kind === 'fire')) {
    target = Math.abs(places.get(action.target) ?? 0) - 1;
    if (target >= 0) {
      plan = handling.shotTypes.indexOf(action.shotType);
      shots = 1;
      fires = ends + (action.kind === 'aim' ? TICK : 0);
      fire = action.kind === 'fire' ? action.fire : 0;
    } else {
      free = ends + handling.recover;
    }
  } else if (tells && action !== null && action.kind === 'step') {
    way = [unit.at, action.to.y * ground.width + action.to.x];
    times = [0, ends];
    after = UPRIGHT;
    settled = ends;
    if (!isOwn) {
      // Whoever is seen on their way most likely goes on.
      const step = stepPlace(ground, unit.at, way[1] as number) % 8;
      const steps = stepTimesOf(picture, unit, action.stepType);
      const goes = [...way];
      const when = [...times];
      for (let more = 0; more < WEIGHTS.goesOn; more += 1) {
        const place = (goes.at(-1) as number) * 8 + step;
        const to = ground.stepTo[place] as number;
        if (to < 0) {
          break;
        }
        goes.push(to);
        when.push((when.at(-1) as number) + stepTimeAt(ground, steps, place));
      }
      way = goes;
      times = when;
      settled = when.at(-1) as number;
    }
  }
  const play = isOwn ? c.ai.play : null;
  // Whoever goes together with another waits for that one first.
  const waits = Math.max(0, (play?.from ?? 0) - time);
  if (play !== null) {
    const goal = play.way.at(-1) as number;
    const on = play.way.indexOf(way.at(-1) as number);
    if (goal !== unit.at && on >= 0) {
      const steps = stepTimesOf(picture, unit, play.stepType);
      if (way.length === 1) {
        // They are still getting ready to go.
        setsOut = action?.kind === 'standUp' ? ends : Math.max(ends, waits) + setsOutIn(picture, unit);
      }
      const goes: number[] = [...way];
      if (play.cautious && way.length === 1 && on === play.way.length - 2 && action?.kind !== 'standUp') {
        setsOut = Math.max(ends, waits) + setsOutIn(picture, unit, 'raised');
      }
      const when: number[] = way.length === 1 ? [setsOut] : [...times];
      for (let place = on + 1; place < play.way.length; place += 1) {
        const from = play.way[place - 1] as number;
        const to = play.way[place] as number;
        const isLast = play.cautious && place === play.way.length - 1;
        when.push(
          (when.at(-1) as number) +
            (isLast && when.length > 1 ? carryTime(picture.rules, handling, 'lowered', 'raised') : 0) +
            stepTimeAt(
              ground,
              isLast ? stepTimesOf(picture, unit, 'cautious') : steps,
              stepPlace(ground, from, to),
            ),
        );
        goes.push(to);
      }
      way = goes;
      times = [0, ...when.slice(1)];
      after = postureIndex({ kneeling: play.kneeling, lean: play.lean });
      settled =
        (when.at(-1) as number) +
        bodyTime(picture, UPRIGHT, after) +
        (play.lean === null
          ? 0
          : carryTime(picture.rules, handling, play.cautious ? 'raised' : 'lowered', 'raised'));
      free = settled;
    } else if (
      goal === unit.at &&
      way.length === 1 &&
      play.lean !== null &&
      play.lean !== c.lean &&
      !c.ducking
    ) {
      // They are about to lean out, once their weapon is up.
      after = postureIndex({ kneeling: play.kneeling, lean: play.lean });
      settled =
        Math.max(ends, waits) +
        bodyTime(picture, here, after) +
        carryTime(picture.rules, handling, action?.kind === 'raise' ? action.to : c.carry, 'raised');
      free = settled;
    } else if (play.target === null && c.order?.kind !== 'reload') {
      // Whoever has settled to rest does so until they weigh anew.
      free = Math.max(ends, play.until - time);
    }
    if (target < 0 && play.target !== null && play.shotType !== null) {
      target = Math.abs(places.get(play.target) ?? 0) - 1;
      plan = target < 0 ? -1 : handling.shotTypes.indexOf(play.shotType);
      shots = target < 0 ? 0 : play.shots;
    }
  }
  if (tells && c.ducking && way.length === 1 && !c.kneeling) {
    after = KNEELING;
    settled = bodyTime(picture, here, KNEELING);
  }
  const comes = isFree && !isOwn && !c.ducking && way.length === 1 ? comesTo(picture, unit, against) : null;
  if (comes !== null) {
    setsOut = setsOutIn(picture, unit);
    way = [unit.at, comes.tile];
    times = [0, setsOut + comes.takes];
    after = KNEELING;
    settled = setsOut + comes.takes + bodyTime(picture, UPRIGHT, KNEELING);
    free = settled;
  }
  if (c.unnerved !== null || unit.standIn) {
    free = Infinity;
    fires = -1;
  }
  // Whoever has not settled yet what they do, e.g. as a fight begins, most likely shoots first.
  if (leaves && target < 0 && play !== null) {
    free = Infinity;
  }
  const isCautious =
    way.length > 1 &&
    (play === null
      ? action !== null && action.kind === 'step' && action.stepType === 'cautious'
      : play.cautious);
  const doing: Doing = {
    way,
    times,
    before: here,
    leaves: setsOut,
    after,
    settled,
    free,
    refills: isOwn && action !== null && action.kind === 'refill',
    // Whoever is out of sight and goes nowhere, as far as the side knows, most likely has their weapon up.
    carry:
      play !== null && settled > 0 && play.lean !== null
        ? 'raised'
        : way.length > 1
          ? isCautious
            ? 'raised'
            : 'lowered'
          : !tells
            ? 'raised'
            : action !== null && (action.kind === 'raise' || action.kind === 'lower')
              ? action.to
              : c.carry,
    begun: 0,
    target,
    plan,
    shots,
    fires,
    fire,
    stepType:
      way.length > 1
        ? isCautious
          ? 'cautious'
          : (play?.stepType ?? 'standard')
        : (c.lastStep?.stepType ?? null),
    stepped: way.length > 1 ? (times.at(-1) as number) : (c.lastStep?.at ?? 0) - time,
    then: null,
    clear: 0,
    watched: [],
  };
  return leaves && target >= 0
    ? {
        ...doing,
        then: {
          ...doing,
          way: [way.at(-1) as number],
          times: [0],
          before: after,
          leaves: 0,
          settled: 0,
          free: Infinity,
          target: -1,
          shots: 0,
          fires: -1,
          stepped: 0,
        },
      }
    : doing;
}

/** Who takes part in the Forecasts of a Combatant; null where there is nobody to fight. */
function forecastFor(weighing: Weighing, live: Live, all: readonly Play[]): Forecast | null {
  const { picture, breadth, unit, foes, others, caution, jobs } = weighing;
  const { ground } = picture;
  const known = foes.filter((foe) => !foe.unit.standIn).slice(0, breadth.foreseenFoes);
  if (known.length === 0) {
    return null;
  }
  const isInSight = (at: number, range: number): boolean =>
    known.some((foe) => hasSight(ground, foe.at, at, Math.max(range, foe.range)));
  const near = others
    .map((other) => ({ other, square: squareOf(unit, other) }))
    .filter(({ other, square }) => square <= FORESEEN_NEAR ** 2 || isInSight(goalOf(other), other.sightRange))
    .sort((a, b) => a.square - b.square || a.other.place - b.other.place)
    .slice(0, breadth.foreseenOwn)
    .map(({ other }) => other);
  if (
    !isInSight(unit.at, unit.sightRange) &&
    !near.some((other) => isInSight(goalOf(other), other.sightRange)) &&
    !all.some(({ tile, foe }) => foe !== null || isInSight(tile, unit.sightRange))
  ) {
    return null;
  }
  // The place of each among those who take part, counted from 1; less than 0 for one of the side.
  const places = new Map<string, number>([[unit.c.id, -1]]);
  near.forEach((other, place) => places.set(other.c.id, -(place + 2)));
  known.forEach((foe, place) => places.set(foe.unit.c.id, near.length + place + 2));
  const own = (other: Unit, counts: number): Fighter => ({
    unit: other,
    own: true,
    counts: 1,
    worth: -caution * counts,
    pins: 0,
    tough: toughnessOf(picture, other),
    plans: plansOf(picture, other),
    range: other.sightRange,
    doing: doingNow(
      picture,
      other,
      places,
      jobs.some(({ combatant, kind }) => combatant === other.c.id && PASSES.has(kind)),
    ),
    reacts: 0,
    notices: 0,
    noticed: 0,
    awaits: -1,
  });
  const { left } = unit.c;
  const fighters: Fighter[] = [own(unit, 1), ...near.map((other) => own(other, LOOK_AHEAD.friends))];
  for (const foe of known) {
    const k = foes.indexOf(foe);
    const notices = live.delays[k] as number;
    fighters.push({
      unit: foe.unit,
      own: false,
      counts: foe.certainty,
      worth: weighing.fights * foe.certainty,
      pins: 0.5 * (weighing.pins[k] as number),
      tough: foe.tough,
      plans: foe.plans,
      range: foe.range,
      doing: doingNow(picture, foe.unit, places, false, [unit, ...near]),
      reacts: picture.ai.reactionDelay * foe.unit.stats.quickness,
      notices,
      noticed: Math.max(0, notices - (live.seen[k] as number)),
      awaits:
        left !== null &&
        picture.time - left.at < WEIGHTS.forgets &&
        hasSight(ground, foe.at, tileIndex(ground, left.tile), foe.range)
          ? tileIndex(ground, left.tile)
          : -1,
    });
  }
  return fighters.length > FIGHTERS
    ? null
    : forecastOf(
        picture,
        fighters,
        Math.max(LOOK_AHEAD.horizon, weighing.reach),
        barsOf(weighing, live, known, 1 + near.length),
      );
}

/**
 * By which Shot types a Combatant does not shoot from a Tile at the opponents `known`, the first of whom is the one at the
 * place `first` in a Forecast, since they could hit one of the others.
 */
function barsOf(
  weighing: Weighing,
  live: Live,
  known: readonly WeighedFoe[],
  first: number,
): Forecast['bars'] {
  const { ground } = weighing.picture;
  const kept = new Map<number, readonly boolean[] | null>();
  return (tile, body, target) => {
    const foe = known[target - first];
    if (foe === undefined) {
      return null;
    }
    const key = (tile * 10 + body) * FIGHTERS + target;
    let bars = kept.get(key);
    if (bars === undefined) {
      const from = tileAt(ground, tile);
      bars = live.passes.some((each) => isOnLine(from, foe, each))
        ? ownsFrom(weighing, tile, body, foe, 'standard').map((own) => own > OWN_MOST)
        : null;
      kept.set(key, bars);
    }
    return bars;
  };
}

/** Whether an opponent who is up has a Combatant in sight on a Tile. */
const isWatchedAt = ({ picture, foes }: Weighing, at: number): boolean =>
  foes.some((foe) => foe.wakes <= 0 && !foe.unit.standIn && hasSight(picture.ground, foe.at, at, foe.range));

/** How long somebody who stays on a Tile does so until they weigh anew: until just before an opponent looks out. */
export function restsFor({ picture, foes, unit }: Weighing, at = unit.at, from = 0): number {
  let wakes = Infinity;
  for (const foe of foes) {
    if (foe.wakes > 0 && hasSight(picture.ground, foe.at, at, unit.sightRange)) {
      wakes = Math.min(wakes, foe.wakes - BEFORE - from);
    }
  }
  return Math.max(LEAST_REST, Math.min(RESTS, wakes));
}

/**
 * When a Combatant is on each Tile of a way, in Ticks. Where the last Step is a Cautious one, they stop before it and raise
 * their weapon.
 */
export function timesOn(
  { picture, unit, lists: { time } }: Weighing,
  way: readonly number[],
  cautious: boolean,
): number[] {
  const times = way.map((tile, place) => (place === 0 ? 0 : (time[tile] as number)));
  if (cautious && way.length > 1) {
    const { ground, rules } = picture;
    const place = way.length - 1;
    const ready =
      place === 1
        ? setsOutIn(picture, unit, 'raised')
        : (times[place - 1] as number) + carryTime(rules, unit.c.handling, 'lowered', 'raised');
    const step = stepPlace(ground, way[place - 1] as number, way[place] as number);
    times[place] = ready + stepTimeAt(ground, stepTimesOf(picture, unit, 'cautious'), step);
  }
  return times;
}

/** Whether an opponent has the last Tile of a way in sight, but not the one before it. */
const entersView = ({ picture: { ground }, foes }: Weighing, way: readonly number[]): boolean =>
  way.length > 1 &&
  foes.some(
    ({ unit: foe, at, range }) =>
      !foe.standIn &&
      hasSight(ground, at, way.at(-1) as number, range) &&
      !hasSight(ground, at, way.at(-2) as number, range),
  );

/** What a play of the Combatant is in a Forecast. */
function doingOf(weighing: Weighing, forecast: Forecast, play: Play): Doing {
  const { picture, unit, lists: kept } = weighing;
  const { ground, rules, time: now } = picture;
  const { width } = ground;
  const { c } = unit;
  const { ways } = kept;
  const here = postureIndex(postureOf(unit));
  const stays = play.tile === unit.at;
  const cautious = !stays && play.cautious === true;
  // Whoever rests looks again after a while, and then shoots at whom it is best to. Where nobody is there to shoot at they do
  // so as soon as somebody shows themself.
  const refills = play.reloads === true;
  const watches =
    !refills &&
    !weighing.ducking &&
    play.rests === undefined &&
    [...(weighing.live?.offers.values() ?? [])].every((shotTypes) => shotTypes.length === 0);
  const rests =
    !stays || play.foe !== null || watches
      ? 0
      : refills
        ? reloadTime(c.handling, c.magazine, c.refilled, c.spareRounds)
        : (play.rests ?? restsFor(weighing));
  const way = stays ? [unit.at] : ways.wayTo(play.tile);
  const times = timesOn(weighing, way, cautious);
  const { foe, shotType } = play;
  const target = foe === null ? -1 : forecast.fighters.findIndex(({ unit: other }) => other === foe.unit);
  const plan = shotType === null ? -1 : c.handling.shotTypes.indexOf(shotType);
  const turning =
    foe === null
      ? 0
      : unit.stats.rotationTime *
        turnsToward(
          stays ? c.facing : facingOfWay(ground, ways, play.tile),
          foe.x - (play.tile % width),
          foe.y - Math.floor(play.tile / width),
        );
  const { action } = c;
  const was = POSTURES[stays ? here : UPRIGHT] as (typeof POSTURES)[number];
  const { lean } = POSTURES[play.posture] as (typeof POSTURES)[number];
  // Whoever leans out does so last, once they have turned and their weapon is up.
  const leansOut = lean !== null && lean !== was.lean;
  const carry: WeaponCarry = stays ? c.carry : cautious ? 'raised' : 'lowered';
  const settled =
    (times.at(-1) as number) +
    bodyTime(picture, stays ? here : UPRIGHT, play.posture) +
    (leansOut ? turning + carryTime(rules, c.handling, carry, 'raised') : 0);
  const isUnderWay =
    stays &&
    play.posture === here &&
    foe !== null &&
    target >= 0 &&
    action !== null &&
    (action.kind === 'aim' || action.kind === 'fire') &&
    action.target === foe.unit.c.id &&
    action.shotType === shotType;
  const lastStep = lastStepOf(picture, unit);
  return {
    way,
    times,
    before: here,
    leaves: setsOutIn(picture, unit, cautious && way.length === 2 ? 'raised' : 'lowered'),
    after: play.posture,
    settled,
    free: settled + (leansOut ? 0 : turning) + rests,
    refills,
    carry: leansOut ? 'raised' : carry,
    begun: stays && !leansOut && foe !== null && plan >= 0 ? begunOf(weighing, foe)(plan) : 0,
    target,
    plan,
    shots: play.shots,
    fires: isUnderWay ? Math.max(0, action.ends - now) + (action.kind === 'aim' ? TICK : 0) : -1,
    fire: isUnderWay && action.kind === 'fire' ? action.fire : 0,
    stepType: stays ? lastStep.stepType : cautious ? 'cautious' : play.runs ? 'sprint' : 'standard',
    stepped: stays ? -lastStep.since : (times.at(-1) as number),
    then: null,
    clear: 0,
    watched: [],
  };
}

/** Whether a Combatant who pins an opponent has them in sight from another Tile as well as from where they are. */
function isPostToo({ picture, unit, job, foes }: Weighing, tile: number): boolean {
  const about = job?.kind === 'pin' ? foes.find((foe) => foe.unit.c.id === job.against) : undefined;
  return about !== undefined && hasSight(picture.ground, tile, about.at, unit.sightRange);
}

/**
 * Whether another shot has the same first Fire, i.e. comes as soon and is as sure, and goes on after it, e.g. a Burst for a
 * Snap shot. In a Simultaneous Tactical combat nobody makes the shorter one then: no Phase ends before the other is over.
 */
const goesOnAfter = (plan: ShotPlan, other: ShotPlan, magazine: number): boolean =>
  other.fromHip === plan.fromHip &&
  other.places[0] === plan.places[0] &&
  other.places.length > plan.places.length &&
  other.places.length <= magazine;

/** What it is worth that a Combatant does something and is then on a Tile, by what is foreseen of it. */
const foreseenWorth = (weighing: Weighing, forecast: Forecast, doing: Doing, at: Play): number =>
  worthOn(weighing, foresee(forecast, doing), at);

/**
 * What it costs a Combatant to turn round and go straight back to where they have just come from, so that nobody goes to
 * and fro. Whoever has shot where they are has done what they came for.
 */
function turnsBack({ picture, unit }: Weighing, { way }: Doing, later = 0): number {
  const { left, ai } = unit.c;
  const hasShot = ai.play !== null && ai.play.target !== null && ai.play.given;
  return left === null || hasShot || way[1] !== tileIndex(picture.ground, left.tile)
    ? 0
    : WEIGHTS.turnsBack * Math.max(0, 1 - (picture.time + later - left.at) / picture.rules.phaseTime);
}

/** What it costs a Combatant to go somewhere only later, so that nobody puts off again and again to go there. */
function losesBy({ picture, lists: kept, leads, sent }: Weighing, place: number, time: number): number {
  const costs = sent ? WEIGHTS.told : (kept.gains[place] as number) > 0 || leads ? WEIGHTS.way : 0;
  return (costs * time) / picture.rules.phaseTime;
}

/** Whether a Combatant who shoots at nobody there neither gains anything by it that they rest at a place of the lists. */
const isIdleOn = ({ lists: kept }: Weighing, place: number, foe: WeighedFoe | null): boolean =>
  foe === null && !((kept.gains[place] as number) > GAINS);

/** What it is worth to be on a Tile after what is foreseen. */
function worthOn(weighing: Weighing, { worth, lives, holds }: Foreseen, at: Play): number {
  const { lists: kept, unit, span, foes } = weighing;
  const { ways, stopped, stuck, other, gains } = kept;
  const { tile, posture, foe } = at;
  const place = restOn(weighing, tile, posture >= KNEELING);
  // Whoever has waited long enough is to go on, and not just anywhere.
  const waits = isIdleOn(weighing, place, foe) ? weighing.impatience : 0;
  const costs =
    tile === unit.at
      ? weighing.ducking || posture === postureIndex(postureOf(unit))
        ? 0
        : RISES
      : (foe === null && !isPostToo(weighing, tile)
          ? Math.max(weighing.leaves, (gains[place] as number) > GAINS ? 0 : WEIGHTS.leaves)
          : 0) +
        WEIGHTS.step * (1 + stepsTo(ways, tile)) +
        (at.runs ? 0.01 : 0);
  return (
    (1 - (stopped[tile] as number)) *
      (worth +
        (other[place] as number) +
        (gains[place] as number) * lives +
        waitWorth(weighing, span, Math.round(holds), true)) -
    (at.reloads === true ? reloadCost(weighing) : 0) +
    (stuck[tile] as number) +
    (foe === null ? 0 : (weighing.draws[foes.indexOf(foe)] as number)) +
    goesOnTo(weighing, tile) -
    (at.along === undefined ? unpinnedAt(weighing, tile) : 0) -
    (comesInLine(weighing, at) ? WEIGHTS.blocks : 0) -
    uncoveredBy(weighing, at) -
    waits -
    costs
  );
}

/**
 * TAI, Forecast: the best of what a Combatant may do in a Simultaneous Tactical combat, by what is foreseen of each of the
 * likely ones: some shots from where they are and from elsewhere, some places nearer by and further off, and to wait or to
 * shoot before they go there. Null where there is nobody to fight.
 */
function foreseenBest(
  weighing: Weighing,
  live: Live,
  all: readonly Play[],
): (NonNullable<Decided['foreseen']> & { readonly best: Play }) | null {
  const { unit, picture, breadth, lists: kept } = weighing;
  const { width } = picture.ground;
  const forecast = forecastFor(weighing, live, all);
  if (forecast === null) {
    return null;
  }
  const sorted = [...all].sort((a, b) => b.worth - a.worth);
  const likely: Play[] = [];
  const moves: Play[][] = [];
  const shotsAt = new Set<number>();
  let here = 0;
  let there = 0;
  const stay = all[0] as Play;
  const stands = postureIndex(postureOf(unit));
  /** What the opponents would do to them there once all of them are up. */
  const exposedAt = ({ tile, posture }: Play): number =>
    kept.later[restOn(weighing, tile, posture >= KNEELING)] as number;
  for (const play of sorted) {
    const { tile, posture, foe, order } = play;
    if (order !== null) {
      continue;
    }
    if (tile === unit.at) {
      if (foe === null) {
        likely.push(play);
        // Under the eyes of an opponent who is up nobody swaps a Magazine that will do for now.
        if (
          play === stay &&
          unit.c.magazine < weighing.full &&
          (unit.c.refilled > 0 || unit.c.magazine <= weighing.uses || !isWatchedAt(weighing, unit.at))
        ) {
          likely.push({ ...play, reloads: true });
        }
      } else if (here < breadth.shotsHere) {
        here += 1;
        likely.push(play);
        // Which Shot type is the best depends on when the opponents shoot, and only a Forecast tells that. It knows to the
        // Tick when an opponent looks out again, which nobody does in a fight: so nobody takes long aim at a head that is
        // down, as if they knew.
        if (posture === stands) {
          for (const shotType of live.offers.get(foe) ?? []) {
            if (shotType !== play.shotType && !(foe.lies && TAKES_LONG.has(shotType))) {
              likely.push({ ...play, shotType, shots: 1 });
            }
          }
        }
      }
    } else if (foe !== null || play.strikes === true) {
      const key = tile * 10 + posture;
      if (there < breadth.shotsThere && !shotsAt.has(key)) {
        shotsAt.add(key);
        there += 1;
        likely.push(play);
      }
    } else {
      const band = Math.floor((kept.time[tile] as number) / MOVES_EACH);
      const those = (moves[band] ??= []);
      if (
        those.length < breadth.moves &&
        !those.some(
          (other) =>
            Math.abs((other.tile % width) - (tile % width)) <= 1 &&
            Math.abs(Math.floor(other.tile / width) - Math.floor(tile / width)) <= 1 &&
            Math.abs(exposedAt(other) - exposedAt(play)) < ALIKE * weighing.tough,
        )
      ) {
        those.push(play);
      }
    }
  }
  // Shots at an opponent whose head is down already come to nothing by themselves, but they keep it down for longer, e.g.
  // until somebody is home.
  const { shotTypes } = unit.c.handling;
  const plans = plansOf(picture, unit);
  const shoots = stands >= KNEELING ? plans.kneeling : plans.standing;
  for (const [foe, offered] of live.offers) {
    if (foe.wakes <= 0 || likely.some((play) => play.foe === foe && play.tile === unit.at)) {
      continue;
    }
    const off = Math.sqrt(squareOf(unit, foe.unit));
    let shotType: ShotType | null = null;
    let most = 0;
    for (const each of offered) {
      const plan = shoots[shotTypes.indexOf(each)] as ShotPlan;
      const presses = pressOf(picture, plan, foe.unit, off) / plan.time;
      if (presses > most) {
        most = presses;
        shotType = each;
      }
    }
    if (shotType !== null) {
      likely.push({ ...stay, foe, shotType, shots: 1 });
    }
  }
  const weighedAs = (play: Play): { play: Play; doing: Doing; worth: number } => {
    const doing = doingOf(weighing, forecast, play);
    return {
      play,
      doing,
      worth: foreseenWorth(weighing, forecast, doing, play) - turnsBack(weighing, doing),
    };
  };
  const weighed = [...likely, ...moves.flat()].map((play) => {
    const plain = weighedAs(play);
    if (play.tile === unit.at || !entersView(weighing, plain.doing.way)) {
      return plain;
    }
    // Whoever comes into the view of an opponent with their last Step may do so with their weapon raised.
    const wary = weighedAs({ ...play, cautious: true });
    return wary.worth > plain.worth ? wary : plain;
  });
  const goes = weighed
    .filter(({ play }) => play.tile !== unit.at)
    .sort((a, b) => b.worth - a.worth)
    .slice(0, breadth.later);
  const firsts = weighed
    .filter(({ play }) => play.tile === unit.at && play.foe !== null)
    .sort((a, b) => b.worth - a.worth)
    .slice(0, FIRST);
  const rests = weighed.filter(({ play }) => play === stay || play.reloads === true);
  // Whoever has waited goes now, or does something else: they do not put it off again and again.
  const { play: was } = unit.c.ai;
  const hasWaited = was !== null && was.waits && picture.time >= was.until;
  // Nor is a place in plain sight one to wait at.
  restOn(weighing, unit.at, stands >= KNEELING);
  const lingers = bareOn(weighing, unit.at, stands >= KNEELING);
  for (const { play, doing } of goes) {
    const place = restOn(weighing, play.tile, play.posture >= KNEELING);
    const loses = (time: number): number => losesBy(weighing, place, time) + turnsBack(weighing, doing, time);
    // They fight or rest where they are, and go as soon as none of those who have their way in sight looks out for a while.
    const watched = forecast.fighters.flatMap(({ unit: foe, own, range }, nth) =>
      !own && doing.way.some((tile) => hasSight(picture.ground, foe.at, tile, range)) ? [nth] : [],
    );
    const clear = Math.max(TICK, doing.settled - LOOK_AHEAD.answers);
    for (const first of [...firsts, ...rests]) {
      const shots = Math.min(1, first.play.shots);
      const goesLater = { ...first.doing, shots, then: doing, clear, watched };
      const foreseen = foresee(forecast, goesLater);
      weighed.push({
        play: { ...first.play, shots },
        doing: goesLater,
        worth:
          foreseen.goes *
            (worthOn(weighing, foreseen, play) -
              loses(foreseen.goesAt) -
              (first.play.foe === null ? lingers : uncoveredBy(weighing, first.play))) +
          (1 - foreseen.goes) * worthOn(weighing, foreseen, first.play),
      });
    }
    for (const wait of hasWaited ? [] : WAITS) {
      const waits = shifted(doing, wait);
      weighed.push({
        play: { ...stay, rests: wait },
        doing: waits,
        worth: foreseenWorth(weighing, forecast, waits, play) - loses(wait) - lingers,
      });
    }
    for (const first of firsts) {
      const { shotType } = first.play;
      const takes = shotType === null ? 0 : shotTime(picture.rules, unit.c.handling, shotType);
      weighed.push({
        play: { ...first.play, shots: 1 },
        doing: first.doing,
        worth:
          foreseenWorth(weighing, forecast, { ...first.doing, shots: 1, then: doing }, play) -
          loses(takes) -
          uncoveredBy(weighing, first.play),
      });
    }
  }
  weighed.push(...together(weighing, live, forecast, weighed));
  const resting = weighed.find(({ play }) => play === stay)?.worth ?? 0;
  for (const play of sorted) {
    if (play.order !== null) {
      // What a Strike or a Use explosive does is weighed and not foreseen.
      weighed.push({
        play,
        doing: doingOf(weighing, forecast, stay),
        worth: resting + play.worth - stay.worth,
      });
    }
  }
  let best = weighed[0] as (typeof weighed)[number];
  for (const each of weighed) {
    if (each.worth > best.worth + 1e-9) {
      best = each;
    }
  }
  return {
    best: { ...best.play, reloads: best.play.reloads === true, worth: best.worth },
    forecast,
    weighed,
  };
}

/** How many of the best ways to come into the view of an opponent are weighed with another who comes along. */
const TOGETHER = 2;

/**
 * What it is worth to come into the view of an opponent who is up together with another of the side: each of the best ways
 * to do so alone, with each of the ways in which one of the others could come along.
 */
function together(
  weighing: Weighing,
  live: Live,
  forecast: Forecast,
  weighed: readonly Weighed[],
): Weighed[] {
  const { picture, unit } = weighing;
  const { ground } = picture;
  const shown = weighed
    .filter(
      ({ play, doing }) =>
        play.foe !== null &&
        play.foe.wakes <= 0 &&
        doing.target >= 0 &&
        doing.then === null &&
        !hasSight(ground, play.foe.at, unit.at, play.foe.range) &&
        // Whoever stops on the way to look about first cannot tell when they are there.
        (play.tile === unit.at || wayOf(weighing, play).at(-1) === play.tile),
    )
    .sort((a, b) => b.worth - a.worth)
    .slice(0, TOGETHER);
  const known = new Map<number, Along[]>();
  const found: Weighed[] = [];
  for (const { play, doing } of shown) {
    const foe = play.foe as WeighedFoe;
    let ways = known.get(doing.target);
    if (ways === undefined) {
      ways = comesAlong(forecast, doing.target, live.taken);
      known.set(doing.target, ways);
    }
    const { lean } = POSTURES[play.posture] as (typeof POSTURES)[number];
    const shows = doing.way.length > 1 && lean === null ? (doing.times.at(-1) as number) : doing.settled;
    const at = tileAt(ground, play.tile);
    for (const how of ways) {
      const theirs = tileAt(ground, how.tile);
      if (how.tile === play.tile || isOnLine(at, foe, theirs) || isOnLine(theirs, foe, at)) {
        continue;
      }
      const both = Math.max(shows, how.shows);
      const mine = shifted(doing, both - shows);
      const fighters = forecast.fighters.map((fighter, who) =>
        who === how.who ? { ...fighter, doing: shifted(how.doing, both - how.shows) } : fighter,
      );
      const place = restOn(weighing, play.tile, play.posture >= KNEELING);
      const joint: Play = {
        ...play,
        along: { how, waits: both - shows, theirs: both - how.shows + how.sets },
      };
      found.push({
        play: joint,
        doing: mine,
        worth:
          foreseenWorth(weighing, { ...forecast, fighters }, mine, joint) -
          turnsBack(weighing, mine, both - shows) -
          losesBy(weighing, place, both - shows) -
          WEIGHTS.calls,
      });
    }
  }
  return found;
}

/** The last Step that a Combatant has made. */
const lastStepOf = ({ time }: Sim, { c }: Unit): Pick<LastStep, 'stepType' | 'since'> => ({
  stepType: c.lastStep?.stepType ?? null,
  since: time - (c.lastStep?.at ?? 0),
});

/** What it counts for in a Simultaneous Tactical combat to go on to where a Combatant is on their way already. */
const goesOnTo = ({ live, unit }: Weighing, tile: number): number =>
  live !== null && live.goal === tile && tile !== unit.at ? WEIGHTS.onIt : 0;

/**
 * What a Combatant whose Job leads it on does: the best that brings it on, unless it shoots or that is worse than the best
 * of all by more than it insists on. So unseen ground has it choose among the places ahead, but does not keep it from
 * going on.
 */
function goesOn({ ahead, draw }: Weighing, best: Play, furthers: Play | null): Play {
  return ahead !== null &&
    furthers !== null &&
    best.foe === null &&
    best.order === null &&
    draw(best.tile) < ahead.least &&
    furthers.worth >= best.worth - WEIGHTS.insists
    ? furthers
    : best;
}

/** Weighs shots from other Tiles, or with another body: by estimates first, and then by what it would really see. */
function weighShotsElsewhere(
  weighing: Weighing,
  here: number,
  visible: readonly WeighedFoe[],
  least: number,
  consider: (play: Play) => void,
  bestSoFar: () => number,
): void {
  if (visible.length === 0) {
    return;
  }
  const { picture, breadth, unit, left, live, foes, lists: kept, turned } = weighing;
  const { ground } = picture;
  const { width } = ground;
  const { c } = unit;
  const { ways, time, runs, ran, nth, hurt, stopped, stuck } = kept;
  const m = foes.length;
  /**
   * How long an opponent has had them in sight once they are ready to shoot on a Tile, where they have been for `after`
   * then; less than 0 for one who keeps their head down for so long yet.
   */
  const readyAt =
    (tile: number, ready: number, after: number) =>
    (k: number): number =>
      live === null
        ? 0
        : (tile === unit.at
            ? (live.seen[k] as number)
            : (live.seenAt[(nth[tile] as number) * m + k] as number)) +
          Math.min(after, ready - (foes[k] as WeighedFoe).wakes);
  const plans = plansOf(picture, unit);
  const range = unit.sightRange;
  const hips = haveHipShot(plans.standing);
  const longest = plans.standing.reduce(
    (time, plan, place) =>
      plan.places.length > (plans.standing[time] as ShotPlan).places.length ? place : time,
    0,
  );
  const whole = (plans.standing[longest] as ShotPlan).time;
  // What shots there are worth, as far as it gets there.
  const got = (tile: number, worth: number): number =>
    (1 - (stopped[tile] as number)) * worth + (stuck[tile] as number);
  const stays: LastStep = { ...lastStepOf(picture, unit), told: false };
  const stepTo = (tile: number, isRun: boolean): LastStep =>
    tile === unit.at
      ? stays
      : {
          stepType: isRun ? 'sprint' : 'standard',
          since: -((isRun ? ran[tile] : time[tile]) as number),
          told: false,
        };
  const found: {
    tile: number;
    posture: number;
    foe: WeighedFoe;
    ready: number;
    first: number;
    isRun: boolean;
    isPast: boolean;
    worth: number;
  }[] = [];
  for (let place = 0; place < ways.count; place += 1) {
    const tile = ways.reached[place] as number;
    // It runs where that leaves it the time for one more shot than walking does.
    const walks = time[tile] as number;
    const isRun =
      runs[tile] === 1 ||
      (live === null &&
        Math.floor((left - (ran[tile] as number)) / whole) > Math.floor(Math.max(0, left - walks) / whole));
    const arrives = isRun ? (ran[tile] as number) : walks;
    if (arrives + least > left) {
      continue;
    }
    if (tile !== unit.at && live?.taken.has(tile) === true) {
      continue;
    }
    const x = tile % width;
    const y = Math.floor(tile / width);
    const isHere = tile === unit.at;
    if (isHere && turned) {
      continue;
    }
    const facing = isHere ? c.facing : facingOfWay(ground, ways, tile);
    for (const posture of posturesAt(ground, tile)) {
      if (isHere && (posture === here || !takesOn(weighing, posture))) {
        continue;
      }
      const ready = arrives + bodyTime(picture, isHere ? here : UPRIGHT, posture);
      if (ready + least > left) {
        continue;
      }
      const shoots = posture >= KNEELING ? plans.kneeling : plans.standing;
      const exposes = isExposing(isHere ? here : UPRIGHT, posture);
      for (const foe of visible) {
        if (foe.at === tile) {
          continue;
        }
        const estimate = estimateOf(ground, tile, posture, foe.at, foe.posture, 'target', range);
        const { shown } = estimate;
        if (shown === 0) {
          continue;
        }
        const turning = unit.stats.rotationTime * turnsToward(facing, foe.x - x, foe.y - y);
        const isPast = isInTheWay(weighing, x, y, foe);
        const first =
          (isHere ? 1 : live !== null ? MEANWHILE : isRun ? OUT_OF_BREATH : UNSTEADY) *
          (isPast ? (live === null ? IN_THE_WAY : MAY_PASS) : 1);
        const low = shown <= COVERED ? LOW_COVERED : LOW_OPEN;
        const harms = harmsOf(picture, shoots, plans.damage * (foe.lies ? low : 1), estimate);
        const at = ready + turning;
        const shots = bestShots(
          weighing,
          tile,
          posture,
          foe,
          harms,
          low,
          shoots,
          left - at,
          first,
          hurt[tile] as number,
          exposes,
          isHere ? c.carry : 'lowered',
          readyAt(tile, at, at - arrives),
          stepTo(tile, isRun),
        );
        if (shots !== null) {
          found.push({
            tile,
            posture,
            foe,
            ready: at,
            first: live === null ? first : isHere ? 1 : MEANWHILE,
            isRun,
            isPast,
            worth:
              got(tile, shots.worth) +
              goesOnTo(weighing, tile) -
              unpinnedAt(weighing, tile) -
              uncoveredBy(weighing, { tile, posture, foe }),
          });
        }
      }
    }
  }
  found.sort((a, b) => b.worth - a.worth);
  let looked = 0;
  for (const { tile, posture, foe, ready, first, isRun, isPast, worth } of found.slice(
    0,
    breadth.askedAbout,
  )) {
    // In a Simultaneous Tactical combat what they come to is foreseen, however they compare with the others by estimate.
    if (looked === breadth.lookedAt || (live === null && worth <= bestSoFar())) {
      break;
    }
    const lies = seenShare(ground, tile, posture, foe.at, LYING_LOW);
    const estimate = seenEstimateOf(ground, tile, posture, foe.at, foe.posture, 'target', range, hips);
    const { shown } = estimate;
    if (shown === 0 || (foe.lies && lies === 0)) {
      // From there it would see nothing of it, e.g. since that one keeps its head down behind its cover.
      continue;
    }
    looked += 1;
    const shoots = posture >= KNEELING ? plans.kneeling : plans.standing;
    const low = Math.min(1, lies / shown);
    const harms = harmsOf(picture, shoots, plans.damage * (foe.lies ? low : 1), estimate);
    const shots = bestShots(
      weighing,
      tile,
      posture,
      foe,
      harms,
      low,
      shoots,
      left - ready,
      first,
      hurt[tile] as number,
      isExposing(tile === unit.at ? here : UPRIGHT, posture),
      tile === unit.at ? c.carry : 'lowered',
      readyAt(tile, ready, ready - (isRun ? (ran[tile] as number) : (time[tile] as number))),
      stepTo(tile, isRun),
      live !== null && isPast ? ownsFrom(weighing, tile, posture, foe, isRun ? 'sprint' : 'standard') : null,
    );
    if (shots !== null) {
      consider({
        worth:
          got(tile, shots.worth) +
          goesOnTo(weighing, tile) -
          unpinnedAt(weighing, tile) -
          uncoveredBy(weighing, { tile, posture, foe }) -
          (tile === unit.at ? RISES : WEIGHTS.step * (1 + stepsTo(ways, tile))),
        tile,
        posture,
        foe,
        shotType: c.handling.shotTypes[shots.shot] ?? null,
        shots: shots.shots,
        runs: isRun,
        order: null,
      });
    }
  }
}

/** Whether the Combatant may make a shot from where it stands, i.e. none of its own side is likely to be hit. */
export function isClear({ sim, side }: Course, unit: Unit, foe: Unit, shotType: ShotType): boolean {
  const picture = pictureOf(sim, side);
  const known = picture.byId.get(foe.c.id);
  if (known === undefined || !known.able) {
    return false;
  }
  const found = shotChoices(picture, unit, known, false);
  const soon = {
    fromHip: soonOf(picture, unit, SOON.fromHip),
    aimed: soonOf(picture, unit, SOON.aimed),
  };
  return (picture.turnBased ? found : pastOthers({ soon }, picture, unit, known, found)).some(
    (choice) => choice.shotType === shotType && choice.own <= OWN_MOST,
  );
}

/** What it is worth to stay as it is. */
function worthHere(weighing: Weighing, posture: number): number {
  const { unit, picture, left } = weighing;
  const place = restOn(weighing, unit.at, posture >= KNEELING);
  const harm =
    posture === UPRIGHT || posture === KNEELING
      ? takenAt(weighing, place, left)
      : takenBy(weighing, unit.at, posture, left);
  if (weighing.ducking) {
    // It keeps its head down, so that only those who shoot from behind its cover do it any harm, but it answers nobody.
    return (
      restWorth(weighing, place, harm * shelteredShare(picture, weighing.foes, unit)) +
      Math.max(
        waitWorth(weighing, left, unit.c.magazine, false),
        unit.c.magazine < weighing.full ? reloadWorth(weighing, left, unit.c.magazine, false) : -Infinity,
      )
    );
  }
  return (
    restWorth(weighing, place, harm) +
    ((POSTURES[posture] as (typeof POSTURES)[number]).lean === null
      ? idleWorth(weighing, left, unit.c.magazine)
      : waitWorth(weighing, left, unit.c.magazine, true))
  );
}

/**
 * What of the harm at one Kneeling is left once it lies low behind its cover: that of those who hit it all the same from
 * where they would shoot, which need not be where they stand. One who has stepped back behind a corner comes out again.
 */
function shelteredShare(picture: Sim, foes: readonly WeighedFoe[], unit: Unit): number {
  const { ground } = picture;
  let harm = 0;
  let low = 0;
  for (const foe of foes) {
    const { at, rate } = worstPost(ground, foe, unit.at, KNEELING);
    if (at < 0) {
      continue;
    }
    const posture = at === foe.at ? foe.posture : UPRIGHT;
    const body = seenShare(ground, at, posture, unit.at, KNEELING);
    if (body > 0) {
      const does = rate * foe.fit * foe.certainty;
      harm += does;
      low += does * Math.min(1, seenShare(ground, at, posture, unit.at, LYING_LOW) / body);
    }
  }
  return harm === 0 ? LOW_COVERED : Math.max(LOW_COVERED, low / harm);
}

/** How many Steps a way has. */
function stepsTo(ways: SafeWays, tile: number): number {
  let steps = 0;
  for (let at = ways.from[tile] as number; at >= 0; at = ways.from[at] as number) {
    steps += 1;
  }
  return steps;
}

/** The Facing that a Combatant has at the end of its way to a Tile. */
function facingOfWay(ground: Ground, ways: SafeWays, tile: number): Facing {
  const from = ways.from[tile] as number;
  const { width } = ground;
  return facingNearest((tile % width) - (from % width), Math.floor(tile / width) - Math.floor(from / width));
}

/** How many Blows one after the other at one opponent are weighed at the most. */
const BLOWS = 6;

/**
 * Weighs to go to where a Strike reaches an opponent, for a Combatant who has nothing to shoot with, by what their Blows
 * from there come to. Once they are there they weigh anew what to do, and so also whom to strike. In a Simultaneous
 * Tactical combat they may go as far for it as a Forecast looks ahead, which tells whether they get there.
 */
function weighStrikesElsewhere(
  weighing: Weighing,
  strikes: StrikePlan,
  consider: (play: Play) => void,
): void {
  const { picture, unit, live, foes, lists: kept } = weighing;
  const { ground } = picture;
  const { ways, time, runs, ran, hurt, stopped, stuck } = kept;
  const left = live === null ? weighing.left : LOOK_AHEAD.horizon;
  const beside = new Map<number, WeighedFoe[]>();
  for (const foe of foes) {
    for (const tile of foe.unit.standIn ? [] : strikingTiles(ground, foe.at)) {
      const those = beside.get(tile);
      if (those === undefined) {
        beside.set(tile, [foe]);
      } else {
        those.push(foe);
      }
    }
  }
  for (let place = 1; place < ways.count; place += 1) {
    const tile = ways.reached[place] as number;
    const those = beside.get(tile);
    if (those === undefined || live?.taken.has(tile) === true) {
      continue;
    }
    // They run where they would have no time for a Blow otherwise.
    const isRun = runs[tile] === 1 || (time[tile] as number) + strikes.time > left;
    const rests = left - ((isRun ? ran[tile] : time[tile]) as number);
    const blows = Math.min(BLOWS, Math.floor(rests / strikes.time));
    if (blows <= 0) {
      continue;
    }
    for (const foe of those) {
      const isWarded = inFrontOf(picture, foe.unit, tileAt(ground, tile));
      const harm = (strikeChance(picture, unit, foe.unit, isWarded) * strikes.damage) / 10;
      const share = (blows * harm) / foe.tough;
      consider({
        worth:
          (1 - (stopped[tile] as number)) *
            (worthOf(share) +
              bestRest(
                weighing,
                tile,
                UPRIGHT,
                rests - blows * strikes.time,
                hurt[tile] as number,
                foe,
                share / 2,
                unit.c.magazine,
              )) +
          (stuck[tile] as number) +
          goesOnTo(weighing, tile) -
          unpinnedAt(weighing, tile) -
          weighing.leaves -
          WEIGHTS.step * (1 + stepsTo(ways, tile)),
        tile,
        posture: UPRIGHT,
        foe: null,
        shotType: null,
        shots: 0,
        runs: isRun,
        order: null,
        strikes: true,
      });
    }
  }
}

/** Weighs a Strike and a Use explosive from where the Combatant stands. */
function weighHandToHand(
  weighing: Weighing,
  near: readonly Unit[],
  here: number,
  consider: (play: Play) => void,
): void {
  const { picture, unit, left, foes } = weighing;
  const { rules } = picture;
  const { handling, tile, facing } = unit.c;
  const named = near.filter((foe) => !foe.standIn);
  if (named.length === 0) {
    return;
  }
  const strike = left >= rules.blowTime ? bestStrikeOf(picture, unit, named) : null;
  if (strike !== null && strike.order !== null && strike.foe !== null) {
    const foe = foes.find((each) => each.unit === strike.foe);
    if (foe !== undefined) {
      const blows = Math.min(BLOWS, Math.floor(left / rules.blowTime));
      const each = (strike.value * rules.blowTime * 100) / TIME_UNIT;
      const share = (blows * each) / foe.tough;
      consider({
        worth:
          worthOf(share) +
          bestRest(
            weighing,
            unit.at,
            here,
            left - blows * rules.blowTime,
            0,
            foe,
            share / 2,
            unit.c.magazine,
          ),
        tile: unit.at,
        posture: here,
        foe: null,
        shotType: null,
        shots: 0,
        runs: false,
        order: strike.order,
      });
    }
  }
  const { order, value } = bestExplosiveOf(picture, unit, named);
  if (order !== null && order.kind === 'bomb') {
    const explosive = picture.explosives.get(order.explosive);
    const turning =
      unit.stats.rotationTime * turnsToward(facing, order.tile.x - tile.x, order.tile.y - tile.y);
    const time = (explosive?.releaseTime ?? 0) + turning;
    if (time <= left) {
      const harm =
        (value * (handling.lower + (explosive?.releaseTime ?? 0) + handling.raise) * 100) / TIME_UNIT;
      const tough = foes.reduce((sum, foe) => sum + foe.tough, 0) / foes.length;
      consider({
        worth:
          (0.7 * harm) / tough + bestRest(weighing, unit.at, here, left - time, 0, null, 0, unit.c.magazine),
        tile: unit.at,
        posture: here,
        foe: null,
        shotType: null,
        shots: 0,
        runs: false,
        order,
      });
    }
  }
}

/**
 * The way of a play to its Tile, but only until the first Step that brings much ground into view that nobody of the side
 * has looked at, e.g. through a Door that it opens: there the Combatant looks first, and then weighs how it goes on.
 */
export function wayOf({ lists: { ways, looks } }: Weighing, play: Play): number[] {
  const way = ways.wayTo(play.tile);
  const stop = way.findIndex((tile, place) => place > 0 && looks[tile] === 1);
  return stop < 0 ? way : way.slice(0, stop + 1);
}

/** What of the ground that would come into view with a Step a Lean must show for a Combatant to look by it first. */
const PAST = 0.5;

/**
 * With which Lean a Combatant sees past a corner what the last Step of a way would bring into their view, so that they look
 * there with their weapon up before they go round it; null where none shows enough of it, or hardly anybody may wait there.
 */
export function leanPast(weighing: Weighing, way: readonly number[]): Direction | null {
  const { picture, hidden, lists } = weighing;
  const { ground } = picture;
  const { lurk } = lists;
  const to = way.at(-1) as number;
  const from = way.at(-2) as number;
  if (hidden === null || (lurk[to] as number) - (lurk[from] as number) < WEIGHTS.looksPast) {
    return null;
  }
  const isHere = from === weighing.unit.at;
  const shows = (tile: number): number =>
    comesIntoView(ground, from, tile).reduce((sum, beyond) => sum + (hidden[beyond] as number), 0);
  let most = PAST * shows(to);
  let lean: Direction | null = null;
  for (const direction of DIRECTIONS) {
    if (
      leanOutAllowed(ground, from, direction) &&
      (!isHere || takesOn(weighing, postureIndex({ kneeling: false, lean: direction })))
    ) {
      const shown = shows(leansOver(ground, from, direction));
      if (shown > most) {
        most = shown;
        lean = direction;
      }
    }
  }
  return lean;
}

/** The Tile over which a Combatant on a Tile leans. */
export function leansOver({ width }: Ground, tile: number, direction: Direction): number {
  const { x, y } = directionStep(direction);
  return tile + y * width + x;
}
