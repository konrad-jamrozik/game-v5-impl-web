/**
 * CSIM2, Map view: what the Map view draws of a Combat map, as plain boxes in metres, so that the drawing is decided
 * and tested without a browser. East is +x, south is +z, and up is +y; the Tile in column x of row y lies between x
 * and x + 1 and between z = y and z = y + 1. The scene in `map-scene.ts` only turns these boxes into meshes.
 */
import {
  LOW_PIECE_HEIGHT_METRES,
  PIECE_KINDS,
  SIDES,
  TILE_SIZE_METRES,
  allTiles,
  boundaryPieceAt,
  neighbourTile,
  startingAreaAt,
  tileObjectAt,
  type CombatMap,
  type Direction,
  type PieceKind,
  type PieceKindId,
  type Side,
  type TilePosition,
} from '../../engine/index.ts';

/** CSIM2, Drawing of the Pieces: a Wall is a thin box 2.5 metres high. */
export const WALL_HEIGHT = 2.5;
/** How thick a Boundary piece is drawn. */
export const BOUNDARY_THICKNESS = 0.12;
/** CSIM2, Drawing of the Pieces: the opening of a Wall with window runs from 1 metre to 2 metres above the floor. */
export const WINDOW_SILL = 1;
export const WINDOW_HEAD = 2;
/** CSIM2, Drawing of the Pieces: the panel of a Door is 2 metres high. */
export const DOOR_HEIGHT = 2;
/** How wide each post of a Door or a Doorway is drawn, and each side of a window's opening. */
export const POST_WIDTH = 0.12;
/** CSIM2, Walls cut down: a cut-down Piece is a stub 0.3 metres high. */
export const STUB_HEIGHT = 0.3;
/**
 * How much of its Tile's side Sandbags are drawn across, so that two beside each other are told apart, and so that
 * they stand clear of a Boundary piece on a Boundary of their Tile.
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

/** A Boundary by the line it lies on: `north` ones run west to east at z = `line`, `west` ones north to south at x = `line`. */
interface BoundaryPlace {
  readonly runs: 'north' | 'west';
  /** The index of the Boundary's line: a row for `north`, a column for `west`; the last one is the far rim. */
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
  // A Tile at the rim is outdoors when a Boundary of it on the rim holds none of the four.
  for (const tile of allTiles(map)) {
    for (const direction of directions) {
      if (
        neighbourTile(map, tile, direction) === null &&
        !hidesFloor(boundaryPieceAt(map, tile, direction))
      ) {
        reach(tile);
      }
    }
  }
  // The queue grows while it is walked, so that each Tile reached is stepped from in its turn.
  for (const tile of queue) {
    for (const direction of directions) {
      const neighbour = neighbourTile(map, tile, direction);
      if (neighbour !== null && !hidesFloor(boundaryPieceAt(map, tile, direction))) {
        reach(neighbour);
      }
    }
  }
  return outdoors.map((value) => !value);
}

function pieceOn(map: CombatMap, place: BoundaryPlace): PieceKind | null {
  if (place.runs === 'north') {
    return place.line < map.height
      ? boundaryPieceAt(map, { x: place.along, y: place.line }, 'north')
      : boundaryPieceAt(map, { x: place.along, y: map.height - 1 }, 'south');
  }
  return place.line < map.width
    ? boundaryPieceAt(map, { x: place.line, y: place.along }, 'west')
    : boundaryPieceAt(map, { x: map.width - 1, y: place.along }, 'east');
}

/**
 * CSIM2, Walls cut down: the Tile on the side of a Boundary away from the camera, or null when that side is the rim
 * or the camera looks along the Boundary.
 */
function tileAwayFromCamera(map: CombatMap, place: BoundaryPlace, view: ViewDirection): TilePosition | null {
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
  place: BoundaryPlace,
  piece: PieceKind,
  view: ViewDirection,
): boolean {
  if (!hidesFloor(piece)) {
    return false;
  }
  const away = tileAwayFromCamera(map, place, view);
  return away !== null && indoors[index(map, away)] === true;
}

/** One part of a Boundary piece, along its Boundary from `from` to `to` and from `bottom` to `top` above the floor. */
interface Part {
  readonly colour: PieceKindId;
  readonly from: number;
  readonly to: number;
  readonly bottom: number;
  readonly top: number;
  /** Thinner than the Boundary piece, for the panel of a Door. */
  readonly thin?: boolean;
}

