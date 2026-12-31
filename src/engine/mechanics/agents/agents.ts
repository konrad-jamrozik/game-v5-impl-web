/**
 * AGENT (Agents): what an Agent is good at, by their Attributes, their Health and their exhaustion, which Agents can be
 * ordered, the start-work gate, the Work capacity, work exhaustion, what they learn, and Agent creation.
 */
import { EngineDefect, must, Rational, seedRng } from '../../../kernel/index.ts';
import type {
  AgentArchetypeGdr,
  AgentParametersGdr,
  ArmorGdr,
  AttributeParametersGdr,
  GdrCatalog,
  NameListGdr,
  WeaponGdr,
} from '../../../gdr/index.ts';
import { seededRandom, type RandomOverride } from '../../random.ts';
import type {
  Agent,
  AgentState,
  Assignment,
  AttributePoints,
  Enemy,
  GrowthRecord,
} from '../../state/types.ts';
import {
  ATTRIBUTES,
  allAt,
  averageLevel,
  levelOfPoints,
  mostHealthOf,
  pointsOfLevel,
  type Attribute,
  type Attributes,
} from '../tactical-combat/attributes.ts';
import { conditionOf } from '../tactical-combat/tactical-state.ts';
import { clampExhaustion, exhaustionOf, workCapacity } from './exhaustion.ts';

export { exhaustionOf, workCapacity };

/** The GDRs that tell what a person comes to: what a level costs, what it gives, and when somebody is out of a fight. */
export type PersonGdrs = Pick<
  GdrCatalog,
  'attributeParameters' | 'tacticalCombatParameters' | 'tacticalStrainParameters'
>;

/** The levels that the Attribute points of an Agent give, so that they are worked out once for each growth. */
const known = new WeakMap<AttributePoints, { readonly costs: AttributeParametersGdr; levels: Attributes }>();

/** ATTR, Attribute points: the level of an Agent in each of the twelve Attributes, in hundredths. */
export function attributesOf(
  agent: Pick<AgentState, 'attributePoints'>,
  { attributeParameters: costs }: Pick<GdrCatalog, 'attributeParameters'>,
): Attributes {
  const points = agent.attributePoints;
  const held = known.get(points);
  if (held?.costs === costs) {
    return held.levels;
  }
  const levels = Object.fromEntries(
    ATTRIBUTES.map((attribute) => [attribute, levelOfPoints(costs, points[attribute])]),
  ) as Record<Attribute, number>;
  known.set(points, { costs, levels });
  return levels;
}

/** ATTR, Average level: that of an Agent, in hundredths, by which their work, their Rank, and their order go. */
export const averageLevelOf = (
  agent: Pick<AgentState, 'attributePoints'>,
  gdrs: Pick<GdrCatalog, 'attributeParameters'>,
): number => averageLevel(attributesOf(agent, gdrs));

/** ATTR, Stats, Most Health: that of an Agent, in hundredths. */
export const mostHealthOfAgent = (
  agent: Pick<AgentState, 'attributePoints'>,
  gdrs: Pick<GdrCatalog, 'attributeParameters' | 'tacticalCombatParameters'>,
): number => mostHealthOf(gdrs.tacticalCombatParameters, attributesOf(agent, gdrs).toughness);

/** AGENT, Health: what is left of the Health of an Agent, their most Health less the Health lost, in hundredths. */
export const healthOfAgent = (
  agent: Pick<AgentState, 'attributePoints' | 'healthLostHundredths'>,
  gdrs: Pick<GdrCatalog, 'attributeParameters' | 'tacticalCombatParameters'>,
): number => mostHealthOfAgent(agent, gdrs) - agent.healthLostHundredths;

/** What a person brings into a fight, an Agent or an Enemy alike. */
export interface Person {
  /** Their level in each Attribute, in hundredths. */
  readonly attributes: Attributes;
  readonly mostHealthHundredths: number;
  readonly healthHundredths: number;
  readonly exactExhaustionHundredths: number;
  /** References to a Weapon GDR and an Armor GDR. */
  readonly weapon: string;
  readonly armor: string;
  /** How many of which Explosives they carry, by the identifier of each. */
  readonly explosives: Readonly<Record<string, number>>;
}

