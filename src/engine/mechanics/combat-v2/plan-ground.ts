/**
 * TAI, Plans: the ground as a Plan reads it. `watchedGround` gives, for each Tile, the harm that the opponents a side
 * knows of would do there to a Combatant that stands in the open, and `SafeWays` finds the ways that keep out of that
 * harm: a Step onto watched ground counts for as much longer as the harm it costs is worth, so that a way goes round
 * behind a Wall where there is one to go round behind, and crosses watched ground where there is none.
 *
 * Every harm is a whole number of hundredths of health for each Time Unit, and every time a whole number of Ticks, so
 * that the same fight gives the same Plans on every machine.
 */
import { cos, sin } from '../../../kernel/index.ts';
import { COVER_DIRECTIONS, directionOf, lengthPlaceOf, shownShare, tableInTheOpen } from './estimate.ts';
import { FACINGS, type Facing } from './geometry.ts';
import {
  POSTURES,
  UNREACHED,
  handOn,
  hasCornerLean,
  lineOpen,
  seenFrom,
  seerOn,
  tilesIn,
  type Ground,
} from './ground.ts';
import type { StepTimes } from './movement.ts';
import { TIME_UNIT, type WeaponHandling } from './shots.ts';
import { damageRateOf, plansOf, type ShooterPlans } from './tactical-ai.ts';
import type { Sim, Unit } from './tactical-sim.ts';

/** The squares of the distances, in Tiles, that `openRatesOf` holds a Damage rate for: up to 45 Tiles. */
const SQUARES = 2048;

/** What `openRatesOf` worked out for each Weapon handling, by the accuracy and the damage of the shooter. */
const openRatesKept = new WeakMap<WeaponHandling, Map<string, Int32Array>>();

/**
 * TAI, Plans, Watched ground: the Damage rates, in hundredths, of a Kneeling shooter against a Combatant that stands in
 * the open, by the square of the distance between them in Tiles.
 */
export function openRatesOf(sim: Sim, unit: Unit): Int32Array {
  return openRates(unit.c.handling, plansOf(sim, unit));
}

function openRates(handling: WeaponHandling, plans: ShooterPlans): Int32Array {
  let kept = openRatesKept.get(handling);
  if (kept === undefined) {
    kept = new Map();
    openRatesKept.set(handling, kept);
  }
  const key = `${plans.accuracy} ${plans.damage}`;
  let rates = kept.get(key);
  if (rates === undefined) {
    const table = tableInTheOpen(0);
    rates = Int32Array.from({ length: SQUARES }, (_, square) =>
      damageRateOf(plans.kneeling, plans.damage, table, lengthPlaceOf(Math.max(1, square)), 100),
    );
    kept.set(key, rates);
  }
  return rates;
}

/** The rates of `openRatesOf` in fourths of themselves, kept for each list of them. */
const sharedKept = new WeakMap<Int32Array, Int32Array[]>();

/** TAI, Plans, Watched ground: Damage rates that count for a share from 0 to 1, rounded to a fourth. */
export function sharedRates(rates: Int32Array, share: number): Int32Array {
  const fourths = Math.max(0, Math.min(4, Math.round(4 * share)));
  if (fourths === 4) {
    return rates;
  }
  let kept = sharedKept.get(rates);
  if (kept === undefined) {
    kept = [1, 2, 3].map((each) => rates.map((rate) => Math.floor((rate * each) / 4)));
    kept.unshift(new Int32Array(rates.length));
    sharedKept.set(rates, kept);
  }
  return kept[fourths] as Int32Array;
}

/** TAI, Plans, Watched ground: what the opponents a side knows of see, and the harm they would do there. */
export interface WatchedGround {
  /** For each Tile: the harm to a Combatant that stands there in the open, in hundredths of health for a Time Unit. */
  readonly harm: Int32Array;
}

