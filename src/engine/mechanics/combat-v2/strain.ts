/**
 * TSTRAIN: what a Tactical combat does to a Combatant besides wounding it: what it carries and what that costs, its
 * Energy and its exhaustion, its Suppression, its Morale, and its Stun. What a Combatant does that loses its nerve is
 * in `nerve.ts`.
 *
 * Every amount here is a whole number of hundredths, and each quotient is rounded once, as its rule rounds it. Nothing
 * of it changes a Combatant that is invincible.
 */
import type { StepTimes, StepType } from './movement.ts';
import { TICK, TIME_UNIT, floorDiv } from './shots.ts';
import { bodiesChanged, refresh, type Sim, type Unit } from './tactical-sim.ts';

/** 100 in hundredths: the most Suppression, and the most Morale. */
const FULL = 10_000;

/** What takes the last of a product of floating-point numbers that a whole number lies on from it. */
const SLACK = 1e-9;

/** TSTRAIN, Load: the weight that a Combatant carries, in hundredths of a kilogram. */
export function weightCarried(sim: Sim, unit: Unit): number {
  let weight = unit.c.handling.weight + sim.strain.armorWeight * unit.c.effectiveArmor;
  for (const [id, count] of Object.entries(unit.c.explosives)) {
    weight += (sim.explosives.get(id)?.weight ?? 0) * count;
  }
  return weight;
}

/** TSTRAIN, Load: the Relative Load of a Combatant, in hundredths. */
export const relativeLoad = (sim: Sim, unit: Unit): number =>
  floorDiv(weightCarried(sim, unit) * 10_000, sim.strain.carryingCapacity * unit.factors.strength);

/** TSTRAIN, Energy: the Energy capacity of a Combatant. */
export const energyCapacity = (sim: Sim, unit: Unit): number =>
  floorDiv(sim.strain.energyCapacity * unit.factors.endurance, 100);

/** The exhaustion of a Combatant above that which costs it nothing, in hundredths. */
const exhaustionFelt = (sim: Sim, unit: Unit): number =>
  Math.max(0, unit.c.exhaustionHundredths - 100 * sim.strain.exhaustionFree);

/** TSTRAIN, Energy: the Energy recovery of a Combatant. */
export function energyRecovery(sim: Sim, unit: Unit): number {
  const kept = Math.max(0, 10_000 - sim.strain.recoveryLoss * exhaustionFelt(sim, unit));
  return floorDiv(sim.strain.energyRecovery * unit.factors.endurance * kept, 1_000_000);
}

/** TSTRAIN, Morale: the Maximum Morale of a Combatant. */
export const maximumMorale = (sim: Sim, unit: Unit): number =>
  Math.max(0, floorDiv(1_000_000 - sim.strain.moraleLoss * exhaustionFelt(sim, unit), 100));

/** TSTRAIN, Suppression: the Spread factor of a Combatant, and its Step factor. */
export const spreadFactor = (sim: Sim, unit: Unit): number =>
  1 + (sim.strain.suppressionSpread * unit.c.suppressionHundredths) / 1_000_000;
export const stepFactor = (sim: Sim, unit: Unit): number =>
  1 + (sim.strain.suppressionSlowdown * unit.c.suppressionHundredths) / 1_000_000;

/**
 * TCOMBAT, Step, Time: how long the Steps of a Step type take a Combatant, as it is now: each time of the content,
 * times its Step factor and divided by the Attribute factor of its `speed`, rounded up. Opening a Door takes everyone
 * as long.
 */
export function stepTimesOf(sim: Sim, unit: Unit, stepType: StepType): StepTimes {
  const { straight, diagonal, door } = sim.ground.steps[stepType];
  const slowed = 1_000_000 + sim.strain.suppressionSlowdown * unit.c.suppressionHundredths;
  const divisor = 10_000 * unit.factors.speed;
  const lasts = (time: number): number => -floorDiv(-time * slowed, divisor);
  return { straight: lasts(straight), diagonal: lasts(diagonal), door };
}

/** TSTRAIN, Energy, Exertion: the Energy of a straight Step of a Step type. */
const stepEnergy = (sim: Sim, stepType: StepType): number =>
  stepType === 'sprint'
    ? sim.strain.sprintEnergy
    : stepType === 'standard'
      ? sim.strain.standardEnergy
      : sim.strain.cautiousEnergy;

/** TSTRAIN, Energy: what an exertion of `energy` × `times` / `per` would take from a Combatant that has enough. */
const energyTaken = (sim: Sim, unit: Unit, energy: number, times: number, per: number): number =>
  floorDiv(energy * times * (100 + relativeLoad(sim, unit)), 100 * per);

/**
 * TSTRAIN, Energy, Out of breath: a Combatant is Winded once its Energy is less than a straight Sprint step would take
 * from it, until it is at least that again and at least `winded_share` of its Energy capacity.
 */
