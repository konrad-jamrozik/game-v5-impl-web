/**
 * MAPGEN, Parcel kinds: how each Parcel kind fills a Parcel with what its Sites hold in the Biome. A Parcel kind first
 * lays down the ground and what stands on Edges, e.g. the Walls and Doors of a Building, and then, once every Door has
 * its way out kept clear, its Tile objects.
 */
import { MAP_GENERATOR_DOORWAY, MAP_GENERATOR_WALL, type ParcelKind } from '../../../../gdr/index.ts';
import { DIRECTIONS, type Direction } from '../map.ts';
import { hasVariant, turnedSize, type PieceKind } from '../pieces.ts';
import type { BiomeDraws, DrawnPiece } from './draws.ts';
import { siteCode, type Grid, type PieceName, type Rect, type Turns } from './grid.ts';
import type { MapRandom } from './random.ts';

/** The zone of a Tile: the number of its Parcel from 0, a part of a road, or a Tile the Map generator leaves alone. */
export const ZONE_ROAD = -1;
export const ZONE_ROADSIDE = -2;
export const ZONE_OUTSIDE = -3;

/** Which way the road through a Tile runs. */
export const AXIS_NONE = 0;
export const AXIS_NS = 1;
export const AXIS_WE = 2;
export const AXIS_CROSS = 3;

/** A straight stretch of a road: which way it runs, and its carriageway. */
export interface RoadSegment {
  readonly axis: 'ns' | 'we';
  readonly carriage: Rect;
}

/** A Parcel as a Generation method lays it out: its Parcel kind and its Tiles. */
export interface ParcelPlan {
  readonly kind: ParcelKind;
  readonly tiles: readonly number[];
}

/** MAPGEN, Parcel kinds, Building: a road counts as near a side of a Building within this many Tiles. */
const ROAD_NEAR = 8;

/** MAPGEN, Parcel kinds, Building: a Building of more than this many Tiles has a second Door. */
const SECOND_DOOR_TILES = 60;

/** The turns of a Tile object that stands with its back to a Wall toward a direction; a Tile object at turns 0 has its back to the north. */
const BACK_TO: Readonly<Record<Direction, Turns>> = { north: 0, east: 1, south: 2, west: 3 };

/** Everything a Parcel kind reads and changes while it fills a Parcel. */
export class Fill {
  readonly grid: Grid;
  readonly random: MapRandom;
  readonly draws: BiomeDraws;
  /** The way from one Starting area to the other: west to east, or north to south. */
  readonly attack: 'we' | 'ns';
  /** For each Tile: its zone. */
  readonly zone: Int32Array;
  /** For each Tile of a road: which way the road runs. */
  readonly axis: Uint8Array;
  readonly roads: RoadSegment[] = [];
  private steps: Int32Array | null = null;

  constructor(grid: Grid, random: MapRandom, draws: BiomeDraws, attack: 'we' | 'ns') {
    this.grid = grid;
    this.random = random;
    this.draws = draws;
    this.attack = attack;
    this.zone = new Int32Array(grid.width * grid.height);
    this.axis = new Uint8Array(grid.width * grid.height);
  }

  /**
   * For each Tile: how many steps, whatever stands between, lead from it to the nearest Tile of a Road or a Roadside;
   * −1 where the Combat map has none. Found once the roads have their Sites.
   */
  roadSteps(): Int32Array {
    if (this.steps === null) {
      const { grid } = this;
      const steps = new Int32Array(grid.width * grid.height).fill(-1);
      const queue: number[] = [];
      const road = siteCode('road');
      const roadside = siteCode('roadside');
      for (let index = 0; index < steps.length; index += 1) {
        if (grid.site[index] === road || grid.site[index] === roadside) {
          steps[index] = 0;
          queue.push(index);
        }
      }
      for (const index of queue) {
        for (const direction of DIRECTIONS) {
          const next = grid.beside(index, direction);
          if (next >= 0 && steps[next] === -1) {
            steps[next] = (steps[index] ?? 0) + 1;
            queue.push(next);
          }
        }
      }
      this.steps = steps;
    }
    return this.steps;
  }
}

/** The turns that lay a Tile object of a kind along a line that runs west to east or north to south. */
function turnsAlong(kind: PieceKind, axis: 'ns' | 'we'): readonly Turns[] {
  const [width, depth] = kind.size ?? [1, 1];
  if (width === depth) {
    return [0, 1, 2, 3];
  }
  const longWestToEast = width > depth;
  return (axis === 'we') === longWestToEast ? [0, 2] : [1, 3];
}

/** Whether no Tile around a rectangle of Tiles, the 8 around each, holds a Tile object. */
function roomAround(grid: Grid, x: number, y: number, across: number, depth: number): boolean {
  for (let row = y - 1; row <= y + depth; row += 1) {
    for (let column = x - 1; column <= x + across; column += 1) {
      if (grid.has(column, row) && grid.objectAt(grid.at(column, row)) !== -1) {
        return false;
      }
    }
  }
  return true;
}

/** Keeps the two Tiles of an Edge clear of Tile objects, e.g. of a Door. */
function keepClear(grid: Grid, edge: number): void {
  for (const tile of grid.tilesOf(edge)) {
    if (tile >= 0) {
      grid.keepClear[tile] = 1;
    }
  }
}

