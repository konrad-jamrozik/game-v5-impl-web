/** PAPI, Action preview: `player.queries.previewAction(action)`. */
import { describe, expect, it } from 'vite-plus/test';
import type { Engine, PlayerActionRequest } from '../../src/engine/index.ts';
import { autopilot, ok, startEngine } from '../helpers/engine.ts';

type Commit = (
  ...args: unknown[]
) => Promise<{ ok: boolean; error?: { reason: string | null; message: string } }>;

/** Makes one `player.actions` operation from its request, with its arguments in the order the operation takes them. */
function commit(engine: Engine, request: PlayerActionRequest): ReturnType<Commit> {
  const actions = engine.player.actions as unknown as Record<string, Commit>;
  const a = request.args as Record<string, unknown>;
  const order: Record<string, string[]> = {
    assignAgents: ['agents', 'assignment'],
    hireAgents: ['count'],
    dismissAgents: ['agents'],
    purchaseUpgrade: ['upgrade'],
    equipAgent: ['agent', 'equipment'],
    buyItems: ['items'],
    sellItems: ['items', 'takeEquipped'],
    startInvestigation: ['lead', 'agents'],
    assignAgentsToInvestigation: ['investigation', 'agents'],
    deployAgents: ['missionSite', 'agents'],
  };
  return actions[request.name]!(...(order[request.name] ?? []).map((key) => a[key]));
}

/** A broad set of requests for every kind of `player.actions` operation other than Advance turn, many of them invalid. */
function requestsFor(engine: Engine): PlayerActionRequest[] {
  const live = ok(engine.player.queries.getCurrentLiveWorldState());
  const retired = ok(engine.player.queries.getCurrentRetiredWorldState());
  const ids = live.agents.map((agent) => agent.id);
  const some = ids.filter((_, index) => index % Math.max(1, Math.floor(ids.length / 6)) === 0).slice(0, 6);
  const team = ids.slice(0, 2);
  const items = live.agency.equipment.items;
  const requests: PlayerActionRequest[] = [];
  for (const agent of some) {
    for (const assignment of ['Standby', 'Contracting', 'Training']) {
      requests.push({ name: 'assignAgents', args: { agents: [agent], assignment } });
    }
    for (const item of items.filter((entry) => entry.kind !== 'ammo')) {
      requests.push({ name: 'equipAgent', args: { agent, equipment: item.id } });
    }
  }
  requests.push(
    { name: 'assignAgents', args: { agents: ids, assignment: 'Training' } },
    { name: 'assignAgents', args: { agents: ['nobody'], assignment: 'Standby' } },
    { name: 'hireAgents', args: { count: 1 } },
    { name: 'hireAgents', args: { count: 10_000 } },
    { name: 'dismissAgents', args: { agents: team } },
    { name: 'equipAgent', args: { agent: ids[0], equipment: 'no_such_item' } },
    {
      name: 'sellItems',
      args: { items: items.map((item) => ({ id: item.id, count: 1 })), takeEquipped: false },
    },
    {
      name: 'sellItems',
      args: { items: items.map((item) => ({ id: item.id, count: 1 })), takeEquipped: true },
    },
  );
  for (const item of items) {
    requests.push({ name: 'buyItems', args: { items: [{ id: item.id, count: 3 }] } });
  }
  for (const upgrade of ok(engine.player.queries.getAvailableActions()).purchaseUpgrade) {
    requests.push({ name: 'purchaseUpgrade', args: { upgrade: upgrade.upgrade } });
  }
  for (const lead of retired.leads) {
    requests.push({ name: 'startInvestigation', args: { lead: lead.id, agents: team } });
  }
  for (const investigation of live.investigations) {
    requests.push({
      name: 'assignAgentsToInvestigation',
      args: { investigation: investigation.id, agents: team },
    });
  }
  for (const site of live.missionSites) {
    requests.push({ name: 'deployAgents', args: { missionSite: site.id, agents: some } });
  }
  return requests;
}

async function campaign(): Promise<Engine> {
  const { engine } = await startEngine();
  ok(await engine.session.campaign.create({ seed: 'preview' }));
  return engine;
}

function agentIds(engine: Engine): string[] {
  return ok(engine.player.queries.getCurrentLiveWorldState()).agents.map((agent) => agent.id);
}

