/**
 * TCOMBAT: the ground of a Tactical combat as it stands, i.e. its Combat map with every Open Door as a Doorway and
 * without each Piece of which no Voxel column stands, together with what the rules ask of it again and again: the
 * Steps from each Tile, Line of sight, how high its Pieces stop a shot and where their Voxel columns stand, what a body
 * on one Tile shows to a Weapon voxel on another, and the least time between Tiles. Everything kept here follows from
 * the ground and the times of the Steps alone, so keeping it changes no answer; it only saves working the same answer
 * out twice. A ground is built anew when a Door opens and when a Voxel column breaks, so nothing kept here outlasts
 * the ground it was worked out on.
 *
 * A Tile is named by its index, row × width + column, and a time is a whole number of Ticks.
 */
import {
  KNEELING_CLEARANCE,
  KNEELING_HEIGHT,
  TILE_VOXELS,
  bodyOf,
  directionStep,
  weaponPoint,
  type Body,
  type Posture,
  type VoxelPoint,
} from './bodies.ts';
import { brokenKey, isGone, standingMap, type BrokenPiece } from './explosives.ts';
import { GRID_SIZE, hitChances, sightsOf, type FireGround } from './fire.ts';
import {
  FACINGS,
  facingNearest,
  facingStep,
  heightGroundOf,
  leansPastCorner,
  lineOfSightOn,
  shelterOnLine,
  sightGroundOf,
  type Facing,
  type HeightGround,
  type SightGround,
} from './geometry.ts';
import {
  DIRECTIONS,
  SIDES,
  isOpenTile,
  startingAreaAt,
  type CombatMap,
  type Direction,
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
import { FULL_HEIGHT } from './pieces.ts';

/** The time to a Tile that no Path reaches. */
export const UNREACHED = 0x7fffffff;

export interface Ground {
  /** The Combat map as it stands: with every Open Door as a Doorway, and without each Piece that is gone. */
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
  /** TCOMBAT, Pieces, Height: how high the Pieces stop a shot, by the Tile of their Edge or their own. */
  readonly heightGround: HeightGround;
  /** The same as a line from a Weapon voxel is walked over it. */
  readonly fire: FireGround;
  /**
   * TCOMBAT, Bodies, Kneeling: for each Tile, the Height of the highest Piece beside it whose Height is a number; 0
   * where none is.
   */
  readonly lowBeside: Uint8Array;
  /**
   * For each Tile and each of `DIRECTIONS`, at `4 × tile + direction`: 1 where the rules allow a Lean out from the
   * Tile that way, as far as the ground decides it.
   */
  readonly leanOut: Uint8Array;
  /**
   * How many Tiles north-west of a point of the grid have a Piece that stops a shot on them or on one of their Edges,
   * at `y × (width + 1) + x`, so that whether any stands in a rectangle of Tiles is read from four numbers.
   */
  readonly piecesBefore: Int32Array;
  /**
   * For each Tile: 1 where no Piece that stops a shot stands on it or on one of its Edges, nor on one of the eight
   * Tiles around it or on one of their Edges.
   */
  readonly clearAround: Uint8Array;
  /** What `seenFrom` found, by the Tile asked about. */
  readonly seen: (Uint32Array | undefined)[];
  /** TAI, Sheltered Tiles: for each opponent's Tile asked about, and each Tile: 0 while unknown, 1 sheltered, 2 not. */
  readonly shelter: (Uint8Array | undefined)[];
  /** TAI, Body on a Tile: at `4 × tile + direction`: 0 while unknown, 1 for a Lean past a corner, 2 for none. */
  readonly cornerLean: Uint8Array;
  /**
   * What `chancesBetween` found, in rows: the rows of the bodies that shoot from a Tile, and those of the bodies that
   * are shot at on one, each by `10 × tile + body`.
   */
  readonly chanceRows: readonly [Map<number, ChanceRow>, Map<number, ChanceRow>];
  /** The least times kept by `distanceField`, by their Step type and their sources. */
  readonly fields: Map<string, Int32Array>;
}

const grounds = new Map<string, Ground>();
const GROUNDS_KEPT = 8;
const FIELDS_KEPT = 64;

/**
 * TAI, Damage rate: the Hit chances between one body on one Tile and each body on each Tile, as `chancesBetween`
 * gives them; see `chanceRow`.
 */
export interface ChanceRow {
  /** Whether the one body is the shooter. */
  readonly shoots: boolean;
  /** The Tile of the one body, and the body as a place in `POSTURES`. */
  readonly tile: number;
  readonly posture: number;
  /**
   * At `10 × tile + body`: 0 while the row has not been asked about that body, 1 where the shooter has no Line of
   * fire, and otherwise 2 + the place of their Hit chances among `tables`.
   */
  readonly known: Int32Array;
  /** `GRID_SIZE` Hit chances for each pair of bodies that has a Line of fire, in the order they were asked about. */
  tables: Uint16Array;
  /** How many pairs `tables` holds. */
  count: number;
}

/** How many rows of each kind a ground keeps. */
const ROWS_KEPT = 64;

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

/**
 * TCOMBAT, Pieces, Voxel columns: where the Voxel columns of the Pieces of a ground are broken, as a line from a Weapon
 * voxel reads them; see `FireGround`. A Piece that is gone is not on the ground, so it has none.
 */
export function brokenColumns(
  width: number,
  height: number,
  broken: readonly BrokenPiece[],
): Pick<FireGround, 'westBroken' | 'northBroken' | 'tileGap' | 'tileRows'> {
  const westBroken = new Uint8Array((width + 1) * height);
  const northBroken = new Uint8Array(width * (height + 1));
  const tileGap = new Uint8Array(width * height);
  const tileRows = new Uint8Array(width * height * TILE_VOXELS);
  for (const piece of broken) {
    if (isGone(piece) || piece.columns.length === 0) {
      continue;
    }
    if ('edge' in piece) {
      const { line, x, y } = piece.edge;
      let bits = 0;
      for (const column of piece.columns) {
        bits |= 1 << column;
      }
      if (line === 'west') {
        westBroken[y * (width + 1) + x] = bits;
      } else {
        northBroken[y * width + x] = bits;
      }
    } else {
      const tile = piece.tile.y * width + piece.tile.x;
      tileGap[tile] = 1;
      for (const column of piece.columns) {
        const row = tile * TILE_VOXELS + Math.floor(column / TILE_VOXELS);
        tileRows[row] = (tileRows[row] as number) | (1 << (column % TILE_VOXELS));
      }
    }
  }
  return { westBroken, northBroken, tileGap, tileRows };
}

/**
 * TCOMBAT, Bodies, Kneeling: the Height of the highest Piece beside the Tile in column `x` of row `y` whose Height is
 * a number, i.e. of the Edge pieces on its four Edges and of the Tile objects on the four Tiles beyond them; 0 where
 * none is.
 */
export function lowBesideOf(
  fire: Pick<FireGround, 'width' | 'height' | 'westHeight' | 'northHeight' | 'tileHeight'>,
  x: number,
  y: number,
): number {
  const { width, height, westHeight, northHeight, tileHeight } = fire;
  const index = y * width + x;
  const beside = [
    northHeight[index] as number,
    westHeight[y * (width + 1) + x + 1] as number,
    northHeight[index + width] as number,
    westHeight[y * (width + 1) + x] as number,
    y > 0 ? (tileHeight[index - width] as number) : 0,
    x < width - 1 ? (tileHeight[index + 1] as number) : 0,
    y < height - 1 ? (tileHeight[index + width] as number) : 0,
    x > 0 ? (tileHeight[index - 1] as number) : 0,
  ];
  let low = 0;
  for (const piece of beside) {
    if (piece > low && piece < FULL_HEIGHT) {
      low = piece;
    }
  }
  return low;
}

/**
 * TCOMBAT, Blast, Breaking: how the Pieces of a ground stop a line once a Blast has broken Voxel columns of them: each
 * Piece that fell stands no more, and each other one has the gaps of its broken Voxel columns. `pieces` names, for each
 * Piece, the Voxel columns that the Blast broke and whether it fell. It is what the ground built for those broken
 * Voxel columns holds, without the work of building it, for a Blast that is only looked ahead to.
 */
export function fireAfter(
  fire: FireGround,
  pieces: readonly {
    readonly edge: EdgePosition | null;
    readonly tile: TilePosition | null;
    readonly columns: readonly number[];
    readonly fell: boolean;
  }[],
): FireGround {
  if (pieces.length === 0) {
    return fire;
  }
  const { width } = fire;
  const westHeight = fire.westHeight.slice();
  const northHeight = fire.northHeight.slice();
  const tileHeight = fire.tileHeight.slice();
  const westBroken = fire.westBroken.slice();
  const northBroken = fire.northBroken.slice();
  const tileGap = fire.tileGap.slice();
  const tileRows = fire.tileRows.slice();
  for (const { edge, tile, columns, fell } of pieces) {
    if (edge !== null) {
      const west = edge.line === 'west';
      const place = west ? edge.y * (width + 1) + edge.x : edge.y * width + edge.x;
      const heights = west ? westHeight : northHeight;
      const gaps = west ? westBroken : northBroken;
      if (fell) {
        heights[place] = 0;
        gaps[place] = 0;
      } else {
        for (const column of columns) {
          gaps[place] = (gaps[place] as number) | (1 << column);
        }
      }
    } else if (tile !== null) {
      const place = tile.y * width + tile.x;
      if (fell) {
        tileHeight[place] = 0;
        tileGap[place] = 0;
        tileRows.fill(0, place * TILE_VOXELS, (place + 1) * TILE_VOXELS);
      } else {
        tileGap[place] = 1;
        for (const column of columns) {
          const row = place * TILE_VOXELS + Math.floor(column / TILE_VOXELS);
          tileRows[row] = (tileRows[row] as number) | (1 << (column % TILE_VOXELS));
        }
      }
    }
  }
  return {
    width,
    height: fire.height,
    westHeight,
    northHeight,
    tileHeight,
    westBroken,
    northBroken,
    tileGap,
    tileRows,
  };
}

function build(map: CombatMap, rules: StepRules, broken: readonly BrokenPiece[]): Ground {
  const size = map.width * map.height;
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
  const fromMap = sightGroundOf(map);
  const heights = heightGroundOf(map);
  const width = map.width;
  const westBlocked = new Uint8Array(size);
  const northBlocked = new Uint8Array(size);
  const tileBlocked = new Uint8Array(size);
  // How high the Pieces stop a shot. An Edge on the rim holds an Edge piece too, so each row has one more west Edge
  // than Tiles, and each column one more north Edge.
  const westHeight = new Uint8Array((width + 1) * map.height);
  const northHeight = new Uint8Array(width * (map.height + 1));
  const tileHeight = new Uint8Array(size);
  for (let y = 0; y <= map.height; y += 1) {
    for (let x = 0; x <= width; x += 1) {
      if (y < map.height) {
        westHeight[y * (width + 1) + x] = heights.westHeight(x, y);
      }
      if (x < width) {
        northHeight[y * width + x] = heights.northHeight(x, y);
      }
    }
  }
  const lowBeside = new Uint8Array(size);
  const leanOut = new Uint8Array(size * 4);
  const piecesBefore = new Int32Array((width + 1) * (map.height + 1));
  for (let y = 0; y < map.height; y += 1) {
    for (let x = 0; x < map.width; x += 1) {
      const tile = { x, y };
      const index = y * map.width + x;
      open[index] = isOpenTile(map, tile) ? 1 : 0;
      westBlocked[index] = fromMap.westBlocked(x, y) ? 1 : 0;
      northBlocked[index] = fromMap.northBlocked(x, y) ? 1 : 0;
      tileBlocked[index] = fromMap.tileBlocked(x, y) ? 1 : 0;
      tileHeight[index] = heights.tileHeight(x, y);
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
  for (let y = 0; y < map.height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      // The Edge pieces on the four Edges of the Tile, toward north, east, south, and west, and the Tile objects on
      // the Tiles beyond them: the Pieces beside the Tile.
      const edges = [
        northHeight[index] as number,
        westHeight[y * (width + 1) + x + 1] as number,
        northHeight[index + width] as number,
        westHeight[y * (width + 1) + x] as number,
      ];
      const beyond = [
        y > 0 ? (tileHeight[index - width] as number) : -1,
        x < width - 1 ? (tileHeight[index + 1] as number) : -1,
        y < map.height - 1 ? (tileHeight[index + width] as number) : -1,
        x > 0 ? (tileHeight[index - 1] as number) : -1,
      ];
      lowBeside[index] = lowBesideOf(
        { width, height: map.height, westHeight, northHeight, tileHeight },
        x,
        y,
      );
      DIRECTIONS.forEach((_direction, place) => {
        // Kneeling and Lean: the Edge holds no Edge piece or one whose Height is None, and the Tile beyond it is a
        // Tile of the Combat map that holds no Tile object.
        leanOut[index * 4 + place] = edges[place] === 0 && beyond[place] === 0 ? 1 : 0;
      });
      const stops = edges.some((piece) => piece > 0) || (tileHeight[index] as number) > 0 ? 1 : 0;
      piecesBefore[(y + 1) * (width + 1) + x + 1] =
        stops +
        (piecesBefore[y * (width + 1) + x + 1] as number) +
        (piecesBefore[(y + 1) * (width + 1) + x] as number) -
        (piecesBefore[y * (width + 1) + x] as number);
    }
  }
  const clearAround = new Uint8Array(size);
  const row = width + 1;
  for (let y = 0; y < map.height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const minX = Math.max(0, x - 1);
      const minY = Math.max(0, y - 1);
      const maxX = Math.min(width - 1, x + 1);
      const maxY = Math.min(map.height - 1, y + 1);
      const pieces =
        (piecesBefore[(maxY + 1) * row + maxX + 1] as number) -
        (piecesBefore[minY * row + maxX + 1] as number) -
        (piecesBefore[(maxY + 1) * row + minX] as number) +
        (piecesBefore[minY * row + minX] as number);
      clearAround[y * width + x] = pieces === 0 ? 1 : 0;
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
    heightGround: {
      westHeight: (x, y) => westHeight[y * (width + 1) + x] as number,
      northHeight: (x, y) => northHeight[y * width + x] as number,
      tileHeight: (x, y) => tileHeight[y * width + x] as number,
    },
    fire: {
      width,
      height: map.height,
      westHeight,
      northHeight,
      tileHeight,
      ...brokenColumns(width, map.height, broken),
    },
    lowBeside,
    leanOut,
    piecesBefore,
    clearAround,
    seen: [],
    shelter: [],
    cornerLean: new Uint8Array(size * 4),
    chanceRows: [new Map(), new Map()],
    fields: new Map(),
  };
}

/**
 * TCOMBAT, Step, Doors, and Pieces, Voxel columns: the ground as it stands for a Combat map, its Open Doors, and the
 * broken Voxel columns of its Pieces. An Open Door acts as a Doorway in every rule, a Piece of which no Voxel column
 * stands is on the ground no more, and one of which some stand has the Movement, the Sight, and the Height of its
 * kind, and stops a line only where they stand.
 */
export function groundOf(
  map: CombatMap,
  openDoors: readonly EdgePosition[],
  rules: StepRules,
  broken: readonly BrokenPiece[] = [],
): Ground {
  const standing = standingMap(map, openDoors, broken);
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
    brokenKey(broken),
  ].join('|');
  return remember(grounds, key, grounds.get(key) ?? build(standing, rules, broken), GROUNDS_KEPT);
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
    known = shelterOnLine(ground.heightGround, fromX, (from - fromX) / width, toX, (tile - toX) / width)
      ? 1
      : 2;
    row[tile] = known;
  }
  return known === 1;
}

