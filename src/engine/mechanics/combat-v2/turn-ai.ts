/**
 * TAI, Phases: how the Tactical AI goes through a Phase, in three layers of command. The Tactician of the side settles
 * what each Fire team does (`turn-side.ts`), the leader of each Fire team settles the Job of each of its Combatants
 * (`turn-team.ts`), and each Combatant decides by itself how it does its Job (`turn-play.ts`).
 *
 * The Combatants act one after another, each by what the ones before it really came to: first those that pin opponents,
 * then those that shoot as they see best, and then those that go round or go in, which so find the opponents Ducking
 * and with no Time left for Reaction shots. A Combatant carries out the whole of what it has settled, e.g. it goes, gets
 * down, and shoots, and weighs anew only what comes after a shot or after something that it did not count on. So it
 * does not go back on itself.
 */
import { facingNearest } from './geometry.ts';
import { POSTURES, hasSight, postureIndex, tileAt, waysFrom, type Ground } from './ground.ts';
import { lookouts } from './plan-ground.ts';
import { keepSearch, withSight } from './search.ts';
import { shotTime } from './shots.ts';
import { bodiesChanged, isSpotted, pictureOf, postureOf, type Unit } from './tactical-sim.ts';
import type { JobKind, TacticalJob, TacticalOrderRequest, TacticalPlan, Task } from './tactical-state.ts';
import { carryOut, timeLeftOf, type Carried } from './turn-actions.ts';
import { freeFrom, madeSince, show, type Turns } from './turn-changes.ts';
import {
  bestPlay,
  facingToward,
  facingUnseen,
  foesOf,
  isClear,
  isGone,
  nearFoesOf,
  ownOf,
  reloadsNow,
  squareOf,
  wayOf,
  weighingOf,
  type Ahead,
  type Play,
  type Weighing,
} from './turn-play.ts';
import { isOutdated, roundOf, settleSide } from './turn-side.ts';
import { comesIntoView, reactionCost, threatAt, turnFoesOf } from './turn-weigh.ts';

/** In which order the Combatants of a side act, by what each is there for. */
const TURNS: Readonly<Record<JobKind, number>> = {
  pin: 0,
  hold: 0,
  attack: 1,
  watch: 1,
  goIn: 2,
  goRound: 3,
  moveUp: 4,
  search: 4,
  fallBack: 4,
};

/** How many Tactical orders a Combatant gets in a Phase at the most, and how often its Job is settled anew meanwhile. */
const ORDERS = 16;
const ANEW = 5;
/** How often a Combatant that stops to look turns at the most: to one side, to the other, and behind it. */
const LOOKS_ABOUT = 3;

/** The Plan and the Job of a Combatant. */
function jobOf(
  turns: Turns,
  unit: Unit,
): { readonly plan: TacticalPlan | null; readonly job: TacticalJob | null } {
  const { sim, side } = turns;
  const plan = sim.tacticians[side].plans.find((each) => each.fireTeam === unit.c.fireTeam) ?? null;
  return { plan, job: plan?.jobs.find((each) => each.combatant === unit.c.id) ?? null };
}

/** Weighs what a Combatant does next; one that is Ducking weighs it as if it came up first. */
function settlePlay(
  turns: Turns,
  unit: Unit,
  turned: boolean,
  ahead: Ahead | null | undefined,
): { readonly weighing: Weighing; readonly play: Play } {
  const { plan, job } = jobOf(turns, unit);
  const { ducking } = unit.c;
  if (ducking) {
    unit.c.ducking = false;
    bodiesChanged(turns.sim);
  }
  const weighing = weighingOf(turns, unit, job, plan, plan === null ? null : roundOf(turns, plan), {
    turned,
    ducking,
    ahead,
  });
  const play = bestPlay(weighing);
  if (ducking) {
    unit.c.ducking = true;
    bodiesChanged(turns.sim);
  }
  return { weighing, play };
}

