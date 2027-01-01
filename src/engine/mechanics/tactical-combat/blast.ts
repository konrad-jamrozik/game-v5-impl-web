/**
 * TCOMBAT, Blasts: the Release of an Explosive and its Blast: whether a Release may start, where the Explosive bursts
 * and when, which Voxel columns the Blast breaks, how much it harms a Combatant, and which Tiles it sets burning. The
 * Ticks, `getTacticalBlast`, and the Tactical AI all work a Blast out with what is here, so that what a Blast would do
 * is what it does. Nothing here draws a random outcome, and nothing here changes a state.
 *
 * A place is in Voxels, as `bodies.ts` gives it, a radius is in hundredths of a Tile, and a distance of a Blast is
 * the distance between two points as seen from above.
 */
import { cos, hypot, sin } from '../../../kernel/index.ts';
import { throwRangeOf } from './attributes.ts';
import { TILE_VOXELS, bodyHolds, bodyOf, mayKneelUp, type Body, type VoxelPoint } from './bodies.ts';
import { fallsWith, type BrokenPiece, type Explosive } from './explosives.ts';
import { lineIsFree, traceShot, walkPieces, type ColumnVisit } from './fire.ts';
import { FACINGS, NORTH_SIGHT, WEST_SIGHT, facingNearest, inFront, type Facing } from './geometry.ts';
import { hasSight, tileAt, tileIndex, weaponOn, type Ground } from './ground.ts';
import { hasTile, type EdgePosition, type TilePosition } from './map.ts';
import type { PieceForm } from './pieces.ts';
import { tileDistance } from './shots.ts';
import { bodyOfUnit, postureOf, type Sim, type Unit } from './tactical-sim.ts';
import type { TacticalBlastPiece } from './tactical-state.ts';
import {
  columnPlace,
  kneelsUpOn,
  placedOnTile,
  voxelGroundAfter,
  type PieceChange,
  type PlacedPiece,
  type VoxelGround,
} from './voxels.ts';

/** How far, in Voxels, a point that lies on a Piece or on a body is taken back to the side it was reached from. */
const NUDGE = 1e-6;

/** Whether two points that lie (`dx`, `dy`) Voxels apart are at most `radius` hundredths of a Tile apart. */
const atMost = (dx: number, dy: number, radius: number): boolean =>
  (dx * dx + dy * dy) * 10_000 <= TILE_VOXELS * TILE_VOXELS * radius * radius;

/** Whether they are less than `radius` apart. */
const lessThan = (dx: number, dy: number, radius: number): boolean =>
  (dx * dx + dy * dy) * 10_000 < TILE_VOXELS * TILE_VOXELS * radius * radius;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** The Tile over which a point lies, and the nearest Tile of the ground for a point beyond its rim. */
const tileOver = (
  ground: { readonly width: number; readonly height: number },
  x: number,
  y: number,
): TilePosition => ({
  x: clamp(Math.floor(x / TILE_VOXELS), 0, ground.width - 1),
  y: clamp(Math.floor(y / TILE_VOXELS), 0, ground.height - 1),
});

/** The middle of a Tile, on the ground. */
export const middleOf = (tile: TilePosition): VoxelPoint => ({
  x: tile.x * TILE_VOXELS + TILE_VOXELS / 2,
  y: tile.y * TILE_VOXELS + TILE_VOXELS / 2,
  z: 0,
});

/** TCOMBAT, Release: why a Release cannot start, beyond the Facing and the weapon of the Combatant. */
export type ReleaseRefusal =
  /** In a Phase a Combatant makes at most one Release. */
  | 'releasedAlready'
  /** The Combatant carries none of the Explosive. */
  | 'notCarried'
  /** `thrown`: the Tile holds a Tile object. */
  | 'tileObject'
  /** `thrown` and `launched`: the Tile is farther than the `range`. */
  | 'outOfRange'
  /** `launched`: the Tile is the one the Combatant stands on. */
  | 'ownTile'
  /** `set`: the Tile is another than the one the Combatant stands on. */
  | 'anotherTile';

