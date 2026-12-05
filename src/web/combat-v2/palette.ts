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
  /** CSIM2, Combatants on the Map view and Tactical rounds: what the Map view draws of a Tactical combat. */
  readonly combat: {
    /** The head of a figure and the bar that points along its Facing: Text. Its body has the colour of its side. */
    readonly head: string;
    readonly bar: string;
    /** The ring of the selected Combatant, and the line of the Path: Accent. */
    readonly ring: string;
    readonly path: string;
    /** The tint of each Tile on which a Move can end. */
    readonly reach: string;
    /** The line to each Combatant of the other side in Line of sight: Warning. */
    readonly sight: string;
    /** The wedge of a Cone: Text. */
    readonly cone: string;
    /** The bar along each side of a Tile that has cover. */
    readonly cover: string;
    /** Fallen: the body of a Combatant that is not Able to fight, the colour of its side darkened, and its head. */
    readonly fallen: Readonly<Record<Side, string>>;
    readonly fallenHead: string;
    /** Aiming: the line of a shot that hit: Accent; and of one that missed: Text, drawn thin and pale. */
    readonly hit: string;
    readonly miss: string;
  };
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
  combat: {
    head: '#e8e4d8',
    bar: '#e8e4d8',
    ring: '#ff7a1a',
    path: '#ff7a1a',
    reach: '#8fb8d6',
    sight: '#e3c14b',
    cone: '#e8e4d8',
    cover: '#5fe08a',
    fallen: { agents: '#525a37', enemies: '#733a37' },
    fallenHead: '#6b6960',
    hit: '#ff7a1a',
    miss: '#e8e4d8',
  },
};
