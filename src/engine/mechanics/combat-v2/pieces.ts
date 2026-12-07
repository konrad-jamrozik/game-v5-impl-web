/**
 * TCOMBAT, Pieces: the kinds of Piece. Each kind is one row of data that says what it does to movement, to sight, and
 * to a shot, so that a new kind adds a row here and changes no rule.
 */

import { must } from '../../../kernel/index.ts';

/** Whether something passes: a Combatant for Movement, a straight line for Sight. */
export type Passage = 'open' | 'blocked';

/**
 * TCOMBAT, Pieces, Height: how high a Piece stands, in Voxels, which is how high it stops a shot: `full` for a Piece
 * that stops a shot at any height, and `none` for one that stops none.
 */
export type PieceHeight = number | 'full' | 'none';

export interface PieceKind {
  readonly id: string;
  /** The term of the Glossary, as the game shows it. */
  readonly name: string;
  /** An Edge piece stands on an Edge, and a Tile object on a Tile. */
  readonly standsOn: 'edge' | 'tile';
  /** Whether a Combatant passes it: across its Edge, or onto its Tile. */
  readonly movement: Passage;
  /** Whether a Line of sight crosses it. */
  readonly sight: Passage;
  /** TCOMBAT, Pieces, Height. */
  readonly stops: PieceHeight;
  /** The character that stands for the Piece in a CombatMap. */
  readonly letter: string;
  /** How the Map view draws it: as high as a Wall, or low, i.e. as high as its Height. No rule reads it. */
  readonly height: 'full' | 'low';
}

/** TCOMBAT, Glossary: a Tile is 1 metre on a side. */
export const TILE_SIZE_METRES = 1;

/** TCOMBAT, Pieces: the table of the kinds of Piece. A Door is described closed, as it stands on a Combat map. */
export const PIECE_KINDS = [
  {
    id: 'wall',
    name: 'Wall',
    standsOn: 'edge',
    movement: 'blocked',
    sight: 'blocked',
    stops: 'full',
    letter: 'W',
    height: 'full',
  },
  {
    id: 'wallWithWindow',
    name: 'Wall with window',
    standsOn: 'edge',
    movement: 'blocked',
    sight: 'open',
    stops: 11,
    letter: 'N',
    height: 'full',
  },
  {
    id: 'door',
    name: 'Door',
    standsOn: 'edge',
    movement: 'open',
    sight: 'blocked',
    stops: 'full',
    letter: 'D',
    height: 'full',
  },
  {
    id: 'doorway',
    name: 'Doorway',
    standsOn: 'edge',
    movement: 'open',
    sight: 'open',
    stops: 'none',
    letter: 'O',
    height: 'full',
  },
  {
    id: 'halfWall',
    name: 'Half-wall',
    standsOn: 'edge',
    movement: 'blocked',
    sight: 'open',
    stops: 11,
    letter: 'H',
    height: 'low',
  },
  {
    id: 'sandbags',
    name: 'Sandbags',
    standsOn: 'tile',
    movement: 'blocked',
    sight: 'open',
    stops: 7,
    letter: 'S',
    height: 'low',
  },
] as const satisfies readonly PieceKind[];

export type PieceKindId = (typeof PIECE_KINDS)[number]['id'];

/** The Height of a Piece as one number of Voxels: `FULL_HEIGHT` for Full, and 0 for None and for no Piece. */
export const FULL_HEIGHT = 255;

/** The Height of a Piece, or of none, as one number of Voxels; see `FULL_HEIGHT`. */
export const stopsBelow = (piece: Pick<PieceKind, 'stops'> | null | undefined): number =>
  piece === null || piece === undefined || piece.stops === 'none'
    ? 0
    : piece.stops === 'full'
      ? FULL_HEIGHT
      : piece.stops;

/** The Height that a number of Voxels of `stopsBelow` stands for. */
export const pieceHeightOf = (voxels: number): PieceHeight =>
  voxels <= 0 ? 'none' : voxels >= FULL_HEIGHT ? 'full' : voxels;

/**
 * TCOMBAT, Pieces, Voxel columns: an Edge piece is 7 Voxel columns side by side along its Edge, and a Tile object 49
 * of them, 7 rows of 7 on its Tile.
 */
export const EDGE_COLUMNS = 7;
export const TILE_COLUMNS = 49;

/** TCOMBAT, Pieces, Voxel columns: how many Voxel columns a Piece is made of: none where its Height is None. */
export const voxelColumnsOf = (piece: Pick<PieceKind, 'standsOn' | 'stops'> | null): number =>
  piece === null || piece.stops === 'none' ? 0 : piece.standsOn === 'edge' ? EDGE_COLUMNS : TILE_COLUMNS;

const BY_LETTER: ReadonlyMap<string, PieceKind> = new Map(PIECE_KINDS.map((kind) => [kind.letter, kind]));

/** The kind of Piece a Letter stands for among those that stand on `standsOn`, or null when it stands for none. */
export function pieceKindOfLetter(letter: string, standsOn: PieceKind['standsOn']): PieceKind | null {
  const kind = BY_LETTER.get(letter);
  return kind !== undefined && kind.standsOn === standsOn ? kind : null;
}

/** The kind of Piece with this identifier. */
export function pieceKind(id: PieceKindId): PieceKind {
  return must(
    PIECE_KINDS.find((kind) => kind.id === id),
    `kind of Piece ${id}`,
  );
}
