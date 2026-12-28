/**
 * The Player-visible views that Player API returns. Each view is built anew from the World state it is asked
 * for, so it is detached and always equals what the current Campaign state gives; see ENG, Derived value
 * consistency. No view reads a hidden value.
 */
import { deepFreeze, detach, must } from '../../kernel/index.ts';
import type { EnemyArchetypeGdr, ExplosiveGdr, GdrCatalog } from '../../gdr/index.ts';
import { GAME_BUILD } from '../game-build.ts';
import { checkGameAction } from '../actions/actions.ts';
import {
  agentName,
  attributesOf,
  averageLevelOf,
  canTakeOrders,
  exhaustionOf,
  healthOfAgent,
  isAway,
  isFitForWork,
  isInBase,
  isPersonAbleToFight,
  mostHealthOfAgent,
  personOfAgent,
  personOfEnemy,
  workCapacity,
  workContribution,
} from '../mechanics/agents/agents.ts';
import { allAt, mostHealthOf } from '../mechanics/combat-v2/attributes.ts';
import { carryingCapacityOf } from '../mechanics/combat-v2/stats.ts';
import { damageBounds } from '../mechanics/combat/combat.ts';
import { missionSiteEnemyArchetypes } from '../mechanics/combat/detached-combat.ts';
import {
  agencyCaps,
  contractingAtAssignment,
  contractingWork,
  countDeployed,
  countServing,
  countTraining,
  income,
  upgradedRates,
  upkeep,
  type UpgradedRates,
  countContracting,
} from '../mechanics/economy/economy.ts';
import {
  isAssessedLead,
  progressGain,
  progressOf,
  requiredProgressRange,
} from '../mechanics/investigations/investigations.ts';
import {
  activeInvestigationOf,
  createsMissionSite,
  completionCount,
  factionOfLead,
  initiativeOperationLevels,
  leadAvailability,
  leadInitiativeOperationLevel,
  leadOfMissionSite,
  leadStatus,
  currentContractingCap,
  contractingCapGrowth,
} from '../mechanics/leads/leads.ts';
import {
  agentsCombatRating,
  archetypeEnemiesCombatRating,
  consequencesOf,
  createEnemy,
  enemyCombatRating,
  isDeployableAgent,
  personsCombatRating,
  siteEnemiesCombatRating,
  type ConsequenceAmounts,
} from '../mechanics/missions/missions.ts';
import { healthRecoveryRateHundredths, recoveryTurnsRemaining } from '../mechanics/recovery/recovery.ts';
import {
  ammoNeeds,
  equipmentGdr,
  equippedCounts,
  explosivesCarried,
  magazineOf,
  roundsTakenAlong,
  storageCount,
  unlockedEquipment,
  wearing,
} from '../mechanics/equipment/equipment.ts';
import {
  articleForTerm,
  resolveArticles,
  tutorialBubbleVisible,
  visibleArticles,
  type ResolvedArticle,
} from '../mechanics/compendium/compendium.ts';
import type {
  ActionAvailability,
  AgencyView,
  EquipmentItemView,
  EquipmentView,
  AgentView,
  AvailableActionsView,
  CollectionChanges,
  ConsequenceView,
  CampaignConfigurationView,
  CurrentLiveWorldStateView,
  CurrentRetiredWorldStateView,
  CompendiumArticleView,
  DeploymentPreview,
  EnemyView,
  ExplosiveEffectsView,
  FactionView,
  GameDataView,
  CombatSimulatorContent,
  HistoryView,
  InvestigationView,
  LeadView,
  MissionSiteView,
  MissionView,
  TutorialBubbleView,
  WorldStateChanges,
} from '../player-api.ts';
import { reject, type Rejection } from '../result.ts';
import type { ActionRecord } from '../rules.ts';
import { summarize } from '../state/summary.ts';
import { isServing } from '../state/types.ts';
import type {
  Agent,
  CampaignState,
  CurrentWorldState,
  Enemy,
  Investigation,
  Mission,
  MissionSite,
  TurnReport,
} from '../state/types.ts';

function ratesOf(world: CurrentWorldState, gdrs: GdrCatalog): UpgradedRates {
  return upgradedRates(
    gdrs.agentParameters,
    gdrs.recoveryParameters,
    gdrs.upgrades,
    world.agency.state.acquisitions,
  );
}

/**
 * COMBAT, Combat rating, Rested Combat rating, and Equipment Combat rating of one Agent: as they are; with exhaustion 0
 * and no Health lost; and what they have over the same Agent with the AgentArchetype's `weapon` and `armor` and without
 * Explosives. A Terminated Agent has none of them.
 */
function agentRatings(
  agent: Agent['state'],
  gdrs: GdrCatalog,
): Pick<AgentView, 'combatRating' | 'restedCombatRating' | 'equipmentCombatRating'> {
  if (!isServing(agent)) {
    return { combatRating: null, restedCombatRating: null, equipmentCombatRating: null };
  }
  const rate = (changes: Partial<Agent['state']>): number =>
    agentsCombatRating([{ ...agent, ...changes }], gdrs);
  const { weapon, armor } = gdrs.agentArchetype;
  const now = rate({});
  return {
    combatRating: now,
    restedCombatRating: rate({ exactExhaustionHundredths: 0, healthLostHundredths: 0 }),
    equipmentCombatRating: now - rate({ weapon, armor, explosives: {} }),
  };
}

/** EQUIP: the Storage and every Item and AmmoType with its counts, Unlocked, and Ammo needs. */
function equipmentView(world: CurrentWorldState, gdrs: GdrCatalog): EquipmentView {
  const equipped = equippedCounts(
    Object.values(world.agents).map((agent) => agent.state),
    gdrs,
  );
  const unlocked = unlockedEquipment(world, gdrs);
  const needs = new Map(ammoNeeds(world, gdrs).map((need) => [need.ammoType, need]));
  const row = (
    id: string,
    kind: EquipmentItemView['kind'],
    name: string,
    price: number,
    stat: number | null,
    ammoType: string | null,
    ratingFactor: number | null,
  ): EquipmentItemView => {
    const available = storageCount(world, id);
    const used = equipped.get(id) ?? 0;
    const need = needs.get(id);
    return {
      id,
      kind,
      name,
      price,
      stat,
      ratingFactorHundredths: ratingFactor,
      effects: null,
      ammoType,
      magazine: kind === 'weapon' ? magazineOf(id, gdrs) : 0,
      weightHundredths: kind === 'ammo' ? 0 : weightOf(kind, id, gdrs),
      owned: available + used,
      equipped: used,
      available,
      unlocked: unlocked.has(id),
      ammoAgents: need?.agents ?? 0,
      ammoNeeded: need?.needed ?? 0,
      ammoShort: need?.short ?? false,
    };
  };
  const items: EquipmentItemView[] = [];
  for (const { id, name, price, damage, ammoType, ratingFactor } of gdrs.weapons.values()) {
    if (price !== null) {
      items.push(row(id, 'weapon', name, price, damage, ammoType, ratingFactor));
    }
  }
  for (const armor of gdrs.armors.values()) {
    if (armor.price !== null) {
      items.push(row(armor.id, 'armor', armor.name, armor.price, armor.armor, null, null));
    }
  }
  for (const explosive of gdrs.explosives) {
    const { id, name, price, damage, ratingFactor } = explosive;
    if (price !== null) {
      items.push({
        ...row(id, 'explosive', name, price, damage, null, ratingFactor),
        effects: effectsOf(explosive),
      });
    }
  }
  for (const ammo of gdrs.ammoTypes.values()) {
    items.push(row(ammo.id, 'ammo', ammo.name, ammo.price, null, null, null));
  }
  return {
    items,
    salePriceFraction: {
      numerator: Number(gdrs.equipment.salePriceFraction.n),
      denominator: Number(gdrs.equipment.salePriceFraction.d),
    },
    ammoPackRounds: gdrs.equipment.ammoPackRounds,
    magazinesCarried: gdrs.equipment.magazinesCarried,
    explosivesPerAgent: gdrs.equipment.explosivesPerAgent,
    ammoShortMagazinesPerAgent: gdrs.equipment.ammoShortMagazinesPerAgent,
    fallbackWeapon: gdrs.combatParameters.fallbackWeapon,
    fallbackArmor: gdrs.equipment.fallbackArmor,
    fallbackWeaponName: gdrs.weapons.get(gdrs.combatParameters.fallbackWeapon)?.name ?? '',
    fallbackArmorName: gdrs.armors.get(gdrs.equipment.fallbackArmor)?.name ?? '',
    fallbackWeaponDamage: gdrs.weapons.get(gdrs.combatParameters.fallbackWeapon)?.damage ?? 0,
    fallbackWeaponRatingFactorHundredths:
      gdrs.weapons.get(gdrs.combatParameters.fallbackWeapon)?.ratingFactor ?? 0,
    fallbackArmorValue: gdrs.armors.get(gdrs.equipment.fallbackArmor)?.armor ?? 0,
    fallbackWeaponWeightHundredths: weightOf('weapon', gdrs.combatParameters.fallbackWeapon, gdrs),
    fallbackArmorWeightHundredths: weightOf('armor', gdrs.equipment.fallbackArmor, gdrs),
  };
}

