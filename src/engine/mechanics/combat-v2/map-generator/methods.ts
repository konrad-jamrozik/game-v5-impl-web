/**
 * MAPGEN, Generation methods: the four ways in which the Map generator divides a whole Combat map into roads and
 * Parcels, and draws the Parcel kind of each Parcel from `parcels`.
 */
import { DIRECTIONS } from '../map.ts';
import type { Rect } from './grid.ts';
import {
  AXIS_CROSS,
  AXIS_NONE,
  AXIS_NS,
  AXIS_WE,
  ZONE_ROAD,
  ZONE_ROADSIDE,
  type Fill,
  type ParcelPlan,
} from './parcels.ts';

/** MAPGEN, Generation methods: Mosaic, Subdivision, Districts, and Scatter. */
export const GENERATION_METHODS = ['mosaic', 'subdivision', 'districts', 'scatter'] as const;

export type GenerationMethod = (typeof GENERATION_METHODS)[number];

/** A Tile that no road and no Parcel takes yet. */
const UNASSIGNED = -4;

/** MAPGEN, Generation methods, Mosaic: the rectangles are about this many Tiles a side. */
const MOSAIC_CELL = 12;

/** MAPGEN, Generation methods, Subdivision: a part is cut by a road while it is at least this long. */
const SUBDIVISION_LONG = 24;

/** MAPGEN, Generation methods, Subdivision: a Parcel is 6 to 14 Tiles a side. */
const LOT_MIN = 6;
const LOT_MAX = 14;

/** MAPGEN, Generation methods, Districts: the points lie at least this many Tiles from one another. */
const DISTRICT_SPACING = 10;

/** MAPGEN, Generation methods, Scatter: one small Building for every this many Tiles. */
const SCATTER_TILES_PER_BUILDING = 600;

/**
 * Lays a straight road: its carriageway, and `before` and `after` Tiles of Roadside along its west and east sides, or
 * its north and south ones. Where a carriageway crosses another, its Tiles are of both.
 */
function layRoad(fill: Fill, axis: 'ns' | 'we', carriage: Rect, before: number, after: number): void {
  const { grid } = fill;
  const code = axis === 'ns' ? AXIS_NS : AXIS_WE;
  const northToSouth = axis === 'ns';
  const from = northToSouth ? carriage.x - before : carriage.y - before;
  const to = northToSouth ? carriage.x + carriage.width + after : carriage.y + carriage.height + after;
  const alongFrom = northToSouth ? carriage.y : carriage.x;
  const alongTo = northToSouth ? carriage.y + carriage.height : carriage.x + carriage.width;
  for (let along = alongFrom; along < alongTo; along += 1) {
    for (let across = from; across < to; across += 1) {
      const x = northToSouth ? across : along;
      const y = northToSouth ? along : across;
      if (!grid.has(x, y)) {
        continue;
      }
      const index = grid.at(x, y);
      const inCarriage = northToSouth
        ? x >= carriage.x && x < carriage.x + carriage.width
        : y >= carriage.y && y < carriage.y + carriage.height;
      if (inCarriage) {
        const was = fill.zone[index] === ZONE_ROAD ? fill.axis[index] : AXIS_NONE;
        fill.axis[index] = was === AXIS_NONE || was === code ? code : AXIS_CROSS;
        fill.zone[index] = ZONE_ROAD;
      } else if (fill.zone[index] !== ZONE_ROAD) {
        fill.zone[index] = ZONE_ROADSIDE;
        fill.axis[index] = code;
      }
    }
  }
  fill.roads.push({ axis, carriage });
}

/**
 * The Parcels of the Tiles that no road takes, one for each connected piece of Tiles of the same `group`, each with a
 * Parcel kind drawn from `parcels`. A Tile of group −1 belongs to none.
 */
function parcelsOfGroups(
  fill: Fill,
  group: Int32Array,
  kindOf: (group: number) => ParcelPlan['kind'] | null,
): ParcelPlan[] {
  const { grid, draws } = fill;
  const parcels: ParcelPlan[] = [];
  for (let start = 0; start < fill.zone.length; start += 1) {
    if (fill.zone[start] !== UNASSIGNED || (group[start] ?? -1) < 0) {
      continue;
    }
    const number = parcels.length;
    const own = group[start];
    const tiles = [start];
    fill.zone[start] = number;
    for (const index of tiles) {
      for (const direction of DIRECTIONS) {
        const next = grid.beside(index, direction);
        if (next >= 0 && fill.zone[next] === UNASSIGNED && group[next] === own) {
          fill.zone[next] = number;
          tiles.push(next);
        }
      }
    }
    parcels.push({ kind: kindOf(own ?? 0) ?? draws.parcelKind(), tiles });
  }
  return parcels;
}

