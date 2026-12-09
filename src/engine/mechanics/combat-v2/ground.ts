/**
 * TCOMBAT: the ground of a Tactical combat as it stands, i.e. the Pieces of its Combat map with every Open Door as a
 * Piece of the kind its Door opens as and without each Piece of which no Voxel column stands, together with what the
 * rules ask of it again and again: the Steps from each Tile, which Tile would have which in sight, the standing Voxels
 * of its Pieces that stop a shot, and the least time between Tiles.
 * Everything kept here follows from the ground and the times of the Steps alone, so keeping it changes no answer; it
 * only saves working the same answer out twice. A ground is built anew when a Door opens and when a Voxel column
 * breaks, so nothing kept here outlasts the ground it was worked out on, but for which Tile would have which in sight,
 * which every ground with the same Sight shares.
 *
 * A Tile is named by its index, row × width + column, and a time is a whole number of Ticks.
 */
import { bodyOf, weaponPoint, type Body, type Posture, type VoxelPoint } from './bodies.ts';
import { brokenKey, standingLayout, type BrokenPiece } from './explosives.ts';
import {
  FACINGS,
  facingStep,
  leanAllowed,
  leansPastCorner,
  lineUnblockedOn,
  shelterOnLine,
  sightGroundOf,
  type Facing,
  type SightGround,
} from './geometry.ts';
import {
  COMBAT_MAP_MAX_SIZE,
  DIRECTIONS,
  SIDES,
  isOpenTile,
  layoutOf,
  startingAreaAt,
  type CombatMap,
  type Direction,
  type EdgePosition,
  type Layout,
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
import type { PieceCatalog } from './pieces.ts';
import { probeEnd, probeStart, probing } from './probes.ts';
import { withinRange } from './shots.ts';
import { kneelsUpOn, voxelGroundOf, type VoxelGround } from './voxels.ts';

/** The time to a Tile that no Path reaches. */
export const UNREACHED = 0x7fffffff;

export interface Ground {
  /** The Pieces of the Combat map as they stand: every Open Door opened, and without each Piece that is gone. */
  readonly layout: Layout;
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
  /** TCOMBAT, Line of sight: where Sight is Blocked, read once from the Pieces. */
  readonly sightGround: SightGround;
  /** TCOMBAT, Line of sight: the greatest distance, in Tiles, at which one Tile would have another in sight. */
  readonly sightRange: number;
  /**
   * For each Tile asked about, and each other Tile: 0 while unknown, 1 where it would have it in sight, 2 where not.
   * It follows from where Sight is Blocked and from the sight range alone, so every ground in which Sight is Blocked
   * in the same places shares it, e.g. after a Voxel column breaks and the Piece still stands.
   */
  readonly sight: (Uint8Array | undefined)[];
  /** TCOMBAT, Line of fire, Pieces: the standing Voxels of the Pieces, as a line from a Weapon voxel reads them. */
  readonly fire: VoxelGround;
  /**
   * For each Tile and each of `DIRECTIONS`, at `4 × tile + direction`: 1 where the rules allow a Lean out from the
   * Tile that way, as far as the ground decides it.
   */
  readonly leanOut: Uint8Array;
  /** TAI, Sheltered Tiles: for each opponent's Tile asked about, and each Tile: 0 while unknown, 1 sheltered, 2 not. */
  readonly shelter: (Uint8Array | undefined)[];
  /** TAI, Body on a Tile: at `4 × tile + direction`: 0 while unknown, 1 for a Lean past a corner, 2 for none. */
  readonly cornerLean: Uint8Array;
  /** The least times kept by `distanceField`, by their Step type and their sources. */
  readonly fields: Map<string, Int32Array>;
  /** TAI, Concealed way: for each Tile asked about, the Tiles of `seenFrom`. */
  readonly seen: Map<number, Int32Array>;
  /** TAI, Concealed way: the last counts `seenByField` worked out, each with its seers, the newest last. */
  readonly seenBy: { readonly seers: readonly number[]; readonly counts: Int32Array }[];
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

function build(
  layout: Layout,
  rules: GroundRules,
  broken: readonly BrokenPiece[],
  pieces: PieceCatalog,
): Ground {
  const { width, height } = layout;
  const size = width * height;
  const stepTime: Record<StepType, Int32Array> = {
    cautious: new Int32Array(size * 8),
    standard: new Int32Array(size * 8),
    sprint: new Int32Array(size * 8),
  };
  const stepTo = new Int32Array(size * 8).fill(-1);
  const stepOpens = new Uint8Array(size * 8);
  const area = new Uint8Array(size);
  const open = new Uint8Array(size);
  // Where Sight is Blocked: on the west Edge and on the north Edge of each Tile, and over the Tile. The line between
  // two Tiles of the Combat map crosses no Edge on its rim, so the Edges kept are those of its Tiles.
  const fromLayout = sightGroundOf(layout);
  const westBlocked = new Uint8Array(size);
  const northBlocked = new Uint8Array(size);
  const tileBlocked = new Uint8Array(size);
  const fire = voxelGroundOf(layout, broken, pieces);
  const leanOut = new Uint8Array(size * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const tile = { x, y };
      const index = y * width + x;
      open[index] = isOpenTile(layout, tile) ? 1 : 0;
      westBlocked[index] = fromLayout.westBlocked(x, y) ? 1 : 0;
      northBlocked[index] = fromLayout.northBlocked(x, y) ? 1 : 0;
      tileBlocked[index] = fromLayout.tileBlocked(x, y) ? 1 : 0;
      FACINGS.forEach((facing, place) => {
        const toward = facingStep(facing);
        const to = { x: x + toward.x, y: y + toward.y };
        const step = allowedStep(layout, tile, to);
        if (step !== null) {
          for (const stepType of STEP_TYPES) {
            stepTime[stepType][index * 8 + place] = stepTimeOf(rules, stepType, step);
          }
          stepTo[index * 8 + place] = to.y * width + to.x;
          stepOpens[index * 8 + place] = step.opens === null ? 0 : 1;
        }
      });
      const side = startingAreaAt(layout, tile);
      area[index] = side === null ? 0 : 1 + SIDES.indexOf(side);
      DIRECTIONS.forEach((direction, place) => {
        leanOut[index * 4 + place] = leanAllowed(layout, tile, direction) ? 1 : 0;
      });
    }
  }
  return {
    layout,
    width,
    height,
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
    sightRange: rules.sightRange,
    sight: sightRowsOf(width, westBlocked, northBlocked, tileBlocked, rules.sightRange),
    fire,
    leanOut,
    shelter: [],
    cornerLean: new Uint8Array(size * 4),
    fields: new Map(),
    seen: new Map(),
    seenBy: [],
  };
}

/** What a ground is built by: the times of the Steps, and how far Line of sight reaches. */
export interface GroundRules extends StepRules {
  readonly sightRange: number;
}

/** The rows of sight of the grounds built, by where Sight is Blocked in them; see `sight` of `Ground`. */
const sightRows = new Map<string, (Uint8Array | undefined)[]>();
const SIGHTS_KEPT = 16;

/** The rows of sight of a ground in which Sight is Blocked where the three arrays say, shared by every such ground. */
function sightRowsOf(
  width: number,
  westBlocked: Uint8Array,
  northBlocked: Uint8Array,
  tileBlocked: Uint8Array,
  sightRange: number,
): (Uint8Array | undefined)[] {
  const key = `${width}|${sightRange}|${westBlocked.join('')}|${northBlocked.join('')}|${tileBlocked.join('')}`;
  return remember(sightRows, key, sightRows.get(key) ?? [], SIGHTS_KEPT);
}

/** A Combat map as one text, by which two grounds are told apart; kept for each Combat map. */
const mapKeys = new WeakMap<CombatMap, string>();

function mapKey(map: CombatMap): string {
  let key = mapKeys.get(map);
  if (key === undefined) {
    key = [
      map.width,
      map.height,
      map.edgePieces.map((piece) => `${piece.letter}=${piece.kind}:${piece.variant ?? ''}`).join(','),
      map.northEdges.join('/'),
      map.westEdges.join('/'),
      map.startingAreas.join('/'),
      map.objects
        .map((object) => `${object.kind}:${object.variant ?? ''}@${object.x},${object.y}/${object.turns}`)
        .join(';'),
    ].join('|');
    mapKeys.set(map, key);
  }
  return key;
}

/**
 * TCOMBAT, Step, Doors, and Pieces, Voxel columns: the ground as it stands for a Combat map, its Open Doors, and the
 * broken Voxel columns of its Pieces. An Open Door is a Piece of the kind its Door opens as in every rule, a Piece of
 * which no Voxel column stands is on the ground no more, and one of which some stand has the Movement and the Sight of
 * its kind, and stops a line only where they stand. `pieces` are the kinds of Piece of the Tactical combat.
 */
export function groundOf(
  map: CombatMap,
  openDoors: readonly EdgePosition[],
  rules: GroundRules,
  broken: readonly BrokenPiece[],
  pieces: PieceCatalog,
): Ground {
  const key = [
    pieces.serial,
    rules.sightRange,
    ...STEP_TYPES.flatMap((stepType) => {
      const times = stepTypeTimes(rules, stepType);
      return [times.stepTime, times.diagonalStepTime];
    }),
    rules.doorOpeningTime,
    mapKey(map),
    openDoors.map((edge) => `${edge.line}${edge.x},${edge.y}`).join(';'),
    brokenKey(broken),
  ].join('|');
  const kept = grounds.get(key);
  if (kept !== undefined) {
    return remember(grounds, key, kept, GROUNDS_KEPT);
  }
  const started = probing.on ? probeStart() : 0;
  const built = build(
    standingLayout(layoutOf(map, pieces), openDoors, broken, pieces),
    rules,
    broken,
    pieces,
  );
  if (probing.on) {
    probeEnd('ground.build', started);
  }
  return remember(grounds, key, built, GROUNDS_KEPT);
}

export const tileIndex = (ground: Ground, tile: TilePosition): number => tile.y * ground.width + tile.x;

export const tileAt = (ground: Ground, index: number): TilePosition => ({
  x: index % ground.width,
  y: Math.floor(index / ground.width),
});

/**
 * TCOMBAT, Line of sight: whether one Tile would have another in sight, by their indices. Ask with the Tile a
 * Combatant stands on first.
 */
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
    const fromY = (from - fromX) / width;
    const toY = (to - toX) / width;
    const seen =
      withinRange(toX - fromX, toY - fromY, ground.sightRange) &&
      lineUnblockedOn(ground.sightGround, fromX, fromY, toX, toY);
    known = seen ? 1 : 2;
    row[to] = known;
  }
  return known === 1;
}

