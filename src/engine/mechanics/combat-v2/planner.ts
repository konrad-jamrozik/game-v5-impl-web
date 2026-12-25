/**
 * TAI, Plans: how the Tactician of a side makes a Plan for one Fire team. It lists, for each Combatant of it, the few
 * things it might do: stay, go on with its Job, get out of sight, or take one of the best places to shoot from that it
 * can reach, all round the opponents, each by a way that keeps out of watched ground. A Plan picks one of these for
 * each, and the Forecast says what it comes to. From several first drafts, among them the present Plan, the Tactician
 * changes one Combatant at a time while that makes the Plan better, and keeps the present Plan unless another is better
 * by a margin, so that nobody runs back and forth between two that are as good. A Fire team that has nobody to fight
 * goes to its Goal Tile instead (`plan-goal.ts`).
 *
 * It knows what its side knows: whoever asks hands in the picture of the side. An opponent that stays in sight stands
 * where it stands. Any other may stand where it was last known to be or anywhere on its shortest way to the Fire team,
 * each the more likely the longer ago that was, so that to wait for it in a place that looks over that way is something
 * a Plan can do.
 */
import { directionStep } from './bodies.ts';
import { COVER_DIRECTIONS, directionOf, LYING_LOW, seenShare, shownShare } from './estimate.ts';
import { FACINGS, type Facing } from './geometry.ts';
import {
  POSTURES,
  UNREACHED,
  areaOf,
  hasCornerLean,
  hasSight,
  postureIndex,
  tileAt,
  tileIndex,
  waysFrom,
  type Ground,
} from './ground.ts';
import { DIRECTIONS, type Direction, type Side } from './map.ts';
import type { StepTimes } from './movement.ts';
import { forecast, startAfter, type Fighter, type ForecastRules, type PlanOption } from './plan-forecast.ts';
import { goalTile } from './plan-goal.ts';
import {
  Nearness,
  Openness,
  SafeWays,
  closeness,
  doorwayOn,
  isInCone,
  lookouts,
  openRatesOf,
  sharedRates,
  watchedGround,
  type DoorwayOnWay,
  type Watching,
} from './plan-ground.ts';
import { probeCount, probeEnd, probeStart, probing } from './probes.ts';
import { TIME_UNIT, carryTime, shotTime } from './shots.ts';
import { energyCapacity, stepTimesOf } from './strain.ts';
import { estimatedRate, plansOf, seenRate, type ShooterPlans } from './tactical-ai.ts';
import { isSpotted, postureOf, steppingTo, type Sim, type Unit } from './tactical-sim.ts';
import {
  PLAN_TIMINGS,
  type FireTeam,
  type JobKind,
  type PlanKind,
  type PlanTiming,
  type TacticalJob,
  type TacticalPlan,
} from './tactical-state.ts';

/** The numbers a Plan is made by, besides those of TacticalAiParameters. */
export const PLANNING = {
  /** How many Ticks longer a Step counts for each point of health it costs in a search, where nobody is found yet. */
  searchWeight: 5,
  /** How many Tiles the ways of one Combatant are looked for among, for a Plan made anew and for one adjusted. */
  reach: 1100,
  reachNear: 120,
  /** How many places to shoot from are weighed for each Combatant for a Plan that is only adjusted. */
  placesNear: 3,
  /** How many times the Combatants are gone through to make a draft better. */
  rounds: 2,
  /** The least that the fall of one's own comes to count against that of an opponent, however long nobody fights. */
  leastCaution: 0.1,
  /** How much worse than it was when it was made the present Plan may become before another is made. */
  letdown: 0.35,
  /**
   * What it costs that a Combatant leaves its Job for another, as a share of one Combatant, and the same once another
   * opponent was found, so that the Plan was made for something else.
   */
  change: 0.2,
  changeAnew: 0.03,
  marginAnew: 0.05,
  /** How much better another Plan must be than the present one once the patience of its Fire team has run out. */
  marginBold: 0.02,
  /**
   * What share of an estimated Damage rate a Combatant deals and takes in a fight: it turns, aims anew, and is
   * disturbed, and an opponent that is shot at goes out of its sight; and what is left of that for an opponent nobody
   * has in sight.
   */
  deals: 0.5,
  dealsUnseen: 0.3,
  takes: 0.85,
  /** What each Step of a way costs, as a share of one Combatant, before its Fire team grows bolder. */
  going: 0.02,
  /** The share of its harm that fire does to a Combatant on the run. */
  running: 0.5,
  /** What getting nearer counts for, for each Tick of the way to the nearest opponent. */
  progress: 0.0001,
  /** How near a Fire team goes before it has a place to shoot from, as the way left in Ticks, and once it is bold. */
  near: 700,
  boldNear: 100,
  /** How many Steps ahead an opponent is taken to have come or to come on at the most. */
  comes: 15,
  /**
   * How much nearer a Tile on the way forward must be, in Ticks, where the harm on the way there and in so many Time
   * Units behind its cover takes a Combatant out of the fight; it grows with the square of that harm.
   */
  risk: 3000,
  rests: 10,
  /** What it costs to be in a place that lies open all round, as a share of one Combatant. */
  open: 0.1,
  /** What it costs that another of its side is right beside a Combatant, as a share of one Combatant. */
  beside: 0.04,
  /** What that takes from a Tile that is weighed to shoot from, in hundredths of health, and in Ticks of a way. */
  besideDealt: 12,
  besideWay: 60,
  /** How far from every opponent that its side fights a Fire team moves up rather than plans to fight, in Tiles. */
  away: 36,
  /** What a Ducking Combatant takes of the harm in the open, as a share. */
  flat: 0.65,
  /** How much of an opponent that lies low a shot past its cover meets at the least, in hundredths of its body. */
  low: 50,
  /** How far a Combatant goes at least when it goes on in a search, as the way in Ticks. */
  searchLeast: 160,
  /** How many Ticks longer a way may be to a Tile that lies open nowhere than to one that lies open all round. */
  shelter: 400,
  /** How near an opponent that comes into sight stops a Combatant on its way, which then shoots, in Tiles. */
  stops: 5,
};

const UPRIGHT = 0;
const KNEELING = 5;
/** How far a place that does not see an opponent as it holds itself now counts as if it stood up. */
const RISES = 0.85;
/**
 * How long an opponent takes to shoot at somebody that comes into its view, in Ticks: where it looks, and elsewhere.
 */
const NOTICES = 30;
const TURNS = 100;
/** How long a Combatant is on its way until it finds an opponent that moves about only half as often, in Ticks. */
const MOVES_ABOUT = 300;
/** What counts of fire at an opponent on its way, and of the fire of one, which has to stop first. */
const ON_THE_WAY = 0.7;
/** The harm on a Tile, in hundredths of health for a Time Unit, up to which it counts as out of sight. */
const QUIET = 20;

/** The Damage rates of one shooter from one place, or at one, by `tile × 10 + posture`. */
type Rates = Map<number, number>;

/** The Damage rates worked out for opponents as they stand, for each ground, by what tells an opponent apart. */
const ratesKept = new WeakMap<Ground, Map<string, Rates>>();
const RATES_KEPT = 1500;

function ratesOf(ground: Ground, key: string): Rates {
  let kept = ratesKept.get(ground);
  if (kept === undefined) {
    kept = new Map();
    ratesKept.set(ground, kept);
  }
  let rates = kept.get(key);
  if (rates === undefined) {
    if (kept.size >= RATES_KEPT) {
      kept.clear();
    }
    rates = new Map();
    kept.set(key, rates);
  }
  return rates;
}

/** What tells the Damage rates of one shooter apart from those of another. */
const shooterKey = (unit: Unit, { accuracy, damage }: ShooterPlans): string =>
  `${unit.c.handling.weapon} ${accuracy} ${damage} ${unit.sightRange}`;

/** An opponent as a Plan reads it. */
interface PlanFoe extends Fighter {
  readonly unit: Unit;
  readonly key: string;
  readonly plans: ShooterPlans;
  readonly range: number;
  readonly open: Int32Array;
  /** Whether the side has it in sight. */
  readonly seen: boolean;
  /** How surely it stays where it is, from 0 to 1. */
  readonly settled: number;
  /** Where it may stand; their weights add up to at most 1. */
  readonly stands: readonly Stand[];
}

/** A Tile on which an opponent may stand. */
interface Stand {
  readonly at: number;
  readonly x: number;
  readonly y: number;
  /** The body it is taken to have there, a place in `POSTURES`. */
  readonly posture: number;
  /** The direction in which it looks, of the set of COVER_DIRECTIONS; -1 for one that looks all round. */
  readonly toward: number;
  /** How likely it stands there, from 0 to 1, and whether it would be on its way there. */
  readonly weight: number;
  readonly comes: boolean;
  /** The Damage rates of the opponent there, and those of the Combatants of the Fire team at it, by `arms`. */
  readonly given: Rates;
  readonly dealt: readonly Rates[];
}

/** A Tile on which an opponent may stand, with that opponent, as the search for places reads it. */
interface Post {
  readonly foe: PlanFoe;
  readonly stand: Stand;
}

/**
 * TAI, Stances that say where: how far a Tile is from those where a Combatant was told to be: 0 for each of these, and
 * more the further away. `has` says that the Combatant is there or on its way there already, where more fits.
 */
export type Apart = (tile: number, has: boolean) => number;

/** A Combatant of the Fire team as a Plan reads it. */
interface PlanUnit extends Fighter {
  /** How far each Tile is from where it was told to be, and how near it can come; null where nobody told it. */
  readonly apart: Apart | null;
  readonly nearest: number;
  /** How bold it is, from 0 to 1. */
  readonly bold: number;
  readonly unit: Unit;
  /** Its place among those of the Fire team that differ in their Damage rates; see `Stand.dealt`. */
  readonly arms: number;
  readonly plans: ShooterPlans;
  readonly open: Int32Array;
  readonly steps: StepTimes;
  readonly ways: SafeWays;
  readonly options: PlanOption[];
}

/** What every part of making one Plan reads. */
interface Planning {
  readonly sim: Sim;
  readonly ground: Ground;
  readonly foes: readonly PlanFoe[];
  readonly posts: readonly Post[];
  readonly harm: Int32Array;
  readonly open: Openness;
  /** TAI, Spacing: how near those of the side that are not of the Fire team are to each Tile, or are to be. */
  readonly nearness: Nearness;
  /** For each Tile: 1 where one of the side that is not of the Fire team stands or is to go. */
  readonly taken: Uint8Array;
  /** For each Tile on which one of the Fire team stands: its bit, by its place in the Fire team. */
  readonly standing: ReadonlyMap<number, number>;
  readonly facts: TileFacts;
}

/** The harm that takes a Combatant out of the fight, in hundredths of health: its armor, then its health. */
function toughnessOf(sim: Sim, { c }: Unit): number {
  const left = c.healthHundredths - sim.rules.incapacitatedHealthShare * c.attributes.health;
  return Math.max(100, 100 * c.currentArmor + left);
}

/** The share of its Suppression that fire brings: a shooter turns and aims anew, and its shots pass near or not. */
const PRESSES = 0.2;

