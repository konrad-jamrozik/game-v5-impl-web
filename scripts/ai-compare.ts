/**
 * TAITEST, Working on the Tactical AI: plays the Tactical AI tests with several variants of the Tactical AI side by side, on
 * more seeds than a Test run, and shows how likely each variant passes a Test run, so that an improvement can be told from
 * luck. It judges nothing: `npm run ai:test` alone does.
 *
 * Usage: npm run ai:compare -- --mode simultaneous [options] [<variant> ...]
 *
 * A variant is `plain`, i.e. the Tactical AI as it is, or the values that it has instead, separated by spaces, e.g.
 * `"weigh.way=0.3 forecast.tail=400"`; `tried-values.ts` says which there are. Without any, `plain` alone is played.
 *
 * - `--seeds 1-200`: the seeds; 1 to 60 without it. About 60 show at a glance what is wrong; it takes 200 to tell an
 *   improvement from luck, since something that goes wrong 13 times in one lot of 200 fights and 21 times in another may
 *   well be as frequent in both.
 * - `--tiers 1-4`: only these Test tiers, where 6 stands for the Normal maps; `--only <ids>`: only these tests, with commas.
 * - `--with <value>`: a value that every variant has, e.g. `--with strain.suppressionFade=70`; may be given several times.
 * - `--code <folder>`: also plays the first variant by the code in another folder, e.g. a Git worktree of an earlier commit,
 *   or a copy of `src`, `scripts` and `content` made before a change; may be given several times.
 * - `--full`: shows every line of the pass conditions rather than only those that do not hold for sure.
 * - `--threads 12`: how many fights are played at once, where 12 is about the best.
 *
 * As in a Test run, no variant goes on to a Test tier before it has passed each one before on the seeds of a Test run. So a
 * variant that fails a small fight is not looked at in a large one, whatever is asked for.
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { COMBAT_MODES, COMBAT_MODE_NAMES, type CombatMode } from '../src/engine/index.ts';
import { SUITE_STEPS, TEST_SEEDS, type SuiteTest } from '../src/web/tactics/tactical-ai-tests.ts';
import { verdictOf, type TestResult } from '../src/web/tactics/test-fights.ts';
import type { TestJob } from './ai-test-fight.ts';
import { FIGHT_THREADS, openThreads, type Threads } from './side-by-side.ts';
import { triedValueOf, type TriedValue } from './tried-values.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    mode: { type: 'string', default: 'turnBased' },
    seeds: { type: 'string', default: '1-60' },
    tiers: { type: 'string' },
    only: { type: 'string' },
    with: { type: 'string', multiple: true, default: [] },
    code: { type: 'string', multiple: true, default: [] },
    full: { type: 'boolean', default: false },
    threads: { type: 'string', default: String(FIGHT_THREADS) },
  },
});

/** The whole numbers from one to another, e.g. of `3-7`, or the one of `3`. */
function rangeOf(text: string): readonly number[] {
  const [, first, last] = /^(\d+)(?:-(\d+))?$/.exec(text) ?? [];
  if (first === undefined) {
    throw new Error(`${text} is not of the form 1-200.`);
  }
  const from = Number(first);
  return Array.from({ length: Number(last ?? first) - from + 1 }, (_, place) => from + place);
}

const mode = COMBAT_MODES.find((each) => each === values.mode) as CombatMode;
if (mode === undefined) {
  throw new Error(`There is no Combat mode ${values.mode}; name one of ${COMBAT_MODES.join(', ')}.`);
}
const seeds = rangeOf(values.seeds).map(String);
const tiers = values.tiers === undefined ? null : rangeOf(values.tiers);
const only = values.only?.split(',') ?? null;
const unknown = only?.find((id) => !SUITE_STEPS.some(({ tests }) => tests.some((test) => test.id === id)));
if (unknown !== undefined) {
  throw new Error(`There is no test or Normal map ${unknown}.`);
}
const isWanted = (step: number, { id }: SuiteTest): boolean =>
  (tiers === null || tiers.includes(step + 1)) && (only === null || only.includes(id));

