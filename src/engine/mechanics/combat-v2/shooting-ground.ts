/**
 * SSIM, Ground: the Combat map on which the Shooting simulator measures shots, which it builds and which is not
 * content: 54 columns and 54 rows of bare floor, with the target's Tile 3 Tiles from the north rim and 3 from the west
 * rim, the Starting area of the Enemies' side in the 4 columns and 4 rows of the north-west corner, every other Tile in
 * that of the Agents' side, and the Pieces that the controls of the Shot tab put round the target.
 */
import {
  STARTING_AREA_LETTERS,
  edgeOf,
  emptyCombatMap,
  withEdgePiece,
  withTileObject,
  type CombatMap,
  type TilePosition,
} from './map.ts';
import type { PieceKinds } from './pieces.ts';

/** SSIM, Ground: how many columns and rows the ground has. */
export const SHOOTING_GROUND_SIZE = 54;

/** SSIM, Ground: the Tile the target stands on, with 3 Tiles between it and the north rim and 3 between it and the west. */
export const SHOOTING_TARGET_TILE: TilePosition = { x: 3, y: 3 };

/** SSIM, Ground: how many columns and rows of the north-west corner the Starting area of the Enemies' side has. */
const ENEMIES_AREA_SIZE = 4;

/** SSIM, Ground, Edge: what stands on the south Edge of the target's Tile. */
export type ShootingEdge = 'none' | 'halfWall1' | 'halfWall3' | 'wall1' | 'wallWithWindow';

export const SHOOTING_EDGES: readonly ShootingEdge[] = [
  'none',
  'halfWall1',
  'halfWall3',
  'wall1',
  'wallWithWindow',
];

/** SSIM, Ground: what the controls of the Shot tab put round the target. */
export interface ShootingGroundOptions {
  /** Sandbags on the Tile south of the target. */
  readonly sandbags: boolean;
  /** What stands on the south Edge of the target's Tile; it is left out while `wallToLeanFrom` is on. */
  readonly edge: ShootingEdge;
  /** A Wall on the south Edges of the target's Tile and of every Tile west of it, past whose end the target leans east. */
  readonly wallToLeanFrom: boolean;
}

/** The kinds of Piece of the Game build that the ground is built of. */
const SANDBAGS = 'sandbags';
const HALF_WALL = 'half_wall';
const WALL = 'wall';
const WALL_WITH_WINDOW = 'wall_with_window';

/** SSIM, Ground: the Combat map of the Shooting simulator with the Pieces that the options put round the target. */
export function shootingGround(kinds: PieceKinds, options: ShootingGroundOptions): CombatMap {
  const size = SHOOTING_GROUND_SIZE;
  const target = SHOOTING_TARGET_TILE;
  const empty = emptyCombatMap('shooting_ground', 'Shooting ground', size, size);
  const row = (y: number): string =>
    Array.from({ length: size }, (_, x) =>
      x < ENEMIES_AREA_SIZE && y < ENEMIES_AREA_SIZE
        ? STARTING_AREA_LETTERS.enemies
        : STARTING_AREA_LETTERS.agents,
    ).join('');
  let map: CombatMap = { ...empty, startingAreas: Array.from({ length: size }, (_, y) => row(y)) };
  const south = (x: number, kind: string): void => {
    map = withEdgePiece(map, edgeOf({ x, y: target.y }, 'south'), { kind, variant: null });
  };
  if (options.wallToLeanFrom) {
    for (let x = 0; x <= target.x; x += 1) {
      south(x, WALL);
    }
  } else {
    switch (options.edge) {
      case 'none':
        break;
      case 'halfWall1':
        south(target.x, HALF_WALL);
        break;
      case 'halfWall3':
        for (const x of [target.x - 1, target.x, target.x + 1]) {
          south(x, HALF_WALL);
        }
        break;
      case 'wall1':
        south(target.x, WALL);
        break;
      case 'wallWithWindow':
        south(target.x, WALL_WITH_WINDOW);
        break;
    }
  }
  if (options.sandbags) {
    map = withTileObject(map, kinds, { x: target.x, y: target.y + 1 }, { kind: SANDBAGS });
  }
  return map;
}
