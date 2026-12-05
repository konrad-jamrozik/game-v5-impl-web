/**
 * TCOMBAT: what the ground of a Combat map decides between two Tiles: the Facing of a direction, Line of sight, the
 * cover a Tile has against another, and the Cone. Every answer is computed in whole numbers, so that it is the same
 * on every machine. A Combat map handed in is the ground as it stands: an Open Door is a Doorway on it.
 */
import { must } from '../../../kernel/index.ts';
import {
  DIRECTIONS,
  edgePieceAt,
  edgePieceOn,
  hasTile,
  neighbourTile,
  tileObjectAt,
  type CombatMap,
  type Direction,
  type EdgePosition,
  type TilePosition,
} from './map.ts';
import type { Cover } from './pieces.ts';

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

const sightBlockedOn = (map: CombatMap, edge: EdgePosition): boolean =>
  edgePieceOn(map, edge)?.sight === 'blocked';

const sightBlockedOver = (map: CombatMap, tile: TilePosition): boolean =>
  tileObjectAt(map, tile)?.sight === 'blocked';

/** The Edge between two Tiles that share one. */
function edgeBetween(a: TilePosition, b: TilePosition): EdgePosition {
  return a.y === b.y
    ? { line: 'west', x: Math.max(a.x, b.x), y: a.y }
    : { line: 'north', x: a.x, y: Math.max(a.y, b.y) };
}

/** The greatest whole number that is at most `numerator / denominator`, in whole numbers. */
function floorDiv(numerator: number, denominator: number): number {
  const quotient = Math.trunc(numerator / denominator);
  return quotient * denominator !== numerator && numerator < 0 !== denominator < 0 ? quotient - 1 : quotient;
}

/**
 * TCOMBAT, Line of sight: whether two Tiles have Line of sight, i.e. the straight line between their centres is
 * blocked nowhere. It is the same for both, because the same line serves both.
 *
 * The line is walked in half Tiles, so that the centres and the grid lines are whole numbers: the centre of the Tile
 * in column x is at 2x + 1, and the grid line west of it at 2x. The line crosses each grid line between the two
 * centres once: in the middle of an Edge, or exactly at a corner of four Tiles, where the corner rule decides.
 */
export function lineOfSight(map: CombatMap, a: TilePosition, b: TilePosition): boolean {
  if (!hasTile(map, a) || !hasTile(map, b)) {
    return false;
  }
  const ax = 2 * a.x + 1;
  const ay = 2 * a.y + 1;
  const dx = 2 * (b.x - a.x);
  const dy = 2 * (b.y - a.y);
  const key = (tile: TilePosition): number => tile.y * map.width + tile.x;
  /** The Tiles the line passes over, other than the two it joins. */
  const passed = new Map<number, TilePosition>();
  const pass = (tile: TilePosition): void => {
    if (key(tile) !== key(a) && key(tile) !== key(b)) {
      passed.set(key(tile), tile);
    }
  };

  // The grid lines that run from north to south, each between two columns.
  for (let column = Math.min(a.x, b.x) + 1; column <= Math.max(a.x, b.x); column += 1) {
    // Where the line meets the grid line at 2 × column: its row position times dx.
    const yTimesDx = ay * dx + (2 * column - ax) * dy;
    if (yTimesDx % (2 * dx) === 0) {
      // Corners: the line passes exactly through a corner of four Tiles.
      const row = yTimesDx / (2 * dx);
      const before = { x: dx > 0 ? column - 1 : column, y: dy > 0 ? row - 1 : row };
      const after = { x: dx > 0 ? column : column - 1, y: dy > 0 ? row : row - 1 };
      // The two ways around the corner, one over each of the other two Tiles.
      const ways = [
        { x: before.x, y: after.y },
        { x: after.x, y: before.y },
      ];
      const blocked = ways.every(
        (way) =>
          sightBlockedOver(map, way) ||
          sightBlockedOn(map, edgeBetween(before, way)) ||
          sightBlockedOn(map, edgeBetween(way, after)),
      );
      if (blocked) {
        return false;
      }
      pass(before);
      pass(after);
    } else {
      const row = floorDiv(yTimesDx, 2 * dx);
      // Edges: the line crosses the Edge between the two Tiles of this row on either side of the grid line.
      if (sightBlockedOn(map, { line: 'west', x: column, y: row })) {
        return false;
      }
      pass({ x: column - 1, y: row });
      pass({ x: column, y: row });
    }
  }
  // The grid lines that run from west to east, each between two rows. A corner was met above.
  for (let row = Math.min(a.y, b.y) + 1; row <= Math.max(a.y, b.y); row += 1) {
    const xTimesDy = ax * dy + (2 * row - ay) * dx;
    if (xTimesDy % (2 * dy) === 0) {
      continue;
    }
    const column = floorDiv(xTimesDy, 2 * dy);
    if (sightBlockedOn(map, { line: 'north', x: column, y: row })) {
      return false;
    }
    pass({ x: column, y: row - 1 });
    pass({ x: column, y: row });
  }
  // Tiles: the line is blocked where it passes over a Tile whose Tile object has Sight Blocked.
  for (const tile of passed.values()) {
    if (sightBlockedOver(map, tile)) {
      return false;
    }
  }
  return true;
}

