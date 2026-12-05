/**
 * TCOMBAT: the Combat map. A Combat map is one JSON value with a format version: its size, and three lists of texts
 * that draw its Boundaries and its Tiles with one character each, as a CombatMap GDR does. Nothing here draws or reads
 * a browser; the rules of a Tactical combat that are still to come stand beside this file.
 */
import type { CombatMapGdr, GdrCatalog } from '../../../gdr/index.ts';
import { EngineDefect, must } from '../../../kernel/index.ts';
import { PIECE_KINDS, pieceKindOfLetter, type PieceKind } from './pieces.ts';

/** The version of the shape of a Combat map as a JSON value, so that a stored one can be told from a later shape. */
export const COMBAT_MAP_FORMAT = 1;

/** TCOMBAT, CombatMap: `width` and `height` are whole numbers from 1 to this. */
export const COMBAT_MAP_MAX_SIZE = 100;

/** TCOMBAT, Valid Combat maps, Room to stand: the fewest Tiles a Starting area has. */
export const STARTING_AREA_MIN_TILES = 8;

/** The character of a Boundary with no Boundary piece, and of a Tile that holds nothing. */
export const EMPTY_LETTER = '.';

export type Side = 'agents' | 'enemies';

export const SIDES: readonly Side[] = ['agents', 'enemies'];

/** TCOMBAT, CombatMap: the character of a Tile of the Starting area of each side. */
export const STARTING_AREA_LETTERS: Readonly<Record<Side, string>> = { agents: 'A', enemies: 'E' };

export const SIDE_NAMES: Readonly<Record<Side, string>> = {
  agents: "Agents' side",
  enemies: "Enemies' side",
};

export type Direction = 'north' | 'east' | 'south' | 'west';

export const DIRECTIONS: readonly Direction[] = ['north', 'east', 'south', 'west'];

/** A Tile by its column, counted from the west, and its row, counted from the north, each from 0. */
export interface TilePosition {
  readonly x: number;
  readonly y: number;
}

export interface CombatMap {
  readonly format: typeof COMBAT_MAP_FORMAT;
  readonly id: string;
  readonly name: string;
  /** The number of Tiles from west to east. */
  readonly width: number;
  /** The number of Tiles from north to south. */
  readonly height: number;
  /** `height` + 1 texts of `width` characters: the north Boundaries of each row, and last the south ones of the last row. */
  readonly northBoundaries: readonly string[];
  /** `height` texts of `width` + 1 characters: the west Boundaries of each row, and last its east Boundary. */
  readonly westBoundaries: readonly string[];
  /** `height` texts of `width` characters: what each Tile holds. */
  readonly tiles: readonly string[];
}

/** What is wrong with a Combat map, with the Tiles it is about, so that a map editor can mark them. */
export interface CombatMapProblem {
  readonly kind: 'shape' | 'roomToStand' | 'oneGround';
  readonly message: string;
  readonly tiles: readonly TilePosition[];
}

/** The Combat map a CombatMap GDR draws. */
export function combatMapOf(gdr: CombatMapGdr): CombatMap {
  return {
    format: COMBAT_MAP_FORMAT,
    id: gdr.id,
    name: gdr.name,
    width: gdr.width,
    height: gdr.height,
    northBoundaries: gdr.northBoundaries,
    westBoundaries: gdr.westBoundaries,
    tiles: gdr.tiles,
  };
}

const step: Readonly<Record<Direction, TilePosition>> = {
  north: { x: 0, y: -1 },
  east: { x: 1, y: 0 },
  south: { x: 0, y: 1 },
  west: { x: -1, y: 0 },
};

/** The Tile beside this one in a direction, or null at the rim of the Combat map. */
export function neighbourTile(map: CombatMap, tile: TilePosition, direction: Direction): TilePosition | null {
  const x = tile.x + step[direction].x;
  const y = tile.y + step[direction].y;
  return x >= 0 && y >= 0 && x < map.width && y < map.height ? { x, y } : null;
}

/** The character at a place of a list of texts; a place outside the Combat map holds nothing. */
const letterAt = (texts: readonly string[], row: number, column: number): string =>
  texts[row]?.[column] ?? EMPTY_LETTER;

