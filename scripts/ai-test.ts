/**
 * TAITEST, Test run: judges the Tactical AI of one Combat mode by the Tactical AI tests, always in the same way.
 * It plays the Test tiers in their order, each test on the same seeds, and stops after the first tier that
 * is not passed whole: what fails there is what the Tactical AI has to learn first. Only once every tier is passed does
 * it play the Normal maps. The Test suite screen of the game makes the same run and shows each of its fights; the report
 * of a test that is not passed ends with the query of the address at which the game shows one that went wrong.
 *
 * Usage: npm run ai:test -- --mode turnBased
 *        npm run ai:test -- t-k3f9
 *
 * A whole run, also one with a Variant, is kept under a name in the folder that `folder-here.ts` names, and the Test suite
 * screen shows it by that name. The second form tells of a kept one again and plays nothing, and `--last` of the one that
 * was made last. `--by` and `--folder` are as for `npm run autopilot:run`.
 *
 * While a Tactical AI or a value is being changed: --only <id> plays one test, or several between commas, --seed <n>
 * one seed of it, --tiers <n> stops after so many tiers, and --variant <name or file> plays with a Variant in place of the
 * game; `variant-file.ts` says how one is named. A run with any of these judges nothing.
 *
 * Beside it, `npm run ai:look` shows why the Combatants of one fight do what they do, `npm run ai:compare` plays the game
 * and several Variants on more seeds, and `npm run ai:same` says which fights a change leaves alone.
 */
import './name-build.ts';
import { parseArgs } from 'node:util';
import { COMBAT_MODES, COMBAT_MODE_NAMES, type CombatMode } from '../src/engine/index.ts';
import {
  SUITE_STEPS,
  TEST_SEEDS,
  TEST_SUITE,
  isWatchedSeed,
  type SuiteTest,
} from '../src/simulators/tactics/tactical-ai-tests.ts';
import { testFightAddress, testRunAddress } from '../src/simulators/tactics/test-address.ts';
import {
  verdictOf,
  wrongSeedOf,
  type TestFight,
  type TestResult,
} from '../src/simulators/tactics/test-fights.ts';
import { TEST_RUNS, testRunName } from '../src/simulators/tactics/test-run-files.ts';
import { stillAsked, testRunOf } from '../src/simulators/tactics/test-run.ts';
import { variantLines, type Variant } from '../src/simulators/variants/variant.ts';
import { changedText, keptRunText, runEndText } from '../src/web/tactics/suite-lines.ts';
import type { TestJob } from './ai-test-fight.ts';
import { folderHere } from './folder-here.ts';
import { headNow } from './head-now.ts';
import { keepRun, keptRunNamed } from './kept-files.ts';
import { recordingsFolder } from './recordings-folder.ts';
import { FIGHT_THREADS, openThreads } from './side-by-side.ts';
import { indented } from './text-columns.ts';
import { fightRulesOf, variantNamed } from './variant-file.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    mode: { type: 'string', default: 'turnBased' },
    last: { type: 'boolean', default: false },
    only: { type: 'string' },
    seed: { type: 'string' },
    tiers: { type: 'string' },
    variant: { type: 'string' },
    by: { type: 'string' },
    folder: { type: 'string' },
  },
});

const say = (...lines: readonly string[]): void => {
  if (lines.length > 0) {
    console.log(lines.join('\n'));
  }
};

/** With what fights were played, for their report. */
interface Played {
  readonly mode: CombatMode;
  /** The query of the address at which the game shows a fight as it was judged; null where there is none. */
  readonly addressOf: ((fight: TestFight) => string) | null;
}

/** One line for each thing that is wrong with the fights of a test, and where the game shows one of them. */
function wrongLines(
  test: SuiteTest,
  results: readonly TestResult[],
  { mode, addressOf }: Played,
): readonly string[] {
  const verdict = verdictOf(test, mode, results);
  const seed = wrongSeedOf(verdict);
  if (seed === undefined) {
    return [];
  }
  return [
    ...verdict.expectations
      .filter((line) => !line.passes)
      .map((line) => `${line.found} · ${line.condition} · not on seed ${line.seeds.join(', ')}`),
    ...verdict.nonsense
      .filter((line) => !line.passes)
      .map((line) => {
        const [first] = results.flatMap((each) => each.nonsense.filter((one) => one.kind === line.kind));
        const example =
          first === undefined
            ? ''
            : `, e.g. in Combat round ${first.round}: ${first.who ?? 'a side'} ${first.what}`;
        return `${line.found} · ${line.condition}: ${line.text} · on seed ${line.seeds.join(', ')}${example}`;
      }),
    ...(addressOf === null ? [] : [`Watch it in the game at ${addressOf({ id: test.id, mode, seed })}`]),
  ];
}

