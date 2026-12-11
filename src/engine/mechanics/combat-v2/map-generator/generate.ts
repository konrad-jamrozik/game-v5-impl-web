/**
 * MAPGEN: the Map generator. It makes a Combat map from a Biome, a Generation method, a size, a number of Drafts, and a
 * Map seed, keeping the Draft with the best Map score; and it remakes a rectangle of Tiles of a Combat map as one
 * Parcel that fits the ground around it.
 */
import { MAP_GENERATOR_WALL, PARCEL_KINDS, type ParcelKind } from '../../../../gdr/index.ts';
import { EngineDefect } from '../../../../kernel/index.ts';
import { COMBAT_MAP_MAX_SIZE, DIRECTIONS, combatMapProblems, tilesFilled, type CombatMap } from '../map.ts';
import type { PieceKinds } from '../pieces.ts';
import { BiomeDraws, roofKey, type Biome, type NearCounts } from './draws.ts';
import {
  EVERY_PIECE,
  groundsOf,
  joinGrounds,
  keepWaysThrough,
  reserveStartingAreas,
  type Removable,
} from './finishing.ts';
import { Grid, combatMapOfGrid, gridOfCombatMap, siteCode, type Rect } from './grid.ts';
import { GENERATION_METHODS, layOut, type GenerationMethod } from './methods.ts';
import {
  AXIS_CROSS,
  AXIS_NS,
  AXIS_WE,
  Fill,
  ZONE_OUTSIDE,
  ZONE_ROAD,
  ZONE_ROADSIDE,
  fillParcels,
} from './parcels.ts';
import { MapRandom } from './random.ts';
import { mapScoreOf, type MapScore } from './score.ts';

/** MAPGEN, Finishing: a generated Combat map is from 16 to 120 Tiles a side. */
export const GENERATED_SIZE_MIN = 16;
export const GENERATED_SIZE_MAX = COMBAT_MAP_MAX_SIZE;

/** MAPGEN, Glossary, Map seed: a whole number from 1 to 999999. */
export const MAP_SEED_MIN = 1;
export const MAP_SEED_MAX = 999999;

/** MAPGEN, Map score: a generation makes from 1 to 16 Drafts. */
export const DRAFTS_MAX = 16;

/** MAPGEN, Regeneration, Fitting: the Tiles up to this many outside the rectangle count for a Parcel kind. */
const FITTING_REACH = 4;

/** MAPGEN, Regeneration, Like the ground around: the entries that stand up to this many Tiles outside count. */
const NEAR_REACH = 8;

/** What a generation is asked to make. */
export interface GenerationRequest {
  readonly biome: Biome;
  readonly method: GenerationMethod;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly drafts: number;
  /** The identifier and the name of the Combat map made. */
  readonly id: string;
  readonly name: string;
}

/** A generated Combat map, with its Map score and the number of the Draft it is. */
export interface GeneratedCombatMap {
  readonly map: CombatMap;
  readonly score: MapScore;
  readonly draft: number;
}

const isWhole = (value: number, min: number, max: number): boolean =>
  Number.isInteger(value) && value >= min && value <= max;

/** One Draft: a whole Combat map laid out, filled, and finished from the Map seed and the Draft's own number. */
function draftOf(request: GenerationRequest, kinds: PieceKinds, number: number): CombatMap {
  const random = new MapRandom(`MAPGEN draft ${request.seed} ${number}`);
  const grid = new Grid(request.width, request.height, kinds);
  const attack = reserveStartingAreas(grid);
  const draws = new BiomeDraws(request.biome, kinds, random, null);
  const fill = new Fill(grid, random, draws, attack);
  fillParcels(fill, layOut(request.method, fill));
  joinGrounds(grid, EVERY_PIECE);
  return combatMapOfGrid(grid, request.id, request.name, null);
}

/**
 * MAPGEN, Map score: makes as many Drafts as asked for, each from the Map seed and its own number, and keeps the one
 * with the highest Map score, the first of those with the same. `onDraft` hears of each Draft once it is made.
 */
