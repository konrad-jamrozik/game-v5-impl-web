/** MISSION (Missions): Mission site creation, MissionSiteArchetype selection, and Consequences. */
import { must, ratio, Rational, roundDown, roundUp } from '../../../kernel/index.ts';
import type {
  AgentParametersGdr,
  EnemyArchetypeGdr,
  FactionOperationLevelGdr,
  GdrCatalog,
  MissionSiteArchetypeGdr,
} from '../../../gdr/index.ts';
import type { Random } from '../../random.ts';
import {
  isServing,
  type AgentState,
  type Enemy,
  type Faction,
  type MissionSite,
  type MissionSiteOrigin,
} from '../../state/types.ts';
import {
  canTakeOrders,
  isInBase,
  isPersonAbleToFight,
  personOfAgent,
  personOfEnemy,
  type Person,
  type PersonGdrs,
} from '../agents/agents.ts';
import { ratingOfSide, ratingRulesOf, type RatingRulesGdrs } from '../combat/combat-rating.ts';
import { conditionHolds, type ConditionWorld } from '../conditions/conditions.ts';

/** The GDRs that the Combat rating of some persons taken as one side reads. */
type RatingGdrs = PersonGdrs & RatingRulesGdrs & Pick<GdrCatalog, 'armors'>;

/** Somebody to be rated; `armorPoints` is what is left of their armor, and all of it when absent. */
export type PersonToRate = Person & { readonly armorPoints?: number };

/**
 * COMBAT, Combat rating: that of some persons taken as one side, Agents or Enemies, as they are now: of those of them
 * who are Able to fight.
 */
export const personsCombatRating = (persons: readonly PersonToRate[], gdrs: RatingGdrs): number =>
  ratingOfSide(
    persons
      .filter((person) => isPersonAbleToFight(person, gdrs))
      .map((person) => ({
        ...person,
        armorPoints: person.armorPoints ?? must(gdrs.armors.get(person.armor), `Armor ${person.armor}`).armor,
      })),
    ratingRulesOf(gdrs),
  );

/** MISSION, Player-visible information: the Combat rating of some Agents taken as one side. */
export const agentsCombatRating = (
  agents: readonly AgentState[],
  gdrs: RatingGdrs & Pick<GdrCatalog, 'attributeParameters'>,
): number =>
  personsCombatRating(
    agents.map((agent) => personOfAgent(agent, gdrs)),
    gdrs,
  );

/**
 * MISSION, Ground factor: the Combat rating of Enemies of a Mission site of the MissionSiteArchetype, on their ground,
 * from the one they have anywhere.
 */
export const onTheirGround = (
  rating: number,
  { groundFactor }: Pick<MissionSiteArchetypeGdr, 'groundFactor'>,
): number => Math.round((rating * groundFactor) / 100);

/**
 * MISSION, Glossary, Capable for deployment: the Agent would be Able to fight as soon as their Tactical combat starts,
 * by the rule of the Tactical combat itself (REUSE, Rules read by other rules).
 */
export const isCapableForDeployment = (agent: AgentState, gdrs: PersonGdrs): boolean =>
  isPersonAbleToFight(personOfAgent(agent, gdrs), gdrs);

/**
 * MISSION, Glossary, Deployable Agent: a Serving Agent who is In base, can take orders, and is Capable for
 * deployment, i.e. one At assignment on a Base Assignment; a Recovering Agent is In base but cannot take orders.
 */
export const isDeployableAgent = (agent: AgentState, gdrs: PersonGdrs): boolean =>
  isServing(agent) && isInBase(agent) && canTakeOrders(agent) && isCapableForDeployment(agent, gdrs);

/**
 * MISSION, Whether a Mission site can exist: a Mission site of the MissionSiteArchetype targeting the Faction can exist
 * exactly when the Faction is not Eliminated and the MissionSiteArchetype's `can_exist_when`, if any, holds, with the
 * Faction supplied to every `mission_won` Condition. A Derived value of the given World state.
 */
