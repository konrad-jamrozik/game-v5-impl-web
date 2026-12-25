/**
 * TAI, How a Combatant does their Job: what one Combatant does with its Time left. It weighs every Tile that its Time
 * left reaches with every body that it may have there: what its shots from there come to, i.e. what they do to an
 * opponent and that they have it Ducking, where it is once they are made, i.e. there or a Step back behind cover, what
 * the Reaction shots on the way and at its shots cost it, what the opponents may do to it in their next Phase, and how
 * far each Tile lies from where its Job has it be. The Job says what it is there for, and all else it decides by
 * itself, e.g. whether it goes through a Doorway now or waits beside it.
 *
 * Every worth is a share of one Combatant put out of the fight (`turn-weigh.ts`).
 */
import { exp, hypot, pow } from '../../../kernel/index.ts';
import { LYING_LOW, estimateOf, openChance, seenEstimateOf, seenShare, type Estimate } from './estimate.ts';
import { FACINGS, facingNearest, inFront, type Facing } from './geometry.ts';
import {
  POSTURES,
  areaOf,
  hasSight,
  postureIndex,
  seenFrom,
  seerOn,
  stepTimeAt,
  tileAt,
  waysFrom,
  type Ground,
} from './ground.ts';
import { Openness, SafeWays, closeness, openRatesOf, watchedGround } from './plan-ground.ts';
import { apartOf, isFresh, isLookedFor, posturesAt, type Apart } from './planner.ts';
import { marksOf } from './search.ts';
import { TIME_UNIT, refilledOnce, reloadTime, shotTime, type ShotType } from './shots.ts';
import { stepTimesOf } from './strain.ts';
import {
  bestExplosiveOf,
  bestStrikeOf,
  haveHipShot,
  plansOf,
  shotChoices,
  type ShotPlan,
} from './tactical-ai.ts';
import { inFrontOf, pictureOf, postureOf, tilesInUse, type Sim, type Unit } from './tactical-sim.ts';
import type { JobKind, TacticalJob, TacticalOrderRequest, TacticalPlan } from './tactical-state.ts';
import { timeLeftOf } from './turn-actions.ts';
import type { Turns } from './turn-changes.ts';
import {
  IN_VIEW,
  KNEELING,
  TURN_AI,
  approachTo,
  barest,
  comesIntoView,
  downAt,
  drawToFight,
  drawToPin,
  livesOf,
  phasesTo,
  pressOf,
  reactionAt,
  reactionCost,
  threatAt,
  worstPost,
  toughnessOf,
  turnFoesOf,
  worthOf,
  type Round,
  type TurnFoe,
} from './turn-weigh.ts';

const UPRIGHT = 0;
/** How many opponents are weighed one by one, i.e. the nearest, and how far off one may be, in Tiles. */
const FOES = 14;
const FAR = 46;
/** How many of the best shots are weighed again by what a Combatant really sees, and how many are asked about for that. */
const LOOKED_AT = 8;
const ASKED_ABOUT = 24;
/** How many Tiles are weighed as places to go to: about as many as a Phase of Sprint steps reaches. */
const TILES = 1000;
/** What of its shots a Combatant hits with after a Step, and after a Sprint step, for the first of them. */
const UNSTEADY = 0.85;
const OUT_OF_BREATH = 0.7;
/** How much more another body on the same Tile must be worth, so that nobody kneels and stands up for nothing. */
const RISES = 0.03;
/** What of a hit counts at one that shows only its head over its cover, or lies low behind it. */
const LOW_COVERED = 0.05;
const LOW_OPEN = 0.75;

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
const GOES: ReadonlySet<JobKind> = new Set(['goRound', 'goIn', 'moveUp', 'search', 'fallBack']);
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
/** What shots must come to at the least, as a share of putting an opponent out of the fight or of having it Ducking. */
const TELLS = 0.02;
const PRESSES = 0.1;
/** How likely a shot may be to hit one of its own, in thousandths, and what the harm of that counts for. */
const OWN_MOST = 50;
const OWN_COUNTS = 4;

/** What a Combatant does with its Time left, as far as it is weighed: where it goes, and what it does there. */
export interface Play {
  readonly worth: number;
  readonly tile: number;
  /** The body it has there to shoot, or where it does not shoot, to rest. */
  readonly posture: number;
  /** Whom it shoots at from there, and how; null where it does not. */
  readonly foe: TurnFoe | null;
  readonly shotType: ShotType | null;
  /** Whether it goes there by Sprint steps. */
  readonly runs: boolean;
  /** A Strike or a Use explosive from where it stands. */
  readonly order: TacticalOrderRequest | null;
}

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
      nth: new Int32Array(size),
      hurt: new Float64Array(size),
      lurk: new Float64Array(size),
      looks: new Uint8Array(size),
      stopped: new Float64Array(size),
      stuck: new Float64Array(size),
      stamp: new Int32Array(2 * size),
      harm: new Float64Array(2 * size),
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
function careOf({ sim, side, quiet }: Turns): number {
  const begins = side === 'agents' && sim.shots === 0 ? TURN_AI.begins : 1;
  const long = Math.max(0, quiet - TURN_AI.patience);
  return begins * Math.max(TURN_AI.boldest, pow(TURN_AI.bolder, long));
}

/** For how many Phases a Combatant has had nothing to do, those of both sides counted, as `quiet` counts them. */
const idlesOf = ({ sim, number }: Turns, job: TacticalJob | null): number => {
  const { phaseTime } = sim.rules;
  return job === null
    ? 0
    : 2 * Math.max(0, Math.ceil(((number - 1) * phaseTime - job.busy) / (2 * phaseTime)) - 1);
};

