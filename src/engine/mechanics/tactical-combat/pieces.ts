/**
 * TCOMBAT, Pieces, PieceKind, and PieceMaterial: the kinds of Piece of a Game build and the Voxels each fills. Which
 * kinds there are is content, so nothing here names one: a rule reads what a kind says of itself, and its Voxels,
 * which are formed from its parts once and then kept.
 *
 * A place in the frame of a kind is `l`, `y`, and `w`, in Voxels. For a kind of Edge piece `l` runs along the Edge from
 * its west or north end and `w` across it, from −1 on its north or west side to 1. For a kind of Tile object `l` runs
 * from west to east and `w` from north to south while it is not turned. `y` is up from the ground.
 */
import type {
  GdrCatalog,
  PieceCover,
  PieceKindGdr,
  PieceMaterialGdr,
  PiecePartGdr,
  PiecePattern,
  PieceRubble,
  PieceVariantGdr,
} from '../../../gdr/index.ts';
import { EngineDefect, must } from '../../../kernel/index.ts';

export type { PiecePattern, PieceRubble };

/** Whether something passes: a Combatant for Movement, a straight line for Sight. */
type Passage = 'open' | 'blocked';

/** TCOMBAT, Glossary: a Tile is 1 metre on a side. */
export const TILE_SIZE_METRES = 1;

/** TCOMBAT, Glossary, Voxel: a Tile is 15 Voxels long and 15 wide. */
export const TILE_VOXELS = 15;

/** TCOMBAT, PieceKind: no part reaches higher than this many Voxels. */
const PIECE_HEIGHT_MAX = 120;

/** TCOMBAT, PieceKind: one part of the Voxels of a kind: a simple solid of one PieceMaterial. */
export type PiecePart = PiecePartGdr;

/** TCOMBAT, PieceKind, `variants`: another look of a kind. */
type PieceVariant = PieceVariantGdr;

/** TCOMBAT, PieceKind: one kind of Piece, with all its properties. */
export interface PieceKind {
  readonly id: string;
  /** The display name, e.g. "Half-wall". */
  readonly name: string;
  /** An Edge piece stands on an Edge, and a Tile object on Tiles, which it fills. */
  readonly standsOn: 'edge' | 'tiles';
  /**
   * For a kind of Tile object: how many Tiles it fills from west to east and from north to south while it is not
   * turned; null for a kind of Edge piece.
   */
  readonly size: readonly [number, number] | null;
  /** For a kind of Edge piece: whether a Combatant passes it, across its Edge; null for a kind of Tile object. */
  readonly movement: Passage | null;
  /** Whether it hides what lies behind it. */
  readonly sight: Passage;
  /** TAI, How a Combatant does their Job: whether the Tactical AI takes a Piece of the kind for one that shelters. */
  readonly shelters: boolean;
  /** For a Door: the identifier of the kind that a Piece of this kind is once it is opened; null otherwise. */
  readonly opensAs: string | null;
  readonly parts: readonly PiecePart[];
  readonly variants: readonly PieceVariant[];
}

/** TCOMBAT, PieceMaterial: what a Voxel is made of, with all its properties. */
export interface PieceMaterial {
  readonly id: string;
  /** The display name, e.g. "Red brick". */
  readonly name: string;
  /** What is made of it: the parts of a PieceKind, the ground of a Tile, or a roof. */
  readonly covers: PieceCover;
  /** Whether a Voxel of it stops a shot. */
  readonly stopsShots: boolean;
  /** Its colour, as `#` and six hexadecimal digits. */
  readonly color: string;
  /** What its surface shows. No rule reads it. */
  readonly pattern: PiecePattern;
  /** What it breaks into. No rule reads it. */
  readonly breaksAs: PieceRubble;
}

/** The kind of Piece of a PieceKind GDR. */
export function pieceKindOf(gdr: PieceKindGdr): PieceKind {
  return {
    id: gdr.id,
    name: gdr.name,
    standsOn: gdr.standsOn,
    size: gdr.size,
    movement: gdr.movement,
    sight: gdr.sight,
    shelters: gdr.shelters,
    opensAs: gdr.opensAs,
    parts: gdr.parts,
    variants: gdr.variants,
  };
}