export function generateCombatMap(
  request: GenerationRequest,
  kinds: PieceKinds,
  onDraft: (made: number, of: number) => void = () => undefined,
): GeneratedCombatMap {
  if (
    !isWhole(request.width, GENERATED_SIZE_MIN, GENERATED_SIZE_MAX) ||
    !isWhole(request.height, GENERATED_SIZE_MIN, GENERATED_SIZE_MAX) ||
    !isWhole(request.seed, MAP_SEED_MIN, MAP_SEED_MAX) ||
    !isWhole(request.drafts, 1, DRAFTS_MAX) ||
    !(GENERATION_METHODS as readonly string[]).includes(request.method)
  ) {
    throw new EngineDefect(
      `A generation needs a size of ${GENERATED_SIZE_MIN} to ${GENERATED_SIZE_MAX} Tiles a side, a Map seed of ${MAP_SEED_MIN} to ${MAP_SEED_MAX}, 1 to ${DRAFTS_MAX} Drafts, and a Generation method`,
    );
  }
  let best: GeneratedCombatMap | null = null;
  const problems: string[] = [];
  for (let number = 1; number <= request.drafts; number += 1) {
    const map = draftOf(request, kinds, number);
    const found = combatMapProblems(map, kinds);
    if (found.length === 0) {
      const score = mapScoreOf(map, kinds);
      if (best === null || score.score > best.score.score) {
        best = { map, score, draft: number };
      }
    } else {
      problems.push(...found.map((problem) => `Draft ${number}: ${problem.message}`));
    }
    onDraft(number, request.drafts);
  }
  if (best === null) {
    throw new EngineDefect(`The Map generator made no valid Combat map: ${problems.join('; ')}`);
  }
  return best;
}

/** What a regeneration is asked to remake. */
export interface RegenerationRequest {
  readonly biome: Biome;
  /** The rectangle of Tiles remade. */
  readonly rect: Rect;
  /** The Parcel kind it becomes, or null for the one that fits the ground around it. */
  readonly parcelKind: ParcelKind | null;
  readonly seed: number;
}

/** A Combat map with a rectangle remade, and the Parcel kind the rectangle became. */
export interface RegeneratedCombatMap {
  readonly map: CombatMap;
  readonly parcelKind: ParcelKind;
}

/** The Tiles outside a rectangle at most `reach` Tiles from it, along each of the two directions, row by row. */
function tilesAround(grid: Grid, rect: Rect, reach: number): number[] {
  const tiles: number[] = [];
  for (let y = rect.y - reach; y < rect.y + rect.height + reach; y += 1) {
    for (let x = rect.x - reach; x < rect.x + rect.width + reach; x += 1) {
      const inside = x >= rect.x && y >= rect.y && x < rect.x + rect.width && y < rect.y + rect.height;
      if (!inside && grid.has(x, y)) {
        tiles.push(grid.at(x, y));
      }
    }
  }
  return tiles;
}

/** The Parcel kind each Tile around counts for: under a roof the Building, and otherwise by the Site of its ground. */
function countsFor(grid: Grid, draws: BiomeDraws): (index: number) => ParcelKind {
  const road = new Set([...draws.materialsOf('road'), ...draws.materialsOf('roadside')]);
  const plaza = draws.materialsOf('plaza');
  const yard = draws.materialsOf('yard');
  return (index) => {
    const material = grid.ground[index] ?? null;
    if (grid.roofOn[index] !== -1) {
      return 'building';
    }
    if (material !== null && road.has(material)) {
      return 'road';
    }
    if (material !== null && plaza.has(material)) {
      return 'plaza';
    }
    return material !== null && yard.has(material) ? 'yard' : 'open_ground';
  };
}

/**
 * MAPGEN, Regeneration, Fitting: the Parcel is of the Road where a road enters the rectangle on at least two of its
 * sides: Tiles of the ground of the Road meet part of a side but not all of it. Otherwise each Tile up to 4 Tiles
 * outside the rectangle counts for one Parcel kind, and the Parcel is of the Parcel kind with the most, but of the Road
 * only where Tiles of the Road meet the rectangle on at least two of its sides, and otherwise of the Parcel kind with
 * the most after it. Of Parcel kinds with as many, the first of the Parcel kinds comes first; with no Tile around, the
 * Parcel is Open ground.
 */