export function missionSiteCanExist(
  archetype: MissionSiteArchetypeGdr,
  faction: Faction | undefined,
  world: ConditionWorld,
): boolean {
  if (faction === undefined || faction.state.eliminated) {
    return false;
  }
  return (
    archetype.canExistWhen === null || conditionHolds(archetype.canExistWhen, world, { faction: faction.id })
  );
}

/**
 * MISSION, Mission exhaustion: the exhaustion every survivor of a Mission gains,
 * exhaustion_per_mission + round up( exhaustion_per_pct_killed × 100 × K / D ), whatever the Combat outcome. It comes on
 * top of what the Tactical combat itself cost them.
 */
export function missionExhaustion(killed: number, teamSent: number, parameters: AgentParametersGdr): number {
  return (
    parameters.exhaustionPerMission +
    roundUp(ratio(parameters.exhaustionPerPctKilled * 100 * killed, teamSent))
  );
}

/** One Enemy when the Tactical combat of a Mission ends, as Loss severity reads them. */
interface EnemyAtCombatEnd {
  /** Their level, in hundredths. */
  readonly level: number;
  readonly healthHundredths: number;
  readonly mostHealthHundredths: number;
  readonly ableToFight: boolean;
}

/**
 * MISSION, Loss severity: the sum, over the Enemies Able to fight at the end, of their level times the share of their
 * Health that is left, over the sum of the levels of all the Enemies. Exhaustion does not count. It is 1 when all the
 * Enemies are of level 0.
 */
export function lossSeverity(enemies: readonly EnemyAtCombatEnd[]): Rational {
  let standing = Rational.ZERO;
  let total = Rational.ZERO;
  for (const enemy of enemies) {
    total = total.add(enemy.level);
    if (enemy.ableToFight) {
      standing = standing.add(ratio(enemy.level * enemy.healthHundredths, enemy.mostHealthHundredths));
    }
  }
  return total.gt(0) ? standing.div(total) : Rational.ONE;
}

/**
 * MISSION, Loss scaling: a Lost Response Mission's consequences, each Effect value scaled by its Loss severity L.
 * The funding change is round down( funding × L ), the Panic increase round up( 10 × panic × L ) / 10, i.e. to tenths
 * of a percentage point, and a `defeat` Effect applies unscaled.
 */
export function scaleLossConsequences(amounts: ConsequenceAmounts, severity: Rational): ConsequenceAmounts {
  return {
    ...amounts,
    fundingChange: roundDown(severity.mul(amounts.fundingChange)),
    panicIncreaseHundredths: roundUp(severity.mul(amounts.panicIncreaseHundredths).div(10)) * 10,
  };
}

/** MISSION, Mission site creation: unhurt and rested, with the level, the Weapon, and the Armor of the EnemyArchetype. */
export const createEnemy = (id: string, missionSiteId: string, archetype: EnemyArchetypeGdr): Enemy => ({
  id,
  archetype: archetype.id,
  constants: { missionSite: missionSiteId },
  state: {
    level: archetype.level,
    healthLostHundredths: 0,
    exactExhaustionHundredths: 0,
    weapon: archetype.weapon,
    armor: archetype.armor,
  },
});

/**
 * MISSION, Mission site creation and Enemy creation: one Active Mission site with its Enemies, created in the
 * authored order of the MissionSiteArchetype's `enemies`.
 */
export function createMissionSite(input: {
  newId: (type: 'mission-site' | 'enemy') => string;
  archetype: MissionSiteArchetypeGdr;
  origin: MissionSiteOrigin;
  targetFaction: string;
  turn: number;
  gdrs: EnemyRatingGdrs;
}): { site: MissionSite; enemies: Enemy[] } {
  const siteId = input.newId('mission-site');
  const enemies = createArchetypeEnemies(input.archetype, siteId, () => input.newId('enemy'), input.gdrs);
  return {
    site: {
      id: siteId,
      archetype: input.archetype.id,
      constants: {
        kind: input.archetype.kind === 'initiative' ? 'Initiative' : 'Response',
        origin: input.origin,
        targetFaction: input.targetFaction,
        turnCreated: input.turn,
        // MISSION, Mission site creation: the Combat rating of its Enemies taken as one side, as created.
        creationCombatRating: siteEnemiesCombatRating(enemies, input.archetype, input.gdrs),
      },
      state: {
        lifecycle: 'Active',
        turnsUntilExpiration: input.archetype.expiresInTurns,
        enemies: enemies.map((enemy) => enemy.id),
      },
    },
    enemies,
  };
}