/**
 * MAPGEN, Generation methods, Mosaic: equal rectangles of about 12 by 12 Tiles. One row of them, one column of them,
 * or one of each, crossing, carries a road along its middle; every other rectangle, or two or four neighbouring ones
 * joined, is a Parcel.
 */
function mosaic(fill: Fill): ParcelPlan[] {
  const { grid, random, draws } = fill;
  const { width, height } = grid;
  const columns = Math.max(1, Math.round(width / MOSAIC_CELL));
  const rows = Math.max(1, Math.round(height / MOSAIC_CELL));
  const xs = Array.from({ length: columns + 1 }, (_, k) => Math.round((k * width) / columns));
  const ys = Array.from({ length: rows + 1 }, (_, k) => Math.round((k * height) / rows));
  // A column half the time, a row a quarter, and both a quarter.
  const roll = random.below(4);
  const line = (count: number) => (count >= 3 ? random.int(1, count - 2) : random.below(count));
  const roadColumn = roll === 2 ? -1 : line(columns);
  const roadRow = roll <= 1 ? -1 : line(rows);
  const along = (axis: 'ns' | 'we', from: number, to: number): void => {
    const span = to - from;
    const carriage = Math.min(draws.biome.roadWidth, span);
    const start = from + Math.floor((span - carriage) / 2);
    // A strip of at most 3 Tiles left beside a Roadside is Roadside too.
    const roadside = (room: number) =>
      room <= draws.biome.roadsideWidth + 3 ? room : draws.biome.roadsideWidth;
    const before = roadside(start - from);
    const after = roadside(to - start - carriage);
    layRoad(
      fill,
      axis,
      axis === 'ns'
        ? { x: start, y: 0, width: carriage, height }
        : { x: 0, y: start, width, height: carriage },
      before,
      after,
    );
  };
  if (roadColumn >= 0) {
    along('ns', xs[roadColumn] ?? 0, xs[roadColumn + 1] ?? width);
  }
  if (roadRow >= 0) {
    along('we', ys[roadRow] ?? 0, ys[roadRow + 1] ?? height);
  }
  // Join neighbouring rectangles: two in three stay alone, and of the rest some join two and some four.
  const cellGroup = new Int32Array(columns * rows).fill(-1);
  let groups = 0;
  const free = (column: number, row: number) =>
    column < columns &&
    row < rows &&
    column !== roadColumn &&
    row !== roadRow &&
    cellGroup[row * columns + column] === -1;
  const cells = random.shuffle(Array.from({ length: columns * rows }, (_, k) => k));
  for (const cell of cells) {
    if (cellGroup[cell] !== -1) {
      continue;
    }
    const column = cell % columns;
    const row = (cell - column) / columns;
    const group = groups;
    groups += 1;
    cellGroup[cell] = group;
    if (column === roadColumn || row === roadRow) {
      continue;
    }
    const join = random.below(10);
    if (join < 2 && free(column + 1, row) && free(column, row + 1) && free(column + 1, row + 1)) {
      cellGroup[cell + 1] = group;
      cellGroup[cell + columns] = group;
      cellGroup[cell + columns + 1] = group;
    } else if (join < 4 && free(column + 1, row)) {
      cellGroup[cell + 1] = group;
    } else if (join < 6 && free(column, row + 1)) {
      cellGroup[cell + columns] = group;
    }
  }
  const tileGroup = new Int32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const row = ys.findIndex((top, k) => y >= top && y < (ys[k + 1] ?? height));
    for (let x = 0; x < width; x += 1) {
      const column = xs.findIndex((left, k) => x >= left && x < (xs[k + 1] ?? width));
      tileGroup[y * width + x] = cellGroup[row * columns + column] ?? 0;
    }
  }
  return parcelsOfGroups(fill, tileGroup, () => null);
}

/**
 * MAPGEN, Generation methods, Subdivision: the Combat map is cut across its longer side by a road at a place drawn
 * between 35% and 65% of its length, and each part again by a road 2 Tiles narrower, at least 2 wide, until each part
 * is less than 24 Tiles long. Each part is then cut, without roads, into Parcels of 6 to 14 Tiles a side.
 */
