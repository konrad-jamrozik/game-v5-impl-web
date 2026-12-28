/** GUI, Warning on deploying tired Agents. */
import { describe, expect, it } from 'vite-plus/test';
import { currentLiveWorldStateView } from '../../src/engine/views/views.ts';
import { tiredDeploymentMessage } from '../../src/web/tired-deployment.ts';
import { agentIds, gdrs, newCampaign, tweak } from '../helpers/game.ts';

describe('GUI: Warning on deploying tired Agents', () => {
  const base = newCampaign();
  const [a1, a2, a3] = agentIds(base) as [string, string, string];
  const state = tweak(base, (world) => {
    world.agents[a1]!.state.exactExhaustionHundredths = 1900;
    world.agents[a2]!.state.exactExhaustionHundredths = 2000;
    world.agents[a3]!.state.exactExhaustionHundredths = 4700;
  });
  const view = currentLiveWorldStateView(state, gdrs);

  it('gives no warning for a team whose every Agent has exhaustion below 20', () => {
    expect(tiredDeploymentMessage(view, [a1])).toBeNull();
  });

  it('names each Agent with exhaustion of 20 or more, with their exhaustion', () => {
    // GUI, Agent shown by name: the warning names each Agent by their Agent name.
    const name = (id: string) => view.agents.find((agent) => agent.id === id)!.name;
    // The first line introduces the warning, and each further line names one Agent.
    const [, ...lines] = tiredDeploymentMessage(view, [a1, a2, a3])!.split('\n');
    expect(lines).toEqual([`- ${name(a2)}: exhaustion 20`, `- ${name(a3)}: exhaustion 47`]);
  });
});
