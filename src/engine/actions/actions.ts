/**
 * The Player API and Developer API actions other than Advance turn. Each validates every precondition against the
 * World state before it changes anything, so a rejected action changes nothing; each accepted action is one
 * Player action.
 */
import { isDraft, original, produce } from 'immer';
import { must } from '../../kernel/index.ts';
import type { ExplosiveGdr, GdrCatalog } from '../../gdr/index.ts';
import {
  agentName,
  agentNameParts,
  canTakeOrders,
  createAgent,
  drawAgentName,
  drawAgentPoints,
  isBaseAssignment,
  isFitForWork,
  recordParticipation,
  terminateAgent,
} from '../mechanics/agents/agents.ts';
import {
  agencyCaps,
  countDeployed,
  countServing,
  countTraining,
  countContracting,
} from '../mechanics/economy/economy.ts';
import {
  progressAfterLoss,
  progressOf,
  requiredProgressOutcome,
  requiredProgressRange,
} from '../mechanics/investigations/investigations.ts';
import {
  activeInvestigationOf,
  currentContractingCap,
  discoverLeads,
  leadAvailability,
} from '../mechanics/leads/leads.ts';
import {
  buyCost,
  equip,
  equipmentGdr,
  explosivesCarried,
  fallbacks,
  isItem,
  isTraded,
  returnItemsOf,
  saleValue,
  storageCount,
  storeBought,
  takeSold,
  unlockedEquipment,
  equippedCounts,
  type ItemEntry,
} from '../mechanics/equipment/equipment.ts';
import { isCapableForDeployment } from '../mechanics/missions/missions.ts';
import { seededRandom, type Random } from '../random.ts';
import { reject, type Rejection } from '../result.ts';
import type { ActionRecord } from '../rules.ts';
import { newInstanceId } from '../turn/advance.ts';
import {
  isServing,
  type Agent,
  type Assignment,
  type CurrentWorldState,
  type SimpleAssignment,
} from '../state/types.ts';

/** The names of the gameplay actions of `player.actions`, other than Advance turn. */
export const PLAYER_ACTIONS = [
  'assignAgents',
  'hireAgents',
  'dismissAgents',
  'purchaseUpgrade',
  'equipAgent',
  'equipAgents',
  'buyItems',
  'sellItems',
  'startInvestigation',
  'assignAgentsToInvestigation',
  'deployAgents',
] as const;
type PlayerActionName = (typeof PLAYER_ACTIONS)[number];

/** The names of the cheat operations of `developer.actions`. */
const DEVELOPER_ACTIONS = ['addMoney', 'addAgents', 'overrideRandomOutcome'] as const;
type DeveloperActionName = (typeof DEVELOPER_ACTIONS)[number];

const SIMPLE_ASSIGNMENTS: readonly string[] = ['Standby', 'Contracting', 'Training'];

type Args = Record<string, unknown>;

