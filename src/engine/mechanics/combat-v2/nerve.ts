/**
 * TSTRAIN, Losing one's nerve: when a Combatant loses control of itself, what it then does, and when it has its wits
 * again. While it is Unnerved neither a Tactical input nor the Tactical AI gives it a Tactical order: it gives itself
 * those that what it does asks for.
 */
import { ratio, seedRng } from '../../../kernel/index.ts';
import { seededRandom } from '../../random.ts';
import { areaOf, pathField, tileAt } from './ground.ts';
import type { TilePosition } from './map.ts';
import { aimTime, floorDiv, isFromHip, mayShoot, type ShotType } from './shots.ts';
import { calmDown, moraleDamageOf, stepTimesOf } from './strain.ts';
import { breakOff, decideBy, giveOrder, stepTypeNow } from './tactical-orders.ts';
import { bodiesChanged, lineOfFire, pictureOf, tilesInUse, type Sim, type Unit } from './tactical-sim.ts';
import { UNDECIDED, type UnnervedKind } from './tactical-state.ts';

/**
 * TCOMBAT, Combatants out of the fight and Held back: a Combatant has no Tactical order any more, and none of what the
 * Tactical AI had under way or due for it.
 */
export function dropOrder(unit: Unit): void {
  unit.c.order = null;
  unit.c.ai = { ...UNDECIDED, decided: unit.c.ai.decided };
}

/** What an Unnerved Combatant does from now on, until the time at which it has its wits again. */
function unnerve(sim: Sim, unit: Unit, kind: UnnervedKind, until: number): void {
  unit.c.unnerved = { kind, until };
  dropOrder(unit);
  breakOff(unit);
  // One that is Freezing is Ducking, so it may have another body.
  bodiesChanged(sim);
}

/**
 * TSTRAIN, Losing one's nerve: the Nerve check that a Combatant makes after a Tick which did them Morale damage and left
 * them with more of it than their Nerve threshold, unless they are Unnerved or not Able to fight.
 */
export function checkNerve(sim: Sim, unit: Unit): void {
  const { unnervedTime, freezingWeight, fleeingWeight, firingWildlyWeight } = sim.strain;
  const { nerveThreshold } = unit.stats;
  const above = moraleDamageOf(sim, unit) - nerveThreshold;
  if (above <= 0 || !unit.able || unit.c.unnerved !== null) {
    return;
  }
  const random = seededRandom(seedRng(`${sim.seed}#nerve#${sim.time}#${unit.c.id}`), []);
  let outcome: UnnervedKind | null = null;
  if (random.chance('tstrain.nerve', ratio(above, nerveThreshold))) {
    // Whoever has nothing to shoot with does one of the others, or freezes where the content has none of them.
    const shoots = mayShoot(unit.c);
    const kinds: readonly (readonly [UnnervedKind, number])[] = [
      ['freezing', shoots || fleeingWeight > 0 ? freezingWeight : 1],
      ['fleeing', fleeingWeight],
      ['firingWildly', shoots ? firingWildlyWeight : 0],
    ];
    outcome = random.weighted('tstrain.unnerved', kinds) as UnnervedKind;
    unnerve(sim, unit, outcome, sim.time + unnervedTime);
  }
  sim.log.push({
    time: sim.time,
    kind: 'nerve',
    combatant: unit.c.id,
    probability: floorDiv(1000 * above, nerveThreshold),
    outcome,
  });
}

/**
 * TSTRAIN, Losing one's nerve: once `unnerved_time` has passed a Combatant has their wits again, with no Tactical order
 * and with no more Morale damage than `calmDown` leaves them. A decision falls due for them at once (TAI, Decisions).
 */
export function rally(sim: Sim, unit: Unit): void {
  const { unnerved } = unit.c;
  if (unnerved === null || sim.time < unnerved.until) {
    return;
  }
  unit.c.unnerved = null;
  unit.c.order = null;
  breakOff(unit);
  calmDown(sim, unit);
  if (unit.able) {
    decideBy(unit, sim.time);
  }
  bodiesChanged(sim);
}

