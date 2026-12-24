/**
 * TAI, Side turns: what the Tactical AI does with a Side turn. It settles one Tactical order at a time, each by what the
 * ones before it really came to: whoever does best to shoot, strike, or send an Explosive from where it stands does so
 * at once and is asked again, and only then the others go, those nearest to the opponents first. So a shot never waits
 * for a long walk, and whoever goes knows who still stands and who has spent its Time left on Reaction shots.
 *
 * For one Combatant it weighs every Tile that its Time left reaches with every body that it may have there: what its
 * shots from there come to, where it is once they are made, i.e. there or a Step back behind cover, what the Reaction
 * shots on the way cost it, what the opponents may do to it in their next Side turn, and how much nearer it is then to
 * where it fights best (`turn-weigh.ts`). It carries out the first Tactical order of the best of these and then weighs
 * again.
 */
import { estimateOf, openChance, seenEstimateOf, type Estimate } from './estimate.ts';
import { FACINGS, facingNearest, type Facing } from './geometry.ts';
import { POSTURES, hasSight, postureIndex, stepTimeAt, tileAt, waysFrom, type Ground } from './ground.ts';
import type { Side } from './map.ts';
import { goalTile } from './plan-goal.ts';
import { Openness, SafeWays, closeness, openRatesOf, watchedGround } from './plan-ground.ts';
import { apartOf, isFresh, isInFight, isLookedFor, posturesAt, type Apart } from './planner.ts';
import { keepSearch } from './search.ts';
import { TIME_UNIT, type ShotType } from './shots.ts';
import { stepTimesOf } from './strain.ts';
import { bestExplosiveOf, bestStrikeOf, plansOf, shotChoices, type ShotPlan } from './tactical-ai.ts';
import {
  isSpotted,
  lineOfFire,
  pictureOf,
  postureOf,
  tilesInUse,
  type Sim,
  type Unit,
} from './tactical-sim.ts';
import {
  isDucking,
  type FireTeam,
  type PlanKind,
  type TacticalOrderRequest,
  type TacticalPlan,
  type Task,
} from './tactical-state.ts';
import { carryOut, timeLeftOf } from './turn-actions.ts';
import { freeFrom, madeSince, show, type Turns } from './turn-changes.ts';
import {
  TURN_AI,
  drawToFight,
  reactionAt,
  reactionCost,
  threatAt,
  toughnessOf,
  turnFoesOf,
  worthOf,
  type Draw,
  type TurnFoe,
} from './turn-weigh.ts';

const UPRIGHT = 0;
const KNEELING = 5;
/** How many opponents are weighed one by one, i.e. the nearest, and how far off one may be, in Tiles. */
const FOES = 14;
const FAR = 46;
/** How near a known opponent draws a Fire team into the fight, in Tiles. */
const FIGHTS = 24;
/** How many of the best shots are weighed again by what a Combatant really sees. */
const LOOKED_AT = 8;
/** How many Tiles are weighed as places to go to: about as many as a Side turn of Sprint steps reaches. */
const TILES = 1000;
/** What of its shots a Combatant hits with after a Step, and after a Sprint step, for the first of them. */
const UNSTEADY = 0.85;
const OUT_OF_BREATH = 0.7;

/** What a Combatant does with its Time left, as far as it is weighed: where it goes, and what it does there. */
interface Play {
  readonly worth: number;
  readonly tile: number;
  /** The body it has there to shoot, or where it does not shoot, to rest. */
  readonly posture: number;
  /** Whom it shoots at from there, and how; null where it does not. */
  readonly foe: TurnFoe | null;
  readonly shotType: ShotType | null;
  /** A Strike or a Use explosive from where it stands. */
  readonly order: TacticalOrderRequest | null;
}

/** Lists for Combat maps of one size, filled anew for each Combatant. */
interface Lists {
  readonly size: number;
  readonly ways: SafeWays;
  readonly open: Openness;
  /**
   * For each Tile reached: the time it is there, whether only Sprint steps get there in time, the time by Standard steps
   * alone, its place, and the harm of the Reaction shots on the way.
   */
  readonly time: Int32Array;
  readonly runs: Uint8Array;
  readonly walked: Int32Array;
  readonly nth: Int32Array;
  readonly hurt: Float64Array;
  /** What it comes to that a Combatant rests on a Tile, by `2 × tile` and one more for a Kneeling one. */
  readonly stamp: Int32Array;
  readonly harm: Float64Array;
  readonly other: Float64Array;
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
      nth: new Int32Array(size),
      hurt: new Float64Array(size),
      stamp: new Int32Array(2 * size),
      harm: new Float64Array(2 * size),
      other: new Float64Array(2 * size),
      now: 0,
    };
  }
  lists.now += 1;
  return lists;
}

