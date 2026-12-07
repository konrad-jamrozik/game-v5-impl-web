/**
 * TCOMBAT, Line of fire, and What a shot hits: what a shooter sees of a body from its Weapon voxel, the Aim point, the
 * Hit chance, and where a shot ends. Everything is measured in Voxels, as `bodies.ts` places them.
 *
 * A shooter looks from the middle of its Weapon voxel, and every direction it looks or shoots in is a point of a
 * plane: the plane that stands upright one Voxel in front of the Weapon voxel, square to the level direction toward
 * the middle of the body it looks at. A point of that plane is how far the direction goes sideways, `a`, and upward,
 * `b`, for each Voxel it goes forward, so a line from the Weapon voxel is `weapon + s × (forward + a × right + b × up)`.
 * An angle is measured in that plane as its tangent, i.e. the plane is treated as flat: a Spread is a small angle, so
 * a shot that may stray by a Spread lies in the disc of the radius tan(Spread) around its Aim point.
 *
 * What stops a line stands on the ground and is as high in every upright cut, so in the cut of one `a` each thing
 * hides everything behind it below one slope `b`. What the shooter sees of a body is therefore worked out in narrow
 * upright slices: in each, the body shows from the greatest slope that the ground and the things in front of it hide
 * up to the slope of its top.
 */
import { BODY_PARTS, BODY_REACH, TILE_VOXELS, type Body, type VoxelPoint } from './bodies.ts';
import type { EdgePosition, TilePosition } from './map.ts';
import { FULL_HEIGHT } from './pieces.ts';

/** TCOMBAT, Line of fire, Pieces: how high the Pieces of a ground stop a line, in Voxels as `stopsBelow` gives them. */
export interface FireGround {
  /** The size of the Combat map, in Tiles. */
  readonly width: number;
  readonly height: number;
  /**
   * The Height of the Edge piece on the west Edge of the Tile in column `x` of row `y`, at `y × (width + 1) + x`; the
   * column `width` holds the east Edges of the last column.
   */
  readonly westHeight: Uint8Array;
  /** The same for its north Edge, at `y × width + x`; the row `height` holds the south Edges of the last row. */
  readonly northHeight: Uint8Array;
  /** The Height of the Tile object on the Tile, at `y × width + x`. */
  readonly tileHeight: Uint8Array;
  /**
   * TCOMBAT, Pieces, Voxel columns: the broken Voxel columns of the Edge piece on each west Edge, at the place of
   * `westHeight`: the bit `i` for the Voxel column `i` from the north; 0 where all of them stand.
   */
  readonly westBroken: Uint8Array;
  /** The same for each north Edge, at the place of `northHeight`: the bit `i` for the Voxel column `i` from the west. */
  readonly northBroken: Uint8Array;
  /** For each Tile: 1 where a Voxel column of its Tile object is broken. */
  readonly tileGap: Uint8Array;
  /**
   * The broken Voxel columns of the Tile object on each Tile, row by row from the north, at `7 × tile + row`: the bit
   * `i` for the Voxel column `i` from the west.
   */
  readonly tileRows: Uint8Array;
}

/**
 * TCOMBAT, Line of fire, Pieces: whether the Voxel column of an Edge piece that a line crosses is broken, so that the
 * line goes through the gap. `broken` holds the broken Voxel columns of the Edge piece as bits, and `along` is where
 * the line crosses the Edge, in Voxels from its north or its west end.
 */
const crossesGap = (broken: number, along: number): boolean =>
  ((broken >> Math.min(TILE_VOXELS - 1, Math.max(0, Math.floor(along)))) & 1) === 1;

/**
 * TCOMBAT, Line of fire, Pieces: the standing Voxel columns of a Tile object with broken ones that a level line passes
 * over, in the order it meets them: for each, where the line enters it and where it leaves it, along the line, one
 * after the other in one list. The line is over the Tile from `from` to `to` along it.
 */
function standingSpans(
  ground: FireGround,
  tileX: number,
  tileY: number,
  wx: number,
  wy: number,
  dx: number,
  dy: number,
  from: number,
  to: number,
): number[] {
  const west = tileX * TILE_VOXELS;
  const north = tileY * TILE_VOXELS;
  // Where the line passes from one Voxel column to the next: at each line between two of them.
  const cuts = [from, to];
  for (let line = 1; line < TILE_VOXELS; line += 1) {
    if (dx !== 0) {
      const at = (west + line - wx) / dx;
      if (at > from && at < to) {
        cuts.push(at);
      }
    }
    if (dy !== 0) {
      const at = (north + line - wy) / dy;
      if (at > from && at < to) {
        cuts.push(at);
      }
    }
  }
  cuts.sort((a, b) => a - b);
  const rows = (tileY * ground.width + tileX) * TILE_VOXELS;
  const spans: number[] = [];
  for (let place = 0; place + 1 < cuts.length; place += 1) {
    const near = cuts[place] as number;
    const far = cuts[place + 1] as number;
    if (far <= near) {
      continue;
    }
    const middle = (near + far) / 2;
    const column = Math.min(TILE_VOXELS - 1, Math.max(0, Math.floor(wx + dx * middle - west)));
    const row = Math.min(TILE_VOXELS - 1, Math.max(0, Math.floor(wy + dy * middle - north)));
    if ((((ground.tileRows[rows + row] as number) >> column) & 1) === 0) {
      spans.push(near, far);
    }
  }
  return spans;
}

