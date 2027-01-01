/**
 * CSIM, Demolition simulator, Rail weapons: the holes that the shots of the rail weapons make in the Pieces of a Combat
 * map. The rules break whole Voxel columns, as a Blast does, so a hole in the middle of a wall is none of theirs: this
 * module keeps which Voxels of each Piece that was shot still stand, lets fall what nothing holds up any more, and tells
 * the rules of each Voxel column of which no Voxel is left. Nothing here reads a browser.
 *
 * A point is in metres, as the Map view has it: east is x, up is y, and south is z. Inside, a Piece is a box of Voxels.
 */
import {
  TILE_VOXELS,
  edgePieceOn,
  openedDoor,
  shownMaterial,
  turnedPlace,
  type BrokenPiece,
  type EdgePiece,
  type EdgePosition,
  type PieceCatalog,
  type PieceKind,
  type TileObject,
  type TilePosition,
} from '../../engine/index.ts';
import type { ScenePoint } from './combat-view.ts';
import {
  VOXEL,
  brokenColumnsAt,
  brokenPlace,
  edgesOf,
  standingOf,
  type Box,
  type MapShown,
} from './map-model.ts';
import { SEEN_THROUGH } from './patterns.ts';

/** Where a Piece stands: its Edge, or the north-west Tile of a Tile object. */
type Where = { readonly edge: EdgePosition } | { readonly tile: TilePosition };

/** No Voxel of a whole Piece hangs this far, so this says that nothing holds it up even then. */
const NEVER = 255;
/**
 * A Voxel stays up while it hangs at most this many Voxels beside or under something that stands, i.e. half a metre, and
 * this many times as far as it hangs in the whole Piece, e.g. in the crown of a tree.
 */
const HANGS = { most: 7, times: 1.5 } as const;
/** Once less than this share of a Piece stands, the rest of it falls. */
const LEAST_LEFT = 0.15;
/**
 * What nothing holds up even in the whole Piece, e.g. a fold of a flag that does not touch the next one, goes by the Voxels
 * nearest to it, and falls once less than this share of them stands. Where there are no others, it goes by its Piece.
 */
const FLOATS_UNTIL = 0.5;
/** What breaks off comes apart in lumps about this large, in Voxels: east, up, and south. */
const LUMP = [4, 5, 4] as const;
/** Of one shot or one fall this many lumps of a Piece are told apart at most; of more, each is larger. */
const LUMPS_MOST = 260;

/** The Voxels of a kind of Piece in one variant, turned one way, in the smallest box that holds them. */
interface Shape {
  /** The north-west corner of the box, from the corner of the Tile of the Piece, in Voxels. */
  readonly x: number;
  readonly z: number;
  /** The Voxels toward east, up, and toward south; the Voxel at (x, y, z) has the place (y × south + z) × east + x. */
  readonly east: number;
  readonly high: number;
  readonly south: number;
  /** One more than the place of the PieceMaterial of each Voxel in `materials`, or 0 where there is none. */
  readonly of: Uint8Array;
  readonly materials: readonly {
    readonly id: string;
    readonly colour: string;
    readonly glass: boolean;
    readonly seeThrough: boolean;
  }[];
  /** The number of the Voxel column at z × east + x in the frame of the kind, or -1. */
  readonly columns: Int32Array;
  readonly count: number;
  /** How many of its highest Voxels there are, by which a wall tells whether it still carries a roof. */
  readonly top: number;
  /** The `stands` and the `inColumn` of the whole Piece. */
  readonly stands: Uint8Array;
  readonly inColumn: Uint8Array;
  /** 1 for each Voxel of glass. */
  readonly glass: Uint8Array;
  /** How far each Voxel may hang before it falls; `NEVER` where nothing holds it up in the whole Piece. */
  mayHang: Uint8Array | null;
  /** What floats in the whole Piece; null until it is asked for. */
  floats: readonly Float[] | null;
  /** What `thinIn` tells of the whole Piece; null until it is asked for. */
  thin: Int32Array | null;
}

/** One Piece that was shot: which of its Voxels still stand. It never changes: a shot makes another one of it. */
export interface HoledPiece {
  readonly key: string;
  readonly where: Where;
  readonly kind: PieceKind;
  readonly variant: string | null;
  readonly shape: Shape;
  /** The north-west corner of its box on the Combat map, in Voxels. */
  readonly x: number;
  readonly z: number;
  /** 1 for each Voxel that stands. */
  readonly stands: Uint8Array;
  readonly left: number;
  /** How many Voxels stand in each Voxel column, at z × east + x. */
  readonly inColumn: Uint8Array;
}

/** What the rail weapons have shot into the Pieces of a Combat map. */
export interface Holes {
  readonly pieces: ReadonlyMap<string, HoledPiece>;
  /** The Pieces whose Voxels have yet to fall where nothing holds them up, and from when on, in Time Units. */
  readonly due: ReadonlyMap<string, number>;
}

export const NO_HOLES: Holes = { pieces: new Map(), due: new Map() };

// ---------------------------------------------------------------------------------------------------------------
// The Pieces as boxes of Voxels

const shapesKept = new WeakMap<PieceCatalog, Map<string, Shape>>();

/** How a Piece is turned: the line its Edge lies on, or the quarter turns of a Tile object. */
type Turned = EdgePosition['line'] | TileObject['turns'];

