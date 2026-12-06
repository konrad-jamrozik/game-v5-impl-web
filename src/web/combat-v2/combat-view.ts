/**
 * CSIM2, Combatants on the Map view: what the Map view draws of a Tactical combat, as plain values that say where each
 * figure stands and what it does, so that the scene in `map-scene.ts` draws them without knowing a rule and they are
 * decided and tested without a browser. Nothing here reads the state of a Tactical combat: whoever shows one says how
 * far a weapon is raised, how far a figure has fallen, which Tiles are tinted, and which shots were fired.
 *
 * East is +x, south is +z, and up is +y, in metres, as in `map-model.ts`. A Tile is 1 metre on a side, and the Tile
 * (x, y) has its centre at (x + 0.5, y + 0.5) on the floor.
 */
import {
  facingStep,
  type Cover,
  type Direction,
  type Facing,
  type Side,
  type TilePosition,
} from '../../engine/index.ts';
import type { ShotKind } from '../combat-replay.ts';
import type { FigureBuild } from './figure-parts.ts';
import { muzzlePoint } from './figure-rig.ts';
import type { ShotEffect } from './shot-effects.ts';
import type { FigureLabel, FigureSymbols, GoToMark } from './symbols.ts';

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const lerp = (from: number, to: number, share: number): number => from + (to - from) * share;

// ---------------------------------------------------------------------------------------------------------------
// Points

/** A point of the floor, in metres. */
export interface FloorPoint {
  readonly x: number;
  readonly z: number;
}

/** A point above the floor, in metres. */
export interface ScenePoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** The centre of a Tile on the floor; a place between two Tiles, given in fractions of a Tile, has its own. */
export const centreOf = (tile: TilePosition): FloorPoint => ({ x: tile.x + 0.5, z: tile.y + 0.5 });

/**
 * The angle of a Facing around the upright axis: a solid whose length lies along +z, turned by it, points along the
 * Facing. Zero points south, and a quarter turn points east.
 */
export function facingTurn(facing: Facing): number {
  const step = facingStep(facing);
  return Math.atan2(step.x, step.y);
}

/** The angle the shorter way round from one angle around the upright axis to another, a share of the way. */
export function turnBetween(from: number, to: number, share: number): number {
  const full = Math.PI * 2;
  const way = ((((to - from + Math.PI) % full) + full) % full) - Math.PI;
  return from + way * clamp01(share);
}

// ---------------------------------------------------------------------------------------------------------------
// Figures

/** CSIM2, Combatants on the Map view, Aim: the line from the weapon of a figure toward what it aims at. */
export interface FigureAim {
  readonly target: ScenePoint;
  /** How far the Aim has come, from 0 to 1: the line reaches this share of the way to the target. */
  readonly strength: number;
}

/** CSIM2, Combatants on the Map view, Step: how far a figure has come over a Step, by which its legs stride. */
export interface FigureStride {
  /** How far the Step has come, from 0 to 1. */
  readonly share: number;
  /** How far the Step goes, in Tiles: 1 for a straight Step, and more for a diagonal one. */
  readonly length: number;
  /** Whether it stood before this Step, so that it comes into its stride, and not out of another Step. */
  readonly fromRest: boolean;
  /** Whether it stands after this Step, so that it comes out of its stride, and does not go on to another Step. */
  readonly toRest: boolean;
}

/**
 * CSIM2, Combatants on the Map view: one figure as it is drawn at one moment. `figure-rig.ts` says where each part of
 * it is.
 *
 * `x` and `y` say where it stands in Tiles, as a Tile position does: whole numbers on a Tile, and fractions between
 * two Tiles during a Step. `facing` is the angle `facingTurn` gives, or one between two during a Rotation.
 */
