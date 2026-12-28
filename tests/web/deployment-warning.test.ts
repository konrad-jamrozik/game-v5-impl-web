/** GUI, Warning before a deployment. */
import { describe, expect, it } from 'vite-plus/test';
import { currentLiveWorldStateView, previewDeployment } from '../../src/engine/views/views.ts';
import { deploymentWarning } from '../../src/web/deployment-warning.ts';
import { agentIds, gdrs, newCampaign, tweak } from '../helpers/game.ts';

describe('GUI: Warning before a deployment', () => {
  const base = newCampaign();
  const [rested, tired, worn, unarmed] = agentIds(base) as [string, string, string, string];
  const state = tweak(base, (world) => {
    world.agents[rested]!.state.exactExhaustionHundredths = 1900;
    world.agents[tired]!.state.exactExhaustionHundredths = 2000;
    world.agents[worn]!.state.exactExhaustionHundredths = 4700;
    world.agents[unarmed]!.state.weapon = gdrs.combatParameters.fallbackWeapon;
  });
  const { agents } = currentLiveWorldStateView(state, gdrs);
  const nameOf = (id: string) => agents.find((agent) => agent.id === id)!.name;
  const warned = (ids: readonly string[], of = state) =>
    deploymentWarning(
      agents.filter((agent) => ids.includes(agent.id)),
      previewDeployment(of, gdrs, null, ids).rounds,
    );
  /** The lines that name an Agent; the others introduce them. */
  const named = (text: string | null) => (text ?? '').split('\n').filter((line) => line.startsWith('- '));

  it('gives no warning for a team whose every Agent has exhaustion below 20 and rounds to shoot', () => {
    expect(warned([rested])).toBeNull();
  });

  it('names each Agent with exhaustion of 20 or more, with their exhaustion', () => {
    expect(named(warned([rested, tired, worn]))).toEqual([
      `- ${nameOf(tired)}: exhaustion 20`,
      `- ${nameOf(worn)}: exhaustion 47`,
    ]);
  });

  it('names each Agent who would have nothing to shoot with, by their Weapon', () => {
    const knife = gdrs.weapons.get(gdrs.combatParameters.fallbackWeapon)!.name;
    expect(named(warned([rested, unarmed]))).toEqual([`- ${nameOf(unarmed)}: ${knife}`]);
    const { weapon } = state.world.current.agents[rested]!.state;
    const { name, ammoType } = gdrs.weapons.get(weapon)!;
    const spent = tweak(state, (world) => {
      world.agency.state.storage[ammoType!] = 0;
    });
    expect(named(warned([rested], spent))).toEqual([`- ${nameOf(rested)}: ${name}, no rounds`]);
  });
});
