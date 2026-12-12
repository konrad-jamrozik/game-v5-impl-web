/**
 * PERF, Tactical combat benchmark: the fights of the benchmark and how each is set up, played to its end, and hashed,
 * shared by `perf-tactical.ts` and by every script that takes counts over the same fights, e.g. one that hands each
 * fight to `side-by-side.ts`.
 *
 * The Tactical combat benchmark: the Tactical AI plays both sides through the Session API, to the end, over the seeds 1
 * to 6: 6 against 6 on the CombatMap `compound`, and 8 against 8 on `town_block`. The Agents are those of the first
 * DetachedCombatTeam, and the Enemies those of the first MissionSiteArchetype, each repeated in its order until the
 * side is full, and each Combatant carries one of each Explosive that is thrown and has the Attributes of its Attribute
 * profile, as the setup of the Combat simulator V2 opens. The large fight, `depot-hq`, is the DetachedCombatTeam
 * `hq_team` against the Enemies of the MissionSiteArchetype `defend_against_hq_assault` on `depot`, set up as the
 * Combat simulator V2 sets them up when the Game designer picks them. A fight that the time limit ends counts like any
 * other.
 */
import { createHash } from 'node:crypto';
import { MemoryStorage, createEngine, type Engine, type TacticalCombatState } from '../src/engine/index.ts';
import { agentRowsOfTeam, enemyRow, enemyRowsOfSite, numbersOf } from '../src/web/combat-simulator.ts';
import { suppliedOf } from '../src/web/combat-v2/attribute-rows.ts';
import { OPENING_EXPLOSIVES, tacticalSetupOf } from '../src/web/combat-v2/combat-model.ts';

/**
 * The fights of the benchmark: each on its CombatMap, either with the number of Combatants of each side, or with the
 * DetachedCombatTeam and the MissionSiteArchetype whose Combatants it sets up as the Combat simulator V2 does.
 */
export type Fight =
  | { readonly id: string; readonly map: string; readonly each: number }
  | { readonly id: string; readonly map: string; readonly team: string; readonly site: string };

export const BENCHMARK: readonly Fight[] = [
  { id: 'compound', map: 'compound', each: 6 },
  { id: 'town_block', map: 'town_block', each: 8 },
  { id: 'depot-hq', map: 'depot', team: 'hq_team', site: 'defend_against_hq_assault' },
];

export const SEEDS: readonly string[] = ['1', '2', '3', '4', '5', '6'];

/** One fight of the benchmark on one seed: what `side-by-side.ts` hands a worker. */
export interface FightJob {
  /** The `id` of a fight of `BENCHMARK`. */
  readonly fight: string;
  readonly seed: string;
}

/** The fights of the benchmark that `--map`, `--seed`, and `--seeds` leave, each fight with its seeds in order. */
export function benchmarkJobs(
  onlyMap: string | undefined,
  onlySeed: string | undefined,
  seedCount: number,
): FightJob[] {
  return BENCHMARK.filter((fight) => onlyMap === undefined || fight.id === onlyMap).flatMap((fight) =>
    SEEDS.slice(0, seedCount)
      .filter((seed) => onlySeed === undefined || seed === onlySeed)
      .map((seed) => ({ fight: fight.id, seed })),
  );
}

export function value<T>(
  result:
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly error: { readonly message: string } },
): T {
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.value;
}

/** An engine with the Game build, and the setup of each fight of the benchmark on a seed. */
export interface Benchmark {
  readonly engine: Engine;
  readonly tools: Engine['session']['combatSimulator'];
  /** The Tactical combat of a fight on a seed, with Begin made, so that the fight runs. */
  readonly begin: (fight: string, seed: string) => TacticalCombatState;
}

