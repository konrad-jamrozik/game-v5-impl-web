/**
 * SSIM, Ground: the Combat map on which the Shooting simulator measures shots, which it builds and which is not
 * content: 54 columns and 54 rows of bare floor, built round the target's Tile, which opens 3 Tiles from the north rim
 * and 3 from the west rim. The Starting area of the Enemies' side is the 9 Tiles of the 3 columns and 3 rows around the
 * target's Tile, moved inward where the rim cuts them, every other Tile is in that of the Agents' side, and the Pieces
 * that the controls of the Shot tab put round the target stand where they lie on the ground, a Piece past the rim left
 * out.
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

/** SSIM, Ground: the Tile the target opens on, with 3 Tiles between it and the north rim and 3 between it and the west. */
export const SHOOTING_TARGET_TILE: TilePosition = { x: 3, y: 3 };

/** SSIM, Ground: how many columns and rows round the target's Tile the Starting area of the Enemies' side has. */
const ENEMIES_AREA_SIZE = 3;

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

/** Whether a Tile lies on the ground. */
const onGround = (tile: TilePosition): boolean =>
  tile.x >= 0 && tile.y >= 0 && tile.x < SHOOTING_GROUND_SIZE && tile.y < SHOOTING_GROUND_SIZE;

/**
 * SSIM, Ground: the first column or row of the Starting area of the Enemies' side, the one before the target's, moved
 * inward where the rim cuts the area.
 */
const areaStart = (at: number): number =>
  Math.min(SHOOTING_GROUND_SIZE - ENEMIES_AREA_SIZE, Math.max(0, at - 1));

/**
 * SSIM, Ground: the Combat map of the Shooting simulator with the target on `target`, which must lie on the ground,
 * and the Pieces that the options put round it.
 */
export function shootingGround(
  kinds: PieceKinds,
  target: TilePosition,
  options: ShootingGroundOptions,
): CombatMap {
  const size = SHOOTING_GROUND_SIZE;
  const empty = emptyCombatMap('shooting_ground', 'Shooting ground', size, size);
  const left = areaStart(target.x);
  const top = areaStart(target.y);
  const inArea = (at: number, start: number): boolean => at >= start && at < start + ENEMIES_AREA_SIZE;
  const row = (y: number): string =>
    Array.from({ length: size }, (_, x) =>
      inArea(x, left) && inArea(y, top) ? STARTING_AREA_LETTERS.enemies : STARTING_AREA_LETTERS.agents,
    ).join('');
  let map: CombatMap = { ...empty, startingAreas: Array.from({ length: size }, (_, y) => row(y)) };
  // A Piece on the south Edge of a Tile that does not lie on the ground would stand past the rim.
  const south = (x: number, kind: string): void => {
    const tile = { x, y: target.y };
    if (onGround(tile)) {
      map = withEdgePiece(map, edgeOf(tile, 'south'), { kind, variant: null });
    }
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
  const sandbags = { x: target.x, y: target.y + 1 };
  if (options.sandbags && onGround(sandbags)) {
    map = withTileObject(map, kinds, sandbags, { kind: SANDBAGS });
  }
  return map;
}
