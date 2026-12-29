/**
 * REUSE, Rules read by other rules, Agreement test: MISSION, Deploying Agents rejects exactly the Agents whom the
 * Tactical combat of their Mission would have Incapacitated from its start, because both call the one implementation of
 * TCOMBAT, Combatants out of the fight.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  decodeTacticalSetupSeed,
  setupOfSetupSeed,
} from '../../src/engine/mechanics/tactical-combat/setup-seed.ts';
import { startTacticalCombat } from '../../src/engine/mechanics/tactical-combat/tactical-combat.ts';
import {
  missionFights,
  setupSeedOfMission,
  tacticalBuildOf,
} from '../../src/engine/mechanics/missions/mission-fight.ts';
import { isRejection, type Rejection } from '../../src/engine/result.ts';
import type { CampaignState } from '../../src/engine/state/types.ts';
import {
  act,
  addMissionSite,
  agent,
  agentIds,
  gdrs,
  healthLeft,
  newCampaign,
  setHealthLeft,
  tryAct,
  tweak,
} from '../helpers/game.ts';

const accepted = <T>(value: T | Rejection): T => {
  if (isRejection(value)) {
    throw new Error(value.message);
  }
  return value;
};

/** Whether the only Agent of the only Deployed Mission is Incapacitated when its Tactical combat starts. */
function incapacitatedAtStart(deployed: CampaignState): boolean {
  const world = deployed.world.current;
  const build = tacticalBuildOf(gdrs);
  const [fight] = missionFights(world, gdrs);
  const held = accepted(decodeTacticalSetupSeed(setupSeedOfMission(world, fight!, gdrs)));
  const start = accepted(startTacticalCombat(build.content, accepted(setupOfSetupSeed(build, held))));
  return start.combatants.find((combatant) => combatant.side === 'agents')!.condition === 'incapacitated';
}

describe('REUSE: the condition of an Agent that deployAgents reads', () => {
  it('deployAgents rejects exactly the Agents whom the Tactical combat would have Incapacitated from its start', () => {
    const { state, site } = addMissionSite(newCampaign(), 'apprehend_member');
    const [a1] = agentIds(state) as [string];
    const order = { missionSite: site, agents: [a1] };
    const deployed = act(state, 'deployAgents', order);
    const most = healthLeft(agent(state, a1).state);
    const least = (most * gdrs.tacticalCombatParameters.incapacitatedHealthShare) / 100;
    const { collapseExhaustion } = gdrs.tacticalStrainParameters;
    // Both sides of each clause: the Health left at which somebody is out of the fight, and the exhaustion.
    const decided = [most, least + 0.01, least].flatMap((health) =>
      [0, collapseExhaustion - 0.01, collapseExhaustion].map((exhaustion) => {
        const as = (campaign: CampaignState) =>
          tweak(campaign, (world) => {
            setHealthLeft(world.agents[a1]!.state, health);
            world.agents[a1]!.state.exactExhaustionHundredths = Math.round(exhaustion * 100);
          });
        const answer = tryAct(as(state), 'deployAgents', order);
        const rejected = isRejection(answer) ? answer.reason : null;
        expect({ health, exhaustion, rejected }).toEqual({
          health,
          exhaustion,
          rejected: incapacitatedAtStart(as(deployed)) ? 'agents_incapacitated' : null,
        });
        return rejected !== null;
      }),
    );
    expect(decided).toEqual([false, false, true, false, false, true, true, true, true]);
  });
});
