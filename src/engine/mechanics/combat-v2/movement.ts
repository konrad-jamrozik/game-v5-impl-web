/**
 * TCOMBAT, Move: the Steps the ground allows, what each costs, and the Tiles a Combatant can reach for the Time Units
 * it has. A Combat map handed in is the ground as it stands: an Open Door is a Doorway on it, so every Door on it is
 * still closed. Costs are in hundredths of a Time Unit.
 */
import { FACINGS, facingOfStep, tileToward } from './geometry.ts';
import {
  edgePieceOn,
  hasTile,
  tileObjectAt,
  type CombatMap,
  type EdgePosition,
  type TilePosition,
} from './map.ts';

/** TCOMBAT, TacticalCombatParameters: what the Steps of a Move cost. */
export interface StepCosts {
  readonly stepCost: number;
  readonly diagonalStepCost: number;
  readonly doorOpeningCost: number;
}

/** One Step as the ground allows it: what it costs, and the Edge of the Door it opens, if any. */
export interface GroundStep {
  readonly cost: number;
  readonly opens: EdgePosition | null;
}

/**
 * TCOMBAT, Move: the Step from a Tile to one of the eight Tiles around it, as far as the ground decides it, or null
 * when the ground does not allow it. Which Combatants stand where is for the caller.
 *
 * - Where a Step goes: to a Tile of the Combat map that holds no Tile object.
 * - Straight Step: across an Edge that holds no Edge piece or one whose Movement is Open.
 * - Diagonal Step: none of the Edges that meet at the corner holds an Edge piece, and neither of the two other Tiles
 *   at the corner holds a Tile object.
 * - Doors and Cost: a straight Step across an Edge with a Door opens it, at `doorOpeningCost` more.
 */
export function groundStep(
  map: CombatMap,
  from: TilePosition,
  to: TilePosition,
  costs: StepCosts,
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
      ? { cost: costs.stepCost + costs.doorOpeningCost, opens: edge }
      : { cost: costs.stepCost, opens: null };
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
  return { cost: costs.diagonalStepCost, opens: null };
}

/** A Tile a Move can end on, with a Path to it of the least cost: the Tiles stepped onto, in order. */
export interface Reach {
  readonly tile: TilePosition;
  readonly path: readonly TilePosition[];
  readonly cost: number;
}

/**
 * TCOMBAT, Move: every Tile a Move from `from` can end on for at most `budget`, each with a Path of the least cost.
 * A Path may pass the Tiles in `passable`, on which Combatants of the mover's side stand, and ends on none of them;
 * it enters none of the Tiles in `closed`, on which Combatants of the other side stand.
 *
 * Among Paths of the same cost, the one found first stays: Tiles are taken in the order of their cost, then in the
 * order they were reached, and the Steps of each in the order of the Facings, so the answer is the same every time.
 */
export function reachFrom(
  map: CombatMap,
  from: TilePosition,
  budget: number,
  costs: StepCosts,
  passable: readonly TilePosition[],
  closed: readonly TilePosition[],
): Reach[] {
  const key = (tile: TilePosition): number => tile.y * map.width + tile.x;
  const passableKeys = new Set(passable.map(key));
  const closedKeys = new Set(closed.map(key));
  interface Node {
    readonly tile: TilePosition;
    readonly cost: number;
    readonly previous: Node | null;
    done: boolean;
  }
  const best = new Map<number, Node>();
  const start: Node = { tile: from, cost: 0, previous: null, done: false };
  best.set(key(from), start);
  /** The Tiles reached and not yet stepped from, in the order they were reached. */
  let open: Node[] = [start];
  const settled: Node[] = [];
  while (open.length > 0) {
    let node = open[0];
    for (const candidate of open) {
      if (node === undefined || candidate.cost < node.cost) {
        node = candidate;
      }
    }
    if (node === undefined) {
      break;
    }
    const current = node;
    open = open.filter((item) => item !== current);
    current.done = true;
    settled.push(current);
    for (const facing of FACINGS) {
      const next = tileToward(current.tile, facing);
      if (!hasTile(map, next) || closedKeys.has(key(next))) {
        continue;
      }
      const step = groundStep(map, current.tile, next, costs);
      if (step === null) {
        continue;
      }
      const cost = current.cost + step.cost;
      const known = best.get(key(next));
      if (cost > budget || (known !== undefined && (known.done || known.cost <= cost))) {
        continue;
      }
      const reached: Node = { tile: next, cost, previous: current, done: false };
      best.set(key(next), reached);
      open = [...open.filter((item) => item !== known), reached];
    }
  }
  return settled
    .filter((node) => node !== start && !passableKeys.has(key(node.tile)))
    .map((node) => {
      const path: TilePosition[] = [];
      for (let at: Node | null = node; at !== null && at !== start; at = at.previous) {
        path.unshift(at.tile);
      }
      return { tile: node.tile, path, cost: node.cost };
    });
}
