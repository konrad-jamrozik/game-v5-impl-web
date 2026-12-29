/**
 * TURN, Prologue: campaign creation that continues from the initial Campaign state. The engine takes Player actions and
 * advances Turns, each as a player could, through the same two functions every Player action goes through, and hands
 * the Campaign over at the start of the Turn it reached. It arranges its luck to reach what it must. The Investigations'
 * Required progress outcomes take their least value, inside its own random source and never through a random outcome
 * override. The Tactical combats of its Missions are not fought: each ends as the Prologue decided when it deployed the
 * team. So the History shows only Player actions, and no override is left pending.
 *
 * The Prologue plays by a fixed policy that reads only the World state and the Game build, so equal Campaign seeds give
 * equal Prologues. Every Turn it gives the issued Weapon to every Agent on Standby who has only the Fallback Weapon; it
 * keeps Agents on Training, on Contracting once it is unlocked, and on Investigations of the available Leads in Game
 * build order; it buys the cheapest Upgrade once the money allows, then hires one Agent a Turn until STAFF serve; it has
 * Agents in Training wear the cheapest Weapon other than the issued one, the cheapest Unlocked Armor, and the Fallback
 * Weapon, keeps those Items and the issued Weapon in Storage, and tops up the Ammo of the issued Weapon; and it deploys
 * Agents to the Active Mission sites.
 *
 * Its first Mission is that of a lone Agent, who is Killed. One Agent of a team that wins is wounded, until two Agents
 * are. Every other team wins unharmed, while fewer than enough Missions are Won, no Agent has reached a high enough
 * Rank, or the Armor is not worn, and on every Response Mission site; the Initiative Mission sites it no longer needs
 * Expire. Once everything else that TURN, Prologue guarantees has built up, it tires two Agents out through the deaths
 * of their comrades: each survivor is deployed with one other Agent, who is Killed, to an Initiative Mission site. The
 * survivor retreats, badly wounded, while no Mission has Retreated, and is otherwise the Incapacitated one of a Wiped
 * team. The first comes home with an exhaustion above collapse_exhaustion, and the second, while that of the first
 * still is, with one above exhaustion_work_limit. A survivor above collapse_exhaustion recovers down to above
 * exhaustion_work_limit, so another such sacrifice follows whenever one of the two, or the Retreated Mission, is
 * missing.
 *
 * It stops at the start of the first Turn, from FIRST_TURN on, whose World state holds everything that TURN, Prologue
 * guarantees.
 */
import { byInstanceId, EngineDefect, must } from '../../kernel/index.ts';
import type { ArmorGdr, GdrCatalog, UpgradeGdr, WeaponGdr } from '../../gdr/index.ts';
import {
  averageLevelOf,
  exhaustionOf,
  isBaseAssignment,
  isFitForWork,
  personOfAgent,
  personOfEnemy,
} from '../mechanics/agents/agents.ts';
import type { CombatantResult, TacticalCombatResult } from '../mechanics/tactical-combat/combat-result.ts';
import { TIME_UNIT } from '../mechanics/tactical-combat/shots.ts';
import type { TacticalCondition } from '../mechanics/tactical-combat/tactical-state.ts';
import { agencyCaps } from '../mechanics/economy/economy.ts';
import {
  buyCost,
  fallbacks,
  isItem,
  magazineOf,
  storageCount,
  unlockedEquipment,
} from '../mechanics/equipment/equipment.ts';
import { activeInvestigationOf, currentContractingCap, leadAvailability } from '../mechanics/leads/leads.ts';
import type { MissionFight } from '../mechanics/missions/mission-fight.ts';
import { isDeployableAgent, missionExhaustion } from '../mechanics/missions/missions.ts';
import { advanceTurnOf, applyActionTo } from '../play.ts';
import type { Random } from '../random.ts';
import { isRejection } from '../result.ts';
import {
  isServing,
  type Agent,
  type CampaignState,
  type CombatOutcome,
  type CurrentWorldState,
  type MissionSite,
} from '../state/types.ts';

