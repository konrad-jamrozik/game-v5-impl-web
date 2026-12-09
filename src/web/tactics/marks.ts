/**
 * TSIM, Map view marks: what the Map view marks of the Tacticians and of a decision, by a state, what `getTacticians`
 * returns for it, and the decision of the pressed line. Nothing here reads a browser.
 */
import type { TacticalCombatState, TacticianOutlook, TracedDecision } from '../../engine/index.ts';
import { placeOf } from '../combat-v2/combat-model.ts';
import { centreOf, type FloorPoint, type TacticsMarks, type TileTint } from '../combat-v2/combat-view.ts';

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
 * TSIM, Map view marks: the Fire team lines while `fireTeams` is on, the Tactician marks while `tactician` is on, and
 * the Decision marks of `decision`, but for its tint; null where nothing is marked.
 */
export function tacticsMarksOf(input: {
  readonly state: TacticalCombatState;
  /** The time drawn, in Ticks: that of the state, or between it and the next Tick. */
  readonly time: number;
  readonly outlooks: readonly TacticianOutlook[] | null;
  readonly fireTeams: boolean;
  readonly tactician: boolean;
  readonly decision: TracedDecision | null;
}): TacticsMarks | null {
  const { state, time, outlooks, decision } = input;
  const lines: TacticsMarks['lines'][number][] = [];
  const outlines: TacticsMarks['outlines'][number][] = [];
  const goTos: TacticsMarks['goTos'][number][] = [];
  for (const outlook of outlooks ?? []) {
    if (input.fireTeams) {
      // Fire team lines: from each Combatant Able to fight to the Team leader of its Fire team, solid for the odd Fire
      // teams and dashed for the even ones.
      for (const team of outlook.fireTeams) {
        const leader = team.leader === null ? null : standing(state, team.leader, time);
        if (leader === null) {
          continue;
        }
        for (const id of team.combatants) {
          const from = id === team.leader ? null : standing(state, id, time);
          if (from !== null) {
            lines.push({ from, to: leader, colour: outlook.side, dashed: team.half === 1 });
          }
        }
      }
    }
    if (input.tactician) {
      // Tactician marks: the Tile the way left of the side leads to, and its Flank Tile with a line from the flanked
      // opponent.
      if (outlook.goal !== null) {
        outlines.push({ tile: outlook.goal, colour: outlook.side });
      }
      const tactician = state.tacticians[outlook.side];
      if (tactician.flankTile !== null) {
        goTos.push({ tile: tactician.flankTile, colour: 'warning' });
        const flanked = tactician.flanked === null ? null : standing(state, tactician.flanked, time);
        if (flanked !== null) {
          lines.push({ from: flanked, to: centreOf(tactician.flankTile), colour: 'warning', dashed: true });
        }
      }
    }
  }
  if (decision !== null) {
    // Decision marks: its present Tile as a Go to mark in Accent, the Tile it settled on outlined in Text, and a line
    // in Text to it from where its Combatant stood.
    goTos.push({ tile: decision.present, colour: 'accent' });
    outlines.push({ tile: decision.settled, colour: 'text' });
    lines.push({
      from: centreOf(decision.standing),
      to: centreOf(decision.settled),
      colour: 'text',
      dashed: false,
    });
  }
  return lines.length === 0 && outlines.length === 0 && goTos.length === 0
    ? null
    : { lines, outlines, goTos };
}

/**
 * TSIM, Map view marks, Decision marks: the five Tiles of a decision tinted by their Tile scores as the Tile scores
 * tint them: Positive above 0 and Danger below, the stronger the greater the Tile score is beside the greatest of them.
 */
export function decisionTints(decision: TracedDecision): TileTint[] {
  const greatest = Math.max(0, ...decision.best.map((item) => Math.abs(item.score)));
  return greatest === 0
    ? []
    : decision.best.flatMap((item): TileTint[] =>
        item.score === 0
          ? []
          : [
              {
                tile: item.tile,
                colour: item.score > 0 ? 'positive' : 'danger',
                strength: Math.abs(item.score) / greatest,
              },
            ],
      );
}
