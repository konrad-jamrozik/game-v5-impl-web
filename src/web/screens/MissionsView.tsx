/**
 * MVIEW: the Missions View. Two panes read as the Player decides: which Mission site, and then what is there and,
 * under it, who goes.
 */
import { AGENT_COLUMN_WIDTH } from '../table-widths.ts';
import { type ReactNode } from 'react';
import type { AgentView } from '../../engine/index.ts';
import { hiddenByChecks, hideExhaustedTooltip, type HideChecks } from '../agent-selection.ts';
import { useHideChecks } from '../hide-checks.ts';
import { compareValues } from '../table-sort.ts';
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
import { act, settingValue, theEngine, type Snapshot } from '../store.ts';
import { confirmTiredDeployment } from '../tired-deployment.ts';
import { TutorialBubble } from './TutorialBubble.tsx';
import { exhaustionLevels } from '../condition.tsx';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { Button, Grid } from '../ui.tsx';
import { DetailView } from './DetailView.tsx';
import { instanceNumber } from '../memorial.ts';
import type { ReportTarget } from './TurnReportView.tsx';
import { combatShare } from '../combat-share.ts';
import { usePlace, usePlaceName, usePlaceState } from '../place.tsx';
import {
  equipmentCatalog,
  missionEquipment,
  missionSiteTitle,
  missionSiteTitleText,
  type EquipmentCatalog,
} from '../mission-gains.ts';
import { EquipmentLists } from './EquipmentLists.tsx';
import { BuyMissingAmmo } from './BuyMissingAmmo.tsx';
import { WholeScreen } from './ChartFullScreen.tsx';
import { EquipTable } from './EquipTable.tsx';
import { LAYOUT_SETTING, layoutOf } from '../agent-grid.ts';
import {
  armoryOf,
  deployColumns,
  donorOrder,
  itemRacks,
  moveToGroup,
  planBestKit,
  planEquip,
  teamFirst,
  TEAM,
} from '../equip-grid.ts';
import { DEPLOY_HELP_PARTS, EquipGrid, EquipViewControls, equipHelpSymbols } from './EquipGrid.tsx';
import { HelpNote } from './HelpNote.tsx';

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

/**
 * MVIEW, Deploy table: the Equip table of every Agent In base, with selection checkboxes that pick the team, over the
 * whole screen, titled "Deploy" with the Mission site title on two lines; its title row holds the Hide checkboxes, the
 * Transport places and the team's Combat rating with its share, Buy missing Ammo, and the primary Deploy button, which
 * deploys the team after the warning on deploying tired Agents and returns to the Missions View.
 */
