/**
 * TSTRAIN: what a Tactical combat does to a Combatant besides wounding them: what they carry and how much that slows
 * them, their Energy and their exhaustion, their Composure damage, their Morale damage, and their Stun. What a Combatant
 * does who loses their nerve is in `nerve.ts`.
 *
 * Every amount that a state holds is a whole number of hundredths, and each is rounded once, as its rule rounds it.
 * Nothing of it changes a Combatant who is invincible.
 */
import { DIAGONAL, TICK, TIME_UNIT, stepTimesAt, type StepTimes, type StepType } from './movement.ts';
import { floorDiv } from './shots.ts';
import { bodiesChanged, refresh, type Sim, type Unit } from './tactical-sim.ts';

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

/**
 * TSTRAIN, Load: what is left of the pace of somebody who carries a weight with a Carrying capacity: all of it up to
 * that, and above it less by the share of it that they carry too much, down to `least_pace`.
 */
export const paceLeftWith = (leastPace: number, weight: number, capacity: number): number =>
  weight <= capacity ? 1 : Math.max(leastPace / 100, capacity === 0 ? 0 : 2 - weight / capacity);

/** TSTRAIN, Load: what is left of the pace of a Combatant with what they carry. */
export const paceLeft = (sim: Sim, unit: Unit): number =>
  paceLeftWith(sim.strain.leastPace, weightCarried(sim, unit), unit.stats.carryingCapacity);

/** The exhaustion of a Combatant above that which costs them nothing, in hundredths. */
const exhaustionFelt = (sim: Sim, unit: Unit): number =>
  Math.max(0, unit.c.exhaustionHundredths - 100 * sim.strain.exhaustionFree);

/** TSTRAIN, Energy: what comes back to a Combatant in each Time Unit in which they make no Sprint step. */
export function energyRecovery(sim: Sim, unit: Unit): number {
  const kept = Math.max(0, 10_000 - sim.strain.recoveryLoss * exhaustionFelt(sim, unit));
  return floorDiv(unit.stats.energyRecovery * kept, 10_000);
}

/** TSTRAIN, Composure damage: that of a Combatant as a share of their Ducking threshold, from 0 to PRESSED_MOST. */
export const pressedShare = (unit: Unit): number =>
  unit.c.composureDamageHundredths / unit.stats.duckingThreshold;

/** TSTRAIN, Composure damage: the most that anybody has, in Ducking thresholds of theirs. */
export const PRESSED_MOST = 2;

/** TSTRAIN, Composure damage of a shot: what a Fire does that hits somebody, as a share of their Ducking threshold. */
export const pressOfHit = ({ strain }: Sim, unit: Unit): number =>
  strain.shotComposureDamage / unit.stats.duckingThreshold;

/** TSTRAIN, Composure damage: how many times as wide it makes the Firing cone of a Combatant, and as long a Step. */
export const spreadFactor = (sim: Sim, unit: Unit): number =>
  1 + (sim.strain.duckingSpread / 100) * Math.min(1, pressedShare(unit));
export const stepFactor = (sim: Sim, unit: Unit): number =>
  1 + (sim.strain.duckingSlowdown / 100) * Math.min(1, pressedShare(unit));

/**
 * TCOMBAT, Step, Time: how long the Steps of a Step type take a Combatant, as they are now: by their Standard pace, by
 * what is left of it with what they carry, and by their Composure damage.
 */
export const stepTimesOf = (sim: Sim, unit: Unit, stepType: StepType): StepTimes =>
  stepTimesAt(
    sim.rules,
    stepType,
    unit.stats.standardPace * paceLeft(sim, unit),
    sim.strain.duckingSlowdown === 0 ? 1 : stepFactor(sim, unit),
  );

/**
 * TSTRAIN, Energy, Out of breath: a Combatant is Winded once their Energy is less than a straight Sprint step takes,
 * until it is at least that again and at least `winded_share` of their Energy capacity.
 */
