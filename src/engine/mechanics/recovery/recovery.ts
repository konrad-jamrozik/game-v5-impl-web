/** RECOVER (Agent Recovery): the Health recovery rate, Recovery turns remaining, and the recovery of one Agent. */
import { fromHundredths, percentOf, roundUp, roundUpToHundredths } from '../../../kernel/index.ts';
import type { AgentState } from '../../state/types.ts';
import type { UpgradedRates } from '../economy/economy.ts';

/** The rates the Agent recovery step reads: RecoveryParameters raised by Rate Upgrades; see ECON, Rate Upgrades. */
type RecoveryRates = Pick<UpgradedRates, 'healthRecoveryPctHundredths' | 'exhaustionRecoveryHundredths'>;

/**
 * RECOVER, Health recovery: Health recovery rate = round up to hundredths( p × most Health / 100 ), where p is the
 * health recovery percentage, a Decimal quantity in hundredths, as the most Health is. The result is in hundredths, and
 * it is both what the engine API reports and what each recovery adds; see NUMBERS, Decimal quantities.
 */
export function healthRecoveryRateHundredths(
  mostHealthHundredths: number,
  healthRecoveryPctHundredths: number,
): number {
  return roundUpToHundredths(
    percentOf(fromHundredths(healthRecoveryPctHundredths), fromHundredths(mostHealthHundredths)),
  );
}

/** RECOVER: Recovery turns remaining = round up( Health lost / Health recovery rate ). */
export function recoveryTurnsRemaining(
  healthLostHundredths: number,
  mostHealthHundredths: number,
  healthRecoveryPctHundredths: number,
): number {
  return roundUp(
    fromHundredths(healthLostHundredths).div(
      fromHundredths(healthRecoveryRateHundredths(mostHealthHundredths, healthRecoveryPctHundredths)),
    ),
  );
}

/**
 * The recovery of one Agent in the Agent recovery step. The Current assignment that decides eligibility is the one
 * at the start of the step, so an Agent that leaves Recovery recovers exhaustion exactly once.
 */
export function recoverAgent(
  agent: Pick<AgentState, 'assignment' | 'status' | 'healthLostHundredths' | 'exactExhaustionHundredths'>,
  rates: RecoveryRates,
  mostHealthHundredths: number,
): void {
  const onRecovery = agent.assignment?.kind === 'Recovery';
  if (onRecovery) {
    // AGENT, Health: the Health recovery rate takes from the Health lost, which stops at 0. No rounding occurs: every
    // term is a Decimal quantity.
    const rate = healthRecoveryRateHundredths(mostHealthHundredths, rates.healthRecoveryPctHundredths);
    agent.healthLostHundredths = Math.max(0, agent.healthLostHundredths - rate);
  }
  // RECOVER, Exhaustion recovery: only this rule reads and lowers Exact exhaustion by an amount that need not be whole.
  agent.exactExhaustionHundredths = Math.max(
    0,
    agent.exactExhaustionHundredths - rates.exhaustionRecoveryHundredths,
  );
  if (onRecovery && agent.healthLostHundredths === 0) {
    agent.assignment = { kind: 'Standby' };
    agent.status = 'AtAssignment';
  }
}
