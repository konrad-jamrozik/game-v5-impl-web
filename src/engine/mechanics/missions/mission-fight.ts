/**
 * MISSION, Mission resolution: the Tactical combat that a Mission is fought as. This module makes the Tactical setup
 * seed of it from the World state, so that whoever can fight a Tactical combat can fight that of a Mission, e.g. a Web
 * Worker, and tells what its Result comes to for the Agents and the Enemies. It changes nothing: `advance.ts` applies
 * what it tells to the World state.
 */
import { EngineDefect, byInstanceId, must, seedRng } from '../../../kernel/index.ts';
import type { GdrCatalog } from '../../../gdr/index.ts';
import { GAME_BUILD } from '../../game-build.ts';
import { isRejection, reject, type Rejection } from '../../result.ts';
import type {
  Agent,
  CarriedInFight,
  CombatantReport,
  CurrentWorldState,
  Enemy,
  Mission,
  MissionSite,
  TacticalCombatReport,
} from '../../state/types.ts';
import { agentName, exhaustionOf, personOfAgent, personOfEnemy, type Person } from '../agents/agents.ts';
import { averageLevel } from '../tactical-combat/attributes.ts';
import {
  foughtOut,
  type CombatantResult,
  type TacticalCombatResult,
} from '../tactical-combat/combat-result.ts';
import { builtInCombatMaps } from '../tactical-combat/map.ts';
import {
  decodeTacticalSetupSeed,
  encodeTacticalSetupSeed,
  tacticalSetupSeedOf,
  type SetupSeedBuild,
} from '../tactical-combat/setup-seed.ts';
import { tacticalContentOf } from '../tactical-combat/tactical-combat.ts';
import { roundsTakenAlong } from '../equipment/equipment.ts';
import {
  isInputOfSide,
  type TacticalCombatState,
  type TacticalCombatantSetup,
  type TacticalInputRecord,
} from '../tactical-combat/tactical-state.ts';
import { foughtQuickly, type QuickBuild } from '../quick-combat/quick-combat.ts';
import { onTheirGround, personsCombatRating, type PersonToRate } from './missions.ts';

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

/** What the Quick combats of a Game build are fought with, formed once for each. */
const quickBuilds = new WeakMap<GdrCatalog, QuickBuild>();
export function quickBuildOf(gdrs: GdrCatalog): QuickBuild {
  let build = quickBuilds.get(gdrs);
  if (build === undefined) {
    build = {
      content: tacticalContentOf(gdrs),
      model: gdrs.quickCombatModel,
      grounds: gdrs.quickCombatGrounds,
    };
    quickBuilds.set(gdrs, build);
  }
  return build;
}

/** The Tactical combat of one Deployed Mission once it has been fought. */
export interface FoughtMission {
  /** TCOMBAT, Tactical setup seed: what it was fought from; null for one that the Prologue arranged. */
  readonly setupSeed: string | null;
  readonly result: TacticalCombatResult;
  /** MISSION, Redoing a Mission: whether it can still be redone. */
  readonly redoable: boolean;
  /** MISSION, Quick combat of a Mission: present where a Quick combat was fought in place of it. */
  readonly quick?: true;
}

/** The Tactical combat of one Deployed Mission, before it is fought. */
export interface MissionFight {
  readonly mission: Mission;
  readonly site: MissionSite;
  /** Each side in the order in which it fights: that of the numbers of their Instance IDs. */
  readonly team: readonly Agent[];
  readonly enemies: readonly Enemy[];
  /**
   * EQUIP, Rounds for a Mission: how many rounds each of the team sets out with, in their order; null for one whose
   * Weapon uses no AmmoType.
   */
  readonly rounds: readonly (number | null)[];
}

/**
 * MISSION, Mission resolution: that of each Deployed Mission, in the order of the numbers of their Instance IDs. What
 * one of them does to Storage takes no rounds from the next, so all are told at once, before the first is resolved.
 */
export function missionFights(world: CurrentWorldState, gdrs: GdrCatalog): readonly MissionFight[] {
  const fights = Object.values(world.missions)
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
  const rounds = roundsTakenAlong(
    fights.flatMap(({ team }) => team),
    world,
    gdrs,
  );
  return fights.map((fight) => ({
    ...fight,
    rounds: fight.team.map((agent) => rounds.get(agent.id) ?? null),
  }));
}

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
  others: Pick<TacticalCombatantSetup, 'terror' | 'rounds'>,
): TacticalCombatantSetup => ({
  name,
  attributes: person.attributes,
  weapon: person.weapon,
  armor: person.armor,
  ...(person.healthHundredths === person.mostHealthHundredths
    ? {}
    : { currentHealth: person.healthHundredths / 100 }),
  ...(person.exactExhaustionHundredths === 0 ? {} : { exhaustion: person.exactExhaustionHundredths / 100 }),
  explosives: person.explosives,
  ...others,
});

