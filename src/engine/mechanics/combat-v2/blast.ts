/**
 * TCOMBAT, Blasts: the Release of an Explosive and its Blast: whether a Release may start, where the Explosive bursts
 * and when, which Voxel columns the Blast breaks, how much it harms a Combatant, and which Tiles it sets burning. The
 * Ticks, `getTacticalBlast`, and the Tactical AI all work a Blast out with what is here, so that what a Blast would do
 * is what it does. Nothing here is a random outcome, and nothing here changes a state.
 *
 * A place is in Voxels, as `bodies.ts` gives it, a radius is in hundredths of a Tile, and a distance of a Blast is
 * the distance between two points as seen from above.
 */
import { BODY_PARTS, TILE_VOXELS, bodyOf, type Body, type VoxelPoint } from './bodies.ts';
import { columnsOfBroken, type BrokenPiece, type Explosive } from './explosives.ts';
import { piecesHorizon, traceShot, type FireGround } from './fire.ts';
import { FACINGS, facingNearest, inFieldOfView, type Facing } from './geometry.ts';
import { fireAfter, lowBesideOf, noPieces, tileAt, weaponOn, type Ground } from './ground.ts';
import { edgePieceOn, tileObjectAt, type EdgePosition, type TilePosition } from './map.ts';
import type { PieceKindId } from './pieces.ts';
import { tileDistance } from './shots.ts';
import { bodyOfUnit, looksAt, postureOf, type Sim, type Unit } from './tactical-sim.ts';
import type { TacticalBlastPiece } from './tactical-state.ts';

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
const tileOver = (ground: Pick<Ground, 'width' | 'height'>, x: number, y: number): TilePosition => ({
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
  /** The Combatant carries none of the Explosive. */
  | 'notCarried'
  /** `thrown`: the Tile holds a Tile object. */
  | 'tileObject'
  /** `thrown` and `launched`: the Tile is farther than the `range`. */
  | 'outOfRange'
  /** `thrown`: the Tile has no Line of sight to a Tile the Combatant looks from. */
  | 'noLineOfSight'
  /** `launched`: the Tile is the one the Combatant stands on. */
  | 'ownTile'
  /** `set`: the Tile is another than the one the Combatant stands on. */
  | 'anotherTile';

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
  const range = explosive.range ?? 0;
  const far = (): boolean => tileDistance(unit.c.tile, tileAt(sim.ground, tile)) > range;
  switch (explosive.delivery) {
    case 'set':
      return tile === unit.at ? null : 'anotherTile';
    case 'launched':
      return tile === unit.at ? 'ownTile' : far() ? 'outOfRange' : null;
    case 'thrown':
      if (sim.ground.open[tile] !== 1) {
        return 'tileObject';
      }
      if (far()) {
        return 'outOfRange';
      }
      return looksAt(sim, unit, tile) ? null : 'noLineOfSight';
  }
}

/**
 * TCOMBAT, Tactical orders, Bomb: the Facing a Combatant on `from` with `facing` has once its Rotations, the shorter
 * way round toward the Facing nearest to the direction to `tile`, have brought `tile` into its Field of view.
 */
export function facingOnceTurned(from: TilePosition, facing: Facing, tile: TilePosition): Facing {
  const toward = FACINGS.indexOf(facingNearest(tile.x - from.x, tile.y - from.y));
  let place = FACINGS.indexOf(facing);
  for (let turns = 0; turns < 4 && !inFieldOfView(from, FACINGS[place] as Facing, tile); turns += 1) {
    place = (place + ((toward - place + 8) % 8 <= 4 ? 1 : 7)) % 8;
  }
  return FACINGS[place] as Facing;
}

/** TCOMBAT, Release: where an Explosive leaves a Combatant, and where it bursts. */
export interface BlastPlace {
  /** The middle of the Weapon voxel of the Combatant. */
  readonly from: VoxelPoint;
  /** TCOMBAT, Glossary: the Blast point. */
  readonly point: VoxelPoint;
  /**
   * The Tile of the Blast point: the Tile over which that point lies, or, for a point on an Edge, on a Tile object, or
   * on a body, the Tile over which the Explosive came to it.
   */
  readonly over: TilePosition;
}

/**
 * TCOMBAT, Release, The Blast point: where an Explosive that a Combatant with `facing` sends to a Tile bursts, with
 * every Combatant as it stands. A `thrown` and a `set` Explosive bursts on the middle of the Tile, on the ground. A
 * `launched` one bursts where the first thing stops the straight line from the middle of the Weapon voxel of the
 * Combatant to the middle of the Tile on the ground: a Voxel column or the body of another Combatant Able to fight, as
 * either stops a shot, and otherwise the ground at the end of that line.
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
  const length = Math.hypot(middle.x - from.x, middle.y - from.y);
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
  let reached = Math.hypot(end.at.x - from.x, end.at.y - from.y);
  if (stop.kind === 'tile') {
    // A Tile object fills its Tile, so the line was over another Tile until it came over that one.
    const west = stop.tile.x * TILE_VOXELS;
    const north = stop.tile.y * TILE_VOXELS;
    let enters = 0;
    if (dx !== 0) {
      enters = Math.max(enters, Math.min((west - from.x) / dx, (west + TILE_VOXELS - from.x) / dx));
    }
    if (dy !== 0) {
      enters = Math.max(enters, Math.min((north - from.y) / dy, (north + TILE_VOXELS - from.y) / dy));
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
  const flown = Math.hypot(point.x - from.x, point.y - from.y) / TILE_VOXELS;
  return Math.floor(explosive.flightTime * flown + 1e-9) + explosive.fuse;
}

/** TCOMBAT, Blast, Breaking: what the first step of a Blast does. */
export interface Breaking {
  /** The broken Voxel columns of the Pieces once the Blast has broken its own. */
  readonly broken: readonly BrokenPiece[];
  /**
   * Each Piece of which the Blast broke a Voxel column: the Edge pieces on west Edges, then those on north Edges,
   * then the Tile objects, each row by row from the north and each row from the west.
   */
  readonly pieces: readonly TacticalBlastPiece[];
}

const sameEdge = (a: EdgePosition, b: EdgePosition): boolean =>
  a.line === b.line && a.x === b.x && a.y === b.y;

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
  const { width, height, fire, map } = ground;
  const reach = (radius * TILE_VOXELS) / 100;
  const from = tileOver(ground, point.x - reach, point.y - reach);
  const to = tileOver(ground, point.x + reach, point.y + reach);
  // Where no Piece that stops a shot stands near the Blast point, nothing has a Voxel column to break.
  if (noPieces(ground, from.x, from.y, to.x, to.y)) {
    return { broken, pieces: [] };
  }
  const pieces: TacticalBlastPiece[] = [];
  const next = [...broken];
  /** Breaks the Voxel columns `inReach` of one Piece, and those that break as it falls. */
  const breaks = (
    edge: EdgePosition | null,
    tile: TilePosition | null,
    piece: string | undefined,
    inReach: readonly number[],
  ): void => {
    if (inReach.length === 0 || piece === undefined) {
      return;
    }
    const place = next.findIndex((entry) =>
      'edge' in entry
        ? edge !== null && sameEdge(entry.edge, edge)
        : tile !== null && entry.tile.x === tile.x && entry.tile.y === tile.y,
    );
    const earlier = place < 0 ? [] : (next[place] as BrokenPiece).columns;
    const fresh = inReach.filter((column) => !earlier.includes(column));
    if (fresh.length === 0) {
      return;
    }
    const entry: BrokenPiece =
      edge !== null ? { edge, columns: [] } : { tile: tile as TilePosition, columns: [] };
    const all = columnsOfBroken(entry);
    // Falls: more than half of its Voxel columns are broken.
    const fell = (earlier.length + fresh.length) * 2 > all;
    const columns = fell
      ? Array.from({ length: all }, (_, column) => column)
      : [...earlier, ...fresh].sort((a, b) => a - b);
    const now: BrokenPiece = edge !== null ? { edge, columns } : { tile: tile as TilePosition, columns };
    if (place < 0) {
      next.push(now);
    } else {
      next[place] = now;
    }
    pieces.push({
      edge,
      tile,
      piece: piece as PieceKindId,
      columns: fell ? columns.filter((column) => !earlier.includes(column)) : fresh,
      fell,
    });
  };
  const columnsOf = (middle: (column: number) => readonly [number, number], count: number): number[] => {
    const inReach: number[] = [];
    for (let column = 0; column < count; column += 1) {
      const [x, y] = middle(column);
      if (atMost(x - point.x, y - point.y, radius)) {
        inReach.push(column);
      }
    }
    return inReach;
  };
  // An Edge piece is 7 Voxel columns side by side along its Edge, each with its middle on the Edge.
  for (let y = from.y; y <= to.y; y += 1) {
    for (let x = from.x; x <= to.x + 1; x += 1) {
      if (fire.westHeight[y * (width + 1) + x] !== 0) {
        const edge: EdgePosition = { line: 'west', x, y };
        const inReach = columnsOf((column) => [x * TILE_VOXELS, y * TILE_VOXELS + column + 0.5], TILE_VOXELS);
        breaks(edge, null, edgePieceOn(map, edge)?.id, inReach);
      }
    }
  }
  for (let y = from.y; y <= Math.min(to.y + 1, height); y += 1) {
    for (let x = from.x; x <= to.x; x += 1) {
      if (fire.northHeight[y * width + x] !== 0) {
        const edge: EdgePosition = { line: 'north', x, y };
        const inReach = columnsOf((column) => [x * TILE_VOXELS + column + 0.5, y * TILE_VOXELS], TILE_VOXELS);
        breaks(edge, null, edgePieceOn(map, edge)?.id, inReach);
      }
    }
  }
  // A Tile object is 49 of them, 7 rows of 7 on its Tile.
  for (let y = from.y; y <= to.y; y += 1) {
    for (let x = from.x; x <= to.x; x += 1) {
      if (fire.tileHeight[y * width + x] !== 0) {
        const tile = { x, y };
        const inReach = columnsOf(
          (column) => [
            x * TILE_VOXELS + (column % TILE_VOXELS) + 0.5,
            y * TILE_VOXELS + Math.floor(column / TILE_VOXELS) + 0.5,
          ],
          TILE_VOXELS * TILE_VOXELS,
        );
        breaks(null, tile, tileObjectAt(map, tile)?.id, inReach);
      }
    }
  }
  return pieces.length === 0 ? { broken, pieces } : { broken: next, pieces };
}

