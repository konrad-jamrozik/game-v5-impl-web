/**
 * CSIM2, Symbols: the symbols of the Tasks, of what holds a Combatant back, of the Stances, and of the Exposure, as
 * plain shapes, so that the Map view draws them over the Combatants and the screen draws the same ones in its legend
 * and in the line above the Map view.
 */
import type { Side, Stance, Task, TilePosition, UnnervedKind } from '../../engine/index.ts';
import type { FloorPoint, Segment } from './combat-view.ts';

/** A symbol is drawn in a square box this many units on a side. */
export const SYMBOL_BOX = 24;

export type SymbolId =
  | 'arrow'
  | 'eye'
  | 'arrowBend'
  | 'shield'
  | 'arrowBack'
  | 'headDown'
  | 'magazine'
  | 'snowflake'
  | 'chevronsBack'
  | 'burst'
  | 'sleep'
  | 'question'
  | 'triangle'
  | 'cone'
  | 'eyeClosed'
  | 'line'
  | 'aim'
  | 'spread'
  | 'sights'
  | 'bar'
  | 'bars'
  | 'name'
  | 'goTo'
  | 'flag'
  | 'link'
  | 'person';

/** One symbol: paths in the box, as the `d` of an SVG path. `stroke` is drawn as a line, and `fill` is filled. */
export interface SymbolShape {
  readonly stroke: string;
  readonly fill: string;
}

/** A symbol is stroked with a line this wide, in units of the box, with round ends and joins. */
export const SYMBOL_STROKE = 2.6;

// ---------------------------------------------------------------------------------------------------------------
// The sizes of the marks, in metres, by which the Map view draws them and the Help dialog draws its pictures of them

/**
 * CSIM2, Symbols: a symbol over a Combatant is this many metres on a side and stands this high over the floor, clear
 * of the head of the figure.
 */
export const SYMBOL_SIZE = 0.62;
export const SYMBOL_HEIGHT = 2.35;
/** CSIM2, What each side knows: the mark of a Contact on whose Tile no figure stands for its Combatant is this high. */
export const CONTACT_HEIGHT = 1.1;
/** CSIM2, What each side knows: the figure of a Contact is this opaque. */
export const GHOST_OPACITY = 0.5;
/**
 * CSIM2, Symbols: the strips under a Combatant, in shares of the size of a symbol: how far under its feet the first one
 * starts, how high a thin one and the thicker one of its health are, and how far apart two of them are.
 */
export const STRIP_TOP = 0.14;
export const STRIP_THIN = 0.09;
export const STRIP_THICK = 0.16;
export const STRIP_RIM = 0.035;
/** CSIM2, Symbols, Go to marks: the line of the Path of a Go to is thinner than that of the Path under the pointer. */
export const GO_TO_PATH_WIDTH = 0.05;
/** CSIM2, Symbols, Go to marks: the black outline of each bar of a Go to mark is this wide, in metres. */
export const GO_TO_OUTLINE = 0.035;
/**
 * CSIM2, Symbols, Combatant outlines: how wide the outline around a figure is on the screen at every zoom, and how much
 * wider its black rim reaches, in pixels of the page.
 */
export const FIGURE_OUTLINE_PIXELS = 2.5;
export const FIGURE_OUTLINE_RIM_PIXELS = 1.25;
/**
 * CSIM2, Symbols: a name, in shares of the size of a symbol: how high it is, and how far it stands under the feet of
 * its Combatant, or under the strips where some are drawn.
 */
export const NAME_SHARE = 0.7;
export const NAME_UNDER = 0.21;
export const NAME_UNDER_STRIPS = 0.135;
/** CSIM2, Plans and Jobs: how far apart the lines of text under a Combatant are, in heights of one. */
export const TEXT_LINE = 1.06;
/** Aim: the line from a weapon to the Aim point is this wide, and each of the two lines beside it this wide. */
export const AIM_WIDTH = 0.03;
export const AIM_SPREAD_WIDTH = 0.02;
/**
 * What is faint, e.g. the line of an Aim and the lines of the Spread cone, is this opaque, and what is fainter, e.g. the
 * two lines beside that of an Aim, this opaque.
 */
