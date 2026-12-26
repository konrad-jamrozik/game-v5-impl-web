/**
 * TAI, How a Fire team searches: how a Fire team goes in by a closed Door, behind which somebody may wait whom nobody has
 * seen. Whoever opens it stands in front of them all at once, so nobody goes in alone while others of the Fire team are
 * near: they wait right before the Door until another has their weapon trained on it, from a Tile from which that one sees
 * past them as much as can be of what lies behind it.
 *
 * Only a Simultaneous Tactical combat needs it: in a Phase whoever goes in may still shoot with the time they have left.
 */
import { facingNearest, type Facing } from './geometry.ts';
import { hasSight, pathField, seenFrom, seerOn, stepTimeAt, waysFrom, type Ground } from './ground.ts';
import { closeness } from './plan-ground.ts';
import type { Sim, Unit } from './tactical-sim.ts';
import type { TacticalJob } from './tactical-state.ts';
import { IN_VIEW, TURN_AI } from './turn-weigh.ts';

/** From how far off, in Ticks, a Fire team gathers at a closed Door, and how long others may take to where they cover it. */
const GATHERS = 250;
const COMES = 350;
/** From how far off a Door is covered at the most, in Tiles, and how far those who cover it stand from each other. */
const REACH = 8;
const APART = 1.5;
/** What a Phase on the way to a Tile from which a Door is covered costs, where one that sees all behind the Door is worth 1. */
const WAY = 0.4;
/** How much less long the way to the Door counts for whoever waits at it already, in Ticks. */
const KEEPS = 80;
/** How near where somebody is looked for the ground behind a Door counts the most, in Tiles, and what it counts for elsewhere. */
const ABOUT = 2;
const ELSEWHERE = 0.1;
/** From how far off the shots of whoever covers a Door do hardly anything at once, in Tiles. */
const TELLS = 14;
/** What it counts for that a Tile behind the Door comes into view only a Step away from where somebody covers it. */
const A_STEP_AWAY = 0.2;
/** How near the Door whoever is to go in waits, in Tiles: right before it or right beside it. */
const BESIDE = 1.5;
/** How far from the middle of its Edge a line may pass through a Door, and how far past whoever stands in the Doorway, in Tiles. */
const OPENING = 0.42;
const PAST = 0.4;

/** A closed Door on the way of somebody: the Tile before it and the one behind it. */
interface ClosedDoor {
  readonly before: number;
  readonly behind: number;
}

/** What somebody does at a closed Door: where they are to be, and which way they look there. */
export interface AtDoor {
  readonly unit: Unit;
  readonly tile: number;
  readonly facing: Facing;
  /** Whether they are the one who opens it, and whether they do so now; the others Kneel where they cover it. */
  readonly opens: boolean;
  readonly goesIn: boolean;
}

/** The first closed Door on the shortest way from a Tile to some Tiles, with how long it takes to it; null for none near. */
function doorAhead(
  ground: Ground,
  from: number,
  goals: readonly number[],
): { readonly door: ClosedDoor; readonly time: number } | null {
  const ways = waysFrom(ground, goals);
  const steps = ground.steps.standard;
  let at = from;
  let time = 0;
  while (time <= GATHERS && ways.at(at) > 0) {
    let best = -1;
    let least = Infinity;
    for (let place = at * 8; place < at * 8 + 8; place += 1) {
      const beside = ground.stepTo[place] as number;
      if (beside >= 0) {
        const on = stepTimeAt(ground, steps, place) + ways.at(beside);
        if (on < least) {
          least = on;
          best = place;
        }
      }
    }
    if (best < 0) {
      return null;
    }
    const next = ground.stepTo[best] as number;
    if (ground.stepOpens[best] === 1) {
      return { door: { before: at, behind: next }, time };
    }
    time += stepTimeAt(ground, steps, best);
    at = next;
  }
  return null;
}

/** What was worked out for the closed Doors of a ground: what each Tile near one is worth to cover it from. */
const kept = new WeakMap<Ground, Map<string, ReadonlyMap<number, number>>>();
const KEPT = 32;

/**
 * For each Tile near a closed Door from which it is in sight: how much of what lies behind the Door comes into view from
 * there, or from a Step away, once it is open, past whoever stands in the Doorway, as a share of what does at the best of
 * them; the ground near `goal` counts the most, and the less the farther off it is. Nobody covers it from straight behind
 * whoever goes in, where they would neither see past them nor be out of the way of the shots at them.
 */