function settleBreath(sim: Sim, unit: Unit): void {
  const energy = unit.c.energyHundredths;
  if (energy < sim.strain.sprintEnergy) {
    unit.c.winded = true;
  } else if (unit.c.winded && energy * 100 >= sim.strain.windedShare * unit.stats.energyCapacity) {
    unit.c.winded = false;
  }
}

/**
 * TSTRAIN, Exhaustion of a fight: the exhaustion of a Combatant rises, and they may drop from it, which the Tactical log
 * tells with the `time` after the Tick.
 */
function tire(sim: Sim, unit: Unit, exhaustion: number, time: number): void {
  if (exhaustion <= 0) {
    return;
  }
  const wasAble = unit.able;
  unit.c.exhaustionHundredths += exhaustion;
  refresh(sim, unit);
  if (wasAble && !unit.able) {
    sim.log.push({ time, kind: 'collapsed', combatant: unit.c.id });
  }
}

function exert(sim: Sim, unit: Unit, energy: number): void {
  if (unit.c.invincible === true || energy === 0) {
    return;
  }
  const taken = Math.min(unit.c.energyHundredths, energy);
  unit.c.energyHundredths -= taken;
  settleBreath(sim, unit);
  tire(sim, unit, floorDiv(sim.strain.exertionExhaustion * taken, 100), sim.time + TICK);
}

/**
 * TSTRAIN, Energy, Exertion: a Step of a Combatant takes effect in this Tick, a throw of theirs, or a Blow. Of the Steps
 * only a Sprint step takes Energy, a diagonal one as much more as it is longer.
 */
export function exertStep(sim: Sim, unit: Unit, stepType: StepType, diagonal: boolean): void {
  if (stepType === 'sprint') {
    exert(sim, unit, Math.round(sim.strain.sprintEnergy * (diagonal ? DIAGONAL : 1)));
  }
}
export const exertThrow = (sim: Sim, unit: Unit): void => exert(sim, unit, sim.strain.throwEnergy);
export const exertBlow = (sim: Sim, unit: Unit): void => exert(sim, unit, sim.strain.blowEnergy);

/**
 * TSTRAIN, Composure damage of a shot: what a shot of an opponent does to a Combatant whom it passes at a distance along
 * the ground, in Tiles, and 0 where it hits: evenly less the farther it passes, nothing from the
 * `composure_damage_radius` on, and less to somebody who is Ducking already. The shots of one Fire share it.
 */
export function shotComposureDamage(sim: Sim, shooter: Unit, unit: Unit, distance: number): number {
  const reach = sim.strain.composureDamageRadius / 100;
  if (distance >= reach) {
    return 0;
  }
  const counts = unit.c.ducking ? sim.strain.duckingComposureShare / 100 : 1;
  const whole = (sim.strain.shotComposureDamage * counts) / (shooter.c.handling.pellets ?? 1);
  return Math.floor(whole * (1 - distance / reach) + SLACK);
}

/** TSTRAIN, Composure damage of a Blast: what one does to a Combatant at a distance along the ground, in Tiles. */
export function blastComposureDamage(sim: Sim, blastRadius: number, distance: number): number {
  const reach = (sim.strain.blastReach / 100) * blastRadius;
  return distance >= reach ? 0 : Math.floor(sim.strain.blastComposureDamage * (1 - distance / reach) + SLACK);
}

/** TSTRAIN, Composure damage: a Combatant takes some, up to twice their Ducking threshold. */
export function pressOn(unit: Unit, damage: number): void {
  if (unit.c.invincible !== true) {
    unit.c.composureDamageHundredths = Math.min(
      PRESSED_MOST * unit.stats.duckingThreshold,
      unit.c.composureDamageHundredths + damage,
    );
  }
}

/** TSTRAIN, Composure damage: how much of it goes from a Combatant in each Time Unit. */
export const composureFade = (sim: Sim, unit: Unit): number =>
  sim.strain.composureFade === 0
    ? 0
    : Math.max(1, Math.round((unit.stats.duckingThreshold * sim.strain.composureFade) / 10_000));

