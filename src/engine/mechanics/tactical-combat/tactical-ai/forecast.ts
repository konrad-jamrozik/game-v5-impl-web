/**
 * TAI, Forecast: what comes of what a Combatant may do next in a Simultaneous Tactical combat, played ahead for some
 * seconds in a model far rougher than the fight itself. It draws no random outcome: every Fire does its share of the harm
 * and of the Composure damage that it does on the whole, harm wears down the Probability that whoever takes it still fights,
 * and with it what that one does. But it keeps the time exactly: who has their weapon up first, whose Aim is broken off
 * since shots have them Ducking, and who is behind cover before the first Fire. So it tells what no rate of harm tells: that
 * it is better to shoot first and go then, that one may go while another keeps an opponent down, and that whoever kneels
 * first shoots too late.
 *
 * Everybody but the Combatant whose Forecast it is does what they are about to do as far as the side can tell, e.g. they go
 * on straight ahead or finish their shot, and from then on they stay where they are and shoot at whom they can do the most.
 */
import { exp, exp2, hypot, log2, pow } from '../../../../kernel/index.ts';
import type { WeaponCarry } from '../bodies.ts';
import {
  LYING_LOW,
  OPEN_STEPS,
  chanceAtPart,
  estimateOf,
  openChance,
  seenEstimateOf,
  seenShare,
  tableInTheOpen,
  type Estimate,
} from './estimate.ts';
import type { StepType } from '../movement.ts';
import { KNEELING, UPRIGHT, bodyTime, posturesAt } from './moves.ts';
import { TICK, aimTime, carryTime, reloadTime, type ShotType } from '../shots.ts';
import { PRESSED_MOST, pressOfHit, pressedShare } from '../strain.ts';
import { strikeChance, strikingTiles } from '../strikes.ts';
import { haveHipShot, type ShooterPlans, type ShotPlan, type StrikePlan } from './attacks.ts';
import type { Sim, Unit } from '../tactical-sim.ts';
import { WEIGHTS, fadeOf, fadesIn, guessedPress, hipReachOf, unsteadyBy } from './weigh.ts';

/** The numbers of a Forecast that are open to tuning. */
export const LOOK_AHEAD = {
  /** How far ahead a Forecast goes at the least, in Ticks: longer than it takes to refill a Magazine. */
  horizon: 600,
  /** For how long after the Forecast, in Ticks, the harm at a place counts as well. */
  tail: 250,
  /** What of an opponent counts for that who is Ducking then and about to look out again: most likely they are kept down. */
  keptDown: 0.5,
  /** After how long, in Ticks, only half of what is foreseen still holds, since everybody moves about. */
  holdsFor: 600,
  /**
   * What the two courses count for in which the opponents rather shoot at the Combatant whose Forecast it is; and what of
   * that the one does in which, besides, less of the Composure damage counts that the shots of the side do, and how much
   * less.
   */
  worse: 0.4,
  luckless: 0.15,
  presses: 0.7,
  /** How much more they are drawn to that Combatant in those, and how much less in the third. */
  minded: 1.6,
  /** How surely harm that comes to what puts somebody out of the fight does so, since it comes in few hits, and by chance. */
  surely: 0.8,
  /** What the fall of another of the side counts for, as a share of that of the Combatant whose Forecast it is. */
  friends: 0.7,
  /** How long an opponent who looks out takes until their first Fire, in Ticks. */
  answers: 80,
  /** How much more somebody is drawn to the one at whom they shot last than to another. */
  keeps: 2.8,
};
/** How often somebody who has nobody in sight looks again, in Ticks. */
const LOOK = 10;
/** Whoever is still in the fight with no more than this Probability does nothing more. */
const OUT = 0.05;
/** What somebody who lies low draws of the fire of a shooter. */
const LOW_DRAWS = 0.25;
/** What of a hit counts at one that shows only the head over their cover, or at any other who lies low. */
const LOW_COVERED = 0.05;
const LOW_OPEN = 0.75;
const COVERED = 45;
/**
 * At whom no more of a hit counts than this nobody shoots before it is just in time to keep them down, i.e. so many Ticks
 * before they look out; until then they look at the others that often, in Ticks.
 */
const LOW_WAITS = 0.4;
const IN_TIME = 6;
const LOOKS_AGAIN = 40;

/** What somebody does in a Forecast: how they go, and at whom they shoot from there, each time in Ticks from now. */
export interface Doing {
  /** The Tiles on which they are, by their indexes, and from when on. */
  readonly way: readonly number[];
  readonly times: readonly number[];
  /** The body that they have until `leaves`, a place in `POSTURES`, and the one that they have from `settled` on. */
  readonly before: number;
  readonly leaves: number;
  readonly after: number;
  readonly settled: number;
  /** When they are ready to choose at whom they shoot; Infinity for one who shoots at nobody. */
  readonly free: number;
  /** Whether they refill their Magazine until then. */
  readonly refills: boolean;
  /** How they have their weapon then, and for how long they have been bringing it to where they shoot already. */
  readonly carry: WeaponCarry;
  readonly begun: number;
  /** At whom they shoot first, by the place among those who take part, how, by the place of the Shot type, and how often. */
  readonly target: number;
  readonly plan: number;
  readonly shots: number;
  /** When the next Fire of a shot that is under way goes off, and its place among the Fires; -1 where none is. */
  readonly fires: number;
  readonly fire: number;
  /** The type of their last Step, and when it ended. */
  readonly stepType: StepType | null;
  readonly stepped: number;
  /** What they do once they have made these shots, with times from then on; null where they go on as they are. */
  readonly then: Doing | null;
  /**
   * For how long, in Ticks, none of those who have their way in sight, `watched`, by their places among those who take
   * part, may be able to look out when they go on to it. Until then they shoot at whom they can do the most, or rest. 0
   * where they go on to it in any case.
   */
  readonly clear: number;
  readonly watched: readonly number[];
}