/** TCOMBAT, Kneeling and Lean: whether the ground allows a Lean out from a Tile toward a direction. */
export const leanOutAllowed = (ground: Ground, tile: number, direction: Direction): boolean =>
  ground.leanOut[tile * 4 + DIRECTIONS.indexOf(direction)] === 1;

/** TCOMBAT, Bodies: the body of a Combatant that stands on a Tile of the ground and holds itself so. */
export function bodyOn(ground: Ground, tile: TilePosition, posture: Posture): Body {
  return bodyOf(tile, posture, ground.lowBeside[tileIndex(ground, tile)] as number);
}

/** TCOMBAT, Bodies, Weapon voxel: the middle of the Weapon voxel of such a Combatant with a Facing. */
export function weaponOn(ground: Ground, tile: TilePosition, posture: Posture, facing: Facing): VoxelPoint {
  return weaponPoint(tile, posture, facing, ground.lowBeside[tileIndex(ground, tile)] as number);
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
    const past = leansPastCorner(ground.map, tileAt(ground, tile), DIRECTIONS[direction] as Direction);
    known = past ? 1 : 2;
    ground.cornerLean[tile * 4 + direction] = known;
  }
  return known === 1;
}

/** What `seenFrom` works with: for each Tile, the directions in which the middle of the Tile asked about sees it. */
interface Sweep {
  /** The least and the greatest direction, each as a vector in half Tiles. */
  readonly loX: Int32Array;
  readonly loY: Int32Array;
  readonly hiX: Int32Array;
  readonly hiY: Int32Array;
  /** 1 for each Tile that has directions. */
  readonly reached: Uint8Array;
  /** The Tiles that have directions, in the order they came to have them. */
  readonly queue: Int32Array;
}
const sweeps = new WeakMap<Ground, Sweep>();

