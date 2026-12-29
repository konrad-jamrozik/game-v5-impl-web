/**
 * ASIM: what the Autopilot simulator keeps of an Autopilot run: a Campaign that Autopilot played from its start to its
 * Campaign ending, its Turns, its Combats in the order in which they were fought, and how the computer spent its time on
 * it. It is plain data, which goes into the browser's storage and into files. Nothing here reads a browser.
 */
import {
  decodeTacticalSetupSeed,
  encodeTacticalSetupSeed,
  type CombatOutcome,
  type CombatantReport,
  type CombatantResult,
  type MissionSiteKind,
  type TacticalCombatReport,
  type TacticalCombatResult,
  type TacticalCondition,
  type TacticalSetupSeed,
} from '../../engine/index.ts';
import { recordingId } from '../recordings/recording.ts';
import type { RunStats } from './run-stats.ts';
import type { BandRank, ChartEntry, ChartOpenEntry, ChartSite } from './turn-entry.ts';

/** COMBAT: the two kinds of Combat. */
export type CombatKind = 'tactical' | 'quick';
export const COMBAT_KINDS: readonly CombatKind[] = ['tactical', 'quick'];
export const COMBAT_KIND_NAMES: Readonly<Record<CombatKind, string>> = {
  tactical: 'Tactical combat',
  quick: 'Quick combat',
};

/* Combats */

/**
 * How a Combat left one Combatant: their condition, their Health, the Health that they lost, and the Health that they
 * took from the other side, in hundredths. It is a list and not an object, since a kept run holds some thousands.
 */
export type PersonAfter = readonly [
  condition: 0 | 1 | 2,
  healthHundredths: number,
  damageTakenHundredths: number,
  damageDealtHundredths: number,
];

/** The conditions by their numbers in `PersonAfter`. */
export const CONDITIONS: readonly TacticalCondition[] = ['ableToFight', 'incapacitated', 'dead'];

/** How a Combat ended, for each Combatant in the order of its Tactical setup seed. */
export interface CombatEnd {
  readonly outcome: CombatOutcome;
  /** In Ticks. */
  readonly time: number;
  readonly agents: readonly PersonAfter[];
  readonly enemies: readonly PersonAfter[];
}

const after = (
  condition: TacticalCondition,
  health: number,
  {
    damageTakenHundredths,
    damageDealtHundredths,
  }: Pick<CombatantResult, 'damageTakenHundredths' | 'damageDealtHundredths'>,
): PersonAfter => [
  CONDITIONS.indexOf(condition) as PersonAfter[0],
  health,
  damageTakenHundredths,
  damageDealtHundredths,
];

export function endOfResult({ outcome, time, agents, enemies }: TacticalCombatResult): CombatEnd {
  const of = (side: readonly CombatantResult[]): PersonAfter[] =>
    side.map((person) => after(person.condition, person.healthHundredths, person));
  return { outcome, time, agents: of(agents), enemies: of(enemies) };
}

export function endOfReport({ outcome, time, combatants }: TacticalCombatReport): CombatEnd {
  const of = (side: CombatantReport['side']): PersonAfter[] =>
    combatants
      .filter((person) => person.side === side)
      .map((person) => after(person.final.condition, person.final.healthHundredths, person));
  return { outcome, time, agents: of('agent'), enemies: of('enemy') };
}

/** Whether two Combats ended alike for everybody, to the last hundredth. */
export const sameEnd = (a: CombatEnd, b: CombatEnd): boolean => JSON.stringify(a) === JSON.stringify(b);

/** A Combat that an Autopilot run fought for one of its Missions. */
export interface RunCombat {
  /** Its number in the run, from 1 on. */
  readonly n: number;
  /** The Turn whose Advance turn fought it. */
  readonly turn: number;
  readonly mission: string;
  /** The MissionSiteArchetype of its Mission site, and its name. */
  readonly archetype: string;
  readonly name: string;
  readonly kind: MissionSiteKind;
  /** The name of the Faction whose Enemies it was. */
  readonly faction: string;
  /** The Mission result. */
  readonly result: 'Won' | 'Lost';
  /** The Combat rating of each side at its start and at its end. */
  readonly ratings: Readonly<Record<'start' | 'end', { readonly agents: number; readonly enemies: number }>>;
  readonly setupSeed: string;
  readonly end: CombatEnd;
  /** How long it was worked on, in milliseconds; null for a Quick combat, which the engine fights itself. */
  readonly ms: number | null;
}

