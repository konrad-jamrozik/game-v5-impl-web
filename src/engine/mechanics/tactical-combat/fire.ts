/**
 * TCOMBAT, Line of fire, and What a shot hits: what a shooter sees of a body from its Weapon voxel, the Aim point, the
 * Hit chance, and where a shot ends. Everything is measured in Voxels, as `bodies.ts` places them, and what stops a
 * line is read Voxel by Voxel: the standing Voxels of the Pieces whose PieceMaterial has `stops_shots`, as `voxels.ts`
 * holds them, and the Voxels of the bodies.
 *
 * A shooter looks from the middle of its Weapon voxel, and every direction it looks or shoots in is a point of a
 * plane: the plane that stands upright one Voxel in front of the Weapon voxel, square to the level direction toward
 * the middle of the body it looks at. A point of that plane is how far the direction goes sideways, `a`, and upward,
 * `b`, for each Voxel it goes forward, so a line from the Weapon voxel is `weapon + s × (forward + a × right + b × up)`.
 * An angle is measured in that plane as its tangent, i.e. the plane is treated as flat: a Spread is a small angle, so
 * a shot that may stray by a Spread lies in the disc of the radius tan(Spread) around its Aim point.
 *
 * What a shooter sees of a body is worked out on a raster of lines: the part of the plane that the body spans is cut
 * into narrow upright slices, and each slice into 32 slopes. All the lines of one slice run over the same Voxel
 * columns, seen from above, so each Voxel column on the way is met once for the whole slice: a run of Voxels in it
 * stops the slopes that pass through it.
 */
import { asin, cos, hypot, sin, tan } from '../../../kernel/index.ts';
import { bodyHolds, bodyVoxels, holdsWeapon, type Body, type VoxelPoint } from './bodies.ts';
import type { EdgePosition, TilePosition } from './map.ts';
import { TILE_VOXELS } from './pieces.ts';
import { probeCount, probeEnd, probeStart, probing } from './probes.ts';
import type { SpreadOfShot } from './shots.ts';
import { gridOf, pieceHolding, type TileGrid, type VoxelGround } from './voxels.ts';

/** In how many upright slices what a shooter sees of a body is worked out. */
export const SLICES = 32;

/** Into how many slopes each slice is cut: the bits of one machine word. */
const SLOPES = 32;

/** Every slope of a slice, as bits. */
const ALL_SLOPES = -1;

/** At how many places across a disc the part of it that a body fills is measured. */
const SAMPLES = 48;

/** The widest angle, in degrees, a Spread is taken to be when its disc is formed. */
const WIDEST_SPREAD = 89;

/** How far past the start of a stretch of a line the place is taken at which the line is over a Voxel column. */
const NUDGE = 1e-9;

/** The least distance along a line at which a Voxel is taken to be met, so that no slope divides by nothing. */
const LEAST_ALONG = 1e-9;

// ---------------------------------------------------------------------------------------------------------------
// Lines over the Pieces

/**
 * What `walkPieces` hands over for each Voxel column on the way that holds a Voxel which stops a shot: the Voxels over
 * its Tile, the place of the Voxel column among them, where the line enters it and where it leaves it, along the
 * line, and a number that names the Voxel column on the Combat map. It returns true to end the walk.
 */
export type ColumnVisit = (grid: TileGrid, place: number, near: number, far: number, key: number) => boolean;

/**
 * What `walkPieces` asks before it walks the Voxel columns over a Tile: the Voxels over the Tile, and where the line
 * enters and where it leaves the rectangle of the Voxel columns of the Tile that hold such a Voxel, along the line. It
 * returns true to pass over the Tile, e.g. where nothing over it can stop what is not stopped yet.
 */
type TileVisit = (grid: TileGrid, near: number, far: number) => boolean;

/**
 * TCOMBAT, Line of fire, Pieces: walks the level line from (`wx`, `wy`) toward (`dx`, `dy`), from `from` to `to`
 * along it, over the Voxel columns of the Pieces that hold a standing Voxel which stops a shot, in the order the line
 * meets them. The Tiles are walked first, and the Voxel columns only of a Tile over which such a Voxel stands, and
 * which `passOver` does not pass over. It returns whether a visit ended the walk.
 */
export function walkPieces(
  ground: VoxelGround,
  wx: number,
  wy: number,
  dx: number,
  dy: number,
  from: number,
  to: number,
  visit: ColumnVisit,
  passOver?: TileVisit,
): boolean {
  const { width, height, stops, grids } = ground;
  if (probing.on) {
    probeCount('sight.lineWalked');
  }
  const east = width * TILE_VOXELS;
  const south = height * TILE_VOXELS;
  let enter = from;
  let leave = to;
  if (dx !== 0) {
    const one = -wx / dx;
    const other = (east - wx) / dx;
    enter = Math.max(enter, Math.min(one, other));
    leave = Math.min(leave, Math.max(one, other));
  } else if (wx < 0 || wx >= east) {
    return false;
  }
  if (dy !== 0) {
    const one = -wy / dy;
    const other = (south - wy) / dy;
    enter = Math.max(enter, Math.min(one, other));
    leave = Math.min(leave, Math.max(one, other));
  } else if (wy < 0 || wy >= south) {
    return false;
  }
  if (!(leave > enter)) {
    return false;
  }
  let tileX = Math.min(width - 1, Math.max(0, Math.floor((wx + dx * (enter + NUDGE)) / TILE_VOXELS)));
  let tileY = Math.min(height - 1, Math.max(0, Math.floor((wy + dy * (enter + NUDGE)) / TILE_VOXELS)));
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const spanX = dx === 0 ? Infinity : TILE_VOXELS / Math.abs(dx);
  const spanY = dy === 0 ? Infinity : TILE_VOXELS / Math.abs(dy);
  let nextX = dx === 0 ? Infinity : ((dx > 0 ? tileX + 1 : tileX) * TILE_VOXELS - wx) / dx;
  let nextY = dy === 0 ? Infinity : ((dy > 0 ? tileY + 1 : tileY) * TILE_VOXELS - wy) / dy;
  const cellX = dx === 0 ? Infinity : 1 / Math.abs(dx);
  const cellY = dy === 0 ? Infinity : 1 / Math.abs(dy);
  // How far along the line a Voxel toward east and one toward south lie apart, by which a rectangle is met.
  const perX = dx === 0 ? 0 : 1 / dx;
  const perY = dy === 0 ? 0 : 1 / dy;
  let at = enter;
  for (;;) {
    const end = Math.min(nextX, nextY, leave);
    const tile = tileY * width + tileX;
    if (stops[tile] === 1 && end > at) {
      const grid = grids[tile] ?? gridOf(ground, tile);
      if (grid.maxX >= grid.minX) {
        // The Voxel columns of the Tile that hold such a Voxel lie in a rectangle, and the line is walked over it.
        const west = tileX * TILE_VOXELS;
        const north = tileY * TILE_VOXELS;
        const minX = west + grid.minX;
        const maxX = west + grid.maxX + 1;
        const minY = north + grid.minY;
        const maxY = north + grid.maxY + 1;
        let near = at;
        let far = end;
        let within = true;
        if (dx !== 0) {
          const one = (minX - wx) * perX;
          const other = (maxX - wx) * perX;
          near = Math.max(near, Math.min(one, other));
          far = Math.min(far, Math.max(one, other));
        } else if (wx < minX || wx >= maxX) {
          within = false;
        }
        if (dy !== 0) {
          const one = (minY - wy) * perY;
          const other = (maxY - wy) * perY;
          near = Math.max(near, Math.min(one, other));
          far = Math.min(far, Math.max(one, other));
        } else if (wy < minY || wy >= maxY) {
          within = false;
        }
        if (within && far > near && !(passOver !== undefined && passOver(grid, near, far))) {
          let x = Math.min(maxX - 1, Math.max(minX, Math.floor(wx + dx * (near + NUDGE))));
          let y = Math.min(maxY - 1, Math.max(minY, Math.floor(wy + dy * (near + NUDGE))));
          let overX = dx === 0 ? Infinity : ((dx > 0 ? x + 1 : x) - wx) / dx;
          let overY = dy === 0 ? Infinity : ((dy > 0 ? y + 1 : y) - wy) / dy;
          const { first } = grid;
          for (;;) {
            const until = Math.min(overX, overY, far);
            const place = (y - north) * TILE_VOXELS + (x - west);
            if (
              (first[place + 1] as number) > (first[place] as number) &&
              visit(grid, place, near, until, y * east + x)
            ) {
              return true;
            }
            if (until >= far) {
              break;
            }
            if (overX <= overY) {
              x += stepX;
              overX += cellX;
              if (x < minX || x >= maxX) {
                break;
              }
            } else {
              y += stepY;
              overY += cellY;
              if (y < minY || y >= maxY) {
                break;
              }
            }
            near = until;
          }
        }
      }
    }
    if (end >= leave) {
      return false;
    }
    if (nextX <= nextY) {
      tileX += stepX;
      nextX += spanX;
    } else {
      tileY += stepY;
      nextY += spanY;
    }
    if (tileX < 0 || tileY < 0 || tileX >= width || tileY >= height) {
      return false;
    }
    at = end;
  }
}

