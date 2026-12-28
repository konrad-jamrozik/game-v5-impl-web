/** AGENT, Exhaustion and Exact exhaustion, and Work capacity: how tired somebody is, and what is left of their work. */
import { floorDivSafe, fromHundredths, roundUp } from '../../../kernel/index.ts';
import type { AgentParametersGdr } from '../../../gdr/index.ts';

/** AGENT, Exhaustion and Exact exhaustion: exhaustion = round up( Exact exhaustion ), a whole number. */
export function exhaustionOf(person: { readonly exactExhaustionHundredths: number }): number {
  // round up( x / 100 ) = −round down( −x / 100 ), in whole numbers while they stay safe.
  const fast = floorDivSafe(-person.exactExhaustionHundredths, 100);
  return fast === null ? roundUp(fromHundredths(person.exactExhaustionHundredths)) : -fast;
}

/** AGENT, Exhaustion and Exact exhaustion: exhaustion, and an Agent's Exact exhaustion, is at least 0, with no upper bound. */
export function clampExhaustion(value: number): number {
  return Math.max(0, value);
}

/**
 * AGENT, Work capacity: the share of their work that somebody of this exhaustion does, in percent:
 * max(0, 100 − p × max(0, exhaustion − f)).
 */
export function workCapacity(
  exhaustion: number,
  parameters: Pick<AgentParametersGdr, 'exhaustionFreePoints' | 'exhaustionPenaltyPct'>,
): number {
  const over = Math.max(0, exhaustion - parameters.exhaustionFreePoints);
  return Math.max(0, 100 - parameters.exhaustionPenaltyPct * over);
}