export const FAINT_OPACITY = 0.5;
export const FAINTER_OPACITY = 0.22;
/**
 * SSIM, Spread and Hit chance, On the Map view, and CSIM2, Spread cone: the faint fill between the two lines beside the
 * line of an Aim, and that of the Spread cone, is this opaque.
 */
export const AIM_FILL_OPACITY = 0.12;
/** CSIM2, Sight, Spread cone: the lines of the cone are this wide. */
export const CONE_WIDTH = 0.035;
/** CSIM2, Orders by pointer, Selection: the inner and the outer radius of the ring of the selected Combatant. */
export const SELECTED_RING = [0.34, 0.46] as const;
/** The inner and the outer radius of the ring of another Combatant of the Selection, and of that of a Contact. */
export const THIN_RING = [0.375, 0.425] as const;

export const SYMBOLS: Readonly<Record<SymbolId, SymbolShape>> = {
  // Advancing, and the Stance Advance: an arrow.
  arrow: { stroke: 'M4 12H20M13.5 5.5L20 12L13.5 18.5', fill: '' },
  // Overwatching: an eye.
  eye: {
    stroke: 'M2.5 12C5.5 7.5 8.5 5.5 12 5.5S18.5 7.5 21.5 12C18.5 16.5 15.5 18.5 12 18.5S5.5 16.5 2.5 12Z',
    fill: 'M12 8.8A3.2 3.2 0 1 0 12 15.2A3.2 3.2 0 1 0 12 8.8Z',
  },
  // Flanking, and the Stance Flank: an arrow that bends round to one side.
  arrowBend: { stroke: 'M5 20V13C5 9.5 7.5 7 11 7H19M14.5 2.5L19 7L14.5 11.5', fill: '' },
  // Holding, and the Stance Hold position: a shield.
  shield: { stroke: 'M12 3.5L19.5 6.5V12C19.5 16.5 16.5 19.5 12 21C7.5 19.5 4.5 16.5 4.5 12V6.5Z', fill: '' },
  // Falling back, and the Stance Fall back: an arrow that points back.
  arrowBack: { stroke: 'M20 12H4M10.5 5.5L4 12L10.5 18.5', fill: '' },
  // Ducking: pressed down onto the ground.
  headDown: { stroke: 'M5 6.5L12 13.5L19 6.5M5 19H19', fill: '' },
  // Reloading: a magazine that goes up into a weapon.
  magazine: { stroke: 'M12 10V3M7.5 7.2L12 2.7L16.5 7.2', fill: 'M7.5 13H16.5V21.8H7.5Z' },
  // Freezing: a snowflake.
  snowflake: { stroke: 'M12 3V21M4.2 7.5L19.8 16.5M19.8 7.5L4.2 16.5', fill: '' },
  // Fleeing: two chevrons that point back.
  chevronsBack: { stroke: 'M12 5.5L5.5 12L12 18.5M19.5 5.5L13 12L19.5 18.5', fill: '' },
  // Firing wildly: shots to every side.
  burst: {
    stroke:
      'M12 2.5V7.5M12 16.5V21.5M2.5 12H7.5M16.5 12H21.5M5.3 5.3L8.8 8.8M15.2 15.2L18.7 18.7M18.7 5.3L15.2 8.8M8.8 15.2L5.3 18.7',
    fill: '',
  },
  // Unconscious: two letters Z, as of one who sleeps.
  sleep: { stroke: 'M4 5.5H13L4 16H13M15 11.5H20.5L15 19H20.5', fill: '' },
  // A Contact of a Combatant that is not Spotted: a question mark.
  question: {
    stroke: 'M7.5 8.5C7.5 5.6 9.5 4 12 4S16.5 5.6 16.5 8.4C16.5 11.4 12 11.6 12 15',
    fill: 'M12 20m-1.7 0a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0',
  },
  // Exposure: a triangle.
  triangle: { stroke: '', fill: 'M12 3L22 20.5H2Z' },
  // CSIM2, Layout, View switches.
  // Line of sight: what lies in front of a Combatant, from the Tile it stands on.
  cone: {
    stroke: 'M4 12L19 4.5A15 15 0 0 1 19 19.5Z',
    fill: 'M4 12m-2.4 0a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0',
  },
  // Show all, while all is shown and a press hides it: an eye that is struck out.
  eyeClosed: {
    stroke:
      'M2.5 12C5.5 7.5 8.5 5.5 12 5.5S18.5 7.5 21.5 12C18.5 16.5 15.5 18.5 12 18.5S5.5 16.5 2.5 12ZM4.5 20.5L19.5 3.5',
    fill: '',
  },
  // Health bars: a bar that is partly filled.
  bar: { stroke: 'M3 9H21V15H3Z', fill: 'M3 9H13V15H3Z' },
  // Strain bars: thin bars, one under the other.
  bars: { stroke: '', fill: 'M3 4.5H18V8H3ZM3 10.2H13V13.8H3ZM3 16H21V19.5H3Z' },
  // Names: a letter over a line.
  name: { stroke: 'M7 16L12 4L17 16M9 11.5H15M4 20.5H20', fill: '' },
  // Combatant outlines: the outline of a person.
  person: {
    stroke:
      'M12 6.8m-3.8 0a3.8 3.8 0 1 0 7.6 0a3.8 3.8 0 1 0 -7.6 0M4.5 21V18.5C4.5 15.8 6.4 14.2 9 14.2H15C17.6 14.2 19.5 15.8 19.5 18.5V21Z',
    fill: '',
  },
  // Go to marks: a Path that bends on its way to a Tile, which is marked.
  goTo: { stroke: 'M3 20.5H9L13 13M10.5 3H21V13H10.5Z', fill: '' },
  // Jobs: a flag, for what each Combatant is told to do.
  flag: { stroke: 'M6 21.5V3.5H19L15 8.5L19 13.5H6', fill: '' },
  // Fire teams: three Combatants and the lines from two of them to the third.
  link: {
    stroke: 'M12 6L5 18M12 6L19 18',
    fill: 'M12 5.5m-3.2 0a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0M5 18.5m-2.6 0a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0M19 18.5m-2.6 0a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0',
  },
  // Aim lines: the sight of a weapon, a ring with four marks.
  aim: {
    stroke: 'M12 12m-6 0a6 6 0 1 0 12 0a6 6 0 1 0 -12 0M12 2V8M12 16V22M2 12H8M16 12H22',
    fill: '',
  },
  // Spread cone: two lines that open from a weapon, with dashed lines at half of their angle between them.
  spread: {
    stroke:
      'M3 12L21 4.5M3 12L21 19.5M11.1 10.4L14.7 9.7M17.4 9.2L21 8.5M11.1 13.6L14.7 14.3M17.4 14.8L21 15.5',
    fill: 'M3 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
  },
  // PoV: a view with the circle of a Spread in it.
  sights: { stroke: 'M2.5 4.5H21.5V19.5H2.5ZM12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0', fill: '' },
  // Sight lines: a line between two Combatants.
  line: {
    stroke: 'M6.5 17.5L17.5 6.5',
    fill: 'M5 19m-3 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M19 5m-3 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
  },
};