/**
 * TAI, Sheltered Tiles: whether the Tile `tile` shelters a Combatant against an opponent on the Tile `from`; see
 * `shelterOnLine`.
 */
export function sheltered(ground: Ground, tile: number, from: number): boolean {
  let row = ground.shelter[from];
  if (row === undefined) {
    row = new Uint8Array(ground.size);
    ground.shelter[from] = row;
  }
  let known = row[tile] as number;
  if (known === 0) {
    const width = ground.width;
    const fromX = from % width;
    const toX = tile % width;
    known = shelterOnLine(ground.layout, fromX, (from - fromX) / width, toX, (tile - toX) / width) ? 1 : 2;
    row[tile] = known;
  }
  return known === 1;
}

/** TCOMBAT, Kneeling and Lean: whether the ground allows a Lean out from a Tile toward a direction. */
export const leanOutAllowed = (ground: Ground, tile: number, direction: Direction): boolean =>
  ground.leanOut[tile * 4 + DIRECTIONS.indexOf(direction)] === 1;

/** TCOMBAT, Bodies, Kneeling up: whether a Kneeling Combatant kneels up on a Tile of the ground. */
export const kneelsUpAt = (ground: Ground, tile: TilePosition): boolean =>
  kneelsUpOn(ground.fire, tile.x, tile.y);

