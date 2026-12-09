/**
 * CSIM2, Map view: what the Map view draws of a Combat map, as plain boxes in metres, so that the drawing is decided
 * and tested without a browser. East is +x, south is +z, and up is +y; the Tile in column x of row y lies between x
 * and x + 1 and between z = y and z = y + 1. The scene in `map-scene.ts` only turns these boxes into meshes.
 *
 * A Piece is drawn as the Voxels of its kind, as `getPieceVoxels` returns them, and nothing here names a kind. Voxels
 * of one PieceMaterial that lie beside each other are joined into one box, so that a Piece is a few boxes and a whole
 * Combat map a few thousand.
 */
import {
  BODY_HEIGHT,
  SIDES,
  TILE_SIZE_METRES,
  TILE_VOXELS,
  allTiles,
  edgeOf,
  edgePieceOn,
  hasEdge,
  layoutOf,
  neighbourTile,
  openedDoor,
  pieceCatalogOf,
  shownMaterial,
  standingLayout,
  startingAreaAt,
  turnedPlace,
  turnedSize,
  type BrokenPiece,
  type CombatMap,
  type Direction,
  type EdgePiece,
  type EdgePosition,
  type Layout,
  type PieceCatalog,
  type PieceKind,
  type PieceMaterial,
  type PieceVoxels,
  type Side,
  type TileObject,
  type TilePosition,
} from '../../engine/index.ts';
import { riseOf, type MapSize } from './camera.ts';
import { SEEN_THROUGH } from './patterns.ts';

/** CSIM2, Drawing of the Pieces: the Map view draws the rules to scale: a Voxel is a cube this large, in metres. */
export const VOXEL = TILE_SIZE_METRES / TILE_VOXELS;

/** CSIM2, Drawing of the Pieces: how high a height in Voxels is drawn, in metres. */
export const heightOfVoxels = (voxels: number): number => voxels * VOXEL;

/** CSIM2, Drawing of the Pieces: a figure is as high as the Voxels of a standing body, in metres. */
export const COMBATANT_HEIGHT = heightOfVoxels(BODY_HEIGHT);

/** CSIM2, Walls cut down: a cut-down Piece is a stub 0.3 metres high. */
export const STUB_HEIGHT = 0.3;

/**
 * What the Map view shows of a Combat map: the Combat map, with its ground and its roofs, what stands where as it has
 * it, the kinds of Piece and the PieceMaterials of the Game build, and, of a Tactical combat, which Doors are Open
 * Doors and which Voxel columns of its Pieces are broken.
 */
export interface MapShown {
  readonly map: CombatMap;
  readonly layout: Layout;
  readonly pieces: PieceCatalog;
  readonly openDoors: readonly EdgePosition[];
  readonly broken: readonly BrokenPiece[];
}

/** Where a broken Piece stands, as one text: its Edge, or the north-west Tile of the Tile object. */
const brokenPlace = (where: { readonly edge: EdgePosition } | { readonly tile: TilePosition }): string =>
  'edge' in where ? `${where.edge.line}${where.edge.x},${where.edge.y}` : `t${where.tile.x},${where.tile.y}`;

const NO_COLUMNS: readonly number[] = [];

/** The broken Voxel columns of each Piece of a state, by where it stands, made once for each list of them. */
const brokenByPlace = new WeakMap<readonly BrokenPiece[], ReadonlyMap<string, readonly number[]>>();

/**
 * The broken Voxel columns of the Piece on an Edge or of the Tile object whose north-west Tile is given, as
 * `brokenColumnsOf` gives them, but found at once by where the Piece stands, so that a Combat map with many broken
 * Pieces is drawn as fast as one with few.
 */
export function brokenColumnsAt(
  broken: readonly BrokenPiece[],
  where: { readonly edge: EdgePosition } | { readonly tile: TilePosition },
): readonly number[] {
  if (broken.length === 0) {
    return NO_COLUMNS;
  }
  let byPlace = brokenByPlace.get(broken);
  if (byPlace === undefined) {
    const made = new Map<string, readonly number[]>();
    for (const entry of broken) {
      const place = brokenPlace(entry);
      if (!made.has(place)) {
        made.set(place, entry.columns);
      }
    }
    brokenByPlace.set(broken, made);
    byPlace = made;
  }
  return byPlace.get(brokenPlace(where)) ?? NO_COLUMNS;
}

/** What the Map view shows of a Combat map on which every Door is closed and no Voxel column is broken. */
export function mapShown(
  map: CombatMap,
  pieces: PieceCatalog,
  openDoors: readonly EdgePosition[] = [],
  broken: readonly BrokenPiece[] = [],
): MapShown {
  return { map, layout: layoutOf(map, pieces), pieces, openDoors, broken };
}

