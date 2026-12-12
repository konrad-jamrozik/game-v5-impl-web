/**
 * TCOMBAT, Blasts: an Explosive as a Tactical combat reads it, and what a state holds of what Explosives do: the
 * broken Voxel columns of its Pieces, its Burning Tiles, and each Explosive under way. A place is in Voxels, as
 * `bodies.ts` gives it, each time is a whole number of Ticks, and each radius is in hundredths of a Tile.
 */
import {
  BLAST_LOOKS,
  DELIVERIES,
  type BlastLook,
  type Delivery,
  type ExplosiveGdr,
} from '../../../gdr/index.ts';
import type { VoxelPoint } from './bodies.ts';
import type { EdgePiece, EdgePosition, Layout, TileObject, TilePosition } from './map.ts';
import { hasVariant, type PieceCatalog, type PieceForm } from './pieces.ts';

export { BLAST_LOOKS, DELIVERIES, type BlastLook, type Delivery };

/** TCOMBAT, Explosive: one Explosive, as a state holds it. */
export interface Explosive {
  readonly id: string;
  /** The display name, e.g. "Frag grenade". No rule reads it. */
  readonly name: string;
  readonly delivery: Delivery;
  /** The greatest distance, in Tiles, of the Tile it is sent to; null exactly when `delivery` is `set`. */
  readonly range: number | null;
  /** How long its Release lasts. */
  readonly releaseTime: number;
  /** The time it flies for each Tile of the distance flown; null exactly when `delivery` is `set`. */
  readonly flightTime: number | null;
  /** The time from the end of its flight to its Blast. */
  readonly fuse: number;
  /** The distance within which its Blast breaks Voxel columns, in hundredths of a Tile. */
  readonly breachRadius: number;
  /** The distance within which its Blast harms Combatants, in hundredths of a Tile. */
  readonly blastRadius: number;
  /** The damage outcome of its Blast for a Combatant at the Blast point that it reaches whole. */
  readonly damage: number;
  /** TSTRAIN, Stun: the Stun of its Blast for such a Combatant; null for one whose Blast stuns nobody. */
  readonly stun: number | null;
  /** TSTRAIN, Load: what it weighs, in hundredths of a kilogram. */
  readonly weight: number;
  /** The distance within which its Blast leaves flames, in hundredths of a Tile; null for one that leaves none. */
  readonly burnRadius: number | null;
  /** How long those Tiles burn; null exactly when `burnRadius` is. */
  readonly burnTime: number | null;
  /** How its flight and its Blast look and sound. No rule reads it. */
  readonly blast: BlastLook;
}

/** The Explosive of an Explosive GDR, as a state holds it. */
export function explosiveOf(gdr: ExplosiveGdr): Explosive {
  return {
    id: gdr.id,
    name: gdr.name,
    delivery: gdr.delivery,
    range: gdr.range,
    releaseTime: gdr.releaseTime,
    flightTime: gdr.flightTime,
    fuse: gdr.fuse,
    breachRadius: gdr.breachRadius,
    blastRadius: gdr.blastRadius,
    damage: gdr.damage,
    stun: gdr.stun,
    weight: gdr.weight,
    burnRadius: gdr.burnRadius,
    burnTime: gdr.burnTime,
    blast: gdr.blast,
  };
}

/** TCOMBAT, Combatants, Explosives: a Combatant carries at most this many of each Explosive. */
export const EXPLOSIVES_CARRIED_MAX = 9;

/**
 * TCOMBAT, Pieces, Voxel columns: the broken Voxel columns of one Piece: of the Edge piece on an Edge, or of the Tile
 * object whose north-west Tile is given, each in ascending order. A Voxel column is named by its number in the frame
 * of the kind of the Piece, as `PieceVoxels` of `pieces.ts` numbers them, and those of a Tile object are counted
 * before it is turned. Every kind of Edge piece has the one frame, so a Voxel column of a Door keeps its number once
 * the Door is an Open Door. A Piece of which no Voxel column stands is on the Combat map no more.
 */
export type BrokenPiece =
  | { readonly edge: EdgePosition; readonly columns: readonly number[] }
  | { readonly tile: TilePosition; readonly columns: readonly number[] };

/** Whether every Voxel column of a kind is among the broken ones given, so that nothing of a Piece of it stands. */
export function nothingStands(form: PieceForm, broken: readonly number[]): boolean {
  if (broken.length < form.columns.length) {
    return false;
  }
  const gone = new Set(broken);
  return form.columns.every((column) => gone.has(column));
}

/**
 * TCOMBAT, Blast, Breaking: whether a Piece of a kind falls, i.e. more than half of its Voxel columns are among the
 * broken ones given.
 */
export function fallsWith(form: PieceForm, broken: readonly number[]): boolean {
  const gone = new Set(broken);
  let count = 0;
  for (const column of form.columns) {
    if (gone.has(column)) {
      count += 1;
    }
  }
  return 2 * count > form.columns.length;
}

/** TCOMBAT, Burning Tiles: one Burning Tile: it burns from the time `since` until just before the time `until`. */
export interface BurningTile {
  readonly tile: TilePosition;
  readonly since: number;
  readonly until: number;
}