describe('PAPI, Action preview', () => {
  it('agrees with making the action at once, whether it succeeds or is rejected', async () => {
    const engine = await campaign();
    const [a1, a2] = agentIds(engine) as [string, string];
    const requests: PlayerActionRequest[] = [
      { name: 'assignAgents', args: { agents: [a1], assignment: 'Contracting' } },
      { name: 'assignAgents', args: { agents: [a2], assignment: 'Standby' } },
      { name: 'assignAgents', args: { agents: [], assignment: 'Training' } },
      { name: 'hireAgents', args: { count: 1 } },
      { name: 'dismissAgents', args: { agents: [a1] } },
    ];
    for (const request of requests) {
      const preview = ok(engine.player.queries.previewAction(request));
      const actions = engine.player.actions as unknown as Record<
        string,
        (...args: unknown[]) => Promise<{ ok: boolean; error?: { reason: string | null; message: string } }>
      >;
      const before = JSON.stringify(ok(engine.player.queries.getCurrentLiveWorldState()));
      const result =
        request.name === 'assignAgents'
          ? await actions['assignAgents']!(request.args['agents'], request.args['assignment'])
          : request.name === 'dismissAgents'
            ? await actions['dismissAgents']!(request.args['agents'])
            : await actions['hireAgents']!(request.args['count']);
      expect(result.ok).toBe(preview.available);
      if (!result.ok) {
        expect(preview.message).toBe(result.error?.message);
      }
      if (result.ok) {
        ok(await engine.session.timeline.undoAction());
      }
      expect(JSON.stringify(ok(engine.player.queries.getCurrentLiveWorldState()))).toBe(before);
    }
  });

  it('agrees with making the action, for every kind of action, through a Campaign the Basic Autopilot AI plays', async () => {
    const { engine } = await startEngine();
    ok(await engine.session.campaign.create({ seed: 'preview-played' }));
    let compared = 0;
    let accepted = 0;
    for (let turn = 1; turn <= 40; turn += 1) {
      if (turn % 4 === 1) {
        const available = ok(engine.player.queries.getAvailableActions());
        for (const request of requestsFor(engine)) {
          const preview = ok(engine.player.queries.previewAction(request));
          // PAPI, Action discovery reports the same availability for the actions it lists.
          if (request.name === 'purchaseUpgrade') {
            const listed = available.purchaseUpgrade.find(
              (entry) => entry.upgrade === request.args['upgrade'],
            );
            expect(listed?.available).toBe(preview.available);
            expect(listed?.message ?? null).toBe(preview.message);
          }
          if (request.name === 'hireAgents' && request.args['count'] === 1) {
            expect(available.hireAgents.available).toBe(preview.available);
            expect(available.hireAgents.message).toBe(preview.message);
          }
          const before = JSON.stringify(ok(engine.player.queries.getCurrentLiveWorldState()));
          const result = await commit(engine, request);
          expect(result.ok, `${request.name} ${JSON.stringify(request.args)}`).toBe(preview.available);
          if (result.ok) {
            accepted += 1;
            // An accepted action with no effect is not a Player action, so there is nothing to undo.
            if (JSON.stringify(ok(engine.player.queries.getCurrentLiveWorldState())) !== before) {
              ok(await engine.session.timeline.undoAction());
            }
          } else {
            expect(preview.message).toBe(result.error?.message);
            expect(preview.reason).toBe(result.error?.reason ?? null);
          }
          expect(JSON.stringify(ok(engine.player.queries.getCurrentLiveWorldState()))).toBe(before);
          compared += 1;
        }
      }
      await autopilot(engine, { kind: 'turnAdvancements', count: 1 });
    }
    // The set must exercise both outcomes broadly, or the comparison proves little.
    expect(compared).toBeGreaterThan(300);
    expect(accepted).toBeGreaterThan(50);
  }, 120_000);

  it('changes nothing and is not a Player action', async () => {
    const engine = await campaign();
    const [a1] = agentIds(engine) as [string];
    const state = JSON.stringify(ok(engine.player.queries.getCurrentLiveWorldState()));
    const timeline = JSON.stringify(ok(engine.session.timeline.getStatus()));
    ok(
      engine.player.queries.previewAction({
        name: 'assignAgents',
        args: { agents: [a1], assignment: 'Training' },
      }),
    );
    ok(engine.player.queries.previewAction({ name: 'advanceTurn', args: {} }));
    expect(JSON.stringify(ok(engine.player.queries.getCurrentLiveWorldState()))).toBe(state);
    expect(JSON.stringify(ok(engine.session.timeline.getStatus()))).toBe(timeline);
  });

  it('reports Advance turn as accepted for the Session controller outside Autopilot', async () => {
    const engine = await campaign();
    expect(ok(engine.player.queries.previewAction({ name: 'advanceTurn', args: {} }))).toMatchObject({
      available: true,
      reason: null,
      message: null,
    });
  });
});
