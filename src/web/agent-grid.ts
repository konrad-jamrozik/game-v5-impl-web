/**
 * AVIEW, Agent grid: what the Agent grid shows and does, apart from drawing it. Each Serving Agent is an Agent badge in
 * the Assignment group of its Assignment; an Assignment group holds a Free slot per place still free under its cap; a
 * drop on a drop target makes one Player action. Pure functions, so that they are tested without a browser.
 */
import type { AgentView, CurrentLiveWorldStateView, PlayerActionRequest } from '../engine/index.ts';
import type { OrderAssignment } from './agent-selection.ts';
import {
  badgeValueLabel,
  badgeValueName,
  badgeValueOf,
  type BadgeValue,
  type Valued,
} from './badge-value.ts';

/** AVIEW, Agent grid: the Global configuration setting Agents View layout, Table or Grid. */
export const LAYOUT_SETTING = 'agentsViewLayout';
export type AgentsViewLayout = 'Table' | 'Grid';
export const LAYOUTS: readonly AgentsViewLayout[] = ['Table', 'Grid'];

/** The layout a stored value names; Table, the Game build default, for any other value. */
export function layoutOf(value: unknown): AgentsViewLayout {
  return value === 'Grid' ? 'Grid' : 'Table';
}

/** AVIEW, Assignment groups. */
export type GroupId = 'standby' | 'training' | 'recovery' | 'contracting' | 'investigating' | 'deployed';
/** AVIEW, Assignment groups: the In base column, then the Away column, each top to bottom. */
export const IN_BASE_GROUPS: readonly GroupId[] = ['standby', 'training', 'recovery'];
export const AWAY_GROUPS: readonly GroupId[] = ['contracting', 'investigating', 'deployed'];
export const GROUP_NAMES: Readonly<Record<GroupId, string>> = {
  standby: 'Standby',
  training: 'Training',
  recovery: 'Recovery',
  contracting: 'Contracting',
  investigating: 'Investigating',
  deployed: 'Deployed',
};

/** The Assignment group of a Serving Agent, by its Assignment; null for a Terminated Agent. */
export function groupOf(agent: Pick<AgentView, 'assignment'>): GroupId | null {
  switch (agent.assignment?.kind) {
    case 'Standby':
      return 'standby';
    case 'Training':
      return 'training';
    case 'Recovery':
      return 'recovery';
    case 'Contracting':
      return 'contracting';
    case 'Investigation':
      return 'investigating';
    case 'Deployed':
      return 'deployed';
    default:
      return null;
  }
}

/** The Investigation or Mission an Agent's cluster stands for, or null outside Investigating and Deployed. */
export function clusterOf(agent: Pick<AgentView, 'assignment'>): string | null {
  const assignment = agent.assignment;
  if (assignment?.kind === 'Investigation') {
    return assignment.investigation;
  }
  if (assignment?.kind === 'Deployed') {
    return assignment.mission;
  }
  return null;
}

type Caps = Pick<
  CurrentLiveWorldStateView['agency'],
  | 'agentCap'
  | 'servingAgents'
  | 'trainingCap'
  | 'trainingAgents'
  | 'contractingCap'
  | 'contractingAgents'
  | 'transportCap'
  | 'deployedAgents'
>;

/** AVIEW, Assignment groups: the cap an Assignment group's count stands against, or null for one without a cap. */
export function groupCap(
  group: GroupId,
  agency: Caps,
): { readonly taken: number; readonly cap: number } | null {
  switch (group) {
    case 'training':
      return { taken: agency.trainingAgents, cap: agency.trainingCap };
    case 'contracting':
      return { taken: agency.contractingAgents, cap: agency.contractingCap };
    case 'deployed':
      return { taken: agency.deployedAgents, cap: agency.transportCap };
    default:
      return null;
  }
}

/**
 * AVIEW, Assignment groups: the number of Free slots, never below 0: one per free Agent spot in Standby, and one per
 * place free under the Training cap, the Contracting cap, and the Transport cap; none in Recovery and Investigating.
 */
export function freeSlots(group: GroupId, agency: Caps): number {
  if (group === 'standby') {
    return Math.max(0, agency.agentCap - agency.servingAgents);
  }
  const cap = groupCap(group, agency);
  return cap === null ? 0 : Math.max(0, cap.cap - cap.taken);
}

/**
 * AVIEW, Agent badges, Exhaustion bar: the length of its first layer, the exhaustion as a share of 100, and of its
 * second layer, which grows from the left above 100 and fills the bar at 200, each in percent of the bar.
 */
export function exhaustionBar(exhaustion: number): { readonly first: number; readonly second: number } {
  return {
    first: Math.max(0, Math.min(100, exhaustion)),
    second: Math.max(0, Math.min(100, exhaustion - 100)),
  };
}