const ownOf = (sim: Sim, side: Side): Unit[] => sim.units.filter((unit) => unit.able && unit.c.side === side);

/** The opponents that a side knows of or looks for, the one on the Search Tile among them. */
const foesOf = (picture: Sim, side: Side): Unit[] =>
  picture.units.filter((unit) => unit.able && unit.c.side !== side);

const squareOf = (a: Unit, b: Unit): number =>
  (a.c.tile.x - b.c.tile.x) ** 2 + (a.c.tile.y - b.c.tile.y) ** 2;

/** What the fall of one of the side counts for: less and less while nobody is harmed, so that a side comes on in the end. */
function cautionOf(turns: Turns): number {
  const { sim, side, quiet } = turns;
  const begins = side === 'agents' && sim.shots === 0 ? TURN_AI.begins : 1;
  const long = Math.max(0, quiet - TURN_AI.patience);
  return TURN_AI.caution * begins * Math.max(TURN_AI.boldest, TURN_AI.bolder ** long);
}

/** TAI, Goal Tiles: at the start of a Side turn, what each Fire team of the side is to do, and where it goes. */
function settleFireTeams(turns: Turns): void {
  const { sim, side } = turns;
  const tactician = sim.tacticians[side];
  if (tactician.tokensBack.some((at) => at <= sim.time)) {
    tactician.tokensBack = tactician.tokensBack.filter((at) => at > sim.time);
  }
  const own = ownOf(sim, side);
  keepSearch(sim, side, own);
  const picture = pictureOf(sim, side);
  const foes = foesOf(picture, side);
  const known = foes.filter((foe) => !isLookedFor(picture, foe));
  const teams = new Map<FireTeam, Unit[]>();
  for (const unit of own) {
    teams.set(unit.c.fireTeam, [...(teams.get(unit.c.fireTeam) ?? []), unit]);
  }
  tactician.plans = tactician.plans.filter((plan) => teams.has(plan.fireTeam));
  for (const [fireTeam, team] of [...teams].sort(([a], [b]) => a - b)) {
    const was = tactician.plans.find((plan) => plan.fireTeam === fireTeam);
    let kind: PlanKind = 'attack';
    let goal: number | null = null;
    if (team.every(({ c }) => c.stance === 'fallBack')) {
      kind = 'fallBack';
    } else if (known.length === 0) {
      kind = 'search';
    } else if (
      !isInFight(picture, team, known) &&
      !team.some((unit) => known.some((foe) => squareOf(unit, foe) <= FIGHTS ** 2))
    ) {
      kind = 'moveUp';
    }
    if ((kind === 'search' && foes.length > 0) || kind === 'moveUp') {
      const { harm } = watchedGround(picture, []);
      goal = goalTile({
        sim: picture,
        side,
        fireTeam,
        own: team,
        foes: kind === 'search' ? foes : known,
        searching: kind === 'search',
        was: was?.goal ?? null,
        harm,
        quiet: 20,
      });
      if (goal === null && kind === 'search') {
        goal = nearestTo(team, foes).at;
      }
    }
    const plan: TacticalPlan = {
      fireTeam,
      kind: kind === 'moveUp' && goal === null ? 'attack' : kind,
      timing: 'alone',
      goal,
      made: sim.time,
      looked: sim.time,
      due: sim.time,
      value: 0,
      went: null,
      since: null,
      engaged: 0,
      against: [],
      jobs: [],
    };
    tactician.plans = [...tactician.plans.filter((each) => each.fireTeam !== fireTeam), plan].sort(
      (a, b) => a.fireTeam - b.fireTeam,
    );
  }
}

/** Of some opponents the one nearest to some Combatants. */
function nearestTo(own: readonly Unit[], foes: readonly Unit[]): Unit {
  let nearest = foes[0] as Unit;
  let least = Infinity;
  for (const foe of foes) {
    for (const unit of own) {
      const square = squareOf(unit, foe);
      if (square < least) {
        least = square;
        nearest = foe;
      }
    }
  }
  return nearest;
}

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

