/**
 * ESTIM: the Campaign estimator. How a Campaign goes on average, Turn after Turn: how many Agents the Agency has, how good
 * they are, what those who fight carry, and how their Combat rating compares with that of the Enemies.
 *
 * It plays nothing. Whatever the game draws by chance has its mean here, so there are parts of Agents, of Upgrades, and of
 * Missions, and nobody stands out from the others. What the Player makes of the game is assumed; see
 * `CampaignAssumptions`. All else is asked of the rules of a Campaign, so that a changed value changes the estimate, too.
 * Nothing here reads a browser.
 */
import {
  agencyCaps,
  applyPendingPanicChange,
  archetypeEnemiesCombatRating,
  contractingCap,
  contractingWork,
  levelAfter,
  pointsOfNextMission,
  requiredProgressRange,
  trainingGainProbability,
  upgradedRates,
  upkeep,
  workContribution,
  type GdrCatalog,
  type LeadGdr,
  type MissionSiteArchetypeGdr,
} from '../../engine/index.ts';
import { levelOfSite, transportFor } from './combat.ts';
import { standardStart, workerAt } from './economy.ts';
import { operationsByTurn, ratingsNotExceeded, responseSites, sitesOfOperations } from './factions.ts';
import { carriedFor, kitsBy, type Kit } from './kits.ts';
import { gainOf, victoryWay } from './leads.ts';
import { spoilsByKit } from './spoils.ts';

/** What depends on the Player and is assumed. Every share is in percent. */
export interface CampaignAssumptions {
  /** How many of the Missions on which they go are Won; the others are Lost. */
  readonly won: number;
  /**
   * Which share of the Enemies' Combat rating a team of average Agents needs to go. Any other Response Mission site
   * Expires. The best go on a Mission, so the true share is higher.
   */
  readonly margin: number;
  /** How many of all Agents go on each Mission, as far as the Transport cap and the Team limit let them. */
  readonly team: number;
  /** After how many Turns each they go on an Initiative Mission, once they have found one. */
  readonly initiativeEvery: number;
  /** How many of those who go are Killed in a Won Mission, and in a Lost one. */
  readonly killedWon: number;
  readonly killedLost: number;
  /** How many of all Agents are on Contracting and in Training, as far as the caps let them. */
  readonly contracting: number;
  readonly training: number;
  /** How many Agents investigate together. */
  readonly investigators: number;
  /** How much of the money that is left hires Agents, and how much buys equipment; the rest buys Upgrades, all alike. */
  readonly hiring: number;
  readonly equipment: number;
}

/**
 * What is assumed unless somebody says otherwise: what the Basic Autopilot AI does in its own Campaigns, in round numbers.
 * `npm run autopilot:read` tells it, e.g. how many are Killed in a Lost Mission, so they are found anew where the two differ.
 */
export const USUAL_CAMPAIGN: CampaignAssumptions = {
  won: 90,
  margin: 100,
  team: 25,
  initiativeEvery: 10,
  killedWon: 6,
  killedLost: 40,
  contracting: 40,
  training: 10,
  investigators: 2,
  hiring: 20,
  equipment: 5,
};

/** A better and a worse Player win so many more, or fewer, of a hundred Missions on which they go. */
export const WON_APART = 10;

/** What there is at the end of a Turn. */
export interface EstimatedTurn {
  readonly turn: number;
  readonly agents: number;
  /** The Average level of an Agent, in hundredths. */
  readonly level: number;
  /** The money of the Turn less the upkeep: the Funding, Contracting, the Won Missions, and the Spoils of war sold. */
  readonly income: number;
  readonly funding: number;
  readonly transportCap: number;
  /** The Attribute points that a Turn of Training brings at the most. */
  readonly trainingPoints: number;
  /** All Agents Killed so far, all Missions so far, and all Response Mission sites to which nobody went. */
  readonly killed: number;
  readonly won: number;
  readonly lost: number;
  readonly expired: number;
  /** In percent. */
  readonly panic: number;
  /** Who goes on a Mission, what most of them have on them, what each of them has cost, and their Combat rating. */
  readonly team: number;
  readonly kit: Kit;
  readonly equipmentEach: number;
  readonly rating: number;
  /** The Combat rating that each of `RATING_SHARES` of the Response Missions does not exceed; null without any. */
  readonly enemies: readonly (number | null)[];
  /** For how many of the Response Missions the team is strong enough, from 0 to 1; null without any. */
  readonly inReach: number | null;
  /** How many Missions of each kind in `initiativeSites` are Won so far. */
  readonly initiativeWon: readonly number[];
  /** The first kind of them that is not Won yet for each Faction, by its identifier; null once all of them are. */
  readonly next: string | null;
  /** How the Campaign ends in this Turn, which is then the last one. */
  readonly ending: 'victory' | 'panic' | null;
}

