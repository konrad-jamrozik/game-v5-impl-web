/**
 * MAPED, Regions and Stamps: what the Map editor decides of them without drawing: what a Region holds, the Stamp that
 * Copy makes of it, and the Combat map that Delete, Fill, Turn, Mirror, Move, and a Stamp put down leave. MAPED, Finding
 * a Brush: the Brushes that Find gives, the Recent row, and the Brush that Pick selects; MAPED, Strokes: the Tiles a
 * Flood fill covers. Nothing here reads a browser. A Combat map is changed as a value, by the engine's own operations.
 */
import {
  DIRECTIONS,
  edgePieceOn,
  groundMaterialAt,
  hasTile,
  layoutOf,
  neighbourTile,
  startingAreaAt,
  tileObjectAt,
  tilesFilled,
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
  type CombatMapRoof,
  type EdgePieceName,
  type EdgePosition,
  type PieceCatalog,
  type Side,
  type TilePosition,
} from '../../engine/index.ts';
import {
  brushHasMaterial,
  brushTurns,
  clickErases,
  edgePiecePut,
  groundBrushOf,
  pickAt,
  strokeApplied,
  strokeMoved,
  strokeStarted,
  type Brush,
  type BrushGroup,
  type BrushId,
  type BrushSettings,
  type Cover,
  type Stroke,
} from './map-editor.ts';

/** A size in Tiles: of a Combat map, of a Region, or of a Stamp. */
interface Size {
  readonly width: number;
  readonly height: number;
}

type QuarterTurns = 0 | 1 | 2 | 3;

/** A number of quarter turns, brought to one from 0 to 3. */
const quarterTurns = (turns: number): QuarterTurns => (((turns % 4) + 4) % 4) as QuarterTurns;

// ---------------------------------------------------------------------------------------------------------------
// Regions

/**
 * MAPED, Regions: a rectangle of Tiles marked on the Map view: the Tile at its north-west corner, and how many Tiles it
 * spans from west to east and from north to south.
 */
export interface Region extends Size {
  readonly x: number;
  readonly y: number;
}

/** MAPED, Regions: a drag marks the rectangle of Tiles between the Tile at the press and the Tile under the pointer. */
export function regionBetween(a: TilePosition, b: TilePosition): Region {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x) + 1,
    height: Math.abs(a.y - b.y) + 1,
  };
}

/** MAPED, Regions: Ctrl+A marks the whole Combat map. */
export const wholeRegion = (map: Size): Region => ({ x: 0, y: 0, width: map.width, height: map.height });

/** Whether every Tile of a rectangle lies on a Combat map. */
export const regionOnMap = (map: Size, region: Region): boolean =>
  region.x >= 0 &&
  region.y >= 0 &&
  region.x + region.width <= map.width &&
  region.y + region.height <= map.height;

/**
 * The part of a Region that lies on a Combat map, e.g. once Undo took a Resize back; the Region itself where all of it
 * does, and null where none of it does.
 */
export function regionWithin(region: Region, map: Size): Region | null {
  const x = Math.max(0, region.x);
  const y = Math.max(0, region.y);
  const width = Math.min(map.width, region.x + region.width) - x;
  const height = Math.min(map.height, region.y + region.height) - y;
  if (width < 1 || height < 1) {
    return null;
  }
  return x === region.x && y === region.y && width === region.width && height === region.height
    ? region
    : { x, y, width, height };
}

/** MAPED, Regions: the size the Region part shows, e.g. "12 × 8 Tiles". */
export const regionSizeLine = (region: Size): string =>
  `${region.width} × ${region.height} ${region.width * region.height === 1 ? 'Tile' : 'Tiles'}`;

/** The Tiles of a rectangle, row by row from the north, each row from the west. */
export function regionTiles(region: Region): TilePosition[] {
  const tiles: TilePosition[] = [];
  for (let y = region.y; y < region.y + region.height; y += 1) {
    for (let x = region.x; x < region.x + region.width; x += 1) {
      tiles.push({ x, y });
    }
  }
  return tiles;
}

/**
 * MAPED, Regions: the Edges of the Tiles of a rectangle, those of its outline among them: the north Edge of each Tile
 * and the south Edges of its last row, and the west Edge of each Tile and the east Edges of its last column.
 */
