/**
 * AVIEW, Assignment filters and Agent table: which Agents in the Agents View can be selected, and what blocks the
 * others.
 */
import type { AgentView } from '../engine/index.ts';

export const ASSIGNMENTS = ['Standby', 'Training', 'Contracting'] as const;
export type OrderAssignment = (typeof ASSIGNMENTS)[number];

/** The inputs that decide which Agents can be selected, under AVIEW, Assignment filters. */
export interface Selectability {
  /** For each Assignment, the Agents `assignAgents` would accept alone, as PAPI, Action preview reports it. */
  readonly acceptedAlone: Readonly<Record<OrderAssignment, readonly string[]>>;
  readonly trainingPlacesLeft: number;
  /** ECON, Caps on assigning Agents: the places left under the Contracting cap. */
  readonly contractingPlacesLeft: number;
  /** The Assignment filter that is on, if any. */
  readonly assignmentFilter: OrderAssignment | null;
}

/**
 * AVIEW, Assignment filters: while one is on, only the Agents its button would succeed with alone can be selected;
 * while none is on, every shown Serving Agent can be, and the buttons follow the whole selection.
 */
export function isSelectable(agent: AgentView, s: Selectability): boolean {
  return s.assignmentFilter === null || s.acceptedAlone[s.assignmentFilter].includes(agent.id);
}

/**
 * AVIEW, Agent table: the Blocked by of an Agent, the first reason that applies, or '' when it can be selected, which
 * is every Agent's while no Assignment filter is on. `fallback` gives the engine's rejection message for an Agent no
 * listed reason covers.
 */
export function blockedBy(agent: AgentView, s: Selectability, fallback: () => string): string {
  if (isSelectable(agent, s)) {
    return '';
  }
  const kind = agent.assignment?.kind;
  const filter = s.assignmentFilter;
  if (kind === 'Deployed') {
    return 'Deployed';
  }
  if (kind === 'Recovery') {
    return 'Recovering';
  }
  if (agent.agentStatus === 'InTransit') {
    return 'In transit';
  }
  if (
    (kind === 'Contracting' || kind === 'Investigation') &&
    (filter === 'Contracting' || filter === 'Training')
  ) {
    return 'On assignment';
  }
  if (filter !== null && kind === filter) {
    return `Already on ${filter}`;
  }
  if (!agent.fitForWork && (filter === 'Contracting' || filter === 'Training')) {
    return 'Too exhausted';
  }
  if (filter === 'Training' && s.trainingPlacesLeft === 0) {
    return 'Training full';
  }
  if (filter === 'Contracting' && s.contractingPlacesLeft === 0) {
    return 'Contracting full';
  }
  return fallback();
}

/** AVIEW, Row filters: the two Hide checkboxes, which keep what the Player last chose, as hide-checks.ts keeps them. */
export interface HideChecks {
  readonly hideRecovering: boolean;
  readonly hideExhausted: boolean;
}

/**
 * AVIEW, Assignment picker: why one Agent cannot take orders, by what keeps it from them, e.g. "In transit Agent
 * cannot be ordered.", rather than Action preview's reason, which is worded for a list of Agents.
 */
export function cannotBeOrdered(agent: Pick<AgentView, 'agentStatus' | 'assignment'>): string {
  const what =
    agent.agentStatus === 'InTransit'
      ? 'In transit'
      : agent.agentStatus === 'Recovering'
        ? 'Recovering'
        : agent.assignment?.kind === 'Deployed'
          ? 'Deployed'
          : 'This';
  return `${what} Agent cannot be ordered.`;
}

/** AVIEW, Row filters, Hide exhausted: the tooltip that states the rule its short label leaves unsaid. */
export function hideExhaustedTooltip(workStartMax: number): string {
  return `Hides every Agent whose exhaustion is above ${workStartMax}, i.e. too exhausted to start work`;
}

/**
 * AVIEW, Row filters: whether the checkboxes hide an Agent: Hide recovering every Agent whose Assignment is Recovery,
 * Recovering or In transit, and Hide exhausted every Agent whose exhaustion is above
 * `exhaustion_work_start_max` of AgentParameters.
 */
export function hiddenByChecks(
  agent: { readonly assignment: { readonly kind: string } | null; readonly exhaustion: number },
  checks: HideChecks,
  workStartMax: number,
): boolean {
  return (
    (checks.hideRecovering && agent.assignment?.kind === 'Recovery') ||
    (checks.hideExhausted && agent.exhaustion > workStartMax)
  );
}

/** AVIEW, Row filters, Fit to start work: an Agent that can take orders and is Fit to start work. */
export function fitToStartWorkNow(agent: {
  readonly canTakeOrders: boolean;
  readonly fitForWork: boolean;
}): boolean {
  return agent.canTakeOrders && agent.fitForWork;
}