function shapeOf(pieces: PieceCatalog, kind: PieceKind, variant: string | null, turned: Turned): Shape {
  let shapes = shapesKept.get(pieces);
  if (shapes === undefined) {
    shapes = new Map();
    shapesKept.set(pieces, shapes);
  }
  const key = `${kind.id}|${variant ?? ''}|${turned}`;
  const had = shapes.get(key);
  if (had !== undefined) {
    return had;
  }
  const { voxels } = pieces.form(kind.id);
  const placed = voxels.columns.map((column) => ({
    column,
    at:
      turned === 'north'
        ? ([column.l, column.w] as const)
        : turned === 'west'
          ? ([column.w, column.l] as const)
          : turnedPlace(kind, turned, column.l, column.w),
  }));
  const x = Math.min(...placed.map(({ at }) => at[0]));
  const z = Math.min(...placed.map(({ at }) => at[1]));
  const east = Math.max(...placed.map(({ at }) => at[0])) + 1 - x;
  const south = Math.max(...placed.map(({ at }) => at[1])) + 1 - z;
  const high = voxels.height;
  const area = east * south;
  const of = new Uint8Array(area * high);
  const stands = new Uint8Array(area * high);
  const glass = new Uint8Array(area * high);
  const inColumn = new Uint8Array(area);
  const columns = new Int32Array(area).fill(-1);
  const materials = voxels.materials.map((each) => {
    const id = shownMaterial(kind, variant, each);
    const material = pieces.material(id);
    return {
      id,
      colour: material?.color ?? '#ff00ff',
      glass: material?.breaksAs === 'glass',
      seeThrough: material !== null && SEEN_THROUGH.has(material.pattern),
    };
  });
  let count = 0;
  let top = 0;
  for (const { column, at } of placed) {
    const cell = (at[1] - z) * east + at[0] - x;
    columns[cell] = column.column;
    for (const [from, to, material] of column.runs) {
      count += to - from;
      inColumn[cell] = (inColumn[cell] as number) + to - from;
      top += to === high ? 1 : 0;
      for (let y = from; y < to; y += 1) {
        of[y * area + cell] = material + 1;
        stands[y * area + cell] = 1;
        glass[y * area + cell] = materials[material]?.glass === true ? 1 : 0;
      }
    }
  }
  const shape: Shape = {
    x,
    z,
    east,
    high,
    south,
    of,
    materials,
    columns,
    count,
    top,
    stands,
    inColumn,
    glass,
    mayHang: null,
    floats: null,
    thin: null,
  };
  shapes.set(key, shape);
  return shape;
}

/** A Piece of a Combat map as it has it, and how far it reaches, in Voxels, so that most are passed over at a glance. */
interface Site {
  readonly key: string;
  readonly where: Where;
  readonly piece: EdgePiece | null;
  readonly object: TileObject | null;
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
  readonly high: number;
}

const sitesKept = new WeakMap<MapShown['layout'], ReadonlyMap<string, Site>>();

function sitesOf({ layout, pieces }: MapShown): ReadonlyMap<string, Site> {
  let sites = sitesKept.get(layout);
  if (sites === undefined) {
    const made = new Map<string, Site>();
    const add = (
      where: Where,
      of: Pick<Site, 'piece' | 'object'>,
      corner: { readonly x: number; readonly y: number },
      shapes: readonly Shape[],
    ): void => {
      const key = brokenPlace(where);
      const x = corner.x * TILE_VOXELS;
      const z = corner.y * TILE_VOXELS;
      made.set(key, {
        key,
        where,
        ...of,
        x0: x + Math.min(...shapes.map((shape) => shape.x)),
        x1: x + Math.max(...shapes.map((shape) => shape.x + shape.east)),
        z0: z + Math.min(...shapes.map((shape) => shape.z)),
        z1: z + Math.max(...shapes.map((shape) => shape.z + shape.south)),
        high: Math.max(...shapes.map((shape) => shape.high)),
      });
    };
    for (const edge of edgesOf(layout)) {
      const piece = edgePieceOn(layout, edge);
      if (piece !== null) {
        const opened = openedDoor(piece, pieces);
        add(
          { edge },
          { piece, object: null },
          edge,
          [piece, ...(opened === null ? [] : [opened])].map(({ kind, variant }) =>
            shapeOf(pieces, kind, variant, edge.line),
          ),
        );
      }
    }
    for (const object of layout.objects) {
      const tile = { x: object.x, y: object.y };
      add({ tile }, { piece: null, object }, tile, [
        shapeOf(pieces, object.kind, object.variant, object.turns),
      ]);
    }
    sites = made;
    sitesKept.set(layout, sites);
  }
  return sites;
}

/** What stands of a Piece, with its holes; null where nothing of it stands. */
function pieceAt(shown: MapShown, holes: Holes, site: Site): HoledPiece | null {
  const { where, object } = site;
  const broken = brokenColumnsAt(shown.broken, where);
  const held = holes.pieces.get(site.key);
  const now = 'edge' in where ? edgePieceOn(standingOf(shown), where.edge) : object;
  if (now === null || (held !== undefined && held.left === 0)) {
    return null;
  }
  if (held !== undefined && held.kind.id === now.kind.id) {
    return held;
  }
  const { kind, variant } = now;
  const shape = shapeOf(
    shown.pieces,
    kind,
    variant,
    'edge' in where ? where.edge.line : (object?.turns ?? 0),
  );
  const corner = 'edge' in where ? where.edge : where.tile;
  const whole: HoledPiece = {
    key: site.key,
    where,
    kind,
    variant,
    shape,
    x: corner.x * TILE_VOXELS + shape.x,
    z: corner.y * TILE_VOXELS + shape.z,
    stands: shape.stands,
    left: shape.count,
    inColumn: shape.inColumn,
  };
  const standing = broken.length === 0 ? whole : withoutColumns(whole, broken);
  return standing.left === 0 ? null : standing;
}

/** A Piece without some of its Voxels that stand, by their places. */
function without(piece: HoledPiece, gone: readonly number[]): HoledPiece {
  const area = piece.shape.east * piece.shape.south;
  const stands = piece.stands.slice();
  const inColumn = piece.inColumn.slice();
  for (const place of gone) {
    stands[place] = 0;
    inColumn[place % area] = (inColumn[place % area] as number) - 1;
  }
  return { ...piece, stands, inColumn, left: piece.left - gone.length };
}