/** What a Tactical setup seed holds; null for one that is damaged. */
export function setupOf(setupSeed: string): TacticalSetupSeed | null {
  const held = decodeTacticalSetupSeed(setupSeed);
  return held.ok ? held.value : null;
}

/** The same two sides on the same Combat map with another seed; null for a Tactical setup seed that is damaged. */
export function withSeed(setupSeed: string, seed: string): string | null {
  const held = setupOf(setupSeed);
  return held === null ? null : encodeTacticalSetupSeed({ ...held, seed });
}

/** Whether two Tactical setup seeds are of the same Combat, whichever Game build each was made by. */
function sameSetup(a: string, b: string): boolean {
  if (a === b) {
    return true;
  }
  const [one, other] = [setupOf(a), setupOf(b)];
  return (
    one !== null &&
    other !== null &&
    JSON.stringify({ ...one, gameBuild: '' }) === JSON.stringify({ ...other, gameBuild: '' })
  );
}

/* Turns */

/** An ended Turn of a run: what the game's charts read of it, and Panic after its Advance turn, in hundredths. */
export interface RunTurn {
  readonly entry: ChartEntry;
  readonly moneyAtStart: number | null;
  readonly panicAfterHundredths: number;
}

/** The Current Turn of a run, as its charts read it. */
export interface RunNow {
  readonly open: ChartOpenEntry;
  readonly moneyAtStart: number | null;
  /** Every Mission site, live and Retired. */
  readonly sites: readonly ChartSite[];
}

/** What the stats and the charts of a run read of the Game build that played it, so that they stay true of a kept one. */
export interface RunGame {
  readonly upgrades: readonly { readonly id: string; readonly name: string; readonly effect: string }[];
  readonly ranks: readonly BandRank[];
  readonly agentParameters: Readonly<Record<string, number>>;
  /** In percent. */
  readonly panicLimit: number;
  /** BASICAI, Tuning parameters: by which the stats tell whether a team is a Winning team. */
  readonly combatMarginPct: number;
  readonly enemiesPerAgent: number;
}

/* Runs */

/** What an Autopilot run is played from: with the Game build, that is all on which it depends. */
export interface RunSetup {
  /** The Campaign seed, or the Campaign setup seed. */
  readonly seed: string;
  /** Which kind of Combat each of its Missions is fought as. */
  readonly combats: CombatKind;
  /** The Autopilot AI, by its identifier. */
  readonly ai: string;
}

export interface RunEnding {
  readonly ending: string;
  readonly reasons: readonly string[];
  readonly turn: number;
}

/** How an Autopilot run came to its end. */
export type RunState = 'ended' | 'stopped' | 'failed';

/** What a list tells of a run. */
export interface RunHead extends RunSetup {
  /** The identifier of its launch, a "-", and its number in the launch. */
  readonly id: string;
  readonly launch: string;
  readonly place: number;
  readonly gameBuild: string;
  /** Of the Campaign, by which the game creates it again just as it was. */
  readonly campaignSetupSeed: string;
  /** When it ended, as an ISO time. */
  readonly ended: string;
  readonly state: RunState;
  /** Why it failed; null unless it did. */
  readonly failure: string | null;
  /** The Current Turn at its end. */
  readonly turn: number;
  /** Null where it was stopped before its Campaign ending. */
  readonly ending: RunEnding | null;
  readonly outcomes: Readonly<Record<CombatOutcome, number>>;
  /** How long the computer worked on it, in milliseconds: on its Turns, and on its Tactical combats. */
  readonly ms: { readonly turns: number; readonly combats: number };
  /** The run that it plays again, and the first Turn that went otherwise; null for one that is no Replay. */
  readonly replayOf: { readonly run: string; readonly otherwiseFrom: number | null } | null;
}

/** All that is kept of a run beside its head. */
export interface RunBody {
  readonly game: RunGame | null;
  readonly turns: readonly RunTurn[];
  readonly now: RunNow | null;
  /** How the Agency stood at the end. */
  readonly stats: RunStats | null;
  readonly combats: readonly RunCombat[];
}

export interface Run {
  readonly head: RunHead;
  readonly body: RunBody;
}

