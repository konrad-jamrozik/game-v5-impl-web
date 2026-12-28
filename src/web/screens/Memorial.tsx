/**
 * AVIEW, Memorial: the Terminated Agents, who they had become, and how the service of each ended, newest Turn terminated
 * first. It has no room for the twelve Attributes, so the line above it tells those of the Agent under the pointer.
 */
import type {
  AgentView,
  CurrentLiveWorldStateView,
  CurrentRetiredWorldStateView,
} from '../../engine/index.ts';
import { turnsServed } from '../agent-figures.ts';
import { groupDigits } from '../format.ts';
import { BY_NO_ENEMY, memorialDeath, type MemorialDeath } from '../memorial.ts';
import { usePlaceState } from '../place.tsx';
import type { RankThreshold } from '../rank.ts';
import { TableLink } from '../table-link.tsx';
import type { SortTier } from '../table-sort.ts';
import { agentLine, averageLevelColumn, missionsColumn, nameColumn, rankColumn } from './agent-columns.tsx';
import { AgentTable, type AgentColumn } from './AgentTable.tsx';
import type { ReportTarget } from './TurnReportView.tsx';

export function Memorial(props: {
  agents: readonly AgentView[];
  state: CurrentLiveWorldStateView;
  retired: CurrentRetiredWorldStateView | null;
  ranks: readonly RankThreshold[];
  onOpen: (id: string) => void;
  /** GUI, Links in tables: opens the Missions View with a Mission site selected, as a Follow. */
  onShow: (target: ReportTarget) => void;
}) {
  const { agents, state, retired } = props;
  // VIS, Tables: up to four sort tiers over the default order, newest Turn terminated first and then by Instance ID.
  const [tiers, setTiers] = usePlaceState<SortTier<string>[]>('memorialTiers', []);
  const sites = [...state.missionSites, ...(retired?.missionSites ?? [])];
  // AVIEW, Memorial, Killed by and Mission site: those of a Killed Agent; a Dismissed one has none.
  const deaths = new Map<string, MemorialDeath | null>(
    agents.map((agent) => [
      agent.id,
      memorialDeath(agent.agentStatus === 'Killed' ? agent.killedBy : null, sites),
    ]),
  );
  const deathOf = (agent: AgentView) => deaths.get(agent.id) ?? null;
  const columns: AgentColumn[] = [
    nameColumn({ testId: 'agent-details-', onOpen: props.onOpen }),
    rankColumn(props.ranks),
    averageLevelColumn,
    {
      key: 'turnTerminated',
      label: 'Ended',
      tooltip: 'Turn terminated',
      width: 72,
      numeric: true,
      value: (agent) => agent.turnTerminated ?? 0,
      cell: (agent) => `T${agent.turnTerminated === null ? '-' : groupDigits(agent.turnTerminated)}`,
    },
    {
      // AVIEW, Memorial, Cause: Dismissed in Text muted; Killed by and the Enemy label in Danger text.
      key: 'cause',
      label: 'Cause',
      width: 216,
      value: (agent) => causeText(agent, deathOf(agent)),
      cell: (agent) => {
        const death = deathOf(agent);
        return (
          <span
            className={agent.agentStatus === 'Killed' ? 'tone-bad' : 'muted'}
            title={death?.byNoEnemy === true ? BY_NO_ENEMY : undefined}
            data-testid={`memorial-cause-${agent.id}`}
          >
            {causeText(agent, death)}
          </span>
        );
      },
    },
    missionsColumn,
    {
      key: 'turns',
      label: 'Turns',
      tooltip: 'Turns with the Agency',
      width: 66,
      numeric: true,
      value: (agent) => turnsServed(agent, state.turn),
      cell: (agent) => groupDigits(turnsServed(agent, state.turn)),
    },
    {
      key: 'kills',
      label: 'Kills',
      tooltip: 'Enemies killed',
      width: 62,
      numeric: true,
      value: (agent) => agent.enemiesKilled,
      cell: (agent) => groupDigits(agent.enemiesKilled),
    },
    {
      // GUI, Links in tables: the Mission site opens in the Missions View, as a Concluded Mission site.
      key: 'missionSite',
      label: 'Mission site',
      width: 280,
      value: (agent) => {
        const site = deathOf(agent)?.missionSite;
        return site === undefined ? '' : `${site.name} ${site.number}`;
      },
      cell: (agent) => {
        const site = deathOf(agent)?.missionSite;
        return site === undefined ? null : (
          <TableLink
            testId={`memorial-mission-site-link-${agent.id}`}
            target={{ kind: 'missionSite', missionSite: site.id }}
            onShow={props.onShow}
          >
            {site.name} <span className="figure muted">{site.number}</span>
          </TableLink>
        );
      },
    },
  ];
  return (
    <AgentTable
      agents={agents}
      columns={columns}
      tiers={tiers}
      onTiers={setTiers}
      line={(agent) =>
        agentLine(agent, `${groupDigits(agents.length)} ${agents.length === 1 ? 'Agent' : 'Agents'}`)
      }
      testId="memorial-grid"
      rowTestId="memorial-"
      sortTestId="memorial-sort-"
      empty="No Agent has left the Agency yet."
    />
  );
}

/** AVIEW, Memorial, Cause: "Dismissed", or "Killed by" and the Enemy label of the Enemy who killed the Agent. */
function causeText(agent: AgentView, death: MemorialDeath | null): string {
  return agent.agentStatus !== 'Killed' || death === null ? agent.agentStatus : `Killed by ${death.killedBy}`;
}
