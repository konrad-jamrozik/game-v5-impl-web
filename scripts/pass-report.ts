/**
 * BPASS, The report: what a Balance pass has found so far, what was tried in it, and where the time went, like the output of
 * a profiler. All of it comes from what the commands wrote down while they played, so whoever works on the Balance pass
 * need not remember or guess anything.
 */
import { keptName } from '../src/simulators/kept-files.ts';
import type { ResultBasis } from '../src/simulators/result-basis.ts';
import { durationText, several, shareText } from '../src/web/autopilot-runs/run-lines.ts';
import { groupDigits } from '../src/web/format.ts';
import { CATEGORIES } from './balance-categories.ts';
import type { Processor, Work, WorkKind } from './journal.ts';
import {
  BALANCE_PASSES,
  GATES,
  LEVELS,
  triedIn,
  usedRuns,
  usedTime,
  workOf,
  type BalancePass,
  type PassStep,
} from './pass.ts';
import { basesOfTargets, basisLines, basisOfEstimate, basisOfTarget } from './target-basis.ts';
import { TIERS, targetOf, type TargetId } from './targets.ts';
import { columns, indented } from './text-columns.ts';
import { LIMITED, LIMITED_KINDS } from './tier-plays.ts';

const sumOf = <T>(all: readonly T[], of: (each: T) => number): number =>
  all.reduce((sum, each) => sum + of(each), 0);

const WORK: Readonly<Record<WorkKind, string>> = {
  ...LIMITED,
  foughtAgain: 'Kept Tactical combats that were fought again',
};
const WORK_KINDS = Object.keys(WORK) as readonly WorkKind[];

/** Where the time of a Balance pass went, in milliseconds. Every moment counts once. */
interface TimeSpent {
  readonly whole: number;
  readonly playing: Readonly<Record<WorkKind, number>>;
  readonly findingNumbers: number;
  /** What the commands did beside that, e.g. reading and comparing. */
  readonly beside: number;
  readonly failed: number;
  /** Between the steps. */
  readonly agent: number;
  readonly waiting: number;
}

export function timeSpent({ head, steps }: Pick<BalancePass, 'head' | 'steps'>, now: number): TimeSpent {
  const whole = (head.ended === null ? now : Date.parse(head.ended)) - Date.parse(head.begun);
  const waits = steps.filter(({ kind }) => kind === 'wait');
  const others = steps.filter(({ kind }) => kind !== 'wait');
  const plays = others.flatMap((step) => step.plays);
  const done = plays.filter(({ isDone }) => isDone);
  const playing = Object.fromEntries(
    WORK_KINDS.map((kind) => [
      kind,
      sumOf(done, ({ work }) =>
        sumOf(
          work.filter((each) => each.kind === kind),
          ({ took }) => took,
        ),
      ),
    ]),
  ) as Record<WorkKind, number>;
  const findingNumbers = sumOf(
    done.filter(({ findsNumbers }) => findsNumbers),
    ({ took, work }) => took - sumOf(work, (each) => each.took),
  );
  // What a step was at when it was cut short has written nothing down.
  const cutShort = others.filter(({ state }) => state === 'cutShort');
  const failed =
    sumOf(
      plays.filter(({ isDone }) => !isDone),
      ({ took }) => took,
    ) + sumOf(cutShort, (step) => step.took - sumOf(step.plays, ({ took }) => took));
  const inSteps = sumOf(others, ({ took }) => took);
  const waiting = sumOf(waits, ({ took }) => took);
  return {
    whole,
    playing,
    findingNumbers,
    beside: inSteps - sumOf(Object.values(playing), (took) => took) - findingNumbers - failed,
    failed,
    agent: whole - inSteps - waiting,
    waiting,
  };
}

/* What was approved */

