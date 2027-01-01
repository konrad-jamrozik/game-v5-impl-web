/**
 * BPASS, Balance pass: what `balance-pass.ts` keeps of one, and what it refuses. A Balance pass is left alone for hours, so
 * nothing may depend on whoever works on it being careful: what the Game designer approved is written down at the
 * beginning, and whatever goes beyond it is refused before anything is played.
 */
import { createHash } from 'node:crypto';
import { parse } from 'yaml';
import { deepEqual } from '../src/engine/index.ts';
import { keptName, type KeptKind } from '../src/simulators/kept-files.ts';
import { ODDS_SAMPLES, oddsSampleName } from '../src/simulators/odds-sample/odds-sample-files.ts';
import { changesIn, nameOfPlace, valueText, withoutValue } from '../src/simulators/variants/values.ts';
import type { Variant } from '../src/simulators/variants/variant.ts';
import type { PassOfRuns } from '../src/simulators/runs/run.ts';
import { durationText, several } from '../src/web/autopilot-runs/run-lines.ts';
import { localDay } from '../src/web/campaign-name.ts';
import { CATEGORIES, LEARNED, categoriesOf, type Category } from './balance-categories.ts';
import type { Work } from './journal.ts';
import { keptIds, keptIn } from './kept-files.ts';
import { TIERS, type Target, type TargetId, type Tier } from './targets.ts';
import { LIMITED, LIMITED_KINDS, type LimitedKind } from './tier-plays.ts';

/** BALANCE, Permission levels. */
export const LEVELS = ['Fixed', 'Comment', 'Try out', 'Change'] as const;
/** From this one on, a Variant of the category may be played. */
const TRY_OUT = 2;

/** BALANCE, Balancing request: what the Game designer has approved, once for each Balance pass. */
interface PassRequest {
  /** Which Balance pass it is, counted from the first; a further lap has that of the lap before. */
  readonly number?: number;
  /** The question, and the words with which the Game designer approved the request. */
  readonly why: string;
  readonly approved: string;
  /** The Permission level of each Balance category; one that is not named is at 0. */
  readonly levels: Readonly<Partial<Record<Category, number>>>;
  /** How many Variants are tried at most, how many runs of each kind are played, and for how many minutes. */
  readonly variants: number;
  readonly runs: Readonly<Record<LimitedKind, number>>;
  readonly minutes: number;
  /** An ISO time after which nothing is played any more. */
  readonly until?: string;
}

/** What a command played for a step. */
export interface Played {
  /** E.g. "3. The first 150 Turns, the small sample, with cheaper-rifles". */
  readonly what: string;
  /** The names of what it kept, e.g. "k3f9". */
  readonly kept: readonly string[];
  /** An ISO time, and how long it went on, in milliseconds. */
  readonly began: string;
  readonly took: number;
  /** Whether it ended as it should have. */
  readonly isDone: boolean;
  readonly work: readonly Work[];
  /** Whether it played nothing, but found numbers in what was played before. */
  readonly findsNumbers?: true;
}

/** A Balance target as it was measured in a step, for a reader. */
export interface ToldTarget {
  readonly id: TargetId;
  readonly target: string;
  readonly measured: string;
  readonly verdict: string;
  readonly by: string;
  /** The Game build that played it; absent in what was kept before 2026-12-30. */
  readonly gameBuild?: string;
  /** What the Campaign estimator says of it, where it does. */
  readonly estimated?: string;
}

/** BPASS, Three gates for a Variant. */
type GateName = 'estimate' | 'small' | 'full';
export const GATES: Readonly<Record<GateName, string>> = {
  estimate: 'The estimate',
  small: 'The small sample',
  full: 'The full sample',
};

/** What came of a gate: whether the Variant brings the game closer to its Balance target, and in words. */
export interface GateDone {
  readonly gate: GateName;
  readonly nearer: 'closer' | 'farther' | 'open';
  readonly says: string;
}

/** How many Combats end in a minute with one thread, and with all of them. */
interface Speed {
  readonly alone: number;
  readonly together: number;
  readonly threads: number;
}

type StepKind = 'trial' | 'measure' | 'try' | 'learn' | 'confirm' | 'wait';

