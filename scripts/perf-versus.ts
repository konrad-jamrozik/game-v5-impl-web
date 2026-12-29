/**
 * PERF, Measuring a Performance change, Working measurement: how long one fight of the Tactical combat benchmark takes by
 * the code here and by the code in another folder, e.g. a Git worktree of an earlier commit. It takes about a minute for the
 * large fight, where a slow Tactical AI shows first, and saves no Benchmark record.
 *
 * Usage: npm run perf:versus -- --code <folder> [--map depot-hq] [--seed 1] [--to 160]
 *
 * - `--code <folder>`: the code to compare with; may be given several times.
 * - `--map` and `--seed`: the fight and its seed, as `perf-tactical.ts` takes them; the large fight on seed 1 without them.
 * - `--to`: for how many Time Units it is played. The large fight is at its thickest between 60 and 160.
 *
 * All versions play in one thread, by turns of a few Time Units, so that a slow spell of the machine meets them all alike.
 * Two such threads play one after the other, the second with the versions in reverse, so that none gains by its place, and
 * of the two times of each Tick the shorter counts. Each version plays its own fight, so where a rule or a decision
 * differs, the times also hold what the one fight asks for and the other does not. To play each on from a state that
 * another reached would tell nothing: whoever plays on from a strange state first fills what it keeps.
 *
 * The times are those of this machine as it runs now. What a version takes at a Machine speed of 1 follows from its ratio to
 * one whose times the Performance Log gives, and is nearer the truth than by the Machine speed read during a short run.
 */
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { TIME_UNIT, type TacticalCombatState } from '../src/engine/index.ts';
import { myTurn } from './one-at-a-time.ts';
import type * as TacticalBenchmark from './tactical-benchmark.ts';

/** What one thread plays. */
interface Race {
  readonly folders: readonly string[];
  readonly job: TacticalBenchmark.FightJob;
  readonly timeUnits: number;
}

/** How many Time Units a version plays before the next one has its turn. */
const TURN = 5;

/** The time of each Tick by the code in each folder, in milliseconds. */
async function ticksOf({ folders, job, timeUnits }: Race): Promise<number[][]> {
  const versions: {
    readonly advance: (state: TacticalCombatState) => TacticalCombatState;
    readonly begun: TacticalCombatState;
    state: TacticalCombatState;
    ticks: number[];
  }[] = [];
  for (const folder of folders) {
    const file = pathToFileURL(resolve(folder, 'scripts/tactical-benchmark.ts')).href;
    const { openBenchmark, value } = (await import(file)) as typeof TacticalBenchmark;
    const benchmark = await openBenchmark();
    const begun = benchmark.begin(job);
    versions.push({
      advance: (state) => value(benchmark.tools.advanceTacticalCombat(state, 1)),
      begun,
      state: begun,
      ticks: [],
    });
  }
  const takeTurn = (version: (typeof versions)[number]): void => {
    for (let tick = 0; tick < TURN * TIME_UNIT && version.state.stage === 'fight'; tick += 1) {
      const start = performance.now();
      version.state = version.advance(version.state);
      version.ticks.push(performance.now() - start);
    }
  };
  // The first turn is played once without being timed, so that nobody is timed while their code is still being compiled.
  for (const version of versions) {
    takeTurn(version);
    version.state = version.begun;
    version.ticks = [];
  }
  for (let unit = 0; unit < timeUnits; unit += TURN) {
    versions.forEach(takeTurn);
  }
  return versions.map(({ ticks }) => ticks);
}

if (isMainThread) {
  const { values } = parseArgs({
    options: {
      code: { type: 'string', multiple: true, default: [] },
      map: { type: 'string', default: 'depot-hq' },
      seed: { type: 'string', default: '1' },
      to: { type: 'string', default: '160' },
    },
  });
  if (values.code.length === 0) {
    throw new Error('Name the folder of the code to compare with, e.g. --code ../before.');
  }
  const folders = [resolve(import.meta.dirname, '..'), ...values.code.map((folder) => resolve(folder))];
  const race = (own: readonly string[]): Promise<number[][]> =>
    new Promise((done, fail) => {
      const thread = new Worker(fileURLToPath(import.meta.url), {
        workerData: {
          folders: own,
          job: { fight: values.map, seed: values.seed },
          timeUnits: Number(values.to),
        } satisfies Race,
      });
      thread.once('message', done);
      thread.once('error', fail);
    });
  await myTurn();
  const forth = await race(folders);
  const back = (await race([...folders].reverse())).reverse();
  const found = folders.map((folder, place) => {
    const other = back[place] as number[];
    const ticks = (forth[place] as number[]).map((time, tick) => Math.min(time, other[tick] ?? time));
    const timeUnits: number[] = [];
    for (let tick = 0; tick < ticks.length; tick += TIME_UNIT) {
      timeUnits.push(ticks.slice(tick, tick + TIME_UNIT).reduce((sum, each) => sum + each, 0));
    }
    return {
      name: place === 0 ? 'here' : folder,
      mean: timeUnits.reduce((sum, each) => sum + each, 0) / timeUnits.length,
      slowest: Math.max(...timeUnits),
      tick: Math.max(...ticks),
      played: timeUnits.length,
    };
  });
  const here = found[0] as (typeof found)[number];
  console.log(
    `${values.map}, seed ${values.seed}, the first ${values.to} Time Units, as this machine runs now:`,
  );
  for (const { name, mean, slowest, tick, played } of found) {
    const ratio = name === 'here' ? '' : ` · here takes ${(here.mean / mean).toFixed(2)} times as long`;
    const over = played < Number(values.to) ? ` · over after ${played} Time Units` : '';
    console.log(
      `  ${mean.toFixed(1).padStart(6)} ms for a Time Unit, ${slowest.toFixed(0)} at the slowest, and ${tick.toFixed(0)} for the slowest Tick · ${name}${ratio}${over}`,
    );
  }
} else {
  parentPort?.postMessage(await ticksOf(workerData as Race));
}