/** How many Rotations bring what lies at `dx` and `dy` in front of a Combatant with a Facing. */
function turnsToward(facing: Facing, dx: number, dy: number): number {
  const apart = (FACINGS.indexOf(facingNearest(dx, dy)) - FACINGS.indexOf(facing) + 8) % 8;
  return Math.max(0, Math.min(apart, 8 - apart) - 1);
}

/** The Facing that a Combatant has once it has turned toward what lies at `dx` and `dy` as far as it must. */
function facingToward(facing: Facing, dx: number, dy: number): Facing {
  return turnsToward(facing, dx, dy) === 0 ? facing : facingNearest(dx, dy);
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

/** What weighing the plays of one Combatant reads. */
interface Weighing {
  readonly turns: Turns;
  readonly picture: Sim;
  readonly unit: Unit;
  readonly left: number;
  readonly foes: readonly TurnFoe[];
  readonly caution: number;
  readonly tough: number;
  /** For each opponent: the squares of the harm it may do to each of the others of the side, added up. */
  readonly shared: Float64Array;
  readonly draw: (tile: number) => number;
  readonly apart: Apart | null;
  readonly others: readonly Unit[];
  readonly closed: Uint8Array;
  readonly lists: Lists;
  /** What Time left is worth here once it is no longer spent, up to `reserve`: a Reaction shot and a Rotation. */
  readonly reserve: number;
  readonly watch: number;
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
    beside += closeness((other.c.tile.x - x) ** 2 + (other.c.tile.y - y) ** 2, TURN_AI.apart);
  }
  let worth =
    TURN_AI.ahead * weighing.draw(tile) - TURN_AI.beside * beside - TURN_AI.open * kept.open.at(tile);
  if (picture.flames[tile] === 1) {
    worth -= ((rules.sideTurnTime / rules.burnInterval) * rules.burnDamage * 100) / weighing.tough;
  }
  if (apart !== null) {
    // Stances that say where: it goes there first of all.
    const off = apart(tile, tile === unit.at);
    worth -= off === 0 ? 0 : 1 + 0.05 * Math.sqrt(off);
  }
  kept.other[place] = worth;
  return place;
}

