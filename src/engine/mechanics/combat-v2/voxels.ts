/**
 * TCOMBAT, Pieces, and Line of fire, Pieces: the Voxels of the Pieces of a ground as a line reads them: each Piece
 * placed on its Edge or over its Tiles, with its broken Voxel columns, and for each Tile the standing Voxels that stop
 * a shot over it. A place is given in Voxels, as `bodies.ts` gives it.
 *
 * A line is walked over the Tiles first, and over the Voxels only of a Tile over which such a Voxel stands. The
 * Voxels of a kind are formed once, by the catalogue of the kinds, and those over a Tile are gathered when a line
 * first asks for them.
 */
import type { EdgePiece, EdgePosition, Layout, TileObject, TilePosition } from './map.ts';
import {
  COLUMN_WORDS,
  TILE_VOXELS,
  turnedPlace,
  unturnedPlace,
  type PieceCatalog,
  type PieceForm,
} from './pieces.ts';
import { KNEELS_UP_BEHIND, KNEELS_UP_OVER } from './bodies.ts';
import { brokenColumnsOf, type BrokenPiece } from './explosives.ts';

/** One Piece on the ground, with where its Voxels stand. */
export interface PlacedPiece {
  /** The Edge of an Edge piece; null for a Tile object. */
  readonly edge: EdgePosition | null;
  /** The Tile object; null for an Edge piece. */
  readonly object: TileObject | null;
  /** The Piece as the ground holds it: an Open Door is of the kind its Door opens as. */
  readonly piece: EdgePiece | TileObject;
  readonly form: PieceForm;
  /** For each number of the frame of its kind: 1 where that Voxel column is broken; null where none is. */
  readonly broken: Uint8Array | null;
  /** TCOMBAT, Pieces: its top: one more than the height of its highest standing Voxel that stops a shot, or 0. */
  readonly top: number;
  /** The Voxels over which its frame lies: from `minX` up to, and not including, `maxX`, and so for `y`. */
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** The standing Voxels that stop a shot over one Tile, Voxel column by Voxel column. */
export interface TileGrid {
  /**
   * For the place `15 × row + column` of the Tile: its runs are the pairs of `runs` from `first[place]` up to
   * `first[place + 1]`, each the height at which a run of such Voxels starts and the one at which it ends.
   */
  readonly first: Uint16Array;
  readonly runs: Uint8Array;
  /** The columns and rows of the Tile that hold a run, from the least to the greatest; none where `maxX` < `minX`. */
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  /** The least height at which a run of the Tile starts, and the greatest at which one ends; 0 where it holds none. */
  readonly bottom: number;
  readonly top: number;
}

/** TCOMBAT, Line of fire, Pieces: the Pieces of a ground as a line reads them. */
export interface VoxelGround {
  /** The size of the Combat map, in Tiles. */
  readonly width: number;
  readonly height: number;
  /** Every Piece of the ground; null where a Piece that is looked ahead to has fallen. */
  readonly pieces: readonly (PlacedPiece | null)[];
  /** The place in `pieces` of the Edge piece on each north Edge, at `y × width + x`, or −1. */
  readonly northPiece: Int32Array;
  /** The same for each west Edge, at `y × (width + 1) + x`. */
  readonly westPiece: Int32Array;
  /** For each Tile: the place in `pieces` of the Tile object that fills it, or −1. */
  readonly objectPiece: Int32Array;
  /** For each Tile: the places in `pieces` of the Pieces of which a Voxel that stops a shot may stand over it. */
  readonly over: readonly (readonly number[] | undefined)[];
  /** For each Tile: 1 where a standing Voxel that stops a shot stands over it. */
  readonly stops: Uint8Array;
  /** What `gridOf` gathered, by the Tile. */
  readonly grids: (TileGrid | undefined)[];
  /** TCOMBAT, Bodies, Kneeling up: for each Tile, 0 while unknown, 1 where a Kneeling Combatant kneels up, 2 where not. */
  readonly kneels: Uint8Array;
}

const EDGE_LENGTH = TILE_VOXELS + 2;

/** Where a Piece stands, before its Voxels are read. */
function placed(
  edge: EdgePosition | null,
  object: TileObject | null,
  piece: EdgePiece | TileObject,
  form: PieceForm,
  columns: readonly number[],
): PlacedPiece {
  let broken: Uint8Array | null = null;
  let top = form.top;
  if (columns.length > 0) {
    broken = new Uint8Array(form.filled.length);
    for (const column of columns) {
      if (column >= 0 && column < broken.length) {
        broken[column] = 1;
      }
    }
    top = 0;
    for (const column of form.columns) {
      if (broken[column] === 0) {
        top = Math.max(top, form.tops[column] as number);
      }
    }
  }
  let minX: number;
  let minY: number;
  let maxX: number;
  let maxY: number;
  if (edge !== null) {
    const along = edge.line === 'north' ? edge.x : edge.y;
    const across = edge.line === 'north' ? edge.y : edge.x;
    const from = along * TILE_VOXELS - 1;
    const side = across * TILE_VOXELS - 1;
    [minX, minY] = edge.line === 'north' ? [from, side] : [side, from];
    [maxX, maxY] = edge.line === 'north' ? [from + EDGE_LENGTH, side + 2] : [side + 2, from + EDGE_LENGTH];
  } else {
    const at = object as TileObject;
    const one = turnedPlace(at.kind, at.turns, form.fromL, form.fromW);
    const other = turnedPlace(
      at.kind,
      at.turns,
      form.fromL + form.lengthL - 1,
      form.fromW + form.lengthW - 1,
    );
    minX = at.x * TILE_VOXELS + Math.min(one[0], other[0]);
    minY = at.y * TILE_VOXELS + Math.min(one[1], other[1]);
    maxX = at.x * TILE_VOXELS + Math.max(one[0], other[0]) + 1;
    maxY = at.y * TILE_VOXELS + Math.max(one[1], other[1]) + 1;
  }
  return { edge, object, piece, form, broken, top, minX, minY, maxX, maxY };
}

/**
 * TCOMBAT, Pieces: the number of the Voxel column of a Piece that stands over a place, each coordinate a whole number
 * of Voxels, or −1 where its frame holds none there. An Edge piece stands astride its Edge, in the two rows of Voxels
 * along it, and a Tile object over the Tiles it fills, turned by its quarter turns.
 */
export function columnAt(piece: PlacedPiece, x: number, y: number): number {
  if (x < piece.minX || x >= piece.maxX || y < piece.minY || y >= piece.maxY) {
    return -1;
  }
  const { edge, form } = piece;
  if (edge !== null) {
    return edge.line === 'north'
      ? (y - piece.minY) * EDGE_LENGTH + (x - piece.minX)
      : (x - piece.minX) * EDGE_LENGTH + (y - piece.minY);
  }
  const object = piece.object as TileObject;
  const [l, w] = unturnedPlace(
    object.kind,
    object.turns,
    x - object.x * TILE_VOXELS,
    y - object.y * TILE_VOXELS,
  );
  return (w - form.fromW) * form.lengthL + (l - form.fromL);
}

/** Where the Voxel column of a number of a Piece stands: its place toward east and toward south, in whole Voxels. */
export function columnPlace(piece: PlacedPiece, column: number): readonly [number, number] {
  const { edge, form } = piece;
  const l = column % form.lengthL;
  const w = Math.floor(column / form.lengthL);
  if (edge !== null) {
    return edge.line === 'north' ? [piece.minX + l, piece.minY + w] : [piece.minX + w, piece.minY + l];
  }
  const object = piece.object as TileObject;
  const [x, y] = turnedPlace(object.kind, object.turns, form.fromL + l, form.fromW + w);
  return [object.x * TILE_VOXELS + x, object.y * TILE_VOXELS + y];
}

/** Whether a Voxel column of a Piece stands, i.e. the kind has it and it is not broken. */
export const columnStands = (piece: PlacedPiece, column: number): boolean =>
  piece.form.filled[column] === 1 && (piece.broken === null || piece.broken[column] === 0);

/** Marks the Tiles over which the standing Voxels of a Piece that stop a shot stand. */
function spread(
  ground: { width: number; height: number; stops: Uint8Array; over: (number[] | undefined)[] },
  piece: PlacedPiece,
  place: number,
): void {
  const { form } = piece;
  for (const column of form.columns) {
    if (form.tops[column] === 0 || (piece.broken !== null && piece.broken[column] === 1)) {
      continue;
    }
    const [x, y] = columnPlace(piece, column);
    const tileX = Math.floor(x / TILE_VOXELS);
    const tileY = Math.floor(y / TILE_VOXELS);
    if (tileX < 0 || tileY < 0 || tileX >= ground.width || tileY >= ground.height) {
      continue;
    }
    const tile = tileY * ground.width + tileX;
    ground.stops[tile] = 1;
    const list = ground.over[tile];
    if (list === undefined) {
      ground.over[tile] = [place];
    } else if (list[list.length - 1] !== place) {
      list.push(place);
    }
  }
}

/**
 * TCOMBAT, Line of fire, Pieces: the Pieces of a ground as a line reads them. `layout` holds the Pieces as they stand,
 * i.e. every Open Door as a Piece of the kind its Door opens as and no Piece of which no Voxel column stands, and
 * `broken` the broken Voxel columns of the state.
 */
export function voxelGroundOf(
  layout: Layout,
  broken: readonly BrokenPiece[],
  catalogue: PieceCatalog,
): VoxelGround {
  const { width, height } = layout;
  const pieces: PlacedPiece[] = [];
  const northPiece = new Int32Array(width * (height + 1)).fill(-1);
  const westPiece = new Int32Array((width + 1) * height).fill(-1);
  const objectPiece = new Int32Array(width * height).fill(-1);
  const ground = {
    width,
    height,
    pieces,
    northPiece,
    westPiece,
    objectPiece,
    over: [] as (number[] | undefined)[],
    stops: new Uint8Array(width * height),
    grids: [] as (TileGrid | undefined)[],
    kneels: new Uint8Array(width * height),
  };
  // The Edge pieces on the west Edges first, then those on the north Edges, then the Tile objects: where the Voxels
  // of two Pieces share a place, the first of them is the one a line meets there.
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x <= width; x += 1) {
      const piece = layout.westEdges[y * (width + 1) + x] ?? null;
      if (piece !== null) {
        const edge: EdgePosition = { line: 'west', x, y };
        westPiece[y * (width + 1) + x] = pieces.length;
        pieces.push(
          placed(edge, null, piece, catalogue.form(piece.kind.id), brokenColumnsOf(broken, { edge })),
        );
      }
    }
  }
  for (let y = 0; y <= height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const piece = layout.northEdges[y * width + x] ?? null;
      if (piece !== null) {
        const edge: EdgePosition = { line: 'north', x, y };
        northPiece[y * width + x] = pieces.length;
        pieces.push(
          placed(edge, null, piece, catalogue.form(piece.kind.id), brokenColumnsOf(broken, { edge })),
        );
      }
    }
  }
  for (const object of layout.objects) {
    const tile: TilePosition = { x: object.x, y: object.y };
    for (let y = object.y; y < object.y + object.depth; y += 1) {
      for (let x = object.x; x < object.x + object.width; x += 1) {
        objectPiece[y * width + x] = pieces.length;
      }
    }
    pieces.push(
      placed(null, object, object, catalogue.form(object.kind.id), brokenColumnsOf(broken, { tile })),
    );
  }
  pieces.forEach((piece, place) => {
    spread(ground, piece, place);
  });
  return ground;
}

