/**
 * TCOMBAT: the Combat map. A Combat map is one JSON value with a format version and the properties of a CombatMap: its
 * size, the texts that draw its Edge pieces and its Starting areas with one character each, and the list of its Tile
 * objects. What stands where is read from its `Layout`, which a rule asks instead of the texts. Nothing here draws or
 * reads a browser.
 */
import {
  ROOF_SHAPES,
  type CombatMapEdgePiece,
  type CombatMapGdr,
  type CombatMapGroundMaterial,
  type CombatMapObject,
  type CombatMapRoof,
  type GdrCatalog,
  type RoofShape,
} from '../../../gdr/index.ts';
import { EngineDefect, must } from '../../../kernel/index.ts';
import { hasVariant, turnedSize, type PieceKind, type PieceKinds } from './pieces.ts';

export type { CombatMapEdgePiece, CombatMapGroundMaterial, CombatMapObject, CombatMapRoof, RoofShape };

/** The version of the shape of a Combat map as a JSON value, so that a stored one can be told from a later shape. */
export const COMBAT_MAP_FORMAT = 2;

/** TCOMBAT, CombatMap: `width` and `height` are whole numbers from 1 to this. */
export const COMBAT_MAP_MAX_SIZE = 120;

/** TCOMBAT, Valid Combat maps, Room to stand: the fewest Tiles a Starting area has. */
export const STARTING_AREA_MIN_TILES = 8;

/** The character of an Edge with no Edge piece, and of a Tile of neither Starting area. */
export const EMPTY_LETTER = '.';

export type Side = 'agents' | 'enemies';

export const SIDES: readonly Side[] = ['agents', 'enemies'];

/** The other of the two sides. */
export const otherSide = (side: Side): Side => (side === 'agents' ? 'enemies' : 'agents');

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
  /** What each character of `northEdges` and `westEdges` stands for. */
  readonly edgePieces: readonly CombatMapEdgePiece[];
  /** `height` + 1 texts of `width` characters: the north Edges of each row, and last the south ones of the last row. */
  readonly northEdges: readonly string[];
  /** `height` texts of `width` + 1 characters: the west Edges of each row, and last its east Edge. */
  readonly westEdges: readonly string[];
  /** `height` texts of `width` characters: the Starting area each Tile belongs to. */
  readonly startingAreas: readonly string[];
  /** The Tile objects. */
  readonly objects: readonly CombatMapObject[];
  /** What each character of `ground` stands for. */
  readonly groundMaterials: readonly CombatMapGroundMaterial[];
  /** `height` texts of `width` characters: the PieceMaterial that covers the ground of each Tile, or bare ground. */
  readonly ground: readonly string[];
  /** The roofs. No rule of a Tactical combat reads the ground or the roofs: they say how a Combat map looks. */
  readonly roofs: readonly CombatMapRoof[];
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

/** TCOMBAT, Pieces: an Edge piece as it stands on an Edge. */
export interface EdgePiece {
  readonly kind: PieceKind;
  /** The `id` of the variant of its kind that it shows, or null. */
  readonly variant: string | null;
  /** TCOMBAT, Step, Doors: whether it is an Open Door, whose kind here is the one that the kind of its Door opens as. */
  readonly open: boolean;
}

/** TCOMBAT, Pieces: a Tile object as it stands on a Combat map. */
export interface TileObject {
  readonly kind: PieceKind;
  /** The Tile at the north-west corner of the Tiles it fills. */
  readonly x: number;
  readonly y: number;
  /** The quarter turns by which it is turned, clockwise as seen from above. */
  readonly turns: 0 | 1 | 2 | 3;
  readonly variant: string | null;
  /** How many Tiles it fills from west to east and from north to south, as it is turned. */
  readonly width: number;
  readonly depth: number;
}

/**
 * What stands where on a Combat map, as the rules ask it: the Edge piece of each Edge, the Tile object that fills each
 * Tile, and the Starting area of each Tile. A Tile is named by its index, row × width + column.
 */
export interface Layout {
  readonly width: number;
  readonly height: number;
  /** The Edge piece on each north Edge, at `y × width + x`; row `height` holds the south Edges of the last row. */
  readonly northEdges: readonly (EdgePiece | null)[];
  /** The Edge piece on each west Edge, at `y × (width + 1) + x`; column `width` holds the east Edges. */
  readonly westEdges: readonly (EdgePiece | null)[];
  /** The Tile objects. */
  readonly objects: readonly TileObject[];
  /** For each Tile: the place in `objects` of the Tile object that fills it, or −1. */
  readonly objectOn: Int32Array;
  /** For each Tile: 0, or 1 + the place in `SIDES` of the side whose Starting area it belongs to. */
  readonly areas: Uint8Array;
}

const emptyTexts = (count: number, length: number): string[] =>
  Array.from({ length: Math.max(0, count) }, () => EMPTY_LETTER.repeat(Math.max(0, length)));

/** TCOMBAT, CombatMap, `ground`: the ground of a Combat map of a size on which every Tile is bare. */
const bareGround = (width: number, height: number): string[] =>
  Number.isInteger(width) && Number.isInteger(height) ? emptyTexts(height, width) : [];

/** The Combat map a CombatMap GDR draws. TCOMBAT, CombatMap, `ground`: without it, every Tile is bare. */
export function combatMapOf(gdr: CombatMapGdr): CombatMap {
  return {
    format: COMBAT_MAP_FORMAT,
    id: gdr.id,
    name: gdr.name,
    width: gdr.width,
    height: gdr.height,
    edgePieces: gdr.edgePieces,
    northEdges: gdr.northEdges,
    westEdges: gdr.westEdges,
    startingAreas: gdr.startingAreas,
    objects: gdr.objects,
    groundMaterials: gdr.groundMaterials,
    ground: gdr.ground ?? bareGround(gdr.width, gdr.height),
    roofs: gdr.roofs,
  };
}