/** Whether what a Combatant came to do is over because something happened that it did not count on. */
const isBrokenOff = ({ stopped }: Carried): boolean => stopped !== 'done';

/**
 * Where a Combatant has been in this Phase, whether it has gone back over one of these Tiles, and what it weighed last
 * where it is to reload once it is done.
 */
interface Been {
  /** Where it was when its Phase began. */
  readonly from: number;
  readonly tiles: Set<number>;
  back: boolean;
  reloads: Weighing | null;
}

/**
 * Has a Combatant do what does best with its Time left, until nothing does better than to stay as it is. Returns
 * whether it is done, i.e. false where its side comes to know of others and what each is to do is to be settled anew.
 */
function act(turns: Turns, unit: Unit, been: Been): boolean {
  const { sim } = turns;
  let turned = false;
  // What counts as ahead where it stopped on its way only to look and goes on as it set out. A side that searches keeps in
  // mind where it has looked, so there it may as well go on in its next Phase, unless it did so in its last one already and
  // drew back; any other must use what it sees at once.
  let ahead: Ahead | null = null;
  let given = 0;
  const give = (order: TacticalOrderRequest, way?: readonly number[]): Carried => {
    given += 1;
    return carryOut(turns, unit, order, 'ai', way);
  };
  /** Has it turn toward what came into view with its last Step but lies aside; returns whether nothing came between. */
  const looksAbout = (way: readonly number[]): boolean => {
    const came = comesIntoView(sim.ground, way[way.length - 2] as number, unit.at);
    for (let times = 0; times < LOOKS_ABOUT; times += 1) {
      const facing = facingUnseen(turns, unit, came);
      if (facing === null) {
        break;
      }
      const { kneeling, lean } = unit.c;
      const carried = give({ kind: 'face', facing, kneeling, lean });
      if (!carried.acted || isBrokenOff(carried) || isOutdated(turns)) {
        return false;
      }
    }
    return true;
  };
  been.reloads = null;
  while (given < ORDERS && unit.able && sim.stage === 'fight' && timeLeftOf(unit) > 0) {
    const { weighing, play } = settlePlay(turns, unit, turned, been.tiles.size === 1 ? undefined : ahead);
    ahead = null;
    if (play.order !== null) {
      if (!give(play.order).acted) {
        break;
      }
      turned = false;
      continue;
    }
    const goes = play.tile !== unit.at;
    if (goes) {
      if (been.back) {
        // It has looked out and drawn back already, and what it saw is still there.
        break;
      }
      const way = wayOf(weighing, play);
      const to = way[way.length - 1] as number;
      const carried = give(
        { kind: 'goTo', tile: tileAt(sim.ground, to), stepType: play.runs ? 'sprint' : 'standard' },
        way,
      );
      if (!carried.acted) {
        break;
      }
      for (const tile of way.slice(1, way.indexOf(unit.at) + 1)) {
        been.back ||= been.tiles.has(tile);
        been.tiles.add(tile);
      }
      turned = false;
      if (isOutdated(turns)) {
        return false;
      }
      if (isBrokenOff(carried)) {
        continue;
      }
      if (to !== play.tile) {
        const looked = looksAbout(way);
        if (isOutdated(turns)) {
          return false;
        }
        keepSearch(sim, turns.side, [unit], turns.looked);
        ahead =
          looked &&
          weighing.ahead !== null &&
          (sim.tacticians[turns.side].search === null || weighing.job?.trail[0] === been.from)
            ? { ...weighing.ahead, tile: play.tile }
            : null;
        continue;
      }
    }
    const { c } = unit;
    if (play.posture !== postureIndex(postureOf(unit))) {
      const { kneeling, lean } = POSTURES[play.posture] as (typeof POSTURES)[number];
      const facing =
        play.foe === null ? c.facing : facingToward(c.facing, play.foe.x - c.tile.x, play.foe.y - c.tile.y);
      const carried = give({ kind: 'face', facing, kneeling, lean });
      if (!carried.acted) {
        break;
      }
      turned = true;
      if (isOutdated(turns)) {
        return false;
      }
      if (isBrokenOff(carried)) {
        continue;
      }
    }
    if (play.foe === null || play.shotType === null) {
      if (!reloadsNow(weighing, timeLeftOf(unit))) {
        break;
      }
      const { handling, refilled } = c;
      const least = handling.shotTypes.reduce(
        (time, shotType) => Math.min(time, shotTime(sim.rules, handling, shotType)),
        Infinity,
      );
      if (timeLeftOf(unit) < handling.refillTime - refilled + least) {
        // No shot follows, so it looks about first.
        been.reloads = weighing;
        break;
      }
      if (!give({ kind: 'reload' }).acted) {
        break;
      }
      continue;
    }
    // Once it has gone or turned it looks again at what stands between.
    if ((goes || turned) && !isClear(turns, unit, play.foe.unit, play.shotType)) {
      given += 1;
      turned = true;
      continue;
    }
    const carried = give({ kind: 'shoot', target: play.foe.unit.c.id, shotType: play.shotType });
    if (!carried.acted) {
      if (play.tile === unit.at && turned) {
        // From here it sees less than it took itself to see.
        continue;
      }
      break;
    }
    turned = false;
    if (isOutdated(turns)) {
      return false;
    }
  }
  return true;
}