/** The operations of `session.combatSimulator` that tell of the kinds of Piece of the Game build. */
export interface PieceTools {
  getPieceKinds(): { readonly ok: true; readonly value: readonly PieceKind[] } | { readonly ok: false };
  getPieceMaterials():
    | { readonly ok: true; readonly value: readonly PieceMaterial[] }
    | { readonly ok: false };
  getPieceVoxels(kind: string): { readonly ok: true; readonly value: PieceVoxels } | { readonly ok: false };
}

/**
 * The kinds of Piece and the PieceMaterials of the Game build, as `getPieceKinds` and `getPieceMaterials` return them,
 * each kind with its Voxels as `getPieceVoxels` returns them, so that the screen forms no Voxel again. A kind whose
 * Voxels the Session API refuses is left out, which it does for no kind it names.
 */
export function pieceCatalogOfTools(tools: PieceTools): PieceCatalog {
  const kinds = tools.getPieceKinds();
  const materials = tools.getPieceMaterials();
  if (!kinds.ok || !materials.ok) {
    return pieceCatalogOf([], []);
  }
  const voxels = new Map<string, PieceVoxels>();
  for (const kind of kinds.value) {
    const result = tools.getPieceVoxels(kind.id);
    if (result.ok) {
      voxels.set(kind.id, result.value);
    }
  }
  return pieceCatalogOf(
    kinds.value.filter((kind) => voxels.has(kind.id)),
    materials.value,
    (kind) => voxels.get(kind.id) as PieceVoxels,
  );
}

const standings = new WeakMap<MapShown, Layout>();

/**
 * The Pieces of what is shown as they stand: each Open Door as a Piece of the kind its Door opens as, and without
 * each Piece of which no Voxel column stands.
 */
export function standingOf(shown: MapShown): Layout {
  let standing = standings.get(shown);
  if (standing === undefined) {
    standing = standingLayout(shown.layout, shown.openDoors, shown.broken, shown.pieces);
    standings.set(shown, standing);
  }
  return standing;
}

/**
 * One box of the drawing, by its centre and its size, in the `color` of a PieceMaterial. CSIM2, Drawing of the
 * Pieces: a PieceMaterial whose `pattern` is `glass`, `window`, or `wire_mesh` is seen through.
 */
export interface Box {
  readonly colour: string;
  /** The identifier of the PieceMaterial, by which the textured look finds its `pattern`. */
  readonly material: string;
  readonly seeThrough: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
}

/** A Tile of a Starting area, whose floor the Map view tints. */
export interface Tint {
  readonly side: Side;
  readonly tile: TilePosition;
}

/** The direction the camera looks along the floor; only its signs matter here. */
export interface ViewDirection {
  readonly x: number;
  readonly z: number;
}

/** An Edge by the line it lies on: `north` ones run west to east at z = `line`, `west` ones north to south at x = `line`. */
interface EdgePlace {
  readonly runs: 'north' | 'west';
  /** The index of the Edge's line: a row for `north`, a column for `west`; the last one is the far rim. */
  readonly line: number;
  /** Where along the line: a column for `north`, a row for `west`. */
  readonly along: number;
}

const placeOfEdge = (edge: EdgePosition): EdgePlace =>
  edge.line === 'north'
    ? { runs: 'north', line: edge.y, along: edge.x }
    : { runs: 'west', line: edge.x, along: edge.y };

const index = (layout: Layout, tile: TilePosition): number => tile.y * layout.width + tile.x;

/**
 * Which way the camera looks along one axis: 1, -1, or 0 when it looks across the axis. A camera turned by a quarter
 * turn looks across an axis only up to the rounding of its angle, so a component that small counts as none.
 */
const facing = (component: number): number => (Math.abs(component) < 1e-9 ? 0 : Math.sign(component));

/** TCOMBAT, Pieces: the top of a Piece of a kind of which the Voxel columns `broken` are broken. */
function topOf(pieces: PieceCatalog, kind: PieceKind, broken: readonly number[]): number {
  const form = pieces.form(kind.id);
  if (broken.length === 0) {
    return form.top;
  }
  const gone = new Set(broken);
  let top = 0;
  for (const column of form.columns) {
    if (!gone.has(column)) {
      top = Math.max(top, form.tops[column] ?? 0);
    }
  }
  return top;
}

/** CSIM2, Walls cut down: the Pieces that hide a floor are the Edge pieces whose top is higher than a standing body. */
const hidesFloor = (shown: MapShown, edge: EdgePosition): boolean => {
  const piece = edgePieceOn(standingOf(shown), edge);
  return (
    piece !== null && topOf(shown.pieces, piece.kind, brokenColumnsAt(shown.broken, { edge })) > BODY_HEIGHT
  );
};

/**
 * CSIM2, Walls cut down: which Tiles are indoors, by `y * width + x`. A Tile is indoors when every way from it to the
 * rim of the Combat map crosses an Edge piece whose top is higher than a standing body, e.g. a Wall, a Door, or a
 * Doorway with its lintel. What is indoors follows the Pieces as they stand.
 */