function isWhole(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function list(ids: readonly string[]): string {
  return ids.join(', ');
}

/** The preconditions every action with an `agents` parameter shares: a non-empty list of distinct Agents. */
function resolveAgents(world: CurrentWorldState, value: unknown): Agent[] | Rejection {
  if (!Array.isArray(value) || !value.every((item): item is string => typeof item === 'string')) {
    return reject('invalid_agents', 'The Agents must be given as a list of Instance IDs.', 'invalid_input');
  }
  if (value.length === 0) {
    return reject('agents_empty', 'No Agent was given.');
  }
  const duplicates = value.filter((item, index) => value.indexOf(item) !== index);
  if (duplicates.length > 0) {
    return reject(
      'agents_duplicate',
      `These Agents are listed more than once: ${list([...new Set(duplicates)])}.`,
    );
  }
  const unknown = value.filter((item) => world.agents[item] === undefined);
  if (unknown.length > 0) {
    return reject('agents_unknown', `These Instance IDs identify no Agent: ${list(unknown)}.`);
  }
  return value.map((item) => must(world.agents[item], 'Agent'));
}

function isRejected(value: unknown): value is Rejection {
  return typeof value === 'object' && value !== null && (value as { rejected?: unknown }).rejected === true;
}

function requireOrderable(agents: readonly Agent[]): Rejection | null {
  const blocked = agents.filter((agent) => !canTakeOrders(agent.state));
  return blocked.length > 0
    ? reject(
        'agents_cannot_be_ordered',
        `These Agents cannot be ordered: ${list(blocked.map((a) => agentName(a.constants)))}.`,
      )
    : null;
}

/** AGENT, Start-work gate: a new Work Assignment requires every Agent to be Fit to start work. */
function requireFitForWork(agents: readonly Agent[], gdrs: GdrCatalog): Rejection | null {
  const tired = agents.filter((agent) => !isFitForWork(agent.state, gdrs.agentParameters));
  return tired.length > 0
    ? reject(
        'agents_not_fit_for_work',
        `These Agents are not Fit to start work: their exhaustion is above ${gdrs.agentParameters.exhaustionWorkStartMax}, or they have health lost: ${list(tired.map((a) => agentName(a.constants)))}.`,
      )
    : null;
}

/**
 * MISSION, Deploying Agents: only an Agent who is Capable for deployment can be deployed, i.e. one who would be Able to
 * fight as soon as their Tactical combat starts.
 */
function requireCapable(agents: readonly Agent[], gdrs: GdrCatalog): Rejection | null {
  const unfit = agents.filter((agent) => !isCapableForDeployment(agent.state, gdrs));
  return unfit.length > 0
    ? reject(
        'agents_incapacitated',
        `These Agents would be Incapacitated as soon as the Tactical combat starts, so they cannot be deployed: ${list(unfit.map((a) => agentName(a.constants)))}.`,
      )
    : null;
}

/**
 * AGENT, Agents that can take orders, From away: an Agent on Contracting or an Investigation can only be recalled to
 * Standby, so Contracting, Training, an Investigation, and deployment each require a Base Assignment.
 */
function requireInBase(agents: readonly Agent[]): Rejection | null {
  const away = agents.filter((agent) => !isBaseAssignment(agent.state.assignment));
  return away.length > 0
    ? reject(
        'agents_not_in_base',
        `These Agents are on Contracting or an Investigation and can only be recalled to Standby: ${list(away.map((a) => agentName(a.constants)))}.`,
      )
    : null;
}

/**
 * The Investigations that members leave in one Player action, each with what INVSTG, Progress loss reads of the
 * World state in which the action is requested: the members At assignment and what each brings.
 */
type Leaving = Map<string, ReadonlyMap<string, number>>;

/**
 * Gives an Agent a new Current assignment. An Agent that leaves an Investigation is recorded in its Participation
 * history, and the Investigation is noted, with its members At assignment before any change of the action, so that
 * it can lose progress and become Abandoned after all changes of the action.
 */
function leaveCurrentTeam(world: CurrentWorldState, agent: Agent, left: Leaving, gdrs: GdrCatalog): void {
  const assignment = agent.state.assignment;
  if (assignment?.kind === 'Investigation') {
    const investigation = must(world.investigations[assignment.investigation], 'Investigation of an Agent');
    if (!left.has(investigation.id)) {
      left.set(
        investigation.id,
        new Map(
          investigation.state.currentTeam
            .map((id) => must(world.agents[id], `Agent ${id}`))
            .filter((member) => member.state.status === 'AtAssignment')
            .map((member) => [member.id, progressOf(member.state, gdrs)]),
        ),
      );
    }
    investigation.state.currentTeam = investigation.state.currentTeam.filter((id) => id !== agent.id);
    recordParticipation(agent.state, 'Investigation', investigation.id);
  }
}

/**
 * INVSTG, Progress loss, then Abandonment: once for each Investigation that members left in this Player action,
 * after all of the action's other changes.
 */
function settleLeftInvestigations(world: CurrentWorldState, left: Leaving): void {
  for (const [id, before] of left) {
    const investigation = must(world.investigations[id], 'Investigation');
    if (investigation.state.lifecycle !== 'Active') {
      continue;
    }
    let broughtBefore = 0;
    let broughtAfter = 0;
    for (const [member, brings] of before) {
      broughtBefore += brings;
      if (investigation.state.currentTeam.includes(member)) {
        broughtAfter += brings;
      }
    }
    investigation.state.progress = progressAfterLoss(
      investigation.state.progress,
      broughtBefore,
      broughtAfter,
    );
    if (investigation.state.currentTeam.length === 0) {
      investigation.state.lifecycle = 'Abandoned';
    }
  }
}

function addAgent(world: CurrentWorldState, gdrs: GdrCatalog, hired: boolean): void {
  // EQUIP, Equipment of new and departing Agents: an Agent that hireAgents hires wears the Fallback Weapon in place of
  // the AgentArchetype's `weapon`, so that the Agency arms it from Storage.
  const weapon = hired ? gdrs.combatParameters.fallbackWeapon : gdrs.agentArchetype.weapon;
  const id = newInstanceId(world, 'agent');
  const agent = createAgent({
    id,
    agencyId: world.agency.id,
    turn: world.turn,
    initialRoster: false,
    archetype: gdrs.agentArchetype,
    attributeParameters: gdrs.attributeParameters,
    attributePoints: drawAgentPoints({
      campaignSeed: world.seed,
      id,
      archetype: gdrs.agentArchetype,
      attributeParameters: gdrs.attributeParameters,
      overrides: world.randomOverrides,
    }),
    weapon: must(gdrs.weapons.get(weapon), 'Weapon of a new Agent'),
    armor: must(gdrs.armors.get(gdrs.agentArchetype.armor), 'Armor of the AgentArchetype'),
    name: drawAgentName({
      campaignSeed: world.seed,
      id,
      nameLists: gdrs.nameLists,
      femaleNamePercent: gdrs.agentParameters.femaleNamePercent,
      overrides: world.randomOverrides,
    }),
  });
  world.agents[agent.id] = agent;
}

// ---- Player actions ------------------------------------------------------------------------------

/** AGENT, Assigning Agents; ECON, Caps on assigning Agents. */
function assignAgents(world: CurrentWorldState, args: Args, gdrs: GdrCatalog): Rejection | null {
  const agents = resolveAgents(world, args['agents']);
  if (isRejected(agents)) {
    return agents;
  }
  const assignment = args['assignment'];
  if (typeof assignment !== 'string' || !SIMPLE_ASSIGNMENTS.includes(assignment)) {
    return reject('invalid_assignment', 'The assignment must be Standby, Contracting, or Training.');
  }
  const blocked = requireOrderable(agents);
  if (blocked) {
    return blocked;
  }
  const already = agents.filter((agent) => agent.state.assignment?.kind === assignment);
  if (already.length > 0) {
    return reject(
      'already_assigned',
      `These Agents already have the Current assignment ${assignment}: ${list(already.map((a) => agentName(a.constants)))}.`,
    );
  }
  if (assignment === 'Contracting' || assignment === 'Training') {
    const tired = requireFitForWork(agents, gdrs) ?? requireInBase(agents);
    if (tired) {
      return tired;
    }
  }
  if (assignment === 'Training') {
    const training = countTraining(Object.values(world.agents).map((agent) => agent.state));
    const cap = agencyCaps(gdrs.economy, gdrs.upgrades, world.agency.state.acquisitions).trainingCap;
    if (training + agents.length > cap) {
      return reject(
        'training_cap',
        `Ordering ${agents.length} more to Training would exceed the Training cap: ${training} of ${cap} places are taken.`,
      );
    }
  }
  // ECON, Caps on assigning Agents: the Contracting cap.
  if (assignment === 'Contracting') {
    const contracting = countContracting(Object.values(world.agents).map((agent) => agent.state));
    const cap = currentContractingCap(world, gdrs);
    if (contracting + agents.length > cap) {
      return reject(
        'contracting_cap',
        cap === 0
          ? 'Contracting is not unlocked: the Contracting cap is 0.'
          : `Ordering ${agents.length} more to Contracting would exceed the Contracting cap: ${contracting} of ${cap} places are taken.`,
      );
    }
  }
  const left: Leaving = new Map();
  for (const agent of agents) {
    leaveCurrentTeam(world, agent, left, gdrs);
    const newAssignment: Assignment = { kind: assignment as SimpleAssignment };
    // AGENT, Transit rule: a move between Base Assignments travels nowhere and is At assignment at once.
    const withinBase = isBaseAssignment(agent.state.assignment) && isBaseAssignment(newAssignment);
    agent.state.assignment = newAssignment;
    agent.state.status = withinBase ? 'AtAssignment' : 'InTransit';
  }
  settleLeftInvestigations(world, left);
  return null;
}

/** ECON, Hiring Agents: `count` Agents in one Player action, rejected as a whole when they do not all fit. */
function hireAgents(world: CurrentWorldState, args: Args, gdrs: GdrCatalog): Rejection | null {
  const count = args['count'];
  if (!isWhole(count) || count < 1) {
    return reject('invalid_count', 'The count must be a whole number of at least 1.', 'invalid_input');
  }
  const cost = count * gdrs.economy.hireCost;
  if (!Number.isSafeInteger(cost) || world.agency.state.money < cost) {
    return reject(
      'not_enough_money',
      `Hiring ${count} ${count === 1 ? 'Agent costs' : 'Agents costs'} ${cost} and the Agency has ${world.agency.state.money}.`,
    );
  }
  // Nothing has changed yet in this action, so the state it started from gives the same count without a draft per Agent.
  const agents = isDraft(world.agents)
    ? must(original(world.agents), 'Agents before the action')
    : world.agents;
  const serving = countServing(Object.values(agents).map((agent) => agent.state));
  const cap = agencyCaps(gdrs.economy, gdrs.upgrades, world.agency.state.acquisitions).agentCap;
  if (serving + count > cap) {
    return reject(
      'agent_cap',
      `The Agency employs ${serving} Agents, so hiring ${count} would pass the Agent cap of ${cap}.`,
    );
  }
  world.agency.state.money -= cost;
  for (let i = 0; i < count; i += 1) {
    addAgent(world, gdrs, true);
  }
  // EQUIP, Equipment of new and departing Agents: a hired Agent brings no Ammo.
  return null;
}

/** ECON, Dismissing Agents. */
function dismissAgents(world: CurrentWorldState, args: Args, gdrs: GdrCatalog): Rejection | null {
  const agents = resolveAgents(world, args['agents']);
  if (isRejected(agents)) {
    return agents;
  }
  const notServing = agents.filter((agent) => !isServing(agent.state));
  if (notServing.length > 0) {
    return reject(
      'agents_not_serving',
      `These Agents are not Serving: ${list(notServing.map((a) => agentName(a.constants)))}.`,
    );
  }
  const inTransit = agents.filter((agent) => agent.state.status === 'InTransit');
  if (inTransit.length > 0) {
    return reject(
      'agents_in_transit',
      `These Agents are In transit: ${list(inTransit.map((a) => agentName(a.constants)))}.`,
    );
  }
  const busy = agents.filter((agent) => agent.state.assignment?.kind !== 'Standby');
  if (busy.length > 0) {
    return reject(
      'agents_not_on_standby',
      `These Agents are not on Standby: ${list(busy.map((a) => agentName(a.constants)))}.`,
    );
  }
  for (const agent of agents) {
    // AGENT, Service record: Turn terminated is the Turn in which dismissAgents dismissed them.
    terminateAgent(agent.state, 'Dismissed', world.turn);
    // EQUIP, Equipment of new and departing Agents: a Dismissed Agent's Items go into Storage.
    returnItemsOf(world, agent.state, gdrs);
  }
  return null;
}

/** EQUIP, Equipping Agents. */
function equipAgent(world: CurrentWorldState, args: Args, gdrs: GdrCatalog): Rejection | null {
  const agent = typeof args['agent'] === 'string' ? world.agents[args['agent']] : undefined;
  if (agent === undefined) {
    return reject('agents_unknown', 'That Instance ID identifies no Agent.');
  }
  if (!isServing(agent.state)) {
    return reject('agents_not_serving', `${agentName(agent.constants)} is not Serving.`);
  }
  const id = args['equipment'];
  const gdr = typeof id === 'string' ? equipmentGdr(gdrs, id) : undefined;
  if (gdr === undefined) {
    return reject('unknown_equipment', 'That identifier names no Weapon, Armor, or Explosive.');
  }
  const { count } = args;
  if (gdr.type === 'Explosive') {
    return carryExplosives(world, agent, gdr, count, gdrs);
  }
  if (count !== undefined) {
    return reject(
      'invalid_count',
      'A count can be given only of an Explosive: an Agent has one Weapon and one Armor.',
      'invalid_input',
    );
  }
  if (agent.state.weapon === gdr.id || agent.state.armor === gdr.id) {
    return reject('already_equipped', `${agentName(agent.constants)} already wears the ${gdr.name}.`);
  }
  const { weapon, armor } = fallbacks(gdrs);
  const isFallback = gdr.id === weapon.id || gdr.id === armor.id;
  if (!isFallback && (!isItem(gdr) || storageCount(world, gdr.id) < 1)) {
    return reject('not_in_storage', `Storage holds no ${gdr.name}.`);
  }
  equip(world, agent.state, gdr, 1, gdrs);
  return null;
}

/** EQUIP, Equipping Agents: `count` is how many of the Explosive the Agent carries afterwards. */
function carryExplosives(
  world: CurrentWorldState,
  agent: Agent,
  explosive: ExplosiveGdr,
  count: unknown,
  gdrs: GdrCatalog,
): Rejection | null {
  if (!isWhole(count) || count < 0) {
    return reject(
      'invalid_count',
      'How many of an Explosive an Agent carries must be a whole number of at least 0.',
      'invalid_input',
    );
  }
  const name = agentName(agent.constants);
  const had = agent.state.explosives[explosive.id] ?? 0;
  if (count === had) {
    return reject('already_equipped', `${name} already carries ${count} of the ${explosive.name}.`);
  }
  if (count > had) {
    const { explosivesPerAgent } = gdrs.equipment;
    if (explosivesCarried(agent.state) - had + count > explosivesPerAgent) {
      return reject('too_many_explosives', `An Agent carries at most ${explosivesPerAgent} Explosives.`);
    }
    if (!isItem(explosive) || storageCount(world, explosive.id) < count - had) {
      return reject('not_in_storage', `Storage holds too few of the ${explosive.name}.`);
    }
  }
  equip(world, agent.state, explosive, count, gdrs);
  return null;
}

/**
 * EQUIP, Equipping Agents: `equipAgents` applies its entries in order, each as `equipAgent` on what the entries before
 * it left. A rejected entry rejects the action, and the caller then discards every change, so it equips nothing.
 */
function equipAgents(world: CurrentWorldState, args: Args, gdrs: GdrCatalog): Rejection | null {
  const changes = args['changes'];
  if (!Array.isArray(changes) || changes.length === 0) {
    return reject('invalid_changes', 'The changes must be a non-empty list of entries.', 'invalid_input');
  }
  for (const raw of changes as unknown[]) {
    const entry = raw as { agent?: unknown; equipment?: unknown; count?: unknown } | null;
    if (typeof entry?.agent !== 'string' || typeof entry.equipment !== 'string') {
      return reject(
        'invalid_changes',
        'Each entry names an Agent and a Weapon, Armor, or Explosive.',
        'invalid_input',
      );
    }
    const { agent, equipment, count } = entry;
    const rejection = equipAgent(world, { agent, equipment, count }, gdrs);
    if (rejection !== null) {
      return rejection;
    }
  }
  return null;
}

/** The entries of `buyItems` and `sellItems`: Items or AmmoTypes, each named once, with whole counts of at least 1. */
function resolveEntries(value: unknown, gdrs: GdrCatalog): ItemEntry[] | Rejection {
  if (!Array.isArray(value) || value.length === 0) {
    return reject('invalid_items', 'The items must be a non-empty list of entries.', 'invalid_input');
  }
  const entries: ItemEntry[] = [];
  for (const raw of value as unknown[]) {
    const entry = raw as { id?: unknown; count?: unknown } | null;
    if (typeof entry?.id !== 'string' || !isWhole(entry.count) || entry.count < 1) {
      return reject(
        'invalid_items',
        'Each entry names an Item or AmmoType and a count of at least 1.',
        'invalid_input',
      );
    }
    if (!isTraded(gdrs, entry.id)) {
      return reject('unknown_item', `${entry.id} is no Item or AmmoType.`);
    }
    if (entries.some((other) => other.id === entry.id)) {
      return reject('items_duplicate', `${entry.id} is listed more than once.`);
    }
    entries.push({ id: entry.id, count: entry.count });
  }
  return entries;
}

/** EQUIP, Buying Items. */
function buyItems(world: CurrentWorldState, args: Args, gdrs: GdrCatalog): Rejection | null {
  const entries = resolveEntries(args['items'], gdrs);
  if (isRejected(entries)) {
    return entries;
  }
  const unlocked = unlockedEquipment(world, gdrs);
  const locked = entries.filter((entry) => !unlocked.has(entry.id));
  if (locked.length > 0) {
    return reject('not_unlocked', `These cannot be bought yet: ${list(locked.map((entry) => entry.id))}.`);
  }
  const cost = buyCost(entries, gdrs);
  if (world.agency.state.money < cost) {
    return reject(
      'not_enough_money',
      `The purchase costs ${cost} and the Agency has ${world.agency.state.money}.`,
    );
  }
  world.agency.state.money -= cost;
  storeBought(world, entries);
  return null;
}

/** EQUIP, Selling Items. */
function sellItems(world: CurrentWorldState, args: Args, gdrs: GdrCatalog): Rejection | null {
  const entries = resolveEntries(args['items'], gdrs);
  if (isRejected(entries)) {
    return entries;
  }
  const takeEquipped = args['takeEquipped'] === true;
  const equipped = equippedCounts(
    Object.values(world.agents).map((agent) => agent.state),
    gdrs,
  );
  for (const entry of entries) {
    const held = storageCount(world, entry.id);
    const limit = takeEquipped && !gdrs.ammoTypes.has(entry.id) ? held + (equipped.get(entry.id) ?? 0) : held;
    if (entry.count > limit) {
      return reject(
        held < entry.count && (equipped.get(entry.id) ?? 0) > 0 && !takeEquipped
          ? 'items_equipped'
          : 'not_enough_items',
        `The Agency cannot sell ${entry.count} of ${entry.id}; it has ${limit} to sell.`,
      );
    }
  }
  const value = saleValue(entries, gdrs);
  takeSold(world, entries, gdrs);
  world.agency.state.money += value;
  return null;
}

/** ECON, Purchasing Upgrades and Upgrade effects. */
function purchaseUpgrade(world: CurrentWorldState, args: Args, gdrs: GdrCatalog): Rejection | null {
  const upgrade = gdrs.upgrades.find((item) => item.id === args['upgrade']);
  if (upgrade === undefined) {
    return reject('unknown_upgrade', 'That identifier names no Upgrade.');
  }
  const acquisitions = world.agency.state.acquisitions[upgrade.id] ?? 0;
  if (upgrade.maxAcquisitions !== null && acquisitions >= upgrade.maxAcquisitions) {
    return reject(
      'max_acquisitions_reached',
      `${upgrade.name} has reached its maximum of ${upgrade.maxAcquisitions} acquisitions.`,
    );
  }
  if (world.agency.state.money < upgrade.price) {
    return reject(
      'not_enough_money',
      `${upgrade.name} costs ${upgrade.price} and the Agency has ${world.agency.state.money}.`,
    );
  }
  world.agency.state.money -= upgrade.price;
  world.agency.state.acquisitions[upgrade.id] = (world.agency.state.acquisitions[upgrade.id] ?? 0) + 1;
  // No Upgrade changes a stored value beyond the Acquisitions; see ECON, Upgrade effects.
  return null;
}

/** INVSTG, Starting an Investigation. */
function startInvestigation(
  world: CurrentWorldState,
  args: Args,
  gdrs: GdrCatalog,
  random: Random | null,
): Rejection | null {
  const lead = gdrs.leads.find((item) => item.id === args['lead']);
  const availability = lead === undefined ? null : leadAvailability(lead, world, gdrs.missionSiteArchetypes);
  // Condition 1: an undiscovered Lead is rejected with the same error as an unknown one, so that the rejection does
  // not reveal whether it exists; see LEAD, Lead discovery.
  if (lead === undefined || availability === null || !availability.discovered) {
    return reject('unknown_lead', 'That identifier names no discovered Lead.');
  }
  // LEAD, Player-visible information: the rejection says only that the Lead is not available, never why.
  if (!availability.available) {
    return reject('lead_not_available', `${lead.name} is not available.`);
  }
  const active = activeInvestigationOf(lead.id, world.investigations);
  if (active !== null) {
    return reject(
      'lead_has_active_investigation',
      `${lead.name} already has the Active Investigation ${active.id}.`,
    );
  }
  const agents = resolveAgents(world, args['agents']);
  if (isRejected(agents)) {
    return agents;
  }
  const blocked = requireOrderable(agents) ?? requireFitForWork(agents, gdrs) ?? requireInBase(agents);
  if (blocked) {
    return blocked;
  }
  // INVSTG, Required progress range and outcome: drawn only by a successful startInvestigation.
  const range = requiredProgressRange(lead.requiredProgress, gdrs.investigationParameters);
  const actualRequiredProgress = (random ?? seededRandom(world.rng, world.randomOverrides)).uniform(
    requiredProgressOutcome(lead.id),
    range.min,
    range.max,
  );
  const id = newInstanceId(world, 'investigation');
  // Every Agent is on a Base Assignment, so none leaves another Investigation.
  for (const agent of agents) {
    agent.state.assignment = { kind: 'Investigation', investigation: id };
    agent.state.status = 'InTransit';
  }
  world.investigations[id] = {
    id,
    archetype: gdrs.investigationArchetype.id,
    constants: { lead: lead.id, turnStarted: world.turn, actualRequiredProgress },
    state: {
      lifecycle: 'Active',
      progress: 0,
      assessed: false,
      currentTeam: agents.map((agent) => agent.id),
    },
  };
  return null;
}

/** INVSTG, Assigning Agents to an Investigation. */
function assignAgentsToInvestigation(
  world: CurrentWorldState,
  args: Args,
  gdrs: GdrCatalog,
): Rejection | null {
  const investigationId = args['investigation'];
  const investigation =
    typeof investigationId === 'string' ? world.investigations[investigationId] : undefined;
  if (investigation === undefined) {
    return reject('unknown_investigation', 'That Instance ID identifies no Investigation.');
  }
  if (investigation.state.lifecycle !== 'Active') {
    return reject(
      'investigation_not_active',
      `Investigation ${investigation.id} is ${investigation.state.lifecycle}.`,
    );
  }
  const agents = resolveAgents(world, args['agents']);
  if (isRejected(agents)) {
    return agents;
  }
  const blocked = requireOrderable(agents);
  if (blocked) {
    return blocked;
  }
  const members = agents.filter((agent) => investigation.state.currentTeam.includes(agent.id));
  if (members.length > 0) {
    return reject(
      'already_in_current_team',
      `These Agents already belong to its Current team: ${list(members.map((a) => agentName(a.constants)))}.`,
    );
  }
  const tired = requireFitForWork(agents, gdrs) ?? requireInBase(agents);
  if (tired) {
    return tired;
  }
  // Every Agent is on a Base Assignment, so none leaves another Investigation.
  for (const agent of agents) {
    agent.state.assignment = { kind: 'Investigation', investigation: investigation.id };
    agent.state.status = 'InTransit';
    investigation.state.currentTeam.push(agent.id);
  }
  return null;
}

/** MISSION, Deploying Agents. */
function deployAgents(world: CurrentWorldState, args: Args, gdrs: GdrCatalog): Rejection | null {
  const siteId = args['missionSite'];
  const site = typeof siteId === 'string' ? world.missionSites[siteId] : undefined;
  if (site === undefined) {
    return reject('unknown_mission_site', 'That Instance ID identifies no Mission site.');
  }
  if (site.state.lifecycle !== 'Active') {
    return reject(
      'mission_site_not_active',
      `Mission site ${site.id} is ${site.state.lifecycle}, not Active.`,
    );
  }
  const agents = resolveAgents(world, args['agents']);
  if (isRejected(agents)) {
    return agents;
  }
  // Condition 6: an Agent that cannot be assigned, e.g. one In transit, cannot be deployed.
  // Condition 7: only an Agent on a Base Assignment can be deployed.
  const blocked = requireOrderable(agents) ?? requireInBase(agents);
  if (blocked) {
    return blocked;
  }
  const deployed = countDeployed(Object.values(world.agents).map((agent) => agent.state));
  const cap = agencyCaps(gdrs.economy, gdrs.upgrades, world.agency.state.acquisitions).transportCap;
  if (deployed + agents.length > cap) {
    return reject(
      'transport_cap',
      `Deploying ${agents.length} more would exceed the Transport cap: ${deployed} of ${cap} places are taken.`,
    );
  }
  // MISSION, Deploying Agents, Team limit: the most Agents that the Combat map of the Mission site has room for.
  const { teamLimit } = must(
    gdrs.missionSiteArchetypes.find((archetype) => archetype.id === site.archetype),
    `MissionSiteArchetype ${site.archetype}`,
  );
  if (agents.length > teamLimit) {
    return reject(
      'team_limit',
      `At most ${teamLimit} Agents can be deployed to this Mission site, and ${agents.length} are given.`,
    );
  }
  const incapable = requireCapable(agents, gdrs);
  if (incapable) {
    return incapable;
  }
  const id = newInstanceId(world, 'mission');
  const team = agents.map((agent) => agent.id);
  site.state.lifecycle = 'Deployed';
  world.missions[id] = {
    id,
    archetype: gdrs.missionArchetype.id,
    constants: { missionSite: site.id, turnDeployed: world.turn, teamSent: team },
    state: { lifecycle: 'Deployed', currentTeam: [...team] },
  };
  for (const agent of agents) {
    agent.state.assignment = { kind: 'Deployed', mission: id };
    agent.state.status = 'AtAssignment';
  }
  return null;
}

// ---- Cheat operations ----------------------------------------------------------------------------

/** ECON, Adding money. */
function addMoney(world: CurrentWorldState, args: Args): Rejection | null {
  const amount = args['amount'];
  if (!isWhole(amount) || amount === 0) {
    return reject('invalid_amount', 'The amount must be a whole number other than 0.', 'invalid_input');
  }
  // ECON, Agency properties: money is at least 0 in every Campaign without a Campaign ending.
  if (world.agency.state.money + amount < 0) {
    return reject(
      'negative_money',
      `Removing ${-amount} money would leave negative money: the Agency has ${world.agency.state.money}.`,
    );
  }
  if (!Number.isSafeInteger(world.agency.state.money + amount)) {
    return reject(
      'amount_too_large',
      'That amount would take money beyond the supported range.',
      'invalid_input',
    );
  }
  world.agency.state.money += amount;
  return null;
}

/** AGENT, Adding Agents. */
function addAgents(world: CurrentWorldState, args: Args, gdrs: GdrCatalog): Rejection | null {
  const count = args['count'];
  if (!isWhole(count) || count < 1) {
    return reject('invalid_count', 'The count must be a whole number of at least 1.', 'invalid_input');
  }
  if (!Number.isSafeInteger((world.nextInstanceNumbers['agent'] ?? 1) + count)) {
    return reject(
      'count_too_large',
      'That count would take Instance IDs beyond the supported range.',
      'invalid_input',
    );
  }
  for (let i = 0; i < count; i += 1) {
    addAgent(world, gdrs, false);
  }
  return null;
}

/** The named random outcomes an override can fix, with the kind of value each takes. */
const OUTCOME_PATTERNS: readonly {
  readonly pattern: RegExp;
  readonly value: 'boolean' | 'whole' | 'text';
  readonly instance: 'agent' | 'newAgent' | 'lead' | 'faction';
}[] = [
  { pattern: /^agent\.trainingGain\.(.+)$/, value: 'boolean', instance: 'agent' },
  // AGENT, Agent names: the name of an Agent not created yet, by the Instance ID it will take.
  { pattern: /^agent\.name\.(agent-[1-9][0-9]*)$/, value: 'text', instance: 'newAgent' },

  { pattern: /^investigation\.requiredProgress\.(.+)$/, value: 'whole', instance: 'lead' },
  { pattern: /^faction\.(.+)\.levelDuration$/, value: 'whole', instance: 'faction' },
  { pattern: /^faction\.(.+)\.operationInterval$/, value: 'whole', instance: 'faction' },
  { pattern: /^faction\.(.+)\.operationLevel$/, value: 'whole', instance: 'faction' },
  { pattern: /^mission\.archetypeSelection\.(.+)$/, value: 'text', instance: 'faction' },
];

/** DEV, Random outcome overrides: the named random outcome takes the supplied value when it is next decided. */
function overrideRandomOutcome(world: CurrentWorldState, args: Args, gdrs: GdrCatalog): Rejection | null {
  const outcome = args['outcome'];
  const value = args['value'];
  if (typeof outcome !== 'string') {
    return reject('invalid_outcome', 'The random outcome must be named.', 'invalid_input');
  }
  for (const known of OUTCOME_PATTERNS) {
    const match = known.pattern.exec(outcome);
    if (match === null) {
      continue;
    }
    const instanceId = match[1] ?? '';
    const exists =
      known.instance === 'agent'
        ? world.agents[instanceId] !== undefined
        : known.instance === 'newAgent'
          ? world.agents[instanceId] === undefined
          : known.instance === 'lead'
            ? gdrs.leads.some((lead) => lead.id === instanceId)
            : world.factions[instanceId] !== undefined;
    if (!exists) {
      return reject(
        'unknown_instance',
        `${instanceId} identifies no Campaign instance or Lead that has this random outcome.`,
      );
    }
    const valid =
      known.value === 'boolean'
        ? typeof value === 'boolean'
        : known.value === 'whole'
          ? isWhole(value) && value >= 0
          : typeof value === 'string' && value.length > 0;
    if (!valid || (known.instance === 'newAgent' && agentNameParts(String(value), gdrs.nameLists) === null)) {
      return reject('invalid_value', 'That is not a possible value of this random outcome.', 'invalid_input');
    }
    world.randomOverrides = world.randomOverrides.filter((item) => item.outcome !== outcome);
    world.randomOverrides.push({ outcome, value: value as number | boolean | string });
    return null;
  }
  return reject('unknown_outcome', 'That names no random outcome.', 'invalid_input');
}

/**
 * Applies one action to Current world state. Returns a rejection when a precondition fails; the caller then
 * discards every change.
 */
export function applyGameAction(
  world: CurrentWorldState,
  record: ActionRecord,
  gdrs: GdrCatalog,
  random: Random | null = null,
): Rejection | null {
  const rejection = dispatchAction(world, record, gdrs, random);
  // LEAD, Lead discovery: `discovered_when` is evaluated in the World state that every Player action produces.
  if (rejection === null) {
    discoverLeads(world, gdrs.leads);
  }
  return rejection;
}

/** Thrown out of a check's draft so that Immer drops the draft without finishing it. */
const DISCARD_DRAFT = new Error('The checked draft is discarded');

/**
 * The rejection that applying one action other than Advance turn to Current world state would give, or null when it
 * would be accepted, changing nothing. The action runs on an Immer draft that is thrown away unfinished, so a check
 * copies only what the action touches. Lead discovery is left out: it follows an accepted action and rejects nothing.
 */
export function checkGameAction(
  world: CurrentWorldState,
  record: ActionRecord,
  gdrs: GdrCatalog,
): Rejection | null {
  let rejection: Rejection | null = null;
  try {
    produce(world, (draft) => {
      rejection = dispatchAction(draft, record, gdrs, null);
      throw DISCARD_DRAFT;
    });
  } catch (error) {
    if (error !== DISCARD_DRAFT) {
      throw error;
    }
  }
  return rejection;
}

function dispatchAction(
  world: CurrentWorldState,
  record: ActionRecord,
  gdrs: GdrCatalog,
  random: Random | null,
): Rejection | null {
  // ENDING, After a Campaign ending: every Player action is rejected, whatever else also fails.
  if (world.ending !== null) {
    return reject('campaign_ended', `The Campaign has ended in ${world.ending}.`, 'campaign_ended');
  }
  const args: Args =
    typeof record.args === 'object' && record.args !== null ? (record.args as Args) : ({} satisfies Args);
  if (record.surface === 'player') {
    // A Timeline entry written before hiring took a count names `hireAgent`, which hired one Agent.
    if (record.name === 'hireAgent') {
      return hireAgents(world, { count: 1 }, gdrs);
    }
    switch (record.name as PlayerActionName) {
      case 'assignAgents':
        return assignAgents(world, args, gdrs);
      case 'hireAgents':
        return hireAgents(world, args, gdrs);
      case 'dismissAgents':
        return dismissAgents(world, args, gdrs);
      case 'purchaseUpgrade':
        return purchaseUpgrade(world, args, gdrs);
      case 'equipAgent':
        return equipAgent(world, args, gdrs);
      case 'equipAgents':
        return equipAgents(world, args, gdrs);
      case 'buyItems':
        return buyItems(world, args, gdrs);
      case 'sellItems':
        return sellItems(world, args, gdrs);
      case 'startInvestigation':
        return startInvestigation(world, args, gdrs, random);
      case 'assignAgentsToInvestigation':
        return assignAgentsToInvestigation(world, args, gdrs);
      case 'deployAgents':
        return deployAgents(world, args, gdrs);
    }
  } else {
    switch (record.name as DeveloperActionName) {
      case 'addMoney':
        return addMoney(world, args);
      case 'addAgents':
        return addAgents(world, args, gdrs);
      case 'overrideRandomOutcome':
        return overrideRandomOutcome(world, args, gdrs);
    }
  }
  return reject('unknown_action', 'There is no such action.', 'invalid_input');
}