/** TCOMBAT, Bodies: the body of a Combatant that stands on a Tile of the ground, holds itself so, and has a Facing. */
export function bodyOn(ground: Ground, tile: TilePosition, posture: Posture, facing: Facing): Body {
  return bodyOf(tile, posture, facing, posture.kneeling && kneelsUpAt(ground, tile));
}

/** TCOMBAT, Bodies, Weapon voxel: the middle of the Weapon voxel of such a Combatant. */
export function weaponOn(ground: Ground, tile: TilePosition, posture: Posture, facing: Facing): VoxelPoint {
  return weaponPoint(tile, posture, facing, posture.kneeling && kneelsUpAt(ground, tile));
}

/** The ten ways a Combatant holds its body, each by its place: not Kneeling or Kneeling, with no Lean or one of four. */
export const POSTURES: readonly Posture[] = [false, true].flatMap((kneeling) => [
  { kneeling, lean: null },
  ...DIRECTIONS.map((lean) => ({ kneeling, lean })),
]);

/** The place in `POSTURES` of the way a Combatant holds its body. */
export const postureIndex = (posture: Posture): number =>
  (posture.kneeling ? 5 : 0) + (posture.lean === null ? 0 : 1 + DIRECTIONS.indexOf(posture.lean));

/** The place in `POSTURES` of a Kneeling body with a Lean toward the direction at a place in `DIRECTIONS`. */
export const kneelingLeanIndex = (direction: number): number => 6 + direction;

/**
 * TAI, Body on a Tile: whether a Tile has a Lean past a corner toward the direction at a place in `DIRECTIONS`; see
 * `leansPastCorner`.
 */
