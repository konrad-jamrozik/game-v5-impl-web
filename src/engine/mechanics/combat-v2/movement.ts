/**
 * TCOMBAT, Step: the Steps the ground allows and how long each lasts. A Combat map handed in is the ground as it
 * stands: an Open Door is a Doorway on it, so every Door on it is still closed. Times are in hundredths of a Time Unit.
 */
import { facingOfStep } from './geometry.ts';
import {
  edgePieceOn,
  hasTile,
  tileObjectAt,
  type CombatMap,
  type EdgePosition,
  type TilePosition,
} from './map.ts';

/** TCOMBAT, TacticalCombatParameters: how long the Steps last, in hundredths of a Time Unit. */
export interface StepTimes {
  readonly stepTime: number;
  readonly diagonalStepTime: number;
  readonly doorOpeningTime: number;
}

/** One Step as the ground allows it: how long it lasts, and the Edge of the Door it opens, if any. */
export interface GroundStep {
  readonly time: number;
  readonly opens: EdgePosition | null;
}

/**
 * TCOMBAT, Step: the Step from a Tile to one of the eight Tiles around it, as far as the ground decides it, or null
 * when the ground does not allow it. Which Combatants stand where is for the caller.
 *
 * - Where a Step goes: to a Tile of the Combat map that holds no Tile object.
 * - Straight Step: across an Edge that holds no Edge piece or one whose Movement is Open.
 * - Diagonal Step: none of the Edges that meet at the corner holds an Edge piece, and neither of the two other Tiles
 *   at the corner holds a Tile object.
 * - Doors: a straight Step across an Edge with a Door opens it, and lasts `doorOpeningTime` longer.
 */
export function groundStep(
  map: CombatMap,
  from: TilePosition,
  to: TilePosition,
  times: StepTimes,
): GroundStep | null {
  if (facingOfStep(from, to) === null || !hasTile(map, from) || !hasTile(map, to)) {
    return null;
  }
  if (tileObjectAt(map, to) !== null) {
    return null;
  }
  if (from.x === to.x || from.y === to.y) {
    const edge: EdgePosition =
      from.y === to.y
        ? { line: 'west', x: Math.max(from.x, to.x), y: from.y }
        : { line: 'north', x: from.x, y: Math.max(from.y, to.y) };
    const piece = edgePieceOn(map, edge);
    if (piece !== null && piece.movement === 'blocked') {
      return null;
    }
    return piece?.id === 'door'
      ? { time: times.stepTime + times.doorOpeningTime, opens: edge }
      : { time: times.stepTime, opens: null };
  }
  // The corner the two Tiles share, as a point of the grid, and the four Edges that meet there.
  const cornerX = Math.max(from.x, to.x);
  const cornerY = Math.max(from.y, to.y);
  const edges: EdgePosition[] = [
    { line: 'north', x: cornerX - 1, y: cornerY },
    { line: 'north', x: cornerX, y: cornerY },
    { line: 'west', x: cornerX, y: cornerY - 1 },
    { line: 'west', x: cornerX, y: cornerY },
  ];
  if (edges.some((edge) => edgePieceOn(map, edge) !== null)) {
    return null;
  }
  const others: TilePosition[] = [
    { x: from.x, y: to.y },
    { x: to.x, y: from.y },
  ];
  if (others.some((tile) => tileObjectAt(map, tile) !== null)) {
    return null;
  }
  return { time: times.diagonalStepTime, opens: null };
}
