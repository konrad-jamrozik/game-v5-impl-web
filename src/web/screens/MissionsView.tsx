/**
 * MVIEW: the Missions View. Three panes read left to right as the Player decides: which Mission site, what is there,
 * and who goes.
 */
import { AGENT_COLUMN_WIDTH, AGENT_WITH_RANK_COLUMN_WIDTH, CR_COLUMN_WIDTH } from '../table-widths.ts';
import { rankOf, type RankThreshold } from '../rank.ts';
import { RankInsigniaIcon } from '../rank-insignia.tsx';
import { useEffect, useState, type ReactNode } from 'react';
import type {
  ConsequenceView,
  CurrentLiveWorldStateView,
  HistoryEntry,
  MissionSiteView,
} from '../../engine/index.ts';
import { Consequences } from '../consequences.tsx';
import { enemyGroups } from '../enemy-groups.ts';
import { agentNameOf, agentNames } from '../agent-names.ts';
import { enemyLabels } from '../enemy-labels.ts';
import { decimalText, groupDigits, wholeText } from '../format.ts';
import {
  appliedConsequence,
  conditionText,
  finalState,
  historyMission,
  participantRowClass,
  toneClass,
  type HistoryMission,
} from '../mission-outcome.ts';
import { act, theEngine, type Snapshot } from '../store.ts';
import { confirmTiredDeployment } from '../tired-deployment.ts';
import { TutorialBubble } from './TutorialBubble.tsx';
import { Exhaustion, exhaustionLevels } from '../condition.tsx';
import { DEPLOY_NUMERIC, deployRows, type DeployKey } from '../deploy-table.ts';
import { useRowSelection } from '../row-selection.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { pressHeader, type SortTier } from '../table-sort.ts';
import { Button, Grid, SortMark, ariaSort, withShortcut } from '../ui.tsx';
import { DetailView } from './DetailView.tsx';
import { instanceNumber } from '../memorial.ts';
import type { ReportTarget } from './TurnReportView.tsx';
import { combatShare } from '../combat-share.ts';
import { usePlace, usePlaceName, usePlaceState } from '../place.tsx';
import { missionSiteTitle, missionSiteTitleText } from '../mission-gains.ts';
import { BuyMissingAmmo } from './BuyMissingAmmo.tsx';
import { WholeScreen } from './ChartFullScreen.tsx';
import { EquipTable } from './EquipTable.tsx';

/**
 * MVIEW, Selected Mission site: each change written as what it does, e.g. "+60 money", "Panic −0.50", "Red Dawn
 * Eliminated", or "Campaign lost"; Panic with two decimals under GUI, Decimal quantities shown.
 */
export function consequenceParts(c: ConsequenceView, factionName: string): string[] {
  const parts: string[] = [];
  if (c.money !== 0) {
    parts.push(`${c.money > 0 ? '+' : '−'}${groupDigits(Math.abs(c.money))} money`);
  }
  if (c.fundingChange !== 0) {
    parts.push(`${c.fundingChange > 0 ? '+' : '−'}${groupDigits(Math.abs(c.fundingChange))} funding`);
  }
  if (c.panicReductionHundredths !== 0) {
    parts.push(`Panic −${decimalText(c.panicReductionHundredths)}`);
  }
  if (c.panicIncreaseHundredths !== 0) {
    parts.push(`Panic +${decimalText(c.panicIncreaseHundredths)}`);
  }
  if (c.eliminatesTargetFaction) {
    parts.push(`${factionName} Eliminated`);
  }
  if (c.defeat) {
    parts.push('Campaign lost');
  }
  return parts;
}

type ListItem = { readonly site: MissionSiteView; readonly detail: ReactNode; readonly tone?: string };

/**
 * MVIEW, Combat ratings: the one style the Combat ratings share, so that each stands out from the figures around it:
 * the Label "Combat rating" followed by the value in the Figure style and Accent text; a Concluded Mission site's at
 * Combat start and at Combat end, e.g. "240 → 0".
 */