/** TCOMBAT, Explosives: what the Blast of an Explosive does beside its damage. */
const effectsOf = ({ stun, blastRadius, burnRadius }: ExplosiveGdr): ExplosiveEffectsView => ({
  stun: stun ?? 0,
  blastRadiusHundredths: blastRadius,
  burnRadiusHundredths: burnRadius,
});

/** The damage of a Weapon and the points of an Armor, with their names. */
function equippedOf(
  worn: Pick<Agent['state'], 'weapon' | 'armor'>,
  gdrs: GdrCatalog,
): Pick<AgentView, 'weapon' | 'weaponName' | 'weaponDamage' | 'armor' | 'armorName' | 'armorPoints'> {
  const weapon = must(gdrs.weapons.get(worn.weapon), `Weapon ${worn.weapon}`);
  const armor = must(gdrs.armors.get(worn.armor), `Armor ${worn.armor}`);
  return {
    weapon: weapon.id,
    weaponName: weapon.name,
    weaponDamage: weapon.damage,
    armor: armor.id,
    armorName: armor.name,
    armorPoints: armor.armor,
  };
}

/** TSTRAIN, Load: the weight of one Weapon, Armor, or Explosive, in hundredths of a kilogram. */
function weightOf(kind: 'weapon' | 'armor' | 'explosive', id: string, gdrs: GdrCatalog): number {
  switch (kind) {
    case 'weapon':
      return gdrs.weaponHandlings.find((handling) => handling.weapon === id)?.weight ?? 0;
    case 'armor':
      return gdrs.tacticalStrainParameters.armorWeight * must(gdrs.armors.get(id), `Armor ${id}`).armor;
    case 'explosive':
      return gdrs.explosives.find((explosive) => explosive.id === id)?.weight ?? 0;
  }
}

/** TSTRAIN, Load: what an Agent carries, and their Carrying capacity. */
function loadOf(
  agent: Agent['state'],
  gdrs: GdrCatalog,
): Pick<AgentView, 'loadHundredths' | 'carryingCapacityHundredths'> {
  return {
    loadHundredths:
      weightOf('weapon', agent.weapon, gdrs) +
      weightOf('armor', agent.armor, gdrs) +
      Object.entries(agent.explosives).reduce(
        (sum, [id, count]) => sum + count * weightOf('explosive', id, gdrs),
        0,
      ),
    carryingCapacityHundredths: carryingCapacityOf(
      gdrs.tacticalStrainParameters,
      attributesOf(agent, gdrs).strength,
    ),
  };
}

function agentView(
  agent: Agent,
  gdrs: GdrCatalog,
  healthRecoveryPctHundredths: number,
  shortAmmo: ReadonlySet<string>,
): AgentView {
  const s = agent.state;
  const serving = isServing(s);
  const mostHealth = mostHealthOfAgent(s, gdrs);
  const { ammoType } = must(gdrs.weapons.get(s.weapon), `Weapon ${s.weapon}`);
  return {
    id: agent.id,
    archetype: agent.archetype,
    archetypeName: gdrs.agentArchetype.name,
    agency: agent.constants.agency,
    turnHired: agent.constants.turnHired,
    firstName: agent.constants.firstName,
    lastName: agent.constants.lastName,
    name: agentName(agent.constants),
    agentStatus: s.status,
    attributes: attributesOf(s, gdrs),
    averageLevel: averageLevelOf(s, gdrs),
    workCapacity: workCapacity(exhaustionOf(s), gdrs.agentParameters),
    healthHundredths: healthOfAgent(s, gdrs),
    healthLostHundredths: s.healthLostHundredths,
    mostHealthHundredths: mostHealth,
    exhaustion: exhaustionOf(s),
    exactExhaustionHundredths: s.exactExhaustionHundredths,
    ...equippedOf(s, gdrs),
    explosives: { ...s.explosives },
    ...loadOf(s, gdrs),
    assignment: s.assignment === null ? null : { ...s.assignment },
    canTakeOrders: canTakeOrders(s),
    fitForWork: isFitForWork(s, gdrs.agentParameters),
    inBase: isInBase(s),
    away: isAway(s),
    ableToFight: serving && isPersonAbleToFight(personOfAgent(s, gdrs), gdrs),
    deployable: isDeployableAgent(s, gdrs),
    ...agentRatings(s, gdrs),
    weaponAmmoType: ammoType,
    ammoShort: ammoType !== null && shortAmmo.has(ammoType),
    participationHistory: s.participationHistory.map((item) => ({ ...item })),
    enemiesKilled: s.enemiesKilled,
    turnTerminated: s.turnTerminated,
    killedBy: s.killedBy === null ? null : { ...s.killedBy },
    healthRecoveryRateHundredths: serving
      ? healthRecoveryRateHundredths(mostHealth, healthRecoveryPctHundredths)
      : null,
    recoveryTurnsRemaining:
      serving && s.assignment?.kind === 'Recovery'
        ? recoveryTurnsRemaining(s.healthLostHundredths, mostHealth, healthRecoveryPctHundredths)
        : null,
  };
}

/** A built Agent view with the inputs it was built from, so that it is reused only while all of them are the same. */
interface CachedAgentView {
  readonly gdrs: GdrCatalog;
  readonly healthRecoveryPctHundredths: number;
  readonly shortKey: string;
  readonly view: AgentView;
}

/**
 * Agent views by the Agent they show. An Agent in Campaign state is immutable, and a commit that changes an Agent
 * replaces its object, so an entry found for the same object, GDRs, rate, and short AmmoTypes is the view `agentView`
 * would build again. The views are frozen because every caller shares them.
 */
const AGENT_VIEWS = new WeakMap<Agent, CachedAgentView>();

/** The views of the given Agents, built with the Agency's current rates, each reused when unchanged. */
function agentViews(agents: readonly Agent[], world: CurrentWorldState, gdrs: GdrCatalog): AgentView[] {
  const healthRecoveryPctHundredths = ratesOf(world, gdrs).healthRecoveryPctHundredths;
  // EQUIP, Ammo short: read from the whole Agency, so the cache key holds it.
  const shortAmmo = new Set(
    ammoNeeds(world, gdrs)
      .filter((need) => need.short)
      .map((need) => need.ammoType),
  );
  const shortKey = [...shortAmmo].join(' ');
  return agents.map((agent) => {
    const cached = AGENT_VIEWS.get(agent);
    if (
      cached !== undefined &&
      cached.gdrs === gdrs &&
      cached.healthRecoveryPctHundredths === healthRecoveryPctHundredths &&
      cached.shortKey === shortKey
    ) {
      return cached.view;
    }
    const view = deepFreeze(agentView(agent, gdrs, healthRecoveryPctHundredths, shortAmmo));
    if (Object.isFrozen(agent)) {
      AGENT_VIEWS.set(agent, { gdrs, healthRecoveryPctHundredths, shortKey, view });
    }
    return view;
  });
}

function enemyView(enemy: Enemy, gdrs: GdrCatalog): EnemyView {
  const s = enemy.state;
  const person = personOfEnemy(enemy, gdrs);
  return {
    id: enemy.id,
    archetype: enemy.archetype,
    archetypeName: gdrs.enemyArchetypes.get(enemy.archetype)?.name ?? enemy.archetype,
    archetypeAbbreviation: gdrs.enemyArchetypes.get(enemy.archetype)?.abbreviation ?? enemy.archetype,
    missionSite: enemy.constants.missionSite,
    level: s.level,
    healthHundredths: person.healthHundredths,
    healthLostHundredths: s.healthLostHundredths,
    mostHealthHundredths: person.mostHealthHundredths,
    exhaustion: exhaustionOf(s),
    ...equippedOf(s, gdrs),
    combatRating: enemyCombatRating(enemy, gdrs),
  };
}

function consequenceView(amounts: ConsequenceAmounts): ConsequenceView {
  return {
    money: amounts.money,
    fundingChange: amounts.fundingChange,
    panicIncreaseHundredths: amounts.panicIncreaseHundredths,
    panicReductionHundredths: amounts.panicReductionHundredths,
    eliminatesTargetFaction: amounts.eliminateTargetFaction,
    defeat: amounts.defeat,
  };
}

function missionOfSite(world: CurrentWorldState, siteId: string): Mission | null {
  return Object.values(world.missions).find((mission) => mission.constants.missionSite === siteId) ?? null;
}

