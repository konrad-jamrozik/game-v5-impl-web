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
import type { ShotEffect } from './shot-effects.ts';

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
 * CSIM2, Combatants on the Map view: a figure is a body, a head, and its weapon, a bar hinged at the shoulder of its
 * right side that points along its Facing.
 */
export const FIGURE = {
  body: { width: 0.46, height: 1.4, depth: 0.3 },
  head: { size: 0.3 },
  weapon: {
    thickness: 0.1,
    /** The hinge: this high on a standing figure, this far to its right of its middle, and this far ahead of it. */
    shoulder: 1.25,
    side: 0.28,
    ahead: 0.06,
    /** Weapon: while lowered the weapon hangs this far below level, in radians. */
    loweredPitch: (48 * Math.PI) / 180,
    /** Recover: at the Fire the weapon is this far back along itself, and its muzzle this far above where it aimed. */
    kickBack: 0.12,
    kickPitch: (9 * Math.PI) / 180,
  },
  /** Fallen: the body lies along the Facing, this much shorter than it stood, so that it stays on its Tile. */
  fallenLength: 0.62,
  /** Where a shot lands on a figure that stands: this high above the middle of its place. */
  chest: 1.05,
} as const;

/**
 * CSIM2, Combatants on the Map view, Weapon: how long the bar of each Weapon is, by the `shot` of the Weapon, in metres:
 * the arm and what it holds, so that a pistol is shorter than a rifle, and none reaches through an Edge piece on the
 * Edge ahead of its Tile when raised.
 */
export const WEAPON_LENGTHS: Readonly<Record<ShotKind, number>> = {
  blade: 0.3,
  light_pistol: 0.3,
  heavy_pistol: 0.34,
  laser_pistol: 0.32,
  rifle: 0.42,
  laser_rifle: 0.42,
  machine_gun: 0.46,
  sighted_rifle: 0.48,
  focused_laser_rifle: 0.48,
};

/** The length of the bar of a weapon whose `shot` is not known. */
export const WEAPON_LENGTH = 0.4;

export function weaponLength(shot: ShotKind | null): number {
  return shot === null ? WEAPON_LENGTH : WEAPON_LENGTHS[shot];
}

/** CSIM2, Combatants on the Map view, Aim: the line from the weapon of a figure toward what it aims at. */
export interface FigureAim {
  readonly target: ScenePoint;
  /** How far the Aim has come, from 0 to 1: the line reaches this share of the way to the target. */
  readonly strength: number;
}

/**
 * CSIM2, Combatants on the Map view: one figure as it is drawn at one moment.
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
  /** Weapon: 0 while the weapon hangs low at the side of the figure, 1 while it is level at the shoulder. */
  readonly raised: number;
  /** Recover: 1 at the Fire, when the weapon is kicked back, falling to 0 as it comes forward again. */
  readonly kick: number;
  /** Fallen: 0 while it stands, rising to 1 as it topples, and 1 while it lies on the floor, darkened. */
  readonly fallen: number;
  /** The length of its weapon, in metres, e.g. from `weaponLength`. */
  readonly weaponLength: number;
  /** Aim: the line from its weapon to its target, or null while it aims at nothing. */
  readonly aim: FigureAim | null;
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

/** One solid of a figure. */
export interface FigureSolid extends Solid {
  readonly part: 'body' | 'head' | 'weapon';
  readonly side: Side;
  /** Fallen: how far the figure is darkened, from 0 as it stands to 1 as it lies. */
  readonly shade: number;
}

/** A point of a figure, given ahead of, above, and to the left of the middle of its place, as a point of the scene. */
function placed(pose: FigurePose, left: number, up: number, ahead: number): ScenePoint {
  const sin = Math.sin(pose.facing);
  const cos = Math.cos(pose.facing);
  return {
    x: pose.x + 0.5 + left * cos + ahead * sin,
    y: up,
    z: pose.y + 0.5 - left * sin + ahead * cos,
  };
}

/** How a figure leans as it topples: forward around its feet, which slide back so that it ends on its Tile. */
function lean(pose: FigurePose) {
  const fallen = clamp01(pose.fallen);
  const angle = (fallen * Math.PI) / 2;
  return {
    fallen,
    angle,
    sin: Math.sin(angle),
    cos: Math.cos(angle),
    /** The length of the body, which shortens as it falls. */
    length: lerp(FIGURE.body.height, FIGURE.fallenLength, fallen),
    /** How far ahead of the middle of its place its feet are: a figure that lies has its body and head across it. */
    feet: (-fallen * (FIGURE.fallenLength + FIGURE.head.size)) / 2,
  };
}

/** Where the weapon of a figure starts, which way it points, and how long it is; null once the figure lies. */
function weaponOf(pose: FigurePose): {
  readonly start: { readonly up: number; readonly ahead: number };
  readonly pitch: number;
  readonly length: number;
} | null {
  const { body, weapon } = FIGURE;
  const leaning = lean(pose);
  const length = pose.weaponLength * (1 - leaning.fallen);
  if (length <= 0) {
    return null;
  }
  const kick = clamp01(pose.kick);
  // The hinge keeps its place on the body as the body leans.
  const along = (weapon.shoulder * leaning.length) / body.height;
  const hingeUp = along * leaning.cos + (body.depth / 2) * leaning.sin - weapon.ahead * leaning.sin;
  const hingeAhead = leaning.feet + along * leaning.sin + weapon.ahead * leaning.cos;
  const pitch = weapon.loweredPitch * (1 - clamp01(pose.raised)) - weapon.kickPitch * kick + leaning.angle;
  const back = weapon.kickBack * kick;
  return {
    start: { up: hingeUp + Math.sin(pitch) * back, ahead: hingeAhead - Math.cos(pitch) * back },
    pitch,
    length,
  };
}