function CombatRating(props: { value: number | string; testId: string }) {
  return (
    <span className="combat-rating" data-testid={props.testId}>
      <span className="label">Combat rating</span>
      <span className="figure tone-accent">
        {typeof props.value === 'number' ? groupDigits(props.value) : props.value}
      </span>
    </span>
  );
}

export function MissionsView(props: {
  snapshot: Snapshot;
  state: CurrentLiveWorldStateView;
  locked: string | null;
  initial: string | null;
  /** CSCR, View trail, Follow: opens another Detail view with an item selected. */
  onShow: (target: ReportTarget) => void;
  onClose: () => void;
}) {
  const { snapshot, state, locked } = props;
  // MVIEW, Mission site list: a Mission site selected from another view that is in a final state opens the View with
  // the toggle on Concluded, so that the selected Mission site is in the list. CSCR, View trail: both are part of the
  // place, so that Go back shows the selected Mission site again after following one of its Agents.
  const [showConcluded, setShowConcluded] = usePlaceState(
    'showConcluded',
    props.initial !== null &&
      (snapshot.retired?.missionSites.some((site) => site.id === props.initial) ?? false),
  );
  const [picked, setPicked] = usePlaceState<string | null>('picked', props.initial);
  const [checked, setChecked] = useState<readonly string[]>([]);
  // MVIEW, Equipping the team: the Deploy button opens the team's Equip table as a Follow; the team is part of the
  // place, so that going back to it shows it again.
  const place = usePlace();
  const [prepare, setPrepare] = usePlaceState<{
    readonly site: string;
    readonly team: readonly string[];
  } | null>('prepare', null);

  const factionName = (id: string) => state.factions.find((faction) => faction.id === id)?.name ?? id;
  const retired = snapshot.retired;
  const entries = snapshot.history?.entries ?? [];
  const active = state.missionSites
    .filter((site) => site.lifecycle === 'Active')
    .sort((a, b) => a.turnsUntilExpiration - b.turnsUntilExpiration);
  const deployed = state.missions
    .filter((mission) => mission.lifecycle === 'Deployed')
    .flatMap((mission) => {
      const site = state.missionSites.find((item) => item.id === mission.missionSite);
      return site === undefined
        ? []
        : [
            {
              site,
              detail: `${factionName(site.targetFaction)} · ${groupDigits(mission.teamSent.length)} Agents`,
              tone: 'secondary',
            },
          ];
    });
  // MVIEW, Mission site list: each concluded Mission site with its target Faction and the final state it reached.
  const concluded: ListItem[] = [...(retired?.missionSites ?? [])].reverse().map((site) => {
    const reached = finalState(site.lifecycle, historyMission(entries, site.id));
    return {
      site,
      detail: (
        <>
          <span className="secondary">{factionName(site.targetFaction)} · </span>
          <span className={reached === null ? '' : toneClass(reached.tone)}>
            {reached?.text ?? site.lifecycle}
          </span>
        </>
      ),
    };
  });

  const everySite = [...state.missionSites, ...(retired?.missionSites ?? [])];
  const preparedSite =
    prepare === null
      ? undefined
      : state.missionSites.find((site) => site.id === prepare.site && site.lifecycle === 'Active');
  usePlaceName(preparedSite === undefined ? null : 'Deploy');
  if (prepare !== null && preparedSite !== undefined) {
    return (
      <TeamEquip
        site={preparedSite}
        team={prepare.team.filter((id) => state.agents.some((agent) => agent.id === id))}
        snapshot={snapshot}
        state={state}
        locked={locked}
        factionName={factionName}
        onShow={props.onShow}
        onClose={props.onClose}
        onDeployed={() => {
          setChecked([]);
          if (place.back === null) {
            setPrepare(null);
          } else {
            place.back.go();
          }
        }}
      />
    );
  }
  const selected =
    everySite.find((site) => site.id === picked) ?? (showConcluded ? concluded[0]?.site : active[0]) ?? null;

  const list = (title: string, items: readonly ListItem[], testId: string) =>
    items.length === 0 ? null : (
      <div className="list-group" data-testid={testId}>
        <div className="sit-group-head">
          <span className="label">{title}</span>
          <span className="figure tone-accent">{groupDigits(items.length)}</span>
        </div>
        {items.map((item) => (
          <button
            key={`${testId}-${item.site.id}`}
            type="button"
            className={`list-row${selected?.id === item.site.id ? ' list-row-on' : ''}`}
            data-sound="select"
            data-testid={`site-${item.site.id}`}
            onClick={() => {
              setPicked(item.site.id);
              setChecked([]);
            }}
          >
            {/* MVIEW, Mission site list: the Instance ID after the name, in Text muted; in a narrow pane it moves
                onto a line of its own as a whole. */}
            <span className="list-name">
              {item.site.name}{' '}
              <span className="list-id figure muted small">{instanceNumber(item.site.id)}</span>
            </span>
            <span className={`list-value ${item.tone ?? ''}`}>{item.detail}</span>
          </button>
        ))}
      </div>
    );

  return (
    <DetailView
      id="missions"
      title="Missions"
      aside={`${groupDigits(active.length)} Active`}
      // MVIEW, Mission site list: the Concluded toggle follows the number of Active Mission sites in the title row.
      lead={
        <button
          type="button"
          className={showConcluded ? 'chip chip-on' : 'chip'}
          data-testid="missions-concluded"
          data-sound="select"
          onClick={() => {
            setShowConcluded(!showConcluded);
            setPicked(null);
          }}
        >
          Concluded {groupDigits(retired?.missionSites.length ?? 0)}
        </button>
      }
      onClose={props.onClose}
    >
      <div className={selected?.lifecycle === 'Active' ? 'panes' : 'panes panes-two'}>
        <div className="pane pane-list">
          {showConcluded ? (
            concluded.length === 0 ? (
              <p className="muted">No Mission site has reached a final state yet.</p>
            ) : (
              list('Concluded', concluded, 'missions-concluded-list')
            )
          ) : active.length === 0 && deployed.length === 0 ? (
            <p className="muted">
              No Mission sites now. Completing the Investigation of a Lead creates one, and so does a Faction
              operation.
            </p>
          ) : (
            <>
              {list(
                'Active Mission sites',
                active.map((site) => ({
                  site,
                  detail: `${site.kind} · ${factionName(site.targetFaction)} · ${groupDigits(site.turnsUntilExpiration)} T left`,
                  tone: site.turnsUntilExpiration <= 2 ? 'tone-accent' : 'secondary',
                })),
                'missions-active',
              )}
              {list('Deployed this Turn', deployed, 'missions-deployed')}
            </>
          )}
        </div>
        {selected === null ? null : (
          <SiteDetails
            site={selected}
            snapshot={snapshot}
            state={state}
            entries={entries}
            factionName={factionName}
            onShow={props.onShow}
          />
        )}
        {selected?.lifecycle === 'Active' ? (
          <Deployment
            key={selected.id}
            site={selected}
            snapshot={snapshot}
            state={state}
            locked={locked}
            checked={checked}
            onCheck={setChecked}
            onShow={props.onShow}
            onDeploy={(team) => {
              // MVIEW, Equipping the team: the Deploy button opens the team's Equip table, from which it is deployed.
              place.follow();
              setPrepare({ site: selected.id, team });
            }}
          />
        ) : null}
      </div>
    </DetailView>
  );
}