/** Whether a side that knows of no opponent has lost sight of one a few Phases ago. */
export const isGone = ({ sim, side, quiet }: Turns): boolean =>
  sim.tacticians[side].lost !== null && quiet <= 2 * TURN_AI.patience;

/** The opponents that a Combatant weighs one by one: the nearest. */
export const nearFoesOf = (unit: Unit, foes: readonly Unit[]): Unit[] =>
  foes
    .filter((foe) => squareOf(unit, foe) <= FAR ** 2)
    .sort((a, b) => squareOf(unit, a) - squareOf(unit, b) || a.place - b.place)
    .slice(0, FOES);

/** The time in which a Combatant that stands on a Tile comes to have a body, from the one it has. */
function bodyTime(sim: Sim, from: number, to: number): number {
  if (from === to) {
    return 0;
  }
  const { rules } = sim;
  const was = POSTURES[from] as (typeof POSTURES)[number];
  const is = POSTURES[to] as (typeof POSTURES)[number];
  return (
    (was.lean !== null && was.lean !== is.lean ? rules.leanTime : 0) +
    (was.kneeling === is.kneeling ? 0 : is.kneeling ? rules.kneelTime : rules.standUpTime) +
    (is.lean !== null && is.lean !== was.lean ? rules.leanTime : 0)
  );
}

/** Whether opponents answer it that a Combatant comes from one body to another, i.e. that it leans out or stands up. */
function isExposing(from: number, to: number): boolean {
  const { lean } = POSTURES[to] as (typeof POSTURES)[number];
  return (
    (lean !== null && lean !== (POSTURES[from] as (typeof POSTURES)[number]).lean) ||
    (from >= KNEELING && to < KNEELING)
  );
}

/** How many places in `FACINGS` what lies at `dx` and `dy` is off a Facing, clockwise. */
const offFrom = (facing: Facing, dx: number, dy: number): number =>
  (FACINGS.indexOf(facingNearest(dx, dy)) - FACINGS.indexOf(facing) + 8) % 8;

/** How many Rotations bring what lies at `dx` and `dy` in front of a Combatant with a Facing. */
function turnsToward(facing: Facing, dx: number, dy: number): number {
  const off = offFrom(facing, dx, dy);
  return Math.max(0, Math.min(off, 8 - off) - 1);
}

/** The Facing that a Combatant has once it has turned toward what lies at `dx` and `dy` as far as it must. */
export function facingToward(facing: Facing, dx: number, dy: number): Facing {
  const turns = turnsToward(facing, dx, dy);
  const turned = FACINGS.indexOf(facing) + (offFrom(facing, dx, dy) <= 4 ? turns : -turns);
  return FACINGS[(turned + 8) % 8] as Facing;
}

/** The place in `stepTo` of the Step from one Tile to the next. */
function stepPlace(ground: Ground, from: number, to: number): number {
  for (let place = from * 8; place < from * 8 + 8; place += 1) {
    if (ground.stepTo[place] === to) {
      return place;
    }
  }
  return -1;
}

/** What counts as a place ahead for a Combatant whose Job leads it on over ground that nobody has looked at. */
export interface Ahead {
  /** How much a Tile must draw it at the least. */
  readonly least: number;
  /** The Tile for which it has set out already, i.e. where it stopped on its way only to look; -1 for none. */
  readonly tile: number;
}

/** What weighing the plays of one Combatant reads. */
export interface Weighing {
  readonly picture: Sim;
  readonly unit: Unit;
  readonly job: TacticalJob | null;
  readonly left: number;
  readonly foes: readonly TurnFoe[];
  readonly near: readonly Unit[];
  /** What the fall of one of its own counts for, and what it costs to be Ducking, besides the harm. */
  readonly caution: number;
  readonly halts: number;
  readonly tough: number;
  /** For each opponent: the squares of the harm it may do to each of the others of the side, added up. */
  readonly shared: Float64Array;
  /** For each opponent: what it is worth that it comes to be Ducking. */
  readonly pins: Float64Array;
  /** How much a Tile draws it on, and how much the one does on which it stands. */
  readonly draw: (tile: number) => number;
  readonly drawn: number;
  readonly apart: Apart | null;
  readonly others: readonly Unit[];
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
}

/** What it comes to that the Combatant rests on a Tile, upright or Kneeling; gives its place in the lists. */
function restOn(weighing: Weighing, tile: number, kneeling: boolean): number {
  const { lists: kept, picture, unit, apart, others } = weighing;
  const place = 2 * tile + (kneeling ? 1 : 0);
  if (kept.stamp[place] === kept.now) {
    return place;
  }
  const { ground, rules } = picture;
  const { width } = ground;
  kept.stamp[place] = kept.now;
  kept.harm[place] = harmOn(weighing, tile, kneeling ? KNEELING : UPRIGHT);
  const x = tile % width;
  const y = Math.floor(tile / width);
  let beside = 0;
  for (const other of others) {
    const square = (other.c.tile.x - x) ** 2 + (other.c.tile.y - y) ** 2;
    beside +=
      TURN_AI.beside * closeness(square, TURN_AI.apart) + TURN_AI.near * closeness(square, TURN_AI.nearby);
  }
  const gains = weighing.draw(tile) - weighing.drawn;
  kept.gains[place] = Math.max(0, gains);
  let worth = Math.min(0, gains) - beside - TURN_AI.open * kept.open.at(tile);
  if (tile !== unit.at) {
    worth -= TURN_AI.back * backTo(weighing, x, y);
  }
  if (kept.harm[place] > 0) {
    worth -=
      weighing.care * TURN_AI.bare * barest(ground, weighing.foes, tile, kneeling ? KNEELING : UPRIGHT);
  }
  if (weighing.hidden !== null) {
    worth -= weighing.care * TURN_AI.dark * darkAt(weighing, tile);
  }
  if (picture.flames[tile] === 1) {
    worth -= ((rules.phaseTime / rules.burnInterval) * rules.burnDamage * 100) / weighing.tough;
  }
  if (apart !== null) {
    // Stances that say where: it goes there first of all.
    const off = apart(tile, tile === unit.at);
    worth -= off === 0 ? 0 : 1 + 0.05 * Math.sqrt(off);
  }
  kept.other[place] = worth;
  return place;
}