/** MAPGEN, Parcel kinds, Road: the carriageways take the ground of the Road, and the Roadsides that of the Roadside. */
export function paintRoads(fill: Fill): void {
  const { grid, draws } = fill;
  const carriage = draws.ground('road');
  const roadside = draws.ground('roadside');
  for (let index = 0; index < fill.zone.length; index += 1) {
    if (fill.zone[index] === ZONE_ROAD) {
      grid.ground[index] = carriage;
      grid.site[index] = siteCode('road');
    } else if (fill.zone[index] === ZONE_ROADSIDE) {
      grid.ground[index] = roadside;
      grid.site[index] = siteCode('roadside');
    }
  }
}

/** How many Tiles of carriageway lie across the road through a Tile, the Tile among them. */
function carriageAcross(fill: Fill, index: number): number {
  const { grid } = fill;
  const across: readonly Direction[] = fill.axis[index] === AXIS_NS ? ['west', 'east'] : ['north', 'south'];
  let count = 1;
  for (const direction of across) {
    let next = grid.beside(index, direction);
    while (next >= 0 && fill.zone[next] === ZONE_ROAD) {
      count += 1;
      next = grid.beside(next, direction);
    }
  }
  return count;
}

/**
 * MAPGEN, Parcel kinds, Road: Tile objects of the Road stand along the edges of the carriageway, turned along the road,
 * and those of the Roadside along the Roadsides. Where the carriageway is at least 4 Tiles wide, a short line of
 * Barricade Edge pieces stands across half of it in one Road in three.
 */
export function furnishRoads(fill: Fill): void {
  const { grid, random, draws } = fill;
  const roadTiles: number[] = [];
  const roadsideTiles: number[] = [];
  for (let index = 0; index < fill.zone.length; index += 1) {
    if (fill.zone[index] === ZONE_ROAD && (fill.axis[index] === AXIS_NS || fill.axis[index] === AXIS_WE)) {
      roadTiles.push(index);
    } else if (fill.zone[index] === ZONE_ROADSIDE) {
      roadsideTiles.push(index);
    }
  }
  // Along the edges of the carriageway, with a Tile free before and after each, so that a road stays a road.
  const roadTarget = Math.floor((draws.fill('road') * roadTiles.length) / 100);
  let filled = 0;
  const edgeTiles = roadTiles.filter((index) => {
    const sides: readonly Direction[] = fill.axis[index] === AXIS_NS ? ['west', 'east'] : ['north', 'south'];
    return sides.some((direction) => {
      const next = grid.beside(index, direction);
      return next < 0 || fill.zone[next] !== ZONE_ROAD;
    });
  });
  for (const index of random.shuffle(edgeTiles)) {
    if (filled >= roadTarget) {
      break;
    }
    const drawn = draws.piece('road', (kind) => kind.standsOn === 'tiles');
    if (drawn === null) {
      break;
    }
    const northToSouth = fill.axis[index] === AXIS_NS;
    const turns = random.pick(turnsAlong(drawn.kind, northToSouth ? 'ns' : 'we')) ?? 0;
    const [across, depth] = turnedSize(drawn.kind, turns);
    const wide = northToSouth ? across : depth;
    if (wide > carriageAcross(fill, index) - 2) {
      continue;
    }
    const x0 = grid.xOf(index);
    const y0 = grid.yOf(index);
    const before = grid.beside(index, northToSouth ? 'west' : 'north');
    const atStart = before < 0 || fill.zone[before] !== ZONE_ROAD;
    const x = northToSouth && !atStart ? x0 - across + 1 : x0;
    const y = !northToSouth && !atStart ? y0 - depth + 1 : y0;
    const axis = fill.axis[index];
    const allowed = (tile: number) => fill.zone[tile] === ZONE_ROAD && fill.axis[tile] === axis;
    if (!grid.fits(drawn.kind, x, y, turns, allowed)) {
      continue;
    }
    // A Tile free before and after it along the road.
    const ends = northToSouth
      ? [grid.has(x, y - 1) ? grid.at(x, y - 1) : -1, grid.has(x, y + depth) ? grid.at(x, y + depth) : -1]
      : [grid.has(x - 1, y) ? grid.at(x - 1, y) : -1, grid.has(x + across, y) ? grid.at(x + across, y) : -1];
    if (ends.some((tile) => tile >= 0 && grid.objectAt(tile) !== -1)) {
      continue;
    }
    filled += grid.place(drawn.kind, x, y, turns, drawn.variant);
  }
  // Along the Roadsides, each with room around it.
  const roadsideTarget = Math.floor((draws.fill('roadside') * roadsideTiles.length) / 100);
  filled = 0;
  for (const index of random.shuffle([...roadsideTiles])) {
    if (filled >= roadsideTarget) {
      break;
    }
    const drawn = draws.piece('roadside', (kind) => kind.standsOn === 'tiles');
    if (drawn === null) {
      break;
    }
    const axis = fill.axis[index];
    const options: readonly Turns[] =
      axis === AXIS_NS
        ? turnsAlong(drawn.kind, 'ns')
        : axis === AXIS_WE
          ? turnsAlong(drawn.kind, 'we')
          : [0, 1, 2, 3];
    const turns = random.pick(options) ?? 0;
    const [across, depth] = turnedSize(drawn.kind, turns);
    const x = grid.xOf(index);
    const y = grid.yOf(index);
    if (
      grid.fits(drawn.kind, x, y, turns, (tile) => fill.zone[tile] === ZONE_ROADSIDE) &&
      roomAround(grid, x, y, across, depth)
    ) {
      filled += grid.place(drawn.kind, x, y, turns, drawn.variant);
    }
  }
  // Barricades across half of a wide carriageway.
  for (const segment of fill.roads) {
    const { carriage } = segment;
    const northToSouth = segment.axis === 'ns';
    const wide = northToSouth ? carriage.width : carriage.height;
    const length = northToSouth ? carriage.height : carriage.width;
    if (wide < 4 || length < 8 || !random.chance(1, 3)) {
      continue;
    }
    const drawn = draws.piece('barricade', (kind) => kind.standsOn === 'edge');
    if (drawn === null) {
      continue;
    }
    const along = random.int(3, length - 4);
    const half = Math.floor(wide / 2);
    const first = random.chance(1, 2) ? 0 : wide - half;
    const edges: number[] = [];
    for (let k = first; k < first + half; k += 1) {
      const x = northToSouth ? carriage.x + k : carriage.x + along;
      const y = northToSouth ? carriage.y + along : carriage.y + k;
      edges.push(grid.edge(grid.at(x, y), northToSouth ? 'north' : 'west'));
    }
    putLine(fill, edges, drawn, (tile) => fill.zone[tile] === ZONE_ROAD && fill.axis[tile] !== AXIS_CROSS);
  }
}

