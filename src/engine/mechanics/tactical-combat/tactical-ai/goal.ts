/**
 * TAI, Goal Tiles: where a Fire team goes while it has nobody to fight. A side whose Fire teams all go the shortest way
 * to the same place stands there in one heap, sees and shoots from one side only, and leaves the rest of the Combat map
 * empty. So each Fire team has a Goal Tile of its own: while its side searches, a part of the ground that nobody of the
 * side has looked at yet, and while others of its side fight, a place near the opponents on a side of them where no
 * other Fire team is. The Fire teams keep away from one another as far as the Combat map has room for all of them.
 *
 * The Goal Tile is picked from a grid of Tiles near the Fire team by a sum of distances, so that it takes little work,
 * and each Combatant of the Fire team finds their way there by themselves (`tactical-ai/play.ts`). It reads only what the side
 * knows.
 */
import { tileIndex, type Ground } from '../ground.ts';
import type { Side, TilePosition } from '../map.ts';
import { marksOf } from './search.ts';
import type { Sim, Unit } from '../tactical-sim.ts';
import type { FireTeam } from '../tactical-state.ts';

/** The numbers by which a Goal Tile is picked. Each distance is in Tiles, and what a Goal Tile loses is in Tiles too. */
const GOALS = {
  /** Every how many Tiles, from west to east and from north to south, one is weighed, and how far off at the most. */
  grid: 4,
  reach: 34,
  /** What another Fire team on the same Tile takes, less the farther off it is, as far as the Fire teams keep apart. */
  together: 32,
  /** What share of the room that the Combat map has for each Fire team they keep apart, and how far at the least. */
  roomShare: 0.8,
  leastApart: 8,
  /** What each Tile of the way there takes. */
  travel: 0.35,
  /** What each Tile to the side of the way to where the search started takes while that is far. */
  aside: 0.25,
  /** From how far off a Fire team goes toward where the search started on a broad front, in place of to its Tiles. */
  far: 40,
  /** Between which distances from the nearest opponent a Goal Tile lies, and what each Tile nearer than that takes. */
  nearest: 14,
  furthest: 24,
  tooNear: 2,
  /** What it takes that an opponent watches the Tile. */
  watched: 12,
  /**
   * What it takes that another Fire team is on the same side of the nearest opponent, less the further it is round it, up
   * to a right angle, and how far from that opponent such a Fire team is at the most.
   */
  sameSide: 14,
  round: 40,
  /** What the Goal Tile that the Fire team has already, and the Search Tile while no other goes there, gain. */
  kept: 5,
  sought: 12,
  /** How much better than where the Fire team stands a Goal Tile must be, and how far from there. */
  better: 5,
  apart: 6,
};

/** What a Goal Tile is picked by. */
interface GoalAsk {
  /** The picture of the side. */
  readonly sim: Sim;
  readonly side: Side;
  readonly fireTeam: FireTeam;
  /** The Combatants of the Fire team. */
  readonly own: readonly Unit[];
  /** Whom the side looks for, where it searches, or else the opponents that it fights. */
  readonly foes: readonly Unit[];
  readonly searching: boolean;
  /** The Goal Tile that the Fire team has; null for none. */
  readonly was: number | null;
  /** TAI, Watched ground: the harm on each Tile, and up to which one a Tile counts as out of sight. */
  readonly harm: Int32Array;
  readonly quiet: number;
}

const distance = (ax: number, ay: number, bx: number, by: number): number => {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
};

/** The middle of where some Combatants stand. */
function middleOfUnits(units: readonly Unit[]): TilePosition {
  let x = 0;
  let y = 0;
  for (const { c } of units) {
    x += c.tile.x;
    y += c.tile.y;
  }
  return { x: x / units.length, y: y / units.length };
}

/** The Tiles that are weighed for a Goal Tile: those of a grid within reach of the Fire team on which one can stand. */
function gridNear({ width, height, open }: Ground, middle: TilePosition): number[] {
  const { grid, reach } = GOALS;
  const tiles: number[] = [];
  const first = (at: number): number => Math.max(0, Math.floor((at - reach) / grid)) * grid + grid / 2;
  for (let y = first(middle.y); y < height && y <= middle.y + reach; y += grid) {
    for (let x = first(middle.x); x < width && x <= middle.x + reach; x += grid) {
      // The Tile itself, or the one beside it where a Tile object fills it.
      const tile = y * width + x;
      const on = open[tile] === 1 ? tile : x + 1 < width && open[tile + 1] === 1 ? tile + 1 : -1;
      if (on >= 0 && distance(x, y, middle.x, middle.y) <= reach) {
        tiles.push(on);
      }
    }
  }
  return tiles;
}

/**
 * TAI, Goal Tiles: the Goal Tile of a Fire team; null where it does best to stay where it is, and where it searches alone,
 * since it then goes to whomever it looks for.
 */