/**
 * TCOMBAT, Line of fire, Pieces: the Tiles into which some straight line from the middle of a Tile leads before a
 * Piece of Full Height stops it, as bits by the index of each Tile. A body with no Lean stands within its Tile, and
 * the Weapon voxel of such a body on the middle of its Tile, so a shooter with no Lean has no Line of fire to a body
 * on a Tile that is not among them. It may hold a Tile to which no line leads, never the reverse.
 *
 * The lines spread from the Tile outward: each Tile is reached through the Edges it shares with the Tiles nearer to
 * the start, in the directions that reach such a Tile and pass through that Edge. What reaches a Tile through two
 * Edges is kept as one span of directions from the least to the greatest, which is where a Tile may be held that no
 * line reaches. A direction is a whole-number vector and two are compared by their cross product, so nothing here is
 * rounded.
 */
function seenFrom(ground: Ground, source: number): Uint32Array {
  const kept = ground.seen[source];
  if (kept !== undefined) {
    return kept;
  }
  const { width, height, size } = ground;
  const { westHeight, northHeight, tileHeight, westBroken, northBroken, tileGap } = ground.fire;
  // Voxel columns: a Piece of Full Height with a broken Voxel column lets a line through its gap, so it stops none of
  // the lines here, which keeps a Tile to which a line may lead.
  const westOpen = (place: number): boolean =>
    (westHeight[place] as number) < FULL_HEIGHT || westBroken[place] !== 0;
  const northOpen = (place: number): boolean =>
    (northHeight[place] as number) < FULL_HEIGHT || northBroken[place] !== 0;
  const tileOpen = (tile: number): boolean =>
    (tileHeight[tile] as number) < FULL_HEIGHT || tileGap[tile] !== 0;
  let sweep = sweeps.get(ground);
  if (sweep === undefined) {
    sweep = {
      loX: new Int32Array(size),
      loY: new Int32Array(size),
      hiX: new Int32Array(size),
      hiY: new Int32Array(size),
      reached: new Uint8Array(size),
      queue: new Int32Array(size),
    };
    sweeps.set(ground, sweep);
  }
  const { loX, loY, hiX, hiY, reached, queue } = sweep;
  reached.fill(0);
  const seen = new Uint32Array((size + 31) >> 5);
  const sourceX = source % width;
  const sourceY = (source - sourceX) / width;
  // The middle of the Tile, in half Tiles, so that the corner of column `x` and row `y` lies at (2x, 2y).
  const middleX = 2 * sourceX + 1;
  const middleY = 2 * sourceY + 1;
  let queued = 0;

  /**
   * Lets the directions from (`fromLoX`, `fromLoY`) to (`fromHiX`, `fromHiY`) that pass through the Edge between the
   * corners (`oneX`, `oneY`) and (`otherX`, `otherY`) reach the Tile `to`.
   */
  const pass = (
    to: number,
    oneX: number,
    oneY: number,
    otherX: number,
    otherY: number,
    whole: boolean,
    fromLoX: number,
    fromLoY: number,
    fromHiX: number,
    fromHiY: number,
  ): void => {
    // The Edge as the middle sees it, from its least direction to its greatest.
    let edgeLoX = 2 * oneX - middleX;
    let edgeLoY = 2 * oneY - middleY;
    let edgeHiX = 2 * otherX - middleX;
    let edgeHiY = 2 * otherY - middleY;
    if (edgeLoX * edgeHiY - edgeLoY * edgeHiX < 0) {
      [edgeLoX, edgeLoY, edgeHiX, edgeHiY] = [edgeHiX, edgeHiY, edgeLoX, edgeLoY];
    }
    if (!whole) {
      // Only the directions that reach the Tile the lines come from.
      if (fromLoX * edgeLoY - fromLoY * edgeLoX < 0) {
        edgeLoX = fromLoX;
        edgeLoY = fromLoY;
      }
      if (fromHiX * edgeHiY - fromHiY * edgeHiX > 0) {
        edgeHiX = fromHiX;
        edgeHiY = fromHiY;
      }
      if (edgeLoX * edgeHiY - edgeLoY * edgeHiX < 0) {
        return;
      }
    }
    if (reached[to] === 0) {
      reached[to] = 1;
      queue[queued] = to;
      queued += 1;
      loX[to] = edgeLoX;
      loY[to] = edgeLoY;
      hiX[to] = edgeHiX;
      hiY[to] = edgeHiY;
      return;
    }
    if ((loX[to] as number) * edgeLoY - (loY[to] as number) * edgeLoX < 0) {
      loX[to] = edgeLoX;
      loY[to] = edgeLoY;
    }
    if ((hiX[to] as number) * edgeHiY - (hiY[to] as number) * edgeHiX > 0) {
      hiX[to] = edgeHiX;
      hiY[to] = edgeHiY;
    }
  };

  /** Lets the lines that reach the Tile at (`x`, `y`) go on to the four Tiles beside it that lie further out. */
  const spread = (tile: number, x: number, y: number, whole: boolean): void => {
    const fromLoX = loX[tile] as number;
    const fromLoY = loY[tile] as number;
    const fromHiX = hiX[tile] as number;
    const fromHiY = hiY[tile] as number;
    // Toward east and toward west, across the west Edge of the Tile further east.
    if (x >= sourceX && x + 1 < width) {
      const to = tile + 1;
      if (westOpen(y * (width + 1) + x + 1) && tileOpen(to)) {
        pass(to, x + 1, y, x + 1, y + 1, whole, fromLoX, fromLoY, fromHiX, fromHiY);
      }
    }
    if (x <= sourceX && x > 0) {
      const to = tile - 1;
      if (westOpen(y * (width + 1) + x) && tileOpen(to)) {
        pass(to, x, y, x, y + 1, whole, fromLoX, fromLoY, fromHiX, fromHiY);
      }
    }
    // Toward south and toward north, across the north Edge of the Tile further south.
    if (y >= sourceY && y + 1 < height) {
      const to = tile + width;
      if (northOpen((y + 1) * width + x) && tileOpen(to)) {
        pass(to, x, y + 1, x + 1, y + 1, whole, fromLoX, fromLoY, fromHiX, fromHiY);
      }
    }
    if (y <= sourceY && y > 0) {
      const to = tile - width;
      if (northOpen(y * width + x) && tileOpen(to)) {
        pass(to, x, y, x + 1, y, whole, fromLoX, fromLoY, fromHiX, fromHiY);
      }
    }
  };

  seen[source >> 5] = (seen[source >> 5] as number) | (1 << (source & 31));
  reached[source] = 1;
  // From its middle a Tile is left in every direction.
  spread(source, sourceX, sourceY, true);
  // Each Tile is reached only from Tiles nearer to the start, which stand before it in the queue.
  for (let next = 0; next < queued; next += 1) {
    const tile = queue[next] as number;
    seen[tile >> 5] = (seen[tile >> 5] as number) | (1 << (tile & 31));
    const x = tile % width;
    spread(tile, x, (tile - x) / width, false);
  }
  ground.seen[source] = seen;
  return seen;
}

