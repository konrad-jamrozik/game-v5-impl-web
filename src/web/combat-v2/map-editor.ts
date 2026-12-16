/**
 * MAPED: what the Map editor decides without drawing: its Brushes, what the pointer is on, what a Stroke covers and
 * changes, what a click erases, the steps of undo and redo, the names and the list of the Custom Combat maps, and the checks it shows.
 * Nothing here reads a browser. A Combat map is changed as a value, by the engine's own operations. Regions, Stamps,
 * and the ways of finding a Brush are in `map-regions.ts`.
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
  hasVariant,
  layoutOf,
  sameCombatMap,
  startingAreaAt,
  startingAreaTiles,
  tileObjectAt,
  withEdgePiece,
  withEmptyTile,
  withGround,
  withRoof,
  withStartingArea,
  withTileObject,
  withoutRoofsOver,
  type CombatMap,
  type CombatMapEdgePiece,
  type CombatMapGroundMaterial,
  type Direction,
  type EdgePieceName,
  type EdgePosition,
  type PieceCatalog,
  type PieceKind,
  type PieceMaterial,
  type RoofShape,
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

/** MAPED, Brushes: the five groups in which the Brushes stand, in their order, each with its heading. */
export const BRUSH_GROUPS = [
  { id: 'edges', name: 'Edge pieces' },
  { id: 'objects', name: 'Tile objects' },
  { id: 'ground', name: 'Ground' },
  { id: 'roofs', name: 'Roofs' },
  { id: 'areas', name: 'Starting areas' },
] as const;

export type BrushGroup = (typeof BRUSH_GROUPS)[number]['id'];

/**
 * A Brush is named by the identifier of the kind of Piece it puts, by `ground:` and the identifier of the
 * PieceMaterial it gives the ground, by the side of the Starting area it makes, or by `room`, `eraseEdge`,
 * `eraseTile`, `bareGround`, `flatRoof`, `gableRoof`, or `eraseRoof`.
 */
export type BrushId = string;

/**
 * What a Brush puts; null for a Brush that removes an Edge piece or what a Tile holds. Room puts the Edge piece that
 * `BrushSettings` holds for it, the ground Brush of no PieceMaterial bares the ground, and the roof Brush of no shape
 * removes roofs.
 */
export type BrushPuts =
  | { readonly kind: 'piece'; readonly piece: string }
  | { readonly kind: 'room' }
  | { readonly kind: 'ground'; readonly material: string | null }
  | { readonly kind: 'roof'; readonly shape: RoofShape | null }
  | { readonly kind: 'area'; readonly side: Side }
  | null;

export interface Brush {
  readonly id: BrushId;
  readonly name: string;
  readonly group: BrushGroup;
  /**
   * MAPED, Strokes: what its Stroke covers: the Edges of one straight line; the rectangle of Tiles of a room, with the
   * Edges of its outline; a rectangle of Tiles; the Tiles that a Tile object of several Tiles fills; or the Tiles
   * passed over.
   */
  readonly on: 'edge' | 'room' | 'rectangle' | 'object' | 'tile';
  readonly puts: BrushPuts;
  /**
   * For the Brush of a kind of Tile object: how many Tiles it fills from west to east and from north to south while it
   * is not turned; null for every other Brush.
   */
  readonly size: readonly [number, number] | null;
}

/** MAPED, Brushes: Room puts a Wall, i.e. a Piece of this kind, where no Brush of a kind of Edge piece was selected. */
export const ROOM_KIND = 'wall';

/** MAPED, Brushes, Ground: the Brush that gives the ground a PieceMaterial, or Bare ground for null. */
export const groundBrushOf = (material: string | null): BrushId =>
  material === null ? 'bareGround' : `ground:${material}`;

const byName = (a: { readonly name: string }, b: { readonly name: string }): number =>
  a.name.localeCompare(b.name, 'en');

