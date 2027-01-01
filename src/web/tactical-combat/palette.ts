/**
 * CSIM, Drawing of the Pieces: the flat colour of each Starting area and of the floor, and of what the Map view
 * draws of a Tactical combat. The Map view and its legend read the same colours. A Piece has the `color` of each
 * PieceMaterial of its Voxels, which the Game build holds, so none is here. The Starting areas take the colours the
 * game already gives the two sides, Positive and Danger (VIS, Colours).
 */
import type { Side } from '../../engine/index.ts';
import type { ShapeColour } from './blast-effects.ts';
import type { LineLook, ShotMarkTone, TintColour } from './combat-view.ts';
import type { FigureMaterial } from './figure-parts.ts';
import type { EffectColour } from './shot-effects.ts';

export interface MapPalette {
  /** Behind the Combat map: Background. */
  readonly background: string;
  readonly floor: string;
  /** Drawing of the Pieces, Mono colours: every Piece in Mono piece, and the ground of every Tile in Mono ground. */
  readonly mono: { readonly piece: string; readonly ground: string };
  /** The thin lines of the grid of Tiles. */
  readonly grid: string;
  /** CSIM, Glossary: the Side colour of each side. */
  readonly areas: Readonly<Record<Side, string>>;
  /**
   * CSIM, Symbols, Combatant outlines: the outline around the figures of each side: Agents' outline and Enemies'
   * outline, which nothing else on the Map view has.
   */
  readonly figureOutlines: Readonly<Record<Side, string>>;
  /**
   * CSIM, PoV view, Line of fire: a Voxel of an opponent that a shot can reach and one that it cannot, and the same of
   * the own side.
   */
  readonly voxelsOfFire: Readonly<
    Record<'opponentReached' | 'opponentHidden' | 'ownReached' | 'ownHidden', string>
  >;
  /** The stripes on the floor of each Starting area: a grey slightly tinted with the Side colour of its side. */
  readonly startingAreas: Readonly<Record<Side, string>>;
  /** MAPED, Strokes: the highlight of what a Stroke covers: Text. */
  readonly highlight: string;
  /** MAPED, Strokes: the highlight of the Tiles of a Tile object that would not be put: Danger. */
  readonly refused: string;
  /** MAPED, Regions: the outline of the Region marked: Accent. */
  readonly region: string;
  /** MAPED, Checks: the cross on each Tile a failed check is about: Warning. */
  readonly mark: string;
  /**
   * PCAT, Panel, Voxel outlines: the outline of a Voxel that stops a shot, in Accent, and of one that does not, in
   * Beam.
   */
  readonly outlines: { readonly stops: string; readonly passes: string };
  /**
   * SSIM, Fire mode, Marks: the mark where a shot ended: Positive where it hit the target, Text secondary where a Piece
   * stopped it, and Danger where it went past.
   */
  readonly shotMarks: Readonly<Record<ShotMarkTone, string>>;
  /** CSIM, Combatants on the Map view: what the Map view draws of a Tactical combat. */
  readonly combat: {
    /**
     * The colour of what each part of a figure is made of. Its clothes, its vest, and its armor have the colour of
     * the Starting area of its side, the armor in full and the others darker, so that the side reads off the whole
     * figure. The energy parts of a weapon have the colour of its beam. The rest is the same on both sides.
     */
    readonly figure: Readonly<Record<FigureMaterial, string | Readonly<Record<Side, string>>>>;
    /** The ring of the selected Combatant, the line of the Path, and the mark of the Tile a Go to names: Accent. */
    readonly ring: string;
    /** Sight: the shade of the Tiles in sight of a Combatant: Sight. */
    readonly sight: string;
    /**
     * Symbols: a Task symbol is in Warning while the weapon of its Combatant is not lowered and they shoot at no one.
     * Orders by pointer, Blast: each Tile that the Blast of a Use explosive would set burning is tinted in Warning too.
     */
    readonly warning: string;
    /** Blasts on the Map view: the colour by which the legend names a Burning Tile: Accent, as its flames are. */
    readonly burning: string;
    /** Fire: the colour the figure of a target flashes in: white where a hit took only armor, Health flash where health. */
    readonly flash: Readonly<Record<'armor' | 'health', string>>;
    readonly path: string;
    readonly destination: string;
    /** The outline of a Tile: Text. */
    readonly outline: string;
    /** Aim: the faint line from a weapon to its target: Warning. */
    readonly aim: string;
    /**
     * The tints of Tiles: the colour of the Starting area of each side, e.g. for the Tiles of that area; and Positive
     * and Danger for the Tiles that are better and worse to shoot at.
     */
    readonly tints: Readonly<Record<TintColour, string>>;
    /**
     * Sight: the Sight lines, at the height of the shoulders: Text where each has the other in sight, Positive where
     * only the selected Combatant has the other in sight, and Danger where only the other one has it in sight.
     */
    readonly lines: Readonly<Record<LineLook, string>>;
    /** Outlook: the bar along each side of a Tile on which a Piece stands that stops a shot: Positive bright. */
    readonly outlookBar: string;
    /** Fire: the colours the shots of the Quick combat replay have: Muzzle, Tracer, Tracer red, Beam, and Beam fringe. */
    readonly shots: Readonly<Record<EffectColour, string>>;
    /** Fire: the smoke of a muzzle: Text muted. */
    readonly smoke: string;
    /** CSIM, Blasts on the Map view: the colours of an Explosive, of its Blast, and of what the Blast leaves. */
    readonly blast: {
      /**
       * What glows, from the coolest to the hottest: a dark red, a red, Accent, Warning, and a pale yellow; what is
       * hotter than that is white.
       */
      readonly heat: readonly [string, string, string, string, string];
      /** The smoke of a Blast and of flames, from the darkest to the lightest, and the dust a Blast raises. */
      readonly smokeDark: string;
      readonly smokeLight: string;
      readonly dust: string;
      /** The soot on the ragged edge of a broken Piece, and the scorch on the floor. */
      readonly soot: string;
      readonly scorch: string;
      /** What each part of an Explosive, and of the tube a rocket is launched from, is made of. */
      readonly shapes: Readonly<Record<ShapeColour, string>>;
    };
  };
}