/** The harm that the opponents are taken to do in their next Side turn to the Combatant on a Tile with a body. */
function harmOn({ picture, foes, shared }: Weighing, tile: number, posture: number): number {
  const time = picture.rules.sideTurnTime;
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
 * The most that it is worth to rest from a Tile and a body with some Time left: as it is, behind its corner again,
 * Kneeling, or a Step away. `harm` is what it takes besides, and `out` how likely the opponent `foe` is out by then.
 */
function bestRest(
  weighing: Weighing,
  tile: number,
  posture: number,
  left: number,
  harm: number,
  foe: TurnFoe | null,
  out: number,
): number {
  const { picture, caution, tough, closed, lists: kept, foes, shared } = weighing;
  const { ground, rules } = picture;
  const { leanTime, kneelTime, standUpTime } = rules;
  let most = -Infinity;
  const weigh = (at: number, kneeling: boolean, time: number, extra = 0): void => {
    if (time > left) {
      return;
    }
    const place = restOn(weighing, at, kneeling);
    let takes = kept.harm[place] as number;
    if (foe !== null && out > 0 && takes > 0) {
      const its =
        threatAt(ground, rules.sideTurnTime, foe, at, kneeling ? KNEELING : UPRIGHT) * foe.certainty;
      if (its > 0) {
        takes -= (out * its * its * its) / (its * its + (shared[foes.indexOf(foe)] as number));
      }
    }
    const worth =
      (kept.other[place] as number) -
      caution * worthOf((Math.max(0, takes) + harm) / tough) +
      watchWorth(weighing, left - time) -
      extra;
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
    const takes = harmOn(weighing, tile, posture);
    most =
      (kept.other[place] as number) - caution * worthOf((takes + harm) / tough) + watchWorth(weighing, left);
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

/** What one shot of each Shot type does by an estimate, in hundredths of health. */
function harmsOf(plans: readonly ShotPlan[], damage: number, { table, length, shown }: Estimate): number[] {
  return plans.map(({ places }) => {
    let hits = 0;
    for (let fire = 0; fire < places.length; fire += 1) {
      hits += openChance(table, (places[fire] as number) + length);
    }
    return (hits * shown * damage) / 1000;
  });
}

/**
 * The best that the Combatant does with shots at one opponent from a Tile with a body, where `harms` is what one shot of
 * each Shot type does and `left` the Time left once it is ready to shoot there.
 */
function bestShots(
  weighing: Weighing,
  tile: number,
  posture: number,
  foe: TurnFoe,
  harms: readonly number[],
  times: readonly number[],
  left: number,
  first: number,
  harm: number,
): { readonly worth: number; readonly shot: number } | null {
  const { picture, unit, foes } = weighing;
  const { reflexes } = unit.c.attributes;
  let best: { worth: number; shot: number } | null = null;
  // The Reaction shots that its shots draw.
  const answers: { readonly harm: number; readonly shots: number; readonly score: number }[] = [];
  for (const other of foes) {
    if (other.left > 0) {
      const takes = reactionAt(picture, other, tile, posture);
      if (takes > 0) {
        answers.push({
          harm: takes * other.certainty,
          shots: Math.floor(other.left / Math.max(reactionCost(picture.rules), other.least)),
          score: other.left * other.unit.c.attributes.reflexes,
        });
      }
    }
  }
  for (let shot = 0; shot < harms.length; shot += 1) {
    const time = times[shot] as number;
    const each = (harms[shot] as number) * TURN_AI.deals;
    if (each <= 0) {
      continue;
    }
    const most = Math.min(5, Math.floor(left / time));
    for (let shots = 1; shots <= most; shots += 1) {
      const rest = left - shots * time;
      const share = (each * (shots - 1 + first)) / foe.tough;
      const deals = foe.certainty * worthOf(share);
      const out = Math.max(
        0,
        (deals / foe.certainty - TURN_AI.hurt * Math.min(1, share)) / (1 - TURN_AI.hurt),
      );
      let taken = harm;
      for (const answer of answers) {
        if (answer.score > (left - time) * reflexes) {
          taken += answer.harm * Math.min(answer.shots, shots);
        }
      }
      const worth = deals + bestRest(weighing, tile, posture, rest, taken, foe, out);
      if (best === null || worth > best.worth) {
        best = { worth, shot };
      }
    }
  }
  return best;
}

/** How long a Combatant that is Ducking waits until it raises its head. */
function duckingTime(sim: Sim, { c }: Unit): number {
  const { duckingEnd, suppressionFade } = sim.strain;
  return isDucking(c)
    ? Math.ceil(Math.max(0, c.suppressionHundredths - duckingEnd) / suppressionFade) * TIME_UNIT
    : 0;
}

/** The best play of a Combatant, and what it was weighed by. */
function bestPlay(turns: Turns, unit: Unit): { readonly play: Play; readonly weighing: Weighing } {
  const { sim, side } = turns;
  const picture = pictureOf(sim, side);
  const { ground, rules } = picture;
  const { size } = ground;
  const { c } = unit;
  const left = timeLeftOf(unit);
  const kept = listsFor(size);
  const caution = cautionOf(turns);
  const all = foesOf(picture, side);
  const near = all
    .filter((foe) => squareOf(unit, foe) <= FAR ** 2)
    .sort((a, b) => squareOf(unit, a) - squareOf(unit, b) || a.place - b.place)
    .slice(0, FOES);
  const foes = turnFoesOf(picture, near);
  const others = ownOf(sim, side).filter((other) => other !== unit);
  const shared = new Float64Array(foes.length);
  for (const other of others) {
    const posture = postureIndex(postureOf(other));
    foes.forEach((foe, k) => {
      const harm = threatAt(ground, rules.sideTurnTime, foe, other.at, posture) * foe.certainty;
      shared[k] = (shared[k] as number) + harm * harm;
    });
  }
  const { closed } = tilesInUse(picture, unit);
  const plan = sim.tacticians[side].plans.find((each) => each.fireTeam === c.fireTeam);
  const known = foes.filter(({ unit: foe }) => !isLookedFor(picture, foe));
  const middle = middleOf(known.length > 0 ? known.map((foe) => foe.unit) : all, unit);
  const apart = c.stance === 'advance' && c.stanceGiven === null ? null : apartOf(picture, unit, middle);
  const goal = plan?.goal ?? null;
  let look = middle;
  let draw: (tile: number) => number;
  if (goal !== null && known.every((foe) => squareOf(unit, foe.unit) > FIGHTS ** 2)) {
    const ways = waysFrom(ground, [goal]);
    look = tileAt(ground, goal);
    draw = (tile) => (-TURN_AI.way * Math.min(ways.at(tile), 100_000)) / rules.sideTurnTime;
  } else if (foes.length > 0) {
    const drawn: Draw = drawToFight(picture, unit, known.length > 0 ? known : foes, caution);
    draw = (tile) => drawn.worth[tile] as number;
  } else {
    draw = () => 0;
  }
  kept.open.toward(ground, Math.round(look.x), Math.round(look.y));
  const nearest = all.reduce((least, foe) => Math.min(least, squareOf(unit, foe)), Infinity);
  const weighing: Weighing = {
    turns,
    picture,
    unit,
    left,
    foes,
    caution,
    tough: toughnessOf(picture, unit),
    shared,
    draw,
    apart,
    others,
    closed,
    lists: kept,
    reserve: reactionCost(rules) + rules.rotationTime,
    watch: TURN_AI.watch * Math.max(0.2, Math.min(1, (36 - Math.sqrt(nearest)) / 12)),
  };
  reachOf(weighing);
  return { play: weighed(weighing, near), weighing };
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

/** Where a Combatant may go with its Time left, by ways that keep out of what those watch who can still react. */
function reachOf({ picture, unit, left, foes, closed, lists: kept }: Weighing): void {
  const { ground, rules } = picture;
  const { ways, time, runs, walked, nth, hurt } = kept;
  const { c } = unit;
  const steps = stepTimesOf(picture, unit, 'standard');
  const sprint = stepTimesOf(picture, unit, 'sprint');
  const fresh = isFresh(picture, unit) && !isDucking(c);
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
  const m = reacting.length;
  const reaction = reactionCost(rules);
  const used = new Uint8Array(m * ways.count);
  const run = new Int32Array(ways.count);
  time[unit.at] = 0;
  runs[unit.at] = 0;
  walked[unit.at] = 0;
  hurt[unit.at] = 0;
  nth[unit.at] = 0;
  const { reflexes } = c.attributes;
  for (let place = 1; place < ways.count; place += 1) {
    const tile = ways.reached[place] as number;
    const from = ways.from[tile] as number;
    const before = nth[from] as number;
    nth[tile] = place;
    const step = stepPlace(ground, from, tile);
    const start = before === 0 ? lead : 0;
    const walk = (walked[from] as number) + start + stepTimeAt(ground, steps, step);
    walked[tile] = walk;
    run[place] = (run[before] as number) + start + stepTimeAt(ground, sprint, step);
    const isRun = walk > left && fresh;
    time[tile] = isRun ? (run[place] as number) : walk;
    runs[tile] = isRun ? 1 : 0;
    if (time[tile] > left) {
      hurt[tile] = 0;
      continue;
    }
    let sum = hurt[from] as number;
    const mine = (left - time[tile]) * reflexes;
    for (let k = 0; k < m; k += 1) {
      const foe = reacting[k] as TurnFoe;
      const spent = used[before * m + k] as number;
      const has = foe.left - spent * Math.max(reaction, foe.least);
      used[place * m + k] = spent;
      if (has >= foe.least && has * foe.unit.c.attributes.reflexes > mine) {
        const takes = reactionAt(picture, foe, tile, UPRIGHT);
        if (takes > 0) {
          sum += takes * foe.certainty;
          used[place * m + k] = spent + 1;
        }
      }
    }
    hurt[tile] = sum;
  }
}

/** Weighs every play and gives the best. */
function weighed(weighing: Weighing, near: readonly Unit[]): Play {
  const { picture, unit, left, foes, lists: kept } = weighing;
  const { ground, rules } = picture;
  const { width } = ground;
  const { c } = unit;
  const here = postureIndex(postureOf(unit));
  const { ways, time, runs, hurt } = kept;
  const plans = plansOf(picture, unit);
  const times = plans.standing.map((each) => each.time);
  const least = Math.min(...times);
  const waits = duckingTime(picture, unit);

  // To stay as it is, or to rest elsewhere.
  let best: Play = {
    worth: bestRestHere(weighing, here),
    tile: unit.at,
    posture: here,
    foe: null,
    shotType: null,
    order: null,
  };
  const consider = (play: Play): void => {
    if (play.worth > best.worth + 1e-9) {
      best = play;
    }
  };
  const settle = (tile: number, posture: number, ready: number): void => {
    if (ready > left) {
      return;
    }
    const place = restOn(weighing, tile, posture >= KNEELING);
    consider({
      worth:
        (kept.other[place] as number) -
        weighing.caution * worthOf(((kept.harm[place] as number) + (hurt[tile] as number)) / weighing.tough) +
        watchWorth(weighing, left - ready) -
        (tile === unit.at ? 0.004 : TURN_AI.step * (1 + stepsTo(ways, tile)) + (runs[tile] === 1 ? 0.01 : 0)),
      tile,
      posture,
      foe: null,
      shotType: null,
      order: null,
    });
  };
  const base = c.kneeling ? KNEELING : UPRIGHT;
  if (here !== base) {
    settle(unit.at, base, rules.leanTime);
  }
  settle(
    unit.at,
    base === KNEELING ? UPRIGHT : KNEELING,
    bodyTime(picture, here, base === KNEELING ? UPRIGHT : KNEELING),
  );
  for (let place = 1; place < ways.count; place += 1) {
    const tile = ways.reached[place] as number;
    const arrives = time[tile] as number;
    if (arrives <= left) {
      settle(tile, UPRIGHT, arrives);
      settle(tile, KNEELING, arrives + rules.kneelTime);
    }
  }

  // Shots from where it stands, by what it really sees.
  const visible = foes.filter((foe) => !foe.unit.standIn);
  if (left - waits >= least) {
    for (const foe of visible) {
      const seen = lineOfFire(picture, unit, foe.unit);
      if (!seen.visible) {
        continue;
      }
      const choices = shotChoices(picture, unit, foe.unit, seen);
      const turning =
        rules.rotationTime *
        turnsToward(c.facing, foe.x - (unit.at % width), foe.y - Math.floor(unit.at / width));
      const shots = bestShots(
        weighing,
        unit.at,
        here,
        foe,
        choices.map((choice) => (choice.worth * 100) / foe.certainty / TURN_AI.deals),
        choices.map((choice) => choice.time),
        left - waits - turning,
        1,
        0,
      );
      if (shots !== null) {
        consider({
          worth: shots.worth,
          tile: unit.at,
          posture: here,
          foe,
          shotType: choices[shots.shot]?.shotType ?? null,
          order: null,
        });
      }
    }
  }
  if (waits === 0) {
    weighHandToHand(weighing, near, here, consider);
  }

  // Shots from elsewhere, or with another body: by estimates first, and then by what it would really see.
  const found: {
    tile: number;
    posture: number;
    foe: TurnFoe;
    ready: number;
    first: number;
    worth: number;
  }[] = [];
  const range = unit.sightRange;
  for (let place = 0; place < ways.count; place += 1) {
    const tile = ways.reached[place] as number;
    const arrives = time[tile] as number;
    if (arrives + least > left || visible.length === 0) {
      continue;
    }
    const x = tile % width;
    const y = Math.floor(tile / width);
    const isHere = tile === unit.at;
    const facing = isHere ? c.facing : facingOfWay(ground, ways, tile);
    for (const posture of posturesAt(ground, tile)) {
      if (isHere && (posture === here || waits > 0)) {
        continue;
      }
      const ready = arrives + bodyTime(picture, isHere ? here : UPRIGHT, posture);
      if (ready + least > left) {
        continue;
      }
      const shoots = posture >= KNEELING ? plans.kneeling : plans.standing;
      for (const foe of visible) {
        if (foe.at === tile) {
          continue;
        }
        const estimate = estimateOf(ground, tile, posture, foe.at, foe.posture, 'target', range);
        if (estimate.shown === 0) {
          continue;
        }
        const turning = rules.rotationTime * turnsToward(facing, foe.x - x, foe.y - y);
        const first = isHere ? 1 : runs[tile] === 1 ? OUT_OF_BREATH : UNSTEADY;
        const harms = harmsOf(shoots, plans.damage, estimate);
        const at = ready + turning;
        const shots = bestShots(
          weighing,
          tile,
          posture,
          foe,
          harms,
          times,
          left - at,
          first,
          hurt[tile] as number,
        );
        if (shots !== null) {
          found.push({ tile, posture, foe, ready: at, first, worth: shots.worth });
        }
      }
    }
  }
  found.sort((a, b) => b.worth - a.worth);
  let looked = 0;
  for (const { tile, posture, foe, ready, first, worth } of found) {
    if (looked === LOOKED_AT || worth <= best.worth) {
      break;
    }
    looked += 1;
    const estimate = seenEstimateOf(ground, tile, posture, foe.at, foe.posture, 'target', range);
    if (estimate.shown === 0) {
      continue;
    }
    const shoots = posture >= KNEELING ? plans.kneeling : plans.standing;
    const harms = harmsOf(shoots, plans.damage, estimate);
    const shots = bestShots(
      weighing,
      tile,
      posture,
      foe,
      harms,
      times,
      left - ready,
      first,
      hurt[tile] as number,
    );
    if (shots !== null) {
      consider({
        worth: shots.worth - TURN_AI.step * (1 + stepsTo(ways, tile)),
        tile,
        posture,
        foe,
        shotType: c.handling.shotTypes[shots.shot] ?? null,
        order: null,
      });
    }
  }
  return best;
}

/** What it is worth to stay as it is. */
function bestRestHere(weighing: Weighing, posture: number): number {
  const { unit, lists: kept, caution, tough, left } = weighing;
  const place = restOn(weighing, unit.at, posture >= KNEELING);
  const harm =
    posture === UPRIGHT || posture === KNEELING
      ? (kept.harm[place] as number)
      : harmOn(weighing, unit.at, posture);
  return (kept.other[place] as number) - caution * worthOf(harm / tough) + watchWorth(weighing, left);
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
          bestRest(weighing, unit.at, here, left - blows * rules.blowTime, 0, foe, share / 2),
        tile: unit.at,
        posture: here,
        foe: null,
        shotType: null,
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
        worth: (0.7 * harm) / tough + bestRest(weighing, unit.at, here, left - time, 0, null, 0),
        tile: unit.at,
        posture: here,
        foe: null,
        shotType: null,
        order,
      });
    }
  }
}