const COVER_ORDER: readonly Cover[] = ['none', 'half', 'full'];

/** TCOMBAT, Cover: Full cover is greater than Half cover, and Half cover greater than None. */
export function greaterCover(a: Cover, b: Cover): Cover {
  return COVER_ORDER.indexOf(a) >= COVER_ORDER.indexOf(b) ? a : b;
}

/**
 * TCOMBAT, Cover, Cover of a side: the greater of the Cover of the Edge piece on the Edge of that side and the Cover
 * of the Tile object on the Tile beyond that Edge; None with neither.
 */
export function coverOfSide(map: CombatMap, tile: TilePosition, side: Direction): Cover {
  const beyond = neighbourTile(map, tile, side);
  return greaterCover(
    edgePieceAt(map, tile, side)?.cover ?? 'none',
    beyond === null ? 'none' : (tileObjectAt(map, beyond)?.cover ?? 'none'),
  );
}

/** The cover of each of the four sides of a Tile. */
export function coverOfSides(map: CombatMap, tile: TilePosition): Record<Direction, Cover> {
  return {
    north: coverOfSide(map, tile, 'north'),
    east: coverOfSide(map, tile, 'east'),
    south: coverOfSide(map, tile, 'south'),
    west: coverOfSide(map, tile, 'west'),
  };
}

/**
 * TCOMBAT, Cover, Beyond a side: the sides of a Tile that another Tile lies beyond: its north side when the other lies
 * in a row further north, and likewise for the other three. There are at most two, and none for the Tile itself.
 */
export function sidesBeyond(tile: TilePosition, other: TilePosition): Direction[] {
  const beyond: Record<Direction, boolean> = {
    north: other.y < tile.y,
    east: other.x > tile.x,
    south: other.y > tile.y,
    west: other.x < tile.x,
  };
  return DIRECTIONS.filter((side) => beyond[side]);
}

/**
 * TCOMBAT, Cover, Cover against a Tile: the cover a Tile has against another, the Tile an attack would come from: the
 * greatest cover among its sides that the other Tile lies beyond.
 */
export function coverAgainst(map: CombatMap, tile: TilePosition, from: TilePosition): Cover {
  return sidesBeyond(tile, from)
    .map((side) => coverOfSide(map, tile, side))
    .reduce(greaterCover, 'none');
}

/**
 * TCOMBAT, Cone: whether a Tile lies in the Cone of a Combatant on `tile` with `facing`: its own Tile, and every Tile
 * whose centre lies in a direction at most 60° away from the Facing. The cosine of 60° is one half, so the angle is at
 * most 60° exactly when the two directions point the same way and 4 × (d · f)² ≥ |d|² × |f|².
 */
export function inCone(tile: TilePosition, facing: Facing, other: TilePosition): boolean {
  const dx = other.x - tile.x;
  const dy = other.y - tile.y;
  if (dx === 0 && dy === 0) {
    return true;
  }
  const step = FACING_STEPS[facing];
  const dot = dx * step.x + dy * step.y;
  return dot > 0 && 4 * dot * dot >= (dx * dx + dy * dy) * (step.x * step.x + step.y * step.y);
}