export interface PassStep {
  readonly kind: StepKind;
  /** An ISO time, and how long it went on, in milliseconds; so far, where it still does. */
  readonly began: string;
  readonly took: number;
  /** Whether it still goes on, or was cut short, e.g. since the computer was turned off. */
  readonly state: 'on' | 'done' | 'cutShort';
  /** What was foretold of it; for one in which the Game designer is waited for, why. */
  readonly expected?: string;
  readonly variant?: Variant;
  /** What it is laid beside; absent for the game as it is. */
  readonly beside?: Variant;
  /** The Balance target to which it is to bring the game closer. */
  readonly aim?: TargetId;
  readonly plays: readonly Played[];
  readonly told: readonly ToldTarget[];
  readonly gates: readonly GateDone[];
  readonly speed?: Speed;
  /** What came of a Variant, and why. */
  readonly verdict?: 'kept' | 'dropped' | 'confirmed' | 'not confirmed';
  readonly because?: string;
}

export interface BalancePass {
  readonly head: {
    readonly id: string;
    /** An ISO time. */
    readonly begun: string;
    readonly gameBuild: string;
    readonly by: string;
    readonly request: PassRequest;
    /** That of every Campaign, so that a Variant meets the same luck as the game. */
    readonly seed: string;
    /** The exam as it was at the beginning: the Balance targets, and a digest of the fights to test by of each Odds sample. */
    readonly targets: Readonly<Record<string, Target>>;
    readonly tests: Readonly<Record<string, string>>;
    readonly ended: string | null;
  };
  readonly steps: readonly PassStep[];
}

export const BALANCE_PASSES: KeptKind<BalancePass> = {
  what: 'Balance pass',
  madeBy: 'npm run balance:pass -- begin <request>',
  folder: 'balance_passes',
  file: 'balance-pass',
  letter: 'b',
  format: 1,
  lists: ['steps'],
};

/** What of a Balance pass some Autopilot runs are: a Balance tier, and e.g. "the full sample" of it. */
export interface PartPlayed {
  readonly tier: Tier;
  readonly size: string;
}

/** BPASS, Balance pass loop: the step in which each Balance tier is played. */
const STEP_OF: Readonly<Record<Tier, number>> = { limits: 4, 1: 5, 2: 5, 3: 6, 4: 6 };

/** ASIM, Recordings: what the launches of a Balance pass say of it. */
export const passOfRuns = (
  { head: { id, begun, request } }: Pick<BalancePass, 'head'>,
  { tier, size }: PartPlayed,
): PassOfRuns => ({
  name: keptName(BALANCE_PASSES, id),
  number: request.number ?? 1,
  date: localDay(new Date(begun)),
  step: STEP_OF[tier],
  part: `${TIERS[tier].replace(/^\d\. /, '')}, ${size}`,
});

/* The Balancing request */

const isRecord = (given: unknown): given is Readonly<Record<string, unknown>> =>
  typeof given === 'object' && given !== null && !Array.isArray(given);

const nameInFile = (kind: LimitedKind): string =>
  kind.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

function recordOf(given: unknown, what: string, known: readonly string[]): Readonly<Record<string, unknown>> {
  if (!isRecord(given)) {
    throw new Error(`${what} holds ${known.join(', ')}.`);
  }
  const unknown = Object.keys(given).find((name) => !known.includes(name));
  if (unknown !== undefined) {
    throw new Error(`${what} has no ${unknown}. It has ${known.join(', ')}.`);
  }
  return given;
}

function countOf(given: unknown, what: string, most = Infinity): number {
  if (typeof given !== 'number' || !Number.isInteger(given) || given < 0 || given > most) {
    throw new Error(
      `${what} is a whole number from 0 ${most === Infinity ? 'on' : `to ${most}`}, not ${JSON.stringify(given)}.`,
    );
  }
  return given;
}

/**
 * The Balancing request that the text of a file holds, as YAML; it fails with what is wrong with it. E.g.:
 *
 *     why: Whether cheaper Armor brings Agents to wear some
 *     approved: "yes, go ahead"
 *     levels: { prices: 2, equipment: 1 }
 *     variants: 4
 *     runs: { fought_campaigns: 60, settled_campaigns: 1000 }
 *     minutes: 180
 *
 * A further lap of a Balance pass that is still open also says which one that is, e.g. `number: 2`.
 */
