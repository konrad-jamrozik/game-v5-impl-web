/** AVIEW, Agent grid: Assignment groups, Agent badges, sorting, selecting, and the Player actions of drops. */
import { describe, expect, it } from 'vite-plus/test';
import type { AgentView, PlayerActionRequest } from '../../src/engine/index.ts';
import {
  DEFAULT_SORT,
  FULL_TINT_PERCENT,
  FULL_TINT_SKILL,
  clickSelection,
  dropRequest,
  exhaustionBar,
  freeSlots,
  groupCap,
  groupOf,
  judgeTarget,
  layoutOf,
  pressHold,
  pressSort,
  recoveryDots,
  rectangleOf,
  sortBadges,
  sortKeys,
  targetKey,
  targetOfKey,
  tintPercent,
  touches,
} from '../../src/web/agent-grid.ts';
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

function agent(
  id: string,
  effectiveSkill: number,
  exhaustion: number,
  recoveryTurnsRemaining: number | null = null,
): Pick<AgentView, 'id' | 'effectiveSkill' | 'exhaustion' | 'recoveryTurnsRemaining'> {
  return { id, effectiveSkill, exhaustion, recoveryTurnsRemaining };
}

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

  it('orders by effective skill highest first by default, reverses on a second press, and ties by Instance ID', () => {
    const agents = [agent('agent-10', 50, 3), agent('agent-2', 80, 9), agent('agent-9', 50, 1)];
    expect(sortBadges(agents, DEFAULT_SORT).map((a) => a.id)).toEqual(['agent-2', 'agent-9', 'agent-10']);
    const reversed = pressSort(DEFAULT_SORT, 'skill');
    expect(reversed).toEqual({ key: 'skill', reversed: true, held: null });
    expect(sortBadges(agents, reversed).map((a) => a.id)).toEqual(['agent-9', 'agent-10', 'agent-2']);
    expect(pressSort(reversed, 'skill')).toEqual(DEFAULT_SORT);
    expect(sortBadges(agents, pressSort(reversed, 'exhaustion')).map((a) => a.id)).toEqual([
      'agent-9',
      'agent-10',
      'agent-2',
    ]);
  });

  it('holds the chosen order by the Hold button, puts a joining Agent last, and orders again on any press', () => {
    const agents = [agent('agent-10', 50, 3), agent('agent-2', 80, 9), agent('agent-9', 50, 1)];
    const reversed = pressSort(DEFAULT_SORT, 'skill');
    const shown = sortBadges(agents, reversed).map((a) => a.id);
    const held = pressHold(reversed, shown);
    expect(held).toEqual({ key: 'skill', reversed: true, held: ['agent-9', 'agent-10', 'agent-2'] });
    // The Agents change, e.g. agent-2 loses skill and agent-3 joins, yet the held ones stay where they stood.
    const changed = [
      agent('agent-10', 50, 3),
      agent('agent-2', 1, 9),
      agent('agent-9', 90, 1),
      agent('agent-3', 70, 0),
    ];
    expect(sortBadges(changed, held).map((a) => a.id)).toEqual(['agent-9', 'agent-10', 'agent-2', 'agent-3']);
    // Hold again, or the chosen order, orders again in the chosen direction; another order starts unreversed.
    expect(pressHold(held, shown)).toEqual(reversed);
    expect(pressSort(held, 'skill')).toEqual(reversed);
    expect(pressSort(held, 'exhaustion')).toEqual({ key: 'exhaustion', reversed: false, held: null });
  });

  it('orders by Recovery turns remaining only in Recovery, fewest first', () => {
    expect(sortKeys('recovery')).toContain('recovery');
    expect(sortKeys('standby')).not.toContain('recovery');
    const agents = [agent('agent-1', 10, 0, 12), agent('agent-2', 10, 0, 3)];
    expect(sortBadges(agents, { key: 'recovery', reversed: false, held: null }).map((a) => a.id)).toEqual([
      'agent-2',
      'agent-1',
    ]);
  });
});

describe('AVIEW: Agent badges', () => {
  it('tints from 0% at effective skill 0 up to its full strength, linearly, and no further', () => {
    expect(tintPercent(0)).toBe(0);
    expect(tintPercent(FULL_TINT_SKILL / 2)).toBe(FULL_TINT_PERCENT / 2);
    expect(tintPercent(FULL_TINT_SKILL * 2)).toBe(FULL_TINT_PERCENT);
  });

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