/**
 * Whether some straight line from the middle of the Tile `from` leads into the Tile `to` before a Piece of Full Height
 * stops it; see `seenFrom`. Where none does, a shooter with no Lean on `from` has no Line of fire to a body that
 * stands within `to`.
 */
export function seesInto(ground: Ground, from: number, to: number): boolean {
  return (((seenFrom(ground, from)[to >> 5] as number) >>> (to & 31)) & 1) === 1;
}

/** In how many upright slices, and at how many places across a disc, the Tactical AI has a body worked out. */
const WEIGHED_SLICES = 8;
const WEIGHED_SAMPLES = 16;

/** The Hit chances between two bodies with no Piece between them, by how the two stand to each other. */
const chancesInTheOpen = new Map<number, Uint16Array | null>();
const OPEN_KEPT = 200_000;

/** The places in `POSTURES` of the two bodies with no Lean: not Kneeling, and Kneeling. */
const UPRIGHT_PLACE = 0;
const KNEELING_PLACE = 5;
const WITHOUT_LEAN: readonly number[] = [UPRIGHT_PLACE, KNEELING_PLACE];

/** Whether no Piece that stops a shot stands on a Tile, or on an Edge of one, of the rectangle of Tiles given. */
export function noPieces(ground: Ground, minX: number, minY: number, maxX: number, maxY: number): boolean {
  const { piecesBefore: before, width } = ground;
  const row = width + 1;
  return (
    (before[(maxY + 1) * row + maxX + 1] as number) -
      (before[minY * row + maxX + 1] as number) -
      (before[(maxY + 1) * row + minX] as number) +
      (before[minY * row + minX] as number) ===
    0
  );
}

