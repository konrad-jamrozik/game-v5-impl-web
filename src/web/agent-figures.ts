/** AVIEW: the figures about an Agent that several screens show, worked out from what the engine tells of them. */
import type { AgentView } from '../engine/index.ts';
import { groupDigits } from './format.ts';

/** AVIEW, Tables of Agents, Missions: how many Missions an Agent has taken part in. */
export const missionsOf = (agent: Pick<AgentView, 'participationHistory'>): number =>
  agent.participationHistory.filter((item) => item.kind === 'Mission').length;

/** "1 Mission", or with more of them "12 Missions". */
export const missionsText = (agent: Pick<AgentView, 'participationHistory'>): string => {
  const count = missionsOf(agent);
  return `${groupDigits(count)} ${count === 1 ? 'Mission' : 'Missions'}`;
};

/** AVIEW, Agent details, Turns served: from the Turn they were hired to this Turn, or to the one that ended their service. */
export const turnsServed = (agent: Pick<AgentView, 'turnHired' | 'turnTerminated'>, turn: number): number =>
  (agent.turnTerminated ?? turn) - agent.turnHired;

type Loaded = Pick<AgentView, 'loadHundredths' | 'carryingCapacityHundredths'>;

/** AVIEW, Load: whether an Agent carries more than their Carrying capacity, which slows them down in a fight. */
export const overloaded = (agent: Loaded): boolean => agent.loadHundredths > agent.carryingCapacityHundredths;

/** A weight in kilograms with one decimal place, rounded down, and without it where the weight is whole. */
export const weightText = (hundredths: number): string => {
  const tenths = Math.floor(hundredths / 10);
  return tenths % 10 === 0 ? groupDigits(tenths / 10) : (tenths / 10).toFixed(1);
};

/** AVIEW, Load: the weight an Agent carries against their Carrying capacity in whole kilograms, e.g. "10.5/17". */
export const loadText = (agent: Loaded): string =>
  `${weightText(agent.loadHundredths)}/${groupDigits(Math.floor(agent.carryingCapacityHundredths / 100))}`;

/** AVIEW, Load: what the tooltip of a Load says. */
export const LOAD_NOTE =
  'The weight they carry and their Carrying capacity, in kg; whoever carries more goes slower in a fight';
