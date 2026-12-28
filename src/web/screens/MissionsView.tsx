/**
 * MVIEW: the Missions View. Two panes read as the Player decides: which Mission site, and then what is there and,
 * under it, who goes.
 */
import { useState, type ReactNode } from 'react';
import type {
  AgentView,
  ConsequenceView,
  CurrentLiveWorldStateView,
  HistoryEntry,
  MissionSiteView,
} from '../../engine/index.ts';
import { agentNameOf, agentNames } from '../agent-names.ts';
import { combatMapCalled } from '../combat-maps.ts';
import { CombatRating, TeamCombatRating } from '../combat-rating.tsx';
import { Consequences } from '../consequences.tsx';
import { enemyGroups } from '../enemy-groups.ts';
import { enemyLabels } from '../enemy-labels.ts';
import { decimalText, groupDigits, wholeText } from '../format.ts';
import { LevelFigure } from '../level-figure.tsx';
import { instanceNumber } from '../memorial.ts';
import { equipmentCatalog, missionEquipment, type EquipmentCatalog } from '../mission-gains.ts';
import {
  appliedConsequence,
  combatantRowClass,
  conditionText,
  finalState,
  historyMission,
  toneClass,
  type HistoryMission,
} from '../mission-outcome.ts';
import { usePlace, usePlaceName, usePlaceState } from '../place.tsx';
import { theEngine, type Snapshot } from '../store.ts';
import { compareValues } from '../table-sort.ts';
import { AGENT_COLUMN_WIDTH } from '../table-widths.ts';
import { Button, Grid } from '../ui.tsx';
import { DeployTable } from './DeployTable.tsx';
import { DetailView } from './DetailView.tsx';
import { EquipmentLists } from './EquipmentLists.tsx';
import { CombatMapDialog, MapFromAbove, mapSizeText } from './MapFromAbove.tsx';
import type { ReportTarget } from './TurnReportView.tsx';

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
  // MVIEW, Deploy table: the Deploy button opens it as a Follow; the Mission site it deploys to is part of the place,
  // so that going back to it shows it again.
  const place = usePlace();
  const [prepare, setPrepare] = usePlaceState<{ readonly site: string } | null>('prepare', null);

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
      <DeployTable
        site={preparedSite}
        snapshot={snapshot}
        state={state}
        locked={locked}
        factionName={factionName}
        onShow={props.onShow}
        onClose={props.onClose}
        onDeployed={() => {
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
      {/* MVIEW: two panes, the selected Mission site taking the width, with its deployment part under its Enemies. */}
      <div className="panes panes-two">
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
          >
            {selected.lifecycle === 'Active' ? (
              <Deployment
                key={selected.id}
                site={selected}
                snapshot={snapshot}
                state={state}
                locked={locked}
                onShow={props.onShow}
                onDeploy={() => {
                  // MVIEW, Deployment: the Deploy button opens the Deploy table as a Follow.
                  place.follow();
                  setPrepare({ site: selected.id });
                }}
              />
            ) : null}
          </SiteDetails>
        )}
      </div>
    </DetailView>
  );
}

