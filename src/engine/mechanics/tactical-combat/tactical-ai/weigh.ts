/**
 * TAI, How a Combatant does their Job: what the Tactical AI of a side reads of a Tactical combat, of either Combat mode, to
 * weigh what one of its Combatants may do. It tells for each Tile which of the opponents have it in sight, what each of them
 * could do there in the time to come, also from around a corner, and how much the Tile is worth on the way to where a
 * Combatant fights best. In a Phase the opponents stand still, so there it also tells which of them still have Time left for
 * a Reaction shot at whoever comes there. In a Simultaneous Tactical combat it tells who of them keep their heads down, and
 * for about how long.
 *
 * Every harm is in hundredths of health, every worth a share of one Combatant put out of the fight, and every time in
 * Ticks. It reads only what the side knows, from the picture of the side, and all it keeps follows from that.
 */
import { exp, exp2, hypot, log2, pow } from '../../../../kernel/index.ts';
import { directionStep } from '../bodies.ts';
import {
  COVER_DIRECTIONS,
  LYING_LOW,
  OPEN_STEPS,
  directionOf,
  lengthPlaceOf,
  seenShare,
  shownShare,
  tableInTheOpen,
} from './estimate.ts';
import {
  POSTURES,
  UNREACHED,
  hasSight,
  keptBySight,
  pathField,
  postureIndex,
  seenFrom,
  seerOn,
  tileIndex,
  type Ground,
} from '../ground.ts';
import type { StepTimes, StepType } from '../movement.ts';
import { KNEELING } from './moves.ts';
import { openRatesOf, openRatesSeenOf } from './ways.ts';
import { TICK, TIME_UNIT, carryTime, unsteadinessOf, type ShotRules } from '../shots.ts';
import { PRESSED_MOST, composureFade, isPressed, pressOfHit, pressedShare, stepTimesOf } from '../strain.ts';
import { strikingTiles } from '../strikes.ts';
import { damageRateOf, plansOf, plansSeenOf, type ShooterPlans, type ShotPlan } from './attacks.ts';
import { inFrontOf, isSpotted, liesLow, postureOf, type Sim, type Unit } from '../tactical-sim.ts';
import { isDucking, type FlankSide, type PhaseAction, type TacticalRules } from '../tactical-state.ts';

/** The numbers by which the Tactical AI weighs what a Combatant may do; each worth is a share of one Combatant. */
export const WEIGHTS = {
  /** What of the worth of harm is the harm itself; the rest is the chance that it puts whoever takes it out. */
  hurt: 0.35,
  sure: 1.6,
  /** What the fall of one of its own counts for, where that of an opponent counts for 1. */
  caution: 1.2,
  /** What of that is left with each Phase in which nobody fights, after so many of them, and at the least. */
  patience: 4,
  bolder: 0.7,
  boldest: 0.1,
  /** What counts of it for the Agents' side until the first shot: they have come to fight. */
  begins: 0.6,
  /** How many Phases a place counts for, and what a Phase on the way to a better one costs. */
  ahead: 1.6,
  way: 0.22,
  /** What a Phase nearer to the Goal Tile is worth, or for one that falls back, to the Starting area of its side. */
  goes: 0.256,
  /** The same for one that falls back, and what its shots count for besides that they keep opponents from shooting at it. */
  home: 0.8,
  leaving: 0.3,
  /** What a Phase nearer to where it goes round an opponent is worth, and what of the danger on the way there counts too. */
  pull: 0.5,
  danger: 0.25,
  /**
   * What a Phase that is still to go to a Tile from which it can pin costs, and what one that it goes now does, so that it
   * takes one near by even where it could be at a better one in the same Phase; and what such a Tile must be worth at the
   * least.
   */
  post: 0.5,
  toPost: 0.2,
  leastPost: -0.1,
  /** What a place to fight from counts for that is good against others than the one that it is to attack. */
  others: 0.3,
  /** How much a Step counts for one that goes round, on and beside the way that it is on already. */
  onWay: 0.85,
  /** What a Phase away from where it stands costs one whose Job leads it nowhere. */
  astray: 0.4,
  /** What of its threat an opponent keeps whose Composure damage has it Ducking, and one that only keeps its head down. */
  pressed: 0.5,
  low: 0.9,
  /** What of the threat of an opponent it is worth to have it Ducking. */
  pins: 0.6,

  /**
   * What an opponent does from a Tile to which it first has to go counts for, and what it does from the one from which it
   * shot in its last Phase before it went back out of sight; what of both is left for one that has stayed where it is for
   * so many Phases; and what one that is not Spotted does.
   */
  comes: 0.55,
  again: 1,
  stays: 0.35,
  stayed: 3,
  thought: 0.6,

  /** How much the one on the Search Tile counts, and one that was in the fight a few Phases ago and is gone from sight. */
  sought: 0.15,
  gone: 0.45,
  /** What of its estimated harm a Combatant deals on the move and takes: nothing is as sure as an estimate. */
  deals: 0.9,
  /** What Time left at the end is worth for Reaction shots, for a whole Phase of it. */
  watch: 0.1,
  /**
   * What an empty Magazine costs at the end of a Phase, for each Phase that it takes to fill it, and at the most; what of
   * that is for the Fires that it lacks beyond those that a Phase takes; what a Refill that is only begun counts for; and
   * what it costs to reload, so that nobody does it for a few Fires.
   */
  empty: 0.375,
  emptiest: 0.4,
  lacks: 0.3,
  begun: 0.8,
  reloads: 0.02,
  /** What it takes from a place that it lies open all round, and that somebody hidden steps out to shoot at it. */
  open: 0.12,
  dark: 0.3,
  /**
   * How many opponents are taken to be hidden about where the side looks for them or knows of some, waiting for whoever
   * comes along or stepping out in their next Phase, within how many Tiles of there, and how likely one is anywhere else
   * beside that.
   */
  lurkers: 45,
  about: 16,
  anywhere: 0.05,
  /**
   * How likely one may wait on its way for a Combatant to dare to go there, and how much worse than to stay it may be to
   * go on for one whose Job leads it on to do so all the same; and how much better another place ahead must be than the
   * one for which it has set out.
   */
  dares: 0.1,
  insists: 0.3,
  keeps: 0.1,
  /** What it costs to rest in plain sight of an opponent, however far off that one is; less for what cover hides. */
  bare: 0.2,
  /**
   * What it costs to shoot from the open at opponents who are up, where cover is near by from which one can shoot as well,
   * and to go on past that cover in their sight: near by is what a Combatant can run to in so many Ticks. Opponents within
   * so many Tiles do not count for it, since from so close whoever shoots first wins. In a Turn-based Tactical combat those
   * who keep their heads down count as well, since they are up again in their next Phase.
   */
  uncovered: 0.5,
  coverNear: 110,
  coverFrom: 8,
  /** What it takes that another of the side is right beside it, within so many Tiles, and near it at all. */
  beside: 0.3,
  apart: 2.6,
  near: 0.05,
  nearby: 6,
  /**
   * What a Step costs, and what it costs one whose Job leads it nowhere to leave its place, so that nobody walks for
   * nothing; more for one that has whom it pins in sight from there.
   */
  step: 0.003,
  leaves: 0.05,
  leavesPost: 0.12,

  /** What it costs to go back to where it came from in one of its last Phases, or to within so many Tiles of there. */
  back: 0.4,
  trail: 8,
  /** How much longer a Step counts on watched ground for each point of health a Reaction shot costs there. */
  watched: 40,

  // All that follows counts in a Simultaneous Tactical combat alone.

  /**
   * For how much of a Phase after the time that is weighed the harm at a place counts as well, and what of that harm, and of
   * the danger from somebody unknown, is left where another of the side has the opponent, or that ground, covered.
   */
  after: 0.5,
  covered: 0.4,
  /** What of the time that a shot of an opponent takes has gone by, on the whole, until it tells on somebody. */
  tells: 0.6,
  /** What of the threat of an opponent is left for the rest of the time once shots have them Ducking. */
  downs: 0.15,
  /** What harm beyond what puts a Combatant out costs, for as much of it again. */
  beyond: 0.2,
  /**
   * What it costs to rest in plain sight of an opponent, in place of `bare`, and to go back to where they came from, in place
   * of `back` and `trail`: less, since they weigh anew all the time and never go far at once.
   */
  plain: 0.1,
  returns: 0.15,
  returnsTo: 5,
  /** What it counts for to go on to where a Combatant is on their way already. */
  onIt: 0.08,
  /** What it is worth to be on the Tile from which a Combatant is to watch for others, with the body for it. */
  asTold: 0.08,
  /**
   * What it costs to be elsewhere than where a Combatant was told to be, i.e. more than any harm, and what each Tile of the
   * distance from there costs besides; and how far off, in Ticks, a place may be for whoever is on their way there, or falls
   * back, to weigh it.
   */
  told: 2,
  toldOff: 0.1,
  farOff: 650,
  /**
   * What a Phase of the way costs whoever goes round an opponent or goes in, in place of `pull`; and whoever falls back,
   * for whom it counts for the more, the longer nobody was harmed, up to as if so much of their care were left. The last
   * is what it is worth to them to be there.
   */
  pulls: 0.15,
  homeward: 0.25,
  leavesBold: 0.6,
  arrived: 0.05,
  /**
   * What it costs one who goes round an opponent to come into the view of that one before others have pinned them, less and
   * less the longer they have waited for that, for so many Ticks at the most; and what it is worth to shoot at an opponent
   * round whom somebody has gone who is about to go in, so that this opponent does not mind that one.
   */
  unpinned: 0.6,
  waits: 250,
  opens: 0.4,
  /**
   * What it costs one who goes round an opponent to be between that one and those who pin them, within so many Tiles of
   * the line, where they could no longer shoot past.
   */
  masks: 0.6,
  lane: 2,
  /** What it costs to come into the line along which another of the side is about to shoot. */
  blocks: 0.3,
  /** What it costs to call another of the side along, so that both come into the view of an opponent together. */
  calls: 0.03,
  /** What each Phase beyond `patience` adds to what it costs whoever has a way before them to rest and gain nothing by it. */
  impatient: 0.02,
  /**
   * For how many Ticks no opponent may be able to shoot for all who fall back to go at once, and for a Combatant to weigh
   * anew, so that they take the chance.
   */
  quiet: 150,
  chance: 100,
  /** By how many Time Units a side may be wrong about how long an opponent still keeps their head down. */
  guess: 10,
  /** After how long, in Ticks, one who is out of sight counts for no more than `thought`. */
  forgets: 250,
  /** What an opponent counts for after what is foreseen who could shoot only once they lean out or stand up. */
  shifts: 0.7,
  /** How many Steps more an opponent who is on their way goes most likely, straight on. */
  goesOn: 4,
  /**
   * For how long after their last Step, or after the fight begins, an opponent who can shoot at nobody from where they are
   * is taken to be about to come to where they can, in Ticks.
   */
  comesUp: 60,
  /** What it costs to go straight back to where one has just come from, less and less with the time since then. */
  turnsBack: 0.15,
  /** How surely somebody who waits unknown to the side puts out whoever comes there. */
  surprises: 0.5,
  /**
   * How likely somebody may wait somewhere: for a Combatant to look past a corner before they go round it, to go no faster
   * than at a Standard step, and to go through a closed Door as fast as they can, since they are heard at it anyway.
   */
  looksPast: 0.02,
  runsIn: 0.05,
  rushes: 0.08,
};