function subdivision(fill: Fill): ParcelPlan[] {
  const { grid, random, draws } = fill;
  const group = new Int32Array(grid.width * grid.height).fill(-1);
  let lots = 0;
  const cutIntoLots = (rect: Rect): void => {
    if (rect.width > LOT_MAX) {
      const at = random.int(LOT_MIN, rect.width - LOT_MIN);
      cutIntoLots({ ...rect, width: at });
      cutIntoLots({ ...rect, x: rect.x + at, width: rect.width - at });
      return;
    }
    if (rect.height > LOT_MAX) {
      const at = random.int(LOT_MIN, rect.height - LOT_MIN);
      cutIntoLots({ ...rect, height: at });
      cutIntoLots({ ...rect, y: rect.y + at, height: rect.height - at });
      return;
    }
    for (let y = rect.y; y < rect.y + rect.height; y += 1) {
      for (let x = rect.x; x < rect.x + rect.width; x += 1) {
        group[grid.at(x, y)] = lots;
      }
    }
    lots += 1;
  };
  const cut = (rect: Rect, roadWidth: number): void => {
    const northToSouth = rect.width >= rect.height;
    const length = northToSouth ? rect.width : rect.height;
    // Each part keeps at least 4 Tiles beside the road.
    const carriage = Math.min(roadWidth, length - 8);
    if (Math.max(rect.width, rect.height) < SUBDIVISION_LONG || carriage < 2) {
      cutIntoLots(rect);
      return;
    }
    const roadside = Math.max(
      0,
      Math.min(draws.biome.roadsideWidth, Math.floor((length - carriage - 8) / 2)),
    );
    const total = carriage + 2 * roadside;
    const middle = random.int(Math.ceil(length * 0.35), Math.floor(length * 0.65));
    const start = Math.max(4, Math.min(length - total - 4, middle - Math.floor(total / 2)));
    const narrower = Math.max(2, roadWidth - 2);
    if (northToSouth) {
      layRoad(
        fill,
        'ns',
        { x: rect.x + start + roadside, y: rect.y, width: carriage, height: rect.height },
        roadside,
        roadside,
      );
      cut({ ...rect, width: start }, narrower);
      cut({ ...rect, x: rect.x + start + total, width: rect.width - start - total }, narrower);
    } else {
      layRoad(
        fill,
        'we',
        { x: rect.x, y: rect.y + start + roadside, width: rect.width, height: carriage },
        roadside,
        roadside,
      );
      cut({ ...rect, height: start }, narrower);
      cut({ ...rect, y: rect.y + start + total, height: rect.height - start - total }, narrower);
    }
  };
  cut({ x: 0, y: 0, width: grid.width, height: grid.height }, draws.biome.roadWidth);
  return parcelsOfGroups(fill, group, () => null);
}

/**
 * MAPGEN, Generation methods, Districts: points are spread over the Combat map at least 10 Tiles from one another,
 * each Tile belongs to the point nearest it, and the Tiles of each point are a Parcel. Along each line where two
 * Parcels meet runs a road 2 Tiles wide without Roadsides, the Enclosure of a Yard, or nothing.
 */
function districts(fill: Fill): ParcelPlan[] {
  const { grid, random } = fill;
  const { width, height } = grid;
  const points: { readonly x: number; readonly y: number }[] = [];
  const tries = 30 * Math.ceil((width * height) / 100);
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const x = random.below(width);
    const y = random.below(height);
    if (points.every((point) => (point.x - x) ** 2 + (point.y - y) ** 2 >= DISTRICT_SPACING ** 2)) {
      points.push({ x, y });
    }
  }
  if (points.length < 2) {
    points.splice(0, points.length, { x: 0, y: 0 }, { x: width - 1, y: height - 1 });
  }
  const region = new Int32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let best = 0;
      let bestDistance = Infinity;
      points.forEach((point, k) => {
        const distance = (point.x - x) ** 2 + (point.y - y) ** 2;
        if (distance < bestDistance) {
          best = k;
          bestDistance = distance;
        }
      });
      region[y * width + x] = best;
    }
  }
  // The lines where two Parcels meet, each as the pair of their points; two in five carry a road.
  const pairs = new Set<number>();
  for (let index = 0; index < region.length; index += 1) {
    for (const next of [grid.beside(index, 'east'), grid.beside(index, 'south')]) {
      const a = region[index] ?? 0;
      const b = next >= 0 ? (region[next] ?? 0) : a;
      if (a !== b) {
        pairs.add(Math.min(a, b) * points.length + Math.max(a, b));
      }
    }
  }
  const roads = new Set([...pairs].sort((a, b) => a - b).filter(() => random.chance(2, 5)));
  for (let index = 0; index < region.length; index += 1) {
    const own = region[index] ?? 0;
    for (const direction of DIRECTIONS) {
      const next = grid.beside(index, direction);
      const other = next >= 0 ? (region[next] ?? own) : own;
      if (other !== own && roads.has(Math.min(own, other) * points.length + Math.max(own, other))) {
        fill.zone[index] = ZONE_ROAD;
      }
    }
  }
  for (let index = 0; index < region.length; index += 1) {
    if (fill.zone[index] !== ZONE_ROAD) {
      continue;
    }
    const road = (direction: (typeof DIRECTIONS)[number]) => {
      const next = grid.beside(index, direction);
      return next >= 0 && fill.zone[next] === ZONE_ROAD ? 1 : 0;
    };
    fill.axis[index] = road('north') + road('south') >= road('west') + road('east') ? AXIS_NS : AXIS_WE;
  }
  return parcelsOfGroups(fill, region, () => null);
}

