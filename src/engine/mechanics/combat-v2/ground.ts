/**
 * TCOMBAT: the ground of a Tactical combat as it stands, i.e. its Combat map with every Open Door as a Doorway,
 * together with what the rules ask of it again and again: the Steps from each Tile, Line of sight, the cover of each
 * side of a Tile, and the least time between Tiles. Everything kept here follows from the ground and the times of the
 * Steps alone, so keeping it changes no answer; it only saves working the same answer out twice.
 *
 * A Tile is named by its index, row × width + column, and a time is in hundredths of a Time Unit.
 */
import {
  COVER_CASE,
  FACINGS,
  coverGroundOf,
  coverOnLine,
  facingStep,
  lineOfSightOn,
  sightGroundOf,
  type CoverCounts,
  type CoverGround,
  type SightGround,
} from './geometry.ts';
import {
  SIDES,
  isOpenTile,
  startingAreaAt,
  withEdgePiece,
  type CombatMap,
  type EdgePosition,
  type Side,
  type TilePosition,
} from './map.ts';
import {
  STEP_TYPES,
  allowedStep,
  stepTimeOf,
  stepTypeTimes,
  type StepRules,
  type StepType,
} from './movement.ts';
import type { Cover } from './pieces.ts';

/** The covers in rising order, so that the greater cover has the greater place. */
export const COVERS: readonly Cover[] = ['none', 'half', 'full'];

/** The time to a Tile that no Path reaches. */
export const UNREACHED = 0x7fffffff;

export interface Ground {
  /** The Combat map with every Open Door as a Doorway. */
  readonly map: CombatMap;
  readonly width: number;
  readonly height: number;
  /** The number of Tiles. */
  readonly size: number;
  /**
   * For each Step type, at `8 × tile + facing`: how long the Step of that Step type toward that Facing lasts, or 0
   * where the ground allows none.
   */
  readonly stepTime: Readonly<Record<StepType, Int32Array>>;
  /** At the same place: the Tile the Step goes to. */
  readonly stepTo: Int32Array;
  /** At the same place: 1 where the Step opens a Door. */
  readonly stepOpens: Uint8Array;
  /** For each Tile: 0, or 1 + the place in `SIDES` of the side whose Starting area it belongs to. */
  readonly area: Uint8Array;
  /** For each Tile: 1 where it holds no Tile object, so that a Combatant can stand on it. */
  readonly open: Uint8Array;
  /** TCOMBAT, Line of sight: where Sight is Blocked, read once from the Combat map. */
  readonly sightGround: SightGround;
  /** For each Tile asked about, and each other Tile: 0 while unknown, 1 for Line of sight, 2 for none. */
  readonly sight: (Uint8Array | undefined)[];
  /** TCOMBAT, Cover: where a Piece gives cover, read once from the Combat map. */
  readonly coverGround: CoverGround;
  /**
   * What `coverPlace` found, for the counts it was last asked with: for each Tile a shot would come from, and each
   * other Tile, 0 while unknown, and 1 + what `coverOnLine` returns otherwise.
   */
  readonly coverKept: { counts: CoverCounts | null; rows: (Uint8Array | undefined)[] };
  /** The least times kept by `distanceField`, by their Step type and their sources. */
  readonly fields: Map<string, Int32Array>;
}

const grounds = new Map<string, Ground>();
const GROUNDS_KEPT = 8;
const FIELDS_KEPT = 64;

/** Keeps the newest entries of a map that is filled in the order of use. */
function remember<T>(kept: Map<string, T>, key: string, value: T, limit: number): T {
  kept.delete(key);
  kept.set(key, value);
  if (kept.size > limit) {
    for (const oldest of kept.keys()) {
      kept.delete(oldest);
      break;
    }
  }
  return value;
}

