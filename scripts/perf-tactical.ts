/**
 * PERF, Profiling a Tactical combat: plays the Tactical combat benchmark, or one CombatMap and seed of it, saves what it
 * measured as a Benchmark record, and prints a summary with a hash of the state each Tactical combat ends in, so that a
 * Performance change meant to change no rule is checked by equal hashes before and after.
 *
 * Usage: npm run perf:tactical [-- --profile] [--rounds <n>] [--label <text>] [--map <id>] [--seed <seed>]
 * [--seeds <count>] [--ai <version>] [--speed <speed>] [--slowest <n>] [--store <folder>] [--no-record] [--parallel]
 *
 * - `--profile` also plays the fights with the probes on, and the first two seeds of each once more under the sampling
 *   profiler of V8, each in a pass of its own, so that neither slows the times of the pass that measures them. See
 *   `perf-tactical-pass.ts`.
 * - `--rounds` plays the pass of the times so many times, by default 1. Each Tick then counts with the median of its
 *   times, so that what another program held up once is not taken for a slow Tick.
 * - `--label` names the run in the record, e.g. `--label "before the Tile short list"`.
 * - `--map` plays only that fight, `compound`, `town_block`, or `depot-hq` for the large fight, and `--seed` only
 *   that seed, e.g. `--seed 3`. `--seeds` plays only the first so many seeds, e.g. `--seeds 2` where a fight of 6
 *   seeds takes too long.
 * - `--ai` is the version of the Tactical AI that both sides have, `planning` or `tileScores`; without it, the one that a
 *   side has unless another is chosen.
 * - `--speed` advances as the Combat simulator V2 does at that Speed, e.g. `--speed 4`: each call takes the
 *   Tactical combat on by the Ticks that pass in a frame of 1/60 s, and its time is that of a frame rather than of a
 *   Tick. A Time Unit is then given the time of each call by the share of its Ticks that fall in it.
 * - `--slowest` is how many of the slowest Time Units of each fight `--profile` keeps whole, by default 3.
 * - `--store` is the folder of the records, as `perf-records.ts` tells, and `--no-record` saves none.
 * - `--parallel` plays the fights side by side, one worker thread for each up to the number of cores, for a hash
 *   check: it prints how each fight ended and the hash of its end state, in the same order and with the same hashes
 *   as without it, and no time, since such runs slow each other. It saves no record, and takes none of the options
 *   that time.
 *
 * The fights are those of `tactical-benchmark.ts`. Without `--speed`, each Tick is one call of
 * `advanceTacticalCombat`, and a Time Unit is the sum of its 10 Ticks.
 */
import { fork } from 'node:child_process';
import { join } from 'node:path';
import {
  TACTICAL_AI_VERSIONS,
  TIME_UNIT,
  USUAL_TACTICAL_AI_VERSION,
  selfTimeOf,
  type ProbeSpan,
  type TacticalAiVersion,
} from '../src/engine/index.ts';
import { functionTimesOf, type FunctionTime } from './cpu-profile.ts';
import { medianOf, openRecord, optionOf, spreadOf, type RecordBase, type Spread } from './perf-records.ts';
import {
  sumOfSpans,
  type Collections,
  type PassKind,
  type PassRequest,
  type PassedFight,
  type SlowTimeUnit,
} from './perf-tactical-pass.ts';
import { sideBySide } from './side-by-side.ts';
import { BENCHMARK, SEEDS, benchmarkJobs, type FightEnd, type FightJob } from './tactical-benchmark.ts';

/** A Performance target of PERF that a fight of the benchmark is measured against, in milliseconds. */
export interface FightTarget {
  readonly of: 'tick' | 'timeUnit';
  readonly measure: 'mean' | 'slowest';
  readonly limit: number;
}