/** The PieceMaterial of a PieceMaterial GDR. */
export function pieceMaterialOf(gdr: PieceMaterialGdr): PieceMaterial {
  return {
    id: gdr.id,
    name: gdr.name,
    covers: gdr.covers,
    stopsShots: gdr.stopsShots,
    color: gdr.color,
    pattern: gdr.pattern,
    breaksAs: gdr.breaksAs,
  };
}

/**
 * TCOMBAT, PieceKind: the Voxels of one Voxel column of a kind that stand over one another and are of one
 * PieceMaterial: from the height `from` up to, and not including, the height `to`, of the PieceMaterial at the place
 * `material` among the `materials` of the kind.
 */
type PieceVoxelRun = readonly [from: number, to: number, material: number];

/** TCOMBAT, Glossary, Voxel column: one Voxel column of a kind of Piece. */
interface PieceVoxelColumn {
  /** The number by which a Tactical combat names the Voxel column, e.g. as a broken one. */
  readonly column: number;
  /** Its place in the frame of the kind: the Voxel column fills `l` to `l` + 1 and `w` to `w` + 1. */
  readonly l: number;
  readonly w: number;
  /** Its Voxels, from the ground up. */
  readonly runs: readonly PieceVoxelRun[];
}

/**
 * TCOMBAT, PieceKind, `getPieceVoxels`: the Voxels of a kind of Piece, each with its place in the frame of the kind and
 * its PieceMaterial, Voxel column by Voxel column, so that whoever draws a Piece forms no Voxel again.
 */
export interface PieceVoxels {
  /** The identifier of the kind. */
  readonly kind: string;
  /**
   * The frame in which the Voxel columns are numbered: the column at (`l`, `w`) has the number
   * (`w` − `fromW`) × `lengthL` + (`l` − `fromL`).
   */
  readonly fromL: number;
  readonly fromW: number;
  readonly lengthL: number;
  readonly lengthW: number;
  /** How high the kind reaches: one more than the height of its highest Voxel. */
  readonly height: number;
  /** The identifiers of the PieceMaterials of its Voxels, in the order its parts first name them. */
  readonly materials: readonly string[];
  /** Its Voxel columns, in the order of their numbers. */
  readonly columns: readonly PieceVoxelColumn[];
}

/** How many machine words hold the Voxels of one Voxel column that stop a shot: 32 heights each. */
export const COLUMN_WORDS = 4;

/** The Voxels of a kind of Piece as the rules read them. */
export interface PieceForm {
  readonly kind: PieceKind;
  readonly voxels: PieceVoxels;
  /** The frame of `PieceVoxels`. */
  readonly fromL: number;
  readonly fromW: number;
  readonly lengthL: number;
  readonly lengthW: number;
  /** The numbers of the Voxel columns the kind has, in ascending order. */
  readonly columns: readonly number[];
  /** For each number of the frame: 1 where the kind has a Voxel column there. */
  readonly filled: Uint8Array;
  /**
   * TCOMBAT, Line of fire, Pieces: at `4 × column + word`, the Voxels of the Voxel column whose PieceMaterial has
   * `stops_shots`: the bit `y % 32` of the word `y >> 5` for the Voxel at the height `y`.
   */
  readonly stops: Uint32Array;
  /**
   * TCOMBAT, Pieces: for each Voxel column, one more than the height of its highest Voxel that stops a shot; 0 with none.
   */
  readonly tops: Uint8Array;
  /** The top of a Piece of the kind of which every Voxel column stands. */
  readonly top: number;
}

const square = (value: number): number => value * value;

/**
 * How far from its middle a part reaches, as a share of the way to its side: a point on its surface lies in it. The
 * little more than 1 keeps that so where the arithmetic of a `taper` rounds a width down, e.g. the layer of a roof
 * whose half width is 3.5 Voxels holds the Voxel whose middle lies 3.5 Voxels from its ridge.
 */