/** The Suppression that the fire of a Combatant brings in a Time Unit, in hundredths. */
function pressOf(sim: Sim, { c }: Unit): number {
  let fires = 0;
  for (const shotType of c.handling.shotTypes) {
    fires = Math.max(
      fires,
      (sim.rules.shotTypes[shotType].fires * TIME_UNIT) / shotTime(sim.rules, c.handling, shotType),
    );
  }
  return fires * (sim.strain.shotSuppression / 100) * c.weaponDamage * 100 * PRESSES;
}

/**
 * The direction, of the set of COVER_DIRECTIONS, in which a Facing looks: the first is east, and the next to its south.
 */
const towardOf = (facing: Facing): number =>
  (((FACINGS.indexOf(facing) - 2) * COVER_DIRECTIONS) / 8 + COVER_DIRECTIONS) % COVER_DIRECTIONS;

/** What each Tile is to the opponents of a Plan, worked out when it is first asked for. */
interface TileFacts {
  /** To how many Combatants of the Fire team each Tile was offered to shoot from. */
  readonly offered: Uint8Array;
  readonly stamp: Int32Array;
  readonly sees: Int32Array;
  readonly taking: Float64Array;
  /** The harm that the way there does to the Combatant that was last offered a Tile to go forward to. */
  readonly hurt: Float64Array;
  now: number;
}

const factsKept = new Map<number, TileFacts>();

function factsFor(size: number): TileFacts {
  let facts = factsKept.get(size);
  if (facts === undefined) {
    factsKept.clear();
    facts = {
      offered: new Uint8Array(size),
      stamp: new Int32Array(size),
      sees: new Int32Array(size),
      taking: new Float64Array(size),
      hurt: new Float64Array(size),
      now: 0,
    };
    factsKept.set(size, facts);
  }
  facts.now += 1;
  facts.offered.fill(0);
  return facts;
}

/** How far the Tiles lie open, which each Plan fills anew, for Combat maps of one size. */
const openKept = new Map<number, Openness>();

function openFor(size: number): Openness {
  let open = openKept.get(size);
  if (open === undefined) {
    openKept.clear();
    open = new Openness(size);
    openKept.set(size, open);
  }
  return open;
}

/** How near others are to the Tiles, which each Plan fills anew, for Combat maps of one size. */
const nearnessKept = new Map<number, Nearness>();

function nearnessFor(size: number): Nearness {
  let nearness = nearnessKept.get(size);
  if (nearness === undefined) {
    nearnessKept.clear();
    nearness = new Nearness(size);
    nearnessKept.set(size, nearness);
  }
  nearness.clear();
  return nearness;
}

/** The sets of ways that the Combatants of a Fire team are planned with, for Combat maps of one size. */
const waysKept = new Map<number, SafeWays[]>();

function waysFor(size: number, place: number): SafeWays {
  let list = waysKept.get(size);
  if (list === undefined) {
    waysKept.clear();
    list = [];
    waysKept.set(size, list);
  }
  let ways = list[place];
  if (ways === undefined) {
    ways = new SafeWays(size);
    list[place] = ways;
  }
  return ways;
}

/**
 * Which posts of the opponents would have a Tile in sight, each as a bit by its place, and the harm they would do to a
 * Combatant that kneels there behind what cover the Tile has. A Plan reckons with at most 8 opponents one by one, each
 * on at most 4 Tiles, so that the bits fit into one number.
 */
function lookAt({ ground, posts, facts }: Planning, tile: number): number {
  if (facts.stamp[tile] === facts.now) {
    return facts.sees[tile] as number;
  }
  const { width } = ground;
  const x = tile % width;
  const y = (tile - x) / width;
  let sees = 0;
  let taking = 0;
  for (let place = 0; place < posts.length; place += 1) {
    const { foe, stand } = posts[place] as Post;
    const { at, weight } = stand;
    if (at !== tile && hasSight(ground, at, tile, foe.range)) {
      const dx = stand.x - x;
      const dy = stand.y - y;
      sees |= 1 << place;
      const aside = isInCone(stand.toward, directionOf(-dx, -dy)) ? 1 : 0.6;
      taking +=
        ((foe.open[Math.min(2047, dx * dx + dy * dy)] as number) *
          shownShare(ground, tile, directionOf(dx, dy), KNEELING) *
          weight *
          aside) /
        100;
    }
  }
  facts.stamp[tile] = facts.now;
  facts.sees[tile] = sees;
  facts.taking[tile] = taking;
  return sees;
}

/** About what a Combatant would deal from a Tile in a Time Unit, as if it stood in the open there. */
function dealingFrom({ ground, posts }: Planning, { open }: PlanUnit, tile: number, sees: number): number {
  const { width } = ground;
  const x = tile % width;
  const y = (tile - x) / width;
  let best = 0;
  let sum = 0;
  let of: PlanFoe | null = null;
  let rate = 0;
  for (let place = 0; place < posts.length; place += 1) {
    const { foe, stand } = posts[place] as Post;
    if (foe !== of) {
      // The posts of one opponent follow one another, and what they come to is what it would take.
      of = foe;
      rate = 0;
    }
    if ((sees & (1 << place)) === 0) {
      continue;
    }
    const dx = x - stand.x;
    const dy = y - stand.y;
    const more =
      ((open[Math.min(2047, dx * dx + dy * dy)] as number) *
        shownShare(ground, stand.at, directionOf(dx, dy), stand.posture) *
        stand.weight) /
      100;
    rate += more;
    sum += more;
    if (rate > best) {
      best = rate;
    }
  }
  return best + 0.25 * (sum - best);
}

/**
 * The Damage rate of an opponent on a Tile against a body on another, whether it stays as it is or stands up to shoot.
 */
function takenAt(
  { ground }: Planning,
  foe: PlanFoe,
  { at, posture: holds, given }: Stand,
  tile: number,
  posture: number,
): number {
  const key = tile * 10 + posture;
  let rate = given.get(key);
  if (rate === undefined) {
    const from = (as: number): number =>
      estimatedRate(
        ground,
        as >= KNEELING ? foe.plans.kneeling : foe.plans.standing,
        foe.plans.damage,
        at,
        as,
        tile,
        posture,
        'shooter',
        foe.range,
      );
    rate = from(holds);
    if (holds !== UPRIGHT) {
      rate = Math.max(rate, RISES * from(UPRIGHT));
    }
    given.set(key, rate);
  }
  return rate;
}

/** The Damage rate of a Combatant of the Fire team on a Tile with a body against an opponent on another Tile. */
function dealtAt(
  { ground }: Planning,
  one: PlanUnit,
  { at, posture: holds, dealt }: Stand,
  tile: number,
  posture: number,
): number {
  const rates = dealt[one.arms] as Rates;
  const key = tile * 10 + posture;
  let rate = rates.get(key);
  if (rate === undefined) {
    const to = (as: number): number =>
      estimatedRate(
        ground,
        posture >= KNEELING ? one.plans.kneeling : one.plans.standing,
        one.plans.damage,
        tile,
        posture,
        at,
        as,
        'target',
        one.unit.sightRange,
      );
    rate = to(holds);
    if (rate === 0 && holds !== UPRIGHT) {
      // It has to come up to shoot.
      rate = 0.4 * to(UPRIGHT);
    }
    rates.set(key, rate);
  }
  return rate;
}

/**
 * The Damage rate of an opponent as it stands against a body on a Tile, by what it really sees of it, and that of a
 * Combatant of the Fire team the other way round; each whether whoever shoots stays as it is or stands up for it.
 */
function reallyTaken(
  { ground }: Planning,
  foe: PlanFoe,
  { at, posture: holds }: Stand,
  tile: number,
  posture: number,
): number {
  const from = (as: number): number =>
    seenRate(
      ground,
      as >= KNEELING ? foe.plans.kneeling : foe.plans.standing,
      foe.plans.damage,
      at,
      as,
      tile,
      posture,
      'shooter',
      foe.range,
    );
  const rate = from(holds);
  return holds === UPRIGHT ? rate : Math.max(rate, RISES * from(UPRIGHT));
}

function reallyDealt(
  { ground }: Planning,
  one: PlanUnit,
  { at, posture: holds }: Stand,
  tile: number,
  posture: number,
): number {
  const to = (as: number): number =>
    seenRate(
      ground,
      posture >= KNEELING ? one.plans.kneeling : one.plans.standing,
      one.plans.damage,
      tile,
      posture,
      at,
      as,
      'target',
      one.unit.sightRange,
    );
  const rate = to(holds);
  return rate === 0 && holds !== UPRIGHT ? 0.4 * to(UPRIGHT) : rate;
}

/**
 * From which weight on what is seen of an opponent on a Tile is looked at, and what counts of an estimate otherwise.
 */
const LOOKED_AT = 0.25;
const ESTIMATED = 0.55;
/** How many of the bodies that a Combatant may have on a Tile are looked at, those that promise most first. */
const BODIES_LOOKED_AT = 3;

/** A Tile with the body that suits it best, and what a Combatant deals and takes there. */
interface Place {
  readonly tile: number;
  readonly posture: number;
  readonly deal: Float64Array;
  readonly take: Float64Array;
  readonly over: Uint8Array;
  readonly under: Uint8Array;
}

/** The bodies a Combatant may have on a Tile: upright, Kneeling, and either with each Lean past a corner. */
export function posturesAt(ground: Ground, tile: number): number[] {
  const postures = [KNEELING, UPRIGHT];
  for (let direction = 0; direction < DIRECTIONS.length; direction += 1) {
    if (hasCornerLean(ground, tile, direction)) {
      postures.push(KNEELING + 1 + direction, UPRIGHT + 1 + direction);
    }
  }
  return postures;
}

/** The Tile beyond a corner toward which a Combatant on a Tile leans. */
function beyondCorner(ground: Ground, tile: number, direction: number): number {
  const step = directionStep(DIRECTIONS[direction] as (typeof DIRECTIONS)[number]);
  return tile + step.y * ground.width + step.x;
}

const clamped = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * The share of its fire at an opponent that a Combatant on a Tile makes, as it may overlook one nobody has in sight.
 */
function noticing({ ground }: Planning, seen: boolean, stand: Stand, tile: number): number {
  if (seen) {
    return 1;
  }
  const { width } = ground;
  const dx = (tile % width) - stand.x;
  const dy = Math.floor(tile / width) - stand.y;
  const distance = Math.sqrt(dx * dx + dy * dy);
  const hidden = 1 - shownShare(ground, stand.at, directionOf(dx, dy), stand.posture) / 100;
  const chance = stand.comes
    ? clamped((30 - distance) / 10)
    : clamped((26 - distance) / 10) * (1 - hidden * clamped((distance - 3) / 10));
  return 0.35 + 0.65 * chance;
}