function fittingKind(grid: Grid, draws: BiomeDraws, rect: Rect): ParcelKind {
  const entering = new Set(
    roadEntries(grid, draws, rect)
      .filter((entry) => {
        const across = entry.side === 'north' || entry.side === 'south';
        const first = across ? rect.x : rect.y;
        const last = first + (across ? rect.width : rect.height) - 1;
        return entry.from > first || entry.to < last;
      })
      .map((entry) => entry.side),
  );
  if (entering.size >= 2) {
    return 'road';
  }
  const countFor = countsFor(grid, draws);
  const counts = new Map<ParcelKind, number>();
  for (const index of tilesAround(grid, rect, FITTING_REACH)) {
    const kind = countFor(index);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  if (counts.size === 0) {
    return 'open_ground';
  }
  const roadSides = DIRECTIONS.filter((direction) => {
    for (let k = 0; k < (direction === 'north' || direction === 'south' ? rect.width : rect.height); k += 1) {
      const x = direction === 'west' ? rect.x - 1 : direction === 'east' ? rect.x + rect.width : rect.x + k;
      const y =
        direction === 'north' ? rect.y - 1 : direction === 'south' ? rect.y + rect.height : rect.y + k;
      if (grid.has(x, y) && countFor(grid.at(x, y)) === 'road') {
        return true;
      }
    }
    return false;
  }).length;
  const ranked = [...PARCEL_KINDS].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0));
  return ranked.find((kind) => kind !== 'road' || roadSides >= 2) ?? 'open_ground';
}

/** MAPGEN, Regeneration, Like the ground around: what stands up to 8 Tiles outside the rectangle, and how often. */
function nearCounts(grid: Grid, rect: Rect): NearCounts {
  const ground = new Map<string, number>();
  const walls = new Map<string, number>();
  const roofs = new Map<string, number>();
  const objectKinds = new Set<string>();
  const counted = new Set<number>();
  for (const index of tilesAround(grid, rect, NEAR_REACH)) {
    const material = grid.ground[index] ?? null;
    if (material !== null) {
      ground.set(material, (ground.get(material) ?? 0) + 1);
    }
    const roof = grid.roofs[grid.roofOn[index] ?? -1];
    if (roof !== undefined) {
      const key = roofKey(roof.shape, roof.material);
      roofs.set(key, (roofs.get(key) ?? 0) + 1);
    }
    const object = grid.objects[grid.objectAt(index)];
    if (object !== undefined) {
      objectKinds.add(object.kind.id);
    }
    for (const direction of DIRECTIONS) {
      const edge = grid.edge(index, direction);
      const piece = grid.pieceOn(edge);
      if (piece !== null && piece.kind.id === MAP_GENERATOR_WALL && !counted.has(edge)) {
        counted.add(edge);
        walls.set(piece.variant ?? '', (walls.get(piece.variant ?? '') ?? 0) + 1);
      }
    }
  }
  return { ground, walls, roofs, objectKinds };
}

/** Where a road meets the rectangle: the side, the first and last column or row of its carriageway there. */
interface RoadEntry {
  readonly side: 'north' | 'east' | 'south' | 'west';
  readonly from: number;
  readonly to: number;
}

/** MAPGEN, Regeneration, Roads: the roads that meet the rectangle, as runs of Tiles of the ground of the Road beside it. */
function roadEntries(grid: Grid, draws: BiomeDraws, rect: Rect): RoadEntry[] {
  const carriage = draws.materialsOf('road');
  const entries: RoadEntry[] = [];
  for (const side of DIRECTIONS) {
    const across = side === 'north' || side === 'south';
    const length = across ? rect.width : rect.height;
    let start = -1;
    for (let k = 0; k <= length; k += 1) {
      const x = side === 'west' ? rect.x - 1 : side === 'east' ? rect.x + rect.width : rect.x + k;
      const y = side === 'north' ? rect.y - 1 : side === 'south' ? rect.y + rect.height : rect.y + k;
      const material = k < length && grid.has(x, y) ? (grid.ground[grid.at(x, y)] ?? null) : null;
      const onRoad = material !== null && carriage.has(material);
      if (onRoad && start < 0) {
        start = k;
      } else if (!onRoad && start >= 0) {
        const base = across ? rect.x : rect.y;
        entries.push({ side, from: base + start, to: base + k - 1 });
        start = -1;
      }
    }
  }
  return entries;
}

/**
 * MAPGEN, Regeneration, Roads: a Road continues every road that meets the rectangle, as wide as it is where it meets
 * it, and joins them across the rectangle, straight where two face each other and otherwise with one turn. With no
 * road to continue, it runs along the longer side of the rectangle through its middle. The rest of the rectangle is
 * Roadside.
 */