/**
 * The length of a Boundary piece along its Boundary: it stops half its thickness short of each end, where a corner
 * post stands, so that no two boxes share a face and corners close whatever meets at them.
 */
const START = BOUNDARY_THICKNESS / 2;
const END = TILE_SIZE_METRES - BOUNDARY_THICKNESS / 2;

/** How high a Boundary piece stands at its two ends, standing or cut down. */
function endHeight(piece: PieceKind, cutDown: boolean): number {
  if (piece.height === 'low') {
    return LOW_PIECE_HEIGHT_METRES;
  }
  return cutDown ? STUB_HEIGHT : WALL_HEIGHT;
}

/** The colour of a Boundary piece at its two ends: its own, and for a Door that of its posts, which are a Wall's. */
const endColour = (piece: PieceKind): PieceKindId =>
  piece.id === 'door' ? 'wall' : (piece.id as PieceKindId);

/** CSIM2, Drawing of the Pieces: the parts of one Boundary piece, standing or cut down. */
export function boundaryParts(piece: PieceKindId, cutDown: boolean): Part[] {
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
      return [whole('halfWall', 0, LOW_PIECE_HEIGHT_METRES)];
    case 'sandbags':
      return [];
  }
}

function boxOf(place: BoundaryPlace, part: Part): Box {
  const length = part.to - part.from;
  const middle = place.along + (part.from + part.to) / 2;
  const thickness = part.thin === true ? BOUNDARY_THICKNESS / 2 : BOUNDARY_THICKNESS;
  const height = part.top - part.bottom;
  const y = (part.bottom + part.top) / 2;
  return place.runs === 'north'
    ? { colour: part.colour, x: middle, y, z: place.line, sizeX: length, sizeY: height, sizeZ: thickness }
    : { colour: part.colour, x: place.line, y, z: middle, sizeX: thickness, sizeY: height, sizeZ: length };
}

function boundaryPlaces(map: CombatMap): BoundaryPlace[] {
  const places: BoundaryPlace[] = [];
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

/** The Boundaries that end at the corner of the grid in column `x` of row `z`, both counted from 0 at the north-west. */
function placesAtCorner(map: CombatMap, x: number, z: number): BoundaryPlace[] {
  const places: BoundaryPlace[] = [];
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

/**
 * CSIM2, Drawing of the Pieces and Walls cut down: every box of a Combat map's Pieces. With `cutWalls`, each Wall,
 * Wall with window, Door, and Doorway is cut down to a stub while the Tile on its side away from the camera is indoors.
 * Where Boundary pieces end, a corner post stands as high as the highest of them, in its colour; of two as high as
 * each other, in the colour of the kind that comes first in the table of Pieces.
 */
export function mapBoxes(map: CombatMap, options: { cutWalls: boolean; view: ViewDirection }): Box[] {
  const indoors = options.cutWalls ? indoorTiles(map) : [];
  const cutDownAt = (place: BoundaryPlace, piece: PieceKind): boolean =>
    options.cutWalls && isCutDown(map, indoors, place, piece, options.view);
  const boxes: Box[] = [];
  for (const place of boundaryPlaces(map)) {
    const piece = pieceOn(map, place);
    if (piece === null) {
      continue;
    }
    for (const part of boundaryParts(piece.id as PieceKindId, cutDownAt(place, piece))) {
      boxes.push(boxOf(place, part));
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
          sizeX: BOUNDARY_THICKNESS,
          sizeY: post.top,
          sizeZ: BOUNDARY_THICKNESS,
        });
      }
    }
  }
  for (const tile of allTiles(map)) {
    const object = tileObjectAt(map, tile);
    if (object !== null) {
      boxes.push({
        colour: object.id as PieceKindId,
        x: tile.x + TILE_SIZE_METRES / 2,
        y: LOW_PIECE_HEIGHT_METRES / 2,
        z: tile.y + TILE_SIZE_METRES / 2,
        sizeX: SANDBAGS_WIDTH,
        sizeY: LOW_PIECE_HEIGHT_METRES,
        sizeZ: SANDBAGS_WIDTH,
      });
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
 * Which of the four ways the camera looks across the Boundaries, as text, so that the scene builds its boxes again
 * only when a Piece may have changed between standing and cut down.
 */
export function viewQuarter(view: ViewDirection): string {
  return `${facing(view.x)},${facing(view.z)}`;
}
