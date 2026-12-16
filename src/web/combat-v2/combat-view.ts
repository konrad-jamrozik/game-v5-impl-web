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
  BODY_HEIGHT,
  TILE_VOXELS,
  facingStep,
  type BlastLook,
  type Delivery,
  type Direction,
  type Facing,
  type Side,
  type StepType,
  type TilePosition,
  type VoxelPoint,
} from '../../engine/index.ts';
import type { ShotKind } from '../combat-replay.ts';
import type { BlastEffect, BlastHarm, FlameTile, ScorchedTile } from './blast-effects.ts';
import type { Mat3 } from './figure-kit.ts';
import type { FigureBuild } from './figure-parts.ts';
import { muzzlePoint } from './figure-rig.ts';
import { COMBATANT_HEIGHT, heightOfVoxels } from './map-model.ts';
import type { ShotEffect } from './shot-effects.ts';
import type { ContactMark, FigureLabel, FigureSymbols, GoToMark } from './symbols.ts';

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

/**
 * CSIM2, Combatants on the Map view, Aim: the line from the weapon of a figure to the Aim point, with the Spread of
 * the weapon, by which the two lines beside it open.
 */
export interface FigureAim {
  /** The Aim point. */
  readonly target: ScenePoint;
  /** The Spread of the weapon, in degrees. */
  readonly spread: number;
  /** SSIM, Spread and Hit chance, On the Map view: whether a faint fill lies between the two lines beside it. */
  readonly fill?: boolean;
  /**
   * SSIM, Spread and Hit chance, On the Map view: whether dashed lines stand at half the Spread to either side, within
   * which half the shots fall.
   */
  readonly half?: boolean;
}

/**
 * CSIM2, Combatants on the Map view, Step: how a figure goes over its Steps. Its gait tells the Step type, and its
 * legs follow the ground it has covered since it stood, so that a pace need not end with a Step.
 */
export interface FigureStride {
  /** The Step type of the Step it makes. */
  readonly stepType: StepType;
  /** The ground it has covered since it stood, in Tiles: it comes into its gait over the first of it. */
  readonly covered: number;
  /**
   * The ground it still covers before it stands, in Tiles, over the last of which it comes out of its gait; null
   * while it goes on to another Step.
   */
  readonly ahead: number | null;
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
  /**
   * The ring it stands in on the floor: each Combatant of the Selection stands in one, and the selected Combatant in a
   * thicker one.
   */
  readonly ring: 'selected' | 'selection' | null;
  /** Armor: what the figure wears, by its effective armor. */
  readonly build: FigureBuild;
  /** Weapon shape: the `shot` of its Weapon, by which its weapon is shaped and held. */
  readonly shot: ShotKind;
  /** Step: how it goes; null while it makes no Step. */
  readonly stride: FigureStride | null;
  /** Weapon: 0 while the figure holds its weapon low, 1 while it holds it level at the height of its shoulders. */
  readonly raised: number;
  /** Recover: 1 at the Fire, when the weapon is kicked back, falling to 0 as it comes forward again. */
  readonly kick: number;
  /**
   * Blow: how far it thrusts its weapon ahead, from 0, where it is held, to 1, as the Blow takes effect; below 0 while
   * it draws the weapon back. Left out while it makes no Blow.
   */
  readonly thrust?: number;
  /**
   * What each side knows: whether the figure stands for a Contact, i.e. for a Combatant where a side takes it to be. It
   * is half see-through and casts no shadow. Left out for a Combatant where it is.
   */
  readonly ghost?: boolean;
  /** Fallen: 0 while it stands, rising to 1 as it falls, and 1 once it lies on the floor, darkened. */
  readonly fallen: number;
  /**
   * Fallen: its rag doll as it is at the time, from the time its Combatant ceased to be Able to fight on; null, or left
   * out, while it stands. Where its rag doll is, the figure is drawn, and not on the place `x` and `y` say.
   */
  readonly limp?: FigureLimp | null;
  /**
   * Kneeling: how much lower than a figure that stands it is, in metres: 0 while it stands, and by how much the body
   * of a Kneeling Combatant is lower while it is down on one knee. It goes down over a Kneel and comes up over a Stand
   * up.
   */
  readonly kneel: number;
  /**
   * Lean: how far out it holds its weapon from where it holds it without a Lean, on the floor, in metres toward east
   * and toward south: as far as the rules move its Weapon voxel. It bends out over a Lean out and comes back over a
   * Lean back. Null without a Lean.
   */
  readonly lean: FloorPoint | null;
  /** Aim: the line from its weapon to the Aim point, or null while it aims at nothing. */
  readonly aim: FigureAim | null;
  /** Release: what it does with an Explosive; null, or left out, while it makes no Release and has come back from none. */
  readonly release?: FigureRelease | null;
}

