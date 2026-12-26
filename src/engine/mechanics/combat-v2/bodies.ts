/**
 * TCOMBAT, Bodies: the body of a Combatant and its Weapon voxel, measured in Voxels. A place is given in Voxels from
 * the north-west corner of the Combat map, `x` toward east and `y` toward south, and a height from the ground, so the
 * Tile in column `c` of row `r` lies from 15c to 15c + 15 and from 15r to 15r + 15.
 *
 * The bodies of a Game build are data: `generated/bodies.ts` holds them as `npm run bodies:generate` makes them from
 * the figure by which a Combatant is drawn. Nothing here reads the figure.
 */
import type { WeaponShot } from '../../../gdr/types.ts';
import { must } from '../../../kernel/index.ts';
import { BODY_DATA } from './generated/bodies.ts';
import { FACINGS, type Facing } from './geometry.ts';
import { DIRECTIONS, type Direction, type TilePosition } from './map.ts';
import { TILE_VOXELS } from './pieces.ts';

export { TILE_VOXELS };

/** TCOMBAT, Bodies: the four ways a body is high: standing, Kneeling, kneeling up, and lying low. */
export const BODY_STANCES = ['standing', 'kneeling', 'kneelingUp', 'low'] as const;
export type BodyStance = (typeof BODY_STANCES)[number];

/** TCOMBAT, Held back: those of them with which a Combatant looks and shoots: one that lies low does neither. */
export const LOOKING_STANCES = [
  'standing',
  'kneeling',
  'kneelingUp',
] as const satisfies readonly BodyStance[];
export type LookingStance = (typeof LOOKING_STANCES)[number];

/**
 * TCOMBAT, Bodies, Height: a standing body is 27 Voxels high, a Kneeling one 17, one that kneels up 20, and one that
 * lies low 12.
 */
export const BODY_HEIGHTS: Readonly<Record<BodyStance, number>> = {
  standing: 27,
  kneeling: 17,
  kneelingUp: 20,
  low: 12,
};

/** TCOMBAT, Bodies, Height: a standing body is 27 Voxels high. */
export const BODY_HEIGHT = BODY_HEIGHTS.standing;

/**
 * TCOMBAT, Bodies, Weapon voxel: the Weapon voxel is the 22nd Voxel from the ground for a standing body, the 12th for
 * a Kneeling one, and the 15th for one that kneels up.
 */
export const WEAPON_VOXELS: Readonly<Record<LookingStance, number>> = {
  standing: 22,
  kneeling: 12,
  kneelingUp: 15,
};

/**
 * TCOMBAT, Bodies, Weapon voxel: that of a Hip shot, which is made with the weapon at the hip: the 15th Voxel from the
 * ground for a standing body, the 7th for a Kneeling one, and the 8th for one that kneels up. It goes down with the
 * pelvis of the figure, so whatever has a Combatant kneel up stands in its way.
 */
export const HIP_VOXELS: Readonly<Record<LookingStance, number>> = {
  standing: 15,
  kneeling: 7,
  kneelingUp: 8,
};

/**
 * TCOMBAT, Bodies, Kneeling up: a Kneeling Combatant kneels up while some Piece beside its Tile has a Voxel column of
 * which the 12th Voxel from the ground stands and stops a shot, and the 15th does not.
 */
export const KNEELS_UP_BEHIND = 12;
export const KNEELS_UP_OVER = 15;

/**
 * TCOMBAT, Bodies, Lean: the Weapon voxel of a body with a Lean stands 10 Voxels from the middle of its Tile toward
 * the direction of the Lean, and 4 Voxels toward the front.
 */
export const WEAPON_LEAN_SHIFT = 10;
export const WEAPON_FRONT_SHIFT = 4;

/** TCOMBAT, Bodies, Lean: the same of a Hip shot: a Combatant who leans bends at the waist, so their hips come less far. */
export const HIP_LEAN_SHIFT = 6;
export const HIP_FRONT_SHIFT = 2;

