/**
 * BASICAI: the values the Basic Autopilot AI derives again on every Player action from Player-visible information,
 * i.e. the Threat, the Next rungs, the Strike goal and the Strike team, and the Leads worth investigating.
 */
import {
  oddsOfStrength,
  oddsRulesOf,
  oddsStrengthOf,
  strengthForOdds,
  type AgentView,
  type CurrentLiveWorldStateView,
  type CurrentRetiredWorldStateView,
  type GameDataView,
  type LeadView,
  type OddsRules,
  type RatedPerson,
} from '../../engine/player-api.ts';
import {
  armorOf,
  byAgentOrder,
  byDeployedFirst,
  planEquipment,
  planExplosives,
  type EquipmentPlan,
  type ExplosivesPlan,
} from './equipping.ts';
import { kitOn, memberOf } from './members.ts';
import { agentsNeeded, requiredOddsPct, type BasicAiThresholds } from './tuning.ts';

/** What a team needs against some Enemies, how many they are, and how many Agents may go against them. */
interface Opposition {
  /** ODDS, Odds strength: how much of it gives a team the Least odds there. */
  readonly strength: number;
  readonly enemies: number;
  /** MISSION, Glossary, Team limit. */
  readonly teamLimit: number;
  /** The MissionSiteArchetype they stand at. */
  readonly archetype: string;
}

/**
 * BASICAI, Glossary, Threat: the strongest MissionSiteArchetype of kind `response` serving the Threat level, i.e. the
 * Faction operation level `levelsAhead` above the highest one served by the Response Mission sites created in the last
 * Threat window Turns, or above the lowest while there is none, and the highest when no level is that far above.
 */
function threat(
  live: CurrentLiveWorldStateView,
  retired: CurrentRetiredWorldStateView,
  data: GameDataView,
  t: BasicAiThresholds,
): Opposition | null {
  const responses = data.missionSiteArchetypes.filter((item) => item.kind === 'response');
  const levels = [
    ...new Set(responses.flatMap((item) => (item.operationLevel === null ? [] : [item.operationLevel]))),
  ].sort((a, b) => a - b);
  if (levels.length === 0) {
    return null;
  }
  const seen = [...retired.missionSites, ...live.missionSites]
    .filter((site) => site.kind === 'Response' && site.turnCreated >= live.turn - t.threatWindowTurns)
    .flatMap((site) => (site.operationLevel === null ? [] : [site.operationLevel.level]));
  const from =
    seen.length === 0
      ? 0
      : Math.max(
          0,
          levels.findLastIndex((level) => level <= Math.max(...seen)),
        );
  const level = levels[Math.min(levels.length - 1, from + t.threatLevelsAhead)];
  return (
    responses
      .filter((item) => item.operationLevel === level)
      .map((item) => opposition(item, data, t))
      .sort((a, b) => b.strength - a.strength || a.archetype.localeCompare(b.archetype))[0] ?? null
  );
}

const opposition = (
  archetype: GameDataView['missionSiteArchetypes'][number],
  data: GameDataView,
  { leastOddsPct }: Pick<BasicAiThresholds, 'leastOddsPct'>,
): Opposition => ({
  strength: strengthForOdds(archetype.id, leastOddsPct / 100, oddsRulesOf(data)),
  enemies: archetype.enemies.reduce((sum, entry) => sum + entry.count, 0),
  teamLimit: archetype.teamLimit,
  archetype: archetype.id,
});

/**
 * The MissionSiteArchetypes of kind `initiative` at which a Mission against each Faction is Won, by Faction ID; BASICAI,
 * Glossary, Next rung: a Won Response Mission counts for no rung.
 */
function wonAgainst(retired: CurrentRetiredWorldStateView): Map<string, Set<string>> {
  const siteOf = new Map(retired.missionSites.map((site) => [site.id, site]));
  const won = new Map<string, Set<string>>();
  for (const mission of retired.missions) {
    const site = siteOf.get(mission.missionSite);
    if (mission.lifecycle === 'Won' && site !== undefined && site.kind === 'Initiative') {
      const set = won.get(site.targetFaction) ?? new Set<string>();
      set.add(site.archetype);
      won.set(site.targetFaction, set);
    }
  }
  return won;
}

/**
 * BASICAI, Glossary, Next rung of each Faction that is not Eliminated: the weakest MissionSiteArchetype of kind
 * `initiative` that is stronger than every one at which a Mission against that Faction is Won, i.e. the one that needs the
 * least strength of a team among those that need more. A Faction that has Won every rung has none.
 */