/** Puts a line of Edge pieces on Edges whose Tiles are all `allowed` and not reserved, and which hold none; or nothing. */
function putLine(
  fill: Fill,
  edges: readonly number[],
  drawn: DrawnPiece,
  allowed: (tile: number) => boolean,
): boolean {
  const { grid } = fill;
  const fits = edges.every(
    (edge) =>
      grid.pieceOn(edge) === null &&
      grid.edgeLocked[edge] === 0 &&
      grid.tilesOf(edge).every((tile) => tile >= 0 && allowed(tile) && grid.reserved[tile] === 0),
  );
  if (fits) {
    for (const edge of edges) {
      grid.setPiece(edge, { kind: drawn.kind.id, variant: drawn.variant });
    }
  }
  return fits;
}

/**
 * The largest rectangle of Tiles of a Parcel that are all `free`, or null where none is. Of rectangles of the same
 * size, the one found first, scanning rows from the north, is kept.
 */
export function largestRectangle(
  grid: Grid,
  tiles: readonly number[],
  free: (index: number) => boolean,
): Rect | null {
  if (tiles.length === 0) {
    return null;
  }
  let minX = grid.width;
  let minY = grid.height;
  let maxX = -1;
  let maxY = -1;
  for (const index of tiles) {
    minX = Math.min(minX, grid.xOf(index));
    maxX = Math.max(maxX, grid.xOf(index));
    minY = Math.min(minY, grid.yOf(index));
    maxY = Math.max(maxY, grid.yOf(index));
  }
  const span = maxX - minX + 1;
  const heights = new Int32Array(span);
  let best: Rect | null = null;
  for (let y = minY; y <= maxY; y += 1) {
    for (let k = 0; k < span; k += 1) {
      heights[k] = free(grid.at(minX + k, y)) ? (heights[k] ?? 0) + 1 : 0;
    }
    // The largest rectangle under the histogram of the heights, by a stack of rising heights.
    const stack: number[] = [];
    for (let k = 0; k <= span; k += 1) {
      const height = k < span ? (heights[k] ?? 0) : 0;
      while (stack.length > 0 && (heights[stack[stack.length - 1] ?? 0] ?? 0) >= height) {
        const top = stack.pop() ?? 0;
        const tall = heights[top] ?? 0;
        const from = stack.length > 0 ? (stack[stack.length - 1] ?? 0) + 1 : 0;
        const wide = k - from;
        if (tall > 0 && (best === null || tall * wide > best.width * best.height)) {
          best = { x: minX + from, y: y - tall + 1, width: wide, height: tall };
        }
      }
      stack.push(k);
    }
  }
  return best;
}

/** One side of the outline of a rectangle: its Edges in order, and for each the Tile inside and the Tile outside, −1 beyond the rim. */
interface Side {
  readonly direction: Direction;
  readonly edges: readonly number[];
  readonly inside: readonly number[];
  readonly outside: readonly number[];
}

/** The four sides of the outline of a rectangle. */
function sidesOf(grid: Grid, rect: Rect): Side[] {
  return DIRECTIONS.map((direction) => {
    const inside: number[] = [];
    if (direction === 'north' || direction === 'south') {
      const y = direction === 'north' ? rect.y : rect.y + rect.height - 1;
      for (let x = rect.x; x < rect.x + rect.width; x += 1) {
        inside.push(grid.at(x, y));
      }
    } else {
      const x = direction === 'west' ? rect.x : rect.x + rect.width - 1;
      for (let y = rect.y; y < rect.y + rect.height; y += 1) {
        inside.push(grid.at(x, y));
      }
    }
    return {
      direction,
      edges: inside.map((tile) => grid.edge(tile, direction)),
      inside,
      outside: inside.map((tile) => grid.beside(tile, direction)),
    };
  });
}

/**
 * MAPGEN, Parcel kinds, Building: lays down a Building on a rectangle of the Parcel, with its Walls, Facade, Doors,
 * rooms, Floor, and roof, and returns what puts its Tile objects down; null where no rectangle of 4 by 4 Tiles is free.
 */
