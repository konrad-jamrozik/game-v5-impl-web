/** TCOMBAT, Phases: how the values of a Tactical combat that last for a time are held where the sides act by turns. */
import type { Explosive } from '../explosives.ts';
import type { TacticalAiRules, TacticalRules, TacticalStrainRules } from '../tactical-state.ts';

/** The values of a Tactical combat that say for how long something lasts whoever acts meanwhile. */
interface Lasting {
  readonly rules: TacticalRules;
  readonly ai: TacticalAiRules;
  readonly strain: TacticalStrainRules;
  readonly explosives: readonly Explosive[];
}

/**
 * TCOMBAT, Phases: a Phase of each side together stand for one span of time, while the time of the rules grows
 * with each of the two. So what lasts for a time whoever acts meanwhile lasts twice as long by it, e.g. how long a side
 * goes on fighting an opponent of whom they have lost sight. Flames burn for `burn_rounds` instead. And Composure damage
 * neither fades nor spoils anything little by little: it has a Combatant Ducking or not, and goes when their side acts, so
 * each shot counts in full.
 */
export function lastingThroughPhases({ rules, ai, strain, explosives }: Lasting): Lasting {
  // A state holds no longer time than this for any of them.
  const twice = (time: number): number => Math.min(10_000, 2 * time);
  return {
    rules: { ...rules, doorBurnTime: twice(rules.doorBurnTime) },
    ai: { ...ai, lostContactTime: twice(ai.lostContactTime) },
    strain: {
      ...strain,
      unnervedTime: twice(strain.unnervedTime),
      duckingComposureShare: 100,
      composureFade: 0,
      duckingSpread: 0,
      duckingSlowdown: 0,
    },
    explosives: explosives.map((explosive) =>
      explosive.burnTime === null
        ? explosive
        : { ...explosive, burnTime: twice(rules.burnRounds * rules.phaseTime) },
    ),
  };
}