/**
 * TCOMBAT, Release: the greatest distance, in Tiles, of a Tile to which a Combatant sends an Explosive that is not
 * `set`: its `range`, which is that of somebody of the `exact_level` for a `thrown` one, so that whoever throws farther
 * than they do throws it farther in the same measure.
 */
const reachOf = ({ rules }: Sim, unit: Unit, explosive: Explosive): number =>
  explosive.delivery === 'thrown'
    ? Math.floor(
        ((explosive.range ?? 0) * unit.stats.throwRange) / throwRangeOf(rules, rules.exactLevel) + 1e-9,
      )
    : (explosive.range ?? 0);

/**
 * TCOMBAT, Release: why the rules would not let a Combatant start the Release of an Explosive to a Tile, by its index,
 * once it has turned toward the Tile and lowered its weapon; null where they would. So it reads whether the Combatant
 * carries the Explosive and whether the Tile is as the `delivery` asks, and neither its Facing nor its weapon.
 */
export function releaseRefusal(
  sim: Sim,
  unit: Unit,
  explosive: Explosive,
  tile: number,
): ReleaseRefusal | null {
  if ((unit.c.explosives[explosive.id] ?? 0) < 1) {
    return 'notCarried';
  }
  if (unit.c.released === true) {
    return 'releasedAlready';
  }
  const far = (): boolean =>
    tileDistance(unit.c.tile, tileAt(sim.ground, tile)) > reachOf(sim, unit, explosive);
  switch (explosive.delivery) {
    case 'set':
      return tile === unit.at ? null : 'anotherTile';
    case 'launched':
      return tile === unit.at ? 'ownTile' : far() ? 'outOfRange' : null;
    case 'thrown':
      // It flies in an arc high over every Piece, so the Tile need not be in sight of the Combatant.
      if (sim.ground.open[tile] !== 1) {
        return 'tileObject';
      }
      return far() ? 'outOfRange' : null;
  }
}

/**
 * TCOMBAT, Tactical orders, Use explosive: the Facing a Combatant on `from` with `facing` has once its Rotations, the shorter
 * way round toward the Facing nearest to the direction to `tile`, have brought `tile` in front of it.
 */
export function facingOnceTurned(from: TilePosition, facing: Facing, tile: TilePosition): Facing {
  const toward = FACINGS.indexOf(facingNearest(tile.x - from.x, tile.y - from.y));
  let place = FACINGS.indexOf(facing);
  for (let turns = 0; turns < 4 && !inFront(from, FACINGS[place] as Facing, tile); turns += 1) {
    place = (place + ((toward - place + 8) % 8 <= 4 ? 1 : 7)) % 8;
  }
  return FACINGS[place] as Facing;
}

/**
 * TCOMBAT, Release, Throw scatter: how far from the middle of the Tile it throws at, in Tiles, the Explosive of a
 * Combatant may come down.
 */
export const throwScatterOf = (sim: Sim, unit: Unit, tile: TilePosition): number =>
  (sim.rules.throwScatter / 100) * tileDistance(unit.c.tile, tile) * unit.stats.scatter;

/**
 * TCOMBAT, Release, Throw scatter: the Tile on which a thrown Explosive comes down, for the point that lies `reach` ×
 * the square root of `share` from the middle of the Tile it is thrown at, `turn` of a whole turn round it. With both
 * drawn evenly from 0 to 1, every point of the disc with that reach is as likely as any other.
 */
export function landingOf(
  ground: Ground,
  sightRange: number,
  tile: TilePosition,
  reach: number,
  turn: number,
  share: number,
): TilePosition {
  const far = reach * Math.sqrt(share);
  const landing = {
    x: Math.floor(tile.x + 0.5 + far * cos(2 * Math.PI * turn)),
    y: Math.floor(tile.y + 0.5 + far * sin(2 * Math.PI * turn)),
  };
  if (!hasTile(ground, landing)) {
    return tile;
  }
  const to = tileIndex(ground, landing);
  return ground.open[to] === 1 && hasSight(ground, tileIndex(ground, tile), to, sightRange) ? landing : tile;
}