function approvalLines(pass: BalancePass): readonly string[] {
  const { request } = pass.head;
  const open = Object.entries(CATEGORIES).flatMap(([category, name]) => {
    const level = request.levels[category as keyof typeof CATEGORIES] ?? 0;
    return level === 0 ? [] : [`${name} ${level} (${LEVELS[level]})`];
  });
  return [
    `Approved: "${request.approved}"`,
    `Permission levels: ${open.length === 0 ? 'everything is Fixed' : `${open.join(', ')}; the others are Fixed`}`,
    ...columns(
      [
        ['Used of what was approved', '', ''],
        ...LIMITED_KINDS.map((kind) => [
          LIMITED[kind],
          groupDigits(usedRuns(pass, kind)),
          `of ${groupDigits(request.runs[kind])}`,
        ]),
        ['Variants', groupDigits(triedIn(pass).length), `of ${groupDigits(request.variants)}`],
        ['Time played', durationText(usedTime(pass)), `of ${several(request.minutes, 'minute')}`],
      ],
      [1],
    ),
  ];
}

/* The Balance targets */

/** The steps that measured the game as it is: the first one, and the last. */
function targetLines({ steps }: BalancePass): readonly string[] {
  const measured = steps.filter(({ kind, told }) => kind === 'measure' && told.length > 0);
  const [first, last] = [measured[0], measured.at(-1)];
  if (first === undefined || last === undefined) {
    return ['Not measured yet.'];
  }
  const isTwice = first !== last;
  const table = columns([
    [
      'Balance tier',
      'What is measured',
      'Target',
      ...(isTwice ? ['At first', ''] : []),
      isTwice ? 'At last' : 'Measured',
      '',
      'By an estimate',
      'By',
    ],
    ...last.told.map(({ id, target, measured: value, verdict, by, estimated }) => {
      const before = first.told.find((each) => each.id === id);
      return [
        TIERS[targetOf(id).tier],
        targetOf(id).what,
        target,
        ...(isTwice ? [before?.measured ?? '–', before?.verdict ?? ''] : []),
        value,
        verdict,
        estimated ?? '–',
        by,
      ];
    }),
  ]);
  const measuredAt = (when: string, { told }: PassStep): readonly ResultBasis[] =>
    basesOfTargets(told, {}).map((basis) => ({ ...basis, part: `${when}${basis.part}` }));
  return [
    ...table,
    '',
    ...basisLines([
      ...(isTwice ? measuredAt('At first, ', first) : []),
      ...measuredAt(isTwice ? 'At last, ' : '', last),
      ...(last.told.some(({ estimated }) => estimated !== undefined)
        ? [basisOfEstimate('By an estimate', undefined)]
        : []),
    ]),
  ];
}

/* What was tried */

/** On what each gate of a Variant rests, whose Balance target is `aim`. */
const gateBases = ({ gates, told, variant, beside }: PassStep, aim: TargetId): readonly ResultBasis[] =>
  gates.map(({ gate }, at) => {
    const measured = at === gates.length - 1 ? told.find(({ id }) => id === aim) : undefined;
    const basis =
      gate === 'estimate'
        ? basisOfEstimate('', variant)
        : basisOfTarget(measured ?? { id: aim }, { variant, size: gate });
    const [played, ...rest] = basis.values;
    return {
      ...basis,
      part: GATES[gate],
      values: [played, ...rest, `beside ${beside?.name ?? 'the Baseline'}`],
    };
  });

function triedLines({ steps }: BalancePass): readonly string[] {
  const tries = steps.filter(({ kind }) => kind === 'try' || kind === 'confirm');
  if (tries.length === 0) {
    return ['No Variant was tried.'];
  }
  const dropped = sumOf(
    tries.filter(({ verdict }) => verdict === 'dropped'),
    ({ took }) => took,
  );
  return [
    ...tries.flatMap((step) => {
      const { kind, variant, beside, aim, gates, verdict, because, took, state } = step;
      return [
        `${variant?.name ?? ''}${kind === 'confirm' ? ', once more with other seeds' : ''}: ${verdict ?? (state === 'on' ? 'not over yet' : 'cut short')}, ${durationText(took)}`,
        ...indented([
          `For: ${aim === undefined ? '' : targetOf(aim).what}, beside ${beside?.name ?? 'the game as it is'}`,
          ...gates.map(({ gate, nearer, says }) => `${GATES[gate]}: ${nearer}. ${says}`),
          ...(because === undefined ? [] : [because]),
          ...(aim === undefined ? [] : basisLines(gateBases(step, aim))),
        ]),
      ];
    }),
    `Time for Variants that were dropped: ${durationText(dropped)}`,
  ];
}

