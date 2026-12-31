/**
 * TURN (Turn Advancement): the twelve Turn advancement steps, each applied once and in the canonical order. The
 * steps hold Campaign state and hand each rule function only the values it needs.
 *
 * Within a step, every rule uses Step-start values apart from the exceptions TURN lists, so the order in which
 * Campaign instances are processed does not change the result. `order` lets a test choose that order.
 */
import { byInstanceId, formatInstanceId, must, roundDown } from '../../kernel/index.ts';
import type { GdrCatalog } from '../../gdr/index.ts';
import {
  addExhaustion,
  applyWorkExhaustion,
  exhaustionOf,
  growAgent,
  healthOfAgent,
  mostHealthOfAgent,
  missionsSurvived,
  recordParticipation,
  terminateAgent,
  trainingGainProbability,
  workContribution,
} from '../mechanics/agents/agents.ts';
import { settleMissionEquipment, unlockedEquipment } from '../mechanics/equipment/equipment.ts';
import {
  contractingWork,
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
  progressOf,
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
import {
  missionFights,
  tacticalCombatReportOf,
  type FoughtMission,
  type MissionFight,
} from '../mechanics/missions/mission-fight.ts';
import { recoverAgent } from '../mechanics/recovery/recovery.ts';
import { pointsOfNextMission } from '../mechanics/tactical-combat/attributes.ts';
import type { Random } from '../random.ts';
import { summarize } from '../state/summary.ts';
import {
  isServing,
  type AgentStatus,
  type Assignment,
  type CampaignState,
  type ConsequenceRecord,
  type CurrentWorldState,
  type GrowthRecord,
  type HistoryEntry,
  type InvestigationInterruptedRecord,
  type MissionResultRecord,
  type TacticalCombatReport,
  type TurnReport,
  type WorldHistory,
} from '../state/types.ts';

/** Campaign state while Advance turn changes it. No intermediate value of it is ever observable. */
interface MutableCampaignState {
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
 * Applies Advance turn to `draft`, which starts as a copy of the Turn-end state `turnEnd`. `fought` tells how the
 * Tactical combat of a Deployed Mission went, which nothing in the steps before the Mission resolution changes.
 */
export function applyAdvanceTurn(
  draft: MutableCampaignState,
  turnEnd: CampaignState,
  gdrs: GdrCatalog,
  fought: (fight: MissionFight) => FoughtMission,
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

  // Step 1: Agency income, from the Step-start Work contributions; then each counted Agent's work exhaustion and
  // Forced return (TURN, Exceptions to Step-start values).
  const contracting = Object.values(world.agents).filter(
    (agent) => agent.state.assignment?.kind === 'Contracting' && worksNow(agent.id),
  );
  const incomeAmount = income(
    world.agency.state.funding,
    contracting.map((agent) => workContribution(agent.state, contractingWork(gdrs.economy), gdrs)),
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
  const training: TurnReport['training'][number][] = [];
  const trainingReturns: typeof forcedReturns = [];
  for (const agent of order(Object.values(world.agents))) {
    if (agent.state.assignment?.kind === 'Training' && worksNow(agent.id)) {
      const gained = random.chance(
        `agent.trainingGain.${agent.id}`,
        trainingGainProbability(agent.state, agentParameters),
      );
      const growth = growAgent(agent, gained ? rates.trainingPoints : 0, gdrs);
      if (applyWorkExhaustion(agent.state, agentParameters.exhaustionPerTrainingTurn, agentParameters)) {
        // A Forced return from Training, a Base Assignment, is At assignment at once.
        agent.state.assignment = { kind: 'Standby' };
        trainingReturns.push({ agent: agent.id, from: 'Training' });
      }
      training.push({ ...growth, gained, exhaustionAfter: exhaustionOf(agent.state) });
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
    // INVSTG, Investigation progress: what the working members bring together, reduced by team efficiency.
    const workingMembers = investigation.state.currentTeam.filter((member) => worksNow(member));
    const broughtBy = new Map(
      workingMembers.map((member) => [
        member,
        progressOf(must(world.agents[member], `Agent ${member}`).state, gdrs),
      ]),
    );
    const brought = [...broughtBy.values()].reduce((sum, brings) => sum + brings, 0);
    const gain = progressGain(workingMembers.length, brought, gdrs.investigationParameters);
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
    // INVSTG, Leaving an Investigation: once, after every Forced return of this step, in proportion to what the working members
    // who left brought.
    let progressLost = 0;
    if (returned) {
      const broughtAfter = workingMembers
        .filter((member) => investigation.state.currentTeam.includes(member))
        .reduce((sum, member) => sum + (broughtBy.get(member) ?? 0), 0);
      const before = investigation.state.progress;
      investigation.state.progress = progressAfterLoss(before, brought, broughtAfter);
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
          gdrs,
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
  const tacticalCombats = new Map<string, TacticalCombatReport>();
  const missionFunding: number[] = [];
  const fundingAtStep5 = world.agency.state.funding;
  // The Factions already Eliminated when this step begins, including one a Lead's completion made Eliminated in step 4.
  const eliminatedAtStep5 = new Set(
    Object.values(world.factions)
      .filter((faction) => faction.state.eliminated)
      .map((faction) => faction.id),
  );
  // MISSION, Mission resolution: in ascending order of the number of the Instance IDs of the Missions. The World state
  // each leaves the next takes no part in its Tactical combat, so `order` does not apply to them.
  void order;
  for (const fight of missionFights(world, gdrs)) {
    const { mission, site, team, enemies: siteEnemies } = fight;
    const archetype = must(
      gdrs.missionSiteArchetypes.find((item) => item.id === site.archetype),
      `MissionSiteArchetype ${site.archetype}`,
    );
    const foughtMission = fought(fight);
    const { result: ended } = foughtMission;
    const report = tacticalCombatReportOf(fight, foughtMission, gdrs);
    tacticalCombats.set(mission.id, report);
    // MISSION, Resolving one Mission: what the Tactical combat left of the Health of everybody, and their exhaustion.
    siteEnemies.forEach((enemy, place) => {
      const final = must(ended.enemies[place], 'Enemy');
      const start = must(report.combatants[team.length + place], 'Enemy');
      enemy.state.healthLostHundredths = start.mostHealthHundredths - final.healthHundredths;
      enemy.state.exactExhaustionHundredths = final.exhaustionHundredths;
    });
    team.forEach((agent, place) => {
      const final = must(ended.agents[place], 'Agent');
      agent.state.healthLostHundredths = mostHealthOfAgent(agent.state, gdrs) - final.healthHundredths;
      agent.state.exactExhaustionHundredths = final.exhaustionHundredths;
    });
    // AGENT, Service record: whom each Agent killed, and who killed each Agent, by the Tactical combat report.
    const teamById = new Map(team.map((agent) => [agent.id, agent]));
    for (const { id, side, killedBy, final } of report.combatants) {
      if (final.condition !== 'dead') {
        continue;
      }
      const killer = killedBy === null ? undefined : teamById.get(killedBy);
      if (side === 'enemy') {
        if (killer !== undefined) {
          killer.state.enemiesKilled += 1;
        }
      } else {
        must(teamById.get(id), `Agent ${id}`).state.killedBy = {
          enemy: killer === undefined ? killedBy : null,
          missionSite: site.id,
        };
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
    const isDead = (agent: (typeof team)[number]): boolean => healthOfAgent(agent.state, gdrs) === 0;
    const killedCount = team.filter(isDead).length;
    const survivorExhaustion = missionExhaustion(killedCount, team.length, agentParameters);
    for (const agent of team) {
      recordParticipation(agent.state, 'Mission', mission.id);
      if (isDead(agent)) {
        // AGENT, Service record: the Turn that this Advance turn ends.
        terminateAgent(agent.state, 'Killed', turn);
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
    // MISSION, Resolving one Mission, step 4: EQUIP, Mission equipment.
    const equipment = settleMissionEquipment({
      world,
      gdrs,
      outcome: report.outcome,
      team: team.map((agent, place) => {
        const { start, final } = must(report.combatants[place], 'Agent');
        return { agent: agent.state, killed: killed.includes(agent.id), start, final };
      }),
      enemies: siteEnemies.map((enemy, place) => ({
        enemy: enemy.id,
        weapon: enemy.state.weapon,
        explosives: must(report.combatants[team.length + place], 'Enemy').final.explosives,
      })),
      random,
    });
    // MISSION, Resolving one Mission, and AGENT, Mission growth: every survivor, Won or Lost, gains by how many Missions they
    // had survived before this one, which stands in their Participation history already.
    const growth: GrowthRecord[] = team
      .filter((agent) => agent.state.status !== 'Killed')
      .map((agent) =>
        growAgent(
          agent,
          pointsOfNextMission(gdrs.attributeParameters, missionsSurvived(agent.state) - 1),
          gdrs,
        ),
      );
    mission.state.currentTeam = [];

    const operationLevel = originOperationLevel(site.constants.origin, gdrs.factionOperationLevels);
    const fullAmounts = consequencesOf(result, archetype, operationLevel);
    // MISSION, Loss scaling: a Lost Response Mission applies its on_ignored_or_lost scaled by its Loss severity, read
    // from each Enemy as the Tactical combat left them.
    const severity =
      result === 'Lost' && archetype.kind === 'response'
        ? lossSeverity(
            siteEnemies.map((enemy, place) => {
              const { final, mostHealthHundredths } = must(
                report.combatants[team.length + place],
                `Enemy ${enemy.id}`,
              );
              return {
                level: enemy.state.level,
                healthHundredths: final.healthHundredths,
                mostHealthHundredths,
                ableToFight: final.condition === 'ableToFight',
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
        gdrs,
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
      gdrs,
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
      recoverAgent(agent.state, rates, mostHealthOfAgent(agent.state, gdrs));
      const kindAfter: string | undefined = agent.state.assignment?.kind;
      if (
        agent.state.healthLostHundredths !== healthLost ||
        agent.state.exactExhaustionHundredths !== exactExhaustion ||
        kind === 'Recovery'
      ) {
        recovery.push({
          agent: agent.id,
          healthAfterHundredths: healthOfAgent(agent.state, gdrs),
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
    tacticalCombats: missionReports.map((item) =>
      must(tacticalCombats.get(item.mission), 'Tactical combat report'),
    ),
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
        const combat = must(report.tacticalCombats[index], 'Tactical combat report');
        return {
          mission: mission.mission,
          missionSite: mission.missionSite,
          missionSiteArchetype: mission.missionSiteArchetype,
          kind: mission.kind,
          result: mission.result,
          combatOutcome: combat.outcome,
          combatTime: combat.time,
          killed: mission.killed,
          wounded: mission.toRecovery,
          unharmed: mission.toStandby,
          combatants: combat.combatants.map((combatant) => ({
            id: combatant.id,
            side: combatant.side,
            averageLevel: combatant.averageLevel,
            startHealthHundredths: combatant.start.healthHundredths,
            endHealthHundredths: combatant.final.healthHundredths,
            condition: combatant.final.condition,
          })),
          ratingsStart: { ...combat.ratingsStart },
          ratingsEnd: { ...combat.ratingsEnd },
          consequence: { ...mission.consequence },
          equipment: mission.equipment,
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