/** `missionBySite`, when given, is the Mission of each Mission site of `world`, so that no Mission is searched for. */
function missionSiteView(
  site: MissionSite,
  world: CurrentWorldState,
  gdrs: GdrCatalog,
  missionBySite?: ReadonlyMap<string, Mission>,
): MissionSiteView {
  const archetype = must(
    gdrs.missionSiteArchetypes.find((item) => item.id === site.archetype),
    `MissionSiteArchetype ${site.archetype}`,
  );
  const origin = site.constants.origin;
  const level =
    origin.kind === 'Investigation'
      ? null
      : (gdrs.factionOperationLevels.find((item) => item.id === origin.operationLevel) ?? null);
  const enemies = site.state.enemies.map((id) => must(world.enemies[id], `Enemy ${id}`));
  const lead = leadOfMissionSite(site, world.investigations);
  return {
    id: site.id,
    archetype: site.archetype,
    name: archetype.name,
    kind: site.constants.kind,
    origin: { ...origin },
    lead,
    initiativeOperationLevel: lead === null ? null : leadInitiativeOperationLevel(lead, gdrs),
    operationLevel: level === null ? null : { id: level.id, level: level.level, name: level.name },
    targetFaction: site.constants.targetFaction,
    turnCreated: site.constants.turnCreated,
    creationCombatRating: site.constants.creationCombatRating,
    combatMap: archetype.combatMap,
    teamLimit: archetype.teamLimit,
    lifecycle: site.state.lifecycle,
    turnsUntilExpiration: site.state.turnsUntilExpiration,
    enemies: enemies.map((enemy) => enemyView(enemy, gdrs)),
    // REUSE, Combat ratings of Enemies.
    enemiesCombatRating: siteEnemiesCombatRating(enemies, archetype, gdrs),
    rewards: consequenceView(consequencesOf('Won', archetype, level)),
    penalties: consequenceView(consequencesOf('Lost', archetype, level)),
    mission:
      (missionBySite === undefined ? missionOfSite(world, site.id) : missionBySite.get(site.id))?.id ?? null,
  };
}

function missionView(mission: Mission, world: CurrentWorldState): MissionView {
  return {
    id: mission.id,
    archetype: mission.archetype,
    missionSite: mission.constants.missionSite,
    kind: must(world.missionSites[mission.constants.missionSite], 'Mission site').constants.kind,
    turnDeployed: mission.constants.turnDeployed,
    teamSent: [...mission.constants.teamSent],
    lifecycle: mission.state.lifecycle,
    currentTeam: [...mission.state.currentTeam],
  };
}

/** INVSTG, Investigation progress: that of these Agents when they all work on one Investigation, in hundredths. */
const teamProgressGain = (agents: readonly Agent['state'][], gdrs: GdrCatalog): number =>
  progressGain(
    agents.length,
    agents.reduce((sum, agent) => sum + progressOf(agent, gdrs), 0),
    gdrs.investigationParameters,
  );

function investigationView(
  investigation: Investigation,
  world: CurrentWorldState,
  gdrs: GdrCatalog,
): InvestigationView {
  const lead = must(
    gdrs.leads.find((item) => item.id === investigation.constants.lead),
    `Lead ${investigation.constants.lead}`,
  );
  const members = investigation.state.currentTeam.map((id) => must(world.agents[id], `Agent ${id}`));
  // INVSTG, Projected progress gain: n and S over the members At assignment only.
  const working = members.filter((agent) => agent.state.status === 'AtAssignment');
  const projected =
    investigation.state.lifecycle === 'Active'
      ? teamProgressGain(
          working.map((agent) => agent.state),
          gdrs,
        )
      : null;
  return {
    id: investigation.id,
    archetype: investigation.archetype,
    lead: lead.id,
    leadName: lead.name,
    turnStarted: investigation.constants.turnStarted,
    lifecycle: investigation.state.lifecycle,
    progress: investigation.state.progress,
    assessed: investigation.state.assessed,
    actualRequiredProgress: 'unknown',
    currentTeam: members.map((agent) => ({ agent: agent.id, agentStatus: agent.state.status })),
    projectedProgressGain: projected,
  };
}

/**
 * LEAD, Player-visible information: only discovered Leads; an undiscovered Lead is left out of every result. With
 * `reveal`, DEV, Revealed presentation: every Lead, each as though discovered and Assessed, while
 * `canBeInvestigatedNow` still follows the Lead as it is, because every Player action is validated as without it.
 */
function leadViews(world: CurrentWorldState, gdrs: GdrCatalog, reveal = false): LeadView[] {
  return gdrs.leads.flatMap((lead) => {
    const actual = leadAvailability(lead, world, gdrs.missionSiteArchetypes);
    if (!actual.discovered && !reveal) {
      return [];
    }
    const availability = reveal
      ? {
          ...actual,
          discovered: true,
          available:
            actual.mayBeInvestigatedAgain &&
            actual.noUnfinishedMissionSite &&
            actual.missionSiteCanExist &&
            actual.factionNotEliminated,
        }
      : actual;
    const active = activeInvestigationOf(lead.id, world.investigations);
    // INVSTG, Player-visible information: the Required progress and its range only for an Assessed Lead.
    const assessed = reveal || isAssessedLead(lead.id, world.investigations);
    return {
      id: lead.id,
      name: lead.name,
      description: lead.description,
      factionArchetype: lead.faction,
      faction: factionOfLead(lead, world)?.id ?? null,
      assessed,
      requiredProgress: assessed ? lead.requiredProgress : 'unknown',
      requiredProgressRange: assessed
        ? requiredProgressRange(lead.requiredProgress, gdrs.investigationParameters)
        : 'unknown',
      investigateAgain: lead.investigateAgain,
      createsMissionSite: lead.onCompletion.createMissionSite,
      eliminatesFaction: lead.onCompletion.eliminateFaction,
      unlocksContracting: lead.onCompletion.unlockContracting,
      winsCampaign: lead.onCompletion.winCampaign,
      completionCount: completionCount(lead.id, world.investigations),
      initiativeOperationLevel: leadInitiativeOperationLevel(lead.id, gdrs),
      available: availability.available,
      status: leadStatus(availability),
      canBeInvestigatedNow: actual.available && active === null,
      activeInvestigation: active?.id ?? null,
    } satisfies LeadView;
  });
}

/** FACTION, Player-visible information: never the Faction activity level or either countdown. */
function factionViews(world: CurrentWorldState, gdrs: GdrCatalog): FactionView[] {
  return Object.values(world.factions).map((faction) => ({
    id: faction.id,
    archetype: faction.archetype,
    name: gdrs.factionArchetypes.find((item) => item.id === faction.archetype)?.name ?? faction.archetype,
    eliminated: faction.state.eliminated,
    eliminatedTurn: faction.state.eliminatedTurn,
  }));
}

function agencyView(world: CurrentWorldState, gdrs: GdrCatalog): AgencyView {
  const agents = Object.values(world.agents).map((agent) => agent.state);
  const caps = agencyCaps(gdrs.economy, gdrs.upgrades, world.agency.state.acquisitions);
  const serving = countServing(agents);
  return {
    id: world.agency.id,
    archetype: world.agency.archetype,
    name: gdrs.agencyArchetype.name,
    money: world.agency.state.money,
    funding: world.agency.state.funding,
    upgrades: gdrs.upgrades.map((upgrade) => ({
      id: upgrade.id,
      name: upgrade.name,
      price: upgrade.price,
      effect: upgrade.effect,
      incrementHundredths: upgrade.incrementHundredths,
      acquisitions: world.agency.state.acquisitions[upgrade.id] ?? 0,
      maxAcquisitions: upgrade.maxAcquisitions,
    })),
    ...caps,
    contractingCap: currentContractingCap(world, gdrs),
    contractingUnlocked: world.agency.state.contractingUnlocked,
    contractingCapGrowth: contractingCapGrowth(world, gdrs),
    contractingAgents: countContracting(agents),
    ...ratesOf(world, gdrs),
    equipment: equipmentView(world, gdrs),
    servingAgents: serving,
    deployedAgents: countDeployed(agents),
    trainingAgents: countTraining(agents),
    // ECON, Projected income and upkeep.
    projectedIncome: income(
      world.agency.state.funding,
      contractingAtAssignment(agents).map((agent) =>
        workContribution(agent, contractingWork(gdrs.economy), gdrs),
      ),
    ),
    projectedUpkeep: upkeep(serving, gdrs.economy),
    hireCost: gdrs.economy.hireCost,
  };
}

/**
 * Whether a Mission site is in Current world state: an Unfinished Mission site. One in a Final Mission site state is
 * Retired; see MISSION, Mission site properties.
 */
function siteIsCurrent(site: MissionSite): boolean {
  return site.state.lifecycle === 'Active' || site.state.lifecycle === 'Deployed';
}