export function requestInText(text: string): PassRequest {
  const { number, why, approved, levels, variants, runs, minutes, until } = recordOf(
    parse(text),
    'A Balancing request',
    ['number', 'why', 'approved', 'levels', 'variants', 'runs', 'minutes', 'until'],
  );
  if (typeof why !== 'string' || why.trim() === '') {
    throw new Error('A Balancing request says in why what the Game designer will know afterwards.');
  }
  if (typeof approved !== 'string' || approved.trim() === '') {
    throw new Error(
      'A Balancing request holds in approved the words with which the Game designer approved it.',
    );
  }
  const categories = Object.keys(CATEGORIES) as readonly Category[];
  const givenLevels = recordOf(levels ?? {}, 'levels', categories);
  const givenRuns = recordOf(runs ?? {}, 'runs', LIMITED_KINDS.map(nameInFile));
  if (until !== undefined && (typeof until !== 'string' || Number.isNaN(Date.parse(until)))) {
    throw new Error(`until is a time like 2027-01-31T18:00-08:00, not ${JSON.stringify(until)}.`);
  }
  return {
    ...(number === undefined ? {} : { number: countOf(number, 'number') }),
    why: why.trim(),
    approved: approved.trim(),
    levels: Object.fromEntries(
      Object.entries(givenLevels).map(([name, level]) => [name, countOf(level, name, LEVELS.length - 1)]),
    ),
    variants: countOf(variants ?? 0, 'variants'),
    runs: Object.fromEntries(
      LIMITED_KINDS.map((kind) => [kind, countOf(givenRuns[nameInFile(kind)] ?? 0, nameInFile(kind))]),
    ) as Record<LimitedKind, number>,
    minutes: countOf(minutes, 'minutes'),
    ...(until === undefined ? {} : { until: new Date(until).toISOString() }),
  };
}

/* What is refused */

/**
 * Why a Variant may not be tried, a line for each reason; none where it may. `wasFoughtWith` tells whether an Odds sample,
 * by its name, was fought with the values that are given.
 */
export function refusalsOf(
  variant: Variant,
  { levels }: Pick<PassRequest, 'levels'>,
  wasFoughtWith: (sample: string, values: Variant['values']) => boolean,
): readonly string[] {
  if (variant.cheats !== undefined) {
    return ['It has a Cheat, and the Balance targets hold for the game without one.'];
  }
  const changes = changesIn(variant.values);
  if (changes.length === 0) {
    return ['It changes nothing.'];
  }
  const notLearned = LEARNED.reduce(
    (values, group) => withoutValue(values, { group, path: [] }),
    variant.values,
  );
  return changes.flatMap((change): readonly string[] => {
    const text = `${nameOfPlace(change)}: ${valueText(change.value)} in place of ${valueText(change.was)}`;
    if (LEARNED.includes(change.group)) {
      const sample = variant.values[change.group]?.['learned_from'];
      return typeof sample === 'string' && wasFoughtWith(sample, notLearned)
        ? []
        : [
            `${text}. Nobody chooses the numbers of ${change.group}: npm run odds:fit finds them, and learned_from has to name an Odds sample that was fought with the other values of this Variant.`,
          ];
    }
    return categoriesOf(change).flatMap((category) => {
      if (category === null || category === undefined) {
        return [
          `${text}. It belongs to no Balance category, so the Game designer has to say where it belongs.`,
        ];
      }
      const level = levels[category] ?? 0;
      return level >= TRY_OUT
        ? []
        : [`${text}. ${CATEGORIES[category]}: the Permission level is ${level}, ${LEVELS[level]}.`];
    });
  });
}

/** What has to be known of a Variant that may be tried: that nobody will know which of several kinds of changes helped. */
export function warningOf(variant: Variant): string | null {
  const categories = new Set(
    changesIn(variant.values)
      .filter(({ group }) => !LEARNED.includes(group))
      .flatMap(categoriesOf)
      .filter((each) => typeof each === 'string'),
  );
  return categories.size < 2
    ? null
    : `It changes ${several(categories.size, 'Balance category', 'Balance categories')} at once, so nobody will know which of them has helped: ${[...categories].map((each) => CATEGORIES[each]).join(', ')}.`;
}

/** The fights to test by of every Odds sample of the folder, each as a digest by the name of the sample. */
export const testsIn = (folder: string): BalancePass['head']['tests'] =>
  Object.fromEntries(
    keptIds(folder, ODDS_SAMPLES).flatMap((id) => {
      const tests = keptIn(folder, ODDS_SAMPLES, id)?.fights.filter(
        ({ part, combat }) => part === 'test' && combat !== null,
      );
      return tests === undefined
        ? []
        : [[oddsSampleName(id), createHash('sha256').update(JSON.stringify(tests)).digest('hex')]];
    }),
  );

