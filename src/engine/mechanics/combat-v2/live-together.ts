/**
 * TAI, Forecast: who comes along when a Combatant goes into the view of an opponent in a Simultaneous Tactical combat. That
 * opponent shoots at the first whom they see, so whoever comes alone is shot at before they have shot themselves. So they
 * call another of the side along who is near, and out of sight of that opponent too. Both get ready first, and then come into
 * view at the same moment: the opponent can shoot only at one of them, and both shoot at the opponent.
 */
import { hadEnoughOf, mayTake } from './been.ts';
import { facingNearest } from './geometry.ts';
import { POSTURES, hasSight, pathField, pathTo, postureIndex, stepTimeAt, tileIndex } from './ground.ts';
import { estimateOf } from './estimate.ts';
import { bestPlanOf, type Doing, type Fighter, type Forecast } from './live-forecast.ts';
import { KNEELING, UPRIGHT, bodyTime, posturesAt, setsOutIn, stepPlace, turnsToward } from './moves.ts';
import { carryTime, isFromHip, type ShotType } from './shots.ts';
import { stepTimesOf } from './strain.ts';
import { delayOf } from './tactical-orders.ts';
import { decidesFor, postureOf, tilesInUse, type Sim, type Unit } from './tactical-sim.ts';
import { hipReachOf } from './turn-weigh.ts';

/** How long the way of somebody who comes along may be, in Ticks, how many are asked, and how many places of each. */
const WITHIN = 160;
const ASKED = 2;
const PLACES = 3;
/** How many Fires the Magazine of somebody who comes along must hold at the least. */
const FIRES = 3;
/** How many shots they settle to make: by Hip shots, and by others. */
const FROM_HIP = 3;
const AIMED = 1;
/** What a place counts for less the longer the way to it is. */
const FAR_OFF = 0.3;

/** How somebody comes along. */
export interface Along {
  readonly unit: Unit;
  /** Their place among those who take part in the Forecast. */
  readonly who: number;
  /** What they do, if they wait for nobody, when they set out then, and when they come into view. */
  readonly doing: Doing;
  readonly sets: number;
  readonly shows: number;
  readonly tile: number;
  readonly foe: Unit;
  readonly shotType: ShotType;
}

/** Whether somebody of the side may be called along. */
function mayCome(picture: Sim, { unit, own, doing }: Fighter): boolean {
  const { c } = unit;
  const { action } = c;
  return (
    own &&
    decidesFor(picture, unit) &&
    !c.ducking &&
    c.magazine >= FIRES &&
    c.stance !== 'holdPosition' &&
    c.stance !== 'fallBack' &&
    doing.fires < 0 &&
    (c.ai.play === null || c.ai.play.along === null) &&
    (action === null ||
      action.kind === 'step' ||
      action.kind === 'rotation' ||
      action.kind === 'raise' ||
      action.kind === 'lower' ||
      action.kind === 'kneel' ||
      action.kind === 'standUp')
  );
}