/** A Piece without what stands of the Voxel columns `broken`, by their numbers in the frame of the kind. */
function withoutColumns(piece: HoledPiece, broken: readonly number[]): HoledPiece {
  const { columns, high } = piece.shape;
  const isBroken = new Set(broken);
  const gone: number[] = [];
  columns.forEach((column, cell) => {
    if (column >= 0 && piece.inColumn[cell] !== 0 && isBroken.has(column)) {
      for (let y = 0; y < high; y += 1) {
        const place = y * columns.length + cell;
        if (piece.stands[place] === 1) {
          gone.push(place);
        }
      }
    }
  });
  return gone.length === 0 ? piece : without(piece, gone);
}

// ---------------------------------------------------------------------------------------------------------------
// A shot

/** The line of a shot: where it starts, which way it goes, one metre long, and how far. */
export interface ShotLine {
  readonly from: ScenePoint;
  readonly toward: ScenePoint;
  readonly length: number;
}

/** What a shot did to one Piece, or what fell of it: where, and what came off, in lumps. */
export interface Wreck {
  readonly at: ScenePoint;
  /** What came off but glass, and the glass. */
  readonly lumps: readonly Box[];
  readonly glass: readonly Box[];
  /** How many Voxels came off. */
  readonly voxels: number;
}

/** A number from 0 up to 1 that follows from a place alone, by which the rim of a hole is ragged. */
function roughness(x: number, y: number, z: number): number {
  let mixed = Math.imul(x, 0x1f1f1f1f) ^ Math.imul(y, 0x5f356495) ^ Math.imul(z, 0x6c8e9cf5);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x2c1b3c6d);
  mixed = Math.imul(mixed ^ (mixed >>> 12), 0x297a2d39);
  return ((mixed ^ (mixed >>> 15)) >>> 0) / 4294967296;
}

/** The rim of a hole lies between these shares of the radius of the shot from its line: by lumps of 3 Voxels, and by each. */
const RIM = { least: 0.7, lumps: 0.35, voxels: 0.35 } as const;

/** From where to where along a line it is in a box, each side of which is moved out by `reach`; null where it is never. */
function within(
  from: readonly number[],
  way: readonly number[],
  low: readonly number[],
  high: readonly number[],
  reach: number,
): readonly [number, number] | null {
  let start = -Infinity;
  let end = Infinity;
  for (let axis = 0; axis < 3; axis += 1) {
    const at = from[axis] as number;
    const along = way[axis] as number;
    const near = (low[axis] as number) - reach - at;
    const far = (high[axis] as number) + reach - at;
    if (Math.abs(along) < 1e-9) {
      if (near > 0 || far < 0) {
        return null;
      }
      continue;
    }
    start = Math.max(start, Math.min(near / along, far / along));
    end = Math.min(end, Math.max(near / along, far / along));
  }
  return start <= end ? [start, end] : null;
}

/** The Voxels of a Piece that a line goes through or comes near to, by their places, and how far along it meets the first. */
function bored(
  piece: HoledPiece,
  from: readonly number[],
  way: readonly number[],
  length: number,
  radius: number,
): { gone: number[]; along: number } {
  const { east, high, south } = piece.shape;
  const size = [east, high, south];
  const start = [(from[0] as number) - piece.x, from[1] as number, (from[2] as number) - piece.z];
  // Slice by slice along the axis that the line follows most.
  const axis = [0, 1, 2].reduce((most, each) =>
    Math.abs(way[each] as number) > Math.abs(way[most] as number) ? each : most,
  );
  const [one, two] = [0, 1, 2].filter((each) => each !== axis) as [number, number];
  const steep = way[axis] as number;
  const reach = radius * (RIM.least + RIM.lumps + RIM.voxels);
  const spread = reach / Math.abs(steep) + 1;
  const gone: number[] = [];
  let first = Infinity;
  const at = [0, 0, 0];
  for (let slice = 0; slice < (size[axis] as number); slice += 1) {
    const along = (slice + 0.5 - (start[axis] as number)) / steep;
    if (along < -spread || along > length + spread) {
      continue;
    }
    const middleOne = (start[one] as number) + (way[one] as number) * along;
    const middleTwo = (start[two] as number) + (way[two] as number) * along;
    const toOne = Math.min((size[one] as number) - 1, Math.ceil(middleOne + spread));
    const toTwo = Math.min((size[two] as number) - 1, Math.ceil(middleTwo + spread));
    for (let a = Math.max(0, Math.floor(middleOne - spread)); a <= toOne; a += 1) {
      for (let b = Math.max(0, Math.floor(middleTwo - spread)); b <= toTwo; b += 1) {
        at[axis] = slice;
        at[one] = a;
        at[two] = b;
        const [x, y, z] = at as [number, number, number];
        const place = (y * south + z) * east + x;
        if (piece.stands[place] !== 1) {
          continue;
        }
        const dx = x + 0.5 - (start[0] as number);
        const dy = y + 0.5 - (start[1] as number);
        const dz = z + 0.5 - (start[2] as number);
        const ahead = dx * (way[0] as number) + dy * (way[1] as number) + dz * (way[2] as number);
        if (ahead < 0 || ahead > length) {
          continue;
        }
        const off = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - ahead * ahead));
        const [wx, wz] = [x + piece.x, z + piece.z];
        const rim =
          RIM.least +
          RIM.lumps * roughness(Math.floor(wx / 3), Math.floor(y / 3) + 977, Math.floor(wz / 3)) +
          RIM.voxels * roughness(wx, y, wz);
        // Half a Voxel is the least, so that a shot always goes through what is on its very line.
        if (off <= Math.max(0.75, radius * rim)) {
          gone.push(place);
          first = Math.min(first, ahead);
        }
      }
    }
  }
  return { gone, along: first };
}

