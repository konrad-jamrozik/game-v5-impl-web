/**
 * TSIM, Tactics panel: what the Tactician and Decisions tabs say, worked out from a state, its Decision trace, and what
 * `getTacticians` returns. Nothing here reads a browser.
 */
import {
  STANCE_NAMES,
  TASK_NAMES,
  TIME_UNIT,
  type DueReason,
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
import { hundredthsText, nameOf, orderText, tileName, wholeTimeUnits } from '../combat-v2/combat-model.ts';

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
  recovered: 'No longer held back',
  rethink: 'rethink_time passed',
};

const FLANK_END_NAMES: Readonly<Record<FlankEnd, string>> = {
  reached: 'a Flanking Combatant reached the Flank Tile',
  flankedDown: 'the flanked opponent is no longer Able to fight',
  timeUp: 'flank_time passed',
  noneFlanking: 'no Flanking Combatant is Able to fight',
  otherOpponent: 'a Flanking Combatant would see an opponent nearer than the flanked one',
};

/** The half of the Fire teams, e.g. "Odd Fire teams": the first Fire team is odd, as its number is 1. */
export const halfName = (half: FireTeamHalf): string => (half === 0 ? 'Odd Fire teams' : 'Even Fire teams');

/** A distance held in hundredths of a Tile, with one decimal place, e.g. "31.0 Tiles". */
const tilesText = (hundredths: number): string => `${(hundredths / 100).toFixed(1)} Tiles`;

/** A time held in Ticks, in Time Units with one decimal place where it has one, e.g. "8 of 10 TU". */
const timeUnitsText = (ticks: number): string => {
  const units = ticks / TIME_UNIT;
  return Number.isInteger(units) ? String(units) : units.toFixed(1);
};

const nameOrNone = (state: TacticalCombatState, id: string | null): string =>
  id === null ? 'none' : nameOf(state, id);

/** TSIM, Tactician: the lines of the block of one side. */
export interface TacticianBlock {
  readonly side: Side;
  readonly search: string;
  readonly bounding: string;
  readonly pinned: string;
  readonly flanking: string;
  readonly pathfinder: string;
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
  const pinned = pinnedLine(state, outlook);
  const flanking =
    tactician.flankTile === null
      ? tactician.flanking === null
        ? 'None'
        : `${halfName(tactician.flanking)}, no Flank Tile`
      : [
          tactician.flanking === null ? 'Stance Flank' : halfName(tactician.flanking),
          `flank ${nameOrNone(state, tactician.flanked)} toward ${tileName(tactician.flankTile)}`,
          `${timeUnitsText(Math.max(0, ai.flankTime - (state.time - tactician.flankSince)))} TU of flank_time left`,
        ].join(' · ');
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
  return { side, search, bounding, pinned, flanking, pathfinder, fireTeams };
}

/**
 * TSIM, Tactician, Pinned: the mean distance now, the mean at the end of each of its last Bounds, and what the next end
 * of a Bound would judge: the side is Pinned where the mean then exceeds that of `pinned_bounds` Bounds before less
 * `pinned_gain`.
 */
function pinnedLine(state: TacticalCombatState, outlook: TacticianOutlook): string {
  const tactician = state.tacticians[outlook.side];
  const { ai } = state;
  if (tactician.bounding === null) {
    return 'Not in Bounding overwatch';
  }
  const parts = [outlook.mean === null ? 'No Contact now' : `Mean ${hundredthsText(outlook.mean)} now`];
  if (tactician.bounds.length > 0) {
    parts.push(tactician.bounds.map((mean) => hundredthsText(mean)).join(', '));
  }
  // The Bound pinned_bounds Bounds before the next one to end is the oldest kept, once as many are kept.
  const against = tactician.bounds.length >= ai.pinnedBounds ? tactician.bounds[0] : undefined;
  parts.push(
    against === undefined
      ? `${ai.pinnedBounds - tactician.bounds.length} more Bounds before it judges`
      : `Pinned above ${hundredthsText(against - ai.pinnedGain)}`,
  );
  return parts.join(' · ');
}

/** TSIM, Tactician, Tactician log: one entry, e.g. "530 · Pinned: mean 13.40 above 13.10". */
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
      case 'boundEnd': {
        const judged =
          entry.against === null
            ? 'too few Bounds to judge'
            : `${entry.pinned ? 'Pinned' : 'not Pinned'}: mean ${hundredthsText(entry.mean)} ${entry.pinned ? 'above' : 'at most'} ${hundredthsText(entry.against - state.ai.pinnedGain)}`;
        return `End of Bound of ${halfName(entry.half)} · mean ${hundredthsText(entry.mean)} · ${judged}`;
      }
      case 'flank':
        return `${entry.half === null ? 'Stance Flank' : `Flanking ${halfName(entry.half)}`}: flank ${nameOf(state, entry.flanked)} toward ${tileName(entry.tile)}`;
      case 'noFlankTile':
        return `${entry.half === null ? 'Stance Flank' : `Pinned, ${halfName(entry.half)}`}: no Flank Tile`;
      case 'flankEnd':
        return `Flanking ends: ${FLANK_END_NAMES[entry.reason]}`;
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

/** TSIM, Decisions, Thinking: e.g. "Decided at 552 · next by 752 · weighing 12 of 40". */
export function thinkingLine(state: TacticalCombatState, id: string | null): string | null {
  const combatant = id === null ? undefined : state.combatants.find((item) => item.id === id);
  if (combatant === undefined) {
    return null;
  }
  const { ai } = combatant;
  const parts = [`Decided at ${ai.decided}`];
  const next = Math.min(ai.decided + state.ai.rethinkTime, ai.decideAt ?? Number.POSITIVE_INFINITY);
  parts.push(`next by ${next}`);
  const thinking = state.thinking[combatant.side];
  if (thinking !== null && thinking.combatant === combatant.id) {
    parts.push(`weighing ${thinking.scores.length} of ${thinking.tiles.length}`);
  }
  if (combatant.stance !== null) {
    parts.push(`Stance ${STANCE_NAMES[combatant.stance]}`);
  }
  return parts.join(' · ');
}
