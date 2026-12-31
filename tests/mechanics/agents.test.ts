/** Tests, from the former Acceptance examples, of AGENT (Agents). */
import { describe, expect, it } from 'vite-plus/test';
import {
  agentName,
  agentNameParts,
  canTakeOrders,
  drawAgentName,
  drawAgentPoints,
  growAgent,
  isAway,
  isInBase,
  trainingGainProbability,
  workContribution,
} from '../../src/engine/mechanics/agents/agents.ts';
import { clampExhaustion, workCapacity } from '../../src/engine/mechanics/agents/exhaustion.ts';
import {
  ATTRIBUTES,
  allAt,
  levelOfPoints,
  type Attribute,
} from '../../src/engine/mechanics/tactical-combat/attributes.ts';
import { ratio, type Rational } from '../../src/kernel/index.ts';
import { checkInvariants } from '../../src/engine/state/invariants.ts';
import {
  currentLiveWorldStateView,
  currentRetiredWorldStateView,
  turnReportView,
} from '../../src/engine/views/views.ts';
import {
  act,
  addMissionSite,
  advance,
  agent,
  agentIds,
  agents,
  expectDefective,
  expectRejected,
  gdrs,
  losing,
  missionAt,
  money,
  newCampaign,
  retreating,
  setAssignment,
  setHealthLeft,
  tweak,
  units,
  useExampleCatalog,
  winning,
  withAgents,
} from '../helpers/game.ts';

// The AgentParameters and the other values of the examples, e.g. `exhaustion_free_points` 30, are Fixture values; see
// EXAMPLE_VALUES. What a test expects is derived from them by the rule it checks.
useExampleCatalog({ legacy: true });

const p = gdrs.agentParameters;
const archetype = gdrs.agentArchetype;
const { economy } = gdrs;
/** ATTR, Attribute points: how many a Recruit has in each Attribute, for level 3: 100 + 150 + 225. */
const RECRUIT_POINTS = 475;
/** The values of a newly created Agent, from the AgentArchetype: their Health is 10 for each level of Toughness. */
const newAgent = { level: 3, health: 30, weapon: archetype.weapon, armor: archetype.armor };

describe('AGENT: Agent status', () => {
  it('is Recovering exactly when the Assignment is Recovery and the Agent is not In transit', () => {
    const state = newCampaign();
    const [a1] = agentIds(state) as [string];
    const withStatus = (kind: 'Standby' | 'Recovery', status: 'AtAssignment' | 'InTransit' | 'Recovering') =>
      checkInvariants(
        tweak(state, (world) => {
          // Of the Serving Agents, only one on Recovery may have lost Health.
          if (kind === 'Recovery') {
            setHealthLeft(world.agents[a1]!.state, 20);
          }
          world.agents[a1]!.state.assignment = { kind };
          world.agents[a1]!.state.status = status;
        }),
        gdrs,
      );
    expect(withStatus('Recovery', 'Recovering')).toEqual([]);
    expect(withStatus('Recovery', 'InTransit')).toEqual([]);
    expect(withStatus('Standby', 'AtAssignment')).toEqual([]);
    expect(withStatus('Recovery', 'AtAssignment').length).toBeGreaterThan(0);
    expect(withStatus('Standby', 'Recovering').length).toBeGreaterThan(0);
  });

  it('Transit: an In transit Agent on Recovery arrives Recovering', () => {
    let state = newCampaign();
    const [a1] = agentIds(state) as [string];
    state = setAssignment(state, [a1], 'Recovery', 'InTransit');
    state = tweak(state, (world) => setHealthLeft(world.agents[a1]!.state, 20));
    state = advance(state);
    expect(units(agent(state, a1).state)).toMatchObject({
      health: 20,
      assignment: { kind: 'Recovery' },
      status: 'Recovering',
    });
  });
});