/** TCOMBAT, CombatMap, `roofs`: the Tiles a roof covers, row by row from the north. */
export function tilesUnderRoof(roof: CombatMapRoof): TilePosition[] {
  const tiles: TilePosition[] = [];
  for (let y = roof.y; y < roof.y + roof.depth; y += 1) {
    for (let x = roof.x; x < roof.x + roof.width; x += 1) {
      tiles.push({ x, y });
    }
  }
  return tiles;
}

/**
 * TCOMBAT, CombatMap, `ground`: the identifier of the PieceMaterial that covers the ground of a Tile, or null for bare
 * ground, and for a Tile the Combat map does not have.
 */
export function groundMaterialAt(map: CombatMap, tile: TilePosition): string | null {
  const letter = map.ground[tile.y]?.[tile.x];
  if (letter === undefined || letter === EMPTY_LETTER) {
    return null;
  }
  return map.groundMaterials.find((each) => each.letter === letter)?.material ?? null;
}

const step: Readonly<Record<Direction, TilePosition>> = {
  north: { x: 0, y: -1 },
  east: { x: 1, y: 0 },
  south: { x: 0, y: 1 },
  west: { x: -1, y: 0 },
};

/** A size in Tiles: of a Combat map or of its `Layout`. */
type Size = Pick<Layout, 'width' | 'height'>;

/** The Tile beside this one in a direction, or null at the rim of the Combat map. */
export function neighbourTile(map: Size, tile: TilePosition, direction: Direction): TilePosition | null {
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
export function hasEdge(map: Size, edge: EdgePosition): boolean {
  const columns = edge.line === 'north' ? map.width : map.width + 1;
  const rows = edge.line === 'north' ? map.height + 1 : map.height;
  return edge.x >= 0 && edge.y >= 0 && edge.x < columns && edge.y < rows;
}

/** Whether a Combat map has this Tile. */
export function hasTile(map: Size, tile: TilePosition): boolean {
  return tile.x >= 0 && tile.y >= 0 && tile.x < map.width && tile.y < map.height;
}

/** The Tiles that a Tile object of a kind at a Tile, so turned, fills: row by row from the north. */
export function tilesFilled(kind: PieceKind, at: TilePosition, turns: number): TilePosition[] {
  const [width, depth] = turnedSize(kind, turns);
  const tiles: TilePosition[] = [];
  for (let y = at.y; y < at.y + depth; y += 1) {
    for (let x = at.x; x < at.x + width; x += 1) {
      tiles.push({ x, y });
    }
  }
  return tiles;
}

/** What `layoutOf` found, by the Combat map it found it for. */
const layouts = new WeakMap<CombatMap, { readonly kinds: PieceKinds; readonly layout: Layout }[]>();

/**
 * What stands where on a Combat map, with the kinds of Piece given. What the Combat map cannot hold stands nowhere: a
 * character that stands for no kind of Edge piece, and a Tile object of no kind of Tile object, one that does not lie
 * on the Combat map with every Tile it fills, or one that fills a Tile which an earlier one of the list fills. TCOMBAT,
 * Starting areas: a Tile that holds a Tile object belongs to neither Starting area.
 */
export function layoutOf(map: CombatMap, kinds: PieceKinds): Layout {
  const kept = layouts.get(map);
  const found = kept?.find((each) => each.kinds === kinds);
  if (found !== undefined) {
    return found.layout;
  }
  const { width, height } = map;
  const pieces = new Map<string, EdgePiece>();
  for (const { letter, kind: id, variant } of map.edgePieces) {
    const kind = kinds.kind(id);
    if (kind !== null && kind.standsOn === 'edge' && !pieces.has(letter)) {
      pieces.set(letter, {
        kind,
        variant: variant !== null && hasVariant(kind, variant) ? variant : null,
        open: false,
      });
    }
  }
  const northEdges: (EdgePiece | null)[] = [];
  for (let y = 0; y <= height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      northEdges.push(pieces.get(letterAt(map.northEdges, y, x)) ?? null);
    }
  }
  const westEdges: (EdgePiece | null)[] = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x <= width; x += 1) {
      westEdges.push(pieces.get(letterAt(map.westEdges, y, x)) ?? null);
    }
  }
  const objects: TileObject[] = [];
  const objectOn = new Int32Array(width * height).fill(-1);
  for (const { kind: id, x, y, turns, variant } of map.objects) {
    const kind = kinds.kind(id);
    if (kind === null || kind.standsOn !== 'tiles') {
      continue;
    }
    const tiles = tilesFilled(kind, { x, y }, turns);
    if (tiles.some((tile) => !hasTile(map, tile) || objectOn[tile.y * width + tile.x] !== -1)) {
      continue;
    }
    for (const tile of tiles) {
      objectOn[tile.y * width + tile.x] = objects.length;
    }
    const [across, depth] = turnedSize(kind, turns);
    objects.push({
      kind,
      x,
      y,
      turns,
      variant: variant !== null && hasVariant(kind, variant) ? variant : null,
      width: across,
      depth,
    });
  }
  const areas = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const side = SIDES.findIndex(
        (each) => STARTING_AREA_LETTERS[each] === letterAt(map.startingAreas, y, x),
      );
      areas[y * width + x] = objectOn[y * width + x] === -1 ? side + 1 : 0;
    }
  }
  const layout: Layout = { width, height, northEdges, westEdges, objects, objectOn, areas };
  layouts.set(map, [...(kept ?? []), { kinds, layout }]);
  return layout;
}

