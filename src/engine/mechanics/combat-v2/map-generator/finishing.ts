/**
 * MAPGEN, Finishing: the Starting areas of a generated Combat map, and One ground, by which the Map generator joins
 * every ground of open Tiles cut off from the largest to it. MAPGEN, Regeneration, Ways through, joins open Tiles the
 * same way.
 */
import { MAP_GENERATOR_DOORWAY, MAP_GENERATOR_WALL } from '../../../../gdr/index.ts';
import { DIRECTIONS, stepFrom, type Direction, type Layout } from '../map.ts';
import type { Grid } from './grid.ts';

/** MAPGEN, Finishing, Starting areas: each is this many columns, or rows, of Tiles at the rim. */
export const STARTING_AREA_DEPTH = 3;

/** MAPGEN, Finishing, One ground: a way is weighed first by the Pieces it takes away, then by its steps. */
const PIECE_COST = 100000;

/**
 * MAPGEN, Finishing, Starting areas: where the Combat map is at least as wide as high, the Agents' side has the 3
 * westernmost columns of Tiles and the Enemies' side the 3 easternmost; otherwise the 3 northernmost and the 3
 * southernmost rows. Nothing that the rules forbid there is put there.
 */
export function reserveStartingAreas(grid: Grid): 'we' | 'ns' {
  const attack = grid.width >= grid.height ? 'we' : 'ns';
  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const along = attack === 'we' ? x : y;
      const length = attack === 'we' ? grid.width : grid.height;
      const side = along < STARTING_AREA_DEPTH ? 1 : along >= length - STARTING_AREA_DEPTH ? 2 : 0;
      if (side > 0) {
        grid.areas[grid.at(x, y)] = side;
        grid.reserved[grid.at(x, y)] = 1;
      }
    }
  }
  return attack;
}

/** The grounds of a Combat map: for each open Tile, the number of the ground it belongs to; −1 for a Tile that holds a Tile object. */
export interface Grounds {
  readonly label: Int32Array;
  /** How many open Tiles each ground has, by its number. */
  readonly sizes: readonly number[];
}

/** TCOMBAT, Valid Combat maps: the grounds of open Tiles, each the open Tiles reached from one another. */
export function groundsOf(layout: Layout): Grounds {
  const label = new Int32Array(layout.width * layout.height).fill(-1);
  const sizes: number[] = [];
  for (let start = 0; start < label.length; start += 1) {
    if (label[start] !== -1 || (layout.objectOn[start] ?? -1) >= 0) {
      continue;
    }
    const number = sizes.length;
    label[start] = number;
    const reached = [start];
    for (const index of reached) {
      for (const direction of DIRECTIONS) {
        const next = stepFrom(layout, index, direction);
        if (next >= 0 && label[next] === -1) {
          label[next] = number;
          reached.push(next);
        }
      }
    }
    sizes.push(reached.length);
  }
  return { label, sizes };
}

/** Which Pieces a way may take away: an Edge piece by its Edge number, and a Tile object by its place. */
export interface Removable {
  readonly edge: (edge: number) => boolean;
  readonly object: (place: number) => boolean;
}

/** Every Piece may be taken away. */
export const EVERY_PIECE: Removable = { edge: () => true, object: () => true };

/** A heap of Tiles by the cost of the way to them, the cheapest first, and of equal costs the lowest Tile. */
class WayHeap {
  private readonly costs: number[] = [];
  private readonly tiles: number[] = [];

  get size(): number {
    return this.tiles.length;
  }

  private before(a: number, b: number): boolean {
    const costA = this.costs[a] ?? 0;
    const costB = this.costs[b] ?? 0;
    return costA < costB || (costA === costB && (this.tiles[a] ?? 0) < (this.tiles[b] ?? 0));
  }

  private swap(a: number, b: number): void {
    const cost = this.costs[a] ?? 0;
    const tile = this.tiles[a] ?? 0;
    this.costs[a] = this.costs[b] ?? 0;
    this.tiles[a] = this.tiles[b] ?? 0;
    this.costs[b] = cost;
    this.tiles[b] = tile;
  }