function SiteDetails(props: {
  site: MissionSiteView;
  snapshot: Snapshot;
  state: CurrentLiveWorldStateView;
  entries: readonly HistoryEntry[];
  factionName: (id: string) => string;
  onShow: (target: ReportTarget) => void;
  /** MVIEW, Deployment: the deployment part, under the Consequences. */
  children?: ReactNode;
}) {
  const { player } = theEngine();
  const { site, snapshot, state, entries, factionName } = props;
  const target = factionName(site.targetFaction);
  const origin =
    site.origin.kind === 'Investigation'
      ? `Lead: ${snapshot.retired?.leads.find((lead) => lead.id === site.lead)?.name ?? site.lead ?? '-'}`
      : `Faction operation: ${site.operationLevel?.name ?? '-'}`;
  const mission = state.missions.find((item) => item.id === site.mission);
  // MVIEW, Selected Mission site: the Turn its Mission was deployed, which a Concluded Mission keeps among the Retired.
  const deployedIn = (mission ?? snapshot.retired?.missions.find((item) => item.id === site.mission))
    ?.turnDeployed;
  const record = historyMission(entries, site.id);
  const reached = finalState(site.lifecycle, record);
  const won = consequenceParts(site.rewards, target);
  const lost = consequenceParts(site.penalties, target);
  const applied = reached === null ? null : appliedConsequence(entries, site.id, record);
  const ahead = site.lifecycle === 'Active' || site.lifecycle === 'Deployed';
  return (
    <div className="pane" data-testid={`site-details-${site.id}`}>
      <h4 className="pane-title" title={`${site.name} ${instanceNumber(site.id)}`}>
        {site.name} <span className="figure muted small">{instanceNumber(site.id)}</span>
      </h4>
      {/* MVIEW, Selected Mission site: its details, its Consequences, and its deployment part stand at the left, and its
          Enemies over its Combat map at the right. */}
      <div className="site-summary">
        <div className="site-facts">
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
            {deployedIn === undefined ? null : (
              <>
                <dt>Turn deployed</dt>
                <dd className="figure" data-testid="site-turn-deployed">
                  {groupDigits(deployedIn)}
                </dd>
              </>
            )}
            {site.lifecycle === 'Active' ? (
              <>
                <dt>Expires in</dt>
                <dd className="figure">{groupDigits(site.turnsUntilExpiration)} T</dd>
                <dt title="The most Agents that can be deployed to this Mission site">Team limit</dt>
                <dd data-testid="site-team-limit">
                  <span className="figure">{groupDigits(site.teamLimit)}</span> Agents
                </dd>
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
          {props.children}
        </div>
        {site.lifecycle === 'Concluded' && record !== null ? null : (
          <div className="site-there">
            {/* MVIEW, Combat ratings: the Enemies' Combat rating sits on the line of the Enemies heading and ends at the
                right edge of the Enemies lines. */}
            <div className="enemies-block" data-testid="site-enemies">
              <div className="sit-group-head pane-sub">
                <span className="label">Enemies</span>
                <CombatRating
                  value={site.enemiesCombatRating}
                  testId="enemies-combat-rating"
                  title={groundText(
                    snapshot.gameData?.missionSiteArchetypes.find(({ id }) => id === site.archetype)
                      ?.groundFactorHundredths ?? 100,
                  )}
                />
              </div>
              <EnemyLines
                site={site}
                archetypeOrder={(snapshot.gameData?.enemyArchetypes ?? []).map((archetype) => archetype.id)}
              />
            </div>
            {ahead ? <SiteMap id={site.combatMap} /> : null}
          </div>
        )}
      </div>
      {site.lifecycle === 'Concluded' && record !== null ? (
        <>
          <Combatants
            site={site}
            record={record}
            agentNames={agentNames(state.agents, snapshot.retired?.agents)}
            onShow={props.onShow}
          />
          <ConcludedEquipment
            record={record}
            catalog={equipmentCatalog(snapshot.gameData, state.agency.equipment)}
          />
        </>
      ) : null}
      {site.lifecycle === 'Deployed' && mission !== undefined ? (
        <>
          <div className="label pane-sub">Mission</div>
          <dl className="pairs">
            <dt>Team sent</dt>
            <dd>{teamSentText(mission.teamSent, agentNames(state.agents, snapshot.retired?.agents))}</dd>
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

/** MVIEW, Selected Mission site: the Agents of the Team sent by name. */
function teamSentText(teamSent: readonly string[], names: ReadonlyMap<string, string>): string {
  return teamSent.map((id) => agentNameOf(names, id)).join(' · ');
}

/** MVIEW, Selected Mission site: its Combat map from above; a click shows it as large as the screen lets it be. */
function SiteMap(props: { id: string }) {
  const [open, setOpen] = useState(false);
  const shown = combatMapCalled(props.id);
  if (shown === null) {
    return null;
  }
  const { map } = shown;
  return (
    <div className="site-map">
      <div className="sit-group-head pane-sub">
        <span className="label">Combat map</span>
        <span className="figure secondary">{mapSizeText(map)}</span>
      </div>
      <button
        type="button"
        className="site-map-picture"
        title={`${map.name}: show it larger`}
        data-testid="site-combat-map"
        data-sound="main"
        onClick={() => {
          setOpen(true);
        }}
      >
        <MapFromAbove shown={shown} label={`${map.name} from above`} />
        <span className="site-map-name">{map.name}</span>
      </button>
      {open ? (
        <CombatMapDialog
          shown={shown}
          onClose={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * MVIEW, Concluded Mission site: under the tables, the Recovered and Spent lists of its Mission from the History entry,
 * as the Turn Report View shows them; the heading is left out when both lists are.
 */
function ConcludedEquipment(props: { record: HistoryMission; catalog: EquipmentCatalog | null }) {
  const lists = missionEquipment(props.record, props.catalog);
  if (lists.recovered.entries.length + lists.spent.entries.length === 0) {
    return null;
  }
  return (
    <div data-testid="concluded-equipment">
      <div className="label pane-sub">Equipment</div>
      <EquipmentLists lists={lists} />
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
 * MVIEW, Concluded Mission site: the Enemies and then the Agents of the Team sent, the Average level of each, their
 * Health as the Tactical combat began and ended, and their condition at its end, from the History entry; each side's
 * Combat rating at the start and at the end on the line of its heading.
 */
function Combatants(props: {
  site: MissionSiteView;
  record: HistoryMission;
  /** GUI, Agent shown by name: the Agent name of every Agent, Serving or Terminated. */
  agentNames: ReadonlyMap<string, string>;
  onShow: (target: ReportTarget) => void;
}) {
  const { site, record } = props;
  const labels = enemyLabels(site.enemies);
  const side = (which: 'enemy' | 'agent') => {
    const rows = record.combatants.filter((combatant) => combatant.side === which);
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
        {/* VIS, Tables: Level holds "13.0" and Health "130 → 130"; a column headed Agent holds 30 characters. */}
        <Grid
          widths={[which === 'enemy' ? '160px' : AGENT_COLUMN_WIDTH, '72px', '130px', '136px']}
          className="compact"
        >
          <thead>
            <tr>
              <th>{which === 'enemy' ? 'Enemy' : 'Agent'}</th>
              <th className="num" title="Average level of the twelve Attributes">
                Level
              </th>
              <th className="num">Health</th>
              <th>Condition</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((combatant) => (
              <tr
                key={combatant.id}
                className={combatantRowClass(combatant)}
                data-testid={`concluded-row-${combatant.id}`}
              >
                <td className={which === 'agent' ? 'figure' : ''}>
                  {which === 'enemy' ? (
                    (labels.get(combatant.id) ?? combatant.id)
                  ) : (
                    // MVIEW, Concluded Mission site: an Agent's name opens its details as a Follow; it keeps
                    // its row's colour, and the pointer resting on it underlines it.
                    <button
                      type="button"
                      className="history-link figure"
                      data-testid={`concluded-agent-${combatant.id}`}
                      data-sound="main"
                      onClick={() => {
                        props.onShow({ kind: 'agent', agent: combatant.id });
                      }}
                    >
                      {agentNameOf(props.agentNames, combatant.id)}
                    </button>
                  )}
                </td>
                <td className="num">
                  <LevelFigure level={combatant.averageLevel} />
                </td>
                <td className="num">
                  {wholeText(combatant.startHealthHundredths)} → {wholeText(combatant.endHealthHundredths)}
                </td>
                <td>{conditionText(combatant)}</td>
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

/** MISSION, Glossary, Ground factor: what the tooltip of the Enemies' Combat rating says of it, or nothing at 1. */
const groundText = (factorHundredths: number): string | undefined =>
  factorHundredths === 100
    ? undefined
    : `${decimalText(factorHundredths)} times as high as elsewhere, because the Enemies wait on this ground`;

/** The Combat rating of Agents taken as one side, as the engine computes it. */
function teamCombatRating(player: ReturnType<typeof theEngine>['player'], agents: readonly string[]): number {
  if (agents.length === 0) {
    return 0;
  }
  const preview = player.queries.previewDeployment(null, agents);
  return preview.ok ? preview.value.teamCombatRating : 0;
}

/**
 * MVIEW, Selected Mission site: the Enemies counted by EnemyArchetype, one line each with the level and the Combat rating
 * of one of them, in ascending order of the latter; what they wear is in the Compendium.
 */
function EnemyLines(props: { site: MissionSiteView; archetypeOrder: readonly string[] }) {
  return (
    <div className="enemy-lines" data-testid="enemy-lines">
      {enemyGroups(props.site.enemies, props.archetypeOrder).map((group) => (
        <div key={group.archetype} className="enemy-line" data-testid={`enemy-group-${group.archetype}`}>
          <span>{group.name}</span>
          <span className="secondary" title="The level of each of their twelve Attributes">
            Level <LevelFigure level={group.level} />
          </span>
          <span className="secondary">
            CR <span className="figure">{groupDigits(group.combatRating)}</span>
            {group.count === 1 ? '' : ' each'}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * MVIEW, Deployment: the best team that the free places of the Transport cap and the Team limit hold, chosen among
 * `agents`: those of the highest Combat rating, and of equal Combat rating by Instance ID.
 */
function bestTeam(agents: readonly AgentView[], places: number): AgentView[] {
  return [...agents]
    .sort((a, b) => (b.combatRating ?? 0) - (a.combatRating ?? 0) || compareValues(a.id, b.id))
    .slice(0, Math.max(0, places));
}

function Deployment(props: {
  site: MissionSiteView;
  snapshot: Snapshot;
  state: CurrentLiveWorldStateView;
  locked: string | null;
  /** CSCR, View trail, Follow: opens the Agents View. */
  onShow: (target: ReportTarget) => void;
  onDeploy: () => void;
}) {
  const { player } = theEngine();
  const { site, snapshot, state } = props;
  const workStartMax = snapshot.gameData?.agentParameters['exhaustionWorkStartMax'] ?? 30;
  const candidates = state.agents.filter((agent) => agent.deployable);
  const free = state.agency.transportCap - state.agency.deployedAgents;
  // MVIEW, Deployment: the three best teams, Rested, within the exhaustion that work may start at, and any.
  const lines = [
    { key: 'rested', label: 'Rested', from: candidates.filter((agent) => agent.exhaustion === 0) },
    {
      key: 'work',
      label: `Exhaustion ≤ ${groupDigits(workStartMax)}`,
      from: candidates.filter((agent) => agent.exhaustion <= workStartMax),
    },
    { key: 'any', label: 'Any exhaustion', from: candidates },
  ].map((line) => {
    const team = bestTeam(line.from, Math.min(free, site.teamLimit));
    return {
      ...line,
      team,
      rating: teamCombatRating(
        player,
        team.map((agent) => agent.id),
      ),
    };
  });
  return (
    <div className="deployment-part" data-testid="deployment">
      <div className="sit-group-head">
        <span className="label">Deploy</span>
      </div>
      {/* MVIEW, Deployment: the Transport cap places the Deployed Agents take. */}
      <div className="deploy-figures">
        <span className="figure secondary" data-testid="transport">
          Transport {groupDigits(state.agency.deployedAgents)} / {groupDigits(state.agency.transportCap)}
        </span>
      </div>
      {/* MVIEW, Deployment: the Deploy and Agents buttons stand at the right of the three lines, not under them. */}
      <div className="deploy-body">
        <div className="best-teams">
          {lines.map((line) => (
            <div key={line.key} className="best-team" data-testid={`best-team-${line.key}`}>
              <span className="best-team-head">
                <span className="best-team-label">{line.label}</span>
                <span className="figure secondary" data-testid={`best-team-${line.key}-count`}>
                  {groupDigits(line.team.length)} / {groupDigits(line.from.length)} Agents
                </span>
              </span>
              {line.team.length === 0 ? (
                <span className="muted">no Agents</span>
              ) : (
                <TeamCombatRating
                  value={line.rating}
                  enemies={site.enemiesCombatRating}
                  testId={`best-team-${line.key}-rating`}
                />
              )}
            </div>
          ))}
        </div>
        <div className="deploy-buttons">
          {/* MVIEW, Deployment: the Deploy button opens the Deploy table; the Agents button stands under it. */}
          <Button
            kind="primary"
            testId={`deploy-${site.id}`}
            disabledReason={
              props.locked ??
              (candidates.length === 0
                ? 'No Agent on Standby or in Training can be deployed now.'
                : free <= 0
                  ? 'The Deployed Agents take every place of the Transport cap.'
                  : null)
            }
            onClick={props.onDeploy}
          >
            Deploy
          </Button>
          {/* MVIEW, Deployment: at the right, an Agents button opens the Agents View as a Follow. */}
          <Button
            testId="deploy-open-agents"
            onClick={() => {
              props.onShow({ kind: 'agents' });
            }}
          >
            Agents
          </Button>
        </div>
      </div>
    </div>
  );
}
