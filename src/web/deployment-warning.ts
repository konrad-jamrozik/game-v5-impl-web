/**
 * GUI, Warning before a deployment: before a `deployAgents` Player action whose team includes an Agent with exhaustion
 * of 20 or more, or one who would have nothing to shoot with, the GUI warns the Player, naming each such Agent, and asks
 * to confirm. It is a warning, not a block.
 */
import type { AgentView, DeploymentPreview } from '../engine/index.ts';
import { groupDigits } from './format.ts';
import { askToConfirm } from './confirm.ts';

/** The exhaustion from which the GUI warns; a constant of the GUI, not a GDR value, because no game rule reads it. */
export const TIRED_DEPLOYMENT_EXHAUSTION = 20;

/** One reason for the warning: a line that introduces it, and one for each Agent of the team whom it is about. */
function reasonOf(
  agents: readonly AgentView[],
  said: { readonly one: string; readonly several: string },
  detail: (agent: AgentView) => string,
): string[] {
  if (agents.length === 0) {
    return [];
  }
  const who =
    agents.length === 1
      ? `An Agent of this team ${said.one}`
      : `${groupDigits(agents.length)} Agents of this team ${said.several}`;
  return [[`${who}:`, ...agents.map((agent) => `- ${agent.name}: ${detail(agent)}`)].join('\n')];
}

/**
 * The warning text for deploying `team`, whose Agents would set out with `rounds`, or null when nothing needs a warning.
 */
export function deploymentWarning(
  team: readonly AgentView[],
  rounds: DeploymentPreview['rounds'],
): string | null {
  const reasons = [
    ...reasonOf(
      team.filter((agent) => agent.exhaustion >= TIRED_DEPLOYMENT_EXHAUSTION),
      {
        one: 'is tired, and so will hold out for less long in the Tactical combat',
        several: 'are tired, and so will hold out for less long in the Tactical combat',
      },
      (agent) => `exhaustion ${groupDigits(agent.exhaustion)}`,
    ),
    ...reasonOf(
      team.filter((agent) => (rounds[agent.id] ?? 0) === 0),
      {
        one: 'has nothing to shoot with, and so must reach an Enemy to harm them',
        several: 'have nothing to shoot with, and so must reach an Enemy to harm them',
      },
      (agent) => (agent.weaponAmmoType === null ? agent.weaponName : `${agent.weaponName}, no rounds`),
    ),
  ];
  return reasons.length === 0 ? null : reasons.join('\n\n');
}

/**
 * Warns the Player before a deployment; resolves to true when the Player confirms or nothing needs a warning. VIS,
 * Dialogs: Deploy is primary, because Undo Action takes the deployment back.
 */
export async function confirmDeployment(
  team: readonly AgentView[],
  rounds: DeploymentPreview['rounds'],
): Promise<boolean> {
  const warning = deploymentWarning(team, rounds);
  return (
    warning === null ||
    askToConfirm({
      title: `Deploy ${groupDigits(team.length)} ${team.length === 1 ? 'Agent' : 'Agents'}?`,
      body: warning,
      confirm: 'Deploy',
      irreversible: false,
    })
  );
}
