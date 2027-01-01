/**
 * ASIM, Keeping: puts the Turns of an Autopilot run into words: what the Autopilot AI did, as the History View of the game
 * tells it, and what came of it. They are kept with the run, so that it only has to be loaded to see them. Both the Web
 * Workers of the Autopilot simulator and the threads of a command use this. Nothing here reads a browser.
 */
import type { HistoryEntry } from '../../engine/index.ts';
import type { NamedIn } from '../../simulators/runs/playing.ts';
import type { ToldEvent, TurnTold } from '../../simulators/runs/run.ts';
import { groupDigits } from '../format.ts';
import { actionLines, actionNamesIn } from '../history-actions.ts';

/** What puts the Turns of a Campaign into words, by how it stands now. */
export function tellTurns({ live, retired, game }: NamedIn): (entry: HistoryEntry) => TurnTold {
  const names = actionNamesIn(live, retired, game);
  return ({ actions, report }) => {
    const events: readonly ToldEvent[] = [
      ...report.missions.map(({ missionSite, result, killed }): ToldEvent => ({
        text: `${names.missionSite(missionSite)} ${result}${killed.length === 0 ? '' : `, ${groupDigits(killed.length)} killed`}`,
        tone: result === 'Won' ? 'good' : 'bad',
      })),
      ...report.expiredMissionSites.map((site): ToldEvent => ({
        text: `${names.missionSite(site)} Expired`,
        tone: 'bad',
      })),
      ...report.investigationsCompleted.map(({ investigation }): ToldEvent => ({
        text: `Investigation of ${names.investigationLead(investigation)} completed`,
        tone: 'good',
      })),
      ...report.investigationsInterrupted.map(({ investigation }): ToldEvent => ({
        text: `Investigation of ${names.investigationLead(investigation)} interrupted`,
        tone: 'bad',
      })),
      ...report.discoveredLeads.map((lead): ToldEvent => ({
        text: `Lead discovered: ${names.lead(lead)}`,
        tone: 'notice',
      })),
      ...report.createdMissionSites.map((site): ToldEvent => ({
        text: `New Mission site: ${names.missionSite(site)}`,
        tone: 'notice',
      })),
      ...(report.ending === null
        ? []
        : [{ text: report.ending, tone: report.ending === 'Victory' ? 'good' : 'bad' } as const]),
    ];
    return { actions: actionLines(actions, names), events };
  };
}
