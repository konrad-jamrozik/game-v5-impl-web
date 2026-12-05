/**
 * TCOMBAT, Pieces: the kinds of Piece. Each kind is one row of data that says what it does to movement, to sight, and
 * to cover, so that a new kind adds a row here and changes no rule.
 */

import { must } from '../../../kernel/index.ts';

/** Whether something passes: a Combatant for Movement, a straight line for Sight. */
export type Passage = 'open' | 'blocked';

/** TCOMBAT, Glossary: the protection a Piece gives a Combatant beside it against an attack that crosses the Piece. */
export type Cover = 'none' | 'half' | 'full';

export interface PieceKind {
  readonly id: string;
  /** The term of the Glossary, as the game shows it. */
  readonly name: string;
  /** A Boundary piece stands on a Boundary, and a Tile object on a Tile. */
  readonly standsOn: 'boundary' | 'tile';
  /** Whether a Combatant passes it: across its Boundary, or onto its Tile. */
  readonly movement: Passage;
  /** Whether a Combatant sees and attacks along a straight line that crosses it. */
  readonly sight: Passage;
  readonly cover: Cover;
  /** The character that stands for the Piece in a CombatMap. */
  readonly letter: string;
  /** Whether it stands as high as a Wall; a Piece that does not is `LOW_PIECE_HEIGHT_METRES` high. */
  readonly height: 'full' | 'low';
}

/** TCOMBAT, Glossary: a Tile is 1 metre on a side. */
export const TILE_SIZE_METRES = 1;

/** TCOMBAT, Glossary: a Half-wall and Sandbags are 1 metre high. */
export const LOW_PIECE_HEIGHT_METRES = 1;

/** TCOMBAT, Pieces: the table of the kinds of Piece. A Door is described closed, as it stands on a Combat map. */
export const PIECE_KINDS = [
  {
    id: 'wall',
    name: 'Wall',
    standsOn: 'boundary',
    movement: 'blocked',
    sight: 'blocked',
    cover: 'full',
    letter: 'W',
    height: 'full',
  },
  {
    id: 'wallWithWindow',
    name: 'Wall with window',
    standsOn: 'boundary',
    movement: 'blocked',
    sight: 'open',
    cover: 'half',
    letter: 'N',
    height: 'full',
  },
  {
    id: 'door',
    name: 'Door',
    standsOn: 'boundary',
    movement: 'open',
    sight: 'blocked',
    cover: 'full',
    letter: 'D',
    height: 'full',
  },
  {
    id: 'doorway',
    name: 'Doorway',
    standsOn: 'boundary',
    movement: 'open',
    sight: 'open',
    cover: 'none',
    letter: 'O',
    height: 'full',
  },
  {
    id: 'halfWall',
    name: 'Half-wall',
    standsOn: 'boundary',
    movement: 'blocked',
    sight: 'open',
    cover: 'half',
    letter: 'H',
    height: 'low',
  },
  {
    id: 'sandbags',
    name: 'Sandbags',
    standsOn: 'tile',
    movement: 'blocked',
    sight: 'open',
    cover: 'half',
    letter: 'S',
    height: 'low',
  },
] as const satisfies readonly PieceKind[];

export type PieceKindId = (typeof PIECE_KINDS)[number]['id'];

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
