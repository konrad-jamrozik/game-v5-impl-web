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
import { diceOf, type Variant } from '../variants/variant.ts';
import type { RunStats } from './run-stats.ts';
import type { BandRank, ChartEntry, ChartOpenEntry, ChartSite } from './turn-entry.ts';

/** What the Missions of a run come to: the Tactical combat of each is fought, or the Odds model tells how each ends. */
export type ResolvedBy = 'tactical' | 'settled';
export const RESOLVED_BY: readonly ResolvedBy[] = ['tactical', 'settled'];

/**
 * RBASIS, Combat modes: what decides the Missions of a run. The dice are a Cheat of its Variant. Quick combats decided those of
 * runs that an earlier Game build kept.
 */
export type DecidedBy = ResolvedBy | 'dice' | 'quick';
export const DECIDED_BY_NAMES: Readonly<Record<DecidedBy, string>> = {
  tactical: 'Tactical combats',
  settled: 'Modeled odds',
  dice: 'Assumed odds',
  quick: 'Quick combats',
};

/** Whether the Missions of a run were fought as Tactical combats, so that there is something to watch. */
export const isFought = (decided: DecidedBy): boolean => decided === 'tactical';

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
  /** ODDS, Odds of a Mission: with which it began, from 0 to 1; absent in a run that an earlier Game build kept. */
  readonly odds?: number | null;
  readonly setupSeed: string;
  readonly end: CombatEnd;
  /** How long it was worked on, in milliseconds; null for all but a Tactical combat, since the rest takes no time. */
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

/**
 * ASIM, Summary of a Launch: how the Agency stood once a Turn had ended, in what the History does not hold: how the
 * Autopilot AI plays, and whether it plays as it should.
 */
export interface TurnMeasures {
  /** How many Player actions the Autopilot AI made in the Turn. */
  readonly actions: number;
  /** The Projected progress gain of every Active Investigation together, in hundredths of a progress point. */
  readonly researchHundredths: number;
  /** BASICAI: the Rested strength of the Strike team, the Strike goal, 0 for none, and whether the Strength gap is open. */
  readonly strikeStrength?: number;
  readonly strikeGoal: number;
  /** In a run that an earlier Game build kept, in place of `strikeStrength`: both are Combat ratings there. */
  readonly strikeRating?: number;
  readonly strengthGap: boolean;
  /** The damage of the Weapons of the Strike team and the points of its Armors, on average. */
  readonly strikeDamage: number;
  readonly strikeArmor: number;
  /** The Agents who have only the Fallback Weapon although a Weapon lies in Storage. */
  readonly unarmed: number;
  /**
   * Which part of the Agents wears an Armor other than the Fallback Armor, in percent; null without any Agent. Absent in a
   * run that an earlier Game build kept.
   */
  readonly armoredPct?: number | null;
}

/** One line of what the Autopilot AI did in a Turn, as the History View of the game words it. */
export interface ToldAction {
  /** The number of the Player action in the Turn, or of the first and last of several that are told as one. */
  readonly numbers: string;
  readonly text: string;
  readonly moneyChange: number;
}

/** Something that came of a Turn, and whether it is good or bad news. */
export interface ToldEvent {
  readonly text: string;
  readonly tone: 'good' | 'notice' | 'bad';
}

/**
 * ASIM, Keeping: a Turn in words: every Player action of the Autopilot AI in its order, and what came of the Turn. The
 * words are kept and not what they are made of, so that they still read the same when a later Game build has other names.
 */
export interface TurnTold {
  readonly actions: readonly ToldAction[];
  readonly events: readonly ToldEvent[];
}

/** An ended Turn of a run: what the game's charts read of it, and Panic after its Advance turn, in hundredths. */
export interface RunTurn {
  readonly entry: ChartEntry;
  /** Absent in a run that an earlier Game build kept. */
  readonly told?: TurnTold;
  readonly moneyAtStart: number | null;
  readonly panicAfterHundredths: number;
  /** Absent in a run that an earlier Game build kept. */
  readonly measures?: TurnMeasures;
}

/**
 * ASIM, Summary of a Launch: a Mission site of a run that is over: its Mission was Won or Lost, or nobody came and it
 * Expired.
 */
export interface SettledSite {
  /** The Turn in which it was created. */
  readonly created: number;
  readonly archetype: string;
  readonly name: string;
  readonly kind: MissionSiteKind;
  /** The name of its Faction. */
  readonly faction: string;
  /** The Faction operation level of a Response Mission site, or the Initiative operation level; null for none. */
  readonly level: number | null;
  /** The Combat rating of its Enemies as it was created. */
  readonly rating: number;
  readonly result: 'Won' | 'Lost' | 'Expired';
  /** The Turn in which its Mission was Deployed; null where it Expired. */
  readonly deployed: number | null;
  /** By how much it changed Panic, in hundredths; below 0 where it took some away. */
  readonly panicHundredths: number;
  /** ASIM, Ready odds of a Response Mission site; null for any other. */
  readonly ready: Readiness | null;
}

