/**
 * PERF, Benchmark records: one pass of `perf-tactical.ts` over the fights of the benchmark, in a process of its own, so
 * that each pass starts as cold as the next and none is made faster by what an earlier one warmed up.
 *
 * - `times` plays the fights with nothing turned on, and is the only pass whose times say how fast the game is.
 * - `probes` plays them with the probes on and keeps the tree of their spans, the self time of each span in each Time
 *   Unit, and every occurrence of a span in the slowest Time Units. The probes cost time of their own, so its times
 *   are read as shares.
 * - `functions` plays them under the sampling profiler of V8, which says which functions the time goes to.
 *
 * Every pass plays the same fights to the same end states, whose hashes `perf-tactical.ts` compares.
 */
import { Session } from 'node:inspector/promises';
import { PerformanceObserver } from 'node:perf_hooks';
import {
  TICK,
  TIME_UNIT,
  selfTimeOf,
  setTacticalProbes,
  takeTacticalOccurrences,
  takeTacticalSpans,
  type ProbeOccurrence,
  type ProbeSpan,
  type TacticalCombatState,
} from '../src/engine/index.ts';
import { ticksOver } from '../src/web/combat-v2/combat-model.ts';
import { withinCheckout, type CpuProfile } from './cpu-profile.ts';
import { machineSpeed, startLoad } from './perf-records.ts';
import { fightEnd, openBenchmark, value, type FightEnd, type FightJob } from './tactical-benchmark.ts';

export type PassKind = 'times' | 'probes' | 'functions';

/** What `perf-tactical.ts` asks of a pass. */
export interface PassRequest {
  readonly kind: PassKind;
  readonly jobs: readonly FightJob[];
  /** The Speed at which the Combat simulator V2 would advance, in calls of a frame each; null for a Tick a call. */
  readonly speed: number | null;
  /** How many of the slowest Time Units of each fight the pass `probes` keeps whole. */
  readonly slowest: number;
}

/** A slow Time Unit, with every occurrence of a span in it. */
export interface SlowTimeUnit {
  readonly seed: string;
  readonly timeUnit: number;
  readonly milliseconds: number;
  readonly occurrences: readonly ProbeOccurrence[];
}

/** The garbage collections during a fight, in milliseconds. */
export interface Collections {
  readonly count: number;
  readonly time: number;
  readonly longest: number;
}

/** What a pass measured of one fight. Times are in milliseconds. */
export interface PassedFight {
  readonly end: FightEnd;
  /** The time of each call of `advanceTacticalCombat`: a Tick, or a frame where a Speed is given. */
  readonly calls: readonly number[];
  readonly timeUnits: readonly number[];
  readonly collections: Collections;
  /** The Machine speed before the fight, and after about each 100 Time Units. */
  readonly machineSpeeds: readonly number[];
  readonly busyThreads: number;
  /** From the pass `probes`, else null. */
  readonly spans: ProbeSpan | null;
  /** From the pass `probes`: the self time of each span in each Time Unit, by its path, e.g. `tick.decisions/tai.react`. */
  readonly parts: Readonly<Record<string, readonly number[]>> | null;
  readonly slowest: readonly SlowTimeUnit[];
  /** From the pass `functions`, else null. */
  readonly profile: CpuProfile | null;
}

/** The time of a frame of the Combat simulator V2, in milliseconds. */
const FRAME = 1000 / 60;
/** After how many Time Units the Machine speed is measured again. */
const SPEED_EVERY = 100;
/** How far apart the samples of the pass `functions` lie, in microseconds. */
const SAMPLING_INTERVAL = 500;

/** A tree of spans that others are added to. */
interface SpanSum {
  readonly name: string;
  count: number;
  time: number;
  readonly counters: Record<string, number>;
  readonly within: SpanSum[];
}

const noSpans = (name: string): SpanSum => ({ name, count: 0, time: 0, counters: {}, within: [] });

/** Adds a tree of spans to another, span by span. */
export function addSpans(into: SpanSum, spans: ProbeSpan): void {
  into.count += spans.count;
  into.time += spans.time;
  for (const [name, count] of Object.entries(spans.counters)) {
    into.counters[name] = (into.counters[name] ?? 0) + count;
  }
  for (const span of spans.within) {
    let sum = into.within.find((each) => each.name === span.name);
    if (sum === undefined) {
      sum = noSpans(span.name);
      into.within.push(sum);
    }
    addSpans(sum, span);
  }
}

/** Several trees of spans as one. */
export function sumOfSpans(trees: readonly ProbeSpan[]): ProbeSpan {
  const sum = noSpans('');
  for (const tree of trees) {
    addSpans(sum, tree);
  }
  return sum;
}

/** Lets the observer of garbage collections hear of those so far. */
const eventLoopTurn = (): Promise<void> => new Promise((done) => setImmediate(done));