/** Weighs a Tile for a Combatant with the body that suits it best, or with the one given. */
function placeOn(planning: Planning, one: PlanUnit, tile: number, as?: number): Place {
  const { ground, foes } = planning;
  const { width } = ground;
  const m = foes.length;
  /** What it deals and takes with a body, by estimates or by what is really seen, and what that is worth. */
  const weigh = (posture: number, looks: boolean) => {
    const deal = new Float64Array(m);
    const take = new Float64Array(m);
    let greatest = 0;
    let sum = 0;
    let harm = 0;
    for (let k = 0; k < m; k += 1) {
      const foe = foes[k] as PlanFoe;
      let given = 0;
      let taken = 0;
      for (const stand of foe.stands) {
        if (stand.at === tile) {
          continue;
        }
        const weight = stand.weight * (stand.comes ? ON_THE_WAY : 1);
        const really = looks && stand.weight >= LOOKED_AT;
        const share = really || !looks ? 1 : ESTIMATED;
        const rate = really
          ? reallyDealt(planning, one, stand, tile, posture)
          : share * dealtAt(planning, one, stand, tile, posture);
        if (rate > 0) {
          given += rate * weight * noticing(planning, foe.seen, stand, tile);
        }
        const harms = really
          ? reallyTaken(planning, foe, stand, tile, posture)
          : share * takenAt(planning, foe, stand, tile, posture);
        taken += harms * weight;
      }
      given *= foe.seen ? PLANNING.deals + 0.15 * foe.settled : PLANNING.dealsUnseen + 0.3 * foe.settled;
      taken *= PLANNING.takes;
      deal[k] = given;
      take[k] = taken;
      sum += given;
      harm += taken;
      if (given > greatest) {
        greatest = given;
      }
    }
    return { posture, deal, take, score: greatest + 0.25 * (sum - greatest) - 0.5 * harm };
  };
  const bodies =
    as === undefined
      ? posturesAt(ground, tile)
          .map((posture) => weigh(posture, false))
          .sort((a, b) => b.score - a.score)
          .slice(0, BODIES_LOOKED_AT)
          .map(({ posture }) => posture)
      : [as];
  let best = weigh(bodies[0] as number, true);
  for (const posture of bodies.slice(1)) {
    const other = weigh(posture, true);
    if (other.score > best.score) {
      best = other;
    }
  }
  const { posture, deal, take } = best;
  const x = tile % width;
  const y = (tile - x) / width;
  const over = new Uint8Array(m);
  const under = new Uint8Array(m);
  for (let k = 0; k < m; k += 1) {
    const { at, x: sx, y: sy } = likeliest(foes[k] as PlanFoe);
    // Also a Piece further off, e.g. a Half-wall two Tiles in front of it, covers one that lies low.
    over[k] =
      shownShare(ground, at, directionOf(x - sx, y - sy), KNEELING) < 75 ||
      ((deal[k] as number) > 0 && seenShare(ground, tile, posture, at, LYING_LOW) < PLANNING.low)
        ? 1
        : 0;
    under[k] = shownShare(ground, tile, directionOf(sx - x, sy - y), KNEELING) < 75 ? 1 : 0;
  }
  return { tile, posture, deal, take, over, under };
}

/** Where an opponent most likely stands. */
function likeliest({ stands }: PlanFoe): Stand {
  let best = stands[0] as Stand;
  for (const stand of stands) {
    if (stand.weight > best.weight) {
      best = stand;
    }
  }
  return best;
}

/** How long a Combatant takes to hold itself as `posture` says and to aim, from how it holds itself now. */
function settlingTime(sim: Sim, { c }: Unit, posture: number, arrives: boolean): number {
  const { rules } = sim;
  const body = POSTURES[posture] as { kneeling: boolean; lean: unknown };
  let time = 20;
  const kneeling = arrives ? false : c.kneeling;
  if (body.kneeling !== kneeling) {
    time += body.kneeling ? rules.kneelTime : rules.standUpTime;
  }
  time += carryTime(rules, c.handling, arrives ? 'lowered' : c.carry, 'raised');
  if (body.lean !== null && (arrives || c.lean !== body.lean)) {
    time += rules.leanTime;
  }
  return arrives ? time + rules.rotationTime : time;
}

/** How long the Step to the Tile at the place `at` of a way takes. */
function stepTime({ width }: Ground, steps: StepTimes, a: number, b: number): number {
  return a % width !== b % width && Math.abs(a - b) !== 1 ? steps.diagonal : steps.straight;
}

/** The harm in a Time Unit that an opponent does to a Combatant in the open on a Tile, from wherever it may stand. */
function openHarm(ground: Ground, foe: PlanFoe, on: number, x: number, y: number): number {
  let sum = 0;
  for (const stand of foe.stands) {
    if (stand.at !== on && hasSight(ground, stand.at, on, foe.range)) {
      const dx = stand.x - x;
      const dy = stand.y - y;
      const looks = stand.comes ? ON_THE_WAY : isInCone(stand.toward, directionOf(-dx, -dy)) ? 1 : 0.4;
      sum += (foe.open[Math.min(2047, dx * dx + dy * dy)] as number) * looks * stand.weight;
    }
  }
  return sum;
}

/** What a Combatant does that takes a place by a way. */
function optionOf(
  planning: Planning,
  one: PlanUnit,
  place: Place,
  way: readonly number[],
  extra: number,
): PlanOption {
  const { sim, ground, foes, harm, open } = planning;
  const { width } = ground;
  const { rules } = sim;
  const { unit, steps } = one;
  const others = planning.nearness.at(place.tile);
  const m = foes.length;
  const last = way.length - 1;
  const { tile, posture, deal, take, over, under } = place;
  const stays = last === 0;
  let deals = false;
  for (let k = 0; k < m; k += 1) {
    deals ||= (deal[k] as number) > 0;
  }
  // Where it waits: the last Tile of the way that nobody watches.
  let waits = last;
  while (waits > 0 && (harm[way[waits] as number] as number) > QUIET) {
    waits -= 1;
  }
  const hidden = (harm[way[waits] as number] as number) <= QUIET;
  let ready = stays
    ? 0
    : (unit.c.kneeling ? rules.standUpTime : 0) + carryTime(rules, unit.c.handling, unit.c.carry, 'lowered');
  let before = 0;
  for (let at = 1; at <= waits; at += 1) {
    const time = stepTime(ground, steps, way[at - 1] as number, way[at] as number);
    ready += time;
    before += ((harm[way[at] as number] as number) * time * PLANNING.running) / TIME_UNIT;
  }
  const pass = new Float64Array(m);
  let run = 0;
  for (let at = waits + 1; at <= last; at += 1) {
    const on = way[at] as number;
    const time = stepTime(ground, steps, way[at - 1] as number, on);
    const x = on % width;
    const y = (on - x) / width;
    run += time;
    for (let k = 0; k < m; k += 1) {
      pass[k] =
        (pass[k] as number) + openHarm(ground, foes[k] as PlanFoe, on, x, y) * time * PLANNING.running;
    }
  }
  const settles = deals
    ? waits === last && !stays
      ? // It has the body it waits with, and leans out.
        (POSTURES[posture]?.lean === null ? 0 : rules.leanTime) + 20
      : settlingTime(sim, unit, posture, !stays)
    : 0;
  if (!stays) {
    // The longer it is on its way, the less likely it finds an opponent that moves about where it looks for it.
    for (let k = 0; k < m; k += 1) {
      const { settled } = foes[k] as PlanFoe;
      deal[k] = (deal[k] as number) / (1 + ((1 - settled) * (ready + run)) / MOVES_ABOUT);
    }
  }
  let past = 0;
  for (let at = 1; at <= last; at += 1) {
    past |= planning.standing.get(way[at] as number) ?? 0;
  }
  const notice = new Float64Array(m);
  const tx = tile % width;
  const ty = (tile - tx) / width;
  for (let k = 0; k < m; k += 1) {
    pass[k] = ((pass[k] as number) + (take[k] as number) * settles) / Math.max(1, run + settles);
    const { x, y, toward, comes } = likeliest(foes[k] as PlanFoe);
    // One on its way, or that looks elsewhere, turns to this Combatant once it shoots.
    notice[k] = !comes && isInCone(toward, directionOf(tx - x, ty - y)) ? NOTICES : run + settles + TURNS;
  }
  return {
    tile,
    posture,
    way,
    waits,
    ready,
    run: run + settles,
    hidden,
    // Who already shoots at somebody goes on with that, whatever the others do.
    joins:
      unit.c.stance !== 'fallBack' &&
      (waits < last || deals) &&
      !(stays && !hidden && foes.some(({ seen }, k) => seen && (deal[k] as number) > 0)),
    harm: before,
    deal,
    take,
    pass,
    notice,
    over,
    under,
    cost:
      0.00003 * (ready + run) +
      (one.apart === null ? PLANNING.going * (1 - one.bold) : TOLD_GOING) * last +
      PLANNING.open * open.at(tile) +
      PLANNING.beside * others +
      extra,
    x: tx,
    y: ty,
    past,
    astray: false,
  };
}

/** What each Step of the way costs to where a Combatant was told to be, as a share of one Combatant. */
const TOLD_GOING = 0.002;
/**
 * What it costs to be elsewhere than where it was told to be, as a share of one Combatant: more than its own fall; and
 * the same while it is Ducking on its way, so that it first saves itself.
 */
const ASTRAY = 2;
const DUCKING_ASTRAY = 0.4;
/** How far from the middle of the opponents those are that were told to go round them, in Tiles. */
const ROUND = 20;
/** How far that is for one that is there already. */
const STILL_ROUND = 25;
/** How far from there they go where they reach no Tile to the side of them, in Tiles. */
const BESIDE = 14;

/** TAI, Stances that say where: whether a Combatant was told where to be, or on which side to go round. */
export const isSent = ({ c }: Unit): boolean =>
  c.stanceGiven !== null && (c.stance !== 'advance' || c.stanceGiven.tile !== null);

/**
 * TAI, Stances that say where: where a Combatant was told to be, where `middle` is the middle of the opponents: near
 * the Tile that the Set Stance input named, or that it stood on then where it is to hold its position; in its Starting
 * area where it is to fall back; or to one side of the opponents, as seen from where it stood then.
 */
export function apartOf(
  sim: Sim,
  unit: Unit,
  middle: { readonly x: number; readonly y: number },
): Apart | null {
  const { c } = unit;
  const given = c.stanceGiven;
  if (given === null || !isSent(unit)) {
    return null;
  }
  const { ground } = sim;
  const { width } = ground;
  const squareFrom = (tile: number, x: number, y: number): number => {
    const dx = (tile % width) - x;
    const dy = Math.floor(tile / width) - y;
    return dx * dx + dy * dy;
  };
  const around = given.tile ?? (c.stance === 'holdPosition' ? given.from : null);
  if (around !== null) {
    const near = sim.ai.holdRadius ** 2;
    return (tile) => {
      const square = squareFrom(tile, around.x, around.y);
      return square <= near ? 0 : square;
    };
  }
  if (c.stance !== 'flank') {
    return (tile) => (areaOf(ground, tile) === c.side ? 0 : 1);
  }
  const ax = given.from.x - middle.x;
  const ay = given.from.y - middle.y;
  const length = Math.sqrt(ax * ax + ay * ay);
  if (length === 0) {
    return null;
  }
  const sign = given.flank === 'right' ? -1 : 1;
  const beside = (sign * Math.min(BESIDE, length)) / length;
  return (tile, has) => {
    const bx = (tile % width) - middle.x;
    const by = Math.floor(tile / width) - middle.y;
    const across = ax * by - ay * bx;
    const turn = given.flank === null ? Math.abs(across) : sign * across;
    const along = ax * bx + ay * by;
    const isRound = turn > 0 && turn >= (has ? 0.6 : 1) * along && turn >= -along;
    return isRound && bx * bx + by * by <= (has ? STILL_ROUND : ROUND) ** 2
      ? 0
      : 1 + squareFrom(tile, middle.x - ay * beside, middle.y + ax * beside);
  };
}