/**
 * MVIEW, Equipping the team: the Equip table of the team alone, over the whole screen, titled "Deploy" with the Mission
 * site title; its title row holds the team's Combat rating with its share, Buy missing Ammo, and the primary Deploy
 * button, which deploys the team after the warning on deploying tired Agents and returns to the Missions View.
 */
function TeamEquip(props: {
  site: MissionSiteView;
  team: readonly string[];
  snapshot: Snapshot;
  state: CurrentLiveWorldStateView;
  locked: string | null;
  factionName: (id: string) => string;
  onShow: (target: ReportTarget) => void;
  onClose: () => void;
  onDeployed: () => void;
}) {
  const { player } = theEngine();
  const { site, team, snapshot, state, locked } = props;
  const agents = state.agents.filter((agent) => team.includes(agent.id));
  const preview = team.length === 0 ? null : player.queries.previewDeployment(site.id, team);
  const rating = preview !== null && preview.ok ? preview.value.teamCombatRating : 0;
  const share = combatShare(rating, site.enemiesCombatRating);
  const reason =
    locked ??
    (preview === null
      ? 'No Agent of the team can be deployed.'
      : !preview.ok
        ? preview.error.message
        : preview.value.accepted
          ? null
          : (preview.value.message ?? 'The deployment would be refused.'));
  const title = missionSiteTitleText(
    missionSiteTitle(site.id, site, { name: site.name, kind: site.kind }, props.factionName),
  );
  return (
    <WholeScreen active>
      <DetailView
        id="missions"
        title="Deploy"
        aside={title}
        lead={
          <>
            <span className="deploy-combat-rating control-backdrop">
              <CombatRating value={rating} testId="team-combat-rating" />
              {share === null ? null : (
                <span className={`figure combat-share ${share.tone}`} data-testid="team-combat-share">
                  · {groupDigits(share.percent)}%
                </span>
              )}
            </span>
            <BuyMissingAmmo state={state} locked={locked} />
          </>
        }
        actions={
          <Button
            kind="primary"
            className="team-deploy"
            testId="team-deploy"
            disabledReason={reason}
            onClick={() => {
              void confirmTiredDeployment(state, team).then((confirmed) => {
                if (confirmed) {
                  act(() => player.actions.deployAgents(site.id, team));
                  props.onDeployed();
                }
              });
            }}
          >
            Deploy {groupDigits(team.length)}
          </Button>
        }
        onClose={props.onClose}
      >
        <div className="equip-view" data-testid="team-equip">
          <EquipTable
            agents={agents}
            state={state}
            retired={snapshot.retired}
            ranks={snapshot.gameData?.ranks ?? []}
            levels={exhaustionLevels(snapshot.gameData)}
            locked={locked}
            team={team}
            onOpenDetails={(id) => {
              props.onShow({ kind: 'agent', agent: id });
            }}
            onShow={props.onShow}
          />
        </div>
      </DetailView>
    </WholeScreen>
  );
}

