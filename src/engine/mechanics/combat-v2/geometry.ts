/**
 * TCOMBAT: what the ground of a Combat map decides between two Tiles: the Facing of a direction, whether one would
 * have the other in sight, where a Lean out is allowed, and whether one lies in front of a Combatant on the other.
 * Every answer but what lies in front of a shooter during the Aim of a Scoped shot is computed in
 * whole numbers, so that it is the same on every machine. The Pieces handed in are those of the ground as it stands:
 * an Open Door is a Piece of the kind its Door opens as.
 */
import { atan2, cos, hypot, must } from '../../../kernel/index.ts';
import {
  edgePieceAt,
  edgePieceOn,
  hasTile,
  neighbourTile,
  objectBeside,
  tileObjectAt,
  type Direction,
  type Layout,
  type TilePosition,
} from './map.ts';

/** TCOMBAT, Glossary: the direction a Combatant looks toward. */
export type Facing =
  | 'north'
  | 'northEast'
  | 'east'
  | 'southEast'
  | 'south'
  | 'southWest'
  | 'west'
  | 'northWest';

/** The eight Facings, clockwise from north, so that neighbours in the list are 45° apart. */
export const FACINGS: readonly Facing[] = [
  'north',
  'northEast',
  'east',
  'southEast',
  'south',
  'southWest',
  'west',
  'northWest',
];

/** The Facings as the Glossary names them. */
export const FACING_NAMES: Readonly<Record<Facing, string>> = {
  north: 'north',
  northEast: 'north-east',
  east: 'east',
  southEast: 'south-east',
  south: 'south',
  southWest: 'south-west',
  west: 'west',
  northWest: 'north-west',
};

/** The Step of each Facing: columns grow to the east and rows to the south. */
const FACING_STEPS: Readonly<Record<Facing, TilePosition>> = {
  north: { x: 0, y: -1 },
  northEast: { x: 1, y: -1 },
  east: { x: 1, y: 0 },
  southEast: { x: 1, y: 1 },
  south: { x: 0, y: 1 },
  southWest: { x: -1, y: 1 },
  west: { x: -1, y: 0 },
  northWest: { x: -1, y: -1 },
};

/** How far one Tile of a Facing lies in columns and in rows. */
export function facingStep(facing: Facing): TilePosition {
  return FACING_STEPS[facing];
}

/** The Tile one Step from a Tile toward a Facing, which may lie outside every Combat map. */
export function tileToward(tile: TilePosition, facing: Facing): TilePosition {
  const step = FACING_STEPS[facing];
  return { x: tile.x + step.x, y: tile.y + step.y };
}

/** The Facing of the Step from a Tile to one of the eight Tiles around it, or null when `to` is no such Tile. */
export function facingOfStep(from: TilePosition, to: TilePosition): Facing | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return FACINGS.find((facing) => FACING_STEPS[facing].x === dx && FACING_STEPS[facing].y === dy) ?? null;
}

/** The Facing a number of 45° turns clockwise from another; a negative number turns the other way. */
export function rotatedFacing(facing: Facing, eighths: number): Facing {
  const index = (((FACINGS.indexOf(facing) + eighths) % 8) + 8) % 8;
  return must(FACINGS[index], 'a Facing');
}

/** TCOMBAT, Rotation: the number of 45° between two Facings, counted the shorter way round: from 0 to 4. */
export function eighthsBetween(from: Facing, to: Facing): number {
  const apart = Math.abs(FACINGS.indexOf(from) - FACINGS.indexOf(to));
  return Math.min(apart, 8 - apart);
}

/**
 * TCOMBAT, Placement, Start: the Facing nearest to a direction given in columns east and rows south, and north for no
 * direction. A direction is nearer to a diagonal Facing than to a straight one when it lies more than 22.5° from the
 * straight one, i.e. when the smaller of its two parts is more than √2 − 1 of the larger, which in whole numbers is
 * (smaller + larger)² > 2 × larger².
 */
