/**
 * TCOMBAT: the Combat map. A Combat map is one JSON value with a format version: its size, and three lists of texts
 * that draw its Edges and its Tiles with one character each, as a CombatMap GDR does. Nothing here draws or reads
 * a browser; the rules of a Tactical combat that are still to come stand beside this file.
 */
import type { CombatMapGdr, GdrCatalog } from '../../../gdr/index.ts';
import { EngineDefect, must } from '../../../kernel/index.ts';
import { PIECE_KINDS, pieceKind, pieceKindOfLetter, type PieceKind, type PieceKindId } from './pieces.ts';

/** The version of the shape of a Combat map as a JSON value, so that a stored one can be told from a later shape. */
export const COMBAT_MAP_FORMAT = 1;

/** TCOMBAT, CombatMap: `width` and `height` are whole numbers from 1 to this. */
export const COMBAT_MAP_MAX_SIZE = 100;

/** TCOMBAT, Valid Combat maps, Room to stand: the fewest Tiles a Starting area has. */
export const STARTING_AREA_MIN_TILES = 8;

/** The character of an Edge with no Edge piece, and of a Tile that holds nothing. */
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
  /** `height` + 1 texts of `width` characters: the north Edges of each row, and last the south ones of the last row. */
  readonly northEdges: readonly string[];
  /** `height` texts of `width` + 1 characters: the west Edges of each row, and last its east Edge. */
  readonly westEdges: readonly string[];
  /** `height` texts of `width` characters: what each Tile holds. */
  readonly tiles: readonly string[];
}

/**
 * An Edge by where its character stands in a CombatMap. A `north` Edge is the north Edge of the Tile in column `x` of
 * row `y`, where row `height` holds the south Edges of the last row. A `west` Edge is the west Edge of that Tile,
 * where column `width` holds the east Edges of the last column.
 */
export interface EdgePosition {
  readonly line: 'north' | 'west';
  readonly x: number;
  readonly y: number;
}

/** What is wrong with a Combat map, with the Tiles it is about, so that a map editor can mark them. */
export interface CombatMapProblem {
  readonly kind: 'shape' | 'roomToStand' | 'oneGround';
  readonly message: string;
  readonly tiles: readonly TilePosition[];
  /** Room to stand: the side whose Starting area is too small. */
  readonly side?: Side;
}

