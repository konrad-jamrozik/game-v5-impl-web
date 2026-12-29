/**
 * MVIEW, Deploy table: over the whole screen, the Agents In base with a column of checkboxes that pick the team, and what
 * decides who goes: the Combat skills and the Attributes of the mind and the senses, their Combat rating and exhaustion,
 * the Load, and the Weapon and the Armor, which the Player changes here too.
 * Two rows on top compare the team with the Enemies. Its title row names the Mission site and its Enemies, tells the
 * odds of the team, its Combat rating, and the places left, and shows the Combat map; its primary button deploys the
 * team, after the warning before a deployment, and returns to the Missions View. While the Agents View layout is Grid,
 * the Deploy grid stands in place of the table.
 */
import { useState } from 'react';
import {
  ATTRIBUTES,
  type AgentView,
  type Attribute,
  type CurrentLiveWorldStateView,
  type MissionSiteView,
} from '../../engine/index.ts';
import { LAYOUT_SETTING, layoutOf } from '../agent-grid.ts';
import { hiddenByChecks, hideExhaustedTooltip, type HideChecks } from '../agent-selection.ts';
import { levelText } from '../attributes.ts';
import { TeamCombatRating } from '../combat-rating.tsx';
import { combatMapCalled } from '../combat-maps.ts';
import { exhaustionLevels } from '../condition.tsx';
import { enemiesText, enemyGroups } from '../enemy-groups.ts';
import {
  TEAM,
  armoryOf,
  deployColumns,
  donorOrder,
  itemRacks,
  moveToGroup,
  planBestKit,
  planEquip,
  teamFirst,
} from '../equip-grid.ts';
import { groupDigits } from '../format.ts';
import { useHideChecks } from '../hide-checks.ts';
import { LevelFigure } from '../level-figure.tsx';
import { missionSiteTitle, missionSiteTitleText } from '../mission-gains.ts';
import { OddsTold } from '../odds/OddsTold.tsx';
import { WIDEST_ODDS } from '../odds/told.ts';
import { usePlaceState } from '../place.tsx';
import { useSelectAll } from '../select-all.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { act, settingValue, theEngine, type Snapshot } from '../store.ts';
import type { SortTier } from '../table-sort.ts';
import { confirmDeployment } from '../deployment-warning.ts';
import { Button, withShortcut } from '../ui.tsx';
import {
  agentLine,
  attributeColumns,
  combatRatingColumn,
  atWidth,
  equipmentColumn,
  exhaustionColumn,
  explosivesColumn,
  healthColumn,
  loadColumn,
  missionsColumn,
  nameColumn,
} from './agent-columns.tsx';
import { countOf } from './AgentsView.tsx';
import { AgentTable, type AgentColumn, type SumRow } from './AgentTable.tsx';
import { LayoutSwitch } from './badge-parts.tsx';
import { BuyMissingAmmo } from './BuyMissingAmmo.tsx';
import { WholeScreen } from './ChartFullScreen.tsx';
import { DetailView } from './DetailView.tsx';
import { DEPLOY_HELP_PARTS, EquipGrid, equipHelpSymbols } from './EquipGrid.tsx';
import { HelpNote } from './HelpNote.tsx';
import { CombatMapDialog } from './MapFromAbove.tsx';
import type { ReportTarget } from './TurnReportView.tsx';
import { TutorialBubble } from './TutorialBubble.tsx';

/** How far the average level of a team lies from the Enemies' before it is coloured, in hundredths of a level. */
const CLEARLY_APART = 50;

/** MVIEW, Deploy table: why an Agent cannot be picked, or null where they can. */
const blockedBy = (agent: AgentView): string | null =>
  agent.deployable
    ? null
    : 'Only an Agent At assignment on Standby or in Training that is able to fight can be deployed.';

/** The average of a value over some people, in hundredths of a level, rounded down; 0 for nobody. */
const averageOf = <T,>(people: readonly T[], value: (person: T) => number): number =>
  people.length === 0
    ? 0
    : Math.floor(people.reduce((sum, person) => sum + value(person), 0) / people.length);