/**
 * How long what a Combatant weighs at once lasts, in Ticks: a Phase, or in a Simultaneous Tactical combat, where they
 * shoot about twice as often in the same time, half as long. Every worth that is one for a Phase is one for this time.
 */
export const spanOf = ({ turnBased, rules }: Pick<Sim, 'turnBased' | 'rules'>): number =>
  turnBased ? rules.phaseTime : rules.phaseTime / 2;

/** What a Reaction shot costs, about, i.e. a Snap shot of a Rifle, which takes about a third of a Phase. */
export const reactionCost = ({ phaseTime }: Pick<TacticalRules, 'phaseTime'>): number =>
  Math.round(0.35 * phaseTime);

/** The worths of harm by its share of what puts whoever takes it out, in steps of `1 / FINE` up to `MOST`. */
const FINE = 64;
const MOST = 4;
let worths: Float64Array | null = null;

/** What harm is worth, as a share of one Combatant, by its share of what puts whoever takes it out of the fight. */
export function worthOf(share: number): number {
  worths ??= Float64Array.from({ length: MOST * FINE + 2 }, (_, place) => {
    const part = place / FINE;
    return WEIGHTS.hurt * Math.min(1, part) + (1 - WEIGHTS.hurt) * (1 - exp(-pow(part, WEIGHTS.sure)));
  });
  if (share >= MOST) {
    return 1;
  }
  const at = share * FINE;
  const place = Math.floor(at);
  const low = worths[place] as number;
  return low + (at - place) * ((worths[place + 1] as number) - low);
}

let lives: Float64Array | null = null;

/** How likely a Combatant is still in the fight after some harm, by its share of what puts it out. */
export function livesOf(share: number): number {
  lives ??= Float64Array.from({ length: MOST * FINE + 2 }, (_, place) =>
    exp(-pow(place / FINE, WEIGHTS.sure)),
  );
  if (share >= MOST) {
    return 0;
  }
  const at = share * FINE;
  const place = Math.floor(at);
  const low = lives[place] as number;
  return low + (at - place) * ((lives[place + 1] as number) - low);
}

/**
 * The harm that puts a Combatant out of the fight, in hundredths of health: its armor, then its health, but not less than
 * about what one hit does, since harm comes in whole hits.
 */
export function toughnessOf(sim: Sim, { c }: Unit): number {
  const left = c.healthHundredths - (sim.rules.incapacitatedHealthShare * c.mostHealthHundredths) / 100;
  return Math.max(1000, 100 * c.currentArmor + left);
}

/** From how many Tiles an opponent is taken to shoot in its next Phase beside its own, i.e. one to each side. */
const POSTS = 8;

/** What one opponent may do in its next Phase: from where it stands, and from where it can go and still shoot. */
interface Threat {
  /** The Tiles it may shoot from, and what counts of a whole Phase of its fire from each. */
  readonly posts: readonly {
    readonly at: number;
    readonly x: number;
    readonly y: number;
    readonly share: number;
  }[];
  /** The harm it would do in its Phase, by `tile × 10 + posture`. */
  readonly harm: Map<number, number>;
}