/**
 * TCOMBAT, Blast, Harm: whether no Voxel of a Piece stops the straight line from one point to another. A line that
 * starts on the face of a Voxel, as one from a Blast point does that lies on a Piece, passes that Voxel only where it
 * leads away from it.
 */
export function lineIsFree(ground: VoxelGround, from: VoxelPoint, to: VoxelPoint): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  if (dx === 0 && dy === 0) {
    // Straight up or down: the line stays in one Voxel column.
    const low = Math.min(from.z, to.z);
    const high = Math.max(from.z, to.z);
    const tileX = Math.floor(from.x / TILE_VOXELS);
    const tileY = Math.floor(from.y / TILE_VOXELS);
    if (tileX < 0 || tileY < 0 || tileX >= ground.width || tileY >= ground.height) {
      return true;
    }
    const tile = tileY * ground.width + tileX;
    if (ground.stops[tile] === 0) {
      return true;
    }
    const grid = gridOf(ground, tile);
    const place =
      (Math.floor(from.y) - tileY * TILE_VOXELS) * TILE_VOXELS + (Math.floor(from.x) - tileX * TILE_VOXELS);
    for (let run = grid.first[place] as number; run < (grid.first[place + 1] as number); run += 1) {
      if (high > (grid.runs[2 * run] as number) && low < (grid.runs[2 * run + 1] as number)) {
        return false;
      }
    }
    return true;
  }
  return !walkPieces(ground, from.x, from.y, dx, dy, 0, 1, (grid, place, near, far) => {
    const enters = from.z + dz * Math.max(near, 0);
    const leaves = from.z + dz * far;
    const low = Math.min(enters, leaves);
    const high = Math.max(enters, leaves);
    for (let run = grid.first[place] as number; run < (grid.first[place + 1] as number); run += 1) {
      if (high > (grid.runs[2 * run] as number) && low < (grid.runs[2 * run + 1] as number)) {
        return true;
      }
    }
    return false;
  });
}

/** The Voxels of the outside of a body that is turned toward a Weapon voxel, by whether a line from there reaches them. */
export interface VoxelsOfFire {
  /** Each by the place of its west, north, and lower corner in Voxels, one after the other as `x`, `y`, and `z`. */
  readonly reached: readonly number[];
  readonly hidden: readonly number[];
}

/**
 * TCOMBAT, Line of fire: which Voxels of a body the straight lines from the middle of a Weapon voxel to their middles
 * reach, with neither a standing Voxel of a Piece nor one of the bodies `others` in the way. The body itself is not in the
 * way: of its Voxels only those are told that have a face toward the Weapon voxel with no Voxel of the body on it. As for
 * a shot, a body that holds the Weapon voxel stops no line, and none reaches it. Where `inRange` is false none is
 * reached.
 */
export function voxelsOfFire(
  ground: VoxelGround,
  weapon: VoxelPoint,
  body: Body,
  others: readonly Body[],
  inRange = true,
): VoxelsOfFire {
  const reached: number[] = [];
  const hidden: number[] = [];
  const inWay = others.filter((other) => !holdsWeapon(other, weapon));
  const reachable = inRange && !holdsWeapon(body, weapon);
  const middles = bodyVoxels(body);
  /** The step from a Voxel toward the Weapon voxel along one axis; 0 where they are level with each other. */
  const toward = (from: number, to: number): number => (to - from > 0.5 ? 1 : from - to > 0.5 ? -1 : 0);
  for (let at = 0; at < middles.length; at += 3) {
    const middle = {
      x: middles[at] as number,
      y: middles[at + 1] as number,
      z: middles[at + 2] as number,
    };
    const [x, y, z] = [Math.floor(middle.x), Math.floor(middle.y), Math.floor(middle.z)];
    const stepX = toward(middle.x, weapon.x);
    const stepY = toward(middle.y, weapon.y);
    const stepZ = toward(middle.z, weapon.z);
    const isOutside =
      (stepX !== 0 && !bodyHolds(body, x + stepX, y, z)) ||
      (stepY !== 0 && !bodyHolds(body, x, y + stepY, z)) ||
      (stepZ !== 0 && !bodyHolds(body, x, y, z + stepZ));
    if (!isOutside) {
      continue;
    }
    const isReached =
      reachable &&
      lineIsFree(ground, weapon, middle) &&
      inWay.every(
        (other) =>
          bodyMet(
            other,
            weapon.x,
            weapon.y,
            weapon.z,
            middle.x - weapon.x,
            middle.y - weapon.y,
            middle.z - weapon.z,
          ) >= 1,
      );
    (isReached ? reached : hidden).push(x, y, z);
  }
  return { reached, hidden };
}

// ---------------------------------------------------------------------------------------------------------------
// What a shooter sees

/**
 * A point of the plane of what a shooter sees, with how far forward of the Weapon voxel, in Voxels, the point of the
 * Combat map lies that it stands for.
 */
interface PlanePoint {
  readonly a: number;
  readonly b: number;
  readonly ahead: number;
}

/**
 * TCOMBAT, Line of fire: what a shooter sees of a body: the part of the body that straight lines from the middle of
 * its Weapon voxel reach before anything stops them.
 */
export interface Seen {
  /** Whether some line reaches the body, i.e. whether the shooter has a Line of fire to it. */
  readonly visible: boolean;
  /** The share of the body that is seen, from 0 to 1: of what would show if nothing were in the way. */
  readonly share: number;
  /** The middle of the Weapon voxel. */
  readonly weapon: VoxelPoint;
  /** The level direction of the plane, toward the middle of the body: one Voxel long. */
  readonly forwardX: number;
  readonly forwardY: number;
  /**
   * The middle of what is seen, as that part appears from the Weapon voxel, as far forward as the middle of the body.
   */
  readonly middle: PlanePoint;
  /** The point at which the shots are aimed instead of the Aim point of the rules, e.g. one a user picks; or null. */
  readonly given: PlanePoint | null;
  /** The body looked at, of which some part is seen; null where none is. */
  readonly body: Body | null;
  /**
   * TCOMBAT, Held back: what it sees, in the same plane, of the body that a shot would hit, where that is
   * another than the one it looks at and aims at; null where the two are one.
   */
  readonly struck: Seen | null;
  /** The `a` at which the first slice starts, and how wide each slice is. */
  readonly from: number;
  readonly step: number;
  /** The `b` at which the first slope of every slice starts, and how high each slope is. */
  readonly low: number;
  readonly rise: number;
  /** For each slice: the slopes at which the body is seen, the bit `j` for the slope `j` from the lowest. */
  readonly masks: Int32Array;
  /**
   * Whether no line would reach the body with no other body in the way either, e.g. since the Pieces hide it whole, so
   * that nothing of it is seen until the ground changes or one of the two moves.
   */
  readonly hiddenByGround: boolean;
}

const NO_SLICES = new Int32Array(0);

const NOWHERE: PlanePoint = { a: 0, b: 0, ahead: 0 };

/** TCOMBAT, Line of fire: what a shooter sees of a body that no line reaches, wherever the other bodies stand. */
export const seenNothing = (weapon: VoxelPoint): Seen => hidden(weapon, 1, 0, true);

function hidden(weapon: VoxelPoint, forwardX: number, forwardY: number, hiddenByGround: boolean): Seen {
  return {
    visible: false,
    share: 0,
    weapon,
    forwardX,
    forwardY,
    middle: NOWHERE,
    given: null,
    body: null,
    struck: null,
    from: 0,
    step: 0,
    low: 0,
    rise: 0,
    masks: NO_SLICES,
    hiddenByGround,
  };
}

/**
 * The level direction, one Voxel long, from the Weapon voxel toward the middle of a body; toward east where the two
 * are one point seen from above.
 */
function forwardOf(weapon: VoxelPoint, body: Body): { x: number; y: number; distance: number } {
  const dx = body.midX - weapon.x;
  const dy = body.midY - weapon.y;
  const distance = hypot(dx, dy);
  return distance === 0 ? { x: 1, y: 0, distance } : { x: dx / distance, y: dy / distance, distance };
}

/**
 * How near ahead of the Weapon voxel, in Voxels, a part of a body still shows in the plane: what lies nearer, beside
 * the Weapon voxel, or behind it is left out, because a direction toward it is no point of the plane.
 */
const NEAREST_AHEAD = 0.25;

/** How far sideways, upward, and downward, as a tangent, a body that is so cut is looked at: 80° to any side. */
const WIDEST_ASIDE = tan((80 * Math.PI) / 180);