/**
 * TSTRAIN, Fleeing: the Tile of the Starting area of its side to which a Path of the least time leads a Combatant, of
 * several the northernmost, and of those the westernmost; null where no Path leads to one.
 */
function wayHome(sim: Sim, unit: Unit): TilePosition | null {
  const { side } = unit.c;
  const { closed } = tilesInUse(pictureOf(sim, side), unit);
  const steps = stepTimesOf(sim, unit, stepTypeNow(unit, 'sprint'));
  const { reached } = pathField(sim.ground, steps, unit.at, closed, undefined, undefined, sim.flames);
  const home = reached.find((tile) => areaOf(sim.ground, tile) === side);
  return home === undefined ? null : tileAt(sim.ground, home);
}

/**
 * TSTRAIN, Firing wildly: the shot that a Combatant makes. Its target is the nearest opponent known to their side to whom
 * they have a Line of fire with a Shot type of their Weapon handling. Of those Shot types it has the one with the most
 * Fires, of several the one with the shortest Aim, and of those the first that the Weapon handling names. Undefined
 * where there is none.
 */
function wildShot(sim: Sim, unit: Unit): { readonly target: Unit; readonly shotType: ShotType } | undefined {
  if (!mayShoot(unit.c)) {
    return undefined;
  }
  const { handling } = unit.c;
  const picture = pictureOf(sim, unit.c.side);
  const far = (other: Unit): number =>
    (other.c.tile.x - unit.c.tile.x) ** 2 + (other.c.tile.y - unit.c.tile.y) ** 2;
  const fires = (shotType: ShotType): number => sim.rules.shotTypes[shotType].fires;
  const aim = (shotType: ShotType): number => aimTime(sim.rules, handling, shotType);
  const shotTypes = [...handling.shotTypes].sort((a, b) => fires(b) - fires(a) || aim(a) - aim(b));
  const targets = picture.units
    .filter((other) => other.able && !other.standIn && other.c.side !== unit.c.side)
    .sort((a, b) => far(a) - far(b) || a.place - b.place);
  for (const target of targets) {
    const shotType = shotTypes.find((each) => lineOfFire(picture, unit, target, isFromHip(each)).visible);
    if (shotType !== undefined) {
      return { target, shotType };
    }
  }
  return undefined;
}

/**
 * TSTRAIN, Losing one's nerve: at the start of a Tick, what each Unnerved Combatant does gives it the Tactical order it
 * asks for, by the state the Tick found: one that is Freezing none; one that is Fleeing a Go to back to the Starting
 * area of its side, and it is Freezing once it is there or cannot get there; and one that is Firing wildly one Shoot
 * after another. In a Turn-based Tactical combat it is asked for the Combatants in `units`, one after another.
 */
export function actOnNerve(sim: Sim, units: readonly Unit[] = sim.units): void {
  for (const unit of units) {
    const { unnerved, side, order } = unit.c;
    if (!unit.able || unnerved === null || unnerved.kind === 'freezing') {
      continue;
    }
    if (unnerved.kind === 'fleeing') {
      const home = areaOf(sim.ground, unit.at) === side;
      const tile = home || order !== null ? null : wayHome(sim, unit);
      if (tile !== null) {
        giveOrder(sim, unit, { kind: 'goTo', tile, stepType: 'sprint' }, 'nerve');
      } else if (home || order === null) {
        unnerve(sim, unit, 'freezing', unnerved.until);
      }
      continue;
    }
    const shot = order === null ? wildShot(sim, unit) : undefined;
    if (shot !== undefined) {
      giveOrder(sim, unit, { kind: 'shoot', target: shot.target.c.id, shotType: shot.shotType }, 'nerve');
    }
  }
}