/** TCOMBAT, Release: an Explosive under way, which nothing moves, stops, or sets off sooner. */
export interface ExplosiveUnderWay {
  /** The identifier of the Explosive. */
  readonly explosive: string;
  /** The Combatant that sent it, by its id. */
  readonly by: string;
  /** The Tile it was sent to. */
  readonly tile: TilePosition;
  /** The middle of the Weapon voxel it left. */
  readonly from: VoxelPoint;
  /** TCOMBAT, Glossary: its Blast point. */
  readonly point: VoxelPoint;
  /**
   * The Tile of the Blast point: the Tile over which that point lies, or, for a point on an Edge or on a Tile object,
   * the Tile over which the Explosive came to it. Its flames start there.
   */
  readonly over: TilePosition;
  /** The time at which its Release took effect, and the time at which it bursts. */
  readonly released: number;
  readonly bursts: number;
}

/** The place of an Edge among the Edge pieces of a layout that run its way. */
const edgePlace = (layout: Layout, edge: EdgePosition): number =>
  edge.line === 'north' ? edge.y * layout.width + edge.x : edge.y * (layout.width + 1) + edge.x;

/**
 * TCOMBAT, Step, Doors: a Door as an Open Door: a Piece of the kind that the kind of the Door opens as, which keeps
 * its variant where that kind has one with the same `id`. Null for a Piece that is no Door.
 */
export function openedDoor(piece: EdgePiece, pieces: PieceCatalog): EdgePiece | null {
  const opened = piece.kind.opensAs === null ? null : pieces.kind(piece.kind.opensAs);
  if (opened === null) {
    return null;
  }
  return {
    kind: opened,
    variant: piece.variant !== null && hasVariant(opened, piece.variant) ? piece.variant : null,
    open: true,
  };
}

/**
 * TCOMBAT, Pieces: the Pieces of a Combat map as they stand: every Open Door as a Piece of the kind its Door opens as,
 * which it is in every rule, and without each Piece of which no Voxel column stands. `layout` holds the Pieces as the
 * Combat map has them.
 */
export function standingLayout(
  layout: Layout,
  openDoors: readonly EdgePosition[],
  broken: readonly BrokenPiece[],
  pieces: PieceCatalog,
): Layout {
  if (openDoors.length === 0 && broken.length === 0) {
    return layout;
  }
  const northEdges = layout.northEdges.slice();
  const westEdges = layout.westEdges.slice();
  const edgesOf = (edge: EdgePosition): (EdgePiece | null)[] =>
    edge.line === 'north' ? northEdges : westEdges;
  for (const edge of openDoors) {
    const place = edgePlace(layout, edge);
    const piece = edgesOf(edge)[place] ?? null;
    const opened = piece === null ? null : openedDoor(piece, pieces);
    if (opened !== null) {
      edgesOf(edge)[place] = opened;
    }
  }
  const gone = new Set<TileObject>();
  for (const entry of broken) {
    if ('edge' in entry) {
      const place = edgePlace(layout, entry.edge);
      const piece = edgesOf(entry.edge)[place] ?? null;
      if (piece !== null && nothingStands(pieces.form(piece.kind.id), entry.columns)) {
        edgesOf(entry.edge)[place] = null;
      }
    } else {
      const object = layout.objects.find((each) => each.x === entry.tile.x && each.y === entry.tile.y);
      if (object !== undefined && nothingStands(pieces.form(object.kind.id), entry.columns)) {
        gone.add(object);
      }
    }
  }
  if (gone.size === 0) {
    return { ...layout, northEdges, westEdges };
  }
  const objects = layout.objects.filter((object) => !gone.has(object));
  const objectOn = new Int32Array(layout.objectOn.length).fill(-1);
  objects.forEach((object, place) => {
    for (let y = object.y; y < object.y + object.depth; y += 1) {
      for (let x = object.x; x < object.x + object.width; x += 1) {
        objectOn[y * layout.width + x] = place;
      }
    }
  });
  return { ...layout, northEdges, westEdges, objects, objectOn };
}

/** The broken Voxel columns of the Piece on an Edge or of the Tile object whose north-west Tile is given; none where none. */
export function brokenColumnsOf(
  broken: readonly BrokenPiece[],
  where: { readonly edge: EdgePosition } | { readonly tile: TilePosition },
): readonly number[] {
  for (const entry of broken) {
    if ('edge' in entry && 'edge' in where) {
      if (
        entry.edge.line === where.edge.line &&
        entry.edge.x === where.edge.x &&
        entry.edge.y === where.edge.y
      ) {
        return entry.columns;
      }
    } else if ('tile' in entry && 'tile' in where) {
      if (entry.tile.x === where.tile.x && entry.tile.y === where.tile.y) {
        return entry.columns;
      }
    }
  }
  return [];
}

/** The texts of `brokenKey`, by the list: a list of broken Voxel columns is never changed once it is made. */
const brokenKeys = new WeakMap<readonly BrokenPiece[], string>();

/** The broken Voxel columns of a state as one text, by which two grounds are told apart. */
export function brokenKey(broken: readonly BrokenPiece[]): string {
  let key = brokenKeys.get(broken);
  if (key === undefined) {
    key = broken
      .map((piece) =>
        'edge' in piece
          ? `${piece.edge.line}${piece.edge.x},${piece.edge.y}:${piece.columns.join('.')}`
          : `t${piece.tile.x},${piece.tile.y}:${piece.columns.join('.')}`,
      )
      .join(';');
    brokenKeys.set(broken, key);
  }
  return key;
}
