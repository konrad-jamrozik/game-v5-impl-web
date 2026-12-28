/**
 * TAI, Estimated Hit chance: what the Tactical AI takes the Hit chance of a shot to be when it weighs a Tile, formed
 * from tables rather than from lines through the Voxels:
 *
 *     Estimated Hit chance = Round down(Open Hit chance × shown share × clear weapon)
 *
 * - The Open Hit chances, one table for each body of the Game build and each direction of the set, are the Hit chances
 *   of a shot at that body, turned toward the shooter, from a Weapon voxel in that direction level with its middle,
 *   with nothing else in the way, by the width of the Firing cone of the shot at the target. A table holds `OPEN_STEPS`
 *   widths for each doubling of the width, from `OPEN_LEAST` Voxels on, and a width between two of them reads the Hit
 *   chance between theirs, in proportion to how far its logarithm lies between theirs, rounded down. A table follows
 *   from the bodies of the Game build alone, so it is formed once, the first time it is read.
 * - The Cover table of a Tile gives, for each body and each of `COVER_DIRECTIONS` directions spread evenly round the
 *   Tile, the share of the Voxels of that body, turned toward that direction, that a level line from that direction
 *   reaches without first meeting a Voxel that stops a shot of a Piece beside the Tile, in hundredths. It follows from
 *   those Pieces alone, so each entry is formed the first time it is read, and one that is formed is kept for every
 *   ground in which the Pieces beside the Tile stand as they did, e.g. after a Voxel column breaks elsewhere. It also
 *   gives, for each direction, the cover heights: the heights at which a level line from over the middle of the Tile
 *   toward that direction meets a Voxel that stops a shot of a Piece beside the Tile. Only the heights at which a
 *   Weapon voxel stands are kept, as the stances of `LOOKING_STANCES` whose Weapon voxel stands at one, and the same of
 *   a Hip shot.
 * - The clear weapon is 1 where the Weapon voxel of the shooter stands at none of the cover heights of the Tile from
 *   which it looks, toward the direction from that Tile to the Tile of the target, and 0 otherwise. That of a Hip shot
 *   is lower, and it stays over the Tile of the shooter when they lean, so it is asked for by itself.
 *
 * A direction is measured from the centre of the Tile of the target toward the centre of the Tile from which the
 * shooter looks, and reads the nearest of the set. A body is one of the places of `POSTURES`, Kneeling or not and with
 * a Lean or none, on its Tile, where a Kneeling one kneels up as the Tile says.
 */
import { atan, atan2, cos, exp2, log2, pow, sin } from '../../../kernel/index.ts';
import {
  HIP_VOXELS,
  LOOKING_STANCES,
  TILE_VOXELS,
  WEAPON_VOXELS,
  bodyOf,
  bodyIndex,
  bodyShapeAt,
  directionStep,
  type Body,
  type Posture,
} from './bodies.ts';
import { hitChanceOf, sightOf, spreadRadius } from './fire.ts';
import { FACINGS, facingNearest, type Facing } from './geometry.ts';
import {
  POSTURES,
  bodyOn,
  crossesBoxes,
  handOn,
  hasSight,
  kneelsUpAt,
  tileAt,
  tilesIn,
  weaponOn,
  type Ground,
} from './ground.ts';
import { DIRECTIONS } from './map.ts';
import { COLUMN_WORDS } from './pieces.ts';
import { probeEnd, probeStart, probing } from './probes.ts';
import { withinRange } from './shots.ts';
import { columnAt, columnStands, placedOnEdge, placedOnTile, type PlacedPiece } from './voxels.ts';

/** How many widths an Open Hit chance table holds for each doubling of the width. */
export const OPEN_STEPS = 4;
/** The least width of an Open Hit chance table, in Voxels: a narrower Spread reads the Hit chance at it. */
const OPEN_LEAST = 0.25;
/** How many widths a table holds: from `OPEN_LEAST` to 2¹³ times that, i.e. 2,048 Voxels, beyond every Combat map. */
const OPEN_SIZE = 13 * OPEN_STEPS + 1;
/**
 * How far from the body the Weapon voxel of the Open Hit chances stands, in Voxels: so far that each line from it
 * meets the body nearly level, as a shot from far off does.
 */
const OPEN_DISTANCE = 3000;

/** How many directions spread evenly round a Tile a Cover table holds. */
export const COVER_DIRECTIONS = 32;

/** A Cover table entry that is not formed yet. */
const UNKNOWN = 255;
/** How many bodies, i.e. places of `POSTURES`, a Cover table holds for each direction. */
const BODIES = POSTURES.length;
/**
 * Where the cover heights of a Cover table row start, after its shown shares: for each direction, the bit `s` for the
 * stance at the place `s` of `LOOKING_STANCES` whose Weapon voxel stands at one of them, and the bit `HIPS + s` for the
 * one whose Weapon voxel of a Hip shot does.
 */
const HEIGHTS = COVER_DIRECTIONS * BODIES;
/** How many entries a Cover table row holds. */
const ROW = HEIGHTS + COVER_DIRECTIONS;