/** An Agent as a fight and the Combat rating (COMBAT) read them. */
export const personOfAgent = (
  agent: Pick<
    AgentState,
    | 'attributePoints'
    | 'healthLostHundredths'
    | 'exactExhaustionHundredths'
    | 'weapon'
    | 'armor'
    | 'explosives'
  >,
  gdrs: Pick<GdrCatalog, 'attributeParameters' | 'tacticalCombatParameters'>,
): Person => ({
  attributes: attributesOf(agent, gdrs),
  mostHealthHundredths: mostHealthOfAgent(agent, gdrs),
  healthHundredths: healthOfAgent(agent, gdrs),
  exactExhaustionHundredths: agent.exactExhaustionHundredths,
  weapon: agent.weapon,
  armor: agent.armor,
  explosives: agent.explosives,
});

/** An Enemy as a fight and the Combat rating (COMBAT) read them. */
export const personOfEnemy = (
  { archetype, state }: Pick<Enemy, 'archetype' | 'state'>,
  gdrs: Pick<GdrCatalog, 'tacticalCombatParameters' | 'enemyArchetypes'>,
): Person => {
  const { level, healthLostHundredths, exactExhaustionHundredths, weapon, armor } = state;
  const mostHealthHundredths = mostHealthOf(gdrs.tacticalCombatParameters, level);
  return {
    attributes: allAt(level),
    mostHealthHundredths,
    healthHundredths: mostHealthHundredths - healthLostHundredths,
    exactExhaustionHundredths,
    weapon,
    armor,
    explosives: must(gdrs.enemyArchetypes.get(archetype), `EnemyArchetype ${archetype}`).explosives,
  };
};

/** TCOMBAT, Combatants out of the fight: whether somebody would be Able to fight as they are, before any fight. */
export const isPersonAbleToFight = (
  person: Pick<Person, 'mostHealthHundredths' | 'healthHundredths' | 'exactExhaustionHundredths'>,
  gdrs: Pick<PersonGdrs, 'tacticalCombatParameters' | 'tacticalStrainParameters'>,
): boolean =>
  conditionOf(
    {
      mostHealthHundredths: person.mostHealthHundredths,
      healthHundredths: person.healthHundredths,
      exhaustionHundredths: person.exactExhaustionHundredths,
      unconscious: false,
    },
    { rules: gdrs.tacticalCombatParameters, strain: gdrs.tacticalStrainParameters },
  ) === 'ableToFight';

/** AGENT, Service record: an Agent who becomes Terminated loses their Assignment and records Turn terminated. */
export function terminateAgent(agent: AgentState, status: 'Killed' | 'Dismissed', turn: number): void {
  agent.status = status;
  agent.assignment = null;
  agent.turnTerminated = turn;
}

/** AGENT, Work contribution: what an Agent as good as an average new one brings, and what each level adds. */
interface WorkValues {
  readonly perAgent: number;
  readonly perLevel: number;
}

/**
 * AGENT, Work contribution: what an Agent brings to the work they are on, in the unit of `values`, exact and never
 * rounded: (per agent + per level × (Average level − level of an average new Agent)) × Work capacity.
 */
export const workContribution = (
  agent: Pick<AgentState, 'attributePoints' | 'exactExhaustionHundredths'>,
  { perAgent, perLevel }: WorkValues,
  gdrs: Pick<GdrCatalog, 'attributeParameters' | 'agentParameters' | 'agentArchetype'>,
): Rational =>
  Rational.from(
    BigInt(perAgent) * 100n +
      BigInt(perLevel) * BigInt(averageLevelOf(agent, gdrs) - gdrs.agentArchetype.level),
    100n,
  )
    .mul(workCapacity(exhaustionOf(agent), gdrs.agentParameters))
    .div(100);

/**
 * AGENT, Exhaustion and Exact exhaustion, statement 2: a rule that raises an Agent's exhaustion by a whole number of
 * points raises its Exact exhaustion by that number.
 */