function SiteDetails(props: {
  site: MissionSiteView;
  snapshot: Snapshot;
  state: CurrentLiveWorldStateView;
  entries: readonly HistoryEntry[];
  factionName: (id: string) => string;
  onShow: (target: ReportTarget) => void;
}) {
  const { player } = theEngine();
  const { site, snapshot, state, entries, factionName } = props;
  const target = factionName(site.targetFaction);
  const origin =
    site.origin.kind === 'Investigation'
      ? `Lead: ${snapshot.retired?.leads.find((lead) => lead.id === site.lead)?.name ?? site.lead ?? '-'}`
      : `Faction operation: ${site.operationLevel?.name ?? '-'}`;
  const mission = state.missions.find((item) => item.id === site.mission);
  const record = historyMission(entries, site.id);
  const reached = finalState(site.lifecycle, record);
  const won = consequenceParts(site.rewards, target);
  const lost = consequenceParts(site.penalties, target);
  const applied = reached === null ? null : appliedConsequence(entries, site.id, record);
  return (
    <div className="pane" data-testid={`site-details-${site.id}`}>
      <h4 className="pane-title" title={`${site.name} ${instanceNumber(site.id)}`}>
        {site.name} <span className="figure muted small">{instanceNumber(site.id)}</span>
      </h4>
      <dl className="pairs">
        <dt>Kind</dt>
        <dd>{site.kind}</dd>
        <dt>Origin</dt>
        <dd>{origin}</dd>
        {/* MVIEW, Selected Mission site: the target Faction under the Label "Faction", never "Target". */}
        <dt>Faction</dt>
        <dd data-testid="site-faction">{target}</dd>
        <dt>Turn created</dt>
        <dd className="figure">{groupDigits(site.turnCreated)}</dd>
        {site.lifecycle === 'Active' ? (
          <>
            <dt>Expires in</dt>
            <dd className="figure">{groupDigits(site.turnsUntilExpiration)} T</dd>
          </>
        ) : null}
        {/* MVIEW, Final state: a Concluded Mission site shows its Mission's outcome instead of "Concluded". */}
        <dt>State</dt>
        <dd className={reached === null ? '' : toneClass(reached.tone)} data-testid="site-state">
          {reached?.text ?? site.lifecycle}
        </dd>
      </dl>
      {/* MVIEW, Selected Mission site: the Consequences come before the Enemies. */}
      <div className="label pane-sub">Consequences</div>
      {reached === null ? (
        <dl className="pairs">
          <dt>If won</dt>
          <dd className="tone-good">{won.length === 0 ? 'nothing' : won.join(', ')}</dd>
          <dt>If lost or expired</dt>
          <dd className="tone-bad">{lost.length === 0 ? 'nothing' : lost.join(', ')}</dd>
        </dl>
      ) : (
        /* MVIEW, Selected Mission site: once in a final state, only the Consequences that applied. */
        <div data-testid="applied-consequences">
          {applied === null || appliedNothing(applied) ? (
            <span className="muted">Applied: none</span>
          ) : (
            <Consequences consequence={applied} label="Applied" />
          )}
        </div>
      )}
      {site.lifecycle === 'Concluded' && record !== null ? (
        <Participants
          site={site}
          record={record}
          agentNames={agentNames(state.agents, snapshot.retired?.agents)}
          onShow={props.onShow}
        />
      ) : (
        /* MVIEW, Combat ratings: the Enemies' Combat rating sits on the line of the Enemies heading and ends at the
           right edge of the Enemies lines. */
        <div className="enemies-block">
          <div className="sit-group-head pane-sub">
            <span className="label">Enemies</span>
            <CombatRating value={site.enemiesCombatRating} testId="enemies-combat-rating" />
          </div>
          <EnemyLines
            site={site}
            archetypeOrder={(snapshot.gameData?.enemyArchetypes ?? []).map((archetype) => archetype.id)}
          />
        </div>
      )}
      {site.lifecycle === 'Deployed' && mission !== undefined ? (
        <>
          <div className="label pane-sub">Mission</div>
          <dl className="pairs">
            <dt>Team sent</dt>
            <dd className="figure">{mission.teamSent.join(' · ')}</dd>
          </dl>
          {/* MVIEW, Selected Mission site: the Combat rating of a Deployed Mission's Current team. */}
          <div className="combat-rating-row">
            <CombatRating
              value={teamCombatRating(player, mission.currentTeam)}
              testId="current-team-combat-rating"
            />
          </div>
        </>
      ) : null}
    </div>
  );
}