/**
 * TCOMBAT, Bodies, Bodies of a Game build: what a Combatant wears, from the least effective armor to the most: plain
 * clothes and a bare head; a vest and a helmet; plates on its limbs; and a closed helmet.
 */
export const BODY_BUILDS = ['uniform', 'vest', 'plates', 'full'] as const;
export type BodyBuild = (typeof BODY_BUILDS)[number];

/** The least effective armor a Combatant of each build has. */
export const BUILD_ARMOR: Readonly<Record<BodyBuild, number>> = {
  uniform: 0,
  vest: 20,
  plates: 40,
  full: 60,
};

export function bodyBuildOf(effectiveArmor: number): BodyBuild {
  let build: BodyBuild = 'uniform';
  for (const candidate of BODY_BUILDS) {
    if (effectiveArmor >= BUILD_ARMOR[candidate]) {
      build = candidate;
    }
  }
  return build;
}

/** TCOMBAT, Bodies, Bodies of a Game build: as what a Combatant holds its weapon, which sets where its arms are. */
export const BODY_HOLDS = ['pistol', 'submachineGun', 'longWeapon'] as const;
export type BodyHold = (typeof BODY_HOLDS)[number];

/** As what a Weapon is held, by its `shot`. No Weapon with a blade has a Weapon handling; it would be held as a pistol. */
const HOLD_OF_SHOT: Readonly<Record<WeaponShot, BodyHold>> = {
  blade: 'pistol',
  light_pistol: 'pistol',
  heavy_pistol: 'pistol',
  laser_pistol: 'pistol',
  submachine_gun: 'submachineGun',
  rifle: 'longWeapon',
  sighted_rifle: 'longWeapon',
  machine_gun: 'longWeapon',
  shotgun: 'longWeapon',
  laser_rifle: 'longWeapon',
  focused_laser_rifle: 'longWeapon',
};
export const bodyHoldOf = (shot: WeaponShot): BodyHold => HOLD_OF_SHOT[shot];

/**
 * TCOMBAT, Raise and Lower: the three heights at which a Combatant has their weapon, from the lowest up: lowered, as
 * they carry it on their way; at the hip, from which they make a Hip shot; and raised, i.e. before their eyes, from which
 * they make every other shot.
 */
export const WEAPON_CARRIES = ['lowered', 'atHip', 'raised'] as const;
export type WeaponCarry = (typeof WEAPON_CARRIES)[number];

/** TCOMBAT, Bodies, Bodies of a Game build: the figure a body is made of: what it wears and how it holds its weapon. */
export interface BodyFigure {
  readonly build: BodyBuild;
  readonly hold: BodyHold;
  readonly carry: WeaponCarry;
}

/** How many figures there are. */
export const FIGURE_COUNT = BODY_BUILDS.length * BODY_HOLDS.length * WEAPON_CARRIES.length;

/** The place of a figure among all of them: of each build and hold the three heights of its weapon from the lowest up. */
export const figureIndex = ({ build, hold, carry }: BodyFigure): number =>
  (BODY_BUILDS.indexOf(build) * BODY_HOLDS.length + BODY_HOLDS.indexOf(hold)) * WEAPON_CARRIES.length +
  WEAPON_CARRIES.indexOf(carry);

/**
 * TAI, Estimated Hit chance: the figure by whose bodies the Tactical AI estimates, whatever a Combatant wears and
 * holds: with a vest and a helmet and a long weapon raised. A `Posture` that names no figure is of this one.
 */
export const ESTIMATE_FIGURE = figureIndex({ build: 'vest', hold: 'longWeapon', carry: 'raised' });

/**
 * How a Combatant holds its body: whether it is Kneeling, its Lean, if any, whether it is Ducking, and the figure it
 * is.
 */