export function indoorTiles(shown: MapShown): boolean[] {
  const { layout } = shown;
  const outdoors = new Array<boolean>(layout.width * layout.height).fill(false);
  const queue: TilePosition[] = [];
  const reach = (tile: TilePosition) => {
    if (!outdoors[index(layout, tile)]) {
      outdoors[index(layout, tile)] = true;
      queue.push(tile);
    }
  };
  const directions: readonly Direction[] = ['north', 'east', 'south', 'west'];
  // A Tile at the rim is outdoors when an Edge of it on the rim holds no such Edge piece.
  for (const tile of allTiles(layout)) {
    for (const direction of directions) {
      if (neighbourTile(layout, tile, direction) === null && !hidesFloor(shown, edgeOf(tile, direction))) {
        reach(tile);
      }
    }
  }
  // The queue grows while it is walked, so that each Tile reached is stepped from in its turn.
  for (const tile of queue) {
    for (const direction of directions) {
      const neighbour = neighbourTile(layout, tile, direction);
      if (neighbour !== null && !hidesFloor(shown, edgeOf(tile, direction))) {
        reach(neighbour);
      }
    }
  }
  return outdoors.map((value) => !value);
}

/**
 * CSIM2, Walls cut down: the Tile on the side of an Edge away from the camera, or null when that side is the rim
 * or the camera looks along the Edge.
 */
function tileAwayFromCamera(layout: Layout, place: EdgePlace, view: ViewDirection): TilePosition | null {
  const across = facing(place.runs === 'north' ? view.z : view.x);
  if (across === 0) {
    return null;
  }
  // Looking toward +z or +x, the far side is the Tile at the line; looking the other way, the Tile before it.
  const line = across > 0 ? place.line : place.line - 1;
  const tile = place.runs === 'north' ? { x: place.along, y: line } : { x: line, y: place.along };
  return tile.x >= 0 && tile.y >= 0 && tile.x < layout.width && tile.y < layout.height ? tile : null;
}

/**
 * A Blast that has burst, as the drawing of the Combat map reads it: its Blast point over the floor, in metres, and
 * its `breach_radius` and its `blast_radius`, in Tiles.
 */
export interface Burst {
  readonly x: number;
  readonly z: number;
  readonly breachRadius: number;
  readonly blastRadius: number;
}

/** Whether the middle of the Voxel column at (`x`, `z`), in Voxels, lies at most `radius` Tiles from a point. */
export const columnWithin = (x: number, z: number, point: Pick<Burst, 'x' | 'z'>, radius: number): boolean =>
  Math.hypot((x + 0.5) * VOXEL - point.x, (z + 0.5) * VOXEL - point.z) <= radius * TILE_SIZE_METRES;

/**
 * CSIM2, Drawing of the Pieces: the three looks of the Map view, in the order in which the Look button steps through
 * them: textured, flat colours, and mono colours.
 */
export const MAP_LOOKS = ['textured', 'flat', 'mono'] as const;
export type MapLook = (typeof MAP_LOOKS)[number];

/** What `mapBoxes` and the textured look are asked for. */
export interface DrawOptions {
  readonly cutWalls: boolean;
  readonly view: ViewDirection;
  /**
   * CSIM2, Blasts on the Map view, Glass: the Blasts that have burst. Every Voxel within the `blast_radius` of one
   * whose PieceMaterial has the `breaks_as` of `glass` is drawn no more.
   */
  readonly bursts?: readonly Burst[];
  /** CSIM2, Drawing of the Pieces, Crown: whether the Crowns are drawn; they are where this is left out. */
  readonly crowns?: boolean;
}

