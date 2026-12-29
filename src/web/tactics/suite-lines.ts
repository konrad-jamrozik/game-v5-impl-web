/**
 * TSUITE: what the Test suite screen says of a Test run, of a fight of the suite, and of what happened in the fight that
 * is watched. Nothing here reads a browser.
 */
import {
  COMBAT_MODE_NAMES,
  deepEqual,
  type CombatMode,
  type FightRecord,
  type NonsenseKind,
  type RecordedStop,
  type Side,
  type TacticalCombatState,
} from '../../engine/index.ts';
import { SUITE_STEPS, TEST_SUITE, type SuiteTest } from '../../simulators/tactics/tactical-ai-tests.ts';
import {
  isNormalMap,
  nonsenseAt,
  stopsOf,
  suiteTestOf,
  verdictOf,
  type Arena,
  type TestFight,
  type TestResult,
} from '../../simulators/tactics/test-fights.ts';
import { testRunName } from '../../simulators/tactics/test-run-files.ts';
import type { TestRun } from '../../simulators/tactics/test-run.ts';
import { whenText } from '../recordings/recording-lines.ts';
import { fightsOf, resultIn, resultsIn, type RunShown, type SuiteKnown } from './suite-known.ts';

/** How a fight of the suite is marked: it broke a Test expectation, or held them all, with Nonsense or without. */
export type FightMark = 'unjudged' | 'held' | 'nonsense' | 'failed';

export const markOf = (result: TestResult | null): FightMark =>
  result === null
    ? 'unjudged'
    : result.held.includes(false)
      ? 'failed'
      : result.nonsense.length > 0
        ? 'nonsense'
        : 'held';

export const MARK_SYMBOLS: Readonly<Record<FightMark, string>> = {
  unjudged: '·',
  held: '✓',
  nonsense: '!',
  failed: '✗',
};

/** How a test stands: every fight is judged and it passes or not, or some of its fights are not judged yet. */
type TestStanding = 'unjudged' | 'passed' | 'failed';

export function standingOf(known: SuiteKnown, test: SuiteTest, mode: CombatMode): TestStanding {
  const results = resultsIn(known, test, mode);
  return results.length < fightsOf(test, mode).length
    ? 'unjudged'
    : verdictOf(test, mode, results).passes
      ? 'passed'
      : 'failed';
}

export const STANDING_SYMBOLS: Readonly<Record<TestStanding, string>> = {
  unjudged: '·',
  passed: '✓',
  failed: '✗',
};

/** What a test shows; for a Normal map, who fights on which Combat map. */
export function aboutText(test: SuiteTest, { content, maps }: Pick<Arena, 'content' | 'maps'>): string {
  if (!isNormalMap(test)) {
    return test.shows;
  }
  const teamName = (id: string): string => content.teams.find((team) => team.id === id)?.name ?? id;
  const map = maps.find(({ id }) => id === test.map)?.name ?? test.map;
  return `${teamName(test.agents)} against ${teamName(test.enemies)} on the Combat map ${map}.`;
}

/** A fight of the suite by its name, e.g. "Two rooms · seed 7". */
export const fightName = ({ id, seed }: TestFight): string => `${suiteTestOf(id).name} · seed ${seed}`;

/**
 * The fight right after another in the suite, or right before it; null past either end. One on a seed of no Test run
 * stands after all fights of its test.
 */
export function fightAfter(fight: TestFight, by: -1 | 1): TestFight | null {
  const fights = TEST_SUITE.flatMap((test) => fightsOf(test, fight.mode));
  const place = fights.findIndex((each) => each.id === fight.id && each.seed === fight.seed);
  if (place >= 0) {
    return fights[place + by] ?? null;
  }
  const last = fights.findLastIndex((each) => each.id === fight.id);
  return fights[by < 0 ? last : last + 1] ?? null;
}

/** How a fight came out, e.g. "Won in Combat round 6". */
export const outcomeText = ({ outcome, rounds }: Pick<TestResult, 'outcome' | 'rounds'>): string =>
  outcome === null ? `Stopped after Combat round ${rounds}` : `${outcome} in Combat round ${rounds}`;

/** Each Test expectation that concerns the Combat mode of a fight, and whether the fight held it. */
export const expectationsIn = (result: TestResult): { readonly text: string; readonly held: boolean }[] =>
  suiteTestOf(result.id).expects.flatMap(({ text }, place) => {
    const held = result.held[place] ?? null;
    return held === null ? [] : [{ text, held }];
  });