function settleBreath(sim: Sim, unit: Unit): void {
  const energy = unit.c.energyHundredths;
  if (energy < energyTaken(sim, unit, stepEnergy(sim, 'sprint'), 1, 1)) {
    unit.c.winded = true;
  } else if (unit.c.winded && energy * 100 >= sim.strain.windedShare * energyCapacity(sim, unit)) {
    unit.c.winded = false;
  }
}

/**
 * TSTRAIN, Exhaustion of a fight: the exhaustion of a Combatant rises. Its Morale falls to its Maximum Morale with it,
 * and it may drop from it, which the Tactical log tells with the `time` after the Tick.
 */
function tire(sim: Sim, unit: Unit, exhaustion: number, time: number): void {
  if (exhaustion <= 0) {
    return;
  }
  const wasAble = unit.able;
  unit.c.exhaustionHundredths += exhaustion;
  unit.c.moraleHundredths = Math.min(unit.c.moraleHundredths, maximumMorale(sim, unit));
  refresh(sim, unit);
  if (wasAble && !unit.able) {
    sim.log.push({ time, kind: 'collapsed', combatant: unit.c.id });
  }
}

function exert(sim: Sim, unit: Unit, energy: number, times = 1, per = 1): void {
  if (unit.c.invincible === true) {
    return;
  }
  const taken = Math.min(unit.c.energyHundredths, energyTaken(sim, unit, energy, times, per));
  unit.c.energyHundredths -= taken;
  settleBreath(sim, unit);
  tire(sim, unit, floorDiv(sim.strain.exertionExhaustion * taken, 100), sim.time + TICK);
}

/** TSTRAIN, Energy, Exertion: a Step of a Combatant takes effect in this Tick, a throw of it, or a Blow. */
export function exertStep(sim: Sim, unit: Unit, stepType: StepType, diagonal: boolean): void {
  const times = sim.ground.steps[stepType];
  exert(sim, unit, stepEnergy(sim, stepType), diagonal ? times.diagonal : 1, diagonal ? times.straight : 1);
}
export const exertThrow = (sim: Sim, unit: Unit): void => exert(sim, unit, sim.strain.throwEnergy);
export const exertBlow = (sim: Sim, unit: Unit): void => exert(sim, unit, sim.strain.blowEnergy);

/**
 * TSTRAIN, Suppression of a shot: what a shot adds to a Combatant whom it passes at a distance along the ground, in
 * Tiles: the `suppression_radius` and further away nothing, and less to one who is Ducking already. The shooter is of the
 * other side.
 */
export function shotSuppression(sim: Sim, shooter: Unit, unit: Unit, distance: number): number {
  const reach = sim.strain.suppressionRadius / 100;
  if (distance >= reach) {
    return 0;
  }
  const counts = unit.c.ducking ? sim.strain.duckingSuppression : 100;
  const whole = sim.strain.shotSuppression * shooter.c.weaponDamage * counts;
  const shared = (shooter.c.handling.pellets ?? 1) * unit.factors.composure;
  return distance === 0
    ? floorDiv(whole, shared)
    : Math.floor((whole * (1 - distance / reach)) / shared + SLACK);
}

/** TSTRAIN, Suppression of a Blast: what one adds to a Combatant at a distance along the ground, in Tiles. */
export function blastSuppression(sim: Sim, blastRadius: number, unit: Unit, distance: number): number {
  const reach = (sim.strain.blastReach / 100) * blastRadius;
  return distance >= reach
    ? 0
    : Math.floor(
        (sim.strain.blastSuppression * 100 * (1 - distance / reach)) / unit.factors.composure + SLACK,
      );
}

/** TSTRAIN, Suppression: a Combatant gains Suppression, up to 100. */
export function suppress(unit: Unit, suppression: number): void {
  if (unit.c.invincible !== true) {
    unit.c.suppressionHundredths = Math.min(FULL, unit.c.suppressionHundredths + suppression);
  }
}

/** TSTRAIN, Stun: a Combatant gains Stun, a whole number of it. */
export function stun(unit: Unit, added: number): void {
  if (unit.c.invincible !== true) {
    unit.c.stunHundredths += 100 * added;
  }
}

/** TSTRAIN, Stun: whether what a Tick did to a Combatant knocks it out. */
export const isKnockedOut = (unit: Unit): boolean =>
  unit.c.healthHundredths > 0 &&
  unit.c.stunHundredths > 0 &&
  unit.c.stunHundredths >= unit.c.healthHundredths;

/** TSTRAIN, Stun: whether the Stun of an Unconscious Combatant has fallen so far that it would come to. */
export const isWaking = (sim: Sim, unit: Unit): boolean =>
  unit.c.stunHundredths * 100 <= sim.strain.wakingShare * unit.c.healthHundredths;

/**
 * TSTRAIN: what happens to a Combatant once in each Time Unit, after the Tick that ends it: it regains its Energy
 * recovery, up to its Energy capacity, some of its Suppression and of its Stun goes, and its exhaustion rises. In a
 * Turn-based Tactical combat its Suppression stays until a Phase of its side starts.
 */