function build(map: CombatMap, rules: StepRules): Ground {
  const size = map.width * map.height;
  const stepTime: Record<StepType, Int32Array> = {
    cautious: new Int32Array(size * 8),
    standard: new Int32Array(size * 8),
    sprint: new Int32Array(size * 8),
  };
  const stepTo = new Int32Array(size * 8).fill(-1);
  const stepOpens = new Uint8Array(size * 8);
  const coverFromMap = coverGroundOf(map);
  const westCover = new Uint8Array(size);
  const northCover = new Uint8Array(size);
  const tileCover = new Uint8Array(size);
  const area = new Uint8Array(size);
  const open = new Uint8Array(size);
  // Where Sight is Blocked: on the west Edge and on the north Edge of each Tile, and over the Tile. The line between
  // two Tiles of the Combat map crosses no Edge on its rim, so the Edges kept are those of its Tiles.
  const fromMap = sightGroundOf(map);
  const width = map.width;
  const westBlocked = new Uint8Array(size);
  const northBlocked = new Uint8Array(size);
  const tileBlocked = new Uint8Array(size);
  for (let y = 0; y < map.height; y += 1) {
    for (let x = 0; x < map.width; x += 1) {
      const tile = { x, y };
      const index = y * map.width + x;
      open[index] = isOpenTile(map, tile) ? 1 : 0;
      westBlocked[index] = fromMap.westBlocked(x, y) ? 1 : 0;
      northBlocked[index] = fromMap.northBlocked(x, y) ? 1 : 0;
      tileBlocked[index] = fromMap.tileBlocked(x, y) ? 1 : 0;
      westCover[index] = coverFromMap.westCover(x, y);
      northCover[index] = coverFromMap.northCover(x, y);
      tileCover[index] = coverFromMap.tileCover(x, y);
      FACINGS.forEach((facing, place) => {
        const toward = facingStep(facing);
        const to = { x: x + toward.x, y: y + toward.y };
        const step = allowedStep(map, tile, to);
        if (step !== null) {
          for (const stepType of STEP_TYPES) {
            stepTime[stepType][index * 8 + place] = stepTimeOf(rules, stepType, step);
          }
          stepTo[index * 8 + place] = to.y * map.width + to.x;
          stepOpens[index * 8 + place] = step.opens === null ? 0 : 1;
        }
      });
      const side = startingAreaAt(map, tile);
      area[index] = side === null ? 0 : 1 + SIDES.indexOf(side);
    }
  }
  return {
    map,
    width: map.width,
    height: map.height,
    size,
    stepTime,
    stepTo,
    stepOpens,
    area,
    open,
    sightGround: {
      westBlocked: (x, y) => westBlocked[y * width + x] === 1,
      northBlocked: (x, y) => northBlocked[y * width + x] === 1,
      tileBlocked: (x, y) => tileBlocked[y * width + x] === 1,
    },
    sight: [],
    coverGround: {
      westCover: (x, y) => westCover[y * width + x] as number,
      northCover: (x, y) => northCover[y * width + x] as number,
      tileCover: (x, y) => tileCover[y * width + x] as number,
    },
    coverKept: { counts: null, rows: [] },
    fields: new Map(),
  };
}

/**
 * TCOMBAT, Step, Doors: the ground as it stands for a Combat map and its Open Doors, on which an Open Door acts as a
 * Doorway in every rule.
 */
export function groundOf(map: CombatMap, openDoors: readonly EdgePosition[], rules: StepRules): Ground {
  const standing = openDoors.reduce((ground, edge) => withEdgePiece(ground, edge, 'doorway'), map);
  const key = [
    standing.width,
    standing.height,
    ...STEP_TYPES.flatMap((stepType) => {
      const times = stepTypeTimes(rules, stepType);
      return [times.stepTime, times.diagonalStepTime];
    }),
    rules.doorOpeningTime,
    standing.northEdges.join('/'),
    standing.westEdges.join('/'),
    standing.tiles.join('/'),
  ].join('|');
  return remember(grounds, key, grounds.get(key) ?? build(standing, rules), GROUNDS_KEPT);
}

export const tileIndex = (ground: Ground, tile: TilePosition): number => tile.y * ground.width + tile.x;

export const tileAt = (ground: Ground, index: number): TilePosition => ({
  x: index % ground.width,
  y: Math.floor(index / ground.width),
});