export interface FigurePose {
  /** Which Combatant it is, e.g. so that a hit shakes the figure of its target. */
  readonly id: string;
  readonly side: Side;
  readonly x: number;
  readonly y: number;
  readonly facing: number;
  /** The selected Combatant stands in a ring on the floor. */
  readonly selected: boolean;
  /** Armor: what the figure wears, by its effective armor. */
  readonly build: FigureBuild;
  /** Weapon shape: the `shot` of its Weapon, by which its weapon is shaped and held. */
  readonly shot: ShotKind;
  /** Step: how its legs stride; null while it makes no Step. */
  readonly stride: FigureStride | null;
  /** Weapon: 0 while the figure holds its weapon low, 1 while it holds it level at the height of its shoulders. */
  readonly raised: number;
  /** Recover: 1 at the Fire, when the weapon is kicked back, falling to 0 as it comes forward again. */
  readonly kick: number;
  /** Fallen: 0 while it stands, rising to 1 as it collapses, and 1 while it lies on the floor, darkened. */
  readonly fallen: number;
  /** Aim: the line from its weapon to its target, or null while it aims at nothing. */
  readonly aim: FigureAim | null;
}

/** Fallen: a figure that lies is this dark: each of its colours is this share of what it is on one that stands. */
export const FALLEN_SHADE = 0.2;

/** How dark a figure is: 1 while it stands, and darker the further it has fallen. */
export function figureShade(pose: FigurePose): number {
  return lerp(1, FALLEN_SHADE, clamp01(pose.fallen));
}

/** One solid: a box by its centre and its size, turned around the upright axis and then tipped. */
export interface Solid {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
  /** The angle around the upright axis, as `facingTurn` gives it. */
  readonly turn: number;
  /**
   * The angle the solid is then tipped forward around its own axis from side to side, in radians: a positive angle
   * brings its top toward its front, and its front down.
   */
  readonly pitch: number;
}

/** The middle of the place of a figure on the floor, where its ring lies. */
export function standingPoint(pose: FigurePose): FloorPoint {
  return { x: pose.x + 0.5, z: pose.y + 0.5 };
}

/** CSIM2, Combatants on the Map view, Fallen: a figure takes this many Time Units to collapse. */
export const TOPPLE_TIME = 5;

/**
 * CSIM2, Combatants on the Map view, Fallen: how far a figure has toppled, from 0 to 1, this many Time Units after its
 * Combatant ceased to be Able to fight. It starts slowly and ends fast, as a fall does.
 */
export function toppled(timeUnits: number): number {
  return clamp01(timeUnits / TOPPLE_TIME) ** 2;
}

/**
 * CSIM2, Combatants on the Map view, Aim: the aim line of a figure: from its muzzle toward its target, as far as the
 * Aim has come. Null while it aims at nothing or the Aim has not started.
 */
export function aimLine(pose: FigurePose): { readonly from: ScenePoint; readonly to: ScenePoint } | null {
  if (pose.aim === null || pose.aim.strength <= 0) {
    return null;
  }
  const from = muzzlePoint(pose);
  const share = clamp01(pose.aim.strength);
  const { target } = pose.aim;
  return {
    from,
    to: {
      x: lerp(from.x, target.x, share),
      y: lerp(from.y, target.y, share),
      z: lerp(from.z, target.z, share),
    },
  };
}

/** The same figure moved over the floor, e.g. by the shake of a hit. */
export function movedPose(pose: FigurePose, by: FloorPoint): FigurePose {
  return by.x === 0 && by.z === 0 ? pose : { ...pose, x: pose.x + by.x, y: pose.y + by.z };
}

// ---------------------------------------------------------------------------------------------------------------
// Tile tints

/**
 * The colour of a tint: that of the Starting area of a side, e.g. for the Watched Tiles of a Combatant of it; and
 * Positive and Danger, for what adds to a Tile score and what takes from it.
 */
export type TintColour = Side | 'positive' | 'danger';

/** One tinted Tile. */
export interface TileTint {
  readonly tile: TilePosition;
  readonly colour: TintColour;
  /** How strong the tint is, from 0, which is no tint, to 1. */
  readonly strength: number;
}

/** The faintest tint that is still seen, of a strength just above 0, and the strongest, of the strength 1, as opacity. */
export const TINT_OPACITY_MIN = 0.14;
export const TINT_OPACITY_MAX = 0.72;

/** How opaque a tint of a strength is: nothing at 0, and from the faintest to the strongest above it. */
export function tintOpacity(strength: number): number {
  return strength <= 0 ? 0 : lerp(TINT_OPACITY_MIN, TINT_OPACITY_MAX, clamp01(strength));
}

/**
 * The tints of a Combat map `width` Tiles wide and `height` high as one picture, one point for each Tile, row after row
 * from the north, each row from the west: four bytes of red, green, blue, and opacity for each. A Tile without a tint
 * is clear, a Tile that is not on the Combat map is left out, and of two tints of one Tile the later one counts.
 */