/** Whether a fight held its Test expectations, e.g. "✗ 1 of 3 Test expectations not held". */
export function heldText(result: TestResult): string {
  const all = expectationsIn(result);
  const broken = all.filter(({ held }) => !held).length;
  return broken === 0
    ? `✓ ${all.length === 1 ? 'Its Test expectation' : 'Every Test expectation'} held`
    : `✗ ${broken} of ${all.length} Test expectations not held`;
}

const capitalized = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

const nonsenseText = ({ who, what }: TestResult['nonsense'][number]): string =>
  who === null ? capitalized(what) : `${who} ${what}`;

/** What pointing at a fight in the table of the suite tells of it. */
export function fightTooltip(fight: TestFight, result: TestResult | null): string {
  if (result === null) {
    return `${fightName(fight)}: not judged yet`;
  }
  const wrong = expectationsIn(result).flatMap(({ text, held }) => (held ? [] : [`✗ Not held: ${text}`]));
  const nonsense = result.nonsense.map((one) => `! Nonsense: ${nonsenseText(one)}`);
  return [`${fightName(fight)}: ${outcomeText(result)}`, ...wrong, ...nonsense].join('\n');
}

/** What came of a Test run that went to its end, by the tests of its last step that it did not pass. */
const endText = (mode: CombatMode, step: string, failed: readonly string[]): string =>
  failed.length === 0
    ? `Passed in the ${COMBAT_MODE_NAMES[mode]} Combat mode: every Test tier and every Normal map`
    : `Not passed: ${failed.join(', ')}. ${step.replace(/:.*/, '')} has to be passed before anything after it is played`;

/** What came of a kept Test run. */
export const runEndText = ({ head, step, tests }: TestRun): string =>
  endText(
    head.mode,
    step,
    tests.flatMap(({ name, passed }) => (passed ? [] : [name])),
  );

/** When, by whom, and by which Game build a kept Test run was made, e.g. "2026-12-29 10:15, by Claude · Game build …". */
export const keptRunText = ({ head: { begun, by, gameBuild } }: TestRun): string =>
  `${whenText(begun)}, ${by === undefined ? 'in the game' : `by ${by}`} · Game build ${gameBuild}`;

/** What a kept Test run is called in a list of them, e.g. "t-k3f9 · 2026-12-29 10:15 · Turn-based · not passed". */
export const keptRunName = ({ head: { id, begun, mode, variant }, passed }: TestRun): string =>
  [
    testRunName(id),
    whenText(begun),
    COMBAT_MODE_NAMES[mode],
    ...(variant === undefined ? [] : [variant.name]),
    passed ? 'passed' : 'not passed',
  ].join(' · ');

/** What is said of the tests of a kept Test run that are gone or ask for something else by now. */
export const changedText = (changed: readonly string[]): string =>
  `Changed since, so what came of them no longer shows: ${changed.join(', ')}`;

/** What is said where a fight of a kept Test run goes otherwise by now; null where it goes the same, or is none of it. */
export function otherwiseText({ name, known }: RunShown, result: TestResult): string | null {
  const then = resultIn(known, result);
  return then === null || deepEqual(then, result)
    ? null
    : `This Game build fights it otherwise. In ${name}: ${outcomeText(then)}`;
}

/** How far a Test run has come, or what came of it; and before any, how many fights of the suite are judged. */
export function runLine(known: SuiteKnown, mode: CombatMode): string {
  const { run } = known;
  const judged = (tests: readonly SuiteTest[]): string => {
    const fights = tests.flatMap((test) => fightsOf(test, mode));
    return `${fights.filter((fight) => resultIn(known, fight) !== null).length} of ${fights.length} fights judged`;
  };
  if (run === null || run.mode !== mode) {
    return judged(TEST_SUITE);
  }
  const { heading, tests } = SUITE_STEPS[run.step] as (typeof SUITE_STEPS)[number];
  if (run.state === 'plays') {
    return `${heading} · ${judged(tests)}`;
  }
  if (run.state === 'stopped') {
    return `Stopped at ${heading} · ${judged(TEST_SUITE)}`;
  }
  const failed = tests.filter((test) => standingOf(known, test, mode) === 'failed');
  const end = endText(
    mode,
    heading,
    failed.map(({ name }) => name),
  );
  return run.name === null ? end : `${end} · kept as ${run.name}`;
}

