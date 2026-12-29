/**
 * TAI, Layers of command: what the layers of command of a side read of how a Tactical combat goes on. They are the same
 * in both Combat modes: `live.ts` leads a side through a Simultaneous Tactical combat, and the folder `turn-based` leads
 * it through the Phases of a Turn-based one.
 */
import type { Side } from '../map.ts';
import type { Sim, Unit } from '../tactical-sim.ts';
import type { TacticalCombatState, TacticalJob, TacticalPlan } from '../tactical-state.ts';

/** In a Simultaneous Tactical combat both sides act in each Phase, and nothing is kept in `made`. */
export interface Course {
  /** The Tactical combat as the rules have it, after everything they have made. */
  readonly sim: Sim;
  /** The side that is led. */
  side: Side;
  /** The number of the Phase, and how many Phases have gone by since anybody was harmed; see `TacticalPhase`. */
  number: number;
  quiet: number;
  /** See `TacticalCombatState`; replaced and never changed. */
  made: TacticalCombatState['made'];
  /** The Tiles that the side has had in sight in the Phase, as `withSight` writes them; see `TacticalPhase`. */
  looked: string;
  /** The time of the Tactical combat. */
  time: number;
}

/** How long after one Phase of a side its next one begins, by the time of the rules. */
export const phasesApart = ({ turnBased, rules }: Pick<Sim, 'turnBased' | 'rules'>): number =>
  (turnBased ? 2 : 1) * rules.phaseTime;

/** The Plan and the Job of a Combatant. */
export function jobOf(
  { sim, side }: Pick<Course, 'sim' | 'side'>,
  unit: Unit,
): { readonly plan: TacticalPlan | null; readonly job: TacticalJob | null } {
  const plan = sim.tacticians[side].plans.find((each) => each.fireTeam === unit.c.fireTeam) ?? null;
  return { plan, job: plan?.jobs.find((each) => each.combatant === unit.c.id) ?? null };
}