/** The Combat map a CombatMap GDR draws. */
export function combatMapOf(gdr: CombatMapGdr): CombatMap {
  return {
    format: COMBAT_MAP_FORMAT,
    id: gdr.id,
    name: gdr.name,
    width: gdr.width,
    height: gdr.height,
    northEdges: gdr.northEdges,
    westEdges: gdr.westEdges,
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

/**
 * TCOMBAT, Tiles and Edges: the Edge of a Tile toward a direction. Two neighbouring Tiles share the Edge between them,
 * so the south Edge of a Tile is the north one of the Tile south of it, and its east Edge the west one of the Tile
 * east of it.
 */
export function edgeOf(tile: TilePosition, direction: Direction): EdgePosition {
  switch (direction) {
    case 'north':
      return { line: 'north', x: tile.x, y: tile.y };
    case 'south':
      return { line: 'north', x: tile.x, y: tile.y + 1 };
    case 'west':
      return { line: 'west', x: tile.x, y: tile.y };
    case 'east':
      return { line: 'west', x: tile.x + 1, y: tile.y };
  }
}

/** Whether a Combat map has this Edge. */
export function hasEdge(map: CombatMap, edge: EdgePosition): boolean {
  const columns = edge.line === 'north' ? map.width : map.width + 1;
  const rows = edge.line === 'north' ? map.height + 1 : map.height;
  return edge.x >= 0 && edge.y >= 0 && edge.x < columns && edge.y < rows;
}

/** Whether a Combat map has this Tile. */
export function hasTile(map: CombatMap, tile: TilePosition): boolean {
  return tile.x >= 0 && tile.y >= 0 && tile.x < map.width && tile.y < map.height;
}

/** The Edge piece on an Edge, or null when the Edge holds none. */
export function edgePieceOn(map: CombatMap, edge: EdgePosition): PieceKind | null {
  const texts = edge.line === 'north' ? map.northEdges : map.westEdges;
  return pieceKindOfLetter(letterAt(texts, edge.y, edge.x), 'edge');
}

/** The Edge piece on one Edge of a Tile, or null when the Edge holds none. */
export function edgePieceAt(map: CombatMap, tile: TilePosition, direction: Direction): PieceKind | null {
  return edgePieceOn(map, edgeOf(tile, direction));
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
 * Tile that shares an Edge with it, across an Edge whose Edge piece, if any, has Movement Open. The Tile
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
      const piece = edgePieceAt(map, tile, direction);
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

const EDGE_LETTERS: ReadonlySet<string> = new Set([EMPTY_LETTER, ...lettersOf('edge')]);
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
      ...textProblems('north_edges', map.northEdges, map.height + 1, map.width, EDGE_LETTERS),
      ...textProblems('west_edges', map.westEdges, map.height, map.width + 1, EDGE_LETTERS),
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
        side,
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

const withLetter = (texts: readonly string[], row: number, column: number, letter: string): string[] =>
  texts.map((text, index) =>
    index === row ? `${text.slice(0, column)}${letter}${text.slice(column + 1)}` : text,
  );

/**
 * The Combat map with `piece` on an Edge in place of what the Edge held, or with nothing there for null. An Edge the
 * Combat map does not have changes nothing. TCOMBAT, Tiles and Edges: an Edge holds at most one Edge piece.
 */
export function withEdgePiece(map: CombatMap, edge: EdgePosition, piece: PieceKindId | null): CombatMap {
  if (!hasEdge(map, edge)) {
    return map;
  }
  const kind = piece === null ? null : pieceKind(piece);
  if (kind !== null && kind.standsOn !== 'edge') {
    throw new EngineDefect(`${kind.name} does not stand on an Edge`);
  }
  const letter = kind?.letter ?? EMPTY_LETTER;
  return edge.line === 'north'
    ? { ...map, northEdges: withLetter(map.northEdges, edge.y, edge.x, letter) }
    : { ...map, westEdges: withLetter(map.westEdges, edge.y, edge.x, letter) };
}

function withTileLetter(map: CombatMap, tile: TilePosition, letter: string): CombatMap {
  return hasTile(map, tile) ? { ...map, tiles: withLetter(map.tiles, tile.y, tile.x, letter) } : map;
}

/**
 * The Combat map with a Tile object on a Tile in place of what the Tile held. TCOMBAT, Starting areas: a Tile that
 * holds a Tile object belongs to neither Starting area.
 */
export function withTileObject(map: CombatMap, tile: TilePosition, piece: PieceKindId): CombatMap {
  const kind = pieceKind(piece);
  if (kind.standsOn !== 'tile') {
    throw new EngineDefect(`${kind.name} does not stand on a Tile`);
  }
  return withTileLetter(map, tile, kind.letter);
}

/** The Combat map with a Tile in the Starting area of a side, in place of what the Tile held. */
export function withStartingArea(map: CombatMap, tile: TilePosition, side: Side): CombatMap {
  return withTileLetter(map, tile, STARTING_AREA_LETTERS[side]);
}

/** The Combat map with a Tile that holds nothing and belongs to neither Starting area. */
export function withEmptyTile(map: CombatMap, tile: TilePosition): CombatMap {
  return withTileLetter(map, tile, EMPTY_LETTER);
}

const emptyTexts = (count: number, length: number): string[] =>
  Array.from({ length: count }, () => EMPTY_LETTER.repeat(length));

/** A Combat map of a size that holds nothing: no Piece and no Starting area. */
export function emptyCombatMap(id: string, name: string, width: number, height: number): CombatMap {
  return {
    format: COMBAT_MAP_FORMAT,
    id,
    name,
    width,
    height,
    northEdges: emptyTexts(height + 1, width),
    westEdges: emptyTexts(height, width + 1),
    tiles: emptyTexts(height, width),
  };
}

/**
 * The Combat map at another size, its north-west corner where it was: Tiles and Edges that no longer lie on it are
 * dropped with what they hold, and new ones hold nothing. A size outside TCOMBAT, CombatMap changes nothing.
 */
export function resizedCombatMap(map: CombatMap, width: number, height: number): CombatMap {
  if (!isSize(width) || !isSize(height)) {
    return map;
  }
  const fitted = (texts: readonly string[], count: number, length: number): string[] =>
    Array.from({ length: count }, (_, row) =>
      (texts[row] ?? '').slice(0, length).padEnd(length, EMPTY_LETTER),
    );
  return {
    ...map,
    width,
    height,
    // The south Edges of the old last row and the east Edges of its last column lay on the rim; they stay where
    // they are, now between Tiles, or are dropped with the Tiles beside them.
    northEdges: fitted(map.northEdges, height + 1, width),
    westEdges: fitted(map.westEdges, height, width + 1),
    tiles: fitted(map.tiles, height, width),
  };
}

const isTexts = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

/**
 * The Combat map a value read from outside the Game build is, e.g. one parsed from stored JSON, or null when it is
 * not one with the size and the texts of a CombatMap. Whether it is a valid Combat map is not asked.
 */
export function combatMapOfValue(value: unknown): CombatMap | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const { format, id, name, width, height, northEdges, westEdges, tiles } = value as Record<string, unknown>;
  if (
    format !== COMBAT_MAP_FORMAT ||
    typeof id !== 'string' ||
    id === '' ||
    typeof name !== 'string' ||
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !isTexts(northEdges) ||
    !isTexts(westEdges) ||
    !isTexts(tiles)
  ) {
    return null;
  }
  const map: CombatMap = { format, id, name, width, height, northEdges, westEdges, tiles };
  return combatMapShapeProblems(map).length === 0 ? map : null;
}

/**
 * MAPED, Custom Combat maps: the list of Combat maps a stored text holds, or null when the text is not a JSON list of
 * Combat maps, each with the size and the texts of a CombatMap, an identifier no other has, and a name no other has.
 */
export function combatMapsOfText(text: unknown): CombatMap[] | null {
  if (typeof text !== 'string') {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) {
    return null;
  }
  const maps: CombatMap[] = [];
  for (const item of parsed) {
    const map = combatMapOfValue(item);
    if (map === null || maps.some((other) => other.id === map.id || other.name === map.name)) {
      return null;
    }
    maps.push(map);
  }
  return maps;
}