/** The Edge piece on an Edge, or null when the Edge holds none. */
export function edgePieceOn(layout: Layout, edge: EdgePosition): EdgePiece | null {
  if (!hasEdge(layout, edge)) {
    return null;
  }
  return edge.line === 'north'
    ? (layout.northEdges[edge.y * layout.width + edge.x] ?? null)
    : (layout.westEdges[edge.y * (layout.width + 1) + edge.x] ?? null);
}

/** The Edge piece on one Edge of a Tile, or null when the Edge holds none. */
export function edgePieceAt(layout: Layout, tile: TilePosition, direction: Direction): EdgePiece | null {
  return edgePieceOn(layout, edgeOf(tile, direction));
}

/** TCOMBAT, Tiles and Edges: the Tile object that fills a Tile, or null when the Tile holds none. */
export function tileObjectAt(layout: Layout, tile: TilePosition): TileObject | null {
  if (!hasTile(layout, tile)) {
    return null;
  }
  const place = layout.objectOn[tile.y * layout.width + tile.x] as number;
  return place < 0 ? null : (layout.objects[place] ?? null);
}

/** The side whose Starting area a Tile belongs to, or null when it belongs to neither. */
export function startingAreaAt(layout: Layout, tile: TilePosition): Side | null {
  if (!hasTile(layout, tile)) {
    return null;
  }
  return SIDES[(layout.areas[tile.y * layout.width + tile.x] as number) - 1] ?? null;
}

/** Every Tile of a Combat map, row by row from the north, each row from the west. */
export function allTiles(map: Size): TilePosition[] {
  const tiles: TilePosition[] = [];
  for (let y = 0; y < map.height; y += 1) {
    for (let x = 0; x < map.width; x += 1) {
      tiles.push({ x, y });
    }
  }
  return tiles;
}

/** The sum of the columns and of the rows of some Tiles, from which their middle follows. */
export const sumOfTiles = (tiles: readonly TilePosition[]): TilePosition =>
  tiles.reduce((sum, tile) => ({ x: sum.x + tile.x, y: sum.y + tile.y }), { x: 0, y: 0 });

/**
 * TCOMBAT, Placement, Start: how far a Tile lies from the middle of some Tiles, i.e. from the mean of their centres:
 * the distance squared and scaled by the number of Tiles, so that it is a whole number.
 */
export function farFromMiddle(tiles: readonly TilePosition[]): (tile: TilePosition) => number {
  const sum = sumOfTiles(tiles);
  return (tile) => (tile.x * tiles.length - sum.x) ** 2 + (tile.y * tiles.length - sum.y) ** 2;
}

/** The Tiles of the Starting area of a side. */
export function startingAreaTiles(layout: Layout, side: Side): TilePosition[] {
  return allTiles(layout).filter((tile) => startingAreaAt(layout, tile) === side);
}

/** TCOMBAT, Valid Combat maps: a Tile is open when it holds no Tile object. */
export function isOpenTile(layout: Layout, tile: TilePosition): boolean {
  return tileObjectAt(layout, tile) === null;
}

/**
 * TCOMBAT, Pieces: whether a Tile object is beside a Tile: the Tile shares an Edge with a Tile that the Tile object
 * fills, and is none of them.
 */
export function objectBeside(object: TileObject, x: number, y: number): boolean {
  const within = (value: number, from: number, length: number): boolean =>
    value >= from && value < from + length;
  return (
    (within(x, object.x, object.width) && (y === object.y - 1 || y === object.y + object.depth)) ||
    (within(y, object.y, object.depth) && (x === object.x - 1 || x === object.x + object.width))
  );
}

/**
 * TCOMBAT, Valid Combat maps: the Tile, by its index, that one step from the Tile at `index` toward a direction
 * reaches: the open Tile that shares the Edge toward that direction with it, across an Edge whose Edge piece, if any,
 * has Movement Open; −1 where the step reaches none. MAPGEN, Map score, walks a way by the same steps.
 */
export function stepFrom(layout: Layout, index: number, direction: Direction): number {
  const { width, height } = layout;
  const x = index % width;
  const y = (index - x) / width;
  let neighbour = -1;
  let piece: EdgePiece | null | undefined = null;
  // The north Edge of a Tile is `northEdges[index]` and its west Edge `westEdges[index + y]`.
  if (direction === 'north') {
    if (y > 0) {
      neighbour = index - width;
      piece = layout.northEdges[index];
    }
  } else if (direction === 'south') {
    if (y < height - 1) {
      neighbour = index + width;
      piece = layout.northEdges[index + width];
    }
  } else if (direction === 'west') {
    if (x > 0) {
      neighbour = index - 1;
      piece = layout.westEdges[index + y];
    }
  } else if (x < width - 1) {
    neighbour = index + 1;
    piece = layout.westEdges[index + y + 1];
  }
  if (neighbour < 0 || (piece != null && piece.kind.movement !== 'open')) {
    return -1;
  }
  return (layout.objectOn[neighbour] as number) < 0 ? neighbour : -1;
}

/**
 * TCOMBAT, Valid Combat maps: the open Tiles reached from an open Tile by steps, each from an open Tile to an open
 * Tile that shares an Edge with it, across an Edge whose Edge piece, if any, has Movement Open. The Tile
 * itself is among them.
 */
