/**
 * CSIM2, Plans and Jobs: what the Tactical AI has a side do, in words and as marks on the Map view: the Plan that
 * the Tactician of the side has for each Fire team, and the Job that each of its Combatants has in it. Nothing here reads
 * a browser.
 */
import {
  PLAN_KIND_NAMES,
  PLAN_TIMING_NAMES,
  SIDES,
  SIDE_NAMES,
  STANCE_NAMES,
  type FireTeam,
  type JobKind,
  type Side,
  type Stance,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalJob,
  type TacticalPlan,
  type TilePosition,
} from '../../engine/index.ts';
import { ableToFight, nameOf, placeOf } from './combat-model.ts';
import { pathSegments, type CommandMarks, type FloorPoint } from './combat-view.ts';
import { shownAs, type KnowledgeChoice } from './known-view.ts';
import { STANCE_SYMBOLS, type SymbolId } from './symbols.ts';

// ---------------------------------------------------------------------------------------------------------------
// In words

/** TAI, Plans: a Plan as a line names it, e.g. "Attack, Together", or "Flank left" for one that goes round there. */
export const planText = ({ kind, timing, round }: Pick<TacticalPlan, 'kind' | 'timing' | 'round'>): string =>
  `${PLAN_KIND_NAMES[kind]}${round === null ? '' : ` ${round}`}${timing === 'alone' ? '' : `, ${PLAN_TIMING_NAMES[timing]}`}`;

/** TAI, Jobs: what a Combatant with a Job does, as it reads after its name. */
const JOB_TEXTS: Readonly<Record<JobKind, string>> = {
  attack: 'attacks',
  pin: 'pins',
  goRound: 'goes round',
  goIn: 'goes in',
  watch: 'watches',
  hold: 'holds',
  moveUp: 'moves up',
  search: 'searches',
  fallBack: 'falls back',
};

/** The same where it is about an opponent and does not read on to the name of that one by itself. */
const JOB_TEXTS_AGAINST: Partial<Record<JobKind, string>> = { goIn: 'goes in at', hold: 'holds against' };

/** TAI, Plans: a Job as it reads after the name of its Combatant, e.g. "pins Enemy 2". */
export const jobText = (
  state: TacticalCombatState,
  { kind, against }: Pick<TacticalJob, 'kind' | 'against'>,
): string =>
  against === null
    ? JOB_TEXTS[kind]
    : `${JOB_TEXTS_AGAINST[kind] ?? JOB_TEXTS[kind]} ${nameOf(state, against)}`;

/** The name of a Fire team, e.g. "Fire team 2" for that with the number 1. */
export const fireTeamName = (fireTeam: FireTeam): string => `Fire team ${fireTeam + 1}`;

/**
 * TAI, Glossary: the Fire teams of a side by their numbers, from 0, each with its Combatants Able to fight, the Team
 * leader first. One without any is left out, and so are all of them before Begin, which divides the side.
 */
export function fireTeamsOf(
  state: TacticalCombatState,
  side: Side,
): { readonly fireTeam: FireTeam; readonly combatants: readonly TacticalCombatant[] }[] {
  if (state.stage === 'placement') {
    return [];
  }
  const teams = new Map<FireTeam, TacticalCombatant[]>();
  for (const combatant of state.combatants) {
    if (combatant.side === side && ableToFight(combatant)) {
      teams.set(combatant.fireTeam, [...(teams.get(combatant.fireTeam) ?? []), combatant]);
    }
  }
  return [...teams].sort(([a], [b]) => a - b).map(([fireTeam, combatants]) => ({ fireTeam, combatants }));
}

/** The Plan and the Job of a Combatant that the Tactical AI decides for; null for any other. */
export function jobOf(
  state: TacticalCombatState,
  combatant: TacticalCombatant,
): { readonly plan: TacticalPlan; readonly job: TacticalJob } | null {
  if (!state.aiOn[combatant.side] || !ableToFight(combatant) || combatant.order?.by === 'input') {
    return null;
  }
  const plan = state.tacticians[combatant.side].plans.find((one) => one.fireTeam === combatant.fireTeam);
  const job = plan?.jobs.find((one) => one.combatant === combatant.id);
  return plan === undefined || job === undefined ? null : { plan, job };
}