/** TCOMBAT, Line of sight, between two Tiles by their indices. Ask with the Tile a Combatant stands on first. */
export function hasSight(ground: Ground, from: number, to: number): boolean {
  let row = ground.sight[from];
  if (row === undefined) {
    row = new Uint8Array(ground.size);
    ground.sight[from] = row;
  }
  let known = row[to] as number;
  if (known === 0) {
    const width = ground.width;
    const fromX = from % width;
    const toX = to % width;
    const seen = lineOfSightOn(ground.sightGround, fromX, (from - fromX) / width, toX, (to - toX) / width);
    known = seen ? 1 : 2;
    row[to] = known;
  }
  return known === 1;
}

/**
 * TCOMBAT, Cover, Cover against a Tile: what `coverOnLine` returns for the cover the Tile `tile` has against the Tile
 * `from`, the Tile a shot would come from: the case in `counts` that counts the most, with `COVER_BESIDE` added where
 * a Piece beside `tile` counts.
 */
export function coverPlace(ground: Ground, counts: CoverCounts, tile: number, from: number): number {
  const kept = ground.coverKept;
  const last = kept.counts;
  if (last === null || last.some((count, place) => count !== counts[place])) {
    kept.counts = counts;
    kept.rows = [];
  }
  let row = kept.rows[from];
  if (row === undefined) {
    row = new Uint8Array(ground.size);
    kept.rows[from] = row;
  }
  let known = row[tile] as number;
  if (known === 0) {
    const width = ground.width;
    const fromX = from % width;
    const toX = tile % width;
    known =
      1 + coverOnLine(ground.coverGround, counts, fromX, (from - fromX) / width, toX, (tile - toX) / width);
    row[tile] = known;
  }
  return known - 1;
}

/** The cover of `coverPlace`, in hundredths of the Hit chance that a shot loses. */
export const coverBetween = (ground: Ground, counts: CoverCounts, tile: number, from: number): number =>
  counts[coverPlace(ground, counts, tile, from) & COVER_CASE] as number;

/** The side whose Starting area a Tile belongs to, or null. */
export const areaOf = (ground: Ground, tile: number): Side | null =>
  SIDES[(ground.area[tile] as number) - 1] ?? null;

/** The least times from a Tile, with the Paths they are reached by. */
export interface PathField {
  /** For each Tile: the least time of a Path to it, or `UNREACHED`. */
  readonly time: Int32Array;
  /** For each reached Tile: the Tile the last Step of that Path comes from; -1 for the start and where unreached. */
  readonly from: Int32Array;
  /** The reached Tiles in the order of their times, and among equal times of their indices; the start is first. */
  readonly reached: readonly number[];
}

/** A Tile with its time as one number, so that the least of them is the least time, and among those the least Tile. */
const KEY = 65_536;

function push(heap: number[], key: number): void {
  let at = heap.length;
  heap.push(key);
  while (at > 0) {
    const parent = (at - 1) >> 1;
    const above = heap[parent] as number;
    if (above <= key) {
      break;
    }
    heap[at] = above;
    at = parent;
  }
  heap[at] = key;
}

function pop(heap: number[]): number {
  const least = heap[0] as number;
  const last = heap.pop() as number;
  const length = heap.length;
  if (length > 0) {
    let at = 0;
    for (;;) {
      let child = 2 * at + 1;
      if (child >= length) {
        break;
      }
      if (child + 1 < length && (heap[child + 1] as number) < (heap[child] as number)) {
        child += 1;
      }
      const below = heap[child] as number;
      if (below >= last) {
        break;
      }
      heap[at] = below;
      at = child;
    }
    heap[at] = last;
  }
  return least;
}

/**
 * TCOMBAT, Path: the least time of a Path of a Step type from each of `starts` to every Tile, over the Steps the
 * ground allows. A Path enters no Tile marked in `blocked`, reaches no Tile later than `limit`, and the search ends
 * once `target` is reached. Among Paths of the same time the one found first stays, and Tiles are taken in the order
 * of their times and then of their indices, so the answer is the same every time.
 */