/** Somebody who takes part in a Forecast. */
export interface Fighter {
  readonly unit: Unit;
  readonly own: boolean;
  /** How sure it is that they are there. */
  readonly counts: number;
  /** What it counts for that they fall: more than 0 for an opponent, less for one of the side. */
  readonly worth: number;
  /** What it is worth to keep an opponent down all the time. */
  readonly pins: number;
  readonly tough: number;
  readonly plans: ShooterPlans;
  readonly range: number;
  readonly doing: Doing;
  /** How long an opponent takes until they aim at somebody who comes into their view. */
  readonly reacts: number;
  /**
   * The same for the Combatant whose Forecast it is, toward whom they may have to turn, and how much of that is left
   * where they have that one in sight now.
   */
  readonly notices: number;
  readonly noticed: number;
  /** On which Tile an opponent had that one in sight last, a short while ago, so that they may aim at it still; or -1. */
  readonly awaits: number;
}

/**
 * How one shoots at another from where both are, or strikes at them where they have nothing to shoot with: a Blow is as one
 * Fire that nothing widens.
 */
interface Volley {
  readonly strikes: boolean;
  readonly plan: number;
  readonly fromHip: boolean;
  /**
   * For each Fire: the harm that it does, in hundredths, its Composure damage as a share of the Ducking threshold of whom
   * it is meant for, and its place in a table of Hit chances.
   */
  readonly harms: Float64Array;
  readonly presses: Float64Array;
  readonly places: Float64Array;
  readonly aim: number;
  readonly interval: number;
  readonly recover: number;
  /** The harm in a Tick, in hundredths. */
  readonly rate: number;
  /** What of the harm is left at one who keeps their head down there. */
  readonly low: number;
}

/** How one shoots at another once they lean out or stand up where they are, and with which body. */
interface Past {
  readonly volley: Volley;
  readonly body: number;
}

/** What the Forecasts of one Combatant read. */
export interface Forecast {
  readonly picture: Sim;
  /** The Combatant whose Forecast it is comes first. */
  readonly fighters: readonly Fighter[];
  /** How far ahead it goes, in Ticks. */
  readonly horizon: number;
  readonly volleys: Map<number, Volley | null>;
  /**
   * By which Shot types the Combatant whose Forecast it is does not shoot from a Tile with a body at another who takes part,
   * by their place, since one of the others of the side stands in the way; null where they may shoot by all of them.
   */
  readonly bars: (tile: number, body: number, target: number) => readonly boolean[] | null;
}

/** How likely somebody is still in the fight after some harm, by its share of what puts them out, and what it is worth. */
const livesAfter = (share: number): number => exp(-LOOK_AHEAD.surely * pow(share, WEIGHTS.sure));
const worthAfter = (share: number, livesNow: number): number =>
  WEIGHTS.hurt * Math.min(1, share) + (1 - WEIGHTS.hurt) * (1 - livesNow);

/**
 * How surely a shot at another hits somebody who stands so many Tiles aside of its line, `along` of it from the shooter,
 * as a share of how surely one at that somebody does.
 */
const strayShare = (aside: number, along: number): number =>
  exp(-(aside * aside) / (2 * (0.25 + 0.015 * along) ** 2));
/** How many Tiles past whom it is meant for a shot still hits others, and how likely it does not hit that one. */
const PAST = 6;
const MISSES = 0.6;

/** What a Forecast comes to. */
export interface Foreseen {
  /** What the harm and the falls of all of them come to, as a share of one Combatant. */
  readonly worth: number;
  /** How likely the Combatant is still in the fight at the end, and how many Fires their Magazine then holds. */
  readonly lives: number;
  readonly holds: number;
  /** How likely they have gone on to what they do once nobody who has their way in sight looks out, and when, in Ticks. */
  readonly goes: number;
  readonly goesAt: number;
}

export const forecastOf = (
  picture: Sim,
  fighters: readonly Fighter[],
  horizon: number,
  bars: Forecast['bars'],
): Forecast => ({
  picture,
  fighters,
  horizon,
  volleys: new Map(),
  bars,
});

/**
 * What the Composure damage of a shooter adds to the place in a table of Hit chances, for each hundredth part of their
 * Ducking threshold up to all of it.
 */
const nerves = new WeakMap<object, Float64Array>();

function nervesOf({ strain }: Sim): Float64Array {
  let places = nerves.get(strain);
  if (places === undefined) {
    places = Float64Array.from(
      { length: 101 },
      (_, part) => OPEN_STEPS * log2(1 + (strain.duckingSpread * part) / 10_000),
    );
    nerves.set(strain, places);
  }
  return places;
}

/**
 * By which Shot type a shooter does the most harm in a Tick at somebody of whom an estimate holds, or how much by one of
 * them, `only`: the place of its plan, and that harm, in hundredths; null where they cannot shoot at them. Nobody shoots
 * from the hip at whom that is not `isNear` enough for it, nor by a Shot type that is barred to them, unless it is settled
 * that they do.
 */