/** How near a Tile is to where the Combatant came from in its last Phases, from 0 to 1. */
function backTo({ picture, job }: Weighing, x: number, y: number): number {
  const { width } = picture.ground;
  let nearest = 0;
  for (const from of job?.kind === 'fallBack' ? [] : (job?.trail ?? [])) {
    if (from === job?.way[0]) {
      // It has come back to where it is, and so goes on from there again.
      continue;
    }
    const square = ((from % width) - x) ** 2 + (Math.floor(from / width) - y) ** 2;
    nearest = Math.max(nearest, closeness(square, TURN_AI.trail));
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
    kept.dark[tile] = 1 - exp((-TURN_AI.lurkers * most) / unknown);
  }
  return kept.dark[tile] as number;
}

/** What it is worth to rest at a place of the lists, where the Combatant takes some harm in all. */
function restWorth({ lists: kept, caution, tough }: Weighing, place: number, harm: number): number {
  const share = harm / tough;
  return (
    (kept.other[place] as number) + (kept.gains[place] as number) * livesOf(share) - caution * worthOf(share)
  );
}

/** The harm that the opponents are taken to do in their next Phase to the Combatant on a Tile with a body. */
function harmOn({ picture, foes, shared }: Weighing, tile: number, posture: number): number {
  const time = picture.rules.phaseTime;
  let sum = 0;
  for (let k = 0; k < foes.length; k += 1) {
    const foe = foes[k] as TurnFoe;
    const harm = threatAt(picture.ground, time, foe, tile, posture) * foe.certainty;
    if (harm > 0) {
      // An opponent shoots at one at a time: the one it can do the most to, most likely.
      sum += (harm * harm * harm) / (harm * harm + (shared[k] as number));
    }
  }
  return sum;
}

/** What Time left is worth once the Combatant rests: enough of it for a Reaction shot. */
const watchWorth = ({ watch, reserve }: Weighing, left: number): number =>
  watch * Math.min(1, left / reserve);

/**
 * TCOMBAT, Magazine: what comes of the Fires that a Magazine holds once the Phase is over: nothing where it is full, and
 * the worse the fewer they are, above all where they would not last for the next Phase.
 */
const heldWorth = ({ full, uses, empty }: Weighing, held: number): number =>
  -empty * (TURN_AI.lacks * (1 - held / full) + (1 - TURN_AI.lacks) * (1 - Math.min(1, held / uses)));

/** What it is worth to rest without a Reload: whoever has a Fire left, and is not Ducking, may make a Reaction shot. */
const waitWorth = (weighing: Weighing, left: number, held: number, watches: boolean): number =>
  heldWorth(weighing, held) + (watches && held > 0 ? watchWorth(weighing, left) : 0);

/** What it is worth to reload with all of the Time left, or until the Magazine is full, and then to wait. */
function reloadWorth(weighing: Weighing, left: number, held: number, watches: boolean): number {
  const { handling, magazine, refilled } = weighing.unit.c;
  const { refillTime } = handling;
  let time = left + (held === magazine ? refilled : 0);
  let holds = held;
  while (holds < weighing.full && time >= refillTime) {
    time -= refillTime;
    holds = refilledOnce(handling, holds);
  }
  const worth =
    waitWorth(weighing, holds < weighing.full ? 0 : time, holds, watches) -
    (held === magazine && refilled > 0 ? 0 : TURN_AI.reloads);
  return holds < weighing.full
    ? worth +
        ((heldWorth(weighing, refilledOnce(handling, holds)) - heldWorth(weighing, holds)) *
          TURN_AI.begun *
          time) /
          refillTime
    : worth;
}

/** What the rest of its time is worth to a Combatant who is not Ducking, whose Magazine holds some Fires. */
function idleWorth(weighing: Weighing, left: number, held: number): number {
  const { idle, picture } = weighing;
  const known = (idle[held] ??= new Float64Array(picture.rules.phaseTime + 1).fill(NaN));
  let worth = known[left] as number;
  if (Number.isNaN(worth)) {
    worth = Math.max(
      waitWorth(weighing, left, held, true),
      held < weighing.full ? reloadWorth(weighing, left, held, true) : -Infinity,
    );
    known[left] = worth;
  }
  return worth;
}

/** Whether a Combatant who has nothing better to do reloads with what is left of its time. */
export function reloadsNow(weighing: Weighing, left: number): boolean {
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
  foe: TurnFoe | null,
  spared: number,
  held: number,
): number {
  const { picture, closed, lists: kept, foes, shared } = weighing;
  const { ground, rules } = picture;
  const { leanTime, kneelTime, standUpTime } = rules;
  let most = -Infinity;
  const sparedAt = (at: number, body: number): number => {
    if (foe === null || spared <= 0) {
      return 0;
    }
    const its = threatAt(ground, rules.phaseTime, foe, at, body) * foe.certainty;
    return its <= 0 ? 0 : (spared * its * its * its) / (its * its + (shared[foes.indexOf(foe)] as number));
  };
  const weigh = (at: number, kneeling: boolean, time: number, extra = 0): void => {
    if (time > left) {
      return;
    }
    const place = restOn(weighing, at, kneeling);
    const takes = Math.max(0, (kept.harm[place] as number) - sparedAt(at, kneeling ? KNEELING : UPRIGHT));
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
    const takes = Math.max(0, harmOn(weighing, tile, posture) - sparedAt(tile, posture));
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
    for (let place = tile * 8; place < tile * 8 + 8; place += 1) {
      const next = ground.stepTo[place] as number;
      if (next >= 0 && closed[next] === 0 && picture.flames[next] !== 1) {
        const time = ready + stepTimeAt(ground, steps, place);
        weigh(next, false, time, TURN_AI.step);
        weigh(next, true, time + kneelTime, TURN_AI.step);
      }
    }
  }
  return most;
}