const ON_SURFACE = 1 + 1e-9;

/** How far a distance from the middle of a part goes toward its side, where the part is `half` wide there. */
const share = (distance: number, half: number): number =>
  half > 0 ? distance / half : distance === 0 ? 0 : Infinity;

/**
 * TCOMBAT, PieceKind: whether a point lies in a part. A `box` fills the box that bounds it, and a `cylinder` and an
 * `ellipsoid` are the largest that fit into it. A part with a `taper` narrows evenly from its bottom to its top, toward
 * its middle, to the shares of its length along `l` and along `w` that the `taper` gives.
 */
function inPart(part: PiecePart, l: number, y: number, w: number): boolean {
  const [fromL, fromY, fromW] = part.from;
  const [toL, toY, toW] = part.to;
  if (l < fromL || l > toL || y < fromY || y > toY || w < fromW || w > toW) {
    return false;
  }
  let halfL = (toL - fromL) / 2;
  let halfW = (toW - fromW) / 2;
  const halfY = (toY - fromY) / 2;
  if (part.taper !== null) {
    const up = (y - fromY) / (toY - fromY);
    halfL *= 1 - up * (1 - part.taper[0]);
    halfW *= 1 - up * (1 - part.taper[1]);
  }
  const alongL = share(Math.abs(l - (fromL + toL) / 2), halfL);
  const alongY = share(Math.abs(y - (fromY + toY) / 2), halfY);
  const alongW = share(Math.abs(w - (fromW + toW) / 2), halfW);
  switch (part.shape) {
    case 'box':
      return alongL <= ON_SURFACE && alongW <= ON_SURFACE;
    case 'ellipsoid':
      return square(alongL) + square(alongY) + square(alongW) <= ON_SURFACE;
    case 'cylinder':
      return part.axis === 'l'
        ? square(alongY) + square(alongW) <= ON_SURFACE
        : part.axis === 'w'
          ? square(alongL) + square(alongY) <= ON_SURFACE
          : square(alongL) + square(alongW) <= ON_SURFACE;
  }
}

/** The Voxels of a kind as `madeOf` makes them, before they are put into the forms the rules read. */
interface Made {
  readonly kind: PieceKind;
  readonly materials: readonly string[];
  readonly fromL: number;
  readonly fromW: number;
  readonly lengthL: number;
  readonly lengthW: number;
  /** How many Voxels each Voxel column of `made` holds. */
  readonly high: number;
  /** For each Voxel of the frame, at `column × high + y`: 0, or 1 + the place of its PieceMaterial in `materials`. */
  readonly made: Uint8Array;
}

/**
 * TCOMBAT, PieceKind: the Voxels of a kind, formed from its parts. A Voxel belongs to a part when its middle lies in
 * the part, and where parts overlap, to the last of them in the list.
 *
 * The Voxel columns of a kind of Edge piece are numbered in the frame every such kind has, 17 along its Edge and 2
 * across it, so that a Door and the kind it opens as name one Voxel column by one number. Those of a kind of Tile
 * object are numbered in the box that bounds its parts.
 */
