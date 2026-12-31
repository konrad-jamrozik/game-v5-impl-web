/**
 * ATTR, Stats: what the twelve Attributes of a person come to, as whoever looks at the person outside of a Tactical
 * combat is told it: the Stats of somebody unhurt in the Simultaneous Combat mode, in which every Mission is fought.
 * Where a Stat sets two people against each other, the other one has the `exact_level` in every Attribute. DUEL, Compared
 * Stats: the same of somebody as they are in a Tactical combat, against their opponent.
 */
import { allAt, mostHealthOf, strikeChanceOf, type Attributes } from './attributes.ts';
import { hearingDistance, hidingDistanceOf, noticingDistance } from './detection.ts';
import { stepTypeRules } from './movement.ts';
import { statsOf } from './stats.ts';
import type { TacticalContent } from './tactical-combat.ts';
import type { CombatMode } from './tactical-state.ts';

/** Each number is in hundredths, but where its comment says otherwise. */
export interface AttributeStats {
  /** Toughness: the Health, in points. */
  readonly health: number;
  /** Strength: the Carrying capacity, in kilograms, and the Throw range, in Tiles. */
  readonly carryingCapacity: number;
  readonly throwRange: number;
  /** Speed: the Standard pace and the pace of Sprint steps, in Tiles for each Time Unit. */
  readonly standardPace: number;
  readonly sprintPace: number;
  /** Endurance: the Energy capacity, and the Energy recovery in each Time Unit. */
  readonly energyCapacity: number;
  readonly energyRecovery: number;
  /** Shooting accuracy: how many times the Spread of their Weapon their Firing cone is; a plain number. */
  readonly firingCone: number;
  /** Throwing accuracy: the reach of their Throw scatter for each Tile of the distance, in Tiles. */
  readonly throwScatter: number;
  /** Melee skill: the Strike chance against the other, in thousandths. */
  readonly strikeChance: number;
  /** Stealth: from how far off the other notices them and hears them, as they make a Standard step, in Tiles. */
  readonly noticedFrom: number;
  readonly heardFrom: number;
  /** Perception: from how far off they notice the other, who makes a Standard step; and their Hiding distance; in Tiles. */
  readonly noticesFrom: number;
  readonly hidingDistance: number;
  /** Perception: the Sight range, in whole Tiles, not in hundredths. */
  readonly sightRange: number;
  /** Composure: the Ducking threshold, in points of Composure damage. */
  readonly duckingThreshold: number;
  /** Willpower: the Nerve threshold, in points of Morale damage. */
  readonly nerveThreshold: number;
  /** Reflexes: the Reaction time, in whole Ticks, not in hundredths. */
  readonly reactionTime: number;
  /** Reflexes: how many times what their Weapon states their Handling time is; a plain number. */
  readonly handlingTime: number;
}

export function attributeStatsOf(
  content: Pick<TacticalContent, 'rules' | 'strain' | 'detection' | 'ai'>,
  attributes: Attributes,
): AttributeStats {
  const unhurt = (of: Attributes): StatsPerson => {
    const health = mostHealthOf(content.rules, of.toughness);
    return { attributes: of, healthHundredths: health, mostHealthHundredths: health };
  };
  return statsAgainst(content, 'simultaneous', unhurt(attributes), unhurt(allAt(content.rules.exactLevel)));
}

/** Somebody whose Stats are asked for: their Attributes, and the Health that they have left of the most they can have. */
interface StatsPerson {
  readonly attributes: Attributes;
  readonly healthHundredths: number;
  readonly mostHealthHundredths: number;
}

/**
 * DUEL, Compared Stats: the Stats of somebody as they are in a Tactical combat of a Combat mode, i.e. with what their
 * wounds take from their Combat skills. Where a Stat sets two people against each other, it sets them against `other`, as
 * that one is. Their Health is the Health that they have left.
 */
export function statsAgainst(
  content: Pick<TacticalContent, 'rules' | 'strain' | 'detection' | 'ai'>,
  mode: CombatMode,
  person: StatsPerson,
  other: StatsPerson,
): AttributeStats {
  const { rules, strain, detection, ai } = content;
  const stats = statsOf({ rules, strain, mode }, person);
  const { attributes } = person;
  const { perception, stealth } = other.attributes;
  return {
    health: person.healthHundredths,
    carryingCapacity: stats.carryingCapacity,
    throwRange: stats.throwRange,
    standardPace: stats.standardPace,
    sprintPace: (stats.standardPace * stepTypeRules(rules, 'sprint').pace) / 100,
    energyCapacity: stats.energyCapacity,
    energyRecovery: stats.energyRecovery,
    firingCone: stats.cone,
    throwScatter: rules.throwScatter * stats.scatter,
    strikeChance: strikeChanceOf(rules, stats.meleeSkill, statsOf({ rules, strain, mode }, other).meleeSkill),
    noticedFrom: noticingDistance(
      detection,
      detection.standardNoticingDistance,
      perception,
      attributes.stealth,
    ),
    heardFrom: Math.max(
      0,
      hearingDistance(detection, detection.standardNoise, perception, attributes.stealth),
    ),
    noticesFrom: noticingDistance(
      detection,
      detection.standardNoticingDistance,
      attributes.perception,
      stealth,
    ),
    hidingDistance: hidingDistanceOf(detection, attributes.perception),
    sightRange: stats.sightRange,
    duckingThreshold: stats.duckingThreshold,
    nerveThreshold: stats.nerveThreshold,
    reactionTime: Math.ceil(ai.reactionDelay * stats.quickness - 1e-9),
    handlingTime: stats.quickness,
  };
}