/** CSIM2, Symbols: the symbol of each Task. */
export const TASK_SYMBOLS: Readonly<Record<Task, SymbolId>> = {
  advancing: 'arrow',
  overwatching: 'eye',
  flanking: 'arrowBend',
  holding: 'shield',
  fallingBack: 'arrowBack',
};

/**
 * CSIM2, Symbols: the symbol of Advance is that of Advancing, the symbol of Flank that of Flanking, the symbol of Hold
 * position that of Holding, and the symbol of Fall back that of Falling back.
 */
export const STANCE_SYMBOLS: Readonly<Record<Stance, SymbolId>> = {
  advance: TASK_SYMBOLS.advancing,
  flank: TASK_SYMBOLS.flanking,
  holdPosition: TASK_SYMBOLS.holding,
  fallBack: TASK_SYMBOLS.fallingBack,
};

/** CSIM2, Symbols: what stands in place of the symbol of its Task over a Combatant that is held back. */
export type HeldBack = 'ducking' | 'reloading' | UnnervedKind | 'unconscious';

/** CSIM2, Symbols: the symbol of each way in which a Combatant is held back. */
export const HELD_BACK_SYMBOLS: Readonly<Record<HeldBack, SymbolId>> = {
  ducking: 'headDown',
  reloading: 'magazine',
  freezing: 'snowflake',
  fleeing: 'chevronsBack',
  firingWildly: 'burst',
  unconscious: 'sleep',
};