/** How the nearest of the others could come into the view of an opponent, each to the places from which they do the most. */
export function comesAlong(forecast: Forecast, target: number, taken: ReadonlySet<number>): Along[] {
  const { picture, fighters } = forecast;
  const { ground, rules, time: now, flames } = picture;
  const { width } = ground;
  const { unit: foe, range: sees } = fighters[target] as Fighter;
  const body = postureIndex(postureOf(foe));
  const up = fighters.filter(({ own, unit }) => !own && unit !== foe && !unit.c.ducking && !unit.standIn);
  const found: Along[] = [];
  let asked = 0;
  for (let who = 1; who < fighters.length && asked < ASKED; who += 1) {
    const fighter = fighters[who] as Fighter;
    if (!mayCome(picture, fighter)) {
      continue;
    }
    const { unit, plans, range } = fighter;
    const { c } = unit;
    const step = c.action !== null && c.action.kind === 'step' ? c.action : null;
    const start = step === null ? unit.at : tileIndex(ground, step.to);
    if (hasSight(ground, foe.at, unit.at, sees) || hasSight(ground, foe.at, start, sees)) {
      continue;
    }
    asked += 1;
    const here = step === null ? postureIndex(postureOf(unit)) : UPRIGHT;
    const sets = Math.max(delayOf(picture, unit), step === null ? 0 : step.ends - now);
    const outIn = step === null ? setsOutIn(picture, unit) : 0;
    const readyIn = step === null ? setsOutIn(picture, unit, 'raised') : c.handling.raise;
    const walks = stepTimesOf(picture, unit, 'standard');
    const cautiously = stepTimesOf(picture, unit, 'cautious');
    const { closed } = tilesInUse(picture, unit);
    for (const tile of hadEnoughOf(picture, unit)) {
      closed[tile] = 1;
    }
    const field = pathField(ground, walks, start, closed, WITHIN, -1, flames);
    // The Tiles from which nobody goes on, since they are in the view of that opponent or of another there.
    const seen = new Set<number>();
    const places: { tile: number; posture: number; plan: number; score: number }[] = [];
    for (const tile of field.reached) {
      const before = field.from[tile] as number;
      if (before >= 0 && seen.has(before)) {
        seen.add(tile);
        continue;
      }
      const isSeen = hasSight(ground, foe.at, tile, sees);
      const watching = up.filter(({ unit: other, range: far }) =>
        hasSight(ground, other.at, tile, far),
      ).length;
      if (isSeen || watching > 0) {
        seen.add(tile);
      }
      if ((tile === start && isSeen) || (tile !== start && taken.has(tile))) {
        continue;
      }
      let best: (typeof places)[number] | null = null;
      for (const posture of posturesAt(ground, tile)) {
        const { lean } = POSTURES[posture] as (typeof POSTURES)[number];
        if (
          isSeen === (lean !== null) ||
          (tile === unit.at && posture !== here && !mayTake(picture, unit, posture))
        ) {
          continue;
        }
        const plan = bestPlanOf(
          posture >= KNEELING ? plans.kneeling : plans.standing,
          plans.damage,
          estimateOf(ground, tile, posture, foe.at, body, 'target', range),
          -1,
          ((tile % width) - (foe.at % width)) ** 2 +
            (Math.floor(tile / width) - Math.floor(foe.at / width)) ** 2 <=
            hipReachOf(plans),
        );
        if (plan === null) {
          continue;
        }
        const score = (plan.rate * (1 - (FAR_OFF * (field.time[tile] as number)) / WITHIN)) / (1 + watching);
        if (best === null || score > best.score) {
          best = { tile, posture, plan: plan.plan, score };
        }
      }
      if (best !== null) {
        places.push(best);
      }
    }
    places.sort((a, b) => b.score - a.score);
    for (const { tile, posture, plan } of places.slice(0, PLACES)) {
      const way = [start, ...pathTo(field, tile)];
      const goes = way.length > 1;
      const { lean } = POSTURES[posture] as (typeof POSTURES)[number];
      const cautious = goes && lean === null;
      const times = way.map((each, place) => (place === 0 ? 0 : sets + outIn + (field.time[each] as number)));
      const last = way.length - 1;
      const before = way[last - 1] as number;
      if (cautious) {
        // The last Step, with which they come into view, is a Cautious one: they have their weapon up by then.
        times[last] =
          (last === 1 ? sets + readyIn : (times[last - 1] as number) + c.handling.raise) +
          stepTimeAt(ground, cautiously, stepPlace(ground, before, tile));
      }
      const facing = goes
        ? facingNearest(
            (tile % width) - (before % width),
            Math.floor(tile / width) - Math.floor(before / width),
          )
        : c.facing;
      const turning =
        unit.stats.rotationTime *
        turnsToward(
          facing,
          (foe.at % width) - (tile % width),
          Math.floor(foe.at / width) - Math.floor(tile / width),
        );
      const arrives = goes ? (times[last] as number) : sets;
      const gets = arrives + bodyTime(picture, goes ? UPRIGHT : here, posture);
      // Whoever leans out does so last, once they have turned and their weapon is up.
      const settled =
        lean === null
          ? gets
          : gets +
            turning +
            carryTime(rules, c.handling, goes || step !== null ? 'lowered' : c.carry, 'raised');
      const shotType = c.handling.shotTypes[plan] as ShotType;
      found.push({
        unit,
        who,
        sets,
        shows: lean === null ? arrives : settled,
        tile,
        foe,
        shotType,
        doing: {
          way,
          times,
          before: here,
          leaves: sets + (cautious && last === 1 ? readyIn : outIn),
          after: posture,
          settled,
          free: lean === null ? settled + turning : settled,
          refills: false,
          carry: 'raised',
          begun: 0,
          target,
          plan,
          shots: isFromHip(shotType) ? FROM_HIP : AIMED,
          fires: -1,
          fire: 0,
          stepType: goes ? (cautious ? 'cautious' : 'standard') : (c.lastStep?.stepType ?? null),
          stepped: goes ? arrives : (c.lastStep?.at ?? 0) - now,
          then: null,
          clear: 0,
          watched: [],
        },
      });
    }
  }
  return found;
}
