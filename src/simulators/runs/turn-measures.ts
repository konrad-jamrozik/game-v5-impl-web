/**
 * ASIM, Summary of a Launch: what is read of a Campaign after each of its Turns beside its History, so that the summary
 * of a Launch tells how the Autopilot AI played and how ready the Agency was: the strength of the Strike team against
 * its goal, what became of each Mission site, and the Ready rating of each Response Mission site as it appeared. The
 * Autopilot AI plans with `makePlan`, and so does this. Nothing here reads a browser.
 */
import { makePlan, type BasicAiThresholds } from '../../ai/index.ts';
import type {
  AgentView,
  CurrentLiveWorldStateView,
  CurrentRetiredWorldStateView,
  GameDataView,
  MissionSiteView,
  PlayerApi,
} from '../../engine/index.ts';
import type { Readiness, SettledSite, TurnMeasures } from './run.ts';
import { ratingOf } from './run-stats.ts';

const meanOf = (agents: readonly AgentView[], of: (agent: AgentView) => number): number =>
  agents.length === 0 ? 0 : agents.reduce((sum, agent) => sum + of(agent), 0) / agents.length;

const tenths = (value: number): number => Math.round(value * 10) / 10;

const strongestFirst = (a: AgentView, b: AgentView): number => (b.combatRating ?? 0) - (a.combatRating ?? 0);

/** Reads one Campaign, Turn by Turn. */
export class TurnReader {
  private readonly player: PlayerApi;
  private readonly data: GameDataView;
  private readonly thresholds: BasicAiThresholds;
  /** The Ready rating of each Response Mission site that has appeared, by its identifier. */
  private readonly ready = new Map<string, Readiness>();
  /** The Mission sites that were told as settled. */
  private readonly told = new Set<string>();

  constructor(player: PlayerApi, data: GameDataView, thresholds: BasicAiThresholds) {
    this.player = player;
    this.data = data;
    this.thresholds = thresholds;
  }

  /** What is measured of the Turn that has just ended, but for how many Player actions it had. */
  measure(
    live: CurrentLiveWorldStateView,
    retired: CurrentRetiredWorldStateView,
  ): Omit<TurnMeasures, 'actions'> {
    const { agents, agency, investigations, missionSites } = live;
    for (const site of missionSites) {
      if (site.kind === 'Response' && site.lifecycle === 'Active' && !this.ready.has(site.id)) {
        this.ready.set(site.id, this.readinessFor(site, live));
      }
    }
    const { strike, strikeRating, goal, gap } = makePlan(live, retired, this.data, this.thresholds);
    const { items, fallbackWeapon, fallbackArmor } = agency.equipment;
    const isStored = items.some(({ kind, available }) => kind === 'weapon' && available > 0);
    return {
      researchHundredths: investigations.reduce(
        (sum, { projectedProgressGain }) => sum + (projectedProgressGain ?? 0),
        0,
      ),
      strikeRating: Math.round(strikeRating),
      strikeGoal: goal?.combatRating ?? 0,
      strengthGap: gap,
      strikeDamage: tenths(meanOf(strike, ({ weaponDamage }) => weaponDamage)),
      strikeArmor: tenths(meanOf(strike, ({ armorPoints }) => armorPoints)),
      unarmed: isStored ? agents.filter(({ weapon }) => weapon === fallbackWeapon).length : 0,
      armoredPct:
        agents.length === 0
          ? null
          : tenths(100 * meanOf(agents, ({ armor }) => (armor === fallbackArmor ? 0 : 1))),
    };
  }

  /** ASIM, Ready rating: the strongest Deployable Agents for whom the Transport cap and the Team limit leave room. */
  private readinessFor(site: MissionSiteView, { agents, agency }: CurrentLiveWorldStateView): Readiness {
    const deployable = agents.filter((agent) => agent.deployable);
    const room = Math.max(0, Math.min(agency.transportCap - agency.deployedAgents, site.teamLimit));
    return {
      rating: ratingOf(this.player, [...deployable].sort(strongestFirst).slice(0, room)),
      agents: deployable.length,
      needed: Math.max(1, Math.ceil(site.enemies.length / this.thresholds.enemiesPerAgent)),
    };
  }

  /** The Mission sites that are over since this was asked for last. */
  settledSince(live: CurrentLiveWorldStateView, retired: CurrentRetiredWorldStateView): SettledSite[] {
    const fresh = retired.missionSites.filter(({ id }) => !this.told.has(id));
    if (fresh.length === 0) {
      return [];
    }
    const factions = new Map(live.factions.map(({ id, name }) => [id, name]));
    const missions = new Map(retired.missions.map((mission) => [mission.id, mission]));
    return fresh.flatMap((site): SettledSite[] => {
      this.told.add(site.id);
      const mission = site.mission === null ? undefined : missions.get(site.mission);
      const result =
        site.lifecycle === 'Expired'
          ? 'Expired'
          : mission?.lifecycle === 'Deployed'
            ? null
            : mission?.lifecycle;
      // One that was Cancelled, e.g. since its Faction was Eliminated, is neither won nor lost.
      if (result === null || result === undefined) {
        return [];
      }
      return [
        {
          created: site.turnCreated,
          archetype: site.archetype,
          name: site.name,
          kind: site.kind,
          faction: factions.get(site.targetFaction) ?? site.targetFaction,
          level: site.operationLevel?.level ?? site.initiativeOperationLevel,
          rating: site.creationCombatRating,
          result,
          deployed: mission?.turnDeployed ?? null,
          panicHundredths:
            result === 'Won'
              ? -site.rewards.panicReductionHundredths
              : site.penalties.panicIncreaseHundredths,
          ready: this.ready.get(site.id) ?? null,
        },
      ];
    });
  }
}