/** One column of the table: a variant played by the code in a folder. */
interface Column {
  readonly name: string;
  readonly folder: string;
  readonly tried: readonly TriedValue[];
}

const HERE = resolve(import.meta.dirname, '..');
const always = values.with.map(triedValueOf);
const variants = positionals.length === 0 ? ['plain'] : positionals;
const triedOf = (variant: string): TriedValue[] => [
  ...always,
  ...(variant === 'plain' ? [] : variant.split(/\s+/).map(triedValueOf)),
];
const columns: readonly Column[] = [
  ...variants.map((variant) => ({ name: variant, folder: HERE, tried: triedOf(variant) })),
  ...values.code.map((folder) => ({
    name: `${variants[0]}, by ${folder}`,
    folder: resolve(folder),
    tried: triedOf(variants[0] as string),
  })),
];
const opened = new Map<string, Threads<TestResult>>();
function threadsOf(folder: string): Threads<TestResult> {
  let threads = opened.get(folder);
  if (threads === undefined) {
    threads = openThreads<TestResult>(
      pathToFileURL(resolve(folder, 'scripts/ai-test-fight.ts')),
      Math.min(availableParallelism(), Number(values.threads)),
    );
    opened.set(folder, threads);
  }
  return threads;
}

/** How one line of a pass condition does over many fights, and how likely it holds in a Test run. */
interface LineChance {
  readonly text: string;
  readonly found: string;
  readonly chance: number;
}

/** How many Test runs are drawn from the fights that were played to tell how likely one passes. */
const DRAWS = 400;

/**
 * How likely a test is passed in a Test run, and each line of its pass condition: in how many of many lots of fights, each as
 * many as a Test run plays and drawn by chance from all that were played.
 */
function chancesOf(
  test: SuiteTest,
  results: readonly TestResult[],
): { readonly all: number; readonly lines: readonly LineChance[] } {
  const linesOf = (some: readonly TestResult[]) => {
    const { expectations, nonsense } = verdictOf(test, mode, some);
    return [...expectations, ...nonsense];
  };
  let state = 1;
  const draw = (): TestResult => {
    // A linear congruential generator is random enough for this, and the same in every run.
    state = (state * 48_271) % 2_147_483_647;
    return results[state % results.length] as TestResult;
  };
  const whole = linesOf(results);
  const passes = whole.map(() => 0);
  let all = 0;
  for (let lot = 0; lot < DRAWS; lot += 1) {
    const lines = linesOf(TEST_SEEDS.map(draw));
    lines.forEach((line, place) => (passes[place] = (passes[place] as number) + (line.passes ? 1 : 0)));
    all += lines.every((line) => line.passes) ? 1 : 0;
  }
  return {
    all: all / DRAWS,
    lines: whole.map((line, place) => {
      const rate =
        /^(?:held in )?(\d+) (?:of|times)/.exec(line.found)?.[1] ?? (line.found === 'once' ? '1' : null);
      const share = /^at \d+% of/.test(line.found);
      return {
        text: `${line.condition}${line.condition.includes(line.text) ? '' : `: ${line.text}`}`,
        found: share
          ? (/^at (\d+%)/.exec(line.found)?.[1] ?? '')
          : line.found.startsWith('held')
            ? `${Math.round((100 * Number(rate)) / results.length)}%`
            : `${((TEST_SEEDS.length * Number(rate)) / results.length).toFixed(1)}×`,
        chance: (passes[place] as number) / DRAWS,
      };
    }),
  };
}

const WIDE = 100;
const CELL = 11;
const mark = (chance: number): string => (chance >= 0.95 ? ' ' : chance >= 0.6 ? '!' : 'x');
const print = (text: string, cells: readonly string[]): void =>
  console.log(
    `${text.length > WIDE ? `${text.slice(0, WIDE - 1)}…` : text.padEnd(WIDE)}${cells.map((cell) => cell.padStart(CELL)).join('')}`,
  );