/**
 * Whether no Piece that stops a shot stands near the straight line between the middles of two Tiles: on a Tile the
 * line passes over, on one of the eight Tiles around such a Tile, or on an Edge of one of them. Every line from the
 * middle of the one Tile to a point of the other stays over those Tiles.
 */
function clearBetween(ground: Ground, from: number, to: number): boolean {
  const { width, clearAround } = ground;
  const fromX = from % width;
  const toX = to % width;
  const columns = Math.abs(toX - fromX);
  const rows = Math.abs((to - toX) / width - (from - fromX) / width);
  const stepX = toX > fromX ? 1 : -1;
  const stepY = to > from ? width : -width;
  let tile = from;
  // The line is walked from Tile to Tile: `ahead` is above 0 while it next leaves a Tile toward the column of the
  // other Tile, and it passes through a corner of four Tiles where `ahead` is 0.
  let ahead = columns - rows;
  for (let left = columns + rows; ; left -= 1) {
    if (clearAround[tile] === 0) {
      return false;
    }
    if (left === 0) {
      return true;
    }
    if (ahead > 0) {
      tile += stepX;
      ahead -= 2 * rows;
    } else {
      tile += stepY;
      ahead += 2 * columns;
    }
  }
}

/**
 * `chancesBetween` for each of the bodies `fromPostures` of a shooter on the Tile `from` at each of the bodies
 * `toPostures` of a Combatant on the Tile `to`: that of the shooter body `f` at the body `t` at
 * `toPostures.length × f + t`. Where a side has two bodies, they are the two with no Lean, which stand at one place
 * seen from above, so that one look along each line serves both.
 */