function buildBuilding(
  fill: Fill,
  parcel: ParcelPlan,
  inParcel: (index: number) => boolean,
): (() => void) | null {
  const { grid, random, draws } = fill;
  const free = (index: number) =>
    inParcel(index) &&
    grid.reserved[index] === 0 &&
    grid.objectAt(index) === -1 &&
    grid.roofOn[index] === -1 &&
    grid.keepClear[index] === 0;
  const space = largestRectangle(grid, parcel.tiles, free);
  if (space === null || space.width < 4 || space.height < 4) {
    return null;
  }
  // 0 to 2 Tiles of the Parcel on each side, as long as the Building keeps 4 by 4.
  let west = random.int(0, 2);
  let east = random.int(0, 2);
  let north = random.int(0, 2);
  let south = random.int(0, 2);
  while (space.width - west - east < 4) {
    if (west >= east) {
      west -= 1;
    } else {
      east -= 1;
    }
  }
  while (space.height - north - south < 4) {
    if (north >= south) {
      north -= 1;
    } else {
      south -= 1;
    }
  }
  const rect: Rect = {
    x: space.x + west,
    y: space.y + north,
    width: space.width - west - east,
    height: space.height - north - south,
  };
  // The rest of the Parcel takes the ground of the Yard.
  const yardGround = draws.ground('yard');
  for (const index of parcel.tiles) {
    grid.ground[index] = yardGround;
    grid.site[index] = 0;
  }
  const variant = draws.wall(false);
  const innerVariant = draws.wall(true);
  const roof = draws.roof();
  const sides = sidesOf(grid, rect);
  for (const side of sides) {
    for (const edge of side.edges) {
      grid.setPiece(edge, { kind: MAP_GENERATOR_WALL, variant });
    }
  }
  // A Door of the Entrance with a variant, or a Doorway of it where no kind of the Entrance has it.
  const doorOf = (look: string | null): PieceName => {
    const drawn = draws.piece(
      'entrance',
      (kind) =>
        kind.standsOn === 'edge' && kind.opensAs !== null && (look === null || hasVariant(kind, look)),
    );
    return { kind: drawn === null ? MAP_GENERATOR_DOORWAY : drawn.kind.id, variant: look };
  };
  // Rooms, each with a Door or a Doorway to the room beside it, split so that every room is reached.
  const rooms: Rect[] = [];
  const split = (room: Rect): void => {
    const area = room.width * room.height;
    const acrossWidth = room.width >= 6;
    const acrossHeight = room.height >= 6;
    if ((!acrossWidth && !acrossHeight) || area <= 12 || (area <= 30 && random.chance(1, 3))) {
      rooms.push(room);
      return;
    }
    const vertical =
      acrossWidth &&
      (!acrossHeight || room.width > room.height || (room.width === room.height && random.chance(1, 2)));
    const at = random.int(3, (vertical ? room.width : room.height) - 3);
    const edges: number[] = [];
    if (vertical) {
      for (let y = room.y; y < room.y + room.height; y += 1) {
        edges.push(grid.edge(grid.at(room.x + at, y), 'west'));
      }
    } else {
      for (let x = room.x; x < room.x + room.width; x += 1) {
        edges.push(grid.edge(grid.at(x, room.y + at), 'north'));
      }
    }
    for (const edge of edges) {
      grid.setPiece(edge, { kind: MAP_GENERATOR_WALL, variant: innerVariant });
    }
    const door = edges[random.below(edges.length)] ?? 0;
    grid.setPiece(
      door,
      random.chance(1, 2) ? doorOf(innerVariant) : { kind: MAP_GENERATOR_DOORWAY, variant: innerVariant },
    );
    keepClear(grid, door);
    if (vertical) {
      split({ x: room.x, y: room.y, width: at, height: room.height });
      split({ x: room.x + at, y: room.y, width: room.width - at, height: room.height });
    } else {
      split({ x: room.x, y: room.y, width: room.width, height: at });
      split({ x: room.x, y: room.y + at, width: room.width, height: room.height - at });
    }
  };
  split(rect);
  // The Facade: about one Edge in three, never at a corner, of a kind that has the variant.
  for (const side of sides) {
    const drawn = draws.piece(
      'facade',
      (kind) => kind.standsOn === 'edge' && (variant === null || hasVariant(kind, variant)),
    );
    if (drawn === null) {
      continue;
    }
    const phase = random.int(0, 2);
    for (let k = 1; k < side.edges.length - 1; k += 1) {
      if ((k + 3 - phase) % 3 === 0) {
        grid.setPiece(side.edges[k] ?? 0, { kind: drawn.kind.id, variant });
      }
    }
  }
  // The Doors of the Entrance: on the side nearest a road, or on the longest side; a second on the opposite side.
  const steps = fill.roadSteps();
  const usable = sides.filter((side) =>
    side.outside.some(
      (tile, k) => k > 0 && k < side.outside.length - 1 && tile >= 0 && grid.objectAt(tile) === -1,
    ),
  );
  const nearest = (side: Side): number =>
    Math.min(
      ...side.outside.map((tile) => (tile >= 0 && (steps[tile] ?? -1) >= 0 ? (steps[tile] ?? 0) : Infinity)),
    );
  const putDoor = (side: Side): void => {
    const middle = (side.edges.length - 1) / 2;
    const places = side.edges
      .map((_, k) => k)
      .filter((k) => {
        const tile = side.outside[k] ?? -1;
        return k > 0 && k < side.edges.length - 1 && tile >= 0 && grid.objectAt(tile) === -1;
      })
      .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
    const k = random.pick(places.slice(0, 3));
    if (k === null) {
      return;
    }
    const edge = side.edges[k] ?? 0;
    grid.setPiece(edge, doorOf(variant));
    keepClear(grid, edge);
  };
  if (usable.length > 0) {
    const closest = Math.min(...usable.map(nearest));
    const longest = Math.max(...usable.map((side) => side.edges.length));
    const candidates =
      closest <= ROAD_NEAR
        ? usable.filter((side) => nearest(side) === closest)
        : usable.filter((side) => side.edges.length === longest);
    const first = random.pick(candidates);
    if (first !== null) {
      putDoor(first);
      if (rect.width * rect.height > SECOND_DOOR_TILES) {
        const opposite: Record<Direction, Direction> = {
          north: 'south',
          south: 'north',
          west: 'east',
          east: 'west',
        };
        const second =
          usable.find((side) => side.direction === opposite[first.direction]) ??
          usable.find((side) => side !== first);
        if (second !== undefined) {
          putDoor(second);
        }
      }
    }
  }
  // Each room takes one ground of the Floor.
  for (const room of rooms) {
    const floor = draws.ground('floor');
    for (let y = room.y; y < room.y + room.height; y += 1) {
      for (let x = room.x; x < room.x + room.width; x += 1) {
        grid.ground[grid.at(x, y)] = floor;
        grid.site[grid.at(x, y)] = siteCode('interior');
      }
    }
  }
  if (roof !== null) {
    grid.addRoof({
      shape: roof.shape,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      depth: rect.height,
      material: roof.material,
    });
  }
  return () => furnishRooms(fill, rooms);
}

