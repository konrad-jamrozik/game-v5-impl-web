/**
 * MISSION, Mission resolution: the Tactical combat that a Mission is fought as. This module makes the Tactical setup
 * seed of it from the World state, so that whoever can fight a Tactical combat can fight that of a Mission, e.g. a Web
 * Worker, and tells what its Result comes to for the Agents and the Enemies. It changes nothing: `advance.ts` applies
 * what it tells to the World state.
 */
import { EngineDefect, byInstanceId, must, seedRng } from '../../../kernel/index.ts';
import type { GdrCatalog } from '../../../gdr/index.ts';
import { GAME_BUILD } from '../../game-build.ts';
import { isRejection } from '../../result.ts';
import type {
  Agent,
  CombatantReport,
  CurrentWorldState,
  Enemy,
  Mission,
  MissionSite,
  TacticalCombatReport,
} from '../../state/types.ts';
import { agentName, exhaustionOf, personOfAgent, personOfEnemy, type Person } from '../agents/agents.ts';
import { averageLevel } from '../combat-v2/attributes.ts';
import { foughtOut, type CombatantResult, type TacticalCombatResult } from '../combat-v2/combat-result.ts';
import { builtInCombatMaps } from '../combat-v2/map.ts';
import { encodeTacticalSetupSeed, type SetupSeedBuild } from '../combat-v2/setup-seed.ts';
import { tacticalContentOf } from '../combat-v2/tactical-combat.ts';
import type { TacticalCombatantSetup } from '../combat-v2/tactical-state.ts';
import { personsCombatRating } from './missions.ts';

/** What the Tactical combats of a Game build are fought with, formed once for each. */
const builds = new WeakMap<GdrCatalog, SetupSeedBuild>();

/** TCOMBAT, CombatMap: a CombatMap that is not a valid Combat map is reported when this is first called. */
export function tacticalBuildOf(gdrs: GdrCatalog): SetupSeedBuild {
  let build = builds.get(gdrs);
  if (build === undefined) {
    const content = tacticalContentOf(gdrs);
    build = { content, maps: builtInCombatMaps(gdrs, content.pieces), gameBuild: GAME_BUILD };
    builds.set(gdrs, build);
  }
  return build;
}

/** The Tactical combat of one Deployed Mission once it has been fought. */
export interface FoughtMission {
  /** TCOMBAT, Tactical setup seed: what it was fought from; null for one that the Prologue arranged. */
  readonly setupSeed: string | null;
  readonly result: TacticalCombatResult;
}

/** The Tactical combat of one Deployed Mission, before it is fought. */
export interface MissionFight {
  readonly mission: Mission;
  readonly site: MissionSite;
  /** Each side in the order in which it fights: that of the numbers of their Instance IDs. */
  readonly team: readonly Agent[];
  readonly enemies: readonly Enemy[];
}

/** MISSION, Mission resolution: that of each Deployed Mission, in the order of the numbers of their Instance IDs. */
export const missionFights = (world: CurrentWorldState): readonly MissionFight[] =>
  Object.values(world.missions)
    .filter((mission) => mission.state.lifecycle === 'Deployed')
    .sort(byInstanceId)
    .map((mission) => {
      const site = must(world.missionSites[mission.constants.missionSite], 'Mission site of a Mission');
      return {
        mission,
        site,
        team: mission.state.currentTeam.map((id) => must(world.agents[id], `Agent ${id}`)).sort(byInstanceId),
        enemies: site.state.enemies.map((id) => must(world.enemies[id], `Enemy ${id}`)).sort(byInstanceId),
      };
    });

/**
 * MISSION, Mission resolution: the seed of the Tactical combat of a Mission, derived from the Campaign seed and the
 * Instance ID of the Mission, so that every random outcome of the Campaign still derives from its Campaign seed alone.
 * It is a permitted Campaign seed: `m` and 16 hexadecimal digits.
 */
export function missionCombatSeed(campaignSeed: string, mission: string): string {
  const { key } = seedRng(`${campaignSeed}\u0000combat\u0000${mission}`);
  return `m${key
    .slice(0, 2)
    .map((part) => (part >>> 0).toString(16).padStart(8, '0'))
    .join('')}`;
}

/** A person as whoever starts a Tactical combat supplies them. */
const combatantOf = (
  name: string,
  person: Person,
  carries: Pick<TacticalCombatantSetup, 'terror' | 'explosives'> = {},
): TacticalCombatantSetup => ({
  name,
  attributes: person.attributes,
  weapon: person.weapon,
  armor: person.armor,
  ...(person.healthHundredths === person.mostHealthHundredths
    ? {}
    : { currentHealth: person.healthHundredths / 100 }),
  ...(person.exactExhaustionHundredths === 0 ? {} : { exhaustion: person.exactExhaustionHundredths / 100 }),
  ...carries,
});

/**
 * MISSION, Mission resolution, and TCOMBAT, Tactical setup seed: the text that the Tactical combat of a Mission is
 * fought from: the Combat map of its Mission site, both sides as they are now, the Simultaneous mode, and Begin with
 * the places that the seed draws. Every Enemy is named after their EnemyArchetype and their place among all of it.
 */
