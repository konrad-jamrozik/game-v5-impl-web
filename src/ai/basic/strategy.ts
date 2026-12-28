/**
 * BASICAI: the values the Basic Autopilot AI derives again on every Player action from Player-visible information,
 * i.e. the Threat, the Next rungs, the Strike goal and the Strike team, and the Leads worth investigating.
 */
import type {
  AgentView,
  CurrentLiveWorldStateView,
  CurrentRetiredWorldStateView,
  GameDataView,
  LeadView,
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
import {
  kitOn,
  memberOf,
  ratingOf,
  ratingParameters,
  type RatedMember,
  type RatingParameters,
} from './rating.ts';
import {
  agentsNeeded,
  meetsRequiredShare,
  requiredRatingSharePct,
  type BasicAiThresholds,
} from './tuning.ts';

/** The Combat rating of some Enemies, how many they are, and how many Agents may go against them. */
export interface Opposition {
  readonly combatRating: number;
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
export function threat(
  live: CurrentLiveWorldStateView,
  retired: CurrentRetiredWorldStateView,
  data: GameDataView,
  windowTurns: number,
  levelsAhead: number,
): Opposition | null {
  const responses = data.missionSiteArchetypes.filter((item) => item.kind === 'response');
  const levels = [
    ...new Set(responses.flatMap((item) => (item.operationLevel === null ? [] : [item.operationLevel]))),
  ].sort((a, b) => a - b);
  if (levels.length === 0) {
    return null;
  }
  const seen = [...retired.missionSites, ...live.missionSites]
    .filter((site) => site.kind === 'Response' && site.turnCreated >= live.turn - windowTurns)
    .flatMap((site) => (site.operationLevel === null ? [] : [site.operationLevel.level]));
  const from =
    seen.length === 0
      ? 0
      : Math.max(
          0,
          levels.findLastIndex((level) => level <= Math.max(...seen)),
        );
  const level = levels[Math.min(levels.length - 1, from + levelsAhead)];
  const strongest = responses
    .filter((item) => item.operationLevel === level)
    .sort((a, b) => b.enemiesCombatRating - a.enemiesCombatRating || a.id.localeCompare(b.id))[0];
  return strongest === undefined ? null : opposition(strongest);
}

const opposition = (archetype: GameDataView['missionSiteArchetypes'][number]): Opposition => ({
  combatRating: archetype.enemiesCombatRating,
  enemies: archetype.enemies.reduce((sum, entry) => sum + entry.count, 0),
  teamLimit: archetype.teamLimit,
  archetype: archetype.id,
});

/**
 * The MissionSiteArchetypes of kind `initiative` at which a Mission against each Faction is Won, by Faction ID; BASICAI,
 * Glossary, Next rung: a Won Response Mission counts for no rung.
 */
export function wonAgainst(retired: CurrentRetiredWorldStateView): Map<string, Set<string>> {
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
 * BASICAI, Glossary, Next rung of each Faction that is not Eliminated: the MissionSiteArchetype of kind `initiative`
 * with the weakest Combat rating of its Enemies that is stronger than every one at which a Mission against that
 * Faction is Won. A Faction that has Won every rung has none.
 */
export function nextRungs(
  live: CurrentLiveWorldStateView,
  data: GameDataView,
  won: ReadonlyMap<string, ReadonlySet<string>>,
): Map<string, Opposition> {
  const ratingOfArchetype = new Map(
    data.missionSiteArchetypes.map((item) => [item.id, item.enemiesCombatRating]),
  );
  const ladder = data.missionSiteArchetypes
    .filter((item) => item.kind === 'initiative')
    .sort((a, b) => a.enemiesCombatRating - b.enemiesCombatRating);
  const rungs = new Map<string, Opposition>();
  for (const faction of live.factions) {
    if (faction.eliminated) {
      continue;
    }
    const top = Math.max(
      -1,
      ...[...(won.get(faction.id) ?? [])].map((id) => ratingOfArchetype.get(id) ?? -1),
    );
    const next = ladder.find((item) => item.enemiesCombatRating > top);
    if (next !== undefined) {
      rungs.set(faction.id, opposition(next));
    }
  }
  return rungs;
}

/** An Eligible Agent, rested and in the kit of the Equipping plan, and their Rested rating. */
export interface Eligible {
  readonly agent: AgentView;
  readonly member: RatedMember;
  readonly rating: number;
}

/** The Combat rating of a team: the sum of those of its members. */
export const teamRating = (members: readonly { readonly rating: number }[]): number =>
  members.reduce((sum, { rating }) => sum + rating, 0);

/** What the Basic Autopilot AI derives from one World state. */
export interface Plan {
  /** Serving Agents in Agent order. */
  readonly order: readonly AgentView[];
  /** The Explosives that the Equipping plan has each Serving Agent carry. */
  readonly explosives: ExplosivesPlan;
  readonly storage: EquipmentPlan;
  readonly buying: EquipmentPlan;
  readonly unlimited: EquipmentPlan;
  readonly rating: RatingParameters;
  readonly threat: Opposition | null;
  readonly rungs: ReadonlyMap<string, Opposition>;
  readonly won: ReadonlyMap<string, ReadonlySet<string>>;
  /** The Strike goal, as a Combat rating, the Enemies it is set by, and how many Agents may go against them. */
  readonly goal: {
    readonly combatRating: number;
    readonly enemies: number;
    readonly teamLimit: number;
  } | null;
  /** Eligible Agents in Agent order. */
  readonly eligible: readonly Eligible[];
  readonly strike: readonly AgentView[];
  /**
   * BASICAI, Glossary, Strike team size: the Agents the Strike goal asks for, at most the Transport cap and the Team
   * limit.
   */
  readonly strikeWanted: number;
  readonly strikeIds: ReadonlySet<string>;
  readonly strikeRating: number;
  /** BASICAI, Glossary, Strength gap. */
  readonly gap: boolean;
}

/** The Agent rested, in the kit that a plan gives them. */
function plannedMember(
  agent: AgentView,
  plan: EquipmentPlan,
  explosives: ExplosivesPlan,
  live: CurrentLiveWorldStateView,
): RatedMember {
  const kit = plan.kit.get(agent.id);
  return memberOf(
    agent,
    0,
    kit === undefined
      ? kitOn(agent)
      : {
          weapon: kit.weapon,
          armor: armorOf(live.agency.equipment, kit.armor),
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
  const storage = planEquipment(order, equipment, 'storage', explosives, kitOrder);
  const rating = ratingParameters(data);
  const found = threat(live, retired, data, t.threatWindowTurns, t.threatLevelsAhead);
  const won = wonAgainst(retired);
  const rungs = nextRungs(live, data, won);
  const weakest = [...rungs.values()].sort((a, b) => a.combatRating - b.combatRating)[0];
  const setter = [found, weakest]
    .filter((item): item is Opposition => item !== null && item !== undefined)
    .sort((a, b) => b.combatRating - a.combatRating)[0];
  // BASICAI, Glossary, Strike team size: the Agents needed for the more numerous Enemies of the Threat and of the
  // weakest Next rung, whichever of the two sets the Strike goal's Combat rating, and the larger of their Team limits.
  const enemies = Math.max(found?.enemies ?? 0, weakest?.enemies ?? 0);
  const teamLimit = Math.max(found?.teamLimit ?? 0, weakest?.teamLimit ?? 0);
  const goal =
    setter === undefined
      ? null
      : { combatRating: Math.ceil((setter.combatRating * t.combatMarginPct) / 100), enemies, teamLimit };
  const eligible = order
    .filter((agent) => agent.assignment?.kind !== 'Investigation')
    .map((agent): Eligible => {
      const member = plannedMember(agent, storage, explosives, live);
      return { agent, member, rating: ratingOf(member, rating) };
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
    sum += item.rating;
    if (goal !== null && index + 1 >= needed && sum >= goal.combatRating) {
      wanted = index + 1;
      break;
    }
  }
  const room = Math.max(0, live.agency.servingAgents - live.agency.contractingCap - t.researchTeamSize);
  const size = Math.min(wanted, most, room);
  const strike = eligible.slice(0, size).map((item) => item.agent);
  const strikeRating = teamRating(eligible.slice(0, size));
  return {
    order,
    explosives,
    storage,
    buying: planEquipment(order, equipment, 'buying', explosives, kitOrder),
    unlimited: planEquipment(order, equipment, 'unlimited', explosives, kitOrder),
    rating,
    threat: found,
    rungs,
    won,
    goal,
    eligible,
    strike,
    strikeWanted: wanted,
    strikeIds: new Set(strike.map((agent) => agent.id)),
    strikeRating,
    gap: goal !== null && (strikeRating < goal.combatRating || size < needed),
  };
}

/**
 * BASICAI, Choosing Leads: whether the Strike team, as its Rested rating stands with everyone who may go, by the
 * Transport cap and the Team limit, would be a Winning team for the Enemies of a MissionSiteArchetype.
 */
export function strikeCanWin(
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
  const required = requiredRatingSharePct(
    t,
    [...retired.missionSites, ...live.missionSites],
    retired.missions,
    archetypeId,
  );
  return meetsRequiredShare(teamRating(team), archetype.enemiesCombatRating, required);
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
