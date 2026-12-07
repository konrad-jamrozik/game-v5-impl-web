/**
 * CSIM2, Map view: what the Map view draws of a Combat map, as plain boxes in metres, so that the drawing is decided
 * and tested without a browser. East is +x, south is +z, and up is +y; the Tile in column x of row y lies between x
 * and x + 1 and between z = y and z = y + 1. The scene in `map-scene.ts` only turns these boxes into meshes.
 */
import {
  BODY_HEIGHT,
  EDGE_COLUMNS,
  PIECE_KINDS,
  SIDES,
  TILE_SIZE_METRES,
  allTiles,
  edgePieceAt,
  neighbourTile,
  pieceKind,
  startingAreaAt,
  tileObjectAt,
  type BrokenPiece,
  type CombatMap,
  type Direction,
  type PieceKind,
  type PieceKindId,
  type Side,
  type TilePosition,
} from '../../engine/index.ts';

/**
 * CSIM2, Drawing of the Pieces: the Map view draws every height of the rules to its figures. The figure of a
 * Combatant that stands is this high, in metres, which is how high the `BODY_HEIGHT` Voxels of its body are drawn.
 */
export const COMBATANT_HEIGHT = 1.8;

/** CSIM2, Drawing of the Pieces: how high a height in Voxels is drawn, in metres: in proportion to a figure. */
export const heightOfVoxels = (voxels: number): number => (voxels / BODY_HEIGHT) * COMBATANT_HEIGHT;

/** How high a Piece is drawn whose Height is a number of Voxels; a Piece of another Height is as high as a Wall. */
function heightOfPiece(piece: Pick<PieceKind, 'stops'>): number {
  return typeof piece.stops === 'number' ? heightOfVoxels(piece.stops) : WALL_HEIGHT;
}

/** CSIM2, Drawing of the Pieces: a Wall is a thin box 2.5 metres high. */
export const WALL_HEIGHT = 2.5;
/** How thick an Edge piece is drawn. */
export const EDGE_THICKNESS = 0.12;
/** CSIM2, Drawing of the Pieces: a Half-wall is half as high as a figure, as its Height says. */
export const HALF_WALL_HEIGHT = heightOfPiece(pieceKind('halfWall'));
/** CSIM2, Drawing of the Pieces: Sandbags are a third as high as a figure, as their Height says. */
export const SANDBAGS_HEIGHT = heightOfPiece(pieceKind('sandbags'));
/**
 * CSIM2, Drawing of the Pieces: the opening of a Wall with window runs from the height of a Half-wall, which is the
 * Height of the Wall with window, to 2 metres above the floor.
 */
export const WINDOW_SILL = heightOfPiece(pieceKind('wallWithWindow'));
export const WINDOW_HEAD = 2;
/** CSIM2, Drawing of the Pieces: the panel of a Door is 2 metres high. */
export const DOOR_HEIGHT = 2;
/** How wide each post of a Door or a Doorway is drawn, and each side of a window's opening. */
export const POST_WIDTH = 0.12;
/** CSIM2, Walls cut down: a cut-down Piece is a stub 0.3 metres high. */
export const STUB_HEIGHT = 0.3;
/**
 * How much of its Tile's side Sandbags are drawn across, so that two beside each other are told apart, and so that
 * they stand clear of an Edge piece on an Edge of their Tile.
 */
export const SANDBAGS_WIDTH = 0.86;