const between = (least: number, value: number, most: number): number =>
  Math.max(least, Math.min(most, value));
const sumOf = <T>(all: readonly T[], of: (each: T) => number): number =>
  all.reduce((sum, each) => sum + of(each), 0);
const numberOf = ({ n, d }: { readonly n: bigint; readonly d: bigint }): number => Number(n) / Number(d);
/** How often something goes into a sum of money, also where it costs nothing. */
const timesPaid = (money: number, price: number): number =>
  price > 0 ? money / price : Number.POSITIVE_INFINITY;

/** The Attribute points that a Mission brings after so many survived, also after a number between two whole ones. */
function pointsOfMissionAfter(survived: number, { attributeParameters }: GdrCatalog): number {
  const whole = Math.floor(survived);
  const [lower, upper] = [whole, whole + 1].map((before) => pointsOfNextMission(attributeParameters, before));
  return (lower ?? 0) + (survived - whole) * ((upper ?? 0) - (lower ?? 0));
}

/** The Investigation progress that some Leads need together on average, in progress points. */
const progressFor = (leads: readonly LeadGdr[], { investigationParameters }: GdrCatalog): number =>
  sumOf(leads, ({ requiredProgress }) => {
    const { min, max } = requiredProgressRange(requiredProgress, investigationParameters);
    return (min + max) / 2;
  });

/** A kind of Initiative Mission site on the way to a Victory. */
interface Rung {
  readonly site: MissionSiteArchetypeGdr;
  /** Its Initiative operation level. */
  readonly level: number;
  /** The Combat rating of its Enemies. */
  readonly rating: number;
  /** The Investigation progress that leads to it from the one before it, on average over the Factions. */
  readonly progress: number;
}

/**
 * The kinds of Initiative Mission sites in the order in which they are reached, and the progress that is left once the
 * last one of them is Won for the last Faction.
 */
function ladderOf(gdrs: GdrCatalog): { readonly rungs: readonly Rung[]; readonly closing: number } {
  const { ofFactions, after } = victoryWay(gdrs);
  const progress = new Map<string, number>();
  let closing = progressFor(after, gdrs);
  for (const leads of ofFactions) {
    let from = 0;
    leads.forEach(({ onCompletion: { createMissionSite: site } }, at) => {
      if (site !== null) {
        const own = progressFor(leads.slice(from, at + 1), gdrs) / ofFactions.length;
        progress.set(site, (progress.get(site) ?? 0) + own);
        from = at + 1;
      }
    });
    closing += progressFor(leads.slice(from), gdrs) / ofFactions.length;
  }
  const rungs = gdrs.missionSiteArchetypes
    .filter(({ id }) => progress.has(id))
    .map((site) => ({
      site,
      level: levelOfSite(site, gdrs) ?? 0,
      rating: archetypeEnemiesCombatRating(site, gdrs),
      progress: progress.get(site.id) ?? 0,
    }))
    .sort((a, b) => a.level - b.level);
  return { rungs, closing };
}

/** The kinds of Initiative Mission sites on the way to a Victory, by their identifiers, the weakest first. */
export const initiativeSites = (gdrs: GdrCatalog): readonly string[] =>
  ladderOf(gdrs).rungs.map(({ site }) => site.id);

/**
 * The Upgrades, which are bought all alike, as parts of them. Those of a cap end once the largest team can go that any
 * Mission site takes, and the others with their greatest number of Acquisitions.
 */
