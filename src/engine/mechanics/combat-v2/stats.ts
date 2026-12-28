/**
 * ATTR, Stats: every number that the Attributes of a person come to in a Tactical combat. The rules read a Stat here and
 * never the level itself, but where two people are compared directly, e.g. in the Noticing distance.
 */
import {
  levelFactor,
  levelWounded,
  mostHealthOf,
  sightRangeOfLevel,
  standardPaceOf,
  throwRangeOf,
  type Attributes,
  type LevelRules,
} from './attributes.ts';
import { TICK } from './movement.ts';
import type { TacticalRules, TacticalStrainRules } from './tactical-state.ts';

/** What the Health of somebody spoils, which each wound changes. */
export interface SteadyStats {
  /** ATTR, Level factor: what the Firing cone of their shots and what the Throw scatter of their throws is multiplied by. */
  readonly cone: number;
  readonly scatter: number;
  /** What their Melee skill counts as, in hundredths of a level. */
  readonly meleeSkill: number;
}

export interface Stats extends SteadyStats {
  /** The most Health, in hundredths of a point. */
  readonly mostHealth: number;
  /** The Carrying capacity, in hundredths of a kilogram. */
  readonly carryingCapacity: number;
  /** The Throw range and the Standard pace, in hundredths of a Tile, the latter for each Time Unit. */
  readonly throwRange: number;
  readonly standardPace: number;
  /** The Energy capacity, and what comes back in each Time Unit without a Sprint step, in hundredths of a point. */
  readonly energyCapacity: number;
  readonly energyRecovery: number;
  /** The Sight range, in Tiles. */
  readonly sightRange: number;
  /** The Ducking threshold and the Nerve threshold, in hundredths of a point; each at least 1. */
  readonly duckingThreshold: number;
  readonly nerveThreshold: number;
  /** ATTR, Level factor: what their Reaction time and their Handling time are multiplied by. */
  readonly quickness: number;
  /** TCOMBAT, Handling time: how long they take to turn by 45 degrees, in Ticks. */
  readonly rotationTime: number;
}

/** What somebody has whose Stats are asked for: their Attributes, and the Health that is left of the most they can have. */
export interface StatValues {
  readonly attributes: Attributes;
  readonly healthHundredths: number;
  readonly mostHealthHundredths: number;
}

/** TCOMBAT, Wounds: the Stats that the wounds of somebody spoil. */
export function steadyStatsOf(rules: LevelRules, values: StatValues): SteadyStats {
  const { attributes, healthHundredths, mostHealthHundredths } = values;
  const left = (level: number): number => levelWounded(rules, level, healthHundredths, mostHealthHundredths);
  return {
    cone: levelFactor(rules, left(attributes.shootingAccuracy)),
    scatter: levelFactor(rules, left(attributes.throwingAccuracy)),
    meleeSkill: left(attributes.meleeSkill),
  };
}

/** TSTRAIN, Load: the Carrying capacity that a Strength gives, in hundredths of a kilogram. */
export const carryingCapacityOf = (
  strain: Pick<TacticalStrainRules, 'carryingCapacity'>,
  strength: number,
): number => Math.round((strain.carryingCapacity * strength) / 100);

/** TSTRAIN, Load: the weight of a Weapon, of the points of an armor, and of Explosives, in hundredths of a kilogram. */
export function weightOf(
  armorWeight: number,
  weaponWeight: number,
  armorPoints: number,
  explosives: Readonly<Record<string, number>>,
  weights: ReadonlyMap<string, { readonly weight: number }>,
): number {
  let weight = weaponWeight + armorWeight * armorPoints;
  for (const [id, count] of Object.entries(explosives)) {
    weight += (weights.get(id)?.weight ?? 0) * count;
  }
  return weight;
}

/** The Stats of somebody once their Health is another than it was. */
export const woundedStats = (rules: LevelRules, stats: Stats, values: StatValues): Stats => ({
  ...stats,
  ...steadyStatsOf(rules, values),
});

/**
 * ATTR, Stats: those of somebody. In a Turn-based Tactical combat a shot costs whoever makes it the same, so there
 * Reflexes make nobody quicker with a weapon: who answers whom is told by Reaction shots.
 */
export function statsOf(
  read: {
    readonly rules: TacticalRules;
    readonly strain: TacticalStrainRules;
    readonly mode: 'simultaneous' | 'turnBased';
  },
  values: StatValues,
): Stats {
  const { rules, strain } = read;
  const { attributes } = values;
  const per = (amount: number, level: number): number => Math.round((amount * level) / 100);
  const quickness = read.mode === 'turnBased' ? 1 : levelFactor(rules, attributes.reflexes);
  return {
    ...steadyStatsOf(rules, values),
    mostHealth: mostHealthOf(rules, attributes.toughness),
    carryingCapacity: carryingCapacityOf(strain, attributes.strength),
    throwRange: throwRangeOf(rules, attributes.strength),
    standardPace: standardPaceOf(rules, attributes.speed),
    energyCapacity: per(strain.energyCapacity, attributes.endurance),
    energyRecovery: per(strain.energyRecovery, attributes.endurance),
    sightRange: sightRangeOfLevel(rules, attributes.perception),
    duckingThreshold: Math.max(1, per(strain.duckingThreshold, attributes.composure)),
    nerveThreshold: Math.max(1, per(strain.nerveThreshold, attributes.willpower)),
    quickness,
    rotationTime: Math.max(TICK, Math.ceil(rules.rotationTime * quickness - 1e-9)),
  };
}