/** All glass of a Piece that stands, by the places of its Voxels: a pane that is hit shatters whole. */
function glassOf({ shape, stands }: HoledPiece): number[] {
  const places: number[] = [];
  for (let place = 0; place < stands.length; place += 1) {
    if (stands[place] === 1 && shape.glass[place] === 1) {
      places.push(place);
    }
  }
  return places;
}

/** Some Voxels of a Piece as boxes: each lump of them as one. */
function wreckOf(piece: HoledPiece, gone: readonly number[], at: ScenePoint | null): Wreck {
  const { shape } = piece;
  const { east, south } = shape;
  const larger = Math.max(1, Math.cbrt(gone.length / (LUMPS_MOST * LUMP[0] * LUMP[1] * LUMP[2])));
  const size = LUMP.map((each) => Math.round(each * larger)) as [number, number, number];
  const lumps = new Map<number, { low: number[]; high: number[]; material: number }>();
  const middle = { x: 0, y: 0, z: 0 };
  for (const place of gone) {
    const x = (place % east) + piece.x;
    const z = (Math.floor(place / east) % south) + piece.z;
    const y = Math.floor(place / (east * south));
    const material = shape.of[place] as number;
    const key =
      ((Math.floor(x / size[0]) * 4099 + Math.floor(z / size[2])) * 257 + Math.floor(y / size[1])) * 64 +
      material;
    const lump = lumps.get(key);
    if (lump === undefined) {
      lumps.set(key, { low: [x, y, z], high: [x + 1, y + 1, z + 1], material });
    } else {
      [x, y, z].forEach((each, axis) => {
        lump.low[axis] = Math.min(lump.low[axis] as number, each);
        lump.high[axis] = Math.max(lump.high[axis] as number, each + 1);
      });
    }
    middle.x += x + 0.5;
    middle.y += y + 0.5;
    middle.z += z + 0.5;
  }
  const count = Math.max(1, gone.length);
  const boxes = [...lumps.values()].map(({ low, high, material }) => {
    const of = shape.materials[material - 1];
    const along = (axis: number) => ((low[axis] as number) + (high[axis] as number)) * (VOXEL / 2);
    const wide = (axis: number) => ((high[axis] as number) - (low[axis] as number)) * VOXEL;
    const box: Box = {
      colour: of?.colour ?? '#ff00ff',
      material: of?.id ?? '',
      seeThrough: of?.seeThrough ?? false,
      x: along(0),
      y: along(1),
      z: along(2),
      sizeX: wide(0),
      sizeY: wide(1),
      sizeZ: wide(2),
    };
    return { box, glass: of?.glass === true };
  });
  return {
    at: at ?? {
      x: (middle.x / count) * VOXEL,
      y: (middle.y / count) * VOXEL,
      z: (middle.z / count) * VOXEL,
    },
    lumps: boxes.filter(({ glass }) => !glass).map(({ box }) => box),
    glass: boxes.filter(({ glass }) => glass).map(({ box }) => box),
    voxels: gone.length,
  };
}

/** A point of the Map view as a place in Voxels: east, up, and south. */
const inVoxels = ({ x, y, z }: ScenePoint): readonly number[] => [x / VOXEL, y / VOXEL, z / VOXEL];
const pointAlong = ({ from, toward }: ShotLine, metres: number): ScenePoint => ({
  x: from.x + toward.x * metres,
  y: from.y + toward.y * metres,
  z: from.z + toward.z * metres,
});

/**
 * Shoots through every Piece on a line, `radius` metres wide to each side. What then hangs in the air falls from `falls`
 * on, in Time Units, by `settled`. The wrecks are in the order in which the shot came to the Pieces.
 */
export function shotThrough(
  shown: MapShown,
  holes: Holes,
  line: ShotLine,
  radius: number,
  falls: number,
): { readonly holes: Holes; readonly wrecks: readonly Wreck[] } {
  const from = inVoxels(line.from);
  const way = [line.toward.x, line.toward.y, line.toward.z];
  const length = line.length / VOXEL;
  const reach = (radius / VOXEL) * (RIM.least + RIM.lumps + RIM.voxels);
  const pieces = new Map(holes.pieces);
  const due = new Map(holes.due);
  const wrecks: { along: number; wreck: Wreck }[] = [];
  for (const site of sitesOf(shown).values()) {
    const passes = within(from, way, [site.x0, 0, site.z0], [site.x1, site.high, site.z1], reach);
    if (passes === null || passes[1] < 0 || passes[0] > length) {
      continue;
    }
    const piece = pieceAt(shown, holes, site);
    if (piece === null) {
      continue;
    }
    const { gone, along } = bored(piece, from, way, length, radius / VOXEL);
    if (gone.length === 0) {
      continue;
    }
    const isGlass = (place: number): boolean => piece.shape.glass[place] === 1;
    const all = gone.some(isGlass) ? [...gone.filter((place) => !isGlass(place)), ...glassOf(piece)] : gone;
    pieces.set(site.key, without(piece, all));
    due.set(site.key, Math.min(due.get(site.key) ?? Infinity, falls));
    wrecks.push({ along, wreck: wreckOf(piece, all, pointAlong(line, along * VOXEL)) });
  }
  return wrecks.length === 0
    ? { holes, wrecks: [] }
    : { holes: { pieces, due }, wrecks: wrecks.sort((a, b) => a.along - b.along).map(({ wreck }) => wreck) };
}

// ---------------------------------------------------------------------------------------------------------------
// What falls