/** One opponent as a watched ground holds it: what it saw, and the rates by which it was counted. */
interface Watcher {
  readonly seen: Int32Array;
  readonly at: number;
  readonly toward: number;
  readonly rates: Int32Array;
}

/**
 * How far to either side of where it looks an opponent notices others, in directions of the set of COVER_DIRECTIONS.
 */
const CONE = 5;
/** What counts of the harm on ground that an opponent would have to turn to first, as a share in hundredths. */
const ASIDE = 40;

/** Whether the direction from an opponent that looks toward `toward` lies where it notices others; -1 is all round. */
export function isInCone(toward: number, direction: number): boolean {
  if (toward < 0) {
    return true;
  }
  const apart = Math.abs(toward - direction);
  return Math.min(apart, COVER_DIRECTIONS - apart) <= CONE;
}

/**
 * The watched ground last worked out for what a side knows, with the opponents it was worked out for: one opponent that
 * makes a Step changes what it alone adds, so the harm of the others is not added up again. It follows from the state,
 * so the state holds none of it.
 */
const watchedKept = new WeakMap<
  Sim,
  { readonly ground: Ground; readonly watchers: Map<number, Watcher>; readonly harm: Int32Array }
>();

/** Adds what a watcher does to the harm of each Tile it sees, or with a `sign` of −1 takes it away again. */
function count(ground: Ground, harm: Int32Array, { seen, at, toward, rates }: Watcher, sign: 1 | -1): void {
  const { width } = ground;
  const x = at % width;
  const y = (at - x) / width;
  for (let place = 0; place < seen.length; place += 1) {
    const tile = seen[place] as number;
    const tx = tile % width;
    const dx = tx - x;
    const dy = (tile - tx) / width - y;
    const rate = rates[Math.min(SQUARES - 1, dx * dx + dy * dy)] as number;
    const counts = isInCone(toward, directionOf(dx, dy)) ? rate : Math.ceil((rate * ASIDE) / 100);
    harm[tile] = (harm[tile] as number) + sign * counts;
  }
}

/** An opponent that watches ground: where it is taken to stand, how far it sees, and what it would do. */
export interface Watching {
  /** What tells it, and the Tile it is taken to stand on, apart from the others. */
  readonly key: number;
  readonly at: number;
  /** The direction it looks in, of the set of COVER_DIRECTIONS; -1 for one that looks all round. */
  readonly toward: number;
  readonly sightRange: number;
  readonly rates: Int32Array;
}

/**
 * TAI, Plans, Watched ground: what the opponents in `watching` watch, as the side that `sim` is the picture of knows.
 */
export function watchedGround(sim: Sim, watching: readonly Watching[]): WatchedGround {
  const { ground } = sim;
  let kept = watchedKept.get(sim);
  if (kept === undefined || kept.ground !== ground) {
    kept = { ground, watchers: new Map(), harm: new Int32Array(ground.size) };
    watchedKept.set(sim, kept);
  }
  const { watchers, harm } = kept;
  const present = new Set<number>();
  for (const { key, at, toward, sightRange, rates } of watching) {
    present.add(key);
    const was = watchers.get(key);
    if (was !== undefined && was.at === at && was.toward === toward && was.rates === rates) {
      continue;
    }
    if (was !== undefined) {
      count(ground, harm, was, -1);
    }
    const watcher: Watcher = { seen: seenFrom(ground, seerOn(ground, at, sightRange)), at, toward, rates };
    count(ground, harm, watcher, 1);
    watchers.set(key, watcher);
  }
  for (const [key, watcher] of watchers) {
    if (!present.has(key)) {
      count(ground, harm, watcher, -1);
      watchers.delete(key);
    }
  }
  return kept;
}

