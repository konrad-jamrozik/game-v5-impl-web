/**
 * TCOMBAT, Starting a Tactical combat: both sides of a fight as they are before it, for whoever tells something of the fight
 * without a Tactical combat, e.g. the Combat rating of each side, the odds, or a Quick combat.
 */
import { isRejection, type Rejection } from '../../result.ts';
import type { RatedPerson } from '../combat/combat-rating.ts';
import type { Side } from './map.ts';
import { suppliedOf, type TacticalContent } from './tactical-combat.ts';
import type { TacticalCombatSetup } from './tactical-state.ts';

export type SuppliedPerson = Exclude<ReturnType<typeof suppliedOf>, Rejection>[number];
export type SuppliedSides = Readonly<Record<Side, readonly SuppliedPerson[]>>;

/** Everybody of both sides, each in the order in which their side was supplied, or why nobody can fight it. */
export function suppliedSidesOf(
  content: TacticalContent,
  setup: Pick<TacticalCombatSetup, Side>,
): SuppliedSides | Rejection {
  const { rules, handlings } = content;
  const [agents, enemies] = (['agents', 'enemies'] as const).map((side) =>
    suppliedOf(setup[side], side, Infinity, handlings, content, { rules, mode: 'simultaneous' }),
  ) as [ReturnType<typeof suppliedOf>, ReturnType<typeof suppliedOf>];
  return isRejection(agents) ? agents : isRejection(enemies) ? enemies : { agents, enemies };
}

/** Somebody as the Combat rating and the odds read them. */
export const ratedOf = ({
  attributes,
  weapon,
  explosives,
  healthHundredths,
  effectiveArmor,
  exhaustionHundredths,
}: SuppliedPerson): RatedPerson => ({
  attributes,
  weapon,
  explosives,
  healthHundredths,
  armorPoints: effectiveArmor,
  exactExhaustionHundredths: exhaustionHundredths,
});