function madeOf(kind: PieceKind): Made {
  const onEdge = kind.standsOn === 'edge';
  const least = (place: 0 | 1 | 2): number =>
    Math.floor(Math.min(...kind.parts.map((part) => part.from[place])));
  const greatest = (place: 0 | 1 | 2): number =>
    Math.ceil(Math.max(...kind.parts.map((part) => part.to[place])));
  const fromL = onEdge ? -1 : least(0);
  const fromW = onEdge ? -1 : least(2);
  const lengthL = onEdge ? TILE_VOXELS + 2 : Math.max(1, greatest(0) - fromL);
  const lengthW = onEdge ? 2 : Math.max(1, greatest(2) - fromW);
  const high = Math.min(PIECE_HEIGHT_MAX, Math.max(1, greatest(1)));
  const slots = lengthL * lengthW;
  // For each Voxel of the frame: 0, or 1 + the place of its PieceMaterial among `materials`.
  const made = new Uint8Array(slots * high);
  const materials: string[] = [];
  for (const part of kind.parts) {
    let material = materials.indexOf(part.material);
    if (material < 0) {
      material = materials.length;
      materials.push(part.material);
    }
    const minL = Math.max(fromL, Math.floor(part.from[0]));
    const maxL = Math.min(fromL + lengthL, Math.ceil(part.to[0]));
    const minW = Math.max(fromW, Math.floor(part.from[2]));
    const maxW = Math.min(fromW + lengthW, Math.ceil(part.to[2]));
    const minY = Math.max(0, Math.floor(part.from[1]));
    const maxY = Math.min(high, Math.ceil(part.to[1]));
    for (let w = minW; w < maxW; w += 1) {
      for (let l = minL; l < maxL; l += 1) {
        const slot = (w - fromW) * lengthL + (l - fromL);
        for (let y = minY; y < maxY; y += 1) {
          if (inPart(part, l + 0.5, y + 0.5, w + 0.5)) {
            made[slot * high + y] = material + 1;
          }
        }
      }
    }
  }
  return { kind, materials, fromL, fromW, lengthL, lengthW, high, made };
}

/**
 * TCOMBAT, PieceKind, `getPieceVoxels`: the Voxels of a kind of Piece, formed from its parts, Voxel column by Voxel
 * column; see `madeOf`.
 */
export function pieceVoxelsOf(kind: PieceKind): PieceVoxels {
  const { materials, fromL, fromW, lengthL, lengthW, high, made } = madeOf(kind);
  const columns: PieceVoxelColumn[] = [];
  let height = 0;
  for (let slot = 0; slot < lengthL * lengthW; slot += 1) {
    const runs: PieceVoxelRun[] = [];
    let from = 0;
    for (let y = 0; y <= high; y += 1) {
      const here = y < high ? (made[slot * high + y] as number) : 0;
      const before = y > 0 ? (made[slot * high + y - 1] as number) : 0;
      if (here !== before) {
        if (before !== 0) {
          runs.push([from, y, before - 1]);
        }
        from = y;
      }
    }
    if (runs.length === 0) {
      continue;
    }
    height = Math.max(height, (runs[runs.length - 1] as PieceVoxelRun)[1]);
    columns.push({ column: slot, l: fromL + (slot % lengthL), w: fromW + Math.floor(slot / lengthL), runs });
  }
  return { kind: kind.id, fromL, fromW, lengthL, lengthW, height, materials, columns };
}

/**
 * TCOMBAT, PieceKind: the Voxels of a kind of Piece as the rules read them. `stopsShots` says of each PieceMaterial of
 * the parts whether a Voxel of it stops a shot. `voxels` are the Voxels of the kind where they are formed already,
 * e.g. as `getPieceVoxels` returned them; without them they are formed from its parts.
 */
function formPiece(
  kind: PieceKind,
  stopsShots: (material: string) => boolean,
  voxels: PieceVoxels = pieceVoxelsOf(kind),
): PieceForm {
  const { fromL, fromW, lengthL, lengthW } = voxels;
  const slots = lengthL * lengthW;
  const stopping = voxels.materials.map(stopsShots);
  const columns: number[] = [];
  const filled = new Uint8Array(slots);
  const stops = new Uint32Array(slots * COLUMN_WORDS);
  const tops = new Uint8Array(slots);
  let top = 0;
  for (const { column, runs } of voxels.columns) {
    columns.push(column);
    filled[column] = 1;
    for (const [from, to, material] of runs) {
      if (stopping[material] !== true) {
        continue;
      }
      for (let y = from; y < to; y += 1) {
        const place = column * COLUMN_WORDS + (y >> 5);
        stops[place] = ((stops[place] as number) | (1 << (y & 31))) >>> 0;
      }
      tops[column] = Math.max(tops[column] as number, to);
    }
    top = Math.max(top, tops[column] as number);
  }
  return { kind, voxels, fromL, fromW, lengthL, lengthW, columns, filled, stops, tops, top };
}