/** CSIM2, Walls cut down: tells of each Edge whether its Edge piece is drawn cut down. */
export function cutDownOf(shown: MapShown, options: DrawOptions): (edge: EdgePosition) => boolean {
  if (!options.cutWalls) {
    return () => false;
  }
  const indoors = indoorTiles(shown);
  return (edge) => {
    if (!hidesFloor(shown, edge)) {
      return false;
    }
    const away = tileAwayFromCamera(shown.layout, placeOfEdge(edge), options.view);
    return away !== null && indoors[index(shown.layout, away)] === true;
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Voxel columns

/** Some Voxels of one Voxel column that stand over one another: from one height to another, of a PieceMaterial. */
export type Run = readonly [from: number, to: number, material: string];

/** A Voxel column as it is drawn: where it stands, in Voxels toward east and toward south, and its Voxels. */
export interface Column {
  readonly x: number;
  readonly z: number;
  /** Its place in the frame of its kind, and its number there. */
  readonly l: number;
  readonly w: number;
  readonly column: number;
  readonly runs: readonly Run[];
}

/** Where the Voxel column at (`l`, `w`) of the frame of a kind of Edge piece stands, for a Piece on an Edge. */
export const edgeVoxel = (edge: EdgePosition, l: number, w: number): readonly [number, number] =>
  edge.line === 'north'
    ? [edge.x * TILE_VOXELS + l, edge.y * TILE_VOXELS + w]
    : [edge.x * TILE_VOXELS + w, edge.y * TILE_VOXELS + l];

/** Where the Voxel column at (`l`, `w`) of the frame of its kind stands, for a Tile object as it is turned. */
export const objectVoxel = (
  object: Pick<TileObject, 'kind' | 'x' | 'y' | 'turns'>,
  l: number,
  w: number,
): readonly [number, number] => {
  const [x, z] = turnedPlace(object.kind, object.turns, l, w);
  return [object.x * TILE_VOXELS + x, object.y * TILE_VOXELS + z];
};

/**
 * CSIM2, Drawing of the Pieces: the Voxel columns of a Piece of a kind, each Voxel of the PieceMaterial that its
 * variant puts in place of the one of its part. `only` says which Voxel columns are wanted, by their numbers.
 */
export function columnsOf(
  pieces: PieceCatalog,
  kind: PieceKind,
  variant: string | null,
  only: (column: number) => boolean,
  place: (l: number, w: number) => readonly [number, number],
): Column[] {
  const { voxels } = pieces.form(kind.id);
  const materials = voxels.materials.map((material) => shownMaterial(kind, variant, material));
  const columns: Column[] = [];
  for (const column of voxels.columns) {
    if (!only(column.column)) {
      continue;
    }
    const [x, z] = place(column.l, column.w);
    columns.push({
      x,
      z,
      l: column.l,
      w: column.w,
      column: column.column,
      runs: column.runs.map(([from, to, material]): Run => [from, to, materials[material] ?? '']),
    });
  }
  return columns;
}

/**
 * CSIM2, Glossary, Crown: whether a part of a kind of Piece is a Crown: the kind is a kind of Tile object, the
 * PieceMaterial of the part, as `variant` puts it in place, stops no shot, and the part reaches out over the Tiles
 * around those the kind fills, e.g. the leaves of a tree.
 */
export function isCrown(
  pieces: Pick<PieceCatalog, 'material'>,
  kind: PieceKind,
  variant: string | null,
  part: PieceKind['parts'][number],
): boolean {
  if (kind.standsOn !== 'tiles') {
    return false;
  }
  const [width, depth] = kind.size ?? [1, 1];
  const reachesOut =
    part.from[0] < 0 ||
    part.from[2] < 0 ||
    part.to[0] > width * TILE_VOXELS ||
    part.to[2] > depth * TILE_VOXELS;
  return reachesOut && pieces.material(shownMaterial(kind, variant, part.material))?.stopsShots === false;
}

/**
 * CSIM2, Drawing of the Pieces, Crown: the PieceMaterials of the Crowns of a kind of Piece, as `variant` puts them in
 * place, whose Voxels are the Voxels of its Crowns; none for a kind without a Crown.
 */
export function crownMaterialsOf(
  pieces: Pick<PieceCatalog, 'material'>,
  kind: PieceKind,
  variant: string | null,
): ReadonlySet<string> {
  return new Set(
    kind.parts
      .filter((part) => isCrown(pieces, kind, variant, part))
      .map((part) => shownMaterial(kind, variant, part.material)),
  );
}

/** Some Voxels without those at the heights `taken`, each from one height up to another. */
function without(runs: readonly Run[], taken: readonly (readonly [number, number, ...unknown[]])[]): Run[] {
  let left = [...runs];
  for (const [from, to] of taken) {
    left = left.flatMap((run): Run[] => {
      if (to <= run[0] || from >= run[1]) {
        return [run];
      }
      return [
        ...(from > run[0] ? [[run[0], from, run[2]] as const] : []),
        ...(to < run[1] ? [[to, run[1], run[2]] as const] : []),
      ];
    });
  }
  return left;
}

/** Voxel columns no higher than a height, in Voxels. */
export const cutAt = (columns: readonly Column[], height: number): Column[] =>
  columns.map((column) => ({ ...column, runs: without(column.runs, [[height, Infinity]]) }));

/** The colour of a PieceMaterial that the Game build does not have, so that what is of it is still seen. */
const UNKNOWN_COLOUR = '#ff00ff';

/**
 * CSIM2, Drawing of the Pieces: the boxes of some Voxel columns. Voxel columns beside each other from west to east
 * whose Voxels are the same are joined, and then such rows beside each other from north to south, so that the faces
 * of neighbouring Voxels are one face of a box.
 */
export function boxesOf(pieces: PieceCatalog, columns: readonly Column[]): Box[] {
  interface Strip {
    readonly x0: number;
    readonly x1: number;
    readonly z0: number;
    z1: number;
    readonly runs: readonly Run[];
  }
  const keyed = columns
    .filter((column) => column.runs.length > 0)
    .map((column) => ({ column, key: column.runs.map((run) => run.join(':')).join('|') }))
    .sort((a, b) => a.column.z - b.column.z || a.column.x - b.column.x);
  const open = new Map<string, Strip>();
  const strips: Strip[] = [];
  let at = 0;
  while (at < keyed.length) {
    const first = keyed[at];
    if (first === undefined) {
      break;
    }
    let last = first;
    let next = at + 1;
    for (;;) {
      const beside = keyed[next];
      if (
        beside === undefined ||
        beside.column.z !== first.column.z ||
        beside.column.x !== last.column.x + 1 ||
        beside.key !== first.key
      ) {
        break;
      }
      last = beside;
      next += 1;
    }
    const id = `${first.column.x}:${last.column.x}:${first.key}`;
    const above = open.get(id);
    if (above !== undefined && above.z1 === first.column.z) {
      above.z1 = first.column.z + 1;
    } else {
      const strip: Strip = {
        x0: first.column.x,
        x1: last.column.x + 1,
        z0: first.column.z,
        z1: first.column.z + 1,
        runs: first.column.runs,
      };
      open.set(id, strip);
      strips.push(strip);
    }
    at = next;
  }
  return strips.flatMap((strip) =>
    strip.runs.map(([from, to, id]): Box => {
      const material = pieces.material(id);
      return {
        colour: material?.color ?? UNKNOWN_COLOUR,
        material: id,
        seeThrough: material !== null && SEEN_THROUGH.has(material.pattern),
        x: ((strip.x0 + strip.x1) / 2) * VOXEL,
        y: ((from + to) / 2) * VOXEL,
        z: ((strip.z0 + strip.z1) / 2) * VOXEL,
        sizeX: (strip.x1 - strip.x0) * VOXEL,
        sizeY: (to - from) * VOXEL,
        sizeZ: (strip.z1 - strip.z0) * VOXEL,
      };
    }),
  );
}

/** The Edges of a Combat map: those on the west lines first, and then those on the north lines. */
export function edgesOf(layout: Layout): EdgePosition[] {
  const edges: EdgePosition[] = [];
  for (let y = 0; y < layout.height; y += 1) {
    for (let x = 0; x <= layout.width; x += 1) {
      edges.push({ line: 'west', x, y });
    }
  }
  for (let y = 0; y <= layout.height; y += 1) {
    for (let x = 0; x < layout.width; x += 1) {
      edges.push({ line: 'north', x, y });
    }
  }
  return edges;
}

/** The Edge on the same line as an Edge, `by` Edges further along it. */
const edgeAlong = (edge: EdgePosition, by: number): EdgePosition =>
  edge.line === 'north' ? { ...edge, x: edge.x + by } : { ...edge, y: edge.y + by };

/**
 * CSIM2, Drawing of the Pieces, Open Door: the leaf of an Open Door, swung open against the Edge piece beside it. The
 * leaf is the Voxels of the Door that the kind it is once opened does not have, e.g. the panel between the posts of a
 * Door that opens as a Doorway. It lies flat against the Edge piece on the Edge before its own on its line, or, where
 * none stands there, on the Edge after it, on the side of the line on which a Tile lies. A Voxel column of the Door
 * that is broken is not part of it.
 */
export function leafColumns(shown: MapShown, edge: EdgePosition): Column[] {
  const { layout, pieces } = shown;
  const door = edgePieceOn(layout, edge);
  const opened = door === null ? null : openedDoor(door, pieces);
  if (door === null || opened === null) {
    return [];
  }
  const openedRuns = new Map(
    pieces.form(opened.kind.id).voxels.columns.map((column) => [column.column, column.runs]),
  );
  const gone = new Set(brokenColumnsAt(shown.broken, { edge }));
  const leaf = columnsOf(
    pieces,
    door.kind,
    door.variant,
    (column) => !gone.has(column),
    (l, w) => [l, w],
  )
    .map((column) => ({ ...column, runs: without(column.runs, openedRuns.get(column.column) ?? []) }))
    .filter((column) => column.runs.length > 0);
  if (leaf.length === 0) {
    return [];
  }
  const least = Math.min(...leaf.map((column) => column.l));
  const greatest = Math.max(...leaf.map((column) => column.l));
  const standing = standingOf(shown);
  const stands = (other: EdgePosition): boolean =>
    hasEdge(standing, other) && edgePieceOn(standing, other) !== null;
  const before = edgeAlong(edge, -1);
  const hingeAtStart = stands(before) || (!stands(edgeAlong(edge, 1)) && hasEdge(standing, before));
  const towardEnd = edge.line === 'north' ? edge.y < layout.height : edge.x < layout.width;
  return leaf.map((column) => {
    // Half a turn around its hinge: the upright line at the end of the leaf, on the face of the Edge piece.
    const l = hingeAtStart ? 2 * least - 1 - column.l : 2 * greatest + 1 - column.l;
    const w = towardEnd ? 1 - column.w : -3 - column.w;
    const [x, z] = edgeVoxel(edge, l, w);
    return { ...column, x, z };
  });
}

/**
 * CSIM2, Drawing of the Pieces and Walls cut down: every box of the Pieces of what is shown. A Piece is drawn as the
 * Voxels of its kind, only where its Voxel columns stand, and an Open Door as the Voxels of the kind it is once
 * opened, with its leaf swung open. With `cutWalls`, each Edge piece whose top is higher than a standing body is cut
 * down to a stub while the Tile on its side away from the camera is indoors.
 *
 * Edge pieces that meet at a corner share its Voxels, since each reaches 1 Voxel past the ends of its Edge. A Voxel
 * that two of them have is drawn once, as part of the first of them in the order of `edgesOf`, so that no two boxes
 * are drawn into each other. A corner at which a Piece cut down meets one that stands is as high as the one that
 * stands. Glass within the `blast_radius` of a Blast that has burst is drawn no more.
 */
export function mapBoxes(shown: MapShown, options: DrawOptions): Box[] {
  const { pieces } = shown;
  const standing = standingOf(shown);
  const cutDown = cutDownOf(shown, options);
  const stub = STUB_HEIGHT / VOXEL;
  const boxes: Box[] = [];
  const bursts = options.bursts ?? [];
  const isGlass = (material: string): boolean => pieces.material(material)?.breaksAs === 'glass';
  /** The Voxel columns without the glass that a Blast shattered. */
  const unshattered = (columns: readonly Column[]): readonly Column[] =>
    bursts.length === 0
      ? columns
      : columns.map((column) =>
          column.runs.some((run) => isGlass(run[2])) &&
          bursts.some((burst) => columnWithin(column.x, column.z, burst, burst.blastRadius))
            ? { ...column, runs: column.runs.filter((run) => !isGlass(run[2])) }
            : column,
        );
  /** The Blasts that may have shattered glass of a Piece no part of which lies more than `reach` Tiles from a point. */
  const burstsNear = (x: number, z: number, reach: number): string =>
    bursts
      .filter(
        (burst) => Math.hypot(burst.x - x, burst.z - z) <= (burst.blastRadius + reach) * TILE_SIZE_METRES,
      )
      .map((burst) => `${burst.x},${burst.z},${burst.blastRadius}`)
      .join(';');
  // The boxes of a Piece are made once for all that they are made from, so that a change of what is shown, e.g. a
  // Blast or a turn of the camera while walls are cut down, makes again only the boxes of the Pieces it changed.
  let made = madeBoxes.get(shown.layout);
  if (made === undefined || made.size > MADE_BOXES_MOST) {
    made = new Map();
    madeBoxes.set(shown.layout, made);
  }
  const kept = (from: string, make: () => Box[]): readonly Box[] => {
    const had = made.get(from);
    if (had !== undefined) {
      return had;
    }
    const fresh = make();
    made.set(from, fresh);
    return fresh;
  };
  const stands = (edge: EdgePosition): boolean =>
    hasEdge(standing, edge) && edgePieceOn(standing, edge) !== null;
  // The Voxels that the Edge pieces drawn so far have at the ends of their Edges, by where their Voxel column stands.
  const drawn = new Map<number, (readonly [number, number])[]>();
  const keyOf = (column: Column): number => (column.z + 64) * 4096 + column.x + 64;
  for (const edge of edgesOf(standing)) {
    const piece = edgePieceOn(standing, edge);
    if (piece === null) {
      continue;
    }
    const broken = brokenColumnsAt(shown.broken, { edge });
    const gone = new Set(broken);
    const cut = cutDown(edge);
    // A Piece that is cut down has only the Voxels of its stub, so that one that stands beside it keeps the Voxels
    // of their corner above the stub.
    const asDrawn = (columns: readonly Column[]): readonly Column[] => (cut ? cutAt(columns, stub) : columns);
    const place = (l: number, w: number): readonly [number, number] => edgeVoxel(edge, l, w);
    // The Voxel columns at the ends of its Edge, without the Voxels that an Edge piece drawn before has there.
    const ends = endColumnsOf(pieces.form(piece.kind.id).voxels);
    const shared: string[] = [];
    const atEnds = asDrawn(
      columnsOf(pieces, piece.kind, piece.variant, (column) => ends.has(column) && !gone.has(column), place),
    ).map((column) => {
      const key = keyOf(column);
      const taken = drawn.get(key) ?? [];
      drawn.set(key, [...taken, ...column.runs.map(([from, to]) => [from, to] as const)]);
      if (taken.length === 0) {
        return column;
      }
      shared.push(`${column.column}:${taken.map(([from, to]) => `${from}-${to}`).join(',')}`);
      return { ...column, runs: without(column.runs, taken) };
    });
    const middle = edge.line === 'north' ? [edge.x + 0.5, edge.y] : [edge.x, edge.y + 0.5];
    const from = [
      `${edge.line}:${edge.x},${edge.y}`,
      piece.kind.id,
      piece.variant ?? '',
      cut ? 'cut' : '',
      broken.join(','),
      shared.join(';'),
      // The leaf of an Open Door lies against the Edge piece that stands beside it.
      piece.open ? `open${stands(edgeAlong(edge, -1)) ? 1 : 0}${stands(edgeAlong(edge, 1)) ? 1 : 0}` : '',
      burstsNear((middle[0] ?? 0) * TILE_SIZE_METRES, (middle[1] ?? 0) * TILE_SIZE_METRES, 2),
    ].join('|');
    boxes.push(
      ...kept(from, () => {
        let columns: readonly Column[] = [
          ...asDrawn(
            columnsOf(
              pieces,
              piece.kind,
              piece.variant,
              (column) => !ends.has(column) && !gone.has(column),
              place,
            ),
          ),
          ...atEnds,
        ];
        if (piece.open) {
          columns = [...columns, ...asDrawn(leafColumns(shown, edge))];
        }
        return boxesOf(pieces, unshattered(columns));
      }),
    );
  }
  const crownsShown = options.crowns !== false;
  for (const object of standing.objects) {
    const broken = brokenColumnsAt(shown.broken, { tile: object });
    const [width, depth] = turnedSize(object.kind, object.turns);
    // Drawing of the Pieces, Crown: while the Crowns are hidden, their Voxels are drawn no more.
    const crowns = crownsShown ? new Set<string>() : crownMaterialsOf(pieces, object.kind, object.variant);
    const from = [
      `object:${object.x},${object.y}`,
      object.kind.id,
      object.variant ?? '',
      object.turns,
      broken.join(','),
      crowns.size > 0 ? 'crownless' : '',
      burstsNear(
        object.x * TILE_SIZE_METRES,
        object.y * TILE_SIZE_METRES,
        Math.hypot(width, depth) + PART_OUTSIDE,
      ),
    ].join('|');
    boxes.push(
      ...kept(from, () => {
        const gone = new Set(broken);
        const columns = columnsOf(
          pieces,
          object.kind,
          object.variant,
          (column) => !gone.has(column),
          (l, w) => objectVoxel(object, l, w),
        );
        return boxesOf(
          pieces,
          unshattered(
            crowns.size === 0
              ? columns
              : columns.map((column) => ({
                  ...column,
                  runs: column.runs.filter((run) => !crowns.has(run[2])),
                })),
          ),
        );
      }),
    );
  }
  return boxes;
}

/** What `mapBoxes` made the boxes of each Piece of a Combat map from, and those boxes. */
const madeBoxes = new WeakMap<Layout, Map<string, readonly Box[]>>();
/** `mapBoxes` keeps the boxes of at most this many Pieces as they were drawn, and then starts again. */
const MADE_BOXES_MOST = 20_000;
/** TCOMBAT, PieceKind: a part of a Tile object lies at most this far outside its Tiles, in Tiles, i.e. 30 Voxels. */
const PART_OUTSIDE = 3;

/** The Voxel columns of a kind of Edge piece that stand at the ends of its Edge, which it shares with its neighbours. */
const endColumns = new WeakMap<PieceVoxels, ReadonlySet<number>>();
function endColumnsOf(voxels: PieceVoxels): ReadonlySet<number> {
  let ends = endColumns.get(voxels);
  if (ends === undefined) {
    ends = new Set(
      voxels.columns
        .filter((column) => column.l <= 0 || column.l >= TILE_VOXELS - 1)
        .map((column) => column.column),
    );
    endColumns.set(voxels, ends);
  }
  return ends;
}

/**
 * CSIM2, Drawing of the Pieces: the boxes of some Voxel columns of one Piece, as the Piece is drawn standing: of the
 * Piece of the kind `piece` on `edge`, or of the Tile object of that kind whose north-west Tile is `tile`, with the
 * Voxel columns named by their numbers in the frame of the kind. So the Map view shows the Voxel columns that a Blast
 * would break, and makes rubble of those it broke. `shown` holds the Pieces as the Combat map has them, from which
 * the Piece has its variant and a Tile object its turns.
 */
export function columnBoxes(
  shown: Pick<MapShown, 'layout' | 'pieces'>,
  piece: {
    readonly edge: EdgePosition | null;
    readonly tile: TilePosition | null;
    readonly piece: string;
    readonly columns: readonly number[];
  },
): Box[] {
  const { layout, pieces } = shown;
  const kind = pieces.kind(piece.piece);
  if (kind === null) {
    return [];
  }
  const wanted = new Set(piece.columns);
  const { edge, tile } = piece;
  if (edge !== null) {
    // The Piece on the Edge as the Combat map has it, or the kind that Door is once it is opened.
    const original = hasEdge(layout, edge) ? edgePieceOn(layout, edge) : null;
    const standing: EdgePiece | null =
      original === null || original.kind.id === kind.id ? original : openedDoor(original, pieces);
    return boxesOf(
      pieces,
      columnsOf(
        pieces,
        kind,
        standing?.kind.id === kind.id ? standing.variant : null,
        (column) => wanted.has(column),
        (l, w) => edgeVoxel(edge, l, w),
      ),
    );
  }
  if (tile === null) {
    return [];
  }
  const object = layout.objects.find(
    (each) => each.x === tile.x && each.y === tile.y && each.kind.id === kind.id,
  );
  const placed = object ?? { kind, x: tile.x, y: tile.y, turns: 0 as const, variant: null };
  return boxesOf(
    pieces,
    columnsOf(
      pieces,
      kind,
      placed.variant,
      (column) => wanted.has(column),
      (l, w) => objectVoxel(placed, l, w),
    ),
  );
}

/** CSIM2, Drawing of the Pieces: the Tiles of the two Starting areas, whose floor is tinted. */
export function startingAreaTints(layout: Layout): Tint[] {
  const tints: Tint[] = [];
  for (const tile of allTiles(layout)) {
    const side = startingAreaAt(layout, tile);
    if (side !== null && SIDES.includes(side)) {
      tints.push({ side, tile });
    }
  }
  return tints;
}

/** CSIM2, Layout: a kind of Piece as the legend names it: by its `name`, beside its colour. */
export interface LegendPiece {
  readonly id: string;
  readonly name: string;
  readonly colour: string;
}

/** CSIM2, Layout: the colour of a kind of Piece in the legend: that of most of its Voxels. */
export function colourOfKind(pieces: PieceCatalog, kind: PieceKind): string {
  const { voxels } = pieces.form(kind.id);
  const counts = voxels.materials.map(() => 0);
  for (const column of voxels.columns) {
    for (const [from, to, material] of column.runs) {
      counts[material] = (counts[material] ?? 0) + to - from;
    }
  }
  const most = counts.indexOf(Math.max(...counts));
  return pieces.material(voxels.materials[most] ?? '')?.color ?? UNKNOWN_COLOUR;
}

/**
 * CSIM2, Layout: each kind of Piece that stands on the Combat map shown, in the order of the kinds of the Game build,
 * each with its colour. An Open Door is of the kind it is once opened.
 */
export function legendPieces(shown: MapShown): LegendPiece[] {
  const standing = standingOf(shown);
  const stand = new Set<string>();
  for (const piece of [...standing.northEdges, ...standing.westEdges, ...standing.objects]) {
    if (piece !== null) {
      stand.add(piece.kind.id);
    }
  }
  return shown.pieces.kinds
    .filter((kind) => stand.has(kind.id))
    .map((kind) => ({ id: kind.id, name: kind.name, colour: colourOfKind(shown.pieces, kind) }));
}

/**
 * CSIM2, Camera: the size of the Combat map shown, with how high its Pieces are seen over the centre of its floor, by
 * which the whole of it is in view, e.g. a tree at its rim up to its crown. A Piece counts by the corner of the Edge
 * or of the Tiles it stands on that lies farthest from that centre, and by how high its kind reaches. The Pieces count
 * as the Combat map has them, so that the view stays as it is while a Tactical combat breaks them.
 */
export function mapSizeOf(shown: MapShown): MapSize {
  const { layout, pieces } = shown;
  const centre = { x: layout.width / 2, z: layout.height / 2 };
  const heights = new Map<string, number>();
  let rise = 0;
  /** A Piece of a kind that stands between two corners of the floor. */
  const stand = (kind: PieceKind, x: number, z: number, toX: number, toZ: number): void => {
    let height = heights.get(kind.id);
    if (height === undefined) {
      height = heightOfVoxels(pieces.form(kind.id).voxels.height);
      heights.set(kind.id, height);
    }
    const far = Math.hypot(
      Math.max(Math.abs(x - centre.x), Math.abs(toX - centre.x)),
      Math.max(Math.abs(z - centre.z), Math.abs(toZ - centre.z)),
    );
    rise = Math.max(rise, riseOf(far, height));
  };
  for (let y = 0; y <= layout.height; y += 1) {
    for (let x = 0; x < layout.width; x += 1) {
      const piece = layout.northEdges[y * layout.width + x] ?? null;
      if (piece !== null) {
        stand(piece.kind, x, y, x + 1, y);
      }
    }
  }
  for (let y = 0; y < layout.height; y += 1) {
    for (let x = 0; x <= layout.width; x += 1) {
      const piece = layout.westEdges[y * (layout.width + 1) + x] ?? null;
      if (piece !== null) {
        stand(piece.kind, x, y, x, y + 1);
      }
    }
  }
  for (const object of layout.objects) {
    stand(object.kind, object.x, object.y, object.x + object.width, object.y + object.depth);
  }
  return { width: layout.width, height: layout.height, rise };
}

/**
 * Which of the four ways the camera looks across the Edges, as text, so that the scene builds its boxes again
 * only when a Piece may have changed between standing and cut down.
 */
export function viewQuarter(view: ViewDirection): string {
  return `${facing(view.x)},${facing(view.z)}`;
}