/** The earliest Turn at whose start the Prologue hands the Campaign over, so that the Turn series have a history. */
const FIRST_TURN = 20;
/** The Turn at whose start a Prologue that has not reached its guarantees is a defect. */
const LAST_TURN = 120;
/** The Agents the Prologue hires on its first Turn, so that every kind of work has hands. */
const HIRES = 4;
/** The Serving Agents it hires up to, one a Turn, once it has bought an Upgrade. */
const STAFF = 16;
/** The Agents it keeps on Training. */
const TRAINING = 3;
/** The most Agents it keeps on Contracting. */
const CONTRACTING = 3;
/** The most Active Investigations it keeps, and the size of each Investigation's team. */
const INVESTIGATIONS = 2;
const INVESTIGATION_TEAM = 2;
/** The least team of a Mission in which an Agent is wounded, and of every other Mission that is Won. */
const WOUND_TEAM = 2;
const WIN_TEAM = 3;
/** The most Enemies for each Agent of a team that wins, so that no few Agents beat a crowd. */
const ENEMIES_PER_AGENT = 3;
/** The Turns of upkeep the Prologue keeps in money after it buys an Upgrade, an Agent, or an Item. */
const RESERVE_TURNS = 2;
/**
 * How far above exhaustion_work_limit a tired Agent's exhaustion is, so that it is still above that limit at the start
 * of the next Turn, after one exhaustion recovery.
 */
const TIRED_MARGIN = 5;
/** The exhaustion that a Tactical combat costs an Agent for whom it goes well, and the most that it costs a survivor. */
const EXERTION = 8;
const MOST_EXERTION = 45;
/** How long an arranged Tactical combat takes for each Combatant of it, in Time Units. */
const TIME_PER_COMBATANT = 30;

/** TURN, Prologue: the least numbers of what a Campaign handed over after a Prologue holds. */
const AT_LEAST = {
  serving: 12,
  ranks: 3,
  weapons: 3,
  armors: 2,
  wounded: 2,
  finalSites: 15,
  won: 8,
  lost: 3,
  expired: 3,
} as const;

/** How one Agent comes out of an arranged Tactical combat. */
interface Fate {
  readonly condition: TacticalCondition;
  /** What is left of their Health at the most, in percent of the most of it. */
  readonly healthPct: number;
  /** The exhaustion that the Tactical combat costs them. */
  readonly exertion: number;
}

const UNHURT: Fate = { condition: 'ableToFight', healthPct: 100, exertion: EXERTION };
const WOUNDED: Fate = { condition: 'ableToFight', healthPct: 55, exertion: 2 * EXERTION };
const KILLED: Fate = { condition: 'dead', healthPct: 0, exertion: 0 };

/** The Combat outcome a sacrifice ends with: both are Lost. */
type SacrificeOutcome = Exclude<CombatOutcome, 'Won'>;

/** The survivor of a sacrifice: still on their feet when the team retreats, and Incapacitated when it is Wiped. */
const survivorOf = (outcome: SacrificeOutcome, exertion: number): Fate =>
  outcome === 'Retreated'
    ? { condition: 'ableToFight', healthPct: 35, exertion }
    : { condition: 'incapacitated', healthPct: 8, exertion };

/** How the Tactical combat of one Mission is arranged to end. */
interface Arrangement {
  readonly outcome: CombatOutcome;
  /** How it ends for each Agent, by Instance ID, for whom it is not `UNHURT`. */
  readonly fates: Readonly<Record<string, Fate>>;
}

/**
 * MISSION, Mission resolution: the Result of a Tactical combat that ends as it is arranged to. In one that is Won, the
 * Agents take turns in killing every Enemy; in any other, no Enemy is hurt. The first Enemy does all the harm there is.
 * Nobody uses a round or an Explosive.
 */
