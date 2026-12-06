/**
 * TCOMBAT: what the ground of a Combat map decides between two Tiles: the Facing of a direction, Line of sight, the
 * Height of the sides of a Tile, where a Lean out is allowed, and the Field of view. Every answer but the Field of
 * view of a Scoped shot is computed in whole numbers, so that it is the same on every machine. A Combat map handed in
 * is the ground as it stands: an Open Door is a Doorway on it.
 */
import { must } from '../../../kernel/index.ts';
import {
  edgePieceAt,
  edgePieceOn,
  hasTile,
  neighbourTile,
  tileObjectAt,
  type CombatMap,
  type Direction,
  type TilePosition,
} from './map.ts';
import { pieceHeightOf, stopsBelow, type PieceHeight } from './pieces.ts';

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

/** TCOMBAT, Line of sight: what the rule reads of the ground, i.e. where Sight is Blocked. */
export interface SightGround {
  /** Whether the Edge piece on the west Edge of the Tile in column `x` of row `y` has Sight Blocked. */
  readonly westBlocked: (x: number, y: number) => boolean;
  /** The same for its north Edge. */
  readonly northBlocked: (x: number, y: number) => boolean;
  /** Whether the Tile object on that Tile has Sight Blocked. */
  readonly tileBlocked: (x: number, y: number) => boolean;
}

/** Where Sight is Blocked on a Combat map, read from the Combat map each time. */
export function sightGroundOf(map: CombatMap): SightGround {
  return {
    westBlocked: (x, y) => edgePieceOn(map, { line: 'west', x, y })?.sight === 'blocked',
    northBlocked: (x, y) => edgePieceOn(map, { line: 'north', x, y })?.sight === 'blocked',
    tileBlocked: (x, y) => tileObjectAt(map, { x, y })?.sight === 'blocked',
  };
}

/** The greatest whole number that is at most `numerator / denominator`, in whole numbers. */
function floorDiv(numerator: number, denominator: number): number {
  const quotient = Math.trunc(numerator / denominator);
  return quotient * denominator !== numerator && numerator < 0 !== denominator < 0 ? quotient - 1 : quotient;
}

/**
 * TCOMBAT, Line of sight: whether two Tiles of the ground have Line of sight, i.e. the straight line between their
 * centres is blocked nowhere. It is the same for both, because the same line serves both. It is the one implementation
 * of the rule; `lineOfSight` asks it for a Combat map, and the ground of a Tactical combat for what it keeps.
 *
 * The line is walked in half Tiles, so that the centres and the grid lines are whole numbers: the centre of the Tile
 * in column x is at 2x + 1, and the grid line west of it at 2x. The line crosses each grid line between the two
 * centres once: in the middle of an Edge, or exactly at a corner of four Tiles, where the corner rule decides.
 */