export interface Posture {
  readonly kneeling: boolean;
  readonly lean: Direction | null;
  /** The place of its figure, as `figureIndex` gives it; absent for `ESTIMATE_FIGURE`. */
  readonly figure?: number;
  /** TCOMBAT, Held back: whether it is Ducking, so that it does not kneel up; absent where it is not. */
  readonly ducking?: boolean;
  /** TCOMBAT, Held back: whether it is Kneeling and lies low; absent where it does not. */
  readonly low?: boolean;
}

/** The body of a Combatant that neither kneels nor leans. */
export const UPRIGHT: Posture = { kneeling: false, lean: null };

/**
 * TCOMBAT, Bodies, Kneeling up, and Held back: whether a body held so kneels up on a Tile where a Piece beside it has a
 * Kneeling Combatant do so.
 */
export const mayKneelUp = (posture: Posture): boolean => posture.kneeling && posture.ducking !== true;

/**
 * TCOMBAT, Bodies: how high the body is with which a Combatant looks and shoots, by whether it is Kneeling and whether
 * a Kneeling one kneels up on its Tile.
 */
export const stanceOf = (kneeling: boolean, kneelsUp: boolean): LookingStance =>
  kneeling ? (kneelsUp ? 'kneelingUp' : 'kneeling') : 'standing';

/** A point, in Voxels. */
export interface VoxelPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * TCOMBAT, Bodies, Bodies of a Game build: one body, as the Voxels it fills around the Tile of its Combatant. Its
 * Voxel columns lie in a rectangle that starts `x0` Voxels east and `y0` Voxels south of the north-west corner of
 * that Tile, either of which is below 0 or above 14 where the body reaches out of its Tile, e.g. with a Lean.
 */
export interface BodyShape {
  readonly x0: number;
  readonly y0: number;
  /** How many Voxel columns the rectangle has from west to east, and from north to south. */
  readonly width: number;
  readonly depth: number;
  /** For each place of the rectangle, at `row × width + column`: the bit `z` for a Voxel of the body at the height `z`. */
  readonly masks: Uint32Array;
  /**
   * The same as runs of Voxels that stand over one another: those of a place are the pairs of `runs` from
   * `runAt[place]` up to `runAt[place + 1]`, each the height at which a run starts and the one at which it ends.
   */
  readonly runAt: Uint16Array;
  readonly runs: Uint8Array;
  /** How high the body is: one more than the height of its highest Voxel. */
  readonly top: number;
  /** How many Voxels the body has. */
  readonly voxels: number;
  /**
   * The corners of its Voxel columns that reach farthest in each row, as pairs of `x` and `y` in the frame of the
   * rectangle: no Voxel column of the body lies outside what they span.
   */
  readonly outline: Int16Array;
}

const digit = (text: string, at: number): number => Number.parseInt(text.charAt(at), 36);

/**
 * One body of `generated/bodies.ts`: its rectangle as `x0,y0,width,depth`, a colon, and its places row by row from
 * the north, each from the west, separated by commas. A place is its runs one after the other, each as two digits of
 * base 36: the height at which the run starts, and the height at which it ends. E.g. `7,0,1,2:0r,` is a body one Voxel
 * column wide whose north Voxel column stands 27 Voxels high over the middle of the north rim of its Tile.
 *
 * `quarters` turns it clockwise around the middle of its Tile by that many quarter turns.
 */