function arrangedResult(
  { team, enemies, rounds }: MissionFight,
  { outcome, fates }: Arrangement,
  gdrs: GdrCatalog,
): TacticalCombatResult {
  const won = outcome === 'Won';
  const armorPoints = (armor: string): number => must(gdrs.armors.get(armor), `Armor ${armor}`).armor;
  const opponents = enemies.map((enemy) => personOfEnemy(enemy, gdrs));
  const agents = team.map((agent, place): CombatantResult => {
    const person = personOfAgent(agent.state, gdrs);
    const { condition, healthPct, exertion } = fates[agent.id] ?? UNHURT;
    const healthHundredths = Math.min(
      person.healthHundredths,
      Math.floor((person.mostHealthHundredths * healthPct) / 100),
    );
    const damageTakenHundredths = person.healthHundredths - healthHundredths;
    return {
      healthHundredths,
      armorPoints: damageTakenHundredths > 0 ? 0 : armorPoints(person.armor),
      exhaustionHundredths: person.exactExhaustionHundredths + 100 * exertion,
      condition,
      unconscious: false,
      killedBy: condition === 'dead' ? { side: 'enemies', place: 0 } : null,
      damageDealtHundredths: won
        ? opponents
            .filter((_, index) => index % team.length === place)
            .reduce((sum, opponent) => sum + opponent.healthHundredths, 0)
        : 0,
      damageTakenHundredths,
      rounds: rounds[place] ?? null,
      explosives: agent.state.explosives,
    };
  });
  const harm = agents.reduce((sum, agent) => sum + agent.damageTakenHundredths, 0);
  return {
    outcome,
    time: TIME_PER_COMBATANT * TIME_UNIT * (team.length + enemies.length),
    agents,
    enemies: enemies.map((enemy, place): CombatantResult => {
      const person = must(opponents[place], 'An Enemy');
      return {
        healthHundredths: won ? 0 : person.healthHundredths,
        armorPoints: won ? 0 : armorPoints(person.armor),
        exhaustionHundredths: person.exactExhaustionHundredths + 100 * EXERTION,
        condition: won ? 'dead' : 'ableToFight',
        unconscious: false,
        killedBy: won ? { side: 'agents', place: place % team.length } : null,
        damageDealtHundredths: place === 0 ? harm : 0,
        damageTakenHundredths: won ? person.healthHundredths : 0,
        rounds: null,
        explosives: must(gdrs.enemyArchetypes.get(enemy.archetype), `EnemyArchetype ${enemy.archetype}`)
          .explosives,
      };
    }),
  };
}

const REQUIRED_PROGRESS = 'investigation.requiredProgress.';

/** The random source of the Prologue: the Campaign seed, except that every Required progress outcome takes its least value. */
const luckOf = (seeded: Random): Random => ({
  ...seeded,
  uniform: (outcome, lo, hi) =>
    outcome.startsWith(REQUIRED_PROGRESS) ? lo : seeded.uniform(outcome, lo, hi),
});

/** The Serving Agents of the World state, in Instance ID order. */
function servingAgents(world: CurrentWorldState): Agent[] {
  return Object.values(world.agents)
    .filter((agent) => isServing(agent.state))
    .sort(byInstanceId);
}

/** GUI, Ranks: the Rank that the Average level of an Agent reaches, by identifier; the GDRs list the highest first. */
function rankOf(agent: Agent, gdrs: GdrCatalog): string | null {
  const level = averageLevelOf(agent.state, gdrs);
  return gdrs.ranks.find((rank) => level >= rank.minLevel)?.id ?? null;
}

/** The number of Lost Missions in the History, by their Combat outcome. */
function lostOutcomes(state: CampaignState): Map<string, number> {
  const counts = new Map<string, number>();
  for (const entry of state.world.history.historyEntries) {
    for (const mission of entry.report.missions) {
      if (mission.result === 'Lost') {
        counts.set(mission.combatOutcome, (counts.get(mission.combatOutcome) ?? 0) + 1);
      }
    }
  }
  return counts;
}

/**
 * The guarantees of TURN, Prologue that Turns of play build up, each a check of the World state, by name. The tired
 * Agents, the third Weapon, the Lost Missions, and the count of Mission sites in a final state are left out: the
 * Prologue's last Missions bring them about.
 */