export function addExhaustion(agent: Pick<AgentState, 'exactExhaustionHundredths'>, points: number): void {
  agent.exactExhaustionHundredths = clampExhaustion(agent.exactExhaustionHundredths + points * 100);
}

/**
 * AGENT, Start-work gate: an Agent is Fit to start work exactly when its exhaustion is at most
 * exhaustion_work_start_max and its health lost is 0.
 */
export function isFitForWork(
  agent: Pick<AgentState, 'exactExhaustionHundredths' | 'healthLostHundredths'>,
  parameters: AgentParametersGdr,
): boolean {
  return exhaustionOf(agent) <= parameters.exhaustionWorkStartMax && agent.healthLostHundredths === 0;
}

/** AGENT, Training growth: the Probability of the Training gain outcome is the Work capacity of the Agent. */
export const trainingGainProbability = (
  agent: Pick<AgentState, 'exactExhaustionHundredths'>,
  parameters: AgentParametersGdr,
): Rational => Rational.from(workCapacity(exhaustionOf(agent), parameters), 100);

/**
 * AGENT, Work exhaustion and Forced return: adds the exhaustion of one Advance turn of work, then reports whether the
 * Agent has reached exhaustion_work_limit. The caller moves the Agent to Standby when it is still on that Work
 * Assignment.
 */
export function applyWorkExhaustion(
  agent: Pick<AgentState, 'exactExhaustionHundredths'>,
  gained: number,
  parameters: AgentParametersGdr,
): boolean {
  addExhaustion(agent, gained);
  return exhaustionOf(agent) >= parameters.exhaustionWorkLimit;
}

/**
 * AGENT, Growth: raises each of the twelve Attributes of an Agent by so many Attribute points, and tells what came of
 * it.
 */
export function growAgent(
  agent: { readonly id: string; readonly state: AgentState },
  points: number,
  gdrs: Pick<GdrCatalog, 'attributeParameters'>,
): GrowthRecord {
  const before = attributesOf(agent.state, gdrs);
  if (points > 0) {
    const had = agent.state.attributePoints;
    agent.state.attributePoints = Object.fromEntries(
      ATTRIBUTES.map((attribute) => [attribute, had[attribute] + points]),
    ) as Record<Attribute, number>;
  }
  const after = attributesOf(agent.state, gdrs);
  const whole = (level: number): number => Math.floor(level / 100);
  return {
    agent: agent.id,
    points,
    averageLevel: averageLevel(after),
    reached: Object.fromEntries(
      ATTRIBUTES.filter((attribute) => whole(after[attribute]) > whole(before[attribute])).map(
        (attribute) => [attribute, whole(after[attribute])],
      ),
    ),
  };
}

/** AGENT, Agents that can take orders. */
export function canTakeOrders(agent: Pick<AgentState, 'status' | 'assignment'>): boolean {
  // AGENT, Agents that can take orders: At assignment, on Standby, Contracting, Training, or an Investigation. An
  // Agent In transit, whatever its Assignment, must arrive first; see AGENT, Transit rule, No orders in transit.
  if (agent.status !== 'AtAssignment' || agent.assignment === null) {
    return false;
  }
  const kind = agent.assignment.kind;
  return kind === 'Standby' || kind === 'Contracting' || kind === 'Training' || kind === 'Investigation';
}

/**
 * AGENT, Assignments: a Base Assignment is Standby or Training, carried out in the Agency's base. Moving between Base
 * Assignments takes no transit, and only an Agent on one can be deployed or given an Away Assignment. An Agent on an
 * Away Assignment, Contracting or an Investigation, can only be recalled to Standby.
 */
export function isBaseAssignment(assignment: Assignment | null): boolean {
  return assignment !== null && (assignment.kind === 'Standby' || assignment.kind === 'Training');
}

/**
 * AGENT, Agent statuses: a Serving Agent is In base exactly when it is At assignment on Standby or Training, or
 * Recovering, whatever its current health and exhaustion. A Terminated Agent is neither In base nor Away.
 */
