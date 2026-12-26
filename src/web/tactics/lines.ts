/**
 * TSIM, Tactics panel: what the Tactician tab says, worked out from a state and its Decision trace. Nothing here reads
 * a browser.
 */
import {
  TASK_NAMES,
  type Side,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalJob,
  type TacticalTraceEntry,
} from '../../engine/index.ts';
import { nameOf, sameTile, tileName, timeUnitsText } from '../combat-v2/combat-model.ts';
import { fireTeamName, fireTeamsOf, jobOf, jobText, planText, tileAt } from '../combat-v2/commands.ts';

/** TSIM, Tactician: the lines of the block of one side. */
export interface TacticianBlock {
  readonly search: string;
  readonly fireTeams: readonly FireTeamRow[];
}

/** TSIM, Tactician, Fire teams: one Fire team: its number, its Plan, and its Combatants, the Team leader first. */
export interface FireTeamRow {
  readonly number: number;
  /** E.g. "Fire team 2: Flank left". */
  readonly heading: string;
  readonly combatants: readonly {
    readonly id: string;
    readonly name: string;
    readonly leader: boolean;
    /** Its Job, e.g. "pins Enemy 2", or its Task where the Tactical AI gives it none. */
    readonly does: string;
  }[];
}

/** TSIM, Tactician: what the Tactician of a side and its Team leaders have settled. */
export function tacticianBlock(state: TacticalCombatState, side: Side): TacticianBlock {
  const { search, plans } = state.tacticians[side];
  return {
    // TAI, Search: a side searches while it has no Contact.
    search: search === null ? 'None' : `Search Tile ${tileName(search.tile)}`,
    fireTeams: fireTeamsOf(state, side).map(({ fireTeam, combatants }) => {
      const plan = plans.find((one) => one.fireTeam === fireTeam);
      return {
        number: fireTeam + 1,
        heading: `${fireTeamName(fireTeam)}: ${plan === undefined || !state.aiOn[side] ? 'no Plan' : planText(plan)}`,
        combatants: combatants.map((combatant, place) => {
          const found = jobOf(state, combatant);
          return {
            id: combatant.id,
            name: combatant.name,
            leader: place === 0,
            does:
              found === null
                ? TASK_NAMES[combatant.task]
                : `${jobText(state, found.job)}${whereTo(state, combatant, found.job)}`,
          };
        }),
      };
    }),
  };
}

/** To which Tile a Combatant goes: by what they have settled on themselves, and otherwise by their Job; '' where they stay. */
function whereTo(state: TacticalCombatState, { tile, ai }: TacticalCombatant, job: TacticalJob): string {
  const last = (ai.play ?? job).way.at(-1);
  const to = last === undefined ? tile : tileAt(state, last);
  return sameTile(to, tile) ? '' : ` to ${tileName(to)}`;
}

/** The Combat round of a Turn-based Tactical combat at a time; null in any other. */
function combatRoundAt(state: TacticalCombatState, time: number): number | null {
  if (state.turn === null) {
    return null;
  }
  const number = state.log.reduce(
    (last, entry) => (entry.kind === 'phase' && entry.time <= time ? entry.number : last),
    1,
  );
  return Math.ceil(number / 2);
}

/** The Jobs of an entry, those of Combatants with the same one together, e.g. "Agent 1, Agent 2: pins Enemy 3". */
function jobsTexts(state: TacticalCombatState, { jobs }: TacticalTraceEntry): string[] {
  const names = new Map<string, string[]>();
  const placeOf = ({ combatant }: { readonly combatant: string }): number =>
    state.combatants.findIndex(({ id }) => id === combatant);
  for (const job of [...jobs].sort((a, b) => placeOf(a) - placeOf(b))) {
    const text = jobText(state, job);
    names.set(text, [...(names.get(text) ?? []), nameOf(state, job.combatant)]);
  }
  return [...names].map(([text, who]) => `${who.join(', ')}: ${text}`);
}

/**
 * TSIM, Tactician, Tactician log: one entry, e.g. "53 TU · Fire team 2: Attack · Agent 3: attacks", in a
 * Turn-based Tactical combat with its Combat round.
 */
export function tacticianEntryLine(state: TacticalCombatState, entry: TacticalTraceEntry): string {
  const combatRound = combatRoundAt(state, entry.time);
  return [
    ...(combatRound === null ? [] : [`Combat round ${combatRound}`]),
    `${timeUnitsText(entry.time)} TU`,
    `${fireTeamName(entry.fireTeam)}: ${planText({ kind: entry.plan, round: entry.round })}`,
    ...jobsTexts(state, entry),
  ].join(' · ');
}

/** TSIM, Tactician, Tactician log: the entries of the Decision trace for a side, the latest first. */
export const tacticianEntries = (
  trace: readonly TacticalTraceEntry[] | null,
  side: Side,
): TacticalTraceEntry[] => (trace ?? []).filter((entry) => entry.side === side).reverse();