/** ASIM, Ready odds: how ready the Agency was when a Response Mission site appeared. */
export interface Readiness {
  /** Those of the strongest Deployable Agents for whom there was room; absent in a run that an earlier Game build kept. */
  readonly odds?: number;
  /** The Deployable Agents, and how many of them a Winning team needs for its Enemies. */
  readonly agents: number;
  readonly needed: number;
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
  /** The identifiers of the AmmoTypes; absent in a run that an earlier Game build kept. */
  readonly ammoTypes?: readonly string[];
  /** In percent. */
  readonly panicLimit: number;
  /**
   * BASICAI, Tuning parameters: by which the stats tell whether a team is a Winning team. The first is absent in a run that
   * an earlier Game build kept.
   */
  readonly leastOddsPct?: number;
  readonly enemiesPerAgent: number;
}

/* Runs */

/** With what all runs of a launch are played, whatever their seeds. */
export interface PlayedWith {
  /** What their Missions come to; Quick combats only in a run that an earlier Game build kept. */
  readonly combats: ResolvedBy | 'quick';
  /** The Autopilot AI, by its identifier. */
  readonly ai: string;
  /** After how many Turns they are stopped; absent where they go on until their Campaign endings. */
  readonly turns?: number;
  /** VARIANT: absent for the game as it is. */
  readonly variant?: Variant;
}

/** What an Autopilot run is played from: with the Game build, that is all on which it depends. */
export interface RunSetup extends PlayedWith {
  /** The Campaign seed, or the Campaign setup seed. */
  readonly seed: string;
}

export const decidedBy = ({ combats, variant }: Pick<PlayedWith, 'combats' | 'variant'>): DecidedBy =>
  diceOf(variant) === undefined ? combats : 'dice';

/** The same out of something that holds more, e.g. the head of a run. */
export const playedWith = ({ combats, ai, turns, variant }: PlayedWith): PlayedWith => ({
  combats,
  ai,
  ...(turns === undefined ? {} : { turns }),
  ...(variant === undefined ? {} : { variant }),
});
export const setupIn = (held: RunSetup): RunSetup => ({ seed: held.seed, ...playedWith(held) });

/** What the Missions come to when the same is played today: what Quick combats decided then is settled quickly. */
export const resolvedToday = ({ combats }: Pick<PlayedWith, 'combats'>): ResolvedBy =>
  combats === 'quick' ? 'settled' : combats;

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
  /** The Mission sites that are over, in the order in which they were; absent in a run that an earlier Game build kept. */
  readonly settled?: readonly SettledSite[];
}

/** Whether a run was stopped since it had played all the Turns that it was to play. */
export const isPlayedToItsLimit = ({
  state,
  turn,
  turns,
}: Pick<RunHead, 'state' | 'turn'> & Pick<PlayedWith, 'turns'>): boolean =>
  state === 'stopped' && turns !== undefined && turn > turns;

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
  /** The most of its runs that went on at once; absent where all of them did. */
  readonly atOnce?: number;
}

/** ASIM, Recordings: for which Balance pass runs were played, and as which part of it. */
export interface PassOfRuns {
  /** E.g. "b-k3f9". */
  readonly name: string;
  /** Which one it is, counted from the first Balance pass, and the day on which it began, e.g. "2026-12-31". */
  readonly number: number;
  readonly date: string;
  /** BPASS, Balance pass loop: the number of the step; absent for what was played between two laps, e.g. to study an AI. */
  readonly step?: number;
  /** What was played, e.g. "Whole Campaigns, the full sample". */
  readonly part: string;
}

/** ASIM, Recordings: what a report says of a run, or of one of its Combats. */
export interface RunNote {
  /** The number of the run in its launch. */
  readonly place: number;
  readonly combat?: number;
  readonly text: string;
}

/** Autopilot runs that were started together. */
export interface LaunchHead extends PlayedWith {
  readonly id: string;
  /** When it was launched, as an ISO time. */
  readonly begun: string;
  readonly runs: number;
  readonly gameBuild: string;
  readonly times: LaunchTimes | null;
  /** Who launched them by a command, e.g. "Claude"; absent for those of the Autopilot simulator. */
  readonly by?: string;
  /** What for, as whoever launched them by a command said. */
  readonly why?: string;
  /** Absent for those that were played for no Balance pass. */
  readonly pass?: PassOfRuns;
  /** They stand here and not with the runs, so that a list that reads only the launches has all of them. */
  readonly notes?: readonly RunNote[];
}