/** TSTRAIN, Stun: a Combatant gains Stun, a whole number of it. */
export function stun(unit: Unit, added: number): void {
  if (unit.c.invincible !== true) {
    unit.c.stunHundredths += 100 * added;
  }
}

/** TSTRAIN, Stun: whether what a Tick did to a Combatant knocks them out. */
export const isKnockedOut = (unit: Unit): boolean =>
  unit.c.healthHundredths > 0 &&
  unit.c.stunHundredths > 0 &&
  unit.c.stunHundredths >= unit.c.healthHundredths;

/** TSTRAIN, Stun: whether the Stun of an Unconscious Combatant has fallen so far that they would come to. */
export const isWaking = (sim: Sim, unit: Unit): boolean =>
  unit.c.stunHundredths * 100 <= sim.strain.wakingShare * unit.c.healthHundredths;

/** TSTRAIN, Energy: whether a Combatant makes a Sprint step in the Time Unit that ends now. */
const isSprinting = (sim: Sim, { c }: Unit): boolean =>
  (c.action?.kind === 'step' && c.action.stepType === 'sprint') ||
  (c.lastStep !== null && c.lastStep.stepType === 'sprint' && c.lastStep.at > sim.time - TIME_UNIT);

/**
 * TSTRAIN: what happens to a Combatant once in each Time Unit, after the Tick that ends it: they regain their Energy
 * recovery, up to their Energy capacity, unless they were making a Sprint step, some of their Composure damage and of
 * their Stun goes, and their exhaustion rises. In a Turn-based Tactical combat no Composure damage fades.
 */
export function strainOfTimeUnit(sim: Sim, unit: Unit, rests = !isSprinting(sim, unit)): void {
  if (unit.c.invincible === true) {
    return;
  }
  const { strain } = sim;
  if (rests) {
    unit.c.energyHundredths = Math.min(
      unit.stats.energyCapacity,
      unit.c.energyHundredths + energyRecovery(sim, unit),
    );
  }
  unit.c.composureDamageHundredths = Math.max(0, unit.c.composureDamageHundredths - composureFade(sim, unit));
  unit.c.stunHundredths = Math.max(0, unit.c.stunHundredths - strain.stunFade);
  settleBreath(sim, unit);
  tire(sim, unit, strain.fightExhaustion, sim.time);
}

/** Whether a Tick ends a Time Unit, so that what happens once in each happens after it (TCOMBAT, Time). */
export const endsTimeUnit = (time: number): boolean => time % TIME_UNIT === 0;

/** TSTRAIN, Composure damage: whether that of a Combatant has come to their Ducking threshold. */
export const isPressed = (unit: Unit): boolean =>
  unit.c.composureDamageHundredths >= unit.stats.duckingThreshold;

/**
 * TSTRAIN, Composure damage: a Combatant is Ducking from the Tick in which it comes to their Ducking threshold until it
 * is at most `ducking_end` of that. In a Turn-based Tactical combat they get down behind their cover at once, in
 * whichever Phase, lose their Time left, and go on Ducking until they do something in a Phase of their own side
 * (`carryOut`). Gives whether that changed.
 */
