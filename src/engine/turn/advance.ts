/**
 * TURN (Turn Advancement): the twelve Turn advancement steps, each applied once and in the canonical order. The
 * steps hold Campaign state and hand each rule function only the values it needs.
 *
 * Within a step, every rule uses Step-start values apart from the exceptions TURN lists, so the order in which
 * Campaign instances are processed does not change the result. `order` lets a test choose that order.
 */
import { byInstanceId, formatInstanceId, must, roundDown } from '../../kernel/index.ts';
import type { GdrCatalog } from '../../gdr/index.ts';
import { GAME_BUILD } from '../game-build.ts';
import {
  addExhaustion,
  agentCombatantValues,
  agentCurrentHealthHundredths,
  applyMissionGrowth,
  applyWorkExhaustion,
  effectiveSkill,
  exhaustionOf,
  recordParticipation,
  setAgentCurrentHealth,
  terminateAgent,
  trainingGainProbability,
  type CombatantValues,
} from '../mechanics/agents/agents.ts';
import { agentCombatantState, enemyCombatantState, fightCombat } from '../mechanics/combat/combat.ts';
import {
  encodeCombatSetupSeed,
  missionCombatSeed,
  setupCombatant,
} from '../mechanics/combat/combat-setup-seed.ts';
import {
  fallbacks,
  settleMissionEquipment,
  storageCount,
  unlockedEquipment,
} from '../mechanics/equipment/equipment.ts';
import {
  agentUpgradeBonus,
  fundingAfter,
  income,
  upgradedRates,
  upkeep,
} from '../mechanics/economy/economy.ts';
import { applyPendingPanicChange, checkEnding } from '../mechanics/endings/endings.ts';
import {
  applyFactionActivity,
  eliminateFaction,
  type FactionOperationOccurrence,
  spacedOperationLevel,
} from '../mechanics/factions/factions.ts';
import {
  assessmentThreshold,
  progressAfterLoss,
  progressGain,
  reachesActualRequiredProgress,
} from '../mechanics/investigations/investigations.ts';
import {
  discoverLeads,
  factionOfLead,
  leadAvailability,
  leadCreditedTo,
  leadCreditedToInvestigation,
  missionInitiativeLevel,
  wonFactionsByLevel,
} from '../mechanics/leads/leads.ts';
import {
  consequencesOf,
  lossSeverity,
  originOperationLevel,
  scaleLossConsequences,
  createMissionSite,
  missionExhaustion,
  missionSiteCanExist,
  previousOperation,
  selectResponseArchetype,
} from '../mechanics/missions/missions.ts';
import { recoverAgent } from '../mechanics/recovery/recovery.ts';
import type { Random } from '../random.ts';
import { summarize } from '../state/summary.ts';
import {
  isServing,
  type AgentState,
  type AgentStatus,
  type Assignment,
  type CampaignState,
  type CombatReport,
  type ConsequenceRecord,
  type CurrentWorldState,
  type HistoryEntry,
  type InvestigationInterruptedRecord,
  type MissionGrowthRecord,
  type MissionResultRecord,
  type TurnReport,
  type WorldHistory,
} from '../state/types.ts';

/** Campaign state while Advance turn changes it. No intermediate value of it is ever observable. */
export interface MutableCampaignState {
  readonly configuration: CampaignState['configuration'];
  readonly world: { current: CurrentWorldState; history: WorldHistory };
}

export type ProcessingOrder = <T>(items: readonly T[]) => T[];

const stateOrder: ProcessingOrder = (items) => [...items];

/** CINST, Campaign instance identity: each Campaign instance Type numbers its Campaign instances from 1. */
export function newInstanceId(current: CurrentWorldState, type: string): string {
  const number = current.nextInstanceNumbers[type] ?? 1;
  current.nextInstanceNumbers[type] = number + 1;
  return formatInstanceId(type, number);
}

/**
 * Applies Advance turn to `draft`, which starts as a copy of the Turn-end state `turnEnd`.
 */