/**
 * The Tile at which an opponent on its way to a Combatant comes into its view: of the way from the one to the other, the
 * furthest off that the Combatant has in sight all along; -1 where it sees none.
 */
function comesAt(ground: Ground, unit: Unit, foe: number): number {
  const ways = waysFrom(ground, [foe]);
  let at = unit.at;
  let seen = -1;
  for (;;) {
    let next = -1;
    let least = ways.at(at);
    for (let place = at * 8; place < at * 8 + 8; place += 1) {
      const beside = ground.stepTo[place] as number;
      if (beside >= 0 && ways.at(beside) < least) {
        least = ways.at(beside);
        next = beside;
      }
    }
    if (next < 0 || !hasSight(ground, unit.at, next, unit.sightRange)) {
      return seen;
    }
    seen = next;
    at = next;
  }
}

/** Has a Combatant that is done look toward where the opponents are most likely to come from. */
function lookOut(turns: Turns, unit: Unit): void {
  const { sim, side } = turns;
  const { c } = unit;
  if (c.ducking || timeLeftOf(unit) < sim.rules.rotationTime) {
    return;
  }
  const picture = pictureOf(sim, side);
  const { ground } = picture;
  const foes = turnFoesOf(picture, nearFoesOf(unit, foesOf(picture, side)), isGone(turns), turns.made);
  let toward: { readonly x: number; readonly y: number } | null = null;
  let most = 0;
  let nearest: { readonly x: number; readonly y: number; readonly at: number } | null = null;
  let least = Infinity;
  for (const foe of foes) {
    const harm = hasSight(ground, foe.at, unit.at, foe.range)
      ? threatAt(ground, picture.rules.phaseTime, foe, unit.at, 0) * foe.certainty
      : 0;
    if (harm > most) {
      most = harm;
      toward = foe;
    }
    const square = squareOf(unit, foe.unit);
    if (square < least) {
      least = square;
      nearest = foe;
    }
  }
  if (nearest === null) {
    return;
  }
  // Nobody has it in sight, so it looks where the nearest would come into view.
  if (toward === null) {
    const comes = comesAt(ground, unit, nearest.at);
    toward = comes < 0 ? null : tileAt(ground, comes);
  }
  const facing =
    toward !== null
      ? facingNearest(toward.x - c.tile.x, toward.y - c.tile.y)
      : (lookouts(ground, [unit.at], nearest.x, nearest.y)[0] ?? c.facing);
  if (facing !== c.facing) {
    carryOut(turns, unit, { kind: 'face', facing, kneeling: c.kneeling, lean: c.lean }, 'ai');
  }
}

