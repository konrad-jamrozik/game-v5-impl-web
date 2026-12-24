/**
 * TBENCH, Benchmark run: the worker thread that `ai-benchmark.ts` hands each fight to. It plays one benchmark or one
 * Normal map on one seed, and returns which Benchmark expectations held and what nonsense there was, i.e. all that the report
 * needs of the fight.
 */
import type { CombatMode, Side } from '../src/engine/index.ts';
import { NORMAL_MAPS, TACTICAL_AI_BENCHMARKS } from '../src/web/tactics/benchmarks.ts';
import type { NonsenseKind, RecordedNonsense } from '../src/web/tactics/fight-record.ts';
import {
  beginDrill,
  beginOnMap,
  isBunched,
  isInTheOpen,
  openArena,
  recordFight,
  type Arena,
} from './ai-benchmark-record.ts';
import { serveJobs } from './side-by-side.ts';

/** One fight to play. */
export interface BenchmarkJob {
  /** The `id` of a Tactical AI benchmark or of a Normal map. */
  readonly id: string;
  readonly mode: CombatMode;
  readonly seed: string;
  /** Values to try in place of those of the content, each by its GDR and its property as a Tactical combat holds it. */
  readonly tried?: readonly {
    readonly of: 'ai' | 'strain' | 'detection';
    readonly property: string;
    readonly value: number;
  }[];
}

/** What the report needs of a fight. */
export interface BenchmarkResult extends BenchmarkJob {
  /** For each Benchmark expectation of it: whether it held; null for one about the other Combat mode. */
  readonly held: readonly (boolean | null)[];
  readonly won: Side | null;
  readonly rounds: number;
  /** How many of each side are out. */
  readonly out: Readonly<Record<Side, number>>;
  readonly nonsense: readonly RecordedNonsense[];
  /** At how many of its stops a side did what `NONSENSE` counts by stops, and how many stops it made. */
  readonly atStops: Readonly<Partial<Record<NonsenseKind, number>>>;
  readonly stops: number;
  readonly took: number;
}

/** The sides whose Combatants all have Hold position, of which nobody expects that they go anywhere. */
export const stillSides = (id: string): Side[] => {
  const benchmark = TACTICAL_AI_BENCHMARKS.find((each) => each.id === id);
  return benchmark === undefined
    ? []
    : (['agents', 'enemies'] as const).filter((side) =>
        benchmark[side].every((each) => each.stance === 'holdPosition'),
      );
};

/** Plays the fight of a job. */
export function play(opened: Arena, job: BenchmarkJob) {
  const { id, mode, seed, tried = [] } = job;
  const values = { ...opened.values };
  for (const { of, property, value } of tried) {
    if (!(property in values[of])) {
      throw new Error(`The ${of} values have no ${property}.`);
    }
    values[of] = { ...values[of], [property]: value } as never;
  }
  const arena: Arena = { ...opened, values };
  const benchmark = TACTICAL_AI_BENCHMARKS.find((each) => each.id === id);
  const map = NORMAL_MAPS.find((each) => each.id === id);
  const spec = benchmark ?? map;
  if (spec === undefined) {
    throw new Error(`There is no benchmark or Normal map ${id}.`);
  }
  const begun =
    benchmark === undefined
      ? beginOnMap(arena, map as (typeof NORMAL_MAPS)[number], mode, seed)
      : beginDrill(arena, benchmark, mode, seed);
  return {
    spec,
    fight: recordFight(arena, begun, { seed, rounds: spec.rounds, still: stillSides(id) }),
  };
}

let opened: Promise<Arena> | null = null;

serveJobs(async (job: BenchmarkJob): Promise<BenchmarkResult> => {
  const { spec, fight } = play(await (opened ??= openArena()), job);
  const still = stillSides(job.id);
  const stops = fight.stops.filter((stop) => !still.includes(stop.side));
  return {
    ...job,
    held: spec.expects.map((each) =>
      each.mode === undefined || each.mode === job.mode ? each.holds(fight) : null,
    ),
    won: fight.won,
    rounds: fight.rounds,
    out: {
      agents: fight.combatants.filter((each) => each.side === 'agents' && each.out !== null).length,
      enemies: fight.combatants.filter((each) => each.side === 'enemies' && each.out !== null).length,
    },
    nonsense: fight.nonsense,
    atStops: {
      inTheOpen: stops.filter(isInTheOpen).length,
      backTurned: stops.filter((stop) => stop.backTurned).length,
      bunched: stops.filter(isBunched).length,
    },
    stops: stops.length,
    took: fight.took,
  };
});