/**
 * CSIM2, Combatants on the Map view, Release: what a figure does over its Release, by the `delivery` of the
 * Explosive: it throws with one arm, it lifts a tube to its shoulder and launches from it, or it goes down and sets
 * the Explosive on the floor. It holds its weapon in the other hand meanwhile.
 */
export interface FigureRelease {
  readonly delivery: Delivery;
  /** The `blast` of the Explosive, by which the Explosive in its hand is shaped. */
  readonly look: BlastLook;
  /** How far the Release has come, from 0 as it starts to 1 as it takes effect, when the Explosive leaves the figure. */
  readonly share: number;
  /** How far the figure has come back to how it holds itself after the Release took effect, from 0 to 1. */
  readonly settled: number;
}

/**
 * CSIM2, Combatants on the Map view, Fallen: the rag doll of a figure at one moment of its fall: each of its points in
 * the scene, as `DOLL` of `figure-rig.ts` orders them, three numbers each, in metres.
 */
export interface FigureLimp {
  readonly points: Float32Array;
  /** How its weapon was turned in its hands as it began to fall, in the scene. */
  readonly weaponTurn: Mat3;
  /** How far the weapon has rolled onto its side, from 0 as it leaves the hands to 1. */
  readonly roll: number;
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

/**
 * The middle of the place of a figure on the floor, where its ring lies and its name stands. A figure that has fallen
 * has it under the belly of its rag doll, which is where the body is.
 */
export function standingPoint(pose: FigurePose): FloorPoint {
  const limp = pose.limp ?? null;
  if (limp !== null) {
    // The belly is the 4th point of a rag doll; see `DOLL`.
    return { x: limp.points[9] ?? pose.x + 0.5, z: limp.points[11] ?? pose.y + 0.5 };
  }
  return { x: pose.x + 0.5, z: pose.y + 0.5 };
}

/** CSIM2, Combatants on the Map view, Aim: the lines of an Aim: the one to the Aim point, and the two beside it. */
export interface AimLines {
  readonly from: ScenePoint;
  /** The Aim point. */
  readonly to: ScenePoint;
  /** Where the two lines beside it end: as long as it, turned by the Spread to its left and to its right. */
  readonly beside: readonly [ScenePoint, ScenePoint];
  /** SSIM, On the Map view: where the two lines at half the Spread to its left and to its right end. */
  readonly half: readonly [ScenePoint, ScenePoint];
}

/**
 * CSIM2, Combatants on the Map view, Aim: the lines of the Aim of a figure: one from its muzzle to the Aim point, and
 * two beside it that open from the muzzle by the Spread of the weapon to either side, so that they close as the Aim
 * narrows the Spread. Null while it aims at nothing.
 */
export function aimLine(pose: FigurePose): AimLines | null {
  if (pose.aim === null) {
    return null;
  }
  const from = muzzlePoint(pose);
  const { target } = pose.aim;
  const spread = (Math.max(0, pose.aim.spread) * Math.PI) / 180;
  const dx = target.x - from.x;
  const dz = target.z - from.z;
  const turnedBy = (angle: number): ScenePoint => ({
    x: from.x + dx * Math.cos(angle) - dz * Math.sin(angle),
    y: target.y,
    z: from.z + dx * Math.sin(angle) + dz * Math.cos(angle),
  });
  return {
    from,
    to: target,
    beside: [turnedBy(-spread), turnedBy(spread)],
    half: [turnedBy(-spread / 2), turnedBy(spread / 2)],
  };
}

/**
 * CSIM2, Sight, Spread cone: the Spread cone of the selected Combatant: from its weapon to an Aim point, with the
 * Spread of the shot, and what stands beside its figure.
 */
export interface SpreadCone {
  /** The Combatant whose figure it opens from. */
  readonly combatant: string;
  /** The Aim point. */
  readonly target: ScenePoint;
  /** The Spread of the shot, in degrees. */
  readonly spread: number;
  /** The Spread in degrees and the Hit chance of the shot, which stand beside the figure. */
  readonly label: string;
}

/**
 * CSIM2, Sight, Spread cone: the lines of the Spread cone of a figure, drawn as the Shooting simulator draws an Aim on
 * its Map view: from the weapon held level and turned toward the Aim point, whether or not the figure aims, so that
 * the cone opens from where a shot would leave.
 */
export function spreadConeLines(pose: FigurePose, cone: SpreadCone): AimLines | null {
  const place = standingPoint(pose);
  const toward = Math.atan2(cone.target.x - place.x, cone.target.z - place.z);
  return aimLine({ ...pose, facing: toward, raised: 1, aim: { target: cone.target, spread: cone.spread } });
}

/** The same figure moved over the floor, e.g. by the shake of a hit. A rag doll goes where its fall takes it. */
export function movedPose(pose: FigurePose, by: FloorPoint): FigurePose {
  return (by.x === 0 && by.z === 0) || (pose.limp ?? null) !== null
    ? pose
    : { ...pose, x: pose.x + by.x, y: pose.y + by.z };
}

// ---------------------------------------------------------------------------------------------------------------
// Tile tints

/**
 * The colour of a tint: that of the Starting area of a side, e.g. for the Tiles of a Starting area; and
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

/** CSIM2, Sight: one Tile that the Line of sight select shades, and how opaque its shade in Sight is, from 0 to 1. */
export interface ShadedTile {
  readonly tile: TilePosition;
  readonly opacity: number;
}

/**
 * CSIM2, Sight: how opaque the shade of the Line of sight of a side is at each step, from the step 1 on: 40%, 50%, 60%,
 * and 70% for a Tile in sight of one, two, three, and four or more Combatants.
 */
const SHADE_OPACITIES: readonly number[] = [0.4, 0.5, 0.6, 0.7];

/** CSIM2, Sight: how opaque the shade of the Line of sight of a side is at a step, from 1 on; 0 below. */
export function shadeOpacity(step: number): number {
  return step < 1 ? 0 : (SHADE_OPACITIES[Math.min(SHADE_OPACITIES.length, Math.round(step)) - 1] ?? 0);
}

/**
 * CSIM2, Sight: how opaque the shade of the Line of sight of one Combatant is on a Tile on which it has a Detection
 * chance, in percent: from 12% at a chance of 0% evenly to 50% at 100%.
 */
export const chanceOpacity = (chance: number): number => 0.12 + 0.0038 * chance;

/**
 * CSIM2, Sight: the shade of the Tiles of a Combat map `width` Tiles wide and `height` high as one picture, one point
 * for each Tile in the order of `tintTexels`: the first value of the point of a Tile is how opaque its shade is, from 1
 * to 255, and 0 for a Tile without one. A Tile that is not on the Combat map is left out.
 */
export function shadeTexels(
  width: number,
  height: number,
  shade: readonly ShadedTile[],
  framed: readonly TilePosition[] = [],
): Uint8Array {
  const texels = new Uint8Array(width * height * 4);
  // Tile scores, Candidate Tiles: the second value of the point of a framed Tile is 255.
  for (const { x, y } of framed) {
    if (Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < width && y < height) {
      texels[(y * width + x) * 4 + 1] = 255;
      texels[(y * width + x) * 4 + 3] = 255;
    }
  }
  for (const mark of shade) {
    const { x, y } = mark.tile;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= width || y >= height) {
      continue;
    }
    const at = (y * width + x) * 4;
    texels[at] = Math.min(255, Math.max(1, Math.round(255 * mark.opacity)));
    texels[at + 3] = 255;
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
 * CSIM2, Sight: the three looks of a Sight line of a Combatant, which tell who has whom in sight:
 * - `each`: each has the other in sight;
 * - `selectedOnly`: only the Combatant has the other one in sight;
 * - `otherOnly`: only the other Combatant has it in sight.
 */
export type LineLook = 'each' | 'selectedOnly' | 'otherOnly';

/** A line between two points of the floor, drawn at the height of the shoulders. */
/** SSIM, Fire mode, Marks: what a shot did where it ended: hit the target, was stopped by a Piece, or went past. */
export type ShotMarkTone = 'positive' | 'secondary' | 'danger';

/** SSIM, Fire mode, Marks: the mark of the point where one shot ended, in metres. */
export interface ShotMark {
  readonly point: ScenePoint;
  readonly tone: ShotMarkTone;
  /** Whether it is drawn faint, as the mark of a shot other than those fired last, so that these stand out. */
  readonly faint: boolean;
}

export interface MapLine {
  readonly from: FloorPoint;
  readonly to: FloorPoint;
  readonly look: LineLook;
}

/** How wide the line of each look is, in metres, and whether it is dashed. */
export const LINE_LOOKS: Readonly<Record<LineLook, { readonly width: number; readonly dashed: boolean }>> = {
  each: { width: 0.09, dashed: false },
  selectedOnly: { width: 0.035, dashed: false },
  otherOnly: { width: 0.035, dashed: true },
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
// Blast preview

/**
 * CSIM2, Orders by pointer, Blast: what the Map view shows of the Blast that a Use explosive would bring, before the Use explosive is
 * given: where it would burst, how far it would break Voxel columns and how far it would harm Combatants, each Voxel
 * column that would break, and each Tile that would burn.
 */
export interface BlastPreview {
  /** The Blast point, on the floor. */
  readonly at: FloorPoint;
  /** The distance within which the Blast would break Voxel columns, in metres, around which a ring lies in Accent. */
  readonly breachRadius: number;
  /** The distance within which it would harm Combatants, in metres, around which a thinner ring lies in Danger. */
  readonly blastRadius: number;
  /** The Voxel columns that would break, as the boxes they are drawn as, each of which is tinted in Danger. */
  readonly columns: readonly Solid[];
  /** The Tiles that would burn, each of which is tinted in Warning. */
  readonly burning: readonly TilePosition[];
}

/** Orders by pointer, Blast: a ring of the preview is drawn as this many straight stretches. */
export const RING_STRETCHES = 64;
/** Orders by pointer, Blast: how wide the ring of the `breach_radius` is, in metres, and the thinner one. */
export const BREACH_RING_WIDTH = 0.1;
export const BLAST_RING_WIDTH = 0.045;

/** A ring on the floor around a point, as straight stretches that close it. */
export function ringStretches(centre: FloorPoint, radius: number, count = RING_STRETCHES): Segment[] {
  if (radius <= 0 || count < 3) {
    return [];
  }
  const half = Math.PI / count;
  const out = radius * Math.cos(half);
  const length = 2 * radius * Math.sin(half);
  return Array.from({ length: count }, (_, index) => {
    const angle = (index + 0.5) * 2 * half;
    return {
      x: centre.x + Math.cos(angle) * out,
      z: centre.z + Math.sin(angle) * out,
      length,
      // The stretch lies across the line from the centre to its middle.
      turn: Math.atan2(-Math.sin(angle), Math.cos(angle)),
    };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Outlook

export { COMBATANT_HEIGHT };

/**
 * A point given in Voxels, as the rules measure the place at which a shot leaves a weapon or ends, as a point of the
 * scene. The Map view draws the rules to scale, so that a shot that ends on a body ends on its figure.
 */
export function scenePointOfVoxels(point: VoxelPoint): ScenePoint {
  return {
    x: point.x / TILE_VOXELS,
    y: heightOfVoxels(point.z),
    z: point.y / TILE_VOXELS,
  };
}

/** A bar lies along its Edge, this far inside its Tile, so that it stands clear of the Edge piece. */
export const OUTLOOK_BAR_INSET = 0.12;
export const OUTLOOK_BAR_LENGTH = 0.84;
export const OUTLOOK_BAR_THICKNESS = 0.06;

/** One bar of the outlook: a box that stands on the floor, by the middle of its foot and its size. */
export interface OutlookBar {
  readonly side: Direction;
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

/**
 * CSIM2, Orders by pointer, Outlook: each side of the Tile on which a Piece stands that stops a shot is marked by a
 * bar along its Edge, as high as the top of that Piece, and no higher than a standing body. `top` is that top, in
 * Voxels, and 0 where no such Piece stands.
 */
export function outlookBars(
  tile: TilePosition,
  sides: Readonly<Record<Direction, { readonly top: number }>>,
): OutlookBar[] {
  const centre = centreOf(tile);
  const bars: OutlookBar[] = [];
  for (const side of ['north', 'east', 'south', 'west'] as const) {
    const { top } = sides[side];
    if (top <= 0) {
      continue;
    }
    const place = BAR_PLACES[side];
    const out = 0.5 - OUTLOOK_BAR_INSET;
    bars.push({
      side,
      x: centre.x + place.dx * out,
      z: centre.z + place.dz * out,
      sizeX: place.alongX ? OUTLOOK_BAR_LENGTH : OUTLOOK_BAR_THICKNESS,
      sizeY: heightOfVoxels(Math.min(top, BODY_HEIGHT)),
      sizeZ: place.alongX ? OUTLOOK_BAR_THICKNESS : OUTLOOK_BAR_LENGTH,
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
  /** Symbols, Combatant outlines: the Combatants around whose figure an outline runs; none where left out. */
  readonly outlined?: ReadonlySet<string>;
  /** Fire: the shots whose flash, round or beam, sparks, and smoke are drawn as far as they have come at `time`. */
  readonly shots: readonly ShotEffect[];
  /** The tinted Tiles. The scene writes them anew only when given another list, so a list that changes is replaced. */
  readonly tints: readonly TileTint[];
  /** Sight: the Tiles in sight of the Combatants the Sight part names, shaded in Sight by their step. */
  readonly shade: readonly ShadedTile[];
  /** Tile scores, Candidate Tiles: the Tiles that are framed. */
  readonly framed: readonly TilePosition[];
  /** Tile scores, Choice: the Tile outlined on the floor in Text, or none. */
  readonly chosenTile: TilePosition | null;
  /** Orders by pointer, Order: the Tiles that the Go to of each Combatant of the Selection names, marked in Accent. */
  readonly destinationTiles: readonly TilePosition[];
  /** The lines at the height of the shoulders, e.g. the Sight lines of the selected Combatant. */
  readonly lines: readonly MapLine[];
  /** Orders by pointer, Path: the line of the Path on the floor. */
  readonly path: readonly Segment[];
  /** Orders by pointer, Outlook: the bars of the sides of a Tile on which a Piece stands that stops a shot. */
  readonly bars: readonly OutlookBar[];
  /** Symbols: what stands over the head of each Combatant. */
  readonly symbols: readonly FigureSymbols[];
  /** Symbols, Go to marks: the Go to of each Combatant on the floor. */
  readonly goTos: readonly GoToMark[];
  /** What each side knows: the mark of each Contact of a Combatant that is not Spotted; none while they are off. */
  readonly contacts: readonly ContactMark[];
  /** Symbols, and Log lines: the names under the Combatants, and the frames around those a pressed line names. */
  readonly labels: readonly FigureLabel[];
  /**
   * Blasts on the Map view: each Explosive whose Release took effect, which is drawn as far as it has come at `time`:
   * under way, its Blast, and the rubble and the scorch it left.
   */
  readonly blasts: readonly BlastEffect[];
  /** Blasts on the Map view, Flames: the Burning Tiles, over each of which flames stand. */
  readonly flames: readonly FlameTile[];
  /** Blasts on the Map view, Flames: the Tiles that burn or have burned, whose floor stays scorched. */
  readonly scorched: readonly ScorchedTile[];
  /** Blasts on the Map view, Harm: what the Blasts and the burns took of late, by which a figure flashes. */
  readonly harms: readonly BlastHarm[];
  /** Orders by pointer, Blast: what the Blast of the Use explosive under the pointer would do, or null while none is shown. */
  readonly blastPreview: BlastPreview | null;
  /** Sight, Spread cone: the Spread cone of the selected Combatant, or null while none is drawn. */
  readonly cone?: SpreadCone | null;
  /** TSIM, Map view marks: what the Tactics simulator marks of the Tacticians and of a decision; none elsewhere. */
  readonly tactics?: TacticsMarks | null;
  /**
   * PoV view: the point among the Combatants from which the view is seen, so that no shot is drawn right before it;
   * left out where the Combat map is seen from above.
   */
  readonly eye?: ScenePoint;
}

/** TSIM, Map view marks: the colour of a mark: that of the Starting area of a side, Warning, Accent, or Text. */
export type TacticsColour = Side | 'warning' | 'accent' | 'text';

/**
 * TSIM, Map view marks: the lines on the floor, i.e. the Fire team lines, the line from a flanked opponent to the
 * Flank Tile, and the line of a decision; the Tiles outlined; and the Tiles marked as a Go to mark is.
 */
export interface TacticsMarks {
  readonly lines: readonly {
    readonly from: FloorPoint;
    readonly to: FloorPoint;
    readonly colour: TacticsColour;
    readonly dashed: boolean;
  }[];
  readonly outlines: readonly { readonly tile: TilePosition; readonly colour: TacticsColour }[];
  readonly goTos: readonly { readonly tile: TilePosition; readonly colour: TacticsColour }[];
}

/** TSIM, Map view marks: the stretches of a floor line, dashed as a dashed Sight line is. */
export function tacticsLineStretches(from: FloorPoint, to: FloorPoint, dashed: boolean): Segment[] {
  return lineStretches({ from, to, look: dashed ? 'otherOnly' : 'each' });
}

/** A view that draws nothing but its figures. */
export function combatViewOf(figures: readonly FigurePose[]): CombatView {
  return {
    time: 0,
    figures,
    shots: [],
    tints: [],
    shade: [],
    framed: [],
    chosenTile: null,
    destinationTiles: [],
    lines: [],
    path: [],
    bars: [],
    symbols: [],
    goTos: [],
    contacts: [],
    labels: [],
    blasts: [],
    flames: [],
    scorched: [],
    harms: [],
    blastPreview: null,
  };
}