export function applyAdvanceTurn(
  draft: MutableCampaignState,
  turnEnd: CampaignState,
  gdrs: GdrCatalog,
  random: Random,
  order: ProcessingOrder = stateOrder,
): void {
  const world = draft.world.current;
  const before = turnEnd.world.current;
  const turn = world.turn;
  const agentParameters = gdrs.agentParameters;
  // ECON, Rate Upgrades: the rates come from the Acquisitions of the Turn-end state.
  const rates = upgradedRates(
    agentParameters,
    gdrs.recoveryParameters,
    gdrs.upgrades,
    before.agency.state.acquisitions,
  );
  // ECON, Upgrade effects: no Upgrade is purchased in an Advance turn, so the effective
  // values of every Serving Agent read one Upgrade bonus throughout.
  const bonus = agentUpgradeBonus(gdrs.upgrades, before.agency.state.acquisitions);
  const valuesOf = (agent: { readonly state: AgentState }): CombatantValues =>
    agentCombatantValues(agent.state, bonus);

  /**
   * TURN, Transit across the steps: At assignment or Recovering as a Step-start value. The arrivals step comes last
   * among the steps that apply to Agents, so an Agent In transit in the Turn-end state is still In transit here.
   */
  const worksNow = (agentId: string): boolean => {
    const status: AgentStatus | undefined = world.agents[agentId]?.state.status;
    return status === 'AtAssignment' || status === 'Recovering';
  };

  // ENDING, Pending panic change, Pending victory, and Pending defeat: they exist only inside this Advance turn. The
  // Pending panic change is a Decimal quantity, held in hundredths.
  let pendingPanicChange = 0;
  let pendingVictory = false;
  let pendingDefeat = false;
  const panicBefore = world.panicHundredths;
  const fundingBefore = world.agency.state.funding;

  // AGENT, Forced return: the Agents a step sent back to Standby after their work, in the order of the steps.
  const forcedReturns: { agent: string; from: 'Contracting' | 'Training' | 'Investigation' }[] = [];

  // Step 1: Agency income, from the Step-start effective skills; then each counted Agent's work exhaustion and
  // Forced return (TURN, Exceptions to Step-start values).
  const contracting = Object.values(world.agents).filter(
    (agent) => agent.state.assignment?.kind === 'Contracting' && worksNow(agent.id),
  );
  const incomeAmount = income(
    world.agency.state.funding,
    contracting.map((agent) => effectiveSkill(valuesOf(agent), agentParameters)),
    gdrs.economy,
  );
  world.agency.state.money += incomeAmount;
  const incomeReport = {
    funding: world.agency.state.funding,
    contractingAgents: contracting.length,
    income: incomeAmount,
    moneyAfter: world.agency.state.money,
  };
  for (const agent of order(contracting)) {
    if (applyWorkExhaustion(agent.state, agentParameters.exhaustionPerContractingTurn, agentParameters)) {
      agent.state.assignment = { kind: 'Standby' };
      agent.state.status = 'InTransit';
      forcedReturns.push({ agent: agent.id, from: 'Contracting' });
    }
  }
  sortByAgent(world, forcedReturns);

  // Step 2: Upkeep.
  const serving = Object.values(world.agents).filter((agent) => isServing(agent.state)).length;
  const upkeepAmount = upkeep(serving, gdrs.economy);
  world.agency.state.money -= upkeepAmount;
  const upkeepReport = { servingAgents: serving, upkeep: upkeepAmount, moneyAfter: world.agency.state.money };

  // Step 3: Training.
  // AGENT, Training growth: the Training gain outcome and any gain, then work exhaustion and the Forced return.
  const training: {
    agent: string;
    gained: boolean;
    skillAfterHundredths: number;
    exhaustionAfter: number;
  }[] = [];
  const trainingReturns: typeof forcedReturns = [];
  for (const agent of order(Object.values(world.agents))) {
    if (agent.state.assignment?.kind === 'Training' && worksNow(agent.id)) {
      const gained = random.chance(
        `agent.trainingGain.${agent.id}`,
        trainingGainProbability(valuesOf(agent), agentParameters),
      );
      if (gained) {
        // AGENT, Training growth: no rounding occurs, as the sum of two Decimal quantities is one.
        agent.state.skillHundredths += rates.trainingSkillGainHundredths;
      }
      if (applyWorkExhaustion(agent.state, agentParameters.exhaustionPerTrainingTurn, agentParameters)) {
        // A Forced return from Training, a Base Assignment, is At assignment at once.
        agent.state.assignment = { kind: 'Standby' };
        trainingReturns.push({ agent: agent.id, from: 'Training' });
      }
      training.push({
        agent: agent.id,
        gained,
        skillAfterHundredths: agent.state.skillHundredths,
        exhaustionAfter: exhaustionOf(agent.state),
      });
    }
  }
  sortByAgent(world, training);
  forcedReturns.push(...sortByAgent(world, trainingReturns));

  // Step 4: Investigation progress.
  const investigationResults = new Map<
    string,
    {
      progressGain: number;
      becameAssessed: boolean;
      completed: boolean;
      progressLost: number;
      progressAfter: number;
      abandoned: boolean;
    }
  >();
  const investigationReturns: typeof forcedReturns = [];
  for (const investigation of order(Object.values(world.investigations))) {
    if (investigation.state.lifecycle !== 'Active') {
      continue;
    }
    const lead = must(
      gdrs.leads.find((item) => item.id === investigation.constants.lead),
      `Lead ${investigation.constants.lead}`,
    );
    // INVSTG, Progress gain: the effective skill of the working members, reduced by team efficiency.
    const workingMembers = investigation.state.currentTeam.filter((member) => worksNow(member));
    const skillOf = new Map(
      workingMembers.map((member) => [
        member,
        effectiveSkill(valuesOf(must(world.agents[member], `Agent ${member}`)), agentParameters),
      ]),
    );
    const skillSum = [...skillOf.values()].reduce((sum, skill) => sum + skill, 0);
    const gain = progressGain(workingMembers.length, skillSum, gdrs.investigationParameters);
    investigation.state.progress += gain;
    // INVSTG, Assessment.
    let becameAssessed = false;
    if (
      !investigation.state.assessed &&
      investigation.state.progress >= assessmentThreshold(lead.requiredProgress, gdrs.investigationParameters)
    ) {
      investigation.state.assessed = true;
      becameAssessed = true;
    }
    // INVSTG, Completion check: certain, with no random outcome.
    const completes = reachesActualRequiredProgress(
      investigation.state.progress,
      investigation.constants.actualRequiredProgress,
    );
    if (completes) {
      investigation.state.lifecycle = 'Completed';
      // INVSTG, Completion: every member goes to Standby, In transit, including one still In transit to the
      // Investigation, whose new transit does not arrive in step 9 of this Advance turn.
      for (const member of investigation.state.currentTeam) {
        const agent = must(world.agents[member], `Agent ${member}`);
        agent.state.assignment = { kind: 'Standby' };
        agent.state.status = 'InTransit';
        recordParticipation(agent.state, 'Investigation', investigation.id);
      }
      investigation.state.currentTeam = [];
    }
    // AGENT, Work exhaustion: every working member gains exhaustion after the progress and the completion; one still
    // on the Investigation has a Forced return at exhaustion_work_limit (INVSTG, Investigation progress).
    let returned = false;
    for (const member of workingMembers) {
      const agent = must(world.agents[member], `Agent ${member}`);
      const limitReached = applyWorkExhaustion(
        agent.state,
        agentParameters.exhaustionPerInvestigationTurn,
        agentParameters,
      );
      if (limitReached && investigation.state.currentTeam.includes(member)) {
        agent.state.assignment = { kind: 'Standby' };
        agent.state.status = 'InTransit';
        recordParticipation(agent.state, 'Investigation', investigation.id);
        investigation.state.currentTeam = investigation.state.currentTeam.filter((id) => id !== member);
        investigationReturns.push({ agent: member, from: 'Investigation' });
        returned = true;
      }
    }
    // INVSTG, Progress loss: once, after every Forced return of this step, in proportion to the effective skill
    // of the working members that left.
    let progressLost = 0;
    if (returned) {
      const skillAfter = workingMembers
        .filter((member) => investigation.state.currentTeam.includes(member))
        .reduce((sum, member) => sum + (skillOf.get(member) ?? 0), 0);
      const before = investigation.state.progress;
      investigation.state.progress = progressAfterLoss(before, skillSum, skillAfter);
      progressLost = before - investigation.state.progress;
    }
    // INVSTG, Abandonment: the Forced returns of this step left the Investigation with an empty Current team.
    let abandoned = false;
    if (investigation.state.lifecycle === 'Active' && investigation.state.currentTeam.length === 0) {
      investigation.state.lifecycle = 'Abandoned';
      abandoned = true;
    }
    investigationResults.set(investigation.id, {
      progressGain: gain,
      becameAssessed,
      completed: completes,
      progressLost,
      progressAfter: investigation.state.progress,
      abandoned,
    });
  }
  forcedReturns.push(...sortByAgent(world, investigationReturns));
  // INVSTG, Completion: the completion effects create their Mission sites in the order of the
  // completed Investigations' Instance IDs, so that the Instance IDs they take do not depend on the processing order.
  // INVSTG, Turn report: the Turn report lists the Investigations in the same order.
  const investigationReports: TurnReport['investigations'][number][] = [];
  const createdMissionSites: string[] = [];
  for (const investigation of Object.values(world.investigations).sort(byInstanceId)) {
    const result = investigationResults.get(investigation.id);
    if (result === undefined) {
      continue;
    }
    let created: string | null = null;
    if (result.completed) {
      // LEAD, Completion effect: every Effect of `on_completion` applies once for this completion, in this step.
      const lead = must(
        gdrs.leads.find((item) => item.id === investigation.constants.lead),
        'Lead of a completed Investigation',
      );
      const faction = factionOfLead(lead, world);
      const createMissionSiteOf = lead.onCompletion.createMissionSite;
      if (createMissionSiteOf !== null) {
        const archetype = must(
          gdrs.missionSiteArchetypes.find((item) => item.id === createMissionSiteOf),
          `MissionSiteArchetype ${createMissionSiteOf}`,
        );
        const { site, enemies } = createMissionSite({
          newId: (type) => newInstanceId(world, type),
          archetype,
          origin: { kind: 'Investigation', investigation: investigation.id },
          targetFaction: must(faction, `Faction of Lead ${lead.id}`).id,
          turn,
          enemyArchetypes: gdrs.enemyArchetypes,
          weapons: gdrs.weapons,
          armors: gdrs.armors,
          combat: gdrs.combatParameters,
          agentParameters: gdrs.agentParameters,
        });
        world.missionSites[site.id] = site;
        for (const enemy of enemies) {
          world.enemies[enemy.id] = enemy;
        }
        created = site.id;
        createdMissionSites.push(site.id);
      }
      // FACTION, Elimination: the Faction of the Lead is Eliminated for every later step of this Advance turn.
      if (lead.onCompletion.eliminateFaction) {
        eliminateFaction(must(faction, `Faction of Lead ${lead.id}`).state, turn);
      }
      // ECON, Contracting Effect kind: Contracting unlocked becomes yes.
      if (lead.onCompletion.unlockContracting) {
        world.agency.state.contractingUnlocked = true;
      }
      // ENDING, Victory Effect kind: the Pending victory becomes yes.
      if (lead.onCompletion.winCampaign) {
        pendingVictory = true;
      }
    }
    investigationReports.push({
      investigation: investigation.id,
      lead: investigation.constants.lead,
      ...result,
      createdMissionSite: created,
    });
  }

  // Step 5: Mission resolution, then cancellation, then interruption.
  const missionResults = new Map<string, MissionResultRecord>();
  const combatReports = new Map<string, CombatReport>();
  const missionFunding: number[] = [];
  const fundingAtStep5 = world.agency.state.funding;
  // The Factions already Eliminated when this step begins, including one a Lead's completion made Eliminated in step 4.
  const eliminatedAtStep5 = new Set(
    Object.values(world.factions)
      .filter((faction) => faction.state.eliminated)
      .map((faction) => faction.id),
  );
  // MISSION, Mission resolution: the Deployed Missions are resolved one at a time in the order they were deployed,
  // i.e. in ascending order of the number of their Instance IDs, because their Combats draw on one Storage of Ammo
  // (TURN, Exceptions to Step-start values, item 3). `order` therefore does not apply to them.
  void order;
  for (const mission of Object.values(world.missions).sort(byInstanceId)) {
    if (mission.state.lifecycle !== 'Deployed') {
      continue;
    }
    const site = must(world.missionSites[mission.constants.missionSite], 'Mission site of a Mission');
    const archetype = must(
      gdrs.missionSiteArchetypes.find((item) => item.id === site.archetype),
      `MissionSiteArchetype ${site.archetype}`,
    );
    // MISSIONS, Resolving one Mission, step 1: each side in ascending order of the number of its Instance IDs, which
    // becomes its fixed order in the Combat.
    const team = mission.state.currentTeam
      .map((id) => must(world.agents[id], `Agent ${id}`))
      .sort(byInstanceId);
    const siteEnemies = site.state.enemies
      .map((id) => must(world.enemies[id], `Enemy ${id}`))
      .sort(byInstanceId);
    // COMBAT, Fighting a Combat: the inputs come from the World state, the Combat is fought by the one shared
    // implementation, and this step applies its outputs. An Agent fights with its effective max health, current
    // health, and effective weapon damage; an Enemy in the hundredths form of an Agent.
    // COMBAT, Combat setup seed, A Mission's Combat: the Combat draws from a Detached seed of its own, derived from the
    // Campaign seed and the Mission, so that the Combat setup seed fights it again.
    const combatSeed = missionCombatSeed(world.seed, mission.id);
    const combatRandom = random.fork?.(combatSeed) ?? random;
    const overridesBefore = world.randomOverrides.length;
    const combatAmmo = new Map(
      [...gdrs.ammoTypes.keys()].map((id) => [id, storageCount(world, id)] as const),
    );
    const setupSeed = encodeCombatSetupSeed({
      gameBuild: GAME_BUILD,
      seed: combatSeed,
      ammo: Object.fromEntries(combatAmmo),
      agents: team.map((agent) =>
        setupCombatant(agentCombatantState(agent.state, bonus), agent.state.weapon, agent.state.armor),
      ),
      enemies: siteEnemies.map((enemy) =>
        setupCombatant(enemyCombatantState(enemy.state), enemy.state.weapon, enemy.archetype),
      ),
    });
    const fought = fightCombat(
      {
        agents: team.map((agent) => ({
          id: agent.id,
          state: agentCombatantState(agent.state, bonus),
          ammoType: gdrs.weapons.get(agent.state.weapon)?.ammoType ?? null,
          weapon: agent.state.weapon,
        })),
        enemies: siteEnemies.map((enemy) => ({
          id: enemy.id,
          state: enemyCombatantState(enemy.state),
          weapon: enemy.state.weapon,
        })),
        combat: gdrs.combatParameters,
        agentParameters,
        // COMBAT, Ammo in a Combat: the rounds in Storage as the Missions resolved before this one left them.
        ammo: combatAmmo,
        fallbackWeaponDamage: fallbacks(gdrs).weapon.damage,
      },
      combatRandom,
    );
    for (const [ammoType, left] of fought.ammoLeft) {
      world.agency.state.storage[ammoType] = left;
    }
    const report: CombatReport = {
      mission: mission.id,
      ...fought.report,
      setupSeed,
      setupSeedExact: combatRandom !== random && world.randomOverrides.length === overridesBefore,
    };
    // An Enemy's whole values are written back; an Agent's current health is written back as the health lost it
    // leaves, and its Exact exhaustion as it is.
    siteEnemies.forEach((enemy, index) => {
      const final = must(fought.enemies[index], 'Enemy');
      enemy.state.healthLost = enemy.state.baseHealth - final.currentHealthHundredths / 100;
      enemy.state.exhaustion = final.exactExhaustionHundredths / 100;
    });
    team.forEach((agent, index) => {
      const final = must(fought.agents[index], 'Agent');
      setAgentCurrentHealth(agent.state, final.currentHealthHundredths, bonus);
      agent.state.exactExhaustionHundredths = final.exactExhaustionHundredths;
    });
    const currentHealthOf = (agent: (typeof team)[number]): number =>
      agentCurrentHealthHundredths(agent.state, bonus);
    combatReports.set(mission.id, report);
    // AGENT, Service record, and COMBAT, Killed and Incapacitated: each attack that leaves its defender dead raises
    // the attacking Agent's Enemies killed, or records the attacking Enemy and its Mission site as the Killed by of
    // the dead Agent.
    const teamById = new Map(team.map((agent) => [agent.id, agent]));
    for (const attack of report.log) {
      if (!attack.defenderDead) {
        continue;
      }
      const attackingAgent = teamById.get(attack.attacker);
      if (attackingAgent !== undefined) {
        attackingAgent.state.enemiesKilled += 1;
      }
      const deadAgent = teamById.get(attack.defender);
      if (deadAgent !== undefined) {
        deadAgent.state.killedBy = { enemy: attack.attacker, missionSite: site.id };
      }
    }
    const result = report.outcome === 'Won' ? 'Won' : 'Lost';
    mission.state.lifecycle = result;
    // MISSION, Mission site lifecycle: Deployed to Concluded when its Mission becomes Won or Lost.
    site.state.lifecycle = 'Concluded';

    const killed: string[] = [];
    const toRecovery: string[] = [];
    const toStandby: string[] = [];
    // MISSION, Mission exhaustion: every survivor gains the same amount, from K Killed of the D sent.
    const killedCount = team.filter((agent) => currentHealthOf(agent) === 0).length;
    const survivorExhaustion = missionExhaustion(killedCount, team.length, agentParameters);
    for (const agent of team) {
      recordParticipation(agent.state, 'Mission', mission.id);
      if (currentHealthOf(agent) === 0) {
        // AGENT, Service record: the Turn that this Advance turn ends, and the Final max health and Final weapon
        // damage.
        terminateAgent(agent.state, 'Killed', turn, bonus);
        killed.push(agent.id);
      } else {
        if (agent.state.healthLostHundredths > 0) {
          agent.state.assignment = { kind: 'Recovery' };
          toRecovery.push(agent.id);
        } else {
          agent.state.assignment = { kind: 'Standby' };
          toStandby.push(agent.id);
        }
        agent.state.status = 'InTransit';
        addExhaustion(agent.state, survivorExhaustion);
      }
    }
    // MISSION, Resolving one Mission, step 4: EQUIP, Mission equipment losses and Spoils of war.
    const equipment = settleMissionEquipment({
      world,
      gdrs,
      outcome: report.outcome,
      killed: team.filter((agent) => killed.includes(agent.id)).map((agent) => agent.state),
      survivors: team.filter((agent) => !killed.includes(agent.id)).map((agent) => agent.state),
      enemyWeapons: siteEnemies.map((enemy) => ({ enemy: enemy.id, weapon: enemy.state.weapon })),
      random,
    });
    // MISSION, Resolving one Mission, step 7, and AGENT, Mission growth: every survivor, Won or Lost, gains its combat
    // experience from the Combat report and its survival experience; a Killed Agent's combat experience is lost.
    const growth: MissionGrowthRecord[] = [];
    for (const agent of team) {
      if (agent.state.status === 'Killed') {
        continue;
      }
      const participant = must(
        report.participants.find((item) => item.id === agent.id),
        'Combat report participant',
      );
      const missionsSurvived = agent.state.participationHistory.filter(
        (item) => item.kind === 'Mission',
      ).length;
      const gained = applyMissionGrowth(
        agent.state,
        must(participant.combatExperience, 'combat experience of an Agent'),
        missionsSurvived,
        agentParameters,
      );
      growth.push({
        agent: agent.id,
        ...gained,
        skillAfterHundredths: agent.state.skillHundredths,
        experienceAfter: agent.state.experience,
      });
    }
    mission.state.currentTeam = [];

    const operationLevel = originOperationLevel(site.constants.origin, gdrs.factionOperationLevels);
    const fullAmounts = consequencesOf(result, archetype, operationLevel);
    // MISSION, Loss scaling: a Lost Response Mission applies its on_ignored_or_lost scaled by its Loss severity, read
    // from each Enemy's values and final condition when the Combat ends.
    const severity =
      result === 'Lost' && archetype.kind === 'response'
        ? lossSeverity(
            siteEnemies.map((enemy) => {
              const participant = must(
                report.participants.find((item) => item.id === enemy.id),
                'Combat report participant',
              );
              return {
                baseSkill: enemy.state.skill,
                currentHealthHundredths: participant.final.currentHealthHundredths,
                effectiveMaxHealth: enemy.state.baseHealth,
                ableToFight: participant.final.condition === 'ableToFight',
              };
            }),
          )
        : null;
    const amounts = severity === null ? fullAmounts : scaleLossConsequences(fullAmounts, severity);
    world.agency.state.money += amounts.money;
    missionFunding.push(amounts.fundingChange);
    pendingPanicChange += amounts.panicIncreaseHundredths - amounts.panicReductionHundredths;
    pendingDefeat ||= amounts.defeat;
    let eliminatedFaction: string | null = null;
    if (amounts.eliminateTargetFaction) {
      const target = must(world.factions[site.constants.targetFaction], 'target Faction');
      if (!target.state.eliminated) {
        eliminatedFaction = target.id;
      }
      eliminateFaction(target.state, turn);
    }
    missionResults.set(mission.id, {
      mission: mission.id,
      missionSite: site.id,
      missionSiteArchetype: site.archetype,
      kind: site.constants.kind,
      result,
      killed,
      toRecovery,
      toStandby,
      growth,
      consequence: toRecord(amounts, eliminatedFaction),
      ...(severity === null ? {} : { lossSeverityTenThousandths: roundDown(severity.mul(10000)) }),
      equipment,
      // LEAD, Turn report: filled in once the Leads of the Advance turn are discovered, in Turn close.
      discoveredLeads: [],
      contractingCapRise: 0,
    });
  }
  world.agency.state.funding = fundingAfter(fundingAtStep5, missionFunding);
  // MISSION, Cancellation: every Active Mission site that cannot exist, read after every resolution of the step.
  const cancelledMissionSites: string[] = [];
  for (const site of Object.values(world.missionSites)) {
    if (site.state.lifecycle !== 'Active') {
      continue;
    }
    const archetype = must(
      gdrs.missionSiteArchetypes.find((item) => item.id === site.archetype),
      `MissionSiteArchetype ${site.archetype}`,
    );
    if (!missionSiteCanExist(archetype, world.factions[site.constants.targetFaction], world)) {
      site.state.lifecycle = 'Cancelled';
      cancelledMissionSites.push(site.id);
    }
  }
  // INVSTG, Lead no longer available: after the Cancellation part, every Active Investigation whose Lead is not
  // available is interrupted. Its members, including one still In transit to it, go to Standby, In transit, and leave
  // its Current team; it becomes Abandoned with Investigation progress 0 and creates no Mission site. Their new transit
  // does not arrive in step 9 of this Advance turn.
  const investigationsInterrupted: InvestigationInterruptedRecord[] = [];
  for (const investigation of Object.values(world.investigations).sort(byInstanceId)) {
    if (investigation.state.lifecycle !== 'Active') {
      continue;
    }
    const lead = must(
      gdrs.leads.find((item) => item.id === investigation.constants.lead),
      'Lead of an Investigation',
    );
    if (leadAvailability(lead, world, gdrs.missionSiteArchetypes).available) {
      continue;
    }
    for (const member of investigation.state.currentTeam) {
      const agent = must(world.agents[member], `Agent ${member}`);
      agent.state.assignment = { kind: 'Standby' };
      agent.state.status = 'InTransit';
      recordParticipation(agent.state, 'Investigation', investigation.id);
    }
    investigation.state.currentTeam = [];
    investigation.state.progress = 0;
    investigation.state.lifecycle = 'Abandoned';
    investigationsInterrupted.push({ investigation: investigation.id, lead: lead.id });
  }
  // When two Won Missions defeat one Faction, the Turn report names the defeat once, on the first in state order.
  const reportedEliminations = new Set<string>();
  const missionReports: MissionResultRecord[] = [];
  for (const mission of Object.values(world.missions)) {
    const result = missionResults.get(mission.id);
    if (result === undefined) {
      continue;
    }
    const site = must(world.missionSites[result.missionSite], 'Mission site');
    const archetype = must(
      gdrs.missionSiteArchetypes.find((item) => item.id === site.archetype),
      'MissionSiteArchetype',
    );
    const eliminates =
      result.result === 'Won' &&
      archetype.kind === 'initiative' &&
      archetype.onWin.eliminateTargetFaction &&
      !eliminatedAtStep5.has(site.constants.targetFaction) &&
      !reportedEliminations.has(site.constants.targetFaction);
    if (eliminates) {
      reportedEliminations.add(site.constants.targetFaction);
    }
    missionReports.push({
      ...result,
      consequence: {
        ...result.consequence,
        eliminatedFaction: eliminates ? site.constants.targetFaction : null,
      },
    });
  }

  // Step 6: Mission site expiration.
  const expiryFunding: number[] = [];
  const fundingAtStep6 = world.agency.state.funding;
  const expiredMissionSites: TurnReport['expiredMissionSites'][number][] = [];
  for (const site of order(Object.values(world.missionSites))) {
    if (site.state.lifecycle !== 'Active' || before.missionSites[site.id] === undefined) {
      continue;
    }
    site.state.turnsUntilExpiration -= 1;
    if (site.state.turnsUntilExpiration !== 0) {
      continue;
    }
    site.state.lifecycle = 'Expired';
    const archetype = must(
      gdrs.missionSiteArchetypes.find((item) => item.id === site.archetype),
      `MissionSiteArchetype ${site.archetype}`,
    );
    const operationLevel = originOperationLevel(site.constants.origin, gdrs.factionOperationLevels);
    const amounts = consequencesOf('Expired', archetype, operationLevel);
    world.agency.state.money += amounts.money;
    expiryFunding.push(amounts.fundingChange);
    pendingPanicChange += amounts.panicIncreaseHundredths - amounts.panicReductionHundredths;
    pendingDefeat ||= amounts.defeat;
    expiredMissionSites.push({
      missionSite: site.id,
      missionSiteArchetype: site.archetype,
      kind: site.constants.kind,
      consequence: toRecord(amounts, null),
    });
  }
  world.agency.state.funding = fundingAfter(fundingAtStep6, expiryFunding);
  sortByKeyOrder(world.missionSites, expiredMissionSites, (item) => item.missionSite);

  // Step 7: Faction activity.
  const occurrences = new Map<string, FactionOperationOccurrence | null>();
  for (const faction of order(Object.values(world.factions))) {
    if (faction.state.eliminated) {
      continue;
    }
    occurrences.set(
      faction.id,
      applyFactionActivity(
        faction.id,
        faction.state,
        turn,
        (id) => must(gdrs.factionActivityLevels.get(id), `FactionActivityLevel ${id}`),
        random,
      ),
    );
  }
  // FACTION, Faction operation occurrence generation: the Response Mission sites are created in the order of the
  // initiating Factions' Instance IDs. FACTION, Turn report: the Turn report lists the Factions in the same order.
  const factionActivity: TurnReport['factionActivity'][number][] = [];
  for (const faction of Object.values(world.factions).sort(byInstanceId)) {
    if (!occurrences.has(faction.id)) {
      continue;
    }
    const occurrence = occurrences.get(faction.id) ?? null;
    if (occurrence !== null) {
      const level = spacedOperationLevel(
        must(
          gdrs.factionOperationLevels.find((item) => item.level === occurrence.operationLevel),
          `FactionOperationLevel ${occurrence.operationLevel}`,
        ),
        turn,
        gdrs.factionOperationLevels,
        world.missionSites,
      );
      const archetype = selectResponseArchetype(
        random,
        faction.id,
        level.level,
        gdrs.missionSiteArchetypes,
        previousOperation(faction.id, world.missionSites),
      );
      const { site, enemies } = createMissionSite({
        newId: (type) => newInstanceId(world, type),
        archetype,
        origin: { kind: 'FactionOperation', initiatingFaction: faction.id, operationLevel: level.id },
        targetFaction: faction.id,
        turn,
        enemyArchetypes: gdrs.enemyArchetypes,
        weapons: gdrs.weapons,
        armors: gdrs.armors,
        combat: gdrs.combatParameters,
        agentParameters: gdrs.agentParameters,
      });
      world.missionSites[site.id] = site;
      for (const enemy of enemies) {
        world.enemies[enemy.id] = enemy;
      }
      createdMissionSites.push(site.id);
      factionActivity.push({ faction: faction.id, createdMissionSite: site.id, operationLevel: level.id });
    }
  }
  // MISSION, Scheduled Mission site creation: after every Response Mission site of the step's Faction operation
  // occurrences, each ScheduledMissionSite whose `turn` is the next turn number creates its Scheduled Mission site, in
  // authored order, unless its Faction is Eliminated when the step begins. It is not a Faction operation occurrence:
  // it changes no Faction countdown, draws no random outcome, and the Factions section of the Turn report omits it.
  for (const scheduled of gdrs.scheduledMissionSites) {
    if (scheduled.turn !== turn + 1) {
      continue;
    }
    const faction = must(
      Object.values(world.factions).find((item) => item.archetype === scheduled.faction),
      `Faction of FactionArchetype ${scheduled.faction}`,
    );
    if (faction.state.eliminated) {
      continue;
    }
    const archetype = must(
      gdrs.missionSiteArchetypes.find((item) => item.id === scheduled.missionSiteArchetype),
      `MissionSiteArchetype ${scheduled.missionSiteArchetype}`,
    );
    const level = must(
      gdrs.factionOperationLevels.find((item) => item.level === archetype.operationLevel),
      `FactionOperationLevel ${String(archetype.operationLevel)}`,
    );
    const { site, enemies } = createMissionSite({
      newId: (type) => newInstanceId(world, type),
      archetype,
      origin: {
        kind: 'Scheduled',
        scheduledMissionSite: scheduled.id,
        initiatingFaction: faction.id,
        operationLevel: level.id,
      },
      targetFaction: faction.id,
      turn,
      enemyArchetypes: gdrs.enemyArchetypes,
      weapons: gdrs.weapons,
      armors: gdrs.armors,
      combat: gdrs.combatParameters,
      agentParameters: gdrs.agentParameters,
    });
    world.missionSites[site.id] = site;
    for (const enemy of enemies) {
      world.enemies[enemy.id] = enemy;
    }
    createdMissionSites.push(site.id);
  }

  // Step 8: Agent recovery.
  const recovery: TurnReport['recovery'][number][] = [];
  for (const agent of order(Object.values(world.agents))) {
    const kind = agent.state.assignment?.kind;
    if ((kind === 'Recovery' || kind === 'Standby') && worksNow(agent.id)) {
      const healthLost = agent.state.healthLostHundredths;
      const exactExhaustion = agent.state.exactExhaustionHundredths;
      recoverAgent(agent.state, rates, bonus);
      const kindAfter: string | undefined = agent.state.assignment?.kind;
      if (
        agent.state.healthLostHundredths !== healthLost ||
        agent.state.exactExhaustionHundredths !== exactExhaustion ||
        kind === 'Recovery'
      ) {
        recovery.push({
          agent: agent.id,
          healthAfterHundredths: agentCurrentHealthHundredths(agent.state, bonus),
          exactExhaustionAfterHundredths: agent.state.exactExhaustionHundredths,
          exhaustionAfter: exhaustionOf(agent.state),
          recovered: kind === 'Recovery' && kindAfter === 'Standby',
        });
      }
    }
  }
  sortByAgent(world, recovery);

  // Step 9: Previous turn transit arrivals. TURN, Values a step uses: the only transit read of the Turn-end state. An
  // Agent arrives exactly when it is In transit with the same Assignment both in the Turn-end state and now, so every
  // transit started in this Advance turn, including a redirect from an Investigation that ended, is skipped.
  const arrived: string[] = [];
  for (const agent of Object.values(world.agents)) {
    const atTurnEnd = before.agents[agent.id]?.state;
    if (
      agent.state.status === 'InTransit' &&
      atTurnEnd?.status === 'InTransit' &&
      sameAssignment(atTurnEnd.assignment, agent.state.assignment)
    ) {
      agent.state.status = agent.state.assignment?.kind === 'Recovery' ? 'Recovering' : 'AtAssignment';
      arrived.push(agent.id);
    }
  }

  // Step 10: Panic. The Pending defeat never changes Panic.
  world.panicHundredths = applyPendingPanicChange(world.panicHundredths, pendingPanicChange);

  // Step 11: Ending check.
  const decision = checkEnding({
    pendingVictory,
    pendingDefeat,
    panicHundredths: world.panicHundredths,
    panicLimit: gdrs.endingParameters.defeatAtPanicPct,
    money: world.agency.state.money,
  });
  if (decision !== null) {
    world.ending = decision.ending;
    world.endingReasons = decision.reasons;
    world.endingTurn = turn;
  }

  // Step 12: Turn close.
  const history = draft.world.history;
  history.moneyAtEndOfTurn.push({ turn, value: before.agency.state.money });
  world.turn = turn + 1;
  history.moneyAtStartOfTurn.push({ turn: world.turn, value: world.agency.state.money });

  // LEAD, Lead discovery: within an Advance turn only the World state it produces counts. The Turn report lists the
  // Leads that joined the set of discovered Leads, in the authored order of the Lead GDRs (LEAD, Turn report).
  const discoveredLeads = discoverLeads(world, gdrs.leads);
  // LEAD, Turn report: the Factions Won against at each Initiative operation level before this Advance turn, which no
  // Mission of it counts again.
  const factionsCounted = wonFactionsByLevel(before, gdrs);
  // EQUIP, Turn report: the Items and AmmoTypes that became Unlocked in this Advance turn, in Game build order.
  const unlockedBefore = unlockedEquipment(before, gdrs);
  const unlockedEquipmentNow = [...unlockedEquipment(world, gdrs)].filter((id) => !unlockedBefore.has(id));

  const report: TurnReport = {
    turn,
    transit: { arrived },
    income: incomeReport,
    upkeep: upkeepReport,
    training,
    // AGENT, Turn report: every Forced return of the Advance turn, whichever step made it, in Agent order.
    forcedReturns: sortByAgent(world, forcedReturns),
    investigations: investigationReports,
    // LEAD, Turn report: each completed Investigation with the Leads discovered in this Advance turn credited to it.
    investigationsCompleted: investigationReports
      .filter((item) => item.completed)
      .map((item) => ({
        investigation: item.investigation,
        gain: item.progressGain,
        discoveredLeads: discoveredLeads.filter((id) =>
          leadCreditedToInvestigation(
            must(
              gdrs.leads.find((lead) => lead.id === id),
              'Lead',
            ),
            item.lead,
          ),
        ),
      })),
    // LEAD, Turn report: each Won Mission with the Leads discovered in this Advance turn credited to it, and the rise in
    // the Contracting cap it brings as the first Won Mission against its target Faction at its Initiative operation
    // level: the entry of contracting_cap_per_initiative_level for that Faction's place among those Won against there.
    missions: missionReports.map((item) => {
      const site = must(world.missionSites[item.missionSite], 'Mission site');
      if (item.result !== 'Won') {
        return item;
      }
      const level = missionInitiativeLevel(must(world.missions[item.mission], 'Mission'), world, gdrs);
      let rise = 0;
      if (level !== null) {
        const factions = factionsCounted.get(level) ?? [];
        if (!factions.includes(site.constants.targetFaction)) {
          rise = gdrs.economy.contractingCapPerInitiativeLevel[factions.length] ?? 0;
          factions.push(site.constants.targetFaction);
        }
        factionsCounted.set(level, factions);
      }
      return {
        ...item,
        contractingCapRise: world.agency.state.contractingUnlocked ? rise : 0,
        discoveredLeads: discoveredLeads.filter((id) =>
          leadCreditedTo(
            must(
              gdrs.leads.find((lead) => lead.id === id),
              'Lead',
            ),
            site,
            world,
          ),
        ),
      };
    }),
    combatReports: missionReports.map((item) => must(combatReports.get(item.mission), 'Combat report')),
    discoveredLeads,
    unlockedEquipment: unlockedEquipmentNow,
    investigationsInterrupted,
    createdMissionSites,
    cancelledMissionSites,
    expiredMissionSites,
    factionActivity,
    recovery,
    panicHundredths: { before: panicBefore, after: world.panicHundredths },
    funding: { before: fundingBefore, after: world.agency.state.funding },
    money: { turnEnd: before.agency.state.money, after: world.agency.state.money },
    ending: decision === null ? null : { ending: decision.ending, reasons: decision.reasons },
  };
  history.turnReport = report;
  history.historyEntries.push(
    reduceReport(report, history.currentTurnStart, summarize(before, gdrs), history.currentActions),
  );
  history.currentTurnStart = summarize(world, gdrs);
  // WHIST, Action record: the Advance turn moves the Turn's Action record into its History entry and starts an empty one.
  history.currentActions = [];
}