/**
 * What one shot of each Shot type does by an estimate, in hundredths of health; null for one that has nothing to shoot
 * at, e.g. a Hip shot of a Combatant who is Kneeling behind a Half-wall.
 */
function harmsOf(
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
      hits += openChance(table, (places[fire] as number) + length);
    }
    return (hits * sees * damage) / 1000;
  });
}

/** Whether one of its own stands in the way from a Tile to an opponent, or right behind that one. */
function isInTheWay({ others }: Weighing, x: number, y: number, foe: TurnFoe): boolean {
  const dx = foe.x - x;
  const dy = foe.y - y;
  const length = hypot(dx, dy);
  return others.some(({ c }) => {
    const along = ((c.tile.x - x) * dx + (c.tile.y - y) * dy) / length;
    const aside = Math.abs((c.tile.x - x) * dy - (c.tile.y - y) * dx) / length;
    return along > 0.5 && along < length + 3 && aside < WAY_WIDE + WAY_WIDER * along;
  });
}

/** The Reaction shots that shots from one Tile with one body draw, as `bestShots` counts them. */
interface Answer {
  readonly foe: TurnFoe;
  readonly harm: number;
  /** How likely one of them has the Combatant Ducking, so that it does nothing more. */
  readonly stops: number;
  /** What the opponent has to answer with, i.e. its Time left times its `reflexes`, and what each answer takes of it. */
  readonly score: number;
  readonly each: number;
  /** How many it has given before the first shot. */
  readonly given: number;
}

/** How likely a Reaction shot of an opponent has the Combatant Ducking on a Tile. */
function stopsOn({ picture, unit }: Weighing, foe: TurnFoe, tile: number): number {
  if (foe.answer === null) {
    return 0;
  }
  const { width } = picture.ground;
  const off = hypot(foe.x - (tile % width), foe.y - Math.floor(tile / width));
  return (
    foe.certainty *
    downAt(
      picture,
      unit.c.ducking ? 0 : unit.c.suppressionHundredths,
      pressOf(picture, foe.unit, foe.answer, unit, off),
    )
  );
}

/** What it comes to that the Combatant is Ducking on a Tile until its next Phase, after some harm. */
function stuckOn(weighing: Weighing, tile: number, harm: number): number {
  const place = restOn(weighing, tile, true);
  return (
    restWorth(weighing, place, (weighing.lists.harm[place] as number) + harm) -
    weighing.halts +
    heldWorth(weighing, weighing.unit.c.magazine)
  );
}

/**
 * The best that the Combatant does with shots at one opponent from a Tile with a body, where `harms` is what one shot of
 * each Shot type does to that opponent as they are, null for one that cannot be made, `low` what of that is left once
 * the opponent is Ducking, and `left` the Time left once the Combatant is ready to shoot there. `exposes` tells whether
 * the Combatant leans out or stands up for that, which opponents answer. It makes no more Fires than its Magazine holds.
 */
function bestShots(
  weighing: Weighing,
  tile: number,
  posture: number,
  foe: TurnFoe,
  harms: readonly (number | null)[],
  low: number,
  plans: readonly ShotPlan[],
  left: number,
  first: number,
  before: number,
  exposes: boolean,
  owns: readonly number[] | null = null,
): { readonly worth: number; readonly shot: number } | null {
  const { picture, unit, foes } = weighing;
  const { width } = picture.ground;
  const lead = leadOf(picture);
  const { reflexes } = unit.c.attributes;
  const { magazine } = unit.c;
  const answers: Answer[] = [];
  let harm = before;
  // How likely no Reaction shot has it Ducking before its first shot.
  let begins = 1;
  for (const other of foes) {
    if (other.answer !== null) {
      const takes = reactionAt(picture, other, tile, posture) * other.certainty;
      if (takes > 0) {
        const stops = stopsOn(weighing, other, tile);
        const score = other.left * other.unit.c.attributes.reflexes;
        const answersFirst = exposes && score > lead * left * reflexes;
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
        });
      }
    }
  }
  const pin = weighing.pins[foes.indexOf(foe)] as number;
  const off = hypot(foe.x - (tile % width), foe.y - Math.floor(tile / width));
  // One that has the Suppression for it already is not pinned any better by more shots.
  const wasDown = downAt(picture, foe.pressed, 0);
  let best: { worth: number; shot: number } | null = null;
  for (let shot = 0; shot < plans.length; shot += 1) {
    const plan = plans[shot] as ShotPlan;
    const { time } = plan;
    const own = owns === null ? 0 : (owns[shot] as number);
    const does = harms[shot] as number | null;
    if (does === null || own > OWN_MOST) {
      continue;
    }
    const ownHarm = (OWN_COUNTS * own * unit.c.weaponDamage * 100) / (1000 * weighing.tough);
    const each = does * TURN_AI.deals;
    const press = pressOf(picture, unit, plan, foe.unit, off);
    const volley = plan.places.length;
    const most = Math.min(5, Math.floor(left / time), Math.ceil(magazine / volley));
    let dealt = 0;
    let pressed = 0;
    let down = foe.down ? 1 : 0;
    let taken = harm;
    // How likely no Reaction shot has it Ducking yet.
    let goesOn = begins;
    for (let shots = 1; shots <= most; shots += 1) {
      const steady = (shots === 1 ? first : 1) * goesOn * Math.min(1, magazine / volley - shots + 1);
      dealt += each * steady * (foe.down ? 1 : 1 - down + down * low);
      pressed += press * steady;
      const isDown = downAt(picture, foe.pressed, pressed);
      down = Math.max(down, isDown);
      const share = dealt / foe.tough;
      const out = share <= 0 ? 0 : 1 - exp(-pow(share, TURN_AI.sure));
      for (const answer of answers) {
        const has = answer.score - (shots - 1 + answer.given) * answer.each;
        if (has >= answer.each && has > lead * (left - shots * time) * reflexes) {
          const answers = goesOn * (answer.foe === foe ? (1 - out) * (1 - down) : 1);
          taken += answer.harm * answers;
          goesOn -= answers * answer.stops;
        }
      }
      const held = isDown - wasDown;
      if (share < TELLS && held < PRESSES) {
        // It would shoot for nothing.
        continue;
      }
      const spared = out + (1 - out) * held * (1 - TURN_AI.pressed);
      const worth =
        weighing.fights * foe.certainty * (worthOf(share) + pin * (1 - out) * held) -
        ownHarm * shots +
        goesOn *
          bestRest(
            weighing,
            tile,
            posture,
            left - shots * time,
            taken,
            foe,
            spared,
            Math.max(0, magazine - shots * volley),
          ) +
        (goesOn < 1 ? (1 - goesOn) * stuckOn(weighing, tile, taken) : 0);
      if (best === null || worth > best.worth) {
        best = { worth, shot };
      }
    }
  }
  return best;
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