/**
 * How much further along a line than a body an Edge may lie and still be met before it. A body reaches the rim of its
 * Tile, where it touches the Edge piece that stands there: a line from beyond that Edge meets the Edge piece first.
 */
const TOUCH = 1e-9;

/** In how many upright slices what a shooter sees of a body is worked out. */
export const SLICES = 32;

/** At how many places across a disc the part of it that a body fills is measured. */
const SAMPLES = 48;

/** The widest angle, in degrees, a Spread is taken to be when its disc is formed. */
const WIDEST_SPREAD = 89;

/**
 * TCOMBAT, Line of fire: what a shooter sees of a body: the part of the body that straight lines from the middle of
 * its Weapon voxel reach before anything stops them.
 */
export interface Seen {
  /** Whether some line reaches the body, i.e. whether the shooter has a Line of fire to it. */
  readonly visible: boolean;
  /** The share of the body that is seen, from 0 to 1: of what would show if nothing but the ground were in the way. */
  readonly share: number;
  /** The middle of the Weapon voxel. */
  readonly weapon: VoxelPoint;
  /** The level direction of the plane, toward the middle of the body: one Voxel long. */
  readonly forwardX: number;
  readonly forwardY: number;
  /** TCOMBAT, What a shot hits, Aim point: the middle of what is seen, as a point of the plane. */
  readonly aimA: number;
  readonly aimB: number;
  /** The `a` at which the first slice starts, and how wide each slice is. */
  readonly from: number;
  readonly step: number;
  /** For each slice: the slopes `b` between which the body shows; none where `hi` is not above `lo`. */
  readonly lo: Float64Array;
  readonly hi: Float64Array;
}

const NO_SLICES = new Float64Array(0);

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
    from: 0,
    step: 0,
    lo: NO_SLICES,
    hi: NO_SLICES,
  };
}

/** The slope below which a thing `high` Voxels high hides what lies behind it, met from `near` to `far` along a line. */
function topSlope(high: number, weaponZ: number, near: number, far: number): number {
  if (high >= FULL_HEIGHT) {
    return Infinity;
  }
  // A line that climbs is lowest where it enters the thing, and one that falls where it leaves it.
  return high > weaponZ ? (near > 0 ? (high - weaponZ) / near : Infinity) : (high - weaponZ) / far;
}

/** Where the last line asked of `crossBody` enters and leaves the body, along the line. */
let crossNear = 0;
let crossFar = 0;

/**
 * Whether the level line from (`wx`, `wy`) toward (`dx`, `dy`) passes over a body, seen from above. Where it does,
 * `crossNear` and `crossFar` hold where it enters the body and where it leaves it, along the line and not before its
 * start.
 */
function crossBody(wx: number, wy: number, dx: number, dy: number, body: Body): boolean {
  let near = Infinity;
  let far = -Infinity;
  for (const [halfX, halfY] of BODY_PARTS) {
    let enter = -Infinity;
    let leave = Infinity;
    if (dx !== 0) {
      const one = (body.x - halfX - wx) / dx;
      const other = (body.x + halfX - wx) / dx;
      enter = Math.min(one, other);
      leave = Math.max(one, other);
    } else if (wx < body.x - halfX || wx > body.x + halfX) {
      continue;
    }
    if (dy !== 0) {
      const one = (body.y - halfY - wy) / dy;
      const other = (body.y + halfY - wy) / dy;
      enter = Math.max(enter, Math.min(one, other));
      leave = Math.min(leave, Math.max(one, other));
    } else if (wy < body.y - halfY || wy > body.y + halfY) {
      continue;
    }
    if (leave > enter && leave > 0) {
      near = Math.min(near, Math.max(enter, 0));
      far = Math.max(far, leave);
    }
  }
  crossNear = near;
  crossFar = far;
  return far > near;
}

