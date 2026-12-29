/**
 * BALANCE, Limit cases: the Campaigns whose Missions dice decide, as `balance-limits.ts` plays them and `balance-targets.ts`
 * finds them again: by which values each of them is played, and what else is read of the first Turns of a Campaign.
 */
import type { ValueGroups } from '../src/engine/index.ts';
import type { RunTurn } from '../src/simulators/runs/run.ts';
import { BASIC_AI, withValue } from '../src/simulators/variants/values.ts';

/** So many Turns at the beginning of a Campaign are looked at apart, and so many are fought as Tactical combats. */
export const FIRST_TURNS = 100;

/** Which Tuning parameters deploy a single Agent on each Mission: no team has to be stronger than anybody. */
const ONE_AGENT_ON_EACH = { combat_margin: 0, loss_margin_step: 0, enemies_per_agent: 1000 } as const;

/** By which values a case is played: an Autopilot AI that knows that every Mission is Won deploys one Agent on each. */
export const valuesOfCase = (own: ValueGroups, isKnown: boolean): ValueGroups =>
  isKnown
    ? Object.entries(ONE_AGENT_ON_EACH).reduce(
        (held, [name, value]) => withValue(held, { group: BASIC_AI, path: [name] }, value),
        own,
      )
    : own;

/** The money that came in during the first Turns, whatever it was spent on; null where the Campaign ended sooner. */
export function earnedIn(turns: readonly RunTurn[]): number | null {
  if (turns.length < FIRST_TURNS) {
    return null;
  }
  return turns.slice(0, FIRST_TURNS).reduce((sum, { entry: { actions, report } }) => {
    const sites = [...report.missions, ...report.expiredConsequences];
    const sold = actions.filter(({ operation }) => operation === 'sellItems');
    return (
      sum +
      report.income +
      sites.reduce((money, { consequence }) => money + consequence.money, 0) +
      sold.reduce((money, { moneyChange }) => money + moneyChange, 0)
    );
  }, 0);
}