  push(cost: number, tile: number): void {
    this.costs.push(cost);
    this.tiles.push(tile);
    let at = this.tiles.length - 1;
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (!this.before(at, parent)) {
        break;
      }
      this.swap(at, parent);
      at = parent;
    }
  }

  /** The cheapest entry, taken off the heap. */
  pop(): readonly [number, number] {
    const top = [this.costs[0] ?? 0, this.tiles[0] ?? 0] as const;
    const last = this.tiles.length - 1;
    this.swap(0, last);
    this.costs.pop();
    this.tiles.pop();
    let at = 0;
    for (;;) {
      const left = 2 * at + 1;
      const right = left + 1;
      let first = at;
      if (left < this.tiles.length && this.before(left, first)) {
        first = left;
      }
      if (right < this.tiles.length && this.before(right, first)) {
        first = right;
      }
      if (first === at) {
        break;
      }
      this.swap(at, first);
      at = first;
    }
    return top;
  }
}

/** The direction from a Tile to the Tile beside it. */
function directionTo(grid: Grid, from: number, to: number): Direction {
  if (to === from - grid.width) {
    return 'north';
  }
  if (to === from + grid.width) {
    return 'south';
  }
  return to === from - 1 ? 'west' : 'east';
}

/**
 * MAPGEN, Finishing, One ground: finds the way from one of a list of Tiles to a Tile of another that takes the fewest
 * Pieces away, and of those the one of fewest steps. It keeps its arrays from one way to the next.
 */
class WayFinder {
  private readonly grid: Grid;
  private readonly cost: Float64Array;
  private readonly previous: Int32Array;
  private readonly touched: number[] = [];

  constructor(grid: Grid) {
    this.grid = grid;
    this.cost = new Float64Array(grid.width * grid.height).fill(Infinity);
    this.previous = new Int32Array(grid.width * grid.height).fill(-1);
  }

  private reach(tile: number, cost: number, from: number): void {
    if (this.cost[tile] === Infinity) {
      this.touched.push(tile);
    }
    this.cost[tile] = cost;
    this.previous[tile] = from;
  }

  /**
   * The way from one of `sources` to a Tile of `targets`, as its list of Tiles; null where no way takes only
   * `removable` Pieces. A way that crosses a Tile object takes it away once, however many of its Tiles it crosses.
   */
  find(sources: readonly number[], targets: Uint8Array, removable: Removable): number[] | null {
    const { grid, cost, previous } = this;
    for (const tile of this.touched) {
      cost[tile] = Infinity;
      previous[tile] = -1;
    }
    this.touched.length = 0;
    const heap = new WayHeap();
    for (const source of sources) {
      this.reach(source, 0, -1);
      heap.push(0, source);
    }
    while (heap.size > 0) {
      const [reached, tile] = heap.pop();
      if (reached > (cost[tile] ?? Infinity)) {
        continue;
      }
      if (targets[tile] === 1) {
        const way = [tile];
        let back = previous[tile] ?? -1;
        while (back >= 0) {
          way.push(back);
          back = previous[back] ?? -1;
        }
        return way.reverse();
      }
      const own = grid.objectAt(tile);
      for (const direction of DIRECTIONS) {
        const next = grid.beside(tile, direction);
        if (next < 0) {
          continue;
        }
        let pieces = 0;
        const edge = grid.edge(tile, direction);
        const piece = grid.pieceOn(edge);
        if (piece !== null && piece.kind.movement !== 'open') {
          if (!removable.edge(edge) || grid.edgeLocked[edge] === 1) {
            continue;
          }
          pieces += 1;
        }
        const object = grid.objectAt(next);
        if (object >= 0) {
          if (!removable.object(object)) {
            continue;
          }
          if (object !== own) {
            pieces += 1;
          }
        }
        const step = reached + pieces * PIECE_COST + 1;
        if (step < (cost[next] ?? Infinity)) {
          this.reach(next, step, tile);
          heap.push(step, next);
        }
      }
    }
    return null;
  }
}

/**
 * MAPGEN, Finishing, One ground: opens a way: a Wall that it crosses becomes a Doorway of the Wall's variant, and every
 * other Edge piece it crosses and every Tile object in its way is taken away. Returns the Tiles that the Tile objects
 * taken away filled.
 */
function openWay(grid: Grid, way: readonly number[]): number[] {
  const freed: number[] = [];
  for (let k = 1; k < way.length; k += 1) {
    const from = way[k - 1] ?? 0;
    const to = way[k] ?? 0;
    const edge = grid.edge(from, directionTo(grid, from, to));
    const piece = grid.pieceOn(edge);
    if (piece !== null && piece.kind.movement !== 'open') {
      grid.setPiece(
        edge,
        piece.kind.id === MAP_GENERATOR_WALL ? { kind: MAP_GENERATOR_DOORWAY, variant: piece.variant } : null,
      );
    }
    const place = grid.objectAt(to);
    const object = grid.objects[place];
    if (object !== undefined) {
      for (let y = object.y; y < object.y + object.depth; y += 1) {
        for (let x = object.x; x < object.x + object.width; x += 1) {
          freed.push(grid.at(x, y));
        }
      }
      grid.removeObject(place);
    }
  }
  return freed;
}

