/**
 * TAITEST, Test run: judges the Tactical AI of one Combat mode by the Tactical AI tests, always in the same way.
 * It plays the Test tiers in their order, each test on the same seeds, and stops after the first tier that
 * is not passed whole: what fails there is what the Tactical AI has to learn first. Only once every tier is passed does
 * it play the Normal maps. The Test suite screen of the game makes the same run and shows each of its fights; the report
 * of a test that is not passed ends with the query of the address at which the game shows one that went wrong.
 *
 * Usage: npm run ai:test -- --mode turnBased
 * While a Tactical AI or a value is being changed: --only <id> plays one test, or several between commas, --seed <n>
 * one seed of it, --tiers <n> stops after so many tiers, and --variant <name or file> plays with a Variant in place of the
 * game; `variant-file.ts` says how one is named. A run with any of these judges nothing.
 *
 * Beside it, `npm run ai:look` shows why the Combatants of one fight do what they do, `npm run ai:compare` plays the game
 * and several Variants on more seeds, and `npm run ai:same` says which fights a change leaves alone.
 */
import { parseArgs } from 'node:util';
import { COMBAT_MODES, COMBAT_MODE_NAMES, type CombatMode } from '../src/engine/index.ts';
import {
  SUITE_STEPS,
  TEST_SEEDS,
  TEST_SUITE,
  isWatchedSeed,
  type SuiteTest,
} from '../src/web/tactics/tactical-ai-tests.ts';
import { testFightAddress } from '../src/web/tactics/test-address.ts';
import { verdictOf, type TestResult } from '../src/web/tactics/test-fights.ts';
import type { TestJob } from './ai-test-fight.ts';
import { FIGHT_THREADS, openThreads } from './side-by-side.ts';
import { fightVariantNamed } from './variant-file.ts';

const { values } = parseArgs({
  options: {
    mode: { type: 'string', default: 'turnBased' },
    only: { type: 'string' },
    seed: { type: 'string' },
    tiers: { type: 'string' },
    variant: { type: 'string' },
    folder: { type: 'string' },
  },
});
const mode = COMBAT_MODES.find((each) => each === values.mode) as CombatMode;
if (mode === undefined) {
  throw new Error(`There is no Combat mode ${values.mode}; name one of ${COMBAT_MODES.join(', ')}.`);
}
const played =
  values.variant === undefined ? {} : { variant: fightVariantNamed(values.variant, values.folder) };
const threads = openThreads<TestResult>(new URL('./ai-test-fight.ts', import.meta.url), FIGHT_THREADS);
const seeds = values.seed === undefined ? TEST_SEEDS : [values.seed];
/** Whether the game shows these fights as they were judged, whichever Variant is tried there. */
const isShown = played.variant === undefined && seeds.every(isWatchedSeed);

/** One line for each thing that is wrong with the fights of a test, and where the game shows one of them. */
function wrongLines(test: SuiteTest, results: readonly TestResult[]): readonly string[] {
  const { expectations, nonsense } = verdictOf(test, mode, results);
  const unmet = expectations.filter((line) => !line.passes);
  const tooMuch = nonsense.filter((line) => !line.passes);
  const [seed] = [...unmet, ...tooMuch].flatMap((line) => line.seeds);
  if (seed === undefined) {
    return [];
  }
  return [
    ...unmet.map((line) => `${line.found} · ${line.condition} · not on seed ${line.seeds.join(', ')}`),
    ...tooMuch.map((line) => {
      const [first] = results.flatMap((each) => each.nonsense.filter((one) => one.kind === line.kind));
      const example =
        first === undefined
          ? ''
          : `, e.g. in Combat round ${first.round}: ${first.who ?? 'a side'} ${first.what}`;
      return `${line.found} · ${line.condition}: ${line.text} · on seed ${line.seeds.join(', ')}${example}`;
    }),
    ...(isShown ? [`Watch it in the game at ${testFightAddress({ id: test.id, mode, seed })}`] : []),
  ];
}

/** Plays some tests or Normal maps on every seed and reports each; returns whether all of them are passed. */
async function run(specs: readonly SuiteTest[]): Promise<boolean> {
  const jobs: TestJob[] = specs.flatMap(({ id }) => seeds.map((seed) => ({ id, mode, seed, ...played })));
  const results = await threads.run(jobs);
  let passed = true;
  for (const spec of specs) {
    const own = results.filter((each) => each.id === spec.id);
    const wrong = wrongLines(spec, own);
    const mean = (of: (each: TestResult) => number): string =>
      (own.reduce((sum, each) => sum + of(each), 0) / own.length).toFixed(1);
    console.log(
      `  ${wrong.length === 0 ? '✓' : '✗'} ${spec.name} (${spec.id}) · out on average: ${mean((each) => each.out.agents)} Agents, ${mean((each) => each.out.enemies)} Enemies in ${mean((each) => each.rounds)} Combat rounds`,
    );
    for (const line of wrong) {
      console.log(`      ${line}`);
    }
    passed &&= wrong.length === 0;
  }
  return passed;
}

const started = performance.now();
const partial =
  values.only !== undefined ||
  values.seed !== undefined ||
  values.tiers !== undefined ||
  played.variant !== undefined;
console.log(
  `Test run · ${COMBAT_MODE_NAMES[mode]}${played.variant === undefined ? '' : ` · the Variant ${played.variant.name}`}${partial ? ' · judges nothing' : ''}`,
);
let ok = true;
if (values.only !== undefined) {
  const specs = TEST_SUITE.filter((each) => (values.only as string).split(',').includes(each.id));
  if (specs.length === 0) {
    throw new Error(`There is no test or Normal map ${values.only}.`);
  }
  ok = await run(specs);
} else {
  const steps = SUITE_STEPS.slice(0, values.tiers === undefined ? undefined : Number(values.tiers));
  for (const { heading, tests } of steps) {
    console.log(heading);
    ok = await run(tests);
    if (!ok) {
      console.log('Not passed. Nothing after this was played.');
      break;
    }
  }
}
await threads.close();
if (!partial) {
  console.log(ok ? 'Passed: every Test tier and every Normal map.' : 'Failed.');
}
console.log(`${((performance.now() - started) / 1000).toFixed(0)} s`);
process.exitCode = ok ? 0 : 1;
