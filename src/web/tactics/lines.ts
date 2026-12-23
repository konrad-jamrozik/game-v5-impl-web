/**
 * TSIM, Tactics panel: what the Tactician tab says, worked out from a state and its Decision trace. Nothing here reads
 * a browser.
 */
import {
  TASK_NAMES,
  type Side,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalTraceEntry,
  type TilePosition,
} from '../../engine/index.ts';
import { ableToFight, nameOf, planText, tileName } from '../combat-v2/combat-model.ts';

/** TSIM, Tactician: the lines of the block of one side. */
export interface TacticianBlock {
  readonly search: string;
  /** One line for each Plan of the side, or "None". */
  readonly plans: readonly string[];
  readonly fireTeams: readonly FireTeamRow[];
}

/** TSIM, Tactician, Fire teams: one row: its number and its Combatants, the Team leader first. */
export interface FireTeamRow {
  readonly number: number;
  readonly combatants: readonly {
    readonly id: string;
    readonly name: string;
    readonly task: string;
    readonly leader: boolean;
  }[];
}

/** The Tile of the Combat map with an index, by which a Plan names it. */
export const tileAt = (state: TacticalCombatState, index: number): TilePosition => ({
  x: index % state.map.width,
  y: Math.floor(index / state.map.width),
});

/**
 * TAI, Glossary: the Fire teams of a side by their numbers, from 0, each with its Combatants Able to fight, the Team
 * leader first. One without any is left out, and so are all of them before Begin, which divides the side.
 */
export function fireTeamsOf(
  state: TacticalCombatState,
  side: Side,
): { readonly fireTeam: number; readonly combatants: readonly TacticalCombatant[] }[] {
  if (state.stage === 'placement') {
    return [];
  }
  const teams = new Map<number, TacticalCombatant[]>();
  for (const combatant of state.combatants) {
    if (combatant.side === side && ableToFight(combatant)) {
      teams.set(combatant.fireTeam, [...(teams.get(combatant.fireTeam) ?? []), combatant]);
    }
  }
  return [...teams].sort(([a], [b]) => a - b).map(([fireTeam, combatants]) => ({ fireTeam, combatants }));
}

/** TSIM, Tactician: what the Tactician of a side has settled. */
export function tacticianBlock(state: TacticalCombatState, side: Side): TacticianBlock {
  const { search, plans } = state.tacticians[side];
  // TAI, Plans: each Plan, with when it was made, and the Job of each Combatant that is not on its Tile, with the Tile on
  // which it waits for the others until they are ready.
  const lines = [...plans]
    .sort((a, b) => a.fireTeam - b.fireTeam)
    .map((plan) =>
      [
        `Fire team ${plan.fireTeam + 1}: ${planText(plan)}`,
        `made at ${plan.made}`,
        ...plan.jobs.flatMap((job) => {
          const on = state.combatants.find((item) => item.id === job.combatant)?.tile;
          if (on === undefined || (on.x === job.tile.x && on.y === job.tile.y)) {
            return [];
          }
          const waits = plan.went !== null || job.waits === null ? undefined : job.way[job.waits];
          return [
            `${nameOf(state, job.combatant)} to ${tileName(job.tile)}${
              waits === undefined ? '' : `, waits at ${tileName(tileAt(state, waits))}`
            }`,
          ];
        }),
      ].join(' · '),
    );
  return {
    // TAI, Search: a side searches while it has no Contact.
    search: search === null ? 'None' : `Search Tile ${tileName(search.tile)}`,
    plans: lines.length === 0 ? ['None'] : lines,
    fireTeams: fireTeamsOf(state, side).map(({ fireTeam, combatants }) => ({
      number: fireTeam + 1,
      combatants: combatants.map(({ id, name, task }, place) => ({
        id,
        name,
        task: TASK_NAMES[task],
        leader: place === 0,
      })),
    })),
  };
}

/** TSIM, Tactician, Tactician log: one entry, e.g. "530 · Fire team 2: Attack, Together". */
export const tacticianEntryLine = (entry: TacticalTraceEntry): string =>
  `${entry.time} · Fire team ${entry.fireTeam + 1}: ${planText({ kind: entry.plan, timing: entry.timing })}`;

/** TSIM, Tactician, Tactician log: the entries of the Decision trace for a side, the latest first. */
export const tacticianEntries = (
  trace: readonly TacticalTraceEntry[] | null,
  side: Side,
): TacticalTraceEntry[] => (trace ?? []).filter((entry) => entry.side === side).reverse();