/** TAI, Who acts first: settles what the next Combatant of the side that acts does, or ends its Phase. */
export function decideNext(turns: Turns): void {
  const { sim, side } = turns;
  const start = (turns.number - 1) * sim.rules.phaseTime;
  const { plans } = sim.tacticians[side];
  sim.time = start;
  if (plans.length === 0 || plans.some((plan) => plan.made !== start) || isOutdated(turns)) {
    settleSide(turns);
  }
  const picture = pictureOf(sim, side);
  const foes = foesOf(picture, side);
  let unit: Unit | undefined;
  let first = Infinity;
  for (const each of ownOf(sim, side)) {
    if (each.c.unnerved !== null || turns.done.includes(each.c.id) || timeLeftOf(each) <= 0) {
      continue;
    }
    const { job } = jobOf(turns, each);
    const off = foes.reduce((nearest, foe) => Math.min(nearest, squareOf(each, foe)), 1e6);
    const turn = 1e7 * TURNS[job?.kind ?? 'attack'] + off;
    if (turn < first) {
      first = turn;
      unit = each;
    }
  }
  if (unit === undefined) {
    turns.ended = true;
    return;
  }
  const { id } = unit.c;
  const spotted = new Set(sim.units.filter((foe) => foe.able && foe.c.side !== side && isSpotted(sim, foe)));
  turns.looked = withSight(sim, unit, turns.looked);
  // Whoever comes to see another opponent goes on at once, with what the side now has it do.
  const been: Been = { from: unit.at, tiles: new Set([unit.at]), back: false, reloads: null };
  for (let times = 0; !act(turns, unit, been) && times < ANEW && unit.able; times += 1) {
    if (sim.stage !== 'fight') {
      return;
    }
    settleSide(turns);
  }
  if (sim.stage !== 'fight') {
    return;
  }
  turns.done = [...turns.done, id];
  if (unit.able) {
    lookOut(turns, unit);
  }
  const { reloads } = been;
  // Each Refill spends of its Time left, so this ends.
  while (reloads !== null && unit.able && reloadsNow(reloads, timeLeftOf(unit))) {
    if (!carryOut(turns, unit, { kind: 'reload' }, 'ai').acted) {
      break;
    }
  }
  if (unit.able) {
    unit.c.task = taskOf(turns, unit);
    show(turns, freeFrom(turns, unit), madeSince(turns), [unit.place], []);
    keepSearch(sim, side, [unit], turns.looked);
  }
  // Whoever has an opponent in sight that was not Spotted before is asked again.
  const found = sim.units.filter(
    (foe) => foe.able && foe.c.side !== side && isSpotted(sim, foe) && !spotted.has(foe),
  );
  if (found.length > 0) {
    const again = new Set(
      ownOf(sim, side)
        .filter(
          (other) =>
            other !== unit &&
            timeLeftOf(other) >= reactionCost(sim.rules) &&
            found.some((foe) => hasSight(sim.ground, other.at, foe.at, other.sightRange)),
        )
        .map((other) => other.c.id),
    );
    turns.done = turns.done.filter((each) => !again.has(each));
  }
}

/** TAI, Stance and Task: what a Combatant is doing once its Phase is settled. */
function taskOf(turns: Turns, unit: Unit): Task {
  const { c } = unit;
  const start = (turns.number - 1) * turns.sim.rules.phaseTime;
  const { job } = jobOf(turns, unit);
  if (c.stance === 'fallBack') {
    return 'fallingBack';
  }
  if (c.stance === 'flank' || job?.kind === 'goRound' || job?.kind === 'goIn') {
    return 'flanking';
  }
  if (c.lastStep !== null && c.lastStep.at > start) {
    return 'advancing';
  }
  return timeLeftOf(unit) >= reactionCost(turns.sim.rules) ? 'overwatching' : 'holding';
}