export function settleDucking(sim: Sim, unit: Unit): boolean {
  const { ducking } = unit.c;
  if (sim.turnBased) {
    if (ducking || !isPressed(unit)) {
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
    ? 100 * unit.c.composureDamageHundredths > sim.strain.duckingEnd * unit.stats.duckingThreshold
    : isPressed(unit);
  if (now === ducking) {
    return false;
  }
  unit.c.ducking = now;
  bodiesChanged(sim);
  return true;
}

/**
 * TSTRAIN, Morale damage: what each event does to a Combatant who sees it, or takes off again. `of` is how many
 * Combatants the side of the one who fell had at Begin.
 */
export const moraleDamageOfFall = (sim: Sim, of: number): number =>
  Math.min(sim.strain.fallMoraleDamageMost, floorDiv(sim.strain.fallMoraleDamage, of));
export const moraleWonByFall = (sim: Sim, of: number): number =>
  Math.min(sim.strain.winMoraleDamageMost, floorDiv(sim.strain.winMoraleDamage, of));
export const moraleDamageOfTerror = (terror: number): number => 100 * terror;
export const moraleDamageOfWound = (sim: Sim, unit: Unit, healthRemovedHundredths: number): number =>
  floorDiv(sim.strain.woundMoraleDamage * healthRemovedHundredths, unit.c.mostHealthHundredths);

/** TSTRAIN, Morale damage: what the exhaustion of a Combatant adds to it, as long as it lasts. */
const moraleDamageOfExhaustion = (sim: Sim, unit: Unit): number =>
  floorDiv(sim.strain.exhaustionMoraleDamage * exhaustionFelt(sim, unit), 100);

/** TSTRAIN, Morale damage: all that a Combatant has, at most twice their Nerve threshold. */
export const moraleDamageOf = (sim: Sim, unit: Unit): number =>
  Math.min(
    2 * unit.stats.nerveThreshold,
    unit.c.moraleDamageHundredths + moraleDamageOfExhaustion(sim, unit),
  );

/**
 * TSTRAIN, Morale damage: that of a Combatant changes by what the events of a Tick together do to them, which is less
 * than 0 where they take off more than they do.
 */
export function changeMoraleDamage(unit: Unit, change: number): void {
  if (unit.c.invincible !== true) {
    unit.c.moraleDamageHundredths = Math.max(
      0,
      Math.min(2 * unit.stats.nerveThreshold, unit.c.moraleDamageHundredths + change),
    );
  }
}

/** TSTRAIN, Losing one's nerve: a Combatant who has their wits again has at most `rally_share` of their threshold. */
export function calmDown(sim: Sim, unit: Unit): void {
  const most = floorDiv(sim.strain.rallyShare * unit.stats.nerveThreshold, 100);
  unit.c.moraleDamageHundredths = Math.min(
    unit.c.moraleDamageHundredths,
    Math.max(0, most - moraleDamageOfExhaustion(sim, unit)),
  );
}

/** TSTRAIN, Energy: a Combatant as they are at Begin, with all the Energy they can have. */
export function refreshed(unit: Unit): void {
  unit.c.energyHundredths = unit.stats.energyCapacity;
}

/** TSTRAIN, Tactical Strain in the Session API: what follows from these rules for one Combatant. */
export interface TacticalStrain {
  readonly combatant: string;
  /** The weight they carry and their Carrying capacity, in hundredths of a kilogram, and what is left of their pace. */
  readonly weightHundredths: number;
  readonly carryingCapacityHundredths: number;
  readonly paceLeft: number;
  readonly energyCapacityHundredths: number;
  readonly energyRecoveryHundredths: number;
  readonly duckingThresholdHundredths: number;
  /** Their Morale damage with what their exhaustion adds, and their Nerve threshold. */
  readonly moraleDamageHundredths: number;
  readonly nerveThresholdHundredths: number;
  readonly spreadFactor: number;
  readonly stepFactor: number;
}

export const strainOf = (sim: Sim, unit: Unit): TacticalStrain => ({
  combatant: unit.c.id,
  weightHundredths: weightCarried(sim, unit),
  carryingCapacityHundredths: unit.stats.carryingCapacity,
  paceLeft: paceLeft(sim, unit),
  energyCapacityHundredths: unit.stats.energyCapacity,
  energyRecoveryHundredths: energyRecovery(sim, unit),
  duckingThresholdHundredths: unit.stats.duckingThreshold,
  moraleDamageHundredths: moraleDamageOf(sim, unit),
  nerveThresholdHundredths: unit.stats.nerveThreshold,
  spreadFactor: spreadFactor(sim, unit),
  stepFactor: stepFactor(sim, unit),
});