export function isInBase(agent: Pick<AgentState, 'status' | 'assignment'>): boolean {
  return (
    agent.status === 'Recovering' || (agent.status === 'AtAssignment' && isBaseAssignment(agent.assignment))
  );
}

/**
 * AGENT, Agent statuses: a Serving Agent is Away exactly when it is not In base, i.e. In transit, Deployed, or At
 * assignment on Contracting or an Investigation.
 */
export function isAway(agent: Pick<AgentState, 'status' | 'assignment'>): boolean {
  const serving =
    agent.status === 'AtAssignment' || agent.status === 'InTransit' || agent.status === 'Recovering';
  return serving && !isInBase(agent);
}

/** AGENT, Agent names: an Agent name, the first name and last name joined by one space, or the first name alone. */
export function agentName(names: { readonly firstName: string; readonly lastName: string }): string {
  return names.lastName === '' ? names.firstName : `${names.firstName} ${names.lastName}`;
}

/** The name of the Agent name outcome of the Agent `id`, which an override names to fix it. */
function agentNameOutcome(id: string): string {
  return `agent.name.${id}`;
}

/** AGENT, Agent names: the first name and last name that give the Agent name `name`, or null when no NameList gives it. */
export function agentNameParts(
  name: string,
  nameLists: readonly NameListGdr[],
): { firstName: string; lastName: string } | null {
  for (const list of nameLists) {
    const pairs = [
      [list.maleFirstNames, list.maleLastNames],
      [list.femaleFirstNames, list.femaleLastNames],
    ] as const;
    for (const [firsts, lasts] of pairs) {
      for (const lastName of lasts) {
        const firstName =
          lastName === '' ? name : name.endsWith(` ${lastName}`) ? name.slice(0, -lastName.length - 1) : null;
        if (firstName !== null && firsts.includes(firstName)) {
          return { firstName, lastName };
        }
      }
    }
  }
  return null;
}

/**
 * AGENT, Agent names: the Agent name outcome of the new Agent `id`. It derives from a seed of its own, derived from the
 * Campaign seed and the Instance ID, so that naming an Agent changes no other random outcome and an Agent that a redone
 * creation makes again has the same name. A pending override of the outcome whose value is an Agent name that some
 * NameList gives fixes it; any other is discarded.
 */
export function drawAgentName(input: {
  campaignSeed: string;
  id: string;
  nameLists: readonly NameListGdr[];
  femaleNamePercent: number;
  overrides: RandomOverride[];
}): { firstName: string; lastName: string } {
  const outcome = agentNameOutcome(input.id);
  const index = input.overrides.findIndex((item) => item.outcome === outcome);
  if (index >= 0) {
    const [override] = input.overrides.splice(index, 1);
    const fixed =
      typeof override?.value === 'string' ? agentNameParts(override.value, input.nameLists) : null;
    if (fixed !== null) {
      return fixed;
    }
  }
  const random = seededRandom(seedRng(`${input.campaignSeed}\u0000agentName\u0000${input.id}`), []);
  const listId = random.weighted(
    `${outcome}.nameList`,
    input.nameLists.map((list) => [list.id, list.weight] as const),
  );
  const list = input.nameLists.find((candidate) => candidate.id === listId);
  if (list === undefined) {
    throw new EngineDefect(`No NameList ${listId}`);
  }
  const woman = random.chance(`${outcome}.woman`, Rational.from(input.femaleNamePercent, 100));
  const firsts = woman ? list.femaleFirstNames : list.maleFirstNames;
  const lasts = woman ? list.femaleLastNames : list.maleLastNames;
  const firstName = firsts[random.uniform(`${outcome}.firstName`, 0, firsts.length - 1)];
  const lastName = lasts[random.uniform(`${outcome}.lastName`, 0, lasts.length - 1)];
  if (firstName === undefined || lastName === undefined) {
    throw new EngineDefect(`NameList ${list.id} gave no name`);
  }
  return { firstName, lastName };
}