/** For each direction of the set: its Facing, as a place in `FACINGS`, and the level step of a line toward it. */
const DIRECTION_FACING = new Uint8Array(COVER_DIRECTIONS);
const DIRECTION_X = new Float64Array(COVER_DIRECTIONS);
const DIRECTION_Y = new Float64Array(COVER_DIRECTIONS);
for (let direction = 0; direction < COVER_DIRECTIONS; direction += 1) {
  const angle = (2 * Math.PI * direction) / COVER_DIRECTIONS;
  // Toward east and toward south.
  DIRECTION_X[direction] = cos(angle);
  DIRECTION_Y[direction] = sin(angle);
  DIRECTION_FACING[direction] = FACINGS.indexOf(
    facingNearest(Math.round(1e6 * cos(angle)), Math.round(1e6 * sin(angle))),
  );
}

/** The greatest number of columns or rows between two Tiles that `directionOf` reads from its table. */
const FAR = 127;
/** For `dx` columns and `dy` rows, at `(dy + FAR) × (2 × FAR + 1) + dx + FAR`: the nearest direction of the set. */
const DIRECTION_OF = new Uint8Array((2 * FAR + 1) * (2 * FAR + 1));
for (let dy = -FAR; dy <= FAR; dy += 1) {
  for (let dx = -FAR; dx <= FAR; dx += 1) {
    const turn = atan2(dy, dx) / (2 * Math.PI);
    DIRECTION_OF[(dy + FAR) * (2 * FAR + 1) + dx + FAR] =
      ((Math.round(turn * COVER_DIRECTIONS) % COVER_DIRECTIONS) + COVER_DIRECTIONS) % COVER_DIRECTIONS;
  }
}

/** The direction of the set nearest to the direction `dx` columns east and `dy` rows south. */
export function directionOf(dx: number, dy: number): number {
  if (Math.abs(dx) <= FAR && Math.abs(dy) <= FAR) {
    return DIRECTION_OF[(dy + FAR) * (2 * FAR + 1) + dx + FAR] as number;
  }
  const turn = atan2(dy, dx) / (2 * Math.PI);
  return ((Math.round(turn * COVER_DIRECTIONS) % COVER_DIRECTIONS) + COVER_DIRECTIONS) % COVER_DIRECTIONS;
}

/** Whether a body, a place in `POSTURES`, is Kneeling. */
const isKneeling = (posture: number): boolean => (POSTURES[posture] as (typeof POSTURES)[number]).kneeling;

/** The place of a stance among `LOOKING_STANCES`. */
const STANDING = LOOKING_STANCES.indexOf('standing');
const KNEELING = LOOKING_STANCES.indexOf('kneeling');
const KNEELING_UP = LOOKING_STANCES.indexOf('kneelingUp');
/** How many places after the bit of a stance in what `coveredStances` gives its bit for a Hip shot comes. */
const HIPS = LOOKING_STANCES.length;

/** TAI, Estimated Hit chance: the place of the first body of the one figure by whose bodies it is estimated. */
const FIRST_BODY = bodyIndex('standing', FACINGS[0] as Facing, null);

/**
 * The place among the bodies of the Game build of a body, a place in `POSTURES`, on a Tile on which a Kneeling one
 * kneels up or not, turned toward a direction of the set; see `bodyIndex`.
 */
function bodyAt(posture: number, kneelsUp: boolean, direction: number): number {
  const stance = isKneeling(posture) ? (kneelsUp ? KNEELING_UP : KNEELING) : STANDING;
  return (
    FIRST_BODY +
    (stance * FACINGS.length + (DIRECTION_FACING[direction] as number)) * (1 + DIRECTIONS.length) +
    (posture % (1 + DIRECTIONS.length))
  );
}

/** The Open Hit chance tables formed so far, by `COVER_DIRECTIONS × body + direction`. */
const openTables: (Uint16Array | undefined)[] = [];

/**
 * TAI, Estimated Hit chance, Open Hit chance: the table of one body of the Game build seen from a direction of the
 * set: at each place `i`, the Hit chance, in thousandths, of a shot at that body with a Spread whose width at the body
 * is `OPEN_LEAST × 2^(i / OPEN_STEPS)` Voxels. The body is turned toward the shooter, i.e. it has the Facing nearest to
 * the direction, and the Weapon voxel stands in that direction, level with the middle of its height, `OPEN_DISTANCE`
 * Voxels away, so that a body whose Facing lies off the direction shows as much of its side as it would.
 */
export function openTable(body: number, direction: number): Uint16Array {
  const key = body * COVER_DIRECTIONS + direction;
  const kept = openTables[key];
  if (kept !== undefined) {
    return kept;
  }
  const started = probing.on ? probeStart('tai.openTable') : 0;
  const shape = bodyShapeAt(body);
  const middle = TILE_VOXELS / 2;
  const placed: Body = { shape, x: shape.x0, y: shape.y0, midX: middle, midY: middle };
  const weapon = {
    x: middle + (DIRECTION_X[direction] as number) * OPEN_DISTANCE,
    y: middle + (DIRECTION_Y[direction] as number) * OPEN_DISTANCE,
    z: shape.top / 2,
  };
  const seen = sightOf(null, weapon, placed, []);
  const table = new Uint16Array(OPEN_SIZE);
  for (let place = 0; place < OPEN_SIZE; place += 1) {
    const width = OPEN_LEAST * exp2(place / OPEN_STEPS);
    table[place] = hitChanceOf(seen, (atan(width / OPEN_DISTANCE) * 180) / Math.PI);
  }
  openTables[key] = table;
  if (probing.on) {
    probeEnd('tai.openTable', started);
  }
  return table;
}