export function bestPlanOf(
  plans: readonly ShotPlan[],
  damage: number,
  { table, length, shown, hipShown }: Estimate,
  only = -1,
  isNear = true,
  bars: readonly boolean[] | null = null,
): { readonly plan: number; readonly rate: number } | null {
  let best = -1;
  let rate = 0;
  for (let place = 0; place < plans.length; place += 1) {
    const plan = plans[place] as ShotPlan;
    const sees = plan.fromHip ? hipShown : shown;
    if (
      sees === 0 ||
      (only >= 0 ? place !== only : (plan.fromHip && !isNear) || (bars !== null && bars[place] === true))
    ) {
      continue;
    }
    let hits = 0;
    for (let fire = 0; fire < plan.places.length; fire += 1) {
      hits += chanceAtPart(openChance(table, (plan.places[fire] as number) + length), sees);
    }
    const does = (hits * damage) / (10 * plan.time);
    if (does > rate || best < 0) {
      rate = does;
      best = place;
    }
  }
  return best < 0 ? null : { plan: best, rate };
}

/** How one shoots best at another from a Tile with a body, or how by one Shot type; null where they cannot. */
function formVolley(
  sim: Sim,
  shooter: Fighter,
  target: Fighter,
  estimate: Estimate,
  plans: readonly ShotPlan[],
  distance: number,
  only: number,
  low: number,
  bars: readonly boolean[] | null,
): Volley | null {
  const { table, length, shown, hipShown } = estimate;
  if (shown === 0) {
    return null;
  }
  const { rules } = sim;
  const { handling } = shooter.unit.c;
  const { damage } = shooter.plans;
  const isNear = distance * distance <= hipReachOf(shooter.plans) + 1e-6;
  const found = bestPlanOf(plans, damage, estimate, only, isNear, bars);
  if (found === null) {
    return null;
  }
  const { plan: best, rate } = found;
  const plan = plans[best] as ShotPlan;
  const count = plan.places.length;
  const sees = plan.fromHip ? hipShown : shown;
  const most = pressOfHit(sim, target.unit);
  const harms = new Float64Array(count);
  const presses = new Float64Array(count);
  const places = new Float64Array(count);
  for (let fire = 0; fire < count; fire += 1) {
    const place = plan.places[fire] as number;
    places[fire] = place + length;
    harms[fire] = (chanceAtPart(openChance(table, place + length), sees) * damage) / 10;
    const wide = distance * exp2(place / OPEN_STEPS);
    presses[fire] = most / (1 + 0.45 * wide * Math.sqrt(wide));
  }
  return {
    strikes: false,
    plan: best,
    fromHip: plan.fromHip,
    harms,
    presses,
    places,
    aim: aimTime(rules, handling, handling.shotTypes[best] as ShotType),
    interval: rules.burstInterval,
    recover: handling.recover,
    rate,
    low,
  };
}

/** The places of the only Fire of a Blow, and what it is of the Composure damage of a shot. */
const NO_PLACE = new Float64Array(1);

/** How one strikes at another who wards them off, once they are beside them. */
function blowOf(sim: Sim, striker: Fighter, target: Fighter, { damage, time }: StrikePlan): Volley {
  const does = (strikeChance(sim, striker.unit, target.unit, true) * damage) / 10;
  return {
    strikes: true,
    plan: -1,
    fromHip: false,
    harms: Float64Array.of(does),
    presses: NO_PLACE,
    places: NO_PLACE,
    aim: time - TICK,
    interval: 0,
    recover: 0,
    rate: does / time,
    low: 1,
  };
}

/** The most who take part in a Forecast. */
export const FIGHTERS = 24;
/** What a Forecast fills anew, by the places of those who take part. */
const doings: Doing[] = [];
const taken = new Float64Array(FIGHTERS);
const lives = new Float64Array(FIGHTERS);
const pressed = new Float64Array(FIGHTERS);
const pressedAt = new Float64Array(FIGHTERS);
/** Whether they are Ducking, since when, and until when if nobody shoots at them any more. */
const down = new Uint8Array(FIGHTERS);
const wentDown = new Float64Array(FIGHTERS);
const wakes = new Float64Array(FIGHTERS);
/** When they do something next, and whether that is a Fire, and not that they look at whom they shoot. */
const next = new Float64Array(FIGHTERS);
const isFiring = new Uint8Array(FIGHTERS);
const aims = new Int32Array(FIGHTERS);
const plansOn = new Int32Array(FIGHTERS);
const fireOn = new Int32Array(FIGHTERS);
const shotsLeft = new Int32Array(FIGHTERS);
const carries: WeaponCarry[] = [];
const begun = new Float64Array(FIGHTERS);
const holds = new Float64Array(FIGHTERS);
/** The rounds that each of the side has besides; Infinity for one who never runs out of them. */
const spares = new Float64Array(FIGHTERS);
/** Whether they had to reload for want of a single Fire. */
const wasEmpty = new Uint8Array(FIGHTERS);
/** The body that an opponent has taken on their Tile to have somebody in view, or has after they were Ducking; -1 for none. */
const took = new Int32Array(FIGHTERS);
const placesOn = new Int32Array(FIGHTERS);
/** Since when somebody has looked in vain for whom to shoot at; -1 for one who has not. */
const looksSince = new Float64Array(FIGHTERS);
/** The Tile, the body, and whether they are on their way, each at the time that was asked for last; -1 for none. */
const askedFor = new Float64Array(FIGHTERS);
/** How many others of the side of whoever chooses a target shoot at each already. */
const shotAt = new Int32Array(FIGHTERS);
const tileThen = new Int32Array(FIGHTERS);
const bodyThen = new Int32Array(FIGHTERS);
const goesThen = new Uint8Array(FIGHTERS);
/**
 * For each two of them, by `shooter × FIGHTERS + target`: from where to where the first was asked last to shoot at the
 * second, as one number, and what came of it; and the same for one who leans out or stands up for it.
 */