/** Where an estimate, or a small sample, said the opposite of the full one, with the time that was lost by it. */
function misledLines({ steps }: BalancePass): readonly string[] {
  return steps.flatMap(({ variant, gates, took }) => {
    const full = gates.find(({ gate }) => gate === 'full');
    return gates.flatMap(({ gate, nearer }) =>
      full === undefined ||
      gate === 'full' ||
      nearer === 'open' ||
      full.nearer === 'open' ||
      nearer === full.nearer
        ? []
        : [
            `${GATES[gate]} said ${nearer} of ${variant?.name ?? ''}, and the full sample said ${full.nearer}: ${durationText(took)}`,
          ],
    );
  });
}

const foretoldLines = ({ steps }: BalancePass): readonly string[] =>
  steps.flatMap(({ kind, expected, variant, told, verdict, because }) =>
    expected === undefined || kind === 'wait'
      ? []
      : [
          `${variant === undefined ? 'The game as it is' : variant.name}. Foretold: ${expected}`,
          ...indented([
            ...told
              .filter(({ by }) => by !== '')
              .map(({ id, measured, verdict: is }) => `${targetOf(id).what}: ${measured}, ${is}`),
            ...(verdict === undefined ? [] : [`${verdict}: ${because ?? ''}`]),
          ]),
        ],
  );

/* Where the time went */

function timeLines(spent: TimeSpent): readonly string[] {
  const parts: readonly (readonly [string, number])[] = [
    ...WORK_KINDS.map((kind) => [WORK[kind], spent.playing[kind]] as const),
    ['Finding numbers in Combats', spent.findingNumbers],
    ['What the commands did beside that, e.g. reading and comparing', spent.beside],
    ['Runs that failed or were cut short', spent.failed],
    ["The agent's own work, between the steps", spent.agent],
    ['Waiting for the Game designer', spent.waiting],
  ];
  return columns(
    [
      ['Since it was begun', durationText(spent.whole), ''],
      ...parts
        .filter(([, took]) => took > 0)
        .map(([name, took]) => [name, durationText(took), shareText(took / spent.whole)]),
    ],
    [1, 2],
  );
}

/** What the threads did, all of a kind together. */
interface AtWork {
  readonly kind: WorkKind;
  readonly jobs: number;
  readonly took: number;
  readonly threads: number;
  /** How many threads worked on average, and for how long all of them would have stood idle at the ends. */
  readonly working: number;
  readonly idle: number;
  /** How many threads the other programs left free, and how many were really got; "–" where nobody wrote it down. */
  readonly free: string;
  readonly got: string;
}

/** What the other programs left free, and what the commands got, over all runs that wrote it down. */
function processorOf(work: readonly Work[]): { readonly free: string; readonly got: string } {
  const known = work.flatMap(({ processor, took }) => (processor === undefined ? [] : [{ processor, took }]));
  const took = sumOf(known, (each) => each.took);
  const average = (value: (processor: Processor) => number): string =>
    took === 0 ? '–' : (sumOf(known, (each) => value(each.processor) * each.took) / took).toFixed(1);
  return { free: average(({ free }) => free), got: average(({ got }) => got) };
}

const atWork = (work: readonly Work[]): readonly AtWork[] =>
  WORK_KINDS.flatMap((kind) => {
    const own = work.filter((each) => each.kind === kind);
    const took = sumOf(own, (each) => each.took);
    return took === 0
      ? []
      : [
          {
            kind,
            took,
            jobs: sumOf(own, ({ jobs }) => jobs),
            threads: Math.max(...own.map(({ threads }) => threads)),
            working: sumOf(own, ({ busy }) => busy) / took,
            ...processorOf(own),
            idle: sumOf(own, ({ idle, threads }) => idle / threads),
          },
        ];
  });

/** How many threads there are at all, so that a reader sees what was not even asked for. */
function computerLines(work: readonly Work[]): readonly string[] {
  const processor = work.findLast((each) => each.processor !== undefined)?.processor;
  return processor === undefined
    ? []
    : [
        `The computer has ${several(processor.has, 'thread')}, and a command may ask for ${processor.allowed} of them. All numbers of threads are averages.`,
        'It asks for no more than 12 where it fights, since more fights at once wait for the same memory.',
      ];
}