export function tilesReachedFrom(layout: Layout, from: TilePosition): TilePosition[] {
  const start = from.y * layout.width + from.x;
  const seen = new Uint8Array(layout.width * layout.height);
  seen[start] = 1;
  const reached: number[] = [start];
  // The list grows while it is walked, so that each Tile reached is stepped from in its turn.
  for (const index of reached) {
    for (const direction of DIRECTIONS) {
      const next = stepFrom(layout, index, direction);
      if (next >= 0 && seen[next] === 0) {
        seen[next] = 1;
        reached.push(next);
      }
    }
  }
  return reached.map((index) => ({
    x: index % layout.width,
    y: (index - (index % layout.width)) / layout.width,
  }));
}

const isSize = (value: number): boolean =>
  Number.isInteger(value) && value >= 1 && value <= COMBAT_MAP_MAX_SIZE;

/** TCOMBAT, CombatMap, `edge_pieces`: a character is a letter or a digit. */
const EDGE_LETTER = /^[A-Za-z0-9]$/;

/** The characters that may stand for a kind of Edge piece, in the order in which a free one is taken. */
export const EDGE_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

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
 * TCOMBAT, CombatMap: what is wrong with a Combat map as a value, whatever kinds of Piece a Game build has: its name,
 * its size, the characters of `edge_pieces`, how many texts each list has, how long each text is, whether each
 * character stands for something, and where each Tile object is said to stand.
 */
function formProblems(map: CombatMap): string[] {
  const messages: string[] = [];
  if (map.name === '') {
    messages.push('the name is empty');
  }
  const letters = new Set<string>();
  for (const { letter } of map.edgePieces) {
    if (!EDGE_LETTER.test(letter)) {
      messages.push(`edge_pieces names "${letter}", which is no letter and no digit`);
    } else if (letters.has(letter)) {
      messages.push(`edge_pieces names "${letter}" more than once`);
    }
    letters.add(letter);
  }
  if (!isSize(map.width) || !isSize(map.height)) {
    messages.push(
      `the size is ${map.width} by ${map.height}; each is a whole number from 1 to ${COMBAT_MAP_MAX_SIZE}`,
    );
    return messages;
  }
  const edgeLetters = new Set([EMPTY_LETTER, ...letters]);
  const areaLetters = new Set([EMPTY_LETTER, ...SIDES.map((side) => STARTING_AREA_LETTERS[side])]);
  messages.push(
    ...textProblems('north_edges', map.northEdges, map.height + 1, map.width, edgeLetters),
    ...textProblems('west_edges', map.westEdges, map.height, map.width + 1, edgeLetters),
    ...textProblems('starting_areas', map.startingAreas, map.height, map.width, areaLetters),
  );
  map.objects.forEach((object, index) => {
    if (!Number.isInteger(object.x) || !Number.isInteger(object.y)) {
      messages.push(`Tile object ${index + 1} has an x or a y that is no whole number`);
    }
    if (![0, 1, 2, 3].includes(object.turns)) {
      messages.push(`Tile object ${index + 1} has turns that are not 1, 2, or 3`);
    }
  });
  const groundLetters = new Set<string>();
  for (const { letter } of map.groundMaterials) {
    if (!EDGE_LETTER.test(letter)) {
      messages.push(`ground_materials names "${letter}", which is no letter and no digit`);
    } else if (groundLetters.has(letter)) {
      messages.push(`ground_materials names "${letter}" more than once`);
    }
    groundLetters.add(letter);
  }
  messages.push(
    ...textProblems('ground', map.ground, map.height, map.width, new Set([EMPTY_LETTER, ...groundLetters])),
  );
  map.roofs.forEach((roof, index) => {
    if (!ROOF_SHAPES.includes(roof.shape)) {
      messages.push(`roof ${index + 1} has a shape that is not flat or gable`);
    }
    if (!Number.isInteger(roof.x) || !Number.isInteger(roof.y)) {
      messages.push(`roof ${index + 1} has an x or a y that is no whole number`);
    }
    if (!isSize(roof.width) || !isSize(roof.depth)) {
      messages.push(`roof ${index + 1} has a width or a depth that is no whole number of at least 1`);
    }
  });
  return messages;
}

/**
 * TCOMBAT, CombatMap: what is wrong with the shape of a Combat map for the kinds of Piece of a Game build: what
 * `formProblems` finds, each character of `edge_pieces` that names no kind of Edge piece or no variant of its kind,
 * and each Tile object that is of no kind of Tile object, has no such variant, does not lie on the Combat map with
 * every Tile it fills, fills a Tile that another fills, or fills a Tile of a Starting area; each character of
 * `ground_materials` that names no PieceMaterial that covers `ground`; and each roof that names no PieceMaterial that
 * covers `roof`, does not lie on the Combat map with every Tile it covers, or covers a Tile that another covers. A
 * Combat map with no such problem can be read Tile by Tile.
 */