const askedOn = new Float64Array(FIGHTERS * FIGHTERS);
const volleyThen: (Volley | null)[] = [];
const askedPast = new Float64Array(FIGHTERS * FIGHTERS);
const pastThen: (Past | null)[] = [];
/** The Forecast to which all that belongs. */
let askedOf: Forecast | null = null;

/** The place on their way that somebody has reached by a time, which never goes back within a Forecast. */
function placeOn(who: number, time: number): number {
  const { way, times } = doings[who] as Doing;
  let place = placesOn[who] as number;
  while (place + 1 < way.length && (times[place + 1] as number) <= time) {
    place += 1;
  }
  placesOn[who] = place;
  return place;
}

/** When somebody who is Ducking and goes nowhere has got down. */
const lowFrom = (who: number, { times, way }: Doing, kneelTime: number): number =>
  kneelTime + Math.max(wentDown[who] as number, way.length === 1 ? 0 : (times.at(-1) as number));

/** Works out where somebody is at a time. Whoever is Ducking and goes nowhere gets down, wherever they are. */
function askFor(who: number, time: number, { kneelTime }: Sim['rules']): void {
  const doing = doings[who] as Doing;
  const { before, leaves, after, settled, way, times } = doing;
  const other = took[who] as number;
  const goes = way.length > 1 && time >= leaves && time < (times.at(-1) as number);
  const body =
    time >= settled ? (other < 0 ? after : other) : time < leaves || way.length === 1 ? before : UPRIGHT;
  askedFor[who] = time;
  tileThen[who] = way[placeOn(who, time)] as number;
  goesThen[who] = goes ? 1 : 0;
  bodyThen[who] =
    body < KNEELING && down[who] === 1 && !goes && time >= lowFrom(who, doing, kneelTime) ? KNEELING : body;
}

function tileOf(who: number, time: number, rules: Sim['rules']): number {
  if (askedFor[who] !== time) {
    askFor(who, time, rules);
  }
  return tileThen[who] as number;
}

/** The body that somebody has at a time. */
function bodyOf(who: number, time: number, rules: Sim['rules']): number {
  if (askedFor[who] !== time) {
    askFor(who, time, rules);
  }
  return bodyThen[who] as number;
}

function isGoing(who: number, time: number, rules: Sim['rules']): boolean {
  if (askedFor[who] !== time) {
    askFor(who, time, rules);
  }
  return goesThen[who] === 1;
}

/** When the Tile or the body of somebody changes next after a time, as far as it is settled. */
function changesAfter(who: number, time: number, { kneelTime }: Sim['rules']): number {
  const doing = doings[who] as Doing;
  const { leaves, settled, times, way } = doing;
  let least = settled > time ? settled : Infinity;
  if (way.length > 1) {
    if (leaves > time) {
      least = Math.min(least, leaves);
    }
    const place = placeOn(who, time) + 1;
    if (place < way.length) {
      least = Math.min(least, times[place] as number);
    }
  }
  if (down[who] === 1) {
    const low = lowFrom(who, doing, kneelTime);
    if (low > time) {
      least = Math.min(least, low);
    }
  }
  return least;
}

/** For how long one of the others who stands in the way is taken to stay there, in Ticks. */
const IN_THE_WAY = 200;

/** How one shoots at another at a time, best or by one Shot type; null where they cannot. */
function volleyAt(
  forecast: Forecast,
  shooter: number,
  target: number,
  time: number,
  only: number,
): Volley | null {
  const { rules, ground } = forecast.picture;
  const from = tileOf(shooter, time, rules);
  const to = tileOf(target, time, rules);
  const fromBody = bodyThen[shooter] as number;
  const toBody = bodyThen[target] as number;
  // What is really seen takes long to tell, so it is asked only where neither of the two is on their way.
  const isExact = goesThen[shooter] === 0 && goesThen[target] === 0;
  const isSoon = time < IN_THE_WAY;
  const pair = shooter * FIGHTERS + target;
  const asks =
    (((from * 10 + fromBody) * ground.size + to) * 10 + toBody) * 64 +
    4 * (only + 1) +
    (isExact ? 1 : 0) +
    (isSoon ? 2 : 0);
  if (askedOn[pair] !== asks) {
    askedOn[pair] = asks;
    volleyThen[pair] = volleyOn(forecast, shooter, from, fromBody, target, to, toBody, isExact, only, isSoon);
  }
  return volleyThen[pair] as Volley | null;
}

/** The same from a Tile with a body at one on another Tile with a body. */
function volleyOn(
  { picture, fighters, volleys, bars }: Forecast,
  shooter: number,
  from: number,
  fromBody: number,
  target: number,
  to: number,
  toBody: number,
  isExact: boolean,
  only: number,
  isSoon: boolean,
): Volley | null {
  if (from === to) {
    return null;
  }
  const { ground } = picture;
  const barred = shooter === 0 && only < 0 && isSoon ? bars(from, fromBody, target) : null;
  const key =
    ((((shooter * 10 + fromBody) * ground.size + from) * 10 + toBody) * ground.size + to) * 48 +
    4 * (only + 1) +
    (barred === null ? 0 : 2) +
    (isExact ? 1 : 0);
  const known = volleys.get(key);
  if (known !== undefined) {
    return known;
  }
  const by = fighters[shooter] as Fighter;
  const { strikes } = by.plans;
  if (strikes !== null) {
    const blow = strikingTiles(ground, to).includes(from)
      ? blowOf(picture, by, fighters[target] as Fighter, strikes)
      : null;
    volleys.set(key, blow);
    return blow;
  }
  const fixed = by.own ? 'target' : 'shooter';
  let estimate = estimateOf(ground, from, fromBody, to, toBody, fixed, by.range);
  let low = estimate.shown <= COVERED ? LOW_COVERED : LOW_OPEN;
  if (isExact) {
    const hasHip = haveHipShot(by.plans.standing);
    estimate = seenEstimateOf(ground, from, fromBody, to, toBody, fixed, by.range, hasHip);
    if (estimate.shown > 0) {
      low = Math.min(1, seenShare(ground, from, fromBody, to, LYING_LOW) / estimate.shown);
    }
  }
  const { width } = ground;
  const volley = formVolley(
    picture,
    by,
    fighters[target] as Fighter,
    estimate,
    fromBody >= KNEELING ? by.plans.kneeling : by.plans.standing,
    hypot((from % width) - (to % width), Math.floor(from / width) - Math.floor(to / width)),
    only,
    low,
    barred,
  );
  volleys.set(key, volley);
  return volley;
}