/** CSIM2, Fight, Selected Combatant: the line of its Job, e.g. "Fire team 2, Flank left: goes round Enemy 1". */
export function jobLine(state: TacticalCombatState, combatant: TacticalCombatant): string | null {
  const found = jobOf(state, combatant);
  return found === null
    ? null
    : `${fireTeamName(combatant.fireTeam)}, ${planText(found.plan)}: ${jobText(state, found.job)}`;
}

/** CSIM2, Symbols: what the line above the Map view tells of one side. */
export interface SideCommand {
  readonly side: Side;
  readonly name: string;
  /**
   * The Stance that every Combatant of the side Able to fight has, `mixed` where their Stances differ, and null for a
   * side with no Combatant Able to fight, which reads its name alone.
   */
  readonly stance: Stance | 'mixed' | null;
  /** The symbol and the name of that Stance; null without one. */
  readonly stanceSymbol: SymbolId | null;
  readonly stanceText: string | null;
  /** Whether "AI" follows: the Stance of each of them is left to the Tactical AI. */
  readonly ai: boolean;
  /**
   * Plans: what each Fire team of the side does, e.g. "Fire team 1: Attack · Fire teams 2, 3: Flank left", and of a side
   * with one Fire team only what that does; null where none has a Plan.
   */
  readonly plans: string | null;
  /** Whether "Retreating" follows: it is the Agents' side, and it is retreating. */
  readonly retreating: boolean;
}

/** What each of some Fire teams does; those that do the same stand together. */
function plansLine(plans: readonly TacticalPlan[]): string {
  const teams = new Map<string, number[]>();
  for (const plan of [...plans].sort((a, b) => a.fireTeam - b.fireTeam)) {
    const text = planText(plan);
    teams.set(text, [...(teams.get(text) ?? []), plan.fireTeam + 1]);
  }
  return plans.length === 1
    ? [...teams.keys()].join('')
    : [...teams]
        .map(
          ([text, numbers]) => `Fire team${numbers.length === 1 ? '' : 's'} ${numbers.join(', ')}: ${text}`,
        )
        .join(' · ');
}