function search(
  ground: Ground,
  stepType: StepType,
  starts: readonly number[],
  blocked: Uint8Array | null,
  limit: number,
  target: number,
): PathField {
  const times = new Int32Array(ground.size).fill(UNREACHED);
  const from = new Int32Array(ground.size).fill(-1);
  const reached: number[] = [];
  const heap: number[] = [];
  for (const start of starts) {
    if ((times[start] as number) !== 0) {
      times[start] = 0;
      push(heap, start);
    }
  }
  const stepTime = ground.stepTime[stepType];
  const { stepTo } = ground;
  while (heap.length > 0) {
    const key = pop(heap);
    const tile = key % KEY;
    const time = (key - tile) / KEY;
    if (time > (times[tile] as number)) {
      continue;
    }
    reached.push(tile);
    if (tile === target) {
      break;
    }
    for (let place = tile * 8; place < tile * 8 + 8; place += 1) {
      const step = stepTime[place] as number;
      if (step === 0) {
        continue;
      }
      const next = stepTo[place] as number;
      const arrival = time + step;
      if (
        arrival > limit ||
        arrival >= (times[next] as number) ||
        (blocked !== null && blocked[next] === 1)
      ) {
        continue;
      }
      times[next] = arrival;
      from[next] = tile;
      push(heap, arrival * KEY + next);
    }
  }
  return { time: times, from, reached };
}

/**
 * TCOMBAT, Path: the least times of the Paths of a Step type from one Tile; see `search`. `limit` is the latest time
 * a Tile is reached at, and `target`, when given, the Tile at which the search ends.
 */
export function pathField(
  ground: Ground,
  stepType: StepType,
  start: number,
  blocked: Uint8Array | null,
  limit = UNREACHED - 1,
  target = -1,
): PathField {
  return search(ground, stepType, [start], blocked, limit, target);
}

/** The Tiles of the Path a field found to a Tile, in order, without the start; empty when it reached none. */
export function pathTo(field: PathField, target: number): number[] {
  const path: number[] = [];
  if ((field.time[target] as number) === UNREACHED) {
    return path;
  }
  for (let at = target; (field.from[at] as number) >= 0; at = field.from[at] as number) {
    path.push(at);
  }
  return path.reverse();
}

/**
 * The least time of a Path of a Step type between each Tile and the nearest of `sources`, whoever stands where. A
 * Step lasts as long one way as the other, so the times from the sources are the times to them.
 */
export function distanceField(ground: Ground, stepType: StepType, sources: readonly number[]): Int32Array {
  return distanceFieldOf(ground, stepType, sources.join(','), () => sources);
}

/**
 * The field of `distanceField` for sources that are costly to list: `key` names them, and `sources` lists them only
 * when the field for that Step type and that key is not kept. Two lists of sources must never share a key.
 */
export function distanceFieldOf(
  ground: Ground,
  stepType: StepType,
  key: string,
  sources: () => readonly number[],
): Int32Array {
  const kept = `${stepType} ${key}`;
  return remember(
    ground.fields,
    kept,
    ground.fields.get(kept) ?? search(ground, stepType, sources(), null, UNREACHED - 1, -1).time,
    FIELDS_KEPT,
  );
}

/**
 * A list of Tiles that is costly to make, kept as a field of `distanceFieldOf` is: `key` names it, and `tiles` lists
 * them only when the list for that key is not kept. No list shares a key with another list or with a field.
 */
export function tilesOf(ground: Ground, key: string, tiles: () => readonly number[]): Int32Array {
  return remember(ground.fields, key, ground.fields.get(key) ?? Int32Array.from(tiles()), FIELDS_KEPT);
}

/** The Tiles of the Starting area of a side, in the order of their indices. */
export function areaTiles(ground: Ground, side: Side): number[] {
  const wanted = 1 + SIDES.indexOf(side);
  const tiles: number[] = [];
  for (let tile = 0; tile < ground.size; tile += 1) {
    if (ground.area[tile] === wanted) {
      tiles.push(tile);
    }
  }
  return tiles;
}