describe('AGENT: Growth', () => {
  /** An Agent with a Recruit's Attribute points but for those given. */
  const withPoints = (points: Partial<Record<Attribute, number>>) => ({
    id: 'agent-1',
    state: { ...agents(newCampaign())[0]!.state, attributePoints: { ...allAt(RECRUIT_POINTS), ...points } },
  });

  it('raises all twelve Attributes by the same Attribute points, and names each that comes to another whole level', () => {
    // Level 4 takes 812.5 Attribute points, level 5 1318.75, and level 6 2078.125.
    const grown = withPoints({ toughness: 805, stealth: 1318, reflexes: 1320 });
    const record = growAgent(grown, 10, gdrs);
    expect(grown.state.attributePoints).toEqual({
      ...allAt(485),
      toughness: 815,
      stealth: 1328,
      reflexes: 1330,
    });
    // Nine at 3.02, i.e. 10 of the 337.5 points from level 3 to level 4, and the others at 4.00, 5.01, and 5.01:
    // 41.20 / 12 is 3.43. Reflexes were at level 5 before.
    expect(record).toEqual({
      agent: 'agent-1',
      points: 10,
      averageLevel: 343,
      reached: { toughness: 4, stealth: 5 },
    });
  });

  it('each survivor of a Mission, Won or Lost, gets the points of their first or of a later Mission, and one who is Killed none', () => {
    const earlier = { kind: 'Mission', id: 'mission-of-old' } as const;
    for (const ends of [winning, retreating]) {
      const created = addMissionSite(newCampaign(), 'apprehend_member');
      const [a1, a2, a3] = agentIds(created.state) as [string, string, string];
      const known = tweak(created.state, (world) =>
        world.agents[a2]!.state.participationHistory.push(earlier),
      );
      let state = act(known, 'deployAgents', { missionSite: created.site, agents: [a1, a2, a3] });
      const mission = missionAt(state, created.site);
      state = advance(state, ends(created.site, { [a2]: { healthLost: 12 }, [a3]: { condition: 'dead' } }));
      // Of the 337.5 points to level 4, the 200 of a first Mission are 0.59 of a level, and the 160 of a later one 0.47.
      expect(turnReportView(state)!.missions[0]!.growth).toEqual([
        { agent: a1, points: 200, averageLevel: 359, reached: {} },
        { agent: a2, points: 160, averageLevel: 347, reached: {} },
      ]);
      for (const [id, points, before] of [
        [a1, 200, []],
        [a2, 160, [earlier]],
      ] as const) {
        expect(agent(state, id).state.attributePoints).toEqual(allAt(RECRUIT_POINTS + points));
        expect(agent(state, id).state.participationHistory).toEqual([
          ...before,
          { kind: 'Mission', id: mission },
        ]);
      }
      expect(agent(state, a3).state).toMatchObject({
        status: 'Killed',
        attributePoints: allAt(RECRUIT_POINTS),
      });
    }
  });

  it('of Toughness raises the most Health, and with it the Health left, and heals nothing', () => {
    const created = addMissionSite(newCampaign(), 'apprehend_member');
    const [a1] = agentIds(created.state) as [string];
    let state = act(created.state, 'deployAgents', { missionSite: created.site, agents: [a1] });
    state = advance(state, winning(created.site, { [a1]: { healthLost: 12 } }));
    // At Toughness 3.59 the most Health is 35.9, of which the 12 lost in the Tactical combat are still lost.
    expect(currentLiveWorldStateView(state, gdrs).agents.find((item) => item.id === a1)).toMatchObject({
      mostHealthHundredths: 3590,
      healthLostHundredths: 1200,
      healthHundredths: 2390,
      assignment: { kind: 'Recovery' },
    });
  });
});