export function tintTexels(
  width: number,
  height: number,
  tints: readonly TileTint[],
  colours: Readonly<Record<TintColour, readonly [number, number, number]>>,
): Uint8Array {
  const texels = new Uint8Array(width * height * 4);
  for (const tint of tints) {
    const { x, y } = tint.tile;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= width || y >= height) {
      continue;
    }
    const at = (y * width + x) * 4;
    const [red, green, blue] = colours[tint.colour];
    texels[at] = red;
    texels[at + 1] = green;
    texels[at + 2] = blue;
    texels[at + 3] = Math.round(tintOpacity(tint.strength) * 255);
  }
  return texels;
}

/** CSIM2, Sight: the dot of a Watched Tile is drawn in a square of this many points for each Tile. */
export const DOT_POINTS = 16;
/** The dot is this wide, as a share of its Tile, and this opaque at the weakest and at the strongest step. */
const DOT_WIDTH = 0.3;
const DOT_OPACITY_MIN = 0.35;
const DOT_OPACITY_MAX = 0.9;

/**
 * CSIM2, Sight: the dots of the Watched Tiles of a Combat map `width` Tiles wide and `height` high as one picture,
 * `DOT_POINTS` points for each Tile each way, in the order of `tintTexels`: a round dot in one colour in the middle
 * of each Tile, the more opaque the greater its strength. A Tile that is not on the Combat map is left out.
 */
export function dotTexels(
  width: number,
  height: number,
  dots: readonly TileTint[],
  colour: readonly [number, number, number],
): Uint8Array {
  const across = width * DOT_POINTS;
  const texels = new Uint8Array(across * height * DOT_POINTS * 4);
  const middle = DOT_POINTS / 2;
  const radius = (DOT_POINTS * DOT_WIDTH) / 2;
  for (const dot of dots) {
    const { x, y } = dot.tile;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= width || y >= height) {
      continue;
    }
    const strength = Math.min(1, Math.max(0, dot.strength));
    const opacity = Math.round((DOT_OPACITY_MIN + (DOT_OPACITY_MAX - DOT_OPACITY_MIN) * strength) * 255);
    for (let row = 0; row < DOT_POINTS; row += 1) {
      for (let column = 0; column < DOT_POINTS; column += 1) {
        if (Math.hypot(column + 0.5 - middle, row + 0.5 - middle) > radius) {
          continue;
        }
        const at = ((y * DOT_POINTS + row) * across + x * DOT_POINTS + column) * 4;
        texels[at] = colour[0];
        texels[at + 1] = colour[1];
        texels[at + 2] = colour[2];
        texels[at + 3] = opacity;
      }
    }
  }
  return texels;
}

/** A flat bar on the floor, by its middle and its size. */
export interface FloorBar {
  readonly x: number;
  readonly z: number;
  readonly sizeX: number;
  readonly sizeZ: number;
}

/** CSIM2, Tile scores, Choice: the outline of a Tile is this wide, and lies this far inside the Tile. */
export const OUTLINE_WIDTH = 0.07;
export const OUTLINE_INSET = 0.04;

/** CSIM2, Tile scores, Choice: the outline of a Tile on the floor: one bar along each of its sides. */
export function tileOutline(tile: TilePosition): FloorBar[] {
  const centre = centreOf(tile);
  const out = 0.5 - OUTLINE_INSET - OUTLINE_WIDTH / 2;
  const long = 1 - OUTLINE_INSET * 2;
  return [
    { x: centre.x, z: centre.z - out, sizeX: long, sizeZ: OUTLINE_WIDTH },
    { x: centre.x, z: centre.z + out, sizeX: long, sizeZ: OUTLINE_WIDTH },
    { x: centre.x - out, z: centre.z, sizeX: OUTLINE_WIDTH, sizeZ: long },
    { x: centre.x + out, z: centre.z, sizeX: OUTLINE_WIDTH, sizeZ: long },
  ];
}

/** CSIM2, Orders by pointer, Order: each arm of the mark of a Tile is this long and this wide. */
export const MARK_ARM = 0.26;
export const MARK_WIDTH = 0.08;
export const MARK_INSET = 0.1;