/** TAI, Plans, Places: the directions and the distances, in Tiles, by which it is told how far a Tile lies open. */
const SPOKES = 16;
const RINGS = [5, 12, 24] as const;
const spokeEnds = Array.from({ length: SPOKES }, (_, spoke) => {
  const angle = (2 * Math.PI * spoke) / SPOKES;
  return RINGS.map((far) => ({
    dx: Math.round(far * cos(angle)),
    dy: Math.round(far * sin(angle)),
  }));
});
/** What a direction counts for, by how many of SPOKES it lies off the one toward the opponents. */
const SPOKE_WEIGHTS = [1, 0.92, 0.71, 0.38, 0.1, 0.1, 0.1, 0.1, 0.1] as const;
const SPOKE_WEIGHT = 1 + 2 * (0.92 + 0.71 + 0.38 + 0.1 + 0.1 + 0.1 + 0.1) + 0.1;
/**
 * How much further a Tile beside a closed Door counts as lying open: whoever stands there is met first by whoever opens
 * the Door, and as long as it stands there nobody opens the Door from the other side at all.
 */
const AT_DOOR = 3;
const KNEELING = POSTURES.findIndex((posture) => posture.kneeling);

/**
 * How far each Tile lies open in each of SPOKES directions, from 0 to 1, and the same times what it shows there of a
 * Kneeling body; worked out for a Tile when it is first asked for.
 */
interface Spokes {
  readonly known: Uint8Array;
  readonly far: Float32Array;
  readonly kneeling: Float32Array;
}
const spokesKept = new WeakMap<Ground, Spokes>();

handOn((from, to, { boxes, sight }) => {
  const spokes = spokesKept.get(from);
  if (spokes === undefined) {
    return;
  }
  spokesKept.delete(from);
  for (const tile of tilesIn(to, boxes)) {
    spokes.known[tile] = 0;
  }
  if (sight !== null) {
    const [fromX, fromY, toX, toY] = sight;
    const { width, height } = to;
    const reach = RINGS[RINGS.length - 1] as number;
    for (let y = Math.max(0, fromY - reach); y <= Math.min(height - 1, toY + reach); y += 1) {
      const row = y * width;
      spokes.known.fill(0, row + Math.max(0, fromX - reach), row + Math.min(width, toX + reach + 1));
    }
  }
  spokesKept.set(to, spokes);
});

function spokesOf(ground: Ground): Spokes {
  let kept = spokesKept.get(ground);
  if (kept === undefined) {
    const { size } = ground;
    kept = {
      known: new Uint8Array(size),
      far: new Float32Array(SPOKES * size),
      kneeling: new Float32Array(SPOKES * size),
    };
    spokesKept.set(ground, kept);
  }
  return kept;
}

function openUp(ground: Ground, { known, far, kneeling }: Spokes, tile: number): void {
  const { width, height } = ground;
  const x = tile % width;
  const y = (tile - x) / width;
  known[tile] = 1;
  for (let spoke = 0; spoke < SPOKES; spoke += 1) {
    let open = 0;
    for (const { dx, dy } of spokeEnds[spoke] as (typeof spokeEnds)[number]) {
      const inside = x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height;
      if (!inside || !lineOpen(ground, tile, dx, dy)) {
        break;
      }
      open += 1;
    }
    const direction = (spoke * COVER_DIRECTIONS) / SPOKES;
    const share = open / (100 * RINGS.length);
    far[SPOKES * tile + spoke] = 100 * share;
    kneeling[SPOKES * tile + spoke] = open === 0 ? 0 : share * shownShare(ground, tile, direction, KNEELING);
  }
}

/** Over how many spokes to either side of where it looks a Combatant notices others. */
const LOOKS_ASIDE = 2;
/** What a spoke that another already looks along still counts for. */
const LOOKED_ALONG = 0.3;

/**
 * TAI, How a Fire team searches: which way each Combatant of a Fire team that has nobody to shoot at looks, so that together
 * they look every way from which an opponent may come, most of all toward the Tile at `x` and `y` and where their Tiles
 * lie open. `tiles` names the Tile of each, and of one that looks elsewhere already null.
 */
