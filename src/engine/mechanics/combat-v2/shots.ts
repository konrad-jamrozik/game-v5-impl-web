/**
 * TCOMBAT, Shots: the Weapon handling a Tactical combat reads of a Weapon, and how likely a shot hits, evaluated
 * exactly in whole numbers from the values a Tactical combat holds and rounded once. Nothing here draws a random
 * outcome: what a shot would do is read before it is made.
 *
 * Every time is a whole number of Ticks.
 */
import type { ShotHandlingGdr, WeaponHandlingGdr } from '../../../gdr/index.ts';
import type { TilePosition } from './map.ts';
import type { CoverCounts } from './geometry.ts';

/** TCOMBAT, Glossary: a Tick, the unit in which every time is counted. */
export const TICK = 1;

/** TCOMBAT, Glossary: a Time Unit, in Ticks. */
export const TIME_UNIT = 10;

/** TCOMBAT, Glossary: the two Shot types. */
export type ShotType = 'standard' | 'aimed';

/** The Shot types in the order they are listed: the Standard shot, then the Aimed shot. */
export const SHOT_TYPES: readonly ShotType[] = ['standard', 'aimed'];

/** The Shot types as the Glossary names them. */
export const SHOT_TYPE_NAMES: Readonly<Record<ShotType, string>> = {
  standard: 'Standard shot',
  aimed: 'Aimed shot',
};

/** TCOMBAT, WeaponHandling: the properties of one Shot type of a Weapon handling. */
export interface ShotHandling {
  /** How long an Aim for the Shot type lasts. */
  readonly aim: number;
  /** How long it lasts at the target of the last completed Aim. */
  readonly aimAgain: number;
  /** How accurate the Weapon is in this Shot type, in percent. */
  readonly accuracy: number;
  /** The distance in Tiles up to which the shot loses nothing. */
  readonly range: number;
}

/** TCOMBAT, Glossary: the Weapon handling, i.e. what a Tactical combat reads of one Weapon. */
export interface WeaponHandling {
  /** The identifier of the Weapon. */
  readonly weapon: string;
  readonly raise: number;
  readonly lower: number;
  readonly recover: number;
  readonly standardShot: ShotHandling;
  /** Null for a Weapon that makes no Aimed shot. */
  readonly aimedShot: ShotHandling | null;
}

const shotHandlingOf = (shot: ShotHandlingGdr): ShotHandling => ({
  aim: shot.aim,
  aimAgain: shot.aimAgain,
  accuracy: shot.accuracy,
  range: shot.range,
});

/** A WeaponHandling GDR as a Tactical combat holds it. */
export function weaponHandlingOf(gdr: WeaponHandlingGdr): WeaponHandling {
  return {
    weapon: gdr.weapon,
    raise: gdr.raise,
    lower: gdr.lower,
    recover: gdr.recover,
    standardShot: shotHandlingOf(gdr.standardShot),
    aimedShot: gdr.aimedShot === null ? null : shotHandlingOf(gdr.aimedShot),
  };
}

/** The values of a Shot type of a Weapon handling, or null when the Weapon does not make it. */
export function shotHandling(handling: WeaponHandling, shotType: ShotType): ShotHandling | null {
  return shotType === 'standard' ? handling.standardShot : handling.aimedShot;
}

/**
 * TCOMBAT, Shots: the time from one shot of a Shot type at a target to the next at the same target: the Aim at it
 * again, the Tick of the Fire, and the Recover.
 */
export function shotCycle(handling: WeaponHandling, shot: ShotHandling): number {
  return shot.aimAgain + TICK + handling.recover;
}

/** TCOMBAT, TacticalCombatParameters: the values the Hit chance of a shot reads, each in hundredths. */
export interface ShotRules {
  readonly distancePenalty: number;
  /** The cover value of a Piece with Half cover and of one with Full cover: what a shot that crosses it loses. */
  readonly halfCover: number;
  readonly fullCover: number;
  /** What the cover value of a Piece beside the target is multiplied by. */
  readonly adjacentCoverFactor: number;
  readonly unseenAttackerFactor: number;
  readonly movingShooterFactor: number;
  readonly movingTargetFactor: number;
}

/**
 * COMBAT, Hit outcome: A² and A² + D² for the effective skill A of a shooter and D of its target, as `skillSquares`
 * of Combat gives them. Both are whole numbers a machine holds exactly, because a state holds no base skill above
 * 10,000,000.
 */
export interface SkillSquares {
  readonly attacker: number;
  readonly both: number;
}

/**
 * TCOMBAT, Hit chance of a shot, Distance: the distance between the centres of two Tiles, in Tiles, rounded down: the
 * greatest whole number whose square is at most Δx² + Δy².
 */
export function tileDistance(a: TilePosition, b: TilePosition): number {
  return distanceOf(a.x - b.x, a.y - b.y);
}

