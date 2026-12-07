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
import {
  edgePieceOn,
  withEdgePiece,
  withEmptyTile,
  type CombatMap,
  type EdgePosition,
  type TilePosition,
} from './map.ts';
import { EDGE_COLUMNS, TILE_COLUMNS } from './pieces.ts';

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
    burnRadius: gdr.burnRadius,
    burnTime: gdr.burnTime,
    blast: gdr.blast,
  };
}

/** TCOMBAT, Combatants, Explosives: a Combatant carries at most this many of each Explosive. */
export const EXPLOSIVES_CARRIED_MAX = 9;

/**
 * TCOMBAT, Pieces, Voxel columns: the broken Voxel columns of one Piece: of the Edge piece on an Edge, or of the Tile
 * object on a Tile, each in ascending order. A Voxel column of an Edge piece is named by its place along the Edge,
 * from 0 at its west end or its north end, and one of a Tile object by 7 × its row from the north + its place from
 * the west. A Piece of which every Voxel column is listed is on the Combat map no more.
 */
export type BrokenPiece =
  | { readonly edge: EdgePosition; readonly columns: readonly number[] }
  | { readonly tile: TilePosition; readonly columns: readonly number[] };

/** How many Voxel columns the Piece of an entry has, by where it stands. */
export const columnsOfBroken = (piece: BrokenPiece): number =>
  'edge' in piece ? EDGE_COLUMNS : TILE_COLUMNS;

/** TCOMBAT, Blast, Breaking: whether no Voxel column of the Piece of an entry stands, so that the Piece is gone. */
export const isGone = (piece: BrokenPiece): boolean => piece.columns.length >= columnsOfBroken(piece);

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

/**
 * TCOMBAT, Pieces: the Combat map as it stands: without each Piece of which no Voxel column stands, and with every
 * Open Door as a Doorway, as which it acts in every rule.
 */
export function standingMap(
  map: CombatMap,
  openDoors: readonly EdgePosition[],
  broken: readonly BrokenPiece[],
): CombatMap {
  let standing = map;
  for (const piece of broken) {
    if (!isGone(piece)) {
      continue;
    }
    standing =
      'edge' in piece ? withEdgePiece(standing, piece.edge, null) : withEmptyTile(standing, piece.tile);
  }
  for (const edge of openDoors) {
    // A Door that burned through or fell is no Door any more, so it is no Open Door either.
    if (edgePieceOn(standing, edge)?.id === 'door') {
      standing = withEdgePiece(standing, edge, 'doorway');
    }
  }
  return standing;
}

/** The broken Voxel columns of a state as one text, by which two grounds are told apart. */
export function brokenKey(broken: readonly BrokenPiece[]): string {
  return broken
    .map((piece) =>
      'edge' in piece
        ? `${piece.edge.line}${piece.edge.x},${piece.edge.y}:${piece.columns.join('.')}`
        : `t${piece.tile.x},${piece.tile.y}:${piece.columns.join('.')}`,
    )
    .join(';');
}