export function lookouts(
  ground: Ground,
  tiles: readonly (number | null)[],
  x: number,
  y: number,
): readonly (Facing | null)[] {
  const spokes = spokesOf(ground);
  const counts = new Float64Array(SPOKES).fill(1);
  return tiles.map((tile) => {
    if (tile === null) {
      return null;
    }
    if (spokes.known[tile] === 0) {
      openUp(ground, spokes, tile);
    }
    const tx = tile % ground.width;
    const ty = (tile - tx) / ground.width;
    const toward = (directionOf(x - tx, y - ty) * SPOKES) / COVER_DIRECTIONS;
    let best = 0;
    let most = -1;
    for (let place = 0; place < FACINGS.length; place += 1) {
      // The first Facing is north, and the first spoke east.
      const middle = (2 * place - SPOKES / 4 + SPOKES) % SPOKES;
      let sum = 0;
      for (let aside = -LOOKS_ASIDE; aside <= LOOKS_ASIDE; aside += 1) {
        const spoke = (middle + aside + SPOKES) % SPOKES;
        const apart = Math.abs(spoke - toward);
        const weight = 0.3 + 0.7 * (SPOKE_WEIGHTS[Math.round(Math.min(apart, SPOKES - apart))] as number);
        sum += weight * (spokes.far[SPOKES * tile + spoke] as number) * (counts[spoke] as number);
      }
      if (sum > most + 1e-9) {
        most = sum;
        best = place;
      }
    }
    const middle = (2 * best - SPOKES / 4 + SPOKES) % SPOKES;
    for (let aside = -LOOKS_ASIDE; aside <= LOOKS_ASIDE; aside += 1) {
      const spoke = (middle + aside + SPOKES) % SPOKES;
      counts[spoke] = (counts[spoke] as number) * LOOKED_ALONG;
    }
    return FACINGS[best] as Facing;
  });
}

/**
 * TAI, Plans, Places: how far a Tile lies open toward where the opponents are taken to be, from 0 to 1, and more beside
 * a closed Door, whether or not one is known to watch it: an opponent that nobody has found yet, or that moves, has the
 * more chances to shoot at a Combatant that kneels there. It is one set of lists that each Plan fills anew.
 */
export class Openness {
  private readonly shares: Float32Array;
  private readonly stamp: Int32Array;
  private now = 0;
  private x = 0;
  private y = 0;
  private ground: Ground | null = null;

  constructor(size: number) {
    this.shares = new Float32Array(size);
    this.stamp = new Int32Array(size);
  }

  /** Has it read a ground toward the Tile at `x` and `y`. */
  toward(ground: Ground, x: number, y: number): void {
    this.ground = ground;
    this.x = x;
    this.y = y;
    this.now += 1;
  }

  private settle(tile: number): void {
    const ground = this.ground as Ground;
    const spokes = spokesOf(ground);
    if (spokes.known[tile] === 0) {
      openUp(ground, spokes, tile);
    }
    const x = tile % ground.width;
    const y = (tile - x) / ground.width;
    const toward = (directionOf(this.x - x, this.y - y) * SPOKES) / COVER_DIRECTIONS;
    let sum = 0;
    for (let spoke = 0; spoke < SPOKES; spoke += 1) {
      const apart = Math.abs(spoke - toward);
      const weight = SPOKE_WEIGHTS[Math.round(Math.min(apart, SPOKES - apart))] as number;
      sum += weight * (spokes.kneeling[SPOKES * tile + spoke] as number);
    }
    let doors = 0;
    for (let place = tile * 8; place < tile * 8 + 8; place += 2) {
      doors |= ground.stepOpens[place] as number;
    }
    this.shares[tile] = sum / SPOKE_WEIGHT + doors * AT_DOOR;
    this.stamp[tile] = this.now;
  }

  /** How far a Tile lies open. */
  at(tile: number): number {
    if (this.stamp[tile] !== this.now) {
      this.settle(tile);
    }
    return this.shares[tile] as number;
  }
}

