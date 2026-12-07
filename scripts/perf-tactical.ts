/**
 * PERF, Profiling a Tactical combat: plays the Tactical combat benchmark, or one CombatMap and seed of it, and prints
 * the times of its Ticks and its Time Units, with the probes of its slowest Ticks while profiling is on, and a hash of
 * the state each Tactical combat ends in, so that a Performance change meant to change no rule is checked by equal
 * hashes before and after.
 *
 * Usage: npm run perf:tactical [-- --map <id>] [--seed <seed>] [--profile] [--slowest <n>] [--json <file>]
 *
 * - `--map` plays only that CombatMap, `compound` or `town_block`, and `--seed` only that seed, e.g. `--seed 3`.
 * - `--profile` turns the probes on, which costs time of its own, and prints their totals for each CombatMap and
 *   those of the `--slowest` Ticks, by default 3.
 * - `--json` also writes every time measured and every hash to a file, for comparing two versions.
 *
 * The Tactical combat benchmark: the Tactical AI plays both sides through the Session API, to the end, over the seeds
 * 1 to 6: 6 against 6 on the CombatMap `compound`, and 8 against 8 on `town_block`. The Agents are those of the first
 * DetachedCombatTeam, and the Enemies those of the first MissionSiteArchetype, each repeated in its order until the
 * side is full, and each Combatant carries one of each Explosive that is thrown, as the setup of the Combat simulator
 * V2 opens. Each Tick is one call of `advanceTacticalCombat`, as a frame of the Combat simulator V2 at the Speed 1×
 * makes about one, and a Time Unit is the sum of its 10 Ticks.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import {
  MemoryStorage,
  TICK,
  TIME_UNIT,
  createEngine,
  setTacticalProbes,
  takeTacticalProbes,
  type ProbeTotal,
  type TacticalCombatState,
} from '../src/engine/index.ts';
import { agentRowsOfTeam, enemyRow, numbersOf } from '../src/web/combat-simulator.ts';

/** The CombatMaps of the benchmark, each with the number of Combatants of each side. */
const BENCHMARK: readonly { readonly map: string; readonly each: number }[] = [
  { map: 'compound', each: 6 },
  { map: 'town_block', each: 8 },
];
const SEEDS = ['1', '2', '3', '4', '5', '6'];

function option(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : process.argv[at + 1];
}
const onlyMap = option('map');
const onlySeed = option('seed');
const profile = process.argv.includes('--profile');
const slowestShown = Number(option('slowest') ?? 3);
const jsonFile = option('json');

let id = 0;
const engine = await createEngine({
  storage: new MemoryStorage(),
  newId: () => `id-${(id += 1)}`,
  randomNumbers: (n) => new Array<number>(n).fill(7),
});
const tools = engine.session.combatSimulator;

function value<T>(
  result:
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly error: { readonly message: string } },
): T {
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.value;
}

const content = value(tools.getContent());
const maps = value(tools.getCombatMaps());
const explosives = value(tools.getExplosives());
const carried = Object.fromEntries(
  explosives.filter((explosive) => explosive.delivery === 'thrown').map((explosive) => [explosive.id, 1]),
);
const agentRows = agentRowsOfTeam(content, content.teams[0]?.id ?? '');
const enemyRows = (content.missionSiteArchetypes[0]?.enemies ?? []).map((archetype) =>
  enemyRow(content, archetype),
);

/** The setup of one Tactical combat of the benchmark. */
function setupOf(mapId: string, each: number, seed: string) {
  const map = maps.find((item) => item.id === mapId);
  if (map === undefined) {
    throw new Error(`The Game build has no CombatMap ${mapId}.`);
  }
  const weaponOf = (archetype: string) =>
    content.enemyArchetypes.find((item) => item.id === archetype)?.weapon ?? '';
  return {
    map,
    agents: Array.from({ length: each }, (_, index) => {
      const row = agentRows[index % agentRows.length];
      if (row === undefined) {
        throw new Error('The first DetachedCombatTeam has no Agent.');
      }
      return {
        name: `Agent ${index + 1}`,
        ...numbersOf(row.values),
        weapon: row.weapon,
        explosives: carried,
      };
    }),
    enemies: Array.from({ length: each }, (_, index) => {
      const row = enemyRows[index % enemyRows.length];
      if (row === undefined) {
        throw new Error('The first MissionSiteArchetype has no Enemy.');
      }
      return {
        name: `Enemy ${index + 1}`,
        ...numbersOf(row.values),
        weapon: weaponOf(row.archetype),
        explosives: carried,
      };
    }),
    seed,
  };
}