function coversOf(ground: Ground, { before, behind }: ClosedDoor, goal: number): ReadonlyMap<number, number> {
  let on = kept.get(ground);
  if (on === undefined) {
    on = new Map();
    kept.set(ground, on);
  }
  const key = `${before},${behind},${goal}`;
  const known = on.get(key);
  if (known !== undefined) {
    return known;
  }
  const { width } = ground;
  const xOf = (tile: number): number => tile % width;
  const yOf = (tile: number): number => Math.floor(tile / width);
  const inside = [...seenFrom(ground, seerOn(ground, behind, IN_VIEW))]
    .filter((tile) => ground.open[tile] === 1 && !hasSight(ground, before, tile, IN_VIEW + 2))
    .map((tile) => ({
      x: xOf(tile),
      y: yOf(tile),
      counts: Math.max(
        ELSEWHERE,
        closeness((xOf(tile) - xOf(goal)) ** 2 + (yOf(tile) - yOf(goal)) ** 2, ABOUT),
      ),
    }));

  /** For each Tile: what each Tile behind the Door counts for that comes into view there. */
  const seen = new Map<number, Float32Array>();
  const hx = xOf(behind);
  const hy = yOf(behind);
  const mx = (xOf(before) + hx) / 2;
  const my = (yOf(before) + hy) / 2;
  const goesAcross = xOf(before) !== hx;
  for (const tile of seenFrom(ground, seerOn(ground, before, REACH))) {
    if (ground.open[tile] !== 1 || tile === before) {
      continue;
    }
    const x = xOf(tile);
    const y = yOf(tile);
    const views = new Float32Array(inside.length);
    for (const [place, to] of inside.entries()) {
      const dx = to.x - x;
      const dy = to.y - y;
      // Where the line passes the Edge of the Door, and how far beside the one who stands in the Doorway.
      const share = goesAcross ? (mx - x) / dx : (my - y) / dy;
      const off = goesAcross ? y + share * dy - my : x + share * dx - mx;
      const aside = Math.abs((hx - x) * dy - (hy - y) * dx) / Math.sqrt(dx * dx + dy * dy);
      if (share > 0 && share < 1 && Math.abs(off) <= OPENING && aside >= PAST) {
        views[place] = to.counts * closeness(dx * dx + dy * dy, TELLS);
      }
    }
    seen.set(tile, views);
  }
  const values = new Map<number, number>();
  let best = 0;
  for (const [tile, views] of seen) {
    const beside: Float32Array[] = [];
    for (let place = tile * 8; place < tile * 8 + 8; place += 1) {
      const next = seen.get(ground.stepTo[place] as number);
      if (next !== undefined) {
        beside.push(next);
      }
    }
    let sum = 0;
    let own = 0;
    views.forEach((counts, place) => {
      own += counts;
      sum += beside.reduce((most, next) => Math.max(most, A_STEP_AWAY * (next[place] as number)), counts);
    });
    if (own > 0 && (goesAcross ? yOf(tile) !== hy : xOf(tile) !== hx)) {
      values.set(tile, sum);
      best = Math.max(best, sum);
    }
  }
  for (const [tile, value] of values) {
    values.set(tile, value / best);
  }
  if (on.size >= KEPT) {
    on.clear();
  }
  on.set(key, values);
  return values;
}

/**
 * What a Fire team that searches for somebody does at a closed Door on its way to `goals`, of which the first is where
 * they are looked for: who waits right before it until somebody covers them, or until they have waited long enough, and
 * then goes in, and who covers it from where. Empty where there is none near.
 */
export function atClosedDoor(
  picture: Sim,
  team: readonly Unit[],
  goals: readonly number[],
  was: ReadonlyMap<string, TacticalJob>,
): readonly AtDoor[] {
  const { ground, time, rules } = picture;
  const { width } = ground;
  const toward = (from: number, to: number): Facing =>
    facingNearest((to % width) - (from % width), Math.floor(to / width) - Math.floor(from / width));
  let first: { readonly unit: Unit; readonly door: ClosedDoor } | null = null;
  let least = Infinity;
  for (const unit of team.length < 2 ? [] : team) {
    const found = doorAhead(ground, unit.at, goals);
    if (found !== null) {
      const job = was.get(unit.c.id);
      const takes = found.time - (job?.kind === 'watch' && job.covered ? KEEPS : 0);
      if (takes < least) {
        least = takes;
        first = { unit, door: found.door };
      }
    }
  }
  if (first === null) {
    return [];
  }
  const { unit: opener, door } = first;
  const values = coversOf(ground, door, goals[0] as number);
  const waiting = team.filter((unit) => unit !== opener);
  const fields = new Map(
    waiting.map((unit) => [unit, pathField(ground, ground.steps.standard, unit.at, null, COMES)]),
  );
  const covers: AtDoor[] = [];
  while (waiting.length > 0) {
    let best: { readonly unit: Unit; readonly tile: number } | null = null;
    let most = 0;
    for (const unit of waiting) {
      const { time: takes, reached } = fields.get(unit) as ReturnType<typeof pathField>;
      const job = was.get(unit.c.id);
      for (const tile of reached) {
        const value = values.get(tile);
        if (value === undefined) {
          continue;
        }
        const keeps = job?.kind === 'watch' && job.way.at(-1) === tile ? 0.1 : 0;
        const worth = value + keeps - (WAY * (takes[tile] as number)) / rules.phaseTime;
        if (
          worth > most &&
          !covers.some(
            (other) =>
              ((other.tile % width) - (tile % width)) ** 2 +
                (Math.floor(other.tile / width) - Math.floor(tile / width)) ** 2 <
              APART ** 2,
          )
        ) {
          most = worth;
          best = { unit, tile };
        }
      }
    }
    if (best === null) {
      break;
    }
    covers.push({ ...best, facing: toward(best.tile, door.before), opens: false, goesIn: false });
    waiting.splice(waiting.indexOf(best.unit), 1);
  }
  const isCovered = covers.some(
    ({ unit: { c, at }, tile, facing }) =>
      at === tile &&
      c.kneeling &&
      c.carry === 'raised' &&
      c.facing === facing &&
      !c.ducking &&
      c.action === null,
  );
  // Whoever is making a Step counts on the Tile that they come from until it ends.
  const { action } = opener.c;
  const on = action !== null && action.kind === 'step' ? action.to.y * width + action.to.x : opener.at;
  const off =
    ((on % width) - (door.before % width)) ** 2 +
    (Math.floor(on / width) - Math.floor(door.before / width)) ** 2;
  const isThere = off <= BESIDE ** 2;
  const waited = isThere && time - (opener.c.lastStep?.at ?? 0) >= TURN_AI.waits;
  return covers.length === 0
    ? []
    : [
        {
          unit: opener,
          tile: isThere ? on : door.before,
          facing: toward(door.before, door.behind),
          opens: true,
          goesIn: isCovered || waited,
        },
        ...covers,
      ];
}