export function facingNearest(dx: number, dy: number): Facing {
  if (dx === 0 && dy === 0) {
    return 'north';
  }
  const smaller = Math.min(Math.abs(dx), Math.abs(dy));
  const larger = Math.max(Math.abs(dx), Math.abs(dy));
  const diagonal = (smaller + larger) ** 2 > 2 * larger ** 2;
  const x = diagonal || Math.abs(dx) > Math.abs(dy) ? Math.sign(dx) : 0;
  const y = diagonal || Math.abs(dy) >= Math.abs(dx) ? Math.sign(dy) : 0;
  return must(
    FACINGS.find((facing) => FACING_STEPS[facing].x === x && FACING_STEPS[facing].y === y),
    'the Facing of a direction',
  );
}

/** TCOMBAT, Line of sight: what the rule of a blocked line reads of the ground, i.e. where Sight is Blocked. */
export interface SightGround {
  /** Whether the Edge piece on the west Edge of the Tile in column `x` of row `y` has Sight Blocked. */
  readonly westBlocked: (x: number, y: number) => boolean;
  /** The same for its north Edge. */
  readonly northBlocked: (x: number, y: number) => boolean;
  /** Whether the Tile object on that Tile has Sight Blocked. */
  readonly tileBlocked: (x: number, y: number) => boolean;
}

/** Where Sight is Blocked among the Pieces of a Combat map, read from them each time. */
export function sightGroundOf(map: Layout): SightGround {
  return {
    westBlocked: (x, y) => edgePieceOn(map, { line: 'west', x, y })?.kind.sight === 'blocked',
    northBlocked: (x, y) => edgePieceOn(map, { line: 'north', x, y })?.kind.sight === 'blocked',
    tileBlocked: (x, y) => tileObjectAt(map, { x, y })?.kind.sight === 'blocked',
  };
}

/** The greatest whole number that is at most `numerator / denominator`, in whole numbers. */
function floorDiv(numerator: number, denominator: number): number {
  const quotient = Math.trunc(numerator / denominator);
  return quotient * denominator !== numerator && numerator < 0 !== denominator < 0 ? quotient - 1 : quotient;
}

/** What a check of `lineChecksOf` reads at a Tile: its west Edge piece, its north Edge piece, or its Tile object. */
export const WEST_SIGHT = 1;
export const NORTH_SIGHT = 2;
export const TILE_SIGHT = 4;

/**
 * TCOMBAT, Line of sight: what the straight line between the centres of two Tiles reads, the second `dx` columns east
 * and `dy` rows south of the first, each check as a triple of a column and a row from the first Tile and the
 * `WEST_SIGHT`, `NORTH_SIGHT`, or `TILE_SIGHT` read there. The line is blocked where Sight is Blocked at any check of
 * `singles`, or, for any corner in `corners`, on both of its ways, each of three checks. A line reads the same checks
 * from wherever it starts, so the ground of a Tactical combat keeps them for each `dx` and `dy` within the sight
 * range. It is the one implementation of the rule; `lineUnblockedOn` reads it for a Combat map, and the ground of a
 * Tactical combat for what it keeps.
 *
 * The line is walked in half Tiles, so that the centres and the grid lines are whole numbers: the centre of the Tile
 * in column x is at 2x + 1, and the grid line west of it at 2x. The line crosses each grid line between the two
 * centres once: in the middle of an Edge, or exactly at a corner of four Tiles, where the corner rule decides.
 */