/** MAPGEN, Parcel kinds, Building: Tile objects of the Interior stand along the Walls of each room, never beside a Door. */
function furnishRooms(fill: Fill, rooms: readonly Rect[]): void {
  const { grid, random, draws } = fill;
  const percent = draws.fill('interior');
  for (const room of rooms) {
    const target = Math.floor((percent * room.width * room.height) / 100);
    const inRoom = (index: number) => {
      const x = grid.xOf(index);
      const y = grid.yOf(index);
      return x >= room.x && y >= room.y && x < room.x + room.width && y < room.y + room.height;
    };
    const along: { readonly x: number; readonly y: number; readonly wall: Direction }[] = [];
    for (let x = room.x; x < room.x + room.width; x += 1) {
      along.push({ x, y: room.y, wall: 'north' }, { x, y: room.y + room.height - 1, wall: 'south' });
    }
    for (let y = room.y; y < room.y + room.height; y += 1) {
      along.push({ x: room.x, y, wall: 'west' }, { x: room.x + room.width - 1, y, wall: 'east' });
    }
    let filled = 0;
    for (const place of random.shuffle(along)) {
      if (filled >= target) {
        break;
      }
      const drawn = draws.piece('interior', (kind) => kind.standsOn === 'tiles');
      if (drawn === null) {
        break;
      }
      const turns = BACK_TO[place.wall];
      const [across, depth] = turnedSize(drawn.kind, turns);
      const x =
        place.wall === 'east' ? room.x + room.width - across : place.wall === 'west' ? room.x : place.x;
      const y =
        place.wall === 'south' ? room.y + room.height - depth : place.wall === 'north' ? room.y : place.y;
      if (grid.fits(drawn.kind, x, y, turns, inRoom)) {
        filled += grid.place(drawn.kind, x, y, turns, drawn.variant);
      }
    }
  }
}

/**
 * MAPGEN, Parcel kinds, Yard: Edge pieces of one entry of the Enclosure stand on its outline, with one or two
 * openings on the sides nearest a road, each an Edge piece of the Gate or a gap of 2 Edges. Its ground is that of the
 * Yard.
 */
function buildYard(fill: Fill, parcel: ParcelPlan): () => void {
  const { grid, random, draws } = fill;
  const usable = parcel.tiles.filter((index) => grid.reserved[index] === 0);
  const inYard = new Uint8Array(grid.width * grid.height);
  for (const index of usable) {
    inYard[index] = 1;
  }
  const ground = draws.ground('yard');
  for (const index of parcel.tiles) {
    grid.ground[index] = ground;
    grid.site[index] = siteCode('yard');
  }
  const outline: {
    readonly edge: number;
    readonly inside: number;
    readonly outside: number;
    readonly wall: Direction;
  }[] = [];
  const enclosure = draws.piece('enclosure', (kind) => kind.standsOn === 'edge');
  if (enclosure !== null) {
    for (const index of usable) {
      for (const direction of DIRECTIONS) {
        const outside = grid.beside(index, direction);
        const edge = grid.edge(index, direction);
        if (
          outside < 0 ||
          inYard[outside] === 1 ||
          grid.pieceOn(edge) !== null ||
          grid.edgeLocked[edge] === 1
        ) {
          continue;
        }
        grid.setPiece(edge, { kind: enclosure.kind.id, variant: enclosure.variant });
        outline.push({ edge, inside: index, outside, wall: direction });
      }
    }
  }
  if (outline.length > 0) {
    const steps = fill.roadSteps();
    const middle = grid.at(Math.floor(grid.width / 2), Math.floor(grid.height / 2));
    const towardRoad = (tile: number) =>
      (steps[tile] ?? -1) >= 0
        ? (steps[tile] ?? 0)
        : 10000 + Math.abs(grid.xOf(tile) - grid.xOf(middle)) + Math.abs(grid.yOf(tile) - grid.yOf(middle));
    const order = random.shuffle([...outline]).sort((a, b) => towardRoad(a.outside) - towardRoad(b.outside));
    const gate = draws.piece('gate', (kind) => kind.standsOn === 'edge' && kind.movement === 'open');
    const open = (place: (typeof outline)[number]): void => {
      keepClear(grid, place.edge);
      if (gate !== null && random.chance(1, 2)) {
        grid.setPiece(place.edge, { kind: gate.kind.id, variant: gate.variant });
        return;
      }
      grid.setPiece(place.edge, null);
      // A gap of 2 Edges: the next Edge along the same line, where the outline goes on there.
      const step = grid.isNorthEdge(place.edge) ? 1 : grid.width + 1;
      const next = outline.find(
        (other) =>
          other.wall === place.wall &&
          (other.edge === place.edge + step || other.edge === place.edge - step) &&
          grid.pieceOn(other.edge) !== null,
      );
      if (next !== undefined) {
        grid.setPiece(next.edge, null);
        keepClear(grid, next.edge);
      }
    };
    const first = order[0];
    if (first !== undefined) {
      open(first);
      if (outline.length >= 12 && (outline.length >= 40 || random.chance(1, 2))) {
        const apart = (tile: number) =>
          Math.abs(grid.xOf(tile) - grid.xOf(first.inside)) +
          Math.abs(grid.yOf(tile) - grid.yOf(first.inside));
        const second = order.find((place) => apart(place.inside) >= 6 && grid.pieceOn(place.edge) !== null);
        if (second !== undefined) {
          open(second);
        }
      }
    }
  }
  return () => furnishYard(fill, usable, inYard, outline, enclosure?.kind ?? null);
}