/** Whether what a play starts with is done from where the Combatant stands, against an opponent. */
const fightsAtOnce = (play: Play, unit: Unit): boolean =>
  play.order !== null || (play.foe !== null && play.tile === unit.at);

/** The first Tactical order of a play; null for one that only has the Combatant stay as it is. */
function firstOrder(
  { picture, unit, lists: kept }: Weighing,
  play: Play,
): { readonly order: TacticalOrderRequest; readonly way?: readonly number[] } | null {
  const { ground } = picture;
  const { c } = unit;
  if (play.order !== null) {
    return { order: play.order };
  }
  if (play.tile !== unit.at) {
    return {
      order: {
        kind: 'goTo',
        tile: tileAt(ground, play.tile),
        stepType: kept.runs[play.tile] === 1 ? 'sprint' : 'standard',
      },
      way: kept.ways.wayTo(play.tile),
    };
  }
  const here = postureIndex(postureOf(unit));
  if (play.posture !== here) {
    const { kneeling, lean } = POSTURES[play.posture] as (typeof POSTURES)[number];
    const facing =
      play.foe === null ? c.facing : facingToward(c.facing, play.foe.x - c.tile.x, play.foe.y - c.tile.y);
    return { order: { kind: 'face', facing, kneeling, lean } };
  }
  return play.foe !== null && play.shotType !== null
    ? { order: { kind: 'shoot', target: play.foe.unit.c.id, shotType: play.shotType } }
    : null;
}

