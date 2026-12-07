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
import { holdsWeapon, type Body, type VoxelPoint } from './bodies.ts';
import type { EdgePosition, TilePosition } from './map.ts';
import { TILE_VOXELS } from './pieces.ts';
import { probeCount, probing } from './probes.ts';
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
export type TileVisit = (grid: TileGrid, near: number, far: number) => boolean;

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

// ---------------------------------------------------------------------------------------------------------------
// What a shooter sees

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
  /** TCOMBAT, What a shot hits, Aim point: the Aim point, as a point of the plane. */
  readonly aimA: number;
  readonly aimB: number;
  /** How far forward of the Weapon voxel the Aim point lies on the body, in Voxels. */
  readonly aimAhead: number;
  /** The `a` at which the first slice starts, and how wide each slice is. */
  readonly from: number;
  readonly step: number;
  /** The `b` at which the first slope of every slice starts, and how high each slope is. */
  readonly low: number;
  readonly rise: number;
  /** For each slice: the slopes at which the body is seen, the bit `j` for the slope `j` from the lowest. */
  readonly masks: Int32Array;
}

const NO_SLICES = new Int32Array(0);

/** What a shooter sees of a body that nothing of it reaches. */
function hidden(weapon: VoxelPoint, forwardX: number, forwardY: number): Seen {
  return {
    visible: false,
    share: 0,
    weapon,
    forwardX,
    forwardY,
    aimA: 0,
    aimB: 0,
    aimAhead: 0,
    from: 0,
    step: 0,
    low: 0,
    rise: 0,
    masks: NO_SLICES,
  };
}

/**
 * The level direction, one Voxel long, from the Weapon voxel toward the middle of a body; toward east where the two
 * are one point seen from above.
 */
function forwardOf(weapon: VoxelPoint, body: Body): { x: number; y: number; distance: number } {
  const dx = body.midX - weapon.x;
  const dy = body.midY - weapon.y;
  const distance = Math.hypot(dx, dy);
  return distance === 0 ? { x: 1, y: 0, distance } : { x: dx / distance, y: dy / distance, distance };
}

/**
 * How near ahead of the Weapon voxel, in Voxels, a part of a body still shows in the plane: what lies nearer, beside
 * the Weapon voxel, or behind it is left out, because a direction toward it is no point of the plane.
 */
const NEAREST_AHEAD = 0.25;

/** How far sideways, upward, and downward, as a tangent, a body that is so cut is looked at: 80° to any side. */
const WIDEST_ASIDE = Math.tan((80 * Math.PI) / 180);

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
  /** Where the line enters each, along the line. */
  readonly near: Float64Array;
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

/** What `bodyMet` found of the last line that met a body: the Voxel it met, each coordinate a whole number of Voxels. */
let metX = 0;
let metY = 0;
let metZ = 0;

/**
 * Where a line that leaves (`wx`, `wy`, `wz`) toward (`dx`, `dy`, `dz`) first meets a Voxel of a body, along the line;
 * Infinity where it meets none. `metX`, `metY`, and `metZ` then hold that Voxel.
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
        metX = x;
        metY = y;
        metZ = runMetZ;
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
 * The body is looked at along `slices` upright slices. With `every` above 1, one slice of every `every` is looked
 * along first, and the others only as these leave open, which the Tactical AI asks for where it weighs many Tiles: a
 * body of which they show nothing counts as hidden, and one of which they show everything is taken to stand in the
 * open.
 */