/**
 * TAI, Plans, Watched ground: the Open Hit chance table of a body, a place in `POSTURES`, in the open, turned toward the
 * shooter.
 */
export const tableInTheOpen = (posture: number): Uint16Array => openTable(bodyAt(posture, false, 0), 0);

/** How many of the ways to hold a body toward a direction `prepareTacticalCombats` has gone through. */
let prepared = 0;

/**
 * Forms up to `most` more of the Open Hit chance tables before a Tactical combat asks for them, and gives whether every
 * one is formed. There are 480, and each takes about 2 ms, so the Ticks in which the first decisions of the first
 * Tactical combat are made would otherwise each form several. It changes no result.
 */
export function prepareTacticalCombats(most: number): boolean {
  const ways = COVER_DIRECTIONS * BODIES * 2;
  for (let left = most; prepared < ways && left > 0; prepared += 1) {
    const direction = prepared % COVER_DIRECTIONS;
    const held = Math.floor(prepared / COVER_DIRECTIONS);
    const body = bodyAt(held % BODIES, held >= BODIES, direction);
    if (openTables[body * COVER_DIRECTIONS + direction] === undefined) {
      openTable(body, direction);
      left -= 1;
    }
  }
  return prepared >= ways;
}

/**
 * Where the width of a Spread at its target lies in an Open Hit chance table, apart from the length of the line: the
 * part of the place that the Spread gives, `OPEN_STEPS × log2(the radius of the Spread at a length of one Voxel)`,
 * to which `lengthPlace` adds the part of the length.
 */
export const spreadPlace = (spread: number): number => OPEN_STEPS * log2(spreadRadius(spread));

/** `lengthPlace` by the square of the distance between two Tiles in Tiles; NaN while not worked out. */
const lengthPlaces: number[] = [];

/**
 * The part of the place in an Open Hit chance table that the length of the straight line between the centres of two
 * Tiles `dx` columns and `dy` rows apart gives, with what `OPEN_LEAST` takes off.
 */
export const lengthPlace = (dx: number, dy: number): number => lengthPlaceOf(dx * dx + dy * dy);

/** What `lengthPlace` gives, by the square of the distance between two Tiles in Tiles. */
export function lengthPlaceOf(square: number): number {
  let place = lengthPlaces[square];
  if (place === undefined) {
    place = OPEN_STEPS * log2((TILE_VOXELS * Math.sqrt(square)) / OPEN_LEAST);
    lengthPlaces[square] = place;
  }
  return place;
}

/**
 * TAI, Estimated Hit chance, Open Hit chance: what a table gives at a place, in thousandths: the Hit chance between
 * those of the two places around it, in proportion, rounded down. A place before the first reads the first, and one
 * after the last reads the last.
 */
export function openChance(table: Uint16Array, place: number): number {
  if (!(place > 0)) {
    return table[0] as number;
  }
  if (place >= OPEN_SIZE - 1) {
    return table[OPEN_SIZE - 1] as number;
  }
  const at = Math.floor(place);
  const low = table[at] as number;
  return Math.floor(low + ((table[at + 1] as number) - low) * (place - at));
}

/**
 * How much more of a body that is seen in part a shot hits than its share, since what is seen of it lies close together.
 */
const PART = 0.9;
const PARTS = 101;
/**
 * The Hit chances at a part of a body by the one at the whole and the share, in thousandths; less than 0 while not
 * formed.
 */
const partChances = new Float32Array(1001 * PARTS).fill(-1);

/**
 * TAI, Estimated Hit chance: the Hit chance, in thousandths, at a body of which only a share is seen, in hundredths, by
 * the one at the whole of it. A shot goes toward the middle of what is seen: with a wide Spread it hits that in
 * proportion to its share, and with a narrow one, i.e. from close by or well aimed, nearly as surely as the whole body.
 * The table rounds what it keeps, and the first call for a place gives the rounded number too: otherwise a Tactical
 * combat would go another way when it is fought again.
 */
export function chanceAtPart(open: number, share: number): number {
  if (share >= 100 || open <= 0) {
    return share <= 0 ? 0 : open;
  }
  const place = Math.round(open) * PARTS + Math.max(0, Math.round(share));
  let chance = partChances[place] as number;
  if (chance < 0) {
    const misses = 1 - Math.min(999, Math.round(open)) / 1000;
    partChances[place] = 1000 * (1 - pow(misses, pow(Math.max(0, Math.round(share)) / 100, PART)));
    chance = partChances[place];
  }
  return chance;
}