export function hasCornerLean(ground: Ground, tile: number, direction: number): boolean {
  let known = ground.cornerLean[tile * 4 + direction] as number;
  if (known === 0) {
    const past = leansPastCorner(ground.layout, tileAt(ground, tile), DIRECTIONS[direction] as Direction);
    known = past ? 1 : 2;
    ground.cornerLean[tile * 4 + direction] = known;
  }
  return known === 1;
}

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

/**
 * A Tile with its time as one number, so that the least of them is the least time, and among those the least Tile: it
 * is more than the index of every Tile of the largest Combat map.
 */
const KEY = COMBAT_MAP_MAX_SIZE * COMBAT_MAP_MAX_SIZE;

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
 * once `target` is reached. TCOMBAT, Burning Tiles, Steps: where `flames` marks the Burning Tiles, a Step of a Path
 * goes to a Burning Tile only from a Burning Tile. Among Paths of the same time the one found first stays, and Tiles
 * are taken in the order of their times and then of their indices, so the answer is the same every time.
 */
function search(
  ground: Ground,
  stepType: StepType,
  starts: readonly number[],
  blocked: Uint8Array | null,
  limit: number,
  target: number,
  flames: Uint8Array | null = null,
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
        (blocked !== null && blocked[next] === 1) ||
        (flames !== null && flames[next] === 1 && flames[tile] !== 1)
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
 * a Tile is reached at, `target`, when given, the Tile at which the search ends, and `flames`, when given, the Burning
 * Tiles.
 */
export function pathField(
  ground: Ground,
  stepType: StepType,
  start: number,
  blocked: Uint8Array | null,
  limit = UNREACHED - 1,
  target = -1,
  flames: Uint8Array | null = null,
): PathField {
  return search(ground, stepType, [start], blocked, limit, target, flames);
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

/** The most lists `seenFrom` keeps for one ground, and the most counts `seenByField` keeps to work from. */
const SEEN_KEPT = 4096;
const SEEN_BY_KEPT = 4;

/**
 * TCOMBAT, Line of sight: the Tiles that the Tile `seer` would have in sight, i.e. those at a distance of at most
 * `sight_range` from it to which the line is blocked nowhere, in the order of their indices. Kept by the Tile.
 */
export function seenFrom(ground: Ground, seer: number): Int32Array {
  const kept = ground.seen.get(seer);
  if (kept !== undefined) {
    return kept;
  }
  const { width, height, sightRange } = ground;
  const tiles: number[] = [];
  const beyond = (sightRange + 1) * (sightRange + 1);
  const sx = seer % width;
  const sy = (seer - sx) / width;
  for (let y = Math.max(0, sy - sightRange); y <= Math.min(height - 1, sy + sightRange); y += 1) {
    for (let x = Math.max(0, sx - sightRange); x <= Math.min(width - 1, sx + sightRange); x += 1) {
      const tile = y * width + x;
      if ((x - sx) * (x - sx) + (y - sy) * (y - sy) < beyond && hasSight(ground, seer, tile)) {
        tiles.push(tile);
      }
    }
  }
  if (ground.seen.size >= SEEN_KEPT) {
    ground.seen.clear();
  }
  const list = Int32Array.from(tiles);
  ground.seen.set(seer, list);
  return list;
}

/**
 * TAI, Concealed way: for each Tile, how many of the Tiles `seers` would have it in sight. The list is kept as a field
 * of `distanceFieldOf` is, by the Tiles of `seers`, which must be in the order of their indices. It is worked out
 * from the counts of the last seers that differ least from these, by the Tiles of the seers that left or came, so that
 * one opponent that makes a Step costs two lists of `seenFrom`.
 */
export function seenByField(ground: Ground, seers: readonly number[]): Int32Array {
  const key = `seen by ${seers.join(',')}`;
  const kept = ground.fields.get(key);
  if (kept !== undefined) {
    return kept;
  }
  // The seers that left and came since some counts kept: the two lists are in order, so one pass finds both.
  const changesFrom = (before: readonly number[]): { left: number[]; came: number[] } => {
    const left: number[] = [];
    const came: number[] = [];
    let i = 0;
    let j = 0;
    while (i < before.length || j < seers.length) {
      const a = before[i];
      const b = seers[j];
      if (b === undefined || (a !== undefined && a < b)) {
        left.push(a as number);
        i += 1;
      } else if (a === undefined || b < a) {
        came.push(b);
        j += 1;
      } else {
        i += 1;
        j += 1;
      }
    }
    return { left, came };
  };
  let counts: Int32Array | null = null;
  let changes: { left: number[]; came: number[] } = { left: [], came: [...seers] };
  for (const earlier of ground.seenBy) {
    const found = changesFrom(earlier.seers);
    if (found.left.length + found.came.length < changes.left.length + changes.came.length) {
      changes = found;
      counts = earlier.counts;
    }
  }
  const result = counts === null ? new Int32Array(ground.size) : counts.slice();
  for (const seer of changes.left) {
    for (const tile of seenFrom(ground, seer)) {
      result[tile] = (result[tile] as number) - 1;
    }
  }
  for (const seer of changes.came) {
    for (const tile of seenFrom(ground, seer)) {
      result[tile] = (result[tile] as number) + 1;
    }
  }
  ground.seenBy.push({ seers: [...seers], counts: result });
  if (ground.seenBy.length > SEEN_BY_KEPT) {
    ground.seenBy.shift();
  }
  return remember(ground.fields, key, result, FIELDS_KEPT);
}

/**
 * TAI, Concealed way: of the Tiles marked in `targets`, the one at the least Concealed way from the Tile `from`, of
 * several at that way the one of the least index, with that way; -1 and `UNREACHED` where none is reached. With no
 * `seenBy` it reads the way. The search stops at that Tile, since it takes the Tiles in the order of their ways and
 * then of their indices.
 */
export function nearestByWay(
  ground: Ground,
  from: number,
  seenBy: Int32Array | null,
  weight: number,
  targets: Uint8Array,
): { readonly tile: number; readonly way: number } {
  const times = new Int32Array(ground.size).fill(UNREACHED);
  const heap: number[] = [];
  times[from] = 0;
  push(heap, from);
  const stepTime = ground.stepTime['standard'];
  const { stepTo } = ground;
  while (heap.length > 0) {
    const key = pop(heap);
    const tile = key % KEY;
    const time = (key - tile) / KEY;
    if (time > (times[tile] as number)) {
      continue;
    }
    if (targets[tile] === 1) {
      return { tile, way: time };
    }
    for (let place = tile * 8; place < tile * 8 + 8; place += 1) {
      const step = stepTime[place] as number;
      if (step === 0) {
        continue;
      }
      const next = stepTo[place] as number;
      const arrival =
        time +
        (seenBy === null ? step : Math.floor((step * (100 + weight * (seenBy[next] as number))) / 100));
      if (arrival >= (times[next] as number)) {
        continue;
      }
      times[next] = arrival;
      push(heap, arrival * KEY + next);
    }
  }
  return { tile: -1, way: UNREACHED };
}

/**
 * TAI, Concealed way: the least Concealed way, by Standard steps, between each Tile and the nearest of `sources`: from
 * the sources to each Tile where `toward` is false, and from each Tile to the sources where it is true. Each Step
 * counts its time × (100 + `weight` × the number `seenBy` gives for the Tile it goes to) / 100, rounded down, with
 * `weight` in hundredths. It reads Steps as going either way in the same time, as every way of TAI does. Kept as a
 * field of `distanceFieldOf` is, by `key`, which must name the sources, the seers, and the weight.
 */
export function concealedField(
  ground: Ground,
  key: string,
  sources: readonly number[],
  seenBy: Int32Array,
  weight: number,
  toward: boolean,
): Int32Array {
  const name = `concealed ${toward ? 'to' : 'from'} ${key}`;
  const kept = ground.fields.get(name);
  if (kept !== undefined) {
    return kept;
  }
  const times = new Int32Array(ground.size).fill(UNREACHED);
  const heap: number[] = [];
  for (const start of sources) {
    if ((times[start] as number) !== 0) {
      times[start] = 0;
      push(heap, start);
    }
  }
  const stepTime = ground.stepTime['standard'];
  const { stepTo } = ground;
  while (heap.length > 0) {
    const key = pop(heap);
    const tile = key % KEY;
    const time = (key - tile) / KEY;
    if (time > (times[tile] as number)) {
      continue;
    }
    // A way to the sources goes the other way: its Step from `next` goes to `tile`.
    const here = toward ? 100 + weight * (seenBy[tile] as number) : 0;
    for (let place = tile * 8; place < tile * 8 + 8; place += 1) {
      const step = stepTime[place] as number;
      if (step === 0) {
        continue;
      }
      const next = stepTo[place] as number;
      const factor = toward ? here : 100 + weight * (seenBy[next] as number);
      const arrival = time + Math.floor((step * factor) / 100);
      if (arrival >= (times[next] as number)) {
        continue;
      }
      times[next] = arrival;
      push(heap, arrival * KEY + next);
    }
  }
  return remember(ground.fields, name, times, FIELDS_KEPT);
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