/** TCOMBAT, Release: where an Explosive leaves a Combatant, and where it bursts. */
export interface BlastPlace {
  /** The middle of the Weapon voxel of the Combatant. */
  readonly from: VoxelPoint;
  /** TCOMBAT, Glossary: the Blast point. */
  readonly point: VoxelPoint;
  /**
   * The Tile of the Blast point: the Tile over which that point lies, or, for a point on an Edge or on a Tile object,
   * the Tile over which the Explosive came to it.
   */
  readonly over: TilePosition;
}

/**
 * TCOMBAT, Release, The Blast point: where an Explosive that a Combatant with `facing` sends to a Tile bursts, with
 * every Combatant as it stands. A `thrown` one bursts on the middle of the Tile on which it comes down, which is the
 * Tile to hand in, and a `set` one on that of the Tile, on the ground. A `launched` one bursts where the first thing
 * stops the straight line from the middle of the Weapon voxel of the Combatant to the middle of the Tile on the ground:
 * a Voxel of a Piece or the body of another Combatant Able to fight, as either stops a shot, and otherwise the ground
 * at the end of that line.
 */
export function blastPlaceOf(
  sim: Sim,
  unit: Unit,
  explosive: Explosive,
  tile: TilePosition,
  facing: Facing,
): BlastPlace {
  const ground = sim.ground;
  const from = weaponOn(ground, unit.c.tile, postureOf(unit), facing);
  const middle = middleOf(tile);
  if (explosive.delivery !== 'launched') {
    return { from, point: middle, over: tile };
  }
  const length = hypot(middle.x - from.x, middle.y - from.y);
  if (length === 0) {
    return { from, point: middle, over: tile };
  }
  const dx = (middle.x - from.x) / length;
  const dy = (middle.y - from.y) / length;
  const bodies: Body[] = [];
  for (const other of sim.units) {
    if (other.able && other !== unit) {
      bodies.push(bodyOfUnit(sim, other));
    }
  }
  const end = traceShot(ground.fire, from, { dx, dy, dz: -from.z / length }, bodies);
  const stop = end.stop;
  if (stop.kind === 'ground') {
    return { from, point: middle, over: tile };
  }
  if (stop.kind === 'rim') {
    return { from, point: end.at, over: tileOver(ground, end.at.x, end.at.y) };
  }
  // The Tile over which the Explosive came to what stopped it: the one its line was over just before.
  let reached = hypot(end.at.x - from.x, end.at.y - from.y);
  const object = stop.kind === 'tile' ? placedOnTile(ground.fire, stop.tile.x, stop.tile.y)?.object : null;
  if (object !== null && object !== undefined) {
    // A Tile object fills its Tiles, so the line was over another Tile until it came over one of those.
    const west = object.x * TILE_VOXELS;
    const north = object.y * TILE_VOXELS;
    const east = west + object.width * TILE_VOXELS;
    const south = north + object.depth * TILE_VOXELS;
    let enters = 0;
    if (dx !== 0) {
      enters = Math.max(enters, Math.min((west - from.x) / dx, (east - from.x) / dx));
    }
    if (dy !== 0) {
      enters = Math.max(enters, Math.min((north - from.y) / dy, (south - from.y) / dy));
    }
    reached = Math.min(reached, enters);
  }
  const before = Math.max(0, reached - NUDGE);
  return { from, point: end.at, over: tileOver(ground, from.x + dx * before, from.y + dy * before) };
}

/**
 * TCOMBAT, Release: the time from the Release to the Blast: Round down(flight_time × distance flown) + fuse. The
 * distance flown is the distance along the ground, in Tiles and not rounded, from the middle of the Weapon voxel to the
 * Blast point, and a `set` Explosive flies no time.
 */
