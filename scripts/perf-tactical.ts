/**
 * PERF, Profiling a Tactical combat: plays the Tactical combat benchmark, or one CombatMap and seed of it, and prints
 * the times of its Ticks and its Time Units, with the probes of its slowest Ticks while profiling is on, and a hash of
 * the state each Tactical combat ends in, so that a Performance change meant to change no rule is checked by equal
 * hashes before and after.
 *
 * Usage: npm run perf:tactical [-- --map <id>] [--seed <seed>] [--seeds <count>] [--speed <speed>] [--profile]
 * [--slowest <n>] [--json <file>] [--parallel]
 *
 * - `--map` plays only that fight, `compound`, `town_block`, or `depot-hq` for the large fight, and `--seed` only
 *   that seed, e.g. `--seed 3`. `--seeds` plays only the first so many seeds, e.g. `--seeds 2` where a fight of 6
 *   seeds takes too long.
 * - `--speed` advances as the Combat simulator V2 does at that Speed, e.g. `--speed 4`: each call takes the
 *   Tactical combat on by the Ticks that pass in a frame of 1/60 s, and its time is that of a frame rather than of a
 *   Tick. A Time Unit is then given the time of each call by the share of its Ticks that fall in it.
 * - `--profile` turns the probes on, which costs time of its own, and prints their totals for each CombatMap and
 *   those of the `--slowest` Ticks, by default 3.
 * - `--json` also writes every time measured and every hash to a file, for comparing two versions.
 * - `--parallel` plays the fights side by side, one worker thread for each up to the number of cores, for a hash
 *   check: it prints how each fight ended and the hash of its end state, in the same order and with the same hashes
 *   as without it, and no time, since such runs slow each other. It takes no `--speed` and no `--profile`.
 *
 * The fights are those of `tactical-benchmark.ts`. Without `--speed`, each Tick is one call of
 * `advanceTacticalCombat`, and a Time Unit is the sum of its 10 Ticks.
 */
import { writeFileSync } from 'node:fs';
import {
  TICK,
  TIME_UNIT,
  setTacticalProbes,
  takeTacticalProbes,
  type ProbeTotal,
  type TacticalCombatState,
} from '../src/engine/index.ts';
import { ticksOver } from '../src/web/combat-v2/combat-model.ts';
import { sideBySide } from './side-by-side.ts';
import {
  BENCHMARK,
  benchmarkJobs,
  fightEnd,
  openBenchmark,
  value,
  type FightEnd,
  type FightJob,
} from './tactical-benchmark.ts';

function option(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : process.argv[at + 1];
}
const onlyMap = option('map');
const onlySeed = option('seed');
const seedCount = Number(option('seeds') ?? 6);
const profile = process.argv.includes('--profile');
const parallel = process.argv.includes('--parallel');
const slowestShown = Number(option('slowest') ?? 3);
const jsonFile = option('json');
const speedOption = option('speed');
const speed = speedOption === undefined ? null : Number(speedOption);
if (speed !== null && !(speed > 0)) {
  throw new Error('--speed takes a Speed above 0, e.g. 4.');
}
if (parallel && (speed !== null || profile)) {
  throw new Error('--parallel times nothing, so it takes no --speed and no --profile.');
}
/** The time of a frame of the Combat simulator V2, in milliseconds. */
const FRAME = 1000 / 60;
/** What one call is called: a Tick, or a frame where `--speed` is given. */
const call = speed === null ? 'Tick' : 'Frame';

/** One Tick that was measured, with the probes of it while profiling is on. */
interface TickTime {
  readonly seed: string;
  readonly time: number;
  readonly milliseconds: number;
  readonly probes: Readonly<Record<string, ProbeTotal>> | null;
}

interface CombatResult extends FightEnd {
  readonly ticks: readonly number[];
  readonly timeUnits: readonly number[];
}

/** The line that says how a fight ended. */
const endLine = (result: FightEnd): string =>
  `${result.map} seed ${result.seed}: ${result.outcome} at ${result.endTime / TIME_UNIT} TU, ${result.calls} ` +
  `${call}s, state hash ${result.hash.slice(0, 16)}`;

/** Adds the probes of one Tick to `into`. */
function addProbes(
  into: Record<string, { count: number; time: number }>,
  probes: Readonly<Record<string, ProbeTotal>>,
): void {
  for (const [name, total] of Object.entries(probes)) {
    const sum = (into[name] ??= { count: 0, time: 0 });
    sum.count += total.count;
    sum.time += total.time;
  }
}

/** The mean, the 99th percentile, and the slowest of some times. */
function measures(times: readonly number[]): { mean: number; p99: number; max: number } {
  const sorted = [...times].sort((a, b) => a - b);
  const mean = sorted.reduce((sum, time) => sum + time, 0) / Math.max(1, sorted.length);
  const p99 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))] ?? 0;
  return { mean, p99, max: sorted.at(-1) ?? 0 };
}

const ms = (milliseconds: number): string => `${milliseconds.toFixed(milliseconds < 10 ? 3 : 1)} ms`;