/** The Attribute whose levels a column shows, or null for any other column. */
const attributeOf = (column: AgentColumn): Attribute | null =>
  ATTRIBUTES.find((attribute) => attribute === column.key) ?? null;

/**
 * MVIEW, Deploy table: the two rows on top, which compare the team with the Enemies Attribute by Attribute: the team's
 * average is in Positive bright where it is clearly above the Enemies' and in Danger where it is clearly below.
 */
function comparison(team: readonly AgentView[], enemies: MissionSiteView['enemies']): SumRow[] {
  const theirs = averageOf(enemies, (enemy) => enemy.level);
  return [
    {
      testId: 'team-average',
      label: team.length === 0 ? 'Team, average' : `Team of ${groupDigits(team.length)}, average`,
      cell: (column) => {
        const attribute = attributeOf(column);
        if (attribute === null || team.length === 0) {
          return null;
        }
        const ours = averageOf(team, (agent) => agent.attributes[attribute]);
        const apart = ours - theirs;
        const tone =
          apart >= CLEARLY_APART ? ' tone-good-bright' : apart <= -CLEARLY_APART ? ' tone-bad' : '';
        return <span className={`figure${tone}`}>{levelText(ours)}</span>;
      },
    },
    {
      testId: 'enemies-average',
      label: 'Enemies, average',
      cell: (column) => (attributeOf(column) === null ? null : <LevelFigure level={theirs} />),
    },
  ];
}