/** An opponent that the side knows of, as a Phase weighs it. */
export interface WeighedFoe {
  readonly unit: Unit;
  readonly at: number;
  readonly x: number;
  readonly y: number;
  readonly posture: number;
  /** How much hitting it counts: 1 where it is Spotted. */
  readonly certainty: number;
  readonly tough: number;
  /** What tells how it shoots and how far it sees: its Weapon, its accuracy, its damage, and its sight range. */
  readonly who: string;
  readonly plans: ShooterPlans;
  /** The Damage rates of a Kneeling shooter like it against one in the open, by the square of the distance. */
  readonly open: Int32Array;
  readonly range: number;
  readonly threat: Threat;
  /** What of its next Phase it can fight in, from 0 to 1: one whose Composure damage has it Ducking has less time in it. */
  readonly fit: number;
  /**
   * In a Simultaneous Tactical combat: in how many Ticks one who keeps their head down looks out again, as far as that can
   * be told ahead, 0 for one who is up; and `fit` as it is then, by which places are weighed, since a place is for longer.
   */
  readonly wakes: number;
  readonly later: number;
  /**
   * Up to how far off, as a square of Tiles, they do the most by Hip shots, which need no Aim; and how long it takes, in
   * Ticks, from when they shoot at somebody nearer by, and at somebody further off, until that tells.
   */
  readonly hipReach: number;
  readonly tells: { readonly near: number; readonly far: number };
  /** TSTRAIN, Composure damage: what it has, as a share of its Ducking threshold, and whether it is Ducking. */
  readonly pressed: number;
  readonly down: boolean;
  /** TCOMBAT, Held back: whether they are Lying low. One who is Ducking may be up all the same, on their way. */
  readonly lies: boolean;
  /** TCOMBAT, Reaction shot: the Time left it can answer with, 0 for one that cannot; and its cheapest Shot cost. */
  readonly left: number;
  readonly least: number;
  /** The shot it would answer with, the best that its Time left suffices for; null where it cannot answer. */
  readonly answer: ShotPlan | null;
  /** The harm of one Reaction shot of it, by `tile × 10 + posture`. */
  readonly once: Map<number, number>;
}

/**
 * What was worked out for opponents on a ground, by what tells one apart. A ground outlasts a fight, so each value must
 * follow from its key alone: whatever it is worked out from is in the key, and what the key rounds is rounded the same way
 * for the value. Otherwise a fight would go differently after another one on the same Combat map.
 */
interface Kept {
  readonly threats: Map<string, Threat>;
  readonly onces: Map<string, Map<number, number>>;
  readonly draws: Map<string, Draw>;
  readonly approaches: Map<string, Field | null>;
}
/** One for each Combat mode, since they count different times. */
const kept = { phases: new WeakMap<Ground, Kept>(), live: new WeakMap<Ground, Kept>() };
const KEPT = 600;

/** Forgets all of that, for a script that next has the same grounds weighed by other numbers of `WEIGHTS`. */
export function forgetKept(): void {
  kept.phases = new WeakMap();
  kept.live = new WeakMap();
}

function keptOn({ ground, turnBased }: Sim): Kept {
  const by = turnBased ? kept.phases : kept.live;
  let on = by.get(ground);
  if (on === undefined) {
    on = { threats: new Map(), onces: new Map(), draws: new Map(), approaches: new Map() };
    by.set(ground, on);
  }
  return on;
}

function remembered<T>(map: Map<string, T>, key: string, make: () => T, most = KEPT): T {
  let value = map.get(key);
  if (value === undefined) {
    if (map.size >= most) {
      map.clear();
    }
    value = make();
    map.set(key, value);
  }
  return value;
}

const squareAt = (dx: number, dy: number): number => Math.min(2047, dx * dx + dy * dy);

/** The Tile over which each body of `POSTURES` leans, as Steps east and south. */
const LEANS = POSTURES.map(({ lean }) => (lean === null ? { x: 0, y: 0 } : directionStep(lean)));

/** The Tile over which a body on a Tile leans; the Tile itself for one without a Lean. */
function overOf({ width }: Ground, tile: number, posture: number): number {
  const { x, y } = LEANS[posture] as { readonly x: number; readonly y: number };
  return tile + y * width + x;
}

/** Up to how far apart, as a square of Tiles, two Combatants see over the cover between them. */
const CLOSE_BY = 10;

/**
 * What of a body on a Tile shows to a shooter on another, `dx` and `dy` away from it, in hundredths: by the Cover table,
 * i.e. by level lines, and from close by, where a shooter looks down over a Half-wall, by what it would really see.
 */
export function shownFrom(
  ground: Ground,
  from: number,
  tile: number,
  dx: number,
  dy: number,
  posture: number,
): number {
  const share = shownShare(ground, tile, directionOf(dx, dy), posture);
  return share === 100 || dx * dx + dy * dy > CLOSE_BY
    ? share
    : Math.max(share, seenShare(ground, from, 0, tile, posture));
}

/**
 * The Tile from which an opponent shot last in the last Phase of its side, where it went elsewhere afterwards, by what the
 * Combatants made in their last Phases; -1 where there is none. Whoever has come out from behind a corner, shot, and gone
 * back will most likely do so again.
 */
function shotFrom({ ground }: Sim, { c, at }: Unit, made: readonly PhaseAction[]): number {
  let on = -1;
  let from = -1;
  /** Whether it has shot from where its Phase began, and how many Steps it has made since. */
  let started = false;
  let since = 0;
  for (const { combatant, action, reaction } of made) {
    if (combatant !== c.id || reaction) {
      continue;
    }
    if (action.kind === 'step') {
      on = tileIndex(ground, action.to);
      since += 1;
    } else if (action.kind === 'aim') {
      from = on;
      started = on < 0;
      since = 0;
    }
  }
  if (started && since === 1 && c.left !== null) {
    from = tileIndex(ground, c.left.tile);
  }
  return from === at ? -1 : from;
}

/**
 * Where an opponent may shoot from in its next Phase, where `comes` is what counts of its shots from other Tiles, and
 * `again` the Tile from which it shot last and to which it may come again, or -1.
 */
function threatOf(
  sim: Sim,
  unit: Unit,
  steps: StepTimes,
  least: number,
  comes: number,
  again: number,
): Threat {
  const { ground } = sim;
  const { width } = ground;
  const span = spanOf(sim);
  const x = unit.at % width;
  const y = Math.floor(unit.at / width);
  const posts = [{ at: unit.at, x, y, share: 1 }];
  if (comes === 0) {
    return { posts, harm: new Map() };
  }
  const field = pathField(ground, steps, unit.at, null, span - least);
  // The Tile furthest off to each side, since from there it sees what it does not see from where it stands.
  const best: { at: number; far: number; time: number }[] = [];
  for (const at of field.reached) {
    if (at === unit.at) {
      continue;
    }
    const dx = (at % width) - x;
    const dy = Math.floor(at / width) - y;
    const side = Math.floor(((directionOf(dx, dy) + 2) % COVER_DIRECTIONS) / (COVER_DIRECTIONS / POSTS));
    const far = dx * dx + dy * dy;
    const time = field.time[at] as number;
    const was = best[side];
    if (was === undefined || far > was.far || (far === was.far && time < was.time)) {
      best[side] = { at, far, time };
    }
  }
  for (const post of best) {
    if (post !== undefined) {
      posts.push({
        at: post.at,
        x: post.at % width,
        y: Math.floor(post.at / width),
        share: (comes * (span - post.time)) / span,
      });
    }
  }
  if (again >= 0 && field.time[again] !== undefined && field.reached.includes(again)) {
    // It goes there and back.
    const time = 2 * field.time[again];
    posts.push({
      at: again,
      x: again % width,
      y: Math.floor(again / width),
      share: ((comes / WEIGHTS.comes) * WEIGHTS.again * Math.max(least, span - time)) / span,
    });
  }
  return { posts, harm: new Map() };
}