export function regionEdges(region: Region): EdgePosition[] {
  const edges: EdgePosition[] = [];
  for (let y = region.y; y <= region.y + region.height; y += 1) {
    for (let x = region.x; x < region.x + region.width; x += 1) {
      edges.push({ line: 'north', x, y });
    }
  }
  for (let y = region.y; y < region.y + region.height; y += 1) {
    for (let x = region.x; x <= region.x + region.width; x += 1) {
      edges.push({ line: 'west', x, y });
    }
  }
  return edges;
}

/** Whether an Edge of the Tiles of a rectangle lies on its outline. */
const onOutline = (region: Region, edge: EdgePosition): boolean =>
  edge.line === 'north'
    ? edge.y === region.y || edge.y === region.y + region.height
    : edge.x === region.x || edge.x === region.x + region.width;

/** Whether a rectangle of Tiles lies wholly in a Region. */
const liesIn = (region: Region, x: number, y: number, width: number, depth: number): boolean =>
  x >= region.x &&
  y >= region.y &&
  x + width <= region.x + region.width &&
  y + depth <= region.y + region.height;

/**
 * MAPED, Regions, Acts on: what each checkbox says the operations take, put, and clear, by the group of the Brushes that
 * put it, so that the checkboxes are those groups, in their order, with their names: Edge pieces, Tile objects,
 * Ground, Roofs, and Starting areas.
 */
export type ActsOn = Readonly<Record<BrushGroup, boolean>>;

/** MAPED, Regions, Acts on: every checkbox is on when the screen opens. */
export const OPENING_ACTS_ON: ActsOn = { edges: true, objects: true, ground: true, roofs: true, areas: true };

/**
 * What a change of a Combat map reads besides the Combat map: the kinds of Piece and the PieceMaterials of the Game
 * build, and the characters that TCOMBAT, CombatMap, `edge_pieces` and `ground_materials`, give a new Edge piece and a
 * new PieceMaterial of the ground first, as `strokeApplied` takes them.
 */
export interface EditContent {
  readonly pieces: PieceCatalog;
  readonly preferred: readonly CombatMapEdgePiece[];
  readonly preferredGround: readonly CombatMapGroundMaterial[];
}

// ---------------------------------------------------------------------------------------------------------------
// Stamps

/** MAPED, Stamps: an Edge piece of a Stamp, on its Edge counted from the north-west corner of the Stamp. */
export interface StampEdge {
  readonly edge: EdgePosition;
  readonly piece: EdgePieceName;
}

/**
 * MAPED, Stamps: a Tile object of a Stamp: its kind, its north-west Tile counted from that of the Stamp, its quarter
 * turns, its variant, and how many Tiles it fills from west to east and from north to south, as it is turned.
 */
export interface StampObject {
  readonly kind: string;
  readonly x: number;
  readonly y: number;
  readonly turns: QuarterTurns;
  readonly variant: string | null;
  readonly width: number;
  readonly depth: number;
}

/**
 * MAPED, Stamps: what a Copy or a Cut took from a Region: its size; its Edge pieces, Tile objects, and roofs, each
 * counted from its north-west corner; and the ground and the Starting area of each of its Tiles, row by row from the
 * north. Of what Acts on left out at the Copy it holds nothing: no Edge piece, no Tile object, no roof, bare ground,
 * and no Starting area.
 */
export interface Stamp extends Size {
  readonly edges: readonly StampEdge[];
  readonly objects: readonly StampObject[];
  readonly roofs: readonly CombatMapRoof[];
  readonly ground: readonly (string | null)[];
  readonly areas: readonly (Side | null)[];
}

/**
 * MAPED, Regions, Copy: the Stamp of what a Region holds, of what Acts on takes: the Edge pieces of the Edges of its
 * Tiles, its outline among them, the Tile objects and the roofs that lie wholly in it, the ground of its Tiles, and the
 * Starting area of each of them. `pieces` are the kinds of Piece of the Game build.
 */