/** Some Pieces whose Voxels may hold up each other's, side by side, and where the Voxels of each start. */
interface Cluster {
  readonly parts: readonly { readonly shape: Shape; readonly stands: Uint8Array; readonly start: number }[];
  readonly count: number;
  /** The Voxel columns that stand in the same place as one of another Piece, by their part and their cell. */
  readonly same: ReadonlyMap<number, readonly (readonly [part: number, cell: number])[]>;
  /** What something outside holds up from the start: where each such Voxel is among all of them, by its height. */
  readonly held: ReadonlyMap<number, readonly number[]>;
}

const cellKey = (part: number, cell: number): number => part * 1_000_003 + cell;

/**
 * How far each Voxel of a cluster that stands hangs beside or under what holds it up; `NEVER` where nothing does.
 *
 * What stands on the ground hangs by nothing. One Voxel to the side or down, a Voxel hangs by 1 more, and one that rests
 * on another hangs by 1 less than that, as the stones of an arch do, so that over a wide hole a triangle falls and not
 * everything up to the top. Glass holds up nothing but glass. `mayHang` tells of each part how far its Voxels may hang:
 * one that hangs further is not held, and holds nothing either.
 *
 * With its height added, how far a Voxel hangs never grows less on the way from the ground, and grows by 1 at most, so
 * that going through the Voxels by that sum, one sum after the other, comes to each the shortest way first.
 */
function hanging(cluster: Cluster, mayHang: readonly (Uint8Array | null)[]): Uint8Array {
  const { parts, same, held, count } = cluster;
  const hangs = new Uint8Array(count).fill(NEVER);
  // The least sum by which each Voxel was come to so far, so that none waits twice for the same one.
  const sums = new Uint16Array(count).fill(65535);
  let now = new Int32Array(count);
  let after = new Int32Array(count);
  let waiting = 0;
  let waitingAfter = 0;
  const partOf = (at: number): number => {
    let part = parts.length - 1;
    while (part > 0 && (parts[part] as Cluster['parts'][number]).start > at) {
      part -= 1;
    }
    return part;
  };
  parts.forEach(({ shape, stands, start }) => {
    for (let place = 0; place < shape.east * shape.south; place += 1) {
      if (stands[place] === 1) {
        sums[start + place] = 0;
        now[waiting++] = start + place;
      }
    }
  });
  let heldLeft = held.size;
  for (let sum = 0; waiting > 0 || heldLeft > 0; sum += 1) {
    const joins = held.get(sum);
    if (joins !== undefined) {
      heldLeft -= 1;
      for (const at of joins) {
        if (sum < (sums[at] as number)) {
          sums[at] = sum;
          now[waiting++] = at;
        }
      }
    }
    while (waiting > 0) {
      const at = now[--waiting] as number;
      if (hangs[at] !== NEVER) {
        continue;
      }
      const part = parts.length === 1 ? 0 : partOf(at);
      const { shape, stands, start } = parts[part] as Cluster['parts'][number];
      const { east, south, glass } = shape;
      const area = east * south;
      const place = at - start;
      const y = (place / area) | 0;
      const cell = place - y * area;
      const x = cell % east;
      const far = sum - y;
      const may = mayHang[part]?.[place] ?? NEVER;
      if (far >= NEVER || far > may) {
        continue;
      }
      hangs[at] = far;
      const isGlass = glass[place] === 1;
      // Up and down the sum stays as it is, but for what rests on something that does not hang.
      const up = place + area;
      if (up < stands.length && stands[up] === 1 && (!isGlass || glass[up] === 1)) {
        if (far === 0) {
          if (sum + 1 < (sums[start + up] as number)) {
            sums[start + up] = sum + 1;
            after[waitingAfter++] = start + up;
          }
        } else if (sum < (sums[start + up] as number)) {
          sums[start + up] = sum;
          now[waiting++] = start + up;
        }
      }
      const down = place - area;
      if (down >= 0 && stands[down] === 1 && (!isGlass || glass[down] === 1)) {
        if (sum < (sums[start + down] as number)) {
          sums[start + down] = sum;
          now[waiting++] = start + down;
        }
      }
      for (let side = 0; side < 4; side += 1) {
        const beside =
          side === 0
            ? x > 0
              ? place - 1
              : -1
            : side === 1
              ? x + 1 < east
                ? place + 1
                : -1
              : side === 2
                ? cell >= east
                  ? place - east
                  : -1
                : cell + east < area
                  ? place + east
                  : -1;
        if (
          beside >= 0 &&
          stands[beside] === 1 &&
          (!isGlass || glass[beside] === 1) &&
          sum + 1 < (sums[start + beside] as number)
        ) {
          sums[start + beside] = sum + 1;
          after[waitingAfter++] = start + beside;
        }
      }
      if (same.size > 0) {
        for (const [otherPart, otherCell] of same.get(cellKey(part, cell)) ?? []) {
          const other = parts[otherPart] as Cluster['parts'][number];
          const otherPlace = y * other.shape.east * other.shape.south + otherCell;
          if (other.stands[otherPlace] === 1 && sum < (sums[other.start + otherPlace] as number)) {
            sums[other.start + otherPlace] = sum;
            now[waiting++] = other.start + otherPlace;
          }
        }
      }
    }
    [now, after] = [after, now];
    waiting = waitingAfter;
    waitingAfter = 0;
  }
  return hangs;
}

/** How far each Voxel of a whole Piece may hang once it is shot, and `NEVER` for one that nothing holds up. */
function mayHangIn(shape: Shape): Uint8Array {
  if (shape.mayHang === null) {
    const { stands } = shape;
    const whole = hanging(
      { parts: [{ shape, stands, start: 0 }], count: stands.length, same: new Map(), held: new Map() },
      [null],
    );
    for (let place = 0; place < whole.length; place += 1) {
      const far = whole[place] as number;
      if (far !== NEVER) {
        whole[place] = Math.min(NEVER - 1, Math.ceil(far * HANGS.times) + HANGS.most);
      }
    }
    shape.mayHang = whole;
  }
  return shape.mayHang;
}