/**
 * What the Cover tables of a ground hold: for each Tile, the shown share of each direction and body, and the cover
 * heights of each direction, or `UNKNOWN`.
 */
interface CoverTables {
  readonly rows: (Uint8Array | undefined)[];
  /**
   * For each Tile: the standing Voxels that stop a shot of the Pieces beside it; null for none, undefined while unknown.
   */
  readonly beside: (Beside | null | undefined)[];
}

/** The standing Voxels that stop a shot of the Pieces beside one Tile, as high as a body reaches. */
interface Beside {
  /** What tells these Voxels apart from those beside the same Tile in another ground. */
  readonly key: string;
  /** The rectangle of Voxel columns they stand in: from `minX` and `minY` up to, and not including, `maxX` and `maxY`. */
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  /**
   * For each Voxel column of the rectangle, by row and then by column: the bit `z` for such a Voxel at the height `z`.
   */
  readonly stops: Uint32Array;
}

const coverTables = new WeakMap<Ground, CoverTables>();

/** The Cover table rows of a Tile beside the same Pieces, by the Tile and those Pieces, kept across grounds. */
const rowsKept = new Map<string, Uint8Array>();
const ROWS_KEPT = 200_000;

/**
 * The row of every Tile beside which no Piece stops a shot as high as a body reaches: every body shows whole, and no
 * Weapon voxel stands at a cover height.
 */
const WHOLE = new Uint8Array(ROW).fill(100, 0, HEIGHTS).fill(0, HEIGHTS);

/** A number for each kind of Piece as the Game build forms it, so that a key tells two kinds of one name apart. */
const formNumbers = new WeakMap<object, number>();
let formsNumbered = 0;

/** The broken Voxel columns of a Piece, as a text, by the Piece. */
const brokenTexts = new WeakMap<PlacedPiece, string>();

/** What tells one Piece beside a Tile apart: its kind, where its frame lies, how it is turned, and what of it broke. */
function pieceKey(piece: PlacedPiece): string {
  let form = formNumbers.get(piece.form);
  if (form === undefined) {
    formsNumbered += 1;
    form = formsNumbered;
    formNumbers.set(piece.form, form);
  }
  let broken = '';
  if (piece.broken !== null) {
    const kept = brokenTexts.get(piece);
    if (kept === undefined) {
      const columns: number[] = [];
      piece.broken.forEach((gone, column) => {
        if (gone === 1) {
          columns.push(column);
        }
      });
      broken = columns.join('.');
      brokenTexts.set(piece, broken);
    } else {
      broken = kept;
    }
  }
  const turns = piece.object === null ? '' : String(piece.object.turns);
  return `${form}@${piece.minX},${piece.minY},${piece.maxX},${piece.maxY}/${turns}/${broken}`;
}

/** The low word of the Voxels of a Voxel column: those up to a height of 32, as high as every body reaches. */
const BODY_WORD = 0;

/**
 * TCOMBAT, Pieces: the Pieces beside a Tile, i.e. the Edge piece of each of its Edges and the Tile object of each Tile
 * that shares an Edge or a corner with it, and their standing Voxels that stop a shot as high as a body reaches; null
 * where none has such a Voxel.
 */
function besideOf(ground: Ground, tile: number): Beside | null {
  const { width } = ground;
  const x = tile % width;
  const y = (tile - x) / width;
  const fire = ground.fire;
  const pieces: PlacedPiece[] = [];
  const own = placedOnTile(fire, x, y);
  const add = (piece: PlacedPiece | null): void => {
    if (piece !== null && piece !== own && !pieces.includes(piece)) {
      pieces.push(piece);
    }
  };
  add(placedOnEdge(fire, { line: 'north', x, y }));
  add(placedOnEdge(fire, { line: 'north', x, y: y + 1 }));
  add(placedOnEdge(fire, { line: 'west', x, y }));
  add(placedOnEdge(fire, { line: 'west', x: x + 1, y }));
  for (let row = y - 1; row <= y + 1; row += 1) {
    for (let column = x - 1; column <= x + 1; column += 1) {
      add(placedOnTile(fire, column, row));
    }
  }
  if (pieces.length === 0) {
    return null;
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const piece of pieces) {
    minX = Math.min(minX, piece.minX);
    minY = Math.min(minY, piece.minY);
    maxX = Math.max(maxX, piece.maxX);
    maxY = Math.max(maxY, piece.maxY);
  }
  const columns = maxX - minX;
  const stops = new Uint32Array(columns * (maxY - minY));
  let any = false;
  for (const piece of pieces) {
    const words = piece.form.stops;
    for (let py = piece.minY; py < piece.maxY; py += 1) {
      for (let px = piece.minX; px < piece.maxX; px += 1) {
        const column = columnAt(piece, px, py);
        if (column < 0 || !columnStands(piece, column)) {
          continue;
        }
        const bits = words[column * COLUMN_WORDS + BODY_WORD] as number;
        if (bits !== 0) {
          const at = (py - minY) * columns + (px - minX);
          stops[at] = ((stops[at] as number) | bits) >>> 0;
          any = true;
        }
      }
    }
  }
  if (!any) {
    return null;
  }
  return {
    key: `${width}:${tile}|${pieces.map(pieceKey).sort().join(';')}`,
    minX,
    minY,
    maxX,
    maxY,
    stops,
  };
}

