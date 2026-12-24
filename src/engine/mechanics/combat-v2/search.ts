/**
 * TAI, Search: where a side that knows of no opponent looks for one. While a side has no Contact its Tactician keeps a
 * Search Tile, and the side acts as if one opponent stood there (`setStandIn`), so that whatever its Combatants weigh
 * draws them to where they would see that Tile.
 */
import { areaTiles, nearestByWay, seenFrom, seerOn, tileAt, tileIndex, type Ground } from './ground.ts';
import { farFromMiddle, otherSide, type Side } from './map.ts';
import { endsTimeUnit } from './strain.ts';
import {
  inFrontOf,
  inSightRange,
  leanTileOf,
  opponentsOf,
  setStandIn,
  type Sim,
  type Unit,
} from './tactical-sim.ts';

/** The Tiles that a side has had in sight, 1 for each, as the state holds them: a hexadecimal digit for four Tiles. */
export const marksOf = (seen: string, size: number): Uint8Array =>
  Uint8Array.from({ length: size }, (_, tile) => {
    const digit = Number.parseInt(seen[tile >> 2] as string, 16);
    return (digit >> (3 - (tile & 3))) & 1;
  });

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

/** TCOMBAT, Line of sight: marks the Tiles that a Combatant has in sight. */
function markInSight(sim: Sim, unit: Unit, marks: Uint8Array): void {
  const leansOver = leanTileOf(sim, unit);
  // From the Tile toward which it leans it sees what lies within its Sight range from its own, so a Tile further.
  const seers = [seerOn(sim.ground, unit.at, unit.sightRange)];
  if (leansOver >= 0) {
    seers.push(seerOn(sim.ground, leansOver, unit.sightRange + 1));
  }
  for (const seer of seers) {
    for (const tile of seenFrom(sim.ground, seer)) {
      if (marks[tile] !== 0) {
        continue;
      }
      const to = tileAt(sim.ground, tile);
      if (inSightRange(unit, unit.c.tile, to) && inFrontOf(sim, unit, to)) {
        marks[tile] = 1;
      }
    }
  }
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
 * TAI, Search, Search Tile: of the Tiles not marked in `seen`, the one at the least way from where the search started,
 * the northernmost of several, and the westernmost of those; -1 where no Tile is left.
 */
const unseenNearest = (ground: Ground, from: number, seen: Uint8Array): number =>
  nearestByWay(ground, from, (tile) => seen[tile] === 0);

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
 * the next Search Tile where that was among it. In a Turn-based Tactical combat it does so whenever it is asked, and
 * `own` are those of whom something changed.
 */
export function keepSearch(sim: Sim, side: Side, own: readonly Unit[]): void {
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
  for (const unit of own) {
    markInSight(sim, unit, seen);
  }
  if (seen[tileIndex(ground, search.tile)] === 0) {
    tactician.search = { ...search, seen: seenOf(seen) };
    return;
  }
  const next = unseenNearest(ground, tileIndex(ground, search.from), seen);
  if (next < 0) {
    // Searched in vain: the search starts anew.
    seen.fill(0);
  }
  const tile = next < 0 ? search.from : tileAt(ground, next);
  tactician.search = { from: search.from, tile, seen: seenOf(seen) };
  setStandIn(sim, side, tile);
}