/** One box of the drawing, by its centre and its size, in the colour of a kind of Piece. */
export interface Box {
  readonly colour: PieceKindId;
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

const index = (map: CombatMap, tile: TilePosition): number => tile.y * map.width + tile.x;

/**
 * Which way the camera looks along one axis: 1, -1, or 0 when it looks across the axis. A camera turned by a quarter
 * turn looks across an axis only up to the rounding of its angle, so a component that small counts as none.
 */
const facing = (component: number): number => (Math.abs(component) < 1e-9 ? 0 : Math.sign(component));

/** CSIM2, Walls cut down: the Pieces that hide a floor are those as high as a Wall. */
const hidesFloor = (piece: PieceKind | null): boolean => piece !== null && piece.height === 'full';

/**
 * CSIM2, Walls cut down: which Tiles are indoors, by `y * width + x`. A Tile is indoors when every way from it to the
 * rim of the Combat map crosses a Wall, a Wall with window, a Door, or a Doorway.
 */
export function indoorTiles(map: CombatMap): boolean[] {
  const outdoors = new Array<boolean>(map.width * map.height).fill(false);
  const queue: TilePosition[] = [];
  const reach = (tile: TilePosition) => {
    if (!outdoors[index(map, tile)]) {
      outdoors[index(map, tile)] = true;
      queue.push(tile);
    }
  };
  const directions: readonly Direction[] = ['north', 'east', 'south', 'west'];
  // A Tile at the rim is outdoors when an Edge of it on the rim holds none of the four.
  for (const tile of allTiles(map)) {
    for (const direction of directions) {
      if (neighbourTile(map, tile, direction) === null && !hidesFloor(edgePieceAt(map, tile, direction))) {
        reach(tile);
      }
    }
  }
  // The queue grows while it is walked, so that each Tile reached is stepped from in its turn.
  for (const tile of queue) {
    for (const direction of directions) {
      const neighbour = neighbourTile(map, tile, direction);
      if (neighbour !== null && !hidesFloor(edgePieceAt(map, tile, direction))) {
        reach(neighbour);
      }
    }
  }
  return outdoors.map((value) => !value);
}

function pieceOn(map: CombatMap, place: EdgePlace): PieceKind | null {
  if (place.runs === 'north') {
    return place.line < map.height
      ? edgePieceAt(map, { x: place.along, y: place.line }, 'north')
      : edgePieceAt(map, { x: place.along, y: map.height - 1 }, 'south');
  }
  return place.line < map.width
    ? edgePieceAt(map, { x: place.line, y: place.along }, 'west')
    : edgePieceAt(map, { x: map.width - 1, y: place.along }, 'east');
}

/**
 * CSIM2, Walls cut down: the Tile on the side of an Edge away from the camera, or null when that side is the rim
 * or the camera looks along the Edge.
 */
function tileAwayFromCamera(map: CombatMap, place: EdgePlace, view: ViewDirection): TilePosition | null {
  const across = facing(place.runs === 'north' ? view.z : view.x);
  if (across === 0) {
    return null;
  }
  // Looking toward +z or +x, the far side is the Tile at the line; looking the other way, the Tile before it.
  const line = across > 0 ? place.line : place.line - 1;
  const tile = place.runs === 'north' ? { x: place.along, y: line } : { x: line, y: place.along };
  return tile.x >= 0 && tile.y >= 0 && tile.x < map.width && tile.y < map.height ? tile : null;
}

function isCutDown(
  map: CombatMap,
  indoors: readonly boolean[],
  place: EdgePlace,
  piece: PieceKind,
  view: ViewDirection,
): boolean {
  if (!hidesFloor(piece)) {
    return false;
  }
  const away = tileAwayFromCamera(map, place, view);
  return away !== null && indoors[index(map, away)] === true;
}

/** One part of an Edge piece, along its Edge from `from` to `to` and from `bottom` to `top` above the floor. */
interface Part {
  readonly colour: PieceKindId;
  readonly from: number;
  readonly to: number;
  readonly bottom: number;
  readonly top: number;
  /** Thinner than the Edge piece, for the panel of a Door. */
  readonly thin?: boolean;
}

/**
 * The length of an Edge piece along its Edge: it stops half its thickness short of each end, where a corner
 * post stands, so that no two boxes share a face and corners close whatever meets at them.
 */
const START = EDGE_THICKNESS / 2;
const END = TILE_SIZE_METRES - EDGE_THICKNESS / 2;

/** How high an Edge piece stands at its two ends, standing or cut down. */
function endHeight(piece: PieceKind, cutDown: boolean): number {
  if (piece.height === 'low') {
    return heightOfPiece(piece);
  }
  return cutDown ? STUB_HEIGHT : WALL_HEIGHT;
}

/** The colour of an Edge piece at its two ends: its own, and for a Door that of its posts, which are a Wall's. */
const endColour = (piece: PieceKind): PieceKindId =>
  piece.id === 'door' ? 'wall' : (piece.id as PieceKindId);

/** CSIM2, Drawing of the Pieces: the parts of one Edge piece, standing or cut down. */
export function edgeParts(piece: PieceKindId, cutDown: boolean): Part[] {
  const whole = (colour: PieceKindId, bottom: number, top: number): Part => ({
    colour,
    from: START,
    to: END,
    bottom,
    top,
  });
  const posts = (colour: PieceKindId, bottom: number, top: number): Part[] => [
    { colour, from: START, to: START + POST_WIDTH, bottom, top },
    { colour, from: END - POST_WIDTH, to: END, bottom, top },
  ];
  switch (piece) {
    case 'wall':
      return [whole('wall', 0, cutDown ? STUB_HEIGHT : WALL_HEIGHT)];
    case 'wallWithWindow':
      return cutDown
        ? [whole('wallWithWindow', 0, STUB_HEIGHT)]
        : [
            whole('wallWithWindow', 0, WINDOW_SILL),
            whole('wallWithWindow', WINDOW_HEAD, WALL_HEIGHT),
            ...posts('wallWithWindow', WINDOW_SILL, WINDOW_HEAD),
          ];
    case 'door':
      return cutDown
        ? [whole('door', 0, STUB_HEIGHT)]
        : [
            ...posts('wall', 0, WALL_HEIGHT),
            {
              colour: 'wall',
              from: START + POST_WIDTH,
              to: END - POST_WIDTH,
              bottom: DOOR_HEIGHT,
              top: WALL_HEIGHT,
            },
            {
              colour: 'door',
              from: START + POST_WIDTH,
              to: END - POST_WIDTH,
              bottom: 0,
              top: DOOR_HEIGHT,
              thin: true,
            },
          ];
    case 'doorway':
      return cutDown
        ? posts('doorway', 0, STUB_HEIGHT)
        : [
            ...posts('doorway', 0, WALL_HEIGHT),
            {
              colour: 'doorway',
              from: START + POST_WIDTH,
              to: END - POST_WIDTH,
              bottom: DOOR_HEIGHT,
              top: WALL_HEIGHT,
            },
          ];
    case 'halfWall':
      return [whole('halfWall', 0, HALF_WALL_HEIGHT)];
    case 'sandbags':
      return [];
  }
}

function boxOf(place: EdgePlace, part: Part): Box {
  const length = part.to - part.from;
  const middle = place.along + (part.from + part.to) / 2;
  const thickness = part.thin === true ? EDGE_THICKNESS / 2 : EDGE_THICKNESS;
  const height = part.top - part.bottom;
  const y = (part.bottom + part.top) / 2;
  return place.runs === 'north'
    ? { colour: part.colour, x: middle, y, z: place.line, sizeX: length, sizeY: height, sizeZ: thickness }
    : { colour: part.colour, x: place.line, y, z: middle, sizeX: thickness, sizeY: height, sizeZ: length };
}

function edgePlaces(map: CombatMap): EdgePlace[] {
  const places: EdgePlace[] = [];
  for (let line = 0; line <= map.height; line += 1) {
    for (let along = 0; along < map.width; along += 1) {
      places.push({ runs: 'north', line, along });
    }
  }
  for (let line = 0; line <= map.width; line += 1) {
    for (let along = 0; along < map.height; along += 1) {
      places.push({ runs: 'west', line, along });
    }
  }
  return places;
}

/** The Edges that end at the corner of the grid in column `x` of row `z`, both counted from 0 at the north-west. */
function placesAtCorner(map: CombatMap, x: number, z: number): EdgePlace[] {
  const places: EdgePlace[] = [];
  for (const along of [x - 1, x]) {
    if (along >= 0 && along < map.width) {
      places.push({ runs: 'north', line: z, along });
    }
  }
  for (const along of [z - 1, z]) {
    if (along >= 0 && along < map.height) {
      places.push({ runs: 'west', line: x, along });
    }
  }
  return places;
}

/** A stretch along an Edge, or along a row of a Tile, each end as a share of the side of a Tile from 0 to 1. */
export interface Stretch {
  readonly from: number;
  readonly to: number;
}

/**
 * CSIM2, Drawing of the Pieces: a Piece is drawn only where its Voxel columns stand. The stretches over which the
 * Voxel columns of one row of 7 stand, of which `broken` names the broken ones from 0 to 6: all of an Edge piece, or
 * one row of a Tile object.
 */
export function standingStretches(broken: readonly number[]): Stretch[] {
  const stretches: Stretch[] = [];
  let from: number | null = null;
  for (let column = 0; column <= EDGE_COLUMNS; column += 1) {
    const stands = column < EDGE_COLUMNS && !broken.includes(column);
    if (stands && from === null) {
      from = column;
    } else if (!stands && from !== null) {
      stretches.push({ from: from / EDGE_COLUMNS, to: column / EDGE_COLUMNS });
      from = null;
    }
  }
  return stretches;
}

/** The part of an Edge piece that lies over a stretch of its Edge; null where none of it does. */
function partOver(part: Part, stretch: Stretch): Part | null {
  const from = Math.max(part.from, stretch.from * TILE_SIZE_METRES);
  const to = Math.min(part.to, stretch.to * TILE_SIZE_METRES);
  return to > from ? { ...part, from, to } : null;
}

const placeKey = (place: EdgePlace): string => `${place.runs}:${place.line}:${place.along}`;

/**
 * CSIM2, Drawing of the Pieces and Walls cut down: every box of a Combat map's Pieces. With `cutWalls`, each Wall,
 * Wall with window, Door, and Doorway is cut down to a stub while the Tile on its side away from the camera is indoors.
 * Where Edge pieces end, a corner post stands as high as the highest of them, in its colour; of two as high as
 * each other, in the colour of the kind that comes first in the table of Pieces.
 *
 * `broken` names the broken Voxel columns of the Pieces of a Tactical combat: a Piece is drawn only where its Voxel
 * columns stand, and it has a corner post only at an end where one stands. A Piece that fell is not on `map`, which
 * is the Combat map as it stands.
 */
export function mapBoxes(
  map: CombatMap,
  options: { cutWalls: boolean; view: ViewDirection; broken?: readonly BrokenPiece[] },
): Box[] {
  const indoors = options.cutWalls ? indoorTiles(map) : [];
  const cutDownAt = (place: EdgePlace, piece: PieceKind): boolean =>
    options.cutWalls && isCutDown(map, indoors, place, piece, options.view);
  const brokenEdges = new Map<string, readonly number[]>();
  const brokenTiles = new Map<number, readonly number[]>();
  for (const piece of options.broken ?? []) {
    if ('edge' in piece) {
      // An Edge on a north line lies in the row of its `y`, and one on a west line in the column of its `x`.
      const { line, x, y } = piece.edge;
      brokenEdges.set(
        placeKey(
          line === 'north' ? { runs: 'north', line: y, along: x } : { runs: 'west', line: x, along: y },
        ),
        piece.columns,
      );
    } else {
      brokenTiles.set(index(map, piece.tile), piece.columns);
    }
  }
  const boxes: Box[] = [];
  for (const place of edgePlaces(map)) {
    const piece = pieceOn(map, place);
    if (piece === null) {
      continue;
    }
    const broken = brokenEdges.get(placeKey(place));
    for (const part of edgeParts(piece.id as PieceKindId, cutDownAt(place, piece))) {
      if (broken === undefined) {
        boxes.push(boxOf(place, part));
        continue;
      }
      for (const stretch of standingStretches(broken)) {
        const standing = partOver(part, stretch);
        if (standing !== null) {
          boxes.push(boxOf(place, standing));
        }
      }
    }
  }
  const order = PIECE_KINDS.map((kind): string => kind.id);
  for (let z = 0; z <= map.height; z += 1) {
    for (let x = 0; x <= map.width; x += 1) {
      let post: { readonly colour: PieceKindId; readonly top: number } | null = null;
      for (const place of placesAtCorner(map, x, z)) {
        const piece = pieceOn(map, place);
        if (piece === null) {
          continue;
        }
        // The Voxel column of the Edge piece at this corner: its first where the Edge starts here, and else its last.
        const starts = place.along === (place.runs === 'north' ? x : z);
        if (brokenEdges.get(placeKey(place))?.includes(starts ? 0 : EDGE_COLUMNS - 1) === true) {
          continue;
        }
        const end = { colour: endColour(piece), top: endHeight(piece, cutDownAt(place, piece)) };
        if (
          post === null ||
          end.top > post.top ||
          (end.top === post.top && order.indexOf(end.colour) < order.indexOf(post.colour))
        ) {
          post = end;
        }
      }
      if (post !== null) {
        boxes.push({
          colour: post.colour,
          x,
          y: post.top / 2,
          z,
          sizeX: EDGE_THICKNESS,
          sizeY: post.top,
          sizeZ: EDGE_THICKNESS,
        });
      }
    }
  }
  for (const tile of allTiles(map)) {
    const object = tileObjectAt(map, tile);
    if (object === null) {
      continue;
    }
    const high = heightOfPiece(object);
    const broken = brokenTiles.get(index(map, tile));
    if (broken !== undefined) {
      // A Tile object is 7 rows of 7 Voxel columns: each row is drawn over the stretches of it that stand, no
      // farther out than the Tile object is drawn whole.
      const rim = (TILE_SIZE_METRES - SANDBAGS_WIDTH) / 2;
      const within = (share: number): number =>
        Math.min(TILE_SIZE_METRES - rim, Math.max(rim, share * TILE_SIZE_METRES));
      for (let row = 0; row < EDGE_COLUMNS; row += 1) {
        const inRow = broken
          .filter((column) => Math.floor(column / EDGE_COLUMNS) === row)
          .map((column) => column % EDGE_COLUMNS);
        const north = within(row / EDGE_COLUMNS);
        const south = within((row + 1) / EDGE_COLUMNS);
        for (const stretch of standingStretches(inRow)) {
          const west = within(stretch.from);
          const east = within(stretch.to);
          boxes.push({
            colour: object.id as PieceKindId,
            x: tile.x + (west + east) / 2,
            y: high / 2,
            z: tile.y + (north + south) / 2,
            sizeX: east - west,
            sizeY: high,
            sizeZ: south - north,
          });
        }
      }
      continue;
    }
    boxes.push({
      colour: object.id as PieceKindId,
      x: tile.x + TILE_SIZE_METRES / 2,
      y: high / 2,
      z: tile.y + TILE_SIZE_METRES / 2,
      sizeX: SANDBAGS_WIDTH,
      sizeY: high,
      sizeZ: SANDBAGS_WIDTH,
    });
  }
  return boxes;
}

/** The runs of numbers that follow each other, e.g. [1, 2, 5] as [1, 2] and [5, 5]; `columns` are in rising order. */
function runsOf(columns: readonly number[]): { readonly from: number; readonly to: number }[] {
  const runs: { from: number; to: number }[] = [];
  for (const column of [...columns].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last !== undefined && column === last.to + 1) {
      last.to = column;
    } else {
      runs.push({ from: column, to: column });
    }
  }
  return runs;
}