/** The kinds of Piece of a Game build that stand on Edges, or on Tiles, in the order of their names. */
export function kindsStandingOn(pieces: PieceCatalog, standsOn: 'edge' | 'tiles'): PieceKind[] {
  return pieces.kinds.filter((kind) => kind.standsOn === standsOn).sort(byName);
}

/** The PieceMaterials of a Game build that cover the ground, or a roof, in their authored order. */
export function materialsCovering(pieces: PieceCatalog, covers: 'ground' | 'roof'): PieceMaterial[] {
  return pieces.materials.filter((material) => material.covers === covers);
}

/**
 * MAPED, Brushes: the Brushes, made from the content of the Game build, group by group in the order of their table:
 * one for each kind of Edge piece, Room, and Erase Edge; one for each kind of Tile object, and Erase Tile; one for each
 * PieceMaterial that covers `ground`, and Bare ground; Flat roof, Gable roof, and Erase roof; and one for each
 * Starting area. The kinds stand in the order of their names, and the PieceMaterials in their authored order.
 */
export function brushesOf(pieces: PieceCatalog): Brush[] {
  return [
    ...kindsStandingOn(pieces, 'edge').map((kind): Brush => ({
      id: kind.id,
      name: kind.name,
      group: 'edges',
      on: 'edge',
      puts: { kind: 'piece', piece: kind.id },
      size: null,
    })),
    { id: 'room', name: 'Room', group: 'edges', on: 'room', puts: { kind: 'room' }, size: null },
    { id: 'eraseEdge', name: 'Erase Edge', group: 'edges', on: 'edge', puts: null, size: null },
    ...kindsStandingOn(pieces, 'tiles').map((kind): Brush => {
      const size = kind.size ?? [1, 1];
      return {
        id: kind.id,
        name: kind.name,
        group: 'objects',
        on: size[0] * size[1] > 1 ? 'object' : 'tile',
        puts: { kind: 'piece', piece: kind.id },
        size,
      };
    }),
    { id: 'eraseTile', name: 'Erase Tile', group: 'objects', on: 'tile', puts: null, size: null },
    ...materialsCovering(pieces, 'ground').map((material): Brush => ({
      id: groundBrushOf(material.id),
      name: material.name,
      group: 'ground',
      on: 'tile',
      puts: { kind: 'ground', material: material.id },
      size: null,
    })),
    {
      id: groundBrushOf(null),
      name: 'Bare ground',
      group: 'ground',
      on: 'tile',
      puts: { kind: 'ground', material: null },
      size: null,
    },
    {
      id: 'flatRoof',
      name: 'Flat roof',
      group: 'roofs',
      on: 'rectangle',
      puts: { kind: 'roof', shape: 'flat' },
      size: null,
    },
    {
      id: 'gableRoof',
      name: 'Gable roof',
      group: 'roofs',
      on: 'rectangle',
      puts: { kind: 'roof', shape: 'gable' },
      size: null,
    },
    {
      id: 'eraseRoof',
      name: 'Erase roof',
      group: 'roofs',
      on: 'tile',
      puts: { kind: 'roof', shape: null },
      size: null,
    },
    ...SIDES.map((side): Brush => ({
      id: side,
      name: `Starting area of the ${SIDE_NAMES[side]}`,
      group: 'areas',
      on: 'tile',
      puts: { kind: 'area', side },
      size: null,
    })),
  ];
}

/** MAPED, Brushes: the Map editor opens with the Brush of the Wall. */
export const OPENING_BRUSH: BrushId = 'wall';

/** The Brush of a list with an identifier; where the list has none, its first Brush. */
export function brushOf(brushes: readonly Brush[], id: BrushId): Brush {
  const brush = brushes.find((item) => item.id === id) ?? brushes[0];
  if (brush === undefined) {
    throw new Error(`no Brush ${id}`);
  }
  return brush;
}