export function bodyShapeOf(text: string, quarters = 0): BodyShape {
  const [frame = '', places = ''] = text.split(':');
  let [x0 = 0, y0 = 0, width = 0, depth = 0] = frame.split(',').map(Number);
  let columns = places.split(',');
  if (columns.length !== width * depth) {
    throw new Error(`A body of the Game build holds ${columns.length} places for ${width} by ${depth}`);
  }
  for (let quarter = 0; quarter < quarters; quarter += 1) {
    // What lay `y` Voxels south of the north rim of the Tile lies as far west of its east rim, and what lay `x` Voxels
    // east of its west rim as far south of its north rim.
    const turned = Array.from({ length: columns.length }, () => '');
    columns.forEach((column, place) => {
      const x = place % width;
      const y = (place - x) / width;
      turned[x * depth + (depth - 1 - y)] = column;
    });
    columns = turned;
    [x0, y0, width, depth] = [TILE_VOXELS - y0 - depth, x0, depth, width];
  }
  const masks = new Uint32Array(width * depth);
  const runAt = new Uint16Array(width * depth + 1);
  const runs: number[] = [];
  const outline: number[] = [];
  let top = 0;
  let voxels = 0;
  columns.forEach((column, place) => {
    runAt[place] = runs.length / 2;
    for (let at = 0; at + 1 < column.length; at += 2) {
      const from = digit(column, at);
      const to = digit(column, at + 1);
      runs.push(from, to);
      for (let z = from; z < to; z += 1) {
        masks[place] = (masks[place] as number) | (1 << z);
      }
      top = Math.max(top, to);
      voxels += to - from;
    }
  });
  runAt[width * depth] = runs.length / 2;
  for (let row = 0; row < depth; row += 1) {
    let west = -1;
    let east = -1;
    for (let column = 0; column < width; column += 1) {
      if (masks[row * width + column] !== 0) {
        west = west < 0 ? column : west;
        east = column;
      }
    }
    if (west >= 0) {
      outline.push(west, row, east + 1, row, west, row + 1, east + 1, row + 1);
    }
  }
  return {
    x0,
    y0,
    width,
    depth,
    masks,
    runAt,
    runs: Uint8Array.from(runs),
    top,
    voxels,
    outline: Int16Array.from(outline),
  };
}

/** No Lean, or one of the four. */
const LEAN_COUNT = 1 + DIRECTIONS.length;

/** How many bodies one figure has: for each of 4 ways it is high and each of 8 Facings, no Lean or one of four. */
export const BODIES_OF_A_FIGURE = BODY_STANCES.length * FACINGS.length * LEAN_COUNT;

/** How many bodies a Game build holds. */
export const BODY_COUNT = FIGURE_COUNT * BODIES_OF_A_FIGURE;

/**
 * The Facings of which `generated/bodies.ts` holds bodies: each other one is a quarter turn or more from one of these,
 * and so is its body from the body of that one, with its Lean turned as far.
 */
export const DATA_FACINGS = ['north', 'northEast'] as const satisfies readonly Facing[];

/** How many bodies `generated/bodies.ts` holds. */
export const BODY_DATA_COUNT = FIGURE_COUNT * BODY_STANCES.length * DATA_FACINGS.length * LEAN_COUNT;

/** The place of a body among the bodies of a Game build. */
export const bodyIndex = (
  stance: BodyStance,
  facing: Facing,
  lean: Direction | null,
  figure: number = ESTIMATE_FIGURE,
): number =>
  figure * BODIES_OF_A_FIGURE +
  (BODY_STANCES.indexOf(stance) * FACINGS.length + FACINGS.indexOf(facing)) * LEAN_COUNT +
  (lean === null ? 0 : 1 + DIRECTIONS.indexOf(lean));

/** The bodies read from the data so far, by their places. */
const shapes: (BodyShape | undefined)[] = [];

/** TCOMBAT, Bodies, Bodies of a Game build: a body by its place, as `bodyIndex` gives it. It is read once. */
export function bodyShapeAt(index: number): BodyShape {
  let shape = shapes[index];
  if (shape === undefined) {
    const lean = index % LEAN_COUNT;
    const facing = Math.floor(index / LEAN_COUNT) % FACINGS.length;
    const held = Math.floor(index / (LEAN_COUNT * FACINGS.length));
    const quarters = Math.floor(facing / DATA_FACINGS.length);
    const four = DIRECTIONS.length;
    const turnedLean = lean === 0 ? 0 : 1 + ((lean - 1 - quarters + four) % four);
    const place = (held * DATA_FACINGS.length + (facing % DATA_FACINGS.length)) * LEAN_COUNT + turnedLean;
    shape = bodyShapeOf(must(BODY_DATA[place], 'a body'), quarters);
    shapes[index] = shape;
  }
  return shape;
}