/** MAPGEN, Parcel kinds, Yard: its Tile objects stand in rows along the Enclosure and alone inside it. */
function furnishYard(
  fill: Fill,
  usable: readonly number[],
  inYard: Uint8Array,
  outline: readonly { readonly edge: number; readonly inside: number; readonly wall: Direction }[],
  enclosure: PieceKind | null,
): void {
  const { grid, random, draws } = fill;
  const target = Math.floor((draws.fill('yard') * usable.length) / 100);
  const allowed = (index: number) => inYard[index] === 1;
  let filled = 0;
  const rowTarget = Math.ceil(target * 0.6);
  for (const place of random.shuffle(outline.filter((each) => grid.pieceOn(each.edge)?.kind === enclosure))) {
    if (filled >= rowTarget) {
      break;
    }
    const drawn = draws.piece('yard', (kind) => kind.standsOn === 'tiles');
    if (drawn === null) {
      break;
    }
    const turns = BACK_TO[place.wall];
    const [across, depth] = turnedSize(drawn.kind, turns);
    const count = random.int(2, 4);
    let x = grid.xOf(place.inside);
    let y = grid.yOf(place.inside);
    if (place.wall === 'south') {
      y -= depth - 1;
    } else if (place.wall === 'east') {
      x -= across - 1;
    }
    for (let k = 0; k < count && filled < rowTarget; k += 1) {
      if (!grid.fits(drawn.kind, x, y, turns, allowed)) {
        break;
      }
      filled += grid.place(drawn.kind, x, y, turns, drawn.variant);
      if (place.wall === 'north' || place.wall === 'south') {
        x += across;
      } else {
        y += depth;
      }
    }
  }
  for (const index of random.shuffle([...usable])) {
    if (filled >= target) {
      break;
    }
    const drawn = draws.piece('yard', (kind) => kind.standsOn === 'tiles');
    if (drawn === null) {
      break;
    }
    const turns = random.pick([0, 1, 2, 3] as const) ?? 0;
    const [across, depth] = turnedSize(drawn.kind, turns);
    const x = grid.xOf(index);
    const y = grid.yOf(index);
    if (grid.fits(drawn.kind, x, y, turns, allowed) && roomAround(grid, x, y, across, depth)) {
      filled += grid.place(drawn.kind, x, y, turns, drawn.variant);
    }
  }
}

/**
 * A smooth random field over a rectangle: random values at the corners of squares of `spacing` Tiles, blended between
 * them, so that neighbouring Tiles mostly have near values.
 */
function smoothField(random: MapRandom, bounds: Rect, spacing: number): Float64Array {
  const columns = Math.ceil(bounds.width / spacing) + 2;
  const rows = Math.ceil(bounds.height / spacing) + 2;
  const corners = Array.from({ length: columns * rows }, () => random.fraction());
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const field = new Float64Array(bounds.width * bounds.height);
  for (let y = 0; y < bounds.height; y += 1) {
    for (let x = 0; x < bounds.width; x += 1) {
      const fx = x / spacing;
      const fy = y / spacing;
      const cx = Math.floor(fx);
      const cy = Math.floor(fy);
      const tx = smooth(fx - cx);
      const ty = smooth(fy - cy);
      const corner = (dx: number, dy: number) => corners[(cy + dy) * columns + cx + dx] ?? 0;
      const top = corner(0, 0) + (corner(1, 0) - corner(0, 0)) * tx;
      const bottom = corner(0, 1) + (corner(1, 1) - corner(0, 1)) * tx;
      field[y * bounds.width + x] = top + (bottom - top) * ty;
    }
  }
  return field;
}