/** How long the runs of a launch took, and how long they take one after the other. */
export interface LaunchTimes {
  /** From the launch to the end of its last run, in milliseconds. */
  readonly elapsed: number;
  /**
   * How long all of its runs take one after the other, each alone on the computer; null where it was not measured, e.g.
   * since the page was closed before.
   */
  readonly alone: number | null;
  /** The most Web Workers that worked for it at once. */
  readonly threads: number;
}

/** Autopilot runs that were started together. */
export interface LaunchHead {
  readonly id: string;
  /** When it was launched, as an ISO time. */
  readonly begun: string;
  readonly combats: CombatKind;
  readonly ai: string;
  readonly runs: number;
  readonly gameBuild: string;
  readonly times: LaunchTimes | null;
  /** Who launched them by a command, e.g. "Claude"; absent for those of the Autopilot simulator. */
  readonly by?: string;
  /** What for, as whoever launched them by a command said. */
  readonly why?: string;
}

/** The identifier of a launch made at `now`, e.g. "20261228-091500-k3f9". */
export const launchId = recordingId;

export const runId = (launch: string, place: number): string => `${launch}-${place}`;

/** The seed of a run of a launch: the seed given as it is for a single run, and with its number otherwise. */
export const seedOfRun = (seed: string, place: number, runs: number): string =>
  runs === 1 ? seed : `${seed}-${place}`;

/** The last letters of an identifier and what follows them, by which a run is called, e.g. "k3f9-7". */
export const shortRunId = (id: string): string => id.split('-').slice(2).join('-');

/* What the runs of a launch gained by going on at once */

interface Gain {
  /** How much sooner the runs were over than one after the other, in milliseconds. */
  readonly saved: number;
  /** How many times faster they were. */
  readonly speedUp: number;
  /** The share of a computer of its own that each run had, from 0 to 1. */
  readonly efficiency: number;
  /** The same for each Web Worker, where fewer of them worked at once than there were runs; null otherwise. */
  readonly perThread: number | null;
}

/**
 * ASIM, Speed-up: that of `runs` Autopilot runs. E.g. 3 runs that take 1 minute each alone and 1 minute and 10 seconds at
 * once were 180 / 70 = 2.57 times faster, which is an efficiency of 85.7 % for each.
 */
export function gainOf({ elapsed, alone, threads }: LaunchTimes, runs: number): Gain | null {
  if (alone === null || elapsed <= 0 || runs === 0) {
    return null;
  }
  const speedUp = alone / elapsed;
  return {
    saved: alone - elapsed,
    speedUp,
    efficiency: speedUp / runs,
    perThread: threads < runs ? speedUp / threads : null,
  };
}

/* A Replay */

/** What of a Turn a Replay has to do alike: what the charts read of it, and its Combats. */
const courseOf = ({ entry, moneyAtStart, panicAfterHundredths }: RunTurn): string =>
  JSON.stringify([entry, moneyAtStart, panicAfterHundredths]);

/** In what a Replay first went otherwise than its run. */
export interface Otherwise {
  readonly turn: number;
  /** The Combat of the run, by its number, that started or ended otherwise; null where the Turn differs in the rest alone. */
  readonly combat: number | null;
}

/**
 * ASIM, Replay: where the Turns of a Replay from `from` on, by their places in the list, first go otherwise than those of
 * the run that it plays again; null while they go the same.
 */
export function otherwiseIn(
  was: Pick<RunBody, 'turns' | 'combats'>,
  now: Pick<RunBody, 'turns' | 'combats'>,
  from = 0,
): Otherwise | null {
  for (let place = from; place < now.turns.length; place += 1) {
    const [a, b] = [was.turns[place], now.turns[place]];
    if (b === undefined) {
      return null;
    }
    const { turn } = b.entry;
    const of = (run: Pick<RunBody, 'combats'>): RunCombat[] =>
      run.combats.filter((combat) => combat.turn === turn);
    const [before, after] = [of(was), of(now)];
    const parted = before.find((combat, at) => {
      const again = after[at];
      return (
        again === undefined ||
        !sameSetup(combat.setupSeed, again.setupSeed) ||
        !sameEnd(combat.end, again.end)
      );
    });
    if (
      parted !== undefined ||
      after.length !== before.length ||
      a === undefined ||
      courseOf(a) !== courseOf(b)
    ) {
      return { turn, combat: parted?.n ?? null };
    }
  }
  return null;
}
