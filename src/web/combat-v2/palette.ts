/**
 * CSIM2, Drawing of the Pieces: the one flat colour of each kind of Piece, of each Starting area, and of the floor.
 * The Map view and its legend read the same colours. The panel of a Door is Accent, and the Starting areas take the
 * colours the game already gives the two sides, Positive and Danger (VIS, Colours).
 */
import type { PieceKindId, Side } from '../../engine/index.ts';

export interface MapPalette {
  /** Behind the Combat map: Background. */
  readonly background: string;
  readonly floor: string;
  /** The thin lines of the grid of Tiles. */
  readonly grid: string;
  readonly pieces: Readonly<Record<PieceKindId, string>>;
  /** The tint on the floor of each Starting area. */
  readonly areas: Readonly<Record<Side, string>>;
  /** MAPED, Strokes: the highlight of what a Stroke covers: Text. */
  readonly highlight: string;
  /** MAPED, Checks: the cross on each Tile a failed check is about: Warning. */
  readonly mark: string;
}

export const MAP_PALETTE: MapPalette = {
  background: '#0d0d0b',
  floor: '#3b3a33',
  grid: '#55524a',
  pieces: {
    wall: '#d8d2c2',
    wallWithWindow: '#8fb8d6',
    door: '#ff7a1a',
    doorway: '#5cc8b4',
    halfWall: '#9c978a',
    sandbags: '#c9a24a',
  },
  areas: {
    agents: '#b7c77a',
    enemies: '#ff7f78',
  },
  highlight: '#e8e4d8',
  mark: '#e3c14b',
};
