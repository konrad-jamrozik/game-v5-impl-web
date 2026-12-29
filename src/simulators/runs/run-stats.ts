/**
 * ASIM, An Autopilot run while it goes on: how a Campaign that the Basic Autopilot AI plays stands at its Current Turn:
 * its Agency, the work of its Agents, its strength, and its Missions. Everything is read through queries of Player API,
 * but for the names of the Initiative Mission sites by their Initiative operation levels, and the rules by which dice
 * tell the Health of everybody, which are data of the Game build.
 */
import { makePlan, type BasicAiThresholds } from '../../ai/index.ts';
import {
  MemoryStorage,
  createEngine,
  oddsOfStrength,
  oddsRulesOf,
  oddsStrengthOf,
  type AgentView,
  type CurrentLiveWorldStateView,
  type CurrentRetiredWorldStateView,
  type GameDataView,
  type MissionSiteKind,
  type PlayerApi,
  type Result,
  type RulesVariant,
  type TacticalRules,
} from '../../engine/index.ts';
import type { RunEnding, RunGame } from './run.ts';

interface MissionCounts {
  readonly won: number;
  readonly lost: number;
  readonly expired: number;
}

/** The Initiative Mission site to win next against a Faction: one Initiative operation level above the highest Won. */
interface NextSite {
  readonly level: number;
  readonly name: string;
  /** How many Enemies its MissionSiteArchetype has. */
  readonly enemies: number;
  /** As `readyOdds` tells them; absent in a run that an earlier Game build kept. */
  readonly odds?: number;
  /** The Active Mission site of it against the Faction, which a team can be deployed to now; null where there is none. */
  readonly site: { readonly turnsUntilExpiration: number } | null;
  /** The discovered Lead of the Faction that creates it; null while no such Lead is discovered. */
  readonly lead: {
    readonly completions: number;
    readonly investigating: boolean;
    readonly available: boolean;
    readonly status: string;
  } | null;
}

export interface FactionStats {
  readonly id: string;
  readonly name: string;
  readonly eliminated: boolean;
  /** The Won Initiative Mission site against the Faction with the highest Initiative operation level. */
  readonly best: { readonly level: number | null; readonly name: string } | null;
  /** Null once the Faction is Eliminated. */
  readonly next: NextSite | null;
}

/**
 * BASICAI: the Strike team, and as Odds strengths what it has when it is rested, the Strike goal, and what a team needs
 * against the Threat and at the weakest Next rung. A run that an earlier Game build kept has none of these strengths.
 */
interface StrikeStats {
  readonly size: number;
  readonly wanted: number;
  readonly strength?: number;
  readonly goalStrength?: number;
  readonly gap: boolean;
  readonly threatStrength?: number | null;
  readonly rung: { readonly name: string; readonly strength?: number } | null;
}

export interface RunStats {
  readonly turn: number;
  readonly ending: RunEnding | null;
  readonly panicHundredths: number;
  readonly money: number;
  readonly funding: number;
  readonly projectedIncome: number;
  readonly projectedUpkeep: number;
  /** The Serving Agents. */
  readonly agents: number;
  readonly agentCap: number;
  readonly transportCap: number;
  readonly trainingCap: number;
  /** The Serving Agents by the kind of their Current assignment, those In transit included. */
  readonly assignments: Readonly<Record<string, number>>;
  /** The Deployable Agents who are Fit to start work, by the kind of their Current assignment, Standby or Training. */
  readonly restedDeployable: Readonly<Record<string, number>>;
  /** The mean Average level of the Serving Agents, e.g. 5.2. */
  readonly averageLevel: number;
  /** How often each Upgrade was acquired, by its identifier. */
  readonly upgrades: Readonly<Record<string, number>>;
  /** How many Leads were discovered, and how many of them completed; absent in a run that an earlier Game build kept. */
  readonly leads?: { readonly discovered: number; readonly completed: number };
  /** The Combat rating, as `previewDeployment` reports it, of the Deployable Agents, and how many they are. */
  readonly ratingReady: number;
  readonly ready: number;
  /** The Combat rating of every Serving Agent together with no Health lost and exhaustion 0. */
  readonly ratingFresh: number;
  readonly missions: Readonly<Record<MissionSiteKind, MissionCounts>>;
  readonly factions: readonly FactionStats[];
  /** Null while there is no Strike goal. */
  readonly strike: StrikeStats | null;
  /** The names of the AmmoTypes that are Ammo short. */
  readonly ammoShort: readonly string[];
  /** The Projected progress gain of every Active Investigation together, in progress points per Turn. */
  readonly research: number;
  /** The Agents beyond those with whom the Campaign started. */
  readonly hired: number;
  readonly killed: number;
  readonly dismissed: number;
  readonly activeInvestigations: number;
  /** The name of the Lead of each Active Investigation, with the Agents of its Current team. */
  readonly investigatedLeads: readonly { readonly name: string; readonly agents: number }[];
}