/**
 * TCOMBAT, Bodies: the body of a Combatant as it stands on a ground whose Pieces stop a line as `fire` says, e.g. once
 * the first step of a Blast has broken some of them: a Kneeling body is as high as the Pieces then beside its Tile
 * have it.
 */
export function bodyAmong(fire: FireGround, unit: Unit): Body {
  return bodyOf(unit.c.tile, postureOf(unit), lowBesideOf(fire, unit.c.tile.x, unit.c.tile.y));
}

/** TCOMBAT, Bodies, Body: where the Voxels of one layer of a body lie around its middle: 37 of them. */
const BODY_COLUMNS: readonly (readonly [number, number])[] = (() => {
  const columns: (readonly [number, number])[] = [];
  for (let y = -3; y <= 3; y += 1) {
    for (let x = -3; x <= 3; x += 1) {
      if (BODY_PARTS.some(([halfX, halfY]) => Math.abs(x) < halfX && Math.abs(y) < halfY)) {
        columns.push([x, y]);
      }
    }
  }
  return columns;
})();

/** TCOMBAT, Blast, Harm: how many Voxels a body has. */
export const voxelsOf = (body: Body): number => BODY_COLUMNS.length * body.height;

/** Whether a point lies inside a body, or on it. */
function holds(body: Body, point: VoxelPoint): boolean {
  return (
    point.z <= body.height + NUDGE &&
    BODY_PARTS.some(
      ([halfX, halfY]) =>
        Math.abs(point.x - body.x) <= halfX + NUDGE && Math.abs(point.y - body.y) <= halfY + NUDGE,
    )
  );
}