/**
 * MAPED, Brushes: only the group of the selected Brush shows its Brushes, so the heading of another group selects a
 * Brush of that group: the one of `last` that the group has, i.e. the Brush selected in it last, and its first Brush
 * where it has none of them.
 */
export function brushOfGroup(brushes: readonly Brush[], group: BrushGroup, last: readonly BrushId[]): Brush {
  const own = brushes.filter((brush) => brush.group === group);
  const again = [...last].reverse().find((id) => own.some((brush) => brush.id === id));
  return brushOf(own, again ?? '');
}

/** MAPED, Brushes: which of several the selected Brush puts, as the controls under the groups say. */
export interface BrushSettings {
  /** Variant: the `id` of the variant of the kind of the selected Brush, or null for "Standard". */
  readonly variant: string | null;
  /** Quarter turn: by how many quarter turns clockwise what the Brush of a Tile object puts is turned. */
  readonly turns: 0 | 1 | 2 | 3;
  /** Material: the identifier of the PieceMaterial of the roofs put; null for the first that covers `roof`. */
  readonly roofMaterial: string | null;
  /** Room: the Edge piece of the Brush of a kind that was selected last; null where none was, for a Wall. */
  readonly room: EdgePieceName | null;
}

/** MAPED, Brushes: the Variant select opens at "Standard", and the arrow of Quarter turn points north. */
export const OPENING_SETTINGS: BrushSettings = { variant: null, turns: 0, roofMaterial: null, room: null };

/** The kind of Edge piece that Room puts, or null where the Game build has neither it nor a Wall. */
function roomKindOf(settings: BrushSettings, pieces: PieceCatalog): PieceKind | null {
  const kind = pieces.kind(settings.room?.kind ?? ROOM_KIND);
  return kind !== null && kind.standsOn === 'edge' ? kind : null;
}

/** The kind of Piece whose variants the Variant select offers for a Brush: the kind it puts, also for Room. */
export function variantKindOf(brush: Brush, settings: BrushSettings, pieces: PieceCatalog): PieceKind | null {
  if (brush.puts === null) {
    return null;
  }
  if (brush.puts.kind === 'room') {
    return roomKindOf(settings, pieces);
  }
  return brush.puts.kind === 'piece' ? pieces.kind(brush.puts.piece) : null;
}

/** The variant that a Brush puts of a kind: the one of the settings where the kind has it, and none otherwise. */
const variantFor = (kind: PieceKind, variant: string | null): string | null =>
  variant !== null && hasVariant(kind, variant) ? variant : null;

/**
 * MAPED, Brushes: the settings once a Brush is selected. The Variant select opens at "Standard" for the Brush of a
 * kind, which is then the kind whose Edge piece Room puts where it is a kind of Edge piece; for Room, the select
 * holds the variant of that Edge piece.
 */
export function settingsForBrush(settings: BrushSettings, brush: Brush): BrushSettings {
  if (brush.puts !== null && brush.puts.kind === 'room') {
    return { ...settings, variant: settings.room?.variant ?? null };
  }
  if (brush.puts !== null && brush.puts.kind === 'piece') {
    return {
      ...settings,
      variant: null,
      room: brush.group === 'edges' ? { kind: brush.puts.piece, variant: null } : settings.room,
    };
  }
  return { ...settings, variant: null };
}

/** MAPED, Brushes, Variant: the settings once the Variant select holds `variant`, or "Standard" for null. */
export function settingsWithVariant(
  settings: BrushSettings,
  brush: Brush,
  variant: string | null,
  pieces: PieceCatalog,
): BrushSettings {
  const edgeKind = brush.group === 'edges' ? variantKindOf(brush, settings, pieces) : null;
  return {
    ...settings,
    variant,
    room: edgeKind === null ? settings.room : { kind: edgeKind.id, variant: variantFor(edgeKind, variant) },
  };
}

/** MAPED, Brushes, Quarter turn: the settings after a press: a quarter turn clockwise more. */
export function settingsTurned(settings: BrushSettings): BrushSettings {
  return { ...settings, turns: ((settings.turns + 1) % 4) as BrushSettings['turns'] };
}