/** The Tiles of each ground, by its number, each list in Tile order. */
function tilesOfEachGround(label: Int32Array, count: number): number[][] {
  const tiles: number[][] = Array.from({ length: count }, () => []);
  label.forEach((number, index) => {
    if (number >= 0) {
      tiles[number]?.push(index);
    }
  });
  return tiles;
}

/**
 * MAPGEN, Finishing, One ground: where open Tiles are cut off from the largest ground, joins them to it by the way that
 * takes the fewest Pieces away, taking only `removable` Pieces. A ground that no such way joins is left as it is. The
 * grounds are joined in the order of their first Tiles, and a ground joined, with the Tiles of its way, belongs to the
 * largest ground from then on.
 */
export function joinGrounds(grid: Grid, removable: Removable): void {
  const finder = new WayFinder(grid);
  const givenUp = new Uint8Array(grid.width * grid.height);
  for (let pass = 0; pass < grid.width * grid.height; pass += 1) {
    const { label, sizes } = groundsOf(grid);
    if (sizes.length <= 1) {
      return;
    }
    let largest = 0;
    sizes.forEach((size, number) => {
      if (size > (sizes[largest] ?? 0)) {
        largest = number;
      }
    });
    const tilesOf = tilesOfEachGround(label, sizes.length);
    const joined = new Uint8Array(sizes.length);
    const targets = new Uint8Array(grid.width * grid.height);
    const join = (number: number): void => {
      if (joined[number] === 0) {
        joined[number] = 1;
        for (const tile of tilesOf[number] ?? []) {
          targets[tile] = 1;
        }
      }
    };
    join(largest);
    let progress = false;
    for (let number = 0; number < sizes.length; number += 1) {
      const sources = tilesOf[number] ?? [];
      if (joined[number] === 1 || givenUp[sources[0] ?? 0] === 1) {
        continue;
      }
      const way = finder.find(sources, targets, removable);
      if (way === null) {
        for (const source of sources) {
          givenUp[source] = 1;
        }
        continue;
      }
      progress = true;
      join(number);
      for (const tile of [...way, ...openWay(grid, way)]) {
        targets[tile] = 1;
        const passed = label[tile] ?? -1;
        if (passed >= 0) {
          join(passed);
        }
      }
    }
    if (!progress) {
      return;
    }
  }
}

/**
 * MAPGEN, Regeneration, Ways through: every two open Tiles of `beside` that were reached from each other before, by
 * the grounds `before`, are reached from each other after, joined as One ground joins open Tiles, taking only
 * `removable` Pieces.
 */
export function keepWaysThrough(
  grid: Grid,
  before: Int32Array,
  beside: readonly number[],
  removable: Removable,
): void {
  const finder = new WayFinder(grid);
  const givenUp = new Set<number>();
  for (let round = 0; round <= beside.length; round += 1) {
    const { label, sizes } = groundsOf(grid);
    const byGround = new Map<number, number[]>();
    for (const tile of beside) {
      const earlier = before[tile] ?? -1;
      if (earlier >= 0 && (label[tile] ?? -1) >= 0 && !givenUp.has(earlier)) {
        byGround.set(earlier, [...(byGround.get(earlier) ?? []), tile]);
      }
    }
    const tilesOf = tilesOfEachGround(label, sizes.length);
    let joined = false;
    for (const [earlier, tiles] of byGround) {
      const first = label[tiles[0] ?? 0] ?? -1;
      const apart = new Set(tiles.map((tile) => label[tile] ?? -1).filter((number) => number !== first));
      if (apart.size === 0) {
        continue;
      }
      const targets = new Uint8Array(grid.width * grid.height);
      for (const number of apart) {
        for (const tile of tilesOf[number] ?? []) {
          targets[tile] = 1;
        }
      }
      const way = finder.find(tilesOf[first] ?? [], targets, removable);
      if (way === null) {
        givenUp.add(earlier);
        continue;
      }
      openWay(grid, way);
      joined = true;
      break;
    }
    if (!joined) {
      return;
    }
  }
}
