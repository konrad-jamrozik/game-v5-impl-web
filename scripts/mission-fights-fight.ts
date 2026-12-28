/**
 * MISSION, Mission resolution: the worker thread that `mission-fights.ts` hands each fight to. It fights the Tactical
 * combat of a Mission at a Mission site of one MissionSiteArchetype with a made-up team, as the game does it, and tells
 * what became of both sides.
 */
import { bootstrapGdrCatalog, type GdrCatalog } from '../src/gdr/index.ts';
import type { CombatMode, TacticalCombatantSetup } from '../src/engine/index.ts';
import { GAME_BUILD } from '../src/engine/game-build.ts';
import { personOfEnemy, type Person } from '../src/engine/mechanics/agents/agents.ts';
import { allAt, mostHealthOf } from '../src/engine/mechanics/combat-v2/attributes.ts';
import type { CombatantResult } from '../src/engine/mechanics/combat-v2/combat-result.ts';
import { encodeTacticalSetupSeed } from '../src/engine/mechanics/combat-v2/setup-seed.ts';
import { fightMission } from '../src/engine/mechanics/missions/mission-fight.ts';
import { createArchetypeEnemies, personsCombatRating } from '../src/engine/mechanics/missions/missions.ts';
import { must } from '../src/kernel/index.ts';
import { serveJobs } from './side-by-side.ts';

/** A team in which everybody is alike. */
export interface AlikeTeam {
  readonly agents: number;
  /** Their level in each Attribute, in hundredths. */
  readonly level: number;
  readonly weapon: string;
  readonly armor: string;
  /** How many of which Explosives each of them carries. */
  readonly explosives: Readonly<Record<string, number>>;
}

export interface MissionFightJob {
  /** The `id` of a MissionSiteArchetype. */
  readonly site: string;
  readonly team: AlikeTeam;
  /** Whether the Enemies leave their Explosives at home. */
  readonly enemiesWithoutExplosives: boolean;
  readonly mode: CombatMode;
  readonly seed: string;
}

/** How many of a side were dead, and how many Incapacitated, when a fight ended. */
export interface Losses {
  readonly dead: number;
  readonly incapacitated: number;
}

export interface MissionFightResult {
  readonly outcome: 'Won' | 'Wiped' | 'Retreated';
  /** How long it took, in Ticks. */
  readonly time: number;
  readonly agents: Losses;
  readonly enemies: Losses;
  /** What it cost to compute, in milliseconds, while other fights were computed beside it. */
  readonly took: number;
}

const teamOf = (team: AlikeTeam, gdrs: GdrCatalog): Person[] => {
  const mostHealthHundredths = mostHealthOf(gdrs.tacticalCombatParameters, team.level);
  return Array.from({ length: team.agents }, () => ({
    attributes: allAt(team.level),
    mostHealthHundredths,
    healthHundredths: mostHealthHundredths,
    exactExhaustionHundredths: 0,
    weapon: team.weapon,
    armor: team.armor,
  }));
};

const enemiesAt = (site: string, gdrs: GdrCatalog) =>
  createArchetypeEnemies(
    must(
      gdrs.missionSiteArchetypes.find(({ id }) => id === site),
      `MissionSiteArchetype ${site}`,
    ),
    'site',
    () => 'enemy',
    gdrs,
  );

/** COMBAT, Combat rating: those of a team and of the Enemies of a MissionSiteArchetype. */
export const ratingsOf = (
  site: string,
  team: AlikeTeam,
  gdrs: GdrCatalog,
): { agents: number; enemies: number } => ({
  agents: personsCombatRating(teamOf(team, gdrs), 'agents', gdrs),
  enemies: personsCombatRating(
    enemiesAt(site, gdrs).map(({ state }) => personOfEnemy(state, gdrs)),
    'enemies',
    gdrs,
  ),
});

/** The Tactical setup seed of such a fight. */
export function setupSeedOfJob(
  { site, team, mode, seed, enemiesWithoutExplosives }: MissionFightJob,
  gdrs: GdrCatalog,
): string {
  const setupOf = (name: string, person: Person): TacticalCombatantSetup => ({
    name,
    attributes: person.attributes,
    weapon: person.weapon,
    armor: person.armor,
  });
  return encodeTacticalSetupSeed({
    gameBuild: GAME_BUILD,
    map: must(
      gdrs.missionSiteArchetypes.find(({ id }) => id === site),
      `MissionSiteArchetype ${site}`,
    ).combatMap,
    agents: teamOf(team, gdrs).map((person, place) => ({
      ...setupOf(`Agent ${place + 1}`, person),
      explosives: team.explosives,
    })),
    enemies: enemiesAt(site, gdrs).map(({ archetype, state }, place) => {
      const { name, terror, explosives } = must(gdrs.enemyArchetypes.get(archetype), archetype);
      return {
        ...setupOf(`${name} ${place + 1}`, personOfEnemy(state, gdrs)),
        terror,
        explosives: enemiesWithoutExplosives ? {} : explosives,
      };
    }),
    seed,
    mode,
    plainView: false,
    values: {},
    inputs: [{ time: 0, input: { kind: 'begin' } }],
  });
}

const lossesOf = (side: readonly CombatantResult[]): Losses => ({
  dead: side.filter(({ condition }) => condition === 'dead').length,
  incapacitated: side.filter(({ condition }) => condition === 'incapacitated').length,
});

let gdrs: GdrCatalog | null = null;

serveJobs((job: MissionFightJob): MissionFightResult => {
  gdrs ??= bootstrapGdrCatalog();
  const setupSeed = setupSeedOfJob(job, gdrs);
  const began = performance.now();
  const { outcome, time, agents, enemies } = fightMission(setupSeed, gdrs);
  return {
    outcome,
    time,
    agents: lossesOf(agents),
    enemies: lossesOf(enemies),
    took: performance.now() - began,
  };
});