export function goalTile({
  sim,
  side,
  fireTeam,
  own,
  foes,
  searching,
  was,
  harm,
  quiet,
}: GoalAsk): number | null {
  const { ground } = sim;
  const { width, size } = ground;
  const middle = middleOfUnits(own);
  const tactician = sim.tacticians[side];

  // Where the other Fire teams are, or are to be.
  const teams = new Map<FireTeam, Unit[]>();
  for (const unit of sim.units) {
    if (unit.able && !unit.standIn && unit.c.side === side && unit.c.fireTeam !== fireTeam) {
      const team = teams.get(unit.c.fireTeam);
      if (team === undefined) {
        teams.set(unit.c.fireTeam, [unit]);
      } else {
        team.push(unit);
      }
    }
  }
  const others: TilePosition[] = [];
  for (const plan of tactician.plans) {
    const team = teams.get(plan.fireTeam);
    if (team !== undefined) {
      others.push(
        plan.goal === null ? middleOfUnits(team) : { x: plan.goal % width, y: Math.floor(plan.goal / width) },
      );
    }
  }
  const apart = Math.min(
    sim.ai.planTeamDistance,
    Math.max(GOALS.leastApart, GOALS.roomShare * Math.sqrt(size / (teams.size + 1))),
  );
  const togetherOn = (x: number, y: number): number => {
    let sum = 0;
    for (const other of others) {
      const off = distance(x, y, other.x, other.y);
      if (off < apart) {
        sum += GOALS.together * (1 - off / apart);
      }
    }
    return sum;
  };
  /** The nearest of the opponents, and how far off it is. */
  const nearestFoe = (x: number, y: number): { readonly at: TilePosition; readonly off: number } => {
    let at = (foes[0] as Unit).c.tile;
    let off = Infinity;
    for (const { c } of foes) {
      const far = distance(x, y, c.tile.x, c.tile.y);
      if (far < off) {
        off = far;
        at = c.tile;
      }
    }
    return { at, off };
  };
  /** How much another Fire team is on the same side of an opponent: 1 where it is right the same, 0 from a right angle on. */
  const sameSide = (x: number, y: number, { at, off }: ReturnType<typeof nearestFoe>): number =>
    others.reduce((most, other) => {
      const far = distance(other.x, other.y, at.x, at.y);
      return far === 0 || off === 0 || far > GOALS.round
        ? most
        : Math.max(most, ((x - at.x) * (other.x - at.x) + (y - at.y) * (other.y - at.y)) / (far * off));
    }, 0);

  const sought = searching ? foes.map(({ at }) => at) : [];
  /** What a Tile lacks of being where the Fire team is of use. */
  let lack: (x: number, y: number, tile: number) => number;
  if (searching) {
    if (teams.size === 0) {
      return null;
    }
    const { search } = tactician;
    const seen = search === null ? null : marksOf(search.seen, size);
    const from = search === null ? null : search.from;
    const dx = from === null ? 0 : from.x - middle.x;
    const dy = from === null ? 0 : from.y - middle.y;
    const left = Math.sqrt(dx * dx + dy * dy);
    lack = (x, y, tile) => {
      if (seen !== null && seen[tile] === 1 && !sought.includes(tile)) {
        return Infinity;
      }
      if (from === null) {
        return nearestFoe(x, y).off;
      }
      if (left <= GOALS.far) {
        return distance(x, y, from.x, from.y);
      }
      const on = ((x - middle.x) * dx + (y - middle.y) * dy) / left;
      const off = Math.abs((x - middle.x) * dy - (y - middle.y) * dx) / left;
      return left - on + GOALS.aside * off;
    };
  } else {
    lack = (x, y, tile) => {
      const near = nearestFoe(x, y);
      return (
        (near.off < GOALS.nearest
          ? GOALS.tooNear * (GOALS.nearest - near.off)
          : Math.max(0, near.off - GOALS.furthest)) +
        GOALS.sameSide * sameSide(x, y, near) +
        ((harm[tile] as number) > quiet ? GOALS.watched : 0)
      );
    };
  }
  const weigh = (tile: number): number => {
    const x = tile % width;
    const y = (tile - x) / width;
    return (
      lack(x, y, tile) +
      togetherOn(x, y) +
      GOALS.travel * distance(x, y, middle.x, middle.y) -
      (tile === was ? GOALS.kept : 0) -
      (sought.includes(tile) && !others.some((other) => distance(x, y, other.x, other.y) <= GOALS.grid)
        ? GOALS.sought
        : 0)
    );
  };

  const tiles = gridNear(ground, middle);
  for (const tile of was === null ? sought : [...sought, was]) {
    const x = tile % width;
    if (distance(x, (tile - x) / width, middle.x, middle.y) <= GOALS.reach) {
      tiles.push(tile);
    }
  }
  let best = -1;
  let least = Infinity;
  for (const tile of tiles) {
    const score = weigh(tile);
    if (score < least) {
      least = score;
      best = tile;
    }
  }
  if (searching) {
    return best >= 0 ? best : null;
  }
  const x = best % width;
  const here = tileIndex(ground, {
    x: Math.round(middle.x),
    y: Math.round(middle.y),
  });
  return best < 0 ||
    distance(x, (best - x) / width, middle.x, middle.y) < GOALS.apart ||
    weigh(here) < least + GOALS.better
    ? null
    : best;
}