/** How many bits of a word are set. */
function bitsOf(word: number): number {
  let bits = word - ((word >>> 1) & 0x55555555);
  bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
  return (((bits + (bits >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** The slopes from `from` to `to`, both among them, as bits. */
const slopesBetween = (from: number, to: number): number =>
  to - from >= SLOPES - 1 ? ALL_SLOPES : ((1 << (to - from + 1)) - 1) << from;

/** The view of the lines that are being worked out: the height of the Weapon voxel, and the slopes of a slice. */
let viewZ = 0;
let viewLow = 0;
let viewPerSlope = 0;

/**
 * The slopes of the view whose line passes through a run of Voxels from the height `bottom` up to the height `top`,
 * in a Voxel column that the line is over from `near` to `far` along it.
 */
function slopesThrough(bottom: number, top: number, near: number, far: number): number {
  const under = bottom - viewZ;
  const above = top - viewZ;
  // A line that climbs to the run is lowest where it leaves the Voxel column, and one that falls where it enters it.
  const least = under >= 0 ? under / far : under / near;
  const most = above >= 0 ? above / near : above / far;
  let from = Math.ceil((least - viewLow) * viewPerSlope - 0.5);
  let to = Math.floor((most - viewLow) * viewPerSlope - 0.5);
  if (from < 0) {
    from = 0;
  }
  if (to > SLOPES - 1) {
    to = SLOPES - 1;
  }
  return to < from ? 0 : slopesBetween(from, to);
}

/** The Voxel columns of a body that a line is over, in the order it meets them: what `columnsOf` found. */
interface Columns {
  count: number;
  /** Where the line enters each, and where it leaves it, along the line. */
  readonly near: Float64Array;
  readonly far: Float64Array;
  /** The slopes of the view that pass through a Voxel of each. */
  readonly slopes: Int32Array;
  /** A number that names each on the Combat map. */
  readonly key: Int32Array;
  /** The slopes that something nearer stops, for each. */
  readonly stopped: Int32Array;
  /** For each: the slopes of it and of every one after it, so that what stops no other slope is passed over. */
  readonly rest: Int32Array;
}

const columnsHeld = (): Columns => ({
  count: 0,
  near: new Float64Array(256),
  far: new Float64Array(256),
  slopes: new Int32Array(256),
  key: new Int32Array(256),
  stopped: new Int32Array(256),
  rest: new Int32Array(257),
});

/** The Voxel columns of the body looked at, and those of another body in the way. */
const looked = columnsHeld();
const inWay = columnsHeld();

/**
 * The Voxel columns of a body that the level line from (`wx`, `wy`) toward (`dx`, `dy`) is over, each with the slopes
 * of the view that pass through a Voxel of it. `keyWidth` is the width of the Combat map in Voxels, by which a Voxel
 * column is named. It returns how far along the line the last of them is left, or 0 where the line is over none.
 */
function columnsOf(
  body: Body,
  wx: number,
  wy: number,
  dx: number,
  dy: number,
  keyWidth: number,
  out: Columns,
): number {
  out.count = 0;
  const { shape } = body;
  const minX = body.x;
  const maxX = body.x + shape.width;
  const minY = body.y;
  const maxY = body.y + shape.depth;
  let near = NEAREST_AHEAD;
  let far = Infinity;
  if (dx !== 0) {
    const one = (minX - wx) / dx;
    const other = (maxX - wx) / dx;
    near = Math.max(near, Math.min(one, other));
    far = Math.min(far, Math.max(one, other));
  } else if (wx < minX || wx >= maxX) {
    return 0;
  }
  if (dy !== 0) {
    const one = (minY - wy) / dy;
    const other = (maxY - wy) / dy;
    near = Math.max(near, Math.min(one, other));
    far = Math.min(far, Math.max(one, other));
  } else if (wy < minY || wy >= maxY) {
    return 0;
  }
  if (!(far > near)) {
    return 0;
  }
  let x = Math.min(maxX - 1, Math.max(minX, Math.floor(wx + dx * (near + NUDGE))));
  let y = Math.min(maxY - 1, Math.max(minY, Math.floor(wy + dy * (near + NUDGE))));
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const cellX = dx === 0 ? Infinity : 1 / Math.abs(dx);
  const cellY = dy === 0 ? Infinity : 1 / Math.abs(dy);
  let overX = dx === 0 ? Infinity : ((dx > 0 ? x + 1 : x) - wx) / dx;
  let overY = dy === 0 ? Infinity : ((dy > 0 ? y + 1 : y) - wy) / dy;
  const { runAt, runs, width } = shape;
  let last = 0;
  for (;;) {
    const until = Math.min(overX, overY, far);
    const place = (y - minY) * width + (x - minX);
    const end = runAt[place + 1] as number;
    let slopes = 0;
    for (let run = runAt[place] as number; run < end; run += 1) {
      slopes |= slopesThrough(runs[2 * run] as number, runs[2 * run + 1] as number, near, until);
    }
    if (slopes !== 0 && out.count < out.near.length) {
      out.near[out.count] = near;
      out.far[out.count] = until;
      out.slopes[out.count] = slopes;
      out.key[out.count] = y * keyWidth + x;
      out.stopped[out.count] = 0;
      out.count += 1;
      last = until;
    }
    if (until >= far) {
      break;
    }
    if (overX <= overY) {
      x += stepX;
      overX += cellX;
      if (x < minX || x >= maxX) {
        break;
      }
    } else {
      y += stepY;
      overY += cellY;
      if (y < minY || y >= maxY) {
        break;
      }
    }
    near = until;
  }
  return last;
}

/** While the Pieces on the way of a slice are walked: the slopes they stop so far, and how many Voxel columns of the body looked at they were met after. */
let stoppedSoFar = 0;
let passed = 0;

/** Every slope that a Voxel over the Tile which the line of a slice is over can stop; see `tileStopsNothing`. */
let tileSlopes = 0;

/**
 * `walkPieces` for a slice, before the Voxel columns over a Tile: whether they stop nothing that is not stopped yet.
 * Each run of them lies between the lowest and the highest Voxel over the Tile, and is met while the line is over
 * the Tile, so it stops no slope but those that a run from the one to the other would stop, met all that while.
 */
const tileStopsNothing: TileVisit = (grid, near, far) => {
  tileSlopes = slopesThrough(grid.bottom, grid.top, Math.max(near, LEAST_ALONG), far);
  // Only the slopes of the Voxel columns of the body not passed yet can still be seen: a slope that none of them is on
  // is seen nowhere, whatever stops it.
  return (tileSlopes & ~stoppedSoFar & (looked.rest[passed] as number)) === 0;
};

/** `walkPieces` for a slice: a Voxel column of a Piece stops its slopes for every Voxel column of the body behind it. */
const stopSlopes: ColumnVisit = (grid, place, near, far, key) => {
  if ((tileSlopes & ~stoppedSoFar & (looked.rest[passed] as number)) === 0) {
    // Nothing over the Tile stops more than is stopped, e.g. the further Voxel columns of Sandbags behind the first.
    return false;
  }
  // A Voxel column of the body that the line meets first is seen past this one. A Piece and a body that fill one
  // Voxel column are met at once, and there the Piece is the one a line meets.
  while (
    passed < looked.count &&
    (looked.near[passed] as number) < near &&
    (looked.key[passed] as number) !== key
  ) {
    looked.stopped[passed] = (looked.stopped[passed] as number) | stoppedSoFar;
    passed += 1;
  }
  const from = Math.max(near, LEAST_ALONG);
  const { first, runs } = grid;
  const end = first[place + 1] as number;
  for (let run = first[place] as number; run < end; run += 1) {
    stoppedSoFar |= slopesThrough(runs[2 * run] as number, runs[2 * run + 1] as number, from, far);
  }
  // Once every slope of the Voxel columns not passed yet is stopped, nothing further changes what is seen.
  const rest = looked.rest[passed] as number;
  return (stoppedSoFar & rest) === rest;
};

/** What `spanOf` found of the last body asked about. */
let spanMin = 0;
let spanMax = 0;
let spanNear = 0;
let spanFar = 0;

/**
 * How far a body reaches sideways in the plane whose level direction is (`forwardX`, `forwardY`): the least and the
 * greatest `a` of the corners of its Voxel columns, with how near and how far ahead they lie. Of a body that lies
 * partly beside or behind the Weapon voxel, e.g. one that touches it, only the part ahead of it counts, no wider than
 * `WIDEST_ASIDE`. It returns false when no part lies ahead.
 */
function spanOf(weapon: VoxelPoint, forwardX: number, forwardY: number, body: Body): boolean {
  const { outline } = body.shape;
  let min = Infinity;
  let max = -Infinity;
  let near = Infinity;
  let far = -Infinity;
  let cut = false;
  for (let at = 0; at < outline.length; at += 2) {
    const x = body.x + (outline[at] as number) - weapon.x;
    const y = body.y + (outline[at + 1] as number) - weapon.y;
    const ahead = x * forwardX + y * forwardY;
    if (ahead < NEAREST_AHEAD) {
      cut = true;
      continue;
    }
    // The direction to the right of the level direction is (−forwardY, forwardX).
    const a = (y * forwardX - x * forwardY) / ahead;
    min = Math.min(min, a);
    max = Math.max(max, a);
    near = Math.min(near, ahead);
    far = Math.max(far, ahead);
  }
  if (!(max > min)) {
    return false;
  }
  spanMin = cut ? -WIDEST_ASIDE : Math.max(min, -WIDEST_ASIDE);
  spanMax = cut ? WIDEST_ASIDE : Math.min(max, WIDEST_ASIDE);
  spanNear = cut ? NEAREST_AHEAD : near;
  spanFar = far;
  return true;
}

/**
 * Where a line that leaves (`wx`, `wy`, `wz`) toward (`dx`, `dy`, `dz`) first meets a Voxel of a body, along the line;
 * Infinity where it meets none.
 */
function bodyMet(body: Body, wx: number, wy: number, wz: number, dx: number, dy: number, dz: number): number {
  const { shape } = body;
  const minX = body.x;
  const maxX = body.x + shape.width;
  const minY = body.y;
  const maxY = body.y + shape.depth;
  let near = 0;
  let far = Infinity;
  if (dx !== 0) {
    const one = (minX - wx) / dx;
    const other = (maxX - wx) / dx;
    near = Math.max(near, Math.min(one, other));
    far = Math.min(far, Math.max(one, other));
  } else if (wx < minX || wx >= maxX) {
    return Infinity;
  }
  if (dy !== 0) {
    const one = (minY - wy) / dy;
    const other = (maxY - wy) / dy;
    near = Math.max(near, Math.min(one, other));
    far = Math.min(far, Math.max(one, other));
  } else if (wy < minY || wy >= maxY) {
    return Infinity;
  }
  if (!(far > near)) {
    return Infinity;
  }
  let x = Math.min(maxX - 1, Math.max(minX, Math.floor(wx + dx * (near + NUDGE))));
  let y = Math.min(maxY - 1, Math.max(minY, Math.floor(wy + dy * (near + NUDGE))));
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const cellX = dx === 0 ? Infinity : 1 / Math.abs(dx);
  const cellY = dy === 0 ? Infinity : 1 / Math.abs(dy);
  let overX = dx === 0 ? Infinity : ((dx > 0 ? x + 1 : x) - wx) / dx;
  let overY = dy === 0 ? Infinity : ((dy > 0 ? y + 1 : y) - wy) / dy;
  const { runAt, runs, width } = shape;
  for (;;) {
    const until = Math.min(overX, overY, far);
    const place = (y - minY) * width + (x - minX);
    const end = runAt[place + 1] as number;
    if (end > (runAt[place] as number)) {
      const met = runMet(runs, runAt[place] as number, end, wz, dz, near, until);
      if (met < Infinity) {
        return met;
      }
    }
    if (until >= far) {
      return Infinity;
    }
    if (overX <= overY) {
      x += stepX;
      overX += cellX;
      if (x < minX || x >= maxX) {
        return Infinity;
      }
    } else {
      y += stepY;
      overY += cellY;
      if (y < minY || y >= maxY) {
        return Infinity;
      }
    }
    near = until;
  }
}

/** The height of the Voxel that the last line of `runMet` met. */
let runMetZ = 0;

/**
 * Where a line that is over a Voxel column from `near` to `far` along it, at the height `wz + dz × s`, first meets a
 * Voxel of the runs of that column, from the run `from` up to the run `to`; Infinity where it passes them all, e.g.
 * under a table or between two legs. `runMetZ` then holds the height of that Voxel.
 */
function runMet(
  runs: Uint8Array,
  from: number,
  to: number,
  wz: number,
  dz: number,
  near: number,
  far: number,
): number {
  const enters = wz + dz * near;
  const leaves = wz + dz * far;
  const low = Math.min(enters, leaves);
  const high = Math.max(enters, leaves);
  let met = Infinity;
  for (let run = from; run < to; run += 1) {
    const bottom = runs[2 * run] as number;
    const top = runs[2 * run + 1] as number;
    if (high <= bottom || low >= top) {
      continue;
    }
    let at: number;
    let z: number;
    if (enters >= bottom && enters < top) {
      // It enters the side of the run.
      at = near;
      z = Math.min(top - 1, Math.max(bottom, Math.floor(enters)));
    } else if (enters < bottom) {
      // It climbs into the run from below.
      at = (bottom - wz) / dz;
      z = bottom;
    } else {
      // It comes down onto the run.
      at = (top - wz) / dz;
      z = top - 1;
    }
    if (at < met) {
      met = at;
      runMetZ = z;
    }
  }
  return met;
}

/**
 * TCOMBAT, Line of fire: what a shooter sees of a body from the middle of its Weapon voxel, in the plane whose level
 * direction is given, or else points toward the middle of the body. `ground` holds the Pieces in the way, or is null
 * where none stands between the two, and `others` are the bodies that stop a line: those of every other Combatant
 * Able to fight but the shooter and the one looked at.
 *
 * TCOMBAT, Bodies: a body in which the Weapon voxel lies stops no line from it: of the others it hides nothing, and
 * the body looked at is reached by no line, so the shooter sees nothing of it.
 *
 * The body is looked at along `slices` upright slices. Where `within` is given, only the part of it that lies no
 * farther than `radius` to either side of, above, and below that point of the plane is looked at, so that what a narrow
 * Spread meets of a body right in front of the weapon is read as finely as what it meets of one far off.
 */
export function sightOf(
  ground: VoxelGround | null,
  weapon: VoxelPoint,
  body: Body,
  others: readonly Body[],
  forward?: { readonly x: number; readonly y: number },
  slices = SLICES,
  within: { readonly a: number; readonly b: number; readonly radius: number } | null = null,
): Seen {
  if (probing.on) {
    probeCount('sight.body');
  }
  const toward = forwardOf(weapon, body);
  const forwardX = forward?.x ?? toward.x;
  const forwardY = forward?.y ?? toward.y;
  const { x: wx, y: wy, z: wz } = weapon;
  if (holdsWeapon(body, weapon) || !spanOf(weapon, forwardX, forwardY, body)) {
    return hidden(weapon, forwardX, forwardY, true);
  }
  const from = within === null ? spanMin : Math.max(spanMin, within.a - within.radius);
  const to = within === null ? spanMax : Math.min(spanMax, within.a + within.radius);
  const step = (to - from) / slices;
  // The slopes between which the body lies: those to its foot and to its top, where it is nearest and farthest.
  const top = body.shape.top - wz;
  const least = Math.max(
    Math.min(-wz / spanNear, -wz / spanFar),
    within === null ? -WIDEST_ASIDE : within.b - within.radius,
  );
  const most = Math.min(
    Math.max(top / spanNear, top / spanFar),
    within === null ? WIDEST_ASIDE : within.b + within.radius,
  );
  if (!(most > least) || !(to > from)) {
    return hidden(weapon, forwardX, forwardY, true);
  }
  const rise = (most - least) / SLOPES;
  viewZ = wz;
  viewLow = least;
  viewPerSlope = 1 / rise;
  // The other bodies that a line toward the body can meet before it: none in which the Weapon voxel lies, and none
  // that lies wholly beside what the body spans, behind the Weapon voxel, or beyond the body.
  let inFront: Body[] | null = null;
  const bodyFar = spanFar;
  const bodyMin = spanMin;
  const bodyMax = spanMax;
  for (const other of others) {
    if (holdsWeapon(other, weapon) || !spanOf(weapon, forwardX, forwardY, other)) {
      continue;
    }
    if (spanMax < bodyMin || spanMin > bodyMax || spanNear > bodyFar) {
      continue;
    }
    (inFront ??= []).push(other);
  }
  const keyWidth = ground === null ? 1 << 15 : ground.width * TILE_VOXELS;
  const masks = new Int32Array(slices);
  let whole = 0;
  let shown = 0;
  let sumA = 0;
  let sumB = 0;
  /** Some slopes at which the body would be seen past the Pieces, were it not for the bodies in front. */
  let pastPieces = 0;
  /** Looks along one slice, past the Pieces of `pieces`. */
  const lookAlong = (slice: number, pieces: VoxelGround | null): void => {
    const a = from + (slice + 0.5) * step;
    const dx = forwardX - a * forwardY;
    const dy = forwardY + a * forwardX;
    const last = columnsOf(body, wx, wy, dx, dy, keyWidth, looked);
    const count = looked.count;
    if (count === 0) {
      return;
    }
    if (pieces !== null) {
      let rest = 0;
      looked.rest[count] = 0;
      for (let place = count - 1; place >= 0; place -= 1) {
        rest |= looked.slopes[place] as number;
        looked.rest[place] = rest;
      }
      stoppedSoFar = 0;
      passed = 0;
      walkPieces(pieces, wx, wy, dx, dy, 0, last, stopSlopes, tileStopsNothing);
      for (; passed < count; passed += 1) {
        looked.stopped[passed] = (looked.stopped[passed] as number) | stoppedSoFar;
      }
    }
    if (inFront !== null) {
      for (let place = 0; place < count && pastPieces === 0; place += 1) {
        pastPieces = (looked.slopes[place] as number) & ~(looked.stopped[place] as number);
      }
      for (const other of inFront) {
        columnsOf(other, wx, wy, dx, dy, keyWidth, inWay);
        let stopped = 0;
        let before = 0;
        for (let place = 0; place < inWay.count; place += 1) {
          const near = inWay.near[place] as number;
          for (; before < count && (looked.near[before] as number) < near; before += 1) {
            looked.stopped[before] = (looked.stopped[before] as number) | stopped;
          }
          stopped |= inWay.slopes[place] as number;
        }
        for (; before < count; before += 1) {
          looked.stopped[before] = (looked.stopped[before] as number) | stopped;
        }
      }
    }
    let all = 0;
    let seen = 0;
    for (let place = 0; place < count; place += 1) {
      const slopes = looked.slopes[place] as number;
      all |= slopes;
      seen |= slopes & ~(looked.stopped[place] as number);
    }
    whole += bitsOf(all);
    if (seen === 0) {
      return;
    }
    masks[slice] = seen;
    const bits = bitsOf(seen);
    shown += bits;
    sumA += bits * a;
    for (let left = seen; left !== 0; left &= left - 1) {
      sumB += 31 - Math.clz32(left & -left);
    }
  };
  for (let slice = 0; slice < slices; slice += 1) {
    lookAlong(slice, ground);
  }
  if (shown === 0) {
    return hidden(weapon, forwardX, forwardY, pastPieces === 0);
  }
  // TCOMBAT, What a shot hits, Aim point: the middle of what the shooter sees of its target, as that part appears
  // from its Weapon voxel, of which `aimOf` chooses the Aim point.
  return {
    visible: true,
    share: Math.min(1, shown / whole),
    weapon,
    forwardX,
    forwardY,
    middle: {
      a: sumA / shown,
      b: least + (sumB / shown + 0.5) * rise,
      ahead: Math.max(NEAREST_AHEAD, (body.midX - wx) * forwardX + (body.midY - wy) * forwardY),
    },
    given: null,
    body,
    struck: null,
    from,
    step,
    low: least,
    rise,
    masks,
    hiddenByGround: false,
  };
}

/**
 * How far to either side of the level direction in which a shooter sees a body their shots at it may lie, in its plane,
 * whichever of some Spreads in degrees they have: every Aim point lies on what they see of it. Infinity where part of the
 * body lies right beside them.
 */
export function widestAside({ visible, given, from, step, masks }: Seen, spreads: readonly number[]): number {
  const most = given === null ? Math.max(-from, from + step * masks.length) : Math.abs(given.a);
  return visible && (given !== null || most < WIDEST_ASIDE)
    ? spreads.reduce((widest, spread) => Math.max(widest, most + spreadRadius(spread)), 0)
    : Infinity;
}

/** The radius, in the plane, of the disc in which a shot of a Spread in degrees lies around its Aim point. */
export function spreadRadius(spread: number): number {
  return tan((Math.min(Math.max(spread, 0), WIDEST_SPREAD) * Math.PI) / 180);
}

/** How many places a row of `seenBelow` has for each slice: one for each slope, and one past the last. */
const BELOW_ROW = SLOPES + 1;

/** The tables of `seenBelowOf`, by the masks they are formed from. */
const seenBelows = new WeakMap<Int32Array, Int32Array>();

/**
 * For each slice and each slope from 0 to `SLOPES`, at `slice × BELOW_ROW + slope`: how many slopes below that one
 * the body is seen at; formed the first time it is asked for.
 */
function seenBelowOf(masks: Int32Array): Int32Array {
  let below = seenBelows.get(masks);
  if (below === undefined) {
    below = new Int32Array(masks.length * BELOW_ROW);
    for (let slice = 0; slice < masks.length; slice += 1) {
      const mask = masks[slice] as number;
      const row = slice * BELOW_ROW;
      for (let slope = 0; slope < SLOPES; slope += 1) {
        below[row + slope + 1] = (below[row + slope] as number) + ((mask >>> slope) & 1);
      }
    }
    seenBelows.set(masks, below);
  }
  return below;
}

/**
 * How much of the slopes of a slice below `to`, a place among the slopes that need not be whole, is seen; `row` is the
 * place of the slice in its `seenBelow` table.
 */
function seenUpTo(below: Int32Array, row: number, mask: number, to: number): number {
  if (!(to > 0)) {
    return 0;
  }
  if (to >= SLOPES) {
    return below[row + SLOPES] as number;
  }
  const slope = Math.floor(to);
  return (below[row + slope] as number) + ((mask >>> slope) & 1) * (to - slope);
}

/**
 * The places at which `filledOver` measures a disc of a radius around a point of the plane, with the `a` of the point:
 * `SAMPLES` places evenly across the part of the disc that lies over the slices, of which those over a slice at which
 * the body is seen somewhere are kept, each with its slice and how high the disc reaches over and under its middle
 * there. The kept places over one slice follow one another, and each such run is also kept as a group, with how many
 * places it has and the greatest of their heights.
 */
interface DiscPlaces {
  count: number;
  /** How far apart the places are. */
  width: number;
  /** For each place: the row of its slice in the `seenBelow` table, the slopes seen in its slice, and its height. */
  readonly rows: Int32Array;
  readonly masks: Int32Array;
  readonly halves: Float64Array;
  groups: number;
  readonly groupRows: Int32Array;
  readonly groupMasks: Int32Array;
  readonly groupCounts: Int32Array;
  readonly groupHalves: Float64Array;
}

const discPlacesHeld = (): DiscPlaces => ({
  count: 0,
  width: 0,
  rows: new Int32Array(SAMPLES),
  masks: new Int32Array(SAMPLES),
  halves: new Float64Array(SAMPLES),
  groups: 0,
  groupRows: new Int32Array(SAMPLES),
  groupMasks: new Int32Array(SAMPLES),
  groupCounts: new Int32Array(SAMPLES),
  groupHalves: new Float64Array(SAMPLES),
});

/** The places of the disc of the Spread, and of the inner disc of half its radius. */
const wholeDisc = discPlacesHeld();
const innerDisc = discPlacesHeld();

/** Forms the places of `filledOver` across the disc of a radius around a point of the plane with `a`; see `DiscPlaces`. */
function placeDisc(seen: Seen, a: number, radius: number, out: DiscPlaces): void {
  const { masks, from, step } = seen;
  const slices = masks.length;
  out.count = 0;
  out.groups = 0;
  // The part of the disc over the slices. Where it reaches past them on both sides, its places are the same whatever
  // its middle.
  const left = Math.max(from, a - radius);
  const right = Math.min(from + step * slices, a + radius);
  if (!(right > left)) {
    return;
  }
  const width = (right - left) / SAMPLES;
  out.width = width;
  let count = 0;
  let groups = 0;
  let lastRow = -1;
  for (let sample = 0; sample < SAMPLES; sample += 1) {
    const at = left + (sample + 0.5) * width;
    const slice = Math.min(slices - 1, Math.floor((at - from) / step));
    const mask = masks[slice] as number;
    if (mask === 0) {
      continue;
    }
    const half = Math.sqrt(radius * radius - (at - a) * (at - a));
    const row = slice * BELOW_ROW;
    out.rows[count] = row;
    out.masks[count] = mask;
    out.halves[count] = half;
    count += 1;
    if (row === lastRow) {
      const group = groups - 1;
      out.groupCounts[group] = (out.groupCounts[group] as number) + 1;
      out.groupHalves[group] = Math.max(out.groupHalves[group] as number, half);
    } else {
      out.groupRows[groups] = row;
      out.groupMasks[groups] = mask;
      out.groupCounts[groups] = 1;
      out.groupHalves[groups] = half;
      groups += 1;
      lastRow = row;
    }
  }
  out.count = count;
  out.groups = groups;
}

/**
 * The area that what is seen of a body fills of a disc whose places `placeDisc` formed, around the point with `b`: at
 * each place, the height of what is seen between the top and the bottom of the disc.
 */
function filledOver(seen: Seen, below: Int32Array, places: DiscPlaces, b: number): number {
  const { rows, masks, halves, count } = places;
  const perRise = 1 / seen.rise;
  const middle = b - seen.low;
  let sum = 0;
  for (let place = 0; place < count; place += 1) {
    const row = rows[place] as number;
    const mask = masks[place] as number;
    const half = halves[place] as number;
    sum +=
      seenUpTo(below, row, mask, (middle + half) * perRise) -
      seenUpTo(below, row, mask, (middle - half) * perRise);
  }
  return sum * seen.rise * places.width;
}

/**
 * At least what `filledOver` gives: at each place, no more is seen than at the greatest height of the places over its
 * slice.
 */
function filledOverBound(seen: Seen, below: Int32Array, places: DiscPlaces, b: number): number {
  const { groupRows, groupMasks, groupCounts, groupHalves, groups } = places;
  const perRise = 1 / seen.rise;
  const middle = b - seen.low;
  let sum = 0;
  for (let group = 0; group < groups; group += 1) {
    const row = groupRows[group] as number;
    const mask = groupMasks[group] as number;
    const half = groupHalves[group] as number;
    sum +=
      (groupCounts[group] as number) *
      (seenUpTo(below, row, mask, (middle + half) * perRise) -
        seenUpTo(below, row, mask, (middle - half) * perRise));
  }
  return sum * seen.rise * places.width;
}

/**
 * Whether the disc of a radius around a point of the plane reaches past the slices on both sides and, at each place
 * of `filledOver`, past every slope over and under its middle. What `filledOver` gives is then the same for every
 * such point: its places are the same, and at each it counts every slope seen of the slice.
 */
function coversAll(seen: Seen, a: number, b: number, radius: number): boolean {
  const { from, step, low, rise, masks } = seen;
  const end = from + step * masks.length;
  if (!(a - radius <= from && a + radius >= end)) {
    return false;
  }
  // As `placeDisc` places them; the disc is lowest at the places farthest from its middle, the first and the last.
  const width = (end - from) / SAMPLES;
  const farthest = Math.max(Math.abs(from + 0.5 * width - a), Math.abs(from + (SAMPLES - 0.5) * width - a));
  const least = Math.sqrt(radius * radius - farthest * farthest);
  const perRise = 1 / rise;
  const middle = b - low;
  return !((middle - least) * perRise > 0) && (middle + least) * perRise >= SLOPES;
}

/** Whether a body is seen at a point of the plane. */
function seenAt(seen: Seen, a: number, b: number): boolean {
  const slice = Math.floor((a - seen.from) / seen.step);
  const slope = Math.floor((b - seen.low) / seen.rise);
  return (
    slice >= 0 &&
    slice < seen.masks.length &&
    slope >= 0 &&
    slope < SLOPES &&
    (((seen.masks[slice] as number) >>> slope) & 1) === 1
  );
}

/**
 * TCOMBAT, What a shot hits, Direction: the Probability, from 0 to 1, that a shot aimed at a point of the plane with a
 * Spread in degrees goes where a body is seen. With a Probability of 1/2 the shot lies at most half the Spread away
 * from the line to that point, and otherwise more than half of it and at most the whole, and within either every
 * direction is as likely as any other. So the inner disc, a quarter of the whole, weighs three times as much for its
 * size as the ring around it: the Probability is (the part of the disc that is filled + 2 × the part of the inner disc
 * that is filled) / (1.5 × the disc).
 */
export function chanceToReach(seen: Seen, a: number, b: number, spread: number): number {
  if (!seen.visible) {
    return 0;
  }
  const radius = spreadRadius(spread);
  if (radius < LEAST_RADIUS) {
    // A shot that strays nowhere goes to the point itself.
    return seenAt(seen, a, b) ? 1 : 0;
  }
  placeDisc(seen, a, radius, wholeDisc);
  placeDisc(seen, a, radius / 2, innerDisc);
  return chanceOfDiscs(seen, seenBelowOf(seen.masks), b, radius);
}

/**
 * `chanceToReach` of a body that is seen, at the point with `b` of the discs whose places `placeDisc` formed, by the
 * radius of the disc of the Spread.
 */
function chanceOfDiscs(seen: Seen, below: Int32Array, b: number, radius: number): number {
  const chance =
    (filledOver(seen, below, wholeDisc, b) + 2 * filledOver(seen, below, innerDisc, b)) /
    (1.5 * Math.PI * radius * radius);
  return Math.min(1, Math.max(0, chance));
}

/** The radius of the disc of a Spread under which a shot strays nowhere. */
const LEAST_RADIUS = 1e-12;

// ---------------------------------------------------------------------------------------------------------------
// The Aim point

/**
 * TCOMBAT, What a shot hits, Aim point: what the Aim point of what a shooter sees of a body is chosen among, formed
 * the first time it is asked for, with the Aim point chosen so far for each Spread.
 *
 * The candidates are the middle of what is seen and the middle of each Voxel of the body that is seen, each as a point
 * of the plane, in the order in which one is preferred to another with the same Hit chance: the middle first, then
 * each Voxel by how near its middle appears to the middle, and of those equally near, by the place of the Voxel in the
 * body.
 *
 * The middles of the Voxels of one Voxel column have one `a`, so the places at which a disc around each is measured
 * are the same, and the candidates are also held by the column they lie in.
 */
interface AimChoice {
  readonly count: number;
  readonly a: Float64Array;
  readonly b: Float64Array;
  readonly ahead: Float64Array;
  /**
   * The candidates by their columns, the middle a column of its own: those of the column `c` are the places of
   * `members` from `columnStarts[c]` up to `columnStarts[c + 1]`, each the place of a candidate in the order above.
   */
  readonly columnStarts: Int32Array;
  readonly members: Int32Array;
  /**
   * At `slice × (SLOPES + 1) + slope`, for each `slice` from 0 to the number of slices and each `slope` from 0 to
   * `SLOPES`: how many seen slopes there are in the slices before `slice`, each below `slope`. A rectangle of slices
   * and slopes holds the difference of four of them.
   */
  readonly counts: Int32Array;
  /** By the Firing cone of a shot: the Aim point chosen, and the Hit chance of a shot aimed at it. */
  readonly chosen: Map<number, ChosenAim>;
}

interface ChosenAim {
  readonly aim: PlanePoint;
  readonly hitChance: number;
  /** The Hit chances of shots at the same Aim point that stray more or less, by their Spread. */
  readonly others: Map<number, number>;
}

const aimChoices = new WeakMap<Seen, AimChoice>();

/** A width of the Combat map in Voxels that every Combat map is narrower than, by which a Voxel column is named. */
const KEY_WIDTH = 1 << 15;

/** How many heights a body has room for: a body is no higher than the bits of its masks. */
const BODY_HEIGHTS_HELD = 32;

/** For each Voxel of a body, by its place `z × width × depth + row × width + column`: whether it is found seen yet. */
let voxelsFound = new Uint8Array(0);

/**
 * TCOMBAT, What a shot hits, Aim point: each Voxel of a body that a shooter sees, as its place in the body, in that
 * order. A slope of a slice at which the body is seen is seen at the Voxel that the line in its middle meets first,
 * which lies in the first Voxel column of the body over which the slice has that slope.
 */
function seenVoxelsOf(seen: Seen, body: Body): number[] {
  const { shape } = body;
  const { width, depth, runAt, runs } = shape;
  const places = width * depth;
  if (voxelsFound.length < places * BODY_HEIGHTS_HELD) {
    voxelsFound = new Uint8Array(places * BODY_HEIGHTS_HELD);
  }
  const { weapon, forwardX, forwardY, from, step, low, rise, masks } = seen;
  const { x: wx, y: wy, z: wz } = weapon;
  // The view of the slopes, as `sightOf` worked it out.
  viewZ = wz;
  viewLow = low;
  viewPerSlope = 1 / rise;
  const found: number[] = [];
  for (let slice = 0; slice < masks.length; slice += 1) {
    const mask = masks[slice] as number;
    if (mask === 0) {
      continue;
    }
    const a = from + (slice + 0.5) * step;
    columnsOf(body, wx, wy, forwardX - a * forwardY, forwardY + a * forwardX, KEY_WIDTH, looked);
    let covered = 0;
    for (let column = 0; column < looked.count && (mask & ~covered) !== 0; column += 1) {
      const slopes = looked.slopes[column] as number;
      // Something nearer stops none of the slopes seen at a Voxel column over which the slice has them first.
      const first = slopes & ~covered & mask;
      covered |= slopes;
      if (first === 0) {
        continue;
      }
      const key = looked.key[column] as number;
      const x = key % KEY_WIDTH;
      const place = ((key - x) / KEY_WIDTH - body.y) * width + (x - body.x);
      const near = looked.near[column] as number;
      const far = looked.far[column] as number;
      const runFrom = runAt[place] as number;
      const runTo = runAt[place + 1] as number;
      for (let left = first; left !== 0; left &= left - 1) {
        const slope = 31 - Math.clz32(left & -left);
        const dz = low + (slope + 0.5) * rise;
        let z = -1;
        if (runMet(runs, runFrom, runTo, wz, dz, near, far) < Infinity) {
          z = runMetZ;
        } else {
          // The line in the middle of the slope only grazes the run that has it: the Voxel of the run it is nearest.
          for (let run = runFrom; run < runTo && z < 0; run += 1) {
            const bottom = runs[2 * run] as number;
            const top = runs[2 * run + 1] as number;
            if (((slopesThrough(bottom, top, near, far) >>> slope) & 1) === 1) {
              z = Math.min(top - 1, Math.max(bottom, Math.floor(wz + dz * near)));
            }
          }
        }
        if (z >= 0) {
          const voxel = z * places + place;
          if (voxelsFound[voxel] === 0) {
            voxelsFound[voxel] = 1;
            found.push(voxel);
          }
        }
      }
    }
  }
  for (const voxel of found) {
    voxelsFound[voxel] = 0;
  }
  return found.sort((one, other) => one - other);
}

/** The candidates of the Aim point of what a shooter sees of a body; see `AimChoice`. */
function aimChoiceOf(seen: Seen, body: Body): AimChoice {
  const { weapon, forwardX, forwardY, middle, masks } = seen;
  const { width, depth } = body.shape;
  const places = width * depth;
  const voxels = seenVoxelsOf(seen, body);
  const pointsA: number[] = [];
  const pointsB: number[] = [];
  const pointsAhead: number[] = [];
  const pointsColumn: number[] = [];
  const apart: number[] = [];
  for (const voxel of voxels) {
    const place = voxel % places;
    const column = place % width;
    const x = body.x + column + 0.5 - weapon.x;
    const y = body.y + (place - column) / width + 0.5 - weapon.y;
    const ahead = x * forwardX + y * forwardY;
    if (ahead < NEAREST_AHEAD) {
      continue;
    }
    const a = (y * forwardX - x * forwardY) / ahead;
    const b = ((voxel - place) / places + 0.5 - weapon.z) / ahead;
    pointsA.push(a);
    pointsB.push(b);
    pointsAhead.push(ahead);
    pointsColumn.push(place);
    apart.push((a - middle.a) * (a - middle.a) + (b - middle.b) * (b - middle.b));
  }
  // The Voxels are in the order of their places, and a stable sort keeps it among those equally near the middle.
  const order = apart
    .map((_, at) => at)
    .sort((one, other) => (apart[one] as number) - (apart[other] as number));
  const count = order.length + 1;
  const a = new Float64Array(count);
  const b = new Float64Array(count);
  const ahead = new Float64Array(count);
  a[0] = middle.a;
  b[0] = middle.b;
  ahead[0] = middle.ahead;
  // The column of each candidate: the middle the first, and the Voxel columns in the order their first candidate has.
  const columnOf = new Int32Array(count);
  const columnByPlace = new Map<number, number>();
  order.forEach((at, place) => {
    a[place + 1] = pointsA[at] as number;
    b[place + 1] = pointsB[at] as number;
    ahead[place + 1] = pointsAhead[at] as number;
    const voxelColumn = pointsColumn[at] as number;
    let column = columnByPlace.get(voxelColumn);
    if (column === undefined) {
      column = columnByPlace.size + 1;
      columnByPlace.set(voxelColumn, column);
    }
    columnOf[place + 1] = column;
  });
  const columns = columnByPlace.size + 1;
  const columnStarts = new Int32Array(columns + 1);
  for (let at = 0; at < count; at += 1) {
    columnStarts[(columnOf[at] as number) + 1] = (columnStarts[(columnOf[at] as number) + 1] as number) + 1;
  }
  for (let column = 0; column < columns; column += 1) {
    columnStarts[column + 1] = (columnStarts[column + 1] as number) + (columnStarts[column] as number);
  }
  const members = new Int32Array(count);
  const filledSoFar = columnStarts.slice(0, columns);
  for (let at = 0; at < count; at += 1) {
    const column = columnOf[at] as number;
    members[filledSoFar[column] as number] = at;
    filledSoFar[column] = (filledSoFar[column] as number) + 1;
  }
  const slices = masks.length;
  const counts = new Int32Array((slices + 1) * (SLOPES + 1));
  for (let slice = 0; slice < slices; slice += 1) {
    const mask = masks[slice] as number;
    let below = 0;
    for (let slope = 0; slope < SLOPES; slope += 1) {
      below += (mask >>> slope) & 1;
      counts[(slice + 1) * (SLOPES + 1) + slope + 1] =
        (counts[slice * (SLOPES + 1) + slope + 1] as number) + below;
    }
  }
  return { count, a, b, ahead, columnStarts, members, counts, chosen: new Map() };
}

/**
 * At least the area that `filledOver` gives for the disc of a radius around a point of the plane: each of its places
 * adds no more than one slope for each seen slope of its slice that the square around the disc reaches, and a slice
 * holds no more of its places than its width admits.
 */
function filledBound(seen: Seen, counts: Int32Array, a: number, b: number, radius: number): number {
  const { from, step, low, rise } = seen;
  const slices = seen.masks.length;
  const left = Math.max(from, a - radius);
  const right = Math.min(from + step * slices, a + radius);
  if (right <= left) {
    return 0;
  }
  const width = (right - left) / SAMPLES;
  const perSlice = Math.min(SAMPLES, Math.floor(step / width) + 1);
  const firstSlice = Math.max(0, Math.floor((left - from) / step - BOUND_MARGIN));
  const lastSlice = Math.min(slices - 1, Math.floor((right - from) / step + BOUND_MARGIN));
  const firstSlope = Math.max(0, Math.floor((b - radius - low) / rise - BOUND_MARGIN));
  const lastSlope = Math.min(SLOPES - 1, Math.floor((b + radius - low) / rise + BOUND_MARGIN));
  if (lastSlice < firstSlice || lastSlope < firstSlope) {
    return 0;
  }
  const row = SLOPES + 1;
  const seenSlopes =
    (counts[(lastSlice + 1) * row + lastSlope + 1] as number) -
    (counts[firstSlice * row + lastSlope + 1] as number) -
    (counts[(lastSlice + 1) * row + firstSlope] as number) +
    (counts[firstSlice * row + firstSlope] as number);
  return seenSlopes * perSlice * width * rise;
}

/** How far a bound reaches past what it bounds, so that no rounding of the one it bounds passes it. */
const BOUND_MARGIN = 1e-9;

/** A bound of a Probability, from the areas it is formed from, as a bound of the Hit chance in thousandths. */
function thousandthsBound(whole: number, inner: number, radius: number): number {
  const chance = (whole + 2 * inner) / (1.5 * Math.PI * radius * radius);
  return chance >= 1 ? 1000 : Math.floor(1000 * chance * (1 + BOUND_MARGIN) + BOUND_MARGIN);
}

/**
 * TCOMBAT, What a shot hits, Aim point: the Aim point of a shot with a Spread at what a shooter sees of a body, which
 * it sees some part of: of the candidates, the one at which the shot has the greatest Hit chance, and of those with
 * the same Hit chance, the first in the order of `AimChoice`; with that Hit chance.
 *
 * The Hit chance of a candidate is worked out only where two bounds of it still let it be chosen: one that takes a few
 * steps, by the square around each disc, and one by the greatest height of each disc over each slice. The candidate
 * with the greatest first bound is worked out first, so that the best so far is soon a high one, and then the others
 * column by column, so that the places of the discs are formed once for each column.
 */
function chosenAim(seen: Seen, spread: number): ChosenAim {
  let choice = aimChoices.get(seen);
  if (choice === undefined) {
    choice = aimChoiceOf(seen, seen.body as Body);
    aimChoices.set(seen, choice);
  }
  const kept = choice.chosen.get(spread);
  if (kept !== undefined) {
    return kept;
  }
  const started = probing.on ? probeStart('aim.chosen') : 0;
  const radius = spreadRadius(spread);
  const { count, a, b, counts, columnStarts, members } = choice;
  let best = 0;
  let bestAt = 0;
  let worked = 0;
  if (radius < LEAST_RADIUS) {
    // A shot that strays nowhere goes to the point itself: the first candidate at which the body is seen.
    for (let at = 0; at < count; at += 1) {
      worked += 1;
      if (seenAt(seen, a[at] as number, b[at] as number)) {
        best = 1000;
        bestAt = at;
        break;
      }
    }
  } else {
    const bounds = new Int32Array(count);
    // Of the candidates whose discs both cover all that is seen, each has the Hit chance of every other, so only the
    // first can be chosen.
    const half = radius / 2;
    let coveringFirst = -1;
    let first = 0;
    for (let at = 0; at < count; at += 1) {
      const atA = a[at] as number;
      const atB = b[at] as number;
      if (coversAll(seen, atA, atB, radius) && coversAll(seen, atA, atB, half)) {
        if (coveringFirst >= 0) {
          bounds[at] = -1;
          continue;
        }
        coveringFirst = at;
      }
      const bound = thousandthsBound(
        filledBound(seen, counts, atA, atB, radius),
        filledBound(seen, counts, atA, atB, radius / 2),
        radius,
      );
      bounds[at] = bound;
      if (bound > (bounds[first] as number)) {
        first = at;
      }
    }
    const below = seenBelowOf(seen.masks);
    placeDisc(seen, a[first] as number, radius, wholeDisc);
    placeDisc(seen, a[first] as number, radius / 2, innerDisc);
    best = Math.floor(1000 * chanceOfDiscs(seen, below, b[first] as number, radius));
    bestAt = first;
    worked = 1;
    // A candidate after the best in the order is chosen only with a greater Hit chance, and one before it with one
    // at least as great.
    const mayWin = (bound: number, at: number): boolean => bound > best || (bound === best && at < bestAt);
    for (let column = 0; column + 1 < columnStarts.length; column += 1) {
      let placed = false;
      for (
        let member = columnStarts[column] as number;
        member < (columnStarts[column + 1] as number);
        member += 1
      ) {
        const at = members[member] as number;
        if (at === first || !mayWin(bounds[at] as number, at)) {
          continue;
        }
        if (!placed) {
          placeDisc(seen, a[at] as number, radius, wholeDisc);
          placeDisc(seen, a[at] as number, radius / 2, innerDisc);
          placed = true;
        }
        const atB = b[at] as number;
        const bound = thousandthsBound(
          filledOverBound(seen, below, wholeDisc, atB),
          filledOverBound(seen, below, innerDisc, atB),
          radius,
        );
        if (!mayWin(bound, at)) {
          continue;
        }
        worked += 1;
        const hitChance = Math.floor(1000 * chanceOfDiscs(seen, below, atB, radius));
        if (mayWin(hitChance, at)) {
          best = hitChance;
          bestAt = at;
        }
      }
    }
  }
  const chosen: ChosenAim = {
    aim: { a: a[bestAt] as number, b: b[bestAt] as number, ahead: choice.ahead[bestAt] as number },
    hitChance: best,
    others: new Map(),
  };
  choice.chosen.set(spread, chosen);
  if (probing.on) {
    probeEnd('aim.chosen', started);
    probeCount('aim.candidates', count);
    probeCount('aim.worked', worked);
  }
  return chosen;
}

/**
 * TCOMBAT, What a shot hits, Aim point: the point of the plane at which a shot with a Spread in degrees at what a
 * shooter sees of a body is aimed: the point given, where one is; otherwise, of the middle of what is seen and the
 * middle of each Voxel of the body that is seen, each as it appears from the Weapon voxel, the one at which the shot
 * has the greatest Hit chance, and of those with the same Hit chance, the one that appears nearest to that middle.
 */
export function aimOf(seen: Seen, spread: number): PlanePoint {
  if (seen.given !== null) {
    return seen.given;
  }
  // VARIANT, Always hitting: whoever always hits aims at what their shot meets, also of a body that lies low.
  const met = spread === 0 && seen.struck?.visible === true ? seen.struck : seen;
  return met.visible ? chosenAim(met, spread).aim : met.middle;
}

/**
 * TCOMBAT, What a shot hits: the Hit chance of a shot with a Spread in degrees at what the shooter sees of its target:
 * the Probability that the shot hits its target, as Round down to thousandths gives it, from 0 to 1000. The shot is
 * aimed at the Aim point of a shot with the Spread `trained`: that of the same shot by somebody trained, at whose Aim
 * point everybody aims. At a target that lies low the Aim point is that of the body it would have otherwise.
 */
export function hitChanceOf(seen: Seen, spread: number, trained = spread): number {
  if (!seen.visible) {
    return 0;
  }
  if (seen.struck !== null) {
    const aim = aimOf(seen, trained);
    return Math.floor(1000 * chanceToReach(seen.struck, aim.a, aim.b, spread));
  }
  if (seen.given !== null) {
    return Math.floor(1000 * chanceToReach(seen, seen.given.a, seen.given.b, spread));
  }
  const chosen = chosenAim(seen, trained);
  if (spread === trained) {
    return chosen.hitChance;
  }
  let chance = chosen.others.get(spread);
  if (chance === undefined) {
    chance = Math.floor(1000 * chanceToReach(seen, chosen.aim.a, chosen.aim.b, spread));
    chosen.others.set(spread, chance);
  }
  return chance;
}

/**
 * TAI, Tactical order of a decision, shot value: the Probability, from 0 to 1, that a shot with a Spread in degrees
 * passes, as seen from above, within `reach` of its Aim point, a share of the distance to that point, were nothing in
 * its way. What lies so near is a strip across the disc of its Spread, and across the inner disc, which count as
 * `chanceToReach` says.
 */
export function chanceToPass(spread: number, reach: number): number {
  const radius = spreadRadius(spread);
  if (radius < LEAST_RADIUS) {
    return 1;
  }
  /** The part of a disc that lies within a distance of the line through its middle, a share of its radius. */
  const strip = (share: number): number => {
    const t = Math.min(1, share);
    return (2 / Math.PI) * (asin(t) + t * Math.sqrt(1 - t * t));
  };
  return (2 * strip(reach / radius) + strip((2 * reach) / radius)) / 3;
}

/** A direction of the plane of what a shooter sees, as the line it stands for goes: for each Voxel forward. */
interface ShotLine {
  /** Toward east and toward south. */
  readonly dx: number;
  readonly dy: number;
  /** Upward. */
  readonly dz: number;
}

/**
 * TCOMBAT, What a shot hits, Direction: how far a shot strays from the line to its Aim point, as a share of its Spread
 * from 0 to 1, for a shot that lies within half the Spread (`inner`) or beyond it, and `part`, from 0 up to 1, that
 * says where among those distances: every direction of the inner disc, or of the ring around it, is as likely as any
 * other, so the square of the distance is spread evenly: from 0 to 1/4 within, and from 1/4 to 1 without.
 */
export const strayOf = (inner: boolean, part: number): number =>
  inner ? 0.5 * Math.sqrt(part) : Math.sqrt(0.25 + 0.75 * part);

/**
 * TCOMBAT, What a shot hits, Direction: the line of a shot with a Spread in degrees aimed at the Aim point of what its
 * shooter sees of its target, turned aside by `distance`, as a share of the Spread from 0 to 1, toward `bearing`, an
 * angle in radians round the line to the Aim point, which is that of a shot with the Spread `trained`.
 */
export function shotLine(
  seen: Seen,
  { spread, trained }: SpreadOfShot,
  distance: number,
  bearing: number,
): ShotLine {
  const aim = aimOf(seen, trained);
  const radius = spreadRadius(spread) * distance;
  const a = aim.a + radius * cos(bearing);
  const b = aim.b + radius * sin(bearing);
  return { dx: seen.forwardX - a * seen.forwardY, dy: seen.forwardY + a * seen.forwardX, dz: b };
}

/**
 * TCOMBAT, What a shot hits, Aim point: the Aim point of a shot with a Spread in degrees at what a shooter sees of a
 * body, as a point in Voxels: the middle of the Voxel where it is the middle of a Voxel, and otherwise the point of
 * the line from the middle of the Weapon voxel that lies as far forward as the middle of the body. Null where the
 * shooter sees nothing of the body.
 */
export function aimPointOf(seen: Seen, spread: number): VoxelPoint | null {
  if (!seen.visible) {
    return null;
  }
  const { weapon } = seen;
  const aim = aimOf(seen, spread);
  return {
    x: weapon.x + (seen.forwardX - aim.a * seen.forwardY) * aim.ahead,
    y: weapon.y + (seen.forwardY + aim.a * seen.forwardX) * aim.ahead,
    z: weapon.z + aim.b * aim.ahead,
  };
}

/**
 * What a shooter sees of a body, with the shots aimed at another point in Voxels than the Aim point of the rules, e.g.
 * one that a user picks; null where that point lies no farther ahead of the Weapon voxel than a part of a body that
 * still shows in the plane.
 */
export function aimedAt(seen: Seen, point: VoxelPoint): Seen | null {
  const x = point.x - seen.weapon.x;
  const y = point.y - seen.weapon.y;
  const ahead = x * seen.forwardX + y * seen.forwardY;
  if (ahead < NEAREST_AHEAD) {
    return null;
  }
  return {
    ...seen,
    given: {
      a: (y * seen.forwardX - x * seen.forwardY) / ahead,
      b: (point.z - seen.weapon.z) / ahead,
      ahead,
    },
  };
}

/** TCOMBAT, What a shot hits, What it hits: what stopped a shot. */
export type ShotStop =
  /** The body at this place of the bodies handed in. */
  | { readonly kind: 'body'; readonly body: number }
  /** The Edge piece on this Edge, of the kind with this identifier. */
  | { readonly kind: 'edge'; readonly edge: EdgePosition; readonly piece: string }
  /** The Tile object whose north-west Tile this is, of the kind with this identifier. */
  | { readonly kind: 'tile'; readonly tile: TilePosition; readonly piece: string }
  | { readonly kind: 'ground' }
  /** Nothing: the shot ended at the rim of the Combat map. */
  | { readonly kind: 'rim' };

export interface ShotEnd {
  /** The point at which the shot ended. */
  readonly at: VoxelPoint;
  readonly stop: ShotStop;
}

/**
 * TCOMBAT, What a shot hits, What it hits: where a shot that leaves the middle of the Weapon voxel along a line ends:
 * at the first thing that stops the line, i.e. a Voxel of a body, a standing Voxel of a Piece that stops a shot, or
 * the ground, or else at the rim of the Combat map. `bodies` are those that stop a shot: of every Combatant Able to
 * fight but the shooter. TCOMBAT, Bodies: a body in which that Weapon voxel lies stops no line from it.
 */
export function traceShot(
  ground: VoxelGround,
  weapon: VoxelPoint,
  line: ShotLine,
  bodies: readonly Body[],
): ShotEnd {
  const { x: wx, y: wy, z: wz } = weapon;
  const { dx, dy, dz } = line;
  const pointAt = (along: number): VoxelPoint => ({
    x: wx + dx * along,
    y: wy + dy * along,
    z: Math.max(0, wz + dz * along),
  });
  // The ground, or else the rim of the Combat map, ends the line where nothing stops it sooner.
  let limit = dz < 0 ? -wz / dz : Infinity;
  let last: ShotStop = { kind: 'ground' };
  const east = ground.width * TILE_VOXELS;
  const south = ground.height * TILE_VOXELS;
  const rim = Math.min(
    dx > 0 ? (east - wx) / dx : dx < 0 ? -wx / dx : Infinity,
    dy > 0 ? (south - wy) / dy : dy < 0 ? -wy / dy : Infinity,
  );
  if (rim < limit) {
    limit = rim;
    last = { kind: 'rim' };
  }
  bodies.forEach((body, place) => {
    if (holdsWeapon(body, weapon)) {
      return;
    }
    const met = bodyMet(body, wx, wy, wz, dx, dy, dz);
    if (met < limit) {
      limit = met;
      last = { kind: 'body', body: place };
    }
  });
  let metAt = Infinity;
  let voxelX = 0;
  let voxelY = 0;
  let voxelZ = 0;
  if (dx !== 0 || dy !== 0) {
    walkPieces(ground, wx, wy, dx, dy, 0, limit, (grid, place, near, far, key) => {
      const met = runMet(
        grid.runs,
        grid.first[place] as number,
        grid.first[place + 1] as number,
        wz,
        dz,
        Math.max(near, 0),
        far,
      );
      if (met === Infinity) {
        return false;
      }
      metAt = met;
      voxelX = key % east;
      voxelY = Math.floor(key / east);
      voxelZ = runMetZ;
      return true;
    });
  }
  // A Piece and a body that fill one Voxel are met at once, and there the Piece is the one a line meets.
  if (metAt <= limit) {
    const piece = pieceHolding(ground, voxelX, voxelY, voxelZ);
    if (piece !== null) {
      const stop: ShotStop =
        piece.edge !== null
          ? { kind: 'edge', edge: piece.edge, piece: piece.form.kind.id }
          : {
              kind: 'tile',
              tile: { x: piece.object?.x ?? 0, y: piece.object?.y ?? 0 },
              piece: piece.form.kind.id,
            };
      return { at: pointAt(metAt), stop };
    }
  }
  return { at: pointAt(limit), stop: last };
}