/** Whether a Consequence record changed nothing, e.g. a Lost Initiative Mission's. */
function appliedNothing(c: HistoryMission['consequence']): boolean {
  return (
    c.money === 0 &&
    c.fundingChange === 0 &&
    c.panicIncreaseHundredths === 0 &&
    c.panicReductionHundredths === 0 &&
    c.eliminatedFaction === null &&
    !c.defeat
  );
}

/**
 * MVIEW, Concluded Mission site: the Enemies and then the Agents of the Team sent, each participant's effective skill
 * and current health at Combat start and at Combat end and its final condition, from the History entry; each side's
 * Combat rating at Combat start and at Combat end on the line of its heading.
 */
function Participants(props: {
  site: MissionSiteView;
  record: HistoryMission;
  /** GUI, Agent shown by name: the Agent name of every Agent, Serving or Terminated. */
  agentNames: ReadonlyMap<string, string>;
  onShow: (target: ReportTarget) => void;
}) {
  const { site, record } = props;
  const labels = enemyLabels(site.enemies);
  const side = (which: 'enemy' | 'agent') => {
    const rows = record.participants.filter((participant) => participant.side === which);
    const key = which === 'enemy' ? 'enemies' : 'agents';
    return (
      <div className="enemies-block" data-testid={`concluded-${key}`}>
        <div className="sit-group-head pane-sub">
          <span className="label">{which === 'enemy' ? 'Enemies' : 'Agents'}</span>
          <CombatRating
            value={`${groupDigits(record.ratingsStart[key])} → ${groupDigits(record.ratingsEnd[key])}`}
            testId={`concluded-${key}-combat-rating`}
          />
        </div>
        {/* VIS, Tables: Skill holds "1,234 → 1,234" (137 px) and Health "123 → 123"; a column headed Agent holds 30
            characters. */}
        <Grid
          widths={[which === 'enemy' ? '160px' : AGENT_COLUMN_WIDTH, '140px', '150px', '136px']}
          className="compact"
        >
          <thead>
            <tr>
              <th>{which === 'enemy' ? 'Enemy' : 'Agent'}</th>
              <th className="num" title="Effective skill">
                Skill
              </th>
              <th className="num">Health</th>
              <th>Condition</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((participant) => (
              <tr
                key={participant.id}
                className={participantRowClass(participant)}
                data-testid={`concluded-row-${participant.id}`}
              >
                <td className={which === 'agent' ? 'figure' : ''}>
                  {which === 'enemy' ? (
                    (labels.get(participant.id) ?? participant.id)
                  ) : (
                    // MVIEW, Concluded Mission site: an Agent's name opens its details as a Follow; it keeps
                    // its row's colour, and the pointer resting on it underlines it.
                    <button
                      type="button"
                      className="history-link figure"
                      data-testid={`concluded-agent-${participant.id}`}
                      data-sound="main"
                      onClick={() => {
                        props.onShow({ kind: 'agent', agent: participant.id });
                      }}
                    >
                      {agentNameOf(props.agentNames, participant.id)}
                    </button>
                  )}
                </td>
                <td className="num">
                  {groupDigits(participant.startEffectiveSkill)} →{' '}
                  {groupDigits(participant.endEffectiveSkill)}
                </td>
                <td className="num">
                  {wholeText(participant.startHealthHundredths)} →{' '}
                  {wholeText(participant.endHealthHundredths)}
                </td>
                <td>{conditionText(participant)}</td>
              </tr>
            ))}
          </tbody>
        </Grid>
      </div>
    );
  };
  return (
    <>
      {side('enemy')}
      {side('agent')}
    </>
  );
}