/** CSIM2, Symbols: the severity of an Exposure counts what it would take in this many Time Units. */
export const EXPOSURE_TIME = 20;

/**
 * CSIM2, Symbols: the severity of the Exposure of a Combatant, in percent: the share of its current health that the
 * Exposure would take in 20 Time Units, at most 100%. Both are given in hundredths.
 */
export function exposureSeverity(exposureHundredths: number, healthHundredths: number): number {
  if (exposureHundredths <= 0) {
    return 0;
  }
  if (healthHundredths <= 0) {
    return 100;
  }
  return Math.min(100, (exposureHundredths * EXPOSURE_TIME * 100) / healthHundredths);
}

/** CSIM2, Symbols: the opacity of the triangle runs from 40% at a severity of 0% to 100% at a severity of 100%. */
export function exposureOpacity(severity: number): number {
  return 0.4 + 0.6 * (Math.min(100, Math.max(0, severity)) / 100);
}

/** VIS, Danger scale: its stops, as the colours of the tokens Text, Warning, Accent text, Danger, and Danger deep. */
const DANGER_SCALE: readonly (readonly [number, readonly [number, number, number]])[] = [
  [0, [0xe8, 0xe4, 0xd8]],
  [25, [0xe3, 0xc1, 0x4b]],
  [50, [0xff, 0x8a, 0x33]],
  [75, [0xff, 0x7f, 0x78]],
  [100, [0xa3, 0x27, 0x1f]],
];

/**
 * VIS, Danger scale: the colour of a severity from 0% to 100% as `#rrggbb`, mixing the two neighbouring stops in sRGB
 * in proportion, for the Map view, which is given no token of the page.
 */
