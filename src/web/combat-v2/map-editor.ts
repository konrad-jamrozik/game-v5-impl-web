/**
 * MAPED: what the Map editor decides without drawing: its Brushes, what the pointer is on, what a Stroke covers and
 * changes, what a click erases, the steps of undo and redo, the names and the list of the Custom Combat maps, and the checks it shows.
 * Nothing here reads a browser. A Combat map is changed as a value, by the engine's own operations.
 */
import {
  COMBAT_MAP_FORMAT,
  DIRECTIONS,
  SIDES,
  SIDE_NAMES,
  STARTING_AREA_MIN_TILES,
  combatMapProblems,
  combatMapsOfText,
  edgeOf,
  edgePieceOn,
  emptyCombatMap,
  hasEdge,
  hasTile,
  layoutOf,
  sameCombatMap,
  startingAreaAt,
  startingAreaTiles,
  tileObjectAt,
  withEdgePiece,
  withEmptyTile,
  withStartingArea,
  withTileObject,
  type CombatMap,
  type CombatMapEdgePiece,
  type Direction,
  type EdgePosition,
  type PieceCatalog,
  type Side,
  type TilePosition,
} from '../../engine/index.ts';
import { colourOfKind } from './map-model.ts';
import { MAP_PALETTE } from './palette.ts';

/** MAPED, Map controls, New: a new Custom Combat map is named "Custom map" and is 40 Tiles wide and 32 high. */
export const NEW_MAP_NAME = 'Custom map';
export const NEW_MAP_WIDTH = 40;
export const NEW_MAP_HEIGHT = 32;

/** MAPED, Map controls, Duplicate: the copy is named after the Combat map shown with this added. */
export const COPY_SUFFIX = ' copy';

/** MAPED, Undo and redo: the Map editor keeps the last 100 steps. */
export const HISTORY_STEPS = 100;

/** MAPED, Custom Combat maps: the Global configuration setting that keeps them. */
export const CUSTOM_MAPS_SETTING = 'customCombatMaps';

// ---------------------------------------------------------------------------------------------------------------
// Brushes

/**
 * A Brush is named by the identifier of the kind of Piece it puts, or by `eraseEdge`, `room`, the side of the Starting
 * area it makes, or `eraseTile`.
 */
export type BrushId = string;

/** What a Brush puts, which is also what gives it its colour of the Map view; null for a Brush that erases. */
export type BrushPuts =
  | { readonly kind: 'piece'; readonly piece: string }
  | { readonly kind: 'area'; readonly side: Side }
  | null;

export interface Brush {
  readonly id: BrushId;
  readonly name: string;
  /** What its Stroke covers: Edges of one straight line, the rectangle of a room, or the Tiles passed over. */
  readonly on: 'edge' | 'room' | 'tile';
  readonly puts: BrushPuts;
}

/**
 * MAPED, Brushes: the kinds of Piece that have a Brush, by their identifiers, in the order of the table of the Brushes:
 * the kinds of Edge piece, and then the kinds of Tile object. A Brush reads the `name` of its kind.
 */
export const BRUSH_KINDS: readonly string[] = [
  'wall',
  'wall_with_window',
  'door',
  'doorway',
  'half_wall',
  'sandbags',
];

/** MAPED, Brushes: Room puts a Wall, i.e. a Piece of this kind. */
export const ROOM_KIND = 'wall';

/**
 * MAPED, Brushes: the list of Brushes, in the order of its table: one for each kind of Edge piece that has one, Erase
 * Edge, Room, one for each kind of Tile object that has one, one for each Starting area, and Erase Tile. `pieces` are
 * the kinds of Piece of the Game build; a kind that it lacks has no Brush.
 */
export function brushesOf(pieces: PieceCatalog): Brush[] {
  const pieceBrushes = (standsOn: 'edge' | 'tiles'): Brush[] =>
    BRUSH_KINDS.flatMap((id): Brush[] => {
      const kind = pieces.kind(id);
      return kind === null || kind.standsOn !== standsOn
        ? []
        : [
            {
              id: kind.id,
              name: kind.name,
              on: standsOn === 'edge' ? 'edge' : 'tile',
              puts: { kind: 'piece', piece: kind.id },
            },
          ];
    });
  const room = pieces.kind(ROOM_KIND);
  return [
    ...pieceBrushes('edge'),
    { id: 'eraseEdge', name: 'Erase Edge', on: 'edge', puts: null },
    ...(room === null || room.standsOn !== 'edge'
      ? []
      : [{ id: 'room', name: 'Room', on: 'room', puts: { kind: 'piece', piece: room.id } } as const]),
    ...pieceBrushes('tiles'),
    ...SIDES.map((side): Brush => ({
      id: side,
      name: `Starting area of the ${SIDE_NAMES[side]}`,
      on: 'tile',
      puts: { kind: 'area', side },
    })),
    { id: 'eraseTile', name: 'Erase Tile', on: 'tile', puts: null },
  ];
}