/** What a rule of a Combat map reads of the kinds of Piece and of the PieceMaterials: each by its identifier. */
export interface PieceKinds {
  /** The kind of Piece with an identifier, or null when the Game build has none. */
  readonly kind: (id: string) => PieceKind | null;
  /** The PieceMaterial with an identifier, or null when the Game build has none. */
  readonly material: (id: string) => PieceMaterial | null;
}

/** The kinds of Piece and the PieceMaterials of a Game build, with the Voxels of each kind. */
export interface PieceCatalog extends PieceKinds {
  /** A number no other catalogue has, by which what is kept for one is told from what is kept for another. */
  readonly serial: number;
  /** TCOMBAT, PieceKind: every PieceKind, in the order of their identifiers. */
  readonly kinds: readonly PieceKind[];
  /** TCOMBAT, PieceMaterial: every PieceMaterial, in their authored order. */
  readonly materials: readonly PieceMaterial[];
  /** The Voxels of a kind of the catalogue, formed once, when they are first asked for. */
  readonly form: (id: string) => PieceForm;
}

let catalogues = 0;

/**
 * TCOMBAT, PieceKind: whether a kind has a Voxel. The one in the middle of a part nearly always belongs to it, so all
 * Voxels of the kind are formed only where no part has its own, e.g. where each is thinner than a Voxel.
 */
function hasVoxel(kind: PieceKind): boolean {
  const middle = ({ from, to }: PiecePart, place: 0 | 1 | 2): number =>
    Math.floor((from[place] + to[place]) / 2) + 0.5;
  return (
    kind.parts.some((part) => inPart(part, middle(part, 0), middle(part, 1), middle(part, 2))) ||
    pieceVoxelsOf(kind).columns.length > 0
  );
}

/**
 * The catalogue of the kinds of Piece and the PieceMaterials given. TCOMBAT, PieceKind: every kind has at least one
 * Voxel, so a kind with none is a defect of the data. `voxelsOf` gives the Voxels of a kind where they are formed
 * already, e.g. as `getPieceVoxels` returns them, so that whoever draws a Piece forms no Voxel again; without it the
 * catalogue forms them from the parts of the kind. Either is done for a kind when its Voxels are first asked for: a
 * Combat map holds few of the kinds, and the largest, e.g. a building of many Tiles, take long to form.
 */
export function pieceCatalogOf(
  kinds: readonly PieceKind[],
  materials: readonly PieceMaterial[],
  voxelsOf: (kind: PieceKind) => PieceVoxels = pieceVoxelsOf,
): PieceCatalog {
  const kindOf = new Map(kinds.map((kind) => [kind.id, kind]));
  const materialOf = new Map(materials.map((material) => [material.id, material]));
  const forms = new Map<string, PieceForm>();
  const form = (id: string): PieceForm => {
    let formed = forms.get(id);
    if (formed === undefined) {
      const kind = must(kindOf.get(id), `kind of Piece ${id}`);
      formed = formPiece(kind, (material) => materialOf.get(material)?.stopsShots === true, voxelsOf(kind));
      forms.set(id, formed);
    }
    return formed;
  };
  catalogues += 1;
  const catalogue: PieceCatalog = {
    serial: catalogues,
    kinds,
    materials,
    kind: (id) => kindOf.get(id) ?? null,
    material: (id) => materialOf.get(id) ?? null,
    form,
  };
  const empty = kinds.filter((kind) => !hasVoxel(kind));
  if (empty.length > 0) {
    throw new EngineDefect(
      `The GDRs of the Game build are defective: ${empty.map((kind) => `PieceKind ${kind.id} has no Voxel`).join('; ')}`,
    );
  }
  return catalogue;
}

const cataloguesOf = new WeakMap<GdrCatalog, PieceCatalog>();

/** The catalogue that was formed of each list of PieceKinds, with the PieceMaterials it was formed with. */
const formedOf = new WeakMap<
  GdrCatalog['pieceKinds'],
  { readonly materials: GdrCatalog['pieceMaterials']; readonly catalogue: PieceCatalog }