/** Has a Combatant that is done look toward where the opponents are most likely to come from. */
function lookOut(turns: Turns, { unit, foes, picture }: Weighing): void {
  const { c } = unit;
  if (isDucking(c)) {
    return;
  }
  let toward: { readonly x: number; readonly y: number } | null = null;
  let most = -1;
  for (const foe of foes) {
    const harm = threatAt(picture.ground, picture.rules.sideTurnTime, foe, unit.at, UPRIGHT);
    const score = harm + 1000 / (1 + squareOf(unit, foe.unit));
    if (score > most) {
      most = score;
      toward = foe;
    }
  }
  if (toward === null) {
    return;
  }
  const facing = facingNearest(toward.x - c.tile.x, toward.y - c.tile.y);
  if (facing !== c.facing && timeLeftOf(unit) >= picture.rules.rotationTime) {
    carryOut(turns, unit, { kind: 'face', facing, kneeling: c.kneeling, lean: c.lean }, 'ai');
  }
}

/** Whether a Combatant may have something to shoot at, to strike, or to throw at from where it stands. */
function mayFightHere(picture: Sim, unit: Unit, foes: readonly Unit[]): boolean {
  return foes.some(
    (foe) =>
      !foe.standIn &&
      (hasSight(picture.ground, unit.at, foe.at, unit.sightRange) ||
        lineOfFire(picture, unit, foe).visible ||
        (squareOf(unit, foe) <= 18 ** 2 && Object.values(unit.c.explosives).some((count) => count > 0))),
  );
}