/** Voxels of a Piece that hang together and that nothing holds up in the whole Piece, and the others nearest to them. */
interface Float {
  readonly voxels: readonly number[];
  readonly near: readonly number[];
}

/** The places of the box of a Piece that touch a place of it with one side. */
function beside({ east, south, stands }: Shape, place: number): number[] {
  const area = east * south;
  const cell = place % area;
  const found: number[] = [];
  if (cell % east > 0) {
    found.push(place - 1);
  }
  if ((cell % east) + 1 < east) {
    found.push(place + 1);
  }
  if (cell >= east) {
    found.push(place - east);
  }
  if (cell + east < area) {
    found.push(place + east);
  }
  if (place >= area) {
    found.push(place - area);
  }
  if (place + area < stands.length) {
    found.push(place + area);
  }
  return found;
}

/** What floats in a whole Piece. */
function floatsIn(shape: Shape): readonly Float[] {
  if (shape.floats === null) {
    const may = mayHangIn(shape);
    const { stands } = shape;
    const floats: Float[] = [];
    const taken = new Uint8Array(stands.length);
    for (let first = 0; first < stands.length; first += 1) {
      if (stands[first] !== 1 || may[first] !== NEVER || taken[first] === 1) {
        continue;
      }
      const voxels = [first];
      taken[first] = 1;
      for (let next = 0; next < voxels.length; next += 1) {
        for (const other of beside(shape, voxels[next] as number)) {
          if (stands[other] === 1 && taken[other] === 0) {
            taken[other] = 1;
            voxels.push(other);
          }
        }
      }
      // From these Voxels outward, one step at a time, until others are met, and one step more.
      const met = new Uint8Array(stands.length);
      voxels.forEach((place) => (met[place] = 1));
      const near: number[] = [];
      let front: readonly number[] = voxels;
      for (let more = 1; front.length > 0 && more >= 0;) {
        const further: number[] = [];
        for (const place of front) {
          for (const other of beside(shape, place)) {
            if (met[other] === 0) {
              met[other] = 1;
              further.push(other);
              if (stands[other] === 1) {
                near.push(other);
              }
            }
          }
        }
        front = further;
        more -= near.length > 0 ? 1 : 0;
      }
      floats.push({ voxels, near });
    }
    shape.floats = floats;
  }
  return shape.floats;
}

/** What is so thin that no Voxel was made of it goes with the nearest Voxel, if that is at most this many away. */
const THIN = 8;

/**
 * The places of a whole Piece where something may be drawn that is too thin for a Voxel, e.g. a fold of a flag, each
 * followed by the place of the nearest Voxel, with which it goes. What touches a Voxel is none of them.
 */
export function thinIn(shape: Shape): Int32Array {
  if (shape.thin === null) {
    const nearest = new Int32Array(shape.stands.length).fill(-1);
    let front: number[] = [];
    shape.stands.forEach((stands, place) => {
      if (stands === 1) {
        nearest[place] = place;
        front.push(place);
      }
    });
    const thin: number[] = [];
    for (let far = 1; far <= THIN; far += 1) {
      const further: number[] = [];
      for (const place of front) {
        for (const other of beside(shape, place)) {
          if (nearest[other] === -1) {
            const voxel = nearest[place] as number;
            nearest[other] = voxel;
            further.push(other);
            if (far > 1) {
              thin.push(other, voxel);
            }
          }
        }
      }
      front = further;
    }
    shape.thin = new Int32Array(thin);
  }
  return shape.thin;
}

/** The Edges that meet an Edge at one of its ends, so that the Pieces on them share Voxels there. */
function edgesBeside({ line, x, y }: EdgePosition): readonly EdgePosition[] {
  const ends =
    line === 'north'
      ? [
          [x, y],
          [x + 1, y],
        ]
      : [
          [x, y],
          [x, y + 1],
        ];
  return ends.flatMap(([cornerX, cornerY]) =>
    [
      { line: 'north' as const, x: cornerX as number, y: cornerY as number },
      { line: 'north' as const, x: (cornerX as number) - 1, y: cornerY as number },
      { line: 'west' as const, x: cornerX as number, y: cornerY as number },
      { line: 'west' as const, x: cornerX as number, y: (cornerY as number) - 1 },
    ].filter((edge) => edge.line !== line || edge.x !== x || edge.y !== y),
  );
}