/** How near a Combatant can come to where it was told to be, by `apart`, over the ways it was planned with. */
function nearestOf(apart: Apart, ways: SafeWays, taken: Uint8Array): number {
  let nearest = Infinity;
  for (let place = 0; place < ways.count && nearest > 0; place += 1) {
    const tile = ways.reached[place] as number;
    if (taken[tile] === 0) {
      nearest = Math.min(nearest, apart(tile, false));
    }
  }
  return nearest;
}

/** Whether a Tile is none of those where a Combatant was told to be, or as near as it can come. */
const isAstray = ({ apart, nearest }: PlanUnit, tile: number, has: boolean): boolean =>
  apart !== null && apart(tile, has) > nearest;

/** Of the Tiles where a Combatant was told to be those with the best cover against the opponents, at most `most`. */
function shelteredTiles(planning: Planning, one: PlanUnit, most: number): number[] {
  const { taken, open, facts } = planning;
  const { ways } = one;
  const tiles: { readonly tile: number; readonly score: number }[] = [];
  for (let place = 0; place < ways.count; place += 1) {
    const tile = ways.reached[place] as number;
    if (taken[tile] !== 0 || isAstray(one, tile, false)) {
      continue;
    }
    lookAt(planning, tile);
    tiles.push({
      tile,
      score:
        (one.unit.c.stance === 'fallBack' ? 1 : 0.1) * (ways.cost[tile] as number) +
        2 * (facts.taking[tile] as number) +
        1500 * PLANNING.open * open.at(tile) +
        2 * OFFERED * (facts.offered[tile] as number),
    });
  }
  return tiles
    .sort((a, b) => a.score - b.score)
    .slice(0, most)
    .map(({ tile }) => tile);
}

/** The least that a Combatant deals from a place to shoot from, in hundredths of health for a Time Unit. */
const LEAST_DEALT = 3;
/** What a Tile to shoot from loses for each other Combatant that it was offered to, in hundredths of health. */
const OFFERED = 25;
/** How many Tiles with cover a Combatant is offered where it was told to be. */
const TOLD_COVERS = 4;
/** How many of the nearest Tiles out of sight are compared. */
const HIDDEN = 24;
/** How many sectors round the opponents, and how many rings, the places to shoot from are picked from. */
const SECTORS = 8;
const RINGS = 3;
const CELLS = 2 * SECTORS * RINGS + 1;
const cellScore = new Float64Array(CELLS);
const cellTile = new Int32Array(CELLS);

/**
 * The best Tiles to shoot from that a Combatant reaches, each from another side, from afar or near, or past a corner.
 */
function shootingTiles(planning: Planning, one: PlanUnit, most: number): number[] {
  const { ground, posts, facts, taken, open, nearness } = planning;
  const { width } = ground;
  const { ways } = one;
  cellScore.fill(0);
  cellTile.fill(-1);
  let cx = 0;
  let cy = 0;
  for (const { stand } of posts) {
    cx += stand.x / posts.length;
    cy += stand.y / posts.length;
  }
  for (let place = 0; place < ways.count; place += 1) {
    const tile = ways.reached[place] as number;
    if (taken[tile] === 1 || isAstray(one, tile, false)) {
      continue;
    }
    // Those who come later are offered other Tiles near by, so that many can shoot from one side.
    const costs =
      0.1 * (ways.cost[tile] as number) +
      OFFERED * (facts.offered[tile] as number) +
      PLANNING.besideDealt * nearness.at(tile) +
      500 * PLANNING.open * open.at(tile);
    const x = tile % width;
    const y = (tile - x) / width;
    const dx = x - cx;
    const dy = y - cy;
    const square = dx * dx + dy * dy;
    const ring = square < 81 ? 0 : square < 324 ? 1 : 2;
    const cell = 2 * (ring * SECTORS + (directionOf(Math.round(dx), Math.round(dy)) >> 2));
    const offer = (at: number, score: number): void => {
      if (score > (cellScore[at] as number)) {
        cellScore[at] = score;
        cellTile[at] = tile;
      }
    };
    const sees = lookAt(planning, tile);
    if (sees !== 0) {
      const score =
        dealingFrom(planning, one, tile, sees) - 0.45 * (facts.taking[tile] as number) - costs + 100;
      offer(cell, score);
      if ((ways.cost[tile] as number) < 260) {
        offer(CELLS - 1, score);
      }
    }
    for (let direction = 0; direction < DIRECTIONS.length; direction += 1) {
      if (!hasCornerLean(ground, tile, direction)) {
        continue;
      }
      const beyond = beyondCorner(ground, tile, direction);
      const over = lookAt(planning, beyond) & ~sees;
      if (over !== 0) {
        offer(
          cell + 1,
          0.9 * dealingFrom(planning, one, beyond, over) -
            0.45 * (0.4 * (facts.taking[beyond] as number) + (facts.taking[tile] as number)) -
            costs +
            100,
        );
      }
    }
  }
  const cells: number[] = [];
  for (let cell = 0; cell < CELLS; cell += 1) {
    if ((cellTile[cell] as number) >= 0) {
      cells.push(cell);
    }
  }
  cells.sort((a, b) => (cellScore[b] as number) - (cellScore[a] as number) || a - b);
  return [...new Set(cells.slice(0, most).map((cell) => cellTile[cell] as number))];
}

/** Of the nearest Tiles out of sight of every opponent those that lie least open, at most `most`. */
function hiddenTiles({ harm, taken, open, nearness }: Planning, { ways }: PlanUnit, most: number): number[] {
  const tiles: { readonly tile: number; readonly score: number }[] = [];
  for (let place = 1; place < ways.count && tiles.length < HIDDEN; place += 1) {
    const tile = ways.reached[place] as number;
    if ((harm[tile] as number) <= QUIET && taken[tile] === 0) {
      tiles.push({
        tile,
        score:
          (ways.cost[tile] as number) +
          4000 * PLANNING.open * open.at(tile) +
          PLANNING.besideWay * nearness.at(tile),
      });
    }
  }
  return tiles
    .sort((a, b) => a.score - b.score)
    .slice(0, most)
    .map(({ tile }) => tile);
}

/**
 * The Tile from which a Combatant goes on toward the nearest opponent, i.e. one that brings it nearer for little harm on
 * the way and there, out of sight or behind cover, and how much nearer it is; -1 for none.
 */
function forwardTile(
  planning: Planning,
  { ways, unit, steps, bold, toughness }: PlanUnit,
): { readonly tile: number; readonly nearer: number } {
  const { ground, harm, foes, taken, open, facts, nearness } = planning;
  const { hurt, taking } = facts;
  const near = PLANNING.near + (PLANNING.boldNear - PLANNING.near) * bold;
  const left = waysFrom(ground, [(foes[0] as PlanFoe).unit.at]);
  const scoreOf = (at: number): number => {
    lookAt(planning, at);
    const risk = ((hurt[at] as number) + PLANNING.rests * (taking[at] as number)) / toughness;
    return (
      Math.max(near, left.at(at)) +
      0.1 * (ways.cost[at] as number) +
      3000 * PLANNING.open * open.at(at) +
      PLANNING.besideWay * nearness.at(at) +
      PLANNING.risk * risk * risk
    );
  };
  const start = ways.reached[0] as number;
  hurt[start] = 0;
  let tile = -1;
  let least = scoreOf(start);
  for (let place = 1; place < ways.count; place += 1) {
    const at = ways.reached[place] as number;
    const from = ways.from[at] as number;
    const time = stepTime(ground, steps, from, at);
    hurt[at] = (hurt[from] as number) + ((harm[at] as number) * time * PLANNING.running) / TIME_UNIT;
    const score = taken[at] === 0 ? scoreOf(at) : Infinity;
    if (score < least) {
      least = score;
      tile = at;
    }
  }
  const now = left.at(unit.at);
  return {
    tile,
    nearer: tile < 0 || now === UNREACHED ? 0 : Math.max(near, now) - Math.max(near, left.at(tile)),
  };
}

/**
 * Lists what each Combatant of a Fire team may do; the first is to stay, and the second its Job, where it has one. A
 * Plan that is only adjusted offers no more than a few places near by besides.
 */
function fillOptions(
  planning: Planning,
  one: PlanUnit,
  job: TacticalJob | undefined,
  anew: boolean,
  change: number,
): void {
  const { ground, taken, facts } = planning;
  const { unit, ways, options } = one;
  const next = steppingTo(planning.sim, unit);
  const here = next >= 0 ? next : unit.at;
  const present = job === undefined ? here : tileIndex(ground, job.tile);
  // One that is Ducking on its way may do whatever saves it.
  const isPressed = unit.c.ducking && present !== here;
  const isTold = one.apart !== null;
  const add = (place: Place, way: readonly number[], extra: number): void => {
    const { tile } = place;
    const astray = isAstray(one, tile, tile === present);
    const changes = job === undefined || tile === present || isPressed ? 0 : change;
    const strays = astray ? (unit.c.ducking ? DUCKING_ASTRAY : ASTRAY) : 0;
    options.push({ ...optionOf(planning, one, place, way, changes + strays + extra), astray });
  };
  add(placeOn(planning, one, here), [here], 0);
  if (unit.c.unnerved !== null) {
    // Nobody has it do anything.
    return;
  }
  const offered = new Set([here]);
  const offer = (place: Place, way: readonly number[], extra = 0): void => {
    offered.add(place.tile);
    add(place, way, extra);
  };
  if (job !== undefined && present !== here && taken[present] === 0) {
    const posture = postureIndex({ kneeling: job.kneeling, lean: job.lean, ducking: false, figure: 0 });
    const on = job.way.indexOf(here);
    if (on >= 0 || ways.reaches(present)) {
      offer(placeOn(planning, one, present, posture), on >= 0 ? job.way.slice(on) : ways.wayTo(present));
    }
  }
  // Of the places that promise most those from which it really has a shot.
  let left = anew ? planning.sim.ai.planPlaces : PLANNING.placesNear;
  for (const tile of shootingTiles(planning, one, 2 * left)) {
    if (offered.has(tile)) {
      continue;
    }
    const place = placeOn(planning, one, tile);
    if (greatestOf(place.deal) >= LEAST_DEALT) {
      facts.offered[tile] = (facts.offered[tile] as number) + 1;
      offer(place, ways.wayTo(tile));
      left -= 1;
      if (left === 0) {
        break;
      }
    }
  }
  const covers = isTold
    ? shelteredTiles(planning, one, TOLD_COVERS)
    : hiddenTiles(planning, one, anew ? 2 : 1);
  for (const tile of covers) {
    if (!offered.has(tile)) {
      facts.offered[tile] = (facts.offered[tile] as number) + (isTold ? 1 : 0);
      offer(placeOn(planning, one, tile), ways.wayTo(tile));
    }
  }
  if (!anew || isTold) {
    return;
  }
  const forward = forwardTile(planning, one);
  if (forward.tile >= 0 && forward.nearer > 0 && !offered.has(forward.tile)) {
    offer(
      placeOn(planning, one, forward.tile),
      ways.wayTo(forward.tile),
      -PLANNING.progress * (1 + one.bold) * forward.nearer,
    );
  }
}

/** A Plan under way: which option each Combatant has, its Timing, and what it comes to. */
interface Draft {
  picks: number[];
  timing: PlanTiming;
  value: number;
}