export function sightOf(
  ground: VoxelGround | null,
  weapon: VoxelPoint,
  body: Body,
  others: readonly Body[],
  forward?: { readonly x: number; readonly y: number },
  slices = SLICES,
  every = 1,
): Seen {
  if (probing.on) {
    probeCount('sight.body');
  }
  const toward = forwardOf(weapon, body);
  const forwardX = forward?.x ?? toward.x;
  const forwardY = forward?.y ?? toward.y;
  const { x: wx, y: wy, z: wz } = weapon;
  if (holdsWeapon(body, weapon) || !spanOf(weapon, forwardX, forwardY, body)) {
    return hidden(weapon, forwardX, forwardY);
  }
  const from = spanMin;
  const step = (spanMax - spanMin) / slices;
  // The slopes between which the body lies: those to its foot and to its top, where it is nearest and farthest.
  const top = body.shape.top - wz;
  const least = Math.max(Math.min(-wz / spanNear, -wz / spanFar), -WIDEST_ASIDE);
  const most = Math.min(Math.max(top / spanNear, top / spanFar), WIDEST_ASIDE);
  if (!(most > least)) {
    return hidden(weapon, forwardX, forwardY);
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
  /** Looks along one slice, past the Pieces of `pieces`: 0 where the body has no Voxel column on it, 1 where all of it there is hidden, 2 where a part is, and 3 where none is. */
  const lookAlong = (slice: number, pieces: VoxelGround | null): number => {
    const a = from + (slice + 0.5) * step;
    const dx = forwardX - a * forwardY;
    const dy = forwardY + a * forwardX;
    const last = columnsOf(body, wx, wy, dx, dy, keyWidth, looked);
    const count = looked.count;
    if (count === 0) {
      return 0;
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
      return 1;
    }
    masks[slice] = seen;
    const bits = bitsOf(seen);
    shown += bits;
    sumA += bits * a;
    for (let left = seen; left !== 0; left &= left - 1) {
      sumB += 31 - Math.clz32(left & -left);
    }
    return seen === all ? 3 : 2;
  };
  if (ground === null || every <= 1) {
    for (let slice = 0; slice < slices; slice += 1) {
      lookAlong(slice, ground);
    }
  } else {
    // A first look along one slice of every `every`: where the Pieces hide all of the body on each of them, the body
    // counts as hidden, and where they hide nothing on any of them, the slices between are looked along without them.
    const start = every >> 1;
    let hides = false;
    let shows = false;
    for (let slice = start; slice < slices; slice += every) {
      const found = lookAlong(slice, ground);
      hides ||= found === 1 || found === 2;
      shows ||= found === 2 || found === 3;
    }
    if (hides && !shows) {
      return hidden(weapon, forwardX, forwardY);
    }
    const pieces = shows && !hides ? null : ground;
    for (let slice = 0; slice < slices; slice += 1) {
      if ((slice - start) % every !== 0) {
        lookAlong(slice, pieces);
      }
    }
  }
  if (shown === 0) {
    return hidden(weapon, forwardX, forwardY);
  }
  // TCOMBAT, What a shot hits, Aim point: the middle of what the shooter sees of its target, as that part appears
  // from its Weapon voxel.
  let aimA = sumA / shown;
  let aimB = least + (sumB / shown + 0.5) * rise;
  let aimAhead = Math.max(NEAREST_AHEAD, (body.midX - wx) * forwardX + (body.midY - wy) * forwardY);
  const middleSlice = Math.min(slices - 1, Math.max(0, Math.floor((aimA - from) / step)));
  const middleSlope = Math.min(SLOPES - 1, Math.max(0, Math.floor((aimB - least) / rise)));
  if ((((masks[middleSlice] as number) >>> middleSlope) & 1) === 0) {
    // Where that middle lies on no Voxel of the target that the shooter sees, the Aim point is the middle of the
    // Voxel it sees that appears nearest to it.
    let nearest = Infinity;
    let nearA = aimA;
    let nearB = aimB;
    for (let slice = 0; slice < slices; slice += 1) {
      const a = from + (slice + 0.5) * step;
      for (let left = masks[slice] as number; left !== 0; left &= left - 1) {
        const b = least + (31 - Math.clz32(left & -left) + 0.5) * rise;
        const apart = (a - aimA) * (a - aimA) + (b - aimB) * (b - aimB);
        if (apart < nearest) {
          nearest = apart;
          nearA = a;
          nearB = b;
        }
      }
    }
    aimA = nearA;
    aimB = nearB;
    const met = bodyMet(body, wx, wy, wz, forwardX - nearA * forwardY, forwardY + nearA * forwardX, nearB);
    if (met < Infinity) {
      const x = metX + 0.5 - wx;
      const y = metY + 0.5 - wy;
      const ahead = x * forwardX + y * forwardY;
      if (ahead >= NEAREST_AHEAD) {
        aimA = (y * forwardX - x * forwardY) / ahead;
        aimB = (metZ + 0.5 - wz) / ahead;
        aimAhead = ahead;
      }
    }
  }
  return {
    visible: true,
    share: Math.min(1, shown / whole),
    weapon,
    forwardX,
    forwardY,
    aimA,
    aimB,
    aimAhead,
    from,
    step,
    low: least,
    rise,
    masks,
  };
}

/** The radius, in the plane, of the disc in which a shot of a Spread in degrees lies around its Aim point. */
export function spreadRadius(spread: number): number {
  return Math.tan((Math.min(Math.max(spread, 0), WIDEST_SPREAD) * Math.PI) / 180);
}

/** How much of the slopes from `from` to `to`, each a place among the slopes that need not be whole, is seen. */
function seenBetween(mask: number, from: number, to: number): number {
  const low = Math.max(from, 0);
  const high = Math.min(to, SLOPES);
  if (!(high > low)) {
    return 0;
  }
  const first = Math.floor(low);
  const last = Math.min(SLOPES - 1, Math.floor(high));
  if (first === last) {
    return ((mask >>> first) & 1) * (high - low);
  }
  let seen = ((mask >>> first) & 1) * (first + 1 - low) + ((mask >>> last) & 1) * (high - last);
  if (last - first > 1) {
    seen += bitsOf(mask & slopesBetween(first + 1, last - 1));
  }
  return seen;
}

/** The area that what is seen of a body fills of the disc of a radius around a point of the plane. */
function filled(seen: Seen, a: number, b: number, radius: number, samples: number): number {
  const slices = seen.masks.length;
  const left = Math.max(seen.from, a - radius);
  const right = Math.min(seen.from + seen.step * slices, a + radius);
  if (right <= left) {
    return 0;
  }
  const width = (right - left) / samples;
  let sum = 0;
  for (let sample = 0; sample < samples; sample += 1) {
    const at = left + (sample + 0.5) * width;
    const slice = Math.min(slices - 1, Math.floor((at - seen.from) / seen.step));
    const mask = seen.masks[slice] as number;
    if (mask === 0) {
      continue;
    }
    const half = Math.sqrt(radius * radius - (at - a) * (at - a));
    sum += seenBetween(mask, (b - half - seen.low) / seen.rise, (b + half - seen.low) / seen.rise);
  }
  return sum * seen.rise * width;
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
export function chanceToReach(seen: Seen, a: number, b: number, spread: number, samples = SAMPLES): number {
  if (!seen.visible) {
    return 0;
  }
  const radius = spreadRadius(spread);
  if (radius < 1e-12) {
    // A shot that strays nowhere goes to the point itself.
    return seenAt(seen, a, b) ? 1 : 0;
  }
  const chance =
    (filled(seen, a, b, radius, samples) + 2 * filled(seen, a, b, radius / 2, samples)) /
    (1.5 * Math.PI * radius * radius);
  return Math.min(1, Math.max(0, chance));
}

/**
 * TCOMBAT, What a shot hits: the Hit chance of a shot with a Spread in degrees at what the shooter sees of its target:
 * the Probability that the shot hits its target, as Round down to thousandths gives it, from 0 to 1000. The shot is
 * aimed at the Aim point.
 */
export function hitChanceOf(seen: Seen, spread: number, samples = SAMPLES): number {
  return Math.floor(1000 * chanceToReach(seen, seen.aimA, seen.aimB, spread, samples));
}

/** The least radius, in the plane, of the discs at which `hitChances` gives a Hit chance: that of a Spread of 0.25°. */
const GRID_LEAST = Math.tan((0.25 * Math.PI) / 180);

/**
 * How many those discs are. Each radius is the one before it times the square root of 2, so that half a radius lies
 * two places before it, and the greatest is that of a Spread of about 66°.
 */
export const GRID_SIZE = 19;

/** The radii from the place −2 on, so that the one of a place stands 2 places after it. */
const GRID_RADII = Float64Array.from({ length: GRID_SIZE + 2 }, (_, at) => {
  const place = at - 2;
  return GRID_LEAST * (place % 2 === 0 ? 1 : Math.SQRT2) * 2 ** Math.floor(place / 2);
});

/** The radius at a place among them. A place below 0 gives half the radius two places after it. */
const gridRadius = (place: number): number => GRID_RADII[place + 2] as number;

/**
 * Where a Spread in degrees lies among the discs of `hitChances`: the place of the greatest of them that is at most as
 * wide as the disc of the Spread, with how far the Spread lies from it toward the next, from 0 to 1. A Spread below
 * the least of them counts as the least, and one above the greatest as the greatest.
 */
export function gridPlace(spread: number): { readonly place: number; readonly part: number } {
  const at = Math.min(GRID_SIZE - 1, Math.max(0, 2 * Math.log2(spreadRadius(spread) / GRID_LEAST)));
  const place = Math.min(GRID_SIZE - 2, Math.floor(at));
  return { place, part: at - place };
}

/**
 * TCOMBAT, What a shot hits: the Hit chance, in thousandths, of a shot at what a shooter sees of its target, for each
 * of `GRID_SIZE` discs, from which the Hit chance at any Spread is read by `gridPlace`; null where the shooter has no
 * Line of fire. The Tactical AI weighs many Tiles by it, so it is worked out once for each way two bodies stand to
 * each other, and not for each shooter. The part of a disc that is filled serves twice: for its own Hit chance, and as
 * the inner disc of the one two places after it.
 */
export function hitChances(seen: Seen, samples = SAMPLES): Uint16Array | null {
  if (!seen.visible) {
    return null;
  }
  const chances = new Uint16Array(GRID_SIZE);
  // A disc that reaches the farthest of what is seen holds all of it, which is then measured once and not again for
  // each wider disc.
  const { aimA, aimB, masks } = seen;
  let all = 0;
  for (let slice = 0; slice < masks.length; slice += 1) {
    all += bitsOf(masks[slice] as number);
  }
  all *= seen.step * seen.rise;
  const farthest = Math.hypot(
    Math.max(aimA - seen.from, seen.from + seen.step * masks.length - aimA),
    Math.max(aimB - seen.low, seen.low + seen.rise * SLOPES - aimB),
  );
  const fill = (radius: number): number =>
    radius >= farthest ? all : filled(seen, aimA, aimB, radius, samples);
  let twoBefore = fill(gridRadius(-2));
  let oneBefore = fill(gridRadius(-1));
  for (let place = 0; place < GRID_SIZE; place += 1) {
    const radius = gridRadius(place);
    const whole = fill(radius);
    const chance = (whole + 2 * twoBefore) / (1.5 * Math.PI * radius * radius);
    chances[place] = Math.floor(1000 * Math.min(1, Math.max(0, chance)));
    twoBefore = oneBefore;
    oneBefore = whole;
  }
  return chances;
}

/** A direction of the plane of what a shooter sees, as the line it stands for goes: for each Voxel forward. */
export interface ShotLine {
  /** Toward east and toward south. */
  readonly dx: number;
  readonly dy: number;
  /** Upward. */
  readonly dz: number;
}

/**
 * TCOMBAT, What a shot hits, Direction: the line of a shot aimed at the Aim point of what its shooter sees of its
 * target, turned aside by `distance`, as a share of the Spread from 0 to 1, toward `bearing`, an angle in radians
 * round the line to the Aim point.
 */
export function shotLine(seen: Seen, spread: number, distance: number, bearing: number): ShotLine {
  const radius = spreadRadius(spread) * distance;
  const a = seen.aimA + radius * Math.cos(bearing);
  const b = seen.aimB + radius * Math.sin(bearing);
  return { dx: seen.forwardX - a * seen.forwardY, dy: seen.forwardY + a * seen.forwardX, dz: b };
}

/**
 * TCOMBAT, What a shot hits, Aim point: the Aim point of what a shooter sees of a body, as a point in Voxels: the
 * point of the line from the middle of its Weapon voxel to the Aim point that lies as far forward as the middle of the
 * body, or, where the Aim point is the middle of a Voxel, that middle. Null where the shooter sees nothing of the body.
 */
export function aimPointOf(seen: Seen): VoxelPoint | null {
  if (!seen.visible) {
    return null;
  }
  const { weapon } = seen;
  const line = shotLine(seen, 0, 0, 0);
  return {
    x: weapon.x + line.dx * seen.aimAhead,
    y: weapon.y + line.dy * seen.aimAhead,
    z: weapon.z + line.dz * seen.aimAhead,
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
