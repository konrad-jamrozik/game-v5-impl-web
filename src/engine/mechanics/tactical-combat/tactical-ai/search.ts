/**
 * TAI, Search: where a side that knows of no opponent looks for one. While a side has no Contact its Tactician keeps a
 * Search Tile, and the side acts as if one opponent stood there (`setStandIn`), so that whatever its Combatants weigh
 * draws them to where they would see that Tile.
 */
import { FACINGS, facingStep, isAhead } from '../geometry.ts';
import {
  UNREACHED,
  areaTiles,
  keptBySight,
  seenFrom,
  seerOn,
  tileAt,
  tileIndex,
  waysFrom,
  type Ground,
} from '../ground.ts';
import { DIRECTIONS, farFromMiddle, otherSide, type Side } from '../map.ts';
import { withinRange } from '../shots.ts';
import { endsTimeUnit } from '../strain.ts';
import {
  inFrontOf,
  isSpotted,
  leanTileOf,
  opponentsOf,
  setStandIn,
  type Sim,
  type Unit,
} from '../tactical-sim.ts';

/**
 * Whether a side looks for an opponent of whom it knows rather than fights them: the one on the Search Tile, or one who has
 * been out of its sight and hearing for a while.
 */
export const isLookedFor = (sim: Sim, foe: Unit): boolean =>
  foe.standIn ||
  (!isSpotted(sim, foe) && (foe.c.contact === null || sim.time - foe.c.contact.at > sim.ai.lostContactTime));

/**
 * The Tiles that a side has had in sight, 1 for each, by what the state holds of them: a hexadecimal digit for four
 * Tiles, or nothing at all for none.
 */
export function marksOf(seen: string, size: number): Uint8Array {
  const marks = new Uint8Array(size);
  for (let place = 0; place < seen.length; place += 1) {
    const digit = Number.parseInt(seen[place] as string, 16);
    for (let tile = 0; digit > 0 && tile < 4; tile += 1) {
      marks[4 * place + tile] = (digit >> (3 - tile)) & 1;
    }
  }
  return marks;
}

/** Whether a Tile is marked in what the state holds. */
export const isMarked = (seen: string, tile: number): boolean =>
  ((Number.parseInt(seen[tile >> 2] ?? '0', 16) >> (3 - (tile & 3))) & 1) === 1;

function seenOf(marks: Uint8Array): string {
  let seen = '';
  for (let tile = 0; tile < marks.length; tile += 4) {
    let digit = 0;
    for (let next = tile; next < tile + 4; next += 1) {
      digit = 2 * digit + (marks[next] ?? 0);
    }
    seen += digit.toString(16);
  }
  return seen;
}

/** In how many ways a Combatant stands on a Tile and looks: with one of the Facings, and no Lean or one of four. */
const LOOKS = FACINGS.length * (1 + DIRECTIONS.length);
/** More than any Sight range, in Tiles, and how many lists of Tiles in sight are kept for a ground at the most. */
const RANGES = 1000;
const SIGHTS_KEPT = 2048;
/** The Tiles that a Combatant has in sight, by the Tile they stand on, how they stand and look, and their Sight range. */
const sightsOn = keptBySight<Int32Array>(
  (_, key) => Math.floor(key / (LOOKS * RANGES)),
  ({ sightRange }) => sightRange + 2,
);

/** TCOMBAT, Line of sight: the Tiles that a Combatant has in sight. */
function inSightOf(sim: Sim, unit: Unit): Int32Array {
  const { ground } = sim;
  const { action, facing, lean, tile: stands } = unit.c;
  const look =
    FACINGS.indexOf(facing) * (1 + DIRECTIONS.length) + (lean === null ? 0 : 1 + DIRECTIONS.indexOf(lean));
  const key = (unit.at * LOOKS + look) * RANGES + unit.sightRange;
  // Whoever aims a Scoped shot sees only what lies about their target, wherever they are turned.
  const isScoped = action !== null && action.kind === 'aim' && action.shotType === 'scopedShot';
  const sights = sightsOn(ground);
  const kept = isScoped ? undefined : sights.get(key);
  if (kept !== undefined) {
    return kept;
  }
  const leansOver = leanTileOf(sim, unit);
  // From the Tile toward which it leans it sees what lies within its Sight range from its own, so a Tile further.
  const seers = [seerOn(ground, unit.at, unit.sightRange)];
  if (leansOver >= 0) {
    seers.push(seerOn(ground, leansOver, unit.sightRange + 1));
  }
  const step = facingStep(facing);
  const inSight: number[] = [];
  for (const seer of seers) {
    for (const tile of seenFrom(ground, seer)) {
      const dx = (tile % ground.width) - stands.x;
      const dy = Math.floor(tile / ground.width) - stands.y;
      if (
        withinRange(dx, dy, unit.sightRange) &&
        (isScoped ? inFrontOf(sim, unit, tileAt(ground, tile)) : isAhead(step, dx, dy))
      ) {
        inSight.push(tile);
      }
    }
  }
  const tiles = Int32Array.from(inSight);
  if (!isScoped) {
    if (sights.size >= SIGHTS_KEPT) {
      sights.clear();
    }
    sights.set(key, tiles);
  }
  return tiles;
}

