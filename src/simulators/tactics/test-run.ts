/**
 * TSUITE, Kept Test runs: with what it was made, what each test asked for then, and what came of every fight, so that it
 * tells the same once the Tactical AI, the tests, or the rules have changed. The command `npm run ai:test` and the Test
 * suite screen both make one and read one. Nothing here reads a browser.
 */
import { deepEqual, type CombatMode } from '../../engine/index.ts';
import type { Variant } from '../variants/variant.ts';
import { SUITE_STEPS, TEST_SUITE, type SuiteTest } from './tactical-ai-tests.ts';
import { suiteTestOf, verdictOf, wrongSeedOf, type TestFight, type TestResult } from './test-fights.ts';

interface TestPlayed {
  readonly id: string;
  readonly name: string;
  /** Each line of its pass condition. */
  readonly asks: readonly string[];
  readonly passed: boolean;
}

export interface TestRun {
  readonly head: {
    readonly id: string;
    /** When it was begun, as an ISO 8601 date-time. */
    readonly begun: string;
    readonly gameBuild: string;
    /** Who had a command make it; absent for one that was made on the Test suite screen. */
    readonly by?: string;
    readonly mode: CombatMode;
    /** VARIANT: the one with which it was played; absent for the game as it is. */
    readonly variant?: Variant;
  };
  readonly passed: boolean;
  /** The heading of the last step that was played: where the run is not passed, it is the one that was not passed whole. */
  readonly step: string;
  /** Every test and Normal map of the steps that were played, in their order. */
  readonly tests: readonly TestPlayed[];
  readonly results: readonly TestResult[];
}

const resultsOf = ({ id }: Pick<SuiteTest, 'id'>, results: readonly TestResult[]): TestResult[] =>
  results.filter((each) => each.id === id);

function asksOf(test: SuiteTest, mode: CombatMode): string[] {
  const { expectations, nonsense } = verdictOf(test, mode, []);
  return [
    ...expectations.map(({ condition }) => condition),
    ...nonsense.map(({ condition, text }) => `${condition}: ${text}`),
  ];
}

/** The Test run whose fights came out so; it ended with the last step of which they are. */
export function testRunOf(head: TestRun['head'], results: readonly TestResult[]): TestRun {
  const { mode } = head;
  const steps = SUITE_STEPS.filter((step) => step.tests.some((test) => resultsOf(test, results).length > 0));
  const tests = steps
    .flatMap((step) => step.tests)
    .map((test) => ({
      id: test.id,
      name: test.name,
      asks: asksOf(test, mode),
      passed: verdictOf(test, mode, resultsOf(test, results)).passes,
    }));
  return {
    head,
    passed: steps.length === SUITE_STEPS.length && tests.every(({ passed }) => passed),
    step: steps.at(-1)?.heading ?? '',
    tests,
    results,
  };
}

/**
 * What came of the fights of those tests that still ask for the same, and the names of the others, i.e. of the tests that
 * are gone or ask for something else by now: what came of their fights says nothing about what they ask for today.
 */
export function stillAsked({ head, tests, results }: TestRun): {
  readonly results: readonly TestResult[];
  readonly changed: readonly string[];
} {
  const asksNow = ({ id }: TestPlayed): readonly string[] | null => {
    const now = TEST_SUITE.find((test) => test.id === id);
    return now === undefined ? null : asksOf(now, head.mode);
  };
  const same = new Set(tests.filter((test) => deepEqual(test.asks, asksNow(test))).map(({ id }) => id));
  return {
    results: results.filter(({ id }) => same.has(id)),
    changed: tests.filter(({ id }) => !same.has(id)).map(({ name }) => name),
  };
}

/** The fight by which a Test run is best told: one that went wrong in the first test that it did not pass; null for none. */
export function tellingFight(run: TestRun): TestFight | null {
  const { mode } = run.head;
  const { results } = stillAsked(run);
  for (const { id, passed } of run.tests) {
    const own = passed ? [] : resultsOf({ id }, results);
    const seed = own.length === 0 ? undefined : wrongSeedOf(verdictOf(suiteTestOf(id), mode, own));
    if (seed !== undefined) {
      return { id, mode, seed };
    }
  }
  return null;
}