function DeployTable(props: {
  site: MissionSiteView;
  snapshot: Snapshot;
  state: CurrentLiveWorldStateView;
  locked: string | null;
  factionName: (id: string) => string;
  onShow: (target: ReportTarget) => void;
  onClose: () => void;
  onDeployed: () => void;
}) {
  const { player } = theEngine();
  const { site, snapshot, state, locked } = props;
  const workStartMax = snapshot.gameData?.agentParameters['exhaustionWorkStartMax'] ?? 30;
  // MVIEW, Deploy table: the Hide checkboxes keep what the Player last chose, apart from the Agents View's.
  const [checks, setCheck] = useHideChecks('deploy');
  const [picked, setPicked] = usePlaceState<readonly string[]>('deployPicked', []);
  const agents = state.agents.filter((agent) => agent.inBase && !hiddenByChecks(agent, checks, workStartMax));
  // The team is the checked Agents still shown that can be deployed, in the order they were checked.
  const team = picked.filter((id) => agents.some((agent) => agent.id === id && deployable(agent)));
  const preview = team.length === 0 ? null : player.queries.previewDeployment(site.id, team);
  const rating = preview !== null && preview.ok ? preview.value.teamCombatRating : 0;
  const share = combatShare(rating, site.enemiesCombatRating);
  const taken = state.agency.deployedAgents + team.length;
  const over = taken > state.agency.transportCap;
  const reason =
    locked ??
    (team.length === 0
      ? 'Check the Agents to deploy first.'
      : over
        ? 'The checked Agents would exceed the Transport cap.'
        : preview === null
          ? null
          : !preview.ok
            ? preview.error.message
            : preview.value.accepted
              ? null
              : (preview.value.message ?? 'The deployment would be refused.'));
  const title = missionSiteTitle(site.id, site, { name: site.name, kind: site.kind }, props.factionName);
  // MVIEW, Deploy grid: while the Agents View layout is Grid, the Deploy table stands as the Deploy grid, the Equip grid
  // of the Agents it can send, in a Team and a Deployable group.
  const gridShown = layoutOf(settingValue(snapshot.configuration, LAYOUT_SETTING)) === 'Grid';
  const [gridSelected, setGridSelected] = usePlaceState<readonly string[]>('deploySelected', []);
  const teamAgents = team.flatMap((id) => agents.filter((agent) => agent.id === id));
  const others = agents.filter((agent) => deployable(agent) && !team.includes(agent.id));
  const shownIds = [...team, ...others.map((agent) => agent.id)];
  const armory = armoryOf(state.agency.equipment, state.agents);
  // MVIEW, Deploy grid: an Item any Agent outside the team wears is available to the team, taken off those the Deploy
  // grid does not show first; for an Agent outside the team only Storage counts.
  const donors = donorOrder(state.agents, team, shownIds);
  const plan = (ids: readonly string[], item: string) =>
    planEquip(armory, teamFirst(ids, team), item, (id) => (team.includes(id) ? donors : []));
  const bestKit = planBestKit(armory, teamAgents, donors);
  const bestKitReason =
    locked ??
    (team.length === 0
      ? 'Check the Agents to deploy first.'
      : bestKit.changes.length === 0
        ? 'No better Weapon or Armor is available to the team.'
        : null);
  const hideCheck = (key: keyof HideChecks, label: string) => {
    // MVIEW, Deploy grid: an Agent on Recovery is never Deployable, so Hide recovering stands checked and disabled,
    // and the setting keeps what the Player last chose for the Deploy table.
    const forced = gridShown && key === 'hideRecovering';
    return (
      <label
        className="inline hide-check"
        title={
          forced
            ? 'The Deploy grid shows only Deployable Agents, and an Agent on Recovery never is'
            : key === 'hideExhausted'
              ? hideExhaustedTooltip(workStartMax)
              : undefined
        }
      >
        <input
          type="checkbox"
          data-testid={`deploy-hide-${key === 'hideRecovering' ? 'recovering' : 'exhausted'}`}
          checked={forced || checks[key]}
          disabled={forced}
          onChange={() => {
            playSound(SOUND.select);
            setCheck(key, !checks[key]);
          }}
        />
        {label}
      </label>
    );
  };
  return (
    <WholeScreen active>
      <DetailView
        id="missions"
        title="Deploy"
        // MVIEW, Deploy table: the Mission site title on two lines, so that the title row keeps room for its controls.
        aside={
          <span className="deploy-title" data-testid="deploy-title">
            <span>{title.name}</span>
            <span className="secondary">{title.details}</span>
          </span>
        }
        asideText={missionSiteTitleText(title)}
        lead={
          <>
            {/* MVIEW, Deploy grid: the Table and Grid switch of the Agents View, which sets the same setting, in the
                title row of the Deploy table and of the Deploy grid, so that the Player switches either way. */}
            <EquipViewControls layout={gridShown ? 'Grid' : 'Table'} />
            <div className="control-backdrop hide-checks stacked-checks">
              {hideCheck('hideExhausted', 'Hide exhausted')}
              {hideCheck('hideRecovering', 'Hide recovering')}
            </div>
            {/* MVIEW, Deploy table: the figures take a box as wide as their widest values, which an unseen copy of
                them holds in the same cells, so that the controls after it stay still however the team grows. */}
            <div className="control-backdrop deploy-team-figures" data-testid="deploy-team-figures">
              <span className="figure secondary reserve" aria-hidden="true">
                Transport {groupDigits(99)} / {groupDigits(99)}
              </span>
              <span className="deploy-combat-rating reserve" aria-hidden="true">
                <CombatRating value={99_999} testId="team-combat-rating-reserve" />
                <span className="figure combat-share">· {groupDigits(9_999)}%</span>
              </span>
              <span className={`figure${over ? ' tone-bad' : ' secondary'}`} data-testid="transport">
                Transport {groupDigits(taken)} / {groupDigits(state.agency.transportCap)}
              </span>
              {/* TUTOR, Tutorial anchors: missions_view.deploy_combat_rating stands beside the Combat rating of the
                  checked Agents together with its share. */}
              <span className="deploy-combat-rating">
                <CombatRating value={rating} testId="team-combat-rating" />
                {share === null ? null : (
                  <span className={`figure combat-share ${share.tone}`} data-testid="team-combat-share">
                    · {groupDigits(share.percent)}%
                  </span>
                )}
                <TutorialBubble anchor="missions_view.deploy_combat_rating" />
              </span>
            </div>
            <BuyMissingAmmo state={state} locked={locked} />
          </>
        }
        escapeTaken={gridShown && gridSelected.length > 0}
        actions={
          <>
            {gridShown ? (
              // MVIEW, Deploy grid: Best kit, before the Deploy button, in one equipAgents Player action.
              <Button
                kind="plain"
                testId="best-kit"
                disabledReason={bestKitReason}
                tooltip="Give each team member, from the highest effective skill down, the best Weapon and Armor available to the team"
                onClick={() => {
                  act(() => player.actions.equipAgents(bestKit.changes));
                }}
              >
                Best kit
              </Button>
            ) : null}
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
          </>
        }
        onClose={props.onClose}
      >
        {gridShown ? (
          <>
            <div className="equip-view" data-testid="team-equip">
              <EquipGrid
                state={state}
                retired={snapshot.retired}
                gameData={snapshot.gameData}
                ranks={snapshot.gameData?.ranks ?? []}
                levels={exhaustionLevels(snapshot.gameData)}
                locked={locked}
                columns={deployColumns(
                  teamAgents,
                  others,
                  state.agency.transportCap - state.agency.deployedAgents - team.length,
                )}
                racks={itemRacks(state.agency.equipment, state.agents, team)}
                selected={gridSelected}
                onSelect={setGridSelected}
                plan={plan}
                deploy
                onOpenDetails={(id) => {
                  props.onShow({ kind: 'agent', agent: id });
                }}
                moves={{
                  // MVIEW, Deploy grid: a group accepts dragged Equip badges unless all of them are already in it.
                  judge: (ids, group) =>
                    ids.some((id) => team.includes(id) !== (group === TEAM))
                      ? null
                      : `Already in ${group === TEAM ? 'Team' : 'Deployable'}.`,
                  move: (ids, group) => {
                    setPicked(moveToGroup(team, ids, group));
                  },
                  name: (group) => (group === TEAM ? 'Team' : 'Deployable'),
                }}
              />
            </div>
            <div className="agent-grid-help">
              <HelpNote
                title="Deploy grid"
                parts={DEPLOY_HELP_PARTS}
                symbolsTitle="Equip badges"
                symbols={equipHelpSymbols(
                  exhaustionLevels(snapshot.gameData),
                  snapshot.gameData?.ranks ?? [],
                  snapshot.gameData,
                  state.agency.equipment.fallbackArmor,
                )}
                testId="equip-grid-help"
              />
            </div>
          </>
        ) : (
          <div className="equip-view" data-testid="team-equip">
            <EquipTable
              agents={agents}
              state={state}
              retired={snapshot.retired}
              ranks={snapshot.gameData?.ranks ?? []}
              levels={exhaustionLevels(snapshot.gameData)}
              locked={locked}
              // MVIEW, Deploy table: only the Items of the Agents it does not show count as available.
              shown={agents.map((agent) => agent.id)}
              pick={{
                selected: team,
                blockedBy: (agent) =>
                  deployable(agent)
                    ? null
                    : 'Only an Agent At assignment on Standby or in Training that is able to fight can be deployed.',
                onChange: setPicked,
              }}
              initialTiers={[{ key: 'combatRating', desc: true }]}
              onOpenDetails={(id) => {
                props.onShow({ kind: 'agent', agent: id });
              }}
              onShow={props.onShow}
            />
          </div>
        )}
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
  /** MVIEW, Deployment: the deployment part, under the Enemies. */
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
  return (
    <div className="pane" data-testid={`site-details-${site.id}`}>
      <h4 className="pane-title" title={`${site.name} ${instanceNumber(site.id)}`}>
        {site.name} <span className="figure muted small">{instanceNumber(site.id)}</span>
      </h4>
      {/* MVIEW, Selected Mission site: the Enemies stand at the right of its details and Consequences. */}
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
        </div>
        {site.lifecycle === 'Concluded' && record !== null ? null : (
          /* MVIEW, Combat ratings: the Enemies' Combat rating sits on the line of the Enemies heading and ends at the
           right edge of the Enemies lines. */
          <div className="enemies-block" data-testid="site-enemies">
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
      </div>
      {site.lifecycle === 'Concluded' && record !== null ? (
        <>
          <Participants
            site={site}
            record={record}
            agentNames={agentNames(state.agents, snapshot.retired?.agents)}
            onShow={props.onShow}
          />
          <ConcludedEquipment
            record={record}
            catalog={equipmentCatalog(snapshot.gameData, state.agency.equipment.salePriceFraction)}
          />
        </>
      ) : null}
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
      {props.children}
    </div>
  );
}

/**
 * MVIEW, Concluded Mission site: under the tables, the Recovered and Spent lists of its Mission from the History entry,
 * as the Turn Report View shows them; the heading is left out when both lists are.
 */
function ConcludedEquipment(props: { record: HistoryMission; catalog: EquipmentCatalog | null }) {
  const lists = missionEquipment(props.record, props.record, props.catalog);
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

/**
 * MISSION, Deploying Agents: a Deployable Agent can take orders, is At assignment on Standby or Training, and would not
 * be Incapacitated in a Combat.
 */
function deployable(agent: AgentView): boolean {
  return (
    agent.canTakeOrders &&
    agent.agentStatus === 'AtAssignment' &&
    (agent.assignment?.kind === 'Standby' || agent.assignment?.kind === 'Training') &&
    agent.ableToFight
  );
}

/**
 * MVIEW, Deployment: the best team that the free places of the Transport cap hold, chosen among `agents`: those of the
 * highest Combat rating, and of equal Combat rating by Instance ID.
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
  const candidates = state.agents.filter(deployable);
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
    const team = bestTeam(line.from, free);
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
          {lines.map((line) => {
            const share = combatShare(line.rating, site.enemiesCombatRating);
            return (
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
                  <span className="deploy-combat-rating">
                    <CombatRating value={line.rating} testId={`best-team-${line.key}-rating`} />
                    {share === null ? null : (
                      <span className={`figure combat-share ${share.tone}`}>
                        · {groupDigits(share.percent)}%
                      </span>
                    )}
                  </span>
                )}
              </div>
            );
          })}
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