/**
 * TCOMBAT, Blast, Harm: how many Voxels of a body a Blast reaches. A Voxel is reached when no Voxel column stands in
 * the straight line from the Blast point to the middle of that Voxel, with the Pieces as `fire` has them. No body
 * stops such a line, and a Blast point inside a body reaches all of it. `over` is the Tile of the Blast point: a Blast
 * point that lies on an Edge of it, or on the side of a Tile object beyond one, is taken to lie over that Tile, so
 * that the Piece it lies on shields what stands behind it. `ground`, where it is given, is a ground of which `fire`
 * holds no Piece more, and saves the work where no Piece stands near.
 */
export function voxelsReached(
  ground: Ground | null,
  fire: FireGround,
  point: VoxelPoint,
  over: TilePosition,
  body: Body,
): number {
  const total = voxelsOf(body);
  if (holds(body, point)) {
    return total;
  }
  const west = over.x * TILE_VOXELS;
  const north = over.y * TILE_VOXELS;
  const onOver =
    point.x >= west - NUDGE &&
    point.x <= west + TILE_VOXELS + NUDGE &&
    point.y >= north - NUDGE &&
    point.y <= north + TILE_VOXELS + NUDGE;
  const x = onOver ? clamp(point.x, west + NUDGE, west + TILE_VOXELS - NUDGE) : point.x;
  const y = onOver ? clamp(point.y, north + NUDGE, north + TILE_VOXELS - NUDGE) : point.y;
  if (ground !== null) {
    const from = tileOver(
      ground,
      Math.min(x, body.x - TILE_VOXELS / 2),
      Math.min(y, body.y - TILE_VOXELS / 2),
    );
    const to = tileOver(
      ground,
      Math.max(x, body.x + TILE_VOXELS / 2 - NUDGE),
      Math.max(y, body.y + TILE_VOXELS / 2 - NUDGE),
    );
    if (noPieces(ground, from.x, from.y, to.x, to.y)) {
      return total;
    }
  }
  let reached = 0;
  for (const [aside, ahead] of BODY_COLUMNS) {
    // Every Voxel of one upright stack of the body lies in one direction as seen from above, so the Pieces hide of
    // it what lies below one slope: the Voxels whose middles a line reaches only lower than a Piece stands.
    const horizon = piecesHorizon(fire, x, y, point.z, body.x + aside - x, body.y + ahead - y, 1, true);
    const hidden =
      horizon === Infinity
        ? body.height
        : horizon === -Infinity
          ? 0
          : clamp(Math.ceil(horizon + point.z - 0.5 - 1e-9), 0, body.height);
    reached += body.height - hidden;
  }
  return reached;
}

