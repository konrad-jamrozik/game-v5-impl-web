/**
 * MISSION, Mission resolution: the worker thread that `mission-fights.ts` hands each fight to. It fights the Tactical
 * combat of a Mission at a Mission site of one MissionSiteArchetype with a made-up team, as the game does it, and tells
 * what became of both sides.
 */
import { bootstrapGdrCatalog, type GdrCatalog } from '../src/gdr/index.ts';
import type { CombatMode, TacticalCombatantSetup } from '../src/engine/index.ts';
import { GAME_BUILD } from '../src/engine/game-build.ts';
import { personOfEnemy, type Person } from '../src/engine/mechanics/agents/agents.ts';
import { ATTRIBUTES, mostHealthOf, type Attributes } from '../src/engine/mechanics/combat-v2/attributes.ts';
import type { CombatantResult } from '../src/engine/mechanics/combat-v2/combat-result.ts';
import { encodeTacticalSetupSeed } from '../src/engine/mechanics/combat-v2/setup-seed.ts';
import { fightMission } from '../src/engine/mechanics/missions/mission-fight.ts';
import {
  createArchetypeEnemies,
  personsCombatRating,
  siteEnemiesCombatRating,
} from '../src/engine/mechanics/missions/missions.ts';
import { must } from '../src/kernel/index.ts';
import { serveJobs } from './side-by-side.ts';

/** Some Agents of a team who are all alike. */
export interface AlikeAgents {
  readonly agents: number;
  /** Their level in each Attribute, in hundredths. */
  readonly level: number;
  /** By how much single Attributes of theirs lie above or below that level, in hundredths. */
  readonly offsets?: Partial<Attributes>;
  /** Their exhaustion when the fight starts, in points; 0 when absent. */
  readonly exhaustion?: number;
  readonly weapon: string;
  readonly armor: string;
  /** How many of which Explosives each of them carries. */
  readonly explosives: Readonly<Record<string, number>>;
}

export interface MissionFightJob {
  /** The `id` of a MissionSiteArchetype. */
  readonly site: string;
  /** The Agents of the team, those who are alike together. */
  readonly team: readonly AlikeAgents[];
  /** Whether the Enemies leave their Explosives at home. */
  readonly enemiesWithoutExplosives: boolean;
  readonly mode: CombatMode;
  readonly seed: string;
}

/** What was left of a side when a fight ended. */
export interface Losses {
  readonly dead: number;
  readonly incapacitated: number;
  /** The Health and the armor that those of it who were still Able to fight had left, as a share of all it began with. */
  readonly left: number;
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

/** One of some Agents who are alike. */
export const agentOf = (alike: AlikeAgents, gdrs: GdrCatalog): Person => {
  const attributes = Object.fromEntries(
    ATTRIBUTES.map((attribute) => [attribute, alike.level + (alike.offsets?.[attribute] ?? 0)]),
  ) as Attributes;
  const mostHealthHundredths = mostHealthOf(gdrs.tacticalCombatParameters, attributes.toughness);
  return {
    attributes,
    mostHealthHundredths,
    healthHundredths: mostHealthHundredths,
    exactExhaustionHundredths: 100 * (alike.exhaustion ?? 0),
    weapon: alike.weapon,
    armor: alike.armor,
    explosives: alike.explosives,
  };
};

/** The Agents of a made-up team. */
export const teamOf = (team: readonly AlikeAgents[], gdrs: GdrCatalog): Person[] =>
  team.flatMap((alike) => Array<Person>(alike.agents).fill(agentOf(alike, gdrs)));

const siteOf = (site: string, gdrs: GdrCatalog) =>
  must(
    gdrs.missionSiteArchetypes.find(({ id }) => id === site),
    `MissionSiteArchetype ${site}`,
  );

/** The Enemies of a MissionSiteArchetype. */
export const enemiesAt = (site: string, gdrs: GdrCatalog) =>
  createArchetypeEnemies(siteOf(site, gdrs), 'site', () => 'enemy', gdrs);

/** COMBAT, Combat rating: those of a team and of the Enemies of a MissionSiteArchetype on their ground. */
export const ratingsOf = (
  site: string,
  team: readonly AlikeAgents[],
  gdrs: GdrCatalog,
): { agents: number; enemies: number } => ({
  agents: personsCombatRating(teamOf(team, gdrs), gdrs),
  enemies: siteEnemiesCombatRating(enemiesAt(site, gdrs), siteOf(site, gdrs), gdrs),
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
    explosives: person.explosives,
    ...(person.exactExhaustionHundredths === 0 ? {} : { exhaustion: person.exactExhaustionHundredths / 100 }),
  });
  return encodeTacticalSetupSeed({
    gameBuild: GAME_BUILD,
    map: siteOf(site, gdrs).combatMap,
    agents: teamOf(team, gdrs).map((person, place) => setupOf(`Agent ${place + 1}`, person)),
    enemies: enemiesAt(site, gdrs).map((enemy, place) => {
      const { name, terror } = must(gdrs.enemyArchetypes.get(enemy.archetype), enemy.archetype);
      return {
        ...setupOf(`${name} ${place + 1}`, personOfEnemy(enemy, gdrs)),
        terror,
        ...(enemiesWithoutExplosives ? { explosives: {} } : {}),
      };
    }),
    seed,
    mode,
    plainView: false,
    values: {},
    inputs: [{ time: 0, input: { kind: 'begin' } }],
  });
}

function lossesOf(
  side: readonly CombatantResult[],
  before: readonly Person[],
  armors: GdrCatalog['armors'],
): Losses {
  const had = before.reduce(
    (sum, person) =>
      sum + person.healthHundredths + 100 * must(armors.get(person.armor), `Armor ${person.armor}`).armor,
    0,
  );
  const has = side
    .filter(({ condition }) => condition === 'ableToFight')
    .reduce((sum, { healthHundredths, armorPoints }) => sum + healthHundredths + 100 * armorPoints, 0);
  return {
    dead: side.filter(({ condition }) => condition === 'dead').length,
    incapacitated: side.filter(({ condition }) => condition === 'incapacitated').length,
    left: has / had,
  };
}

let gdrs: GdrCatalog | null = null;

serveJobs((job: MissionFightJob): MissionFightResult => {
  gdrs ??= bootstrapGdrCatalog();
  const setupSeed = setupSeedOfJob(job, gdrs);
  const began = performance.now();
  const { outcome, time, agents, enemies } = fightMission(setupSeed, gdrs);
  return {
    outcome,
    time,
    agents: lossesOf(agents, teamOf(job.team, gdrs), gdrs.armors),
    enemies: lossesOf(
      enemies,
      enemiesAt(job.site, gdrs).map((enemy) => personOfEnemy(enemy, gdrs as GdrCatalog)),
      gdrs.armors,
    ),
    took: performance.now() - began,
  };
});