function boundaryLetter(map: CombatMap, tile: TilePosition, direction: Direction): string {
  // TCOMBAT, Tiles and Boundaries: two neighbouring Tiles share the Boundary between them, so the south Boundary of
  // a Tile is the north one of the Tile south of it, and its east Boundary the west one of the Tile east of it.
  switch (direction) {
    case 'north':
      return letterAt(map.northBoundaries, tile.y, tile.x);
    case 'south':
      return letterAt(map.northBoundaries, tile.y + 1, tile.x);
    case 'west':
      return letterAt(map.westBoundaries, tile.y, tile.x);
    case 'east':
      return letterAt(map.westBoundaries, tile.y, tile.x + 1);
  }
}

/** The Boundary piece on one Boundary of a Tile, or null when the Boundary holds none. */
export function boundaryPieceAt(map: CombatMap, tile: TilePosition, direction: Direction): PieceKind | null {
  return pieceKindOfLetter(boundaryLetter(map, tile, direction), 'boundary');
}

/** The Tile object on a Tile, or null when the Tile holds none. */
export function tileObjectAt(map: CombatMap, tile: TilePosition): PieceKind | null {
  return pieceKindOfLetter(letterAt(map.tiles, tile.y, tile.x), 'tile');
}

/** The side whose Starting area a Tile belongs to, or null when it belongs to neither. */
export function startingAreaAt(map: CombatMap, tile: TilePosition): Side | null {
  const letter = letterAt(map.tiles, tile.y, tile.x);
  return SIDES.find((side) => STARTING_AREA_LETTERS[side] === letter) ?? null;
}

/** Every Tile of a Combat map, row by row from the north, each row from the west. */
export function allTiles(map: CombatMap): TilePosition[] {
  const tiles: TilePosition[] = [];
  for (let y = 0; y < map.height; y += 1) {
    for (let x = 0; x < map.width; x += 1) {
      tiles.push({ x, y });
    }
  }
  return tiles;
}

/** The Tiles of the Starting area of a side. */
export function startingAreaTiles(map: CombatMap, side: Side): TilePosition[] {
  return allTiles(map).filter((tile) => startingAreaAt(map, tile) === side);
}

/** TCOMBAT, Valid Combat maps: a Tile is open when it holds no Tile object. */
export function isOpenTile(map: CombatMap, tile: TilePosition): boolean {
  return tileObjectAt(map, tile) === null;
}

/**
 * TCOMBAT, Valid Combat maps: the open Tiles reached from an open Tile by steps, each from an open Tile to an open
 * Tile that shares a Boundary with it, across a Boundary whose Boundary piece, if any, has Movement Open. The Tile
 * itself is among them.
 */
export function tilesReachedFrom(map: CombatMap, from: TilePosition): TilePosition[] {
  const seen = new Set<number>([from.y * map.width + from.x]);
  const reached: TilePosition[] = [from];
  // The list grows while it is walked, so that each Tile reached is stepped from in its turn.
  for (const tile of reached) {
    for (const direction of DIRECTIONS) {
      const neighbour = neighbourTile(map, tile, direction);
      if (neighbour === null || seen.has(neighbour.y * map.width + neighbour.x)) {
        continue;
      }
      const piece = boundaryPieceAt(map, tile, direction);
      if ((piece !== null && piece.movement === 'blocked') || !isOpenTile(map, neighbour)) {
        continue;
      }
      seen.add(neighbour.y * map.width + neighbour.x);
      reached.push(neighbour);
    }
  }
  return reached;
}

const isSize = (value: number): boolean =>
  Number.isInteger(value) && value >= 1 && value <= COMBAT_MAP_MAX_SIZE;

const lettersOf = (standsOn: PieceKind['standsOn']): string[] =>
  PIECE_KINDS.filter((kind) => kind.standsOn === standsOn).map((kind) => kind.letter);

const BOUNDARY_LETTERS: ReadonlySet<string> = new Set([EMPTY_LETTER, ...lettersOf('boundary')]);
const TILE_LETTERS: ReadonlySet<string> = new Set([
  EMPTY_LETTER,
  ...lettersOf('tile'),
  ...SIDES.map((side) => STARTING_AREA_LETTERS[side]),
]);

