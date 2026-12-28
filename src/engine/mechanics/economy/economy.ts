/**
 * ECON (Economy and Upgrades): the Agency caps, income, upkeep, funding changes, and Upgrade effects. Every function
 * receives only the values it needs.
 */
import { q, roundDown, type Rational } from '../../../kernel/index.ts';
import type {
  AgentParametersGdr,
  EconomyParametersGdr,
  RecoveryParametersGdr,
  UpgradeEffect,
  UpgradeGdr,
} from '../../../gdr/index.ts';
import { isServing, type AgentState } from '../../state/types.ts';

type Acquisitions = Readonly<Record<string, number>>;

/**
 * ECON, Upgrade bonus: the sum over every Upgrade with the given effect of increment × acquisitions, in hundredths.
 * No rounding occurs: a Decimal quantity times a whole number is a Decimal quantity.
 */
export function effectTotalHundredths(
  effect: UpgradeEffect,
  upgrades: readonly UpgradeGdr[],
  acquisitions: Acquisitions,
): number {
  let total = 0;
  for (const upgrade of upgrades) {
    if (upgrade.effect === effect) {
      total += upgrade.incrementHundredths * (acquisitions[upgrade.id] ?? 0);
    }
  }
  return total;
}

export interface AgencyCaps {
  readonly agentCap: number;
  readonly transportCap: number;
  readonly trainingCap: number;
}

/**
 * The Upgrade bonus of an effect whose Increments are whole numbers, i.e. every effect but a Rate Upgrade's, in its
 * units; ECON, Upgrade makes the hundredths a multiple of 100.
 */
export function wholeBonus(
  effect: UpgradeEffect,
  upgrades: readonly UpgradeGdr[],
  acquisitions: Acquisitions,
): number {
  return effectTotalHundredths(effect, upgrades, acquisitions) / 100;
}

/** ECON, Agency caps: cap = base + Σ increment × acquisitions over the Upgrades of the cap's effect. */
export function agencyCaps(
  economy: EconomyParametersGdr,
  upgrades: readonly UpgradeGdr[],
  acquisitions: Acquisitions,
): AgencyCaps {
  return {
    agentCap: economy.baseAgentCap + wholeBonus('agent_cap', upgrades, acquisitions),
    transportCap: economy.baseTransportCap + wholeBonus('transport_cap', upgrades, acquisitions),
    trainingCap: economy.baseTrainingCap + wholeBonus('training_cap', upgrades, acquisitions),
  };
}

/**
 * ECON, Contracting cap: 0 while Contracting is not unlocked, and otherwise base_contracting_cap plus G, the
 * Contracting cap growth (LEAD, Contracting cap growth).
 */
export function contractingCap(economy: EconomyParametersGdr, unlocked: boolean, growth: number): number {
  return unlocked ? economy.baseContractingCap + growth : 0;
}

/** The rates a Rate Upgrade raises; see ECON, Rate Upgrades. */
export interface UpgradedRates {
  /** AGENT, Training gain: Attribute points for each Attribute, a whole number. */
  readonly trainingPoints: number;
  /** A Decimal quantity held in hundredths. */
  readonly exhaustionRecoveryHundredths: number;
  /** The health recovery percentage, a Decimal quantity of percent. */
  readonly healthRecoveryPctHundredths: number;
}

/** ECON, Rate Upgrades: each rate = its GDR starting value + the Upgrade bonus of its effect. */
export function upgradedRates(
  agentParameters: Pick<AgentParametersGdr, 'trainingPointsPerTurn'>,
  recoveryParameters: Pick<
    RecoveryParametersGdr,
    'exhaustionRecoveryPerTurnHundredths' | 'healthRecoveryPctPerTurnHundredths'
  >,
  upgrades: readonly UpgradeGdr[],
  acquisitions: Acquisitions,
): UpgradedRates {
  return {
    trainingPoints:
      agentParameters.trainingPointsPerTurn + wholeBonus('training_gain', upgrades, acquisitions),
    exhaustionRecoveryHundredths:
      recoveryParameters.exhaustionRecoveryPerTurnHundredths +
      effectTotalHundredths('exhaustion_recovery', upgrades, acquisitions),
    healthRecoveryPctHundredths:
      recoveryParameters.healthRecoveryPctPerTurnHundredths +
      effectTotalHundredths('health_recovery', upgrades, acquisitions),
  };
}

type AgentLike = Pick<AgentState, 'status' | 'assignment'>;

export function countServing(agents: readonly AgentLike[]): number {
  return agents.filter((agent) => isServing(agent)).length;
}

/** Serving Agents whose Current assignment is Training, At assignment or In transit. */
export function countTraining(agents: readonly AgentLike[]): number {
  return agents.filter((agent) => isServing(agent) && agent.assignment?.kind === 'Training').length;
}

/** ECON, Contracting cap: Serving Agents whose Assignment is Contracting, whatever their Agent status. */
export function countContracting(agents: readonly AgentLike[]): number {
  return agents.filter((agent) => isServing(agent) && agent.assignment?.kind === 'Contracting').length;
}

/** Serving Agents whose Current assignment is Deployed, over every Mission together. */
export function countDeployed(agents: readonly AgentLike[]): number {
  return agents.filter((agent) => isServing(agent) && agent.assignment?.kind === 'Deployed').length;
}

/** Serving Agents on Contracting and At assignment. */
export function contractingAtAssignment<T extends AgentLike>(agents: readonly T[]): T[] {
  return agents.filter(
    (agent) => agent.status === 'AtAssignment' && agent.assignment?.kind === 'Contracting',
  );
}

/** ECON, Agency income: what an Agent on Contracting brings, in money, as their Work contribution (AGENT) reads it. */
export const contractingWork = (economy: EconomyParametersGdr): { perAgent: number; perLevel: number } => ({
  perAgent: economy.contractingIncomePerAgent,
  perLevel: economy.contractingIncomePerLevel,
});

/**
 * ECON, Agency income: income = funding + round down( sum of the Work contributions of the Agents in C ). Each
 * contribution is exact and the sum is rounded once.
 */
export function income(funding: number, contributions: readonly Rational[]): number {
  return funding + roundDown(contributions.reduce((sum, contribution) => sum.add(contribution), q(0)));
}

/** ECON, Upkeep: upkeep = upkeep_per_agent × S. */
export function upkeep(servingAgents: number, economy: EconomyParametersGdr): number {
  return economy.upkeepPerAgent * servingAgents;
}

/** ECON, Funding changes: funding after = max(0, funding before + sum of the amounts of one step). */
export function fundingAfter(fundingBefore: number, amounts: readonly number[]): number {
  return Math.max(
    0,
    amounts.reduce((sum, amount) => sum + amount, fundingBefore),
  );
}