/** TAI, Jobs: how much each Tile draws a Combatant on toward what its Job has it do. */
function drawOf(
  picture: Sim,
  unit: Unit,
  job: TacticalJob | null,
  plan: TacticalPlan | null,
  round: Round | null,
  foes: readonly TurnFoe[],
  known: readonly TurnFoe[],
  caution: number,
  together: number,
): (tile: number) => number {
  const { ground, rules } = picture;
  const fights = known.length > 0 ? known : foes;
  const about = known.find((foe) => foe.unit.c.id === job?.against);
  let away: ReturnType<typeof waysFrom> | null = null;
  const phasesOff = (tile: number): number => {
    away ??= waysFrom(ground, [unit.at]);
    return Math.min(away.at(tile), 100_000) / rules.phaseTime;
  };
  const stays = (tile: number): number => -TURN_AI.astray * phasesOff(tile);
  const toFight = (weight: number): ((tile: number) => number) => {
    if (fights.length === 0) {
      return () => 0;
    }
    const { worth } = drawToFight(picture, unit, fights, about, caution, together);
    return (tile) => weight * (worth[tile] as number);
  };
  const toward = (goals: readonly number[], weight = TURN_AI.goes): ((tile: number) => number) => {
    const ways = waysFrom(ground, goals);
    return (tile) => (-weight * Math.min(ways.at(tile), 100_000)) / rules.phaseTime;
  };
  switch (job?.kind) {
    case 'goRound':
    case 'goIn': {
      const approach =
        about === undefined
          ? null
          : (approachTo(picture, unit, about, known, round, job.way) ??
            approachTo(picture, unit, about, known, null, job.way));
      return approach === null
        ? toFight(TURN_AI.ahead)
        : (tile) => -TURN_AI.pull * phasesTo(picture, approach, tile);
    }
    case 'pin': {
      if (about === undefined) {
        return toFight(TURN_AI.ahead);
      }
      // A post far off, or one where it would be shot, is worth less than where it is: it stays and covers the others.
      const { worth } = drawToPin(picture, unit, about, known, caution, together);
      return (tile) =>
        Math.max(TURN_AI.leastPost + stays(tile), (worth[tile] as number) - TURN_AI.toPost * phasesOff(tile));
    }
    case 'moveUp':
    case 'search': {
      const goal = plan?.goal ?? null;
      if (goal === null) {
        return toFight(TURN_AI.ahead);
      }
      // Whoever looks for somebody need not go to where they may be: to look in there, e.g. by a window, does as well.
      return toward(job.kind === 'moveUp' ? [goal] : [goal, ...viewsOf(ground, goal)]);
    }
    case 'fallBack':
      return toward(homeOf(ground, unit), TURN_AI.home);
    case 'hold':
    case 'watch':
      return stays;
    default:
      return toFight(TURN_AI.ahead);
  }
}