/** TCOMBAT, Line of sight: marks the Tiles that a Combatant has in sight. */
export function markInSight(sim: Sim, unit: Unit, marks: Uint8Array): void {
  for (const tile of inSightOf(sim, unit)) {
    marks[tile] = 1;
  }
}

/** TAI, Phases: the Tiles of `looked` and those that a Combatant has in sight, in the form in which the state holds them. */
export function withSight(sim: Sim, unit: Unit, looked: string): string {
  if (sim.from.plainView) {
    return looked;
  }
  const marks = marksOf(looked, sim.ground.size);
  markInSight(sim, unit, marks);
  return seenOf(marks);
}

/**
 * TAI, Search, Where a search starts, for a side that has lost no Contact yet: the Tile of the Starting area of the
 * other side nearest to the middle of it, the northernmost of several, and the westernmost of those.
 */
function middleOfArea(ground: Ground, side: Side): number {
  const tiles = areaTiles(ground, side);
  const far = farFromMiddle(tiles.map((tile) => tileAt(ground, tile)));
  let middle = tiles[0] as number;
  for (const tile of tiles) {
    if (far(tileAt(ground, tile)) < far(tileAt(ground, middle))) {
      middle = tile;
    }
  }
  return middle;
}

/**
 * TAI, Search, Search Tile: of the Tiles not marked in `seen`, the one whose ways from where the search started and
 * from the nearest of `own` are the shortest together, so that the side does not go to and fro between two places that
 * are about as near to where the search started. The northernmost of several, and the westernmost of those; -1 where
 * no Tile is left.
 */
function unseenNearest(ground: Ground, from: number, own: readonly Unit[], seen: Uint8Array): number {
  const fromStart = waysFrom(ground, [from]);
  const fromOwn = waysFrom(
    ground,
    own.map(({ at }) => at),
  );
  let nearest = -1;
  let least = Infinity;
  for (let tile = 0; tile < ground.size; tile += 1) {
    if (seen[tile] === 0 && fromStart.at(tile) < UNREACHED) {
      const way = fromStart.at(tile) + fromOwn.at(tile);
      if (way < least) {
        least = way;
        nearest = tile;
      }
    }
  }
  return nearest;
}

/** TAI, Search: a side searches no more: it has a Contact, or its Tactical AI is turned off. */
export function endSearch(sim: Sim, side: Side): void {
  if (sim.tacticians[side].search !== null) {
    sim.tacticians[side].search = null;
    setStandIn(sim, side, null);
  }
}

/**
 * TAI, Search: what the Tactician of a side settles of its search, where `own` are its Combatants Able to fight: while
 * the side has no Contact it starts a search, and once in each Time Unit it counts what the side has in sight and picks
 * the next Search Tile where that was among it. In a Turn-based Tactical combat it does so whenever it is asked,
 * `own` are those of whom something changed, and `looked` is what the side has had in sight in its Phase.
 */
export function keepSearch(sim: Sim, side: Side, own: readonly Unit[], looked = ''): void {
  if (opponentsOf(sim, side).length > 0) {
    endSearch(sim, side);
    return;
  }
  const { ground } = sim;
  const tactician = sim.tacticians[side];
  const { search } = tactician;
  if (search === null) {
    const tile = tactician.lost ?? tileAt(ground, middleOfArea(ground, otherSide(side)));
    // Nothing counts as seen yet, and the Tile at which the search starts lies at no way from itself.
    tactician.search = { from: tile, tile, seen: seenOf(new Uint8Array(ground.size)) };
    setStandIn(sim, side, tile);
    return;
  }
  if (!sim.turnBased && !endsTimeUnit(sim.time)) {
    return;
  }
  const seen = marksOf(search.seen, ground.size);
  marksOf(looked, ground.size).forEach((mark, tile) => {
    seen[tile] = (seen[tile] as number) | mark;
  });
  for (const unit of own) {
    markInSight(sim, unit, seen);
  }
  if (seen[tileIndex(ground, search.tile)] === 0) {
    tactician.search = { ...search, seen: seenOf(seen) };
    return;
  }
  const ready = sim.units.filter((unit) => unit.able && !unit.standIn && unit.c.side === side);
  const next = unseenNearest(ground, tileIndex(ground, search.from), ready, seen);
  if (next < 0) {
    // Searched in vain: the search starts anew.
    seen.fill(0);
  }
  const tile = next < 0 ? search.from : tileAt(ground, next);
  tactician.search = { from: search.from, tile, seen: seenOf(seen) };
  setStandIn(sim, side, tile);
}