export function lineChecksOf(
  dx: number,
  dy: number,
): {
  readonly singles: readonly number[];
  readonly corners: readonly number[];
} {
  const singles: number[] = [];
  const corners: number[] = [];
  const ax = 1;
  const ay = 1;
  const twiceDx = 2 * dx;
  const twiceDy = 2 * dy;
  // Tiles: the line is blocked where it passes over a Tile, other than the two it joins, whose Tile object has Sight
  // Blocked.
  const over = (x: number, y: number): void => {
    if (!(x === 0 && y === 0) && !(x === dx && y === dy)) {
      singles.push(x, y, TILE_SIGHT);
    }
  };

  // The grid lines that run from north to south, each between two columns.
  for (let column = Math.min(0, dx) + 1; column <= Math.max(0, dx); column += 1) {
    // Where the line meets the grid line at 2 × column: its row position times twiceDx.
    const yTimesDx = ay * twiceDx + (2 * column - ax) * twiceDy;
    if (yTimesDx % (2 * twiceDx) === 0) {
      // Corners: the line passes exactly through a corner of four Tiles, from the Tile before it to the Tile after.
      const row = yTimesDx / (2 * twiceDx);
      const beforeX = twiceDx > 0 ? column - 1 : column;
      const beforeY = twiceDy > 0 ? row - 1 : row;
      const afterX = twiceDx > 0 ? column : column - 1;
      const afterY = twiceDy > 0 ? row : row - 1;
      // The two ways around the corner, one over each of the other two Tiles: over the Tile, and across the Edge it
      // shares with the Tile before and the one it shares with the Tile after.
      corners.push(beforeX, afterY, TILE_SIGHT, beforeX, row, NORTH_SIGHT, column, afterY, WEST_SIGHT);
      corners.push(afterX, beforeY, TILE_SIGHT, column, beforeY, WEST_SIGHT, afterX, row, NORTH_SIGHT);
      over(beforeX, beforeY);
      over(afterX, afterY);
    } else {
      const row = floorDiv(yTimesDx, 2 * twiceDx);
      // Edges: the line crosses the Edge between the two Tiles of this row on either side of the grid line.
      singles.push(column, row, WEST_SIGHT);
      over(column - 1, row);
      over(column, row);
    }
  }
  // The grid lines that run from west to east, each between two rows. A corner was met above.
  for (let row = Math.min(0, dy) + 1; row <= Math.max(0, dy); row += 1) {
    const xTimesDy = ax * twiceDy + (2 * row - ay) * twiceDx;
    if (xTimesDy % (2 * twiceDy) === 0) {
      continue;
    }
    const column = floorDiv(xTimesDy, 2 * twiceDy);
    singles.push(column, row, NORTH_SIGHT);
    over(column, row - 1);
    over(column, row);
  }
  return { singles, corners };
}

/**
 * TCOMBAT, Line of sight: whether one Tile of the ground would have another in sight, i.e. the straight line between
 * their centres is blocked nowhere, by the checks of `lineChecksOf`. It is the same for both, because the same line
 * serves both.
 */
export function lineUnblockedOn(
  ground: SightGround,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
): boolean {
  const { singles, corners } = lineChecksOf(toX - fromX, toY - fromY);
  const blockedAt = (checks: readonly number[], at: number): boolean => {
    const x = fromX + (checks[at] as number);
    const y = fromY + (checks[at + 1] as number);
    const read = checks[at + 2] as number;
    return read === WEST_SIGHT
      ? ground.westBlocked(x, y)
      : read === NORTH_SIGHT
        ? ground.northBlocked(x, y)
        : ground.tileBlocked(x, y);
  };
  for (let at = 0; at < singles.length; at += 3) {
    if (blockedAt(singles, at)) {
      return false;
    }
  }
  for (let at = 0; at < corners.length; at += 18) {
    const oneWay = blockedAt(corners, at) || blockedAt(corners, at + 3) || blockedAt(corners, at + 6);
    if (
      oneWay &&
      (blockedAt(corners, at + 9) || blockedAt(corners, at + 12) || blockedAt(corners, at + 15))
    ) {
      return false;
    }
  }
  return true;
}

/**
 * TCOMBAT, Line of sight: whether the straight line between two Tiles of a Combat map crosses nothing that blocks it;
 * see `lineUnblockedOn`. One Tile would have the other in sight when, besides, they lie at a distance of at most
 * `sight_range`, which the ground of a Tactical combat asks too; see `hasSight`.
 */
export function wouldHaveInSight(map: Layout, a: TilePosition, b: TilePosition): boolean {
  return hasTile(map, a) && hasTile(map, b) && lineUnblockedOn(sightGroundOf(map), a.x, a.y, b.x, b.y);
}

/**
 * TCOMBAT, Kneeling and Lean: whether the ground allows a Lean out from a Tile toward a direction: the Edge that way
 * holds no Edge piece or one whose Movement and Sight are both Open, e.g. a Doorway, and the Tile beyond it is a Tile
 * of the Combat map that holds no Tile object.
 */
