/**
 * TSIM, Tactics panel: what the Tactician and Decisions tabs say, worked out from a state, its Decision trace, and what
 * `getTacticians` returns. Nothing here reads a browser.
 */
import {
  STANCE_NAMES,
  TASK_NAMES,
  type DueReason,
  type FireTeam,
  type FireTeamHalf,
  type FlankEnd,
  type Side,
  type TacticalCombatState,
  type TacticalTraceEntry,
  type TacticianOutlook,
  type TracedDecision,
  type TracedTactician,
  type TracedTile,
} from '../../engine/index.ts';
import {
  hundredthsText,
  nameOf,
  orderText,
  planText,
  tileName,
  timeUnitsText,
  wholeTimeUnits,
} from '../combat-v2/combat-model.ts';

/** TSIM, Decisions, List: why a decision fell due, as its line names it. */
export const DUE_NAMES: Readonly<Record<DueReason, string>> = {
  begin: 'Begin',
  aiOn: 'Tactical AI on',
  bound: 'Bound started',
  orderTaken: 'Tactical order taken',
  explosiveEnded: 'Use explosive ended',
  goToFailed: 'Go to failed',
  goToEnded: 'Go to ended',
  opponentSeen: 'Opponent seen',
  firedAt: 'Fired at',
  burning: 'Burning',
  taskChanged: 'Task changed',
  flankTile: 'Another Flank Tile',
  openTo: 'Opponent Open to it',
  recovered: 'No longer held back',
  masked: 'Opponent Masked',
  rethink: 'rethink_time passed',
};

const FLANK_END_NAMES: Readonly<Record<FlankEnd, string>> = {
  reached: 'got round the opponent',
  noneFlanking: 'no Combatant is Flanking that is not Unnerved',
  flankedGone: 'the flanked opponent is gone',
  timeUp: 'flank_time passed',
  otherOpponent: 'met another opponent within flank_halt_distance',
};

/** Who goes round, e.g. "Fire team 2", by the place of the Fire team; null is the Stance Flank. */
const flankName = (team: FireTeam | null): string =>
  team === null ? 'Stance Flank' : `Fire team ${team + 1}`;

/** The half of the Fire teams, e.g. "Odd Fire teams": the first Fire team is odd, as its number is 1. */
export const halfName = (half: FireTeamHalf): string => (half === 0 ? 'Odd Fire teams' : 'Even Fire teams');

/** A distance held in hundredths of a Tile, with one decimal place, e.g. "31.0 Tiles". */
const tilesText = (hundredths: number): string => `${(hundredths / 100).toFixed(1)} Tiles`;

const nameOrNone = (state: TacticalCombatState, id: string | null): string =>
  id === null ? 'none' : nameOf(state, id);

/** TSIM, Tactician: the lines of the block of one side. */
export interface TacticianBlock {
  readonly side: Side;
  readonly search: string;
  readonly bounding: string;
  /** One line for each Fire team that has an opponent Under fire, or "None". */
  readonly underFire: readonly string[];
  /** One line for each Flank Tile of the side, or "None". */
  readonly flanking: readonly string[];
  readonly pathfinder: string;
  /** One line for each Plan of a side that makes Plans, in place of the four before; null on any other side. */
  readonly plans: readonly string[] | null;
  readonly fireTeams: readonly FireTeamRow[];
}

/** TSIM, Tactician, Fire teams: one row: its number, its half, and its Combatants, the Team leader first. */
export interface FireTeamRow {
  readonly number: number;
  readonly half: string;
  readonly combatants: readonly {
    readonly id: string;
    readonly name: string;
    readonly task: string;
    readonly leader: boolean;
  }[];
}