/** `player.queries.getCurrentLiveWorldState()`; see WHIST, Current world state, Turn report, and history. */
export function currentLiveWorldStateView(state: CampaignState, gdrs: GdrCatalog): CurrentLiveWorldStateView {
  const world = state.world.current;
  return {
    ...currentLiveScalars(world, gdrs),
    agency: agencyView(world, gdrs),
    agents: agentViews(
      Object.values(world.agents).filter((agent) => isServing(agent.state)),
      world,
      gdrs,
    ),
    investigations: Object.values(world.investigations)
      .filter((investigation) => investigation.state.lifecycle === 'Active')
      .map((investigation) => investigationView(investigation, world, gdrs)),
    missionSites: Object.values(world.missionSites)
      .filter((site) => siteIsCurrent(site))
      .map((site) => missionSiteView(site, world, gdrs)),
    missions: Object.values(world.missions)
      .filter((mission) => mission.state.lifecycle === 'Deployed')
      .map((mission) => missionView(mission, world)),
    factions: factionViews(world, gdrs),
  };
}

/** `player.queries.getCurrentRetiredWorldState()`; see WHIST, Current world state, Turn report, and history. */
export function currentRetiredWorldStateView(
  state: CampaignState,
  gdrs: GdrCatalog,
): CurrentRetiredWorldStateView {
  const world = state.world.current;
  return {
    leads: leadViews(world, gdrs),
    agents: agentViews(
      Object.values(world.agents).filter((agent) => !isServing(agent.state)),
      world,
      gdrs,
    ),
    investigations: Object.values(world.investigations)
      .filter((investigation) => investigation.state.lifecycle !== 'Active')
      .map((investigation) => investigationView(investigation, world, gdrs)),
    missionSites: retiredSites(world).map((site) =>
      missionSiteView(site, world, gdrs, missionsBySite(world)),
    ),
    missions: retiredMissions(world).map((mission) => missionView(mission, world)),
  };
}

const retiredSites = (world: CurrentWorldState): MissionSite[] =>
  Object.values(world.missionSites).filter((site) => !siteIsCurrent(site));
const retiredMissions = (world: CurrentWorldState): Mission[] =>
  Object.values(world.missions).filter((mission) => mission.state.lifecycle !== 'Deployed');
const retiredInvestigations = (world: CurrentWorldState): Investigation[] =>
  Object.values(world.investigations).filter((investigation) => investigation.state.lifecycle !== 'Active');

/** The Mission at each Mission site that has one, read once rather than searched for each Mission site. */
function missionsBySite(world: CurrentWorldState): ReadonlyMap<string, Mission> {
  return new Map(Object.values(world.missions).map((mission) => [mission.constants.missionSite, mission]));
}

/**
 * The changes of one collection of a World state view: the elements whose view differs, compared as values, and the
 * order of all of them when elements entered or left it. `same` tells, from the state alone, that an element's view
 * cannot have changed, so that a long collection that an action leaves alone is not built again.
 */
function collectionChanges<E extends { readonly id: string }, V extends { readonly id: string }>(
  before: readonly E[],
  after: readonly E[],
  viewBefore: (element: E) => V,
  viewAfter: (element: E) => V,
  same: (was: E, now: E) => boolean,
): CollectionChanges<V> | undefined {
  const was = new Map(before.map((element) => [element.id, element]));
  const changed: V[] = [];
  for (const element of after) {
    const old = was.get(element.id);
    if (old !== undefined && same(old, element)) {
      continue;
    }
    const view = viewAfter(element);
    if (old === undefined || JSON.stringify(viewBefore(old)) !== JSON.stringify(view)) {
      changed.push(view);
    }
  }
  const membership =
    before.length !== after.length || after.some((element, index) => before[index]?.id !== element.id);
  if (changed.length === 0 && !membership) {
    return undefined;
  }
  return membership ? { changed, order: after.map((element) => element.id) } : { changed };
}

/** The changes of a collection of Agent views; cached views show by identity which Agents did not change. */
function agentChanges(
  before: readonly Agent[],
  beforeWorld: CurrentWorldState,
  after: readonly Agent[],
  afterWorld: CurrentWorldState,
  gdrs: GdrCatalog,
): CollectionChanges<AgentView> | undefined {
  const viewsBefore = new Map(agentViews(before, beforeWorld, gdrs).map((view) => [view.id, view]));
  const viewsAfter = new Map(agentViews(after, afterWorld, gdrs).map((view) => [view.id, view]));
  const view = (views: ReadonlyMap<string, AgentView>, agent: Agent) =>
    must(views.get(agent.id), `Agent ${agent.id}`);
  return collectionChanges(
    before,
    after,
    (agent) => view(viewsBefore, agent),
    (agent) => view(viewsAfter, agent),
    (was, now) => view(viewsBefore, was) === view(viewsAfter, now),
  );
}

/**
 * PAPI, Action results: every change from `before` to `after` in what `currentLiveWorldStateView` and
 * `currentRetiredWorldStateView` return. Within a Turn, a Retired Campaign instance other than an Agent changes only
 * when its own object or a Campaign instance its view reads changes, so the long Retired collections are compared by
 * object identity; Agent views are cached, so identity shows which changed; the short collections of the Live world
 * state and the Leads are built again and compared.
 */
export function worldStateChanges(
  before: CampaignState,
  after: CampaignState,
  gdrs: GdrCatalog,
): WorldStateChanges {
  const b = before.world.current;
  const a = after.world.current;
  const liveBefore = currentLiveScalars(b, gdrs);
  const liveAfter = currentLiveScalars(a, gdrs);
  const scalar = <K extends keyof typeof liveAfter>(key: K) =>
    JSON.stringify(liveBefore[key]) === JSON.stringify(liveAfter[key]) ? {} : { [key]: liveAfter[key] };
  const always = () => false;
  const serving = (world: CurrentWorldState) =>
    Object.values(world.agents).filter((agent) => isServing(agent.state));
  const notServing = (world: CurrentWorldState) =>
    Object.values(world.agents).filter((agent) => !isServing(agent.state));
  const activeInvestigations = (world: CurrentWorldState) =>
    Object.values(world.investigations).filter((investigation) => investigation.state.lifecycle === 'Active');
  const currentSites = (world: CurrentWorldState) =>
    Object.values(world.missionSites).filter((site) => siteIsCurrent(site));
  const deployedMissions = (world: CurrentWorldState) =>
    Object.values(world.missions).filter((mission) => mission.state.lifecycle === 'Deployed');
  const sitesBefore = missionsBySite(b);
  const sitesAfter = missionsBySite(a);
  // What a Mission site's view reads besides the GDRs: itself, its Enemies, the Investigation it came from, its Mission.
  const siteDeps = (site: MissionSite, world: CurrentWorldState, missions: ReadonlyMap<string, Mission>) => [
    site,
    ...site.state.enemies.map((id) => world.enemies[id]),
    site.constants.origin.kind === 'Investigation'
      ? world.investigations[site.constants.origin.investigation]
      : null,
    missions.get(site.id) ?? null,
  ];
  const sameDeps = (x: readonly unknown[], y: readonly unknown[]) =>
    x.length === y.length && x.every((item, index) => item === y[index]);
  const investigationDeps = (investigation: Investigation, world: CurrentWorldState) => [
    investigation,
    ...investigation.state.currentTeam.map((id) => world.agents[id]),
  ];
  const leadsMayChange =
    b.investigations !== a.investigations ||
    b.missions !== a.missions ||
    b.missionSites !== a.missionSites ||
    b.factions !== a.factions ||
    b.discoveredLeads !== a.discoveredLeads;
  // An unchanged collection is left out rather than given as undefined.
  const entries = <T extends object>(value: T) =>
    Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as {
      [K in keyof T]?: Exclude<T[K], undefined>;
    };
  return {
    live: {
      ...scalar('turn'),
      ...scalar('panicHundredths'),
      ...scalar('panicLimit'),
      ...scalar('ending'),
      agency: agencyView(a, gdrs),
      ...entries({
        agents: agentChanges(serving(b), b, serving(a), a, gdrs),
        investigations: collectionChanges(
          activeInvestigations(b),
          activeInvestigations(a),
          (investigation) => investigationView(investigation, b, gdrs),
          (investigation) => investigationView(investigation, a, gdrs),
          always,
        ),
        missionSites: collectionChanges(
          currentSites(b),
          currentSites(a),
          (site) => missionSiteView(site, b, gdrs, sitesBefore),
          (site) => missionSiteView(site, a, gdrs, sitesAfter),
          always,
        ),
        missions: collectionChanges(
          deployedMissions(b),
          deployedMissions(a),
          (mission) => missionView(mission, b),
          (mission) => missionView(mission, a),
          always,
        ),
        factions: collectionChanges(
          Object.values(b.factions),
          Object.values(a.factions),
          (faction) =>
            must(
              factionViews(b, gdrs).find((view) => view.id === faction.id),
              'Faction',
            ),
          (faction) =>
            must(
              factionViews(a, gdrs).find((view) => view.id === faction.id),
              'Faction',
            ),
          (was, now) => was === now,
        ),
      }),
    },
    retired: entries({
      leads: leadsMayChange
        ? collectionChanges(
            leadViews(b, gdrs),
            leadViews(a, gdrs),
            (lead) => lead,
            (lead) => lead,
            always,
          )
        : undefined,
      agents: agentChanges(notServing(b), b, notServing(a), a, gdrs),
      investigations: collectionChanges(
        retiredInvestigations(b),
        retiredInvestigations(a),
        (investigation) => investigationView(investigation, b, gdrs),
        (investigation) => investigationView(investigation, a, gdrs),
        (was, now) => sameDeps(investigationDeps(was, b), investigationDeps(now, a)),
      ),
      missionSites: collectionChanges(
        retiredSites(b),
        retiredSites(a),
        (site) => missionSiteView(site, b, gdrs, sitesBefore),
        (site) => missionSiteView(site, a, gdrs, sitesAfter),
        (was, now) => sameDeps(siteDeps(was, b, sitesBefore), siteDeps(now, a, sitesAfter)),
      ),
      missions: collectionChanges(
        retiredMissions(b),
        retiredMissions(a),
        (mission) => missionView(mission, b),
        (mission) => missionView(mission, a),
        (was, now) =>
          was === now &&
          b.missionSites[was.constants.missionSite] === a.missionSites[now.constants.missionSite],
      ),
    }),
  };
}