/** What a Fire team is planned for: the opponents, its Combatants, and the numbers of the Forecast. */
interface Team {
  readonly units: readonly PlanUnit[];
  readonly foes: readonly PlanFoe[];
  readonly caution: number;
  readonly rules: ForecastRules;
  /** The distance from which on another of the Fire team takes nothing from a place, in Tiles. */
  readonly spacing: number;
  /** What each Plan that was weighed came to, by its Timing and which option each Combatant has in it. */
  readonly values: Map<number, number>;
}

const picked: PlanOption[] = [];

/** What it costs that a way goes over the Tile of one that stays there, as a share of one Combatant. */
const IN_THE_WAY = 0.25;

function valueOf(team: Team, picks: readonly number[], timing: PlanTiming): number {
  const { units, values } = team;
  let key = PLAN_TIMINGS.indexOf(timing);
  for (let i = 0; i < units.length; i += 1) {
    key = key * (units[i] as PlanUnit).options.length + (picks[i] as number);
  }
  let value = values.get(key);
  if (value === undefined) {
    value = weighed(team, picks, timing);
    if (key <= Number.MAX_SAFE_INTEGER) {
      values.set(key, value);
    }
  }
  return value;
}

function weighed(
  { units, foes, caution, rules, spacing }: Team,
  picks: readonly number[],
  timing: PlanTiming,
): number {
  picked.length = units.length;
  let staying = 0;
  let blocked = 0;
  let together = 0;
  for (let i = 0; i < units.length; i += 1) {
    const option = (units[i] as PlanUnit).options[picks[i] as number] as PlanOption;
    picked[i] = option;
    staying |= option.way.length === 1 ? 1 << i : 0;
  }
  for (let i = 0; i < units.length; i += 1) {
    const { x, y, past } = picked[i] as PlanOption;
    blocked += (past & staying) === 0 ? 0 : IN_THE_WAY;
    for (let j = 0; j < i; j += 1) {
      const other = picked[j] as PlanOption;
      const square = (x - other.x) * (x - other.x) + (y - other.y) * (y - other.y);
      together += closeness(square, spacing);
    }
  }
  if (probing.on) {
    probeCount('tai.forecast', 1);
  }
  return forecast(units, picked, foes, timing, caution, rules) - blocked - 2 * PLANNING.beside * together;
}

/** Gives a draft the Timing with which it comes to the most. */
function setTiming(team: Team, draft: Draft): void {
  for (const timing of PLAN_TIMINGS) {
    if (timing !== draft.timing) {
      const value = valueOf(team, draft.picks, timing);
      if (value > draft.value + 1e-6) {
        draft.timing = timing;
        draft.value = value;
      }
    }
  }
}

/** Whether nobody else has the Tile of an option. */
function isFree(units: readonly PlanUnit[], picks: readonly number[], of: number, tile: number): boolean {
  for (let i = 0; i < units.length; i += 1) {
    if (i !== of && (units[i] as PlanUnit).options[picks[i] as number]?.tile === tile) {
      return false;
    }
  }
  return true;
}

/** Changes one Combatant at a time while that makes a draft better. */
function improve(team: Team, draft: Draft): void {
  const { units } = team;
  const { picks } = draft;
  for (let round = 0; round < PLANNING.rounds; round += 1) {
    let better = false;
    for (let i = 0; i < units.length; i += 1) {
      const { options } = units[i] as PlanUnit;
      let best = picks[i] as number;
      for (let option = 0; option < options.length; option += 1) {
        if (option === best || !isFree(units, picks, i, (options[option] as PlanOption).tile)) {
          continue;
        }
        picks[i] = option;
        const value = valueOf(team, picks, draft.timing);
        if (value > draft.value + 1e-6) {
          draft.value = value;
          best = option;
          better = true;
        }
      }
      picks[i] = best;
    }
    if (!better) {
      return;
    }
  }
}

/** What a shot counts for in a first draft in which everybody goes where they have one: more than all it costs. */
const ATTACKS = 1e5;

/** The option of each Combatant that `score` likes best, nobody on the Tile of another. */
function draftBy(team: Team, score: (option: PlanOption, of: PlanUnit) => number): Draft {
  const { units } = team;
  const picks: number[] = units.map(() => 0);
  const used = new Set<number>();
  units.forEach((unit, i) => {
    let best = 0;
    let most = -Infinity;
    unit.options.forEach((option, place) => {
      // Nobody goes against what it was told in a first draft.
      const value = used.has(option.tile) ? -Infinity : score(option, unit) - (option.astray ? 1e6 : 0);
      if (value > most) {
        most = value;
        best = place;
      }
    });
    picks[i] = best;
    used.add((unit.options[best] as PlanOption).tile);
  });
  const draft: Draft = { picks, timing: 'alone', value: valueOf(team, picks, 'alone') };
  setTiming(team, draft);
  return draft;
}

const sumOf = (list: Float64Array): number => {
  let sum = 0;
  for (let at = 0; at < list.length; at += 1) {
    sum += list[at] as number;
  }
  return sum;
};

const greatestOf = (list: Float64Array): number => {
  let most = 0;
  for (let at = 0; at < list.length; at += 1) {
    most = Math.max(most, list[at] as number);
  }
  return most;
};

/** Of each opponent, whether some of a Fire team come to shoot past its cover while others have it behind that cover. */
const flankedOf = (picks: readonly PlanOption[], foes: Team['foes']): boolean[] =>
  foes.map(
    (_, k) =>
      picks.some(
        (option) => (option.deal[k] as number) > 0 && option.over[k] === 0 && option.way.length > 1,
      ) && picks.some((option) => (option.deal[k] as number) > 0 && option.over[k] === 1),
  );

/** What a Plan is about, for whoever looks on. */
function kindOf(team: Team, draft: Draft, searching: boolean): PlanKind {
  if (searching) {
    return 'search';
  }
  const { units, foes } = team;
  const goes = units.map((unit, i) => unit.options[draft.picks[i] as number] as PlanOption);
  if (goes.some((option, i) => option.way.length > 1 && (units[i] as PlanUnit).unit.c.stance === 'flank')) {
    return 'flank';
  }
  const attacks = goes.filter((option) => option.way.length > 1 && greatestOf(option.deal) > 0);
  if (attacks.length === 0) {
    return 'hold';
  }
  return flankedOf(goes, foes).includes(true) ? 'flank' : 'attack';
}

/**
 * TAI, Jobs: what one of a Fire team is there for, for whoever looks on: against the opponent from which it takes
 * most of those that the others go round, where there is one, and of all of them otherwise.
 */
function jobKindOf(
  plan: PlanKind,
  option: PlanOption,
  foes: Team['foes'],
  flanked: readonly boolean[],
): Pick<TacticalJob, 'kind' | 'against'> {
  const goes = option.way.length > 1;
  if (plan === 'hold') {
    return { kind: 'hold', against: null };
  }
  if (greatestOf(option.deal) <= 0) {
    const kind: JobKind =
      plan === 'search' ? 'search' : !goes ? 'watch' : plan === 'flank' ? 'goRound' : 'moveUp';
    return { kind, against: null };
  }
  let most = -1;
  for (let k = 0; k < foes.length; k += 1) {
    const isMore =
      most < 0 ||
      (flanked[k] === flanked[most]
        ? (option.deal[k] as number) > (option.deal[most] as number)
        : flanked[k] === true && (option.deal[k] as number) > 0);
    most = isMore ? k : most;
  }
  const foe = foes[most]?.unit;
  const against = foe === undefined || foe.standIn ? null : foe.c.id;
  const kind: JobKind =
    flanked[most] !== true || (option.deal[most] as number) <= 0
      ? 'attack'
      : option.over[most] === 1
        ? 'pin'
        : goes
          ? 'goRound'
          : 'attack';
  return { kind, against };
}

/** What a Combatant has left to run with: below a third of its Energy it walks where nobody sees it. */
export const isFresh = (sim: Sim, unit: Unit): boolean =>
  !unit.c.winded && 3 * unit.c.energyHundredths > energyCapacity(sim, unit);

/**
 * How surely an opponent stays where it is, from 0 to 1, by how long it has not made a Step as far as the side knows.
 */
function settledShare(sim: Sim, foe: Unit): number {
  const { c } = foe;
  if (foe.standIn) {
    return 0.3;
  }
  if (isSpotted(sim, foe)) {
    // At Begin nobody knows yet whether it comes by itself.
    const still = sim.time - (c.lastStep?.at ?? 0);
    return c.action?.kind === 'step' ? 0 : Math.min(1, still / 300) * (c.kneeling ? 1 : 0.5);
  }
  const age = c.contact === null ? 0 : sim.time - c.contact.at;
  return (c.kneeling ? 0.9 : 0.2) / (1 + age / 1500);
}

/** How likely an opponent stands where the side last knew it to be, from 0 to 1. */
function stayingShare(sim: Sim, foe: Unit): number {
  const { c } = foe;
  if (isSpotted(sim, foe)) {
    const goes = c.action?.kind === 'step' || (c.lastStep !== null && sim.time - c.lastStep.at <= 20);
    return goes ? 0.4 : 1;
  }
  const age = c.contact === null ? 0 : sim.time - c.contact.at;
  return c.kneeling ? 0.9 / (1 + age / 1500) : 0.5 / (1 + age / 400);
}

const squareOf = (
  a: { readonly x: number; readonly y: number },
  b: { readonly x: number; readonly y: number },
): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);

/**
 * The Tiles that an opponent may go over: from the one on which it was last known to be along the shortest way to the
 * nearest of the Fire team, and little further than where it has one of that Fire team in sight.
 */
function pathOf(sim: Sim, own: readonly Unit[], foe: Unit): number[] {
  const { ground } = sim;
  let nearest = own[0] as Unit;
  for (const unit of own) {
    if (squareOf(unit.c.tile, foe.c.tile) < squareOf(nearest.c.tile, foe.c.tile)) {
      nearest = unit;
    }
  }
  const left = waysFrom(ground, [nearest.at]);
  const path = [foe.at];
  let at = foe.at;
  let inSight = 0;
  while (path.length <= PLANNING.comes) {
    let next = -1;
    let least = left.at(at);
    for (let place = at * 8; place < at * 8 + 8; place += 1) {
      const to = ground.stepTo[place] as number;
      if (to >= 0 && left.at(to) < least) {
        least = left.at(to);
        next = to;
      }
    }
    if (next < 0 || next === nearest.at) {
      break;
    }
    at = next;
    path.push(at);
    if (own.some((unit) => hasSight(ground, at, unit.at, foe.sightRange))) {
      inSight += 1;
      if (inSight > 2) {
        break;
      }
    }
  }
  return path;
}