function chancesAmong(
  ground: Ground,
  from: number,
  fromPostures: readonly number[],
  to: number,
  toPostures: readonly number[],
): (Uint16Array | null)[] {
  const { width } = ground;
  const fromX = from % width;
  const fromY = (from - fromX) / width;
  const toX = to % width;
  const toY = (to - toX) / width;
  const shooters = fromPostures.map((posture) => POSTURES[posture] as Posture);
  const targets = toPostures.map((posture) => POSTURES[posture] as Posture);
  const facing = facingNearest(toX - fromX, toY - fromY);
  const fromLean = (shooters[0] as Posture).lean;
  const toLean = (targets[0] as Posture).lean;
  const fromStep = fromLean === null ? { x: 0, y: 0 } : directionStep(fromLean);
  const toStep = toLean === null ? { x: 0, y: 0 } : directionStep(toLean);
  // Every line between the two stays over the Tiles they stand on and lean over, and those between them.
  const minX = Math.max(0, Math.min(fromX, fromX + fromStep.x, toX, toX + toStep.x));
  const maxX = Math.min(width - 1, Math.max(fromX, fromX + fromStep.x, toX, toX + toStep.x));
  const minY = Math.max(0, Math.min(fromY, fromY + fromStep.y, toY, toY + toStep.y));
  const maxY = Math.min(ground.height - 1, Math.max(fromY, fromY + fromStep.y, toY, toY + toStep.y));
  const kneelsLow = (tile: number): boolean =>
    (ground.lowBeside[tile] as number) + KNEELING_CLEARANCE <= KNEELING_HEIGHT;
  // Two bodies with no Lean stand on the middles of their Tiles, so a look along the line between them suffices; a
  // Lean moves a body and its Weapon voxel off the middle, so the whole rectangle of Tiles between the two is asked.
  const open =
    fromLean === null && toLean === null
      ? clearBetween(ground, from, to)
      : noPieces(ground, minX, minY, maxX, maxY) && kneelsLow(from) && kneelsLow(to);
  if (open) {
    // In the open the answer is the same wherever the two stand, so it is worked out for a shooter on the first Tile
    // of a ground without Pieces, and shared by every ground. Nothing of it depends on where that is: each place
    // enters as its distance from the Weapon voxel, which a machine number holds exactly. No Piece beside either
    // Tile is high enough for a Kneeling body to kneel up, so each is as high as in the open.
    const between = (toX - fromX + 128) * 256 + (toY - fromY + 128);
    const keys = fromPostures.flatMap((shooter) =>
      toPostures.map((target) => (between * 10 + shooter) * 10 + target),
    );
    let shared = keys.map((key) => chancesInTheOpen.get(key));
    if (shared.includes(undefined)) {
      if (chancesInTheOpen.size >= OPEN_KEPT) {
        chancesInTheOpen.clear();
      }
      const origin = { x: 0, y: 0 };
      shared = sightsOf(
        null,
        shooters.map((shooter) => weaponPoint(origin, shooter, facing, 0)),
        targets.map((target) => bodyOf({ x: toX - fromX, y: toY - fromY }, target, 0)),
        WEIGHED_SLICES,
      ).map((seen) => hitChances(seen, WEIGHED_SAMPLES));
      keys.forEach((key, index) => chancesInTheOpen.set(key, shared[index] as Uint16Array | null));
    }
    return shared as (Uint16Array | null)[];
  }
  return sightsOf(
    ground.fire,
    shooters.map((shooter) => weaponOn(ground, { x: fromX, y: fromY }, shooter, facing)),
    targets.map((target) => bodyOn(ground, { x: toX, y: toY }, target)),
    WEIGHED_SLICES,
  ).map((seen) => hitChances(seen, WEIGHED_SAMPLES));
}