export function stampOf(map: CombatMap, region: Region, actsOn: ActsOn, pieces: PieceCatalog): Stamp {
  const layout = layoutOf(map, pieces);
  const tiles = regionTiles(region);
  const edges = actsOn.edges
    ? regionEdges(region).flatMap((edge): StampEdge[] => {
        const piece = edgePieceOn(layout, edge);
        return piece === null
          ? []
          : [
              {
                edge: { line: edge.line, x: edge.x - region.x, y: edge.y - region.y },
                piece: { kind: piece.kind.id, variant: piece.variant },
              },
            ];
      })
    : [];
  const objects = actsOn.objects
    ? layout.objects
        .filter((object) => liesIn(region, object.x, object.y, object.width, object.depth))
        .map((object): StampObject => ({
          kind: object.kind.id,
          x: object.x - region.x,
          y: object.y - region.y,
          turns: object.turns,
          variant: object.variant,
          width: object.width,
          depth: object.depth,
        }))
    : [];
  const roofs = actsOn.roofs
    ? map.roofs
        .filter((roof) => liesIn(region, roof.x, roof.y, roof.width, roof.depth))
        .map((roof) => ({ ...roof, x: roof.x - region.x, y: roof.y - region.y }))
    : [];
  return {
    width: region.width,
    height: region.height,
    edges,
    objects,
    roofs,
    ground: tiles.map((tile) => (actsOn.ground ? groundMaterialAt(map, tile) : null)),
    areas: tiles.map((tile) => (actsOn.areas ? startingAreaAt(layout, tile) : null)),
  };
}

/**
 * The Combat map without what Delete takes from a rectangle of Tiles, of what Acts on takes: the Edge pieces of the
 * Edges of its Tiles, those of its outline only with `outline`; every Tile object and roof that fills or covers one of
 * its Tiles, each whole; the ground of its Tiles, which become bare; and its Tiles out of their Starting areas.
 */
function cleared(
  map: CombatMap,
  region: Region,
  actsOn: ActsOn,
  pieces: PieceCatalog,
  outline: boolean,
): CombatMap {
  const layout = layoutOf(map, pieces);
  const tiles = regionTiles(region);
  let next = map;
  if (actsOn.edges) {
    for (const edge of regionEdges(region)) {
      if ((outline || !onOutline(region, edge)) && edgePieceOn(layout, edge) !== null) {
        next = withEdgePiece(next, edge, null);
      }
    }
  }
  if (actsOn.objects) {
    const objects = next.objects.filter((object) => {
      const kind = pieces.kind(object.kind);
      const fills = kind === null ? [{ x: object.x, y: object.y }] : tilesFilled(kind, object, object.turns);
      return !fills.some((tile) => liesIn(region, tile.x, tile.y, 1, 1));
    });
    next = objects.length === next.objects.length ? next : { ...next, objects };
  }
  if (actsOn.roofs) {
    next = withoutRoofsOver(next, tiles);
  }
  if (actsOn.ground) {
    next = tiles.reduce((before, tile) => withGround(before, tile, null), next);
  }
  if (actsOn.areas) {
    // TCOMBAT, Starting areas: a Tile that holds a Tile object belongs to neither Starting area, so a Tile in one holds
    // none, and emptying it takes it out of its Starting area alone.
    const left = layoutOf(next, pieces);
    for (const tile of tiles) {
      if (startingAreaAt(left, tile) !== null) {
        next = withEmptyTile(next, pieces, tile);
      }
    }
  }
  return next;
}

/**
 * MAPED, Regions, Delete: the Combat map without what a Region holds, of what Acts on takes: the Edge pieces of the
 * Edges of the Region, every Tile object and roof that fills or covers a Tile of it, each whole, and the ground of its
 * Tiles, which become bare, and with its Tiles out of their Starting areas. Cut is a Copy, then this.
 */
export function regionDeleted(
  map: CombatMap,
  region: Region,
  actsOn: ActsOn,
  pieces: PieceCatalog,
): CombatMap {
  return cleared(map, region, actsOn, pieces, true);
}

/**
 * MAPED, Stamps: the Combat map with a Stamp put down with its north-west corner on a Tile, of what Acts on takes: the
 * rectangle it covers loses what Delete would take, and the Stamp's content takes its place, except that an Edge of
 * the outline on which the Stamp has no Edge piece keeps its own. A Tile object and a Starting area of the Stamp are
 * put as their Brushes put them, so that no Tile both holds a Tile object and lies in a Starting area (TCOMBAT,
 * Starting areas). A Stamp that would not lie wholly on the Combat map is not put, and changes nothing.
 */