/** The GDRs that rating Enemies reads, and creating those of a MissionSiteArchetype. */
type EnemyRatingGdrs = RatingGdrs & Pick<GdrCatalog, 'enemyArchetypes'>;

/**
 * MISSION, Mission site creation and Enemy creation: the Enemies of a Mission site of the MissionSiteArchetype, in the
 * authored order of its `enemies`. REUSE, Combat ratings of Enemies: the one implementation that both Mission site
 * creation and the Combat rating of a MissionSiteArchetype's Enemies call.
 */
export function createArchetypeEnemies(
  archetype: MissionSiteArchetypeGdr,
  siteId: string,
  newEnemyId: () => string,
  gdrs: Pick<GdrCatalog, 'enemyArchetypes'>,
): Enemy[] {
  const enemies: Enemy[] = [];
  for (const [archetypeId, count] of archetype.enemies) {
    const enemyArchetype = must(gdrs.enemyArchetypes.get(archetypeId), `EnemyArchetype ${archetypeId}`);
    for (let i = 0; i < count; i += 1) {
      enemies.push(createEnemy(newEnemyId(), siteId, enemyArchetype));
    }
  }
  return enemies;
}

/** COMBAT, Combat rating: that of one Enemy, wherever they are. */
export const enemyCombatRating = (enemy: Pick<Enemy, 'archetype' | 'state'>, gdrs: EnemyRatingGdrs): number =>
  personsCombatRating([personOfEnemy(enemy, gdrs)], gdrs);

/** MISSION, Mission site creation: the Combat rating of an Enemy of an EnemyArchetype as created. */
export const createdEnemyCombatRating = (archetype: EnemyArchetypeGdr, gdrs: EnemyRatingGdrs): number =>
  enemyCombatRating(createEnemy('rated', 'rated', archetype), gdrs);

/**
 * REUSE, Combat ratings of Enemies: the Combat rating of the Enemies of a Mission site of the MissionSiteArchetype
 * taken as one side, on their ground.
 */
export const siteEnemiesCombatRating = (
  enemies: readonly Pick<Enemy, 'archetype' | 'state'>[],
  archetype: Pick<MissionSiteArchetypeGdr, 'groundFactor'>,
  gdrs: EnemyRatingGdrs,
): number =>
  onTheirGround(
    personsCombatRating(
      enemies.map((enemy) => personOfEnemy(enemy, gdrs)),
      gdrs,
    ),
    archetype,
  );

/**
 * MISSION, Player-visible information: the Combat rating of a MissionSiteArchetype's Enemies, i.e. the Creation Combat
 * rating of every Mission site of it, rated from the Enemies Mission site creation creates for it.
 */
export function archetypeEnemiesCombatRating(
  archetype: MissionSiteArchetypeGdr,
  gdrs: EnemyRatingGdrs,
): number {
  return siteEnemiesCombatRating(
    createArchetypeEnemies(archetype, 'rated', () => 'rated', gdrs),
    archetype,
    gdrs,
  );
}

/**
 * MISSION, MissionSiteArchetype selection: the initiating Faction's previous operation, i.e. the MissionSiteArchetype of
 * the Response Mission site its latest earlier Faction operation occurrence created, read from that retained Mission
 * site; none for a Faction with no earlier occurrence. Mission sites are kept in creation order, so the latest is the
 * last.
 */
export function previousOperation(
  factionId: string,
  missionSites: Readonly<Record<string, MissionSite>>,
): string | null {
  let previous: string | null = null;
  for (const site of Object.values(missionSites)) {
    const origin = site.constants.origin;
    if (origin.kind === 'FactionOperation' && origin.initiatingFaction === factionId) {
      previous = site.archetype;
    }
  }
  return previous;
}