/** Where an opponent may stand, and with which body: where it was last known to be, and at three places on its way. */
function standsOf(
  sim: Sim,
  own: readonly Unit[],
  foe: Unit,
  key: string,
  arms: readonly string[],
): readonly Stand[] {
  const { ground } = sim;
  const { width } = ground;
  const stands: Stand[] = [];
  const add = (at: number, posture: number, toward: number, weight: number, comes: boolean): void => {
    stands.push({
      at,
      x: at % width,
      y: Math.floor(at / width),
      posture,
      toward,
      weight,
      comes,
      given: ratesOf(ground, `by ${at}/${posture} ${key}`),
      dealt: arms.map((each) => ratesOf(ground, `at ${at}/${posture} ${each}`)),
    });
  };
  const posture = postureIndex(postureOf(foe));
  if (foe.standIn) {
    add(foe.at, posture, -1, 0.5, false);
    return stands;
  }
  const stays = stayingShare(sim, foe);
  const path = stays < 1 ? pathOf(sim, own, foe) : [foe.at];
  const last = path.length - 1;
  const places = [...new Set([Math.ceil(last / 3), Math.ceil((2 * last) / 3), last])].filter(
    (place) => place > 0,
  );
  add(foe.at, posture, towardOf(foe.c.facing), places.length === 0 ? Math.max(stays, 0.6) : stays, false);
  for (const place of places) {
    const at = path[place] as number;
    const before = path[place - 1] as number;
    const toward = directionOf(
      (at % width) - (before % width),
      Math.floor(at / width) - Math.floor(before / width),
    );
    add(at, UPRIGHT, toward, (1 - stays) / places.length, true);
  }
  return stands;
}

/**
 * TAI, How a Fire team searches: whether a side looks for an opponent that it knows of rather than fights it: the one on the
 * Search Tile, or one that has been out of its sight and hearing for a while.
 */
export const isLookedFor = (sim: Sim, foe: Unit): boolean =>
  foe.standIn ||
  (!isSpotted(sim, foe) && (foe.c.contact === null || sim.time - foe.c.contact.at > sim.ai.lostContactTime));

/**
 * TAI, Forecast: whether the fight has started, i.e. somebody made a Fire, a Blow, or a Release. A Blow is no Fire, so a
 * fight hand to hand starts it too.
 */
const hasStarted = (sim: Sim): boolean =>
  sim.shots > 0 || sim.log.some(({ kind }) => kind === 'blow' || kind === 'release');

/**
 * TAI, Plans: the Plan that the Tactician of a side makes for a Fire team, where `sim` is the picture of the side,
 * `own` are its Combatants Able to fight, and `was` is the Plan it has. `anew` says whether it looks for another Plan
 * or only adjusts the present one; one that turns out much worse than it was when it was made is made anew all the
 * same.
 */
export function makePlan(
  sim: Sim,
  side: Side,
  fireTeam: FireTeam,
  own: readonly Unit[],
  was: TacticalPlan | null,
  anew: boolean,
): TacticalPlan {
  const name = anew || was === null ? 'tai.plan' : 'tai.adjust';
  const started = probing.on ? probeStart(name) : 0;
  const plan = planOf(sim, side, fireTeam, own, was, anew || was === null);
  if (probing.on) {
    probeEnd(name, started);
  }
  return plan ?? makePlan(sim, side, fireTeam, own, was, true);
}

function planOf(
  sim: Sim,
  side: Side,
  fireTeam: FireTeam,
  own: readonly Unit[],
  was: TacticalPlan | null,
  anew: boolean,
): TacticalPlan | null {
  const { ground } = sim;
  const { width } = ground;
  const others = sim.units.filter((unit) => unit.able && unit.c.side !== side);
  const searching = others.every((unit) => isLookedFor(sim, unit));
  // A Fire team grows no bolder while it searches, and is as bold as it was before once it finds somebody again.
  const engaged = was === null ? sim.time : was.engaged + (was.kind === 'search' ? sim.time - was.looked : 0);
  const { planPatience, planCaution, planBoldCaution } = sim.ai;
  // The Agents came to fight, so until the fight has started they wait for nobody: they are as bold as a Fire team
  // whose patience has run out, and grow careful from then on.
  const waited = Math.max(sim.time - engaged, side === 'agents' && !hasStarted(sim) ? planPatience : 0);
  const bold = Math.min(1, waited / planPatience);
  // What keeps a Fire team from going back and forth must not keep two that wait for each other where they are for good.
  const margin = Math.max(PLANNING.marginBold, (sim.ai.planMargin / 100) * (1 - bold));

  // The opponents: the nearest to the Fire team are fought. One that the side only looks for on the Search Tile counts
  // as if it were armed as the first of the Fire team is.
  const like = own[0] as Unit;
  const nearness = (foe: Unit): number =>
    own.reduce((least, unit) => Math.min(least, squareOf(unit.c.tile, foe.c.tile)), Infinity);
  const keys = own.map((unit) => shooterKey(unit, plansOf(sim, unit)));
  const arms = [...new Set(keys)];
  const foes: PlanFoe[] = others
    .map((unit) => ({ unit, near: nearness(unit) }))
    .sort((a, b) => a.near - b.near || a.unit.place - b.unit.place)
    .slice(0, sim.ai.planOpponents)
    .map(({ unit }): PlanFoe => {
      const armed = unit.standIn ? like : unit;
      const plans = plansOf(sim, armed);
      const seen = !unit.standIn && isSpotted(sim, unit);
      const key = shooterKey(armed, plans);
      return {
        unit,
        key,
        plans,
        range: unit.sightRange,
        open: openRatesOf(sim, armed),
        seen,
        settled: settledShare(sim, unit),
        stands: standsOf(sim, own, unit, key, arms),
        toughness: toughnessOf(sim, unit),
        worth: unit.standIn ? 0.5 : 1,
        press: pressOf(sim, armed),
        suppression: seen ? unit.c.suppressionHundredths : 0,
      };
    });
  const posts: Post[] = [];
  const watching: Watching[] = [];
  for (const foe of foes) {
    foe.stands.forEach((stand, place) => {
      posts.push({ foe, stand });
      const { at, toward, weight } = stand;
      watching.push({
        key: foe.unit.place * 4 + place,
        at,
        toward,
        sightRange: foe.range,
        rates: sharedRates(foe.open, weight),
      });
    });
  }
  for (const unit of others) {
    if (!foes.some((foe) => foe.unit === unit)) {
      watching.push({
        key: unit.place * 4,
        at: unit.at,
        toward: towardOf(unit.c.facing),
        sightRange: unit.sightRange,
        rates: openRatesOf(sim, unit),
      });
    }
  }
  const { harm } = watchedGround(sim, watching);

  // The Tiles that the rest of the side has or is to have.
  const taken = new Uint8Array(ground.size);
  const beside = nearnessFor(ground.size);
  const spacing = sim.ai.planSpacing;
  const goes = new Set<string>();
  for (const plan of sim.tacticians[side].plans) {
    if (plan.fireTeam !== fireTeam) {
      for (const job of plan.jobs) {
        goes.add(job.combatant);
        beside.add(ground, tileIndex(ground, job.tile), spacing);
      }
    }
  }
  for (const unit of sim.units) {
    if (unit.able && !unit.standIn && !own.includes(unit)) {
      taken[unit.at] = 1;
      if (unit.c.side === side && !goes.has(unit.c.id)) {
        beside.add(ground, unit.at, spacing);
      }
      const next = steppingTo(sim, unit);
      if (next >= 0) {
        taken[next] = 1;
      }
    }
  }
  for (const plan of sim.tacticians[side].plans) {
    if (plan.fireTeam !== fireTeam) {
      for (const job of plan.jobs) {
        taken[tileIndex(ground, job.tile)] = 1;
      }
    }
  }
  const middle = middleOf(posts.map(({ stand }) => stand));
  const open = openFor(ground.size);
  open.toward(ground, middle.x, middle.y);
  const standing = new Map(own.map((unit, place) => [unit.at, 1 << place]));
  const planning: Planning = {
    sim,
    ground,
    foes,
    posts,
    harm,
    open,
    nearness: beside,
    taken,
    standing,
    facts: factsFor(ground.size),
  };
  const retreats = side === 'agents' && sim.retreating;
  // Whom the side fights; and whether all of them are too far off for this Fire team to fight them from about here.
  const fought = searching ? others : others.filter((unit) => !isLookedFor(sim, unit));
  const isAway =
    !searching &&
    own.every((unit) => fought.every((foe) => squareOf(unit.c.tile, foe.c.tile) > PLANNING.away ** 2));
  /** The Goal Tile of the Fire team; null where it does best to stay about where it is. */
  const goalOf = (): number | null =>
    goalTile({
      sim,
      side,
      fireTeam,
      own,
      foes: fought,
      searching,
      was: was?.goal ?? null,
      harm,
      quiet: QUIET,
    });
  const closed = new Uint8Array(ground.size);
  for (const unit of sim.units) {
    // One that the side only looks for may have left its Tile since.
    const isThere = unit.c.side === side || !isLookedFor(sim, unit);
    if (unit.able && isThere && !own.includes(unit) && unit.c.action?.kind !== 'step') {
      closed[unit.at] = 1;
    }
  }

  const units = own.map((unit, place): PlanUnit => {
    const plans = plansOf(sim, unit);
    const steps = stepTimesOf(sim, unit, isFresh(sim, unit) && !searching ? 'sprint' : 'standard');
    const ways = waysFor(ground.size, place);
    const next = steppingTo(sim, unit);
    const start = next >= 0 ? next : unit.at;
    const apart = apartOf(sim, unit, middle);
    const isFar = retreats || (apart !== null && apart(start, true) > 0);
    ways.search(ground, {
      start,
      steps,
      harm,
      // Nobody is known to watch the ground round a Search Tile.
      weight: searching ? PLANNING.searchWeight : sim.ai.watchedGroundWeight,
      closed,
      flames: sim.flames,
      limit: UNREACHED - 1,
      most: isFar ? ground.size : anew ? PLANNING.reach : PLANNING.reachNear,
    });
    return {
      unit,
      apart,
      nearest: apart === null ? 0 : nearestOf(apart, ways, taken),
      // Whoever was told to advance does so as if its patience had run out.
      bold: unit.c.stanceChoice === 'advance' ? 1 : bold,
      arms: arms.indexOf(keys[place] as string),
      plans,
      open: openRatesOf(sim, unit),
      steps,
      ways,
      options: [],
      toughness: toughnessOf(sim, unit),
      worth: 1,
      press: pressOf(sim, unit),
      suppression: unit.c.suppressionHundredths,
    };
  });
  const against = foes
    .filter((foe) => !foe.unit.standIn)
    .map(({ unit, seen, stands }) => ({
      combatant: unit.c.id,
      tile: unit.at,
      comes: !seen || stands.length > 1,
      health: Math.max(0, unit.c.healthHundredths),
    }));
  if (retreats) {
    return { ...retreatPlan(planning, fireTeam, units, engaged), against };
  }
  const jobs = new Map(was?.jobs.map((job) => [job.combatant, job]));
  /** The Plan in which the Fire team moves up to its Goal Tile; null where it has none. */
  const moveUpPlan = (): TacticalPlan | null => {
    const goal = goalOf();
    if (goal === null) {
      return null;
    }
    const to = moveUpWays(planning, units, fought, goal, closed);
    return wayLeft(units, to.left) >= UNREACHED
      ? null
      : { ...goalPlan(planning, fireTeam, units, jobs, engaged, to), against };
  };
  if (searching) {
    return goalPlan(planning, fireTeam, units, jobs, engaged, searchWays(planning, units, fought, goalOf()));
  }
  const goesUp = isAway ? moveUpPlan() : null;
  if (goesUp !== null) {
    return goesUp;
  }
  /** A Plan in which nobody has anything to do gives way to one in which the Fire team moves up to its Goal Tile. */
  const orMovesUp = (plan: TacticalPlan): TacticalPlan =>
    plan.kind !== 'hold' || isInFight(sim, own, fought) ? plan : (moveUpPlan() ?? plan);
  const isOutdated =
    was !== null && foes.some((foe) => !was.against.some(({ combatant }) => combatant === foe.unit.c.id));
  const change = (isOutdated ? PLANNING.changeAnew : PLANNING.change) * (1 - bold);
  for (const one of units) {
    fillOptions(planning, one, jobs.get(one.unit.c.id), anew, change);
  }
  const team: Team = {
    units,
    foes,
    // It falls on once the patience has run out, so that one side comes in the end.
    caution: Math.max(
      PLANNING.leastCaution,
      (planCaution + ((planBoldCaution - planCaution) * waited) / planPatience) / 100,
    ),
    rules: {
      duckingStart: sim.strain.duckingStart,
      duckingEnd: sim.strain.duckingEnd,
      suppressionFade: sim.strain.suppressionFade,
      hunkered: 0.05,
      flat: PLANNING.flat,
    },
    spacing: sim.ai.planSpacing,
    values: new Map(),
  };

  // The present Plan: each goes on with its Job, and waits for the others where they have not gone on yet.
  const timed = was !== null && was.went === null ? was.timing : 'alone';
  const present: Draft = {
    picks: units.map((one) => {
      const job = jobs.get(one.unit.c.id);
      const tile = job === undefined ? -1 : tileIndex(ground, job.tile);
      return Math.max(
        0,
        one.options.findIndex((each) => each.tile === tile),
      );
    }),
    timing: timed,
    value: 0,
  };
  present.value = valueOf(team, present.picks, timed);
  if (!anew && was !== null) {
    if (present.value < was.value - PLANNING.letdown) {
      return null;
    }
    const adjusted: Draft = { ...present, picks: [...present.picks] };
    improve(team, adjusted);
    const better = adjusted.value > present.value + margin ? adjusted : present;
    // It is measured against what it was when it was made, or against what it has become since if that is more.
    return orMovesUp(
      finished(sim, fireTeam, team, better, better === present ? was : null, {
        searching,
        engaged,
        against,
        middle,
        made: was.made,
        value: Math.max(was.value - 0.02, better.value),
        was,
      }),
    );
  }

  // First drafts: the present Plan, each in its best place, everybody where they have a shot, everybody out of sight,
  // everybody as they stand, and half of them round either side. The second stands for what no change of one Combatant
  // at a time leads to: that an attack pays only where all come at once.
  const drafts: Draft[] = [];
  const add = (score: (option: PlanOption, of: PlanUnit) => number): void => {
    drafts.push(draftBy(team, score));
  };
  const shooting = (option: PlanOption): number =>
    greatestOf(option.deal) - 0.5 * sumOf(option.take) - 0.05 * (option.ready + option.run);
  add(shooting);
  add((option) => shooting(option) + (greatestOf(option.deal) > 0 ? ATTACKS : 0));
  add((option) => -sumOf(option.take) - 0.1 * (option.ready + option.run) - 1e4 * option.cost);
  add((option) => (option.way.length === 1 ? 1 : 0));
  const centre = middleOf(units.map(({ unit }) => unit.c.tile));
  const ax = centre.x - middle.x;
  const ay = centre.y - middle.y;
  const sideOf = (tile: number): number => {
    const x = (tile % width) - middle.x;
    const y = Math.floor(tile / width) - middle.y;
    return ax * y - ay * x;
  };
  const order = units
    .map((one, i) => ({ i, turn: sideOf(one.unit.at) }))
    .sort((a, b) => a.turn - b.turn || a.i - b.i);
  const half = Math.ceil(units.length / 2);
  for (const sign of [1, -1]) {
    const going = new Set(
      (sign === 1 ? order.slice(-half) : order.slice(0, half)).map(({ i }) => units[i] as PlanUnit),
    );
    add((option, of) => {
      const turned = sign * sideOf(option.tile) > 0.3 * (ax * ax + ay * ay);
      return shooting(option) + (going.has(of) === turned ? 400 : 0);
    });
  }
  drafts.sort((a, b) => b.value - a.value);
  const tried: Draft[] = [...drafts.slice(0, 3), { ...present, picks: [...present.picks] }];
  let chosen: Draft = present;
  let most = present.value + (isOutdated ? Math.min(PLANNING.marginAnew, margin) : margin);
  for (const draft of tried) {
    improve(team, draft);
    const { timing } = draft;
    setTiming(team, draft);
    if (draft.timing !== timing) {
      improve(team, draft);
    }
    if (draft.value > most) {
      most = draft.value;
      chosen = draft;
    }
  }
  return orMovesUp(
    finished(sim, fireTeam, team, chosen, chosen === present ? was : null, {
      searching,
      engaged,
      against,
      middle,
      made: sim.time,
      value: chosen.value,
      was,
    }),
  );
}