/**
 * TAI, Spacing: how near two Tiles lie to each other, by the square of the distance between them: 1 for the same Tile, and
 * less the further apart they are, down to 0 at `apart` Tiles.
 */
export const closeness = (square: number, apart: number): number =>
  square >= apart * apart ? 0 : 1 - Math.sqrt(square) / apart;

/** TAI, Spacing: how near others of the side are to each Tile, or are to be; filled anew for each Plan. */
export class Nearness {
  private readonly sums: Float32Array;

  constructor(size: number) {
    this.sums = new Float32Array(size);
  }

  clear(): void {
    this.sums.fill(0);
  }

  /** Counts one more that is on a Tile, or is to go there, for each Tile less than `apart` Tiles from it. */
  add({ width, height }: Ground, tile: number, apart: number, weight = 1): void {
    const { sums } = this;
    const x = tile % width;
    const y = (tile - x) / width;
    for (let ty = Math.max(0, y - apart); ty <= Math.min(height - 1, y + apart); ty += 1) {
      for (let tx = Math.max(0, x - apart); tx <= Math.min(width - 1, x + apart); tx += 1) {
        const near = closeness((tx - x) * (tx - x) + (ty - y) * (ty - y), apart);
        if (near > 0) {
          sums[ty * width + tx] = (sums[ty * width + tx] as number) + weight * near;
        }
      }
    }
  }

  at(tile: number): number {
    return this.sums[tile] as number;
  }
}

/**
 * TAI, How a Fire team searches: a narrow opening that a way goes through, e.g. a Doorway: one that nobody passes beside it.
 */
export interface DoorwayOnWay {
  /** The Facing through it, by its place in `FACINGS`. */
  readonly through: number;
  /** The Tiles beside it from which a Combatant leans past its edge, with that Lean, by its place in `DIRECTIONS`. */
  readonly posts: readonly { readonly tile: number; readonly lean: number }[];
}

/**
 * TAI, How a Fire team searches: the first narrow opening on a way past whose edge a Combatant can lean; null where there is
 * none. A closed Door is none, since nobody looks through it.
 */
export function doorwayOn(ground: Ground, way: readonly number[]): DoorwayOnWay | null {
  const { stepTo, stepOpens } = ground;
  for (let at = 0; at + 1 < way.length; at += 1) {
    const from = way[at] as number;
    const beyond = way[at + 1] as number;
    let through = 0;
    while (through < 8 && stepTo[from * 8 + through] !== beyond) {
      through += 2;
    }
    if (through === 8 || stepOpens[from * 8 + through] === 1) {
      continue;
    }
    const posts: { tile: number; lean: number }[] = [];
    let isNarrow = true;
    for (const turn of [2, 6]) {
      const beside = stepTo[from * 8 + ((through + turn) % 8)] as number;
      if (beside < 0) {
        continue;
      }
      isNarrow &&= (stepTo[beside * 8 + through] as number) < 0;
      const lean = ((through + turn + 4) % 8) / 2;
      if (hasCornerLean(ground, beside, lean)) {
        posts.push({ tile: beside, lean });
      }
    }
    if (isNarrow && posts.length > 0) {
      return { through, posts };
    }
  }
  return null;
}

/** How many costs the queue of `SafeWays` holds apart: more than any one Step costs. */
const BUCKETS = 4096;
/** The most that one Step costs. */
const STEP_COST_MOST = BUCKETS - 1;

/** What a search of `SafeWays` is asked for. */
export interface WaySearch {
  readonly start: number;
  readonly steps: StepTimes;
  readonly harm: Int32Array;
  /** How many Ticks longer a Step counts for each hundredth of health it costs, in hundredths. */
  readonly weight: number;
  /** For each Tile: 1 where nobody can go. */
  readonly closed: Uint8Array;
  readonly flames: Uint8Array;
  /** The greatest cost of a way, and the most Tiles the search goes through. */
  readonly limit: number;
  readonly most: number;
}

