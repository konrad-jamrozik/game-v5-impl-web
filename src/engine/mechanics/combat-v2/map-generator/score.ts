/**
 * MAPGEN, Map score: how well a Combat map suits a fight, from its Separation, Lanes, Sheltering share, and Evenness.
 * A way walks the steps of TCOMBAT, Valid Combat maps, and a distance is TCOMBAT's distance between Tiles.
 */
import { DIRECTIONS, layoutOf, objectBeside, stepFrom, type CombatMap, type Layout } from '../map.ts';
import type { PieceKinds } from '../pieces.ts';
import { distanceOf } from '../shots.ts';

/** MAPGEN, Map score: a Combat map's Map score, and the measures it is made of. */
export interface MapScore {
  /** A whole number from 0 to 100. */
  readonly score: number;
  /** The fewest Tiles of a way between the Starting areas; null where no way leads from one to the other. */
  readonly separation: number | null;
  /** How many ways lead between the Starting areas without sharing a Tile outside them, up to 4. */
  readonly lanes: number;
  /** The percentage, rounded down, of the open Tiles beside a Piece that shelters. */
  readonly shelteringShare: number;
  /** The lesser Sheltering share of the two halves over the greater, as a percentage rounded down. */
  readonly evenness: number;
}

/** MAPGEN, Map score, Lanes: counted up to this many. */
export const LANES_MAX = 4;

/** The steps of the fewest of a way from any of `sources` to each open Tile; −1 for a Tile no way reaches. */
function stepsFrom(layout: Layout, sources: readonly number[]): Int32Array {
  const steps = new Int32Array(layout.width * layout.height).fill(-1);
  const queue: number[] = [];
  for (const source of sources) {
    steps[source] = 0;
    queue.push(source);
  }
  for (const index of queue) {
    for (const direction of DIRECTIONS) {
      const next = stepFrom(layout, index, direction);
      if (next >= 0 && steps[next] === -1) {
        steps[next] = (steps[index] ?? 0) + 1;
        queue.push(next);
      }
    }
  }
  return steps;
}

/** MAPGEN, Map score, Sheltering share: for each open Tile, 1 where it is beside a Piece of a kind that shelters. */
function shelteredTiles(layout: Layout): Uint8Array {
  const { width } = layout;
  const sheltered = new Uint8Array(layout.width * layout.height);
  for (let index = 0; index < sheltered.length; index += 1) {
    if ((layout.objectOn[index] ?? -1) >= 0) {
      continue;
    }
    const x = index % width;
    const y = (index - x) / width;
    // The Edge pieces on its Edges: its north Edge is `northEdges[index]` and its west Edge `westEdges[index + y]`.
    const edges = [
      layout.northEdges[index],
      layout.northEdges[index + width],
      layout.westEdges[index + y],
      layout.westEdges[index + y + 1],
    ];
    let beside = edges.some((piece) => piece?.kind.shelters === true);
    for (let k = 0; k < DIRECTIONS.length && !beside; k += 1) {
      const nx = x + (k === 1 ? 1 : k === 3 ? -1 : 0);
      const ny = y + (k === 2 ? 1 : k === 0 ? -1 : 0);
      if (nx < 0 || ny < 0 || nx >= width || ny >= layout.height) {
        continue;
      }
      const place = layout.objectOn[ny * width + nx] ?? -1;
      const object = place >= 0 ? layout.objects[place] : undefined;
      beside = object !== undefined && object.kind.shelters && objectBeside(object, x, y);
    }
    if (beside) {
      sheltered[index] = 1;
    }
  }
  return sheltered;
}

/** A Sheltering share: the percentage, rounded down, of the open Tiles of a list beside a Piece that shelters. */
function shareOf(tiles: readonly number[], sheltered: Uint8Array): number {
  if (tiles.length === 0) {
    return 0;
  }
  const count = tiles.reduce((sum, index) => sum + (sheltered[index] ?? 0), 0);
  return Math.floor((100 * count) / tiles.length);
}

/**
 * MAPGEN, Map score, Lanes: the most ways from one list of Tiles to another of which no two pass one Tile outside
 * both lists, up to `most`: the greatest flow through the Tiles, each Tile outside the lists letting one way through.
 */