/** MISSION, Auto-resolving a Mission: the Tactical inputs of a Tactical combat that nobody leads: only Begin. */
const BEGIN_ALONE: readonly TacticalInputRecord[] = [{ time: 0, input: { kind: 'begin' } }];

/**
 * MISSION, Mission resolution, and TCOMBAT, Tactical setup seed: the text that the Tactical combat of a Mission is
 * auto-resolved from: the Combat map of its Mission site, both sides as they are now, the Simultaneous mode, and Begin
 * with the places that the seed draws. Every Enemy is named after their EnemyArchetype and their place among all of it.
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
    agents: fight.team.map((agent, place) => {
      const rounds = fight.rounds[place] ?? null;
      return combatantOf(
        agentName(agent.constants),
        personOfAgent(agent.state, gdrs),
        rounds === null ? {} : { rounds },
      );
    }),
    enemies: fight.enemies.map((enemy) => {
      const archetype = must(gdrs.enemyArchetypes.get(enemy.archetype), `EnemyArchetype ${enemy.archetype}`);
      const place = (places.get(archetype.id) ?? 0) + 1;
      places.set(archetype.id, place);
      return combatantOf(`${archetype.name} ${place}`, personOfEnemy(enemy, gdrs), {
        terror: archetype.terror,
      });
    }),
    seed: missionCombatSeed(world.seed, fight.mission.id),
    mode: 'simultaneous',
    plainView: false,
    // Whoever fights it, e.g. a Web Worker, has no other way to know with which values the Campaign is played.
    ...(gdrs.variant === undefined ? {} : { variant: gdrs.variant }),
    values: {},
    inputs: BEGIN_ALONE,
  });
}

/** A Tactical setup seed with other Tactical inputs in place of its own. */
function withInputs(setupSeed: string, inputs: readonly TacticalInputRecord[]): string | Rejection {
  const held = decodeTacticalSetupSeed(setupSeed);
  return isRejection(held) ? held : encodeTacticalSetupSeed({ ...held, inputs });
}

/** What the Tactical combat of a Mission is auto-resolved from, by the Tactical setup seed it was played or fought from. */
export const autoResolvedSetupSeedOf = (setupSeed: string): string | Rejection =>
  withInputs(setupSeed, BEGIN_ALONE);

/**
 * MISSION, Playing a Mission: the Tactical setup seed of the Tactical combat of a Mission with the Tactical inputs that
 * have brought it to `state`. It holds both sides as `setupSeed` does, so that `checkPlayedCombat` knows it again.
 */
export function playedSetupSeedOf(
  build: SetupSeedBuild,
  setupSeed: string,
  state: TacticalCombatState,
): string | Rejection {
  const held = tacticalSetupSeedOf(build, state);
  return isRejection(held) ? held : withInputs(setupSeed, held.inputs);
}

/**
 * MISSION, Playing a Mission: why `played` is not the Tactical combat of `setupSeed` as whoever leads the Agents can
 * have fought it; null where it is. Only its Tactical inputs may differ, and each must be one of the Agents' side.
 */
export function checkPlayedCombat(setupSeed: string, played: string): Rejection | null {
  const held = decodeTacticalSetupSeed(played);
  if (isRejection(held)) {
    return held;
  }
  if (encodeTacticalSetupSeed({ ...held, inputs: BEGIN_ALONE }) !== autoResolvedSetupSeedOf(setupSeed)) {
    return reject('not_the_tactical_combat', 'This is not the Tactical setup seed of that Mission.');
  }
  return held.inputs.every(({ input }) => isInputOfSide(input, 'agents'))
    ? null
    : reject(
        'not_an_input_of_the_agents',
        'Whoever plays a Mission gives Tactical inputs to its Agents alone.',
      );
}

/** Fights the Tactical combat of a Mission, given as its Tactical setup seed, to its end. */
export function fightMission(setupSeed: string, gdrs: GdrCatalog): TacticalCombatResult {
  const held = decodeTacticalSetupSeed(setupSeed);
  const result = isRejection(held) ? held : foughtOut(tacticalBuildOf(gdrs), held);
  if (isRejection(result)) {
    throw new EngineDefect(`The Tactical combat of a Mission was not fought: ${result.message}`);
  }
  return result;
}

/** MISSION, Quick combat of a Mission: fights one, given as the Tactical setup seed of its Tactical combat. */
export function fightMissionQuickly(setupSeed: string, gdrs: GdrCatalog): TacticalCombatResult {
  const held = decodeTacticalSetupSeed(setupSeed);
  const fought = isRejection(held) ? held : foughtQuickly(quickBuildOf(gdrs), held);
  if (isRejection(fought)) {
    throw new EngineDefect(`The Quick combat of a Mission was not fought: ${fought.message}`);
  }
  return fought.result;
}