/**
 * TAI, Plans, Watched ground: the ways from one Tile that cost least, where a Step costs its time and, for the harm it
 * costs on watched ground, so much longer. It is one set of lists that each search fills anew.
 *
 * The Tiles are taken in the order of their costs from a ring of lists, one for each cost, which a Step never leaves
 * behind: no Step costs more than the ring is long.
 */
export class SafeWays {
  /** For each Tile: the cost of the way to it; `UNREACHED` where the search found none. */
  readonly cost: Int32Array;
  /** For each Tile reached: the Tile before it on its way; -1 for the start. */
  readonly from: Int32Array;
  /** The Tiles reached, the nearest first, as many as `count`. */
  readonly reached: Int32Array;
  count = 0;
  private readonly settled: Uint8Array;
  private readonly heads = new Int32Array(BUCKETS);
  private readonly following: Int32Array;
  private readonly tiles: Int32Array;

  constructor(size: number) {
    this.cost = new Int32Array(size);
    this.from = new Int32Array(size);
    this.reached = new Int32Array(size);
    this.settled = new Uint8Array(size);
    this.following = new Int32Array(8 * size + 1);
    this.tiles = new Int32Array(8 * size + 1);
  }

  search(ground: Ground, { start, steps, harm, weight, closed, flames, limit, most }: WaySearch): void {
    const { cost, from, reached, settled, heads, following, tiles } = this;
    const { stepTo, stepOpens } = ground;
    const { straight, diagonal, door } = steps;
    cost.fill(UNREACHED);
    settled.fill(0);
    heads.fill(-1);
    let entries = 1;
    let waiting = 1;
    let found = 0;
    cost[start] = 0;
    from[start] = -1;
    tiles[0] = start;
    following[0] = -1;
    heads[0] = 0;
    for (let now = 0; waiting > 0 && now <= limit && found < most; now += 1) {
      const bucket = now & (BUCKETS - 1);
      let entry = heads[bucket] as number;
      if (entry < 0) {
        continue;
      }
      heads[bucket] = -1;
      while (entry >= 0) {
        const tile = tiles[entry] as number;
        entry = following[entry] as number;
        waiting -= 1;
        if (settled[tile] === 1) {
          continue;
        }
        settled[tile] = 1;
        reached[found] = tile;
        found += 1;
        for (let place = tile * 8; place < tile * 8 + 8; place += 1) {
          const next = stepTo[place] as number;
          if (next < 0 || settled[next] === 1 || closed[next] === 1) {
            continue;
          }
          if (flames[next] === 1 && flames[tile] !== 1) {
            continue;
          }
          const time = place % 2 === 1 ? diagonal : straight + (stepOpens[place] === 1 ? door : 0);
          const costs = (harm[next] as number) * time * weight;
          const arrival =
            now +
            (costs === 0 ? time : Math.min(STEP_COST_MOST, time + Math.floor(costs / (100 * TIME_UNIT))));
          if (arrival >= (cost[next] as number)) {
            continue;
          }
          cost[next] = arrival;
          from[next] = tile;
          tiles[entries] = next;
          const list = arrival & (BUCKETS - 1);
          following[entries] = heads[list] as number;
          heads[list] = entries;
          entries += 1;
          waiting += 1;
        }
      }
    }
    this.count = found;
  }

  /** The Tiles of the way to a Tile that the search reached, from the start to it, both among them. */
  wayTo(tile: number): number[] {
    const way: number[] = [];
    for (let at = tile; at >= 0; at = this.from[at] as number) {
      way.push(at);
    }
    return way.reverse();
  }

  /** Whether the search went through a Tile, so that the way to it is the one that costs least. */
  reaches(tile: number): boolean {
    return this.settled[tile] === 1;
  }
}