/** What of the exam is otherwise than at the beginning of a Balance pass, a line each. */
export const examChanges = (
  { head }: Pick<BalancePass, 'head'>,
  now: Pick<BalancePass['head'], 'targets' | 'tests'>,
): readonly string[] => [
  ...Object.keys({ ...head.targets, ...now.targets })
    .filter((name) => !deepEqual(head.targets[name], now.targets[name]))
    .map(
      (name) =>
        `The Balance target ${name} is another one than at the beginning. Only the Game designer sets one.`,
    ),
  ...Object.keys(head.tests)
    .filter((name) => head.tests[name] !== now.tests[name])
    .map((name) => `The Tactical combats of ${name} to test by are no longer those of the beginning.`),
];

/* What was used of what was approved */

export const workOf = ({ steps }: Pick<BalancePass, 'steps'>): readonly Work[] =>
  steps.flatMap(({ plays }) => plays.flatMap(({ work }) => work));

/** How many runs of a kind there were so far. */
export const usedRuns = (pass: Pick<BalancePass, 'steps'>, kind: LimitedKind): number =>
  workOf(pass).reduce((sum, work) => sum + (work.kind === kind ? work.jobs : 0), 0);

/** How long was played so far, in milliseconds. */
export const usedTime = ({ steps }: Pick<BalancePass, 'steps'>): number =>
  steps.reduce((sum, { plays }) => sum + plays.reduce((all, { took }) => all + took, 0), 0);

/** The Variants that were tried so far, each once. */
export function triedIn({ steps }: Pick<BalancePass, 'steps'>): readonly Variant[] {
  const tried: Variant[] = [];
  for (const { kind, variant } of steps) {
    if (
      kind === 'try' &&
      variant !== undefined &&
      !tried.some(({ values }) => deepEqual(values, variant.values))
    ) {
      tried.push(variant);
    }
  }
  return tried;
}

/** How long may still be played at `now`, in milliseconds. */
export const timeLeft = (pass: BalancePass, now: number): number => {
  const { minutes, until } = pass.head.request;
  return Math.min(
    minutes * 60_000 - usedTime(pass),
    until === undefined ? Infinity : Date.parse(until) - now,
  );
};

/** Why some runs may not be played, a line for each reason; none where they may. */
export function beyondApproval(
  pass: BalancePass,
  needs: Readonly<Partial<Record<LimitedKind, number>>>,
  now: number,
): readonly string[] {
  const { runs } = pass.head.request;
  const left = timeLeft(pass, now);
  return [
    ...LIMITED_KINDS.flatMap((kind) => {
      const [need, used] = [needs[kind] ?? 0, usedRuns(pass, kind)];
      return need === 0 || used + need <= runs[kind]
        ? []
        : [
            `${LIMITED[kind]}: ${need} are needed, and ${Math.max(0, runs[kind] - used)} of ${runs[kind]} are left.`,
          ];
    }),
    ...(left < 60_000
      ? [
          `The time is up: ${durationText(usedTime(pass))} were played of ${several(pass.head.request.minutes, 'minute')}.`,
        ]
      : []),
  ];
}

/** BPASS, When the agent stops: after so many Variants in a row that have not helped. */
const MOST_IN_VAIN = 3;

/** Why no other Variant may be tried, a line for each reason; none where one may. */
export function reasonsToStop(pass: BalancePass, variant: Variant): readonly string[] {
  const tries = pass.steps.filter(({ kind, verdict }) => kind === 'try' && verdict !== undefined);
  const lastKept = tries.findLastIndex(({ verdict }) => verdict === 'kept');
  const inVain = tries.length - 1 - lastKept;
  const tried = triedIn(pass);
  const { variants } = pass.head.request;
  return [
    ...(inVain >= MOST_IN_VAIN
      ? [`${several(inVain, 'Variant')} in a row have not helped, so it is time to stop and to report.`]
      : []),
    ...(tried.length >= variants && !tried.some(({ values }) => deepEqual(values, variant.values))
      ? [`${several(variants, 'Variant')} may be tried, and ${tried.length} were.`]
      : []),
  ];
}