/** The Combat rating of Agents taken as one side, as the engine computes it. */
function teamCombatRating(player: ReturnType<typeof theEngine>['player'], agents: readonly string[]): number {
  if (agents.length === 0) {
    return 0;
  }
  const preview = player.queries.previewDeployment(null, agents);
  return preview.ok ? preview.value.teamCombatRating : 0;
}

/**
 * MVIEW, Selected Mission site: the Enemies counted by EnemyArchetype, one line each with the Combat rating of one of
 * them, in ascending order of it; their skill, health, and weapon damage are in the Compendium.
 */
function EnemyLines(props: { site: MissionSiteView; archetypeOrder: readonly string[] }) {
  return (
    <div className="enemy-lines" data-testid="enemy-lines">
      {enemyGroups(props.site.enemies, props.archetypeOrder).map((group) => (
        <div key={group.archetype} className="enemy-line" data-testid={`enemy-group-${group.archetype}`}>
          {group.text}
        </div>
      ))}
    </div>
  );
}

function Deployment(props: {
  site: MissionSiteView;
  snapshot: Snapshot;
  state: CurrentLiveWorldStateView;
  locked: string | null;
  checked: readonly string[];
  onCheck: (ids: readonly string[]) => void;
  /** CSCR, View trail, Follow: opens an Agent's details, or the Agents View. */
  onShow: (target: ReportTarget) => void;
  onDeploy: (team: readonly string[]) => void;
}) {
  const { player } = theEngine();
  const { site, snapshot, state, checked, onCheck } = props;
  // GUI, Ranks: the Rank GDRs, whose insignia stand beside the Instance IDs.
  const ranks = snapshot.gameData?.ranks ?? [];
  // MVIEW, Deployment: the Agents that can take orders, are At assignment on Standby or Training, and do not meet the
  // incapacitation condition.
  const candidates = state.agents.filter(
    (agent) =>
      agent.canTakeOrders &&
      agent.agentStatus === 'AtAssignment' &&
      (agent.assignment?.kind === 'Standby' || agent.assignment?.kind === 'Training') &&
      // MISSION, Deploying Agents, precondition 9: an Agent that would be Incapacitated cannot be deployed.
      agent.ableToFight,
  );
  // MVIEW, Deployment: sorting reorders the rows only; `checked` keeps the order in which the Agents were checked.
  const team = checked.filter((id) => candidates.some((agent) => agent.id === id));
  // VIS, Tables: up to four sort tiers over the default order, by Instance ID.
  const [tiers, setTiers] = useState<SortTier<DeployKey>[]>([]);
  const rows = deployRows(candidates, tiers);
  const candidateIds = rows.map((agent) => agent.id);
  // VIS, Tables: Select all checks every row, follows the shown rows while on, and is cleared by any row change.
  const [selectAll, setSelectAll] = useState(false);
  const candidateKey = [...candidateIds].sort().join(',');
  useEffect(() => {
    if (selectAll && (team.length !== candidateIds.length || candidateIds.some((id) => !team.includes(id)))) {
      onCheck([...team, ...candidateIds.filter((id) => !team.includes(id))]);
    }
    // The candidate set is named by its key.
  }, [candidateKey, selectAll]);
  const selection = useRowSelection({
    order: candidateIds,
    selected: team,
    selectable: () => true,
    onChange: (ids) => {
      setSelectAll(false);
      onCheck(ids);
    },
  });
  const header = (key: DeployKey, label: string, title?: string) => {
    const numeric = DEPLOY_NUMERIC.has(key);
    return (
      <th
        className={numeric ? 'sortable num' : 'sortable'}
        title={title}
        aria-sort={ariaSort(tiers, key)}
        data-testid={`deploy-sort-${key}`}
        onClick={() => {
          setTiers(pressHeader(tiers, key, numeric));
        }}
      >
        {label}
        <SortMark tiers={tiers} column={key} />
      </th>
    );
  };
  const taken = state.agency.deployedAgents + team.length;
  const over = taken > state.agency.transportCap;
  const preview = team.length === 0 ? null : player.queries.previewDeployment(site.id, team);
  const refused = preview !== null && preview.ok && !preview.value.accepted ? preview.value.message : null;
  const share = combatShare(
    preview !== null && preview.ok ? preview.value.teamCombatRating : 0,
    site.enemiesCombatRating,
  );
  return (
    <div className="pane" data-testid="deployment">
      <div className="sit-group-head">
        <span className="label">Deploy</span>
      </div>
      {/* MVIEW, Deployment: the Transport cap places taken and, after it on the same line, the Combat rating of the
          checked Agents taken as one side, 0 while none is checked. */}
      <div className="deploy-figures">
        <span className={`figure${over ? ' tone-bad' : ' secondary'}`} data-testid="transport">
          Transport {groupDigits(taken)} / {groupDigits(state.agency.transportCap)}
        </span>
        {/* TUTOR, Tutorial anchors: missions_view.deploy_combat_rating stands beside the Combat rating of the checked
            Agents together with its share. */}
        <span className="deploy-combat-rating">
          <CombatRating
            value={preview !== null && preview.ok ? preview.value.teamCombatRating : 0}
            testId="team-combat-rating"
          />
          {/* MVIEW, Deployment: the share it is of the Enemies' Combat rating, coloured by its band. */}
          {share === null ? null : (
            <span className={`figure combat-share ${share.tone}`} data-testid="team-combat-share">
              · {groupDigits(share.percent)}%
            </span>
          )}
          <TutorialBubble anchor="missions_view.deploy_combat_rating" />
        </span>
      </div>
      {candidates.length === 0 ? (
        <p className="muted small">No Agent on Standby or in Training can be deployed now.</p>
      ) : (
        <>
          {/* MVIEW, Deployment: the note above the table says which Agents it lists. */}
          <p className="muted small table-note" data-testid="deploy-note">
            Showing deployable agents
          </p>
          <Grid
            widths={['36px', AGENT_WITH_RANK_COLUMN_WIDTH, CR_COLUMN_WIDTH, '76px']}
            className="compact pick-grid"
            testId="deploy-grid"
          >
            <thead>
              <tr>
                <th className="check">
                  <input
                    type="checkbox"
                    aria-label="Select all"
                    title={withShortcut('Select all', 'A')}
                    data-testid="deploy-select-all"
                    checked={selectAll}
                    onChange={() => {
                      // SOUNDS, Select click: checking or unchecking Select all.
                      playSound(SOUND.select);
                      if (selectAll) {
                        setSelectAll(false);
                        onCheck([]);
                      } else {
                        setSelectAll(true);
                        onCheck([...team, ...candidateIds.filter((id) => !team.includes(id))]);
                      }
                    }}
                  />
                </th>
                {header('id', 'Agent')}
                {/* MVIEW, Deployment: no Assignment and no skill, the Rank insignia standing beside the Instance ID. */}
                {header('combatRating', 'CR', 'Combat rating')}
                {header('exhaustion', 'Exh.', 'Exhaustion')}
              </tr>
            </thead>
            <tbody>
              {rows.map((agent) => {
                const on = team.includes(agent.id);
                return (
                  <tr key={agent.id} className={on ? 'row-selected' : ''} {...selection.row(agent.id)}>
                    <td className="check">
                      <input
                        type="checkbox"
                        aria-label={`Deploy ${agent.name}`}
                        data-testid={`deploy-pick-${agent.id}`}
                        {...selection.checkbox(agent.id)}
                      />
                    </td>
                    <td className="figure">
                      {/* MVIEW, Deployment: an Agent's name opens its details as a Follow, without checking or
                        unchecking its row, since the row ignores clicks on a button. */}
                      <button
                        type="button"
                        className="history-link figure"
                        data-testid={`deploy-agent-${agent.id}`}
                        data-sound="main"
                        onClick={() => {
                          props.onShow({ kind: 'agent', agent: agent.id });
                        }}
                      >
                        {agent.name}
                      </button>
                      <DeployRankInsignia baseSkillHundredths={agent.skillHundredths} ranks={ranks} />
                    </td>
                    <td className="num">{groupDigits(agent.combatRating ?? 0)}</td>
                    <td className="num">
                      {/* MVIEW, Deployment: every Agent's exhaustion, coloured under VIS, Agent condition. */}
                      <Exhaustion value={agent.exhaustion} levels={exhaustionLevels(snapshot.gameData)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Grid>
        </>
      )}
      <div className="pane-actions">
        {/* MVIEW, Deployment: the Deploy button stands at the left of its line. */}
        <Button
          kind="primary"
          testId={`deploy-${site.id}`}
          disabledReason={
            props.locked ??
            (team.length === 0
              ? 'Check the Agents to deploy first.'
              : over
                ? 'The checked Agents would exceed the Transport cap.'
                : refused)
          }
          onClick={() => {
            props.onDeploy(team);
          }}
        >
          Deploy {groupDigits(team.length)}
        </Button>
        {/* MVIEW, Deployment: at the right, an Agents button opens the Agents View as a Follow. */}
        <Button
          className="pane-action-end"
          testId="deploy-open-agents"
          onClick={() => {
            props.onShow({ kind: 'agents' });
          }}
        >
          Agents
        </Button>
      </div>
    </div>
  );
}

/** MVIEW, Deployment: the Rank insignia of an Agent's Rank after its Instance ID, with the Rank's `name` as tooltip. */
function DeployRankInsignia(props: { baseSkillHundredths: number; ranks: readonly RankThreshold[] }) {
  const rank = rankOf(props.baseSkillHundredths, props.ranks);
  if (rank === null || rank.insignia === null) {
    return null;
  }
  return (
    <span className="deploy-rank" title={rank.name}>
      <RankInsigniaIcon insignia={rank.insignia} />
    </span>
  );
}