/**
 * CSIM2, Combatants on the Map view: the solids of a figure: its body, its head, and its weapon. The weapon swings
 * around its hinge from hanging low to level as it is raised, and is back along itself with its muzzle up while it is
 * kicked. A figure that topples leans forward around its feet until it lies along its Facing on the floor of its Tile;
 * its weapon shortens as it falls, and a figure that lies has none.
 */
export function figureSolids(pose: FigurePose): FigureSolid[] {
  const { body, head, weapon } = FIGURE;
  const leaning = lean(pose);
  const common = { side: pose.side, shade: leaning.fallen, turn: pose.facing };
  const solid = (
    part: FigureSolid['part'],
    at: { left: number; up: number; ahead: number },
    size: { x: number; y: number; z: number },
    pitch: number,
  ): FigureSolid => ({
    part,
    ...common,
    ...placed(pose, at.left, at.up, at.ahead),
    sizeX: size.x,
    sizeY: size.y,
    sizeZ: size.z,
    pitch,
  });
  // Each stands on the floor however far it leans: its lowest corner touches it.
  const solids: FigureSolid[] = [
    solid(
      'body',
      {
        left: 0,
        up: (leaning.length / 2) * leaning.cos + (body.depth / 2) * leaning.sin,
        ahead: leaning.feet + (leaning.length / 2) * leaning.sin,
      },
      { x: body.width, y: leaning.length, z: body.depth },
      leaning.angle,
    ),
    solid(
      'head',
      {
        left: 0,
        up: (leaning.length + head.size / 2) * leaning.cos + (head.size / 2) * leaning.sin,
        ahead: leaning.feet + (leaning.length + head.size / 2) * leaning.sin,
      },
      { x: head.size, y: head.size, z: head.size },
      leaning.angle,
    ),
  ];
  const held = weaponOf(pose);
  if (held !== null) {
    solids.push(
      solid(
        'weapon',
        {
          left: -weapon.side,
          up: held.start.up - (Math.sin(held.pitch) * held.length) / 2,
          ahead: held.start.ahead + (Math.cos(held.pitch) * held.length) / 2,
        },
        { x: weapon.thickness, y: weapon.thickness, z: held.length },
        held.pitch,
      ),
    );
  }
  return solids;
}

/**
 * CSIM2, Combatants on the Map view, Fire: the muzzle of the weapon of a figure, where its shot leaves it and its aim
 * line starts. A figure that lies has no weapon, and its muzzle is where its shoulder was.
 */
export function muzzlePoint(pose: FigurePose): ScenePoint {
  const held = weaponOf(pose);
  if (held === null) {
    return placed(pose, -FIGURE.weapon.side, FIGURE.body.depth / 2, 0);
  }
  return placed(
    pose,
    -FIGURE.weapon.side,
    held.start.up - Math.sin(held.pitch) * held.length,
    held.start.ahead + Math.cos(held.pitch) * held.length,
  );
}

/** CSIM2, Combatants on the Map view, Fire: where a shot at a figure is aimed and lands: the middle of its chest. */
export function chestPoint(pose: FigurePose): ScenePoint {
  return placed(pose, 0, lerp(FIGURE.chest, FIGURE.body.depth / 2, clamp01(pose.fallen)), 0);
}

/** The middle of the place of a figure on the floor, where its ring lies. */
export function standingPoint(pose: FigurePose): FloorPoint {
  return { x: pose.x + 0.5, z: pose.y + 0.5 };
}

/** CSIM2, Combatants on the Map view, Fallen: a figure takes this many Time Units to topple. */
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
 * The colour of a tint: that of the Starting area of a side, e.g. for the Watched Tiles of a Combatant of it; Positive
 * and Danger, for what adds to a Tile score and what takes from it; and the colour of Reach.
 */
export type TintColour = Side | 'positive' | 'danger' | 'reach';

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
 *
 * The other three are those of the Tactical rounds: `sighted` is the line of the outlook to a Combatant in Line of
 * sight, and `hit` and `miss` are the line of the last shot.
 */
export type LineLook = 'each' | 'watches' | 'watched' | 'sighted' | 'hit' | 'miss';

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
  sighted: { width: 0.04, dashed: false },
  hit: { width: 0.08, dashed: false },
  miss: { width: 0.03, dashed: false },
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
  /** Tactical rounds, Cone: the wedge of a Cone on the floor, as the centre of its Tile and the points of its arc. */
  readonly cone: readonly FloorPoint[] | null;
}

/** A view that draws nothing but its figures. */
export function combatViewOf(figures: readonly FigurePose[]): CombatView {
  return {
    time: 0,
    figures,
    shots: [],
    tints: [],
    chosenTile: null,
    destinationTile: null,
    lines: [],
    path: [],
    cover: [],
    cone: null,
  };
}