function layRoadsThrough(fill: Fill, rect: Rect, entries: readonly RoadEntry[]): void {
  const { grid, draws } = fill;
  const bottom = rect.y + rect.height - 1;
  const right = rect.x + rect.width - 1;
  /** A band of carriageway, from column x0 to x1 and row y0 to y1, all included, running north to south or west to east. */
  const band = (x0: number, x1: number, y0: number, y1: number, axis: 'ns' | 'we'): void => {
    const left = Math.max(rect.x, Math.min(x0, x1));
    const east = Math.min(right, Math.max(x0, x1));
    const top = Math.max(rect.y, Math.min(y0, y1));
    const south = Math.min(bottom, Math.max(y0, y1));
    const code = axis === 'ns' ? AXIS_NS : AXIS_WE;
    for (let y = top; y <= south; y += 1) {
      for (let x = left; x <= east; x += 1) {
        const index = grid.at(x, y);
        const was = fill.zone[index] === ZONE_ROAD ? (fill.axis[index] ?? 0) : 0;
        fill.axis[index] = was === 0 || was === code ? code : AXIS_CROSS;
        fill.zone[index] = ZONE_ROAD;
      }
    }
    if (east >= left && south >= top) {
      fill.roads.push({
        axis,
        carriage: { x: left, y: top, width: east - left + 1, height: south - top + 1 },
      });
    }
  };
  const vertical = entries.filter((entry) => entry.side === 'north' || entry.side === 'south');
  const horizontal = entries.filter((entry) => entry.side === 'west' || entry.side === 'east');
  const firstVertical = vertical[0];
  const firstHorizontal = horizontal[0];
  if (entries.length === 0) {
    const northToSouth = rect.height > rect.width;
    const wide = Math.min(draws.biome.roadWidth, northToSouth ? rect.width : rect.height);
    if (northToSouth) {
      const x0 = rect.x + Math.floor((rect.width - wide) / 2);
      band(x0, x0 + wide - 1, rect.y, bottom, 'ns');
    } else {
      const y0 = rect.y + Math.floor((rect.height - wide) / 2);
      band(rect.x, right, y0, y0 + wide - 1, 'we');
    }
  } else if (entries.length === 1) {
    for (const entry of entries) {
      if (entry.side === 'north' || entry.side === 'south') {
        band(entry.from, entry.to, rect.y, bottom, 'ns');
      } else {
        band(rect.x, right, entry.from, entry.to, 'we');
      }
    }
  } else if (firstVertical !== undefined && firstHorizontal !== undefined) {
    // A crossing of the columns of the first road from the north or south and the rows of the first from the west or east.
    const columns = [firstVertical.from, firstVertical.to] as const;
    const rows = [firstHorizontal.from, firstHorizontal.to] as const;
    for (const entry of vertical) {
      band(
        entry.from,
        entry.to,
        entry.side === 'north' ? rect.y : rows[0],
        entry.side === 'north' ? rows[1] : bottom,
        'ns',
      );
      band(Math.min(entry.from, columns[0]), Math.max(entry.to, columns[1]), rows[0], rows[1], 'we');
    }
    for (const entry of horizontal) {
      band(
        entry.side === 'west' ? rect.x : columns[0],
        entry.side === 'west' ? columns[1] : right,
        entry.from,
        entry.to,
        'we',
      );
      band(columns[0], columns[1], Math.min(entry.from, rows[0]), Math.max(entry.to, rows[1]), 'ns');
    }
  } else if (firstVertical !== undefined) {
    // Roads from the north and the south meet on a band across the middle, as wide as the first of them.
    const wide = firstVertical.to - firstVertical.from + 1;
    const y0 = rect.y + Math.floor((rect.height - wide) / 2);
    const y1 = y0 + wide - 1;
    for (const entry of vertical) {
      band(
        entry.from,
        entry.to,
        entry.side === 'north' ? rect.y : y0,
        entry.side === 'north' ? y1 : bottom,
        'ns',
      );
    }
    const west = Math.min(...vertical.map((entry) => entry.from));
    const east = Math.max(...vertical.map((entry) => entry.to));
    if (vertical.some((entry) => entry.from !== firstVertical.from || entry.to !== firstVertical.to)) {
      band(west, east, y0, y1, 'we');
    }
  } else if (firstHorizontal !== undefined) {
    const wide = firstHorizontal.to - firstHorizontal.from + 1;
    const x0 = rect.x + Math.floor((rect.width - wide) / 2);
    const x1 = x0 + wide - 1;
    for (const entry of horizontal) {
      band(
        entry.side === 'west' ? rect.x : x0,
        entry.side === 'west' ? x1 : right,
        entry.from,
        entry.to,
        'we',
      );
    }
    const north = Math.min(...horizontal.map((entry) => entry.from));
    const south = Math.max(...horizontal.map((entry) => entry.to));
    if (horizontal.some((entry) => entry.from !== firstHorizontal.from || entry.to !== firstHorizontal.to)) {
      band(x0, x1, north, south, 'ns');
    }
  }
  for (let y = rect.y; y <= bottom; y += 1) {
    for (let x = rect.x; x <= right; x += 1) {
      const index = grid.at(x, y);
      if (fill.zone[index] !== ZONE_ROAD) {
        fill.zone[index] = ZONE_ROADSIDE;
      }
    }
  }
}