export function setupSeedOfMission(world: CurrentWorldState, fight: MissionFight, gdrs: GdrCatalog): string {
  const { combatMap } = must(
    gdrs.missionSiteArchetypes.find((archetype) => archetype.id === fight.site.archetype),
    `MissionSiteArchetype ${fight.site.archetype}`,
  );
  const places = new Map<string, number>();
  return encodeTacticalSetupSeed({
    gameBuild: GAME_BUILD,
    map: combatMap,
    agents: fight.team.map((agent) =>
      combatantOf(agentName(agent.constants), personOfAgent(agent.state, gdrs)),
    ),
    enemies: fight.enemies.map((enemy) => {
      const archetype = must(gdrs.enemyArchetypes.get(enemy.archetype), `EnemyArchetype ${enemy.archetype}`);
      const place = (places.get(archetype.id) ?? 0) + 1;
      places.set(archetype.id, place);
      return combatantOf(`${archetype.name} ${place}`, personOfEnemy(enemy.state, gdrs), {
        terror: archetype.terror,
        explosives: archetype.explosives,
      });
    }),
    seed: missionCombatSeed(world.seed, fight.mission.id),
    mode: 'simultaneous',
    plainView: false,
    values: {},
    inputs: [{ time: 0, input: { kind: 'begin' } }],
  });
}

/** Fights the Tactical combat of a Mission, given as its Tactical setup seed, to its end. */
export function fightMission(setupSeed: string, gdrs: GdrCatalog): TacticalCombatResult {
  const result = foughtOut(tacticalBuildOf(gdrs), setupSeed);
  if (isRejection(result)) {
    throw new EngineDefect(`The Tactical combat of a Mission was not fought: ${result.message}`);
  }
  return result;
}

/**
 * MISSION, Tactical combat report: what the Turn report holds of the Tactical combat of a Mission, from both sides as they were
 * before it and from its Result.
 */
export function tacticalCombatReportOf(
  fight: MissionFight,
  result: TacticalCombatResult,
  setupSeed: string | null,
  gdrs: GdrCatalog,
): TacticalCombatReport {
  if (result.agents.length !== fight.team.length || result.enemies.length !== fight.enemies.length) {
    throw new EngineDefect(`The Result is not that of the Tactical combat of ${fight.mission.id}`);
  }
  const persons = {
    agents: fight.team.map((agent) => personOfAgent(agent.state, gdrs)),
    enemies: fight.enemies.map((enemy) => personOfEnemy(enemy.state, gdrs)),
  };
  const ids = {
    agents: fight.team.map((agent) => agent.id),
    enemies: fight.enemies.map((enemy) => enemy.id),
  };
  const armorPoints = (armor: string): number => must(gdrs.armors.get(armor), `Armor ${armor}`).armor;
  const reportOf = (
    side: 'agents' | 'enemies',
    person: Person,
    place: number,
    final: CombatantResult,
  ): CombatantReport => ({
    id: must(ids[side][place], 'Combatant'),
    side: side === 'agents' ? 'agent' : 'enemy',
    averageLevel: averageLevel(person.attributes),
    mostHealthHundredths: person.mostHealthHundredths,
    weapon: person.weapon,
    armor: person.armor,
    start: {
      healthHundredths: person.healthHundredths,
      armorPoints: armorPoints(person.armor),
      exhaustion: exhaustionOf(person),
    },
    final: {
      healthHundredths: final.healthHundredths,
      armorPoints: final.armorPoints,
      exhaustion: exhaustionOf({ exactExhaustionHundredths: final.exhaustionHundredths }),
      condition: final.condition,
      unconscious: final.unconscious,
    },
    killedBy:
      final.killedBy === null ? null : must(ids[final.killedBy.side][final.killedBy.place], 'Combatant'),
    damageDealtHundredths: final.damageDealtHundredths,
    damageTakenHundredths: final.damageTakenHundredths,
  });
  const ofSide = (side: 'agents' | 'enemies'): CombatantReport[] =>
    persons[side].map((person, place) =>
      reportOf(side, person, place, must(result[side][place], 'Result of a Combatant')),
    );
  // COMBAT, Combat rating: whoever is out of the fight counts for nothing, also one who is only Unconscious.
  const ratingAtEnd = (side: 'agents' | 'enemies'): number =>
    personsCombatRating(
      persons[side].flatMap((person, place) => {
        const final = must(result[side][place], 'Result of a Combatant');
        return final.condition === 'ableToFight'
          ? [
              {
                ...person,
                healthHundredths: final.healthHundredths,
                exactExhaustionHundredths: final.exhaustionHundredths,
              },
            ]
          : [];
      }),
      side,
      gdrs,
    );
  return {
    mission: fight.mission.id,
    outcome: result.outcome,
    time: result.time,
    combatants: [...ofSide('agents'), ...ofSide('enemies')],
    ratingsStart: {
      agents: personsCombatRating(persons.agents, 'agents', gdrs),
      enemies: personsCombatRating(persons.enemies, 'enemies', gdrs),
    },
    ratingsEnd: { agents: ratingAtEnd('agents'), enemies: ratingAtEnd('enemies') },
    setupSeed,
  };
}