/** MAPED, Brushes, Quarter turn: the button is shown for the Brush of a Tile object. */
export const brushTurns = (brush: Brush): boolean =>
  brush.group === 'objects' && brush.puts !== null && brush.puts.kind === 'piece';

/** MAPED, Brushes, Material: the select is shown for Flat roof and Gable roof. */
export const brushHasMaterial = (brush: Brush): boolean =>
  brush.puts !== null && brush.puts.kind === 'roof' && brush.puts.shape !== null;

/**
 * MAPED, Brushes, Material: the PieceMaterial of the roofs that Flat roof and Gable roof put: the one the Material
 * select holds, or the first that covers `roof` where it holds none of them; null where the Game build has none.
 */
export function roofMaterialOf(settings: BrushSettings, pieces: PieceCatalog): PieceMaterial | null {
  const offered = materialsCovering(pieces, 'roof');
  return offered.find((material) => material.id === settings.roofMaterial) ?? offered[0] ?? null;
}

/** The Edge piece that a Brush for Edges, or Room, puts with these settings; null where it puts none. */
export function edgePiecePut(
  brush: Brush,
  settings: BrushSettings,
  pieces: PieceCatalog,
): EdgePieceName | null {
  const kind = variantKindOf(brush, settings, pieces);
  if (kind === null || kind.standsOn !== 'edge') {
    return null;
  }
  const variant = brush.puts?.kind === 'room' ? (settings.room?.variant ?? null) : settings.variant;
  return { kind: kind.id, variant: variantFor(kind, variant) };
}

/**
 * MAPED, Brushes: what stands beside the name of a Brush as the small picture of what it puts: a kind of Piece with
 * the variant it is put in, a colour in the shape of what is put, or nothing to put for a Brush that removes.
 */
export type BrushPicture =
  | { readonly kind: 'piece'; readonly piece: string; readonly variant: string | null }
  | {
      readonly kind: 'colour';
      readonly colour: string;
      readonly shape: 'room' | 'ground' | 'flat' | 'gable' | 'area';
    }
  | { readonly kind: 'erase' };

/**
 * MAPED, Brushes: the small picture of a Brush. The selected Brush shows the variant and the PieceMaterial of the
 * controls under the groups, and every other Brush its kind without a variant.
 */