/**
 * MAPGEN, Generation methods, Scatter: the whole Combat map is one Parcel of Open ground, with a road across it half
 * the time, and one small Building for every 600 Tiles, each alone in the open.
 */
function scatter(fill: Fill): ParcelPlan[] {
  const { grid, random, draws } = fill;
  const { width, height } = grid;
  if (random.chance(1, 2)) {
    const northToSouth = random.chance(1, 2);
    const length = northToSouth ? width : height;
    const carriage = Math.min(draws.biome.roadWidth, length - 8);
    if (carriage >= 2) {
      const roadside = Math.max(
        0,
        Math.min(draws.biome.roadsideWidth, Math.floor((length - carriage - 8) / 2)),
      );
      const total = carriage + 2 * roadside;
      const middle = random.int(Math.ceil(length * 0.35), Math.floor(length * 0.65));
      const start = Math.max(4, Math.min(length - total - 4, middle - Math.floor(total / 2))) + roadside;
      layRoad(
        fill,
        northToSouth ? 'ns' : 'we',
        northToSouth
          ? { x: start, y: 0, width: carriage, height }
          : { x: 0, y: start, width, height: carriage },
        roadside,
        roadside,
      );
    }
  }
  const parcels: ParcelPlan[] = [];
  const buildings = Math.floor((width * height) / SCATTER_TILES_PER_BUILDING);
  for (let building = 0; building < buildings; building += 1) {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const across = random.int(6, 10);
      const deep = random.int(6, 10);
      if (across > width || deep > height) {
        break;
      }
      const x0 = random.int(0, width - across);
      const y0 = random.int(0, height - deep);
      let fits = true;
      // Alone: no other Building within 2 Tiles, and nothing but open ground under it.
      for (let y = y0 - 2; y < y0 + deep + 2 && fits; y += 1) {
        for (let x = x0 - 2; x < x0 + across + 2 && fits; x += 1) {
          if (!grid.has(x, y)) {
            continue;
          }
          const index = grid.at(x, y);
          const under = x >= x0 && y >= y0 && x < x0 + across && y < y0 + deep;
          if (
            (fill.zone[index] ?? 0) >= 0 ||
            (under && (fill.zone[index] !== UNASSIGNED || grid.reserved[index] === 1))
          ) {
            fits = false;
          }
        }
      }
      if (!fits) {
        continue;
      }
      const tiles: number[] = [];
      for (let y = y0; y < y0 + deep; y += 1) {
        for (let x = x0; x < x0 + across; x += 1) {
          fill.zone[grid.at(x, y)] = parcels.length;
          tiles.push(grid.at(x, y));
        }
      }
      parcels.push({ kind: 'building', tiles });
      break;
    }
  }
  const open: number[] = [];
  for (let index = 0; index < fill.zone.length; index += 1) {
    if (fill.zone[index] === UNASSIGNED) {
      fill.zone[index] = parcels.length;
      open.push(index);
    }
  }
  if (open.length > 0) {
    parcels.push({ kind: 'open_ground', tiles: open });
  }
  return parcels;
}

/** MAPGEN, Generation methods: lays out the roads and the Parcels of a whole Combat map by a Generation method. */
export function layOut(method: GenerationMethod, fill: Fill): ParcelPlan[] {
  fill.zone.fill(UNASSIGNED);
  switch (method) {
    case 'mosaic':
      return mosaic(fill);
    case 'subdivision':
      return subdivision(fill);
    case 'districts':
      return districts(fill);
    case 'scatter':
      return scatter(fill);
  }
}