/** The Pieces with holes that hold up each other, one of which is `key`, and what the Pieces without one hold of them. */
function clusterOf(
  shown: MapShown,
  holes: Holes,
  key: string,
): { readonly cluster: Cluster; readonly members: readonly HoledPiece[] } {
  const sites = sitesOf(shown);
  const members: HoledPiece[] = [];
  const whole = new Map<string, HoledPiece>();
  const places = new Map<string, number>();
  const add = (piece: HoledPiece): void => {
    places.set(piece.key, members.length);
    members.push(piece);
  };
  add(holes.pieces.get(key) as HoledPiece);
  for (let next = 0; next < members.length; next += 1) {
    const { where } = members[next] as HoledPiece;
    for (const edge of 'edge' in where ? edgesBeside(where.edge) : []) {
      const besideKey = brokenPlace({ edge });
      const site = sites.get(besideKey);
      if (site === undefined || places.has(besideKey) || whole.has(besideKey)) {
        continue;
      }
      const piece = pieceAt(shown, holes, site);
      if (piece !== null && holes.pieces.has(besideKey)) {
        add(piece);
      } else if (piece !== null) {
        whole.set(besideKey, piece);
      }
    }
  }
  let count = 0;
  const parts = members.map(({ shape, stands }) => {
    const start = count;
    count += stands.length;
    return { shape, stands, start };
  });
  // The Voxel columns at the ends of an Edge, where those of another Piece may stand as well.
  const ends = (piece: HoledPiece): { cell: number; at: string }[] => {
    const { east, south } = piece.shape;
    const along = 'edge' in piece.where && piece.where.edge.line === 'north' ? east : south;
    const found: { cell: number; at: string }[] = [];
    for (let cell = 0; cell < east * south; cell += 1) {
      const [x, z] = [cell % east, Math.floor(cell / east)];
      const l = along === east && 'edge' in piece.where && piece.where.edge.line === 'north' ? x : z;
      if (l < 2 || l >= along - 2) {
        found.push({ cell, at: `${x + piece.x},${z + piece.z}` });
      }
    }
    return found;
  };
  const standing = new Map<string, (readonly [number, number])[]>();
  const same = new Map<number, (readonly [number, number])[]>();
  const held = new Map<number, number[]>();
  if (members.length > 1 || whole.size > 0) {
    members.forEach((piece, part) => {
      for (const { cell, at } of ends(piece)) {
        const others = standing.get(at) ?? [];
        for (const [otherPart, otherCell] of others) {
          const here = cellKey(part, cell);
          const there = cellKey(otherPart, otherCell);
          same.set(here, [...(same.get(here) ?? []), [otherPart, otherCell]]);
          same.set(there, [...(same.get(there) ?? []), [part, cell]]);
        }
        standing.set(at, [...others, [part, cell]]);
      }
    });
    for (const piece of whole.values()) {
      const area = piece.shape.east * piece.shape.south;
      for (const { cell, at } of ends(piece)) {
        for (const [part, otherCell] of standing.get(at) ?? []) {
          const { shape, stands } = members[part] as HoledPiece;
          for (let y = 1; y < Math.min(shape.high, piece.shape.high); y += 1) {
            const place = y * shape.east * shape.south + otherCell;
            if (piece.stands[y * area + cell] === 1 && stands[place] === 1) {
              const at = (parts[part] as Cluster['parts'][number]).start + place;
              held.set(y, [...(held.get(y) ?? []), at]);
            }
          }
        }
      }
    }
  }
  return { cluster: { parts, count, same, held }, members };
}

/** What is looked through at one time for what falls, in Voxels, so that no frame waits for all of it; the rest falls at the next. */
const LOOKED_THROUGH = 150_000;

/** Lets fall what nothing holds up any more of the Pieces for which it is time. */
export function settled(
  shown: MapShown,
  holes: Holes,
  now: number,
): { readonly holes: Holes; readonly wrecks: readonly Wreck[] } {
  const ready = [...holes.due].filter(([, from]) => from <= now).map(([key]) => key);
  if (ready.length === 0) {
    return { holes, wrecks: [] };
  }
  const due = new Map(holes.due);
  const pieces = new Map(holes.pieces);
  const wrecks: Wreck[] = [];
  const seen = new Set<string>();
  let looked = 0;
  for (const key of ready) {
    if (looked > LOOKED_THROUGH) {
      break;
    }
    due.delete(key);
    if (seen.has(key) || (pieces.get(key)?.left ?? 0) === 0) {
      continue;
    }
    const { cluster, members } = clusterOf(shown, { pieces, due }, key);
    looked += cluster.count;
    const mayHang = members.map(({ shape }) => mayHangIn(shape));
    const hangs = hanging(cluster, mayHang);
    members.forEach((piece, part) => {
      seen.add(piece.key);
      due.delete(piece.key);
      const { start } = cluster.parts[part] as Cluster['parts'][number];
      const may = mayHang[part] as Uint8Array;
      const falls: number[] = [];
      for (let place = 0; place < piece.stands.length; place += 1) {
        if (piece.stands[place] === 1 && hangs[start + place] === NEVER && may[place] !== NEVER) {
          falls.push(place);
        }
      }
      const { count } = piece.shape;
      const falling = new Set(falls);
      const stays = (place: number): boolean => piece.stands[place] === 1 && !falling.has(place);
      // One fold of a flag may go by another, so what falls is looked for until nothing more does.
      let waiting = floatsIn(piece.shape);
      for (let before = -1; before !== waiting.length;) {
        before = waiting.length;
        waiting = waiting.filter(({ voxels, near }) => {
          const holds =
            near.length > 0
              ? near.filter(stays).length >= FLOATS_UNTIL * near.length
              : piece.left - falls.length >= FLOATS_UNTIL * count;
          if (!holds) {
            for (const place of voxels.filter(stays)) {
              falling.add(place);
              falls.push(place);
            }
          }
          return holds;
        });
      }
      let gone = falls;
      if (piece.left - gone.length < LEAST_LEFT * count) {
        gone = [];
        for (let place = 0; place < piece.stands.length; place += 1) {
          if (piece.stands[place] === 1) {
            gone.push(place);
          }
        }
      }
      if (gone.length > 0) {
        pieces.set(piece.key, without(piece, gone));
        wrecks.push(wreckOf(piece, gone, null));
      }
    });
  }
  return { holes: { pieces, due }, wrecks };
}

// ---------------------------------------------------------------------------------------------------------------
// The holes and the rules

/**
 * The broken Voxel columns of the Pieces with those of which the rail weapons left nothing. The very same ones are
 * returned where there is none that is not broken yet.
 */
export function brokenWith(broken: readonly BrokenPiece[], holes: Holes): readonly BrokenPiece[] {
  let next: BrokenPiece[] | null = null;
  for (const { key, where, shape, inColumn } of holes.pieces.values()) {
    const had = brokenColumnsAt(broken, where);
    const gone: number[] = [];
    shape.columns.forEach((column, cell) => {
      if (column >= 0 && inColumn[cell] === 0) {
        gone.push(column);
      }
    });
    if (gone.length > had.length) {
      const columns = gone.sort((a, b) => a - b);
      const now: BrokenPiece =
        'edge' in where ? { edge: where.edge, columns } : { tile: where.tile, columns };
      next ??= [...broken];
      const place = had.length === 0 ? -1 : next.findIndex((each) => brokenPlace(each) === key);
      if (place < 0) {
        next.push(now);
      } else {
        next[place] = now;
      }
    }
  }
  return next ?? broken;
}