/** One Tick that was measured, with the probes of it while profiling is on. */
interface TickTime {
  readonly seed: string;
  readonly time: number;
  readonly milliseconds: number;
  readonly probes: Readonly<Record<string, ProbeTotal>> | null;
}

interface CombatResult {
  readonly map: string;
  readonly seed: string;
  readonly outcome: string;
  readonly endTime: number;
  readonly hash: string;
  readonly ticks: readonly number[];
  readonly timeUnits: readonly number[];
}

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

/**
 * Plays one Tactical combat to its end, one Tick at a time, keeps the slowest Ticks among `slowest`, and adds the
 * probes of every Tick to `totals`.
 */
function play(
  mapId: string,
  each: number,
  seed: string,
  slowest: TickTime[],
  totals: Record<string, { count: number; time: number }>,
): CombatResult {
  let state: TacticalCombatState = value(tools.startTacticalCombat(setupOf(mapId, each, seed)));
  state = value(tools.applyTacticalInput(state, { kind: 'begin' }));
  const ticks: number[] = [];
  const timeUnits: number[] = [];
  let timeUnit = 0;
  while (state.stage === 'fight') {
    const time = state.time;
    if (profile) {
      takeTacticalProbes();
    }
    const began = performance.now();
    state = value(tools.advanceTacticalCombat(state, 1));
    const milliseconds = performance.now() - began;
    const probes = profile ? takeTacticalProbes() : null;
    if (probes !== null) {
      addProbes(totals, probes);
    }
    ticks.push(milliseconds);
    timeUnit += milliseconds;
    if ((time + TICK) % TIME_UNIT === 0 || state.stage !== 'fight') {
      timeUnits.push(timeUnit);
      timeUnit = 0;
    }
    const least = slowest.length < slowestShown ? -1 : (slowest.at(-1)?.milliseconds ?? -1);
    if (milliseconds > least && slowestShown > 0) {
      slowest.push({ seed, time, milliseconds, probes });
      slowest.sort((a, b) => b.milliseconds - a.milliseconds);
      slowest.length = Math.min(slowest.length, slowestShown);
    }
  }
  return {
    map: mapId,
    seed,
    outcome: state.outcome ?? 'none',
    endTime: state.time,
    hash: createHash('sha256').update(JSON.stringify(state)).digest('hex'),
    ticks,
    timeUnits,
  };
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

if (profile) {
  setTacticalProbes(() => performance.now());
}
const results: CombatResult[] = [];
for (const { map, each } of BENCHMARK.filter((item) => onlyMap === undefined || item.map === onlyMap)) {
  const slowest: TickTime[] = [];
  const totals: Record<string, { count: number; time: number }> = {};
  const played: CombatResult[] = [];
  for (const seed of SEEDS.filter((item) => onlySeed === undefined || item === onlySeed)) {
    const result = play(map, each, seed, slowest, totals);
    played.push(result);
    console.log(
      `${map} seed ${seed}: ${result.outcome} at ${result.endTime / TIME_UNIT} TU, ${result.ticks.length} Ticks, ` +
        `state hash ${result.hash.slice(0, 16)}`,
    );
  }
  results.push(...played);
  const ticks = measures(played.flatMap((result) => result.ticks));
  const units = measures(played.flatMap((result) => result.timeUnits));
  console.log(
    `${map} (${each} against ${each}, ${played.length} seeds): ` +
      `Tick mean ${ms(ticks.mean)}, 99th percentile ${ms(ticks.p99)}, slowest ${ms(ticks.max)}; ` +
      `Time Unit mean ${ms(units.mean)}, 99th percentile ${ms(units.p99)}, slowest ${ms(units.max)}`,
  );
  if (profile) {
    console.log(`  probes of every Tick (spans nest, so their times do not add up):`);
    for (const line of probeLines(totals, '    ')) {
      console.log(line);
    }
    for (const tick of slowest) {
      console.log(`  slowest Tick: seed ${tick.seed}, time ${tick.time}, ${ms(tick.milliseconds)}`);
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