/**
 * TAI, Damage rate, Hit chance: the Hit chances, as `hitChances` of `fire.ts` gives them, of a shooter that stands on
 * the Tile `from` with the body `fromPosture` at a Combatant that stands on the Tile `to` with the body `toPosture`;
 * null where it so has no Line of fire. The shooter has the Facing nearest to the direction to the Tile of the other,
 * and the body of no third Combatant stops a line, so the answer depends on the ground alone, and a `ChanceRow` keeps
 * it. The two bodies are places in `POSTURES`.
 */
export function chancesBetween(
  ground: Ground,
  from: number,
  fromPosture: number,
  to: number,
  toPosture: number,
): Uint16Array | null {
  return chancesAmong(ground, from, [fromPosture], to, [toPosture])[0] as Uint16Array | null;
}

/**
 * The row in which the answers of `chancesBetween` for one body on one Tile are kept: with `shoots`, those of that
 * body as the shooter at each other body, and otherwise those of each other body as the shooter at it. The Tactical
 * AI asks about few such bodies, i.e. the opponents as they stand, against every Tile a Combatant weighs. A ground
 * keeps the rows asked for last.
 */
export function chanceRow(ground: Ground, shoots: boolean, tile: number, posture: number): ChanceRow {
  const rows = ground.chanceRows[shoots ? 0 : 1];
  const key = tile * 10 + posture;
  let row = rows.get(key);
  if (row === undefined) {
    row = {
      shoots,
      tile,
      posture,
      known: new Int32Array(ground.size * 10),
      tables: new Uint16Array(GRID_SIZE * 64),
      count: 0,
    };
  } else {
    rows.delete(key);
  }
  rows.set(key, row);
  if (rows.size > ROWS_KEPT) {
    for (const oldest of rows.keys()) {
      rows.delete(oldest);
      break;
    }
  }
  return row;
}