export function lineOfSightOn(
  ground: SightGround,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
): boolean {
  const ax = 2 * fromX + 1;
  const ay = 2 * fromY + 1;
  const dx = 2 * (toX - fromX);
  const dy = 2 * (toY - fromY);
  // Tiles: the line is blocked where it passes over a Tile, other than the two it joins, whose Tile object has Sight
  // Blocked.
  const blockedOver = (x: number, y: number): boolean =>
    !(x === fromX && y === fromY) && !(x === toX && y === toY) && ground.tileBlocked(x, y);

  // The grid lines that run from north to south, each between two columns.
  for (let column = Math.min(fromX, toX) + 1; column <= Math.max(fromX, toX); column += 1) {
    // Where the line meets the grid line at 2 × column: its row position times dx.
    const yTimesDx = ay * dx + (2 * column - ax) * dy;
    if (yTimesDx % (2 * dx) === 0) {
      // Corners: the line passes exactly through a corner of four Tiles, from the Tile before it to the Tile after.
      const row = yTimesDx / (2 * dx);
      const beforeX = dx > 0 ? column - 1 : column;
      const beforeY = dy > 0 ? row - 1 : row;
      const afterX = dx > 0 ? column : column - 1;
      const afterY = dy > 0 ? row : row - 1;
      // The two ways around the corner, one over each of the other two Tiles: over the Tile, and across the Edge it
      // shares with the Tile before and the one it shares with the Tile after.
      const oneWay =
        ground.tileBlocked(beforeX, afterY) ||
        ground.northBlocked(beforeX, row) ||
        ground.westBlocked(column, afterY);
      const otherWay =
        ground.tileBlocked(afterX, beforeY) ||
        ground.westBlocked(column, beforeY) ||
        ground.northBlocked(afterX, row);
      if ((oneWay && otherWay) || blockedOver(beforeX, beforeY) || blockedOver(afterX, afterY)) {
        return false;
      }
    } else {
      const row = floorDiv(yTimesDx, 2 * dx);
      // Edges: the line crosses the Edge between the two Tiles of this row on either side of the grid line.
      if (ground.westBlocked(column, row) || blockedOver(column - 1, row) || blockedOver(column, row)) {
        return false;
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
    if (ground.northBlocked(column, row) || blockedOver(column, row - 1) || blockedOver(column, row)) {
      return false;
    }
  }
  return true;
}

/** TCOMBAT, Line of sight: whether two Tiles of a Combat map have Line of sight; see `lineOfSightOn`. */
export function lineOfSight(map: CombatMap, a: TilePosition, b: TilePosition): boolean {
  return hasTile(map, a) && hasTile(map, b) && lineOfSightOn(sightGroundOf(map), a.x, a.y, b.x, b.y);
}

/**
 * TCOMBAT, Pieces, Height: the greater of two Heights: Full is greater than every number, and every number greater
 * than None.
 */
export function greaterHeight(a: PieceHeight, b: PieceHeight): PieceHeight {
  return pieceHeightOf(Math.max(stopsBelow({ stops: a }), stopsBelow({ stops: b })));
}

/**
 * TCOMBAT, Tactical combat in the Session API: the Height of a side of a Tile: the greater of the Height of the Edge
 * piece on the Edge of that side and the Height of the Tile object on the Tile beyond that Edge; None with neither.
 */
export function heightOfSide(map: CombatMap, tile: TilePosition, side: Direction): PieceHeight {
  const beyond = neighbourTile(map, tile, side);
  return greaterHeight(
    edgePieceAt(map, tile, side)?.stops ?? 'none',
    beyond === null ? 'none' : (tileObjectAt(map, beyond)?.stops ?? 'none'),
  );
}

/** The Height of each of the four sides of a Tile. */
export function heightOfSides(map: CombatMap, tile: TilePosition): Record<Direction, PieceHeight> {
  return {
    north: heightOfSide(map, tile, 'north'),
    east: heightOfSide(map, tile, 'east'),
    south: heightOfSide(map, tile, 'south'),
    west: heightOfSide(map, tile, 'west'),
  };
}

/**
 * TCOMBAT, Kneeling and Lean: whether the ground allows a Lean out from a Tile toward a direction: the Edge that way
 * holds no Edge piece or one whose Height is None, and the Tile beyond it is a Tile of the Combat map that holds no
 * Tile object.
 */
export function leanAllowed(map: CombatMap, tile: TilePosition, direction: Direction): boolean {
  const beyond = neighbourTile(map, tile, direction);
  return (
    beyond !== null &&
    stopsBelow(edgePieceAt(map, tile, direction)) === 0 &&
    tileObjectAt(map, beyond) === null
  );
}

/**
 * TAI, Body on a Tile: whether a Tile has a Lean past a corner toward a direction: the rules allow a Lean out from it
 * that way and, for one of the two directions square to that one, a Piece with Sight Blocked stands on that side of
 * the Tile and none on that side of the Tile toward which the Lean goes. A Piece stands on a side of a Tile when it is
 * the Edge piece of that Edge or the Tile object of the Tile beyond it.
 */
export function leansPastCorner(map: CombatMap, tile: TilePosition, direction: Direction): boolean {
  const beyond = neighbourTile(map, tile, direction);
  if (beyond === null || !leanAllowed(map, tile, direction)) {
    return false;
  }
  const blockedOn = (of: TilePosition, side: Direction): boolean => {
    const next = neighbourTile(map, of, side);
    return (
      edgePieceAt(map, of, side)?.sight === 'blocked' ||
      (next !== null && tileObjectAt(map, next)?.sight === 'blocked')
    );
  };
  const square: readonly Direction[] =
    direction === 'north' || direction === 'south' ? ['west', 'east'] : ['north', 'south'];
  // "None" is read as no Piece with Sight Blocked: past a Piece with Sight Open, e.g. a Half-wall, the Lean still
  // lets the Combatant see and shoot.
  return square.some((side) => blockedOn(tile, side) && !blockedOn(beyond, side));
}

/**
 * TCOMBAT, Pieces, Height: how high the Pieces of a ground stop a shot, in Voxels as `stopsBelow` gives them: of the
 * Edge piece on the west Edge and on the north Edge of a Tile, and of the Tile object on it.
 */
export interface HeightGround {
  readonly westHeight: (x: number, y: number) => number;
  readonly northHeight: (x: number, y: number) => number;
  readonly tileHeight: (x: number, y: number) => number;
}

/** How high the Pieces of a Combat map stop a shot, read from the Combat map each time. */
export function heightGroundOf(map: CombatMap): HeightGround {
  return {
    westHeight: (x, y) => stopsBelow(edgePieceOn(map, { line: 'west', x, y })),
    northHeight: (x, y) => stopsBelow(edgePieceOn(map, { line: 'north', x, y })),
    tileHeight: (x, y) => stopsBelow(tileObjectAt(map, { x, y })),
  };
}

/**
 * TAI, Sheltered Tiles: whether the Tile `to` shelters a Combatant against an opponent on the Tile `from`: a Piece
 * that stops a shot stands between them at the Tile, i.e. a Piece beside `to` whose Height is not None, which is not
 * beside `from`, and which the straight line between the centres of the two Tiles meets. Where that line passes
 * exactly through a corner of four Tiles, each of the two ways around the corner must hold such a Piece. The line is
 * walked as `lineOfSightOn` walks it.
 */
export function shelterOnLine(
  ground: HeightGround,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
): boolean {
  const ax = 2 * fromX + 1;
  const ay = 2 * fromY + 1;
  const dx = 2 * (toX - fromX);
  const dy = 2 * (toY - fromY);
  const isFrom = (x: number, y: number): boolean => x === fromX && y === fromY;
  const isTo = (x: number, y: number): boolean => x === toX && y === toY;
  // An Edge piece is beside the two Tiles of its Edge.
  const west = (column: number, row: number): boolean =>
    ground.westHeight(column, row) > 0 &&
    (isTo(column - 1, row) || isTo(column, row)) &&
    !(isFrom(column - 1, row) || isFrom(column, row));
  const north = (column: number, row: number): boolean =>
    ground.northHeight(column, row) > 0 &&
    (isTo(column, row - 1) || isTo(column, row)) &&
    !(isFrom(column, row - 1) || isFrom(column, row));
  // A Tile object is beside the four Tiles that share an Edge with its Tile. The two Tiles the line joins hold none.
  const over = (x: number, y: number): boolean =>
    !isFrom(x, y) &&
    !isTo(x, y) &&
    ground.tileHeight(x, y) > 0 &&
    Math.abs(x - toX) + Math.abs(y - toY) === 1 &&
    Math.abs(x - fromX) + Math.abs(y - fromY) !== 1;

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

/** TAI, Sheltered Tiles: whether a Tile of a Combat map shelters a Combatant against one on another; see `shelterOnLine`. */
export function sheltersAgainst(map: CombatMap, tile: TilePosition, from: TilePosition): boolean {
  return shelterOnLine(heightGroundOf(map), from.x, from.y, tile.x, tile.y);
}

/**
 * TCOMBAT, Field of view: whether a Tile lies in the Field of view of a Combatant on `tile` with `facing`: its own
 * Tile, and every Tile whose centre lies in a direction at most 60° away from the Facing. The cosine of 60° is one
 * half, so the angle is at most 60° exactly when the two directions point the same way and
 * 4 × (d · f)² ≥ |d|² × |f|², which is worked out in whole numbers.
 */
export function inFieldOfView(tile: TilePosition, facing: Facing, other: TilePosition): boolean {
  const dx = other.x - tile.x;
  const dy = other.y - tile.y;
  if (dx === 0 && dy === 0) {
    return true;
  }
  const step = FACING_STEPS[facing];
  const dot = dx * step.x + dy * step.y;
  return dot > 0 && 4 * dot * dot >= (dx * dx + dy * dy) * (step.x * step.x + step.y * step.y);
}

/**
 * TCOMBAT, Field of view, during the Aim of a Scoped shot: whether a Tile lies in the Field of view of a shooter on
 * `tile` whose target stands on `target`: its own Tile, and every Tile in a direction at most `degrees` away from the
 * direction to the Tile of its target. The angle is at most `degrees`, which is at most 60, exactly when the two
 * directions point the same way and (d · t)² ≥ cos²(degrees) × |d|² × |t|².
 */
export function inScopedFieldOfView(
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
  const cosine = Math.cos((degrees * Math.PI) / 180);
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
  const lengths = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  if (lengths === 0) {
    return 0;
  }
  return (Math.atan2(Math.abs(ux * vy - uy * vx), ux * vx + uy * vy) * 180) / Math.PI;
}
