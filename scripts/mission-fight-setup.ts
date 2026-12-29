/**
 * MISSION, Mission resolution: a fight of a made-up team at a Mission site of one MissionSiteArchetype, as the scripts
 * that fight many of them describe it, from who takes part to what was left of both sides. The worker threads of
 * `mission-fights-fight.ts` fight it once, as a Tactical combat or as a Quick combat, and those of
 * `quick-fights-fight.ts` many times over as a Quick combat.
 */
import type { GdrCatalog } from '../src/gdr/index.ts';
import type { CombatMode, RulesVariant, Side, TacticalCombatantSetup } from '../src/engine/index.ts';
import { GAME_BUILD } from '../src/engine/game-build.ts';
import { personOfEnemy, type Person } from '../src/engine/mechanics/agents/agents.ts';
import {
  ATTRIBUTES,
  mostHealthOf,
  type Attributes,
} from '../src/engine/mechanics/tactical-combat/attributes.ts';
import type { CombatantResult } from '../src/engine/mechanics/tactical-combat/combat-result.ts';
import { encodeTacticalSetupSeed } from '../src/engine/mechanics/tactical-combat/setup-seed.ts';
import {
  createArchetypeEnemies,
  personsCombatRating,
  siteEnemiesCombatRating,
} from '../src/engine/mechanics/missions/missions.ts';
import { must } from '../src/kernel/index.ts';
import type { FightCourse } from './fight-course.ts';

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
  /** VARIANT: with whose values it is fought; with those of the game when absent. */
  readonly variant?: RulesVariant;
  /** Whether to fight it as a Quick combat in place of a Tactical combat; not when absent. */
  readonly quick?: boolean;
  /** Whether to tell the course of the fight as well; not when absent. */
  readonly withCourse?: boolean;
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
  /** The course of the fight, where it was asked for. */
  readonly course?: FightCourse;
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
const teamOf = (team: readonly AlikeAgents[], gdrs: GdrCatalog): Person[] =>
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
    ...(gdrs.variant === undefined ? {} : { variant: gdrs.variant }),
    values: {},
    inputs: [{ time: 0, input: { kind: 'begin' } }],
  });
}

/** Of which kind each Combatant is: which part of the team an Agent belongs to, and the EnemyArchetype of an Enemy. */
export function kindsOf(
  { site, team }: Pick<MissionFightJob, 'site' | 'team'>,
  gdrs: GdrCatalog,
): (side: Side, place: number) => string {
  const kinds = {
    agents: team.flatMap(({ agents }, part) => Array<string>(agents).fill(String(part))),
    enemies: enemiesAt(site, gdrs).map(({ archetype }) => archetype),
  };
  return (side, place) => must(kinds[side][place], `The kind of ${side}-${place + 1}`);
}

const lossesOf = (
  side: readonly CombatantResult[],
  before: readonly Person[],
  armors: GdrCatalog['armors'],
): Losses => {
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
};

/** What was left of both sides of such a fight. */
export const lossesOfJob = (
  { site, team }: Pick<MissionFightJob, 'site' | 'team'>,
  result: { readonly agents: readonly CombatantResult[]; readonly enemies: readonly CombatantResult[] },
  gdrs: GdrCatalog,
): { readonly agents: Losses; readonly enemies: Losses } => ({
  agents: lossesOf(result.agents, teamOf(team, gdrs), gdrs.armors),
  enemies: lossesOf(
    result.enemies,
    enemiesAt(site, gdrs).map((enemy) => personOfEnemy(enemy, gdrs)),
    gdrs.armors,
  ),
});