/** The distance of `tileDistance` between two Tiles that lie `dx` columns and `dy` rows apart. */
export function distanceOf(dx: number, dy: number): number {
  const square = dx * dx + dy * dy;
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
 * TCOMBAT, Cover: what a Piece on the line of a shot counts, in hundredths, by its case: a Piece beside the target
 * counts Round down to hundredths(its cover value × adjacent_cover_factor), and at most 1.
 */
export function coverCounts(rules: ShotRules): CoverCounts {
  const beside = (value: number): number => Math.min(100, floorDiv(value * rules.adjacentCoverFactor, 100));
  return [0, rules.halfCover, rules.fullCover, beside(rules.halfCover), beside(rules.fullCover)];
}

/** TCOMBAT, Hit chance of a shot, Cover factor: 1 − the cover, both in hundredths. */
export function coverFactor(cover: number): number {
  return 100 - cover;
}

function gcd(a: number, b: number): number {
  let x = a;
  let y = b;
  while (y !== 0) {
    const rest = x % y;
    x = y;
    y = rest;
  }
  return x;
}

/** Below this a whole number, and so a sum or a product of whole numbers that stays below it, is held exactly. */
export const EXACT = 2 ** 52;

/**
 * NUMBERS, Round down, of the quotient of two whole numbers that are held exactly, `divisor` at least 1: the greatest
 * whole number that is at most `value` / `divisor`. The quotient itself is never formed, because a machine number
 * would round it.
 */
export function floorDiv(value: number, divisor: number): number {
  const rest = ((value % divisor) + divisor) % divisor;
  return (value - rest) / divisor;
}

/**
 * TCOMBAT, Hit chance of a shot, in thousandths, evaluated exactly and rounded once:
 *
 *     skill      = 100 × A² / (A² + D²)
 *     base       = skill × accuracy / 100
 *     ranged     = base − distance_penalty × max(0, distance − range)
 *     hit chance = min(999, max(1, Round down(10 × ranged × cover factor × unseen factor × shooter factor
 *                                                × target factor)))
 *
 * With S = A² + D², the `distance_penalty` and each factor in hundredths, and F the product of the four factors,
 * 10 × ranged × the factors is the quotient of the whole numbers (100 × A² × accuracy − distance_penalty × max(0,
 * distance − range) × S) × F and S × 10⁹. It is formed in machine numbers where every product is held exactly, which
 * is so for every value a Game build has, and in whole numbers of any size otherwise; both give the same number.
 */
export function hitChanceOfShot(
  rules: ShotRules,
  squares: SkillSquares,
  shot: ShotHandling,
  distance: number,
  coverFactorHundredths: number,
  unseenAttacker: boolean,
  shooterMoving: boolean,
  targetMoving: boolean,
): number {
  const { attacker, both } = squares;
  const factors =
    coverFactorHundredths *
    (unseenAttacker ? rules.unseenAttackerFactor : 100) *
    (shooterMoving ? rules.movingShooterFactor : 100) *
    (targetMoving ? rules.movingTargetFactor : 100);
  const gained = 100 * attacker * shot.accuracy;
  const lost = rules.distancePenalty * Math.max(0, distance - shot.range) * both;
  // COMBAT, Hit outcome: two effective skills of 0 give the least hit chance, and so does a shot that keeps nothing.
  if (both === 0 || factors === 0 || gained <= lost) {
    return 1;
  }
  const shared = gcd(factors, 1_000_000_000);
  const kept = factors / shared;
  const divisor = 1_000_000_000 / shared;
  let thousandths: number;
  if (gained < EXACT && lost < EXACT && gained * kept < EXACT && both * divisor < EXACT) {
    thousandths = floorDiv((gained - lost) * kept, both * divisor);
  } else {
    const exact =
      (100n * BigInt(attacker) * BigInt(shot.accuracy) -
        BigInt(rules.distancePenalty) * BigInt(Math.max(0, distance - shot.range)) * BigInt(both)) *
      BigInt(kept);
    thousandths = Number(exact / (BigInt(both) * BigInt(divisor)));
  }
  return Math.min(999, Math.max(1, thousandths));
}

/** What a shot is made under, beyond the two Combatants and the Shot type. */
export interface ShotConditions {
  /** The distance from the shooter to the target, in Tiles. */
  readonly distance: number;
  /** The cover the Tile of the target has against the Tile of the shooter, in hundredths. */
  readonly cover: number;
  readonly unseenAttacker: boolean;
  readonly shooterMoving: boolean;
  readonly targetMoving: boolean;
}

/** TCOMBAT, Hit chance of a shot: `hitChanceOfShot` for the conditions of a shot. */
export function shotHitChance(
  rules: ShotRules,
  squares: SkillSquares,
  shot: ShotHandling,
  conditions: ShotConditions,
): number {
  return hitChanceOfShot(
    rules,
    squares,
    shot,
    conditions.distance,
    coverFactor(conditions.cover),
    conditions.unseenAttacker,
    conditions.shooterMoving,
    conditions.targetMoving,
  );
}