function processorLines(pass: BalancePass): readonly string[] {
  const speed = pass.steps.findLast((step) => step.speed !== undefined)?.speed;
  const worked = atWork(workOf(pass));
  if (worked.length === 0) {
    return [];
  }
  return [
    ...columns(
      [
        [
          '',
          'How many',
          'In a minute',
          'Threads asked for',
          'Free',
          'With a job',
          'Really got',
          'Idle at the ends',
        ],
        ...worked.map(({ kind, jobs, took, threads, free, working, got, idle }) => [
          WORK[kind],
          groupDigits(jobs),
          ((60_000 * jobs) / took).toFixed(1),
          String(threads),
          free,
          working.toFixed(1),
          got,
          durationText(idle),
        ]),
      ],
      [1, 2, 3, 4, 5, 6, 7],
    ),
    ...computerLines(workOf(pass)),
    speed === undefined
      ? 'How much it helps to work side by side was not tried: npm run balance:pass -- trial.'
      : `Side by side: ${speed.together.toFixed(1)} Tactical combats in a minute with ${several(speed.threads, 'thread')}, and ${speed.alone.toFixed(1)} with one, so ${(speed.together / speed.alone).toFixed(1)} times as many.`,
  ];
}

const SLOWEST = 10;
const slowestLines = (pass: BalancePass): readonly string[] =>
  columns(
    workOf(pass)
      .flatMap(({ slowest }) => slowest)
      .sort((a, b) => b.took - a.took)
      .slice(0, SLOWEST)
      .map(({ name, took }) => [name, durationText(took)]),
    [1],
  );

/* What should change next time */

const MOST_SUGGESTED = 3;
const WORTH_IT = 60_000;

/** What would have saved the most time, each with how much. */
function savings(
  pass: BalancePass,
  now: number,
): readonly { readonly what: string; readonly saved: number }[] {
  const spent = timeSpent(pass, now);
  /** What a Variant took once a cheaper gate had been passed that might have stopped it. */
  const late = (step: PassStep): number =>
    step.verdict === 'dropped' && step.gates.some(({ gate }) => gate === 'full')
      ? sumOf(step.plays, ({ took }) => took)
      : 0;
  const all = [
    {
      what: 'Drop bad Variants before the full sample, e.g. by a larger small one',
      saved: sumOf(pass.steps, late),
    },
    {
      what: 'Begin with the Combats that take longest, so that no thread waits for the last one',
      saved: sumOf(atWork(workOf(pass)), ({ idle }) => idle),
    },
    { what: 'Find out why runs failed or were cut short', saved: spent.failed },
    { what: 'Ask the Game designer everything at once, before the first run', saved: spent.waiting },
    { what: "Leave more of the agent's own work to a command", saved: spent.agent },
  ];
  return all
    .filter(({ saved }) => saved >= WORTH_IT)
    .sort((a, b) => b.saved - a.saved)
    .slice(0, MOST_SUGGESTED);
}

const timeText = (time: string): string =>
  new Date(time).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

/** All of the report, for a reader. */
export function reportLines(pass: BalancePass, now: number): readonly string[] {
  const { head, steps } = pass;
  const [last] = steps.slice(-1);
  const section = (title: string, lines: readonly string[]): readonly string[] =>
    lines.length === 0 ? [] : ['', title, ...indented(lines)];
  return [
    `${keptName(BALANCE_PASSES, head.id)}, a Balance pass that ${head.by} began on ${timeText(head.begun)} with the Game build ${head.gameBuild}${head.ended === null ? '' : `, over since ${timeText(head.ended)}`}`,
    head.request.why,
    ...(last?.state === 'on' ? [`Still at it: ${last.kind}, for ${durationText(last.took)} so far`] : []),
    ...section('What was approved', approvalLines(pass)),
    ...section('The Balance targets with the game as it is', targetLines(pass)),
    ...section('What was tried', triedLines(pass)),
    ...section('What misled', misledLines(pass)),
    ...section('What was foretold, and what came out', foretoldLines(pass)),
    ...section('Where the time went', timeLines(timeSpent(pass, now))),
    ...section('How hard the processor worked', processorLines(pass)),
    ...section('What took longest', slowestLines(pass)),
    ...section(
      'What would have saved the most time',
      savings(pass, now).map(({ what, saved }) => `${what}: ${durationText(saved)}`),
    ),
  ];
}