/** A launch with one more note, in place of the one about the same run or Combat; an empty one only takes that away. */
export function withNote({ notes = [], ...launch }: LaunchHead, note: RunNote): LaunchHead {
  const others = notes.filter(({ place, combat }) => place !== note.place || combat !== note.combat);
  const all = [...others, ...(note.text === '' ? [] : [note])].sort(
    (a, b) => a.place - b.place || (a.combat ?? 0) - (b.combat ?? 0),
  );
  return { ...launch, ...(all.length === 0 ? {} : { notes: all }) };
}

/** The identifier of a launch made at `now`, e.g. "20261228-091500-k3f9". */
export const launchId = recordingId;

export const runId = (launch: string, place: number): string => `${launch}-${place}`;

/** The seed of a run of a launch: the seed given as it is for a single run, and with its number otherwise. */
export const seedOfRun = (seed: string, place: number, runs: number): string =>
  runs === 1 ? seed : `${seed}-${place}`;

/** The seed that a launch was given, by one of its runs. */
export const seedOfLaunch = ({ seed, place }: Pick<RunHead, 'seed' | 'place'>, runs: number): string =>
  runs > 1 && seed.endsWith(`-${place}`) ? seed.slice(0, -`-${place}`.length) : seed;

/**
 * ASIM, Keeping: the first runs of a launch, so many, keep their Combats from beginning to end. More of them would take
 * the room of all earlier launches; what is not kept can still be fought again.
 */
export const WHOLE_RUNS = 50;

/** The last letters of an identifier and what follows them, by which a run is called, e.g. "k3f9-7". */
export const shortRunId = (id: string): string => id.split('-').slice(2).join('-');

/* What the runs of a launch gained by going on at once */

interface Gain {
  /** How much sooner the runs were over than one after the other, in milliseconds. */
  readonly saved: number;
  /** How many times faster they were. */
  readonly speedUp: number;
  /** How many of them went on at once. */
  readonly atOnce: number;
  /** The share of a computer of its own that each run had while it went on, from 0 to 1. */
  readonly efficiency: number;
  /** The same for each Web Worker, where fewer of them worked at once than runs went on; null otherwise. */
  readonly perThread: number | null;
}

/**
 * ASIM, Speed-up: that of `runs` Autopilot runs. E.g. 3 runs that take 1 minute each alone and 1 minute and 10 seconds at
 * once were 180 / 70 = 2.57 times faster, which is an efficiency of 85.7 % for each.
 */
export function gainOf(times: LaunchTimes, runs: number): Gain | null {
  const { elapsed, alone, threads } = times;
  if (alone === null || elapsed <= 0 || runs === 0) {
    return null;
  }
  const speedUp = alone / elapsed;
  const atOnce = Math.min(runs, times.atOnce ?? runs);
  return {
    saved: alone - elapsed,
    speedUp,
    atOnce,
    efficiency: speedUp / atOnce,
    perThread: threads < atOnce ? speedUp / threads : null,
  };
}

/* A Replay */

/** What of a Turn a Replay has to do alike: what the charts read of it, and its Combats. */
const courseOf = ({ entry, moneyAtStart, panicAfterHundredths }: RunTurn): string =>
  JSON.stringify([entry, moneyAtStart, panicAfterHundredths]);

/** ASIM, Replay: whether it has played on after the Turn at which the run was stopped that it plays again. */
export const goesOnAfter = ({ body }: PlayedBefore, now: Pick<RunBody, 'turns'>): boolean =>
  now.turns.length > body.turns.length;

/** In what a Replay first went otherwise than its run. */
export interface Otherwise {
  readonly turn: number;
  /** The Combat of the run, by its number, that started or ended otherwise; null where the Turn differs in the rest alone. */
  readonly combat: number | null;
}

/** Of a run, what a Replay of it is compared with. */
interface PlayedBefore {
  readonly head: Pick<RunHead, 'ending'>;
  readonly body: Pick<RunBody, 'turns' | 'combats'>;
}

/**
 * ASIM, Replay: where the Turns of a Replay from `from` on, by their places in the list, first go otherwise than those of
 * the run that it plays again; null while they go the same. A run that was stopped tells nothing of the Turns after its
 * last one, so a Replay that only goes on after it goes the same.
 */
export function otherwiseIn(
  { head, body: was }: PlayedBefore,
  now: Pick<RunBody, 'turns' | 'combats'>,
  from = 0,
): Otherwise | null {
  for (let place = from; place < now.turns.length; place += 1) {
    const [a, b] = [was.turns[place], now.turns[place]];
    if (b === undefined || (a === undefined && head.ending === null)) {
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