/**
 * CSIM2, Drawing of the Pieces: the boxes of some Voxel columns of one Piece, as the Piece is drawn standing: of an
 * Edge piece on `edge`, whose Voxel columns are counted from 0 along its Edge, or of a Tile object on `tile`, whose
 * Voxel column is 7 times its row from the north and its place from the west. Voxel columns beside each other in one
 * row are one box. So the Map view shows the Voxel columns that a Blast would break, and makes rubble of those it
 * broke.
 */
export function columnBoxes(piece: {
  readonly edge: { readonly line: 'north' | 'west'; readonly x: number; readonly y: number } | null;
  readonly tile: TilePosition | null;
  readonly piece: PieceKindId;
  readonly columns: readonly number[];
}): Box[] {
  const boxes: Box[] = [];
  if (piece.edge !== null) {
    const { line, x, y } = piece.edge;
    const place: EdgePlace =
      line === 'north' ? { runs: 'north', line: y, along: x } : { runs: 'west', line: x, along: y };
    for (const run of runsOf(piece.columns)) {
      const stretch = { from: run.from / EDGE_COLUMNS, to: (run.to + 1) / EDGE_COLUMNS };
      for (const part of edgeParts(piece.piece, false)) {
        const over = partOver(part, stretch);
        if (over !== null) {
          boxes.push(boxOf(place, over));
        }
      }
    }
    return boxes;
  }
  if (piece.tile === null) {
    return boxes;
  }
  const high = heightOfPiece(pieceKind(piece.piece));
  const rim = (TILE_SIZE_METRES - SANDBAGS_WIDTH) / 2;
  const within = (share: number): number =>
    Math.min(TILE_SIZE_METRES - rim, Math.max(rim, share * TILE_SIZE_METRES));
  for (let row = 0; row < EDGE_COLUMNS; row += 1) {
    const inRow = piece.columns
      .filter((column) => Math.floor(column / EDGE_COLUMNS) === row)
      .map((column) => column % EDGE_COLUMNS);
    const north = within(row / EDGE_COLUMNS);
    const south = within((row + 1) / EDGE_COLUMNS);
    for (const run of runsOf(inRow)) {
      const west = within(run.from / EDGE_COLUMNS);
      const east = within((run.to + 1) / EDGE_COLUMNS);
      if (east > west && south > north) {
        boxes.push({
          colour: piece.piece,
          x: piece.tile.x + (west + east) / 2,
          y: high / 2,
          z: piece.tile.y + (north + south) / 2,
          sizeX: east - west,
          sizeY: high,
          sizeZ: south - north,
        });
      }
    }
  }
  return boxes;
}

/** CSIM2, Drawing of the Pieces: the Tiles of the two Starting areas, whose floor is tinted. */
export function startingAreaTints(map: CombatMap): Tint[] {
  const tints: Tint[] = [];
  for (const tile of allTiles(map)) {
    const side = startingAreaAt(map, tile);
    if (side !== null && SIDES.includes(side)) {
      tints.push({ side, tile });
    }
  }
  return tints;
}

/**
 * Which of the four ways the camera looks across the Edges, as text, so that the scene builds its boxes again
 * only when a Piece may have changed between standing and cut down.
 */
export function viewQuarter(view: ViewDirection): string {
  return `${facing(view.x)},${facing(view.z)}`;
}