/**
 * ATTR, Attribute points: those of somebody who has one level in each of the twelve Attributes: whole numbers, so that a
 * level between two whole ones is no lower than it was asked for.
 */
export const pointsAt = (costs: AttributeParametersGdr, level: number): AttributePoints =>
  allAt(Math.ceil(pointsOfLevel(costs, level)));

/**
 * AGENT, Attributes of a new Agent: the Attribute points of the new Agent `id`. Three numbers, whose sum is how many whole
 * levels the Agent has above the least that every Attribute has, make most new Agents nearly average; then each of these
 * levels goes to one of the places that are still free, of which each Attribute has as many as it can rise. Like the Agent
 * name, it derives from a seed of its own, so that it changes no other random outcome and an Agent whom a redone creation
 * makes again is the same.
 */
export function drawAgentPoints(input: {
  campaignSeed: string;
  id: string;
  archetype: Pick<AgentArchetypeGdr, 'level' | 'levelSpread'>;
  attributeParameters: AttributeParametersGdr;
  overrides: RandomOverride[];
}): AttributePoints {
  const { level, levelSpread } = input.archetype;
  const random = seededRandom(
    seedRng(`${input.campaignSeed}\u0000agentAttributes\u0000${input.id}`),
    input.overrides,
  );
  const outcome = `agent.${input.id}.attributes`;
  const rise = 2 * levelSpread;
  const places = ATTRIBUTES.flatMap((attribute) => Array.from({ length: rise }, () => attribute));
  const more = [1, 2, 3].reduce(
    (sum, draw) => sum + random.uniform(`${outcome}.more${draw}`, 0, places.length / 3),
    0,
  );
  const levels: Record<Attribute, number> = { ...allAt(level - 100 * levelSpread) };
  for (let given = 1; given <= more; given += 1) {
    const [attribute] = places.splice(random.uniform(`${outcome}.place${given}`, 0, places.length - 1), 1);
    levels[must(attribute, 'a free place for a level')] += 100;
  }
  return Object.fromEntries(
    ATTRIBUTES.map((attribute) => [
      attribute,
      Math.ceil(pointsOfLevel(input.attributeParameters, levels[attribute])),
    ]),
  ) as Record<Attribute, number>;
}

/** AGENT, Agent creation: the initial values of a new Agent. */
export function createAgent(input: {
  id: string;
  agencyId: string;
  turn: number;
  initialRoster: boolean;
  archetype: AgentArchetypeGdr;
  attributeParameters: AttributeParametersGdr;
  attributePoints: AttributePoints;
  weapon: WeaponGdr;
  armor: ArmorGdr;
  name: { firstName: string; lastName: string };
}): Agent {
  return {
    id: input.id,
    archetype: input.archetype.id,
    constants: {
      agency: input.agencyId,
      turnHired: input.turn,
      firstName: input.name.firstName,
      lastName: input.name.lastName,
      averageLevelWhenHired: averageLevelOf(input, input),
    },
    state: {
      attributePoints: input.attributePoints,
      healthLostHundredths: 0,
      exactExhaustionHundredths: 0,
      weapon: input.weapon.id,
      armor: input.armor.id,
      explosives: {},
      assignment: { kind: 'Standby' },
      status: input.initialRoster ? 'AtAssignment' : 'InTransit',
      participationHistory: [],
      enemiesKilled: 0,
      turnTerminated: null,
      killedBy: null,
    },
  };
}

/** AGENT, Mission growth: how many Missions an Agent has survived so far who is not on one now. */
export const missionsSurvived = (agent: Pick<AgentState, 'participationHistory'>): number =>
  agent.participationHistory.filter((item) => item.kind === 'Mission').length;

/** AGENT, Participation history records: adds an Investigation or a Mission unless it is already there. */
export function recordParticipation(
  agent: { participationHistory: { kind: 'Investigation' | 'Mission'; id: string }[] },
  kind: 'Investigation' | 'Mission',
  id: string,
): void {
  if (!agent.participationHistory.some((item) => item.kind === kind && item.id === id)) {
    agent.participationHistory.push({ kind, id });
  }
}