/** Tells how some tests came out, and returns whether all of them are passed. */
function report(tests: readonly SuiteTest[], results: readonly TestResult[], played: Played): boolean {
  let passed = true;
  for (const test of tests) {
    const own = results.filter((each) => each.id === test.id);
    const wrong = wrongLines(test, own, played);
    const mean = (of: (each: TestResult) => number): string =>
      (own.reduce((sum, each) => sum + of(each), 0) / own.length).toFixed(1);
    say(
      `  ${wrong.length === 0 ? '✓' : '✗'} ${test.name} (${test.id}) · out on average: ${mean((each) => each.out.agents)} Agents, ${mean((each) => each.out.enemies)} Enemies in ${mean((each) => each.rounds)} Combat rounds`,
      ...wrong.map((line) => `      ${line}`),
    );
    passed &&= wrong.length === 0;
  }
  return passed;
}

const variantText = (variant: Variant | undefined): string =>
  variant === undefined ? '' : ` · the Variant ${variant.name}`;

/** Tells of a kept Test run what its command told of it, as far as its tests still ask for the same. */
function tellKept(): void {
  const run = keptRunNamed(recordingsFolder(values.folder), TEST_RUNS, positionals[0]);
  const { head } = run;
  const name = testRunName(head.id);
  const { results, changed } = stillAsked(run);
  say(
    `Test run ${name} · ${COMBAT_MODE_NAMES[head.mode]}${variantText(head.variant)} · ${keptRunText(run)}`,
    ...indented(head.variant === undefined ? [] : variantLines(head.variant)),
  );
  const played: Played = { mode: head.mode, addressOf: (fight) => testRunAddress(name, fight) };
  for (const { heading, tests } of SUITE_STEPS) {
    const own = tests.filter((test) => results.some((each) => each.id === test.id));
    if (own.length > 0) {
      say(heading);
      report(own, results, played);
    }
  }
  say(
    ...(changed.length === 0 ? [] : [changedText(changed)]),
    `${runEndText(run)}.`,
    `The Test suite screen of the game shows it at ${testRunAddress(name)}`,
  );
}

/** Makes a Test run, or a part of one, and returns whether all that it played is passed. */
async function makeRun(): Promise<boolean> {
  const mode = COMBAT_MODES.find((each) => each === values.mode);
  if (mode === undefined) {
    throw new Error(`There is no Combat mode ${values.mode}; name one of ${COMBAT_MODES.join(', ')}.`);
  }
  const variant = values.variant === undefined ? undefined : variantNamed(values.variant, values.folder);
  const rules = variant === undefined ? undefined : fightRulesOf(variant);
  const seeds = values.seed === undefined ? TEST_SEEDS : [values.seed];
  const isWhole = values.only === undefined && values.seed === undefined && values.tiers === undefined;
  const judges = isWhole && variant === undefined;
  const head = { ...headNow(values.by), mode, ...(variant === undefined ? {} : { variant }) };
  const name = testRunName(head.id);
  const folder = isWhole ? folderHere(values.folder) : null;
  const played: Played = {
    mode,
    // Without a word on a Variant the game shows a fight of the game as it is, and only a kept run holds its Variant.
    addressOf:
      variant === undefined
        ? seeds.every(isWatchedSeed)
          ? testFightAddress
          : null
        : folder === null
          ? null
          : (fight) => testRunAddress(name, fight),
  };
  const threads = openThreads<TestResult>(new URL('./ai-test-fight.ts', import.meta.url), FIGHT_THREADS);
  const results: TestResult[] = [];
  /** Plays some tests or Normal maps on every seed and tells of each. */
  const play = async (tests: readonly SuiteTest[]): Promise<boolean> => {
    const own = await threads.run(
      tests.flatMap(({ id }) =>
        seeds.map((seed): TestJob => ({
          id,
          mode,
          seed,
          ...(rules === undefined ? {} : { variant: rules }),
        })),
      ),
    );
    results.push(...own);
    return report(tests, own, played);
  };

  const started = performance.now();
  say(`Test run · ${COMBAT_MODE_NAMES[mode]}${variantText(variant)}${judges ? '' : ' · judges nothing'}`);
  let passed = true;
  if (values.only !== undefined) {
    const ids = values.only.split(',');
    const tests = TEST_SUITE.filter((each) => ids.includes(each.id));
    if (tests.length === 0) {
      throw new Error(`There is no test or Normal map ${values.only}.`);
    }
    passed = await play(tests);
  } else {
    const steps = SUITE_STEPS.slice(0, values.tiers === undefined ? undefined : Number(values.tiers));
    for (const { heading, tests } of steps) {
      say(heading);
      passed = await play(tests);
      if (!passed) {
        say('Not passed. Nothing after this was played.');
        break;
      }
    }
  }
  await threads.close();
  if (judges) {
    say(passed ? 'Passed: every Test tier and every Normal map.' : 'Failed.');
  }
  if (folder !== null) {
    await keepRun(folder, TEST_RUNS, testRunOf(head, results));
    say(`Kept as ${name}. The Test suite screen of the game shows it at ${testRunAddress(name)}`);
  } else if (isWhole) {
    say('It is not kept, since there is no folder for it here.');
  }
  say(`${((performance.now() - started) / 1000).toFixed(0)} s`);
  return passed;
}

if (positionals.length > 0 || values.last) {
  tellKept();
} else {
  process.exitCode = (await makeRun()) ? 0 : 1;
}