/** The smallest rectangle that holds every Tile of a list. */
function boundsOf(grid: Grid, tiles: readonly number[]): Rect {
  let minX = grid.width;
  let minY = grid.height;
  let maxX = 0;
  let maxY = 0;
  for (const index of tiles) {
    minX = Math.min(minX, grid.xOf(index));
    maxX = Math.max(maxX, grid.xOf(index));
    minY = Math.min(minY, grid.yOf(index));
    maxY = Math.max(maxY, grid.yOf(index));
  }
  return { x: minX, y: minY, width: Math.max(0, maxX - minX + 1), height: Math.max(0, maxY - minY + 1) };
}

/**
 * MAPGEN, Parcel kinds, Open ground: its ground is that of the Open ground, in patches: each Tile takes the entry for
 * its place on a smooth random field. Short lines of Barricade Edge pieces stand here and there.
 */
function buildOpenGround(fill: Fill, parcel: ParcelPlan, inParcel: (index: number) => boolean): () => void {
  const { grid, random, draws } = fill;
  const entries = draws.groundEntries('open_ground');
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  const bounds = boundsOf(grid, parcel.tiles);
  const field = smoothField(random, bounds, 8);
  // The Tiles from the lowest value of the field to the highest take the entries in turn, each its share of them.
  const ranked = [...parcel.tiles].sort(
    (a, b) =>
      (field[(grid.yOf(a) - bounds.y) * bounds.width + grid.xOf(a) - bounds.x] ?? 0) -
        (field[(grid.yOf(b) - bounds.y) * bounds.width + grid.xOf(b) - bounds.x] ?? 0) || a - b,
  );
  let rank = 0;
  let share = 0;
  for (const entry of entries) {
    share += entry.weight;
    const until = total > 0 ? Math.round((share * ranked.length) / total) : ranked.length;
    for (; rank < until; rank += 1) {
      grid.ground[ranked[rank] ?? 0] = entry.material;
    }
  }
  for (const index of parcel.tiles) {
    grid.site[index] = siteCode('open_ground');
  }
  // Short lines across the way from one Starting area to the other.
  const usable = parcel.tiles.filter((index) => grid.reserved[index] === 0);
  const lines = Math.floor(usable.length / 160);
  for (let line = 0; line < lines; line += 1) {
    const drawn = draws.piece('barricade', (kind) => kind.standsOn === 'edge');
    if (drawn === null) {
      break;
    }
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const start = random.pick(usable) ?? 0;
      const length = random.int(2, 4);
      const x = grid.xOf(start);
      const y = grid.yOf(start);
      const edges: number[] = [];
      for (let k = 0; k < length; k += 1) {
        if (fill.attack === 'we' && grid.has(x, y + k)) {
          edges.push(grid.edge(grid.at(x, y + k), 'west'));
        } else if (fill.attack === 'ns' && grid.has(x + k, y)) {
          edges.push(grid.edge(grid.at(x + k, y), 'north'));
        }
      }
      if (edges.length === length && putLine(fill, edges, drawn, inParcel)) {
        break;
      }
    }
  }
  return () => furnishOpenGround(fill, usable, inParcel);
}

/** MAPGEN, Parcel kinds, Open ground: its Tile objects stand in clusters. */
function furnishOpenGround(
  fill: Fill,
  usable: readonly number[],
  inParcel: (index: number) => boolean,
): void {
  const { grid, random, draws } = fill;
  const target = Math.floor((draws.fill('open_ground') * usable.length) / 100);
  const allowed = (index: number) => inParcel(index) && grid.site[index] === siteCode('open_ground');
  let filled = 0;
  for (let attempt = 0; attempt < usable.length && filled < target; attempt += 1) {
    const centre = random.pick(usable) ?? 0;
    if (grid.objectAt(centre) !== -1) {
      continue;
    }
    const drawn = draws.piece('open_ground', (kind) => kind.standsOn === 'tiles');
    if (drawn === null) {
      break;
    }
    const count = random.int(2, 5);
    for (let k = 0; k < count && filled < target; k += 1) {
      for (let tries = 0; tries < 6; tries += 1) {
        const turns = random.pick([0, 1, 2, 3] as const) ?? 0;
        const x = grid.xOf(centre) + random.int(-3, 3);
        const y = grid.yOf(centre) + random.int(-3, 3);
        if (grid.fits(drawn.kind, x, y, turns, allowed)) {
          filled += grid.place(drawn.kind, x, y, turns, drawn.variant);
          break;
        }
      }
    }
  }
}

/** MAPGEN, Parcel kinds, Plaza: its ground is that of the Plaza. */
function buildPlaza(fill: Fill, parcel: ParcelPlan, inParcel: (index: number) => boolean): () => void {
  const { grid, draws } = fill;
  const ground = draws.ground('plaza');
  for (const index of parcel.tiles) {
    grid.ground[index] = ground;
    grid.site[index] = siteCode('plaza');
  }
  return () => furnishPlaza(fill, parcel, inParcel);
}

/**
 * MAPGEN, Parcel kinds, Plaza: the largest Tile object of the Plaza that fits stands at its middle, the others in pairs
 * mirrored across the middle, and Tile objects of the Roadside stand along its rim.
 */