/** The values of the Live world state view that are not collections. */
function currentLiveScalars(world: CurrentWorldState, gdrs: GdrCatalog) {
  return {
    turn: world.turn,
    panicHundredths: world.panicHundredths,
    panicLimit: gdrs.endingParameters.defeatAtPanicPct,
    ending:
      world.ending === null || world.endingTurn === null
        ? null
        : { ending: world.ending, reasons: [...world.endingReasons], turn: world.endingTurn },
  };
}

/** `player.queries.getCampaignConfiguration()`; see WHIST, Current world state, Turn report, and history. */
export function campaignConfigurationView(state: CampaignState): CampaignConfigurationView {
  return {
    startingMoney: state.configuration.startingMoney,
    startingFunding: state.configuration.startingFunding,
    // A Campaign save written before the Prologue existed lacks the value: its Campaign had none.
    prologue: state.configuration.prologue ?? 0,
  };
}

/** `player.queries.getTurnReport()`. */
export function turnReportView(state: CampaignState): TurnReport | null {
  return detach(state.world.history.turnReport);
}

/** `player.queries.getHistory()`: only the History; see WHIST, Current world state, Turn report, and history. */
export function historyView(state: CampaignState, gdrs: GdrCatalog): HistoryView {
  const world = state.world.current;
  const history = state.world.history;
  return {
    entries: detach(history.historyEntries),
    openEntry: {
      turn: world.turn,
      turnStart: detach(history.currentTurnStart),
      turnEnd: summarize(world, gdrs),
      actions: detach(history.currentActions),
    },
    turnSeries: {
      moneyAtStartOfTurn: detach(history.moneyAtStartOfTurn),
      moneyAtEndOfTurn: detach(history.moneyAtEndOfTurn),
    },
  };
}

function availability(rejection: Rejection | null): ActionAvailability {
  return rejection === null
    ? { available: true, reason: null, message: null }
    : { available: false, reason: rejection.reason, message: rejection.message };
}

/** Checks an action against Current world state and reports the rejection, changing nothing. */
function tryAction(
  world: CurrentWorldState,
  gdrs: GdrCatalog,
  name: string,
  args: Record<string, unknown>,
): Rejection | null {
  return checkGameAction(world, { surface: 'player', name, args }, gdrs);
}

/** `player.queries.getAvailableActions()`. */
export function availableActionsView(state: CampaignState, gdrs: GdrCatalog): AvailableActionsView {
  const world = state.world.current;
  const ended = world.ending !== null;
  const endedReason: ActionAvailability = {
    available: false,
    reason: 'campaign_ended',
    message: `The Campaign has ended in ${world.ending ?? ''}.`,
  };
  const agents = Object.values(world.agents);
  const caps = agencyCaps(gdrs.economy, gdrs.upgrades, world.agency.state.acquisitions);
  const states = agents.map((agent) => agent.state);
  return {
    campaignEnded: ended,
    advanceTurn: ended ? endedReason : availability(null),
    hireAgents: ended ? endedReason : availability(tryAction(world, gdrs, 'hireAgents', { count: 1 })),
    purchaseUpgrade: gdrs.upgrades.map((upgrade) => ({
      upgrade: upgrade.id,
      ...(ended
        ? endedReason
        : availability(tryAction(world, gdrs, 'purchaseUpgrade', { upgrade: upgrade.id }))),
    })),
    agentsThatCanTakeOrders: ended
      ? []
      : agents.filter((agent) => canTakeOrders(agent.state)).map((agent) => agent.id),
    assignAgents: {
      assignments: ['Standby', 'Contracting', 'Training'],
      trainingPlacesLeft: ended ? 0 : Math.max(0, caps.trainingCap - countTraining(states)),
      contractingPlacesLeft: ended
        ? 0
        : Math.max(0, currentContractingCap(world, gdrs) - countContracting(states)),
    },
    dismissableAgents: ended
      ? []
      : agents
          .filter(
            (agent) => agent.state.status === 'AtAssignment' && agent.state.assignment?.kind === 'Standby',
          )
          .map((agent) => agent.id),
    startInvestigation: ended
      ? []
      : gdrs.leads
          .filter(
            (lead) =>
              leadAvailability(lead, world, gdrs.missionSiteArchetypes).available &&
              activeInvestigationOf(lead.id, world.investigations) === null,
          )
          .map((lead) => lead.id),
    assignAgentsToInvestigation: ended
      ? []
      : Object.values(world.investigations)
          .filter((investigation) => investigation.state.lifecycle === 'Active')
          .map((investigation) => investigation.id),
    deployAgents: {
      missionSites: ended
        ? []
        : Object.values(world.missionSites)
            .filter((site) => site.state.lifecycle === 'Active')
            .map((site) => site.id),
      transportPlacesLeft: ended ? 0 : Math.max(0, caps.transportCap - countDeployed(states)),
    },
  };
}

/**
 * INVSTG, Team progress estimate: the gain that Progress gain would add if exactly the listed Agents were the working
 * members of an Investigation, in hundredths of a progress point. It reads no Investigation and takes every Agent as
 * working, whatever their Agent status and Assignment. It rejects a list that names an Instance ID that is not of a
 * Serving Agent.
 */
export function estimateTeamProgressGain(
  state: CampaignState,
  gdrs: GdrCatalog,
  agentIds: unknown,
): number | Rejection {
  if (!Array.isArray(agentIds) || !agentIds.every((id): id is string => typeof id === 'string')) {
    return reject('invalid_agents', 'The Agents must be given as a list of Instance IDs.', 'invalid_input');
  }
  const world = state.world.current;
  const ids = [...new Set(agentIds)];
  const notServing = ids.filter((id) => {
    const agent = world.agents[id];
    return agent === undefined || !isServing(agent.state);
  });
  if (notServing.length > 0) {
    return reject(
      'agents_not_serving',
      `These Instance IDs identify no Serving Agent: ${notServing.join(', ')}.`,
    );
  }
  return teamProgressGain(
    ids.map((id) => must(world.agents[id], `Agent ${id}`).state),
    gdrs,
  );
}

/** The Combat ratings and the rounds a deployment would start with, and whether `deployAgents` would be accepted. */
export function previewDeployment(
  state: CampaignState,
  gdrs: GdrCatalog,
  missionSite: unknown,
  agentIds: unknown,
): DeploymentPreview {
  const world = state.world.current;
  const ids = Array.isArray(agentIds) ? agentIds.filter((id): id is string => typeof id === 'string') : [];
  const team = [...new Set(ids)].flatMap((id) => world.agents[id] ?? []);
  const deployed = Object.values(world.agents).filter(
    ({ id, state: { assignment } }) => assignment?.kind === 'Deployed' && !ids.includes(id),
  );
  const rounds = roundsTakenAlong([...deployed, ...team], world, gdrs);
  const site = typeof missionSite === 'string' ? world.missionSites[missionSite] : undefined;
  const rejection =
    site === undefined ? null : tryAction(world, gdrs, 'deployAgents', { missionSite: site.id, agents: ids });
  return {
    teamCombatRating: agentsCombatRating(
      team.map((agent) => agent.state),
      gdrs,
    ),
    enemiesCombatRating:
      site === undefined
        ? null
        : siteEnemiesCombatRating(
            site.state.enemies.map((id) => must(world.enemies[id], `Enemy ${id}`)),
            must(
              gdrs.missionSiteArchetypes.find(({ id }) => id === site.archetype),
              `MissionSiteArchetype ${site.archetype}`,
            ),
            gdrs,
          ),
    rounds: Object.fromEntries([...rounds].filter(([id]) => ids.includes(id))),
    accepted: site !== undefined && rejection === null,
    reason: rejection?.reason ?? (site === undefined ? 'no_mission_site' : null),
    message: rejection?.message ?? (site === undefined ? 'No Mission site is selected.' : null),
  };
}