/** The Tiles near a Tile from which it is in sight. */
const viewsOf = (ground: Ground, tile: number): number[] =>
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
  foe: TurnFoe,
  own: readonly { readonly unit: Unit; readonly tough: number }[],
  job: TacticalJob | null,
  others: readonly TacticalJob[],
): number {
  let most = 0;
  for (const { unit, tough } of own) {
    const harm = threatAt(
      picture.ground,
      picture.rules.phaseTime,
      foe,
      unit.at,
      postureIndex(postureOf(unit)),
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
  return TURN_AI.pins * TURN_AI.caution * worthOf(most) + (isPinned ? 0.15 : 0) + (isCover ? 0.15 : 0);
}

/**
 * What a Combatant weighs its plays by, as the fight stands. `ahead` is undefined where it is still where it was when its
 * Phase began: only then does it take upon itself what may wait ahead. Where it stopped on its way only to look, it is
 * that of the `Weighing` by which it set out, and otherwise null: once it has gone some way, with less Time left to do
 * anything about it, going on must be worth the risk.
 */
export function weighingOf(
  turns: Turns,
  unit: Unit,
  job: TacticalJob | null,
  plan: TacticalPlan | null,
  round: Round | null,
  {
    turned,
    ducking,
    ahead,
  }: Pick<Weighing, 'turned' | 'ducking'> & {
    readonly ahead: Ahead | null | undefined;
  },
): Weighing {
  const { sim, side } = turns;
  const picture = pictureOf(sim, side);
  const { ground, rules } = picture;
  const { c } = unit;
  const kept = listsFor(ground.size);
  // Whoever has had nothing to do takes the less care, the longer it was so, whatever the others of its side do.
  const idles = idlesOf(turns, job);
  const care = Math.max(TURN_AI.boldest, careOf(turns) * pow(TURN_AI.bolder, idles));
  const caution = TURN_AI.caution * care;
  const all = foesOf(picture, side);
  const near = nearFoesOf(unit, all);
  const foes = turnFoesOf(picture, near, isGone(turns), turns.made);
  const own = ownOf(sim, side);
  const others = own.filter((other) => other !== unit);
  const shared = new Float64Array(foes.length);
  for (const other of others) {
    const posture = postureIndex(postureOf(other));
    foes.forEach((foe, k) => {
      const harm = threatAt(ground, rules.phaseTime, foe, other.at, posture) * foe.certainty;
      shared[k] = (shared[k] as number) + harm * harm;
    });
  }
  const { closed } = tilesInUse(picture, unit);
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
  const draw = drawOf(picture, unit, job, plan, round, foes, known, caution, Math.max(1, together));
  const { handling } = c;
  const { phaseTime } = rules;
  // How many Fires a Phase takes, but not so many that a Magazine is hardly ever full enough.
  const uses = Math.min(
    handling.magazine / 3,
    handling.shotTypes.reduce(
      (most, shotType) =>
        Math.max(
          most,
          Math.floor(phaseTime / shotTime(rules, handling, shotType)) * rules.shotTypes[shotType].fires,
        ),
      1,
    ),
  );
  const hidden = picture.from.plainView ? null : hiddenOf(turns, picture, own, all);
  const weighing: Weighing = {
    picture,
    unit,
    job,
    left: timeLeftOf(unit),
    foes,
    near,
    caution,
    halts: STUCK * care,
    tough: toughnessOf(picture, unit),
    shared,
    pins: Float64Array.from(foes, (foe) => pinWorthOf(picture, foe, toughs, job, jobs)),
    draw,
    drawn: draw(unit.at),
    apart:
      (c.stance === 'advance' && c.stanceGiven === null) ||
      // Whoever covers the others while they fall back goes only once it is its turn.
      (c.stance === 'fallBack' && job?.kind === 'pin')
        ? null
        : apartOf(picture, unit, middle),
    others,
    closed,
    lists: kept,
    hidden,
    edges: hidden === null ? null : edgesOf(ground, hidden),
    unknown: hidden === null ? 0 : hidden.reduce((sum, likely) => sum + likely, 0),
    ahead: null,
    care,
    reserve: reactionCost(rules) + rules.rotationTime,
    watch:
      (job?.kind === 'goRound' ? 0.2 : 1) *
      care *
      TURN_AI.watch *
      Math.max(0.2, Math.min(1, (36 - Math.sqrt(nearest)) / 12)),
    full: handling.magazine,
    uses,
    empty: Math.min(TURN_AI.emptiest, (TURN_AI.empty * reloadTime(handling, 0, 0)) / phaseTime),
    idle: [],
    leaves: leavesOf(picture, unit, job, known),
    fights: job?.kind === 'fallBack' ? TURN_AI.leaving : 1,
    turned,
    ducking,
  };
  reachOf(weighing);
  if (hidden !== null && job !== null && (GOES.has(job.kind) || (idles > 0 && LEAVES.has(job.kind)))) {
    weighing.ahead = ahead === undefined ? aheadOf(weighing) : ahead;
  }
  answersOf(weighing);
  return weighing;
}

/**
 * How much a Tile draws a Combatant that counts as a place ahead: at least half as much more than its own as any to which
 * it dares to go. Where that is hardly any way ahead, i.e. less than half of what half of its Time left does, e.g. since it
 * stands beside a Doorway already, it is half of that. Null where nothing that it reaches draws it any more.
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
      daring = (lurk[tile] as number) <= TURN_AI.dares ? Math.max(daring, gains) : daring;
    }
  }
  const most = daring >= AHEAD * halfway ? daring : halfway;
  return most <= 0 ? null : { least: drawn + AHEAD * most, tile: -1 };
}

/** What it costs a Combatant to leave its Tile: nothing where its Job leads it on, and the most where it can do its Job there. */
function leavesOf(sim: Sim, unit: Unit, job: TacticalJob | null, known: readonly TurnFoe[]): number {
  if (job === null) {
    return TURN_AI.leaves;
  }
  if (GOES.has(job.kind)) {
    return 0;
  }
  const about = job.kind === 'pin' ? known.find((foe) => foe.unit.c.id === job.against) : undefined;
  return about !== undefined && hasSight(sim.ground, unit.at, about.at, unit.sightRange)
    ? TURN_AI.leavesPost
    : TURN_AI.leaves;
}

/**
 * How likely somebody whom nobody of a side sees is on each Tile, as a weight: the nearer to one of the opponents that the
 * side knows of or looks for, the more. 0 for a Tile that the side has in sight, has had in sight in its Phase, or has had
 * in sight since it searches.
 */
function hiddenOf(
  { side, looked }: Turns,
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
    for (const tile of seenFrom(ground, seerOn(ground, unit.at, unit.sightRange))) {
      if (seen[tile] === 0 && inFrontOf(sim, unit, tileAt(ground, tile))) {
        seen[tile] = 1;
      }
    }
  }
  const hidden = new Float32Array(size);
  for (let tile = 0; tile < size; tile += 1) {
    if (seen[tile] === 0) {
      const x = tile % width;
      const y = Math.floor(tile / width);
      let likely = TURN_AI.anywhere;
      for (const { c } of foes) {
        likely = Math.max(likely, closeness((c.tile.x - x) ** 2 + (c.tile.y - y) ** 2, TURN_AI.about));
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
export function facingUnseen(turns: Turns, unit: Unit, came: readonly number[]): Facing | null {
  const { sim, side } = turns;
  const picture = pictureOf(sim, side);
  if (picture.from.plainView) {
    return null;
  }
  const { ground } = picture;
  const hidden = hiddenOf(turns, picture, ownOf(sim, side), foesOf(picture, side));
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
  const { picture, unit, left, foes, closed, lists: kept, hidden } = weighing;
  const { ground, rules } = picture;
  const { width } = ground;
  const { ways, time, runs, walked, ran, nth, lurk, looks } = kept;
  const { c } = unit;
  const steps = stepTimesOf(picture, unit, 'standard');
  const sprint = stepTimesOf(picture, unit, 'sprint');
  const fresh = isFresh(picture, unit);
  const lead = (c.kneeling ? rules.standUpTime : 0) + (c.lean === null ? 0 : rules.leanTime);
  const reacting = foes.filter((foe) => foe.left > 0);
  const { harm } = watchedGround(
    picture,
    reacting.map((foe) => ({
      key: foe.unit.place,
      at: foe.at,
      toward: -1,
      sightRange: foe.range,
      rates: openRatesOf(picture, foe.unit),
    })),
  );
  ways.search(ground, {
    start: unit.at,
    steps,
    harm,
    weight: TURN_AI.watched,
    closed,
    flames: picture.flames,
    limit: Math.round(2.4 * left),
    most: TILES,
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
    const start = before === 0 ? lead : looks[from] === 1 ? LOOK_TURNS * rules.rotationTime : 0;
    const walk = (walked[from] as number) + start + stepTimeAt(ground, steps, step);
    walked[tile] = walk;
    run[place] = (run[before] as number) + start + stepTimeAt(ground, sprint, step);
    ran[tile] = fresh ? (run[place] as number) : walk;
    const isRun = walk > left && fresh;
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
        rules.phaseTime * rules.referenceAttribute > leadOf(picture) * (left - time[tile]) * reflexes
      ) {
        waits +=
          (1 - waits) *
          Math.min(1, 2 * weighing.care) *
          (1 - exp((-TURN_AI.lurkers * unseen) / weighing.unknown));
      }
    }
    lurk[tile] = waits;
  }
}

/** What the Reaction shots of the opponents make of each Tile that a Combatant reaches. */
function answersOf(weighing: Weighing): void {
  const { picture, unit, left, foes, lists: kept } = weighing;
  const { ways, time, nth, lurk, hurt, stopped, stuck } = kept;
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
      const foe = reacting[k] as TurnFoe;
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
  if (weighing.hidden === null) {
    return;
  }
  // Whoever waits there unknown to anybody is taken to put it out.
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
  const { picture, unit, left, foes, near, lists: kept, turned } = weighing;
  const { ground, rules } = picture;
  const { width } = ground;
  const { c } = unit;
  const here = postureIndex(postureOf(unit));
  const { ways, time, runs, hurt, stopped, stuck } = kept;
  const plans = plansOf(picture, unit);
  const least = plans.standing.reduce((time, each) => Math.min(time, each.time), Infinity);

  // To stay as it is, or to rest elsewhere.
  let best: Play = {
    worth: worthHere(weighing, here),
    tile: unit.at,
    posture: here,
    foe: null,
    shotType: null,
    runs: false,
    order: null,
  };
  let furthers: Play | null = null;
  const { ahead } = weighing;
  let further = -Infinity;
  const consider = (play: Play): void => {
    if (play.worth > best.worth + 1e-9) {
      best = play;
    }
    if (ahead !== null) {
      const worth = play.worth + (play.tile === ahead.tile ? TURN_AI.keeps : 0);
      if (worth > further && weighing.draw(play.tile) >= ahead.least) {
        furthers = play;
        further = worth;
      }
    }
  };
  const settle = (tile: number, posture: number, ready: number): void => {
    if (ready > left) {
      return;
    }
    const place = restOn(weighing, tile, posture >= KNEELING);
    consider({
      worth:
        (1 - (stopped[tile] as number)) *
          (restWorth(weighing, place, (kept.harm[place] as number) + (hurt[tile] as number)) +
            idleWorth(weighing, left - ready, c.magazine)) +
        (stuck[tile] as number) -
        (tile === unit.at
          ? RISES
          : weighing.leaves + TURN_AI.step * (1 + stepsTo(ways, tile)) + (runs[tile] === 1 ? 0.01 : 0)),
      tile,
      posture,
      foe: null,
      shotType: null,
      runs: runs[tile] === 1,
      order: null,
    });
  };
  if (!turned) {
    const base = c.kneeling ? KNEELING : UPRIGHT;
    if (here !== base) {
      settle(unit.at, base, rules.leanTime);
    }
    const other = base === KNEELING ? UPRIGHT : KNEELING;
    settle(unit.at, other, bodyTime(picture, here, other));
  }
  for (let place = 1; place < ways.count; place += 1) {
    const tile = ways.reached[place] as number;
    const arrives = time[tile] as number;
    if (arrives <= left) {
      settle(tile, UPRIGHT, arrives);
      settle(tile, KNEELING, arrives + rules.kneelTime);
    }
  }

  // Shots from where it stands, by what it really sees.
  const visible = c.magazine === 0 ? [] : foes.filter((foe) => !foe.unit.standIn);
  if (left >= least) {
    const shoots = here >= KNEELING ? plans.kneeling : plans.standing;
    const { shotTypes } = c.handling;
    for (const foe of visible) {
      const offered = shotChoices(picture, unit, foe.unit, false);
      if (offered.length === 0) {
        continue;
      }
      // One for each plan, in their order.
      const choices = shotTypes.map((each) => offered.find(({ shotType }) => shotType === each) ?? null);
      const turning =
        rules.rotationTime *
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
        choices.map((choice) => choice?.own ?? 0),
      );
      if (shots !== null) {
        consider({
          worth: shots.worth,
          tile: unit.at,
          posture: here,
          foe,
          shotType: shotTypes[shots.shot] ?? null,
          runs: false,
          order: null,
        });
      }
    }
  }
  weighHandToHand(weighing, near, here, consider);
  weighShotsElsewhere(weighing, here, visible, least, consider, () => best.worth);
  return goesOn(weighing, best, furthers);
}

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
    furthers.worth >= best.worth - TURN_AI.insists
    ? furthers
    : best;
}

/** Weighs shots from other Tiles, or with another body: by estimates first, and then by what it would really see. */
function weighShotsElsewhere(
  weighing: Weighing,
  here: number,
  visible: readonly TurnFoe[],
  least: number,
  consider: (play: Play) => void,
  bestSoFar: () => number,
): void {
  const { picture, unit, left, lists: kept, turned } = weighing;
  const { ground, rules } = picture;
  const { width } = ground;
  const { c } = unit;
  const { ways, time, runs, ran, hurt, stopped, stuck } = kept;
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
  const found: {
    tile: number;
    posture: number;
    foe: TurnFoe;
    ready: number;
    first: number;
    isRun: boolean;
    worth: number;
  }[] = [];
  for (let place = 0; place < ways.count; place += 1) {
    const tile = ways.reached[place] as number;
    // It runs where that leaves it the time for one more shot than walking does.
    const walks = time[tile] as number;
    const isRun =
      runs[tile] === 1 ||
      Math.floor((left - (ran[tile] as number)) / whole) > Math.floor(Math.max(0, left - walks) / whole);
    const arrives = isRun ? (ran[tile] as number) : walks;
    if (arrives + least > left || visible.length === 0) {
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
      if (isHere && posture === here) {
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
        const turning = rules.rotationTime * turnsToward(facing, foe.x - x, foe.y - y);
        const first =
          (isHere ? 1 : isRun ? OUT_OF_BREATH : UNSTEADY) *
          (isInTheWay(weighing, x, y, foe) ? IN_THE_WAY : 1);
        const low = shown <= 45 ? LOW_COVERED : LOW_OPEN;
        const harms = harmsOf(shoots, plans.damage * (foe.down ? low : 1), estimate);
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
        );
        if (shots !== null) {
          found.push({ tile, posture, foe, ready: at, first, isRun, worth: got(tile, shots.worth) });
        }
      }
    }
  }
  found.sort((a, b) => b.worth - a.worth);
  let looked = 0;
  for (const { tile, posture, foe, ready, first, isRun, worth } of found.slice(0, ASKED_ABOUT)) {
    if (looked === LOOKED_AT || worth <= bestSoFar()) {
      break;
    }
    const lies = seenShare(ground, tile, posture, foe.at, LYING_LOW);
    const estimate = seenEstimateOf(ground, tile, posture, foe.at, foe.posture, 'target', range, hips);
    const { shown } = estimate;
    if (shown === 0 || (foe.down && lies === 0)) {
      // From there it would see nothing of it, e.g. since that one keeps its head down behind its cover.
      continue;
    }
    looked += 1;
    const shoots = posture >= KNEELING ? plans.kneeling : plans.standing;
    const low = Math.min(1, lies / shown);
    const harms = harmsOf(shoots, plans.damage * (foe.down ? low : 1), estimate);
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
    );
    if (shots !== null) {
      consider({
        worth: got(tile, shots.worth) - (tile === unit.at ? RISES : TURN_AI.step * (1 + stepsTo(ways, tile))),
        tile,
        posture,
        foe,
        shotType: c.handling.shotTypes[shots.shot] ?? null,
        runs: isRun,
        order: null,
      });
    }
  }
}

