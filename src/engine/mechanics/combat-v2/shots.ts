/**
 * TCOMBAT, Shots: what a shot costs and how likely it hits, each computed in whole numbers from the values a Tactical
 * combat holds, so that it is the same on every machine. Nothing here draws a random outcome: what a shot would do is
 * read before it is made.
 */
import type { CombatParametersGdr, TacticalWeaponGdr } from '../../../gdr/index.ts';
import { damageBounds } from '../combat/combat.ts';
import type { TilePosition } from './map.ts';
import type { Cover } from './pieces.ts';

/** TCOMBAT, Glossary: the two Shot types. */
export type ShotType = 'standard' | 'aimed';

/** The Shot types in the order they are listed: the Standard shot, then the Aimed shot. */
export const SHOT_TYPES: readonly ShotType[] = ['standard', 'aimed'];

/** The Shot types as the Glossary names them. */
export const SHOT_TYPE_NAMES: Readonly<Record<ShotType, string>> = {
  standard: 'Standard shot',
  aimed: 'Aimed shot',
};

/** TCOMBAT, TacticalWeapon: the properties of one Shot type of a Tactical weapon. */
export interface TacticalShotValues {
  /** The share of the Maximum Time Units of the shooter that the shot costs, in percent. */
  readonly costShare: number;
  /** How accurate the Tactical weapon is in this Shot type, in percent. */
  readonly accuracy: number;
  /** The distance in Tiles up to which the shot loses nothing. */
  readonly range: number;
}

/**
 * TCOMBAT, TacticalWeapon: a Tactical weapon with all its properties and with the least and the greatest damage
 * outcome of a hit with it, which follow from its `damage` and the `weapon_damage_range` of CombatParameters.
 */
export interface TacticalWeapon {
  readonly id: string;
  readonly name: string;
  /** The effective weapon damage of a Combatant that shoots with it. */
  readonly damage: number;
  readonly leastDamage: number;
  readonly greatestDamage: number;
  readonly standardShot: TacticalShotValues;
  /** Null for a Tactical weapon that makes no Aimed shot. */
  readonly aimedShot: TacticalShotValues | null;
}

/** TCOMBAT, Effects of a shot, Damage outcome: a TacticalWeapon as a Tactical combat holds it. */
export function tacticalWeaponOf(
  weapon: TacticalWeaponGdr,
  combat: Pick<CombatParametersGdr, 'weaponDamageRange'>,
): TacticalWeapon {
  const bounds = damageBounds(weapon.damage, combat);
  return {
    id: weapon.id,
    name: weapon.name,
    damage: weapon.damage,
    leastDamage: bounds.lo,
    greatestDamage: bounds.hi,
    standardShot: { ...weapon.standardShot },
    aimedShot: weapon.aimedShot === null ? null : { ...weapon.aimedShot },
  };
}

/** The values of a Shot type of a Tactical weapon, or null when the Tactical weapon does not offer it. */
export function shotValuesOf(weapon: TacticalWeapon, shotType: ShotType): TacticalShotValues | null {
  return shotType === 'standard' ? weapon.standardShot : weapon.aimedShot;
}

/** TCOMBAT, TacticalCombatParameters: the values the Hit chance of a shot reads, each in hundredths. */
export interface ShotRules {
  readonly distancePenalty: number;
  readonly halfCoverFactor: number;
  readonly fullCoverFactor: number;
  readonly unseenAttackerFactor: number;
}

/** The whole number of times `divisor` goes into `value`, rounded toward −∞. Both are whole, `divisor` at least 1. */
function floorDiv(value: number, divisor: number): number {
  const rest = ((value % divisor) + divisor) % divisor;
  return (value - rest) / divisor;
}

/**
 * TCOMBAT, Shots, Cost: Round up(10 × Maximum Time Units × cost_share / 100) / 10, in hundredths. The Maximum Time
 * Units are held in hundredths, so the cost in tenths is Round up(Maximum Time Units × cost_share / 1000).
 */
export function shotCost(maxTimeUnits: number, costShare: number): number {
  return (0 - floorDiv(0 - maxTimeUnits * costShare, 1000)) * 10;
}

/**
 * TCOMBAT, Hit chance of a shot, Distance: the distance between the centres of two Tiles, in Tiles, rounded down: the
 * greatest whole number whose square is at most Δx² + Δy².
 */
export function tileDistance(a: TilePosition, b: TilePosition): number {
  const square = (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
  let distance = Math.floor(Math.sqrt(square));
  while (distance * distance > square) {
    distance -= 1;
  }
  while ((distance + 1) * (distance + 1) <= square) {
    distance += 1;
  }
  return distance;
}

/**
 * TCOMBAT, Hit chance of a shot, in thousandths:
 *
 *     base       = Shooting accuracy × accuracy / 100
 *     ranged     = base − distance_penalty × max(0, distance − range)
 *     hit chance = min(999, max(1, Round down(10 × ranged × cover factor × unseen factor)))
 *
 * With `distance_penalty` and the two factors in hundredths, 100 × ranged is the whole number
 * Shooting accuracy × accuracy − distance_penalty × max(0, distance − range), and the product is rounded down once.
 */
export function shotHitChance(
  rules: ShotRules,
  shootingAccuracy: number,
  shot: TacticalShotValues,
  distance: number,
  cover: Cover,
  unseenAttacker: boolean,
): number {
  const ranged =
    shootingAccuracy * shot.accuracy - rules.distancePenalty * Math.max(0, distance - shot.range);
  const coverFactor =
    cover === 'full' ? rules.fullCoverFactor : cover === 'half' ? rules.halfCoverFactor : 100;
  const unseenFactor = unseenAttacker ? rules.unseenAttackerFactor : 100;
  return Math.min(999, Math.max(1, floorDiv(ranged * coverFactor * unseenFactor, 100_000)));
}