/**
 * CSIM2, Orders by pointer, Order: the mark of the Tile a Go to names: a bracket in each of its corners, which no
 * outline of a Tile and no ring of a Combatant is taken for.
 */
export function destinationMark(tile: TilePosition): FloorBar[] {
  const centre = centreOf(tile);
  const out = 0.5 - MARK_INSET - MARK_WIDTH / 2;
  const arm = out - (MARK_ARM - MARK_WIDTH) / 2;
  const bars: FloorBar[] = [];
  for (const east of [-1, 1]) {
    for (const south of [-1, 1]) {
      bars.push(
        { x: centre.x + east * arm, z: centre.z + south * out, sizeX: MARK_ARM, sizeZ: MARK_WIDTH },
        { x: centre.x + east * out, z: centre.z + south * arm, sizeX: MARK_WIDTH, sizeZ: MARK_ARM },
      );
    }
  }
  return bars;
}

// ---------------------------------------------------------------------------------------------------------------
// Lines

/** A straight stretch of a line on the Map view: its middle, its length, and its angle around the upright axis. */
export interface Segment {
  readonly x: number;
  readonly z: number;
  readonly length: number;
  readonly turn: number;
}

export function segmentBetween(from: FloorPoint, to: FloorPoint): Segment {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  return {
    x: (from.x + to.x) / 2,
    z: (from.z + to.z) / 2,
    length: Math.hypot(dx, dz),
    turn: Math.atan2(dx, dz),
  };
}

/**
 * CSIM2, Orders by pointer, Path: the Path as a line from the centre of each Tile to the centre of the next. `from`
 * is where the Combatant stands, which lies between two Tiles during a Step.
 */
export function pathSegments(from: TilePosition, path: readonly TilePosition[]): Segment[] {
  const points = [from, ...path].map(centreOf);
  return points.slice(1).map((point, index) => segmentBetween(points[index] ?? point, point));
}

/**
 * The look of a line at the height of the shoulders between two Combatants.
 *
 * CSIM2, Sight: the three looks of a Sight line of a Combatant, which tell who watches:
 * - `each`: each watches the other;
 * - `watches`: the Combatant alone watches the other one;
 * - `watched`: the other Combatant alone watches it.
 */
export type LineLook = 'each' | 'watches' | 'watched';

/** A line between two points of the floor, drawn at the height of the shoulders. */
export interface MapLine {
  readonly from: FloorPoint;
  readonly to: FloorPoint;
  readonly look: LineLook;
}

/** How wide the line of each look is, in metres, and whether it is dashed. */
export const LINE_LOOKS: Readonly<Record<LineLook, { readonly width: number; readonly dashed: boolean }>> = {
  each: { width: 0.09, dashed: false },
  watches: { width: 0.035, dashed: false },
  watched: { width: 0.035, dashed: true },
};

/** A dashed line is drawn as stretches this long with gaps this long between them, in metres. */
export const DASH_LENGTH = 0.28;
export const DASH_GAP = 0.2;

/**
 * The straight stretches a line is drawn as: the whole of it, or its dashes. The dashes start at `from`, so that
 * they stay where they are while the other end moves, and the last one is cut where the line ends.
 */
export function lineStretches(line: MapLine): Segment[] {
  const whole = segmentBetween(line.from, line.to);
  if (!LINE_LOOKS[line.look].dashed || whole.length <= 0) {
    return whole.length <= 0 ? [] : [whole];
  }
  const ux = (line.to.x - line.from.x) / whole.length;
  const uz = (line.to.z - line.from.z) / whole.length;
  const stretches: Segment[] = [];
  for (let start = 0; start < whole.length; start += DASH_LENGTH + DASH_GAP) {
    const end = Math.min(whole.length, start + DASH_LENGTH);
    const middle = (start + end) / 2;
    stretches.push({
      x: line.from.x + ux * middle,
      z: line.from.z + uz * middle,
      length: end - start,
      turn: whole.turn,
    });
  }
  return stretches;
}

// ---------------------------------------------------------------------------------------------------------------
// Cover

