/**
 * CSIM, Demolition simulator, Rail weapons: how the holes that the rail weapons shot into the Pieces look in the textured
 * look and in the look of mono colours. The shapes of the Pieces stay the ones of `map-look.ts`: two pictures of numbers
 * tell the graphics hardware which Voxels of each Piece with holes are gone, so that nothing of it is drawn there, and the
 * sides of the Voxels that stand around a hole are drawn as small squares. Nothing here reads a browser.
 */
import { crownMaterialsOf, type MapShown } from './map-model.ts';
import { lookLayers, type LookGeometry } from './map-look.ts';
import { thinIn, type HoledPiece } from './voxel-holes.ts';

/** The picture with a bit for each Voxel is this many numbers wide. */
export const HOLE_BITS_ACROSS = 1024;
/** The picture of the Pieces has so many points for each Piece, of 4 numbers each, and is this many Pieces wide. */
export const HOLED_POINTS = 2;
export const HOLED_ACROSS = 512;
/** Each side of a Voxel is told by 4 numbers: where the Voxel is, and `side + 6 × crown + 12 × layer`. */
export const SIDE_NUMBERS = 4;

/** What the graphics hardware reads of the Pieces with holes. */
interface HolePictures {
  /**
   * For each Piece with holes, one after another, a bit for each Voxel it has as a whole, and then one for each that
   * stands: 32 heights in each number, `words` of them for each Voxel column.
   */
  readonly bits: Uint32Array<ArrayBuffer>;
  /** For each Piece by its number: where its bits start, `words`, and its box: its corner and its size, in Voxels. */
  readonly pieces: Int32Array<ArrayBuffer>;
  /** The sides of the Voxels around the holes, and how many of them there are. */
  readonly sides: Float32Array;
  readonly count: number;
}

/** The numbers of the Pieces on a Combat map by where they stand: as the Combat map has them, and as an Open Door. */
const numbersKept = new WeakMap<LookGeometry, ReadonlyMap<string, readonly [number, number]>>();

function numbersOf(geometry: LookGeometry): ReadonlyMap<string, readonly [number, number]> {
  let numbers = numbersKept.get(geometry);
  if (numbers === undefined) {
    numbers = new Map([
      ...geometry.edges.map(
        ({ edge, id, openedId }) => [`${edge.line}${edge.x},${edge.y}`, [id, openedId]] as const,
      ),
      ...geometry.objects.map(({ object, id }) => [`t${object.x},${object.y}`, [id, id]] as const),
    ]);
    numbersKept.set(geometry, numbers);
  }
  return numbers;
}

/** The number of a Piece with holes as the shapes of the Combat map name it: a Door has another one once it is open. */
function numberOf(shown: MapShown, geometry: LookGeometry, piece: HoledPiece): number {
  const [closed, opened] = numbersOf(geometry).get(piece.key) ?? [0, 0];
  const edge = 'edge' in piece.where ? piece.where.edge : null;
  return edge !== null &&
    shown.openDoors.some((door) => door.line === edge.line && door.x === edge.x && door.y === edge.y)
    ? opened
    : closed;
}

/** What follows from a Piece with holes alone, made once for it: most of them stay as they are from shot to shot. */
interface OfPiece {
  readonly bits: Uint32Array;
  readonly sides: Float32Array;
}
const made = new WeakMap<HoledPiece, OfPiece>();

/** Toward east, west, up, down, south, and north: how far the place of the Voxel there is from that of this one. */
const SIDES = 6;