export function timeToBlast(explosive: Explosive, from: VoxelPoint, point: VoxelPoint): number {
  if (explosive.flightTime === null) {
    return explosive.fuse;
  }
  const flown = hypot(point.x - from.x, point.y - from.y) / TILE_VOXELS;
  return Math.floor(explosive.flightTime * flown + 1e-9) + explosive.fuse;
}

/** TCOMBAT, Blast, Breaking: what the first step of a Blast does. */
interface Breaking {
  /** The broken Voxel columns of the Pieces once the Blast has broken its own. */
  readonly broken: readonly BrokenPiece[];
  /**
   * Each Piece of which the Blast broke a Voxel column: the Edge pieces on west Edges, then those on north Edges, each
   * row by row from the north and each row from the west, then the Tile objects in the order of the Combat map.
   */
  readonly pieces: readonly TacticalBlastPiece[];
  /** The same Pieces by their places among the Pieces of the ground, for `voxelGroundAfter`. */
  readonly changes: readonly PieceChange[];
}

const sameEdge = (a: EdgePosition, b: EdgePosition): boolean =>
  a.line === b.line && a.x === b.x && a.y === b.y;

/**
 * TCOMBAT, Blast, Breaking: whether a Blast that breaks within `radius` may break a Voxel column of a Piece, read off
 * the rectangle in which its Voxel columns lie. None of them breaks where this is false.
 */
export function mayBreak(piece: PlacedPiece, point: VoxelPoint, radius: number): boolean {
  const reach = (radius * TILE_VOXELS) / 100;
  return (
    point.x + reach >= piece.minX &&
    point.x - reach <= piece.maxX &&
    point.y + reach >= piece.minY &&
    point.y - reach <= piece.maxY
  );
}

/**
 * TCOMBAT, Blast, Breaking: breaks standing Voxel columns of a Piece, and the others too where the Piece falls, which
 * `falls` tells by all of its Voxel columns that are broken then. It writes them into `next`, the broken Voxel columns
 * of the Pieces, and tells what broke now.
 */
export function breakColumns(
  next: BrokenPiece[],
  piece: PlacedPiece,
  breaking: readonly number[],
  falls: (form: PieceForm, broken: readonly number[]) => boolean,
): TacticalBlastPiece {
  const { form, edge } = piece;
  const tile = piece.object === null ? null : { x: piece.object.x, y: piece.object.y };
  const index = next.findIndex((entry) =>
    'edge' in entry
      ? edge !== null && sameEdge(entry.edge, edge)
      : tile !== null && entry.tile.x === tile.x && entry.tile.y === tile.y,
  );
  const earlier = index < 0 ? [] : (next[index] as BrokenPiece).columns;
  const before = new Set(earlier);
  const fell = falls(form, [...earlier, ...breaking]);
  const fresh = fell ? form.columns.filter((column) => !before.has(column)) : breaking;
  const columns = [...earlier, ...fresh].sort((a, b) => a - b);
  const now: BrokenPiece = edge !== null ? { edge, columns } : { tile: tile as TilePosition, columns };
  if (index < 0) {
    next.push(now);
  } else {
    next[index] = now;
  }
  return { edge, tile, piece: form.kind.id, columns: fresh, fell };
}

/**
 * TCOMBAT, Blast, Breaking: every Voxel column whose middle lies at most `radius` from the Blast point breaks. Then
 * each Piece of which more than half of the Voxel columns are broken, by this Blast or by earlier ones, falls: its
 * other Voxel columns break too. `ground` is the ground as it stands, and `broken` the broken Voxel columns it was
 * built with.
 */