>();

/**
 * The catalogue of the kinds of Piece and the PieceMaterials of a Game build: one for each Game build, so that the
 * Voxels of a kind are formed once and what is kept for a ground is found again. VARIANT: a Variant that leaves the
 * Pieces as they are has the same Voxels, but a catalogue with a number of its own, so that what is kept for a ground by
 * its other values is never taken for that of the game.
 */
export function pieceCatalogOfGdrs(gdrs: GdrCatalog): PieceCatalog {
  let catalogue = cataloguesOf.get(gdrs);
  if (catalogue === undefined) {
    const { pieceKinds, pieceMaterials: materials } = gdrs;
    const formed = formedOf.get(pieceKinds);
    if (formed?.materials === materials) {
      catalogues += 1;
      catalogue = { ...formed.catalogue, serial: catalogues };
    } else {
      catalogue = pieceCatalogOf(pieceKinds.map(pieceKindOf), materials.map(pieceMaterialOf));
      formedOf.set(pieceKinds, { materials, catalogue });
    }
    cataloguesOf.set(gdrs, catalogue);
  }
  return catalogue;
}

/**
 * TCOMBAT, PieceKind, `variants`: the PieceMaterial that a Piece of a kind shows in place of one of its parts: the one
 * its variant puts there, and otherwise that one itself. A variant changes how a Piece looks and nothing else.
 */
export function shownMaterial(kind: PieceKind, variant: string | null, material: string): string {
  if (variant === null) {
    return material;
  }
  const look = kind.variants.find((each) => each.id === variant);
  return look?.materials.find(([from]) => from === material)?.[1] ?? material;
}

/** Whether a kind of Piece has a variant with this `id`. */
export const hasVariant = (kind: PieceKind, variant: string): boolean =>
  kind.variants.some((each) => each.id === variant);

/**
 * TCOMBAT, CombatMap, `objects`: how many Tiles a Tile object of a kind fills from west to east and from north to
 * south once it is turned by a number of quarter turns: a kind of 5 by 2 Tiles fills 2 by 5 after one.
 */
export function turnedSize(kind: PieceKind, turns: number): readonly [number, number] {
  const [width, depth] = kind.size ?? [1, 1];
  return turns % 2 === 0 ? [width, depth] : [depth, width];
}

/**
 * TCOMBAT, Pieces: where a Voxel column of a Tile object stands once the Tile object is turned by a number of quarter
 * turns, clockwise as seen from above: the place of the Voxel column at (`l`, `w`) of the frame of its kind, in Voxels
 * toward east and toward south from the north-west corner of the Tiles the turned Tile object fills.
 */
export function turnedPlace(kind: PieceKind, turns: number, l: number, w: number): readonly [number, number] {
  const [width, depth] = kind.size ?? [1, 1];
  const lengthL = width * TILE_VOXELS;
  const lengthW = depth * TILE_VOXELS;
  switch (((turns % 4) + 4) % 4) {
    case 1:
      return [lengthW - 1 - w, l];
    case 2:
      return [lengthL - 1 - l, lengthW - 1 - w];
    case 3:
      return [w, lengthL - 1 - l];
    default:
      return [l, w];
  }
}

/** The place (`l`, `w`) of the frame of a kind whose Voxel column `turnedPlace` puts at (`x`, `y`). */
export function unturnedPlace(
  kind: PieceKind,
  turns: number,
  x: number,
  y: number,
): readonly [number, number] {
  const [width, depth] = kind.size ?? [1, 1];
  const lengthL = width * TILE_VOXELS;
  const lengthW = depth * TILE_VOXELS;
  switch (((turns % 4) + 4) % 4) {
    case 1:
      return [y, lengthW - 1 - x];
    case 2:
      return [lengthL - 1 - x, lengthW - 1 - y];
    case 3:
      return [lengthL - 1 - y, x];
    default:
      return [x, y];
  }
}
