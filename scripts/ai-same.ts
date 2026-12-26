/**
 * TAITEST, Working on the Tactical AI: says which fights of the Tactical AI tests go otherwise by the code here than by the
 * code in another folder, in both Combat modes. A change that is to make no difference, e.g. a cleanup or a speed-up, is
 * right only when every fight goes the same; and one that is meant for one Combat mode must leave those of the other alone.
 *
 * Usage: npm run ai:same -- --code <folder> [options]
 *
 * - `--code <folder>`: the code to compare with, e.g. a Git worktree of an earlier commit, or a copy of `src`, `scripts`, and
 *   `content` made before the change.
 * - `--seeds 12`: how many seeds each test is played on, from 1 on. A change that shows seldom needs more of them.
 * - `--only <ids>`: only these tests, with commas; `--maps` plays the Normal maps as well, which take the longest.
 *
 * It ends with an error where a fight could not be played, so that nothing counts as the same that was never compared.
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { COMBAT_MODES, COMBAT_MODE_NAMES } from '../src/engine/index.ts';
import { TEST_SUITE } from '../src/web/tactics/tactical-ai-tests.ts';
import { isNormalMap, type TestFight } from '../src/web/tactics/test-fights.ts';
import { FIGHT_THREADS, openThreads } from './side-by-side.ts';

const { values } = parseArgs({
  options: {
    code: { type: 'string' },
    seeds: { type: 'string', default: '12' },
    only: { type: 'string' },
    maps: { type: 'boolean', default: false },
  },
});
if (values.code === undefined) {
  throw new Error('Name the folder of the code to compare with, e.g. --code ../before.');
}
const only = values.only?.split(',') ?? null;
const tests = TEST_SUITE.filter(
  (test) => (values.maps || !isNormalMap(test)) && (only === null || only.includes(test.id)),
);
const seeds = Array.from({ length: Number(values.seeds) }, (_, place) => String(place + 1));
const fights: TestFight[] = COMBAT_MODES.flatMap((mode) =>
  tests.flatMap(({ id }) => seeds.map((seed) => ({ id, mode, seed }))),
);
if (fights.length === 0) {
  throw new Error('There is no such test, or no seed.');
}

const started = performance.now();
const [before, now] = await Promise.all(
  [resolve(values.code), resolve(import.meta.dirname, '..')].map(async (folder) => {
    const threads = openThreads<string>(
      pathToFileURL(resolve(folder, 'scripts/ai-same-fight.ts')),
      Math.max(1, Math.floor(Math.min(availableParallelism(), FIGHT_THREADS) / 2)),
    );
    const hashes = await threads.run(fights);
    await threads.close();
    return hashes;
  }),
);
let others = 0;
for (const mode of COMBAT_MODES) {
  console.log(COMBAT_MODE_NAMES[mode]);
  for (const { id, name } of tests) {
    const differ = fights.flatMap((fight, place) =>
      fight.mode === mode && fight.id === id && before?.[place] !== now?.[place] ? [fight.seed] : [],
    );
    others += differ.length;
    console.log(
      `  ${name} (${id}): ${differ.length === 0 ? 'the same' : `${differ.length} of ${seeds.length} go otherwise, on seed ${differ.join(', ')}`}`,
    );
  }
}
console.log(
  `${others === 0 ? `All ${fights.length} fights go the same.` : `${others} of ${fights.length} fights go otherwise.`} ${((performance.now() - started) / 1000).toFixed(0)} s`,
);
process.exitCode = others === 0 ? 0 : 1;
