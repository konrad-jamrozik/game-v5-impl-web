/** AVIEW, Agent grid: Assignment groups, Agent badges, sorting, selecting, and the Player actions of drops. */
import { describe, expect, it } from 'vite-plus/test';
import { allAt, type AgentView, type PlayerActionRequest } from '../../src/engine/index.ts';
import {
  DEFAULT_SORT,
  clickSelection,
  dropRequest,
  exhaustionBar,
  freeSlots,
  groupCap,
  groupOf,
  judgeTarget,
  layoutOf,
  pressHeldSort,
  pressHold,
  recoveryDots,
  rectangleOf,
  sortBadges,
  sortKeys,
  targetKey,
  targetOfKey,
  touches,
  type BadgeSort,
} from '../../src/web/agent-grid.ts';
import type { Valued } from '../../src/web/badge-value.ts';
import { ok, startEngine } from '../helpers/engine.ts';

const AGENCY = {
  agentCap: 20,
  servingAgents: 15,
  trainingCap: 8,
  trainingAgents: 5,
  contractingCap: 4,
  contractingAgents: 1,
  transportCap: 8,
  deployedAgents: 2,
};

type Badge = Valued & Pick<AgentView, 'id' | 'recoveryTurnsRemaining'>;

const agent = (
  id: string,
  averageLevel: number,
  exhaustion: number,
  recoveryTurnsRemaining: number | null = null,
): Badge => ({
  id,
  averageLevel,
  attributes: allAt(averageLevel),
  combatRating: null,
  exhaustion,
  recoveryTurnsRemaining,
});

/** The Agent badges as a sort control orders them, while Shade by names the Average level. */
const sorted = (agents: readonly Badge[], sort: BadgeSort): string[] =>
  sortBadges(agents, sort, 'averageLevel').map((badge) => badge.id);

describe('AVIEW: Agent grid, layout', () => {
  it('reads the Agents View layout, Table for any value but Grid', () => {
    expect(layoutOf('Grid')).toBe('Grid');
    expect(layoutOf('Table')).toBe('Table');
    expect(layoutOf(undefined)).toBe('Table');
  });
});

describe('AVIEW: Assignment groups', () => {
  it('puts each Agent in the Assignment group of its Assignment', () => {
    expect(groupOf({ assignment: { kind: 'Standby' } })).toBe('standby');
    expect(groupOf({ assignment: { kind: 'Recovery' } })).toBe('recovery');
    expect(groupOf({ assignment: { kind: 'Investigation', investigation: 'investigation-1' } })).toBe(
      'investigating',
    );
    expect(groupOf({ assignment: { kind: 'Deployed', mission: 'mission-1' } })).toBe('deployed');
    expect(groupOf({ assignment: null })).toBeNull();
  });

  it('holds a Free slot per free Agent spot in Standby and per place free under each other cap', () => {
    expect(freeSlots('standby', AGENCY)).toBe(5);
    expect(freeSlots('training', AGENCY)).toBe(3);
    expect(freeSlots('contracting', AGENCY)).toBe(3);
    expect(freeSlots('deployed', AGENCY)).toBe(6);
    expect(freeSlots('recovery', AGENCY)).toBe(0);
    expect(freeSlots('investigating', AGENCY)).toBe(0);
    expect(freeSlots('training', { ...AGENCY, trainingAgents: 9 })).toBe(0);
  });

  it('counts against a cap only where the Assignment group has one', () => {
    expect(groupCap('deployed', AGENCY)).toEqual({ taken: 2, cap: 8 });
    expect(groupCap('standby', AGENCY)).toBeNull();
  });

  it('orders by the value that Shade by names, highest first, and ties by Instance ID; a second press reverses it', () => {
    const agents = [agent('agent-10', 500, 3), agent('agent-2', 800, 9), agent('agent-9', 500, 1)];
    expect(sorted(agents, DEFAULT_SORT)).toEqual(['agent-2', 'agent-9', 'agent-10']);
    const reversed = pressHeldSort(DEFAULT_SORT, 'value');
    expect(reversed).toEqual({ key: 'value', reversed: true, held: null });
    expect(sorted(agents, reversed)).toEqual(['agent-9', 'agent-10', 'agent-2']);
    expect(pressHeldSort(reversed, 'value')).toEqual(DEFAULT_SORT);
    expect(sorted(agents, pressHeldSort(reversed, 'exhaustion'))).toEqual(['agent-9', 'agent-10', 'agent-2']);
    // Once Shade by names an Attribute, the same order goes by that.
    const [first, ...others] = agents;
    const shooter = { ...first!, attributes: { ...first!.attributes, shootingAccuracy: 900 } };
    expect(
      sortBadges([shooter, ...others], DEFAULT_SORT, 'shootingAccuracy').map((badge) => badge.id),
    ).toEqual(['agent-10', 'agent-2', 'agent-9']);
  });

  it('holds the chosen order by the Hold button, puts a joining Agent last, and orders again on any press', () => {
    const agents = [agent('agent-10', 500, 3), agent('agent-2', 800, 9), agent('agent-9', 500, 1)];
    const reversed = pressHeldSort(DEFAULT_SORT, 'value');
    const shown = sorted(agents, reversed);
    const held = pressHold(reversed, shown);
    expect(held).toEqual({ key: 'value', reversed: true, held: ['agent-9', 'agent-10', 'agent-2'] });
    // The Agents change, e.g. agent-9 grows and agent-3 joins, yet the held ones stay where they stood.
    const changed = [
      agent('agent-10', 500, 3),
      agent('agent-2', 800, 9),
      agent('agent-9', 900, 1),
      agent('agent-3', 300, 0),
    ];
    expect(sorted(changed, held)).toEqual(['agent-9', 'agent-10', 'agent-2', 'agent-3']);
    // Hold again, or the chosen order, orders again in the chosen direction; another order starts unreversed.
    expect(pressHold(held, shown)).toEqual(reversed);
    expect(pressHeldSort(held, 'value')).toEqual(reversed);
    expect(pressHeldSort(held, 'exhaustion')).toEqual({ key: 'exhaustion', reversed: false, held: null });
  });

  it('orders by Recovery turns remaining only in Recovery, fewest first', () => {
    expect(sortKeys('recovery')).toContain('recovery');
    expect(sortKeys('standby')).not.toContain('recovery');
    const agents = [agent('agent-1', 500, 0, 12), agent('agent-2', 500, 0, 3)];
    expect(sorted(agents, { key: 'recovery', reversed: false, held: null })).toEqual(['agent-2', 'agent-1']);
  });
});