/** AVIEW, Agent badges, Recovery: one dot up to 3 Recovery turns remaining, two up to 10, three up to 25, else four. */
export function recoveryDots(turns: number | null): number {
  if (turns === null) {
    return 0;
  }
  return turns <= 3 ? 1 : turns <= 10 ? 2 : turns <= 25 ? 3 : 4;
}

/** A sort control's state: its order, whether reversed, and the order it holds, if it holds one. */
export interface HeldSort<K> {
  readonly key: K;
  readonly reversed: boolean;
  /** The held order, by Instance ID, while the sort control holds it; null while it orders. */
  readonly held: readonly string[] | null;
}

/** AVIEW, Assignment groups: what a sort control orders by; `value` is the value that Shade by names. */
export type BadgeSortKey = 'value' | 'exhaustion' | 'recovery';
export type BadgeSort = HeldSort<BadgeSortKey>;
export const DEFAULT_SORT: BadgeSort = { key: 'value', reversed: false, held: null };

export function sortLabel(key: BadgeSortKey, shade: BadgeValue): string {
  switch (key) {
    case 'value':
      return badgeValueLabel(shade);
    case 'exhaustion':
      return 'Exh.';
    case 'recovery':
      return 'Turns';
  }
}

export function sortTooltip(key: BadgeSortKey, shade: BadgeValue): string {
  switch (key) {
    case 'value':
      return `Order by ${badgeValueName(shade)}, highest first`;
    case 'exhaustion':
      return 'Order by exhaustion, lowest first';
    case 'recovery':
      return 'Order by Recovery turns remaining, fewest first';
  }
}

/** AVIEW, Assignment groups: Recovery turns remaining orders only Recovery. */
export function sortKeys(group: GroupId): readonly BadgeSortKey[] {
  return group === 'recovery' ? ['value', 'exhaustion', 'recovery'] : ['value', 'exhaustion'];
}

/**
 * AVIEW, Assignment groups: pressing the chosen order again reverses it, and another order starts unreversed; while the
 * order is held, any order orders again, the chosen one keeping its direction.
 */
export function pressHeldSort<K>(current: HeldSort<K>, key: K): HeldSort<K> {
  if (key !== current.key) {
    return { key, reversed: false, held: null };
  }
  return { key, reversed: current.held === null ? !current.reversed : current.reversed, held: null };
}

/**
 * AVIEW, Assignment groups: the Hold button holds `shown`, the order the Agent badges stand in now, so that they are not
 * ordered again; pressed again, it orders by the chosen order again.
 */
export function pressHold<K>(current: HeldSort<K>, shown: readonly string[]): HeldSort<K> {
  return { ...current, held: current.held === null ? [...shown] : null };
}

/**
 * AVIEW, Assignment groups: the Agent badges in a held order, those it does not hold, i.e. Agents that joined the group
 * since, last by Instance ID.
 */
export function holdOrder<T extends { readonly id: string }>(
  agents: readonly T[],
  held: readonly string[],
): T[] {
  const place = new Map(held.map((id, at) => [id, at]));
  const at = (agent: T) => place.get(agent.id) ?? Number.MAX_SAFE_INTEGER;
  return [...agents].sort((a, b) => at(a) - at(b) || byInstanceId(a.id, b.id));
}

/** Instance IDs in their creation order, e.g. agent-9 before agent-10. */
export function byInstanceId(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true });
}

/**
 * AVIEW, Assignment groups: the badges in the held order while there is one, and otherwise by a value, the lowest or the
 * highest first, the other way when reversed, and ties by Instance ID either way.
 */
export function orderBadges<T extends { readonly id: string }>(
  agents: readonly T[],
  sort: Pick<HeldSort<unknown>, 'reversed' | 'held'>,
  value: (agent: T) => number,
  lowestFirst: boolean,
): T[] {
  if (sort.held !== null) {
    return holdOrder(agents, sort.held);
  }
  const up = lowestFirst !== sort.reversed;
  return [...agents].sort(
    (a, b) => (up ? value(a) - value(b) : value(b) - value(a)) || byInstanceId(a.id, b.id),
  );
}

type Sortable = Valued & Pick<AgentView, 'id' | 'recoveryTurnsRemaining'>;

/**
 * AVIEW, Assignment groups: the value that Shade by names highest first, exhaustion lowest first, or Recovery turns
 * remaining fewest first, an Agent without them last.
 */