handOn((from, to, { boxes }) => {
  const tables = coverTables.get(from);
  if (tables !== undefined) {
    coverTables.delete(from);
    for (const tile of tilesIn(to, boxes)) {
      tables.rows[tile] = undefined;
      tables.beside[tile] = undefined;
    }
    coverTables.set(to, tables);
  }
});

/** The Cover tables of a ground. */
function coverTablesOf(ground: Ground): CoverTables {
  let tables = coverTables.get(ground);
  if (tables === undefined) {
    tables = { rows: [], beside: [] };
    coverTables.set(ground, tables);
  }
  return tables;
}

/**
 * The Cover table row of a Tile: for each direction of the set and each body, at `BODIES × direction + body`, the
 * shown share, and for each direction, at `HEIGHTS + direction`, the stances whose Weapon voxel stands at a cover
 * height.
 */
function coverRow(ground: Ground, tables: CoverTables, tile: number): Uint8Array {
  const kept = tables.rows[tile];
  if (kept !== undefined) {
    return kept;
  }
  let beside = tables.beside[tile];
  if (beside === undefined) {
    beside = besideOf(ground, tile);
    tables.beside[tile] = beside;
  }
  let row: Uint8Array = WHOLE;
  if (beside !== null) {
    const shared = rowsKept.get(beside.key);
    if (shared === undefined) {
      if (rowsKept.size >= ROWS_KEPT) {
        rowsKept.clear();
      }
      row = new Uint8Array(ROW).fill(UNKNOWN);
      rowsKept.set(beside.key, row);
    } else {
      row = shared;
    }
  }
  tables.rows[tile] = row;
  return row;
}

/**
 * The Voxels that a level line from a direction stops before it reaches the Voxel column at (`x`, `y`): those of the
 * Voxel columns of `beside` that it passes over on its way, as bits by their heights. The line is walked from that
 * Voxel column toward the direction, column by column, until it leaves the rectangle of `beside`.
 */
function stoppedOn(beside: Beside, x: number, y: number, direction: number): number {
  const { minX, minY, maxX, maxY, stops } = beside;
  const dx = DIRECTION_X[direction] as number;
  const dy = DIRECTION_Y[direction] as number;
  const stepX = dx > 1e-12 ? 1 : dx < -1e-12 ? -1 : 0;
  const stepY = dy > 1e-12 ? 1 : dy < -1e-12 ? -1 : 0;
  const deltaX = stepX === 0 ? Infinity : 1 / Math.abs(dx);
  const deltaY = stepY === 0 ? Infinity : 1 / Math.abs(dy);
  let nextX = deltaX / 2;
  let nextY = deltaY / 2;
  let cx = x;
  let cy = y;
  let stopped = 0;
  const columns = maxX - minX;
  for (;;) {
    if (nextX <= nextY) {
      cx += stepX;
      nextX += deltaX;
    } else {
      cy += stepY;
      nextY += deltaY;
    }
    if (
      (stepX > 0 ? cx >= maxX : stepX < 0 ? cx < minX : cx < minX || cx >= maxX) ||
      (stepY > 0 ? cy >= maxY : stepY < 0 ? cy < minY : cy < minY || cy >= maxY)
    ) {
      return stopped;
    }
    if (cx >= minX && cx < maxX && cy >= minY && cy < maxY) {
      stopped |= stops[(cy - minY) * columns + (cx - minX)] as number;
    }
  }
}

