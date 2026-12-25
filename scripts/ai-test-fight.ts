/**
 * TAITEST, Test run: the worker thread that `ai-test.ts` hands each fight to. It plays one Tactical AI test or one Normal
 * map on one seed, as the Test suite screen of the game does, and returns what the pass condition reads of the fight.
 */
import {
  openArena,
  playFight,
  resultOf,
  type Arena,
  type TestFight,
  type TestResult,
} from '../src/web/tactics/test-fights.ts';
import { serveJobs } from './side-by-side.ts';

/** One fight to play. */
export interface TestJob extends TestFight {
  /** Values to try in place of those of the content, each by its GDR and its property as a Tactical combat holds it. */
  readonly tried: readonly {
    readonly of: 'ai' | 'strain' | 'detection';
    readonly property: string;
    readonly value: number;
  }[];
}

/** The same with the values to try. */
function trying(opened: Arena, tried: TestJob['tried']): Arena {
  const values = { ...opened.values };
  for (const { of, property, value } of tried) {
    if (!(property in values[of])) {
      throw new Error(`The ${of} values have no ${property}.`);
    }
    values[of] = { ...values[of], [property]: value } as never;
  }
  return { ...opened, values };
}

let opened: Promise<Arena> | null = null;

serveJobs(async ({ tried, ...fight }: TestJob): Promise<TestResult> => {
  const { record } = playFight(trying(await (opened ??= openArena()), tried), fight);
  return resultOf(fight, record);
});