/** TAI, Side turns: settles the next Tactical order of the side that acts, or ends its Side turn. */
export function decideNext(turns: Turns): void {
  const { sim, side } = turns;
  const start = (turns.number - 1) * sim.rules.sideTurnTime;
  const plans = sim.tacticians[side].plans;
  if (plans.length === 0 || plans.some((plan) => plan.made !== start)) {
    sim.time = start;
    settleFireTeams(turns);
  }
  const picture = pictureOf(sim, side);
  const waiting = ownOf(sim, side).filter(
    (unit) => unit.c.unnerved === null && !turns.done.includes(unit.c.id) && timeLeftOf(unit) > 0,
  );
  if (waiting.length === 0) {
    turns.ended = true;
    return;
  }
  const foes = foesOf(picture, side);
  // Whoever may fight from where it stands first, and then the others, those nearest to the opponents first.
  const isLater = new Set(turns.later);
  const fighting = waiting.find((unit) => !isLater.has(unit.c.id) && mayFightHere(picture, unit, foes));
  let unit = fighting;
  if (unit === undefined) {
    let least = Infinity;
    for (const each of waiting) {
      const off = foes.reduce((nearest, foe) => Math.min(nearest, squareOf(each, foe)), 1e9);
      if (off < least) {
        least = off;
        unit = each;
      }
    }
  }
  if (unit === undefined) {
    turns.ended = true;
    return;
  }
  const { id } = unit.c;
  sim.time = start;
  const { play, weighing } = bestPlay(turns, unit);
  if (fighting !== undefined && !fightsAtOnce(play, unit)) {
    turns.later = [...turns.later, id];
    return;
  }
  const first = firstOrder(weighing, play);
  const spotted = new Set(sim.units.filter((foe) => foe.able && foe.c.side !== side && isSpotted(sim, foe)));
  const carried = first === null ? null : carryOut(turns, unit, first.order, 'ai', first.way);
  if (carried === null || !carried.acted) {
    if (unit.able) {
      lookOut(turns, weighing);
      unit.c.task = taskOf(turns, unit);
      show(turns, freeFrom(turns, unit), madeSince(turns), [unit.place], []);
    }
    turns.done = [...turns.done, id];
  }
  if (sim.stage !== 'fight') {
    return;
  }
  if (unit.able) {
    keepSearch(sim, side, [unit]);
  }
  // Whoever has an opponent in sight that was not Spotted before is asked again.
  const found = sim.units.filter(
    (foe) => foe.able && foe.c.side !== side && isSpotted(sim, foe) && !spotted.has(foe),
  );
  if (found.length > 0) {
    const again = new Set(
      ownOf(sim, side)
        .filter(
          (other) =>
            timeLeftOf(other) >= reactionCost(sim.rules) &&
            found.some((foe) => hasSight(sim.ground, other.at, foe.at, other.sightRange)),
        )
        .map((other) => other.c.id),
    );
    turns.done = turns.done.filter((each) => !again.has(each));
    turns.later = turns.later.filter((each) => !again.has(each));
  }
}

/** TAI, Stance and Task: what a Combatant is doing once its Side turn is settled. */
function taskOf(turns: Turns, unit: Unit): Task {
  const { c } = unit;
  const start = (turns.number - 1) * turns.sim.rules.sideTurnTime;
  if (c.stance === 'fallBack') {
    return 'fallingBack';
  }
  if (c.stance === 'flank') {
    return 'flanking';
  }
  if (c.lastStep !== null && c.lastStep.at > start) {
    return 'advancing';
  }
  return timeLeftOf(unit) >= reactionCost(turns.sim.rules) ? 'overwatching' : 'holding';
}