/** CSIM2, Orders by pointer, Outlook: a bar is low for Half cover and high for Full cover; None has no bar. */
export const COVER_BAR_HEIGHTS: Readonly<Record<Exclude<Cover, 'none'>, number>> = { half: 0.5, full: 1.4 };
/** A bar lies along its Edge, this far inside its Tile, so that it stands clear of the Edge piece. */
export const COVER_BAR_INSET = 0.12;
export const COVER_BAR_LENGTH = 0.84;
export const COVER_BAR_THICKNESS = 0.06;

/** One bar of the outlook: a box that stands on the floor, by the middle of its foot and its size. */
export interface CoverBar {
  readonly side: Direction;
  readonly cover: Exclude<Cover, 'none'>;
  readonly x: number;
  readonly z: number;
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
}

const BAR_PLACES: Readonly<Record<Direction, { dx: number; dz: number; alongX: boolean }>> = {
  north: { dx: 0, dz: -1, alongX: true },
  east: { dx: 1, dz: 0, alongX: false },
  south: { dx: 0, dz: 1, alongX: true },
  west: { dx: -1, dz: 0, alongX: false },
};

/** CSIM2, Orders by pointer, Outlook: each side of the Tile that has cover is marked by a bar along its Edge. */
export function coverBars(tile: TilePosition, cover: Readonly<Record<Direction, Cover>>): CoverBar[] {
  const centre = centreOf(tile);
  const bars: CoverBar[] = [];
  for (const side of ['north', 'east', 'south', 'west'] as const) {
    const has = cover[side];
    if (has === 'none') {
      continue;
    }
    const place = BAR_PLACES[side];
    const out = 0.5 - COVER_BAR_INSET;
    bars.push({
      side,
      cover: has,
      x: centre.x + place.dx * out,
      z: centre.z + place.dz * out,
      sizeX: place.alongX ? COVER_BAR_LENGTH : COVER_BAR_THICKNESS,
      sizeY: COVER_BAR_HEIGHTS[has],
      sizeZ: place.alongX ? COVER_BAR_THICKNESS : COVER_BAR_LENGTH,
    });
  }
  return bars;
}

// ---------------------------------------------------------------------------------------------------------------
// The whole of it

/**
 * CSIM2, Combatants on the Map view: what the Map view draws of a Tactical combat at one moment, over the Combat map.
 * The scene draws it anew whenever it is given one, so the same value always gives the same picture.
 */
export interface CombatView {
  /** The time of the Tactical combat, in Time Units, at which each shot of `shots` is drawn. */
  readonly time: number;
  readonly figures: readonly FigurePose[];
  /** Fire: the shots whose flash, round or beam, sparks, and smoke are drawn as far as they have come at `time`. */
  readonly shots: readonly ShotEffect[];
  /** The tinted Tiles. The scene writes them anew only when given another list, so a list that changes is replaced. */
  readonly tints: readonly TileTint[];
  /** Sight: the Watched Tiles marked by a dot, while the tints are those of the Tile scores; their colour is not read. */
  readonly dots: readonly TileTint[];
  /** Tile scores, Choice: the Tile outlined on the floor in Text, or none. */
  readonly chosenTile: TilePosition | null;
  /** Orders by pointer, Order: the Tile marked on the floor in Accent, or none. */
  readonly destinationTile: TilePosition | null;
  /** The lines at the height of the shoulders, e.g. the Sight lines of the selected Combatant. */
  readonly lines: readonly MapLine[];
  /** Orders by pointer, Path: the line of the Path on the floor. */
  readonly path: readonly Segment[];
  /** Orders by pointer, Outlook: the bars of cover of a Tile. */
  readonly cover: readonly CoverBar[];
  /** Symbols: what stands over the head of each Combatant. */
  readonly symbols: readonly FigureSymbols[];
  /** Symbols, Go to marks: the Go to of each Combatant on the floor. */
  readonly goTos: readonly GoToMark[];
  /** Symbols, and Log lines: the names under the Combatants, and the frames around those a pressed line names. */
  readonly labels: readonly FigureLabel[];
}

/** A view that draws nothing but its figures. */
export function combatViewOf(figures: readonly FigurePose[]): CombatView {
  return {
    time: 0,
    figures,
    shots: [],
    tints: [],
    dots: [],
    chosenTile: null,
    destinationTile: null,
    lines: [],
    path: [],
    cover: [],
    symbols: [],
    goTos: [],
    labels: [],
  };
}