function buildUp(state: CampaignState, gdrs: GdrCatalog): Record<string, boolean> {
  const world = state.world.current;
  const agents = Object.values(world.agents);
  const serving = servingAgents(world);
  const sites = Object.values(world.missionSites);
  const storage = Object.entries(world.agency.state.storage).filter(([, count]) => count > 0);
  return {
    'no Campaign ending': world.ending === null,
    'a Killed Agent': agents.some((agent) => agent.state.status === 'Killed'),
    'a Recovering Agent': agents.some((agent) => agent.state.status === 'Recovering'),
    'an Agent in Training': agents.some((agent) => agent.state.assignment?.kind === 'Training'),
    'an Agent on an Active Investigation': agents.some((agent) => {
      const assignment = agent.state.assignment;
      return (
        assignment?.kind === 'Investigation' &&
        world.investigations[assignment.investigation]?.state.lifecycle === 'Active'
      );
    }),
    'a Completed Investigation': Object.values(world.investigations).some(
      (item) => item.state.lifecycle === 'Completed',
    ),
    'a bought Upgrade': Object.values(world.agency.state.acquisitions).some((count) => count > 0),
    'Serving Agents': serving.length >= AT_LEAST.serving,
    Ranks: new Set(serving.map((agent) => rankOf(agent, gdrs))).size >= AT_LEAST.ranks,
    'Armors worn': new Set(serving.map((agent) => agent.state.armor)).size >= AT_LEAST.armors,
    'wounded Agents':
      serving.filter((agent) => agent.state.healthLostHundredths > 0).length >= AT_LEAST.wounded,
    'Weapons of two kinds in Storage': storage.filter(([id]) => gdrs.weapons.has(id)).length >= 2,
    'an Armor in Storage': storage.some(([id]) => gdrs.armors.has(id)),
    'Ammo in Storage': storage.some(([id]) => gdrs.ammoTypes.has(id)),
    'an Active Mission site': sites.some((site) => site.state.lifecycle === 'Active'),
    'Won Missions':
      Object.values(world.missions).filter((mission) => mission.state.lifecycle === 'Won').length >=
      AT_LEAST.won,
    'Expired Mission sites':
      sites.filter((site) => site.state.lifecycle === 'Expired').length >= AT_LEAST.expired,
  };
}

/**
 * TURN, Prologue: the guarantees a Campaign handed over after a Prologue holds, each a check of the World state, by
 * name. The tired Agents are three: one whose exhaustion is above exhaustion_work_start_max and at most
 * exhaustion_work_limit, one above that and at most collapse_exhaustion, and one above that.
 */
function guarantees(state: CampaignState, gdrs: GdrCatalog): Record<string, boolean> {
  const world = state.world.current;
  const serving = servingAgents(world);
  const lost = lostOutcomes(state);
  const { exhaustionWorkStartMax, exhaustionWorkLimit } = gdrs.agentParameters;
  const { collapseExhaustion } = gdrs.tacticalStrainParameters;
  const exhaustion = serving.map((agent) => exhaustionOf(agent.state));
  return {
    ...buildUp(state, gdrs),
    'Weapons worn': new Set(serving.map((agent) => agent.state.weapon)).size >= AT_LEAST.weapons,
    'an Agent above exhaustion_work_start_max': exhaustion.some(
      (value) => value > exhaustionWorkStartMax && value <= exhaustionWorkLimit,
    ),
    'an Agent above exhaustion_work_limit': exhaustion.some(
      (value) => value > exhaustionWorkLimit && value <= collapseExhaustion,
    ),
    'an Agent above collapse_exhaustion': exhaustion.some((value) => value > collapseExhaustion),
    'Mission sites in a final state':
      Object.values(world.missionSites).filter(
        (site) => site.state.lifecycle !== 'Active' && site.state.lifecycle !== 'Deployed',
      ).length >= AT_LEAST.finalSites,
    'Lost Missions': [...lost.values()].reduce((sum, n) => sum + n, 0) >= AT_LEAST.lost,
    'a Retreated Mission': (lost.get('Retreated') ?? 0) > 0,
    'a Wiped Mission': (lost.get('Wiped') ?? 0) > 0,
  };
}

/** The names of the guarantees of TURN, Prologue that the World state does not hold. */
function unmet(state: CampaignState, gdrs: GdrCatalog): string[] {
  return Object.entries(guarantees(state, gdrs))
    .filter(([, holds]) => !holds)
    .map(([name]) => name);
}