function upgradesOf(gdrs: GdrCatalog, largestTeam: number) {
  const capsEnd = transportFor(largestTeam, gdrs)?.upgrades ?? 0;
  const each = gdrs.upgrades.map(({ id, price, effect, maxAcquisitions }) => ({
    id,
    price,
    end: Math.min(maxAcquisitions ?? Number.POSITIVE_INFINITY, effect.endsWith('_cap') ? capsEnd : Infinity),
  }));
  let rounds = 0;
  return {
    acquisitions: (): Readonly<Record<string, number>> =>
      Object.fromEntries(each.map(({ id, end }) => [id, Math.min(rounds, end)])),
    /** What all that is not bought yet costs. */
    price: (): number => sumOf(each, ({ price, end }) => (end > rounds ? (end - rounds) * price : 0)),
    buyFor: (money: number): void => {
      let left = money;
      while (left > 0 && each.some(({ end }) => end > rounds)) {
        const open = each.filter(({ end }) => end > rounds);
        const price = sumOf(open, (upgrade) => upgrade.price);
        const part = Math.min(timesPaid(left, price), Math.min(...open.map(({ end }) => end)) - rounds);
        rounds += part;
        left -= part * price;
      }
    },
  };
}

/** The same Campaign with a Player as assumed, with one who wins fewer Missions, and with one who wins more. */
export interface CampaignEstimates {
  readonly usual: readonly EstimatedTurn[];
  readonly worse: readonly EstimatedTurn[];
  readonly better: readonly EstimatedTurn[];
}

export function campaignEstimates(
  gdrs: GdrCatalog,
  assumed: CampaignAssumptions,
  turns: number,
): CampaignEstimates {
  const withWon = (won: number) => campaignEstimate(gdrs, { ...assumed, won: between(0, won, 100) }, turns);
  return {
    usual: withWon(assumed.won),
    worse: withWon(assumed.won - WON_APART),
    better: withWon(assumed.won + WON_APART),
  };
}