export function nextRungs(
  live: CurrentLiveWorldStateView,
  data: GameDataView,
  won: ReadonlyMap<string, ReadonlySet<string>>,
  t: Pick<BasicAiThresholds, 'leastOddsPct'>,
): Map<string, Opposition> {
  const ladder = data.missionSiteArchetypes
    .filter((item) => item.kind === 'initiative')
    .map((item) => opposition(item, data, t))
    .sort((a, b) => a.strength - b.strength);
  const rungs = new Map<string, Opposition>();
  for (const faction of live.factions) {
    if (faction.eliminated) {
      continue;
    }
    const next = ladder[ladder.findLastIndex(({ archetype }) => won.get(faction.id)?.has(archetype)) + 1];
    if (next !== undefined) {
      rungs.set(faction.id, next);
    }
  }
  return rungs;
}

/** An Eligible Agent, rested and in the kit of the Equipping plan, and their Rested strength. */
export interface Eligible {
  readonly agent: AgentView;
  readonly member: RatedPerson;
  readonly strength: number;
}

/** ODDS, Odds strength: that of a team is the sum of those of its members. */
export const teamStrength = (members: readonly { readonly strength: number }[]): number =>
  members.reduce((sum, { strength }) => sum + strength, 0);

/** ECON, Agency income: what an Agent brings on Contracting in a Turn, in money. */
const earningsOf = (
  { averageLevel, workCapacity }: AgentView,
  { economy, agentArchetype }: GameDataView,
): number =>
  (((economy['contractingIncomePerAgent'] ?? 0) +
    ((economy['contractingIncomePerLevel'] ?? 0) * (averageLevel - agentArchetype.level)) / 100) *
    workCapacity) /
  100;

/**
 * BASICAI, Glossary, Money outlook: the money that the Agency would have after `turns` Turns if those of `kept` stayed
 * away from Contracting, while everybody else who can work filled its places once an Investigation has its team. Whoever
 * is on Recovery, or too exhausted to start work, brings nothing.
 */
export function moneyOutlook(
  { agency, agents }: CurrentLiveWorldStateView,
  data: GameDataView,
  { researchTeamSize }: Pick<BasicAiThresholds, 'researchTeamSize'>,
  kept: ReadonlySet<string>,
  turns: number,
): number {
  const working = agents.filter(({ id, assignment }) => assignment?.kind === 'Contracting' && !kept.has(id));
  const researchers = agents.filter(({ assignment }) => assignment?.kind === 'Investigation').length;
  const free = agents
    .filter(
      ({ id, assignment, canTakeOrders, fitForWork }) =>
        (assignment?.kind === 'Standby' || assignment?.kind === 'Training') &&
        canTakeOrders &&
        fitForWork &&
        !kept.has(id),
    )
    .sort((a, b) => b.averageLevel - a.averageLevel)
    .slice(Math.max(0, researchTeamSize - researchers));
  const income = [...working, ...free]
    .slice(0, agency.contractingCap)
    .reduce((sum, agent) => sum + earningsOf(agent, data), agency.funding);
  return agency.money + turns * (income - agency.projectedUpkeep);
}

/**
 * BASICAI, Roles: whom to dismiss because the money does not last although everybody works who can: the weakest Agents in
 * base who are not `needed`, as few as make it last.
 */
export function toDismiss(
  live: CurrentLiveWorldStateView,
  data: GameDataView,
  t: BasicAiThresholds,
  needed: ReadonlySet<string>,
): AgentView[] {
  const outlook = moneyOutlook(live, data, t, new Set(), t.moneyOutlookTurns);
  const savedByEach = t.moneyOutlookTurns * (data.economy['upkeepPerAgent'] ?? 0);
  if (outlook >= 0 || savedByEach <= 0) {
    return [];
  }
  return live.agents
    .filter(
      ({ id, canTakeOrders, assignment }) =>
        canTakeOrders &&
        (assignment?.kind === 'Standby' || assignment?.kind === 'Training') &&
        !needed.has(id),
    )
    .sort((a, b) => a.averageLevel - b.averageLevel)
    .slice(0, Math.ceil(-outlook / savedByEach));
}

/** What the Basic Autopilot AI derives from one World state. */
export interface Plan {
  /** Serving Agents in Agent order. */
  readonly order: readonly AgentView[];
  /** The Explosives that the Equipping plan has each Serving Agent carry. */
  readonly explosives: ExplosivesPlan;
  readonly storage: EquipmentPlan;
  readonly buying: EquipmentPlan;
  readonly unlimited: EquipmentPlan;
  readonly odds: OddsRules;
  readonly threat: Opposition | null;
  readonly rungs: ReadonlyMap<string, Opposition>;
  readonly won: ReadonlyMap<string, ReadonlySet<string>>;
  /** The Strike goal, as an Odds strength, the Enemies it is set by, and how many Agents may go against them. */
  readonly goal: Omit<Opposition, 'archetype'> | null;
  /** Eligible Agents in Agent order. */
  readonly eligible: readonly Eligible[];
  readonly strike: readonly AgentView[];
  /**
   * BASICAI, Glossary, Strike team size: the Agents the Strike goal asks for, at most the Transport cap and the Team
   * limit.
   */
  readonly strikeWanted: number;
  readonly strikeIds: ReadonlySet<string>;
  readonly strikeStrength: number;
  /** BASICAI, Glossary, Strength gap. */
  readonly gap: boolean;
}