/**
 * AVIEW, Equip grid: the Combat rating each of these Serving Agents would have with the Weapon or Armor `equipment` in
 * place of what they wear of that kind, or with one more of the Explosive `equipment`, by Agent; an Agent who already
 * wears it, or can carry no more Explosives, keeps their own. It is the Combat rating that their Agent view would
 * report after `equipAgent`, because Storage changes no Combat rating.
 */
export function previewEquipment(
  state: CampaignState,
  gdrs: GdrCatalog,
  equipment: unknown,
  agentIds: unknown,
): Readonly<Record<string, number>> | Rejection {
  const world = state.world.current;
  const gdr = typeof equipment === 'string' ? equipmentGdr(gdrs, equipment) : undefined;
  if (gdr === undefined) {
    return reject('unknown_equipment', `${String(equipment)} identifies no Weapon, Armor, or Explosive.`);
  }
  const ids = Array.isArray(agentIds) ? agentIds.filter((id): id is string => typeof id === 'string') : [];
  const notServing = ids.filter((id) => {
    const agent = world.agents[id];
    return agent === undefined || !isServing(agent.state);
  });
  if (notServing.length > 0) {
    return reject(
      'agents_not_serving',
      `These Instance IDs identify no Serving Agent: ${notServing.join(', ')}.`,
    );
  }
  const withIt = (agent: Agent['state']): Agent['state'] => {
    if (gdr.type !== 'Explosive') {
      return wearing(agent, gdr);
    }
    const { explosives } = agent;
    return explosivesCarried(agent) < gdrs.equipment.explosivesPerAgent
      ? { ...agent, explosives: { ...explosives, [gdr.id]: (explosives[gdr.id] ?? 0) + 1 } }
      : agent;
  };
  return Object.fromEntries(
    ids.map((id) => [id, agentsCombatRating([withIt(must(world.agents[id], `Agent ${id}`).state)], gdrs)]),
  );
}

const gameDataCache = new WeakMap<GdrCatalog, GameDataView>();

