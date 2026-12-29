/**
 * TAITEST, Test run: the worker thread that `ai-test.ts` and `ai-compare.ts` hand each fight to. It plays one Tactical AI
 * test or one Normal map on one seed, as the Test suite screen of the game does, and returns what the pass condition reads
 * of the fight.
 */
import type { RulesVariant } from '../src/engine/index.ts';
import {
  openArena,
  playFight,
  resultOf,
  type Arena,
  type TestFight,
  type TestResult,
} from '../src/simulators/tactics/test-fights.ts';
import { serveJobs } from './side-by-side.ts';

/** One fight to play. */
export interface TestJob extends TestFight {
  /** VARIANT: with whose values it is fought; with those of the game when absent. */
  readonly variant?: RulesVariant;
}

/** With what the fights are played: one arena for the game, and one for each Variant, by all that it holds. */
const arenas = new Map<string, Promise<Arena>>();

serveJobs(async ({ variant, ...fight }: TestJob): Promise<TestResult> => {
  const key = JSON.stringify(variant ?? null);
  const arena = arenas.get(key) ?? openArena(variant);
  arenas.set(key, arena);
  const { record } = playFight(await arena, fight);
  return resultOf(fight, record);
});