export function strainOfTimeUnit(sim: Sim, unit: Unit): void {
  if (unit.c.invincible === true) {
    return;
  }
  const { strain } = sim;
  unit.c.energyHundredths = Math.min(
    energyCapacity(sim, unit),
    unit.c.energyHundredths + energyRecovery(sim, unit),
  );
  if (!sim.turnBased) {
    unit.c.suppressionHundredths = Math.max(0, unit.c.suppressionHundredths - strain.suppressionFade);
  }
  unit.c.stunHundredths = Math.max(0, unit.c.stunHundredths - strain.stunFade);
  settleBreath(sim, unit);
  tire(sim, unit, strain.fightExhaustion, sim.time);
}

/** Whether a Tick ends a Time Unit, so that what happens once in each happens after it (TCOMBAT, Time). */
export const endsTimeUnit = (time: number): boolean => time % TIME_UNIT === 0;

/**
 * TSTRAIN, Suppression: a Combatant is Ducking from the Tick in which its Suppression comes to be at least
 * `ducking_start` until it is at most `ducking_end`. In a Turn-based Tactical combat it gets down behind its cover at
 * once, in whichever Phase, loses its Time left, and goes on Ducking until it does something in a Phase of its own side
 * (`carryOut`). Gives whether that changed.
 */
export function settleDucking(sim: Sim, unit: Unit): boolean {
  const { suppressionHundredths, ducking } = unit.c;
  if (sim.turnBased) {
    if (ducking || suppressionHundredths < sim.strain.duckingStart) {
      return false;
    }
    unit.c.ducking = true;
    unit.c.kneeling = true;
    unit.c.lean = null;
    unit.c.timeLeft = 0;
    bodiesChanged(sim);
    return true;
  }
  const now = ducking
    ? suppressionHundredths > sim.strain.duckingEnd
    : suppressionHundredths >= sim.strain.duckingStart;
  if (now === ducking) {
    return false;
  }
  unit.c.ducking = now;
  bodiesChanged(sim);
  return true;
}

/**
 * TSTRAIN, Morale: what each event takes from the Morale of a Combatant that sees it, or adds to it. `of` is how many
 * Combatants the side of the one that fell had at Begin.
 */
export const moraleLostByFall = (sim: Sim, unit: Unit, of: number): number => {
  const { fallMorale, fallMoraleMost } = sim.strain;
  const { willpower } = unit.factors;
  return fallMorale <= fallMoraleMost * of
    ? floorDiv(fallMorale * 100, of * willpower)
    : floorDiv(fallMoraleMost * 100, willpower);
};
export const moraleWonByFall = (sim: Sim, of: number): number =>
  Math.min(sim.strain.winMoraleMost, floorDiv(sim.strain.winMorale, of));
export const moraleLostByTerror = (unit: Unit, terror: number): number =>
  floorDiv(terror * 10_000, unit.factors.willpower);
export const moraleLostByWound = (sim: Sim, unit: Unit, healthRemovedHundredths: number): number =>
  floorDiv(
    sim.strain.woundMorale * healthRemovedHundredths,
    unit.c.attributes.health * unit.factors.willpower,
  );

/**
 * TSTRAIN, Morale: the Morale of a Combatant changes by what the events of a Tick together add to it, which is less
 * than 0 where they take more than they add. It stays from 0 to the Maximum Morale.
 */
export function changeMorale(sim: Sim, unit: Unit, change: number): void {
  if (unit.c.invincible !== true) {
    unit.c.moraleHundredths = Math.max(
      0,
      Math.min(maximumMorale(sim, unit), unit.c.moraleHundredths + change),
    );
  }
}

/** TSTRAIN, Energy and Morale: a Combatant as it is at Begin, with all the Energy and all the Morale it can have. */
export function refreshed(sim: Sim, unit: Unit): void {
  unit.c.energyHundredths = energyCapacity(sim, unit);
  unit.c.moraleHundredths = maximumMorale(sim, unit);
}

/** TSTRAIN, Tactical Strain in the Session API: what follows from these rules for one Combatant. */
export interface TacticalStrain {
  readonly combatant: string;
  /** The weight it carries, in hundredths of a kilogram, and its Relative Load, in hundredths. */
  readonly weightHundredths: number;
  readonly relativeLoadHundredths: number;
  readonly energyCapacityHundredths: number;
  readonly energyRecoveryHundredths: number;
  readonly maximumMoraleHundredths: number;
  readonly spreadFactor: number;
  readonly stepFactor: number;
}

export const strainOf = (sim: Sim, unit: Unit): TacticalStrain => ({
  combatant: unit.c.id,
  weightHundredths: weightCarried(sim, unit),
  relativeLoadHundredths: relativeLoad(sim, unit),
  energyCapacityHundredths: energyCapacity(sim, unit),
  energyRecoveryHundredths: energyRecovery(sim, unit),
  maximumMoraleHundredths: maximumMorale(sim, unit),
  spreadFactor: spreadFactor(sim, unit),
  stepFactor: stepFactor(sim, unit),
});