/**
 * MISSION, MissionSiteArchetype selection: uniform over the MissionSiteArchetypes of kind response whose
 * `operation_level` equals the level of the occurrence's Faction operation level, except that when there are two or
 * more such candidates, the initiating Faction's previous operation is not a possible value.
 */
export function selectResponseArchetype(
  random: Random,
  factionId: string,
  operationLevel: number,
  archetypes: readonly MissionSiteArchetypeGdr[],
  previous: string | null,
): MissionSiteArchetypeGdr {
  const candidates = archetypes.filter(
    (archetype) => archetype.kind === 'response' && archetype.operationLevel === operationLevel,
  );
  const possible =
    candidates.length >= 2 ? candidates.filter((archetype) => archetype.id !== previous) : candidates;
  const chosen = random.weighted(
    `mission.archetypeSelection.${factionId}`,
    possible.map((archetype) => [archetype.id, 1] as const),
  );
  return must(
    possible.find((archetype) => archetype.id === chosen),
    `MissionSiteArchetype for Faction operation level ${operationLevel}`,
  );
}

/**
 * MISSION, Consequences: the FactionOperationLevel in a Response Mission site's origin, whether a Faction operation
 * occurrence or a Scheduled origin; none for an Initiative Mission site.
 */
export function originOperationLevel(
  origin: MissionSiteOrigin,
  levels: readonly FactionOperationLevelGdr[],
): FactionOperationLevelGdr | null {
  return origin.kind === 'Investigation'
    ? null
    : (levels.find((level) => level.id === origin.operationLevel) ?? null);
}

/** The amounts one consequence applies; see MISSION, Consequences. */
export interface ConsequenceAmounts {
  readonly money: number;
  readonly fundingChange: number;
  /** The Panic increase and Panic reduction, Decimal quantities in hundredths of a percentage point. */
  readonly panicIncreaseHundredths: number;
  readonly panicReductionHundredths: number;
  readonly eliminateTargetFaction: boolean;
  /** Whether a `defeat` Effect applies, which loses the Campaign (ENDING, Defeat Effect kind). */
  readonly defeat: boolean;
}

const NO_CONSEQUENCE: ConsequenceAmounts = {
  money: 0,
  fundingChange: 0,
  panicIncreaseHundredths: 0,
  panicReductionHundredths: 0,
  eliminateTargetFaction: false,
  defeat: false,
};

/**
 * MISSION, Consequences: the consequences of a final state, by the kind of the Mission site. `operationLevel` is
 * the FactionOperationLevel of a Response Mission site's origin.
 */
export function consequencesOf(
  finalState: 'Won' | 'Lost' | 'Expired' | 'Cancelled',
  archetype: MissionSiteArchetypeGdr,
  operationLevel: FactionOperationLevelGdr | null,
): ConsequenceAmounts {
  if (finalState === 'Cancelled') {
    return NO_CONSEQUENCE;
  }
  if (archetype.kind === 'initiative') {
    if (finalState !== 'Won') {
      return NO_CONSEQUENCE;
    }
    return {
      ...NO_CONSEQUENCE,
      money: archetype.onWin.money,
      fundingChange: archetype.onWin.funding,
      panicReductionHundredths: archetype.onWin.panicReductionHundredths,
      eliminateTargetFaction: archetype.onWin.eliminateTargetFaction,
    };
  }
  const level = must(operationLevel, 'FactionOperationLevel of a Response Mission site');
  if (finalState === 'Won') {
    return { ...NO_CONSEQUENCE, money: level.onWin.money, fundingChange: level.onWin.funding };
  }
  return {
    ...NO_CONSEQUENCE,
    panicIncreaseHundredths: level.onIgnoredOrLost.panicIncreaseHundredths,
    fundingChange: level.onIgnoredOrLost.funding,
    defeat: level.onIgnoredOrLost.defeat,
  };
}