/**
 * MAPED, Brushes: each Brush stands beside the colour its Piece or Starting area has on the Map view; for a kind of
 * Piece that is the colour of most of its Voxels, as in the legend. A Brush that erases has none.
 */
export function brushColour(brush: Brush, pieces: PieceCatalog): string | null {
  if (brush.puts === null) {
    return null;
  }
  if (brush.puts.kind === 'area') {
    return MAP_PALETTE.startingAreas[brush.puts.side];
  }
  const kind = pieces.kind(brush.puts.piece);
  return kind === null ? null : colourOfKind(pieces, kind);
}

/** MAPED, Brushes: the Map editor opens with Wall. */
export const OPENING_BRUSH: BrushId = 'wall';

/** The Brush of a list with an identifier; where the list has none, its first Brush. */
export function brushOf(brushes: readonly Brush[], id: BrushId): Brush {
  const brush = brushes.find((item) => item.id === id) ?? brushes[0];
  if (brush === undefined) {
    throw new Error(`no Brush ${id}`);
  }
  return brush;
}

// ---------------------------------------------------------------------------------------------------------------
// Strokes

/** What the pointer is on: the Tile under it and the Edge under it. */
export interface Pick {
  readonly tile: TilePosition;
  readonly edge: EdgePosition;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/**
 * MAPED, Strokes: what the pointer is on, for the point of the floor under it, `x` metres east and `z` metres south
 * of the north-west corner of the Combat map. The Tile under the pointer is the one whose floor the pointer is over,
 * and the Edge under it is the Edge of that Tile nearest to it; of two Edges equally near, the first of north, east,
 * south, and west. A pointer off the Combat map counts as on the Tile of the rim nearest to it.
 */
export function pickAt(map: CombatMap, x: number, z: number): Pick {
  const { tile, edge } = nearestEdgeAt(map, x, z);
  return { tile, edge };
}

/** What the pointer is on, with how far it is from the Edge under it, in Tiles. */
function nearestEdgeAt(map: CombatMap, x: number, z: number): Pick & { readonly edgeDistance: number } {
  const tile = {
    x: clamp(Math.floor(x), 0, map.width - 1),
    y: clamp(Math.floor(z), 0, map.height - 1),
  };
  const alongX = clamp(x - tile.x, 0, 1);
  const alongZ = clamp(z - tile.y, 0, 1);
  const distance: Readonly<Record<Direction, number>> = {
    north: alongZ,
    east: 1 - alongX,
    south: 1 - alongZ,
    west: alongX,
  };
  let nearest: Direction = 'north';
  for (const direction of DIRECTIONS) {
    if (distance[direction] < distance[nearest]) {
      nearest = direction;
    }
  }
  return { tile, edge: edgeOf(tile, nearest), edgeDistance: distance[nearest] };
}

/** A Stroke under way: where it was pressed, where the pointer is, and the Tiles the pointer passed over. */
export interface Stroke {
  readonly brush: Brush;
  readonly start: Pick;
  readonly current: Pick;
  readonly passed: readonly TilePosition[];
}

const sameTile = (a: TilePosition, b: TilePosition): boolean => a.x === b.x && a.y === b.y;

/** The Tiles of the straight line from one Tile to another, both among them, so that a fast drag leaves no gap. */
export function tilesBetween(from: TilePosition, to: TilePosition): TilePosition[] {
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
  const tiles: TilePosition[] = [];
  for (let step = 0; step <= steps; step += 1) {
    const share = steps === 0 ? 0 : step / steps;
    tiles.push({
      x: Math.round(from.x + (to.x - from.x) * share),
      y: Math.round(from.y + (to.y - from.y) * share),
    });
  }
  return tiles;
}

export function strokeStarted(brush: Brush, pick: Pick): Stroke {
  return { brush, start: pick, current: pick, passed: [pick.tile] };
}

/** The Stroke after the pointer went on to `pick`. */
export function strokeMoved(stroke: Stroke, pick: Pick): Stroke {
  const passed = [...stroke.passed];
  for (const tile of tilesBetween(stroke.current.tile, pick.tile)) {
    if (!passed.some((other) => sameTile(other, tile))) {
      passed.push(tile);
    }
  }
  return { ...stroke, current: pick, passed };
}

/** What a Stroke covers, which the Map view highlights. */
export interface Cover {
  readonly edges: readonly EdgePosition[];
  readonly tiles: readonly TilePosition[];
}

const range = (from: number, to: number): number[] => {
  const low = Math.min(from, to);
  return Array.from({ length: Math.abs(to - from) + 1 }, (_, index) => low + index);
};

/**
 * MAPED, Strokes: what a Stroke covers. With a Brush for Edges, the Edge under the pointer at the press and every
 * Edge of the same straight line from it to the pointer. With Room, the rectangle of Tiles between the Tile at the
 * press and the Tile under the pointer, and the Edges of its outline. With a Brush for Tiles, every Tile the pointer
 * passed over.
 */
export function strokeCover(stroke: Stroke): Cover {
  const { start, current } = stroke;
  switch (stroke.brush.on) {
    case 'edge': {
      const { line, x, y } = start.edge;
      // A north Edge lies on a line from west to east, and a west Edge on one from north to south.
      const edges =
        line === 'north'
          ? range(x, current.tile.x).map((column): EdgePosition => ({ line, x: column, y }))
          : range(y, current.tile.y).map((row): EdgePosition => ({ line, x, y: row }));
      return { edges, tiles: [] };
    }
    case 'room': {
      const columns = range(start.tile.x, current.tile.x);
      const rows = range(start.tile.y, current.tile.y);
      const west = Math.min(start.tile.x, current.tile.x);
      const east = Math.max(start.tile.x, current.tile.x);
      const north = Math.min(start.tile.y, current.tile.y);
      const south = Math.max(start.tile.y, current.tile.y);
      return {
        edges: [
          ...columns.map((x): EdgePosition => ({ line: 'north', x, y: north })),
          ...columns.map((x): EdgePosition => ({ line: 'north', x, y: south + 1 })),
          ...rows.map((y): EdgePosition => ({ line: 'west', x: west, y })),
          ...rows.map((y): EdgePosition => ({ line: 'west', x: east + 1, y })),
        ],
        tiles: rows.flatMap((y) => columns.map((x) => ({ x, y }))),
      };
    }
    case 'tile':
      return { edges: [], tiles: stroke.passed };
  }
}

/** MAPED, Strokes: what the selected Brush would start on, which the Map view highlights while no Stroke is under way. */
export function hoverCover(brush: Brush, pick: Pick): Cover {
  return strokeCover(strokeStarted(brush, pick));
}

/**
 * MAPED, Brushes: the Combat map after a Stroke, as the table of the Brushes says for its Brush. `pieces` are the kinds
 * of Piece of the Game build. TCOMBAT, CombatMap, `edge_pieces`: an Edge piece of a kind that no character of the Combat
 * map stands for yet gets one by itself, the one that the first of `preferred` gives the kind where it is free, e.g.
 * those of the CombatMaps of the Game build.
 */
export function strokeApplied(
  map: CombatMap,
  stroke: Stroke,
  pieces: PieceCatalog,
  preferred: readonly CombatMapEdgePiece[] = [],
): CombatMap {
  const cover = strokeCover(stroke);
  const { brush } = stroke;
  let next = map;
  if (brush.on === 'tile') {
    for (const tile of cover.tiles) {
      if (!hasTile(next, tile)) {
        continue;
      }
      if (brush.puts === null) {
        next = withEmptyTile(next, pieces, tile);
      } else if (brush.puts.kind === 'area') {
        next = withStartingArea(next, pieces, tile, brush.puts.side);
      } else {
        next = withTileObject(next, pieces, tile, { kind: brush.puts.piece });
      }
    }
    return next;
  }
  // An Edge Brush puts its Edge piece or erases; Room puts a Wall on the outline.
  const piece =
    brush.puts !== null && brush.puts.kind === 'piece' ? { kind: brush.puts.piece, variant: null } : null;
  for (const edge of cover.edges) {
    if (hasEdge(next, edge)) {
      next = withEdgePiece(next, edge, piece, preferred);
    }
  }
  return next;
}

// ---------------------------------------------------------------------------------------------------------------
// Erasing by click

/**
 * MAPED, Erasing by click, Edge nearby: the Edge piece of the Edge under the pointer is erased first while the pointer
 * is at most this far from that Edge, in Tiles.
 */
export const ERASE_EDGE_REACH = 0.25;

/**
 * MAPED, Erasing by click: the Combat map after a click of the secondary mouse button at the point of the floor `x`
 * metres east and `z` metres south of the north-west corner of the Combat map. It erases by the first of these that
 * finds something to erase, and gives the Combat map itself when none does: the Edge piece of the Edge under the
 * pointer while the pointer is at most `ERASE_EDGE_REACH` from that Edge; what the Tile under the pointer holds, as the
 * Erase Tile Brush removes it; the Edge piece of the Edge under the pointer. A click off the Combat map is on nothing.
 * `pieces` are the kinds of Piece of the Game build.
 */
export function clickErased(map: CombatMap, pieces: PieceCatalog, x: number, z: number): CombatMap {
  if (x < 0 || z < 0 || x > map.width || z > map.height) {
    return map;
  }
  const layout = layoutOf(map, pieces);
  const { tile, edge, edgeDistance } = nearestEdgeAt(map, x, z);
  const holdsEdgePiece = hasEdge(map, edge) && edgePieceOn(layout, edge) !== null;
  if (holdsEdgePiece && edgeDistance <= ERASE_EDGE_REACH) {
    return withEdgePiece(map, edge, null);
  }
  if (tileObjectAt(layout, tile) !== null || startingAreaAt(layout, tile) !== null) {
    return withEmptyTile(map, pieces, tile);
  }
  return holdsEdgePiece ? withEdgePiece(map, edge, null) : map;
}

// ---------------------------------------------------------------------------------------------------------------
// Undo and redo

/** MAPED, Undo and redo: the steps of the Custom Combat map shown: those taken, the map as it is, and those taken back. */
export interface EditHistory {
  readonly past: readonly CombatMap[];
  readonly present: CombatMap;
  readonly future: readonly CombatMap[];
}

export function historyOf(map: CombatMap): EditHistory {
  return { past: [], present: map, future: [] };
}

/**
 * The history after a change made the Combat map `map`: one step more, of which the last `HISTORY_STEPS` are kept, and
 * no step taken back. A change that changes nothing is no step.
 */
export function stepped(history: EditHistory, map: CombatMap): EditHistory {
  if (sameCombatMap(history.present, map)) {
    return history;
  }
  return { past: [...history.past, history.present].slice(-HISTORY_STEPS), present: map, future: [] };
}

export const canUndo = (history: EditHistory): boolean => history.past.length > 0;
export const canRedo = (history: EditHistory): boolean => history.future.length > 0;

/** Undo: the history with its last step taken back. */
export function undone(history: EditHistory): EditHistory {
  const last = history.past.at(-1);
  if (last === undefined) {
    return history;
  }
  return { past: history.past.slice(0, -1), present: last, future: [history.present, ...history.future] };
}

/** Redo: the history with the step last taken back made again. */
export function redone(history: EditHistory): EditHistory {
  const next = history.future[0];
  if (next === undefined) {
    return history;
  }
  return { past: [...history.past, history.present], present: next, future: history.future.slice(1) };
}

// ---------------------------------------------------------------------------------------------------------------
// Custom Combat maps

/**
 * MAPED, Custom Combat maps: a name for a new Custom Combat map: `name` itself, or, where it is taken, `name` with a
 * space and the lowest whole number from 2 that makes it new, e.g. "Compound copy 2".
 */
export function freeName(name: string, taken: readonly string[]): string {
  if (!taken.includes(name)) {
    return name;
  }
  let number = 2;
  while (taken.includes(`${name} ${number}`)) {
    number += 1;
  }
  return `${name} ${number}`;
}

/** An identifier no Custom Combat map has, which no CombatMap of the Game build has either. */
function freeId(customs: readonly CombatMap[]): string {
  let number = 1;
  while (customs.some((map) => map.id === `custom:${number}`)) {
    number += 1;
  }
  return `custom:${number}`;
}

/** Whether a Combat map is a Custom Combat map, by its identifier. */
export function isCustomId(id: string): boolean {
  return id.startsWith('custom:');
}

/** The Custom Combat maps that the value of their setting holds; a value that holds none it permits gives none. */
export function customMapsOf(value: unknown): CombatMap[] {
  return combatMapsOfText(value) ?? [];
}

/** The value of the setting for a list of Custom Combat maps. */
export function customMapsText(customs: readonly CombatMap[]): string {
  return JSON.stringify(customs);
}

const namesOf = (maps: readonly CombatMap[]): string[] => maps.map((map) => map.name);

/**
 * A new Custom Combat map that equals `source` in everything but its identifier and its name: `name`, made new among
 * the names of `builtIn` and `customs`. New, Duplicate, and Import each make theirs so.
 */
export function customMapFrom(
  source: CombatMap,
  name: string,
  builtIn: readonly CombatMap[],
  customs: readonly CombatMap[],
): CombatMap {
  return {
    ...source,
    format: COMBAT_MAP_FORMAT,
    id: freeId(customs),
    name: freeName(name, [...namesOf(builtIn), ...namesOf(customs)]),
  };
}

/** MAPED, Map controls, New: a Custom Combat map named "Custom map", 40 Tiles wide and 32 high, that holds nothing. */
export function newCustomMap(builtIn: readonly CombatMap[], customs: readonly CombatMap[]): CombatMap {
  return customMapFrom(
    emptyCombatMap('', NEW_MAP_NAME, NEW_MAP_WIDTH, NEW_MAP_HEIGHT),
    NEW_MAP_NAME,
    builtIn,
    customs,
  );
}

/** MAPED, Map controls, Duplicate: a Custom Combat map equal to `map`, named after it with " copy" added. */
export function duplicateMap(
  map: CombatMap,
  builtIn: readonly CombatMap[],
  customs: readonly CombatMap[],
): CombatMap {
  return customMapFrom(map, `${map.name}${COPY_SUFFIX}`, builtIn, customs);
}

/**
 * MAPED, Map controls, Name: whether a Custom Combat map may take `name`: it is not empty, and no other Combat map of
 * the select has it.
 */
export function nameIsFree(
  name: string,
  map: CombatMap,
  builtIn: readonly CombatMap[],
  customs: readonly CombatMap[],
): boolean {
  return name !== '' && ![...builtIn, ...customs].some((other) => other.id !== map.id && other.name === name);
}

/** The list of Custom Combat maps with the one that has the identifier of `map` replaced by `map`. */
export function withCustomMap(customs: readonly CombatMap[], map: CombatMap): CombatMap[] {
  return customs.map((other) => (other.id === map.id ? map : other));
}

// ---------------------------------------------------------------------------------------------------------------
// Checks

/** One line of the checks: a check of a valid Combat map, whether it holds, and its count where it fails. */
export interface MapCheck {
  readonly key: string;
  readonly name: string;
  readonly holds: boolean;
  /** The count of a check that fails, e.g. "3 of 8 Tiles"; empty for one that holds. */
  readonly count: string;
}

/**
 * MAPED, Checks: the checks of a valid Combat map, Room to stand once for each side and One ground, as the engine's
 * own check of a Combat map finds them for the kinds of Piece of the Game build, `pieces`.
 */
export function mapChecks(map: CombatMap, pieces: PieceCatalog): MapCheck[] {
  const problems = combatMapProblems(map, pieces);
  const layout = layoutOf(map, pieces);
  const roomToStand = SIDES.map((side): MapCheck => {
    const fails = problems.some((problem) => problem.kind === 'roomToStand' && problem.side === side);
    return {
      key: `roomToStand-${side}`,
      name: `Room to stand, ${SIDE_NAMES[side]}`,
      holds: !fails,
      count: fails ? `${startingAreaTiles(layout, side).length} of ${STARTING_AREA_MIN_TILES} Tiles` : '',
    };
  });
  const cutOff = problems.find((problem) => problem.kind === 'oneGround');
  return [
    ...roomToStand,
    {
      key: 'oneGround',
      name: 'One ground',
      holds: cutOff === undefined,
      count:
        cutOff === undefined
          ? ''
          : `${cutOff.tiles.length} open ${cutOff.tiles.length === 1 ? 'Tile' : 'Tiles'} cut off`,
    },
  ];
}

/** How a check reads in the panel, e.g. "One ground ✓" or "Room to stand, Agents' side: 3 of 8 Tiles". */
export function checkLine(check: MapCheck): string {
  return check.holds ? `${check.name} ✓` : `${check.name}: ${check.count}`;
}

/**
 * MAPED, Checks: the Tiles the Map view marks: each Tile a failed check is about, once: every Tile of a Starting area
 * that has too few, and every open Tile cut off from the largest ground.
 */
export function markedTiles(map: CombatMap, pieces: PieceCatalog): TilePosition[] {
  const marked: TilePosition[] = [];
  const seen = new Set<number>();
  for (const problem of combatMapProblems(map, pieces)) {
    for (const tile of problem.tiles) {
      const key = tile.y * map.width + tile.x;
      if (!seen.has(key)) {
        seen.add(key);
        marked.push(tile);
      }
    }
  }
  return marked;
}