/**
 * What some Combatants are about to do to an opponent at whom they shoot in a Simultaneous Tactical combat: how long they go
 * on, in Ticks, and about how much Composure damage that does, as a share of the Ducking threshold of that opponent.
 */
export interface Pressing {
  readonly time: number;
  readonly adds: number;
}

const hipReaches = new WeakMap<readonly ShotPlan[], number>();

/** Up to how far off, as a square of Tiles, a Kneeling shooter does the most by Hip shots; 0 for one who has none. */
export function hipReachOf({ kneeling, damage }: ShooterPlans): number {
  let reach = hipReaches.get(kneeling);
  if (reach === undefined) {
    const fromHip = kneeling.filter((plan) => plan.fromHip);
    const table = tableInTheOpen(0);
    const rate = (plans: readonly ShotPlan[], tiles: number): number =>
      damageRateOf(plans, damage, table, lengthPlaceOf(tiles * tiles), 100);
    let tiles = 0;
    while (fromHip.length > 0 && tiles < 20 && rate(fromHip, tiles + 1) >= rate(kneeling, tiles + 1)) {
      tiles += 1;
    }
    reach = tiles * tiles;
    hipReaches.set(kneeling, reach);
  }
  return reach;
}

/** For how long an Unsteadiness is told, in Ticks, and how finely. */
const UNSTEADY_FOR = 200;
const UNSTEADY_EACH = 5;
const unsteadies = new WeakMap<ShotRules, Map<StepType, Float64Array>>();

/** By how many places of a table of Open Hit chances the Firing cone of a shot is wider some time after a Step. */
export function unsteadyBy(rules: ShotRules, stepType: StepType | null, since: number): number {
  if (stepType === null || since >= UNSTEADY_FOR) {
    return 0;
  }
  let by = unsteadies.get(rules);
  if (by === undefined) {
    by = new Map();
    unsteadies.set(rules, by);
  }
  let places = by.get(stepType);
  if (places === undefined) {
    places = Float64Array.from(
      { length: UNSTEADY_FOR / UNSTEADY_EACH },
      (_, place) => OPEN_STEPS * log2(unsteadinessOf(rules, stepType, place * UNSTEADY_EACH)),
    );
    by.set(stepType, places);
  }
  return places[Math.floor(Math.max(0, since) / UNSTEADY_EACH)] as number;
}

/** TSTRAIN, Composure damage: how much of it goes from anybody in a Tick, as a share of their Ducking threshold. */
export const fadeOf = ({ strain }: Sim): number => strain.composureFade / (10_000 * TIME_UNIT);

/** In how many Ticks the Composure damage of somebody, a share of their Ducking threshold, lets them look out again. */
export const fadesIn = (sim: Sim, pressed: number): number =>
  Math.max(0, Math.min(PRESSED_MOST, pressed) - sim.strain.duckingEnd / 100) / fadeOf(sim);

/** The same where others go on shooting at them for a while. */
const wakesIn = (sim: Sim, pressed: number, { time, adds }: Pressing = { time: 0, adds: 0 }): number => {
  const more = (adds * sim.strain.duckingComposureShare) / 100 - fadeOf(sim) * time;
  return time + fadesIn(sim, pressed + more);
};

/**
 * For how long an opponent surely shoots at nobody in a Simultaneous Tactical combat, in Ticks, since they are Ducking; 0
 * for any other, also for one who refills their Magazine, since they break that off as soon as somebody comes into view.
 */
export const quietFor = (sim: Sim, unit: Unit, pressing?: Pressing): number =>
  isDucking(unit.c) ? wakesIn(sim, guessedPress(sim, unit), pressing) : 0;

/**
 * The Composure damage that a side takes an opponent to have in a Simultaneous Tactical combat, as a share of their
 * Ducking threshold. Nobody can tell for how long somebody still keeps their head down, so of one who is Ducking it is off
 * by up to `guess` Time Units either way. By how much is told by what is left of the Composure damage over whole Time
 * Units of fading: that stays the same until the next shot passes them, and then is another, as if by chance.
 */
export function guessedPress(sim: Sim, unit: Unit): number {
  const is = pressedShare(unit);
  const fade = composureFade(sim, unit);
  if (sim.turnBased || !isDucking(unit.c) || fade === 0) {
    return is;
  }
  const off = (2 * (unit.c.composureDamageHundredths % fade)) / fade - 1;
  const each = fadeOf(sim) * TIME_UNIT;
  return Math.max(sim.strain.duckingEnd / 100 + each, is + WEIGHTS.guess * off * each);
}

/** How lately a side has seen or heard an opponent who is out of sight, from 1 for right now to 0 for long ago. */
const lately = ({ time }: Sim, { c }: Unit): number =>
  Math.max(0, 1 - (time - (c.contact?.at ?? 0)) / WEIGHTS.forgets);

/**
 * The opponents that a side knows of and that are Able to fight, as `sim`, the picture of the side, has them. The one
 * on the Search Tile counts as armed as the first of the side is, and for more where `gone`, i.e. where the side has just
 * lost sight of one. `made` is what the Combatants made in their last Phases, and `pressing` what others of the side are
 * about to do to some of them, by their ids.
 */