/** The Agent rested, in the kit that a plan gives them. */
function plannedMember(
  agent: AgentView,
  plan: EquipmentPlan,
  explosives: ExplosivesPlan,
  live: CurrentLiveWorldStateView,
): RatedPerson {
  const kit = plan.kit.get(agent.id);
  return memberOf(
    agent,
    0,
    kit === undefined
      ? kitOn(agent)
      : {
          weapon: kit.weapon,
          armorPoints: armorOf(live.agency.equipment, kit.armor),
          explosives: explosives.get(agent.id) ?? {},
        },
  );
}

export function makePlan(
  live: CurrentLiveWorldStateView,
  retired: CurrentRetiredWorldStateView,
  data: GameDataView,
  t: BasicAiThresholds,
): Plan {
  const order = [...live.agents].sort(byAgentOrder);
  const equipment = live.agency.equipment;
  // BASICAI, Equipping: the gear goes to the Deployed Agents first, then to the others, each in Agent order.
  const kitOrder = byDeployedFirst;
  const explosives = planExplosives(order, equipment, data.explosives, t.explosivesEach, kitOrder);
  const kits = (mode: Parameters<typeof planEquipment>[2]): EquipmentPlan =>
    planEquipment(order, equipment, mode, explosives, data.oddsModel, kitOrder);
  const storage = kits('storage');
  const odds = oddsRulesOf(data);
  const found = threat(live, retired, data, t);
  const won = wonAgainst(retired);
  const rungs = nextRungs(live, data, won, t);
  const weakest = [...rungs.values()].sort((a, b) => a.strength - b.strength)[0];
  const setter = [found, weakest]
    .filter((item): item is Opposition => item !== null && item !== undefined)
    .sort((a, b) => b.strength - a.strength)[0];
  // BASICAI, Glossary, Strike team size: the Agents needed for the more numerous Enemies of the Threat and of the
  // weakest Next rung, whichever of the two sets the Strike goal, and the larger of their Team limits.
  const enemies = Math.max(found?.enemies ?? 0, weakest?.enemies ?? 0);
  const teamLimit = Math.max(found?.teamLimit ?? 0, weakest?.teamLimit ?? 0);
  const goal = setter === undefined ? null : { strength: setter.strength, enemies, teamLimit };
  const eligible = order
    .filter((agent) => agent.assignment?.kind !== 'Investigation')
    .map((agent): Eligible => {
      const member = plannedMember(agent, storage, explosives, live);
      return { agent, member, strength: oddsStrengthOf(member, odds) };
    });
  // BASICAI, Glossary, Strike team: the first Eligible Agents, as few as reach the Strike goal, at most as many as may
  // go together, by the Transport cap and the Team limit; the Strike team size is that many, or as many as may go when
  // even they fall short. The Strike team is never more than the Roster size less the Contracting cap and one
  // Investigation team, so that the Agency keeps its income.
  const places = Math.min(live.agency.transportCap, goal?.teamLimit ?? Infinity);
  const most = Math.min(places, eligible.length);
  const needed = goal === null ? 1 : agentsNeeded(goal.enemies, t.enemiesPerAgent);
  let wanted = places;
  let sum = 0;
  for (const [index, item] of eligible.slice(0, most).entries()) {
    sum += item.strength;
    if (goal !== null && index + 1 >= needed && sum >= goal.strength) {
      wanted = index + 1;
      break;
    }
  }
  const room = Math.max(0, live.agency.servingAgents - live.agency.contractingCap - t.researchTeamSize);
  const size = affordedSize(live, data, t, eligible, Math.min(wanted, most, room));
  const strike = eligible.slice(0, size).map((item) => item.agent);
  const strikeStrength = teamStrength(eligible.slice(0, size));
  return {
    order,
    explosives,
    storage,
    buying: kits('buying'),
    unlimited: kits('unlimited'),
    odds,
    threat: found,
    rungs,
    won,
    goal,
    eligible,
    strike,
    strikeWanted: wanted,
    strikeIds: new Set(strike.map((agent) => agent.id)),
    strikeStrength,
    gap: goal !== null && (strikeStrength < goal.strength || size < needed),
  };
}