/**
 * TCOMBAT, Line of fire, Pieces: the greatest slope below which the Pieces hide what lies behind them along the level
 * line from (`wx`, `wy`) toward (`dx`, `dy`), as far as `limit` along it; −Infinity where none stands there, and
 * Infinity where one of Full Height does. An Edge piece stands on its Edge, with no thickness, and a Tile object
 * fills its Tile, each where its Voxel columns stand and nowhere else. `inside` says that the line may start over a
 * Tile object, as a line from a Blast point does, so that the Tile it starts over counts too; a line from a Weapon
 * voxel starts over none.
 */
export function piecesHorizon(
  ground: FireGround,
  wx: number,
  wy: number,
  weaponZ: number,
  dx: number,
  dy: number,
  limit: number,
  inside = false,
): number {
  const { width, height, westHeight, northHeight, tileHeight, westBroken, northBroken, tileGap } = ground;
  let tileX = Math.floor(wx / TILE_VOXELS);
  let tileY = Math.floor(wy / TILE_VOXELS);
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const spanX = dx === 0 ? Infinity : TILE_VOXELS / Math.abs(dx);
  const spanY = dy === 0 ? Infinity : TILE_VOXELS / Math.abs(dy);
  let nextX = dx === 0 ? Infinity : ((dx > 0 ? tileX + 1 : tileX) * TILE_VOXELS - wx) / dx;
  let nextY = dy === 0 ? Infinity : ((dy > 0 ? tileY + 1 : tileY) * TILE_VOXELS - wy) / dy;
  let horizon = -Infinity;
  let at = 0;
  let within = inside && tileX >= 0 && tileY >= 0 && tileX < width && tileY < height;
  for (;;) {
    if (within) {
      const tile = tileY * width + tileX;
      const object = tileHeight[tile] as number;
      if (object !== 0) {
        const leaves = Math.min(nextX, nextY);
        if (tileGap[tile] === 0) {
          if (object >= FULL_HEIGHT) {
            return Infinity;
          }
          horizon = Math.max(horizon, topSlope(object, weaponZ, at, leaves));
        } else {
          const spans = standingSpans(ground, tileX, tileY, wx, wy, dx, dy, at, leaves);
          for (let place = 0; place < spans.length; place += 2) {
            if (object >= FULL_HEIGHT) {
              return Infinity;
            }
            horizon = Math.max(
              horizon,
              topSlope(object, weaponZ, spans[place] as number, spans[place + 1] as number),
            );
          }
        }
      }
    }
    let edge: number;
    if (nextX <= nextY) {
      at = nextX;
      if (at > limit + TOUCH) {
        break;
      }
      const place = tileY * (width + 1) + (dx > 0 ? tileX + 1 : tileX);
      edge = westHeight[place] as number;
      if (
        edge !== 0 &&
        westBroken[place] !== 0 &&
        crossesGap(westBroken[place] as number, wy + dy * at - tileY * TILE_VOXELS)
      ) {
        edge = 0;
      }
      tileX += stepX;
      nextX += spanX;
    } else {
      at = nextY;
      if (at > limit + TOUCH) {
        break;
      }
      const place = (dy > 0 ? tileY + 1 : tileY) * width + tileX;
      edge = northHeight[place] as number;
      if (
        edge !== 0 &&
        northBroken[place] !== 0 &&
        crossesGap(northBroken[place] as number, wx + dx * at - tileX * TILE_VOXELS)
      ) {
        edge = 0;
      }
      tileY += stepY;
      nextY += spanY;
    }
    if (edge !== 0) {
      if (edge >= FULL_HEIGHT) {
        return Infinity;
      }
      horizon = Math.max(horizon, (edge - weaponZ) / at);
    }
    if (tileX < 0 || tileY < 0 || tileX >= width || tileY >= height) {
      break;
    }
    within = true;
  }
  return horizon;
}

/**
 * The level direction, one Voxel long, from the Weapon voxel toward the middle of a body; toward east where the two
 * are one point seen from above.
 */