/** The probes, the slowest first, with what each counted. */
function probeLines(probes: Readonly<Record<string, ProbeTotal>>, indent: string): string[] {
  return Object.entries(probes)
    .sort(([, a], [, b]) => b.time - a.time || b.count - a.count)
    .map(
      ([name, total]) =>
        `${indent}${name.padEnd(28)} ${String(total.count).padStart(10)}  ${total.time > 0 ? ms(total.time) : ''}`,
    );
}

const jobs = benchmarkJobs(onlyMap, onlySeed, seedCount);

if (parallel) {
  const ends = await sideBySide<FightEnd>(
    new URL('./perf-tactical-fight.ts', import.meta.url),
    jobs,
    (result) => console.log(endLine(result)),
  );
  if (jsonFile !== undefined) {
    writeFileSync(jsonFile, JSON.stringify(ends.map((end) => ({ ...end, ticks: [], timeUnits: [] }))));
  }
} else {
  const benchmark = await openBenchmark();

  /**
   * Plays one Tactical combat to its end, one Tick a call or, with `--speed`, the Ticks of a frame a call, keeps the
   * slowest calls among `slowest`, and adds the probes of every call to `totals`.
   */
  const play = (
    job: FightJob,
    slowest: TickTime[],
    totals: Record<string, { count: number; time: number }>,
  ): CombatResult => {
    let state: TacticalCombatState = benchmark.begin(job.fight, job.seed);
    const ticks: number[] = [];
    const timeUnits: number[] = [];
    let timeUnit = 0;
    let leftover = 0;
    while (state.stage === 'fight') {
      const time = state.time;
      let count = 1;
      if (speed !== null) {
        const over = ticksOver(leftover, FRAME, speed);
        leftover = over.leftover;
        count = over.ticks;
        if (count === 0) {
          continue;
        }
      }
      if (profile) {
        takeTacticalProbes();
      }
      const began = performance.now();
      state = value(benchmark.tools.advanceTacticalCombat(state, count));
      const milliseconds = performance.now() - began;
      const probes = profile ? takeTacticalProbes() : null;
      if (probes !== null) {
        addProbes(totals, probes);
      }
      ticks.push(milliseconds);
      // Each Tick the call made counts for an equal share of its time.
      for (let at = time; at < state.time; at += TICK) {
        timeUnit += milliseconds / ((state.time - time) / TICK);
        if ((at + TICK) % TIME_UNIT === 0) {
          timeUnits.push(timeUnit);
          timeUnit = 0;
        }
      }
      if (state.stage !== 'fight' && timeUnit > 0) {
        timeUnits.push(timeUnit);
        timeUnit = 0;
      }
      const least = slowest.length < slowestShown ? -1 : (slowest.at(-1)?.milliseconds ?? -1);
      if (milliseconds > least && slowestShown > 0) {
        slowest.push({ seed: job.seed, time, milliseconds, probes });
        slowest.sort((a, b) => b.milliseconds - a.milliseconds);
        slowest.length = Math.min(slowest.length, slowestShown);
      }
    }
    return { ...fightEnd(job.fight, job.seed, state, ticks.length), ticks, timeUnits };
  };

  if (profile) {
    setTacticalProbes(() => performance.now());
  }
  const results: CombatResult[] = [];
  for (const fight of BENCHMARK) {
    const map = fight.id;
    const slowest: TickTime[] = [];
    const totals: Record<string, { count: number; time: number }> = {};
    const played: CombatResult[] = [];
    for (const job of jobs.filter((item) => item.fight === map)) {
      const result = play(job, slowest, totals);
      played.push(result);
      console.log(endLine(result));
    }
    if (played.length === 0) {
      continue;
    }
    results.push(...played);
    const ticks = measures(played.flatMap((result) => result.ticks));
    const units = measures(played.flatMap((result) => result.timeUnits));
    const sides = `${played[0]?.agents ?? 0} against ${played[0]?.enemies ?? 0}`;
    console.log(
      `${map} (${sides}, ${played.length} seeds${speed === null ? '' : `, Speed ${speed}×`}): ` +
        `${call} mean ${ms(ticks.mean)}, 99th percentile ${ms(ticks.p99)}, slowest ${ms(ticks.max)}; ` +
        `Time Unit mean ${ms(units.mean)}, 99th percentile ${ms(units.p99)}, slowest ${ms(units.max)}`,
    );
    if (profile) {
      console.log(`  probes of every Tick (spans nest, so their times do not add up):`);
      for (const line of probeLines(totals, '    ')) {
        console.log(line);
      }
      for (const tick of slowest) {
        console.log(`  slowest ${call}: seed ${tick.seed}, time ${tick.time}, ${ms(tick.milliseconds)}`);
        for (const line of probeLines(tick.probes ?? {}, '    ')) {
          console.log(line);
        }
      }
    }
  }
  if (profile) {
    setTacticalProbes(null);
  }
  if (jsonFile !== undefined) {
    writeFileSync(jsonFile, JSON.stringify(results));
  }
}