function furnishPlaza(fill: Fill, parcel: ParcelPlan, inParcel: (index: number) => boolean): void {
  const { grid, random, draws } = fill;
  const usable = parcel.tiles.filter((index) => grid.reserved[index] === 0);
  if (usable.length === 0) {
    return;
  }
  const allowed = (index: number) => inParcel(index) && grid.site[index] === siteCode('plaza');
  const bounds = boundsOf(grid, usable);
  const middleX = bounds.x + Math.floor((bounds.width - 1) / 2);
  const middleY = bounds.y + Math.floor((bounds.height - 1) / 2);
  const largest = draws
    .kindsOf('plaza')
    .filter((kind) => kind.standsOn === 'tiles')
    .sort((a, b) => (b.size?.[0] ?? 1) * (b.size?.[1] ?? 1) - (a.size?.[0] ?? 1) * (a.size?.[1] ?? 1));
  let filled = 0;
  centre: for (const kind of largest) {
    for (const turns of [0, 1] as const) {
      const [across, depth] = turnedSize(kind, turns);
      const x = middleX - Math.floor((across - 1) / 2);
      const y = middleY - Math.floor((depth - 1) / 2);
      if (grid.fits(kind, x, y, turns, allowed)) {
        const entry = draws.biome.pieces.find((each) => each.site === 'plaza' && each.kind === kind.id);
        filled += grid.place(kind, x, y, turns, entry?.variant ?? null);
        break centre;
      }
    }
  }
  // Pairs mirrored across the middle line, west and east of it where the Plaza is wider than deep.
  const target = Math.floor((draws.fill('plaza') * usable.length) / 100);
  const acrossWidth = bounds.width >= bounds.height;
  for (let attempt = 0; attempt < usable.length * 2 && filled < target; attempt += 1) {
    const drawn = draws.piece('plaza', (kind) => kind.standsOn === 'tiles');
    if (drawn === null) {
      break;
    }
    const start = random.pick(usable) ?? 0;
    const turns = random.pick([0, 1, 2, 3] as const) ?? 0;
    const [across, depth] = turnedSize(drawn.kind, turns);
    const x = grid.xOf(start);
    const y = grid.yOf(start);
    const mirrorX = acrossWidth ? 2 * bounds.x + bounds.width - x - across : x;
    const mirrorY = acrossWidth ? y : 2 * bounds.y + bounds.height - y - depth;
    const mirrorTurns: Turns = acrossWidth
      ? turns === 1
        ? 3
        : turns === 3
          ? 1
          : turns
      : turns === 0
        ? 2
        : turns === 2
          ? 0
          : turns;
    const apart = acrossWidth ? x + across <= mirrorX : y + depth <= mirrorY;
    if (
      apart &&
      grid.fits(drawn.kind, x, y, turns, allowed) &&
      grid.fits(drawn.kind, mirrorX, mirrorY, mirrorTurns, allowed) &&
      roomAround(grid, x, y, across, depth) &&
      roomAround(grid, mirrorX, mirrorY, across, depth)
    ) {
      filled += grid.place(drawn.kind, x, y, turns, drawn.variant);
      filled += grid.place(drawn.kind, mirrorX, mirrorY, mirrorTurns, drawn.variant);
    }
  }
  // The rim: Tile objects of the Roadside, each with room around it.
  const rim = usable.filter((index) =>
    DIRECTIONS.some((direction) => {
      const next = grid.beside(index, direction);
      return next < 0 || !inParcel(next);
    }),
  );
  const rimTarget = Math.floor((draws.fill('roadside') * rim.length) / 100);
  let rimFilled = 0;
  for (const index of random.shuffle(rim)) {
    if (rimFilled >= rimTarget) {
      break;
    }
    const drawn = draws.piece('roadside', (kind) => kind.standsOn === 'tiles');
    if (drawn === null) {
      break;
    }
    const turns = random.pick([0, 1, 2, 3] as const) ?? 0;
    const [across, depth] = turnedSize(drawn.kind, turns);
    const x = grid.xOf(index);
    const y = grid.yOf(index);
    if (grid.fits(drawn.kind, x, y, turns, inParcel) && roomAround(grid, x, y, across, depth)) {
      rimFilled += grid.place(drawn.kind, x, y, turns, drawn.variant);
    }
  }
}

/**
 * MAPGEN, Parcel kinds: fills the roads and every Parcel. Every Building is laid down before any Tile object, so that
 * the way out of each of its Doors is kept clear; a Parcel of a Building with no room for one is Open ground.
 */
export function fillParcels(fill: Fill, parcels: readonly ParcelPlan[]): void {
  paintRoads(fill);
  const later: (() => void)[] = [];
  const numbered = parcels.map((parcel, number) => ({ parcel, number }));
  const buildingsFirst = [
    ...numbered.filter(({ parcel }) => parcel.kind === 'building'),
    ...numbered.filter(({ parcel }) => parcel.kind !== 'building'),
  ];
  for (const { parcel, number } of buildingsFirst) {
    const inParcel = (index: number) => fill.zone[index] === number;
    switch (parcel.kind) {
      case 'building':
        later.push(buildBuilding(fill, parcel, inParcel) ?? buildOpenGround(fill, parcel, inParcel));
        break;
      case 'yard':
        later.push(buildYard(fill, parcel));
        break;
      case 'plaza':
        later.push(buildPlaza(fill, parcel, inParcel));
        break;
      case 'open_ground':
      case 'road':
        later.push(buildOpenGround(fill, parcel, inParcel));
        break;
    }
  }
  const buildings = numbered.filter(({ parcel }) => parcel.kind === 'building').length;
  for (const step of later.slice(0, buildings)) {
    step();
  }
  furnishRoads(fill);
  for (const step of later.slice(buildings)) {
    step();
  }
}