/** The middle of some Tiles, in whole Tiles. */
function middleOf(tiles: readonly { readonly x: number; readonly y: number }[]): { x: number; y: number } {
  let x = 0;
  let y = 0;
  for (const tile of tiles) {
    x += tile.x;
    y += tile.y;
  }
  return { x: Math.round(x / tiles.length), y: Math.round(y / tiles.length) };
}

/** Turns a draft into the Plan that the state holds. `kept` is the present Plan where the draft is that one. */
function finished(
  sim: Sim,
  fireTeam: FireTeam,
  team: Team,
  draft: Draft,
  kept: TacticalPlan | null,
  about: {
    readonly searching: boolean;
    readonly engaged: number;
    readonly against: TacticalPlan['against'];
    /** The middle of where the opponents may stand. */
    readonly middle: { readonly x: number; readonly y: number };
    readonly made: number;
    readonly value: number;
    /** The Plan before this one. */
    readonly was: TacticalPlan | null;
  },
): TacticalPlan {
  const { units } = team;
  const { ground } = sim;
  const picks = units.map((one, i) => one.options[draft.picks[i] as number] as PlanOption);
  const waiting = picks.filter((option) => option.joins);
  const timing: PlanTiming = waiting.length > 1 ? draft.timing : 'alone';
  const longest = Math.max(0, ...waiting.map((option) => option.run));
  // No two wait on one Tile: whoever has further to go from there waits behind the other, and nobody on a Tile that
  // another stands on and cannot wait behind.
  const waits = new Map<PlanUnit, number>();
  if (timing !== 'alone') {
    const inOrder = units
      .map((one, i) => ({ one, option: picks[i] as PlanOption }))
      .filter(({ option }) => option.joins)
      .sort((a, b) => a.option.run - b.option.run);
    const held = new Map<number, { readonly one: PlanUnit; readonly option: PlanOption }>();
    const steps = [...inOrder];
    for (const { one, option } of inOrder) {
      waits.set(one, option.waits);
    }
    for (let next = steps.shift(); next !== undefined; next = steps.shift()) {
      let at = waits.get(next.one) as number;
      let other = held.get(next.option.way[at] as number);
      while (other !== undefined && at > 0) {
        at -= 1;
        other = held.get(next.option.way[at] as number);
      }
      waits.set(next.one, at);
      held.set(next.option.way[at] as number, next);
      if (other !== undefined && (waits.get(other.one) as number) > 0) {
        waits.set(other.one, (waits.get(other.one) as number) - 1);
        steps.unshift(other);
      }
    }
  }
  const looks = lookouts(
    ground,
    picks.map((option) => (greatestOf(option.deal) > 0 ? null : option.tile)),
    about.middle.x,
    about.middle.y,
  );
  const plan = kindOf(team, draft, about.searching);
  const flanked = plan === 'flank' ? flankedOf(picks, team.foes) : team.foes.map(() => false);
  const jobs = units.map((one, i): TacticalJob => {
    const option = picks[i] as PlanOption;
    const before = kept?.jobs.find((job) => job.combatant === one.unit.c.id);
    const tile = tileAt(ground, option.tile);
    const health = one.unit.c.healthHundredths;
    const { ducking } = one.unit.c;
    const what = jobKindOf(plan, option, team.foes, flanked);
    if (before !== undefined && before.tile.x === tile.x && before.tile.y === tile.y) {
      return { ...before, ...what, health, ducking };
    }
    const body = POSTURES[option.posture] as (typeof POSTURES)[number];
    const at = waits.get(one);
    return {
      combatant: one.unit.c.id,
      ...what,
      tile,
      kneeling: body.kneeling,
      lean: body.lean,
      facing: looks[i] as Facing | null,
      way: option.way,
      waits: at ?? null,
      after: at === undefined ? 0 : startAfter(timing, option.run, longest),
      health,
      ducking,
      trail: [],
      busy: 0,
    };
  });
  const { was } = about;
  return {
    fireTeam,
    kind: plan,
    timing,
    goal: null,
    round: null,
    since: jobs.every((job) => job.waits === null)
      ? null
      : was !== null && was.went === null && was.since !== null
        ? was.since
        : sim.time,
    made: about.made,
    looked: sim.time,
    value: Math.round(1000 * about.value) / 1000,
    due: sim.time,
    went: kept === null ? null : kept.went,
    engaged: about.engaged,
    against: about.against,
    jobs,
  };
}

/** How long the way from each Tile to one Tile is, in Ticks. */
interface WaysField {
  at(tile: number): number;
}

/**
 * TAI, Goal Tiles: whether a Fire team is in the fight: one of it has an opponent that its side fights in sight, or is
 * in the sight of one, by the Tiles on which they stand.
 */
export const isInFight = (sim: Sim, own: readonly Unit[], foes: readonly Unit[]): boolean =>
  own.some((unit) =>
    foes.some((foe) => hasSight(sim.ground, foe.at, unit.at, Math.max(foe.sightRange, unit.sightRange))),
  );

/** TAI, Goal Tiles: where a Fire team goes that has nobody to fight, and by which ways. */
interface GoalWays {
  readonly kind: 'search' | 'moveUp';
  readonly goal: number;
  /** The ways to the Goal Tile. */
  readonly left: WaysField;
  /** Whether nobody that may see the Fire team is near, so that nobody stays behind to cover the others. */
  readonly isFar: boolean;
}

/** The place of the ways to a Goal Tile among those kept, behind those of the Combatants of a Fire team. */
const GOAL_WAYS = 40;

/**
 * The ways of a Fire team that searches; without a Goal Tile that it has a way to, it goes to the nearest of those for
 * whom its side looks.
 */
function searchWays(
  { ground }: Planning,
  units: readonly PlanUnit[],
  foes: readonly Unit[],
  goal: number | null,
): GoalWays {
  const sought = foes.map((unit) => {
    const left = waysFrom(ground, [unit.at]);
    return { unit, left, long: wayLeft(units, left) };
  });
  const nearest = sought.reduce((least, one) => (one.long < least.long ? one : least));
  const isFar = nearest.long > ground.steps.standard.straight * nearest.unit.sightRange;
  const left = goal === null ? null : waysFrom(ground, [goal]);
  return goal === null || left === null || wayLeft(units, left) >= UNREACHED
    ? { kind: 'search', goal: nearest.unit.at, left: nearest.left, isFar }
    : { kind: 'search', goal, left, isFar };
}