/** One Turn of the Prologue's Player actions, then its Advance turn. */
class PrologueTurn {
  state: CampaignState;
  private readonly gdrs: GdrCatalog;
  /** How the Tactical combat at each Mission site to which the Turn deployed a team ends, by Instance ID. */
  private readonly arrangements = new Map<string, Arrangement>();

  constructor(state: CampaignState, gdrs: GdrCatalog) {
    this.state = state;
    this.gdrs = gdrs;
  }

  private get world(): CurrentWorldState {
    return this.state.world.current;
  }

  /** Takes one Player action; returns whether it was accepted. */
  private act(name: string, args: unknown): boolean {
    const next = applyActionTo(this.state, { surface: 'player', name, args }, this.gdrs, luckOf);
    if (isRejection(next)) {
      return false;
    }
    this.state = next;
    return true;
  }

  private agents(): Agent[] {
    return Object.values(this.world.agents).sort(byInstanceId);
  }

  /** The Agents At assignment on Standby, in Instance ID order. */
  private inBase(): Agent[] {
    return this.agents().filter(
      (agent) => agent.state.status === 'AtAssignment' && agent.state.assignment?.kind === 'Standby',
    );
  }

  /** The Agents At assignment on Standby that are Fit to start work, in Instance ID order. */
  private onStandby(): Agent[] {
    return this.inBase().filter((agent) => isFitForWork(agent.state, this.gdrs.agentParameters));
  }

  /** Those of them who can go on a Mission, the best first, so that a few Agents reach a high Rank. */
  private ready(): Agent[] {
    return this.onStandby()
      .filter((agent) => isDeployableAgent(agent.state, this.gdrs))
      .sort(
        (a, b) =>
          averageLevelOf(b.state, this.gdrs) - averageLevelOf(a.state, this.gdrs) || byInstanceId(a, b),
      );
  }

  /** The Agents that wear only what the Agency issues or the fallbacks, so that a lost Mission costs no other Item. */
  private plain(agents: readonly Agent[]): Agent[] {
    const { weapon, armor } = fallbacks(this.gdrs);
    const weapons = [weapon.id, this.gdrs.agentArchetype.weapon];
    const armors = [armor.id, this.gdrs.agentArchetype.armor];
    return agents.filter(
      (agent) => weapons.includes(agent.state.weapon) && armors.includes(agent.state.armor),
    );
  }

  private count(kind: string): number {
    return this.agents().filter((agent) => agent.state.assignment?.kind === kind).length;
  }

  /** The money the Prologue keeps for upkeep before it spends any. */
  private reserve(): number {
    return RESERVE_TURNS * servingAgents(this.world).length * this.gdrs.economy.upkeepPerAgent;
  }

  private affords(cost: number): boolean {
    return this.world.agency.state.money >= cost + this.reserve();
  }

  private upgraded(): boolean {
    return Object.values(this.world.agency.state.acquisitions).some((count) => count > 0);
  }

  /** Orders Agents from Standby to a simple Assignment until `wanted` Agents have it. */
  private fill(assignment: 'Training' | 'Contracting', wanted: number): void {
    const missing = wanted - this.count(assignment);
    const picked = this.onStandby().slice(-Math.max(0, missing));
    if (missing > 0 && picked.length > 0) {
      this.act('assignAgents', { agents: picked.map((agent) => agent.id), assignment });
    }
  }

  private activeInvestigations(): number {
    return Object.values(this.world.investigations).filter((item) => item.state.lifecycle === 'Active')
      .length;
  }

  /** Starts Investigations of the available Leads, in Game build order, until `wanted` are Active. */
  private investigate(wanted: number): void {
    for (const lead of this.gdrs.leads) {
      if (this.activeInvestigations() >= wanted) {
        return;
      }
      const team = this.onStandby().slice(0, INVESTIGATION_TEAM);
      if (team.length === 0) {
        return;
      }
      if (
        leadAvailability(lead, this.world, this.gdrs.missionSiteArchetypes).available &&
        activeInvestigationOf(lead.id, this.world.investigations) === null
      ) {
        this.act('startInvestigation', { lead: lead.id, agents: team.map((agent) => agent.id) });
      }
    }
  }