/**
 * TCOMBAT, Blast, Harm: the damage outcome of the Blast of an Explosive for a Combatant with this body:
 * Round down(damage × (1 − distance / blast_radius) × Voxels reached / Voxels of its body), and 0 for a body whose
 * middle lies at `blast_radius` from the Blast point or farther. No Voxel is read for a body that the Blast does not
 * harm whatever it reaches of it.
 */
export function blastDamage(
  ground: Ground | null,
  fire: FireGround,
  explosive: Explosive,
  point: VoxelPoint,
  over: TilePosition,
  body: Body,
): number {
  const dx = body.x - point.x;
  const dy = body.y - point.y;
  const radius = explosive.blastRadius;
  if (!lessThan(dx, dy, radius)) {
    return 0;
  }
  // The distance in hundredths of a Tile, as the radius is.
  const nearer = radius - (Math.hypot(dx, dy) * 100) / TILE_VOXELS;
  if (Math.floor((explosive.damage * nearer) / radius + 1e-9) < 1) {
    return 0;
  }
  const total = voxelsOf(body);
  const reached = voxelsReached(ground, fire, point, over, body);
  return Math.floor((explosive.damage * nearer * reached) / (radius * total) + 1e-9);
}

/** Whether the middle of a body lies within the `blast_radius` of an Explosive from a Blast point. */
export function inBlast(explosive: Explosive, point: VoxelPoint, body: Body): boolean {
  return lessThan(body.x - point.x, body.y - point.y, explosive.blastRadius);
}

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
  const { width, height, sightGround } = ground;
  const gone = fell.filter((piece) => piece.fell);
  const edgeGone = (line: EdgePosition['line'], x: number, y: number): boolean =>
    gone.some((piece) => piece.edge !== null && sameEdge(piece.edge, { line, x, y }));
  const tileGone = (x: number, y: number): boolean =>
    gone.some((piece) => piece.tile !== null && piece.tile.x === x && piece.tile.y === y);
  const burns = (x: number, y: number): boolean =>
    x >= 0 &&
    y >= 0 &&
    x < width &&
    y < height &&
    (ground.open[y * width + x] === 1 || tileGone(x, y)) &&
    atMost(x * TILE_VOXELS + TILE_VOXELS / 2 - point.x, y * TILE_VOXELS + TILE_VOXELS / 2 - point.y, radius);
  // Whether the flames cross the west Edge, or the north Edge, of the Tile in column `x` of row `y`.
  const crossesWest = (x: number, y: number): boolean =>
    !sightGround.westBlocked(x, y) || edgeGone('west', x, y);
  const crossesNorth = (x: number, y: number): boolean =>
    !sightGround.northBlocked(x, y) || edgeGone('north', x, y);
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
export interface ForeseenBlast {
  readonly place: BlastPlace;
  /** The time from the Release to the Blast. */
  readonly time: number;
  readonly breaking: Breaking;
  /** Each Combatant Able to fight that it would harm, in the order of the Combatants, with its damage outcome. */
  readonly harmed: readonly { readonly unit: Unit; readonly damage: number }[];
  /** The Tiles that would burn, by their indices, in the order the flames reach them. */
  readonly burning: readonly number[];
}

/**
 * TCOMBAT, Tactical combat in the Session API, `getTacticalBlast`: what a Bomb of a Combatant with an Explosive at a
 * Tile would bring, were its Release to take effect in this Tick and the Explosive to burst in it, with every
 * Combatant as it stands and the Combatant turned toward the Tile.
 */
export function foreseenBlast(sim: Sim, unit: Unit, explosive: Explosive, tile: TilePosition): ForeseenBlast {
  const ground = sim.ground;
  const place = blastPlaceOf(sim, unit, explosive, tile, facingOnceTurned(unit.c.tile, unit.c.facing, tile));
  const breaking = breakingOf(ground, sim.broken, place.point, explosive.breachRadius);
  const fire = fireAfter(ground.fire, breaking.pieces);
  const harmed: { unit: Unit; damage: number }[] = [];
  for (const other of sim.units) {
    if (!other.able) {
      continue;
    }
    const damage = blastDamage(ground, fire, explosive, place.point, place.over, bodyAmong(fire, other));
    if (damage > 0) {
      harmed.push({ unit: other, damage });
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