export function leanAllowed(map: Layout, tile: TilePosition, direction: Direction): boolean {
  const beyond = neighbourTile(map, tile, direction);
  const piece = edgePieceAt(map, tile, direction);
  return (
    beyond !== null &&
    (piece === null || (piece.kind.movement === 'open' && piece.kind.sight === 'open')) &&
    tileObjectAt(map, beyond) === null
  );
}

/**
 * TAI, How a Combatant does their Job: whether a Tile has a Lean past a corner toward a direction: the rules allow a Lean
 * out from it that way and, for one of the two directions square to that one, a Piece with Sight Blocked stands on that
 * side of the Tile and none on that side of the Tile toward which the Lean goes. A Piece stands on a side of a Tile when
 * it is the Edge piece of that Edge or the Tile object of the Tile beyond it.
 */
export function leansPastCorner(map: Layout, tile: TilePosition, direction: Direction): boolean {
  const beyond = neighbourTile(map, tile, direction);
  if (beyond === null || !leanAllowed(map, tile, direction)) {
    return false;
  }
  const blockedOn = (of: TilePosition, side: Direction): boolean => {
    const next = neighbourTile(map, of, side);
    return (
      edgePieceAt(map, of, side)?.kind.sight === 'blocked' ||
      (next !== null && tileObjectAt(map, next)?.kind.sight === 'blocked')
    );
  };
  const square: readonly Direction[] =
    direction === 'north' || direction === 'south' ? ['west', 'east'] : ['north', 'south'];
  // "None" is read as no Piece with Sight Blocked: past a Piece with Sight Open, e.g. a Half-wall, the Lean still
  // lets the Combatant see and shoot.
  return square.some((side) => blockedOn(tile, side) && !blockedOn(beyond, side));
}

/**
 * TAI, How a Combatant does their Job: whether the Tile `to` shelters a Combatant against an opponent on the Tile `from`:
 * a Piece that stops a shot stands between them at the Tile, i.e. a Piece beside `to` whose kind `shelters`, which is not
 * beside `from`, and which the straight line between the centres of the two Tiles meets: the line crosses its Edge or
 * passes over a Tile it fills. Where that line passes exactly through a corner of four Tiles, each of the two ways around
 * the corner must hold such a Piece. The line is walked as `lineChecksOf` walks it.
 */
export function shelterOnLine(map: Layout, fromX: number, fromY: number, toX: number, toY: number): boolean {
  const { width, height, northEdges, westEdges, objects, objectOn } = map;
  const ax = 2 * fromX + 1;
  const ay = 2 * fromY + 1;
  const dx = 2 * (toX - fromX);
  const dy = 2 * (toY - fromY);
  const isFrom = (x: number, y: number): boolean => x === fromX && y === fromY;
  const isTo = (x: number, y: number): boolean => x === toX && y === toY;
  // An Edge piece is beside the two Tiles of its Edge.
  const west = (column: number, row: number): boolean =>
    westEdges[row * (width + 1) + column]?.kind.shelters === true &&
    (isTo(column - 1, row) || isTo(column, row)) &&
    !(isFrom(column - 1, row) || isFrom(column, row));
  const north = (column: number, row: number): boolean =>
    northEdges[row * width + column]?.kind.shelters === true &&
    (isTo(column, row - 1) || isTo(column, row)) &&
    !(isFrom(column, row - 1) || isFrom(column, row));
  // A Tile object is beside each Tile that shares an Edge with a Tile it fills. The two Tiles the line joins hold none.
  const over = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= width || y >= height) {
      return false;
    }
    const object = objects[objectOn[y * width + x] as number];
    return (
      object !== undefined &&
      object.kind.shelters &&
      objectBeside(object, toX, toY) &&
      !objectBeside(object, fromX, fromY)
    );
  };

  // The grid lines that run from north to south, each between two columns.
  for (let column = Math.min(fromX, toX) + 1; column <= Math.max(fromX, toX); column += 1) {
    const yTimesDx = ay * dx + (2 * column - ax) * dy;
    if (yTimesDx % (2 * dx) === 0) {
      // Corners: each of the two ways holds its Tile object and the Edge pieces on its two Edges.
      const row = yTimesDx / (2 * dx);
      const beforeX = dx > 0 ? column - 1 : column;
      const beforeY = dy > 0 ? row - 1 : row;
      const afterX = dx > 0 ? column : column - 1;
      const afterY = dy > 0 ? row : row - 1;
      const oneWay = over(beforeX, afterY) || north(beforeX, row) || west(column, afterY);
      const otherWay = over(afterX, beforeY) || west(column, beforeY) || north(afterX, row);
      if ((oneWay && otherWay) || over(beforeX, beforeY) || over(afterX, afterY)) {
        return true;
      }
    } else {
      const row = floorDiv(yTimesDx, 2 * dx);
      if (west(column, row) || over(column - 1, row) || over(column, row)) {
        return true;
      }
    }
  }
  // The grid lines that run from west to east, each between two rows. A corner was met above.
  for (let row = Math.min(fromY, toY) + 1; row <= Math.max(fromY, toY); row += 1) {
    const xTimesDy = ax * dy + (2 * row - ay) * dx;
    if (xTimesDy % (2 * dy) === 0) {
      continue;
    }
    const column = floorDiv(xTimesDy, 2 * dy);
    if (north(column, row) || over(column, row - 1) || over(column, row)) {
      return true;
    }
  }
  return false;
}