function ofPiece(shown: MapShown, piece: HoledPiece): OfPiece {
  const had = made.get(piece);
  if (had !== undefined) {
    return had;
  }
  const { shape, stands } = piece;
  const { east, south, high, of } = shape;
  const area = east * south;
  const words = Math.ceil(high / 32);
  const bits = new Uint32Array(2 * area * words);
  const layers = lookLayers(shown.pieces);
  const crowns = crownMaterialsOf(shown.pieces, piece.kind, piece.variant);
  const code = shape.materials.map(({ id, glass, seeThrough }) =>
    // What is seen through has no inside.
    glass || seeThrough ? -1 : 6 * (crowns.has(id) ? 1 : 0) + 12 * layers.layerOf(id, false),
  );
  const sides: number[] = [];
  const steps = [1, -1, area, -area, east, -east];
  for (let place = 0; place < of.length; place += 1) {
    if (of[place] === 0) {
      continue;
    }
    const y = (place / area) | 0;
    const cell = place - y * area;
    const word = cell * words + (y >> 5);
    const bit = 1 << (y & 31);
    bits[word] = (bits[word] as number) | bit;
    if (stands[place] !== 1) {
      continue;
    }
    bits[area * words + word] = (bits[area * words + word] as number) | bit;
    const look = code[(of[place] as number) - 1] as number;
    if (look < 0) {
      continue;
    }
    const x = cell % east;
    for (let side = 0; side < SIDES; side += 1) {
      const isRim =
        side === 0
          ? x + 1 === east
          : side === 1
            ? x === 0
            : side === 2
              ? y + 1 === high
              : side === 3
                ? y === 0
                : side === 4
                  ? cell + east >= area
                  : cell < east;
      const beside = place + (steps[side] as number);
      if (!isRim && of[beside] !== 0 && stands[beside] !== 1) {
        sides.push(x + piece.x, y, ((cell / east) | 0) + piece.z, side + look);
      }
    }
  }
  // What is too thin for a Voxel is drawn for as long as the Voxel stands with which it goes.
  const thin = thinIn(shape);
  for (let pair = 0; pair < thin.length; pair += 2) {
    const place = thin[pair] as number;
    const y = (place / area) | 0;
    const word = (place - y * area) * words + (y >> 5);
    const bit = 1 << (y & 31);
    bits[word] = (bits[word] as number) | bit;
    if (stands[thin[pair + 1] as number] === 1) {
      bits[area * words + word] = (bits[area * words + word] as number) | bit;
    }
  }
  const all = { bits, sides: new Float32Array(sides) };
  made.set(piece, all);
  return all;
}

/**
 * The pictures of the holes of what is shown. `topOf` says how high a Piece is drawn, in Voxels, by its number, e.g. while
 * walls are cut down.
 */
export function holePictures(
  shown: MapShown,
  geometry: LookGeometry,
  topOf: (piece: number) => number,
): HolePictures {
  const holed = [...(shown.holes?.pieces.values() ?? [])].filter(({ left }) => left > 0);
  const parts = holed.map((piece) => ({
    piece,
    number: numberOf(shown, geometry, piece),
    of: ofPiece(shown, piece),
  }));
  const wordCount = parts.reduce((sum, { of }) => sum + of.bits.length, 0);
  const rows = Math.max(1, 2 ** Math.ceil(Math.log2(Math.max(1, wordCount / HOLE_BITS_ACROSS))));
  const bits = new Uint32Array(HOLE_BITS_ACROSS * rows);
  const pieces = new Int32Array(
    Math.max(1, Math.ceil(geometry.pieces / HOLED_ACROSS)) * HOLED_ACROSS * HOLED_POINTS * 4,
  );
  const sides = new Float32Array(parts.reduce((sum, { of }) => sum + of.sides.length, 0));
  let word = 0;
  let count = 0;
  for (const { piece, number, of } of parts) {
    const { shape, x, z } = piece;
    bits.set(of.bits, word);
    pieces.set(
      [word, Math.ceil(shape.high / 32), x, z, shape.east, shape.high, shape.south, 0],
      number * HOLED_POINTS * 4,
    );
    word += of.bits.length;
    const top = topOf(number);
    if (top >= shape.high) {
      sides.set(of.sides, count * SIDE_NUMBERS);
      count += of.sides.length / SIDE_NUMBERS;
      continue;
    }
    for (let side = 0; side < of.sides.length; side += SIDE_NUMBERS) {
      if ((of.sides[side + 1] as number) < top) {
        sides.set(of.sides.subarray(side, side + SIDE_NUMBERS), count * SIDE_NUMBERS);
        count += 1;
      }
    }
  }
  return { bits, pieces, sides, count };
}