/** What one side as a whole does. The Plans of a side are left out where only what the other side knows is shown. */
export function sideCommand(state: TacticalCombatState, side: Side, knowledge: KnowledgeChoice): SideCommand {
  const own = state.combatants.filter((combatant) => combatant.side === side && ableToFight(combatant));
  const first = own[0];
  if (first === undefined) {
    return {
      side,
      name: SIDE_NAMES[side],
      stance: null,
      stanceSymbol: null,
      stanceText: null,
      ai: false,
      plans: null,
      retreating: false,
    };
  }
  const stance = own.every((combatant) => combatant.stance === first.stance) ? first.stance : 'mixed';
  const plans = state.tacticians[side].plans.filter((plan) =>
    own.some((combatant) => combatant.fireTeam === plan.fireTeam),
  );
  return {
    side,
    name: SIDE_NAMES[side],
    stance,
    stanceSymbol: stance === 'mixed' ? null : STANCE_SYMBOLS[stance],
    stanceText: stance === 'mixed' ? 'Mixed Stances' : STANCE_NAMES[stance],
    ai: stance !== 'mixed' && own.every((combatant) => combatant.stanceChoice === null),
    plans: plans.length === 0 || !state.aiOn[side] || !isTold(side, knowledge) ? null : plansLine(plans),
    retreating: side === 'agents' && state.retreating,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// On the Map view

/** What each side knows: whether what a side has settled is shown, i.e. unless only what the other knows is. */
const isTold = (side: Side, knowledge: KnowledgeChoice): boolean =>
  knowledge === 'everything' || knowledge === side;

/** The Tile of the Combat map with an index, by which a Plan names it. */
export const tileAt = (state: TacticalCombatState, index: number): TilePosition => ({
  x: index % state.map.width,
  y: Math.floor(index / state.map.width),
});

const middleOf = ({ x, y }: TilePosition): FloorPoint => ({ x: x + 0.5, z: y + 0.5 });

/** Where a side takes an opponent to be at a time: where it stands, or on the Tile of the Contact; null for neither. */
function takenToBe(
  state: TacticalCombatState,
  side: Side,
  opponent: string,
  time: number,
): FloorPoint | null {
  const combatant = state.combatants.find((item) => item.id === opponent);
  if (combatant === undefined || !ableToFight(combatant)) {
    return null;
  }
  const shown = shownAs(state, combatant, side);
  return shown.kind === 'hidden'
    ? null
    : middleOf(shown.kind === 'contact' ? shown.contact.tile : placeOf(combatant, time));
}

/** The Tiles of the way of a Job that its Combatant has yet to go, from the one of them that it is nearest to. */
function wayAhead(
  state: TacticalCombatState,
  { tile }: TacticalCombatant,
  { way }: TacticalJob,
): TilePosition[] {
  const tiles = way.map((index) => tileAt(state, index));
  let at = 0;
  let least = Infinity;
  tiles.forEach((each, place) => {
    const square = (each.x - tile.x) ** 2 + (each.y - tile.y) ** 2;
    if (square <= least) {
      least = square;
      at = place;
    }
  });
  return tiles.slice(at + 1);
}

/** The Job kinds of those that go round, whose way tells round where. */
const GOES_ROUND: ReadonlySet<JobKind> = new Set(['goRound', 'goIn']);

/** What the Map view marks of what the Tactical AI has the sides do; null where nothing is marked. */
export function commandMarksOf(input: {
  readonly state: TacticalCombatState;
  /** The time drawn, in Ticks: that of the state, or between it and the next Tick. */
  readonly time: number;
  readonly knowledge: KnowledgeChoice;
  readonly fireTeams: boolean;
  readonly tactician: boolean;
  readonly jobs: boolean;
}): CommandMarks | null {
  const { state, time } = input;
  const lines: CommandMarks['lines'][number][] = [];
  const paths: CommandMarks['paths'][number][] = [];
  const outlines: CommandMarks['outlines'][number][] = [];
  const texts: CommandMarks['texts'][number][] = [];
  for (const side of SIDES) {
    if (!isTold(side, input.knowledge)) {
      continue;
    }
    for (const { fireTeam, combatants } of fireTeamsOf(state, side)) {
      const [leader] = combatants;
      for (const combatant of combatants) {
        const place = placeOf(combatant, time);
        const at = middleOf(place);
        if (input.fireTeams && leader !== undefined && combatant !== leader) {
          lines.push({ from: at, to: middleOf(placeOf(leader, time)), dashed: false, side });
        }
        const found = input.jobs ? jobOf(state, combatant) : null;
        if (found === null) {
          continue;
        }
        const { plan, job } = found;
        // Whom it is about, its line or its way shows, and the Combat panel says, so that many texts have room.
        texts.push({
          at,
          side,
          lines: [
            JOB_TEXTS[job.kind],
            ...(combatant === leader ? [`★ ${fireTeamName(fireTeam)}: ${planText(plan)}`] : []),
          ],
        });
        const to =
          job.kind === 'pin' && job.against !== null ? takenToBe(state, side, job.against, time) : null;
        if (to !== null) {
          lines.push({ from: at, to, dashed: true, side });
        }
        const ahead = GOES_ROUND.has(job.kind) ? wayAhead(state, combatant, job) : [];
        const last = ahead.at(-1);
        if (last !== undefined) {
          paths.push({ segments: pathSegments(place, ahead), side });
          outlines.push({ tile: last, side });
        }
      }
    }
    if (input.tactician && state.aiOn[side]) {
      // The Goal Tile of each Fire team that has one, and the Search Tile.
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
  return lines.length + outlines.length + texts.length === 0 ? null : { lines, paths, outlines, texts };
}