export function breakingOf(
  ground: Ground,
  broken: readonly BrokenPiece[],
  point: VoxelPoint,
  radius: number,
): Breaking {
  const { width, fire } = ground;
  const reach = (radius * TILE_VOXELS) / 100;
  // An Edge piece reaches a Voxel past each end of its Edge, so the Pieces of the Tiles one further out are asked too.
  const from = tileOver(ground, point.x - reach - TILE_VOXELS, point.y - reach - TILE_VOXELS);
  const to = tileOver(ground, point.x + reach + TILE_VOXELS, point.y + reach + TILE_VOXELS);
  const near = new Set<number>();
  for (let y = from.y; y <= to.y; y += 1) {
    for (let x = from.x; x <= to.x; x += 1) {
      near.add(fire.westPiece[y * (width + 1) + x] as number);
      near.add(fire.westPiece[y * (width + 1) + x + 1] as number);
      near.add(fire.northPiece[y * width + x] as number);
      near.add(fire.northPiece[(y + 1) * width + x] as number);
      near.add(fire.objectPiece[y * width + x] as number);
    }
  }
  near.delete(-1);
  if (near.size === 0) {
    return { broken, pieces: [], changes: [] };
  }
  const pieces: TacticalBlastPiece[] = [];
  const changes: PieceChange[] = [];
  const next = [...broken];
  for (const place of [...near].sort((a, b) => a - b)) {
    const piece = fire.pieces[place];
    if (piece === null || piece === undefined || !mayBreak(piece, point, radius)) {
      continue;
    }
    const { form } = piece;
    const inReach: number[] = [];
    for (const column of form.columns) {
      if (piece.broken !== null && piece.broken[column] === 1) {
        continue;
      }
      const [x, y] = columnPlace(piece, column);
      if (atMost(x + 0.5 - point.x, y + 0.5 - point.y, radius)) {
        inReach.push(column);
      }
    }
    if (inReach.length === 0) {
      continue;
    }
    const broke = breakColumns(next, piece, inReach, fallsWith);
    pieces.push(broke);
    changes.push({ place, columns: broke.columns, fell: broke.fell });
  }
  return pieces.length === 0 ? { broken, pieces, changes } : { broken: next, pieces, changes };
}

/**
 * TCOMBAT, Bodies: the body of a Combatant as it stands on a ground whose Pieces stand as `fire` says, e.g. once the
 * first step of a Blast has broken some of them: a Kneeling Combatant kneels up where the Pieces then beside its Tile
 * have it do so.
 */
export function bodyAmong(fire: VoxelGround, unit: Unit): Body {
  const posture = postureOf(unit);
  const { tile, facing } = unit.c;
  return bodyOf(tile, posture, facing, mayKneelUp(posture) && kneelsUpOn(fire, tile.x, tile.y));
}

/** TCOMBAT, Blast, Harm: how many Voxels a body has. */
export const voxelsOf = (body: Body): number => body.shape.voxels;