/** How a Campaign goes on average for so many Turns, or until it ends. */
export function campaignEstimate(
  gdrs: GdrCatalog,
  assumed: CampaignAssumptions,
  turns: number,
): readonly EstimatedTurn[] {
  const {
    economy,
    agentParameters,
    attributeParameters,
    agentArchetype,
    factionArchetypes,
    endingParameters,
  } = gdrs;
  const won = assumed.won / 100;
  // Whoever works does so from the exhaustion with which they may start until they are too tired.
  const tired = (agentParameters.exhaustionWorkStartMax + agentParameters.exhaustionWorkLimit) / 2;
  const largestTeam = Math.max(...gdrs.missionSiteArchetypes.map(({ teamLimit }) => teamLimit));
  const operationsIn = operationsByTurn(gdrs);
  const responses = responseSites(gdrs);
  const { rungs, closing } = ladderOf(gdrs);
  const upgrades = upgradesOf(gdrs, largestTeam);
  const spoilsOfSite = spoilsByKit(gdrs);
  const start = standardStart(gdrs);
  // Before the Leads of the Factions comes the one that unlocks Contracting, and then those for which these wait.
  const beforeFactions = progressFor(victoryWay(gdrs).before, gdrs);
  const beforeContracting = progressFor(
    gdrs.leads.filter(({ onCompletion }) => onCompletion.unlockContracting),
    gdrs,
  );

  let money = start.startingMoney;
  let funding = start.startingFunding;
  let agents = agentParameters.initialRosterSize;
  // The Attribute points that an Agent has more than an average new one, and the Missions that they have survived, each on
  // average over all of them.
  let gained = 0;
  let survived = 0;
  // What the equipment of a team has cost, or would have cost where it comes from the Spoils of war.
  let equipment = 0;
  let killed = 0;
  let panicHundredths = 0;
  const missions = { won: 0, lost: 0, expired: 0 };
  // How many Missions of each kind of Initiative Mission site are Won, the first kind that is not Won yet for each Faction,
  // and the Investigation progress that no Mission site has taken yet.
  const wins = rungs.map(() => 0);
  let next = 0;
  let progress = -beforeContracting - beforeFactions;
  let kits = kitsBy(0, gdrs);

  const estimated: EstimatedTurn[] = [];
  for (let turn = 1; turn <= turns; turn += 1) {
    const level = levelAfter(attributeParameters, agentArchetype.level, gained);
    const worker = workerAt(level, gdrs, tired);
    const contractingGrowth = sumOf(wins, (count) =>
      economy.contractingCapPerInitiativeLevel.reduce(
        (sum, rise, faction) => sum + rise * between(0, count - faction, 1),
        0,
      ),
    );
    const mostContracting = contractingCap(economy, progress >= -beforeFactions, contractingGrowth);
    const eachContracting = numberOf(workContribution(worker, contractingWork(economy), gdrs));
    /** What so many Agents bring in the Turn, and cost, without its Missions. */
    const regularWith = (count: number): number =>
      funding +
      Math.min((count * assumed.contracting) / 100, mostContracting) * eachContracting -
      upkeep(count, economy);

    // The money is spent, but for the upkeep of a Turn: on no more Agents than what comes in regularly can keep, on
    // Upgrades, and on no more equipment than a team can carry.
    let caps = agencyCaps(economy, gdrs.upgrades, upgrades.acquisitions());
    const left = Math.max(0, money - upkeep(agents, economy));
    const hires = Math.max(
      0,
      Math.min(
        timesPaid((left * assumed.hiring) / 100, economy.hireCost),
        timesPaid(regularWith(agents), economy.upkeepPerAgent),
        caps.agentCap - agents,
      ),
    );
    const known = agents > 0 ? agents / (agents + hires) : 0;
    gained *= known;
    survived *= known;
    agents += hires;
    const others = left - hires * economy.hireCost;
    const ofTeam = Math.min((agents * assumed.team) / 100, caps.transportCap, largestTeam);
    const lackedBy = (count: number): number => Math.max(0, count * (kits.at(-1)?.price ?? 0) - equipment);
    const lacking = lackedBy(ofTeam);
    const ofOthers = assumed.equipment / Math.max(1, 100 - assumed.hiring);
    const onUpgrades = Math.min(upgrades.price(), Math.max(others * (1 - ofOthers), others - lacking));
    const onEquipment = between(0, others - onUpgrades, lacking);
    upgrades.buyFor(onUpgrades);
    equipment += onEquipment;
    money -= hires * economy.hireCost + onUpgrades + onEquipment;

    const acquisitions = upgrades.acquisitions();
    caps = agencyCaps(economy, gdrs.upgrades, acquisitions);
    const { trainingPoints } = upgradedRates(
      agentParameters,
      gdrs.recoveryParameters,
      gdrs.upgrades,
      acquisitions,
    );
    const goingTo = ({ teamLimit }: { readonly teamLimit: number }): number =>
      Math.min((agents * assumed.team) / 100, caps.transportCap, teamLimit);
    const team = goingTo({ teamLimit: largestTeam });
    const equipmentEach = team > 0 ? equipment / team : 0;
    const { kit, rating: ratingEach } = carriedFor(equipmentEach, kits, level, gdrs);
    const isStrongFor = ({ site, rating }: Pick<Rung, 'site' | 'rating'>): boolean =>
      goingTo(site) * ratingEach >= (rating * assumed.margin) / 100;

    // One kind of Initiative Mission site after the other is Won for each Faction. While a team is not strong enough for the
    // next kind, it goes to the strongest one before it again. Each site has to be found first.
    progress +=
      gainOf({ agents: Math.min(assumed.investigators, Math.floor(agents)), level }, gdrs, tired) / 100;
    const isLeft = next < rungs.length;
    const target = isLeft ? rungs.findLastIndex((rung, at) => at <= next && isStrongFor(rung)) : -1;
    const goal = rungs[target];
    let visited = 0;
    if (goal !== undefined) {
      progress = Math.min(progress, Math.max(goal.progress, 1));
      visited = between(0, timesPaid(progress, goal.progress), 1 / assumed.initiativeEvery);
      progress -= visited * goal.progress;
    }
    // The Mission sites of the Turn, as parts of one, with how many Missions there are Won, and what comes of them.
    const operations = sitesOfOperations(operationsIn(turn), responses);
    const visits = [
      ...operations.map((response) => {
        const operation = gdrs.factionOperationLevels[response.level];
        const goes = isStrongFor(response) ? 1 : 0;
        const notWon = 1 - goes * won;
        return {
          site: response.site,
          count: response.count,
          goes,
          going: goes * goingTo(response.site),
          money: goes * won * (operation?.onWin.money ?? 0),
          funding:
            goes * won * (operation?.onWin.funding ?? 0) + notWon * (operation?.onIgnoredOrLost.funding ?? 0),
          panic: notWon * (operation?.onIgnoredOrLost.panicIncreaseHundredths ?? 0),
        };
      }),
      ...(goal === undefined ? [] : [goal.site]).map((site) => ({
        site,
        count: visited,
        goes: 1,
        going: goingTo(site),
        money: won * (site.onWin?.money ?? 0),
        funding: won * (site.onWin?.funding ?? 0),
        panic: -won * (site.onWin?.panicReductionHundredths ?? 0),
      })),
    ];
    const over = (of: (visit: (typeof visits)[number]) => number): number =>
      sumOf(visits, (visit) => visit.count * of(visit));
    const fought = over(({ goes }) => goes);
    missions.won += won * fought;
    missions.lost += (1 - won) * fought;
    missions.expired += over(({ goes }) => 1 - goes);
    // Of the Spoils of war, the team takes what is better than its own equipment, until it lacks nothing. All else is sold.
    const spoils = (of: 'all' | 'wanted'): number =>
      over(({ site, goes }) => (goes > 0 ? won * spoilsOfSite(site, kit)[of] : 0));
    const taken = Math.min(lackedBy(team), spoils('wanted'));
    const sold = numberOf(gdrs.equipment.salePriceFraction) * (spoils('all') - taken);
    const income = regularWith(agents) + over((visit) => visit.money) + sold;
    money += income;
    funding = Math.max(0, funding + over((visit) => visit.funding));
    panicHundredths = applyPendingPanicChange(
      panicHundredths,
      over((visit) => visit.panic),
    );

    // What the Agents learn is spread over all of them, and those who are Killed take their share along. In a Lost Mission
    // their equipment is lost as well.
    const going = over((visit) => visit.going);
    const killedLost = (going * (1 - won) * assumed.killedLost) / 100;
    const killedNow = Math.min(agents, killedLost + (going * won * assumed.killedWon) / 100);
    const learned =
      Math.min((agents * assumed.training) / 100, caps.trainingCap) *
        trainingPoints *
        numberOf(trainingGainProbability(worker, agentParameters)) +
      (going - killedNow) * pointsOfMissionAfter(survived, gdrs);
    gained += agents > 0 ? learned / agents : 0;
    survived += agents > 0 ? (going - killedNow) / agents : 0;
    equipment = Math.max(0, equipment - killedLost * equipmentEach) + taken;
    agents -= killedNow;
    killed += killedNow;
    if (money < 0) {
      // Whom the Agency cannot pay, it lets go.
      agents = Math.max(0, agents + money / economy.upkeepPerAgent);
      money = 0;
    }

    const coming = sumOf(operations, ({ count }) => count);
    const before = wins[target] ?? 0;
    if (goal !== undefined) {
      wins[target] = before + won * visited;
      if (before < 1 && before + won * visited >= 1) {
        kits = kitsBy(goal.level, gdrs);
      }
    }
    if (isLeft && (wins[next] ?? 0) >= factionArchetypes.length) {
      next += 1;
      progress = 0;
    }
    // The Leads that are left are investigated while no Mission takes any progress, and a Victory comes before a Defeat.
    const isDefeated = panicHundredths >= 100 * endingParameters.defeatAtPanicPct;
    const ending = !isLeft && progress >= closing ? 'victory' : isDefeated ? 'panic' : null;
    estimated.push({
      turn,
      agents,
      level,
      income,
      funding,
      transportCap: caps.transportCap,
      trainingPoints,
      killed,
      ...missions,
      panic: panicHundredths / 100,
      team,
      kit,
      equipmentEach,
      rating: team * ratingEach,
      enemies: ratingsNotExceeded(operations),
      inReach:
        coming === 0 ? null : sumOf(operations, (each) => (isStrongFor(each) ? each.count : 0)) / coming,
      initiativeWon: [...wins],
      next: rungs[next]?.site.id ?? null,
      ending,
    });
    if (ending !== null) {
      break;
    }
  }
  return estimated;
}
