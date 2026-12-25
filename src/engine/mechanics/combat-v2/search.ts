/**
 * TAI, Search: where a side that knows of no opponent looks for one. While a side has no Contact its Tactician keeps a
 * Search Tile, and the side acts as if one opponent stood there (`setStandIn`), so that whatever its Combatants weigh
 * draws them to where they would see that Tile.
 */
import {
  UNREACHED,
  areaTiles,
  seenFrom,
  seerOn,
  tileAt,
  tileIndex,
  waysFrom,
  type Ground,
} from './ground.ts';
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