/** TCOMBAT, Bodies, Bodies of a Game build: the body of one way a Combatant holds itself. */
export const bodyShape = (
  stance: BodyStance,
  facing: Facing,
  lean: Direction | null,
  figure: number = ESTIMATE_FIGURE,
): BodyShape => bodyShapeAt(bodyIndex(stance, facing, lean, figure));

/** The body of a Combatant on its Tile: its Voxels, placed on the Combat map. */
export interface Body {
  readonly shape: BodyShape;
  /** The north-west corner of the rectangle of its Voxel columns, in Voxels. */
  readonly x: number;
  readonly y: number;
  /** The middle of the body as a Blast measures to it and as a shooter turns to it: the middle of its Tile. */
  readonly midX: number;
  readonly midY: number;
}

const DIRECTION_STEPS: Readonly<Record<Direction, TilePosition>> = {
  north: { x: 0, y: -1 },
  east: { x: 1, y: 0 },
  south: { x: 0, y: 1 },
  west: { x: -1, y: 0 },
};

/** How far one Tile toward a direction lies in columns and in rows. */
export function directionStep(direction: Direction): TilePosition {
  return DIRECTION_STEPS[direction];
}

/**
 * TCOMBAT, Bodies: the body of a Combatant on a Tile that holds itself so and has that Facing. `kneelsUp` says
 * whether a Kneeling Combatant kneels up on that Tile.
 */
export function bodyOf(tile: TilePosition, posture: Posture, facing: Facing, kneelsUp: boolean): Body {
  const stance = posture.low === true ? 'low' : stanceOf(posture.kneeling, kneelsUp);
  const shape = bodyShape(stance, facing, posture.lean, posture.figure);
  return {
    shape,
    x: tile.x * TILE_VOXELS + shape.x0,
    y: tile.y * TILE_VOXELS + shape.y0,
    midX: tile.x * TILE_VOXELS + TILE_VOXELS / 2,
    midY: tile.y * TILE_VOXELS + TILE_VOXELS / 2,
  };
}

/** Whether a body has a Voxel at a place, each coordinate a whole number of Voxels. */
export function bodyHolds(body: Body, x: number, y: number, z: number): boolean {
  const { shape } = body;
  const column = x - body.x;
  const row = y - body.y;
  return (
    column >= 0 &&
    row >= 0 &&
    column < shape.width &&
    row < shape.depth &&
    z >= 0 &&
    z < 32 &&
    (((shape.masks[row * shape.width + column] as number) >>> z) & 1) === 1
  );
}

/**
 * TCOMBAT, Bodies: whether the Weapon voxel of another Combatant, given by its middle, lies in a body. Such a body
 * stops no line from that Weapon voxel, and none of those lines reaches it, so that a Combatant that leans over
 * another neither shoots into it nor has a Line of fire to it.
 */
export const holdsWeapon = (body: Body, weapon: VoxelPoint): boolean =>
  bodyHolds(body, Math.floor(weapon.x), Math.floor(weapon.y), Math.floor(weapon.z));

/** The middles of the Voxels of a body, one after the other as `x`, `y`, and `z`. */
export function bodyVoxels(body: Body): Float64Array {
  const { shape } = body;
  const middles = new Float64Array(shape.voxels * 3);
  let at = 0;
  for (let place = 0; place < shape.masks.length; place += 1) {
    const x = body.x + (place % shape.width) + 0.5;
    const y = body.y + Math.floor(place / shape.width) + 0.5;
    for (let run = shape.runAt[place] as number; run < (shape.runAt[place + 1] as number); run += 1) {
      for (let z = shape.runs[2 * run] as number; z < (shape.runs[2 * run + 1] as number); z += 1) {
        middles[at] = x;
        middles[at + 1] = y;
        middles[at + 2] = z + 0.5;
        at += 3;
      }
    }
  }
  return middles;
}

