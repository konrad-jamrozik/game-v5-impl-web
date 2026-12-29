/**
 * TAI, Fire teams: how the Combatants of a side are divided into Fire teams, and how it is told whether a Fire team is in
 * the fight.
 */
import { hasSight } from '../ground.ts';
import type { Sim, Unit } from '../tactical-sim.ts';
import type { TacticalPlan } from '../tactical-state.ts';

/**
 * TAI, Fire teams: divides Combatants into Fire teams of about `size` who stand close together: in the order in which they
 * stand along the longer side of the ground that they take up.
 */
export function divideByPlace(units: readonly Unit[], size: number): void {
  const teams = Math.max(1, Math.round(units.length / size));
  const xs = units.map((unit) => unit.c.tile.x);
  const ys = units.map((unit) => unit.c.tile.y);
  const wide = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
  const along = (unit: Unit): number => (wide ? unit.c.tile.x : unit.c.tile.y);
  const across = (unit: Unit): number => (wide ? unit.c.tile.y : unit.c.tile.x);
  [...units]
    .sort((a, b) => along(a) - along(b) || across(a) - across(b) || a.place - b.place)
    .forEach((unit, at) => {
      unit.c.fireTeam = Math.floor((at * teams) / units.length);
    });
}

/**
 * TAI, Goal Tiles: whether a Fire team is in the fight: one of them has an opponent whom their side fights in sight, or is
 * in the sight of one, by the Tiles on which they stand.
 */
export const isInFight = (sim: Sim, own: readonly Unit[], foes: readonly Unit[]): boolean =>
  own.some((unit) =>
    foes.some((foe) => hasSight(sim.ground, foe.at, unit.at, Math.max(foe.sightRange, unit.sightRange))),
  );

/** Whether one of a Fire team or one of their opponents was harmed since their Plan was looked at. */
export const isFighting = (plan: TacticalPlan, team: readonly Unit[], foes: readonly Unit[]): boolean =>
  plan.jobs.length !== team.length ||
  team.some((unit) => {
    const job = plan.jobs.find((one) => one.combatant === unit.c.id);
    return job !== undefined && unit.c.healthHundredths < job.health;
  }) ||
  plan.against.some(({ combatant, health }) => {
    const foe = foes.find((unit) => unit.c.id === combatant);
    return foe !== undefined && foe.c.healthHundredths < health;
  });