/** How many bits of a word are set. */
function bitsOf(word: number): number {
  let bits = word - ((word >>> 1) & 0x55555555);
  bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
  return (((bits + (bits >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/**
 * Forms the Cover table entry of a Tile for a direction and a body: the share of the Voxels of that body, turned
 * toward the direction, that a level line from the direction reaches without first meeting a Voxel that stops a shot
 * of a Piece beside the Tile, Round down to hundredths.
 */
function shareOf(ground: Ground, beside: Beside, tile: number, direction: number, posture: number): number {
  const position = tileAt(ground, tile);
  const facing = FACINGS[DIRECTION_FACING[direction] as number] as Facing;
  const body = bodyOf(
    position,
    POSTURES[posture] as (typeof POSTURES)[number],
    facing,
    kneelsUpAt(ground, position),
  );
  const { shape } = body;
  let all = 0;
  let shown = 0;
  for (let place = 0; place < shape.masks.length; place += 1) {
    const mask = shape.masks[place] as number;
    if (mask === 0) {
      continue;
    }
    const x = body.x + (place % shape.width);
    const y = body.y + Math.floor(place / shape.width);
    all += bitsOf(mask);
    shown += bitsOf(mask & ~stoppedOn(beside, x, y, direction));
  }
  return all === 0 ? 0 : Math.floor((100 * shown) / all);
}

/**
 * TAI, Estimated Hit chance, Cover table: the shown share, in hundredths, that the Cover table of a Tile gives for a
 * body, a place in `POSTURES`, and a direction of the set.
 */
export function shownShare(ground: Ground, tile: number, direction: number, posture: number): number {
  const tables = coverTablesOf(ground);
  const row = coverRow(ground, tables, tile);
  const place = direction * BODIES + posture;
  let share = row[place] as number;
  if (share === UNKNOWN) {
    const started = probing.on ? probeStart('tai.coverTable') : 0;
    share = shareOf(ground, tables.beside[tile] as Beside, tile, direction, posture);
    row[place] = share;
    if (probing.on) {
      probeEnd('tai.coverTable', started);
    }
  }
  return share;
}

/** The middle of a Tile, in Voxels from its north and west rims: the middle of its 8th Voxel column of 15. */
const MIDDLE = (TILE_VOXELS - 1) / 2;

/**
 * TAI, Estimated Hit chance, Cover table: the stances whose Weapon voxel stands at one of the cover heights that the
 * Cover table of a Tile gives for a direction of the set, i.e. at which a level line from over the middle of the Tile
 * toward that direction meets a Voxel that stops a shot of a Piece beside the Tile: the bit `s` for the stance at the
 * place `s` of `LOOKING_STANCES`, and the bit `HIPS + s` for its Weapon voxel of a Hip shot.
 */
export function coveredStances(ground: Ground, tile: number, direction: number): number {
  const tables = coverTablesOf(ground);
  const row = coverRow(ground, tables, tile);
  const place = HEIGHTS + direction;
  let covered = row[place] as number;
  if (covered === UNKNOWN) {
    const started = probing.on ? probeStart('tai.coverTable') : 0;
    const { width } = ground;
    const x = tile % width;
    const y = (tile - x) / width;
    const met = stoppedOn(
      tables.beside[tile] as Beside,
      x * TILE_VOXELS + MIDDLE,
      y * TILE_VOXELS + MIDDLE,
      direction,
    );
    covered = 0;
    LOOKING_STANCES.forEach((name, at) => {
      // The Weapon voxel that is the nth from the ground stands at the height n − 1.
      covered |= ((met >>> (WEAPON_VOXELS[name] - 1)) & 1) << at;
      covered |= ((met >>> (HIP_VOXELS[name] - 1)) & 1) << (HIPS + at);
    });
    row[place] = covered;
    if (probing.on) {
      probeEnd('tai.coverTable', started);
    }
  }
  return covered;
}

/** Of what `coveredFor` gives: that the Weapon voxel is covered, and that the one of a Hip shot is. */
const WEAPON_COVERED = 1;
const HIP_COVERED = 1 << HIPS;

/**
 * TAI, Estimated Hit chance, Clear weapon: whether the Weapon voxel of a Combatant on the Tile `own` with a body stands
 * at a cover height of the Tile `tile` toward a direction, and whether that of a Hip shot does, as the sum of
 * `WEAPON_COVERED` and `HIP_COVERED`.
 */
function coveredFor(ground: Ground, tile: number, direction: number, own: number, posture: number): number {
  const covered = coveredStances(ground, tile, direction);
  if (covered === 0) {
    return 0;
  }
  const bitsOfStance = (stance: number): number => (covered >> stance) & (WEAPON_COVERED | HIP_COVERED);
  if (!isKneeling(posture)) {
    return bitsOfStance(STANDING);
  }
  const kneeling = bitsOfStance(KNEELING);
  const up = bitsOfStance(KNEELING_UP);
  // Whether it kneels up on its Tile is asked only where that decides it.
  return kneeling === up || !kneelsUpAt(ground, tileAt(ground, own)) ? kneeling : up;
}

/** How far one Tile toward a Lean lies, in columns and rows, by the place of the body in `POSTURES`; 0 for no Lean. */
const LEAN_X = POSTURES.map((posture) => (posture.lean === null ? 0 : directionStep(posture.lean).x));
const LEAN_Y = POSTURES.map((posture) => (posture.lean === null ? 0 : directionStep(posture.lean).y));

/**
 * What an Estimated Hit chance of a shooter at a target reads: the Open Hit chance table, and the shown share times
 * the clear weapon.
 */
export interface Estimate {
  /** The Open Hit chance table of the body of the target, turned toward the shooter. */
  readonly table: Uint16Array;
  /** The part of the place in that table that the length of the line gives; see `lengthPlace`. */
  readonly length: number;
  /**
   * The shown share times the clear weapon, in hundredths: 0 where no Tile from which the shooter looks sees the
   * target, and where the Weapon voxel of the shooter stands at a cover height of the Tile from which it looks.
   */
  readonly shown: number;
  /** The same for a Hip shot: 0 also where the Weapon voxel of a Hip shot stands at a cover height of its own Tile. */
  readonly hipShown: number;
}

/** What `estimateOf` hands back, filled anew by each call, so that weighing a Tile makes no object. */
const estimate: { table: Uint16Array; length: number; shown: number; hipShown: number } = {
  table: new Uint16Array(OPEN_SIZE),
  length: 0,
  shown: 0,
  hipShown: 0,
};

/**
 * TAI, Estimated Hit chance: what the Estimated Hit chances of a shooter on the Tile `from` with the body
 * `fromPosture` at a target on the Tile `to` with the body `toPosture` read, each body a place in `POSTURES`. The
 * shown share is 0 where no Tile from which the shooter looks, i.e. the Tile it stands on and the Tile toward which
 * its Lean goes, would have in sight the Tile of the target or the Tile toward which the Lean of the target goes. The
 * direction is that from the Tile of the target to the Tile from which the shooter looks, i.e. the Tile toward which
 * its Lean goes, or its own Tile where it has no Lean. The clear weapon is 0, and so is what is handed back as the
 * shown share, where the Weapon voxel of the shooter stands at a cover height of the Tile from which it looks, toward
 * the opposite direction, i.e. that from that Tile to the Tile of the target. A shooter who leans bends at the waist, so
 * for a Hip shot both are asked from the Tile they stand on. `range` is the Sight range of the shooter.
 *
 * Whether one Tile would have another in sight is asked from `fixed`'s side first, i.e. from the Tile of the shooter
 * where `fixed` is `shooter` and from that of the target otherwise, so that the rows of sight a ground keeps are
 * those of the few Tiles that stay put while a decision weighs many.
 */
export function estimateOf(
  ground: Ground,
  from: number,
  fromPosture: number,
  to: number,
  toPosture: number,
  fixed: 'shooter' | 'target',
  range: number,
): Estimate {
  const { width } = ground;
  const fromX = from % width;
  const fromY = (from - fromX) / width;
  const toX = to % width;
  const toY = (to - toX) / width;
  const fromLeanX = LEAN_X[fromPosture] as number;
  const fromLeanY = LEAN_Y[fromPosture] as number;
  const toLeanX = LEAN_X[toPosture] as number;
  const toLeanY = LEAN_Y[toPosture] as number;
  const looks = fromLeanX !== 0 || fromLeanY !== 0;
  const leans = toLeanX !== 0 || toLeanY !== 0;
  const lookFrom = from + fromLeanY * width + fromLeanX;
  const leanTo = to + toLeanY * width + toLeanX;
  estimate.length = lengthPlace(toX - fromX, toY - fromY);
  estimate.shown = 0;
  estimate.hipShown = 0;
  let dx = fromX + fromLeanX - toX;
  let dy = fromY + fromLeanY - toY;
  let looksFrom = lookFrom;
  if (dx === 0 && dy === 0) {
    // A shooter that leans over the Tile of its target looks at it from where it stands.
    dx = fromX - toX;
    dy = fromY - toY;
    looksFrom = from;
  }
  // Clear weapon: the Weapon voxel of the shooter, with a Lean or none, against the cover heights of the Tile from
  // which it looks, toward the target.
  const covered = coveredFor(ground, looksFrom, directionOf(-dx, -dy), from, fromPosture);
  if ((covered & WEAPON_COVERED) !== 0) {
    return estimate;
  }
  const sees = (a: number, b: number): boolean =>
    fixed === 'shooter' ? hasSight(ground, a, b, range) : hasSight(ground, b, a, range);
  const fromHere = sees(from, to) || (leans && sees(from, leanTo));
  if (!fromHere && !(looks && (sees(lookFrom, to) || (leans && sees(lookFrom, leanTo))))) {
    return estimate;
  }
  const direction = directionOf(dx, dy);
  estimate.shown = shownShare(ground, to, direction, toPosture);
  const hips =
    looksFrom === from
      ? covered
      : coveredFor(ground, from, directionOf(toX - fromX, toY - fromY), from, fromPosture);
  estimate.hipShown = fromHere && (hips & HIP_COVERED) === 0 ? estimate.shown : 0;
  const kneelsUp = isKneeling(toPosture) && kneelsUpAt(ground, { x: toX, y: toY });
  estimate.table = openTable(bodyAt(toPosture, kneelsUp, direction), direction);
  return estimate;
}

/** Along how many upright slices of a body `seenEstimateOf` looks: fewer than a shot, since it looks at so many. */
const LOOK_SLICES = 8;
/** What was seen on a ground and on those it was worked out from. */
interface Looks {
  /**
   * For the Tiles and the bodies of a shooter and a target: the share that it sees, in hundredths, and `SHARES` times
   * how many rectangles `changes` had when that was last known to hold.
   */
  readonly shares: Map<number, number>;
  /**
   * The rectangles of Tiles, as `GroundChange` gives them, that a Piece which stands otherwise since may hide or show
   * something behind, each `ASIDE` Tiles wider to every side: no line of a look lies further from the middles of its
   * two Tiles, even with a Lean at both ends.
   */
  readonly changes: number[];
}
const SHARES = 128;
const ASIDE = 2;
/** By which `seenShare` names the body of one that lies low: the place after those of `POSTURES`. */
export const LYING_LOW = BODIES;
const LOW: Posture = { kneeling: true, lean: null, low: true };
const looksKept = new WeakMap<Ground, Looks>();
const LOOKS_KEPT = 200_000;
/** After how many changes looking again takes no longer than asking whether a look still holds. */
const CHANGES_ASKED = 64;

handOn((from, to, { boxes }) => {
  const looks = looksKept.get(from);
  if (looks !== undefined) {
    looksKept.delete(from);
    boxes.forEach((edge, at) => {
      looks.changes.push(at % 4 < 2 ? edge - ASIDE : edge + ASIDE);
    });
    looksKept.set(to, looks);
  }
});

/**
 * TAI, How a Combatant does their Job: the share of the body of a target, in hundredths, that a shooter really sees from
 * their Weapon voxel, or with `fromHip` from that of a Hip shot, past every Piece between them, each turned to the other
 * and nobody in the way. The body of the target is a place in `POSTURES`, or `LYING_LOW`.
 */
export function seenShare(
  ground: Ground,
  from: number,
  fromPosture: number,
  to: number,
  toPosture: number,
  fromHip = false,
): number {
  const { width, size } = ground;
  const fromX = from % width;
  const fromY = (from - fromX) / width;
  const toX = to % width;
  const toY = (to - toX) / width;
  let looks = looksKept.get(ground);
  if (looks === undefined || looks.shares.size >= LOOKS_KEPT) {
    looks = { shares: new Map(), changes: [] };
    looksKept.set(ground, looks);
  }
  const { shares, changes } = looks;
  const changed = changes.length / 4;
  const key =
    (((from * BODIES + fromPosture) * size + to) * (BODIES + 1) + toPosture) * 2 + (fromHip ? 1 : 0);
  const kept = shares.get(key);
  if (kept !== undefined) {
    const held = Math.floor(kept / SHARES);
    if (held === changed) {
      return kept % SHARES;
    }
    if (changed - held <= CHANGES_ASKED && !crossesBoxes(changes, fromX, fromY, toX, toY, held)) {
      shares.set(key, changed * SHARES + (kept % SHARES));
      return kept % SHARES;
    }
  }
  const { share } = sightOf(
    ground.fire,
    weaponOn(
      ground,
      { x: fromX, y: fromY },
      POSTURES[fromPosture] as Posture,
      facingNearest(toX - fromX, toY - fromY),
      fromHip,
    ),
    bodyOn(
      ground,
      { x: toX, y: toY },
      toPosture === LYING_LOW ? LOW : (POSTURES[toPosture] as Posture),
      facingNearest(fromX - toX, fromY - toY),
    ),
    [],
    undefined,
    LOOK_SLICES,
  );
  const shown = Math.round(100 * share);
  shares.set(key, changed * SHARES + shown);
  return shown;
}

/**
 * TAI, How a Combatant does their Job: what `estimateOf` gives, but with the share of the body of the target that
 * the shooter really sees from their Weapon voxel, past every Piece between them, each turned to the other and nobody in
 * the way. It takes far longer than an estimate, so it is for the few places that are weighed last, and it is asked
 * only where one of the Tiles on or toward which the two hold themselves would have the other in sight. What they see
 * for a Hip shot is asked only of a shooter who `hasHipShot`.
 */
export function seenEstimateOf(
  ground: Ground,
  from: number,
  fromPosture: number,
  to: number,
  toPosture: number,
  fixed: 'shooter' | 'target',
  range: number,
  hasHipShot: boolean,
): Estimate {
  const { width } = ground;
  const fromX = from % width;
  const fromY = (from - fromX) / width;
  const toX = to % width;
  const toY = (to - toX) / width;
  estimate.length = lengthPlace(toX - fromX, toY - fromY);
  estimate.shown = 0;
  estimate.hipShown = 0;
  if (from === to || !withinRange(toX - fromX, toY - fromY, range)) {
    return estimate;
  }
  const lookFrom = from + (LEAN_Y[fromPosture] as number) * width + (LEAN_X[fromPosture] as number);
  const leanTo = to + (LEAN_Y[toPosture] as number) * width + (LEAN_X[toPosture] as number);
  const sees = (a: number, b: number): boolean =>
    fixed === 'shooter' ? hasSight(ground, a, b, range) : hasSight(ground, b, a, range);
  if (
    !sees(from, to) &&
    !(leanTo !== to && sees(from, leanTo)) &&
    !(lookFrom !== from && (sees(lookFrom, to) || (leanTo !== to && sees(lookFrom, leanTo))))
  ) {
    return estimate;
  }
  const shown = seenShare(ground, from, fromPosture, to, toPosture);
  estimate.shown = shown;
  if (shown > 0) {
    // Where its own cover is in the way of a Hip shot, nothing is left to look at from there.
    const toward = directionOf(toX - fromX, toY - fromY);
    if (hasHipShot && (coveredFor(ground, from, toward, from, fromPosture) & HIP_COVERED) === 0) {
      estimate.hipShown = seenShare(ground, from, fromPosture, to, toPosture, true);
    }
    const direction = directionOf(fromX - toX, fromY - toY);
    const kneelsUp = isKneeling(toPosture) && kneelsUpAt(ground, { x: toX, y: toY });
    estimate.table = openTable(bodyAt(toPosture, kneelsUp, direction), direction);
  }
  return estimate;
}