/** TSIM, Tactician: what the Tactician of a side has settled, and is about to settle. */
export function tacticianBlock(state: TacticalCombatState, outlook: TacticianOutlook): TacticianBlock {
  const { side } = outlook;
  const tactician = state.tacticians[side];
  const { ai } = state;
  // TAI, Search: a side searches while it has no Contact.
  const search = outlook.search === null ? 'None' : `Search Tile ${tileName(outlook.search)}`;
  const bounding =
    tactician.bounding === null
      ? outlook.nearest === null
        ? 'Not yet: no Contact'
        : `Not yet: nearest Contact ${tilesText(outlook.nearest)}, starts at ${ai.boundingOverwatchDistance}`
      : [
          `${halfName(tactician.bounding)} bound since ${wholeTimeUnits(tactician.boundSince)} TU`,
          `${timeUnitsText(Math.min(ai.boundPause, state.time - tactician.boundSince))} of ${timeUnitsText(ai.boundPause)} TU`,
          outlook.waits.length === 0
            ? 'waits for none'
            : `waits for ${outlook.waits
                .map(
                  (wait) =>
                    `${nameOf(state, wait.combatant)} to ${[
                      wait.move ? 'move' : null,
                      wait.raise ? 'raise' : null,
                    ]
                      .filter((item) => item !== null)
                      .join(' and ')}`,
                )
                .join(', ')}`,
        ].join(' · ');
  const underFire = outlook.fireTeams.flatMap((team) =>
    team.underFire.length === 0
      ? []
      : [`Fire team ${team.number}: ${team.underFire.map((id) => nameOf(state, id)).join(', ')}`],
  );
  const flanking = tactician.flanks.map((flank) =>
    [
      flankName(flank.fireTeam),
      `flank ${nameOf(state, flank.flanked)} toward ${tileName(flank.tile)}`,
      `${timeUnitsText(Math.max(0, ai.flankTime - (state.time - flank.since)))} TU of flank_time left`,
    ].join(' · '),
  );
  const pathfinder =
    tactician.pathfinder === null
      ? 'None'
      : `${nameOf(state, tactician.pathfinder)}${outlook.goal === null ? '' : ` · toward ${tileName(outlook.goal)}`}`;
  const tasks = new Map(state.combatants.map((item) => [item.id, item.task]));
  const fireTeams = outlook.fireTeams.map((team): FireTeamRow => ({
    number: team.number,
    half: team.half === 0 ? 'odd' : 'even',
    combatants: team.combatants.map((id) => {
      const task = tasks.get(id);
      return {
        id,
        name: nameOf(state, id),
        task: task === undefined || task === null ? '' : TASK_NAMES[task],
        leader: id === team.leader,
      };
    }),
  }));
  const orNone = (lines: readonly string[]): readonly string[] => (lines.length === 0 ? ['None'] : lines);
  const { width } = state.map;
  // TAI, Plans: each Plan, with when it was made, and the Job of each Combatant that is not on its Tile, with the Tile on
  // which it waits for the others until they are ready.
  const plans = [...tactician.plans]
    .sort((a, b) => a.fireTeam - b.fireTeam)
    .map((plan) =>
      [
        `Fire team ${plan.fireTeam + 1}: ${planText(plan)}`,
        `made at ${plan.made}`,
        ...plan.jobs.flatMap((job) => {
          const on = state.combatants.find((item) => item.id === job.combatant)?.tile;
          if (on === undefined || sameTile(on, job.tile)) {
            return [];
          }
          const waits = plan.went !== null || job.waits === null ? undefined : job.way[job.waits];
          return [
            `${nameOf(state, job.combatant)} to ${tileName(job.tile)}${
              waits === undefined
                ? ''
                : `, waits at ${tileName({ x: waits % width, y: Math.floor(waits / width) })}`
            }`,
          ];
        }),
      ].join(' · '),
    );
  return {
    side,
    search,
    bounding,
    underFire: orNone(underFire),
    flanking: orNone(flanking),
    pathfinder,
    plans: state.aiVersions[side] === 'planning' ? orNone(plans) : null,
    fireTeams,
  };
}