describe('AGENT: examples', () => {
  it('Work capacity', () => {
    // With the Fixture values `exhaustion_free_points` 30 and `exhaustion_penalty_pct` 1, and 2 in the last two rows.
    expect([p.exhaustionFreePoints, p.exhaustionPenaltyPct]).toEqual([30, 1]);
    const rows: [exhaustion: number, expected: number, penalty?: number][] = [
      [0, 100],
      [30, 100],
      [31, 99],
      [47, 83],
      [65, 65],
      [100, 30],
      [101, 29],
      [130, 0],
      [131, 0],
      [50, 60, 2],
      [85, 0, 2],
    ];
    for (const [exhaustion, expected, penalty] of rows) {
      const parameters = penalty === undefined ? p : { ...p, exhaustionPenaltyPct: penalty };
      expect(workCapacity(exhaustion, parameters), `${exhaustion}`).toBe(expected);
    }
  });

  it('Work contribution', () => {
    // 30 for a Recruit, and 15 more for each level of the Average level above that of a Recruit, times the Work
    // capacity; exact, and never rounded.
    const recruit = agents(newCampaign())[0]!.state;
    const points = (attributePoints: number, exhaustion: number) => ({
      attributePoints: allAt(attributePoints),
      exactExhaustionHundredths: exhaustion * 100,
    });
    const rows: [Parameters<typeof workContribution>[0], Rational][] = [
      [recruit, ratio(30, 1)],
      // Level 5: 30 + 15 × 2 = 60, and at the Work capacity 80% of exhaustion 50 it is 48.
      [points(1319, 0), ratio(60, 1)],
      [points(1319, 50), ratio(48, 1)],
      // Level 3.02 at the Work capacity 99%: 30.3 × 0.99.
      [points(485, 31), ratio(29_997, 1000)],
      // A Toughness of 5 beside eleven Attributes at 3 is an Average level of 3.16: 30 + 15 × 0.16.
      [{ ...recruit, attributePoints: { ...allAt(RECRUIT_POINTS), toughness: 1319 } }, ratio(324, 10)],
      [points(1319, 130), ratio(0, 1)],
    ];
    for (const [state, expected] of rows) {
      const contribution = workContribution(state, { perAgent: 30, perLevel: 15 }, gdrs);
      expect(contribution.eq(expected), contribution.toString()).toBe(true);
    }
  });

  it('Exhaustion has no upper bound and is at least 0', () => {
    expect(clampExhaustion(99 + 1 + 1)).toBe(101);
    // An Agent on Standby with exhaustion 3 who recovers 5 has exhaustion 0, not −2.
    let state = newCampaign();
    const [a1] = agentIds(state) as [string];
    state = tweak(state, (world) => (world.agents[a1]!.state.exactExhaustionHundredths = 300));
    state = advance(state);
    expect(agent(state, a1).state.exactExhaustionHundredths).toBe(0);
  });

  it('Initial roster', () => {
    const state = newCampaign();
    const roster = agents(state);
    expect(roster).toHaveLength(p.initialRosterSize);
    expect(new Set(roster.map((a) => a.id)).size).toBe(p.initialRosterSize);
    for (const a of roster) {
      expect(a.archetype).toBe(archetype.id);
      expect(a.constants).toEqual({
        agency: state.world.current.agency.id,
        turnHired: 1,
        firstName: a.constants.firstName,
        lastName: a.constants.lastName,
        averageLevelWhenHired: archetype.level,
      });
      // AGENT, Agent names: every new Agent has an Agent name that some NameList gives.
      expect(agentNameParts(agentName(a.constants), gdrs.nameLists)).not.toBeNull();
      expect(a.state).toEqual({
        attributePoints: allAt(RECRUIT_POINTS),
        healthLostHundredths: 0,
        exactExhaustionHundredths: 0,
        weapon: newAgent.weapon,
        armor: newAgent.armor,
        explosives: {},
        assignment: { kind: 'Standby' },
        status: 'AtAssignment',
        participationHistory: [],
        enemiesKilled: 0,
        turnTerminated: null,
        killedBy: null,
      });
      expect(units(a.state)).toMatchObject(newAgent);
      expect(canTakeOrders(a.state)).toBe(true);
    }
    const view = currentLiveWorldStateView(state, gdrs);
    for (const a of view.agents) {
      expect(a).toMatchObject({ canTakeOrders: true, workCapacity: 100, averageLevel: 300 });
    }
  });

  it('Transit: ordered to Contracting', () => {
    let state = newCampaign();
    const [a1] = agentIds(state) as [string];
    state = act(state, 'assignAgents', { agents: [a1], assignment: 'Contracting' });
    expect(units(agent(state, a1).state)).toMatchObject({
      assignment: { kind: 'Contracting' },
      status: 'InTransit',
    });
    // AGENT, Transit rule, No orders in transit: a second order naming a1 is rejected, and so is deploying them.
    expectRejected(
      state,
      'assignAgents',
      { agents: [a1], assignment: 'Standby' },
      'agents_cannot_be_ordered',
    );
    const site = addMissionSite(state, 'apprehend_member');
    expectRejected(
      site.state,
      'deployAgents',
      { missionSite: site.site, agents: [a1] },
      'agents_cannot_be_ordered',
    );
    const before = money(state);
    const upkeep = agentIds(state).length * economy.upkeepPerAgent;
    state = advance(state);
    expect(agent(state, a1).state.status).toBe('AtAssignment');
    // Income from funding 20 only; upkeep for every Serving Agent.
    expect(money(state)).toBe(before + 20 - upkeep);
    expect(canTakeOrders(agent(state, a1).state)).toBe(true);
    const second = money(state);
    state = advance(state);
    // Arrived, a1 earns: a rested Recruit exactly `contracting_income_per_agent`.
    expect(money(state)).toBe(second + 20 + economy.contractingIncomePerAgent - upkeep);
  });

  it('Transit: hired Agent', () => {
    let state = newCampaign();
    state = act(state, 'hireAgents', { count: 1 });
    const a5 = agentIds(state).at(-1)!;
    expect(agent(state, a5).constants.turnHired).toBe(1);
    // EQUIP, Equipment of new and departing Agents: a hired Agent wears the Fallback Weapon.
    expect(units(agent(state, a5).state)).toMatchObject({
      ...newAgent,
      weapon: gdrs.combatParameters.fallbackWeapon,
      exhaustion: 0,
      assignment: { kind: 'Standby' },
      status: 'InTransit',
    });
    // AGENT, Transit rule, No orders in transit: the hired Agent cannot be ordered to Training until they arrive.
    expectRejected(
      state,
      'assignAgents',
      { agents: [a5], assignment: 'Training' },
      'agents_cannot_be_ordered',
    );
    expect(canTakeOrders(agent(state, a5).state)).toBe(false);
    const before = money(state);
    state = advance(state);
    // The hired Agent In transit costs upkeep with the others.
    expect(money(state)).toBe(before + 20 - agentIds(state).length * economy.upkeepPerAgent);
    expect(units(agent(state, a5).state)).toMatchObject({
      assignment: { kind: 'Standby' },
      status: 'AtAssignment',
    });
    expect(canTakeOrders(agent(state, a5).state)).toBe(true);
  });

  it('Transit: returning survivors; Deployed at once', () => {
    const created = addMissionSite(newCampaign(), 'apprehend_member', { turnsUntilExpiration: 1 });
    let state = created.state;
    const [a1, a2] = agentIds(state) as [string, string];
    state = act(state, 'deployAgents', { missionSite: created.site, agents: [a1, a2] });
    const mission = missionAt(state, created.site);
    for (const id of [a1, a2]) {
      expect(units(agent(state, id).state)).toMatchObject({
        assignment: { kind: 'Deployed', mission },
        status: 'AtAssignment',
      });
    }
    expectRejected(
      state,
      'assignAgents',
      { agents: [a1], assignment: 'Standby' },
      'agents_cannot_be_ordered',
    );
    state = advance(state, winning(created.site));
    expect(state.world.current.missions[mission]!.state.lifecycle).toBe('Won');
    expect(units(agent(state, a1).state)).toMatchObject({
      assignment: { kind: 'Standby' },
      status: 'InTransit',
    });
    // AGENT, Agents that can take orders: In transit to Standby, they cannot take orders.
    expect(canTakeOrders(agent(state, a1).state)).toBe(false);
    expectRejected(
      state,
      'assignAgents',
      { agents: [a1], assignment: 'Training' },
      'agents_cannot_be_ordered',
    );
    state = advance(state);
    expect(agent(state, a1).state.status).toBe('AtAssignment');
    expect(canTakeOrders(agent(state, a1).state)).toBe(true);
  });

  it('Training growth', () => {
    let state = newCampaign();
    const [a1, a2] = agentIds(state) as [string, string];
    // Moving from Standby to Training takes no transit.
    state = act(state, 'assignAgents', { agents: [a1, a2], assignment: 'Training' });
    expect(units(agent(state, a1).state)).toMatchObject({ level: 3, exhaustion: 0, status: 'AtAssignment' });
    // At exhaustion of at most exhaustion_free_points the Training gain Probability is 1: no injected outcome is
    // needed.
    expect(trainingGainProbability(agent(state, a1).state, p).eq(1)).toBe(true);
    // Each Training step brings 10 Attribute points to each Attribute, of the 337.5 from level 3 to level 4, and the
    // exhaustion of a Turn of Training (AGENT, Work exhaustion).
    const trained = (n: number) => allAt(RECRUIT_POINTS + 10 * n);
    const tired = p.exhaustionPerTrainingTurn;
    state = advance(state);
    expect(agent(state, a1).state).toMatchObject({
      attributePoints: trained(1),
      exactExhaustionHundredths: tired * 100,
    });
    const gain = { points: 10, averageLevel: 302, reached: {}, gained: true, exhaustionAfter: tired };
    expect(state.world.history.turnReport?.training).toEqual([
      { agent: a1, ...gain },
      { agent: a2, ...gain },
    ]);
    state = advance(state);
    expect(units(agent(state, a1).state)).toMatchObject({
      attributePoints: trained(2),
      level: 3.05,
      exactExhaustionHundredths: 2 * tired * 100,
    });
    // Recalled to Standby at once, without transit; they then recover their exhaustion.
    state = act(state, 'assignAgents', { agents: [a1], assignment: 'Standby' });
    expect(units(agent(state, a1).state)).toMatchObject({
      assignment: { kind: 'Standby' },
      status: 'AtAssignment',
    });
    state = advance(state);
    expect(agent(state, a1).state).toMatchObject({
      attributePoints: trained(2),
      exactExhaustionHundredths: Math.max(
        0,
        2 * tired * 100 - gdrs.recoveryParameters.exhaustionRecoveryPerTurnHundredths,
      ),
    });
    expect(units(agent(state, a2).state)).toMatchObject({ attributePoints: trained(3), level: 3.08 });
  });

  it('Training growth: a tired Agent gains with Probability 80 / 100', () => {
    let state = newCampaign();
    const [a2] = agentIds(state) as [string];
    state = setAssignment(state, [a2], 'Training');
    state = tweak(state, (world) => (world.agents[a2]!.state.exactExhaustionHundredths = 5000));
    expect(trainingGainProbability(agent(state, a2).state, p).eq(ratio(80, 100))).toBe(true);
    const outcome = `agent.trainingGain.${a2}`;
    const without = advance(state, { [outcome]: [false] });
    expect(units(agent(without, a2).state)).toMatchObject({ level: 3, exhaustion: 51 });
    expect(without.world.history.turnReport?.training).toMatchObject([{ gained: false, points: 0 }]);
    const gains = advance(state, { [outcome]: [true] });
    expect(units(agent(gains, a2).state)).toMatchObject({ level: 3.02, exhaustion: 51 });
  });

  it('Turn report: Forced returns are listed in Agent order, whichever step made them', () => {
    let state = withAgents(newCampaign(), 2);
    const [a1, a2] = agentIds(state) as [string, string];
    // a2 returns in the Agency income step, before a1 returns in the later Training step.
    state = setAssignment(state, [a1], 'Training');
    state = setAssignment(state, [a2], 'Contracting');
    state = tweak(state, (world) => {
      world.agents[a1]!.state.exactExhaustionHundredths = 6900;
      world.agents[a2]!.state.exactExhaustionHundredths = 6900;
    });
    state = advance(state, { [`agent.trainingGain.${a1}`]: [false] });
    expect(state.world.history.turnReport?.forcedReturns).toEqual([
      { agent: a1, from: 'Training' },
      { agent: a2, from: 'Contracting' },
    ]);
  });

  it('Start-work gate and Forced return', () => {
    let state = withAgents(newCampaign(), 4);
    const [a1, a2, a3, a4] = agentIds(state) as [string, string, string, string];
    state = setAssignment(state, [a1], 'Contracting');
    state = setAssignment(state, [a2], 'Training');
    state = tweak(state, (world) => {
      world.agents[a1]!.state.exactExhaustionHundredths = 6800;
      world.agents[a2]!.state.exactExhaustionHundredths = 6900;
      world.agents[a3]!.state.exactExhaustionHundredths = 3100;
      world.agents[a4]!.state.exactExhaustionHundredths = 3000;
    });
    const view = currentLiveWorldStateView(state, gdrs);
    expect(view.agents.map((a) => a.fitForWork)).toEqual([false, false, false, true]);
    expectRejected(
      state,
      'assignAgents',
      { agents: [a3], assignment: 'Contracting' },
      'agents_not_fit_for_work',
    );
    expectRejected(
      state,
      'assignAgents',
      { agents: [a3, a4], assignment: 'Contracting' },
      'agents_not_fit_for_work',
    );
    expect(
      agent(act(state, 'assignAgents', { agents: [a4], assignment: 'Contracting' }), a4).state.assignment,
    ).toEqual({ kind: 'Contracting' });
    // The gate applies only to Work Assignments: recalling a1 or a2 to Standby is accepted.
    act(state, 'assignAgents', { agents: [a1], assignment: 'Standby' });
    act(state, 'assignAgents', { agents: [a2], assignment: 'Standby' });

    state = advance(state, { [`agent.trainingGain.${a2}`]: [true] });
    // a1 worked with exhaustion 68 and then reached 69, below 70: they stay on Contracting.
    expect(units(agent(state, a1).state)).toMatchObject({
      exhaustion: 69,
      assignment: { kind: 'Contracting' },
    });
    // a2 reached 70 in the Training step: Forced return to Standby, At assignment, then recovery to 65.
    expect(units(agent(state, a2).state)).toMatchObject({
      exhaustion: 65,
      assignment: { kind: 'Standby' },
      status: 'AtAssignment',
    });
    expect(agent(state, a3).state.exactExhaustionHundredths / 100).toBe(26);
    expect(state.world.history.turnReport?.forcedReturns).toEqual([{ agent: a2, from: 'Training' }]);

    state = advance(state);
    expect(units(agent(state, a1).state)).toMatchObject({
      exhaustion: 70,
      assignment: { kind: 'Standby' },
      status: 'InTransit',
    });
    expect(agent(state, a2).state.exactExhaustionHundredths / 100).toBe(60);
    expect(agent(state, a3).state.exactExhaustionHundredths / 100).toBe(21);
    // a1 is In transit, so they cannot be assigned at all, whatever their exhaustion.
    expect(canTakeOrders(agent(state, a1).state)).toBe(false);
    expectRejected(
      state,
      'assignAgents',
      { agents: [a1], assignment: 'Training' },
      'agents_cannot_be_ordered',
    );
    expectRejected(
      state,
      'assignAgents',
      { agents: [a2], assignment: 'Training' },
      'agents_not_fit_for_work',
    );
    expect(currentLiveWorldStateView(state, gdrs).agents.find((a) => a.id === a3)?.fitForWork).toBe(true);
    // a1 arrives in the next Advance turn and then recovers 5 per Advance turn, to 30 after eight of them.
    state = advance(state);
    for (let turn = 0; turn < 8; turn += 1) {
      expect(agent(state, a1).state.exactExhaustionHundredths / 100).toBe(70 - 5 * turn);
      state = advance(state);
    }
    expect(agent(state, a1).state.exactExhaustionHundredths / 100).toBe(30);
  });

  it('Assigning Agents: rejections and recall', () => {
    let state = withAgents(newCampaign(), 8);
    const [a1, a2, a3, a4, a6, a7, a8, a5] = agentIds(state) as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    state = setAssignment(state, [a1], 'Contracting');
    state = setAssignment(state, [a5], 'Training');
    state = setAssignment(state, [a2], 'Standby', 'InTransit');
    state = tweak(state, (world) => {
      setHealthLeft(world.agents[a3]!.state, 20);
      world.agents[a3]!.state.assignment = { kind: 'Recovery' };
      world.agents[a3]!.state.status = 'Recovering';
      world.agents[a6]!.state.status = 'Killed';
      world.agents[a6]!.state.turnTerminated = 1;
      world.agents[a6]!.state.killedBy = { enemy: 'enemy-1', missionSite: 'mission-site-1' };
      setHealthLeft(world.agents[a6]!.state, 0);
      world.agents[a6]!.state.assignment = null;
    });
    state = act(state, 'startInvestigation', { lead: 'locate_red_dawn_member', agents: [a7, a8] });
    const investigation = Object.keys(state.world.current.investigations)[0]!;
    state = tweak(state, (world) => {
      world.agents[a7]!.state.status = 'AtAssignment';
      world.agents[a8]!.state.status = 'AtAssignment';
    });
    const site = addMissionSite(state, 'foil_recruitment_push');
    state = act(site.state, 'deployAgents', { missionSite: site.site, agents: [a4] });
    expect(checkInvariants(state, gdrs)).toEqual([]);

    const reject = (list: string[], assignment: string, reason: string) =>
      expectRejected(state, 'assignAgents', { agents: list, assignment }, reason);
    reject([], 'Standby', 'agents_empty');
    reject([a1, a1], 'Standby', 'agents_duplicate');
    reject([a1], 'Contracting', 'already_assigned');
    // a1 is on Contracting, an Away Assignment, which they can leave only for Standby. The [a1, a5] call of the
    // example also names a5, already on Training, so it is rejected as a whole; the error reports a5's failed
    // precondition first, and a1 alone shows a1's.
    reject([a1, a5], 'Training', 'already_assigned');
    reject([a1], 'Training', 'agents_not_in_base');
    reject([a2], 'Standby', 'agents_cannot_be_ordered');
    reject([a3], 'Standby', 'agents_cannot_be_ordered');
    reject([a4], 'Standby', 'agents_cannot_be_ordered');
    reject([a6], 'Standby', 'agents_cannot_be_ordered');
    reject(['nobody'], 'Standby', 'agents_unknown');
    reject([a1], 'Recovery', 'invalid_assignment');

    const withinBase = act(state, 'assignAgents', { agents: [a5], assignment: 'Standby' });
    expect(units(agent(withinBase, a5).state)).toMatchObject({
      assignment: { kind: 'Standby' },
      status: 'AtAssignment',
    });
    // At assignment at once, so they can take orders again in the same Turn.
    const onward = act(withinBase, 'assignAgents', { agents: [a5], assignment: 'Contracting' });
    expect(units(agent(onward, a5).state)).toMatchObject({
      assignment: { kind: 'Contracting' },
      status: 'InTransit',
    });

    const recalled = act(state, 'assignAgents', { agents: [a1], assignment: 'Standby' });
    expect(units(agent(recalled, a1).state)).toMatchObject({
      assignment: { kind: 'Standby' },
      status: 'InTransit',
    });

    reject([a7], 'Training', 'agents_not_in_base');
    const moved = act(state, 'assignAgents', { agents: [a7], assignment: 'Standby' });
    expect(units(agent(moved, a7).state)).toMatchObject({
      assignment: { kind: 'Standby' },
      status: 'InTransit',
    });
    expect(agent(moved, a7).state.participationHistory).toEqual([
      { kind: 'Investigation', id: investigation },
    ]);
    expect(moved.world.current.investigations[investigation]!.state).toMatchObject({
      lifecycle: 'Active',
      currentTeam: [a8],
    });
  });

  it('Adding Agents', () => {
    let state = newCampaign({ money: 0 });
    state = tweak(state, (world) => {
      world.turn = 3;
    });
    expectRejected(state, 'addAgents', { count: 0 }, 'invalid_count', 'developer');
    expectRejected(state, 'addAgents', { count: -1 }, 'invalid_count', 'developer');
    expectRejected(state, 'addAgents', { count: 1.5 }, 'invalid_count', 'developer');
    const roster = agents(state).length;
    const next = act(state, 'addAgents', { count: 2 }, 'developer');
    const added = agents(next).slice(roster);
    expect(added).toHaveLength(2);
    for (const a of added) {
      expect(a.constants.turnHired).toBe(3);
      expect(units(a.state)).toMatchObject({
        ...newAgent,
        assignment: { kind: 'Standby' },
        status: 'InTransit',
      });
    }
    expect(money(next)).toBe(0);
    // It ignores the Agent cap.
    const count = economy.baseAgentCap + 10;
    const many = act(next, 'addAgents', { count }, 'developer');
    expect(agents(many)).toHaveLength(roster + 2 + count);
  });

  it('Agent status and Assignment structure: invalid variants', () => {
    const state = newCampaign();
    const [a1] = agentIds(state) as [string];
    const invalid = (change: Parameters<typeof tweak>[1]) =>
      expect(checkInvariants(tweak(state, change), gdrs).length).toBeGreaterThan(0);
    invalid((world) => (world.agents[a1]!.state.status = 'Killed'));
    invalid((world) => setHealthLeft(world.agents[a1]!.state, 0));
    invalid((world) => (world.agents[a1]!.state.exactExhaustionHundredths = -100));
    invalid((world) => (world.agents[a1]!.state.attributePoints = { ...allAt(RECRUIT_POINTS), speed: -1 }));
    invalid((world) => (world.agents[a1]!.state.assignment = null));
    invalid((world) => (world.agents[a1]!.state.assignment = { kind: 'Deployed', mission: 'nowhere' }));
    invalid((world) => (world.agents[a1]!.state.status = 'Recovering'));
    expect(checkInvariants(state, gdrs)).toEqual([]);
  });

  it('Agent names', () => {
    const draw = (seed: string, id: string) =>
      drawAgentName({
        campaignSeed: seed,
        id,
        nameLists: gdrs.nameLists,
        femaleNamePercent: p.femaleNamePercent,
        overrides: [],
      });
    // The outcome derives from the Campaign seed and the Instance ID alone, so the same Agent gets the same name.
    expect(draw('seed-a', 'agent-3')).toEqual(draw('seed-a', 'agent-3'));
    const names = Array.from({ length: 400 }, (_, i) => draw('seed-a', `agent-${i + 1}`));
    expect(new Set(names.map(agentName)).size).toBeGreaterThan(300);
    for (const name of names) {
      expect(Array.from(agentName(name)).length).toBeLessThanOrEqual(30);
      expect(agentNameParts(agentName(name), gdrs.nameLists)).not.toBeNull();
    }
    // An empty last name gives the first name alone.
    expect(agentName({ firstName: 'Budi', lastName: '' })).toBe('Budi');
    expect(agentName({ firstName: 'Jan', lastName: 'Kowalski' })).toBe('Jan Kowalski');
    // A pending override of the outcome fixes the name when some NameList gives it.
    const overrides = [{ outcome: 'agent.name.agent-9', value: 'Jan Kowalski' }];
    expect(
      drawAgentName({
        campaignSeed: 'seed-a',
        id: 'agent-9',
        nameLists: gdrs.nameLists,
        femaleNamePercent: p.femaleNamePercent,
        overrides,
      }),
    ).toEqual({ firstName: 'Jan', lastName: 'Kowalski' });
    expect(overrides).toEqual([]);
    // Naming an Agent changes no other random outcome: hiring leaves the generator of the Campaign where it was.
    let state = newCampaign();
    const before = structuredClone(state.world.current.rng);
    state = act(state, 'hireAgents', { count: 2 });
    expect(state.world.current.rng).toEqual(before);
  });

  it('Attributes of a new Agent', () => {
    const { attributeParameters } = gdrs;
    const draw = (id: string, levelSpread: number) => {
      const points = drawAgentPoints({
        campaignSeed: 'seed-a',
        id,
        archetype: { level: 400, levelSpread },
        attributeParameters,
        overrides: [],
      });
      return ATTRIBUTES.map((attribute) => levelOfPoints(attributeParameters, points[attribute]));
    };
    expect(draw('agent-3', 1)).toEqual(draw('agent-3', 1));
    expect(draw('agent-3', 0)).toEqual(ATTRIBUTES.map(() => 400));
    const drawn = Array.from({ length: 2000 }, (_, place) => draw(`agent-${place}`, 1));
    expect(new Set(drawn.flat())).toEqual(new Set([300, 400, 500]));
    // The sum of the twelve levels: 48 on average, and from 42 to 54 for five of six, since (729 - 2 × 56) ÷ 729 is 85%.
    const sums = drawn.map((levels) => levels.reduce((sum, level) => sum + level / 100, 0));
    expect(sums.reduce((sum, each) => sum + each, 0) / sums.length).toBeCloseTo(48, 0);
    const share = sums.filter((sum) => sum >= 42 && sum <= 54).length / sums.length;
    expect(share).toBeGreaterThan(0.8);
    expect(share).toBeLessThan(0.9);
  });

  it('GDR validation', () => {
    expectDefective((raw) =>
      raw.add('agents/agent_archetypes.yaml', { ...raw.get('field_agent'), id: 'second_agent' }),
    );
    // AGENT, NameList: names are well formed, and every Agent name is at most 30 characters long.
    expectDefective((raw) => (raw.get('name_list_polish')['male_first_names'] = ['Jan ']));
    expectDefective((raw) => (raw.get('name_list_polish')['female_first_names'] = ['']));
    expectDefective((raw) => (raw.get('name_list_polish')['male_last_names'] = ['de  la Vega']));
    expectDefective(
      (raw) => (raw.get('name_list_polish')['male_first_names'] = ['Maximilian Alexander Jonathan']),
    );
    expectDefective((raw) => (raw.get('name_list_polish')['weight'] = 0));
    expectDefective((raw) => (raw.get('agent_parameters')['female_name_percent'] = 101));
    // The worst new Agent has a level above 0, so that they have some Health, and does not cost anything by working.
    expectDefective((raw) => (raw.get('field_agent')['level_spread'] = 3));
    expectDefective((raw) => (raw.get('field_agent')['level_spread'] = 2));
    // The level of a new Agent has at most two decimals.
    expectDefective((raw) => (raw.get('field_agent')['level'] = 0));
    expectDefective((raw) => (raw.get('field_agent')['level'] = { $decimal: '3.125' }));
    expectDefective((raw) => (raw.get('field_agent')['weapon'] = 'no_such_weapon'));
    expectDefective((raw) => (raw.get('field_agent')['rank'] = 1));
    // Every value of the AgentParameters is a whole number.
    expectDefective((raw) => (raw.get('agent_parameters')['training_points_per_turn'] = { $decimal: '0.5' }));

    expectDefective((raw) => delete raw.get('agent_parameters')['exhaustion_work_limit']);
    expectDefective((raw) => (raw.get('agent_parameters')['exhaustion_cap'] = 100));
    expectDefective((raw) => (raw.get('agent_parameters')['exhaustion_work_start_max'] = 70));
    expectDefective((raw) => (raw.get('agent_parameters')['exhaustion_work_limit'] = 120));
  });

  it('Service record: Enemies killed, Turn terminated, and Killed by', () => {
    let state = newCampaign();
    const [a1, a2, a3] = agentIds(state) as [string, string, string];
    const record = (id: string) => {
      const { enemiesKilled, turnTerminated, killedBy } = agent(state, id).state;
      return { enemiesKilled, turnTerminated, killedBy };
    };
    expect(record(a1)).toEqual({ enemiesKilled: 0, turnTerminated: null, killedBy: null });

    // Each Enemy whom a1 made dead counts, and one who is only Incapacitated does not.
    const won = addMissionSite(state, 'apprehend_member');
    const wonEnemies = won.state.world.current.missionSites[won.site]!.state.enemies;
    state = act(won.state, 'deployAgents', { missionSite: won.site, agents: [a1] });
    state = advance(state, winning(won.site, { [wonEnemies[1]!]: { condition: 'incapacitated' } }));
    expect(wonEnemies).toHaveLength(3);
    expect(record(a1)).toEqual({ enemiesKilled: 2, turnTerminated: null, killedBy: null });

    // Killed by names the Enemy who made the Agent dead, or nobody, e.g. for one who burned, and the Mission site.
    const lost = addMissionSite(state, 'apprehend_member');
    const killer = lost.state.world.current.missionSites[lost.site]!.state.enemies[1]!;
    state = act(lost.state, 'deployAgents', { missionSite: lost.site, agents: [a2, a3] });
    const fightTurn = state.world.current.turn;
    state = advance(state, losing(lost.site, { [a2]: { killedBy: killer }, [a3]: { killedBy: null } }));
    const byEnemy = {
      enemiesKilled: 0,
      turnTerminated: fightTurn,
      killedBy: { enemy: killer, missionSite: lost.site },
    };
    expect(agent(state, a2).state.status).toBe('Killed');
    expect(record(a2)).toEqual(byEnemy);
    expect(record(a3)).toEqual({ ...byEnemy, killedBy: { enemy: null, missionSite: lost.site } });
    // WHIST: the Killed Agent is Retired and getCurrentRetiredWorldState() returns their Service record.
    expect(currentLiveWorldStateView(state, gdrs).agents.some((a) => a.id === a2)).toBe(false);
    expect(currentRetiredWorldStateView(state, gdrs).agents.find((a) => a.id === a2)).toMatchObject(byEnemy);
  });

  it('Agent statuses: every Serving Agent is In base or Away, whatever their Health and exhaustion', () => {
    let state = withAgents(newCampaign(), 7);
    const [a1, a2, a3, a4, a5, a6, a7] = agentIds(state) as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    state = setAssignment(state, [a2], 'Training');
    state = setAssignment(state, [a3], 'Contracting');
    state = setAssignment(state, [a4], 'Standby', 'InTransit');
    state = tweak(state, (world) => {
      // a1 on Standby, At assignment, but too exhausted to start work and hurt: still In base.
      world.agents[a1]!.state.exactExhaustionHundredths = 9000;
      setHealthLeft(world.agents[a1]!.state, 1);
      world.agents[a5]!.state.assignment = { kind: 'Recovery' };
      world.agents[a5]!.state.status = 'Recovering';
      world.agents[a6]!.state.assignment = { kind: 'Deployed', mission: 'mission-1' };
      world.agents[a7]!.state.status = 'Dismissed';
      world.agents[a7]!.state.assignment = null;
    });
    const where = (id: string) => {
      const found = currentLiveWorldStateView(state, gdrs).agents.find((a) => a.id === id);
      return found === undefined ? null : { inBase: found.inBase, away: found.away };
    };
    expect(where(a1)).toEqual({ inBase: true, away: false });
    expect(where(a2)).toEqual({ inBase: true, away: false });
    expect(where(a3)).toEqual({ inBase: false, away: true });
    expect(where(a4)).toEqual({ inBase: false, away: true });
    expect(where(a5)).toEqual({ inBase: true, away: false });
    expect(where(a6)).toEqual({ inBase: false, away: true });
    expect(isInBase(agent(state, a7).state)).toBe(false);
    expect(isAway(agent(state, a7).state)).toBe(false);
  });
});