/** The Performance targets of the rules of a Tactical combat, by the fight. */
const TARGETS: Readonly<Record<string, readonly FightTarget[]>> = {
  compound: [{ of: 'tick', measure: 'slowest', limit: 30 }],
  town_block: [{ of: 'tick', measure: 'slowest', limit: 30 }],
  'depot-hq': [
    { of: 'timeUnit', measure: 'mean', limit: 50 },
    { of: 'timeUnit', measure: 'slowest', limit: 100 },
  ],
};

/** What a record says of one fight of the benchmark, over all its seeds. Times are in milliseconds. */
export interface FightNumbers {
  readonly id: string;
  readonly map: string;
  readonly agents: number;
  readonly enemies: number;
  readonly seeds: readonly (FightEnd & { readonly timeUnit: Spread })[];
  readonly targets: readonly (FightTarget & { readonly measured: number; readonly met: boolean })[];
  /** Of each call: a Tick, or a frame where the run has a Speed. */
  readonly tick: Spread;
  readonly timeUnit: Spread;
  /** How many Time Units took longer than 50 ms and than 100 ms. */
  readonly over50: number;
  readonly over100: number;
  readonly machineSpeed: number;
  /** The mean Time Unit at a Machine speed of 1, by which runs at other times or on other machines compare. */
  readonly timeUnitAtFullSpeed: number;
  readonly busyThreads: number;
  readonly collections: Collections;
  /** From the pass `probes`; null without `--profile`. */
  readonly probes: {
    readonly timeUnit: Spread;
    /** How much longer the fight took with the probes on, at the same Machine speed: 0.1 is a tenth longer. */
    readonly overhead: number;
    readonly spans: ProbeSpan;
    readonly slowest: readonly Omit<SlowTimeUnit, 'occurrences'>[];
  } | null;
  /** From the pass `functions`; null without `--profile`. */
  readonly functions: {
    readonly seeds: readonly string[];
    /** The time sampled, without waiting. */
    readonly time: number;
    readonly times: readonly FunctionTime[];
  } | null;
}

/** The `run.json` of a run of this script. */
export interface TacticalRecord extends RecordBase {
  readonly kind: 'tactical';
  readonly benchmark: {
    /** Whether every fight was played on every seed, a Tick a call. */
    readonly full: boolean;
    /** The version of the Tactical AI that both sides have; absent in a record of before there were two. */
    readonly aiVersion?: TacticalAiVersion;
    readonly speed: number | null;
    readonly rounds: number;
    readonly profiled: boolean;
  };
  readonly fights: readonly FightNumbers[];
}

/** The file `time-units.json.gz`: each fight on each seed, with the time of each of its Time Units. */
export interface TimeUnitsDetail {
  readonly fight: string;
  readonly seed: string;
  readonly timeUnits: readonly number[];
  readonly probedTimeUnits: readonly number[] | null;
  /** The self time of each span in each Time Unit, by its path. */
  readonly parts: Readonly<Record<string, readonly number[]>> | null;
}

/** How many functions of a fight `run.json` keeps; the `.cpuprofile` files hold them all. */
const FUNCTIONS_KEPT = 60;
/** How many seeds of each fight the pass `functions` plays. */
const SAMPLED_SEEDS = 2;

/** Runs a pass in a process of its own and returns what it measured of each job, in order. */
function runPass(request: PassRequest, done: (fight: PassedFight) => void): Promise<PassedFight[]> {
  return new Promise((resolve, reject) => {
    const pass = fork(join(import.meta.dirname, 'perf-tactical-pass.ts'), { serialization: 'advanced' });
    const fights: PassedFight[] = [];
    let failure: string | null = null;
    pass.on('message', (message: { readonly fight: PassedFight } | { readonly error: string }) => {
      if ('error' in message) {
        failure = message.error;
        return;
      }
      fights.push(message.fight);
      done(message.fight);
    });
    pass.on('error', reject);
    pass.on('exit', (code) => {
      if (failure !== null || fights.length < request.jobs.length) {
        reject(new Error(`The pass ${request.kind} failed: ${failure ?? `it ended with code ${code}`}`));
      } else {
        resolve(fights);
      }
    });
    pass.send(request);
  });
}