/** TSIM, Tactician, Tactician log: one entry, e.g. "530 · Bound: Even Fire teams". */
export function tacticianEntryLine(state: TacticalCombatState, entry: TracedTactician): string {
  const what = (() => {
    switch (entry.kind) {
      case 'pathfinder':
        return `Pathfinder: ${nameOrNone(state, entry.combatant)}`;
      case 'fireTeams':
        return `Fire teams divided anew: ${entry.teams}`;
      case 'boundingOverwatch':
        return 'Bounding overwatch starts';
      case 'bound':
        return `Bound: ${halfName(entry.half)}`;
      case 'boundEnd':
        return `End of Bound: ${halfName(entry.half)}`;
      case 'flank':
        return `${flankName(entry.fireTeam)}: flank ${nameOf(state, entry.flanked)} toward ${tileName(entry.tile)}`;
      case 'noFlankTile':
        return `${flankName(entry.fireTeam)}: no Flank Tile`;
      case 'flankEnd':
        return `${flankName(entry.fireTeam)}: flank ends, ${FLANK_END_NAMES[entry.reason]}`;
      case 'plan':
        return `Fire team ${entry.fireTeam + 1}: ${planText({ kind: entry.plan, timing: entry.timing })}`;
    }
  })();
  return `${entry.time} · ${what}`;
}

/** TSIM, Tactician, Tactician log: the Tactician entries of the Decision trace for a side, the latest first. */
export function tacticianEntries(trace: readonly TacticalTraceEntry[] | null, side: Side): TracedTactician[] {
  return (trace ?? [])
    .filter((entry): entry is TracedTactician => entry.kind !== 'decision' && entry.side === side)
    .reverse();
}

/** TSIM, Decisions select: whose decisions are listed. */
export type DecisionsOf = 'selected' | 'agents' | 'enemies' | 'all';

export const DECISIONS_CHOICES: readonly { readonly choice: DecisionsOf; readonly label: string }[] = [
  { choice: 'selected', label: 'Selected Combatant' },
  { choice: 'agents', label: "Agents' side" },
  { choice: 'enemies', label: "Enemies' side" },
  { choice: 'all', label: 'All' },
];

/** TSIM, Decisions, List: the decisions listed, by their place in the Decision trace, the latest first. */
export function listedDecisions(
  trace: readonly TacticalTraceEntry[] | null,
  of: DecisionsOf,
  selected: string | null,
): { readonly index: number; readonly decision: TracedDecision }[] {
  const listed: { index: number; decision: TracedDecision }[] = [];
  (trace ?? []).forEach((entry, index) => {
    if (entry.kind !== 'decision') {
      return;
    }
    const shown = of === 'all' || (of === 'selected' ? entry.combatant === selected : entry.side === of);
    if (shown) {
      listed.push({ index, decision: entry });
    }
  });
  return listed.reverse();
}

const sameTile = (a: { x: number; y: number }, b: { x: number; y: number }): boolean =>
  a.x === b.x && a.y === b.y;

/** The Tile score of the Tile a decision settled on. */
const settledScore = (decision: TracedDecision): number | null =>
  decision.best.find((item) => sameTile(item.tile, decision.settled))?.score ??
  (sameTile(decision.settled, decision.present) ? decision.presentScore : null);

const scoreOrNone = (score: number | null): string =>
  score === null ? 'no Tile score' : hundredthsText(score);

/**
 * TSIM, Decisions, List: one line, e.g. "552 · Agent 3 · Bounding · Bound started · 14 Candidate Tiles · takes
 * (12, 7) 1.02 over (10, 7) 0.71 · Go to (12, 7), Sprint step".
 */
export function decisionLine(state: TacticalCombatState, decision: TracedDecision): string {
  const settled = `${tileName(decision.settled)} ${scoreOrNone(settledScore(decision))}`;
  const what =
    decision.settledBy === 'kept'
      ? `keeps ${settled}`
      : decision.settledBy === 'took'
        ? `takes ${settled} over ${tileName(decision.present)} ${scoreOrNone(decision.presentScore)}`
        : `takes ${settled}, present Tile ${tileName(decision.present)} no Candidate Tile`;
  return [
    decision.time,
    nameOf(state, decision.combatant),
    TASK_NAMES[decision.task],
    DUE_NAMES[decision.due],
    `${decision.candidates} Candidate Tiles`,
    what,
    decision.order === null ? 'no Tactical order' : orderText(state, decision.order),
  ].join(' · ');
}

