/**
 * PERF, Profiling a Tactical combat, Benchmark script: the worker thread that `perf-tactical.ts --parallel` hands each
 * fight of the benchmark to. It plays the fight to its end, untimed, and returns how it ended with the hash of its end
 * state.
 */
import { serveJobs } from './side-by-side.ts';
import {
  openBenchmark,
  playFight,
  type Benchmark,
  type FightEnd,
  type FightJob,
} from './tactical-benchmark.ts';

let benchmark: Promise<Benchmark> | null = null;

serveJobs(async (job: FightJob): Promise<FightEnd> => playFight(await (benchmark ??= openBenchmark()), job));