/**
 * The holes once the Voxel columns `broken` are, e.g. after a Blast: what stood of them in a Piece with holes is gone, and
 * what they held up falls from `falls` on, in Time Units.
 */
export function holesAfter(holes: Holes, broken: readonly BrokenPiece[], falls: number): Holes {
  let pieces: Map<string, HoledPiece> | null = null;
  let due: Map<string, number> | null = null;
  for (const piece of holes.pieces.values()) {
    const columns = brokenColumnsAt(broken, piece.where);
    const now = columns.length === 0 ? piece : withoutColumns(piece, columns);
    if (now !== piece) {
      pieces ??= new Map(holes.pieces);
      due ??= new Map(holes.due);
      pieces.set(piece.key, now);
      due.set(piece.key, Math.min(due.get(piece.key) ?? Infinity, falls));
    }
  }
  return pieces === null || due === null ? holes : { pieces, due };
}

/** How many Pieces of a Combat map something is missing of, and how many Voxels: by Blasts, by rail weapons, and by falls. */
export function missing(
  shown: MapShown,
  broken: readonly BrokenPiece[],
  holes: Holes,
): { readonly pieces: number; readonly voxels: number } {
  let voxels = 0;
  let pieces = 0;
  for (const { shape, left } of holes.pieces.values()) {
    pieces += 1;
    voxels += shape.count - left;
  }
  const sites = sitesOf(shown);
  for (const each of broken) {
    const site = sites.get(brokenPlace(each));
    if (site === undefined || holes.pieces.has(site.key)) {
      continue;
    }
    pieces += 1;
    const { kind, variant } = (site.piece ?? site.object) as EdgePiece | TileObject;
    const turned = 'edge' in each ? each.edge.line : (site.object as TileObject).turns;
    const { columns, inColumn } = shapeOf(shown.pieces, kind, variant, turned);
    const gone = new Set(each.columns);
    columns.forEach((column, cell) => {
      voxels += gone.has(column) ? (inColumn[cell] as number) : 0;
    });
  }
  return { pieces, voxels };
}

/** Whether a Piece with holes no longer carries what lies on it: more than half of its highest Voxels are gone. */
export function carriesNothing({ shape, stands }: HoledPiece): boolean {
  let left = 0;
  const area = shape.east * shape.south;
  for (let place = (shape.high - 1) * area; place < shape.high * area; place += 1) {
    left += stands[place] as number;
  }
  return 2 * left < shape.top;
}

// ---------------------------------------------------------------------------------------------------------------
// What the pointer is on

/**
 * The first point along a line that is on something that stands, or null. `isSeen` says of a Piece how high it is shown,
 * in metres, e.g. while walls are cut down.
 */
export function firstOn(
  shown: MapShown,
  holes: Holes,
  line: ShotLine,
  highest: (where: Where) => number = () => Infinity,
): ScenePoint | null {
  const from = inVoxels(line.from);
  const way = [line.toward.x, line.toward.y, line.toward.z];
  let nearest = line.length / VOXEL;
  let found = false;
  for (const site of sitesOf(shown).values()) {
    const high = Math.min(site.high, highest(site.where) / VOXEL);
    const passes = within(from, way, [site.x0, 0, site.z0], [site.x1, high, site.z1], 0);
    if (passes === null || passes[1] < 0 || passes[0] >= nearest) {
      continue;
    }
    const piece = pieceAt(shown, holes, site);
    if (piece === null) {
      continue;
    }
    const along = firstVoxel(piece, from, way, [Math.max(0, passes[0]), Math.min(nearest, passes[1])], high);
    if (along !== null && along < nearest) {
      nearest = along;
      found = true;
    }
  }
  return found ? pointAlong(line, nearest * VOXEL) : null;
}

/** How far along a line it comes to the first Voxel of a Piece that stands, from Voxel to Voxel; null where to none. */
function firstVoxel(
  piece: HoledPiece,
  from: readonly number[],
  way: readonly number[],
  [start, end]: readonly [number, number],
  high: number,
): number | null {
  const { east, south } = piece.shape;
  const size = [east, high, south];
  const corner = [piece.x, 0, piece.z];
  const at = [0, 1, 2].map((axis) =>
    Math.floor((from[axis] as number) + (way[axis] as number) * (start + 1e-6) - (corner[axis] as number)),
  ) as [number, number, number];
  const step = way.map((each) => (each > 0 ? 1 : -1));
  const each = way.map((along) => (along === 0 ? Infinity : Math.abs(1 / along)));
  const next = [0, 1, 2].map((axis) => {
    const along = way[axis] as number;
    const side = (at[axis] as number) + (along > 0 ? 1 : 0) + (corner[axis] as number);
    return along === 0 ? Infinity : (side - (from[axis] as number)) / along;
  });
  let along = start;
  while (along <= end) {
    const [x, y, z] = at;
    const isIn = at.every((place, axis) => place >= 0 && place < (size[axis] as number));
    if (isIn && piece.stands[(y * south + z) * east + x] === 1) {
      return along;
    }
    const axis =
      (next[0] as number) <= (next[1] as number)
        ? (next[0] as number) <= (next[2] as number)
          ? 0
          : 2
        : (next[1] as number) <= (next[2] as number)
          ? 1
          : 2;
    along = next[axis] as number;
    next[axis] = along + (each[axis] as number);
    at[axis] = at[axis] + (step[axis] as number);
  }
  return null;
}