/** How many bits of a word are set. */
function bitsOf(word: number): number {
  let bits = word - ((word >>> 1) & 0x55555555);
  bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
  return (((bits + (bits >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/**
 * While the lines to the Voxels of one Voxel column of a body are walked: the height they start at, and those that
 * nothing has stopped so far, as bits by the heights of their Voxels.
 */
let startZ = 0;
let unstopped = 0;

/** `walkPieces` for those lines: a run of Voxels of a Piece stops each line that passes through it. */
const stopLines: ColumnVisit = (grid, place, near, far) => {
  const from = Math.max(near, 0);
  const end = grid.first[place + 1] as number;
  for (let run = grid.first[place] as number; run < end; run += 1) {
    const bottom = grid.runs[2 * run] as number;
    const top = grid.runs[2 * run + 1] as number;
    for (let left = unstopped; left !== 0; left &= left - 1) {
      const bit = left & -left;
      // The line to the middle of the Voxel at the height of this bit, where it enters the Voxel column and leaves it.
      const rise = 31 - Math.clz32(bit) + 0.5 - startZ;
      const enters = startZ + rise * from;
      const leaves = startZ + rise * far;
      if (Math.max(enters, leaves) > bottom && Math.min(enters, leaves) < top) {
        unstopped &= ~bit;
      }
    }
  }
  return unstopped === 0;
};

/**
 * TCOMBAT, Blast, Harm: how many Voxels of a body a Blast reaches. A Voxel is reached when no Voxel of a Piece stops
 * the straight line from the Blast point to the middle of that Voxel, with the Pieces as `fire` has them. No body stops
 * such a line, and a Blast point inside a body reaches all of it. `from` is where the Explosive left its Combatant: a
 * Blast point that lies on a Voxel of a Piece or of a body is one the Explosive came to from there, so it lies before
 * that Voxel of the Piece, which shields what stands behind it, and in that Voxel of the body.
 */
export function voxelsReached(fire: VoxelGround, point: VoxelPoint, from: VoxelPoint, body: Body): number {
  const { shape } = body;
  let dx = point.x - from.x;
  let dy = point.y - from.y;
  let dz = point.z - from.z;
  const length = hypot(dx, dy, dz);
  if (length > 0) {
    dx /= length;
    dy /= length;
    dz /= length;
  } else {
    dz = -1;
  }
  if (
    bodyHolds(
      body,
      Math.floor(point.x + dx * NUDGE),
      Math.floor(point.y + dy * NUDGE),
      Math.max(0, Math.floor(point.z + dz * NUDGE)),
    )
  ) {
    return shape.voxels;
  }
  const px = point.x - dx * NUDGE;
  const py = point.y - dy * NUDGE;
  const pz = Math.max(0, point.z - dz * NUDGE);
  // Where no Voxel that stops a shot stands over a Tile between the Blast point and the body, every line is free.
  const first = tileOver(fire, Math.min(px, body.x), Math.min(py, body.y));
  const last = tileOver(
    fire,
    Math.max(px, body.x + shape.width - NUDGE),
    Math.max(py, body.y + shape.depth - NUDGE),
  );
  let open = true;
  for (let y = first.y; open && y <= last.y; y += 1) {
    for (let x = first.x; x <= last.x; x += 1) {
      if (fire.stops[y * fire.width + x] === 1) {
        open = false;
        break;
      }
    }
  }
  if (open) {
    return shape.voxels;
  }
  let reached = 0;
  for (let place = 0; place < shape.masks.length; place += 1) {
    const mask = shape.masks[place] as number;
    if (mask === 0) {
      continue;
    }
    // Every Voxel of one Voxel column of the body lies in one direction as seen from above, so the Pieces on the way
    // are walked once for all of them.
    const x = body.x + (place % shape.width) + 0.5;
    const y = body.y + Math.floor(place / shape.width) + 0.5;
    if (x === px && y === py) {
      for (let left = mask; left !== 0; left &= left - 1) {
        const z = 31 - Math.clz32(left & -left) + 0.5;
        reached += lineIsFree(fire, { x: px, y: py, z: pz }, { x, y, z }) ? 1 : 0;
      }
      continue;
    }
    startZ = pz;
    unstopped = mask;
    walkPieces(fire, px, py, x - px, y - py, 0, 1, stopLines);
    reached += bitsOf(unstopped);
  }
  return reached;
}

/**
 * TCOMBAT, Blast, Harm, and TSTRAIN, Stun: what a Blast does to one Combatant: its damage outcome, and the Stun it
 * adds.
 */
export interface BlastHarm {
  readonly damage: number;
  readonly stun: number;
}

const NO_HARM: BlastHarm = { damage: 0, stun: 0 };

/** Whether a Blast harms or stuns a Combatant at all. */
export const harms = (harm: BlastHarm): boolean => harm.damage > 0 || harm.stun > 0;

/**
 * TCOMBAT, Blast, Harm, and TSTRAIN, Stun: what the Blast of an Explosive does to a Combatant with this body: the
 * damage outcome Round down(damage × (1 − distance / blast_radius) × Voxels reached / Voxels of its body), and the Stun
 * of the same with `stun` in place of `damage`, and nothing to a body whose middle lies at `blast_radius` from the
 * Blast point or farther. The middle of a body is the middle of the Tile of its Combatant. No Voxel is read for a body
 * to which the Blast does nothing whatever it reaches of it.
 */
export function blastHarm(
  fire: VoxelGround,
  explosive: Explosive,
  point: VoxelPoint,
  from: VoxelPoint,
  body: Body,
): BlastHarm {
  const dx = body.midX - point.x;
  const dy = body.midY - point.y;
  const radius = explosive.blastRadius;
  if (!lessThan(dx, dy, radius)) {
    return NO_HARM;
  }
  const stun = explosive.stun ?? 0;
  // The distance in hundredths of a Tile, as the radius is.
  const nearer = radius - (hypot(dx, dy) * 100) / TILE_VOXELS;
  if (Math.floor((Math.max(explosive.damage, stun) * nearer) / radius + 1e-9) < 1) {
    return NO_HARM;
  }
  const total = voxelsOf(body);
  if (total === 0) {
    return NO_HARM;
  }
  const reached = voxelsReached(fire, point, from, body);
  const of = (whole: number): number => Math.floor((whole * nearer * reached) / (radius * total) + 1e-9);
  return { damage: of(explosive.damage), stun: of(stun) };
}

/** Whether the middle of a body lies within the `blast_radius` of an Explosive from a Blast point. */
export function inBlast(explosive: Explosive, point: VoxelPoint, body: Body): boolean {
  return lessThan(body.midX - point.x, body.midY - point.y, explosive.blastRadius);
}

/**
 * The most that the Blast of an Explosive could do to a Combatant with this body: what `blastHarm` finds where it
 * reaches every Voxel of the body. It reads no Voxel, and it is never less than `blastHarm`, whatever Pieces stand.
 */
export function mostBlastHarm(explosive: Explosive, point: VoxelPoint, body: Body): BlastHarm {
  if (!inBlast(explosive, point, body)) {
    return NO_HARM;
  }
  const radius = explosive.blastRadius;
  const nearer = radius - (hypot(body.midX - point.x, body.midY - point.y) * 100) / TILE_VOXELS;
  // Twice the tolerance of `blastHarm`, whose product of the same numbers may be rounded up where this one is not.
  const of = (whole: number): number => Math.floor((whole * nearer) / radius + 2e-9);
  return { damage: of(explosive.damage), stun: of(explosive.stun ?? 0) };
}

/** TCOMBAT, Burning Tiles: whether the centre of a Tile lies near enough to a Blast point for the flames to reach it. */
export const mayBurn = (x: number, y: number, point: VoxelPoint, radius: number): boolean =>
  atMost(x * TILE_VOXELS + TILE_VOXELS / 2 - point.x, y * TILE_VOXELS + TILE_VOXELS / 2 - point.y, radius);

/**
 * TCOMBAT, Burning Tiles: the Tiles that the Blast of an Explosive with a `burn_radius` of `radius` sets burning, by
 * their indices, in the order the flames reach them. A Tile burns when its centre lies at most `radius` from the Blast
 * point and the flames reach it. They start on the Tile of the Blast point, and go from one such Tile to the next that
 * shares an Edge with it: they cross only an Edge that holds no Edge piece or one whose Sight is Open, and they enter
 * no Tile that holds a Tile object. `fell` holds the Pieces that the first step of the Blast broke, where `ground` is
 * the ground as it stood before that step, and nothing where `ground` is the ground that step left.
 */
export function burnedTiles(
  ground: Ground,
  fell: readonly TacticalBlastPiece[],
  over: TilePosition,
  point: VoxelPoint,
  radius: number,
): number[] {
  const { width, height, sightBits, layout } = ground;
  const gone = fell.filter((piece) => piece.fell);
  const edgeGone = (line: EdgePosition['line'], x: number, y: number): boolean =>
    gone.some((piece) => piece.edge !== null && sameEdge(piece.edge, { line, x, y }));
  // A Tile object that fell is gone from every Tile it filled.
  const tileGone = (x: number, y: number): boolean => {
    const object = layout.objects[layout.objectOn[y * width + x] as number];
    return (
      object !== undefined &&
      gone.some((piece) => piece.tile !== null && piece.tile.x === object.x && piece.tile.y === object.y)
    );
  };
  const burns = (x: number, y: number): boolean =>
    x >= 0 &&
    y >= 0 &&
    x < width &&
    y < height &&
    (ground.open[y * width + x] === 1 || tileGone(x, y)) &&
    mayBurn(x, y, point, radius);
  // Whether the flames cross the west Edge, or the north Edge, of the Tile in column `x` of row `y`.
  const crossesWest = (x: number, y: number): boolean =>
    ((sightBits[y * width + x] as number) & WEST_SIGHT) === 0 || edgeGone('west', x, y);
  const crossesNorth = (x: number, y: number): boolean =>
    ((sightBits[y * width + x] as number) & NORTH_SIGHT) === 0 || edgeGone('north', x, y);
  if (!burns(over.x, over.y)) {
    return [];
  }
  const tiles = [over.y * width + over.x];
  const reached = new Set(tiles);
  for (let next = 0; next < tiles.length; next += 1) {
    const tile = tiles[next] as number;
    const x = tile % width;
    const y = (tile - x) / width;
    const beside: (readonly [number, number, boolean])[] = [
      [x, y - 1, y > 0 && crossesNorth(x, y)],
      [x + 1, y, x + 1 < width && crossesWest(x + 1, y)],
      [x, y + 1, y + 1 < height && crossesNorth(x, y + 1)],
      [x - 1, y, x > 0 && crossesWest(x, y)],
    ];
    for (const [toX, toY, crosses] of beside) {
      const to = toY * width + toX;
      if (crosses && !reached.has(to) && burns(toX, toY)) {
        reached.add(to);
        tiles.push(to);
      }
    }
  }
  return tiles;
}

/** TCOMBAT, Blast: what the Blast of an Explosive would bring, were its Release to take effect and it to burst now. */
interface ForeseenBlast {
  readonly place: BlastPlace;
  /** The time from the Release to the Blast. */
  readonly time: number;
  readonly breaking: Breaking;
  /** Each Combatant Able to fight that it would harm or stun, in the order of the Combatants. */
  readonly harmed: readonly (BlastHarm & { readonly unit: Unit })[];
  /** The Tiles that would burn, by their indices, in the order the flames reach them. */
  readonly burning: readonly number[];
}

/**
 * TCOMBAT, Tactical combat in the Session API, `getTacticalBlast`: what a Use explosive of a Combatant with an Explosive at a
 * Tile would bring, were its Release to take effect in this Tick, a `thrown` one to come down on that Tile, and the
 * Explosive to burst in it, with every Combatant as it stands and the Combatant turned toward the Tile.
 */
export function foreseenBlast(sim: Sim, unit: Unit, explosive: Explosive, tile: TilePosition): ForeseenBlast {
  const ground = sim.ground;
  const place = blastPlaceOf(sim, unit, explosive, tile, facingOnceTurned(unit.c.tile, unit.c.facing, tile));
  const breaking = breakingOf(ground, sim.broken, place.point, explosive.breachRadius);
  const fire = voxelGroundAfter(ground.fire, breaking.changes);
  const harmed: (BlastHarm & { unit: Unit })[] = [];
  for (const other of sim.units) {
    if (!other.able) {
      continue;
    }
    const harm = blastHarm(fire, explosive, place.point, place.from, bodyAmong(fire, other));
    if (harms(harm)) {
      harmed.push({ unit: other, ...harm });
    }
  }
  return {
    place,
    time: timeToBlast(explosive, place.from, place.point),
    breaking,
    harmed,
    burning:
      explosive.burnRadius === null
        ? []
        : burnedTiles(ground, breaking.pieces, place.over, place.point, explosive.burnRadius),
  };
}