function forwardOf(weapon: VoxelPoint, body: Body): { x: number; y: number; distance: number } {
  const dx = body.x - weapon.x;
  const dy = body.y - weapon.y;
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

/** The corners of a part of a body, going round it: by which sign each lies toward east and toward south. */
const CORNERS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

/**
 * How far a body reaches sideways in the plane whose level direction is (`forwardX`, `forwardY`): the least and the
 * greatest `a` of its corners. Of a body that lies partly beside or behind the Weapon voxel, e.g. one that touches
 * it, only the part ahead of it counts, no wider than `WIDEST_ASIDE`, and `steepest` is then the greatest slope at
 * which it is looked at, and otherwise Infinity; null when no part lies ahead.
 */
function spanOf(
  weapon: VoxelPoint,
  forwardX: number,
  forwardY: number,
  body: Body,
): { min: number; max: number; steepest: number } | null {
  let min = Infinity;
  let max = -Infinity;
  let cut = false;
  for (const [halfX, halfY] of BODY_PARTS) {
    let lastAhead = 0;
    let lastAside = 0;
    // Each corner, after the one before it round the part: the last of them comes first, to close the round.
    for (let place = -1; place < CORNERS.length; place += 1) {
      const [signX, signY] = CORNERS[(place + CORNERS.length) % CORNERS.length] as readonly [number, number];
      const x = body.x + signX * halfX - weapon.x;
      const y = body.y + signY * halfY - weapon.y;
      const ahead = x * forwardX + y * forwardY - NEAREST_AHEAD;
      // The direction to the right of the level direction is (−forwardY, forwardX).
      const aside = y * forwardX - x * forwardY;
      if (place >= 0) {
        if (ahead >= 0) {
          const a = aside / (ahead + NEAREST_AHEAD);
          min = Math.min(min, a);
          max = Math.max(max, a);
        } else {
          cut = true;
        }
        if (ahead < 0 !== lastAhead < 0) {
          // The side of the part from the corner before to this one crosses the nearest that shows.
          const share = lastAhead / (lastAhead - ahead);
          const a = (lastAside + (aside - lastAside) * share) / NEAREST_AHEAD;
          min = Math.min(min, a);
          max = Math.max(max, a);
        }
      }
      lastAhead = ahead;
      lastAside = aside;
    }
  }
  if (max <= min) {
    return null;
  }
  return cut
    ? { min: Math.max(min, -WIDEST_ASIDE), max: Math.min(max, WIDEST_ASIDE), steepest: WIDEST_ASIDE }
    : { min, max, steepest: Infinity };
}

/** Whether a place lies over a body, seen from above: within its column. */
const over = (body: Body, x: number, y: number): boolean =>
  BODY_PARTS.some(([halfX, halfY]) => Math.abs(x - body.x) < halfX && Math.abs(y - body.y) < halfY);

/**
 * TCOMBAT, Bodies: whether the Weapon voxel of another Combatant, given by its middle, lies in a body. Such a body
 * stops no line from that Weapon voxel, so that a Combatant that leans over another does not shoot into it.
 */
export const holdsWeapon = (body: Body, weapon: VoxelPoint): boolean =>
  weapon.z < body.height && over(body, weapon.x, weapon.y);

/**
 * TCOMBAT, Line of fire: what a shooter sees of a body from the middle of its Weapon voxel, in the plane whose level
 * direction is given, or else points toward the middle of the body. `ground` holds the Pieces in the way, or is null
 * where none stands between the two, and `others` are the bodies that stop a line: those of every other Combatant
 * Able to fight but the shooter and the one looked at.
 *
 * TCOMBAT, Bodies: a body in which the Weapon voxel lies stops no line from it: of the others it hides nothing, and
 * the body looked at is reached by no line, so the shooter sees nothing of it. Nothing is seen either of a body over
 * which the Weapon voxel stands higher than the body is, e.g. a Kneeling one: a line straight down is none of the
 * plane.
 */
export function sightOf(
  ground: FireGround | null,
  weapon: VoxelPoint,
  body: Body,
  others: readonly Body[],
  forward?: { readonly x: number; readonly y: number },
  slices = SLICES,
): Seen {
  const toward = forwardOf(weapon, body);
  const forwardX = forward?.x ?? toward.x;
  const forwardY = forward?.y ?? toward.y;
  const { x: wx, y: wy, z: weaponZ } = weapon;
  if (over(body, wx, wy)) {
    return hidden(weapon, forwardX, forwardY);
  }
  const span = spanOf(weapon, forwardX, forwardY, body);
  if (span === null) {
    return hidden(weapon, forwardX, forwardY);
  }
  // The other bodies that a line toward the body can meet before it: those not wholly behind the Weapon voxel, and
  // none in which the Weapon voxel lies.
  const inFront = others.filter(
    (other) =>
      (other.x - wx) * forwardX + (other.y - wy) * forwardY > -BODY_REACH && !holdsWeapon(other, weapon),
  );
  const step = (span.max - span.min) / slices;
  const lo = new Float64Array(slices);
  const hi = new Float64Array(slices);
  let whole = 0;
  let area = 0;
  let sumA = 0;
  let sumB = 0;
  for (let slice = 0; slice < slices; slice += 1) {
    const a = span.min + (slice + 0.5) * step;
    const dx = forwardX - a * forwardY;
    const dy = forwardY + a * forwardX;
    if (!crossBody(wx, wy, dx, dy, body)) {
      continue;
    }
    const near = crossNear;
    const top = Math.min(topSlope(body.height, weaponZ, near, crossFar), span.steepest);
    // TCOMBAT, Line of fire, Ground: the ground hides the body below the slope to its foot.
    const foot = Math.max(-weaponZ / near, -span.steepest);
    if (top <= foot) {
      continue;
    }
    whole += top - foot;
    let horizon = ground === null ? -Infinity : piecesHorizon(ground, wx, wy, weaponZ, dx, dy, near);
    for (const other of inFront) {
      if (horizon === Infinity) {
        break;
      }
      if (crossBody(wx, wy, dx, dy, other) && crossNear < near) {
        horizon = Math.max(horizon, topSlope(other.height, weaponZ, crossNear, crossFar));
      }
    }
    const bottom = Math.max(foot, horizon);
    if (top > bottom) {
      lo[slice] = bottom;
      hi[slice] = top;
      area += top - bottom;
      sumA += (top - bottom) * a;
      sumB += (top * top - bottom * bottom) / 2;
    }
  }
  if (area <= 0) {
    return hidden(weapon, forwardX, forwardY);
  }
  return {
    visible: true,
    share: Math.min(1, area / whole),
    weapon,
    forwardX,
    forwardY,
    aimA: sumA / area,
    aimB: sumB / area,
    from: span.min,
    step,
    lo,
    hi,
  };
}

/** What the last `piecesHorizons` found: the horizon of `piecesHorizon` for each of its two heights. */
let horizonOne = 0;
let horizonOther = 0;

/**
 * `piecesHorizon` for two Weapon voxels that stand at one place seen from above, at the heights `zOne` and `zOther`:
 * one walk along the line serves both. `horizonOne` and `horizonOther` then hold what it found.
 */
function piecesHorizons(
  ground: FireGround,
  wx: number,
  wy: number,
  zOne: number,
  zOther: number,
  dx: number,
  dy: number,
  limit: number,
): void {
  const { width, height, westHeight, northHeight, tileHeight, westBroken, northBroken, tileGap } = ground;
  let tileX = Math.floor(wx / TILE_VOXELS);
  let tileY = Math.floor(wy / TILE_VOXELS);
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const spanX = dx === 0 ? Infinity : TILE_VOXELS / Math.abs(dx);
  const spanY = dy === 0 ? Infinity : TILE_VOXELS / Math.abs(dy);
  let nextX = dx === 0 ? Infinity : ((dx > 0 ? tileX + 1 : tileX) * TILE_VOXELS - wx) / dx;
  let nextY = dy === 0 ? Infinity : ((dy > 0 ? tileY + 1 : tileY) * TILE_VOXELS - wy) / dy;
  let one = -Infinity;
  let other = -Infinity;
  for (;;) {
    let at: number;
    let edge: number;
    if (nextX <= nextY) {
      at = nextX;
      if (at > limit + TOUCH) {
        break;
      }
      const place = tileY * (width + 1) + (dx > 0 ? tileX + 1 : tileX);
      edge = westHeight[place] as number;
      if (
        edge !== 0 &&
        westBroken[place] !== 0 &&
        crossesGap(westBroken[place] as number, wy + dy * at - tileY * TILE_VOXELS)
      ) {
        edge = 0;
      }
      tileX += stepX;
      nextX += spanX;
    } else {
      at = nextY;
      if (at > limit + TOUCH) {
        break;
      }
      const place = (dy > 0 ? tileY + 1 : tileY) * width + tileX;
      edge = northHeight[place] as number;
      if (
        edge !== 0 &&
        northBroken[place] !== 0 &&
        crossesGap(northBroken[place] as number, wx + dx * at - tileX * TILE_VOXELS)
      ) {
        edge = 0;
      }
      tileY += stepY;
      nextY += spanY;
    }
    if (edge !== 0) {
      if (edge >= FULL_HEIGHT) {
        horizonOne = Infinity;
        horizonOther = Infinity;
        return;
      }
      one = Math.max(one, (edge - zOne) / at);
      other = Math.max(other, (edge - zOther) / at);
    }
    if (tileX < 0 || tileY < 0 || tileX >= width || tileY >= height) {
      break;
    }
    const tile = tileY * width + tileX;
    const object = tileHeight[tile] as number;
    if (object !== 0) {
      const leaves = Math.min(nextX, nextY);
      const spans =
        tileGap[tile] === 0 ? null : standingSpans(ground, tileX, tileY, wx, wy, dx, dy, at, leaves);
      const count = spans === null ? 2 : spans.length;
      for (let place = 0; place < count; place += 2) {
        if (object >= FULL_HEIGHT) {
          horizonOne = Infinity;
          horizonOther = Infinity;
          return;
        }
        const near = spans === null ? at : (spans[place] as number);
        const far = spans === null ? leaves : (spans[place + 1] as number);
        one = Math.max(one, topSlope(object, zOne, near, far));
        other = Math.max(other, topSlope(object, zOther, near, far));
      }
    }
  }
  horizonOne = one;
  horizonOther = other;
}

/**
 * `sightOf` with no other body in the way, for a shooter and a body that each stand Kneeling and not Kneeling, at the
 * cost of little more than one: `weapons` are one or two middles of Weapon voxels that differ only in height, and
 * `bodies` one or two bodies that differ only in height. It returns what each weapon sees of each body, that of the
 * weapon `w` and the body `b` at `bodies.length × w + b`, each as `sightOf` gives it.
 */
export function sightsOf(
  ground: FireGround | null,
  weapons: readonly VoxelPoint[],
  bodies: readonly Body[],
  slices = SLICES,
): Seen[] {
  const first = weapons[0] as VoxelPoint;
  const body = bodies[0] as Body;
  const { x: forwardX, y: forwardY } = forwardOf(first, body);
  const each = <T>(of: (weapon: VoxelPoint) => T): T[] =>
    weapons.flatMap((weapon) => bodies.map(() => of(weapon)));
  // Bodies: nothing is seen of a body over which the Weapon voxel stands, as `sightOf` says.
  const span = over(body, first.x, first.y) ? null : spanOf(first, forwardX, forwardY, body);
  if (span === null) {
    return each((weapon) => hidden(weapon, forwardX, forwardY));
  }
  const { x: wx, y: wy } = first;
  const count = weapons.length * bodies.length;
  const step = (span.max - span.min) / slices;
  const lo = Array.from({ length: count }, () => new Float64Array(slices));
  const hi = Array.from({ length: count }, () => new Float64Array(slices));
  const whole = new Float64Array(count);
  const area = new Float64Array(count);
  const sumA = new Float64Array(count);
  const sumB = new Float64Array(count);
  const other = weapons.length > 1 ? (weapons[1] as VoxelPoint).z : first.z;
  for (let slice = 0; slice < slices; slice += 1) {
    const a = span.min + (slice + 0.5) * step;
    const dx = forwardX - a * forwardY;
    const dy = forwardY + a * forwardX;
    if (!crossBody(wx, wy, dx, dy, body)) {
      continue;
    }
    const near = crossNear;
    const far = crossFar;
    if (ground === null) {
      horizonOne = -Infinity;
      horizonOther = -Infinity;
    } else {
      piecesHorizons(ground, wx, wy, first.z, other, dx, dy, near);
    }
    for (let w = 0; w < weapons.length; w += 1) {
      const weaponZ = (weapons[w] as VoxelPoint).z;
      const horizon = w === 0 ? horizonOne : horizonOther;
      // TCOMBAT, Line of fire, Ground: the ground hides the body below the slope to its foot.
      const foot = Math.max(-weaponZ / near, -span.steepest);
      const bottom = Math.max(foot, horizon);
      for (let b = 0; b < bodies.length; b += 1) {
        const top = Math.min(topSlope((bodies[b] as Body).height, weaponZ, near, far), span.steepest);
        if (top <= foot) {
          continue;
        }
        const index = w * bodies.length + b;
        whole[index] = (whole[index] as number) + top - foot;
        if (top > bottom) {
          (lo[index] as Float64Array)[slice] = bottom;
          (hi[index] as Float64Array)[slice] = top;
          area[index] = (area[index] as number) + top - bottom;
          sumA[index] = (sumA[index] as number) + (top - bottom) * a;
          sumB[index] = (sumB[index] as number) + (top * top - bottom * bottom) / 2;
        }
      }
    }
  }
  const seen: Seen[] = [];
  for (let w = 0; w < weapons.length; w += 1) {
    const weapon = weapons[w] as VoxelPoint;
    for (let b = 0; b < bodies.length; b += 1) {
      const index = w * bodies.length + b;
      const shown = area[index] as number;
      seen.push(
        shown <= 0
          ? hidden(weapon, forwardX, forwardY)
          : {
              visible: true,
              share: Math.min(1, shown / (whole[index] as number)),
              weapon,
              forwardX,
              forwardY,
              aimA: (sumA[index] as number) / shown,
              aimB: (sumB[index] as number) / shown,
              from: span.min,
              step,
              lo: lo[index] as Float64Array,
              hi: hi[index] as Float64Array,
            },
      );
    }
  }
  return seen;
}

/** The radius, in the plane, of the disc in which a shot of a Spread in degrees lies around its Aim point. */
export function spreadRadius(spread: number): number {
  return Math.tan((Math.min(Math.max(spread, 0), WIDEST_SPREAD) * Math.PI) / 180);
}

/** The area that what is seen of a body fills of the disc of a radius around a point of the plane. */
function filled(seen: Seen, a: number, b: number, radius: number, samples: number): number {
  const slices = seen.lo.length;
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
    const low = seen.lo[slice] as number;
    const high = seen.hi[slice] as number;
    if (high <= low) {
      continue;
    }
    const half = Math.sqrt(radius * radius - (at - a) * (at - a));
    const shown = Math.min(high, b + half) - Math.max(low, b - half);
    if (shown > 0) {
      sum += shown;
    }
  }
  return sum * width;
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
    const slice = Math.floor((a - seen.from) / seen.step);
    return slice >= 0 &&
      slice < seen.lo.length &&
      b >= (seen.lo[slice] as number) &&
      b < (seen.hi[slice] as number)
      ? 1
      : 0;
  }
  const chance =
    (filled(seen, a, b, radius, samples) + 2 * filled(seen, a, b, radius / 2, samples)) /
    (1.5 * Math.PI * radius * radius);
  return Math.min(1, Math.max(0, chance));
}