  /** Deploys a team to a Mission site, whose Tactical combat then ends as `arrangement` says. */
  private deploy(site: MissionSite, team: readonly Agent[], arrangement: Arrangement): boolean {
    const deployed = this.act('deployAgents', {
      missionSite: site.id,
      agents: team.map((agent) => agent.id),
    });
    if (deployed) {
      this.arrangements.set(site.id, arrangement);
    }
    return deployed;
  }

  /** The best of the Agents who can go to a Mission site that they win, at least `least`; none when they are too few. */
  private winners(site: MissionSite, least: number): readonly Agent[] {
    const wanted = Math.max(least, Math.ceil(site.state.enemies.length / ENEMIES_PER_AGENT));
    const team = this.ready().slice(0, wanted);
    return team.length * ENEMIES_PER_AGENT < site.state.enemies.length ? [] : team;
  }

  /** The number of Serving Agents whose exhaustion is above `low` and at most `high`. */
  private tired(low: number, high: number): number {
    return servingAgents(this.world).filter((agent) => {
      const exhaustion = exhaustionOf(agent.state);
      return exhaustion > low && exhaustion <= high;
    }).length;
  }

  /**
   * Tires an Agent out through the death of a comrade: deploys a survivor with one Agent who is Killed, so that the
   * survivor comes home with an exhaustion above `low` and at most `high`, as near to `high` as a Tactical combat can
   * bring it. The survivors are tried among the Agents in base from the most tired, and whoever is Killed is of the
   * Agents on Standby with the lowest Average level; both wear no Item but the issued ones, since a Wiped team loses
   * its Items.
   */
  private sacrifice(site: MissionSite, low: number, high: number, outcome: SacrificeOutcome): boolean {
    const survivors = this.plain(this.agents())
      .filter(
        (agent) => isBaseAssignment(agent.state.assignment) && isDeployableAgent(agent.state, this.gdrs),
      )
      .sort(
        (a, b) => b.state.exactExhaustionHundredths - a.state.exactExhaustionHundredths || byInstanceId(a, b),
      );
    const doomed = this.plain(this.ready()).reverse();
    const onTop = missionExhaustion(1, 2, this.gdrs.agentParameters);
    for (const survivor of survivors) {
      const comrade = doomed.find((agent) => agent.id !== survivor.id);
      const before = exhaustionOf(survivor.state) + onTop;
      const exertion = Math.min(MOST_EXERTION, high - before);
      if (
        comrade !== undefined &&
        exertion >= EXERTION &&
        before + exertion > low &&
        this.deploy(site, [survivor, comrade], {
          outcome,
          fates: { [survivor.id]: survivorOf(outcome, exertion), [comrade.id]: KILLED },
        })
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * Deploys Agents to the Active Mission sites, with the end of each Tactical combat arranged: the death of a lone
   * Agent, then the wounds, then, once the build-up is done, the sacrifices on Initiative Mission sites, and otherwise
   * wins while they are needed.
   */
  private deployAll(): void {
    const { exhaustionWorkLimit } = this.gdrs.agentParameters;
    const { collapseExhaustion } = this.gdrs.tacticalStrainParameters;
    const serving = servingAgents(this.world);
    let killed = this.agents().some((agent) => agent.state.status === 'Killed');
    let wounded = serving.filter((agent) => agent.state.healthLostHundredths > 0).length;
    const holds = buildUp(this.state, this.gdrs);
    const builtUp = Object.values(holds).every(Boolean);
    // The tired Agents: one above exhaustion_work_limit who stays so for a Turn more, and one above
    // collapse_exhaustion.
    let limit = this.tired(exhaustionWorkLimit + TIRED_MARGIN, collapseExhaustion) > 0;
    let collapse = this.tired(collapseExhaustion, Infinity) > 0;
    let retreated = (lostOutcomes(this.state).get('Retreated') ?? 0) > 0;
    let won = Object.values(this.world.missions).filter(
      (mission) => mission.state.lifecycle === 'Won',
    ).length;
    const sites = Object.values(this.world.missionSites)
      .filter((site) => site.state.lifecycle === 'Active')
      .sort(byInstanceId);
    for (const site of sites) {
      const initiative = site.constants.kind === 'Initiative';
      if (!killed) {
        const agent = this.plain(this.ready())[0];
        if (
          agent !== undefined &&
          this.deploy(site, [agent], { outcome: 'Wiped', fates: { [agent.id]: KILLED } })
        ) {
          killed = true;
          continue;
        }
      }
      if (wounded < AT_LEAST.wounded) {
        const team = this.winners(site, WOUND_TEAM);
        const victim = team.at(-1);
        if (
          victim !== undefined &&
          this.deploy(site, team, { outcome: 'Won', fates: { [victim.id]: WOUNDED } })
        ) {
          wounded += 1;
          won += 1;
          continue;
        }
      }
      if (builtUp && initiative) {
        const outcome: SacrificeOutcome = retreated ? 'Wiped' : 'Retreated';
        if (
          collapse &&
          !limit &&
          this.sacrifice(site, exhaustionWorkLimit + TIRED_MARGIN, collapseExhaustion, outcome)
        ) {
          limit = true;
          retreated = true;
          continue;
        }
        if (
          (!collapse || !limit || !retreated) &&
          this.sacrifice(site, collapseExhaustion + TIRED_MARGIN, Infinity, outcome)
        ) {
          collapse = true;
          retreated = true;
          continue;
        }
      }
      // An Initiative Mission site that is no longer needed is left to Expire; a Response Mission site never is.
      const needed = won < AT_LEAST.won || holds['Armors worn'] !== true || holds['Ranks'] !== true;
      if (!initiative || needed) {
        const team = this.winners(site, WIN_TEAM);
        if (team.length > 0 && this.deploy(site, team, { outcome: 'Won', fates: {} })) {
          won += 1;
        }
      }
    }
  }

  /** Buys the cheapest Upgrade, the first of them in Game build order, once the money leaves a reserve of upkeep. */
  private buyUpgrade(): void {
    if (this.upgraded()) {
      return;
    }
    const cheapest = this.gdrs.upgrades.reduce<UpgradeGdr | null>(
      (best, upgrade) => (best === null || upgrade.price < best.price ? upgrade : best),
      null,
    );
    if (cheapest !== null && this.affords(cheapest.price)) {
      this.act('purchaseUpgrade', { upgrade: cheapest.id });
    }
  }

  /** Hires one Agent a Turn once an Upgrade is bought, until STAFF Agents serve, within the Agent cap. */
  private hire(): void {
    const acquisitions = this.world.agency.state.acquisitions;
    const cap = agencyCaps(this.gdrs.economy, this.gdrs.upgrades, acquisitions).agentCap;
    if (
      this.upgraded() &&
      servingAgents(this.world).length < Math.min(STAFF, cap) &&
      this.affords(this.gdrs.economy.hireCost)
    ) {
      this.act('hireAgents', { count: 1 });
    }
  }

  /** The cheapest Unlocked Item among `items` other than `except`, the first of them in Game build order. */
  private cheapest<T extends WeaponGdr | ArmorGdr>(items: Iterable<T>, except: string): T | null {
    const unlocked = unlockedEquipment(this.world, this.gdrs);
    let best: T | null = null;
    for (const item of items) {
      if (
        item.id !== except &&
        isItem(item) &&
        unlocked.has(item.id) &&
        (best === null || (item.price ?? 0) < (best.price ?? 0))
      ) {
        best = item;
      }
    }
    return best;
  }

  /**
   * Gives the issued Weapon to every Agent on Standby who has only the Fallback Weapon, and buys what Storage lacks of
   * it as long as there is any money.
   */
  private arm(): void {
    const issued = this.gdrs.agentArchetype.weapon;
    const { weapon } = fallbacks(this.gdrs);
    for (const agent of this.inBase().filter((item) => item.state.weapon === weapon.id)) {
      if (storageCount(this.world, issued) === 0) {
        this.act('buyItems', { items: [{ id: issued, count: 1 }] });
      }
      this.act('equipAgent', { agent: agent.id, equipment: issued });
    }
  }

  /**
   * Keeps Weapons and Armors worn and Items in Storage, buying what is missing once the money leaves a reserve of
   * upkeep: the cheapest Weapon other than the issued one and the cheapest Armor are each worn by an Agent in Training
   * and kept in Storage, the issued Weapon is kept in Storage too, and the Fallback Weapon is worn by an Agent in
   * Training. The rounds of the issued Weapon's AmmoType are topped up to what keeps the Serving Agents from Ammo short.
   */
  private stock(): void {
    const archetype = this.gdrs.agentArchetype;
    const issued = must(this.gdrs.weapons.get(archetype.weapon), 'the issued Weapon');
    const items = [
      this.cheapest(this.gdrs.weapons.values(), issued.id),
      this.cheapest(this.gdrs.armors.values(), archetype.armor),
      issued,
      fallbacks(this.gdrs).weapon,
    ];
    for (const item of items) {
      if (item === null) {
        continue;
      }
      const serving = servingAgents(this.world);
      const worn = serving.some((agent) => agent.state.weapon === item.id || agent.state.armor === item.id);
      const wanted = (worn ? 1 : 2) - storageCount(this.world, item.id);
      if (item.price !== null && wanted > 0 && this.affords(item.price * wanted)) {
        this.act('buyItems', { items: [{ id: item.id, count: wanted }] });
      }
      const trainee = serving.find(
        (agent) =>
          agent.state.assignment?.kind === 'Training' &&
          agent.state.weapon === archetype.weapon &&
          agent.state.armor === archetype.armor,
      );
      if (!worn && trainee !== undefined && (item.price === null || storageCount(this.world, item.id) >= 2)) {
        this.act('equipAgent', { agent: trainee.id, equipment: item.id });
      }
    }
    if (issued.ammoType !== null) {
      const each = this.gdrs.equipment.ammoShortMagazinesPerAgent * magazineOf(issued.id, this.gdrs);
      const count = each * servingAgents(this.world).length - storageCount(this.world, issued.ammoType);
      const entry = { id: issued.ammoType, count };
      if (count > 0 && this.affords(buyCost([entry], this.gdrs))) {
        this.act('buyItems', { items: [entry] });
      }
    }
  }

  play(): void {
    if (this.world.turn === 1) {
      this.act('hireAgents', { count: HIRES });
    }
    this.arm();
    // An Investigation first when none is Active, so that the Missions do not take every Agent.
    this.investigate(1);
    this.buyUpgrade();
    this.hire();
    this.deployAll();
    this.investigate(INVESTIGATIONS);
    this.fill('Training', TRAINING);
    this.fill('Contracting', Math.min(CONTRACTING, currentContractingCap(this.world, this.gdrs)));
    this.stock();
    const next = advanceTurnOf(this.state, this.gdrs, {
      fought: (fight) => ({
        setupSeed: null,
        result: arrangedResult(
          fight,
          must(this.arrangements.get(fight.site.id), `The arranged end of ${fight.mission.id}`),
          this.gdrs,
        ),
        redoable: false,
      }),
      random: luckOf,
    });
    if (isRejection(next)) {
      throw new EngineDefect(`The Prologue could not advance Turn ${this.world.turn}: ${next.message}`);
    }
    this.state = next;
  }
}

/**
 * TURN, Prologue: plays the Prologue from the initial Campaign state and returns the Campaign at the start of the Turn
 * it reached, with an empty Action record and no pending random outcome override.
 */
export function playPrologue(initial: CampaignState, gdrs: GdrCatalog): CampaignState {
  let state = initial;
  for (;;) {
    const world = state.world.current;
    if (world.ending !== null) {
      throw new EngineDefect(
        `The Prologue reached a Campaign ending, ${world.ending}, in Turn ${world.turn - 1}`,
      );
    }
    const missing = unmet(state, gdrs);
    if (world.turn >= FIRST_TURN && missing.length === 0) {
      return state;
    }
    if (world.turn >= LAST_TURN) {
      throw new EngineDefect(
        `The Prologue did not reach what it guarantees by Turn ${LAST_TURN}; it lacks: ${missing.join(', ')}`,
      );
    }
    const turn = new PrologueTurn(state, gdrs);
    turn.play();
    state = turn.state;
  }
}