/** Keeps the Hit chances of one pair of bodies in a row, and returns what `known` then holds for them. */
function keepChances(row: ChanceRow, place: number, chances: Uint16Array | null): number {
  if (chances === null) {
    row.known[place] = 1;
    return 1;
  }
  if ((row.count + 1) * GRID_SIZE > row.tables.length) {
    const wider = new Uint16Array(row.tables.length * 2);
    wider.set(row.tables);
    row.tables = wider;
  }
  row.tables.set(chances, row.count * GRID_SIZE);
  row.count += 1;
  row.known[place] = row.count + 1;
  return row.count + 1;
}

/**
 * What a row holds of the body `posture` on the Tile `tile`, as `known` of `ChanceRow` says it, worked out by
 * `chancesBetween` where the row has not been asked about it. A body with no Lean is worked out together with the
 * other one, since the Tactical AI weighs a Tile with both.
 */
export function chancesIn(ground: Ground, row: ChanceRow, tile: number, posture: number): number {
  const place = tile * 10 + posture;
  const known = row.known[place] as number;
  if (known !== 0) {
    return known;
  }
  const postures = posture === UPRIGHT_PLACE || posture === KNEELING_PLACE ? WITHOUT_LEAN : [posture];
  // A shooter with no Lean looks from the middle of its Tile, and the body it looks at stands within its Tile and,
  // with a Lean, the Tile toward which it leans. Where no line leads from the one into the others, it has no Line
  // of fire, which most pairs of Tiles of a Combat map with Walls come to.
  const shooter = POSTURES[row.shoots ? row.posture : posture] as Posture;
  if (shooter.lean === null) {
    const from = row.shoots ? row.tile : tile;
    const to = row.shoots ? tile : row.tile;
    const lean = (POSTURES[row.shoots ? posture : row.posture] as Posture).lean;
    const step = lean === null ? null : directionStep(lean);
    if (
      !seesInto(ground, from, to) &&
      (step === null || !seesInto(ground, from, to + step.y * ground.width + step.x))
    ) {
      for (const each of postures) {
        row.known[tile * 10 + each] = 1;
      }
      return 1;
    }
  }
  const found = row.shoots
    ? chancesAmong(ground, row.tile, [row.posture], tile, postures)
    : chancesAmong(ground, tile, postures, row.tile, [row.posture]);
  postures.forEach((each, index) => {
    keepChances(row, tile * 10 + each, found[index] as Uint16Array | null);
  });
  return row.known[place] as number;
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