const ms = (milliseconds: number): string => `${milliseconds.toFixed(milliseconds < 10 ? 2 : 1)} ms`;
const share = (part: number, whole: number): string =>
  `${((100 * part) / Math.max(whole, 1e-9)).toFixed(1)}%`;
const sum = (values: readonly number[]): number => values.reduce((total, each) => total + each, 0);
/** To a thousandth, so that the files hold no digits that mean nothing. */
const rounded = (values: readonly number[]): number[] => values.map((each) => Math.round(each * 1000) / 1000);

/** The line that says how a fight ended. */
const endLine = (end: FightEnd, call: string): string =>
  `${end.map} seed ${end.seed}: ${end.outcome} at ${end.endTime / TIME_UNIT} TU, ${end.calls} ` +
  `${call}s, state hash ${end.hash.slice(0, 16)}`;

/** The rounds of one fight as one: each call and each Time Unit with the median of its times. */
function medianRound(rounds: readonly PassedFight[]): PassedFight {
  const [first] = rounds;
  if (first === undefined) {
    throw new Error('A fight has no round.');
  }
  const middle = (timesOf: (fight: PassedFight) => readonly number[]): number[] =>
    timesOf(first).map((_time, at) => medianOf(rounds.map((round) => timesOf(round)[at] ?? 0)));
  return {
    ...first,
    calls: middle((fight) => fight.calls),
    timeUnits: middle((fight) => fight.timeUnits),
    collections: {
      count: medianOf(rounds.map((round) => round.collections.count)),
      time: medianOf(rounds.map((round) => round.collections.time)),
      longest: medianOf(rounds.map((round) => round.collections.longest)),
    },
    machineSpeeds: rounds.flatMap((round) => round.machineSpeeds),
    busyThreads: medianOf(rounds.map((round) => round.busyThreads)),
  };
}

/** The slowest Time Units as a Chrome trace, each a process of its own from the time 0, to be laid side by side. */
function traceOf(
  fights: readonly { readonly fight: string; readonly slowest: readonly SlowTimeUnit[] }[],
): string {
  const events: object[] = [];
  let pid = 0;
  for (const { fight, slowest } of fights) {
    for (const slow of slowest) {
      pid += 1;
      const name = `${fight} seed ${slow.seed}, Time Unit ${slow.timeUnit}: ${ms(slow.milliseconds)}`;
      events.push({ ph: 'M', name: 'process_name', pid, tid: 1, args: { name } });
      const from = slow.occurrences.reduce((least, each) => Math.min(least, each.start), Infinity);
      for (const each of slow.occurrences) {
        events.push({
          ph: 'X',
          name: each.name,
          pid,
          tid: 1,
          ts: Math.round((each.start - from) * 1e6) / 1000,
          dur: Math.round(each.time * 1e6) / 1000,
        });
      }
    }
  }
  return JSON.stringify({ traceEvents: events, displayTimeUnit: 'ms' });
}

/** Prints the spans that took at least a hundredth of the time, each under the one it lies in. */
function printSpans(span: ProbeSpan, whole: number, depth: number): void {
  for (const within of [...span.within].sort((a, b) => b.time - a.time)) {
    if (within.time >= whole / 100) {
      const counters = Object.entries(within.counters).map(([name, count]) => `${name} ${count}`);
      console.log(
        `    ${'  '.repeat(depth)}${within.name.padEnd(34 - 2 * depth)} ${share(within.time, whole).padStart(6)}` +
          `  self ${share(selfTimeOf(within), whole).padStart(6)}  ${String(within.count).padStart(9)}×` +
          (counters.length === 0 ? '' : `  ${counters.join(', ')}`),
      );
      printSpans(within, whole, depth + 1);
    }
  }
}