/** The ways of a Fire team that moves up: round what the opponents watch. */
function moveUpWays(
  { sim, ground, harm }: Planning,
  units: readonly PlanUnit[],
  foes: readonly Unit[],
  goal: number,
  closed: Uint8Array,
): GoalWays {
  // They are searched for from the Goal Tile to where the Fire team stands.
  const ways = waysFor(ground.size, GOAL_WAYS);
  ways.search(ground, {
    start: goal,
    steps: ground.steps.standard,
    harm,
    weight: sim.ai.watchedGroundWeight,
    closed,
    flames: sim.flames,
    limit: UNREACHED - 1,
    most: ground.size,
  });
  const isFar = units.every(({ unit }) =>
    foes.every((foe) => squareOf(unit.c.tile, foe.c.tile) > foe.sightRange ** 2),
  );
  return { kind: 'moveUp', goal, left: { at: (tile) => ways.cost[tile] as number }, isFar };
}

/** The shortest way that one of a Fire team has to where the ways of a field lead. */
const wayLeft = (units: readonly PlanUnit[], left: WaysField): number =>
  units.reduce((least, { unit }) => Math.min(least, left.at(unit.at)), UNREACHED);

/** How much further from the Goal Tile one of those that cover the others goes for better cover, in Ticks. */
const GOES_BACK = 50;

/**
 * TAI, How a Fire team searches: has those of a Fire team that would get in each other's way, e.g. at a Doorway, exchange the
 * Tiles they are to go to: where one stays, or goes the other way, on the Tile that another has to pass, it goes on in
 * the place of that one, which then takes over its Tile. No exchange makes the ways longer.
 */
function untangle(units: readonly PlanUnit[], targets: Map<PlanUnit, number>): void {
  const startOf = ({ ways }: PlanUnit): number => ways.reached[0] as number;
  const standing = new Map(units.map((one) => [startOf(one), one]));
  for (let round = 0, isDone = false; !isDone && round < units.length; round += 1) {
    isDone = true;
    for (const one of units) {
      const target = targets.get(one) as number;
      const way = one.ways.wayTo(target);
      for (let at = way.length - 1; at > 0; at -= 1) {
        const other = standing.get(way[at] as number);
        if (other === undefined || !other.ways.reaches(target)) {
          continue;
        }
        const its = targets.get(other) as number;
        const now = (one.ways.cost[target] as number) + (other.ways.cost[its] as number);
        if (
          its === startOf(other) ||
          (one.ways.reaches(its) &&
            (other.ways.cost[target] as number) + (one.ways.cost[its] as number) < now)
        ) {
          targets.set(one, its);
          targets.set(other, target);
          isDone = false;
          break;
        }
      }
    }
  }
}

/**
 * TAI, How a Fire team searches, Goal Tiles: in a Fire team that searches or moves up those furthest from its Goal Tile go
 * on past the others, from cover to cover and no further ahead than those can help them, while the others look out from
 * behind cover; where whoever may see them is too far off for that, they all go on; and nobody goes through a Doorway
 * before one of them has looked in.
 */
function goalPlan(
  planning: Planning,
  fireTeam: FireTeam,
  units: readonly PlanUnit[],
  present: ReadonlyMap<string, TacticalJob>,
  engaged: number,
  { kind, goal, left, isFar }: GoalWays,
): TacticalPlan {
  const { sim, ground, harm, open, taken, nearness } = planning;
  const startOf = ({ ways }: PlanUnit): number => ways.reached[0] as number;
  const held = new Set<number>();
  const targets = new Map<PlanUnit, number>();
  // Whoever was told where to be goes there, and the others search without it.
  for (const one of units) {
    if (one.apart !== null) {
      const job = present.get(one.unit.c.id);
      const has = job === undefined ? -1 : tileIndex(ground, job.tile);
      const keeps =
        has >= 0 && taken[has] === 0 && !held.has(has) && one.ways.reaches(has) && !isAstray(one, has, true);
      const target =
        one.unit.c.unnerved !== null
          ? startOf(one)
          : keeps
            ? has
            : (shelteredTiles(planning, one, units.length).find((tile) => !held.has(tile)) ?? startOf(one));
      held.add(target);
      targets.set(one, target);
    }
  }
  const byWay = (field: WaysField) => (a: PlanUnit, b: PlanUnit) =>
    field.at(startOf(a)) - field.at(startOf(b)) || a.unit.place - b.unit.place;
  const searching = units.filter((one) => one.apart === null && !targets.has(one)).sort(byWay(left));
  const able = searching.filter((one) => one.unit.c.unnerved === null && left.at(startOf(one)) !== UNREACHED);
  for (const one of searching) {
    if (!able.includes(one)) {
      targets.set(one, startOf(one));
      held.add(startOf(one));
    }
  }
  const [foremost] = able;
  // Far from whoever may be there nobody sees them yet, so nobody stays behind to cover the others.
  const covering = isFar ? [] : able.slice(0, Math.floor(able.length / 2));
  /** For each Tile from which one looks in at a Doorway: its Lean and the Facing through it, each by its place. */
  const leans = new Map<number, { readonly lean: number; readonly through: number }>();
  /**
   * Has somebody look in past the edge of a Doorway: one of those that cover the others, where it is beside it, or else
   * the Combatant that is to go through. Gives the Tile to which that one goes for this; −1 where it stays meanwhile.
   */
  const looksIn = ({ ways }: PlanUnit, { posts, through }: DoorwayOnWay): number => {
    const beside = posts.find(({ tile }) => covering.some((one) => targets.get(one) === tile));
    const [nearest] = posts
      .filter(({ tile }) => taken[tile] === 0 && !held.has(tile) && ways.reaches(tile))
      .sort((a, b) => (ways.cost[a.tile] as number) - (ways.cost[b.tile] as number));
    const post = beside ?? nearest;
    if (post === undefined) {
      return -1;
    }
    leans.set(post.tile, { lean: post.lean, through });
    return beside === undefined ? post.tile : -1;
  };
  /**
   * Whether a Combatant still stands where it was to go on from, e.g. before a closed Door with an opponent right
   * behind it, which nobody steps through: it then gives way, so that the Door opens from the other side.
   */
  const isStuck = (one: PlanUnit): boolean => {
    const job = present.get(one.unit.c.id);
    return job !== undefined && job.way.length > 1 && job.way[0] === startOf(one);
  };
  const isLookedInAt = ({ posts }: DoorwayOnWay): boolean =>
    posts.some(({ tile, lean }) =>
      able.some(({ unit }) => unit.at === tile && unit.c.lean === DIRECTIONS[lean]),
    );
  /** The Tile that suits a Combatant best among those that it reaches and `counts` takes, by how good its way is. */
  const bestTile = (
    one: PlanUnit,
    counts: (tile: number, way: number) => boolean,
    wayOf: (tile: number) => number,
  ): number => {
    const { ways } = one;
    let best = -1;
    let least = Infinity;
    for (let place = 0; place < ways.count; place += 1) {
      const tile = ways.reached[place] as number;
      if (taken[tile] !== 0 || held.has(tile) || !counts(tile, left.at(tile))) {
        continue;
      }
      const score =
        PLANNING.shelter * open.at(tile) +
        ((harm[tile] as number) > QUIET ? 150 : 0) +
        PLANNING.besideWay * nearness.at(tile) +
        wayOf(tile);
      if (score < least) {
        least = score;
        best = tile;
      }
    }
    return best;
  };
  /** Where one of those that cover the others waits: looking in at a Doorway, or in better cover near by. */
  const coverOf = (one: PlanUnit): number => {
    const { unit, ways } = one;
    const { lean, facing } = unit.c;
    const start = startOf(one);
    if (lean !== null && !isStuck(one)) {
      // It goes on looking in where the others went.
      leans.set(start, { lean: DIRECTIONS.indexOf(lean), through: FACINGS.indexOf(facing) });
      return start;
    }
    return bestTile(
      one,
      (tile, way) => (ways.cost[tile] as number) <= 200 && way <= left.at(start) + GOES_BACK,
      (tile) => (tile === start ? -40 : 0.5 * (ways.cost[tile] as number)),
    );
  };
  const furthest = foremost === undefined ? 0 : left.at(startOf(foremost)) - sim.ai.searchReach;
  /** Where one of those that go on goes: past the others, but to look in at a Doorway first. */
  const goesTo = (one: PlanUnit): number => {
    const { ways } = one;
    const nearest = Math.max(0, left.at(startOf(one)) - PLANNING.searchLeast);
    const target = bestTile(
      one,
      (_, way) => way <= nearest && way >= furthest,
      (tile) => left.at(tile) + 0.1 * (ways.cost[tile] as number),
    );
    const doorway = target < 0 ? null : doorwayOn(ground, ways.wayTo(target));
    return doorway === null || isLookedInAt(doorway) ? target : looksIn(one, doorway);
  };
  for (const one of able) {
    const target = covering.includes(one) || isStuck(one) ? coverOf(one) : goesTo(one);
    targets.set(one, target < 0 ? startOf(one) : target);
    held.add(targets.get(one) as number);
    nearness.add(ground, targets.get(one) as number, sim.ai.planSpacing);
  }
  untangle(able, targets);
  const { x, y } = tileAt(ground, goal);
  const looks = lookouts(
    ground,
    units.map((one) => targets.get(one) as number),
    x,
    y,
  );
  const jobs = units.map((one, i): TacticalJob => {
    const target = targets.get(one) as number;
    const leaning = leans.get(target);
    return {
      combatant: one.unit.c.id,
      kind: covering.includes(one) || isStuck(one) ? 'watch' : kind === 'moveUp' ? 'moveUp' : 'search',
      against: null,
      tile: tileAt(ground, target),
      kneeling: true,
      lean: leaning === undefined ? null : (DIRECTIONS[leaning.lean] as Direction),
      facing: leaning === undefined ? (looks[i] as Facing) : (FACINGS[leaning.through] as Facing),
      way: one.ways.wayTo(target),
      waits: null,
      after: 0,
      health: one.unit.c.healthHundredths,
      ducking: one.unit.c.ducking,
      trail: [],
      busy: 0,
    };
  });
  return {
    fireTeam,
    kind,
    timing: 'alone',
    goal,
    round: null,
    made: sim.time,
    looked: sim.time,
    value: 0,
    due: sim.time,
    went: null,
    since: null,
    engaged,
    against: [],
    jobs,
  };
}

/** TAI, Retreat of the Agents' side: each goes to the Tile of its Starting area that it reaches by the safest way. */
function retreatPlan(
  { sim, ground, taken }: Planning,
  fireTeam: FireTeam,
  units: readonly PlanUnit[],
  engaged: number,
): TacticalPlan {
  const held = new Set<number>();
  const jobs = units.map(({ unit, ways }): TacticalJob => {
    let target = unit.at;
    for (let place = 0; place < ways.count; place += 1) {
      const tile = ways.reached[place] as number;
      if (areaOf(ground, tile) === unit.c.side && taken[tile] === 0 && !held.has(tile)) {
        target = tile;
        break;
      }
    }
    held.add(target);
    return {
      combatant: unit.c.id,
      kind: 'fallBack',
      against: null,
      tile: tileAt(ground, target),
      kneeling: true,
      lean: null,
      facing: null,
      way: ways.wayTo(target),
      waits: null,
      after: 0,
      health: unit.c.healthHundredths,
      ducking: unit.c.ducking,
      trail: [],
      busy: 0,
    };
  });
  return {
    fireTeam,
    kind: 'fallBack',
    goal: null,
    round: null,
    since: null,
    timing: 'alone',
    made: sim.time,
    looked: sim.time,
    value: 0,
    due: sim.time,
    went: null,
    engaged,
    against: [],
    jobs,
  };
}
