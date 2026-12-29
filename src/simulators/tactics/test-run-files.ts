/**
 * TSUITE, Kept Test runs: the files in which the folder keeps the Test runs. The command `npm run ai:test` and the Test
 * suite screen write and read them; see `kept-files.ts`. This loads nothing of the game, since `vite.config.ts` reads it.
 */
import { keptName, type KeptKind } from '../kept-files.ts';
import type { TestRun } from './test-run.ts';

export const TEST_RUNS: KeptKind<TestRun> = {
  what: 'Test run',
  madeBy: 'npm run ai:test',
  folder: 'test_runs',
  file: 'test-run',
  letter: 't',
  format: 1,
  lists: ['tests', 'results'],
};

/** What a Test run is called, e.g. "t-k3f9". */
export const testRunName = (id: string): string => keptName(TEST_RUNS, id);