export function combatMapShapeProblems(map: CombatMap, kinds: PieceKinds): CombatMapProblem[] {
  const messages = formProblems(map);
  const tiles: TilePosition[] = [];
  if (messages.length === 0) {
    for (const { letter, kind: id, variant } of map.edgePieces) {
      const kind = kinds.kind(id);
      if (kind === null || kind.standsOn !== 'edge') {
        messages.push(`edge_pieces: "${letter}" names ${id}, which is no kind of Edge piece`);
      } else if (variant !== null && !hasVariant(kind, variant)) {
        messages.push(`edge_pieces: "${letter}" names ${variant}, which is no variant of ${id}`);
      }
    }
    const filled = new Set<number>();
    map.objects.forEach((object, index) => {
      const kind = kinds.kind(object.kind);
      const named = `Tile object ${index + 1}`;
      if (kind === null || kind.standsOn !== 'tiles') {
        messages.push(`${named} is of ${object.kind}, which is no kind of Tile object`);
        return;
      }
      if (object.variant !== null && !hasVariant(kind, object.variant)) {
        messages.push(`${named} names ${object.variant}, which is no variant of ${object.kind}`);
      }
      const fills = tilesFilled(kind, object, object.turns);
      if (fills.some((tile) => !hasTile(map, tile))) {
        messages.push(`${named}, ${kind.name}, does not lie on the Combat map with every Tile it fills`);
        return;
      }
      for (const tile of fills) {
        const index = tile.y * map.width + tile.x;
        if (filled.has(index)) {
          messages.push(
            `${named}, ${kind.name}, fills the Tile in column ${tile.x + 1} of row ${tile.y + 1}, which another fills`,
          );
          tiles.push(tile);
        } else if (letterAt(map.startingAreas, tile.y, tile.x) !== EMPTY_LETTER) {
          messages.push(
            `${named}, ${kind.name}, fills the Tile in column ${tile.x + 1} of row ${tile.y + 1}, which belongs to a Starting area`,
          );
          tiles.push(tile);
        }
        filled.add(index);
      }
    });
    for (const { letter, material } of map.groundMaterials) {
      if (kinds.material(material)?.covers !== 'ground') {
        messages.push(
          `ground_materials: "${letter}" names ${material}, which is no PieceMaterial that covers ground`,
        );
      }
    }
    const roofed = new Set<number>();
    map.roofs.forEach((roof, index) => {
      const named = `Roof ${index + 1}`;
      if (kinds.material(roof.material)?.covers !== 'roof') {
        messages.push(`${named} is of ${roof.material}, which is no PieceMaterial that covers roof`);
      }
      const covers = tilesUnderRoof(roof);
      if (covers.some((tile) => !hasTile(map, tile))) {
        messages.push(`${named} does not lie on the Combat map with every Tile it covers`);
        return;
      }
      for (const tile of covers) {
        const index = tile.y * map.width + tile.x;
        if (roofed.has(index)) {
          messages.push(
            `${named} covers the Tile in column ${tile.x + 1} of row ${tile.y + 1}, which another covers`,
          );
          tiles.push(tile);
        }
        roofed.add(index);
      }
    });
  }
  return messages.map((message) => ({ kind: 'shape', message, tiles }));
}

/**
 * TCOMBAT, Valid Combat maps: what keeps a Combat map from being valid. It has no problem exactly when it is valid:
 * each Starting area has room to stand, and every open Tile is reached from every other open Tile.
 */