/** What the stats read of the Game build, or of a Variant of it, beside a Campaign. */
export interface StatsData {
  readonly game: GameDataView;
  readonly rules: TacticalRules;
  readonly upgrades: RunGame['upgrades'];
  readonly panicLimit: RunGame['panicLimit'];
  /** The name of each MissionSiteArchetype, how many Enemies it has, and its Team limit, by its identifier. */
  readonly archetypes: ReadonlyMap<
    string,
    { readonly name: string; readonly enemies: number; readonly teamLimit: number }
  >;
  /** The MissionSiteArchetype of each Initiative operation level. */
  readonly chain: ReadonlyMap<number, string>;
}

function value<T>(result: Result<T>): T {
  if (!result.ok) {
    throw new Error(`${result.error.code}: ${result.error.message}`);
  }
  return result.value;
}

/** Reads the Game build, or a Variant of it, from a Campaign that is made for it alone and played by nobody. */
export async function readStatsData(variant: RulesVariant | undefined): Promise<StatsData> {
  const engine = await createEngine(
    {
      storage: new MemoryStorage(),
      newId: () => 'stats',
      randomNumbers: (count) => new Array<number>(count).fill(1),
    },
    variant === undefined ? {} : { variant },
  );
  value(await engine.session.campaign.create({ seed: 'stats' }));
  value(engine.session.developer.enable());
  const levels = value(engine.developer.queries.getInitiativeOperationLevels()).missionSiteArchetypes;
  const game = value(engine.player.queries.getGameData());
  const { agency, panicLimit } = value(engine.player.queries.getCurrentLiveWorldState());
  return {
    game,
    rules: value(engine.session.combatSimulator.getTacticalCombatParameters()),
    panicLimit,
    upgrades: agency.upgrades.map(({ id, name, effect }) => ({ id, name, effect })),
    archetypes: new Map(
      game.missionSiteArchetypes.map(({ id, name, enemies, teamLimit }) => [
        id,
        { name, enemies: enemies.reduce((sum, { count }) => sum + count, 0), teamLimit },
      ]),
    ),
    chain: new Map(levels.flatMap(({ id, level }) => (level === null ? [] : [[level, id] as const]))),
  };
}

/** Whether an Agent is Deployable and also Fit to start work, i.e. ready and rested. */
const isRestedDeployable = (agent: AgentView): boolean => agent.deployable && agent.fitForWork;

/** The Combat rating of some Agents taken as one side; 0 for none. */
const ratingOf = (player: PlayerApi, agents: readonly AgentView[]): number =>
  agents.length === 0
    ? 0
    : value(
        player.queries.previewDeployment(
          null,
          agents.map(({ id }) => id),
        ),
      ).teamCombatRating;

/**
 * ASIM, Ready odds: those of the strongest Deployable Agents for whom the Transport cap and the Team limit leave room, at a
 * Mission site of one MissionSiteArchetype, from 0 to 1.
 */
export function readyOdds(
  { agents, agency }: CurrentLiveWorldStateView,
  data: GameDataView,
  { archetype, teamLimit }: { readonly archetype: string; readonly teamLimit: number },
): number {
  const rules = oddsRulesOf(data);
  const strengths = agents
    .filter(({ deployable }) => deployable)
    .map((agent) => oddsStrengthOf(agent, rules))
    .sort((a, b) => b - a)
    .slice(0, Math.max(0, Math.min(agency.transportCap - agency.deployedAgents, teamLimit)));
  return oddsOfStrength(
    archetype,
    strengths.reduce((sum, strength) => sum + strength, 0),
    rules,
  );
}

function missionsOf({ missions, missionSites }: CurrentRetiredWorldStateView) {
  const counts = {
    Response: { won: 0, lost: 0, expired: 0 },
    Initiative: { won: 0, lost: 0, expired: 0 },
  };
  const sites = new Map(missionSites.map((site) => [site.id, site]));
  const best = new Map<string, { level: number | null; name: string }>();
  for (const mission of missions) {
    if (mission.lifecycle === 'Won') {
      counts[mission.kind].won += 1;
    } else if (mission.lifecycle === 'Lost') {
      counts[mission.kind].lost += 1;
    }
    const site = sites.get(mission.missionSite);
    if (mission.kind === 'Initiative' && mission.lifecycle === 'Won' && site !== undefined) {
      const level = site.initiativeOperationLevel;
      const before = best.get(site.targetFaction);
      if (before === undefined || (level ?? -1) > (before.level ?? -1)) {
        best.set(site.targetFaction, { level, name: site.name });
      }
    }
  }
  for (const site of missionSites) {
    if (site.lifecycle === 'Expired') {
      counts[site.kind].expired += 1;
    }
  }
  return { counts, best };
}

