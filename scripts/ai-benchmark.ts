/**
 * TBENCH, Benchmark run: judges the Tactical AI of one Combat mode by the Tactical AI benchmarks, always in the same way.
 * It plays the Benchmark tiers in their order, each benchmark on the same seeds, and stops after the first tier that
 * is not passed whole: what fails there is what the Tactical AI has to learn first. Only once every tier is passed does
 * it play the Normal maps.
 *
 * Usage: npm run ai:benchmark -- --mode turnBased
 * While a Tactical AI or a value is being changed: --only <id> plays one benchmark, or several between commas, --seed <n>
 * one seed of it, --tiers <n> stops after so many tiers, and --set strain.shotSuppression=240 plays with another value
 * than that of the content. A run with any of these judges nothing.
 */
import { parseArgs } from 'node:util';
import { COMBAT_MODES, COMBAT_MODE_NAMES, type CombatMode } from '../src/engine/index.ts';
import {
  BENCHMARK_SEEDS,
  BENCHMARK_TIERS,
  NONSENSE,
  NORMAL_MAPS,
  TACTICAL_AI_BENCHMARKS,
  fightsNeeded,
  type NormalMap,
  type TacticalAiBenchmark,
} from '../src/web/tactics/benchmarks.ts';
import type { NonsenseKind } from '../src/web/tactics/fight-record.ts';
import type { BenchmarkJob, BenchmarkResult } from './ai-benchmark-fight.ts';
import { openThreads } from './side-by-side.ts';

const { values } = parseArgs({
  options: {
    mode: { type: 'string', default: 'turnBased' },
    only: { type: 'string' },
    seed: { type: 'string' },
    tiers: { type: 'string' },
    set: { type: 'string', multiple: true, default: [] },
  },
});
const mode = COMBAT_MODES.find((each) => each === values.mode) as CombatMode;
if (mode === undefined) {
  throw new Error(`There is no Combat mode ${values.mode}; name one of ${COMBAT_MODES.join(', ')}.`);
}
const tried = values.set.map((each) => {
  const [, of, property, value] = /^(ai|strain|detection)\.(\w+)=(-?[\d.]+)$/.exec(each) ?? [];
  if (of === undefined || property === undefined) {
    throw new Error(`${each} is not of the form strain.shotSuppression=240.`);
  }
  return { of: of as 'ai' | 'strain' | 'detection', property, value: Number(value) };
});
const threads = openThreads<BenchmarkResult>(new URL('./ai-benchmark-fight.ts', import.meta.url));
const seeds = values.seed === undefined ? BENCHMARK_SEEDS : [values.seed];
type Judged = TacticalAiBenchmark | NormalMap;

/** Whether a benchmark is passed, and one line for each thing that is wrong. */
function judge(spec: Judged, results: readonly BenchmarkResult[]): readonly string[] {
  const wrong: string[] = [];
  spec.expects.forEach(({ text, share }, place) => {
    const counted = results.filter((each) => each.held[place] !== null);
    const failed = counted.filter((each) => each.held[place] === false);
    const least = fightsNeeded(share, counted.length);
    if (counted.length - failed.length < least) {
      wrong.push(
        `${counted.length - failed.length} of ${counted.length}, needs ${least}: ${text} · not on seed ${failed.map((each) => each.seed).join(', ')}`,
      );
    }
  });
  const stops = results.reduce((sum, each) => sum + each.stops, 0);
  for (const [kind, limit] of Object.entries(NONSENSE) as [NonsenseKind, (typeof NONSENSE)[NonsenseKind]][]) {
    const most = spec.allows?.[kind] ?? limit.most;
    if (limit.of === 'stops') {
      const times = results.reduce((sum, each) => sum + (each.atStops[kind] ?? 0), 0);
      if (stops > 0 && times / stops > most) {
        wrong.push(
          `${Math.round((100 * times) / stops)}% of ${stops} stops, at most ${Math.round(100 * most)}%: ${limit.text}`,
        );
      }
      continue;
    }
    const times = results.flatMap((each) =>
      each.nonsense.filter((one) => one.kind === kind).map((one) => ({ ...one, seed: each.seed })),
    );
    const passes = Math.floor(most * results.length + 1e-9);
    if (times.length > passes) {
      const [first] = times;
      wrong.push(
        `${times.length} times in ${results.length} fights, at most ${passes}: ${limit.text} · e.g. on seed ${first?.seed} in Combat round ${first?.round}: ${first?.who ?? 'a side'} ${first?.what}`,
      );
    }
  }
  return wrong;
}

/** Plays some benchmarks or Normal maps on every seed and reports each; returns whether all of them are passed. */
async function run(specs: readonly Judged[]): Promise<boolean> {
  const jobs: BenchmarkJob[] = specs.flatMap(({ id }) => seeds.map((seed) => ({ id, mode, seed, tried })));
  const results = await threads.run(jobs);
  let passed = true;
  for (const spec of specs) {
    const own = results.filter((each) => each.id === spec.id);
    const wrong = judge(spec, own);
    const mean = (of: (each: BenchmarkResult) => number): string =>
      (own.reduce((sum, each) => sum + of(each), 0) / own.length).toFixed(1);
    console.log(
      `  ${wrong.length === 0 ? '✓' : '✗'} ${spec.name} (${spec.id}) · out on average: ${mean((each) => each.out.agents)} Agents, ${mean((each) => each.out.enemies)} Enemies in ${mean((each) => each.rounds)} Combat rounds`,
    );
    for (const line of wrong) {
      console.log(`      ${line}`);
    }
    passed &&= wrong.length === 0;
  }
  return passed;
}

const started = performance.now();
const partial =
  values.only !== undefined || values.seed !== undefined || values.tiers !== undefined || tried.length > 0;
console.log(`Benchmark run · ${COMBAT_MODE_NAMES[mode]}${partial ? ' · a part, which judges nothing' : ''}`);
let ok = true;
if (values.only !== undefined) {
  const specs = [...TACTICAL_AI_BENCHMARKS, ...NORMAL_MAPS].filter((each) =>
    (values.only as string).split(',').includes(each.id),
  );
  if (specs.length === 0) {
    throw new Error(`There is no benchmark or Normal map ${values.only}.`);
  }
  ok = await run(specs);
} else {
  const last = values.tiers === undefined ? BENCHMARK_TIERS.length : Number(values.tiers);
  for (let tier = 1; tier <= last && ok; tier += 1) {
    console.log(`Benchmark tier ${tier}: ${BENCHMARK_TIERS[tier - 1]}`);
    ok = await run(TACTICAL_AI_BENCHMARKS.filter((each) => each.tier === tier));
    if (!ok) {
      console.log(`Not passed. Nothing after Benchmark tier ${tier} was played.`);
    }
  }
  if (ok && values.tiers === undefined) {
    console.log('Normal maps');
    ok = await run(NORMAL_MAPS);
  }
}
await threads.close();
if (!partial) {
  console.log(ok ? 'Passed: every Benchmark tier and every Normal map.' : 'Failed.');
}
console.log(`${((performance.now() - started) / 1000).toFixed(0)} s`);
process.exitCode = ok ? 0 : 1;