function decimalText(value: { n: bigint; d: bigint }): string {
  // The CombatParameters values are finite decimals; write them back as decimals.
  let n = value.n;
  let d = value.d;
  let scale = 0;
  while (d !== 1n && scale < 30) {
    n *= 10n;
    if (n % d === 0n) {
      n /= d;
      d = 1n;
    }
    scale += 1;
  }
  if (d !== 1n) {
    return `${value.n.toString()}/${value.d.toString()}`;
  }
  const digits = n.toString().padStart(scale + 1, '0');
  return scale === 0 ? digits : `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

/**
 * The resolved articles of the last set of Player-visible articles read from each catalog. A resolved article depends,
 * of the World state, only on which articles are Player-visible (COMP, Article resolution), so the result is reused
 * while that set stays the same. It is a cache of a Derived value, never part of Campaign state.
 */
const articlesCache = new WeakMap<
  GdrCatalog,
  { readonly key: string; readonly view: readonly CompendiumArticleView[] }
>();

/**
 * `player.queries.getCompendiumArticles()`: the Player-visible Compendium articles in their resolved form, in Game
 * build order (COMP, Player-visible information). The authored `body`, `formulas`, `terms`, and `see_also` are not
 * reported.
 */
export function compendiumArticlesView(
  state: CampaignState,
  gdrs: GdrCatalog,
): readonly CompendiumArticleView[] {
  const visible = visibleArticles(state.world.current, gdrs);
  const key = visible.map((article) => article.id).join(' ');
  const cached = articlesCache.get(gdrs);
  if (cached?.key === key) {
    return cached.view;
  }
  const view = deepFreeze<CompendiumArticleView[]>(
    resolveArticles(visible).map((item) => articleView(item, gdrs)),
  );
  articlesCache.set(gdrs, { key, view });
  return view;
}

/** MISSION, Mission site creation: the Combat rating of an Enemy of an EnemyArchetype as created. */
const createdEnemyCombatRating = (enemy: EnemyArchetypeGdr, gdrs: GdrCatalog): number =>
  enemyCombatRating(createEnemy('rated', 'rated', enemy), gdrs);

/** COMBAT, Combat rating: that of a newly hired Agent with the `weapon` and the `armor` of the AgentArchetype. */
function recruitCombatRating(gdrs: GdrCatalog): number {
  const { level, weapon, armor } = gdrs.agentArchetype;
  const mostHealthHundredths = mostHealthOf(gdrs.tacticalCombatParameters, level);
  return personsCombatRating(
    [
      {
        attributes: allAt(level),
        mostHealthHundredths,
        healthHundredths: mostHealthHundredths,
        exactExhaustionHundredths: 0,
        weapon,
        armor,
        explosives: {},
      },
    ],
    gdrs,
  );
}

const subjectOrderCache = new WeakMap<GdrCatalog, ReadonlyMap<string, ReadonlyMap<string, number>>>();

/**
 * COMPV, Subject order: the place of each GDR among those of its Type, by Type: the authored order, except that
 * EnemyArchetypes stand in ascending order of the Combat rating of an Enemy of each as created, ties in the
 * EnemyArchetype order, and MissionSiteArchetypes of kind response in ascending order of `operation_level`, ties in
 * authored order.
 */
function subjectOrders(gdrs: GdrCatalog): ReadonlyMap<string, ReadonlyMap<string, number>> {
  const cached = subjectOrderCache.get(gdrs);
  if (cached !== undefined) {
    return cached;
  }
  const places = (ids: readonly string[]) => new Map(ids.map((id, index) => [id, index]));
  const enemies = [...gdrs.enemyArchetypes.values()].map((enemy, index) => ({
    id: enemy.id,
    rating: createdEnemyCombatRating(enemy, gdrs),
    index,
  }));
  enemies.sort((a, b) => a.rating - b.rating || a.index - b.index);
  const sites = gdrs.missionSiteArchetypes.map((site, index) => ({
    id: site.id,
    level: site.kind === 'response' ? (site.operationLevel ?? 0) : 0,
    index,
  }));
  sites.sort((a, b) => a.level - b.level || a.index - b.index);
  const orders = new Map<string, ReadonlyMap<string, number>>([
    ['AgentArchetype', places([gdrs.agentArchetype.id])],
    ['EnemyArchetype', places(enemies.map((enemy) => enemy.id))],
    ['Weapon', places([...gdrs.weapons.keys()])],
    ['Armor', places([...gdrs.armors.keys()])],
    ['Explosive', places(gdrs.explosives.map((explosive) => explosive.id))],
    ['AmmoType', places([...gdrs.ammoTypes.keys()])],
    ['Upgrade', places(gdrs.upgrades.map((upgrade) => upgrade.id))],
    ['FactionArchetype', places(gdrs.factionArchetypes.map((faction) => faction.id))],
    ['Lead', places(gdrs.leads.map((lead) => lead.id))],
    ['MissionSiteArchetype', places(sites.map((site) => site.id))],
  ]);
  subjectOrderCache.set(gdrs, orders);
  return orders;
}

/** The reported form of one resolved article, detached from the catalog. */
function articleView(
  { article, body, formulas, seeAlso }: ResolvedArticle,
  gdrs: GdrCatalog,
): CompendiumArticleView {
  // COMPV, Article sections: the kind of a Lead is read from its GDR, through the rules that own its parts.
  const lead =
    article.subjectType === 'Lead' ? gdrs.leads.find((item) => item.id === article.subject) : undefined;
  return {
    id: article.id,
    category: article.category,
    title: article.title,
    subject: article.subject,
    subjectType: article.subjectType,
    listedUnder: article.listedUnder,
    section: article.section,
    attribute: article.attribute,
    subjectOrder:
      article.subjectType === null || article.subject === null
        ? null
        : (subjectOrders(gdrs).get(article.subjectType)?.get(article.subject) ?? null),
    subjectLead:
      lead === undefined
        ? null
        : {
            createsMissionSite: createsMissionSite(lead),
            investigatedOnlyOnce: lead.investigateAgain === 'never',
          },
    body: body.map((segment) => ({ ...segment })),
    formulas: formulas.map((row) => ({
      label: row.label.map((segment) => ({ ...segment })),
      text: row.text.map((segment) => ({ ...segment })),
    })),
    seeAlso: seeAlso.map((segment) => ({ ...segment })),
  };
}

/**
 * `player.queries.getTutorialBubbles()`: TUTOR, TutorialBubble. Every TutorialBubble of the Game build, in Game build
 * order, with its `text` resolved and whether its `visible_when` holds in the Current world state.
 */
export function tutorialBubblesView(state: CampaignState, gdrs: GdrCatalog): readonly TutorialBubbleView[] {
  return deepFreeze<TutorialBubbleView[]>(
    gdrs.tutorialBubbles.map((bubble) => ({
      id: bubble.id,
      anchor: bubble.anchor,
      title: bubble.title,
      text: bubble.text.map((part) => ({ ...part })),
      article: bubble.article,
      visible: tutorialBubbleVisible(bubble, state.world.current),
    })),
  );
}

/** One article of the Revealed Compendium, with whether it is Player-visible in the Current world state. */
export interface RevealedArticleView extends CompendiumArticleView {
  readonly playerVisible: boolean;
}

/**
 * `developer.queries.getRevealedCompendium()`: COMP, Revealed Compendium. Every Compendium article of the Game build
 * in Game build order, each resolved with every article taking part in Article links, and `terms`, the Article term
 * lookup over every article: the identifier of the article each Article term in lower case names.
 */
export interface RevealedCompendiumView {
  readonly articles: readonly RevealedArticleView[];
  readonly terms: Readonly<Record<string, string>>;
}

/** The resolved Revealed Compendium of each catalog; it depends on the Game build only, so it is built once. */
const revealedCache = new WeakMap<
  GdrCatalog,
  { readonly articles: readonly CompendiumArticleView[]; readonly terms: Readonly<Record<string, string>> }
>();

/** `developer.queries.getRevealedCompendium()`: reads the Current world state only for each article's visibility. */
export function revealedCompendiumView(state: CampaignState, gdrs: GdrCatalog): RevealedCompendiumView {
  let revealed = revealedCache.get(gdrs);
  if (revealed === undefined) {
    const terms: Record<string, string> = {};
    for (const article of gdrs.compendiumArticles) {
      for (const term of article.terms) {
        // COMP, Player-visible information, Article term lookup: the first article in Game build order, as
        // `articleForTerm` finds it.
        terms[term.toLowerCase()] ??= article.id;
      }
    }
    revealed = deepFreeze({
      articles: resolveArticles(gdrs.compendiumArticles).map((item) => articleView(item, gdrs)),
      terms,
    });
    revealedCache.set(gdrs, revealed);
  }
  const visible = new Set(visibleArticles(state.world.current, gdrs).map((article) => article.id));
  return {
    articles: revealed.articles.map((article) => ({ ...article, playerVisible: visible.has(article.id) })),
    terms: revealed.terms,
  };
}

/**
 * `developer.queries.getRevealedLeads()`: DEV, Revealed presentation of the Leads. Every Lead of the Game
 * build, in Game build order, as `getCurrentRetiredWorldState()` would report it if it were discovered and Assessed.
 */
export function revealedLeadsView(state: CampaignState, gdrs: GdrCatalog): readonly LeadView[] {
  return leadViews(state.world.current, gdrs, true);
}

/**
 * `player.queries.getArticleForTerm(text)`: the identifier of the Player-visible article that has an Article term
 * equal to the text ignoring case, or null when there is none (COMP, Player-visible information, Article term lookup).
 */
export function articleForTermView(state: CampaignState, gdrs: GdrCatalog, text: unknown): string | null {
  if (typeof text !== 'string') {
    return null;
  }
  return articleForTerm(text, visibleArticles(state.world.current, gdrs))?.id ?? null;
}

/** `player.queries.getGameData()`: the Player-visible properties of the GDRs. It is the same for every Campaign. */
export function gameDataView(gdrs: GdrCatalog): GameDataView {
  let view = gameDataCache.get(gdrs);
  if (view === undefined) {
    const numbers = (gdr: object): Record<string, number> =>
      Object.fromEntries(
        Object.entries(gdr).filter((entry): entry is [string, number] => typeof entry[1] === 'number'),
      );
    view = deepFreeze<GameDataView>({
      gameBuild: GAME_BUILD,
      agentArchetype: {
        id: gdrs.agentArchetype.id,
        name: gdrs.agentArchetype.name,
        level: gdrs.agentArchetype.level,
        mostHealthHundredths: mostHealthOf(gdrs.tacticalCombatParameters, gdrs.agentArchetype.level),
        weapon: gdrs.agentArchetype.weapon,
        armor: gdrs.agentArchetype.armor,
        combatRating: recruitCombatRating(gdrs),
      },
      attributeParameters: {
        levelCost: gdrs.attributeParameters.levelCost,
        levelCostGrowth: gdrs.attributeParameters.levelCostGrowth,
        missionPoints: gdrs.attributeParameters.missionPoints,
      },
      agentParameters: numbers(gdrs.agentParameters),
      combatParameters: {
        weaponDamageRange: decimalText(gdrs.combatParameters.weaponDamageRange),
        retreatBelowAgentRatingFraction: decimalText(gdrs.combatParameters.retreatBelowAgentRatingFraction),
        retreatAtEnemyToAgentRating: decimalText(gdrs.combatParameters.retreatAtEnemyToAgentRating),
        incapacitationSkillFraction: decimalText(gdrs.combatParameters.incapacitationSkillFraction),
        targetBaseWeight: String(gdrs.combatParameters.targetBaseWeight),
        targetPreferredHitChance: decimalText(gdrs.combatParameters.targetPreferredHitChance),
        // COMBAT, Player-visible information: every property of CombatParameters, including those the Combat rating
        // reads.
        ratingPointsPerLevel: String(gdrs.combatParameters.ratingPointsPerLevel),
        ratingBaseHealth: String(gdrs.combatParameters.ratingBaseHealth),
        ratingBaseArmor: String(gdrs.combatParameters.ratingBaseArmor),
        ratingBaseWeaponDamage: String(gdrs.combatParameters.ratingBaseWeaponDamage),
        ratingTeamSizeExponent: decimalText(gdrs.combatParameters.ratingTeamSizeExponent),
        ratingAgentSkillGiniPenalty: decimalText(gdrs.combatParameters.ratingAgentSkillGiniPenalty),
        ratingExhaustionFreePoints: String(gdrs.combatParameters.ratingExhaustionFreePoints),
        ratingExhaustionSpan: String(gdrs.combatParameters.ratingExhaustionSpan),
      },
      combatRatingParameters: {
        baseRating: gdrs.combatRatingParameters.baseRating,
        baseLevel: gdrs.combatRatingParameters.baseLevel,
        baseHealth: gdrs.combatRatingParameters.baseHealth,
        levelGrowth: { ...gdrs.combatRatingParameters.levelGrowth },
        exhaustionFreePoints: gdrs.combatRatingParameters.exhaustionFreePoints,
        exhaustionSpan: gdrs.combatRatingParameters.exhaustionSpan,
      },
      collapseExhaustion: gdrs.tacticalStrainParameters.collapseExhaustion,
      recoveryParameters: numbers(gdrs.recoveryParameters),
      investigationParameters: {
        teamEfficiencyExponent: decimalText(gdrs.investigationParameters.teamEfficiencyExponent),
        requiredProgressMaxPct: gdrs.investigationParameters.requiredProgressMaxPct,
        assessmentThresholdPct: gdrs.investigationParameters.assessmentThresholdPct,
        progressPerAgentHundredths: gdrs.investigationParameters.progressPerAgentHundredths,
        progressPerLevelHundredths: gdrs.investigationParameters.progressPerLevelHundredths,
      },
      economy: numbers(gdrs.economy),
      weapons: [...gdrs.weapons.values()].map((weapon) => {
        const bounds = damageBounds(weapon.damage, gdrs.combatParameters);
        return {
          id: weapon.id,
          name: weapon.name,
          damage: weapon.damage,
          damageOfAHit: { min: bounds.lo, max: bounds.hi },
          price: weapon.price,
          ammoType: weapon.ammoType,
          shot: weapon.shot,
          ratingFactorHundredths: weapon.ratingFactor,
        };
      }),
      armors: [...gdrs.armors.values()].map((armor) => ({
        id: armor.id,
        name: armor.name,
        armor: armor.armor,
        price: armor.price,
      })),
      ammoTypes: [...gdrs.ammoTypes.values()].map((ammo) => ({
        id: ammo.id,
        name: ammo.name,
        price: ammo.price,
      })),
      explosives: gdrs.explosives.map((explosive) => ({
        id: explosive.id,
        name: explosive.name,
        damage: explosive.damage,
        ...effectsOf(explosive),
        weightHundredths: explosive.weight,
        price: explosive.price,
        ratingFactorHundredths: explosive.ratingFactor,
      })),
      enemyArchetypes: [...gdrs.enemyArchetypes.values()].map((enemy) => ({
        id: enemy.id,
        name: enemy.name,
        abbreviation: enemy.abbreviation,
        level: enemy.level,
        mostHealthHundredths: mostHealthOf(gdrs.tacticalCombatParameters, enemy.level),
        terror: enemy.terror,
        weapon: enemy.weapon,
        armor: enemy.armor,
        explosives: { ...enemy.explosives },
        combatRating: createdEnemyCombatRating(enemy, gdrs),
      })),
      missionSiteArchetypes: gdrs.missionSiteArchetypes.map((archetype) => ({
        id: archetype.id,
        name: archetype.name,
        kind: archetype.kind,
        firstWinPhrase: archetype.firstWinPhrase,
        expiresInTurns: archetype.expiresInTurns,
        combatMap: archetype.combatMap,
        teamLimit: archetype.teamLimit,
        groundFactorHundredths: archetype.groundFactor,
        enemies: archetype.enemies.map(([enemyArchetype, count]) => ({ enemyArchetype, count })),
        enemiesCombatRating: archetypeEnemiesCombatRating(archetype, gdrs),
        onWin:
          archetype.kind === 'initiative' ? consequenceView(consequencesOf('Won', archetype, null)) : null,
        operationLevel: archetype.operationLevel,
      })),
      factionOperationLevels: gdrs.factionOperationLevels.map((level) => ({
        id: level.id,
        level: level.level,
        name: level.name,
        onWin: { ...level.onWin },
        onIgnoredOrLost: { ...level.onIgnoredOrLost },
      })),
      names: {
        agency: gdrs.agencyArchetype.name,
        investigation: gdrs.investigationArchetype.name,
        mission: gdrs.missionArchetype.name,
      },
      backgroundArtworks: gdrs.backgroundArtworks.map((artwork) => ({
        id: artwork.id,
        detailView: artwork.detailView,
        image: artwork.image,
        opacityPct: artwork.opacityPct,
      })),
      specialEvents: gdrs.specialEvents.map((event) => ({
        id: event.id,
        trigger: event.trigger,
        title: event.title,
        text: event.text,
        points: event.points.map((point) => ({ ...point })),
      })),
      ranks: gdrs.ranks.map((rank) => ({
        id: rank.id,
        name: rank.name,
        abbreviation: rank.abbreviation,
        minLevel: rank.minLevel,
        mark: rank.mark,
        count: rank.count,
      })),
    });
    gameDataCache.set(gdrs, view);
  }
  return view;
}

/** `session.combatSimulator.getContent()`: COMBAT, Detached Combat without a Current campaign. */
export function combatSimulatorContentView(gdrs: GdrCatalog): CombatSimulatorContent {
  const data = gameDataView(gdrs);
  const { id, name, skill, baseHealth, weapon, armor } = gdrs.agentArchetype;
  return deepFreeze<CombatSimulatorContent>({
    agentArchetype: { id, name, skill, baseHealth, weapon, armor },
    weapons: data.weapons,
    fallbackWeapon: gdrs.combatParameters.fallbackWeapon,
    armors: data.armors,
    ammoTypes: data.ammoTypes,
    enemyArchetypes: [...gdrs.enemyArchetypes.values()].map((enemy) => ({
      id: enemy.id,
      name: enemy.name,
      abbreviation: enemy.abbreviation,
      skill: enemy.skill,
      baseHealth: enemy.baseHealth,
      weapon: enemy.weapon,
      armor: enemy.armor,
    })),
    ranks: data.ranks,
    skillPerLevel: gdrs.combatParameters.ratingPointsPerLevel,
    missionSiteArchetypes: gdrs.missionSiteArchetypes.map((archetype) => ({
      id: archetype.id,
      name: archetype.name,
      enemies: missionSiteEnemyArchetypes(archetype),
    })),
    teams: gdrs.detachedCombatTeams.map((team) => ({
      id: team.id,
      name: team.name,
      agents: team.agents.map((group) => ({ ...group })),
    })),
  });
}

/** One World state, i.e. its Live world state and its Retired world state; see CSTATE, Campaign state composition. */
function inspectWorldState(state: CampaignState): unknown {
  const world = state.world.current;
  const retainedAgent = (agent: Agent) => !isServing(agent.state);
  const retainedInvestigation = (item: Investigation) => item.state.lifecycle !== 'Active';
  const retainedSite = (site: MissionSite) => !siteIsCurrent(site);
  const retainedMission = (mission: Mission) => mission.state.lifecycle !== 'Deployed';
  const retainedEnemy = (enemy: Enemy) => {
    const site = world.missionSites[enemy.constants.missionSite];
    return site === undefined || retainedSite(site);
  };
  const split = <T>(items: Record<string, T>, retained: (item: T) => boolean) => ({
    current: Object.values(items).filter((item) => !retained(item)),
    retained: Object.values(items).filter(retained),
  });
  const agents = split(world.agents, retainedAgent);
  const investigations = split(world.investigations, retainedInvestigation);
  const missionSites = split(world.missionSites, retainedSite);
  const missions = split(world.missions, retainedMission);
  const enemies = split(world.enemies, retainedEnemy);
  return {
    liveWorldState: {
      campaignSeed: world.seed,
      randomGenerator: world.rng,
      nextInstanceNumbers: world.nextInstanceNumbers,
      pendingRandomOutcomeOverrides: world.randomOverrides,
      turn: world.turn,
      panicHundredths: world.panicHundredths,
      campaignEnding: world.ending,
      endingReasons: world.endingReasons,
      endingTurn: world.endingTurn,
      agency: world.agency,
      agents: agents.current,
      factions: Object.values(world.factions),
      investigations: investigations.current,
      missionSites: missionSites.current,
      missions: missions.current,
      enemies: enemies.current,
    },
    retiredWorldState: {
      agents: agents.retained,
      investigations: investigations.retained,
      missionSites: missionSites.retained,
      missions: missions.retained,
      enemies: enemies.retained,
    },
  };
}

/**
 * The History: the History entries and the recorded values of every Turn series for the ended Turns only. The
 * recorded values of the current Turn are read off the Timeline; see WHIST, Turn series.
 */
function historyOf(state: CampaignState): unknown {
  const ended = (values: readonly { readonly turn: number }[]) =>
    values.filter((value) => value.turn < state.world.current.turn);
  return {
    historyEntries: state.world.history.historyEntries,
    turnSeries: {
      moneyAtStartOfTurn: ended(state.world.history.moneyAtStartOfTurn),
      moneyAtEndOfTurn: ended(state.world.history.moneyAtEndOfTurn),
    },
  };
}

/**
 * `developer.queries.getCampaignState()`: Campaign state in full, detached, in its conceptual hierarchy, with each
 * Campaign instance as its four properties; see CSTATE, Campaign state composition, and DEV, Inspection
 * contract. The Timeline holds its World states, each after the first with the Player action that produced it.
 */
export function inspectCampaignState(timeline: {
  readonly states: readonly CampaignState[];
  readonly entries: readonly ActionRecord[];
  readonly position: number;
  readonly configuration: Readonly<Record<string, number>>;
}): unknown {
  const turnStart = must(timeline.states[0], 'The Timeline has no Turn-start state');
  const current = must(timeline.states[timeline.position], 'The Timeline has no World state at its pointer');
  return deepFreeze(
    detach({
      timeline: {
        turnStartState: inspectWorldState(turnStart),
        timelineEntries: timeline.entries.map((entry, index) => ({
          playerAction: entry,
          worldState: inspectWorldState(
            must(timeline.states[index + 1], 'The Timeline has no World state for an entry'),
          ),
        })),
      },
      timelinePointer: timeline.position,
      history: historyOf(current),
      campaignConfiguration: timeline.configuration,
      turnReport: current.world.history.turnReport,
    }),
  );
}

/** One Lead or MissionSiteArchetype with its Initiative operation level; null names one that has none. */
export interface InitiativeOperationLevelEntry {
  readonly id: string;
  readonly name: string;
  readonly level: number | null;
}

/**
 * `developer.queries.getInitiativeOperationLevels()`: LEAD, Reading Initiative operation levels. The level of every
 * Lead and of every MissionSiteArchetype of kind initiative of the Game build, discovered or not, in Game build order;
 * each one that has none is named in its list with a null level, and again in the matching `without` list.
 */
export interface InitiativeOperationLevelsView {
  readonly leads: readonly InitiativeOperationLevelEntry[];
  readonly missionSiteArchetypes: readonly InitiativeOperationLevelEntry[];
  readonly leadsWithoutLevel: readonly string[];
  readonly missionSiteArchetypesWithoutLevel: readonly string[];
}

/** `developer.queries.getInitiativeOperationLevels()`: reads only the Game build, never Campaign state. */
export function initiativeOperationLevelsView(gdrs: GdrCatalog): InitiativeOperationLevelsView {
  const levels = initiativeOperationLevels(gdrs);
  const leads = gdrs.leads.map((lead) => ({
    id: lead.id,
    name: lead.name,
    level: levels.leads.get(lead.id) ?? null,
  }));
  const missionSiteArchetypes = gdrs.missionSiteArchetypes
    .filter((item) => item.kind === 'initiative')
    .map((item) => ({
      id: item.id,
      name: item.name,
      level: levels.missionSiteArchetypes.get(item.id) ?? null,
    }));
  return deepFreeze({
    leads,
    missionSiteArchetypes,
    leadsWithoutLevel: leads.filter((item) => item.level === null).map((item) => item.id),
    missionSiteArchetypesWithoutLevel: missionSiteArchetypes
      .filter((item) => item.level === null)
      .map((item) => item.id),
  });
}

/** SAVES, Saving: the World state, the History, and the Turn report. */
export function placeInPlay(state: CampaignState): unknown {
  return {
    worldState: state.world.current,
    history: historyOf(state),
    turnReport: state.world.history.turnReport,
  };
}