export function weighedFoesOf(
  sim: Sim,
  foes: readonly Unit[],
  gone = false,
  made: readonly PhaseAction[] = [],
  pressing?: ReadonlyMap<string, Pressing>,
): WeighedFoe[] {
  const { ground, turnBased } = sim;
  const { width } = ground;
  const span = spanOf(sim);
  const { threats, onces } = keptOn(sim);
  return foes.map((unit) => {
    const { c, at } = unit;
    const armed = unit.standIn
      ? (sim.units.find((other) => other.able && other.c.side !== c.side) ?? unit)
      : unit;
    const plans = plansSeenOf(sim, armed);
    const least = plans.kneeling.reduce(
      (time, plan) => Math.min(time, plan.time),
      Math.min(span, plans.strikes?.time ?? span),
    );
    const steps = stepTimesOf(sim, unit, 'standard');
    const spotted = isSpotted(sim, unit);
    const who = `${plans.who} ${unit.sightRange}`;
    const down = isDucking(c);
    // One that keeps its head down stays where it is, and one that has long been where it is most likely does.
    const since = sim.time - (c.lastStep?.at ?? 0);
    const comes = down ? 0 : WEIGHTS.comes * (spotted && since > WEIGHTS.stayed * span ? WEIGHTS.stays : 1);
    const again = unit.standIn ? -1 : shotFrom(sim, unit, made);
    const threat = remembered(threats, `${at} ${who} ${steps.straight} ${comes} ${again}`, () =>
      threatOf(sim, unit, steps, least, comes, again),
    );
    const reacts = !unit.standIn && c.unnerved === null && (!turnBased || !down);
    const left = reacts ? (spotted && turnBased ? (c.timeLeft ?? 0) : span) : 0;
    // The longest shot that it has the time for is that of the most Fires, or the best aimed.
    const answer = plans.kneeling.reduce<ShotPlan | null>(
      (best, plan) =>
        (plan.time <= left || (reacts && !turnBased)) &&
        (best === null || plan.places.length > best.places.length)
          ? plan
          : best,
      null,
    );
    const counts = answer === null ? '' : String(plans.kneeling.indexOf(answer));
    const sure = spotted || unit.standIn ? 1 : 0.8;
    const wakes = turnBased ? 0 : quietFor(sim, unit, pressing?.get(c.id));
    const later = sure * (c.unnerved !== null ? 0.3 : 1);
    const fit = turnBased
      ? sure * (c.unnerved !== null ? 0.3 : isPressed(unit) ? WEIGHTS.pressed : down ? WEIGHTS.low : 1)
      : later * Math.max(0, 1 - wakes / span);
    const { handling } = armed.c;
    return {
      unit,
      at,
      x: at % width,
      y: Math.floor(at / width),
      posture: postureIndex(postureOf(unit)),
      certainty: spotted
        ? 1
        : unit.standIn
          ? gone
            ? WEIGHTS.gone
            : WEIGHTS.sought
          : WEIGHTS.thought + (turnBased ? 0 : (1 - WEIGHTS.thought) * lately(sim, unit)),
      tough: toughnessOf(sim, unit),
      who,
      plans,
      open: openRatesSeenOf(sim, armed),
      range: unit.sightRange,
      threat,
      fit,
      wakes,
      later: turnBased ? fit : later,
      hipReach: turnBased ? 0 : hipReachOf(plans),
      tells: {
        near: carryTime(sim.rules, handling, 'raised', 'atHip') + TICK,
        far: WEIGHTS.tells * (answer?.time ?? 0),
      },
      pressed: guessedPress(sim, unit),
      down,
      lies: turnBased ? down : liesLow(unit),
      left: answer === null ? 0 : left,
      least,
      answer,
      once: remembered(
        onces,
        `${at} ${spotted && turnBased ? c.facing : ''} ${who} ${counts}`,
        () => new Map<number, number>(),
      ),
    };
  });
}

/**
 * The harm that an opponent would do in its next Phase, were it to fight nobody else, to a Combatant on a Tile with
 * a body, a place in `POSTURES`: from the best of the Tiles it may shoot from, past what cover the Tile has. `fit` is what
 * of that time it can fight in.
 */
export function threatAt(
  ground: Ground,
  time: number,
  foe: WeighedFoe,
  tile: number,
  posture: number,
  fit = foe.fit,
): number {
  const { harm } = foe.threat;
  const key = tile * 10 + posture;
  let most = harm.get(key);
  if (most === undefined) {
    most = worstPost(ground, foe, tile, posture).rate;
    harm.set(key, most);
  }
  return (most * fit * time) / TIME_UNIT;
}

/**
 * The Tile from which an opponent would do the most harm in its next Phase to a Combatant on a Tile with a body, and the
 * Damage rate from there; a Tile of -1 where it does none from any.
 */
export function worstPost(
  ground: Ground,
  { open, range, threat }: WeighedFoe,
  tile: number,
  posture: number,
): { readonly at: number; readonly rate: number } {
  const x = tile % ground.width;
  const y = Math.floor(tile / ground.width);
  const over = overOf(ground, tile, posture);
  let at = -1;
  let rate = 0;
  for (const post of threat.posts) {
    if (post.at === tile) {
      continue;
    }
    const dx = post.x - x;
    const dy = post.y - y;
    const could = (open[squareAt(dx, dy)] as number) * post.share;
    if (
      could > rate &&
      (hasSight(ground, post.at, tile, range) || (over !== tile && hasSight(ground, post.at, over, range)))
    ) {
      const does = (could * shownFrom(ground, post.at, tile, dx, dy, posture)) / 100;
      if (does > rate) {
        at = post.at;
        rate = does;
      }
    }
  }
  return { at, rate };
}

/** What of a body on a Tile shows to the opponent that sees the most of it from where it stands, from 0 to 1. */
export function barest(ground: Ground, foes: readonly WeighedFoe[], tile: number, posture: number): number {
  const x = tile % ground.width;
  const y = Math.floor(tile / ground.width);
  let most = 0;
  for (const foe of foes) {
    if (
      foe.certainty > most &&
      foe.at !== tile &&
      !foe.unit.standIn &&
      hasSight(ground, foe.at, tile, foe.range)
    ) {
      most = Math.max(
        most,
        (foe.certainty * shownFrom(ground, foe.at, tile, foe.x - x, foe.y - y, posture)) / 100,
      );
    }
  }
  return most;
}

/**
 * Whether an opponent, as it stands, has a Tile in sight and in front of it. One that the side does not see may have
 * turned any way since, and in a Simultaneous Tactical combat any of them may turn at once.
 */
const watches = (sim: Sim, foe: WeighedFoe, tile: number): boolean =>
  hasSight(sim.ground, foe.at, tile, foe.range) &&
  (foe.certainty < 1 ||
    !sim.turnBased ||
    inFrontOf(sim, foe.unit, { x: tile % sim.ground.width, y: Math.floor(tile / sim.ground.width) }));

/**
 * TCOMBAT, Reaction shot: the harm that one of an opponent would do to a Combatant on a Tile with a body. In a
 * Simultaneous Tactical combat it is that of one of the shots that the opponent makes as long as they see them there.
 */
export function reactionAt(sim: Sim, foe: WeighedFoe, tile: number, posture: number): number {
  const key = tile * 10 + posture;
  let harm = foe.once.get(key);
  if (harm === undefined) {
    harm = 0;
    const { ground } = sim;
    const over = overOf(ground, tile, posture);
    if (
      foe.at !== tile &&
      foe.answer !== null &&
      (watches(sim, foe, tile) || (over !== tile && watches(sim, foe, over)))
    ) {
      const dx = foe.x - (tile % ground.width);
      const dy = foe.y - Math.floor(tile / ground.width);
      // The Damage rate is that of its best Shot type, so one shot of it does the harm of its Shot cost.
      harm =
        ((foe.open[squareAt(dx, dy)] as number) *
          foe.answer.time *
          shownFrom(ground, foe.at, tile, dx, dy, posture)) /
        (100 * TIME_UNIT);
    }
    foe.once.set(key, harm);
  }
  return harm;
}

/**
 * TSTRAIN, Composure damage: about what one shot of a Shot type does to another so many Tiles away, as a share of their
 * Ducking threshold.
 */
export function pressOf(sim: Sim, { places }: ShotPlan, at: Unit, distance: number): number {
  // What hits them does all of it, and the wider the shots go, the less of them comes near.
  const most = pressOfHit(sim, at);
  let sum = 0;
  for (let fire = 0; fire < places.length; fire += 1) {
    const wide = distance * exp2((places[fire] as number) / OPEN_STEPS);
    sum += most / (1 + 0.45 * wide * Math.sqrt(wide));
  }
  return sum;
}