/**
 * TCOMBAT, Bodies, Lean: the front of a Combatant that leans: of the two directions square to the Lean, the one
 * nearer to the Facing, and neither, i.e. null, when the Facing lies along the Lean or against it.
 */
export function frontOf(lean: Direction, facing: Facing): Direction | null {
  if (lean === 'north' || lean === 'south') {
    return facing.endsWith('East') || facing === 'east'
      ? 'east'
      : facing.endsWith('West') || facing === 'west'
        ? 'west'
        : null;
  }
  return facing.startsWith('north') ? 'north' : facing.startsWith('south') ? 'south' : null;
}

/**
 * TCOMBAT, Bodies, Lean: how far the Weapon voxel of a body with a Lean stands from the middle of its Tile, in Voxels
 * toward east and toward south: 10 toward the Lean and 4 toward the front, and 6 and 2 for a Hip shot. Nothing for a
 * body with no Lean.
 */
export function weaponReach(
  lean: Direction | null,
  facing: Facing,
  atHip = false,
): { readonly x: number; readonly y: number } {
  if (lean === null) {
    return { x: 0, y: 0 };
  }
  const toward = DIRECTION_STEPS[lean];
  const front = frontOf(lean, facing);
  const ahead = front === null ? { x: 0, y: 0 } : DIRECTION_STEPS[front];
  const out = atHip ? HIP_LEAN_SHIFT : WEAPON_LEAN_SHIFT;
  const on = atHip ? HIP_FRONT_SHIFT : WEAPON_FRONT_SHIFT;
  return { x: toward.x * out + ahead.x * on, y: toward.y * out + ahead.y * on };
}

/**
 * TCOMBAT, Bodies, Weapon voxel: the middle of the Weapon voxel of a Combatant: over the middle of its Tile, the 22nd
 * Voxel from the ground for a standing body, the 12th for a Kneeling one, and the 15th for one that kneels up. A Lean
 * moves it 10 Voxels toward the Lean and 4 Voxels toward the front. `atHip` asks for that of a Hip shot, which is lower
 * and goes less far with a Lean.
 */
export function weaponPoint(
  tile: TilePosition,
  posture: Posture,
  facing: Facing,
  kneelsUp: boolean,
  atHip = false,
): VoxelPoint {
  const reach = weaponReach(posture.lean, facing, atHip);
  return {
    x: tile.x * TILE_VOXELS + TILE_VOXELS / 2 + reach.x,
    y: tile.y * TILE_VOXELS + TILE_VOXELS / 2 + reach.y,
    z: (atHip ? HIP_VOXELS : WEAPON_VOXELS)[stanceOf(posture.kneeling, kneelsUp)] - 0.5,
  };
}

/**
 * How far any body of a Game build reaches at most from the middle of its Tile, in Voxels across the ground, whatever
 * its Facing and its Lean.
 */
export const BODY_REACH = 20;

/**
 * Whether a body on the Tile `tile` could stand in the way of a line from a Weapon voxel to a body on the Tile `to`,
 * whichever bodies they are: such a line runs at most `BODY_REACH` beside the one to the middle of `to`, and a body on
 * `tile` reaches at most as far toward it. It is asked before that body is formed, since most Combatants of a large fight
 * stand nowhere near a line.
 */
export function mayStandInTheWay(weapon: VoxelPoint, to: TilePosition, tile: TilePosition): boolean {
  const toX = to.x * TILE_VOXELS + TILE_VOXELS / 2 - weapon.x;
  const toY = to.y * TILE_VOXELS + TILE_VOXELS / 2 - weapon.y;
  const x = tile.x * TILE_VOXELS + TILE_VOXELS / 2 - weapon.x;
  const y = tile.y * TILE_VOXELS + TILE_VOXELS / 2 - weapon.y;
  const along = Math.min(1, Math.max(0, (x * toX + y * toY) / (toX * toX + toY * toY || 1)));
  const besideX = x - along * toX;
  const besideY = y - along * toY;
  return besideX * besideX + besideY * besideY <= (2 * BODY_REACH) ** 2;
}