export function stampPut(
  map: CombatMap,
  stamp: Stamp,
  at: TilePosition,
  actsOn: ActsOn,
  content: EditContent,
): CombatMap {
  const region: Region = { x: at.x, y: at.y, width: stamp.width, height: stamp.height };
  if (!regionOnMap(map, region)) {
    return map;
  }
  const { pieces, preferred, preferredGround } = content;
  const tileOf = (index: number): TilePosition => ({
    x: at.x + (index % stamp.width),
    y: at.y + Math.floor(index / stamp.width),
  });
  let next = cleared(map, region, actsOn, pieces, false);
  if (actsOn.edges) {
    for (const { edge, piece } of stamp.edges) {
      next = withEdgePiece(next, { line: edge.line, x: edge.x + at.x, y: edge.y + at.y }, piece, preferred);
    }
  }
  if (actsOn.ground) {
    stamp.ground.forEach((material, index) => {
      if (material !== null) {
        next = withGround(next, tileOf(index), material, preferredGround);
      }
    });
  }
  if (actsOn.roofs) {
    for (const roof of stamp.roofs) {
      next = withRoof(next, { ...roof, x: roof.x + at.x, y: roof.y + at.y });
    }
  }
  if (actsOn.objects) {
    for (const object of stamp.objects) {
      next = withTileObject(
        next,
        pieces,
        { x: object.x + at.x, y: object.y + at.y },
        { kind: object.kind, turns: object.turns, variant: object.variant },
      );
    }
  }
  if (actsOn.areas) {
    stamp.areas.forEach((side, index) => {
      if (side !== null) {
        next = withStartingArea(next, pieces, tileOf(index), side);
      }
    });
  }
  return next;
}

/**
 * MAPED, Stamps: what the Map view shows that a Paste would cover with the north-west corner of the Stamp on a Tile:
 * the Tiles of its rectangle and the Edges on which it has an Edge piece, in Danger where it would not lie wholly on the
 * Combat map, where a click puts nothing.
 */
export function stampCover(stamp: Stamp, at: TilePosition, map: Size): Cover {
  const region: Region = { x: at.x, y: at.y, width: stamp.width, height: stamp.height };
  return {
    edges: stamp.edges.map(({ edge }) => ({ line: edge.line, x: edge.x + at.x, y: edge.y + at.y })),
    tiles: regionTiles(region),
    refused: !regionOnMap(map, region),
  };
}

/**
 * MAPED, Regions, Turn: a Stamp turned by a quarter turn clockwise, as seen from above, so that it becomes as wide as it
 * was high: what stood along its west side stands along its north side, and each Tile object turns with it.
 */
export function stampTurned(stamp: Stamp): Stamp {
  const { width, height } = stamp;
  // The Tile in column x of row y goes to column height − 1 − y of row x.
  const turnedTiles = <T>(list: readonly T[]): T[] => {
    const turned: T[] = [...list];
    list.forEach((value, index) => {
      const x = index % width;
      const y = Math.floor(index / width);
      turned[x * height + (height - 1 - y)] = value;
    });
    return turned;
  };
  return {
    width: height,
    height: width,
    // A north Edge, which runs from west to east, turns into a west Edge, which runs from north to south, and back.
    edges: stamp.edges.map(({ edge, piece }) => ({
      piece,
      edge:
        edge.line === 'north'
          ? { line: 'west', x: height - edge.y, y: edge.x }
          : { line: 'north', x: height - 1 - edge.y, y: edge.x },
    })),
    objects: stamp.objects.map((object) => ({
      ...object,
      x: height - object.y - object.depth,
      y: object.x,
      width: object.depth,
      depth: object.width,
      turns: quarterTurns(object.turns + 1),
    })),
    roofs: stamp.roofs.map((roof) => ({
      ...roof,
      x: height - roof.y - roof.depth,
      y: roof.x,
      width: roof.depth,
      depth: roof.width,
    })),
    ground: turnedTiles(stamp.ground),
    areas: turnedTiles(stamp.areas),
  };
}

/** MAPED, Regions, Mirror: from west to east, as Mirror ↔ does, or from north to south, as Mirror ↕ does. */
export type MirrorAxis = 'westEast' | 'northSouth';

/** MAPED, Regions: the two Mirror buttons, each with the way it mirrors. */
export const MIRRORS: readonly { readonly axis: MirrorAxis; readonly name: string }[] = [
  { axis: 'westEast', name: 'Mirror ↔' },
  { axis: 'northSouth', name: 'Mirror ↕' },
];