/**
 * BASICAI, Glossary, Strike team: how many of the first Eligible Agents the Agency can afford to keep from Contracting, at
 * most `most`: so many that its money lasts, or that it lasts as long as it can at all. Nobody is let go who would not
 * find a place on Contracting.
 */
function affordedSize(
  live: CurrentLiveWorldStateView,
  data: GameDataView,
  t: BasicAiThresholds,
  eligible: readonly Eligible[],
  most: number,
): number {
  const outlook = (size: number): number =>
    moneyOutlook(
      live,
      data,
      t,
      new Set(eligible.slice(0, size).map(({ agent }) => agent.id)),
      t.moneyOutlookTurns,
    );
  if (outlook(most) >= 0) {
    return most;
  }
  const enough = Math.min(0, outlook(0));
  // The more of them stay in base, the less money is left.
  let [low, high] = [0, most];
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (outlook(middle) >= enough) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
}

/**
 * BASICAI, Choosing Leads: whether the Strike team, rested and with everyone who may go, by the Transport cap and the
 * Team limit, would be a Winning team for the Enemies of a MissionSiteArchetype.
 */
function strikeCanWin(
  plan: Plan,
  live: CurrentLiveWorldStateView,
  retired: CurrentRetiredWorldStateView,
  data: GameDataView,
  t: BasicAiThresholds,
  archetypeId: string,
): boolean {
  const archetype = data.missionSiteArchetypes.find((item) => item.id === archetypeId);
  if (archetype === undefined) {
    return false;
  }
  const team = plan.eligible.slice(0, Math.min(live.agency.transportCap, archetype.teamLimit));
  const enemies = archetype.enemies.reduce((sum, entry) => sum + entry.count, 0);
  if (team.length < agentsNeeded(enemies, t.enemiesPerAgent)) {
    return false;
  }
  const required = requiredOddsPct(
    t,
    [...retired.missionSites, ...live.missionSites],
    retired.missions,
    archetypeId,
  );
  return 100 * oddsOfStrength(archetypeId, teamStrength(team), plan.odds) >= required;
}

/**
 * BASICAI, Choosing Leads: the Leads that qualify for a new Investigation now, in the order they are tried: those that
 * create no Mission site, then the Next rungs, then the farms.
 */
export function leadsToInvestigate(
  plan: Plan,
  live: CurrentLiveWorldStateView,
  retired: CurrentRetiredWorldStateView,
  data: GameDataView,
  t: BasicAiThresholds,
): LeadView[] {
  const open = retired.leads
    .map((lead, index) => ({ lead, index }))
    .filter(({ lead }) => lead.canBeInvestigatedNow && lead.activeInvestigation === null);
  const level = (lead: LeadView) => lead.initiativeOperationLevel ?? Infinity;
  const rank = (lead: LeadView) =>
    lead.winsCampaign ? 0 : lead.unlocksContracting ? 1 : lead.eliminatesFaction ? 2 : 3;
  const plain = open
    .filter(({ lead }) => lead.createsMissionSite === null)
    .sort((a, b) => rank(a.lead) - rank(b.lead) || level(a.lead) - level(b.lead) || a.index - b.index)
    .map(({ lead }) => lead);
  // One Mission site at a time: no other Lead that creates one while one is investigated or an Initiative one is Active.
  const leadOf = new Map(retired.leads.map((lead) => [lead.id, lead]));
  const busy =
    live.investigations.some(
      (investigation) => (leadOf.get(investigation.lead)?.createsMissionSite ?? null) !== null,
    ) || live.missionSites.some((site) => site.kind === 'Initiative' && site.lifecycle === 'Active');
  if (busy) {
    return plain;
  }
  const siteLeads = open
    .map(({ lead, index }) => ({
      lead,
      index,
      faction: lead.faction ?? '',
      site: lead.createsMissionSite ?? '',
    }))
    .filter(
      ({ faction, site }) =>
        site !== '' && faction !== '' && strikeCanWin(plan, live, retired, data, t, site),
    );
  const rungs = siteLeads
    .filter(({ faction, site }) => plan.rungs.get(faction)?.archetype === site)
    .sort((a, b) => level(a.lead) - level(b.lead) || a.index - b.index)
    .map(({ lead }) => lead);
  const farms = siteLeads
    .filter(({ faction, site }) => plan.won.get(faction)?.has(site) === true)
    .sort((a, b) => level(b.lead) - level(a.lead) || a.index - b.index)
    .map(({ lead }) => lead);
  const farming = rungs.length === 0 || live.panicHundredths >= t.farmingPanicPct * 100;
  return [...plain, ...rungs, ...(farming ? farms : [])];
}