async function playFights(request: PassRequest, done: (fight: PassedFight) => Promise<void>): Promise<void> {
  const benchmark = await openBenchmark();
  let collections: { duration: number }[] = [];
  const observer = new PerformanceObserver((list) => {
    collections.push(...list.getEntries());
  });
  observer.observe({ entryTypes: ['gc'] });
  const session = new Session();
  if (request.kind === 'functions') {
    session.connect();
    await session.post('Profiler.enable');
    await session.post('Profiler.setSamplingInterval', { interval: SAMPLING_INTERVAL });
  }
  const probed = request.kind === 'probes';

  const play = async (job: FightJob): Promise<PassedFight> => {
    let state: TacticalCombatState = benchmark.begin(job.fight, job.seed);
    const calls: number[] = [];
    const timeUnits: number[] = [];
    const spans = noSpans('');
    const parts = new Map<string, number[]>();
    const slowest: SlowTimeUnit[] = [];
    const machineSpeeds = [machineSpeed()];
    let timeUnit = 0;
    let leftover = 0;
    await eventLoopTurn();
    collections = [];
    if (request.kind === 'functions') {
      await session.post('Profiler.start');
    }
    if (probed) {
      setTacticalProbes(() => performance.now(), true);
    }
    const load = startLoad();

    const endTimeUnit = async (): Promise<void> => {
      const milliseconds = timeUnit;
      const at = timeUnits.length;
      timeUnits.push(milliseconds);
      timeUnit = 0;
      if (probed) {
        const tree = takeTacticalSpans();
        addSpans(spans, tree);
        const keep = (span: ProbeSpan, path: string): void => {
          for (const within of span.within) {
            const name = path === '' ? within.name : `${path}/${within.name}`;
            let times = parts.get(name);
            if (times === undefined) {
              times = [];
              parts.set(name, times);
            }
            times[at] = selfTimeOf(within);
            keep(within, name);
          }
        };
        keep(tree, '');
        const occurrences = takeTacticalOccurrences();
        if (slowest.length < request.slowest || milliseconds > (slowest.at(-1)?.milliseconds ?? 0)) {
          slowest.push({ seed: job.seed, timeUnit: at, milliseconds, occurrences });
          slowest.sort((a, b) => b.milliseconds - a.milliseconds);
          slowest.length = Math.min(slowest.length, request.slowest);
        }
      }
      if (request.kind !== 'functions' && timeUnits.length % SPEED_EVERY === 0) {
        machineSpeeds.push(machineSpeed());
        await eventLoopTurn();
      }
    };

    while (state.stage === 'fight') {
      const time = state.time;
      let count = 1;
      if (request.speed !== null) {
        const over = ticksOver(leftover, FRAME, request.speed);
        leftover = over.leftover;
        count = over.ticks;
        if (count === 0) {
          continue;
        }
      }
      const began = performance.now();
      state = value(benchmark.tools.advanceTacticalCombat(state, count));
      const milliseconds = performance.now() - began;
      calls.push(milliseconds);
      // Each Tick the call made counts for an equal share of its time.
      for (let at = time; at < state.time; at += TICK) {
        timeUnit += milliseconds / ((state.time - time) / TICK);
        if ((at + TICK) % TIME_UNIT === 0) {
          await endTimeUnit();
        }
      }
    }
    if (timeUnit > 0) {
      await endTimeUnit();
    }
    const busyThreads = load();
    setTacticalProbes(null);
    let profile: CpuProfile | null = null;
    if (request.kind === 'functions') {
      const stopped = await session.post('Profiler.stop');
      profile = withinCheckout(stopped.profile as unknown as CpuProfile);
    }
    await eventLoopTurn();
    return {
      end: fightEnd(job.fight, job.seed, state, calls.length),
      calls,
      timeUnits,
      collections: {
        count: collections.length,
        time: collections.reduce((sum, each) => sum + each.duration, 0),
        longest: Math.max(0, ...collections.map((each) => each.duration)),
      },
      machineSpeeds,
      busyThreads,
      spans: probed ? spans : null,
      parts: probed
        ? Object.fromEntries(
            [...parts].map(([path, times]) => [path, timeUnits.map((_time, at) => times[at] ?? 0)]),
          )
        : null,
      slowest,
      profile,
    };
  };

  for (const job of request.jobs) {
    await done(await play(job));
  }
  observer.disconnect();
}

// `perf-tactical.ts` also imports this file, for its types and `sumOfSpans`; only as a process of its own it plays.
if (process.argv[1] === import.meta.filename) {
  /** Sends a message and waits until it has left, since a process that ends drops what it still holds. */
  const send = (message: { readonly fight: PassedFight } | { readonly error: string }): Promise<void> =>
    new Promise((sent, failed) => {
      process.send?.(message, undefined, undefined, (error: Error | null) =>
        error === null ? sent() : failed(error),
      );
    });
  process.once('message', (request) => {
    playFights(request as PassRequest, (fight) => send({ fight }))
      .catch((error: unknown) =>
        send({ error: error instanceof Error ? (error.stack ?? error.message) : String(error) }),
      )
      .finally(() => process.disconnect?.());
  });
}