/**
 * MISSION, Tactical combat report: what the Turn report holds of the Tactical combat of a Mission, from both sides as they were
 * before it and from its Result.
 */
export function tacticalCombatReportOf(
  fight: MissionFight,
  { result, setupSeed, redoable, quick }: FoughtMission,
  gdrs: GdrCatalog,
): TacticalCombatReport {
  if (result.agents.length !== fight.team.length || result.enemies.length !== fight.enemies.length) {
    throw new EngineDefect(`The Result is not that of the Tactical combat of ${fight.mission.id}`);
  }
  const persons = {
    agents: fight.team.map((agent) => personOfAgent(agent.state, gdrs)),
    enemies: fight.enemies.map((enemy) => personOfEnemy(enemy, gdrs)),
  };
  const ids = {
    agents: fight.team.map((agent) => agent.id),
    enemies: fight.enemies.map((enemy) => enemy.id),
  };
  // EQUIP, Ammo: only the Agents can run out of rounds.
  const carried: Record<'agents' | 'enemies', readonly CarriedInFight[]> = {
    agents: persons.agents.map(({ explosives }, place) => ({
      rounds: fight.rounds[place] ?? null,
      explosives,
    })),
    enemies: persons.enemies.map(({ explosives }) => ({ rounds: null, explosives })),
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
      ...must(carried[side][place], 'What a Combatant carries'),
    },
    final: {
      healthHundredths: final.healthHundredths,
      armorPoints: final.armorPoints,
      exhaustion: exhaustionOf({ exactExhaustionHundredths: final.exhaustionHundredths }),
      exactExhaustionHundredths: final.exhaustionHundredths,
      condition: final.condition,
      unconscious: final.unconscious,
      rounds: final.rounds,
      explosives: final.explosives,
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
  const atEnd = (side: 'agents' | 'enemies') =>
    persons[side].flatMap((person, place) => {
      const {
        condition,
        healthHundredths,
        armorPoints: left,
        exhaustionHundredths,
        explosives,
      } = must(result[side][place], 'Result of a Combatant');
      return condition === 'ableToFight'
        ? [
            {
              ...person,
              healthHundredths,
              armorPoints: left,
              exactExhaustionHundredths: exhaustionHundredths,
              explosives,
            },
          ]
        : [];
    });
  const archetype = must(
    gdrs.missionSiteArchetypes.find(({ id }) => id === fight.site.archetype),
    `MissionSiteArchetype ${fight.site.archetype}`,
  );
  const ratingsOf = (agents: readonly PersonToRate[], enemies: readonly PersonToRate[]) => ({
    agents: personsCombatRating(agents, gdrs),
    enemies: onTheirGround(personsCombatRating(enemies, gdrs), archetype),
  });
  return {
    mission: fight.mission.id,
    outcome: result.outcome,
    time: result.time,
    combatants: [...ofSide('agents'), ...ofSide('enemies')],
    ratingsStart: ratingsOf(persons.agents, persons.enemies),
    ratingsEnd: ratingsOf(atEnd('agents'), atEnd('enemies')),
    setupSeed,
    redoable,
    ...(quick === undefined ? {} : { quick }),
  };
}

/**
 * The Result that a Tactical combat report was made from, so that the Advance turn that resolved its Mission can be
 * worked out again with it, e.g. where another Mission of the same Turn is redone.
 */
export function resultOfReport({ outcome, time, combatants }: TacticalCombatReport): TacticalCombatResult {
  const sides = {
    agents: combatants.filter(({ side }) => side === 'agent'),
    enemies: combatants.filter(({ side }) => side === 'enemy'),
  };
  const placeOf = (id: string): CombatantResult['killedBy'] => {
    for (const side of ['agents', 'enemies'] as const) {
      const place = sides[side].findIndex((combatant) => combatant.id === id);
      if (place >= 0) {
        return { side, place };
      }
    }
    throw new EngineDefect(`The Tactical combat report has no ${id}`);
  };
  const resultOf = (combatant: CombatantReport): CombatantResult => ({
    healthHundredths: combatant.final.healthHundredths,
    armorPoints: combatant.final.armorPoints,
    exhaustionHundredths: combatant.final.exactExhaustionHundredths,
    condition: combatant.final.condition,
    unconscious: combatant.final.unconscious,
    killedBy: combatant.killedBy === null ? null : placeOf(combatant.killedBy),
    damageDealtHundredths: combatant.damageDealtHundredths,
    damageTakenHundredths: combatant.damageTakenHundredths,
    rounds: combatant.final.rounds,
    explosives: combatant.final.explosives,
  });
  return { outcome, time, agents: sides.agents.map(resultOf), enemies: sides.enemies.map(resultOf) };
}
