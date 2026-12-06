/**
 * TCOMBAT, Bodies: the body of a Combatant and its Weapon voxel, measured in Voxels. A place is given in Voxels from
 * the north-west corner of the Combat map, `x` toward east and `y` toward south, and a height from the ground, so the
 * Tile in column `c` of row `r` lies from 7c to 7c + 7 and from 7r to 7r + 7.
 */
import type { Facing } from './geometry.ts';
import type { Direction, TilePosition } from './map.ts';

/** TCOMBAT, Glossary, Voxel: a Tile is 7 Voxels long and 7 wide. */
export const TILE_VOXELS = 7;

/** TCOMBAT, Bodies, Body: a body is 22 Voxels high. */
export const BODY_HEIGHT = 22;

/** TCOMBAT, Bodies, Kneeling: the body of a Kneeling Combatant is 14 Voxels high in the open. */
export const KNEELING_HEIGHT = 14;

/** TCOMBAT, Bodies, Kneeling: by how much a Kneeling body is at least higher than the highest low Piece beside it. */
export const KNEELING_CLEARANCE = 5;

/** TCOMBAT, Bodies, Weapon voxel: the Weapon voxel is 4 Voxels below the top of the body. */
export const WEAPON_BELOW_TOP = 4;

/** TCOMBAT, Bodies, Lean: how far a Lean moves the body, and how much further and toward the front the Weapon voxel. */
export const LEAN_SHIFT = 3;
export const WEAPON_LEAN_SHIFT = 2;
export const WEAPON_FRONT_SHIFT = 2;

/**
 * TCOMBAT, Bodies, Body: the column seen from above, as three rectangles around its middle, each by half its size
 * toward east and toward south: rows of 3, 5, 7, 7, 7, 5, and 3 Voxels.
 */
export const BODY_PARTS: readonly (readonly [number, number])[] = [
  [3.5, 1.5],
  [2.5, 2.5],
  [1.5, 3.5],
];

/** Further than this from the middle of a body no point of it lies. */
export const BODY_REACH = 4;

/** How a Combatant holds its body: whether it is Kneeling, and its Lean, if any. */
export interface Posture {
  readonly kneeling: boolean;
  readonly lean: Direction | null;
}

/** The body of a Combatant that neither kneels nor leans. */
export const UPRIGHT: Posture = { kneeling: false, lean: null };

/** A body: the middle of its column, in Voxels, and its height. */
export interface Body {
  readonly x: number;
  readonly y: number;
  readonly height: number;
}

/** A point, in Voxels. */
export interface VoxelPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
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
 * TCOMBAT, Bodies: how high a body is: 22 Voxels, and for a Kneeling Combatant 14, or 5 more than the highest Piece
 * beside its Tile whose Height is a number where that is more. `lowBeside` is that Height, 0 where none stands there.
 */
export function bodyHeight(kneeling: boolean, lowBeside: number): number {
  return kneeling ? Math.max(KNEELING_HEIGHT, lowBeside + KNEELING_CLEARANCE) : BODY_HEIGHT;
}

/**
 * TCOMBAT, Bodies: the body of a Combatant on a Tile: an upright column on the middle of its Tile, which a Lean moves
 * 3 Voxels toward its direction.
 */
export function bodyOf(tile: TilePosition, posture: Posture, lowBeside: number): Body {
  const lean = posture.lean === null ? { x: 0, y: 0 } : DIRECTION_STEPS[posture.lean];
  return {
    x: tile.x * TILE_VOXELS + TILE_VOXELS / 2 + lean.x * LEAN_SHIFT,
    y: tile.y * TILE_VOXELS + TILE_VOXELS / 2 + lean.y * LEAN_SHIFT,
    height: bodyHeight(posture.kneeling, lowBeside),
  };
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
 * TCOMBAT, Bodies, Weapon voxel: the middle of the Weapon voxel of a Combatant: in the middle of its body, 4 Voxels
 * below its top. A Lean moves it, beyond the body, 2 Voxels further toward the Lean and 2 Voxels toward the front.
 */
export function weaponPoint(
  tile: TilePosition,
  posture: Posture,
  facing: Facing,
  lowBeside: number,
): VoxelPoint {
  const body = bodyOf(tile, posture, lowBeside);
  const z = body.height - WEAPON_BELOW_TOP - 0.5;
  if (posture.lean === null) {
    return { x: body.x, y: body.y, z };
  }
  const lean = DIRECTION_STEPS[posture.lean];
  const front = frontOf(posture.lean, facing);
  const toward = front === null ? { x: 0, y: 0 } : DIRECTION_STEPS[front];
  return {
    x: body.x + lean.x * WEAPON_LEAN_SHIFT + toward.x * WEAPON_FRONT_SHIFT,
    y: body.y + lean.y * WEAPON_LEAN_SHIFT + toward.y * WEAPON_FRONT_SHIFT,
    z,
  };
}