export function sortBadges<T extends Sortable>(
  agents: readonly T[],
  sort: BadgeSort,
  shade: BadgeValue,
): T[] {
  switch (sort.key) {
    case 'value':
      return orderBadges(agents, sort, (agent) => badgeValueOf(agent, shade), false);
    case 'exhaustion':
      return orderBadges(agents, sort, (agent) => agent.exhaustion, true);
    case 'recovery':
      return orderBadges(
        agents,
        sort,
        (agent) => agent.recoveryTurnsRemaining ?? Number.MAX_SAFE_INTEGER,
        true,
      );
  }
}

/**
 * AVIEW, Selecting and dragging: a click adds the Agent to the selection, or removes it when it is selected, so that the
 * Player picks many Agents without holding a key.
 */
export function clickSelection(selected: readonly string[], agent: string): string[] {
  return selected.includes(agent) ? selected.filter((id) => id !== agent) : [...selected, agent];
}

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** AVIEW, Selecting and dragging: the rectangle between two corners, whichever way it was drawn. */
export function rectangleOf(x1: number, y1: number, x2: number, y2: number): Box {
  return { left: Math.min(x1, x2), top: Math.min(y1, y2), right: Math.max(x1, x2), bottom: Math.max(y1, y2) };
}

/** AVIEW, Selecting and dragging: whether the rectangle of a drag from the empty grid touches an Agent badge's box. */
export function touches(rectangle: Box, box: Box): boolean {
  return (
    box.right > rectangle.left &&
    box.left < rectangle.right &&
    box.bottom > rectangle.top &&
    box.top < rectangle.bottom
  );
}

/** AVIEW, Selecting and dragging: the drop targets. */
export type DropTarget =
  | { readonly kind: 'assign'; readonly assignment: OrderAssignment }
  | { readonly kind: 'investigation'; readonly investigation: string }
  | { readonly kind: 'newInvestigation' }
  | { readonly kind: 'newMission' };

/** A drop target as one key, e.g. "assign:Training", for the data attribute of its element. */
export function targetKey(target: DropTarget): string {
  switch (target.kind) {
    case 'assign':
      return `assign:${target.assignment}`;
    case 'investigation':
      return `investigation:${target.investigation}`;
    default:
      return target.kind;
  }
}

export function targetOfKey(key: string): DropTarget | null {
  const [kind, value] = key.split(':');
  if (kind === 'assign' && (value === 'Standby' || value === 'Training' || value === 'Contracting')) {
    return { kind: 'assign', assignment: value };
  }
  if (kind === 'investigation' && value !== undefined && value !== '') {
    return { kind: 'investigation', investigation: value };
  }
  if (kind === 'newInvestigation' || kind === 'newMission') {
    return { kind };
  }
  return null;
}

/**
 * AVIEW, Selecting and dragging: the Player action of a drop, as Action preview takes it. A New target needs the Lead
 * or Mission site chosen from its picker.
 */
export function dropRequest(
  target: DropTarget,
  agents: readonly string[],
  choice: string | null,
): PlayerActionRequest | null {
  switch (target.kind) {
    case 'assign':
      return { name: 'assignAgents', args: { agents, assignment: target.assignment } };
    case 'investigation':
      return { name: 'assignAgentsToInvestigation', args: { investigation: target.investigation, agents } };
    case 'newInvestigation':
      return choice === null ? null : { name: 'startInvestigation', args: { lead: choice, agents } };
    case 'newMission':
      return choice === null ? null : { name: 'deployAgents', args: { missionSite: choice, agents } };
  }
}

/** The reason Action preview gives for rejecting a request, or null when it accepts it. */
export type Preview = (request: PlayerActionRequest) => string | null;

/**
 * AVIEW, Selecting and dragging: whether a drop target accepts the Agents, as Action preview reports it, and, for a New
 * target, the Leads or Active Mission sites its picker offers, i.e. each candidate that Action preview accepts. A New
 * target that accepts none gives the reason of the first candidate, or that there is none.
 */
export function judgeTarget(
  target: DropTarget,
  agents: readonly string[],
  candidates: readonly string[],
  preview: Preview,
): { readonly reason: string | null; readonly choices: readonly string[] } {
  if (target.kind === 'assign' || target.kind === 'investigation') {
    const request = dropRequest(target, agents, null);
    return { reason: request === null ? 'Unavailable.' : preview(request), choices: [] };
  }
  const reasons: string[] = [];
  const choices: string[] = [];
  for (const candidate of candidates) {
    const request = dropRequest(target, agents, candidate);
    const reason = request === null ? 'Unavailable.' : preview(request);
    if (reason === null) {
      choices.push(candidate);
    } else {
      reasons.push(reason);
    }
  }
  if (choices.length > 0) {
    return { reason: null, choices };
  }
  return {
    reason:
      reasons[0] ??
      (target.kind === 'newInvestigation'
        ? 'No Lead can be investigated now.'
        : 'No Mission site is Active.'),
    choices,
  };
}
