/**
 * The invariants every World state satisfies, as the specifications state them; see ENG, World state
 * integrity. A violation is an engine defect and is never repaired into different gameplay.
 */
import { findNonWholeNumber } from '../../kernel/index.ts';
import type { GdrCatalog } from '../../gdr/index.ts';
import {
  reachesActualRequiredProgress,
  requiredProgressRange,
} from '../mechanics/investigations/investigations.ts';
import { ATTRIBUTES } from '../mechanics/tactical-combat/attributes.ts';
import { healthOfAgent, mostHealthOfAgent, personOfEnemy } from '../mechanics/agents/agents.ts';
import { explosivesCarried } from '../mechanics/equipment/equipment.ts';
import { isServing, type CampaignState } from './types.ts';

export function checkInvariants(state: CampaignState, gdrs: GdrCatalog): string[] {
  const problems: string[] = [];
  const fail = (message: string) => problems.push(message);
  const world = state.world.current;

  // NUMBERS, Whole-number quantities.
  const fraction = findNonWholeNumber(state);
  if (fraction !== null) {
    fail(`NUMBERS: ${fraction} is not a whole number`);
  }

  // DOM, Campaign instance identity scope: Instance IDs are unique across all seven Types.
  const ids = new Set<string>([world.agency.id]);
  const collections: Readonly<Record<string, { readonly id: string }>>[] = [
    world.agents,
    world.factions,
    world.investigations,
    world.missionSites,
    world.missions,
    world.enemies,
  ];
  for (const collection of collections) {
    for (const [key, instance] of Object.entries(collection)) {
      if (key !== instance.id || ids.has(instance.id)) {
        fail(`DOM: Instance ID ${instance.id} is not unique`);
      }
      ids.add(instance.id);
    }
  }

  // ECON, Agency properties; ENDING, Panic and Campaign ending state; TURN, Turn number.
  if (world.agency.archetype !== gdrs.agencyArchetype.id) {
    fail('ECON: the Agency has no AgencyArchetype');
  }
  if (world.ending === null && world.agency.state.money < 0) {
    fail('ECON: money is below 0 in a Campaign that has no Campaign ending');
  }
  if (world.agency.state.funding < 0) {
    fail('ECON: funding is below 0');
  }
  for (const upgrade of gdrs.upgrades) {
    if ((world.agency.state.acquisitions[upgrade.id] ?? -1) < 0) {
      fail(`ECON: acquisitions of ${upgrade.id} are missing or negative`);
    }
  }
  if (typeof world.agency.state.contractingUnlocked !== 'boolean') {
    fail('ECON: Contracting unlocked is missing');
  }
  if (world.turn < 1) {
    fail('TURN: the turn number is below 1');
  }
  // ENDING, Panic and Campaign ending state: Panic is a Decimal quantity from 0 to 100, in hundredths.
  if (
    !Number.isSafeInteger(world.panicHundredths) ||
    world.panicHundredths < 0 ||
    world.panicHundredths > 10_000
  ) {
    fail('ENDING: Panic is outside 0 to 100');
  }
  const ended = world.ending !== null;
  if (ended !== world.endingReasons.length > 0 || ended !== (world.endingTurn !== null)) {
    fail('ENDING: the Campaign ending, Ending reasons, and Ending turn do not agree');
  }
  if (world.ending === 'Victory' && world.endingReasons.join() !== 'CampaignObjectiveAchieved') {
    fail('ENDING: Victory has an Ending reason other than Campaign objective achieved');
  }
  if (
    world.ending === 'Defeat' &&
    (new Set(world.endingReasons).size !== world.endingReasons.length ||
      world.endingReasons.some((reason) => reason === 'CampaignObjectiveAchieved'))
  ) {
    fail('ENDING: Defeat has an invalid Ending reason');
  }

  // AGENT, Agent status, the ranges of their values, and Orders.
  for (const agent of Object.values(world.agents)) {
    const s = agent.state;
    const where = `AGENT ${agent.id}`;
    if (agent.archetype !== gdrs.agentArchetype.id || agent.constants.agency !== world.agency.id) {
      fail(`${where}: Archetype or Agency does not resolve`);
    }
    if (!gdrs.weapons.has(s.weapon) || !gdrs.armors.has(s.armor)) {
      fail(`${where}: Weapon or Armor does not resolve`);
    }
    // EQUIP, Equipping Agents: whole numbers of at least 1 of known Explosives, no more than an Agent carries.
    if (
      Object.entries(s.explosives).some(
        ([id, count]) =>
          !Number.isInteger(count) || count < 1 || !gdrs.explosives.some((explosive) => explosive.id === id),
      ) ||
      explosivesCarried(s) > gdrs.equipment.explosivesPerAgent
    ) {
      fail(`${where}: the Explosives are not ones that an Agent can carry`);
    }
    // ATTR, Attribute points: of each of the twelve Attributes, a whole number of at least 0.
    if (
      Object.keys(s.attributePoints).length !== ATTRIBUTES.length ||
      ATTRIBUTES.some((attribute) => !((s.attributePoints[attribute] ?? -1) >= 0))
    ) {
      fail(`${where}: Attribute points are missing or negative`);
    }
    if (s.healthLostHundredths < 0 || s.healthLostHundredths > mostHealthOfAgent(s, gdrs)) {
      fail(`${where}: the Health lost is outside its range`);
    }
    if (isServing(s) && s.assignment?.kind !== 'Recovery' && s.healthLostHundredths !== 0) {
      fail(`${where}: Serving and not on Recovery with Health lost`);
    }
    if (s.exactExhaustionHundredths < 0) {
      fail(`${where}: exhaustion is outside its range`);
    }
    if (isServing(s) !== (s.assignment !== null)) {
      fail(`${where}: Current assignment is not present exactly when the Agent is Serving`);
    }
    if ((s.status === 'Recovering') !== (s.assignment?.kind === 'Recovery' && s.status !== 'InTransit')) {
      fail(`${where}: Recovering does not agree with a Recovery assignment that is not In transit`);
    }
    if ((s.status === 'Killed') !== (healthOfAgent(s, gdrs) === 0)) {
      fail(`${where}: the Health does not agree with the Agent status`);
    }
    // AGENT, Agent properties: Turn terminated is present exactly when Terminated, Killed by exactly when Killed.
    if (isServing(s) !== (s.turnTerminated === null)) {
      fail(`${where}: Turn terminated is not present exactly when the Agent is Terminated`);
    }
    if (s.turnTerminated !== null && s.turnTerminated < agent.constants.turnHired) {
      fail(`${where}: Turn terminated is before Turn hired`);
    }
    if ((s.status === 'Killed') !== (s.killedBy !== null)) {
      fail(`${where}: Killed by is not present exactly when the Agent is Killed`);
    }
    if (s.enemiesKilled < 0) {
      fail(`${where}: Enemies killed is negative`);
    }

    if (s.assignment?.kind === 'Deployed') {
      const mission = world.missions[s.assignment.mission];
      if (
        s.status !== 'AtAssignment' ||
        mission?.state.lifecycle !== 'Deployed' ||
        !mission.state.currentTeam.includes(agent.id)
      ) {
        fail(`${where}: Deployed without a Deployed Mission whose Current team contains them`);
      }
    }
    if (s.assignment?.kind === 'Investigation') {
      const investigation = world.investigations[s.assignment.investigation];
      if (
        investigation?.state.lifecycle !== 'Active' ||
        !investigation.state.currentTeam.includes(agent.id)
      ) {
        fail(`${where}: on an Investigation that is not Active or whose Current team lacks them`);
      }
    }
  }

  // INVSTG, Investigation properties.
  const activeLeads = new Set<string>();
  for (const investigation of Object.values(world.investigations)) {
    const where = `INVSTG ${investigation.id}`;
    const lead = gdrs.leads.find((item) => item.id === investigation.constants.lead);
    const active = investigation.state.lifecycle === 'Active';
    if (lead === undefined || investigation.archetype !== gdrs.investigationArchetype.id) {
      fail(`${where}: Lead or Archetype does not resolve`);
      continue;
    }
    if (active !== investigation.state.currentTeam.length > 0) {
      fail(`${where}: the Current team is non-empty exactly when Active`);
    }
    const actual = investigation.constants.actualRequiredProgress;
    if (active && reachesActualRequiredProgress(investigation.state.progress, actual)) {
      fail(`${where}: Active with Investigation progress at or above its Actual required progress × 100`);
    }
    const range = requiredProgressRange(lead.requiredProgress, gdrs.investigationParameters);
    if (actual < range.min || actual > range.max) {
      fail(`${where}: Actual required progress outside the Required progress range of ${lead.id}`);
    }
    if (investigation.state.lifecycle === 'Completed' && !investigation.state.assessed) {
      fail(`${where}: Completed but not Assessed`);
    }
    if (investigation.state.progress < 0) {
      fail(`${where}: negative Investigation progress`);
    }
    if (active && activeLeads.has(lead.id)) {
      fail(`${where}: a second Active Investigation of ${lead.id}`);
    }
    if (active) {
      activeLeads.add(lead.id);
    }
    for (const member of investigation.state.currentTeam) {
      const assignment = world.agents[member]?.state.assignment;
      if (assignment?.kind !== 'Investigation' || assignment.investigation !== investigation.id) {
        fail(`${where}: Current team member ${member} has another Current assignment`);
      }
    }
  }

  // MISSION, Mission site properties and Mission properties.
  const missionsBySite = new Map<string, number>();
  for (const mission of Object.values(world.missions)) {
    const where = `MISSION ${mission.id}`;
    const site = world.missionSites[mission.constants.missionSite];
    missionsBySite.set(
      mission.constants.missionSite,
      (missionsBySite.get(mission.constants.missionSite) ?? 0) + 1,
    );
    const siteHasMission = site?.state.lifecycle === 'Deployed' || site?.state.lifecycle === 'Concluded';
    if (!siteHasMission || mission.archetype !== gdrs.missionArchetype.id) {
      fail(`${where}: its Mission site is not Deployed or Concluded, or its Archetype does not resolve`);
    }
    const deployed = mission.state.lifecycle === 'Deployed';
    const sameTeam =
      mission.state.currentTeam.length === mission.constants.teamSent.length &&
      mission.state.currentTeam.every((id, index) => id === mission.constants.teamSent[index]);
    if (
      deployed ? !sameTeam || mission.constants.teamSent.length === 0 : mission.state.currentTeam.length > 0
    ) {
      fail(`${where}: the Current team equals the Team sent exactly when Deployed`);
    }
    for (const member of mission.state.currentTeam) {
      const assignment = world.agents[member]?.state.assignment;
      if (assignment?.kind !== 'Deployed' || assignment.mission !== mission.id) {
        fail(`${where}: Current team member ${member} is not Deployed on it`);
      }
    }
  }
  for (const site of Object.values(world.missionSites)) {
    const where = `MISSION site ${site.id}`;
    const archetype = gdrs.missionSiteArchetypes.find((item) => item.id === site.archetype);
    if (archetype === undefined || world.factions[site.constants.targetFaction] === undefined) {
      fail(`${where}: Archetype or target Faction does not resolve`);
      continue;
    }
    if ((archetype.kind === 'initiative') !== (site.constants.kind === 'Initiative')) {
      fail(`${where}: its kind differs from its MissionSiteArchetype`);
    }
    const origin = site.constants.origin;
    const originResolves =
      origin.kind === 'Investigation'
        ? site.constants.kind === 'Initiative' && world.investigations[origin.investigation] !== undefined
        : site.constants.kind === 'Response' &&
          world.factions[origin.initiatingFaction] !== undefined &&
          gdrs.factionOperationLevels.some((level) => level.id === origin.operationLevel) &&
          (origin.kind === 'FactionOperation' ||
            gdrs.scheduledMissionSites.some((scheduled) => scheduled.id === origin.scheduledMissionSite));
    if (!originResolves) {
      fail(`${where}: its origin does not resolve or does not match its kind`);
    }
    const expired = site.state.lifecycle === 'Expired';
    const turns = site.state.turnsUntilExpiration;
    if (expired ? turns !== 0 : turns < 1 || turns > archetype.expiresInTurns) {
      fail(`${where}: Turns until expiration is 0 exactly when Expired`);
    }
    const missions = missionsBySite.get(site.id) ?? 0;
    const hasMission = site.state.lifecycle === 'Deployed' || site.state.lifecycle === 'Concluded';
    if (missions !== (hasMission ? 1 : 0)) {
      fail(`${where}: a Mission references it exactly when it is Deployed or Concluded, and at most one`);
    }
    const expected = archetype.enemies.flatMap(([enemyArchetype, count]) =>
      new Array<string>(count).fill(enemyArchetype),
    );
    const actual = site.state.enemies.map((id) => world.enemies[id]);
    if (
      actual.length !== expected.length ||
      actual.some(
        (enemy, index) =>
          enemy === undefined ||
          enemy.archetype !== expected[index] ||
          enemy.constants.missionSite !== site.id,
      )
    ) {
      fail(`${where}: its Enemies do not match its MissionSiteArchetype`);
    }
  }

  // COMBAT, Enemies.
  for (const enemy of Object.values(world.enemies)) {
    const s = enemy.state;
    if (
      !world.missionSites[enemy.constants.missionSite]?.state.enemies.includes(enemy.id) ||
      !gdrs.enemyArchetypes.has(enemy.archetype) ||
      !gdrs.weapons.has(s.weapon) ||
      !gdrs.armors.has(s.armor) ||
      s.level < 0 ||
      s.healthLostHundredths < 0 ||
      personOfEnemy(enemy, gdrs).healthHundredths < 0 ||
      s.exactExhaustionHundredths < 0
    ) {
      fail(`MISSION ${enemy.id}: a value is outside its range or a reference does not resolve`);
    }
  }

  // FACTION, Faction State; DOM, Initial Campaign state.
  for (const archetype of gdrs.factionArchetypes) {
    if (Object.values(world.factions).filter((faction) => faction.archetype === archetype.id).length !== 1) {
      fail(`FACTION: not exactly one Faction for the FactionArchetype ${archetype.id}`);
    }
  }
  for (const faction of Object.values(world.factions)) {
    const where = `FACTION ${faction.id}`;
    if (!gdrs.factionArchetypes.some((archetype) => archetype.id === faction.archetype)) {
      fail(`${where}: its FactionArchetype is not supplied by the Game build`);
    }
    if (faction.state.eliminatedTurn !== null && faction.state.eliminatedTurn < 1) {
      fail(`${where}: Eliminated turn is below 1`);
    }
    const level = gdrs.factionActivityLevels.get(faction.state.activityLevel);
    if (level === undefined) {
      fail(`${where}: its Faction activity level does not resolve`);
      continue;
    }
    if (faction.state.eliminated !== (faction.state.eliminatedTurn !== null)) {
      fail(`${where}: Eliminated turn is present exactly when Eliminated`);
    }
    if ((faction.state.turnsUntilNextLevel === null) !== (level.next === null)) {
      fail(`${where}: Turns until the next level is absent exactly at a final level`);
    }
    if (
      !faction.state.eliminated &&
      ((faction.state.turnsUntilNextOperation ?? 1) < 1 || (faction.state.turnsUntilNextLevel ?? 1) < 1)
    ) {
      fail(`${where}: a countdown is below 1`);
    }
    // FACTION, Faction State: for a Faction that is not Eliminated, Turns until the next operation is absent exactly
    // at a level without operations.
    if (
      !faction.state.eliminated &&
      (faction.state.turnsUntilNextOperation === null) !== (level.operationEveryTurns === null)
    ) {
      fail(`${where}: Turns until the next operation is absent exactly at a level without operations`);
    }
  }

  return problems;
}
