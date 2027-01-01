/**
 * COMBAT: the rules that a Tactical combat (TCOMBAT) and a Quick combat (QCOMBAT) share, each implemented here once:
 * what a hit does, and when the Agents' side retreats. The Combat rating is in `combat-rating.ts`.
 */
import { q, ratio, roundDown, roundUp } from '../../../kernel/index.ts';
import type { CombatParametersGdr } from '../../../gdr/index.ts';
import type { Random } from '../../random.ts';

/** COMBAT, Combat end: the Health of those of a side who are Able to fight, in hundredths, at Combat start and now. */
export interface SideHealth {
  readonly start: number;
  readonly left: number;
}

/**
 * COMBAT, Combat end, the Retreated check: whether the Agents' side retreats. It does once it has less than a share of its
 * Health left, unless the share of theirs that the Enemies have lost is larger than its own by more than a margin. All
 * Enemies of the fight count, whether the Agents have met them or not. A Quick combat makes the check after each Combat
 * round, a Tactical combat while its automatic retreat is on (TCOMBAT, End of a Tactical combat).
 */
export function retreatedCheckHolds(
  agents: SideHealth,
  enemies: SideHealth,
  combat: Pick<CombatParametersGdr, 'retreatBelowHealthShare' | 'retreatEnemyLossMargin'>,
): boolean {
  // Both shares are multiplied by both starts, so that nothing is divided.
  const agentsLost = (agents.start - agents.left) * enemies.start;
  const enemiesLost = (enemies.start - enemies.left) * agents.start;
  return (
    q(agents.left).lt(combat.retreatBelowHealthShare.mul(agents.start)) &&
    q(enemiesLost - agentsLost).lte(combat.retreatEnemyLossMargin.mul(agents.start * enemies.start))
  );
}

/**
 * COMBAT, Damage: the inclusive bounds of the damage of a hit by a Combatant with weapon damage w. With
 * `shares`, the weapon damage is w divided by that many, as each of the shots of one Fire of a Tactical combat has it
 * (TCOMBAT, What a shot hits); `lo` may then be greater than `hi`, and the damage outcome is `lo`.
 */
export function damageBounds(
  weaponDamage: number,
  combat: Pick<CombatParametersGdr, 'weaponDamageRange'>,
  shares = 1,
): { lo: number; hi: number } {
  const damage = ratio(weaponDamage, shares);
  return {
    lo: roundUp(damage.mul(q(1).sub(combat.weaponDamageRange))),
    hi: roundDown(damage.mul(q(1).add(combat.weaponDamageRange))),
  };
}

/** COMBAT, Damage: what one hit came to. */
export interface HitResolution {
  /** The damage outcome. */
  readonly damage: number;
  readonly armorRemoved: number;
  readonly healthRemovedHundredths: number;
}

/**
 * COMBAT, Damage: what a damage outcome takes from a Combatant: the armor they have left absorbs what it can,
 * and the rest removes Health. A hit and every other damage outcome, e.g. that of a Blast or of a burn of a Tactical
 * combat (TCOMBAT, Blast), come to this one way. It changes nothing: the caller applies what it tells.
 */
export function damageEffects(
  damage: number,
  currentArmor: number,
  currentHealthHundredths: number,
): HitResolution {
  const armorRemoved = Math.min(damage, currentArmor);
  // E.g., a damage outcome of 10 against somebody with 5.60 Health and no armor left removes 5.60.
  const healthRemovedHundredths = Math.min((damage - armorRemoved) * 100, currentHealthHundredths);
  return { damage, armorRemoved, healthRemovedHundredths };
}

/**
 * The one resolution of a hit of a shot or of a Blow of a Tactical combat. It draws the damage outcome from the bounds
 * `damageBounds` gives, or takes `lo` where they leave no whole number. It changes nothing: the caller applies what it
 * tells.
 */
export function resolveHit(
  hit: {
    /** Names the random outcome, `combat.damage.<attacker>`. */
    readonly attacker: string;
    readonly damageBounds: { lo: number; hi: number };
    /** Of the Combatant that is hit. */
    readonly currentArmor: number;
    readonly currentHealthHundredths: number;
  },
  random: Random,
): HitResolution {
  const bounds = hit.damageBounds;
  const damage =
    bounds.hi < bounds.lo ? bounds.lo : random.uniform(`combat.damage.${hit.attacker}`, bounds.lo, bounds.hi);
  return damageEffects(damage, hit.currentArmor, hit.currentHealthHundredths);
}