/** The words of the Voxels over each place of a Tile while `gridOf` gathers them. */
const gathered = new Uint32Array(TILE_VOXELS * TILE_VOXELS * COLUMN_WORDS);

/**
 * TCOMBAT, Line of fire, Pieces: the standing Voxels that stop a shot over a Tile, by its index: those of every Piece
 * that reaches over the Tile, whose Voxel column there is not broken.
 */
export function gridOf(ground: VoxelGround, tile: number): TileGrid {
  const kept = ground.grids[tile];
  if (kept !== undefined) {
    return kept;
  }
  const west = (tile % ground.width) * TILE_VOXELS;
  const north = Math.floor(tile / ground.width) * TILE_VOXELS;
  gathered.fill(0);
  let any = false;
  for (const place of ground.over[tile] ?? []) {
    const piece = ground.pieces[place];
    if (piece === null || piece === undefined) {
      continue;
    }
    const { form } = piece;
    const fromX = Math.max(west, piece.minX);
    const toX = Math.min(west + TILE_VOXELS, piece.maxX);
    const fromY = Math.max(north, piece.minY);
    const toY = Math.min(north + TILE_VOXELS, piece.maxY);
    for (let y = fromY; y < toY; y += 1) {
      for (let x = fromX; x < toX; x += 1) {
        const column = columnAt(piece, x, y);
        if (column < 0 || form.tops[column] === 0 || !columnStands(piece, column)) {
          continue;
        }
        const at = ((y - north) * TILE_VOXELS + (x - west)) * COLUMN_WORDS;
        for (let word = 0; word < COLUMN_WORDS; word += 1) {
          gathered[at + word] =
            (gathered[at + word] as number) | (form.stops[column * COLUMN_WORDS + word] as number);
        }
        any = true;
      }
    }
  }
  const first = new Uint16Array(TILE_VOXELS * TILE_VOXELS + 1);
  const runs: number[] = [];
  let minX = TILE_VOXELS;
  let minY = TILE_VOXELS;
  let maxX = -1;
  let maxY = -1;
  if (any) {
    for (let place = 0; place < TILE_VOXELS * TILE_VOXELS; place += 1) {
      first[place] = runs.length / 2;
      let from = -1;
      for (let word = 0; word < COLUMN_WORDS; word += 1) {
        const bits = gathered[place * COLUMN_WORDS + word] as number;
        if (bits === 0 && from < 0) {
          continue;
        }
        for (let bit = 0; bit < 32; bit += 1) {
          const stands = ((bits >>> bit) & 1) === 1;
          if (stands && from < 0) {
            from = word * 32 + bit;
          } else if (!stands && from >= 0) {
            runs.push(from, word * 32 + bit);
            from = -1;
          }
        }
      }
      if (from >= 0) {
        runs.push(from, COLUMN_WORDS * 32);
      }
      if (runs.length / 2 > (first[place] as number)) {
        const x = place % TILE_VOXELS;
        const y = Math.floor(place / TILE_VOXELS);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
  }
  first[TILE_VOXELS * TILE_VOXELS] = runs.length / 2;
  let bottom = runs.length === 0 ? 0 : Infinity;
  let top = 0;
  for (let run = 0; run < runs.length; run += 2) {
    bottom = Math.min(bottom, runs[run] as number);
    top = Math.max(top, runs[run + 1] as number);
  }
  const grid: TileGrid = { first, runs: Uint8Array.from(runs), minX, minY, maxX, maxY, bottom, top };
  ground.grids[tile] = grid;
  return grid;
}

/**
 * TCOMBAT, Line of fire, Pieces: the Piece of which a standing Voxel that stops a shot fills a place, each coordinate a
 * whole number of Voxels; null where none does. Where two do, it is the first in the order of the ground.
 */
export function pieceHolding(ground: VoxelGround, x: number, y: number, z: number): PlacedPiece | null {
  const tileX = Math.floor(x / TILE_VOXELS);
  const tileY = Math.floor(y / TILE_VOXELS);
  if (tileX < 0 || tileY < 0 || tileX >= ground.width || tileY >= ground.height || z < 0) {
    return null;
  }
  for (const place of ground.over[tileY * ground.width + tileX] ?? []) {
    const piece = ground.pieces[place];
    if (piece === null || piece === undefined) {
      continue;
    }
    const column = columnAt(piece, x, y);
    if (
      column >= 0 &&
      z < COLUMN_WORDS * 32 &&
      columnStands(piece, column) &&
      (((piece.form.stops[column * COLUMN_WORDS + (z >> 5)] as number) >>> (z & 31)) & 1) === 1
    ) {
      return piece;
    }
  }
  return null;
}

/** The Edge piece on an Edge of the ground, as it is placed; null where the Edge holds none. */
export function placedOnEdge(ground: VoxelGround, edge: EdgePosition): PlacedPiece | null {
  const { width, height } = ground;
  if (edge.x < 0 || edge.y < 0) {
    return null;
  }
  const place =
    edge.line === 'north'
      ? edge.x < width && edge.y <= height
        ? (ground.northPiece[edge.y * width + edge.x] as number)
        : -1
      : edge.x <= width && edge.y < height
        ? (ground.westPiece[edge.y * (width + 1) + edge.x] as number)
        : -1;
  return place < 0 ? null : (ground.pieces[place] ?? null);
}

/** The Tile object that fills a Tile of the ground, as it is placed; null where the Tile holds none. */
export function placedOnTile(ground: VoxelGround, x: number, y: number): PlacedPiece | null {
  if (x < 0 || y < 0 || x >= ground.width || y >= ground.height) {
    return null;
  }
  const place = ground.objectPiece[y * ground.width + x] as number;
  return place < 0 ? null : (ground.pieces[place] ?? null);
}

/** The Edge of a Tile on the side toward which a step of (`dx`, `dy`) Tiles goes. */
const edgeOfSide = (x: number, y: number, dx: number, dy: number): EdgePosition =>
  dx !== 0 ? { line: 'west', x: dx > 0 ? x + 1 : x, y } : { line: 'north', x, y: dy > 0 ? y + 1 : y };

/**
 * TCOMBAT, Tactical combat in the Session API: the top of a side of a Tile: the greater of the top of the Edge piece
 * on the Edge of that side and the top of the Tile object on the Tile beyond that Edge; 0 with neither.
 */
export function topOfSide(ground: VoxelGround, x: number, y: number, dx: number, dy: number): number {
  return Math.max(
    placedOnEdge(ground, edgeOfSide(x, y, dx, dy))?.top ?? 0,
    placedOnTile(ground, x + dx, y + dy)?.top ?? 0,
  );
}

const SIDES_OF_A_TILE: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/**
 * The Pieces beside a Tile: an Edge piece is beside the two Tiles of its Edge, and a Tile object beside each Tile that
 * shares an Edge with a Tile it fills. A Tile object that fills the Tile itself is not beside it.
 */
export function piecesBeside(ground: VoxelGround, x: number, y: number): readonly PlacedPiece[] {
  const filling = placedOnTile(ground, x, y);
  const beside: PlacedPiece[] = [];
  for (const [dx, dy] of SIDES_OF_A_TILE) {
    const edge = placedOnEdge(ground, edgeOfSide(x, y, dx, dy));
    if (edge !== null) {
      beside.push(edge);
    }
    const object = placedOnTile(ground, x + dx, y + dy);
    if (object !== null && object !== filling && !beside.includes(object)) {
      beside.push(object);
    }
  }
  return beside;
}

/** Whether the Voxel of a Voxel column of a kind that is the `nth` from the ground stops a shot. */
const stopsShotAt = (form: PieceForm, column: number, nth: number): boolean =>
  (((form.stops[column * COLUMN_WORDS + ((nth - 1) >> 5)] as number) >>> ((nth - 1) & 31)) & 1) === 1;

/** For each kind asked for: its Voxel columns beside which a Kneeling Combatant kneels up while they stand. */
const kneelUpColumns = new WeakMap<PieceForm, readonly number[]>();

/**
 * TCOMBAT, Bodies, Kneeling up: whether a Piece has a Voxel column of which the 12th Voxel from the ground stands and
 * stops a shot, and the 15th does not, e.g. a Half-wall, or a Wall with window under its sill.
 */
function kneelsUpBeside(piece: PlacedPiece): boolean {
  const { form, broken } = piece;
  let columns = kneelUpColumns.get(form);
  if (columns === undefined) {
    columns = form.columns.filter(
      (column) => stopsShotAt(form, column, KNEELS_UP_BEHIND) && !stopsShotAt(form, column, KNEELS_UP_OVER),
    );
    kneelUpColumns.set(form, columns);
  }
  return broken === null ? columns.length > 0 : columns.some((column) => broken[column] === 0);
}

/**
 * TCOMBAT, Bodies, Kneeling up: whether a Kneeling Combatant kneels up on a Tile: some Piece beside the Tile has a
 * Voxel column of which the 12th Voxel from the ground stands and stops a shot, and the 15th does not.
 */
export function kneelsUpOn(ground: VoxelGround, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= ground.width || y >= ground.height) {
    return false;
  }
  const tile = y * ground.width + x;
  let known = ground.kneels[tile] as number;
  if (known === 0) {
    known = piecesBeside(ground, x, y).some(kneelsUpBeside) ? 1 : 2;
    ground.kneels[tile] = known;
  }
  return known === 1;
}

/**
 * A Piece of an earlier ground that stands otherwise on a later ground of the same Combat map: it is gone, it is of
 * another kind, e.g. a Door that opened, or other Voxel columns of it are broken.
 */
export interface PieceAfter {
  /** Its Edge, for an Edge piece; null for a Tile object. */
  readonly edge: EdgePosition | null;
  /** The north-west Tile of a Tile object; null for an Edge piece. */
  readonly tile: TilePosition | null;
  /** The Piece as the later ground holds it; null where it is gone. */
  readonly piece: EdgePiece | TileObject | null;
  /** Its broken Voxel columns on the later ground. */
  readonly columns: readonly number[];
}

/** The Tiles over which the frame of a Piece lies, as the least and the greatest column and row, within the ground. */
function frameTiles(ground: VoxelGround, piece: PlacedPiece): readonly [number, number, number, number] {
  return [
    Math.max(0, Math.floor(piece.minX / TILE_VOXELS)),
    Math.max(0, Math.floor(piece.minY / TILE_VOXELS)),
    Math.min(ground.width - 1, Math.floor((piece.maxX - 1) / TILE_VOXELS)),
    Math.min(ground.height - 1, Math.floor((piece.maxY - 1) / TILE_VOXELS)),
  ];
}

/**
 * TCOMBAT, Pieces, and Line of fire, Pieces: the Pieces of a later ground of the same Combat map as a line reads them,
 * worked out from those of an earlier ground by the Pieces that stand otherwise on it. It holds what `voxelGroundOf`
 * builds for the later ground: the Pieces keep their order, and each one that is gone stays in it as null. Null where
 * a Piece stands on the later ground where none stood on the earlier one, which only building anew can place.
 */
export function voxelGroundChanged(
  ground: VoxelGround,
  changes: readonly PieceAfter[],
  catalogue: PieceCatalog,
): VoxelGround | null {
  const { width, height } = ground;
  const pieces = ground.pieces.slice();
  const northPiece = ground.northPiece.slice();
  const westPiece = ground.westPiece.slice();
  const objectPiece = ground.objectPiece.slice();
  const over = ground.over.slice();
  // The Tiles whose standing Voxels are gathered anew, and those on which Kneeling up is asked anew.
  const touched = new Set<number>();
  const beside = new Set<number>();
  const touch = (piece: PlacedPiece): void => {
    const [fromX, fromY, toX, toY] = frameTiles(ground, piece);
    for (let y = fromY; y <= toY; y += 1) {
      for (let x = fromX; x <= toX; x += 1) {
        touched.add(y * width + x);
      }
    }
  };
  const mark = (fromX: number, fromY: number, toX: number, toY: number): void => {
    for (let y = Math.max(0, fromY); y <= Math.min(height - 1, toY); y += 1) {
      for (let x = Math.max(0, fromX); x <= Math.min(width - 1, toX); x += 1) {
        beside.add(y * width + x);
      }
    }
  };
  for (const change of changes) {
    const { edge } = change;
    let place: number;
    if (edge !== null) {
      place =
        edge.line === 'north'
          ? (northPiece[edge.y * width + edge.x] as number)
          : (westPiece[edge.y * (width + 1) + edge.x] as number);
    } else {
      const tile = change.tile as TilePosition;
      place = objectPiece[tile.y * width + tile.x] as number;
      const object = place < 0 ? null : (pieces[place]?.object ?? null);
      if (object === null || object.x !== tile.x || object.y !== tile.y) {
        place = -1;
      }
    }
    const before = place < 0 ? null : (pieces[place] ?? null);
    if (before === null) {
      if (change.piece === null) {
        continue;
      }
      return null;
    }
    touch(before);
    if (edge !== null) {
      // An Edge piece is beside the two Tiles of its Edge.
      mark(
        edge.line === 'west' ? edge.x - 1 : edge.x,
        edge.line === 'north' ? edge.y - 1 : edge.y,
        edge.x,
        edge.y,
      );
    } else {
      // A Tile object is beside each Tile that shares an Edge with a Tile it fills.
      const object = before.object as TileObject;
      mark(object.x - 1, object.y - 1, object.x + object.width, object.y + object.depth);
    }
    if (change.piece === null) {
      pieces[place] = null;
      if (edge !== null) {
        if (edge.line === 'north') {
          northPiece[edge.y * width + edge.x] = -1;
        } else {
          westPiece[edge.y * (width + 1) + edge.x] = -1;
        }
      } else {
        const object = before.object as TileObject;
        for (let y = object.y; y < object.y + object.depth; y += 1) {
          for (let x = object.x; x < object.x + object.width; x += 1) {
            objectPiece[y * width + x] = -1;
          }
        }
      }
      continue;
    }
    const piece = change.piece;
    const after = placed(
      edge,
      edge === null ? (piece as TileObject) : null,
      piece,
      catalogue.form(piece.kind.id),
      change.columns,
    );
    pieces[place] = after;
    touch(after);
    // The places over each Tile stay in their order, so that the first Piece a line meets there stays the first.
    const { form } = after;
    for (const column of form.columns) {
      if (form.tops[column] === 0 || (after.broken !== null && after.broken[column] === 1)) {
        continue;
      }
      const [x, y] = columnPlace(after, column);
      const tileX = Math.floor(x / TILE_VOXELS);
      const tileY = Math.floor(y / TILE_VOXELS);
      if (tileX < 0 || tileY < 0 || tileX >= width || tileY >= height) {
        continue;
      }
      const tile = tileY * width + tileX;
      const list = over[tile] ?? [];
      if (!list.includes(place)) {
        over[tile] = [...list, place].sort((a, b) => a - b);
      }
    }
  }
  const after: VoxelGround = {
    width,
    height,
    pieces,
    northPiece,
    westPiece,
    objectPiece,
    over,
    stops: ground.stops.slice(),
    grids: ground.grids.slice(),
    kneels: ground.kneels.slice(),
  };
  for (const tile of touched) {
    after.grids[tile] = undefined;
  }
  for (const tile of touched) {
    after.stops[tile] = gridOf(after, tile).maxX >= 0 ? 1 : 0;
  }
  for (const tile of beside) {
    after.kneels[tile] = 0;
  }
  return after;
}

/** One Piece of which a Blast that is looked ahead to breaks Voxel columns. */
export interface PieceChange {
  /** The place of the Piece among the Pieces of the ground. */
  readonly place: number;
  /** The Voxel columns that break. */
  readonly columns: readonly number[];
  /** Whether the Piece falls, so that none of its Voxel columns stands. */
  readonly fell: boolean;
}

/**
 * TCOMBAT, Blast, Breaking: the Pieces of a ground as a line reads them once Voxel columns of some of them have
 * broken: each Piece that fell stands no more, and each other one has the gaps of its broken Voxel columns. It is what
 * the ground built for those broken Voxel columns holds, without the work of building it, for a Blast that is only
 * looked ahead to.
 */
export function voxelGroundAfter(ground: VoxelGround, changes: readonly PieceChange[]): VoxelGround {
  if (changes.length === 0) {
    return ground;
  }
  const pieces = ground.pieces.slice();
  const northPiece = ground.northPiece.slice();
  const westPiece = ground.westPiece.slice();
  const objectPiece = ground.objectPiece.slice();
  const touched = new Set<number>();
  for (const { place, columns, fell } of changes) {
    const piece = pieces[place];
    if (piece === null || piece === undefined) {
      continue;
    }
    // The Tiles over which its frame lies are the only ones over which a Voxel of it stands.
    const fromX = Math.max(0, Math.floor(piece.minX / TILE_VOXELS));
    const toX = Math.min(ground.width - 1, Math.floor((piece.maxX - 1) / TILE_VOXELS));
    const fromY = Math.max(0, Math.floor(piece.minY / TILE_VOXELS));
    const toY = Math.min(ground.height - 1, Math.floor((piece.maxY - 1) / TILE_VOXELS));
    for (let y = fromY; y <= toY; y += 1) {
      for (let x = fromX; x <= toX; x += 1) {
        if (ground.stops[y * ground.width + x] === 1) {
          touched.add(y * ground.width + x);
        }
      }
    }
    if (fell) {
      pieces[place] = null;
      if (piece.edge !== null) {
        const { line, x, y } = piece.edge;
        if (line === 'north') {
          northPiece[y * ground.width + x] = -1;
        } else {
          westPiece[y * (ground.width + 1) + x] = -1;
        }
      } else {
        const object = piece.object as TileObject;
        for (let y = object.y; y < object.y + object.depth; y += 1) {
          for (let x = object.x; x < object.x + object.width; x += 1) {
            objectPiece[y * ground.width + x] = -1;
          }
        }
      }
      continue;
    }
    const all = [...columns];
    if (piece.broken !== null) {
      piece.broken.forEach((gone, column) => {
        if (gone === 1) {
          all.push(column);
        }
      });
    }
    pieces[place] = placed(piece.edge, piece.object, piece.piece, piece.form, all);
  }
  const after: VoxelGround = {
    width: ground.width,
    height: ground.height,
    pieces,
    northPiece,
    westPiece,
    objectPiece,
    over: ground.over,
    stops: ground.stops.slice(),
    grids: ground.grids.slice(),
    // Which Kneeling Combatant kneels up follows from the Voxel columns that stand, so it is asked anew.
    kneels: new Uint8Array(ground.kneels.length),
  };
  for (const tile of touched) {
    after.grids[tile] = undefined;
    after.stops[tile] = gridOf(after, tile).maxX >= 0 ? 1 : 0;
  }
  return after;
}