function lanesOf(
  layout: Layout,
  from: readonly number[],
  to: readonly number[],
  inArea: Uint8Array,
  most: number,
): number {
  const tiles = layout.width * layout.height;
  const source = 2 * tiles;
  const sink = source + 1;
  const head = new Int32Array(sink + 1).fill(-1);
  const next: number[] = [];
  const target: number[] = [];
  const capacity: number[] = [];
  const link = (a: number, b: number, room: number) => {
    target.push(b);
    capacity.push(room);
    next.push(head[a] ?? -1);
    head[a] = target.length - 1;
    target.push(a);
    capacity.push(0);
    next.push(head[b] ?? -1);
    head[b] = target.length - 1;
  };
  for (let index = 0; index < tiles; index += 1) {
    if ((layout.objectOn[index] ?? -1) >= 0) {
      continue;
    }
    // A Tile is entered at 2 × index and left at 2 × index + 1.
    link(2 * index, 2 * index + 1, inArea[index] === 1 ? most : 1);
    for (const direction of DIRECTIONS) {
      const stepped = stepFrom(layout, index, direction);
      if (stepped >= 0) {
        link(2 * index + 1, 2 * stepped, most);
      }
    }
  }
  for (const index of from) {
    link(source, 2 * index, most);
  }
  for (const index of to) {
    link(2 * index + 1, sink, most);
  }
  let flow = 0;
  const through = new Int32Array(sink + 1);
  while (flow < most) {
    through.fill(-1);
    through[source] = -2;
    const queue = [source];
    for (let k = 0; k < queue.length && through[sink] === -1; k += 1) {
      const node = queue[k] ?? 0;
      for (let arc = head[node] ?? -1; arc >= 0; arc = next[arc] ?? -1) {
        const onward = target[arc] ?? 0;
        if ((capacity[arc] ?? 0) > 0 && through[onward] === -1) {
          through[onward] = arc;
          queue.push(onward);
        }
      }
    }
    if (through[sink] === -1) {
      break;
    }
    // Every way through a Tile outside the lists carries one; a way through the lists alone carries what is left.
    let carried = most - flow;
    for (let node = sink; node !== source;) {
      const arc = through[node] ?? 0;
      carried = Math.min(carried, capacity[arc] ?? 0);
      node = target[arc ^ 1] ?? source;
    }
    for (let node = sink; node !== source;) {
      const arc = through[node] ?? 0;
      capacity[arc] = (capacity[arc] ?? 0) - carried;
      capacity[arc ^ 1] = (capacity[arc ^ 1] ?? 0) + carried;
      node = target[arc ^ 1] ?? source;
    }
    flow += carried;
  }
  return flow;
}

/** MAPGEN, Map score: the Map score of a Combat map, read from its Layout. */
export function mapScoreOfLayout(layout: Layout): MapScore {
  const { width } = layout;
  const agents: number[] = [];
  const enemies: number[] = [];
  const inArea = new Uint8Array(layout.width * layout.height);
  const open: number[] = [];
  for (let index = 0; index < inArea.length; index += 1) {
    const area = layout.areas[index] ?? 0;
    if (area === 1) {
      agents.push(index);
    } else if (area === 2) {
      enemies.push(index);
    }
    inArea[index] = area > 0 ? 1 : 0;
    if ((layout.objectOn[index] ?? -1) < 0) {
      open.push(index);
    }
  }
  const sheltered = shelteredTiles(layout);
  const shelteringShare = shareOf(open, sheltered);
  const fromAgents = stepsFrom(layout, agents);
  const fromEnemies = stepsFrom(layout, enemies);
  let separation: number | null = null;
  for (const index of enemies) {
    const steps = fromAgents[index] ?? -1;
    if (steps >= 0 && (separation === null || steps < separation)) {
      separation = steps;
    }
  }
  // Evenness: each open Tile is in the half of the side whose Starting area a way reaches in fewer Tiles.
  const agentsHalf: number[] = [];
  const enemiesHalf: number[] = [];
  for (const index of open) {
    const a = fromAgents[index] ?? -1;
    const e = fromEnemies[index] ?? -1;
    if (a >= 0 && (e < 0 || a < e)) {
      agentsHalf.push(index);
    } else if (e >= 0 && (a < 0 || e < a)) {
      enemiesHalf.push(index);
    }
  }
  const agentsShare = shareOf(agentsHalf, sheltered);
  const enemiesShare = shareOf(enemiesHalf, sheltered);
  const evenness =
    agentsShare === 0 && enemiesShare === 0
      ? 100
      : Math.floor((100 * Math.min(agentsShare, enemiesShare)) / Math.max(agentsShare, enemiesShare));
  if (separation === null) {
    return { score: 0, separation: null, lanes: 0, shelteringShare, evenness };
  }
  const lanes = lanesOf(layout, agents, enemies, inArea, LANES_MAX);
  // D: the least distance between a Tile of one Starting area and a Tile of the other.
  let least = Infinity;
  for (const a of agents) {
    for (const e of enemies) {
      least = Math.min(
        least,
        distanceOf((a % width) - (e % width), Math.floor(a / width) - Math.floor(e / width)),
      );
    }
  }
  // S as sNumerator / sDenominator: 1 up to 1.3 × D, 0 from 2.5 × D, and a straight line between.
  const [sNumerator, sDenominator] =
    10 * separation <= 13 * least
      ? [1, 1]
      : 10 * separation >= 25 * least
        ? [0, 1]
        : [25 * least - 10 * separation, 12 * least];
  // C as cNumerator / cDenominator: too little cover and too much both score less.
  const [cNumerator, cDenominator] =
    shelteringShare < 25
      ? [shelteringShare, 25]
      : shelteringShare <= 50
        ? [1, 1]
        : shelteringShare < 80
          ? [80 - shelteringShare, 30]
          : [0, 1];
  // 35 × S + 25 × Lanes ÷ 4 + 25 × C + 15 × Evenness ÷ 100, rounded down, over one denominator so that it is exact.
  const denominator = sDenominator * cDenominator * 100;
  const numerator =
    35 * sNumerator * cDenominator * 100 +
    25 * lanes * 25 * sDenominator * cDenominator +
    25 * cNumerator * sDenominator * 100 +
    15 * evenness * sDenominator * cDenominator;
  return {
    score: Math.floor(numerator / denominator),
    separation,
    lanes,
    shelteringShare,
    evenness,
  };
}

/** MAPGEN, Map score: the Map score of a Combat map, with the kinds of Piece of the Game build. */
export function mapScoreOf(map: CombatMap, kinds: PieceKinds): MapScore {
  return mapScoreOfLayout(layoutOf(map, kinds));
}