export function DeployTable(props: {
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
  const { agency } = state;
  const levels = exhaustionLevels(snapshot.gameData);
  const workStartMax = snapshot.gameData?.agentParameters['exhaustionWorkStartMax'] ?? 30;
  // MVIEW, Deploy table: the Hide checkboxes keep what the Player last chose, apart from the Agents View's.
  const [checks, setCheck] = useHideChecks('deploy');
  const [picked, setPicked] = usePlaceState<readonly string[]>('deployPicked', []);
  const [tiers, setTiers] = usePlaceState<SortTier<string>[]>('deployTiers', [
    { key: combatRatingColumn.key, desc: true },
  ]);
  const [mapOpen, setMapOpen] = useState(false);
  const agents = state.agents.filter((agent) => agent.inBase && !hiddenByChecks(agent, checks, workStartMax));
  // The team is the checked Agents still shown that can be deployed, in the order they were checked.
  const team = picked.filter((id) => agents.some((agent) => agent.id === id && agent.deployable));
  const selectAll = useSelectAll({
    place: 'deploySelectAll',
    selectable: agents.filter((agent) => agent.deployable).map((agent) => agent.id),
    selected: team,
    onChange: setPicked,
  });
  const preview = team.length === 0 ? null : player.queries.previewDeployment(site.id, team);
  const { teamCombatRating: rating, odds } =
    preview !== null && preview.ok ? preview.value : { teamCombatRating: 0, odds: null };
  const taken = agency.deployedAgents + team.length;
  const overTransport = taken > agency.transportCap;
  const overLimit = team.length > site.teamLimit;
  // MVIEW, Deploy table: the widest Combat rating that the team is expected to reach has a digit more than that of the
  // Enemies.
  const widestRating = 10 ** (String(site.enemiesCombatRating).length + 1) - 1;
  const reason =
    locked ??
    (team.length === 0
      ? 'Check the Agents to deploy first.'
      : overLimit
        ? 'The checked Agents would exceed the Team limit of this Mission site.'
        : overTransport
          ? 'The checked Agents would exceed the Transport cap.'
          : preview === null
            ? null
            : !preview.ok
              ? preview.error.message
              : preview.value.accepted
                ? null
                : (preview.value.message ?? 'The deployment would be refused.'));
  const title = missionSiteTitle(site.id, site, { name: site.name, kind: site.kind }, props.factionName);
  const enemies = enemiesText(
    enemyGroups(
      site.enemies,
      (snapshot.gameData?.enemyArchetypes ?? []).map((archetype) => archetype.id),
    ),
  );
  const combatMap = combatMapCalled(site.combatMap);
  // MVIEW, Deploy grid: while the Agents View layout is Grid, the Deploy table stands as the Deploy grid, the Equip grid
  // of the Agents it can send, in a Team and a Deployable group.
  const gridShown = layoutOf(settingValue(snapshot.configuration, LAYOUT_SETTING)) === 'Grid';
  const [gridSelected, setGridSelected] = usePlaceState<readonly string[]>('deploySelected', []);
  const teamAgents = team.flatMap((id) => agents.filter((agent) => agent.id === id));
  const others = agents.filter((agent) => agent.deployable && !team.includes(agent.id));
  const shownIds = [...team, ...others.map((agent) => agent.id)];
  const armory = armoryOf(agency.equipment, state.agents);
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
        ? 'Nothing better that they could carry is available to the team.'
        : null);
  const openDetails = (id: string) => {
    props.onShow({ kind: 'agent', agent: id });
  };
  // MVIEW, Deploy table: only what the Agents have that it does not show counts as available beside Storage.
  const source = { state, locked, shown: agents.map((agent) => agent.id) };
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
        // MVIEW, Deploy table: the Mission site title and, under it, its Enemies.
        aside={
          <span className="deploy-title" data-testid="deploy-title">
            <span>
              {title.name} <span className="secondary">{title.details}</span>
            </span>
            <span className="secondary">{enemies}</span>
          </span>
        }
        asideText={`${missionSiteTitleText(title)}\n${enemies}`}
        lead={
          <>
            {/* MVIEW, Deploy grid: the Table and Grid switch of the Agents View, which sets the same setting. */}
            <LayoutSwitch
              layout={gridShown ? 'Grid' : 'Table'}
              gridTooltip="Show the Agents as Equip badges to drag into the team"
              stacked
            />
            <div className="control-backdrop hide-checks stacked-checks">
              {hideCheck('hideExhausted', 'Hide exhausted')}
              {hideCheck('hideRecovering', 'Hide recovering')}
            </div>
            {/* MVIEW, Deploy table: the figures take a box as wide as their widest values, which an unseen copy of
                them holds in the same cells, so that the controls after it stay still however the team grows. */}
            <div className="control-backdrop deploy-team-figures" data-testid="deploy-team-figures">
              <span className="odds-line reserve" aria-hidden="true">
                <span className="label">Odds</span>
                <span className="odds-text">{WIDEST_ODDS}</span>
              </span>
              <span className="deploy-places reserve" aria-hidden="true">
                <span>
                  CR <span className="figure">{groupDigits(widestRating)}</span>
                </span>
                <span>
                  Team <span className="figure">99/99</span>
                </span>
                <span>
                  Transport <span className="figure">99/99</span>
                </span>
              </span>
              {/* TUTOR, Tutorial anchors: missions_view.deploy_odds stands beside the odds of the checked Agents. */}
              <span className="odds-line">
                <span className="label">Odds</span>
                <OddsTold odds={odds} testId="team-odds" unknown="Check the Agents to deploy first" />
                <span className="bubble-room" aria-hidden="true" />
                <TutorialBubble anchor="missions_view.deploy_odds" />
              </span>
              <span className="deploy-places">
                <TeamCombatRating
                  value={rating}
                  enemies={site.enemiesCombatRating}
                  testId="team-combat-rating"
                />
                <span
                  className={overLimit ? 'tone-bad' : 'secondary'}
                  title="Team limit: the most Agents that can be deployed to this Mission site"
                  data-testid="team-limit"
                >
                  Team{' '}
                  <span className="figure">
                    {groupDigits(team.length)}/{groupDigits(site.teamLimit)}
                  </span>
                </span>
                <span
                  className={overTransport ? 'tone-bad' : 'secondary'}
                  title="Transport cap: the most Agents Deployed at a time, on all Missions together"
                  data-testid="transport"
                >
                  Transport{' '}
                  <span className="figure">
                    {groupDigits(taken)}/{groupDigits(agency.transportCap)}
                  </span>
                </span>
              </span>
            </div>
            <BuyMissingAmmo state={state} locked={locked} />
          </>
        }
        escapeTaken={gridShown && gridSelected.length > 0}
        actions={
          <>
            {combatMap === null ? null : (
              <Button
                kind="plain"
                testId="deploy-combat-map"
                tooltip={`Show the Combat map: ${combatMap.map.name}`}
                onClick={() => {
                  setMapOpen(true);
                }}
              >
                Combat map
              </Button>
            )}
            {/* MVIEW, Deploy table: Best kit, in one equipAgents Player action. */}
            <Button
              kind="plain"
              testId="best-kit"
              disabledReason={bestKitReason}
              tooltip="Give each team member, from the highest Average level down, the best Weapon and Armor available to the team that they can carry without being slowed down, and then share out the Explosives"
              onClick={() => {
                act(() => player.actions.equipAgents(bestKit.changes));
              }}
            >
              Best kit
            </Button>
            <Button
              kind="primary"
              className="team-deploy"
              testId="team-deploy"
              disabledReason={reason}
              onClick={() => {
                const rounds = preview?.ok === true ? preview.value.rounds : {};
                void confirmDeployment(teamAgents, rounds).then((confirmed) => {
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
                levels={levels}
                locked={locked}
                columns={deployColumns(
                  teamAgents,
                  others,
                  Math.min(agency.transportCap - agency.deployedAgents, site.teamLimit) - team.length,
                )}
                racks={itemRacks(agency.equipment, state.agents, team)}
                selected={gridSelected}
                onSelect={setGridSelected}
                plan={plan}
                deploy
                onOpenDetails={openDetails}
                moves={{
                  // MVIEW, Deploy grid: a group accepts dragged Equip badges unless all of them are already in it.
                  judge: (ids, group) =>
                    ids.some((id) => team.includes(id) !== (group === TEAM))
                      ? null
                      : `Already in ${group === TEAM ? 'Team' : 'Deployable'}.`,
                  move: (ids, group) => {
                    selectAll.onPick(moveToGroup(team, ids, group));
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
                symbols={equipHelpSymbols(snapshot.gameData, agency.equipment, true)}
                testId="equip-grid-help"
              />
            </div>
          </>
        ) : (
          <div className="equip-view" data-testid="team-equip">
            <AgentTable
              agents={agents}
              columns={[
                atWidth(209, nameColumn({ testId: 'equip-details-', onOpen: openDetails, symbol: true })),
                atWidth(52, { ...missionsColumn, label: 'Miss.' }),
                atWidth(47, combatRatingColumn),
                atWidth(63, healthColumn),
                atWidth(48, exhaustionColumn(levels)),
                // MVIEW, Deploy table: of the Physical Attributes, Health and Load tell enough here.
                ...attributeColumns('Physical'),
                loadColumn,
                equipmentColumn('weapon', source),
                equipmentColumn('armor', source),
                explosivesColumn(source),
              ]}
              tiers={tiers}
              onTiers={setTiers}
              sums={comparison(teamAgents, site.enemies)}
              muted={(agent) => blockedBy(agent) !== null}
              check={{
                selected: team,
                blockedBy,
                onChange: selectAll.onPick,
                all: selectAll.all,
                onAll: selectAll.onAll,
                allTooltip: withShortcut('Select all', 'A'),
                allTestId: 'deploy-select-all',
                action: 'Deploy',
                testId: 'deploy-pick-',
                sorts: true,
              }}
              line={(agent) => agentLine(agent, countOf(agents.length))}
              testId="equip-grid"
              rowTestId="equip-"
              sortTestId="equip-sort-"
              empty="No Agents to show."
            />
          </div>
        )}
        {mapOpen && combatMap !== null ? (
          <CombatMapDialog
            shown={combatMap}
            onClose={() => {
              setMapOpen(false);
            }}
          />
        ) : null}
      </DetailView>
    </WholeScreen>
  );
}
