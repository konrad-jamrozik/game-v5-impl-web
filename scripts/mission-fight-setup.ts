/**
 * MISSION, Mission resolution: a fight of a made-up team at a Mission site of one MissionSiteArchetype, as the scripts
 * that fight many of them describe it, from who takes part to what was left of both sides. Who takes part is said as the
 * Values screen says it; see `src/simulators/teams.ts`. `fight-mission.ts` fights it once, as a Tactical combat or as a
 * Quick combat, and `quick-fights-fight.ts` many times over as a Quick combat.
 */
import type { GdrCatalog, MissionSiteArchetypeGdr } from '../src/gdr/index.ts';
import {
  archetypeEnemiesCombatRating,
  mostHealthOf,
  type CombatMode,
  type RulesVariant,
  type Side,
  type TacticalCombatantSetup,
} from '../src/engine/index.ts';
import type {
  CombatantResult,
  TacticalCombatResult,
} from '../src/engine/mechanics/tactical-combat/combat-result.ts';
import { mostRoundsOf } from '../src/engine/mechanics/equipment/equipment.ts';
import { must } from '../src/kernel/index.ts';
import type { Losses } from '../src/simulators/match-ups/match-up.ts';
import { agentsOf, enemiesAt, ratingOfTeam, setupSeedOf, type AlikeAgents } from '../src/simulators/teams.ts';
import type { FightCourse } from './fight-course.ts';

export interface MissionFightJob {
  /** The `id` of a MissionSiteArchetype. */
  readonly site: string;
  /** The Agents of the team, those who are alike together. */
  readonly team: readonly AlikeAgents[];
  /** Whether the Enemies leave their Explosives at home; not when absent. */
  readonly enemiesWithoutExplosives?: boolean;
  /** The Simultaneous mode, in which every Mission is fought, when absent. */
  readonly mode?: CombatMode;
  readonly seed: string;
  /** VARIANT: with whose values it is fought; with those of the game when absent. */
  readonly variant?: RulesVariant;
  /**
   * EQUIP, Rounds for a Mission: whether the Agents set out with as many rounds as an Agent in a Campaign takes along at
   * most, and not with more than they can ever shoot, as when it is absent.
   */
  readonly withRounds?: boolean;
  /** Whether to fight it as a Quick combat in place of a Tactical combat; not when absent. */
  readonly quick?: boolean;
  /** Whether to tell the course of the fight as well; not when absent. */
  readonly withCourse?: boolean;
  /** Whether to tell what became of each Combatant as well; not when absent. */
  readonly withFates?: boolean;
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
  /** What became of each Combatant of both sides, where it was asked for. */
  readonly fates?: Pick<TacticalCombatResult, 'agents' | 'enemies'>;
}

const siteOf = (site: string, gdrs: GdrCatalog): MissionSiteArchetypeGdr =>
  must(
    gdrs.missionSiteArchetypes.find(({ id }) => id === site),
    `MissionSiteArchetype ${site}`,
  );

/** COMBAT, Combat rating: those of a team and of the Enemies of a MissionSiteArchetype on their ground. */
export const ratingsOf = (
  site: string,
  team: readonly AlikeAgents[],
  gdrs: GdrCatalog,
): { agents: number; enemies: number } => ({
  agents: ratingOfTeam(team, gdrs),
  enemies: archetypeEnemiesCombatRating(siteOf(site, gdrs), gdrs),
});

/** Who meets where in such a fight, and with which luck. */
export function meetingOf(
  { site, team, seed, enemiesWithoutExplosives = false, withRounds = false }: MissionFightJob,
  gdrs: GdrCatalog,
) {
  const archetype = siteOf(site, gdrs);
  const enemies = enemiesAt(archetype, gdrs);
  const withTheirRounds = (agent: TacticalCombatantSetup): TacticalCombatantSetup => {
    const rounds = withRounds ? mostRoundsOf(agent.weapon, gdrs) : 0;
    return rounds === 0 ? agent : { ...agent, rounds };
  };
  return {
    map: archetype.combatMap,
    agents: agentsOf(team).map(withTheirRounds),
    enemies: enemiesWithoutExplosives ? enemies.map((enemy) => ({ ...enemy, explosives: {} })) : enemies,
    seed,
  };
}

/** The Tactical setup seed of such a fight. */
export const setupSeedOfJob = (job: MissionFightJob, gdrs: GdrCatalog): string =>
  setupSeedOf(
    { ...meetingOf(job, gdrs), ...(job.mode === undefined ? {} : { mode: job.mode }) },
    gdrs.variant ?? null,
  );

/** Of which kind each Combatant is: which part of the team an Agent belongs to, and the EnemyArchetype of an Enemy. */
export function kindsOf(
  { site, team }: Pick<MissionFightJob, 'site' | 'team'>,
  gdrs: GdrCatalog,
): (side: Side, place: number) => string {
  const kinds = {
    agents: team.flatMap(({ agents }, part) => Array<string>(agents).fill(String(part))),
    enemies: siteOf(site, gdrs).enemies.flatMap(([kind, count]) => Array<string>(count).fill(kind)),
  };
  return (side, place) => must(kinds[side][place], `The kind of ${side}-${place + 1}`);
}

const lossesOf = (
  side: readonly CombatantResult[],
  before: readonly TacticalCombatantSetup[],
  { armors, tacticalCombatParameters }: GdrCatalog,
): Losses => {
  const had = before.reduce(
    (sum, { name, attributes, armor }) =>
      sum +
      mostHealthOf(tacticalCombatParameters, must(attributes?.toughness, `The Toughness of ${name}`)) +
      100 * must(armors.get(armor), `Armor ${armor}`).armor,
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
  agents: lossesOf(result.agents, agentsOf(team), gdrs),
  enemies: lossesOf(result.enemies, enemiesAt(siteOf(site, gdrs), gdrs), gdrs),
});
