/**
 * VALUES, What follows from the values, Money: what an Agent earns and costs, how long the starting money lasts, and how
 * long an Agent works for an Upgrade. The income and the upkeep are those of a Turn of a Campaign, by its own rules. Nothing
 * here reads a browser.
 */
import {
  agencyCaps,
  contractingCap,
  contractingWork,
  income,
  pointsAt,
  upkeep,
  workContribution,
  type GdrCatalog,
} from '../../engine/index.ts';
import { countUntil } from './agents.ts';

/** The levels, in hundredths, of better Agents whose work is told beside that of an average new Agent. */
const BETTER_LEVELS = [500, 800] as const;

/** An Agent who has one level in each of the twelve Attributes, as the rules read what their work brings. */
export const workerAt = (
  level: number,
  { attributeParameters }: Pick<GdrCatalog, 'attributeParameters'>,
  /** In points. */
  exhaustion = 0,
) => ({
  attributePoints: pointsAt(attributeParameters, level),
  exactExhaustionHundredths: 100 * exhaustion,
});

/** What the values of the money come to before the Agency buys any Upgrade. */
export interface EconomyAnswers {
  /** What an Agent on Contracting brings in a Turn less their own upkeep: an average new Agent first, then better ones. */
  readonly net: readonly { readonly level: number; readonly money: number }[];
  /** How many Turns of Contracting pay for hiring an average new Agent, not rounded; null where they never do. */
  readonly turnsToRepayHire: number | null;
  /** How many Agents who bring nothing an average new Agent on Contracting pays for, not rounded; null where nobody costs anything. */
  readonly idlePaidFor: number | null;
  /** By how much the money of a new Campaign changes in a Turn when none of its Agents, or each of them, is on Contracting. */
  readonly startIdle: number;
  readonly startWorking: number;
  /** How many Agents can be on Contracting at first, once a Lead unlocks it, and the same change with as many on it. */
  readonly contractingCap: number;
  readonly startAtCap: number;
  /** After how many Turns the starting money is used up with nobody on Contracting; null for never. */
  readonly bankruptAfter: number | null;
  /** How many Agents the starting money hires, as far as the Agent cap lets it. */
  readonly hires: number;
  /** How many average new Agents on Contracting pay for as many Agents as the Agent cap allows, with the starting Funding. */
  readonly workersForFullCap: number | null;
  readonly agentCap: number;
  /** How many Turns of Contracting of an average new Agent pay for each Upgrade, not rounded; null where they never do. */
  readonly upgrades: readonly { readonly id: string; readonly turns: number | null }[];
}

/** The configuration with which a Campaign starts unless the Player chooses another one. */
export const STANDARD_START = 'standard';

/** What the Agency has at the start of a Campaign. */
export function standardStart({
  campaignConfigurations,
}: Pick<GdrCatalog, 'campaignConfigurations'>): GdrCatalog['campaignConfigurations'][number] {
  const start = campaignConfigurations.find(({ id }) => id === STANDARD_START);
  if (start === undefined) {
    throw new Error(`The game has no CampaignConfiguration ${STANDARD_START}.`);
  }
  return start;
}

export function economyAnswers(gdrs: GdrCatalog): EconomyAnswers {
  const { economy, agentParameters, agentArchetype, upgrades } = gdrs;
  const { startingMoney: money, startingFunding: funding } = standardStart(gdrs);
  const { agentCap } = agencyCaps(economy, upgrades, {});
  const roster = agentParameters.initialRosterSize;
  /** What some Agents of a level on Contracting bring in a Turn, with some Funding. */
  const earned = (agents: number, level: number, from = 0): number => {
    const contribution = workContribution(workerAt(level, gdrs), contractingWork(economy), gdrs);
    return income(
      from,
      Array.from({ length: agents }, () => contribution),
    );
  };
  const recruit = agentArchetype.level;
  const net = earned(1, recruit) - upkeep(1, economy);
  const startWith = (working: number): number => earned(working, recruit, funding) - upkeep(roster, economy);
  const cap = contractingCap(economy, true, 0);
  const startIdle = startWith(0);
  const turnsToPay = (price: number): number | null => (net > 0 ? price / net : null);
  return {
    net: [recruit, ...BETTER_LEVELS.filter((level) => level > recruit)].map((level) => ({
      level,
      money: earned(1, level) - upkeep(1, economy),
    })),
    turnsToRepayHire: turnsToPay(economy.hireCost),
    idlePaidFor: upkeep(1, economy) > 0 ? net / upkeep(1, economy) : null,
    startIdle,
    startWorking: startWith(roster),
    contractingCap: cap,
    startAtCap: startWith(Math.min(roster, cap)),
    bankruptAfter: startIdle < 0 ? countUntil((turns) => money + turns * startIdle < 0) : null,
    hires: Math.max(
      0,
      Math.min(
        agentCap - roster,
        economy.hireCost > 0 ? Math.floor(money / economy.hireCost) : Number.POSITIVE_INFINITY,
      ),
    ),
    workersForFullCap:
      funding >= upkeep(agentCap, economy)
        ? 0
        : earned(1, recruit) > 0
          ? countUntil((working) => earned(working, recruit, funding) >= upkeep(agentCap, economy))
          : null,
    agentCap,
    upgrades: upgrades.map(({ id, price }) => ({ id, turns: turnsToPay(price) })),
  };
}