async function main(): Promise<void> {
  const profiled = process.argv.includes('--profile');
  const speedOption = optionOf('speed');
  const speed = speedOption === undefined ? null : Number(speedOption);
  if (speed !== null && !(speed > 0)) {
    throw new Error('--speed takes a Speed above 0, e.g. 4.');
  }
  const rounds = Number(optionOf('rounds') ?? 1);
  if (!(Number.isInteger(rounds) && rounds > 0)) {
    throw new Error('--rounds takes a whole number above 0, e.g. 3.');
  }
  const aiOption = optionOf('ai') ?? USUAL_TACTICAL_AI_VERSION;
  const aiVersion = TACTICAL_AI_VERSIONS.find((version) => version === aiOption);
  if (aiVersion === undefined) {
    throw new Error(`--ai takes ${TACTICAL_AI_VERSIONS.join(' or ')}.`);
  }
  const seedCount = Number(optionOf('seeds') ?? SEEDS.length);
  const jobs = benchmarkJobs(optionOf('map'), optionOf('seed'), seedCount, aiVersion);
  if (jobs.length === 0) {
    throw new Error('The benchmark has no such fight or seed.');
  }
  /** What one call is called: a Tick, or a frame where `--speed` is given. */
  const call = speed === null ? 'Tick' : 'Frame';

  if (process.argv.includes('--parallel')) {
    if (speed !== null || profiled || rounds > 1) {
      throw new Error('--parallel times nothing, so it takes no --speed, no --profile, and no --rounds.');
    }
    await sideBySide<FightEnd>(new URL('./perf-tactical-fight.ts', import.meta.url), jobs, (end) =>
      console.log(endLine(end, call)),
    );
    return;
  }

  const record = openRecord('tactical');
  const request = (kind: PassKind, of: readonly FightJob[] = jobs): PassRequest => ({
    kind,
    jobs: of,
    speed,
    slowest: Number(optionOf('slowest') ?? 3),
  });
  const say = (pass: string) => (fight: PassedFight) =>
    console.log(
      `${pass}: ${endLine(fight.end, call)}, Time Unit mean ${ms(spreadOf(fight.timeUnits).mean)}, ` +
        `Machine speed ${medianOf(fight.machineSpeeds).toFixed(2)}`,
    );

  const timed: PassedFight[][] = [];
  for (let round = 1; round <= rounds; round += 1) {
    timed.push(await runPass(request('times'), say(rounds === 1 ? 'times' : `times ${round}`)));
  }
  const probed = profiled ? await runPass(request('probes'), say('probes')) : null;
  const sampledJobs = jobs.filter(
    (job) => jobs.filter((each) => each.fight === job.fight).indexOf(job) < SAMPLED_SEEDS,
  );
  const sampled = profiled ? await runPass(request('functions', sampledJobs), say('functions')) : null;

  const ofJob = (pass: readonly PassedFight[], { fight, seed }: Omit<FightJob, 'aiVersion'>): PassedFight[] =>
    pass.filter(({ end }) => end.map === fight && end.seed === seed);
  for (const job of jobs) {
    const hashes = [...timed, probed ?? [], sampled ?? []].flatMap((pass) =>
      ofJob(pass, job).map(({ end }) => end.hash),
    );
    if (new Set(hashes).size !== 1) {
      throw new Error(
        `${job.fight} seed ${job.seed} ended in different states in the passes, so a probe or the order of the ` +
          'fights changes a rule.',
      );
    }
  }
  const played = jobs.map((job) => medianRound(timed.flatMap((round) => ofJob(round, job))));

  const fights = BENCHMARK.filter((fight) => jobs.some((job) => job.fight === fight.id)).map(
    (fight): FightNumbers => {
      const inFight = (passed: PassedFight): boolean => passed.end.map === fight.id;
      const seeds = played.filter(inFight);
      const timeUnits = seeds.flatMap((each) => each.timeUnits);
      const tick = spreadOf(seeds.flatMap((each) => each.calls));
      const timeUnit = spreadOf(timeUnits);
      const machineSpeed = medianOf(seeds.flatMap((each) => each.machineSpeeds));
      const withProbes = probed?.filter(inFight) ?? null;
      const withSamples = sampled?.filter(inFight) ?? null;
      let probes: FightNumbers['probes'] = null;
      if (withProbes !== null) {
        const spread = spreadOf(withProbes.flatMap((each) => each.timeUnits));
        const probedSpeed = medianOf(withProbes.flatMap((each) => each.machineSpeeds));
        probes = {
          timeUnit: spread,
          overhead: (spread.mean * probedSpeed) / (timeUnit.mean * machineSpeed) - 1,
          spans: sumOfSpans(withProbes.flatMap((each) => (each.spans === null ? [] : [each.spans]))),
          slowest: slowestOf(withProbes).map(({ seed, timeUnit: at, milliseconds }) => ({
            seed,
            timeUnit: at,
            milliseconds,
          })),
        };
      }
      let functions: FightNumbers['functions'] = null;
      if (withSamples !== null) {
        const byFunction = new Map<string, FunctionTime>();
        for (const each of withSamples.flatMap(({ profile }) =>
          profile === null ? [] : functionTimesOf(profile),
        )) {
          const key = `${each.name} ${each.file}:${each.line}`;
          const before = byFunction.get(key);
          byFunction.set(key, {
            ...each,
            self: each.self + (before?.self ?? 0),
            total: each.total + (before?.total ?? 0),
          });
        }
        const times = [...byFunction.values()].sort((a, b) => b.self - a.self);
        functions = {
          seeds: withSamples.map(({ end }) => end.seed),
          time: sum(times.map((each) => each.self)),
          times: times.slice(0, FUNCTIONS_KEPT),
        };
      }
      return {
        id: fight.id,
        map: fight.map,
        agents: seeds[0]?.end.agents ?? 0,
        enemies: seeds[0]?.end.enemies ?? 0,
        seeds: seeds.map((each) => ({ ...each.end, timeUnit: spreadOf(each.timeUnits) })),
        targets: (speed === null ? (TARGETS[fight.id] ?? []) : []).map((target) => {
          const measured = (target.of === 'tick' ? tick : timeUnit)[target.measure];
          return { ...target, measured, met: measured <= target.limit };
        }),
        tick,
        timeUnit,
        over50: timeUnits.filter((time) => time > 50).length,
        over100: timeUnits.filter((time) => time > 100).length,
        machineSpeed,
        timeUnitAtFullSpeed: timeUnit.mean * machineSpeed,
        busyThreads: medianOf(seeds.map((each) => each.busyThreads)),
        collections: {
          count: sum(seeds.map((each) => each.collections.count)),
          time: sum(seeds.map((each) => each.collections.time)),
          longest: Math.max(...seeds.map((each) => each.collections.longest)),
        },
        probes,
        functions,
      };
    },
  );

  function slowestOf(passed: readonly PassedFight[]): SlowTimeUnit[] {
    return passed
      .flatMap((each) => each.slowest)
      .sort((a, b) => b.milliseconds - a.milliseconds)
      .slice(0, request('probes').slowest);
  }

  for (const fight of fights) {
    console.log(
      `\n${fight.id} (${fight.agents} against ${fight.enemies}, ${fight.seeds.length} seeds` +
        `${speed === null ? '' : `, Speed ${speed}×`}): ` +
        `${call} mean ${ms(fight.tick.mean)}, 99th percentile ${ms(fight.tick.p99)}, slowest ${ms(fight.tick.slowest)}; ` +
        `Time Unit mean ${ms(fight.timeUnit.mean)}, 99th percentile ${ms(fight.timeUnit.p99)}, ` +
        `slowest ${ms(fight.timeUnit.slowest)}, ${fight.over100} of ${fight.timeUnit.count} over 100 ms`,
    );
    console.log(
      `  Machine speed ${fight.machineSpeed.toFixed(2)}, so a Time Unit takes ${ms(fight.timeUnitAtFullSpeed)} on ` +
        `average at full speed; ${fight.busyThreads.toFixed(1)} threads of the machine busy; garbage collection ` +
        `${share(fight.collections.time, fight.timeUnit.mean * fight.timeUnit.count)} of the time, the longest ` +
        ms(fight.collections.longest),
    );
    for (const target of fight.targets) {
      console.log(
        `  ${target.met ? 'meets' : 'MISSES'} the target of ${target.limit} ms for the ${target.measure} ` +
          `${target.of === 'tick' ? 'Tick' : 'Time Unit'}: ${ms(target.measured)}`,
      );
    }
    if (fight.probes !== null) {
      const whole = fight.probes.timeUnit.mean * fight.probes.timeUnit.count;
      const inSpans = sum(fight.probes.spans.within.map((each) => each.time));
      console.log(
        `  Where the time goes, in shares of it; the probes cost ${(100 * fight.probes.overhead).toFixed(0)}%, and ` +
          `${share(whole - inSpans, whole)} lies outside every span:`,
      );
      printSpans(fight.probes.spans, whole, 0);
      for (const slow of fight.probes.slowest) {
        console.log(
          `  slow Time Unit: seed ${slow.seed}, Time Unit ${slow.timeUnit}, ${ms(slow.milliseconds)}`,
        );
      }
    }
    if (fight.functions !== null) {
      console.log(`  Functions by self time, seeds ${fight.functions.seeds.join(' and ')}:`);
      for (const each of fight.functions.times.slice(0, 15)) {
        console.log(
          `    ${each.name.padEnd(32)} ${share(each.self, fight.functions.time).padStart(6)}  with what it calls ` +
            `${share(each.total, fight.functions.time).padStart(6)}  ${each.file}:${each.line}`,
        );
      }
    }
  }

  if (record === null) {
    return;
  }
  record.write(
    'ticks.json.gz',
    'Each fight on each seed, with the time of each call of advanceTacticalCombat in milliseconds, for each round.',
    JSON.stringify(
      jobs.map((job) => ({
        fight: job.fight,
        seed: job.seed,
        rounds: timed.flatMap((round) => ofJob(round, job).map((each) => rounded(each.calls))),
      })),
    ),
  );
  record.write(
    'time-units.json.gz',
    'Each fight on each seed, with the time of each Time Unit in milliseconds and, with --profile, the self time of ' +
      'each span in each Time Unit.',
    JSON.stringify(
      played.map((each): TimeUnitsDetail => {
        const [withProbes] = ofJob(probed ?? [], { fight: each.end.map, seed: each.end.seed });
        return {
          fight: each.end.map,
          seed: each.end.seed,
          timeUnits: rounded(each.timeUnits),
          probedTimeUnits: withProbes === undefined ? null : rounded(withProbes.timeUnits),
          parts:
            withProbes === undefined || withProbes.parts === null
              ? null
              : Object.fromEntries(
                  Object.entries(withProbes.parts).map(([path, times]) => [path, rounded(times)]),
                ),
        };
      }),
    ),
  );
  if (probed !== null) {
    record.write(
      'slowest.trace.json.gz',
      'A Chrome trace of the slowest Time Units of each fight, with every occurrence of a span; open it at ' +
        'ui.perfetto.dev.',
      traceOf(
        fights.map((fight) => ({
          fight: fight.id,
          slowest: slowestOf(probed.filter(({ end }) => end.map === fight.id)),
        })),
      ),
    );
  }
  for (const { end, profile } of sampled ?? []) {
    record.write(
      `functions-${end.map}-seed-${end.seed}.cpuprofile`,
      `The sampled profile of ${end.map} on the seed ${end.seed}; open it in the DevTools of Chrome, under Performance.`,
      JSON.stringify(profile),
    );
  }
  const numbers: Omit<TacticalRecord, keyof RecordBase> = {
    benchmark: {
      full: speed === null && jobs.length === BENCHMARK.length * SEEDS.length,
      aiVersion,
      speed,
      rounds,
      profiled,
    },
    fights,
  };
  console.log(`\nSaved as ${record.finish(numbers)}`);
}

if (process.argv[1] === import.meta.filename) {
  await main();
}