/**
 * How likely an opponent has the Composure damage that makes it Ducking and takes Time from its next Phase, once shots
 * have added `more` to what it has, both as shares of its Ducking threshold, as far as that can be told ahead.
 */
export const downAt = (pressed: number, more: number): number =>
  pressed >= 1 ? 1 : Math.max(0, Math.min(1, (pressed + more - 0.6) / 0.6));

/** The ways from every Tile to the nearest of some Tiles. */
interface Field {
  /** What the way costs, in Ticks, where a Step onto watched ground counts longer; `UNREACHED` where there is none. */
  readonly cost: Int32Array;
  /** The time of that way, in Ticks, and the next Tile on it; -1 at its end. */
  readonly time: Int32Array;
  readonly next: Int32Array;
}

/** What a list of Tiles with costs is taken from in the order of the costs: a list for each of so many Ticks. */
const LISTS = 8192;
/**
 * The first and the last entry of each list, -1 for none, and the entries, by three numbers each: the Tile, its cost, and
 * the next entry of the list. They serve one field after the other: once one is worked out, each list is empty again.
 */
const firsts = new Int32Array(LISTS).fill(-1);
const lasts = new Int32Array(LISTS);
let entries = new Int32Array(3 * 8192);

/**
 * The ways from every Tile to the Tiles of `starts`, each of which counts as some Ticks further off than it is. `slow`
 * gives for each Tile how much longer a Step onto it counts, as a share of its time.
 */
function fieldTo(
  { size, stepTo, stepOpens, steps }: Ground,
  starts: Iterable<{ readonly tile: number; readonly at: number }>,
  slow: Float32Array | null,
): Field {
  const { straight, diagonal, door } = steps.standard;
  const cost = new Int32Array(size).fill(UNREACHED);
  const time = new Int32Array(size);
  const next = new Int32Array(size).fill(-1);
  let entered = 0;
  let furthest = 0;
  const put = (tile: number, at: number, takes: number, to: number): void => {
    if (at < (cost[tile] as number)) {
      cost[tile] = at;
      time[tile] = takes;
      next[tile] = to;
      furthest = Math.max(furthest, at);
      if (entered === entries.length) {
        const more = new Int32Array(2 * entered);
        more.set(entries);
        entries = more;
      }
      entries[entered] = tile;
      entries[entered + 1] = at;
      entries[entered + 2] = -1;
      const list = at % LISTS;
      if ((firsts[list] as number) < 0) {
        firsts[list] = entered;
      } else {
        entries[(lasts[list] as number) + 2] = entered;
      }
      lasts[list] = entered;
      entered += 3;
    }
  };
  for (const { tile, at } of starts) {
    put(tile, Math.min(LISTS - 1, at), 0, -1);
  }
  for (let now = 0; now <= furthest; now += 1) {
    const first = firsts[now % LISTS] as number;
    firsts[now % LISTS] = -1;
    for (let entry = first; entry >= 0; entry = entries[entry + 2] as number) {
      const tile = entries[entry] as number;
      if ((entries[entry + 1] as number) !== now || (cost[tile] as number) !== now) {
        continue;
      }
      // The way leads from the other Tile to this one, so it is this one's ground that slows it.
      const slower = slow === null ? 1 : 1 + (slow[tile] as number);
      const after = time[tile] as number;
      for (let at = tile * 8; at < tile * 8 + 8; at += 1) {
        const other = stepTo[at] as number;
        if (other >= 0) {
          const takes = at % 2 === 1 ? diagonal : straight + (stepOpens[at] === 1 ? door : 0);
          put(other, now + Math.min(LISTS - 1, Math.round(takes * slower)), after + takes, tile);
        }
      }
    }
  }
  return { cost, time, next };
}

/** How much each Tile draws a Combatant on, as a worth: what the best place to fight from is worth, less the way there. */
interface Draw {
  readonly worth: Float32Array;
}

/**
 * What each Tile draws from `gains`, the worth of being on each Tile, −∞ for a Tile that is worth nothing by itself:
 * the most that a Tile it can reach is worth, less `way` for each Phase of the way there by Standard steps.
 */
function drawTo(sim: Sim, gains: Float32Array, slow: Float32Array | null, way: number): Draw {
  const { ground } = sim;
  const { size } = ground;
  const rate = way / spanOf(sim);
  let greatest = -Infinity;
  for (let tile = 0; tile < size; tile += 1) {
    const gain = gains[tile] as number;
    if (gain > greatest) {
      greatest = gain;
    }
  }
  const worth = new Float32Array(size);
  if (greatest === -Infinity) {
    return { worth };
  }
  // Every place starts as many Ticks later as it is worth less than the best one.
  const starts: { tile: number; at: number }[] = [];
  for (let tile = 0; tile < size; tile += 1) {
    const gain = gains[tile] as number;
    if (gain > -Infinity) {
      const at = Math.round((greatest - gain) / rate);
      if (at < LISTS - 1000) {
        starts.push({ tile, at });
      }
    }
  }
  const { cost } = fieldTo(ground, starts, slow);
  for (let tile = 0; tile < size; tile += 1) {
    const at = cost[tile] as number;
    worth[tile] = at === UNREACHED ? greatest - 1000 * way : greatest - rate * at;
  }
  return { worth };
}

/** How far off what comes into view counts, in Tiles. */
export const IN_VIEW = 10;
const comesOn = keptBySight<readonly number[]>(
  ({ size }, key) => key % size,
  () => IN_VIEW + 3,
);

/** The Tiles near a Tile that come into view with a Step onto it from the Tile beside it. */
export function comesIntoView(ground: Ground, from: number, tile: number): readonly number[] {
  const steps = comesOn(ground);
  const key = from * ground.size + tile;
  let comes = steps.get(key);
  if (comes === undefined) {
    // Both lists are in the order of the Tiles.
    const before = seenFrom(ground, seerOn(ground, from, IN_VIEW + 1));
    const came: number[] = [];
    let place = 0;
    for (const beyond of seenFrom(ground, seerOn(ground, tile, IN_VIEW))) {
      while (place < before.length && (before[place] as number) < beyond) {
        place += 1;
      }
      if (before[place] !== beyond) {
        came.push(beyond);
      }
    }
    comes = came;
    steps.set(key, comes);
  }
  return comes;
}

/** How tough a Combatant is as far as ways and places go, so that a scratch changes none of them. */
const roughly = (tough: number): number => Math.max(1000, 1000 * Math.round(tough / 1000));

/** What tells an opponent apart for what is worked out of the ways to it. */
const stateOf = (foe: WeighedFoe): string =>
  `${foe.unit.place}:${foe.at}:${foe.posture}:${foe.certainty}:${foe.later}:${roughly(foe.tough)}:${foe.who}`;

/** How careful a Combatant is as far as ways and places go, in twentieths. */
const roughCaution = (caution: number): number => Math.round(20 * caution) / 20;

/** TAI, Plans, Flank: the side on which to go round some opponents, as seen from where the others are. */
export interface Round {
  readonly side: FlankSide;
  /** From where, and round what: the middle of the opponents. */
  readonly from: { readonly x: number; readonly y: number };
  readonly middle: { readonly x: number; readonly y: number };
  /** From how far on that side on, in Tiles, a Tile lies round them, and not in front of them. */
  readonly least: number;
}