function factionsOf(
  live: CurrentLiveWorldStateView,
  retired: CurrentRetiredWorldStateView,
  best: ReadonlyMap<string, { readonly level: number | null; readonly name: string }>,
  { archetypes, chain, game }: StatsData,
): readonly FactionStats[] {
  return live.factions.map(({ id, name, eliminated }) => {
    const won = best.get(id) ?? null;
    const top = won?.level ?? 0;
    const level = [...chain.keys()].filter((each) => each > top).sort((a, b) => a - b)[0];
    const archetype = level === undefined ? undefined : chain.get(level);
    if (eliminated || level === undefined || archetype === undefined) {
      return { id, name, eliminated, best: won, next: null };
    }
    const lead = retired.leads.find((each) => each.faction === id && each.createsMissionSite === archetype);
    const site = live.missionSites.find(
      (each) => each.archetype === archetype && each.targetFaction === id && each.lifecycle === 'Active',
    );
    const data = archetypes.get(archetype);
    return {
      id,
      name,
      eliminated,
      best: won,
      next: {
        level,
        name: data?.name ?? archetype,
        enemies: data?.enemies ?? 0,
        odds: readyOdds(live, game, { archetype, teamLimit: data?.teamLimit ?? 0 }),
        site: site === undefined ? null : { turnsUntilExpiration: site.turnsUntilExpiration },
        lead:
          lead === undefined
            ? null
            : {
                completions: lead.completionCount,
                investigating: lead.activeInvestigation !== null,
                available: lead.canBeInvestigatedNow || lead.status === 'Available',
                status: lead.status,
              },
      },
    };
  });
}

/** BASICAI: the Strike team and what it answers, by the plan of the Basic Autopilot AI itself. */
function strikeOf(
  live: CurrentLiveWorldStateView,
  retired: CurrentRetiredWorldStateView,
  { game, archetypes }: StatsData,
  thresholds: BasicAiThresholds,
): StrikeStats | null {
  const plan = makePlan(live, retired, game, thresholds);
  if (plan.goal === null) {
    return null;
  }
  const rung = [...plan.rungs.values()].sort((a, b) => a.strength - b.strength)[0];
  return {
    size: plan.strike.length,
    wanted: plan.strikeWanted,
    strength: plan.strikeStrength,
    goalStrength: plan.goal.strength,
    gap: plan.gap,
    threatStrength: plan.threat?.strength ?? null,
    rung:
      rung === undefined
        ? null
        : { name: archetypes.get(rung.archetype)?.name ?? rung.archetype, strength: rung.strength },
  };
}

const countBy = (agents: readonly AgentView[]): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const { assignment } of agents) {
    const kind = assignment?.kind ?? 'None';
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return counts;
};

/** How a Campaign stands now. `initialAgents` is with how many Agents it started. */
export function statsOf(
  player: PlayerApi,
  data: StatsData,
  thresholds: BasicAiThresholds,
  initialAgents: number,
): RunStats {
  const live = value(player.queries.getCurrentLiveWorldState());
  const retired = value(player.queries.getCurrentRetiredWorldState());
  const { agency, agents, ending, investigations } = live;
  const ratingNow = ratingOf(player, agents);
  // The sum of the Rested Combat ratings of the Agents. What the engine makes of a sum for a whole side, e.g. for its
  // size, is carried over from its rating of them as they are now.
  const sumNow = agents.reduce((sum, agent) => sum + (agent.combatRating ?? 0), 0);
  const sumRested = agents.reduce((sum, agent) => sum + (agent.restedCombatRating ?? 0), 0);
  const ready = agents.filter(({ deployable }) => deployable);
  const { counts, best } = missionsOf(retired);
  const everybody = [...agents, ...retired.agents];
  return {
    turn: live.turn,
    ending: ending === null ? null : { ending: ending.ending, reasons: ending.reasons, turn: ending.turn },
    panicHundredths: live.panicHundredths,
    money: agency.money,
    funding: agency.funding,
    projectedIncome: agency.projectedIncome,
    projectedUpkeep: agency.projectedUpkeep,
    agents: agency.servingAgents,
    agentCap: agency.agentCap,
    transportCap: agency.transportCap,
    trainingCap: agency.trainingCap,
    assignments: countBy(agents),
    restedDeployable: countBy(agents.filter(isRestedDeployable)),
    averageLevel:
      agents.length === 0
        ? 0
        : agents.reduce((sum, { averageLevel }) => sum + averageLevel, 0) / agents.length / 100,
    upgrades: Object.fromEntries(agency.upgrades.map(({ id, acquisitions }) => [id, acquisitions])),
    leads: {
      discovered: retired.leads.length,
      completed: retired.leads.filter(({ completionCount }) => completionCount > 0).length,
    },
    ratingReady: ratingOf(player, ready),
    ready: ready.length,
    ratingFresh: Math.round(sumRested * (sumNow > 0 ? ratingNow / sumNow : 1)),
    missions: counts,
    factions: factionsOf(live, retired, best, data),
    strike: strikeOf(live, retired, data, thresholds),
    ammoShort: agency.equipment.items.flatMap((item) =>
      item.kind === 'ammo' && item.ammoShort ? [item.name] : [],
    ),
    research:
      investigations.reduce((sum, { projectedProgressGain }) => sum + (projectedProgressGain ?? 0), 0) / 100,
    hired: everybody.length - initialAgents,
    killed: everybody.filter(({ agentStatus }) => agentStatus === 'Killed').length,
    dismissed: everybody.filter(({ agentStatus }) => agentStatus === 'Dismissed').length,
    activeInvestigations: investigations.length,
    investigatedLeads: investigations.map(({ leadName, currentTeam }) => ({
      name: leadName,
      agents: currentTeam.length,
    })),
  };
}