export function dangerScaleHex(severity: number, neutral?: readonly [number, number, number]): string {
  const at = Math.min(100, Math.max(0, severity));
  // Its 0% stop is the neutral end: Text, unless a use says otherwise.
  const stops = neutral === undefined ? DANGER_SCALE : [[0, neutral] as const, ...DANGER_SCALE.slice(1)];
  let below = stops[0] as (typeof DANGER_SCALE)[number];
  let above = below;
  for (const stop of stops) {
    above = stop;
    if (stop[0] >= at) {
      break;
    }
    below = stop;
  }
  const share = above[0] === below[0] ? 0 : (at - below[0]) / (above[0] - below[0]);
  return `#${[0, 1, 2]
    .map((part) =>
      Math.round(
        (below[1][part] as number) + ((above[1][part] as number) - (below[1][part] as number)) * share,
      )
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/**
 * CSIM2, Symbols: the colour of a Task symbol: Text while the weapon of its Combatant is lowered, Warning while it is
 * raised and the Combatant shoots at no one, and Accent while the Combatant shoots. The symbol that stands in its place
 * is in Warning while its Combatant is Ducking or reloads, in Danger while it is Unnerved, and in Text while it is
 * Unconscious.
 */
export type SymbolColour = 'text' | 'warning' | 'accent' | 'danger';

/** VIS, Colours: Positive, the neutral end of the Danger scale of a Health bar. */
const POSITIVE: readonly [number, number, number] = [0xb7, 0xc7, 0x7a];

/**
 * CSIM2, Symbols, Health bars: the colour of a Health bar by the share that current health is of effective max
 * health, from 0 to 1: that of the share it falls short of on the Danger scale, with Positive as the neutral end.
 */
export function healthBarHex(share: number): string {
  return dangerScaleHex((1 - Math.min(1, Math.max(0, share))) * 100, POSITIVE);
}

/** CSIM2, Symbols, Health bars: how full the Health bar of a Combatant is, each from 0 to 1. */
export interface HealthBar {
  /** The share that its current health is of its `health`. */
  readonly health: number;
  /** The share that its current armor is of its effective armor; null for a Combatant that has none. */
  readonly armor: number | null;
}

/** CSIM2: the colour of a strip: Beam, Text, Warning, Accent, or Danger. */
export type StripColour = SymbolColour | 'beam';

/** CSIM2: one thin strip under the feet of a Combatant, i.e. a Strain bar. */
export interface FigureStrip {
  /** How full it is, from 0 to 1. */
  readonly share: number;
  readonly colour: StripColour;
}

/** CSIM2, Symbols: what stands over the head of one Combatant on the Map view, and under its feet. */
export interface FigureSymbols {
  /** Where the Combatant stands on the floor. */
  readonly at: FloorPoint;
  /** The symbol of its Task, or the one that stands in its place; null while Task symbols are off. */
  readonly task: SymbolId | null;
  /** The colour of that symbol, by what it does with its weapon, or by what holds it back. */
  readonly colour: SymbolColour;
  /** The severity of its Exposure, in percent; null while Exposure symbols are off or its Exposure is 0. */
  readonly severity: number | null;
  /** Its Health bar; null while Health bars are off. */
  readonly health: HealthBar | null;
  /**
   * How much of the time of a Phase it has left, from 0 to 1, which has a bar under its Health bar in a Turn-based
   * Tactical combat; null in any other, and while Health bars are off.
   */
  readonly timeLeft: number | null;
  /** Its Strain bars, from the top down, under its Health bar; none while Strain bars are off. */
  readonly strain: readonly FigureStrip[];
}

/**
 * CSIM2, What each side knows: the mark of the Contact that one side has of a Combatant of the other that is not
 * Spotted: a question mark over the Tile on which the side takes it to stand.
 */
export interface ContactMark {
  /** The side of the Combatant, in whose Side colour the mark is. */
  readonly side: Side;
  /** The middle of the Tile of the Contact. */
  readonly at: FloorPoint;
  /** Whether a figure stands there for the Combatant, so that the mark stands over its head. */
  readonly figure: boolean;
  /** Where the Combatant really is, to which a dashed line leads; null where that is not told. */
  readonly really: FloorPoint | null;
}

/** CSIM2, Symbols, and Log lines: what stands under and around one Combatant on the Map view. */
export interface FigureLabel {
  /** Where the Combatant stands on the floor. */
  readonly at: FloorPoint;
  /** Its name, which stands under it; null where no name is shown. */
  readonly name: string | null;
  /** Whether the pulsing frame stands around it: the pressed line of the Tactical log names it. */
  readonly framed: boolean;
  /**
   * PCAT, Panel, Show, All kinds: whether the name is one on the floor, e.g. that of a kind of Piece in front of it:
   * it lies around its point and is as large as the floor has it, so that it grows and shrinks with the zoom.
   */
  readonly onFloor?: boolean;
}

/** CSIM2, Symbols, Go to marks: where one Combatant goes, on the floor. */
export interface GoToMark {
  readonly side: Side;
  /** The Tile it goes to; null where that Tile is marked in Accent as that of the selected Combatant. */
  readonly tile: TilePosition | null;
  /** The Path to that Tile, as a line; empty unless the Paths are shown. */
  readonly path: readonly Segment[];
  /** The Tile on which it waits for the others of its Plan before it goes on; null where it waits for nobody. */
  readonly waits: TilePosition | null;
}