export function brushPicture(
  brush: Brush,
  selected: boolean,
  settings: BrushSettings,
  pieces: PieceCatalog,
): BrushPicture {
  const { puts } = brush;
  if (puts === null) {
    return { kind: 'erase' };
  }
  switch (puts.kind) {
    case 'piece': {
      const kind = pieces.kind(puts.piece);
      return {
        kind: 'piece',
        piece: puts.piece,
        variant: selected && kind !== null ? variantFor(kind, settings.variant) : null,
      };
    }
    case 'room': {
      const kind = roomKindOf(settings, pieces);
      return kind === null
        ? { kind: 'erase' }
        : { kind: 'colour', colour: colourOfKind(pieces, kind), shape: 'room' };
    }
    case 'ground': {
      const material = puts.material === null ? null : pieces.material(puts.material);
      return { kind: 'colour', colour: material?.color ?? MAP_PALETTE.floor, shape: 'ground' };
    }
    case 'roof': {
      const material = roofMaterialOf(settings, pieces);
      return puts.shape === null || material === null
        ? { kind: 'erase' }
        : { kind: 'colour', colour: material.color, shape: puts.shape };
    }
    case 'area':
      return { kind: 'colour', colour: MAP_PALETTE.startingAreas[puts.side], shape: 'area' };
  }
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

/**
 * A Stroke under way: its Brush, with what it puts of several as the controls under the groups said at the press,
 * where it was pressed, where the pointer is, and the Tiles the pointer passed over.
 */
export interface Stroke {
  readonly brush: Brush;
  readonly settings: BrushSettings;
  readonly start: Pick;
  readonly current: Pick;
  readonly passed: readonly TilePosition[];
  /**
   * MAPED, Strokes, Flood fill: the Tiles a Stroke of a Brush of the ground covers once it was pressed with the Ctrl key
   * held, wherever the pointer goes on; null for every other Stroke.
   */
  readonly filled: readonly TilePosition[] | null;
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

/** A Stroke pressed on `pick`; `filled` are the Tiles of a Flood fill, as `floodTiles` finds them, or null for none. */
export function strokeStarted(
  brush: Brush,
  pick: Pick,
  settings: BrushSettings = OPENING_SETTINGS,
  filled: readonly TilePosition[] | null = null,
): Stroke {
  return { brush, settings, start: pick, current: pick, passed: [pick.tile], filled };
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

/** The size of a Combat map, in Tiles. */
interface MapSize {
  readonly width: number;
  readonly height: number;
}

/** What a Stroke covers, which the Map view highlights. */
export interface Cover {
  readonly edges: readonly EdgePosition[];
  readonly tiles: readonly TilePosition[];
  /**
   * MAPED, Strokes: whether the Tiles are those of a Tile object that would not be put, since it would not lie on the
   * Combat map with every Tile it fills. The Map view then highlights them in Danger.
   */
  readonly refused: boolean;
}

const range = (from: number, to: number): number[] => {
  const low = Math.min(from, to);
  return Array.from({ length: Math.abs(to - from) + 1 }, (_, index) => low + index);
};

/** The Tiles of the rectangle between two Tiles, row by row from the north. */
const rectangleOf = (a: TilePosition, b: TilePosition): TilePosition[] =>
  range(a.y, b.y).flatMap((y) => range(a.x, b.x).map((x) => ({ x, y })));

/**
 * MAPED, Strokes: what a Stroke covers on a Combat map. With a Brush for Edges, the Edge under the pointer at the press
 * and every Edge of the same straight line from it to the pointer. With Room, Flat roof, or Gable roof, the rectangle
 * of Tiles between the Tile at the press and the Tile under the pointer, and for Room the Edges of its outline. With
 * the Brush of a Tile object of several Tiles, the Tiles that the Tile object fills, as the Brush is turned, with the
 * Tile under the pointer at its north-west corner. A Flood fill, the Tiles it fills. With every other Brush, every Tile
 * the pointer passed over.
 */
export function strokeCover(stroke: Stroke, map: MapSize): Cover {
  const { start, current, brush } = stroke;
  if (stroke.filled !== null) {
    return { edges: [], tiles: stroke.filled, refused: false };
  }
  switch (brush.on) {
    case 'edge': {
      const { line, x, y } = start.edge;
      // A north Edge lies on a line from west to east, and a west Edge on one from north to south.
      const edges =
        line === 'north'
          ? range(x, current.tile.x).map((column): EdgePosition => ({ line, x: column, y }))
          : range(y, current.tile.y).map((row): EdgePosition => ({ line, x, y: row }));
      return { edges, tiles: [], refused: false };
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
        tiles: rectangleOf(start.tile, current.tile),
        refused: false,
      };
    }
    case 'rectangle':
      return { edges: [], tiles: rectangleOf(start.tile, current.tile), refused: false };
    case 'object': {
      const [across, down] = brush.size ?? [1, 1];
      const [width, depth] = stroke.settings.turns % 2 === 0 ? [across, down] : [down, across];
      const tiles = rectangleOf(current.tile, {
        x: current.tile.x + width - 1,
        y: current.tile.y + depth - 1,
      });
      return { edges: [], tiles, refused: tiles.some((tile) => !hasTile(map, tile)) };
    }
    case 'tile':
      return { edges: [], tiles: stroke.passed, refused: false };
  }
}

/**
 * MAPED, Strokes: what the selected Brush would start on, which the Map view highlights while no Stroke is under way:
 * with `filled`, the Tiles of the Flood fill it would make.
 */
export function hoverCover(
  brush: Brush,
  pick: Pick,
  map: MapSize,
  settings: BrushSettings = OPENING_SETTINGS,
  filled: readonly TilePosition[] | null = null,
): Cover {
  return strokeCover(strokeStarted(brush, pick, settings, filled), map);
}

/**
 * MAPED, Brushes: the Combat map after a Stroke, as the table of the Brushes says for its Brush. `pieces` are the kinds
 * of Piece and the PieceMaterials of the Game build. TCOMBAT, CombatMap, `edge_pieces` and `ground_materials`: an Edge
 * piece of a kind and a variant, and a PieceMaterial of the ground, that no character of the Combat map stands for
 * yet gets one by itself: the one that the first of `preferred`, or of `preferredGround`, gives it where it is free,
 * e.g. those of the CombatMaps of the Game build.
 */
export function strokeApplied(
  map: CombatMap,
  stroke: Stroke,
  pieces: PieceCatalog,
  preferred: readonly CombatMapEdgePiece[] = [],
  preferredGround: readonly CombatMapGroundMaterial[] = [],
): CombatMap {
  const cover = strokeCover(stroke, map);
  const { brush, settings } = stroke;
  const { puts } = brush;
  const objectKind = puts !== null && puts.kind === 'piece' ? pieces.kind(puts.piece) : null;
  /** The Tile object of the Brush with its north-west Tile on `tile`, turned and in the variant of the settings. */
  const withObject = (on: CombatMap, tile: TilePosition): CombatMap =>
    objectKind === null || objectKind.standsOn !== 'tiles'
      ? on
      : withTileObject(on, pieces, tile, {
          kind: objectKind.id,
          turns: settings.turns,
          variant: variantFor(objectKind, settings.variant),
        });
  if (brush.on === 'object') {
    // A Tile object of several Tiles is put once, on the Tiles the Stroke covers at its end.
    return withObject(map, stroke.current.tile);
  }
  if (brush.on === 'rectangle') {
    const material = roofMaterialOf(settings, pieces);
    const first = cover.tiles[0];
    const last = cover.tiles.at(-1);
    if (puts === null || puts.kind !== 'roof' || puts.shape === null || material === null) {
      return map;
    }
    return first === undefined || last === undefined
      ? map
      : withRoof(map, {
          shape: puts.shape,
          x: first.x,
          y: first.y,
          width: last.x - first.x + 1,
          depth: last.y - first.y + 1,
          material: material.id,
        });
  }
  if (brush.on === 'tile') {
    const tiles = cover.tiles.filter((tile) => hasTile(map, tile));
    if (puts === null) {
      return tiles.reduce((next, tile) => withEmptyTile(next, pieces, tile), map);
    }
    switch (puts.kind) {
      case 'area':
        return tiles.reduce((next, tile) => withStartingArea(next, pieces, tile, puts.side), map);
      case 'ground':
        return tiles.reduce((next, tile) => withGround(next, tile, puts.material, preferredGround), map);
      case 'roof':
        return withoutRoofsOver(map, tiles);
      case 'piece':
        return tiles.reduce(withObject, map);
      case 'room':
        return map;
    }
  }
  // A Brush for Edges puts its Edge piece or removes the one an Edge holds; Room puts its Edge piece on the outline.
  const piece = puts === null ? null : edgePiecePut(brush, settings, pieces);
  if (puts !== null && piece === null) {
    return map;
  }
  return cover.edges.reduce(
    (next, edge) => (hasEdge(next, edge) ? withEdgePiece(next, edge, piece, preferred) : next),
    map,
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Erasing by click

/**
 * MAPED, Erasing by click, Edge nearby: the Edge piece of the Edge under the pointer is erased first while the pointer
 * is at most this far from that Edge, in Tiles.
 */
export const ERASE_EDGE_REACH = 0.25;

/** MAPED, Erasing by click: what a click erases: the Edge piece of an Edge, or what a Tile holds. */
export type ClickErases =
  | { readonly kind: 'edge'; readonly edge: EdgePosition }
  | { readonly kind: 'tile'; readonly tile: TilePosition };

/**
 * MAPED, Erasing by click: what a click of the secondary mouse button at the point of the floor `x` metres east and `z`
 * metres south of the north-west corner of the Combat map erases: the first of these that finds something to erase,
 * and null when none does: the Edge piece of the Edge under the pointer while the pointer is at most
 * `ERASE_EDGE_REACH` from that Edge; what the Tile under the pointer holds, i.e. a Tile object or a Starting area; the
 * Edge piece of the Edge under the pointer. A click off the Combat map is on nothing. `pieces` are the kinds of Piece of
 * the Game build. MAPED, Finding a Brush, Pick reads it too.
 */
export function clickErases(map: CombatMap, pieces: PieceCatalog, x: number, z: number): ClickErases | null {
  if (x < 0 || z < 0 || x > map.width || z > map.height) {
    return null;
  }
  const layout = layoutOf(map, pieces);
  const { tile, edge, edgeDistance } = nearestEdgeAt(map, x, z);
  const holdsEdgePiece = hasEdge(map, edge) && edgePieceOn(layout, edge) !== null;
  if (holdsEdgePiece && edgeDistance <= ERASE_EDGE_REACH) {
    return { kind: 'edge', edge };
  }
  if (tileObjectAt(layout, tile) !== null || startingAreaAt(layout, tile) !== null) {
    return { kind: 'tile', tile };
  }
  return holdsEdgePiece ? { kind: 'edge', edge } : null;
}

/**
 * MAPED, Erasing by click: the Combat map after a click of the secondary mouse button at a point of the floor: without
 * what `clickErases` finds there, the Edge piece of an Edge, or what a Tile holds as the Erase Tile Brush removes it.
 */
export function clickErased(map: CombatMap, pieces: PieceCatalog, x: number, z: number): CombatMap {
  const erases = clickErases(map, pieces, x, z);
  if (erases === null) {
    return map;
  }
  return erases.kind === 'edge'
    ? withEdgePiece(map, erases.edge, null)
    : withEmptyTile(map, pieces, erases.tile);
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
 * MAPED, Opening the Map editor: while it is open, the Help dialog of the screen lists the keys and the clicks of the
 * Map editor.
 */
export const MAP_EDITOR_HELP_PARTS: readonly { readonly heading: string; readonly text: string }[] = [
  {
    heading: 'Strokes',
    text: 'On a Custom Combat map, a drag with the primary mouse button is a Stroke of the selected Brush, which changes the Combat map when the button is released; Escape drops it. With a Brush of the ground, a Stroke pressed with Ctrl held is a Flood fill. A click of the secondary mouse button erases the Edge piece or what the Tile under the pointer holds. The middle mouse button pans the camera.',
  },
  {
    heading: 'Brushes',
    text: 'Slash: Find. 1 to 8: the Brushes of Recent. Alt+click: Pick the Brush of what is under the pointer. Z: Quarter turn, while no Region is marked.',
  },
  {
    heading: 'Regions',
    text: 'Shift+drag: mark a Region, on any Combat map. Ctrl+A: mark the whole Combat map. Escape: unmark it. Ctrl+C: Copy. Ctrl+X: Cut. Delete: Delete. Z: Turn. Arrow keys: Move by 1 Tile, and by 5 with Shift held.',
  },
  {
    heading: 'Stamps',
    text: 'Ctrl+V: Paste. Each click of the primary mouse button puts the Stamp down with its north-west corner on the Tile under the pointer. Z: turn the Stamp. Escape: end the Paste.',
  },
  { heading: 'Undo and redo', text: 'Ctrl+Z: Undo. Ctrl+Y: Redo.' },
];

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