/** Whether the Combatant may make a shot from where it stands, i.e. none of its own side is likely to be hit. */
export function isClear(turns: Turns, unit: Unit, foe: Unit, shotType: ShotType): boolean {
  const picture = pictureOf(turns.sim, turns.side);
  const known = picture.byId.get(foe.c.id);
  if (known === undefined || !known.able) {
    return false;
  }
  return shotChoices(picture, unit, known, false).some(
    (choice) => choice.shotType === shotType && choice.own <= OWN_MOST,
  );
}

/** What it is worth to stay as it is. */
function worthHere(weighing: Weighing, posture: number): number {
  const { unit, picture, lists: kept, left } = weighing;
  const place = restOn(weighing, unit.at, posture >= KNEELING);
  let harm =
    posture === UPRIGHT || posture === KNEELING
      ? (kept.harm[place] as number)
      : harmOn(weighing, unit.at, posture);
  if (weighing.ducking) {
    // It keeps its head down, so that only those who shoot from behind its cover do it any harm, but it answers nobody.
    harm *= shelteredShare(picture, weighing.foes, unit);
    return (
      restWorth(weighing, place, harm) +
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
function shelteredShare(picture: Sim, foes: readonly TurnFoe[], unit: Unit): number {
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
      const blows = Math.min(6, Math.floor(left / rules.blowTime));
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
        runs: false,
        order: strike.order,
      });
    }
  }
  const { order, value } = bestExplosiveOf(picture, unit, named);
  if (order !== null && order.kind === 'bomb') {
    const explosive = picture.explosives.get(order.explosive);
    const turning = rules.rotationTime * turnsToward(facing, order.tile.x - tile.x, order.tile.y - tile.y);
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