/** Opens an engine on the Game build, with the setups of the benchmark. */
export async function openBenchmark(): Promise<Benchmark> {
  let id = 0;
  const engine = await createEngine({
    storage: new MemoryStorage(),
    newId: () => `id-${(id += 1)}`,
    randomNumbers: (n) => new Array<number>(n).fill(7),
  });
  const tools = engine.session.combatSimulator;
  const content = value(tools.getContent());
  const maps = value(tools.getCombatMaps());
  const explosives = value(tools.getExplosives());
  const profiles = value(tools.getAttributeProfiles());
  const carried = Object.fromEntries(
    explosives.filter((explosive) => explosive.delivery === 'thrown').map((explosive) => [explosive.id, 1]),
  );
  const agentRows = agentRowsOfTeam(content, content.teams[0]?.id ?? '');
  const enemyRows = (content.missionSiteArchetypes[0]?.enemies ?? []).map((archetype) =>
    enemyRow(content, archetype),
  );

  /** The setup of one Tactical combat of the benchmark. */
  function setupOf(fight: Fight, seed: string) {
    const map = maps.find((item) => item.id === fight.map);
    if (map === undefined) {
      throw new Error(`The Game build has no CombatMap ${fight.map}.`);
    }
    if (!('each' in fight)) {
      // As the Combat simulator V2 sets up the DetachedCombatTeam and the MissionSiteArchetype the Game designer
      // picks, with the Explosives its fields open at.
      const teams = {
        team: fight.team,
        site: fight.site,
        agents: agentRowsOfTeam(content, fight.team),
        enemies: enemyRowsOfSite(content, fight.site),
      };
      if (teams.agents.length === 0 || teams.enemies.length === 0) {
        throw new Error(`The Game build has no Combatants for ${fight.team} against ${fight.site}.`);
      }
      return tacticalSetupOf(content, map, teams, seed, explosives, OPENING_EXPLOSIVES, { profiles });
    }
    const each = fight.each;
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
          ...suppliedOf(profiles, row),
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
          ...suppliedOf(profiles, row),
        };
      }),
      seed,
    };
  }

  return {
    engine,
    tools,
    begin(fightId, seed) {
      const fight = BENCHMARK.find((item) => item.id === fightId);
      if (fight === undefined) {
        throw new Error(`The benchmark has no fight ${fightId}.`);
      }
      const state = value(tools.startTacticalCombat(setupOf(fight, seed)));
      return value(tools.applyTacticalInput(state, { kind: 'begin' }));
    },
  };
}

/**
 * A state as JSON with the properties of each object in the order of their names, so that its hash says what the state
 * holds and not in which order the engine happened to write its properties.
 */
function canonicalJson(state: TacticalCombatState): string {
  return JSON.stringify(state, (_key, item: unknown) =>
    item !== null && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : item,
  );
}

/** The hash of a state by what it holds. */
export const stateHash = (state: TacticalCombatState): string =>
  createHash('sha256').update(canonicalJson(state)).digest('hex');

/** How a fight of the benchmark ended. */
export interface FightEnd {
  readonly map: string;
  readonly seed: string;
  readonly agents: number;
  readonly enemies: number;
  readonly outcome: string;
  readonly endTime: number;
  /** How many calls of `advanceTacticalCombat` it took. */
  readonly calls: number;
  readonly hash: string;
}

/** What a fight came to at its end. */
export function fightEnd(fight: string, seed: string, state: TacticalCombatState, calls: number): FightEnd {
  return {
    map: fight,
    seed,
    agents: state.combatants.filter((combatant) => combatant.side === 'agents').length,
    enemies: state.combatants.filter((combatant) => combatant.side === 'enemies').length,
    outcome: state.outcome ?? 'none',
    endTime: state.time,
    calls,
    hash: stateHash(state),
  };
}

/**
 * Plays a fight of the benchmark to its end, one Tick a call, and hands each state to `each`, e.g. to count what
 * happened in that Tick, from the state after Begin to the state the fight ends in.
 */
export function playFight(
  benchmark: Benchmark,
  job: FightJob,
  each?: (state: TacticalCombatState, before: TacticalCombatState | null) => void,
): FightEnd {
  let state = benchmark.begin(job.fight, job.seed);
  each?.(state, null);
  let calls = 0;
  while (state.stage === 'fight') {
    const before = state;
    state = value(benchmark.tools.advanceTacticalCombat(state, 1));
    calls += 1;
    each?.(state, before);
  }
  return fightEnd(job.fight, job.seed, state, calls);
}