/** The Tiles a Tile object of a Combat map fills, by its kind; a Tile object of no kind fills the Tile it is said to stand on. */
function objectTiles(
  map: CombatMap,
  kinds: PieceKinds,
  place: number,
): { readonly x: number; readonly y: number }[] {
  const object = map.objects[place];
  if (object === undefined) {
    return [];
  }
  const kind = kinds.kind(object.kind);
  return kind === null || kind.standsOn !== 'tiles'
    ? [{ x: object.x, y: object.y }]
    : tilesFilled(kind, object, object.turns);
}

/**
 * MAPGEN, Regeneration: remakes a rectangle of Tiles of a Combat map as one Parcel, from a Biome and a Map seed, of a
 * Parcel kind that is given or that fits the ground around. It changes nothing outside the rectangle.
 */
export function regenerateRectangle(
  map: CombatMap,
  kinds: PieceKinds,
  request: RegenerationRequest,
): RegeneratedCombatMap {
  if (!isWhole(request.seed, MAP_SEED_MIN, MAP_SEED_MAX)) {
    throw new EngineDefect(`A Map seed is a whole number from ${MAP_SEED_MIN} to ${MAP_SEED_MAX}`);
  }
  const x0 = Math.max(0, request.rect.x);
  const y0 = Math.max(0, request.rect.y);
  const rect: Rect = {
    x: x0,
    y: y0,
    width: Math.min(map.width, request.rect.x + request.rect.width) - x0,
    height: Math.min(map.height, request.rect.y + request.rect.height) - y0,
  };
  const random = new MapRandom(`MAPGEN regeneration ${request.seed}`);
  const grid = gridOfCombatMap(map, kinds);
  const fitDraws = new BiomeDraws(request.biome, kinds, random, null);
  if (rect.width <= 0 || rect.height <= 0) {
    return { map, parcelKind: request.parcelKind ?? 'open_ground' };
  }
  const before = groundsOf(grid).label;
  const inRect = new Uint8Array(map.width * map.height);
  const rectTiles: number[] = [];
  for (let y = rect.y; y < rect.y + rect.height; y += 1) {
    for (let x = rect.x; x < rect.x + rect.width; x += 1) {
      inRect[grid.at(x, y)] = 1;
      rectTiles.push(grid.at(x, y));
    }
  }
  const parcelKind = request.parcelKind ?? fittingKind(grid, fitDraws, rect);
  const near = nearCounts(grid, rect);
  // What changes: the Edges of the Tiles of the rectangle, but an Edge of its outline whose Tile outside is under a roof.
  grid.edgeLocked.fill(1);
  for (const index of rectTiles) {
    for (const direction of DIRECTIONS) {
      const outside = grid.beside(index, direction);
      const keep = outside >= 0 && inRect[outside] === 0 && grid.roofOn[outside] !== -1;
      grid.edgeLocked[grid.edge(index, direction)] = keep ? 1 : 0;
    }
  }
  for (let edge = 0; edge < grid.edgeCount; edge += 1) {
    if (grid.edgeLocked[edge] === 0) {
      grid.setPiece(edge, null);
    }
  }
  // The Tile objects and the roofs that lie wholly in the rectangle, and its ground.
  const wholly = (tiles: readonly { readonly x: number; readonly y: number }[]) =>
    tiles.length > 0 &&
    tiles.every((tile) => grid.has(tile.x, tile.y) && inRect[grid.at(tile.x, tile.y)] === 1);
  for (let place = 0; place < grid.firstNewObject; place += 1) {
    const object = grid.objects[place];
    if (object !== undefined && wholly(tilesFilled(object.kind, object, object.turns))) {
      grid.removeObject(place);
    }
  }
  const roofTiles = (place: number) => {
    const roof = map.roofs[place];
    const tiles: { x: number; y: number }[] = [];
    for (let y = roof?.y ?? 0; y < (roof?.y ?? 0) + (roof?.depth ?? 0); y += 1) {
      for (let x = roof?.x ?? 0; x < (roof?.x ?? 0) + (roof?.width ?? 0); x += 1) {
        tiles.push({ x, y });
      }
    }
    return tiles;
  };
  for (let place = 0; place < grid.firstNewRoof; place += 1) {
    if (wholly(roofTiles(place))) {
      grid.removeRoof(place);
    }
  }
  // Nothing goes outside the rectangle, nor onto a Starting area, which stays as it is.
  const carriage = fitDraws.materialsOf('road');
  const roadside = fitDraws.materialsOf('roadside');
  for (let index = 0; index < grid.width * grid.height; index += 1) {
    if (inRect[index] === 0) {
      grid.reserved[index] = 1;
      const material = grid.ground[index] ?? null;
      if (material !== null && carriage.has(material)) {
        grid.site[index] = siteCode('road');
      } else if (material !== null && roadside.has(material)) {
        grid.site[index] = siteCode('roadside');
      }
    } else {
      grid.ground[index] = null;
      const letter = map.startingAreas[grid.yOf(index)]?.[grid.xOf(index)] ?? '.';
      if (letter !== '.') {
        grid.reserved[index] = 1;
      }
    }
  }
  const fill = new Fill(grid, random, new BiomeDraws(request.biome, kinds, random, near), attackOf(grid));
  fill.zone.fill(ZONE_OUTSIDE);
  for (const index of rectTiles) {
    fill.zone[index] = 0;
  }
  if (parcelKind === 'road') {
    layRoadsThrough(fill, rect, roadEntries(grid, fitDraws, rect));
    fillParcels(fill, []);
  } else {
    fillParcels(fill, [{ kind: parcelKind, tiles: rectTiles }]);
  }
  // Ways through, by taking Pieces away only inside the rectangle; and no open Tile of it cut off.
  const removable: Removable = {
    edge: (edge) => grid.edgeLocked[edge] === 0,
    object: (place) => place >= grid.firstNewObject,
  };
  const beside = tilesAround(grid, rect, 1).filter((index) =>
    DIRECTIONS.some((direction) => {
      const next = grid.beside(index, direction);
      return next >= 0 && inRect[next] === 1;
    }),
  );
  keepWaysThrough(grid, before, beside, removable);
  joinGrounds(grid, removable);
  const keptObjects = map.objects
    .map((_, place) => place)
    .filter((place) => !wholly(objectTiles(map, kinds, place)));
  const keptRoofs = map.roofs.map((_, place) => place).filter((place) => !wholly(roofTiles(place)));
  return {
    map: combatMapOfGrid(grid, map.id, map.name, {
      map,
      edgeChanged: (edge) => grid.edgeLocked[edge] === 0,
      tileChanged: (index) => inRect[index] === 1,
      keptObjects,
      keptRoofs,
    }),
    parcelKind,
  };
}

/** The way from one Starting area of a Combat map to the other: west to east where they lie further apart that way. */
function attackOf(grid: Grid): 'we' | 'ns' {
  const sums = [
    { x: 0, y: 0, count: 0 },
    { x: 0, y: 0, count: 0 },
  ];
  for (let index = 0; index < grid.width * grid.height; index += 1) {
    const side = sums[(grid.areas[index] ?? 0) - 1];
    if (side !== undefined) {
      side.x += grid.xOf(index);
      side.y += grid.yOf(index);
      side.count += 1;
    }
  }
  const [agents, enemies] = sums;
  if (agents === undefined || enemies === undefined || agents.count === 0 || enemies.count === 0) {
    return grid.width >= grid.height ? 'we' : 'ns';
  }
  const dx = Math.abs(agents.x / agents.count - enemies.x / enemies.count);
  const dy = Math.abs(agents.y / agents.count - enemies.y / enemies.count);
  return dx >= dy ? 'we' : 'ns';
}