const started = performance.now();
console.log(
  `Comparison · ${COMBAT_MODE_NAMES[mode]} · seeds ${values.seeds} · judges nothing${always.length === 0 ? '' : ` · always with ${values.with.join(' ')}`}`,
);
columns.forEach(({ name }, place) => console.log(`  [${place}] ${name}`));
console.log('For each test: the chance that it is passed in a Test run, and below it what may fail:');
console.log(
  `each line that holds with less than 95% (!) or 60% (x), and how often it held or, with ×, went wrong in ${TEST_SEEDS.length} fights.`,
);
print(
  '',
  columns.map((_, place) => `[${place}]`),
);
const last = SUITE_STEPS.reduce(
  (furthest, { tests }, step) => (tests.some((test) => isWanted(step, test)) ? step : furthest),
  -1,
);
let going = columns.map((_, place) => place);
const chances: (number | null)[] = columns.map(() => 1);
let fights = 0;
for (const [step, { heading, tests }] of SUITE_STEPS.slice(0, last + 1).entries()) {
  if (going.length === 0) {
    break;
  }
  const seedsOf = (test: SuiteTest): readonly string[] =>
    isWanted(step, test) ? [...new Set([...TEST_SEEDS, ...seeds])] : TEST_SEEDS;
  const played = new Map<number, readonly TestResult[]>();
  for (const folder of new Set(going.map((place) => (columns[place] as Column).folder))) {
    const own = going.filter((place) => (columns[place] as Column).folder === folder);
    const jobs = own.map((place) =>
      tests.flatMap((test) =>
        seedsOf(test).map((seed): TestJob => ({
          id: test.id,
          mode,
          seed,
          tried: (columns[place] as Column).tried,
        })),
      ),
    );
    const results = await threadsOf(folder).run(jobs.flat());
    let from = 0;
    own.forEach((place, at) => {
      const count = (jobs[at] as readonly TestJob[]).length;
      played.set(place, results.slice(from, from + count));
      from += count;
    });
    fights += results.length;
  }
  console.log(heading);
  const failed = new Map<number, string[]>();
  for (const test of tests) {
    const own = new Map(
      going.map((place) => [place, (played.get(place) ?? []).filter((each) => each.id === test.id)] as const),
    );
    for (const [place, results] of own) {
      if (
        !verdictOf(
          test,
          mode,
          results.filter((each) => TEST_SEEDS.includes(each.seed)),
        ).passes
      ) {
        failed.set(place, [...(failed.get(place) ?? []), test.name]);
      }
    }
    if (!isWanted(step, test)) {
      continue;
    }
    const found = columns.map((_, place) => {
      const results = own.get(place);
      return results === undefined ? null : { results, ...chancesOf(test, results) };
    });
    print(
      `  ${test.name} (${test.id})`,
      found.map((each) => (each === null ? '–' : `${Math.round(100 * each.all)}%`)),
    );
    const mean = (results: readonly TestResult[], side: 'agents' | 'enemies'): string =>
      (results.reduce((sum, each) => sum + each.out[side], 0) / results.length).toFixed(1);
    print(
      '      Agents / Enemies out on average',
      found.map((each) =>
        each === null ? '' : `${mean(each.results, 'agents')} / ${mean(each.results, 'enemies')}`,
      ),
    );
    const lines = found.find((each) => each !== null)?.lines ?? [];
    lines.forEach(({ text }, at) => {
      const cells = found.map((each) => each?.lines[at] ?? null);
      if (values.full || cells.some((each) => each !== null && each.chance < 0.95)) {
        print(
          `      ${text}`,
          cells.map((each) => (each === null ? '' : `${each.found}${mark(each.chance)}`)),
        );
      }
    });
    found.forEach((each, place) => {
      chances[place] = each === null ? null : (chances[place] as number) * each.all;
    });
  }
  for (const [place, names] of failed) {
    console.log(
      `  [${place}] does not pass on the seeds of a Test run: ${names.join(', ')}.${step === last ? '' : ' Nothing after this is played with it.'}`,
    );
  }
  going = going.filter((place) => !failed.has(place));
}
print(
  'The chance that all of these are passed, where all were played',
  chances.map((chance) => (chance === null ? '–' : `${Math.round(100 * chance)}%`)),
);
await Promise.all([...opened.values()].map((threads) => threads.close()));
console.log(`${fights} fights in ${((performance.now() - started) / 1000).toFixed(0)} s`);
