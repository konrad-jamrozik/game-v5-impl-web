/** How the Tactical combat of a Mission stands while a Web Worker fights it, as much of it as the screen shows. */
import type { Side, TacticalCombatState } from '../../engine/index.ts';

export interface FightLook {
  /** In Ticks. */
  readonly time: number;
  /** How many of each side are out of the fight. */
  readonly out: Readonly<Record<Side, number>>;
}

/** What the screen shows of a Tactical combat that stands as `state`, which may change after the call. */
export function lookOf({ time, combatants }: Pick<TacticalCombatState, 'time' | 'combatants'>): FightLook {
  const out = { agents: 0, enemies: 0 };
  for (const { side, condition } of combatants) {
    if (condition !== 'ableToFight') {
      out[side] += 1;
    }
  }
  return { time, out };
}