/** Since when an opponent has had somebody in sight without a break, as they go on their way. */
function seenSince({ picture, fighters }: Forecast, watcher: number, who: number, time: number): number {
  const { way, times } = doings[who] as Doing;
  const { range } = fighters[watcher] as Fighter;
  const at = tileOf(watcher, time, picture.rules);
  let place = placeOn(who, time);
  while (
    place > 0 &&
    estimateOf(picture.ground, at, UPRIGHT, way[place - 1] as number, UPRIGHT, 'shooter', range).shown > 0
  ) {
    place -= 1;
  }
  return times[place] as number;
}

/**
 * TAI, Forecast: what comes of what the Combatant whose Forecast it is does, `mine`. At whom an opponent shoots nobody can
 * tell for sure, nor whether shots keep that one down, and much depends on both. So it is played ahead three times: so that
 * the opponents rather shoot at the others, so that they rather shoot at that Combatant, and so that they mind the shots at
 * them less besides.
 */
export function foresee(forecast: Forecast, mine: Doing): Foreseen {
  const { minded, presses, worse, luckless } = LOOK_AHEAD;
  return weighedOf(
    [
      playAhead(forecast, mine, 1 / minded, 1),
      playAhead(forecast, mine, minded, 1),
      playAhead(forecast, mine, minded, presses),
    ],
    [1 - worse, worse - luckless, luckless],
  );
}

function weighedOf(courses: readonly Foreseen[], shares: readonly number[]): Foreseen {
  const sum = (of: (course: Foreseen) => number): number =>
    courses.reduce((all, course, place) => all + (shares[place] as number) * of(course), 0);
  const goes = sum((course) => course.goes);
  return {
    worth: sum((course) => course.worth),
    lives: sum((course) => course.lives),
    holds: sum((course) => course.holds),
    goes,
    goesAt: goes === 0 ? 0 : sum((course) => course.goes * course.goesAt) / goes,
  };
}

/**
 * The same by one of these courses of events: how much more the opponents are drawn to that Combatant than to others, and
 * what of the Composure damage counts that the shots of the side do.
 */