/**
 * MAPED, Regions, Mirror: a Stamp mirrored from west to east or from north to south. A Tile object is never mirrored:
 * it stands at the mirrored place, turned to face the mirrored way, so that from west to east 1 quarter turn becomes 3
 * and 3 becomes 1, and from north to south 0 becomes 2 and 2 becomes 0.
 */
export function stampMirrored(stamp: Stamp, axis: MirrorAxis): Stamp {
  const { width, height } = stamp;
  const across = axis === 'westEast';
  // The Tile in column x of row y takes what stood in the mirrored column, or in the mirrored row.
  const mirroredTiles = <T>(list: readonly T[]): T[] =>
    list.map((_, index) => {
      const x = index % width;
      const y = Math.floor(index / width);
      return list[across ? y * width + (width - 1 - x) : (height - 1 - y) * width + x] as T;
    });
  return {
    width,
    height,
    // A north Edge spans one column and a west Edge one row, so each lies between other lines.
    edges: stamp.edges.map(({ edge, piece }) => ({
      piece,
      edge: across
        ? { ...edge, x: (edge.line === 'north' ? width - 1 : width) - edge.x }
        : { ...edge, y: (edge.line === 'north' ? height : height - 1) - edge.y },
    })),
    objects: stamp.objects.map((object) =>
      across
        ? { ...object, x: width - object.x - object.width, turns: quarterTurns(4 - object.turns) }
        : { ...object, y: height - object.y - object.depth, turns: quarterTurns(6 - object.turns) },
    ),
    roofs: stamp.roofs.map((roof) =>
      across ? { ...roof, x: width - roof.x - roof.width } : { ...roof, y: height - roof.y - roof.depth },
    ),
    ground: mirroredTiles(stamp.ground),
    areas: mirroredTiles(stamp.areas),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Operations on a Region

/** What an operation on a Region leaves: the Combat map, and the Region, which stays marked where its Tiles now are. */
export interface RegionChange {
  readonly map: CombatMap;
  readonly region: Region;
}

/**
 * MAPED, Regions: Turn, Mirror, and Move take what the Region holds as Cut does and put it where it goes as Paste does,
 * here `stamp` on `to`; none is made where any of it would leave the Combat map.
 */
function putElsewhere(
  map: CombatMap,
  region: Region,
  stamp: Stamp,
  to: Region,
  actsOn: ActsOn,
  content: EditContent,
): RegionChange | null {
  if (!regionOnMap(map, to)) {
    return null;
  }
  const cut = regionDeleted(map, region, actsOn, content.pieces);
  return { map: stampPut(cut, stamp, to, actsOn, content), region: to };
}

/**
 * MAPED, Regions, Turn: where a Region stands once turned: its north-west corner kept where it is, as wide as it was
 * high.
 */
export const turnedRegion = (region: Region): Region => ({
  ...region,
  width: region.height,
  height: region.width,
});

/**
 * MAPED, Regions, Turn: what the Region holds turned by a quarter turn clockwise, its north-west corner kept where it
 * is, so that the Region becomes as wide as it was high; null where any of it would leave the Combat map.
 */
export function regionTurned(
  map: CombatMap,
  region: Region,
  actsOn: ActsOn,
  content: EditContent,
): RegionChange | null {
  const stamp = stampTurned(stampOf(map, region, actsOn, content.pieces));
  return putElsewhere(map, region, stamp, turnedRegion(region), actsOn, content);
}

/** MAPED, Regions, Mirror: what the Region holds mirrored from west to east or from north to south, where it is. */
export function regionMirrored(
  map: CombatMap,
  region: Region,
  axis: MirrorAxis,
  actsOn: ActsOn,
  content: EditContent,
): RegionChange | null {
  const stamp = stampMirrored(stampOf(map, region, actsOn, content.pieces), axis);
  return putElsewhere(map, region, stamp, region, actsOn, content);
}

/** MAPED, Regions, Move: the arrow keys move by 1 Tile in their direction, and by 5 with the Shift key held. */
export const MOVE_TILES = { plain: 1, shift: 5 } as const;

/** MAPED, Regions, Move: the step of each arrow key, by its name, toward north, east, south, and west. */
export const MOVE_KEYS: ReadonlyMap<string, TilePosition> = new Map([
  ['ArrowUp', { x: 0, y: -1 }],
  ['ArrowRight', { x: 1, y: 0 }],
  ['ArrowDown', { x: 0, y: 1 }],
  ['ArrowLeft', { x: -1, y: 0 }],
]);

/**
 * MAPED, Regions, Move: what the Region holds, and the Region with it, moved by `dx` Tiles toward east and `dy` toward
 * south; null where any of it would leave the Combat map.
 */
export function regionMoved(
  map: CombatMap,
  region: Region,
  dx: number,
  dy: number,
  actsOn: ActsOn,
  content: EditContent,
): RegionChange | null {
  const stamp = stampOf(map, region, actsOn, content.pieces);
  return putElsewhere(map, region, stamp, { ...region, x: region.x + dx, y: region.y + dy }, actsOn, content);
}

/** MAPED, Regions, Fill: it is disabled where Acts on leaves out what the selected Brush puts. */
export const fillTakes = (brush: Brush, actsOn: ActsOn): boolean => actsOn[brush.group];

/**
 * MAPED, Regions, Fill: the Combat map with what the selected Brush puts over a Region: a Brush of an Edge piece, or
 * Room, on each Edge of its outline, as Room does; a Brush of a Tile object, turned as the Brush is, on as many places
 * as fit wholly in the Region, in rows from its north-west corner; a Brush of the ground or of a Starting area on each
 * of its Tiles; Flat roof and Gable roof one roof over the Region; and an Erase Brush takes away from the Region what a
 * Stroke of it would take: Erase Edge the Edge pieces of the Edges of its Tiles, Erase Tile and Erase roof what each
 * takes from a Tile, from each of its Tiles.
 */
export function regionFilled(
  map: CombatMap,
  region: Region,
  brush: Brush,
  settings: BrushSettings,
  content: EditContent,
): CombatMap {
  const { pieces, preferred, preferredGround } = content;
  /** What the pointer is on over the middle of a Tile. */
  const on = (tile: TilePosition) => pickAt(map, tile.x + 0.5, tile.y + 0.5);
  const northWest = on(region);
  const southEast = on({ x: region.x + region.width - 1, y: region.y + region.height - 1 });
  const applied = (to: CombatMap, stroke: Stroke): CombatMap =>
    strokeApplied(to, stroke, pieces, preferred, preferredGround);
  switch (brush.on) {
    case 'edge':
    case 'room': {
      const piece = brush.puts === null ? null : edgePiecePut(brush, settings, pieces);
      if (brush.puts !== null && piece === null) {
        return map;
      }
      const edges = regionEdges(region).filter((edge) => piece === null || onOutline(region, edge));
      return edges.reduce((next, edge) => withEdgePiece(next, edge, piece, preferred), map);
    }
    case 'rectangle':
      return applied(map, strokeMoved(strokeStarted(brush, northWest, settings), southEast));
    case 'tile':
      return applied(map, { ...strokeStarted(brush, northWest, settings), passed: regionTiles(region) });
    case 'object': {
      const [across, down] = brush.size ?? [1, 1];
      const [width, depth] = settings.turns % 2 === 0 ? [across, down] : [down, across];
      let next = map;
      for (let y = region.y; y + depth <= region.y + region.height; y += depth) {
        for (let x = region.x; x + width <= region.x + region.width; x += width) {
          next = applied(next, strokeStarted(brush, on({ x, y }), settings));
        }
      }
      return next;
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Strokes: Flood fill

/**
 * MAPED, Strokes, Flood fill: the Tile under the pointer and every Tile reached from it from neighbour to neighbour
 * through Tiles of the same ground as it, whatever stands on their Edges, in the order reached.
 */
export function floodTiles(map: CombatMap, from: TilePosition): TilePosition[] {
  if (!hasTile(map, from)) {
    return [];
  }
  const ground = groundMaterialAt(map, from);
  const seen = new Set<number>([from.y * map.width + from.x]);
  const reached: TilePosition[] = [from];
  // The list grows while it is walked, so that each Tile reached is stepped from in its turn.
  for (const tile of reached) {
    for (const direction of DIRECTIONS) {
      const next = neighbourTile(map, tile, direction);
      if (next === null || seen.has(next.y * map.width + next.x) || groundMaterialAt(map, next) !== ground) {
        continue;
      }
      seen.add(next.y * map.width + next.x);
      reached.push(next);
    }
  }
  return reached;
}

// ---------------------------------------------------------------------------------------------------------------
// Finding a Brush

/**
 * MAPED, Finding a Brush, Find: every Brush of any group whose name holds the text, whatever its case, in the order of
 * the groups; none while the field holds no text.
 */
export function brushesFound(brushes: readonly Brush[], text: string): Brush[] {
  const wanted = text.trim().toLocaleLowerCase('en');
  return wanted === '' ? [] : brushes.filter((brush) => brush.name.toLocaleLowerCase('en').includes(wanted));
}

/** MAPED, Finding a Brush, Recent: the row holds the last 8 Brushes with which a change was made. */
export const RECENT_BRUSHES = 8;

/** MAPED, Finding a Brush, Recent: a Brush with which a change was made, with the settings it was used with. */
export interface RecentBrush {
  readonly brush: BrushId;
  readonly settings: BrushSettings;
}

/**
 * MAPED, Finding a Brush, Recent: the row once a change was made with a Brush: that Brush first, with the settings it
 * was used with, then the others, newest first, none twice, and 8 at most.
 */
export function recentWith(
  recent: readonly RecentBrush[],
  brush: BrushId,
  settings: BrushSettings,
): RecentBrush[] {
  return [{ brush, settings }, ...recent.filter((entry) => entry.brush !== brush)].slice(0, RECENT_BRUSHES);
}

/**
 * MAPED, Finding a Brush, Recent: the settings once a Brush of the row is selected: the Variant, the Material, and the
 * Quarter turn it was used with, each where the Brush has a use for it, and for a Brush of the Edge pieces the Edge
 * piece that Room put then, as selecting that Brush and that Variant sets it.
 */
export function settingsOfRecent(settings: BrushSettings, brush: Brush, recent: RecentBrush): BrushSettings {
  const used = recent.settings;
  return {
    variant: used.variant,
    turns: brushTurns(brush) ? used.turns : settings.turns,
    roofMaterial: brushHasMaterial(brush) ? used.roofMaterial : settings.roofMaterial,
    room: brush.group === 'edges' && brush.puts !== null ? used.room : settings.room,
  };
}

/** MAPED, Finding a Brush, Pick: the Brush that Pick selects, with its variant and its quarter turns. */
export interface PickedBrush {
  readonly brush: BrushId;
  readonly variant: string | null;
  readonly turns: QuarterTurns;
}

/**
 * MAPED, Finding a Brush, Pick: the Brush of what is under the pointer at the point of the floor `x` metres east and
 * `z` metres south of the north-west corner of the Combat map, with its variant and its quarter turns: that of the Edge
 * piece or the Tile object that a click of the secondary mouse button would erase, and where there is none, that of
 * the ground of the Tile under the pointer. Off the Combat map there is none.
 */
export function brushPicked(map: CombatMap, pieces: PieceCatalog, x: number, z: number): PickedBrush | null {
  if (x < 0 || z < 0 || x > map.width || z > map.height) {
    return null;
  }
  const layout = layoutOf(map, pieces);
  const erases = clickErases(map, pieces, x, z);
  if (erases?.kind === 'edge') {
    const piece = edgePieceOn(layout, erases.edge);
    if (piece !== null) {
      return { brush: piece.kind.id, variant: piece.variant, turns: 0 };
    }
  }
  if (erases?.kind === 'tile') {
    const object = tileObjectAt(layout, erases.tile);
    if (object !== null) {
      return { brush: object.kind.id, variant: object.variant, turns: object.turns };
    }
  }
  return { brush: groundBrushOf(groundMaterialAt(map, pickAt(map, x, z).tile)), variant: null, turns: 0 };
}

/**
 * MAPED, Finding a Brush, Pick: the settings once Pick selected a Brush: the variant of what it was taken from, also
 * as the Edge piece that Room puts for the Brush of an Edge piece, and its quarter turns for the Brush of a Tile object.
 */
export function settingsPicked(settings: BrushSettings, brush: Brush, picked: PickedBrush): BrushSettings {
  return {
    ...settings,
    variant: picked.variant,
    turns: brushTurns(brush) ? picked.turns : settings.turns,
    room:
      brush.group === 'edges' && brush.puts?.kind === 'piece'
        ? { kind: brush.puts.piece, variant: picked.variant }
        : settings.room,
  };
}