/** A `Round` in whole Tiles, so that a Step of one of many changes no way. */
const roughRound = ({ side, from, middle, least }: Round): Round => ({
  side,
  from: { x: Math.round(from.x), y: Math.round(from.y) },
  middle: { x: Math.round(middle.x), y: Math.round(middle.y) },
  least: Math.round(least),
});

/** How far a Tile lies on the side on which to go round, in Tiles; less than 0 on the other. */
export function asideOf({ side, from, middle }: Omit<Round, 'least'>, x: number, y: number): number {
  const ax = from.x - middle.x;
  const ay = from.y - middle.y;
  const length = hypot(ax, ay);
  const across = length === 0 ? 0 : (ax * (y - middle.y) - ay * (x - middle.x)) / length;
  return side === 'right' ? -across : across;
}

/** The numbers by which the open side of an opponent is found. */
const OPEN_SIDE = {
  /** From how near, in Tiles, and how much must show there of one that is Kneeling and of one Lying low, in hundredths. */
  reach: 16,
  shows: 55,
  /** What of a Phase is left to shoot in once it is there. */
  time: 0.6,
  /** What a Tile must be worth at the least, and how much less than the best one it may be. */
  least: 0.3,
  less: 0.3,
  /** How much longer a Step counts on ground that the opponents watch, for harm that puts it out, and at the most. */
  watched: 5,
  longest: 6,
  /** What of the harm of the opponent it goes for counts on the way: somebody else keeps its head down. */
  pinned: 0.5,
};

/** The ways to where an opponent has no cover. */
export interface Approach extends Field {
  readonly foe: WeighedFoe;
}

/**
 * TAI, Jobs, Go round: the ways to the Tiles from which an opponent shows itself to a Combatant like `unit`, i.e. to
 * its side, its back, or the room behind it, by ground that the opponents do not watch as far as there is any; null
 * where it shows itself from nowhere. With `round` only the Tiles on that side of the opponents count. With `kept`, the
 * way that somebody is on already, a Step near it counts for less, so that nobody turns back for a way that is as good.
 */
export function approachTo(
  sim: Sim,
  unit: Unit,
  foe: WeighedFoe,
  foes: readonly WeighedFoe[],
  exactRound: Round | null,
  kept: readonly number[] = [],
): Approach | null {
  const { ground } = sim;
  const round = exactRound === null ? null : roughRound(exactRound);
  const { width, size } = ground;
  const plans = plansOf(sim, unit);
  const tough = roughly(toughnessOf(sim, unit));
  const key = [
    plans.who,
    unit.sightRange,
    tough,
    foe.unit.place,
    round === null
      ? ''
      : `${round.side} ${round.least} ${round.from.x} ${round.from.y} ${round.middle.x} ${round.middle.y}`,
    ...foes.map(stateOf),
    'by',
    ...kept,
  ].join(' ');
  const field = remembered(
    keptOn(sim).approaches,
    key,
    () => {
      const open = openRatesOf(sim, unit);
      const turn = spanOf(sim) / TIME_UNIT;
      const harm = new Float32Array(size);
      const slow = new Float32Array(size);
      for (const other of foes) {
        // Who keeps its head down now may look out again before a Fire team is all the way round.
        const counts = (turn * (round === null ? other.later : 1) * other.certainty) / tough;
        const pinned = other === foe ? OPEN_SIDE.pinned : 1;
        for (const tile of seenFrom(ground, seerOn(ground, other.at, other.range))) {
          const dx = (tile % width) - other.x;
          const dy = Math.floor(tile / width) - other.y;
          const rate = (other.open[squareAt(dx, dy)] as number) * counts;
          slow[tile] = (slow[tile] as number) + rate * pinned;
          if (other !== foe && (dx !== 0 || dy !== 0)) {
            harm[tile] =
              (harm[tile] as number) + (rate * shownFrom(ground, other.at, tile, -dx, -dy, KNEELING)) / 100;
          }
        }
      }
      const found: { readonly tile: number; readonly gain: number }[] = [];
      let best = -Infinity;
      for (const tile of seenFrom(
        ground,
        seerOn(ground, foe.at, Math.min(OPEN_SIDE.reach, unit.sightRange)),
      )) {
        const x = tile % width;
        const y = Math.floor(tile / width);
        const dx = x - foe.x;
        const dy = y - foe.y;
        if ((dx === 0 && dy === 0) || ground.open[tile] !== 1) {
          continue;
        }
        const shows = shownFrom(ground, tile, foe.at, dx, dy, KNEELING);
        if (
          shows < OPEN_SIDE.shows ||
          (round !== null && asideOf(round, x, y) < round.least) ||
          // It keeps its head down as soon as anybody shoots, so what its cover hides then is no open side.
          seenShare(ground, tile, 0, foe.at, LYING_LOW) < OPEN_SIDE.shows
        ) {
          continue;
        }
        const deals = ((open[squareAt(dx, dy)] as number) * turn * OPEN_SIDE.time * shows) / 100;
        const gain =
          foe.certainty * worthOf(deals / roughly(foe.tough)) - worthOf(0.5 * (harm[tile] as number));
        found.push({ tile, gain });
        best = Math.max(best, gain);
      }
      if (best < OPEN_SIDE.least * foe.certainty) {
        return null;
      }
      for (let tile = 0; tile < size; tile += 1) {
        const aside =
          round === null
            ? 0
            : Math.max(0, round.least - 4 - asideOf(round, tile % width, Math.floor(tile / width)));
        slow[tile] = Math.min(OPEN_SIDE.longest, OPEN_SIDE.watched * (slow[tile] as number) + aside);
      }
      for (const tile of besideWay(ground, kept)) {
        slow[tile] = WEIGHTS.onWay * (1 + (slow[tile] as number)) - 1;
      }
      const starts = found
        .filter(({ gain }) => gain >= best - OPEN_SIDE.less)
        .map(({ tile, gain }) => ({
          tile,
          at: Math.round(((best - gain) / OPEN_SIDE.less) * spanOf(sim)),
        }));
      return fieldTo(ground, starts, slow);
    },
    60,
  );
  return field === null ? null : { ...field, foe };
}

/** How far beside a way a Tile still counts as on it, in Tiles. */
const BESIDE = 2;

/** The Tiles on and beside a way. */
function besideWay({ width, height }: Ground, way: readonly number[]): Set<number> {
  const tiles = new Set<number>();
  for (const at of way) {
    const x = at % width;
    const y = Math.floor(at / width);
    for (let ty = Math.max(0, y - BESIDE); ty <= Math.min(height - 1, y + BESIDE); ty += 1) {
      for (let tx = Math.max(0, x - BESIDE); tx <= Math.min(width - 1, x + BESIDE); tx += 1) {
        tiles.add(ty * width + tx);
      }
    }
  }
  return tiles;
}

/** How far a Combatant still has to go by a field, in Phases, where the danger on the way counts as well. */
export function phasesTo(sim: Sim, { cost, time }: Field, tile: number): number {
  const costs = cost[tile] as number;
  if (costs === UNREACHED) {
    return 20;
  }
  const takes = time[tile] as number;
  return Math.min(20, (takes + WEIGHTS.danger * (costs - takes)) / spanOf(sim));
}