export function combatMapProblems(map: CombatMap, kinds: PieceKinds): CombatMapProblem[] {
  const shape = combatMapShapeProblems(map, kinds);
  if (shape.length > 0) {
    return shape;
  }
  const layout = layoutOf(map, kinds);
  const problems: CombatMapProblem[] = [];
  // Room to stand.
  for (const side of SIDES) {
    const tiles = startingAreaTiles(layout, side);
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
    if (!isOpenTile(layout, tile) || placed.has(tile.y * map.width + tile.x)) {
      continue;
    }
    const ground = tilesReachedFrom(layout, tile);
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
export function builtInCombatMaps(gdrs: GdrCatalog, kinds: PieceKinds): readonly CombatMap[] {
  const maps = gdrs.combatMaps.map(combatMapOf);
  const problems = maps.flatMap((map) =>
    combatMapProblems(map, kinds).map((problem) => `CombatMap ${map.id}: ${problem.message}`),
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

/** An Edge piece as a Combat map names it: its kind and, where it has one, its variant. */
export type EdgePieceName = Pick<CombatMapEdgePiece, 'kind' | 'variant'>;

/**
 * MAPED, Brushes: the Combat map with an Edge piece of a kind and a variant on an Edge in place of what the Edge held,
 * or with nothing there for null. An Edge the Combat map does not have changes nothing. TCOMBAT, Tiles and Edges: an
 * Edge holds at most one Edge piece.
 *
 * TCOMBAT, CombatMap, `edge_pieces`: the Edge piece gets the character that stands for its kind and its variant, and
 * where none does yet, one is added: the character that the first of `preferred` gives that kind and variant, e.g.
 * those of the CombatMaps of the Game build, where no other has it, and otherwise the first letter or digit that
 * stands for nothing. A character that no Edge holds any more is given up before the Edge piece is left out.
 */
export function withEdgePiece(
  map: CombatMap,
  edge: EdgePosition,
  piece: EdgePieceName | null,
  preferred: readonly CombatMapEdgePiece[] = [],
): CombatMap {
  if (!hasEdge(map, edge)) {
    return map;
  }
  const put = (edgePieces: readonly CombatMapEdgePiece[], letter: string): CombatMap =>
    edge.line === 'north'
      ? { ...map, edgePieces, northEdges: withLetter(map.northEdges, edge.y, edge.x, letter) }
      : { ...map, edgePieces, westEdges: withLetter(map.westEdges, edge.y, edge.x, letter) };
  if (piece === null) {
    return put(map.edgePieces, EMPTY_LETTER);
  }
  const same = (each: EdgePieceName): boolean => each.kind === piece.kind && each.variant === piece.variant;
  const known = map.edgePieces.find(same);
  if (known !== undefined) {
    return put(map.edgePieces, known.letter);
  }
  let edgePieces = map.edgePieces;
  const free = (): string | undefined => {
    const taken = new Set(edgePieces.map((each) => each.letter));
    const wished = preferred.find((each) => same(each) && !taken.has(each.letter))?.letter;
    return wished ?? Array.from(EDGE_LETTERS).find((letter) => !taken.has(letter));
  };
  let letter = free();
  if (letter === undefined) {
    const used = new Set([...map.northEdges, ...map.westEdges].flatMap((text) => Array.from(text)));
    edgePieces = edgePieces.filter((each) => used.has(each.letter));
    letter = free();
    if (letter === undefined) {
      return map;
    }
  }
  return put([...edgePieces, { letter, kind: piece.kind, variant: piece.variant }], letter);
}

/** The Combat map without each Tile object that fills one of `tiles`, and with those Tiles in neither Starting area. */
function withTilesCleared(map: CombatMap, kinds: PieceKinds, tiles: readonly TilePosition[]): CombatMap {
  const cleared = new Set(tiles.map((tile) => tile.y * map.width + tile.x));
  const objects = map.objects.filter((object) => {
    const kind = kinds.kind(object.kind);
    const fills = kind === null ? [{ x: object.x, y: object.y }] : tilesFilled(kind, object, object.turns);
    return !fills.some((tile) => cleared.has(tile.y * map.width + tile.x));
  });
  let startingAreas = map.startingAreas;
  for (const tile of tiles) {
    if (hasTile(map, tile) && letterAt(startingAreas, tile.y, tile.x) !== EMPTY_LETTER) {
      startingAreas = withLetter(startingAreas, tile.y, tile.x, EMPTY_LETTER);
    }
  }
  return objects.length === map.objects.length && startingAreas === map.startingAreas
    ? map
    : { ...map, objects, startingAreas };
}

/**
 * MAPED, Brushes: the Combat map with a Tile object of a kind whose north-west Tile is `tile`, in place of what the
 * Tiles it fills held: where a Tile object of several Tiles filled one of them, the whole of it goes. A Tile object
 * that would not lie on the Combat map with every Tile it fills changes nothing. TCOMBAT, Starting areas: a Tile that
 * holds a Tile object belongs to neither Starting area.
 */
export function withTileObject(
  map: CombatMap,
  kinds: PieceKinds,
  tile: TilePosition,
  object: Pick<CombatMapObject, 'kind'> & Partial<Pick<CombatMapObject, 'turns' | 'variant'>>,
): CombatMap {
  const kind = kinds.kind(object.kind);
  if (kind === null || kind.standsOn !== 'tiles') {
    throw new EngineDefect(`${object.kind} is no kind of Tile object`);
  }
  const turns = object.turns ?? 0;
  const fills = tilesFilled(kind, tile, turns);
  if (fills.some((each) => !hasTile(map, each))) {
    return map;
  }
  const cleared = withTilesCleared(map, kinds, fills);
  return {
    ...cleared,
    objects: [
      ...cleared.objects,
      { kind: kind.id, x: tile.x, y: tile.y, turns, variant: object.variant ?? null },
    ],
  };
}

/** MAPED, Brushes: the Combat map with a Tile in the Starting area of a side, in place of what the Tile held. */
export function withStartingArea(
  map: CombatMap,
  kinds: PieceKinds,
  tile: TilePosition,
  side: Side,
): CombatMap {
  if (!hasTile(map, tile)) {
    return map;
  }
  const cleared = withTilesCleared(map, kinds, [tile]);
  return {
    ...cleared,
    startingAreas: withLetter(cleared.startingAreas, tile.y, tile.x, STARTING_AREA_LETTERS[side]),
  };
}

/**
 * MAPED, Brushes: the Combat map without the Tile object that fills a Tile, the whole of it, and with the Tile in
 * neither Starting area.
 */
export function withEmptyTile(map: CombatMap, kinds: PieceKinds, tile: TilePosition): CombatMap {
  return hasTile(map, tile) ? withTilesCleared(map, kinds, [tile]) : map;
}

/**
 * MAPED, Brushes, Ground: the Combat map with the ground of a Tile covered by a PieceMaterial, or bare for null. A
 * Tile the Combat map does not have changes nothing.
 *
 * TCOMBAT, CombatMap, `ground_materials`: the ground gets the character that stands for the PieceMaterial, and where
 * none does yet, one is added, as `withEdgePiece` adds one for an Edge piece: the character that the first of
 * `preferred` gives the PieceMaterial where no other has it, and otherwise the first letter or digit that stands for
 * nothing. A character that no Tile holds any more is given up before the ground is left as it was.
 */
export function withGround(
  map: CombatMap,
  tile: TilePosition,
  material: string | null,
  preferred: readonly CombatMapGroundMaterial[] = [],
): CombatMap {
  if (!hasTile(map, tile)) {
    return map;
  }
  const put = (groundMaterials: readonly CombatMapGroundMaterial[], letter: string): CombatMap =>
    letterAt(map.ground, tile.y, tile.x) === letter && groundMaterials === map.groundMaterials
      ? map
      : { ...map, groundMaterials, ground: withLetter(map.ground, tile.y, tile.x, letter) };
  if (material === null) {
    return put(map.groundMaterials, EMPTY_LETTER);
  }
  const known = map.groundMaterials.find((each) => each.material === material);
  if (known !== undefined) {
    return put(map.groundMaterials, known.letter);
  }
  let groundMaterials = map.groundMaterials;
  const free = (): string | undefined => {
    const taken = new Set(groundMaterials.map((each) => each.letter));
    const wished = preferred.find((each) => each.material === material && !taken.has(each.letter))?.letter;
    return wished ?? Array.from(EDGE_LETTERS).find((letter) => !taken.has(letter));
  };
  let letter = free();
  if (letter === undefined) {
    const used = new Set(map.ground.flatMap((text) => Array.from(text)));
    groundMaterials = groundMaterials.filter((each) => used.has(each.letter));
    letter = free();
    if (letter === undefined) {
      return map;
    }
  }
  return put([...groundMaterials, { letter, material }], letter);
}

/** The Combat map without each roof that covers one of `tiles`. */
export function withoutRoofsOver(map: CombatMap, tiles: readonly TilePosition[]): CombatMap {
  const cleared = new Set(tiles.map((tile) => tile.y * map.width + tile.x));
  const roofs = map.roofs.filter(
    (roof) => !tilesUnderRoof(roof).some((tile) => cleared.has(tile.y * map.width + tile.x)),
  );
  return roofs.length === map.roofs.length ? map : { ...map, roofs };
}

/**
 * MAPED, Brushes, Roofs: the Combat map with a roof over a rectangle of Tiles, in place of every roof that covered
 * one of them. A roof that would not lie on the Combat map with every Tile it covers changes nothing.
 */
export function withRoof(map: CombatMap, roof: CombatMapRoof): CombatMap {
  const covers = tilesUnderRoof(roof);
  if (covers.length === 0 || covers.some((tile) => !hasTile(map, tile))) {
    return map;
  }
  return { ...map, roofs: [...withoutRoofsOver(map, covers).roofs, roof] };
}

/** A Combat map of a size that holds nothing: no Piece, no Starting area, bare ground, and no roof. */
export function emptyCombatMap(id: string, name: string, width: number, height: number): CombatMap {
  return {
    format: COMBAT_MAP_FORMAT,
    id,
    name,
    width,
    height,
    edgePieces: [],
    northEdges: emptyTexts(height + 1, width),
    westEdges: emptyTexts(height, width + 1),
    startingAreas: emptyTexts(height, width),
    objects: [],
    groundMaterials: [],
    ground: emptyTexts(height, width),
    roofs: [],
  };
}

/**
 * The Combat map at another size, its north-west corner where it was: Tiles and Edges that no longer lie on it are
 * dropped with what they hold, a Tile object with every Tile it fills and a roof with every Tile it covers, and new
 * ones hold nothing and are bare. A size outside TCOMBAT, CombatMap changes nothing.
 */
export function resizedCombatMap(
  map: CombatMap,
  kinds: PieceKinds,
  width: number,
  height: number,
): CombatMap {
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
    startingAreas: fitted(map.startingAreas, height, width),
    objects: map.objects.filter((object) => {
      const kind = kinds.kind(object.kind);
      const fills = kind === null ? [{ x: object.x, y: object.y }] : tilesFilled(kind, object, object.turns);
      return fills.every((tile) => hasTile({ width, height }, tile));
    }),
    ground: fitted(map.ground, height, width),
    roofs: map.roofs.filter((roof) => tilesUnderRoof(roof).every((tile) => hasTile({ width, height }, tile))),
  };
}

const isTexts = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The `edge_pieces` a value holds, or null when it holds none as a Combat map does. */
function edgePiecesOfValue(value: unknown): CombatMapEdgePiece[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const pieces: CombatMapEdgePiece[] = [];
  for (const item of value) {
    if (!isRecord(item)) {
      return null;
    }
    const { letter, kind, variant } = item;
    if (typeof letter !== 'string' || typeof kind !== 'string' || kind === '') {
      return null;
    }
    if (variant !== null && typeof variant !== 'string') {
      return null;
    }
    pieces.push({ letter, kind, variant });
  }
  return pieces;
}

/** The `objects` a value holds, or null when it holds none as a Combat map does. */
function objectsOfValue(value: unknown): CombatMapObject[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const objects: CombatMapObject[] = [];
  for (const item of value) {
    if (!isRecord(item)) {
      return null;
    }
    const { kind, x, y, turns, variant } = item;
    if (typeof kind !== 'string' || kind === '' || typeof x !== 'number' || typeof y !== 'number') {
      return null;
    }
    if (turns !== 0 && turns !== 1 && turns !== 2 && turns !== 3) {
      return null;
    }
    if (variant !== null && typeof variant !== 'string') {
      return null;
    }
    objects.push({ kind, x, y, turns, variant });
  }
  return objects;
}

/** The `groundMaterials` a value holds, or null when it holds none as a Combat map does. */
function groundMaterialsOfValue(value: unknown): CombatMapGroundMaterial[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const materials: CombatMapGroundMaterial[] = [];
  for (const item of value) {
    if (!isRecord(item)) {
      return null;
    }
    const { letter, material } = item;
    if (typeof letter !== 'string' || typeof material !== 'string' || material === '') {
      return null;
    }
    materials.push({ letter, material });
  }
  return materials;
}

/** The `roofs` a value holds, or null when it holds none as a Combat map does. */
function roofsOfValue(value: unknown): CombatMapRoof[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const roofs: CombatMapRoof[] = [];
  for (const item of value) {
    if (!isRecord(item)) {
      return null;
    }
    const { shape, x, y, width, depth, material } = item;
    if (
      (shape !== 'flat' && shape !== 'gable') ||
      typeof x !== 'number' ||
      typeof y !== 'number' ||
      typeof width !== 'number' ||
      typeof depth !== 'number' ||
      typeof material !== 'string' ||
      material === ''
    ) {
      return null;
    }
    roofs.push({ shape, x, y, width, depth, material });
  }
  return roofs;
}

const sameTexts = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((text, index) => text === b[index]);

/** Whether two Combat maps are equal in everything but their identifier. */
export function sameCombatMap(a: CombatMap, b: CombatMap): boolean {
  return (
    a.name === b.name &&
    a.width === b.width &&
    a.height === b.height &&
    sameTexts(a.northEdges, b.northEdges) &&
    sameTexts(a.westEdges, b.westEdges) &&
    sameTexts(a.startingAreas, b.startingAreas) &&
    a.edgePieces.length === b.edgePieces.length &&
    a.edgePieces.every((piece, index) => {
      const other = b.edgePieces[index];
      return (
        other !== undefined &&
        piece.letter === other.letter &&
        piece.kind === other.kind &&
        piece.variant === other.variant
      );
    }) &&
    a.objects.length === b.objects.length &&
    a.objects.every((object, index) => {
      const other = b.objects[index];
      return (
        other !== undefined &&
        object.kind === other.kind &&
        object.x === other.x &&
        object.y === other.y &&
        object.turns === other.turns &&
        object.variant === other.variant
      );
    }) &&
    sameTexts(a.ground, b.ground) &&
    a.groundMaterials.length === b.groundMaterials.length &&
    a.groundMaterials.every((each, index) => {
      const other = b.groundMaterials[index];
      return other !== undefined && each.letter === other.letter && each.material === other.material;
    }) &&
    a.roofs.length === b.roofs.length &&
    a.roofs.every((roof, index) => {
      const other = b.roofs[index];
      return (
        other !== undefined &&
        roof.shape === other.shape &&
        roof.x === other.x &&
        roof.y === other.y &&
        roof.width === other.width &&
        roof.depth === other.depth &&
        roof.material === other.material
      );
    })
  );
}

/**
 * The Combat map a value read from outside the Game build is, e.g. one parsed from stored JSON, or null when it is
 * not one with the properties of a CombatMap. Whether the kinds it names are kinds of the Game build, and whether it
 * is a valid Combat map, is not asked; see `combatMapShapeProblems`. A value that states no ground and no roofs, e.g.
 * a Custom Combat map stored before a Combat map had them, has bare ground and no roof.
 */
export function combatMapOfValue(value: unknown): CombatMap | null {
  if (!isRecord(value)) {
    return null;
  }
  const { format, id, name, width, height, northEdges, westEdges, startingAreas } = value;
  const edgePieces = edgePiecesOfValue(value['edgePieces']);
  const objects = objectsOfValue(value['objects']);
  const groundMaterials =
    value['groundMaterials'] === undefined ? [] : groundMaterialsOfValue(value['groundMaterials']);
  const roofs = value['roofs'] === undefined ? [] : roofsOfValue(value['roofs']);
  const ground =
    value['ground'] === undefined && typeof width === 'number' && typeof height === 'number'
      ? bareGround(width, height)
      : value['ground'];
  if (
    groundMaterials === null ||
    roofs === null ||
    !isTexts(ground) ||
    format !== COMBAT_MAP_FORMAT ||
    typeof id !== 'string' ||
    id === '' ||
    typeof name !== 'string' ||
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    edgePieces === null ||
    !isTexts(northEdges) ||
    !isTexts(westEdges) ||
    !isTexts(startingAreas) ||
    objects === null
  ) {
    return null;
  }
  const map: CombatMap = {
    format,
    id,
    name,
    width,
    height,
    edgePieces,
    northEdges,
    westEdges,
    startingAreas,
    objects,
    groundMaterials,
    ground,
    roofs,
  };
  return formProblems(map).length === 0 ? map : null;
}

/**
 * The format before this one, which drew what each Tile holds as `tiles` and knew six kinds of Piece, each by one
 * Letter: the kind that each Letter of an Edge stood for, and the Letter of Sandbags on a Tile.
 */
const EARLIER_FORMAT = 1;
const EARLIER_EDGE_LETTERS: readonly CombatMapEdgePiece[] = [
  { letter: 'W', kind: 'wall', variant: null },
  { letter: 'N', kind: 'wall_with_window', variant: null },
  { letter: 'D', kind: 'door', variant: null },
  { letter: 'O', kind: 'doorway', variant: null },
  { letter: 'H', kind: 'half_wall', variant: null },
];
const EARLIER_SANDBAGS = { letter: 'S', kind: 'sandbags' } as const;

/**
 * MAPED, Custom Combat maps: the Combat map that a value in the format before this one holds, converted, so that no
 * Custom Combat map which the Global configuration keeps is lost; null when the value is none.
 */
function earlierCombatMapOfValue(value: unknown): CombatMap | null {
  if (!isRecord(value) || value['format'] !== EARLIER_FORMAT) {
    return null;
  }
  const { id, name, width, height, northEdges, westEdges, tiles } = value;
  if (
    typeof id !== 'string' ||
    typeof name !== 'string' ||
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !isTexts(northEdges) ||
    !isTexts(westEdges) ||
    !isTexts(tiles)
  ) {
    return null;
  }
  const used = new Set([...northEdges, ...westEdges].flatMap((text) => Array.from(text)));
  const objects: CombatMapObject[] = [];
  tiles.forEach((text, y) => {
    Array.from(text).forEach((letter, x) => {
      if (letter === EARLIER_SANDBAGS.letter) {
        objects.push({ kind: EARLIER_SANDBAGS.kind, x, y, turns: 0, variant: null });
      }
    });
  });
  return combatMapOfValue({
    format: COMBAT_MAP_FORMAT,
    id,
    name,
    width,
    height,
    edgePieces: EARLIER_EDGE_LETTERS.filter((piece) => used.has(piece.letter)),
    northEdges,
    westEdges,
    startingAreas: tiles.map((text) => text.replaceAll(EARLIER_SANDBAGS.letter, EMPTY_LETTER)),
    objects,
  });
}

/**
 * MAPED, Custom Combat maps: the list of Combat maps a stored text holds, or null when the text is not a JSON list of
 * Combat maps, each with the properties of a CombatMap, an identifier no other has, and a name no other has. A Combat
 * map in the format before this one is converted as it is read.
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
    const map = combatMapOfValue(item) ?? earlierCombatMapOfValue(item);
    if (map === null || maps.some((other) => other.id === map.id || other.name === map.name)) {
      return null;
    }
    maps.push(map);
  }
  return maps;
}
