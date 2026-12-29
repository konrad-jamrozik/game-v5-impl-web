/**
 * TSUITE: what is known of the Tactical AI test suite, whoever judged its fights: the Test suite screen by itself, or a
 * Test run that the folder keeps. Nothing here reads a browser.
 */
import type { CombatMode, RulesVariant } from '../../engine/index.ts';
import { TEST_SEEDS, type SuiteTest } from '../../simulators/tactics/tactical-ai-tests.ts';
import type { TestFight, TestResult } from '../../simulators/tactics/test-fights.ts';
import { testRunName } from '../../simulators/tactics/test-run-files.ts';
import { stillAsked, type TestRun } from '../../simulators/tactics/test-run.ts';
import { rulesVariantOf } from '../../simulators/variants/variant.ts';

/** A Test run made on the screen. */
export interface SuiteRun {
  readonly mode: CombatMode;
  /** The step of `SUITE_STEPS` it is at, or at which it ended. */
  readonly step: number;
  readonly state: 'plays' | 'passed' | 'failed' | 'stopped';
  /** Its name, e.g. "t-k3f9", once the folder keeps it; null before, or without a folder. */
  readonly name: string | null;
}

/** What is known of the suite so far, as the fights go with one Variant or with the game as it is. */
export interface SuiteKnown {
  /** VARIANT: the one with which the fights are played; null for the game as it is. */
  readonly variant: RulesVariant | null;
  /** What came of each fight that was judged, by `keyOf`. */
  readonly results: ReadonlyMap<string, TestResult>;
  /** The Test run under way, or the one made last. */
  readonly run: SuiteRun | null;
  /** Why a fight could not be played; null where none was refused. */
  readonly failure: string | null;
}

export const keyOf = ({ mode, id, seed }: TestFight): string => `${mode} ${id} ${seed}`;

/** The fights of a test in a Combat mode, one for each seed. */
export const fightsOf = ({ id }: Pick<SuiteTest, 'id'>, mode: CombatMode): TestFight[] =>
  TEST_SEEDS.map((seed) => ({ id, mode, seed }));

/** What came of one fight, or null while it is not judged. */
export const resultIn = ({ results }: SuiteKnown, fight: TestFight): TestResult | null =>
  results.get(keyOf(fight)) ?? null;

/** What came of the fights of a test that are judged, in the order of their seeds. */
export const resultsIn = (known: SuiteKnown, test: Pick<SuiteTest, 'id'>, mode: CombatMode): TestResult[] =>
  fightsOf(test, mode).flatMap((fight) => resultIn(known, fight) ?? []);

/** A Test run that the folder keeps, as the screen shows it in place of what it judges by itself. */
export interface RunShown {
  readonly run: TestRun;
  /** E.g. "t-k3f9". */
  readonly name: string;
  /** What it tells of the suite, as far as its tests still ask for the same. */
  readonly known: SuiteKnown;
  /** The names of its other tests. */
  readonly changed: readonly string[];
}

export function shownOfRun(run: TestRun): RunShown {
  const { results, changed } = stillAsked(run);
  return {
    run,
    name: testRunName(run.head.id),
    known: {
      variant: rulesVariantOf(run.head.variant) ?? null,
      results: new Map(results.map((result) => [keyOf(result), result])),
      run: null,
      failure: null,
    },
    changed,
  };
}