/**
 * TCOMBAT, What a shot hits: the Hit chance of a shot with a Spread in degrees at what the shooter sees of its target:
 * the Probability that the shot hits its target, as Round down to thousandths gives it, from 0 to 1000. The shot is
 * aimed at the Aim point, the middle of what is seen.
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

/** The radius at a place among them. A place below 0 gives half the radius two places after it. */
const gridRadius = (place: number): number =>
  GRID_LEAST * (place % 2 === 0 ? 1 : Math.SQRT2) * 2 ** Math.floor(place / 2);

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
  const { aimA, aimB, lo, hi } = seen;
  let all = 0;
  let lowest = Infinity;
  let highest = -Infinity;
  for (let slice = 0; slice < lo.length; slice += 1) {
    const low = lo[slice] as number;
    const high = hi[slice] as number;
    if (high > low) {
      all += (high - low) * seen.step;
      lowest = Math.min(lowest, low);
      highest = Math.max(highest, high);
    }
  }
  const farthest = Math.hypot(
    Math.max(aimA - seen.from, seen.from + seen.step * lo.length - aimA),
    Math.max(aimB - lowest, highest - aimB),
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
 * body. Null where the shooter sees nothing of the body.
 */
export function aimPointOf(seen: Seen, body: Body): VoxelPoint | null {
  if (!seen.visible) {
    return null;
  }
  const { weapon } = seen;
  const forward = (body.x - weapon.x) * seen.forwardX + (body.y - weapon.y) * seen.forwardY;
  const line = shotLine(seen, 0, 0, 0);
  return {
    x: weapon.x + line.dx * forward,
    y: weapon.y + line.dy * forward,
    z: weapon.z + line.dz * forward,
  };
}

/** TCOMBAT, What a shot hits, What it hits: what stopped a shot. */
export type ShotStop =
  /** The body at this place of the bodies handed in. */
  | { readonly kind: 'body'; readonly body: number }
  /** The Edge piece on this Edge. */
  | { readonly kind: 'edge'; readonly edge: EdgePosition }
  /** The Tile object on this Tile. */
  | { readonly kind: 'tile'; readonly tile: TilePosition }
  | { readonly kind: 'ground' }
  /** Nothing: the shot ended at the rim of the Combat map. */
  | { readonly kind: 'rim' };

export interface ShotEnd {
  /** The point at which the shot ended. */
  readonly at: VoxelPoint;
  readonly stop: ShotStop;
}

/**
 * Where a line that leaves the middle of a Weapon voxel first meets a body, along the line; Infinity where it meets
 * none. TCOMBAT, Bodies: a body in which that Weapon voxel lies stops no line from it.
 */
function bodyMet(weapon: VoxelPoint, line: ShotLine, body: Body): number {
  if (holdsWeapon(body, weapon)) {
    return Infinity;
  }
  let met = Infinity;
  for (const [halfX, halfY] of BODY_PARTS) {
    let enter = -Infinity;
    let leave = Infinity;
    if (line.dx !== 0) {
      const one = (body.x - halfX - weapon.x) / line.dx;
      const other = (body.x + halfX - weapon.x) / line.dx;
      enter = Math.min(one, other);
      leave = Math.max(one, other);
    } else if (weapon.x < body.x - halfX || weapon.x > body.x + halfX) {
      continue;
    }
    if (line.dy !== 0) {
      const one = (body.y - halfY - weapon.y) / line.dy;
      const other = (body.y + halfY - weapon.y) / line.dy;
      enter = Math.max(enter, Math.min(one, other));
      leave = Math.min(leave, Math.max(one, other));
    } else if (weapon.y < body.y - halfY || weapon.y > body.y + halfY) {
      continue;
    }
    if (leave <= enter || leave <= 0) {
      continue;
    }
    const near = Math.max(enter, 0);
    if (weapon.z + line.dz * near < body.height) {
      // It meets the side of the body.
      met = Math.min(met, near);
    } else if (line.dz < 0 && weapon.z + line.dz * leave < body.height) {
      // It comes down onto the top of the body.
      met = Math.min(met, (body.height - weapon.z) / line.dz);
    }
  }
  return met;
}

/**
 * TCOMBAT, What a shot hits, What it hits: where a shot that leaves the middle of the Weapon voxel along a line ends:
 * at the first thing that stops the line, i.e. a body, a Piece, or the ground, or else at the rim of the Combat map.
 * `bodies` are those that stop a shot: of every Combatant Able to fight but the shooter.
 */
export function traceShot(
  ground: FireGround,
  weapon: VoxelPoint,
  line: ShotLine,
  bodies: readonly Body[],
): ShotEnd {
  const { x: wx, y: wy, z: weaponZ } = weapon;
  const { dx, dy, dz } = line;
  const pointAt = (along: number): VoxelPoint => ({
    x: wx + dx * along,
    y: wy + dy * along,
    z: Math.max(0, weaponZ + dz * along),
  });
  let limit = dz < 0 ? -weaponZ / dz : Infinity;
  let last: ShotStop = { kind: 'ground' };
  bodies.forEach((body, place) => {
    const met = bodyMet(weapon, line, body);
    if (met < limit) {
      limit = met;
      last = { kind: 'body', body: place };
    }
  });
  const { width, height, westHeight, northHeight, tileHeight, westBroken, northBroken, tileGap } = ground;
  let tileX = Math.floor(wx / TILE_VOXELS);
  let tileY = Math.floor(wy / TILE_VOXELS);
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const spanX = dx === 0 ? Infinity : TILE_VOXELS / Math.abs(dx);
  const spanY = dy === 0 ? Infinity : TILE_VOXELS / Math.abs(dy);
  let nextX = dx === 0 ? Infinity : ((dx > 0 ? tileX + 1 : tileX) * TILE_VOXELS - wx) / dx;
  let nextY = dy === 0 ? Infinity : ((dy > 0 ? tileY + 1 : tileY) * TILE_VOXELS - wy) / dy;
  for (;;) {
    let at: number;
    let edge: EdgePosition;
    let edgeHeight: number;
    let broken: number;
    let along: number;
    if (nextX <= nextY) {
      at = nextX;
      edge = { line: 'west', x: dx > 0 ? tileX + 1 : tileX, y: tileY };
      const place = edge.y * (width + 1) + edge.x;
      edgeHeight = westHeight[place] as number;
      broken = westBroken[place] as number;
      along = wy + dy * at - tileY * TILE_VOXELS;
      tileX += stepX;
      nextX += spanX;
    } else {
      at = nextY;
      edge = { line: 'north', x: tileX, y: dy > 0 ? tileY + 1 : tileY };
      const place = edge.y * width + edge.x;
      edgeHeight = northHeight[place] as number;
      broken = northBroken[place] as number;
      along = wx + dx * at - tileX * TILE_VOXELS;
      tileY += stepY;
      nextY += spanY;
    }
    if (at > limit + TOUCH) {
      return { at: pointAt(limit), stop: last };
    }
    const high = weaponZ + dz * at;
    if (
      edgeHeight !== 0 &&
      (edgeHeight >= FULL_HEIGHT || high < edgeHeight) &&
      // Pieces: an Edge piece stops a line only where its Voxel columns stand.
      (broken === 0 || !crossesGap(broken, along))
    ) {
      return { at: pointAt(at), stop: { kind: 'edge', edge } };
    }
    if (tileX < 0 || tileY < 0 || tileX >= width || tileY >= height) {
      return { at: pointAt(at), stop: { kind: 'rim' } };
    }
    const place = tileY * width + tileX;
    const object = tileHeight[place] as number;
    if (object !== 0) {
      const tile = { x: tileX, y: tileY };
      const leaves = Math.min(nextX, nextY);
      // Pieces: a Tile object stops a line only where its Voxel columns stand: over the whole Tile, or over each
      // standing Voxel column the line passes, in the order it meets them.
      const spans =
        tileGap[place] === 0 ? null : standingSpans(ground, tileX, tileY, wx, wy, dx, dy, at, leaves);
      const count = spans === null ? 2 : spans.length;
      for (let span = 0; span < count; span += 2) {
        const near = spans === null ? at : (spans[span] as number);
        const far = spans === null ? leaves : (spans[span + 1] as number);
        if (near > limit + TOUCH) {
          return { at: pointAt(limit), stop: last };
        }
        if (object >= FULL_HEIGHT || weaponZ + dz * near < object) {
          return { at: pointAt(near), stop: { kind: 'tile', tile } };
        }
        if (dz < 0 && weaponZ + dz * far < object) {
          const onTop = (object - weaponZ) / dz;
          if (onTop < limit) {
            return { at: pointAt(onTop), stop: { kind: 'tile', tile } };
          }
        }
      }
    }
  }
}