function toRecord(
  amounts: ReturnType<typeof consequencesOf>,
  eliminatedFaction: string | null,
): ConsequenceRecord {
  return {
    money: amounts.money,
    fundingChange: amounts.fundingChange,
    panicIncreaseHundredths: amounts.panicIncreaseHundredths,
    panicReductionHundredths: amounts.panicReductionHundredths,
    eliminatedFaction,
    defeat: amounts.defeat,
  };
}

/** AGENT, Transit rule, Arrival: whether an Agent kept the Assignment it was In transit to. */
function sameAssignment(a: Assignment | null | undefined, b: Assignment | null | undefined): boolean {
  if (a === null || a === undefined || b === null || b === undefined) {
    return a === b;
  }
  if (a.kind === 'Investigation' && b.kind === 'Investigation') {
    return a.investigation === b.investigation;
  }
  if (a.kind === 'Deployed' && b.kind === 'Deployed') {
    return a.mission === b.mission;
  }
  return a.kind === b.kind;
}

/**
 * Sorts items in the order of their keys in a record of Campaign state; an item whose key the record lacks sorts first.
 * The order is read once, so that a sort costs no more than reading the keys.
 */
function sortByKeyOrder<T>(record: object, items: T[], keyOf: (item: T) => string): T[] {
  const index = new Map(Object.keys(record).map((id, i) => [id, i]));
  return items.sort((a, b) => (index.get(keyOf(a)) ?? -1) - (index.get(keyOf(b)) ?? -1));
}