/**
 * TAI, How a Combatant does their Job: whether a Tile of a Combat map shelters a Combatant against one on another; see
 * `shelterOnLine`.
 */
export function sheltersAgainst(map: Layout, tile: TilePosition, from: TilePosition): boolean {
  return shelterOnLine(map, from.x, from.y, tile.x, tile.y);
}

/**
 * TCOMBAT, Line of sight: whether a Tile lies in front of a Combatant on `tile` with `facing`: their own Tile, and every
 * Tile whose centre lies in a direction at most 60° away from the Facing. The cosine of 60° is one half, so the angle is
 * at most 60° exactly when the two directions point the same way and 4 × (d · f)² ≥ |d|² × |f|², which is worked out in
 * whole numbers.
 */
export const inFront = (tile: TilePosition, facing: Facing, other: TilePosition): boolean =>
  isAhead(FACING_STEPS[facing], other.x - tile.x, other.y - tile.y);

/** The same for what lies `dx` columns east and `dy` rows south of a Combatant, by the Step of their Facing. */
export function isAhead({ x, y }: TilePosition, dx: number, dy: number): boolean {
  const dot = dx * x + dy * y;
  return (dx === 0 && dy === 0) || (dot > 0 && 4 * dot * dot >= (dx * dx + dy * dy) * (x * x + y * y));
}

/**
 * TCOMBAT, Line of sight, during the Aim of a Scoped shot: whether a Tile lies in front of a shooter on `tile` whose
 * target stands on `target`: their own Tile, and every Tile in a direction at most `degrees` away from the direction to
 * the Tile of their target. The angle is at most `degrees`, which is at most 60, exactly when the two directions point the
 * same way and (d · t)² ≥ cos²(degrees) × |d|² × |t|².
 */
export function inFrontScoped(
  tile: TilePosition,
  target: TilePosition,
  other: TilePosition,
  degrees: number,
): boolean {
  const dx = other.x - tile.x;
  const dy = other.y - tile.y;
  if (dx === 0 && dy === 0) {
    return true;
  }
  const tx = target.x - tile.x;
  const ty = target.y - tile.y;
  const dot = dx * tx + dy * ty;
  const cosine = cos((degrees * Math.PI) / 180);
  // The Tile of the target lies in it whatever a machine number rounds: there the two sides are the same product.
  return dot > 0 && dot * dot >= cosine * cosine * (dx * dx + dy * dy) * (tx * tx + ty * ty) - 1e-9;
}

/** The angle, in degrees, between the directions from one point to two others; 0 where one of them is the point. */
export function angleBetween(
  fromX: number,
  fromY: number,
  aX: number,
  aY: number,
  bX: number,
  bY: number,
): number {
  const ux = aX - fromX;
  const uy = aY - fromY;
  const vx = bX - fromX;
  const vy = bY - fromY;
  const lengths = hypot(ux, uy) * hypot(vx, vy);
  if (lengths === 0) {
    return 0;
  }
  return (atan2(Math.abs(ux * vy - uy * vx), ux * vx + uy * vy) * 180) / Math.PI;
}