/** TSIM, Decisions, Detail: the sentence that says why the decision settled where it did. */
export function decisionReason(state: TacticalCombatState, decision: TracedDecision): string {
  const margin = hundredthsText(state.ai.commitmentMargin);
  const best = decision.best[0];
  const present = tileName(decision.present);
  switch (decision.settledBy) {
    case 'tookBest':
      return `Takes ${tileName(decision.settled)}: its present Tile ${present} is no Candidate Tile, so it takes the greatest Tile score, ${scoreOrNone(settledScore(decision))}.`;
    case 'took': {
      const score = settledScore(decision) ?? 0;
      const was = decision.presentScore ?? 0;
      return `Takes ${tileName(decision.settled)}: its Tile score ${hundredthsText(score)} exceeds ${hundredthsText(was)} of its present Tile ${present} by ${hundredthsText(score - was)}, at least commitment_margin ${margin}.`;
    }
    case 'kept':
      return best === undefined || sameTile(best.tile, decision.present)
        ? `Keeps ${present}: no Candidate Tile has a greater Tile score.`
        : `Keeps ${present}: the greatest Tile score, ${hundredthsText(best.score)} of ${tileName(best.tile)}, exceeds its ${scoreOrNone(decision.presentScore)} by ${hundredthsText(best.score - (decision.presentScore ?? 0))}, less than commitment_margin ${margin}.`;
  }
}

/** TSIM, Decisions, Detail: one row of the table of the five Candidate Tiles weighed best. */
export interface DecisionRow {
  readonly tile: string;
  readonly score: string;
  readonly offence: string;
  readonly risk: string;
  readonly travel: string;
  readonly pull: string;
  readonly spacing: string;
  readonly shelter: string;
  readonly fieldOfFire: string;
  readonly body: string;
  readonly settled: boolean;
  readonly present: boolean;
}

const bodyText = (tile: TracedTile): string =>
  [tile.kneeling ? 'Kneeling' : 'Standing', ...(tile.lean === null ? [] : [`Lean ${tile.lean}`])].join(', ');

/**
 * TSIM, Decisions, Detail: the rows of the table, each term as it adds to the Tile score: Risk is Caution × Exposure,
 * and Field of fire is field_of_fire_weight × Field of fire, so that the Tile score is Offence − Risk − Travel + Pull −
 * Spacing + Shelter + Field of fire.
 */
export function decisionRows(state: TacticalCombatState, decision: TracedDecision): DecisionRow[] {
  const text = hundredthsText;
  return decision.best.map((tile) => ({
    tile: tileName(tile.tile),
    score: text(tile.score),
    offence: text(tile.offence),
    risk: text(Math.round((decision.caution * tile.exposure) / 100)),
    travel: text(tile.travel),
    pull: text(tile.pull),
    spacing: text(tile.spacing),
    shelter: text(tile.shelter),
    fieldOfFire: text(Math.round((state.ai.fieldOfFireWeight * tile.fieldOfFire) / 100)),
    body: bodyText(tile),
    settled: sameTile(tile.tile, decision.settled),
    present: sameTile(tile.tile, decision.present),
  }));
}

/** TSIM, Decisions, Thinking: e.g. "Decided at 552 · next by 752". */
export function thinkingLine(state: TacticalCombatState, id: string | null): string | null {
  const combatant = id === null ? undefined : state.combatants.find((item) => item.id === id);
  if (combatant === undefined) {
    return null;
  }
  const { ai } = combatant;
  const parts = [`Decided at ${ai.decided}`];
  const next = Math.min(ai.decided + state.ai.rethinkTime, ai.decideAt ?? Number.POSITIVE_INFINITY);
  parts.push(`next by ${next}`);
  if (combatant.stance !== null) {
    parts.push(`Stance ${STANCE_NAMES[combatant.stance]}`);
  }
  return parts.join(' · ');
}