function playAhead(forecast: Forecast, mine: Doing, minded: number, presses: number): Foreseen {
  const { holdsFor, tail, keptDown } = LOOK_AHEAD;
  const { picture, fighters, horizon } = forecast;
  const { rules, strain } = picture;
  const count = fighters.length;
  const fade = fadeOf(picture);
  const nervous = nervesOf(picture);
  const inTheOpen = tableInTheOpen(UPRIGHT);
  let worth = 0;
  let goesAt = -1;
  if (askedOf !== forecast) {
    askedOf = forecast;
    askedOn.fill(-1);
    askedPast.fill(-1);
  }

  /**
   * The Tile or the body of somebody changes otherwise than was settled, at a time at which `by` does something: whoever of
   * the other side looks in vain, and that one, look again as soon as they would have looked the next time.
   */
  const stir = (who: number, time: number, by: number): void => {
    askedFor[who] = -1;
    const { own } = fighters[who] as Fighter;
    for (let other = 0; other < count; other += 1) {
      const since = looksSince[other] as number;
      if (since < 0 || (other !== who && (fighters[other] as Fighter).own === own)) {
        continue;
      }
      let at = since + LOOK * Math.ceil((time - since) / LOOK);
      if (at === since || (at === time && other < by)) {
        at += LOOK;
      }
      if (at < (next[other] as number)) {
        next[other] = at;
      }
    }
  };
  /** When somebody who has looked in vain looks again: the first time at which anybody may have come into view. */
  const looksNext = (who: number, time: number): number => {
    const { own } = fighters[who] as Fighter;
    let least = who === 0 && time < IN_THE_WAY ? IN_THE_WAY : Infinity;
    for (let at = 0; at < count; at += 1) {
      if (at === who || ((fighters[at] as Fighter).own !== own && (lives[at] as number) > OUT)) {
        least = Math.min(least, changesAfter(at, time, rules));
      }
    }
    return least === Infinity ? Infinity : time + LOOK * Math.ceil((least - time) / LOOK);
  };

  /** What the Magazine of somebody of the side holds, and their rounds besides, as they are now. */
  const load = (who: number): void => {
    const { magazine, spareRounds } = (fighters[who] as Fighter).unit.c;
    holds[who] = magazine;
    spares[who] = spareRounds ?? Infinity;
  };
  /** Fills the Magazine of somebody of the side as far as their rounds go; gives how long a Reload of an empty one takes. */
  const reload = (who: number): number => {
    const { handling } = (fighters[who] as Fighter).unit.c;
    const spare = spares[who] as number;
    const adds = Math.min(handling.magazine - (holds[who] as number), spare);
    holds[who] = (holds[who] as number) + adds;
    spares[who] = spare - adds;
    return reloadTime(handling, 0, 0, spare === Infinity ? null : spare);
  };
  const start = (who: number, doing: Doing, from: number): void => {
    doings[who] = doing;
    placesOn[who] = 0;
    looksSince[who] = -1;
    carries[who] = doing.carry;
    begun[who] = doing.begun;
    shotsLeft[who] = doing.shots;
    plansOn[who] = doing.plan;
    aims[who] = doing.target;
    fireOn[who] = doing.fire;
    if (doing.refills) {
      reload(who);
    }
    const isDown = down[who] === 1;
    isFiring[who] = doing.fires >= 0 && !isDown ? 1 : 0;
    next[who] =
      isFiring[who] === 1
        ? doing.fires
        : doing.clear > 0 && (doing.shots === 0 || isDown)
          ? from + TICK
          : Math.max(from, doing.free, isDown ? (wakes[who] as number) : 0);
  };
  for (let who = 0; who < count; who += 1) {
    const { unit, doing, own } = fighters[who] as Fighter;
    const { c } = unit;
    const is = own ? pressedShare(unit) : guessedPress(picture, unit);
    taken[who] = 0;
    lives[who] = 1;
    pressed[who] = is;
    pressedAt[who] = 0;
    down[who] = c.ducking ? 1 : 0;
    wentDown[who] = 0;
    wakes[who] = c.ducking ? fadesIn(picture, is) : 0;
    load(who);
    wasEmpty[who] = 0;
    took[who] = -1;
    askedFor[who] = -1;
    start(who, who === 0 ? mine : doing, 0);
  }

  /**
   * How an opponent could shoot at somebody once they lean out or stand up where they are, and with which body; null where
   * they could not.
   */
  const volleyPast = (who: number, at: number, time: number): Past | null => {
    if (isGoing(who, time, rules)) {
      return null;
    }
    const { ground } = picture;
    const from = tileOf(who, time, rules);
    const to = tileOf(at, time, rules);
    const here = bodyThen[who] as number;
    const theirs = bodyThen[at] as number;
    const isExact = goesThen[at] === 0;
    const pair = who * FIGHTERS + at;
    const asks = (((from * 10 + here) * ground.size + to) * 10 + theirs) * 2 + (isExact ? 1 : 0);
    if (askedPast[pair] !== asks) {
      let best: Past | null = null;
      for (const body of posturesAt(ground, from)) {
        if (body === here || body === KNEELING) {
          continue;
        }
        const volley = volleyOn(forecast, who, from, body, at, to, theirs, isExact, -1, false);
        if (volley !== null && (best === null || volley.rate > best.volley.rate)) {
          best = { volley, body };
        }
      }
      askedPast[pair] = asks;
      pastThen[pair] = best;
    }
    return pastThen[pair] as Past | null;
  };

  /**
   * How surely a shot of an opponent at another of the side hits the Combatant whose Forecast it is, as a share of how
   * surely one at them would.
   */
  const strays = (who: number, target: number, time: number): number => {
    const { width } = picture.ground;
    const from = tileOf(who, time, rules);
    const x = from % width;
    const y = Math.floor(from / width);
    const to = tileOf(target, time, rules);
    const dx = (to % width) - x;
    const dy = Math.floor(to / width) - y;
    const at = tileOf(0, time, rules);
    const ax = (at % width) - x;
    const ay = Math.floor(at / width) - y;
    const length = hypot(dx, dy);
    const along = (ax * dx + ay * dy) / length;
    if (along <= 0.5 || along >= length + PAST) {
      return 0;
    }
    const share = strayShare((ax * dy - ay * dx) / length, along);
    return (along > length ? MISSES : 1) * (bodyOf(0, time, rules) >= KNEELING ? 0.5 : 1) * share;
  };

  const pressedNow = (who: number, time: number): number =>
    Math.max(0, (pressed[who] as number) - fade * (time - (pressedAt[who] as number)));
  /** Who does something now. */
  let acts = 0;
  /** Whether somebody is Ducking at a time; whoever was so until then has looked out again. */
  const isDown = (who: number, time: number): boolean => {
    if (down[who] === 1 && time >= (wakes[who] as number)) {
      if (!(fighters[who] as Fighter).own && !isGoing(who, time, rules)) {
        took[who] = KNEELING;
      }
      down[who] = 0;
      stir(who, time, acts);
      worth +=
        ((fighters[who] as Fighter).pins * ((wakes[who] as number) - (wentDown[who] as number))) / horizon;
    }
    return down[who] === 1;
  };
  const harm = (who: number, does: number, time: number): void => {
    const { tough, worth: counts } = fighters[who] as Fighter;
    const was = worthAfter((taken[who] as number) / tough, lives[who] as number);
    taken[who] = (taken[who] as number) + does;
    const share = taken[who] / tough;
    lives[who] = livesAfter(share);
    worth += (counts * holdsFor * (worthAfter(share, lives[who]) - was)) / (holdsFor + time);
  };
  const press = (who: number, adds: number, time: number): void => {
    const wasDown = isDown(who, time);
    const is = Math.min(
      PRESSED_MOST,
      pressedNow(who, time) + (wasDown ? (adds * strain.duckingComposureShare) / 100 : adds),
    );
    pressed[who] = is;
    pressedAt[who] = time;
    if (wasDown || is >= 1) {
      looksSince[who] = -1;
      if (!wasDown) {
        down[who] = 1;
        wentDown[who] = time;
        isFiring[who] = 0;
        fireOn[who] = 0;
        stir(who, time, acts);
      }
      wakes[who] = time + fadesIn(picture, is);
      const { free, clear } = doings[who] as Doing;
      next[who] = clear > 0 ? time + LOOKS_AGAIN : Math.max(wakes[who], free);
    }
  };
  /** Whether none of those who have the way of somebody in sight could shoot for as long as that needs. */
  const isClear = ({ watched, clear }: Doing, time: number): boolean =>
    watched.every(
      (at) => (lives[at] as number) <= OUT || (isDown(at, time) && (wakes[at] as number) >= time + clear),
    );

  /** Somebody looks at whom they shoot, and aims. */
  const choose = (who: number, time: number): void => {
    const doing = doings[who] as Doing;
    const { own, reacts, notices, noticed, awaits, unit, plans } = fighters[who] as Fighter;
    looksSince[who] = -1;
    if (doing.then !== null && doing.clear > 0 && ((shotsLeft[who] as number) <= 0 || isDown(who, time))) {
      if (isClear(doing, time)) {
        if (doing.refills && time < doing.free) {
          load(who);
        }
        goesAt = time;
        start(who, shifted(doing.then, time), time);
        stir(who, time, who);
        return;
      }
      const rests = isDown(who, time) ? (wakes[who] as number) : doing.free;
      if (rests > time) {
        next[who] = Math.min(rests, time + LOOKS_AGAIN);
        return;
      }
    }
    if (isDown(who, time)) {
      next[who] = wakes[who] as number;
      return;
    }
    if (own && plans.strikes === null && (holds[who] as number) <= 0) {
      wasEmpty[who] = 1;
      const takes = reload(who);
      // Whoever has no round left does nothing more that a Forecast tells.
      next[who] = (holds[who] as number) > 0 ? time + takes : Infinity;
      return;
    }
    const was = aims[who] as number;
    let best = -1;
    let volley: Volley | null = null;
    let body = -1;
    if ((shotsLeft[who] as number) > 0 && doing.target >= 0 && (lives[doing.target] as number) > OUT) {
      volley = volleyAt(forecast, who, doing.target, time, doing.plan);
      best = volley === null ? -1 : doing.target;
    }
    if (volley === null) {
      shotAt.fill(0);
      for (let other = 0; other < count; other += 1) {
        const at = aims[other] as number;
        if (
          other !== who &&
          at >= 0 &&
          (fighters[other] as Fighter).own === own &&
          (lives[other] as number) > OUT &&
          down[other] === 0
        ) {
          shotAt[at] = (shotAt[at] as number) + 1;
        }
      }
    }
    // An opponent who has nobody in view leans out or stands up where that brings somebody into view.
    for (const isPast of own ? [false] : [false, true]) {
      if (volley !== null) {
        break;
      }
      let most = 0;
      for (let at = 0; at < count; at += 1) {
        const other = fighters[at] as Fighter;
        if (other.own === own || (lives[at] as number) <= OUT) {
          continue;
        }
        const past = isPast ? volleyPast(who, at, time) : null;
        const could = isPast ? (past?.volley ?? null) : volleyAt(forecast, who, at, time, -1);
        if (could === null) {
          continue;
        }
        // In a fight hardly anybody shoots at the one who is the easiest to hit only for that, so the shots of a side go to
        // all whom it has in view, though more of them to that one.
        let draws =
          (Math.sqrt(could.rate) / (1 + (shotAt[at] as number))) *
          (lives[at] as number) *
          other.counts *
          (was === at ? LOOK_AHEAD.keeps : 1) *
          (at === 0 && !own ? minded : 1);
        if (isDown(at, time)) {
          // Of those who keep their heads down the one counts the most who is about to look out again.
          draws *= LOW_DRAWS * (1 + Math.max(0, 1 - ((wakes[at] as number) - time) / 200));
        }
        if (draws > most) {
          most = draws;
          volley = could;
          best = at;
          body = past?.body ?? -1;
        }
      }
    }
    if (volley === null) {
      aims[who] = -1;
      if (doing.then !== null && doing.clear > 0) {
        next[who] = time + LOOK;
      } else {
        looksSince[who] = time;
        next[who] = looksNext(who, time);
      }
      return;
    }
    if (!own && best === 0 && minded > 1 && tileOf(0, time, rules) === awaits && placeOn(0, time) > 0) {
      // They have been aiming at that Tile all the time.
      begun[who] = 0;
      carries[who] = volley.fromHip ? 'atHip' : 'raised';
      aims[who] = best;
      plansOn[who] = volley.plan;
      fireOn[who] = 0;
      isFiring[who] = 1;
      next[who] = time + TICK;
      return;
    }
    let starts = time;
    if (!own) {
      // Whoever comes into view is noticed after a while; whoever was there before is noticed already.
      const since = seenSince(forecast, who, best, time);
      const takes = since > 0 ? (best === 0 ? notices : reacts) : best === 0 ? noticed : 0;
      starts = Math.max(time, since + takes);
    }
    if (body >= 0) {
      starts += bodyTime(picture, bodyOf(who, time, rules), body);
      took[who] = body;
      stir(who, time, who);
    }
    const carry: WeaponCarry = volley.strikes
      ? (carries[who] as WeaponCarry)
      : volley.fromHip
        ? 'atHip'
        : 'raised';
    const brings =
      carryTime(rules, unit.c.handling, carries[who] as WeaponCarry, carry) - (begun[who] as number);
    if ((shotsLeft[who] as number) <= 0 && isDown(best, time) && volley.low < LOW_WAITS) {
      // Nobody shoots at a head behind cover, but just before it comes up again.
      const press = (wakes[best] as number) - brings - volley.aim - IN_TIME;
      if (press > time) {
        next[who] = Math.min(press, time + LOOKS_AGAIN);
        return;
      }
    }
    begun[who] = 0;
    carries[who] = carry;
    aims[who] = best;
    plansOn[who] = volley.plan;
    fireOn[who] = 0;
    isFiring[who] = 1;
    next[who] = starts + brings + volley.aim + TICK;
  };

  /** Somebody makes a Fire. */
  const shoot = (who: number, time: number): void => {
    const by = fighters[who] as Fighter;
    const doing = doings[who] as Doing;
    const target = aims[who] as number;
    const volley =
      (lives[target] as number) <= OUT ? null : volleyAt(forecast, who, target, time, plansOn[who] as number);
    const fire = fireOn[who] as number;
    if (volley === null || fire >= volley.harms.length) {
      isFiring[who] = 0;
      next[who] = time + TICK;
      return;
    }
    const strength = (lives[who] as number) * by.counts;
    let does = (volley.harms[fire] as number) * strength;
    const wider =
      (nervous[Math.round(100 * Math.min(1, pressedNow(who, time)))] as number) +
      unsteadyBy(rules, doing.stepType, time - doing.stepped);
    let steady = 1;
    if (wider > 0 && !volley.strikes) {
      const place = volley.places[fire] as number;
      steady = openChance(inTheOpen, place + wider) / Math.max(1, openChance(inTheOpen, place));
      does *= steady;
    }
    if (!by.own && target !== 0 && !volley.strikes && (lives[0] as number) > OUT) {
      const share = strays(who, target, time);
      const past = share < 0.05 ? null : volleyAt(forecast, who, 0, time, plansOn[who] as number);
      if (past !== null) {
        harm(0, (past.harms[fire] as number) * strength * steady * share, time);
        press(0, (past.presses[fire] as number) * strength * share, time);
      }
    }
    if (!isGoing(target, time, rules) && isDown(target, time) && bodyOf(target, time, rules) >= KNEELING) {
      does *= volley.low;
    }
    harm(target, does, time);
    press(target, (volley.presses[fire] as number) * strength * (by.own ? presses : 1), time);
    holds[who] = Math.max(0, (holds[who] as number) - 1);
    if (fire + 1 < volley.harms.length && (!by.own || holds[who] > 0)) {
      fireOn[who] = fire + 1;
      next[who] = time + volley.interval;
      return;
    }
    fireOn[who] = 0;
    isFiring[who] = 0;
    shotsLeft[who] = (shotsLeft[who] as number) - 1;
    let until = time + volley.recover;
    if (shotsLeft[who] <= 0 && doing.then !== null && doing.clear === 0) {
      start(who, shifted(doing.then, until), until);
      stir(who, time, who);
      return;
    }
    if (by.own && !volley.strikes && holds[who] <= 0) {
      until += reload(who);
      wasEmpty[who] = 1;
    }
    next[who] = until;
  };

  for (;;) {
    let who = 0;
    let time = next[0] as number;
    for (let other = 1; other < count; other += 1) {
      if ((next[other] as number) < time) {
        time = next[other] as number;
        who = other;
      }
    }
    if (time >= horizon) {
      break;
    }
    acts = who;
    if ((lives[who] as number) <= OUT) {
      next[who] = Infinity;
    } else if (isFiring[who] === 1) {
      shoot(who, time);
    } else {
      choose(who, time);
    }
  }

  // What comes after that: each opponent who is up shoots at the one to whom they can do the most, most likely.
  let later = 0;
  const lowNow = isDown(0, horizon);
  for (let who = 1; who < count; who += 1) {
    const by = fighters[who] as Fighter;
    if (by.own) {
      continue;
    }
    const keepsDown = isDown(who, horizon);
    if (keepsDown) {
      worth += (by.pins * (horizon - (wentDown[who] as number))) / horizon;
    }
    const direct = volleyAt(forecast, who, 0, horizon, -1);
    const volley = direct ?? volleyPast(who, 0, horizon)?.volley ?? null;
    if (volley === null || (lives[who] as number) <= OUT) {
      continue;
    }
    let all = 0;
    for (let at = 0; at < count; at += 1) {
      if ((fighters[at] as Fighter).own && (lives[at] as number) > OUT) {
        const rate = at === 0 ? volley.rate : (volleyAt(forecast, who, at, horizon, -1)?.rate ?? 0);
        all += Math.sqrt(rate);
      }
    }
    if (all === 0) {
      continue;
    }
    const up =
      (direct === null ? WEIGHTS.shifts : 1) *
      (keepsDown ? keptDown * Math.max(0, 1 - ((wakes[who] as number) - horizon) / tail) : 1);
    later +=
      (Math.sqrt(volley.rate) / all) *
      volley.rate *
      tail *
      up *
      (lives[who] as number) *
      by.counts *
      (lowNow ? volley.low : 1);
  }
  if (later > 0) {
    harm(0, later, horizon);
  }
  return {
    worth,
    lives: lives[0] as number,
    holds: wasEmpty[0] === 1 ? 0 : (holds[0] as number),
    goes: goesAt < 0 ? 0 : 1,
    goesAt: Math.max(0, goesAt),
  };
}

/** The same, but so much later. */
export function shifted(doing: Doing, by: number): Doing {
  return {
    ...doing,
    times: doing.times.map((time, place) => (place === 0 ? 0 : time + by)),
    leaves: doing.leaves + by,
    settled: doing.settled + by,
    free: doing.free + by,
    fires: doing.fires < 0 ? -1 : doing.fires + by,
    stepped: doing.way.length > 1 ? doing.stepped + by : doing.stepped,
  };
}