describe('AVIEW: Agent badges', () => {
  it('fills the exhaustion bar up to 100, then grows a second layer that is full at 200', () => {
    expect(exhaustionBar(40)).toEqual({ first: 40, second: 0 });
    expect(exhaustionBar(150)).toEqual({ first: 100, second: 50 });
    expect(exhaustionBar(260)).toEqual({ first: 100, second: 100 });
  });

  it('shows one to four dots for the Recovery turns remaining', () => {
    expect([1, 3, 4, 10, 11, 25, 26].map(recoveryDots)).toEqual([1, 1, 2, 2, 3, 3, 4]);
    expect(recoveryDots(null)).toBe(0);
  });
});

describe('AVIEW: Selecting and dragging', () => {
  it('adds the clicked Agent to the selection, or removes it when it is selected, without a held key', () => {
    expect(clickSelection([], 'agent-3')).toEqual(['agent-3']);
    expect(clickSelection(['agent-1', 'agent-2'], 'agent-3')).toEqual(['agent-1', 'agent-2', 'agent-3']);
    expect(clickSelection(['agent-3'], 'agent-3')).toEqual([]);
    expect(clickSelection(['agent-1', 'agent-3'], 'agent-3')).toEqual(['agent-1']);
  });

  it('adds every Agent badge the rectangle of a drag from the empty grid touches, whichever way it is drawn', () => {
    const rectangle = rectangleOf(100, 100, 10, 10);
    expect(rectangle).toEqual({ left: 10, top: 10, right: 100, bottom: 100 });
    expect(touches(rectangle, { left: 90, top: 90, right: 126, bottom: 126 })).toBe(true);
    expect(touches(rectangle, { left: 100, top: 20, right: 136, bottom: 56 })).toBe(false);
  });

  it('names each drop target by a key and reads it back', () => {
    for (const target of [
      { kind: 'assign', assignment: 'Training' },
      { kind: 'investigation', investigation: 'investigation-3' },
      { kind: 'newInvestigation' },
      { kind: 'newMission' },
    ] as const) {
      expect(targetOfKey(targetKey(target))).toEqual(target);
    }
    expect(targetOfKey('assign:Recovery')).toBeNull();
  });

  it('offers on a New target only the candidates Action preview accepts, or the first reason', () => {
    const preview = (request: PlayerActionRequest) =>
      request.args['lead'] === 'lead-2' ? null : 'An Investigation cannot be started for this Lead now.';
    expect(judgeTarget({ kind: 'newInvestigation' }, ['agent-1'], ['lead-1', 'lead-2'], preview)).toEqual({
      reason: null,
      choices: ['lead-2'],
    });
    expect(judgeTarget({ kind: 'newInvestigation' }, ['agent-1'], ['lead-1'], preview).reason).toBe(
      'An Investigation cannot be started for this Lead now.',
    );
    expect(judgeTarget({ kind: 'newMission' }, ['agent-1'], [], preview).reason).toBe(
      'No Mission site is Active.',
    );
  });

  it("makes the drop's Player action as the engine's Action preview judges it", async () => {
    const { engine } = await startEngine();
    ok(await engine.session.campaign.create({ seed: 'agent-grid' }));
    const { player } = engine;
    const state = ok(player.queries.getCurrentLiveWorldState());
    const ready = state.agents.find((item) => item.canTakeOrders && item.assignment?.kind === 'Standby');
    expect(ready).toBeDefined();
    const id = ready?.id ?? '';
    const preview = (request: PlayerActionRequest) => {
      const result = player.queries.previewAction(request);
      return result.ok
        ? result.value.available
          ? null
          : (result.value.message ?? 'Unavailable.')
        : result.error.message;
    };
    expect(judgeTarget({ kind: 'assign', assignment: 'Training' }, [id], [], preview).reason).toBeNull();
    expect(judgeTarget({ kind: 'assign', assignment: 'Standby' }, [id], [], preview).reason).not.toBeNull();
    const request = dropRequest({ kind: 'assign', assignment: 'Training' }, [id], null);
    expect(request).toEqual({ name: 'assignAgents', args: { agents: [id], assignment: 'Training' } });
    ok(await player.actions.assignAgents([id], 'Training'));
    const after = ok(player.queries.getCurrentLiveWorldState());
    expect(groupOf(after.agents.find((item) => item.id === id) ?? { assignment: null })).toBe('training');
  });
});
