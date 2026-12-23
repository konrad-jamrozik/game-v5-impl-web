/**
 * TSIM, Map view marks: what the Map view marks of the Tacticians, by a state. Nothing here reads a browser.
 */
import { SIDES, type TacticalCombatState } from '../../engine/index.ts';
import { placeOf } from '../combat-v2/combat-model.ts';
import type { FloorPoint, TacticsMarks } from '../combat-v2/combat-view.ts';
import { fireTeamsOf, tileAt } from './lines.ts';

/** Where a Combatant stands at a time, as a point on the floor. */
function standing(state: TacticalCombatState, id: string, time: number): FloorPoint | null {
  const combatant = state.combatants.find((item) => item.id === id);
  if (combatant === undefined) {
    return null;
  }
  const place = placeOf(combatant, time);
  return { x: place.x + 0.5, z: place.y + 0.5 };
}

/**
 * TSIM, Map view marks: the Fire team lines while `fireTeams` is on, and the Tactician marks while `tactician` is on;
 * null where nothing is marked.
 */
export function tacticsMarksOf(input: {
  readonly state: TacticalCombatState;
  /** The time drawn, in Ticks: that of the state, or between it and the next Tick. */
  readonly time: number;
  readonly fireTeams: boolean;
  readonly tactician: boolean;
}): TacticsMarks | null {
  const { state, time } = input;
  const lines: TacticsMarks['lines'][number][] = [];
  const outlines: TacticsMarks['outlines'][number][] = [];
  for (const side of SIDES) {
    // Fire team lines: from each Combatant Able to fight to the Team leader of its Fire team.
    for (const { combatants } of input.fireTeams ? fireTeamsOf(state, side) : []) {
      const [leader, ...others] = combatants;
      const to = leader === undefined ? null : standing(state, leader.id, time);
      for (const { id } of others) {
        const from = standing(state, id, time);
        if (from !== null && to !== null) {
          lines.push({ from, to, side });
        }
      }
    }
    if (input.tactician) {
      // Tactician marks: the Goal Tile of each Fire team that has one, and the Search Tile.
      const { plans, search } = state.tacticians[side];
      for (const { goal } of plans) {
        if (goal !== null) {
          outlines.push({ tile: tileAt(state, goal), side });
        }
      }
      if (search !== null) {
        outlines.push({ tile: search.tile, side });
      }
    }
  }
  return lines.length === 0 && outlines.length === 0 ? null : { lines, outlines };
}