function textProblems(
  property: string,
  texts: readonly string[],
  count: number,
  length: number,
  letters: ReadonlySet<string>,
): string[] {
  if (texts.length !== count) {
    return [`${property} has ${texts.length} texts; it needs ${count}`];
  }
  const problems: string[] = [];
  texts.forEach((text, index) => {
    if (text.length !== length) {
      problems.push(`text ${index + 1} of ${property} has ${text.length} characters; it needs ${length}`);
    } else {
      const unknown = Array.from(text).find((letter) => !letters.has(letter));
      if (unknown !== undefined) {
        problems.push(`text ${index + 1} of ${property} holds "${unknown}", which stands for nothing there`);
      }
    }
  });
  return problems;
}

/**
 * TCOMBAT, CombatMap: what is wrong with the shape of a Combat map as a value: its name, its size, how many texts each
 * list has, how long each text is, and whether each character stands for something. A Combat map with no such problem
 * can be read Tile by Tile.
 */
export function combatMapShapeProblems(map: CombatMap): CombatMapProblem[] {
  const messages: string[] = [];
  if (map.name === '') {
    messages.push('the name is empty');
  }
  if (!isSize(map.width) || !isSize(map.height)) {
    messages.push(
      `the size is ${map.width} by ${map.height}; each is a whole number from 1 to ${COMBAT_MAP_MAX_SIZE}`,
    );
  } else {
    messages.push(
      ...textProblems('north_boundaries', map.northBoundaries, map.height + 1, map.width, BOUNDARY_LETTERS),
      ...textProblems('west_boundaries', map.westBoundaries, map.height, map.width + 1, BOUNDARY_LETTERS),
      ...textProblems('tiles', map.tiles, map.height, map.width, TILE_LETTERS),
    );
  }
  return messages.map((message) => ({ kind: 'shape', message, tiles: [] }));
}

/**
 * TCOMBAT, Valid Combat maps: what keeps a Combat map from being valid. It has no problem exactly when it is valid:
 * each Starting area has room to stand, and every open Tile is reached from every other open Tile.
 */
export function combatMapProblems(map: CombatMap): CombatMapProblem[] {
  const shape = combatMapShapeProblems(map);
  if (shape.length > 0) {
    return shape;
  }
  const problems: CombatMapProblem[] = [];
  // Room to stand.
  for (const side of SIDES) {
    const tiles = startingAreaTiles(map, side);
    if (tiles.length < STARTING_AREA_MIN_TILES) {
      problems.push({
        kind: 'roomToStand',
        message: `The Starting area of the ${SIDE_NAMES[side]} has ${tiles.length} Tiles; it needs at least ${STARTING_AREA_MIN_TILES}.`,
        tiles,
      });
    }
  }
  // One ground: the open Tiles fall into grounds, each reached from within; all but the largest are cut off.
  const grounds: TilePosition[][] = [];
  const placed = new Set<number>();
  for (const tile of allTiles(map)) {
    if (!isOpenTile(map, tile) || placed.has(tile.y * map.width + tile.x)) {
      continue;
    }
    const ground = tilesReachedFrom(map, tile);
    for (const reached of ground) {
      placed.add(reached.y * map.width + reached.x);
    }
    grounds.push(ground);
  }
  if (grounds.length > 1) {
    const largest = grounds.reduce((best, ground) => (ground.length > best.length ? ground : best));
    const cutOff = grounds.filter((ground) => ground !== largest).flat();
    const first = must(cutOff[0], 'a Tile that is cut off');
    problems.push({
      kind: 'oneGround',
      message: `${cutOff.length} open Tiles are cut off from the rest, e.g. the Tile in column ${first.x + 1} of row ${first.y + 1}.`,
      tiles: cutOff,
    });
  }
  return problems;
}

/**
 * TCOMBAT, CombatMap: the Combat maps the Game build offers, in the order of their identifiers. Every CombatMap of a
 * Game build is a valid Combat map, so one that is not is a defect of the Game build's data.
 */
export function builtInCombatMaps(gdrs: GdrCatalog): readonly CombatMap[] {
  const maps = gdrs.combatMaps.map(combatMapOf);
  const problems = maps.flatMap((map) =>
    combatMapProblems(map).map((problem) => `CombatMap ${map.id}: ${problem.message}`),
  );
  if (problems.length > 0) {
    throw new EngineDefect(`The GDRs of the Game build are defective: ${problems.join('; ')}`);
  }
  return maps;
}