/** Sorts report items in the order of the Agents in Campaign state, so that reports do not depend on `order`. */
function sortByAgent<T extends { readonly agent: string }>(world: CurrentWorldState, items: T[]): T[] {
  return sortByKeyOrder(world.agents, items, (item) => item.agent);
}

/** COMBAT, Combat report: the Combat rating of each side at the given entry, Combat start being entry 0. */
function ratingAt(combat: CombatReport, index: number): { agents: number; enemies: number } {
  const rating = must(combat.ratings[index], 'Combat rating');
  return { agents: rating.agents, enemies: rating.enemies };
}

/** The reduced form of a Turn report that its History entry keeps. */
function reduceReport(
  report: TurnReport,
  turnStart: HistoryEntry['turnStart'],
  turnEnd: HistoryEntry['turnEnd'],
  actions: HistoryEntry['actions'],
): HistoryEntry {
  return {
    turn: report.turn,
    turnStart,
    turnEnd,
    actions: [...actions],
    report: {
      fundingUsed: report.income.funding,
      income: report.income.income,
      upkeep: report.upkeep.upkeep,
      missions: report.missions.map((mission, index) => {
        const combat = must(report.combatReports[index], 'Combat report');
        return {
          mission: mission.mission,
          missionSite: mission.missionSite,
          missionSiteArchetype: mission.missionSiteArchetype,
          kind: mission.kind,
          result: mission.result,
          combatOutcome: combat.outcome,
          combatRounds: combat.rounds,
          killed: mission.killed,
          wounded: mission.toRecovery,
          unharmed: mission.toStandby,
          participants: combat.participants.map((participant) => ({
            id: participant.id,
            side: participant.side,
            startHealthHundredths: participant.start.currentHealthHundredths,
            startEffectiveSkill: participant.start.effectiveSkill,
            endHealthHundredths: participant.final.currentHealthHundredths,
            endEffectiveSkill: participant.final.effectiveSkill,
            condition: participant.final.condition,
          })),
          ratingsStart: ratingAt(combat, 0),
          ratingsEnd: ratingAt(combat, combat.ratings.length - 1),
          consequence: { ...mission.consequence },
          equipment: mission.equipment,
          ammo: combat.ammo.map((item) => ({ ...item })),
        };
      }),
      // LEAD, Turn report: the History entry holds no credits.
      investigationsCompleted: report.investigationsCompleted.map((item) => ({
        investigation: item.investigation,
        gain: item.gain,
      })),
      discoveredLeads: [...report.discoveredLeads],
      unlockedEquipment: [...report.unlockedEquipment],
      investigationsInterrupted: report.investigationsInterrupted.map((item) => ({ ...item })),
      createdMissionSites: [...report.createdMissionSites],
      expiredMissionSites: report.expiredMissionSites.map((item) => item.missionSite),
      expiredConsequences: report.expiredMissionSites.map((item) => ({
        missionSite: item.missionSite,
        consequence: { ...item.consequence },
      })),
      cancelledMissionSites: report.cancelledMissionSites,
      panicAfterHundredths: report.panicHundredths.after,
      moneyAfter: report.money.after,
      fundingAfter: report.funding.after,
      ending: report.ending?.ending ?? null,
    },
  };
}