/** The Tiles of the way from a Tile by a field, both ends among them. */
export function wayBy({ cost, next }: Field, from: number): number[] {
  const way = [from];
  if ((cost[from] as number) !== UNREACHED) {
    for (let at = next[from] as number; at >= 0; at = next[at] as number) {
      way.push(at);
    }
  }
  return way;
}

/** What of the fire of all opponents one of some Combatants that face them together is taken to draw on itself. */
const firedAt = (together: number): number => 0.7 / Math.sqrt(Math.max(1, together));

/**
 * TAI, Jobs, Pin: how much every Tile draws a Combatant like `unit` on to where it can keep an opponent's head
 * down: from where it has that opponent in sight, near enough for its shots to pass close by, and is in cover from all
 * of them itself. `together` is how many of its side face them, itself among them.
 */
export function drawToPin(
  sim: Sim,
  unit: Unit,
  foe: WeighedFoe,
  foes: readonly WeighedFoe[],
  exactCaution: number,
  together: number,
): Draw {
  const { ground } = sim;
  const caution = roughCaution(exactCaution);
  const { width, size } = ground;
  const plans = plansOf(sim, unit);
  const tough = roughly(toughnessOf(sim, unit));
  const key = [
    'pin',
    plans.who,
    unit.sightRange,
    tough,
    caution,
    together,
    foe.unit.place,
    pressOfHit(sim, foe.unit),
    ...foes.map(stateOf),
  ].join(' ');
  return remembered(
    keptOn(sim).draws,
    key,
    () => {
      const turn = spanOf(sim) / TIME_UNIT;
      const harm = new Float32Array(size);
      const slow = new Float32Array(size);
      for (const other of foes) {
        const counts = (turn * other.later * other.certainty) / tough;
        for (const tile of seenFrom(ground, seerOn(ground, other.at, other.range))) {
          const dx = (tile % width) - other.x;
          const dy = Math.floor(tile / width) - other.y;
          if (dx !== 0 || dy !== 0) {
            const rate = (other.open[squareAt(dx, dy)] as number) * counts;
            harm[tile] =
              (harm[tile] as number) + (rate * shownFrom(ground, other.at, tile, -dx, -dy, KNEELING)) / 100;
            slow[tile] = Math.min(4, (slow[tile] as number) + 2 * rate);
          }
        }
      }
      const gains = new Float32Array(size).fill(-Infinity);
      for (const tile of seenFrom(ground, seerOn(ground, foe.at, unit.sightRange))) {
        const dx = (tile % width) - foe.x;
        const dy = Math.floor(tile / width) - foe.y;
        const off = hypot(dx, dy);
        if (off < 1 || ground.open[tile] !== 1) {
          continue;
        }
        const press = plans.kneeling.reduce(
          (most, plan) =>
            Math.max(most, pressOf(sim, plan, foe.unit, off) * Math.floor(spanOf(sim) / plan.time)),
          0,
        );
        gains[tile] =
          0.4 * Math.min(1, press) - caution * worthOf(firedAt(together) * (harm[tile] as number));
      }
      return drawTo(sim, gains, slow, WEIGHTS.post);
    },
    60,
  );
}

/**
 * Where a Combatant like `unit` fights best against `foes`: what each Tile from which it sees one of them is worth to it
 * for a whole Phase there, i.e. what it deals to the one it deals the most to, past the cover that one has from
 * there, less what those that see the Tile do to it behind the cover it has; and from there how much every Tile draws it
 * on, by ways that keep out of what the opponents see. `together` is how many of its side face them, itself among them.
 * With `about`, the one it is to attack, the others count for less. Whoever has nothing to shoot with fights best from
 * where a Strike reaches one of them.
 */
export function drawToFight(
  sim: Sim,
  unit: Unit,
  foes: readonly WeighedFoe[],
  about: WeighedFoe | undefined,
  exactCaution: number,
  together: number,
): Draw {
  const { ground } = sim;
  const caution = roughCaution(exactCaution);
  const { width, size } = ground;
  const plans = plansOf(sim, unit);
  const tough = roughly(toughnessOf(sim, unit));
  const key = [
    plans.who,
    unit.sightRange,
    tough,
    caution,
    together,
    about?.unit.place ?? -1,
    ...foes.map(stateOf),
  ].join(' ');
  return remembered(
    keptOn(sim).draws,
    key,
    () => {
      const open = openRatesOf(sim, unit);
      const turn = spanOf(sim) / TIME_UNIT;
      const best = new Float32Array(size);
      const sum = new Float32Array(size);
      const harm = new Float32Array(size);
      for (const foe of foes) {
        // What each direction shows of it.
        const shown = Array.from({ length: COVER_DIRECTIONS }, (_, direction) =>
          shownShare(ground, foe.at, direction, foe.posture),
        );
        const taken = turn * foe.later * foe.certainty;
        const counts = about === undefined || foe === about ? 1 : WEIGHTS.others;
        if (plans.strikes !== null) {
          const worth =
            counts *
            foe.certainty *
            worthOf(((open[1] as number) * turn * WEIGHTS.deals) / roughly(foe.tough));
          for (const tile of strikingTiles(ground, foe.at)) {
            sum[tile] = (sum[tile] as number) + worth;
            best[tile] = Math.max(best[tile] as number, worth);
          }
        }
        for (const tile of seenFrom(ground, seerOn(ground, foe.at, Math.max(foe.range, unit.sightRange)))) {
          const dx = (tile % width) - foe.x;
          const dy = Math.floor(tile / width) - foe.y;
          const square = dx * dx + dy * dy;
          if (square === 0) {
            continue;
          }
          const direction = directionOf(dx, dy);
          if (plans.strikes === null && square <= unit.sightRange ** 2) {
            const deals =
              (open[Math.min(2047, square)] as number) *
              turn *
              ((square > CLOSE_BY
                ? (shown[direction] as number)
                : shownFrom(ground, tile, foe.at, dx, dy, foe.posture)) /
                100) *
              WEIGHTS.deals;
            const worth = counts * foe.certainty * worthOf(deals / roughly(foe.tough));
            sum[tile] = (sum[tile] as number) + worth;
            if (worth > (best[tile] as number)) {
              best[tile] = worth;
            }
          }
          if (square <= foe.range ** 2) {
            harm[tile] =
              (harm[tile] as number) +
              ((foe.open[Math.min(2047, square)] as number) *
                taken *
                shownFrom(ground, foe.at, tile, -dx, -dy, KNEELING)) /
                100;
          }
        }
      }
      const gains = new Float32Array(size).fill(-Infinity);
      const slow = new Float32Array(size);
      for (let tile = 0; tile < size; tile += 1) {
        const share = (harm[tile] as number) / tough;
        slow[tile] = Math.min(2, share);
        if ((best[tile] as number) > 0.02) {
          gains[tile] =
            (best[tile] as number) +
            0.15 * Math.min(1, (sum[tile] as number) - (best[tile] as number)) -
            caution * worthOf(firedAt(together) * share);
        }
      }
      return drawTo(sim, gains, slow, WEIGHTS.way);
    },
    60,
  );
}
