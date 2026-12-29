/**
 * TSUITE, Kept Test runs: the Test runs that the folder holds, and the judges of the Test suite screen, whose Test runs
 * are written there as those of the command `npm run ai:test` are.
 */
import { TEST_RUNS } from '../../simulators/tactics/test-run-files.ts';
import { keptInFolder } from '../recordings/kept-in-folder.ts';
import { TestJudges } from './test-judges.ts';

const { useKept, keep, ask } = keptInFolder(TEST_RUNS);

export { useKept as useTestRuns, ask as askForTestRunsFolder };

/** One for the whole page, so that what was judged is still known when the screen is opened again. */
export const testJudges = new TestJudges(keep);