export const MAP_PALETTE: MapPalette = {
  background: '#0d0d0b',
  floor: '#3b3a33',
  mono: { piece: '#b4b4b4', ground: '#6e6e6e' },
  grid: '#55524a',
  areas: {
    agents: '#b7c77a',
    enemies: '#ff7f78',
  },
  figureOutlines: {
    agents: '#00e5ff',
    enemies: '#ff2bd0',
  },
  voxelsOfFire: {
    opponentReached: '#5dff3b',
    opponentHidden: '#ffc21a',
    ownReached: '#ff2e4d',
    ownHidden: '#3d8bff',
  },
  startingAreas: {
    agents: '#a3a996',
    enemies: '#b09c99',
  },
  highlight: '#e8e4d8',
  refused: '#ff7f78',
  region: '#ff7a1a',
  mark: '#e3c14b',
  outlines: { stops: '#ff7a1a', passes: '#7fd8f0' },
  shotMarks: { positive: '#b7c77a', secondary: '#b8b3a6', danger: '#ff7f78' },
  combat: {
    figure: {
      cloth: { agents: '#7f8b55', enemies: '#b35954' },
      vest: { agents: '#9ba968', enemies: '#d96c66' },
      armor: { agents: '#b7c77a', enemies: '#ff7f78' },
      gear: '#38362f',
      skin: '#d6a47c',
      hair: '#3a2e25',
      visor: '#1d2428',
      metal: '#b9b6ab',
      furniture: '#6f6c64',
      energy: '#7fd8f0',
      steel: '#e8e4d8',
    },
    ring: '#ff7a1a',
    sight: '#b44dff',
    warning: '#e3c14b',
    burning: '#ff7a1a',
    flash: { armor: '#ffffff', health: '#ff0d00' },
    path: '#ff7a1a',
    destination: '#ff7a1a',
    outline: '#e8e4d8',
    aim: '#e3c14b',
    tints: {
      agents: '#b7c77a',
      enemies: '#ff7f78',
      positive: '#b7c77a',
      danger: '#ff7f78',
    },
    lines: {
      each: '#e8e4d8',
      selectedOnly: '#b7c77a',
      otherOnly: '#ff7f78',
    },
    outlookBar: '#5fe08a',
    shots: {
      muzzle: '#fffaf0',
      tracer: '#ffe9a8',
      tracerRed: '#ff5236',
      beam: '#7fd8f0',
      beamFringe: '#b99cff',
    },
    smoke: '#9c978a',
    blast: {
      heat: ['#3a0a02', '#d93a0a', '#ff7a1a', '#e3c14b', '#fff3c4'],
      smokeDark: '#1c1b19',
      smokeLight: '#b8b4a8',
      dust: '#a8997a',
      soot: '#1b1916',
      scorch: '#12110f',
      shapes: {
        frag: '#2b3026',
        can: '#8a3b22',
        canister: '#b9b6ab',
        rocket: '#5d6157',
        nose: '#b9452a',
        pack: '#6b5f3c',
        tube: '#3d4238',
        shell: '#23272b',
        brace: '#6d757c',
        elerium: '#a6ff5c',
      },
    },
  },
};

/** The red, the green, and the blue of a colour written as `#rrggbb`, each from 0 to 255. */
export function rgbOf(colour: string): readonly [number, number, number] {
  const value = Number.parseInt(colour.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}