/** Something that happened in a fight, to which its replay can be taken. */
export interface FightEvent {
  /** Somebody fell; Nonsense; or a stop with Nonsense, of which a share is allowed. */
  readonly kind: 'falls' | 'nonsense' | 'stop';
  readonly round: number;
  readonly time: number;
  /** The side of whoever fell or did it, and the Combatant; null where it was the whole side. */
  readonly side: Side;
  readonly combatant: string | null;
  readonly text: string;
}

export const EVENT_SYMBOLS: Readonly<Record<FightEvent['kind'], string>> = {
  falls: '✕',
  nonsense: '!',
  stop: '·',
};

const STOP_TEXTS: Readonly<Partial<Record<NonsenseKind, (tile: string) => string>>> = {
  inTheOpen: (tile) => `stops in plain sight on ${tile} with cover near`,
  backTurned: (tile) => `stops on ${tile} with their back to an opponent who sees them`,
  bunched: (tile) => `stops on ${tile} right beside another of their side`,
};

/** Who fell in a fight, and what Nonsense was done in it, in the order of their time. */
export function eventsOf(test: SuiteTest, record: FightRecord): readonly FightEvent[] {
  const { combatants, nonsense } = record;
  const nameOf = (id: string): string => combatants.find((each) => each.id === id)?.name ?? id;
  const atStop = (stop: RecordedStop): FightEvent[] =>
    nonsenseAt(stop).flatMap((kind) => {
      const text = STOP_TEXTS[kind]?.(`(${stop.tile.x}, ${stop.tile.y})`);
      return text === undefined
        ? []
        : [
            {
              kind: 'stop',
              round: stop.round,
              time: stop.time,
              side: stop.side,
              combatant: stop.by,
              text: `${nameOf(stop.by)} ${text}`,
            },
          ];
    });
  return [
    ...combatants.flatMap(({ id, side, name, out }): FightEvent[] =>
      out === null
        ? []
        : [
            {
              kind: 'falls',
              round: out.round,
              time: out.time,
              side,
              combatant: id,
              text: out.by === null ? `${name} falls` : `${name} falls to ${nameOf(out.by)}`,
            },
          ],
    ),
    ...nonsense.map((one): FightEvent => ({
      kind: 'nonsense',
      round: one.round,
      time: one.time,
      side: one.side,
      combatant: one.by,
      text: `Nonsense: ${nonsenseText(one)}`,
    })),
    ...stopsOf(test, record).flatMap(atStop),
  ].sort((a, b) => a.time - b.time);
}

/** The parts of a fight, by which its timeline is drawn. */
export interface FightCourse {
  /** When each Combat round started; in a Simultaneous fight, as much time as a Phase has counts as one. */
  readonly rounds: readonly number[];
  /** The Phases of a Turn-based fight; none in a Simultaneous one. */
  readonly phases: readonly { readonly side: Side; readonly from: number; readonly to: number }[];
}

/** How much of the whole time of a fight the number of a Combat round takes up on the timeline. */
const NUMBER_ROOM = 0.022;

/** The Combat rounds, by their starts, whose numbers have room on the timeline of a fight that was over at `end`. */
export function numberedRounds({ rounds }: FightCourse, end: number): ReadonlySet<number> {
  const room = NUMBER_ROOM * end;
  const numbered = new Set<number>();
  let last = -Infinity;
  for (const start of rounds) {
    if (start - last >= room && end - start >= room) {
      numbered.add(start);
      last = start;
    }
  }
  return numbered;
}

/** The course of a fight by the state in which it was over. */
export function courseOf({
  log,
  mode,
  rules,
  time,
}: Pick<TacticalCombatState, 'log' | 'mode' | 'rules' | 'time'>): FightCourse {
  if (mode === 'simultaneous') {
    const { phaseTime } = rules;
    return {
      rounds: Array.from({ length: Math.ceil(time / phaseTime) }, (_, place) => place * phaseTime),
      phases: [],
    };
  }
  const started = log.flatMap((entry) => (entry.kind === 'phase' ? [entry] : []));
  return {
    rounds: started.flatMap((phase) => (phase.number % 2 === 1 ? [phase.time] : [])),
    phases: started.map((phase, place) => ({
      side: phase.side,
      from: phase.time,
      to: started[place + 1]?.time ?? time,
    })),
  };
}
