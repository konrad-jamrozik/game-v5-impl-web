/**
 * AVIEW: the Agents View, which covers the whole screen. One table of the Agents the row filter shows, because the
 * Player compares Agents with one another and acts on several at once, with each Agent's details one step away. An
 * Assignment filter decides which shown Agents can be selected, every Agent that cannot is muted with the reason as the
 * tooltip of their checkbox, and those that can come first. The Equip table, one step away, is where the Player equips
 * Agents, and the Memorial, one step away too, shows the Terminated Agents, with how the service of each ended. While the
 * Agents View layout is Grid, the Agent grid and the Equip grid stand in place of the two tables.
 */
import { useMemo, type ReactNode } from 'react';
import type { AgentView, CurrentLiveWorldStateView } from '../../engine/index.ts';
import { agentNameWithNumber, agentNames } from '../agent-names.ts';
import { LAYOUT_SETTING, layoutOf } from '../agent-grid.ts';
import {
  ASSIGNMENTS,
  blockedBy,
  hiddenByChecks,
  hideExhaustedTooltip,
  type HideChecks,
  type OrderAssignment,
} from '../agent-selection.ts';
import { capBar, type CapBarModel } from '../cap-bar.ts';
import { exhaustionLevels } from '../condition.tsx';
import { askToConfirm } from '../confirm.ts';
import { armoryOf, assignmentColumns, itemRacks, planBestKit, planEquip } from '../equip-grid.ts';
import { groupDigits } from '../format.ts';
import { useHideChecks } from '../hide-checks.ts';
import { usePlace, usePlaceName, usePlaceState } from '../place.tsx';
import { fillColour } from '../progress-bar.ts';
import type { RankThreshold } from '../rank.ts';
import { useSelectAll } from '../select-all.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { act, settingValue, theEngine, type Snapshot } from '../store.ts';
import type { SortTier } from '../table-sort.ts';
import { Button, withShortcut } from '../ui.tsx';
import {
  agentLine,
  assignmentColumn,
  attributeColumns,
  averageLevelColumn,
  combatRatingColumn,
  atWidth,
  equipmentColumn,
  explosivesColumn,
  exhaustionColumn,
  healthColumn,
  loadColumn,
  missionsColumn,
  nameColumn,
  rankColumn,
} from './agent-columns.tsx';
import { AgentDetails } from './AgentDetails.tsx';
import { AgentGrid, GRID_HELP_PARTS, gridHelpSymbols } from './AgentGrid.tsx';
import { AgentTable } from './AgentTable.tsx';
import { LayoutSwitch } from './badge-parts.tsx';
import { BuyMissingAmmo } from './BuyMissingAmmo.tsx';
import { DetailView } from './DetailView.tsx';
import { EQUIP_HELP_PARTS, EquipGrid, assignmentMoves, equipHelpSymbols } from './EquipGrid.tsx';
import { HelpNote } from './HelpNote.tsx';
import { Memorial } from './Memorial.tsx';
import { TutorialBubble } from './TutorialBubble.tsx';
import type { ReportTarget } from './TurnReportView.tsx';
import { UndoRedoButtons, type UndoRedo } from './UndoRedo.tsx';

/** A stable empty list of Ranks while the game data is not yet read. */
const NO_RANKS: readonly RankThreshold[] = [];

/** AVIEW, Tables of Agents: exactly one is on at a time. */
type RowFilter = 'all' | 'rested' | 'inBase' | 'away';

/** AVIEW, Row filters: whom each of them shows. AGENT, Glossary: Rested is whoever has no exhaustion, whatever their Health. */
const ROW_FILTERS: readonly {
  readonly id: RowFilter;
  readonly label: string;
  readonly shows: (agent: AgentView) => boolean;
}[] = [
  { id: 'all', label: 'All', shows: () => true },
  { id: 'rested', label: 'Rested', shows: (agent) => agent.exhaustion === 0 },
  { id: 'inBase', label: 'In base', shows: (agent) => agent.inBase },
  { id: 'away', label: 'Away', shows: (agent) => agent.away },
];

/** AVIEW, Title row, and VIS, Cap bars: a Label above the free count against the cap, followed by its cap bar. */
function CapFigure(props: { label: string; testId: string; model: CapBarModel }) {
  const { model } = props;
  return (
    <span className="cap-figure" data-testid={props.testId}>
      <span className="label">{props.label}</span>
      <span className="cap-figure-line">
        <span className="figure">
          {groupDigits(model.free)} / {groupDigits(model.cap)}
        </span>
        <span
          className="cap-bar"
          role="img"
          aria-label={`${props.label}: ${groupDigits(model.free)} of ${groupDigits(model.cap)}`}
          data-taken-share={model.takenShare}
        >
          <span
            className="cap-bar-fill"
            style={{ width: `${model.takenShare * 100}%`, background: fillColour(model.takenShare) }}
          />
        </span>
      </span>
    </span>
  );
}

/** Instance IDs in their creation order, e.g. agent-9 before agent-10. */
function byId(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true });
}

function FunnelIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M2 3h12l-4.5 5.5V13l-3 1.5V8.5z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AgentsView(props: {
  snapshot: Snapshot;
  state: CurrentLiveWorldStateView;
  selected: readonly string[];
  locked: string | null;
  /** AVIEW, Title row: Undo and Redo, which stand here because the Agents View hides the status bar. */
  undoRedo: UndoRedo;
  /** The Agent whose details open at once, when the Player followed an Agent's name from another view. */
  initial: string | null;
  onSelect: (ids: readonly string[]) => void;
  /** CSCR, View trail, Follow: opens another Detail view with an item selected. */
  onShow: (target: ReportTarget) => void;
  onClose: () => void;
}) {
  const { player } = theEngine();
  const { snapshot, state, selected, locked, onSelect, onShow } = props;
  const actions = snapshot.actions;
  const { retired } = snapshot;
  const levels = exhaustionLevels(snapshot.gameData);
  const ranks = snapshot.gameData?.ranks ?? NO_RANKS;
  // VIS, Tables: up to four sort tiers over the default order by Instance ID.
  const [tiers, setTiers] = usePlaceState<SortTier<string>[]>('tiers', []);
  const [equipTiers, setEquipTiers] = usePlaceState<SortTier<string>[]>('equipTiers', []);
  const [rowFilter, setRowFilter] = usePlaceState<RowFilter>('rowFilter', 'all');
  // AVIEW, Row filters: the checkboxes keep what the Player last chose, shared with the Equip table.
  const [hideChecks, setHideCheck] = useHideChecks('agents');
  // AVIEW, Agent grid: the Global configuration setting Agents View layout chooses the Agent table or the Agent grid.
  const layout = layoutOf(settingValue(snapshot.configuration, LAYOUT_SETTING));
  const gridShown = layout === 'Grid';
  // AVIEW, Equip table, and Memorial: each shown one step away, as a Follow.
  const [equipOpen, setEquipOpen] = usePlaceState('equip', false);
  const [memorialOpen, setMemorialOpen] = usePlaceState('memorial', false);
  // AVIEW, Equip grid: its own selection, in which every Agent can be selected.
  const [equipSelected, setEquipSelected] = usePlaceState<readonly string[]>('equipSelected', []);
  // AVIEW, Row filters: Hide exhausted reads `exhaustion_work_start_max` of AgentParameters.
  const workStartMax = snapshot.gameData?.agentParameters['exhaustionWorkStartMax'] ?? 30;
  // AVIEW, Assignment filters: none is on whenever the Agents View opens.
  const [assignmentFilter, setAssignmentFilter] = usePlaceState<OrderAssignment | null>(
    'assignmentFilter',
    null,
  );
  const [details, setDetails] = usePlaceState<string | null>('details', props.initial);
  const place = usePlace();
  /** AVIEW, Agent details: they open one step away, in place of the table, as a Follow. */
  const openDetails = (id: string) => {
    place.follow();
    setEquipOpen(false);
    setMemorialOpen(false);
    setDetails(id);
  };

  const terminated = useMemo(
    () =>
      [...(retired?.agents ?? [])].sort(
        (a, b) => (b.turnTerminated ?? 0) - (a.turnTerminated ?? 0) || byId(a.id, b.id),
      ),
    [retired],
  );

  // AVIEW, Tables of Agents: the default order is by Instance ID, of the Agents the checkboxes do not hide.
  const agents = useMemo(() => {
    const filter = ROW_FILTERS.find((item) => item.id === rowFilter);
    return state.agents
      .filter((agent) => filter?.shows(agent) === true && !hiddenByChecks(agent, hideChecks, workStartMax))
      .sort((a, b) => byId(a.id, b.id));
  }, [rowFilter, hideChecks, workStartMax, state.agents]);

  // AVIEW, Assignment filters: the Agents each button of Assign to would succeed with alone, as PAPI, Action preview
  // reports it, asked again whenever the World state changes, and what blocks each of the others.
  const blocked = useMemo(() => {
    const acceptedAlone: Record<OrderAssignment, string[]> = { Standby: [], Contracting: [], Training: [] };
    if (assignmentFilter === null) {
      return new Map<string, string>();
    }
    const preview = (agent: string) =>
      player.queries.previewAction({
        name: 'assignAgents',
        args: { agents: [agent], assignment: assignmentFilter },
      });
    for (const agent of agents) {
      // An Agent that cannot take orders is rejected by every Assignment, so they need no preview.
      const alone = agent.canTakeOrders ? preview(agent.id) : null;
      if (alone?.ok === true && alone.value.available) {
        acceptedAlone[assignmentFilter].push(agent.id);
      }
    }
    const selectability = {
      acceptedAlone,
      trainingPlacesLeft: actions?.assignAgents.trainingPlacesLeft ?? 0,
      contractingPlacesLeft: actions?.assignAgents.contractingPlacesLeft ?? 0,
      assignmentFilter,
    };
    return new Map(
      agents.map((agent) => [
        agent.id,
        blockedBy(agent, selectability, () => {
          const alone = preview(agent.id);
          return alone.ok ? (alone.value.message ?? 'Cannot be selected') : alone.error.message;
        }),
      ]),
    );
    // The previews depend on the World state, which the snapshot key names.
  }, [player, agents, actions, assignmentFilter, snapshot.key]);
  const reasonOf = (agent: AgentView): string | null => {
    const reason = blocked.get(agent.id) ?? '';
    return reason === '' ? null : reason;
  };

  // AVIEW, Agent grid: in the Agent grid, only an Agent who can take orders can be selected.
  const selectAll = useSelectAll({
    place: 'selectAll',
    selectable: agents
      .filter((agent) => (gridShown ? agent.canTakeOrders : reasonOf(agent) === null))
      .map((agent) => agent.id),
    selected,
    onChange: onSelect,
  });

  const orderPreviews = useMemo(() => {
    const result = new Map<OrderAssignment, string | null>();
    for (const assignment of ASSIGNMENTS) {
      const preview =
        selected.length === 0
          ? null
          : player.queries.previewAction({ name: 'assignAgents', args: { agents: selected, assignment } });
      result.set(assignment, preview === null ? 'Select Agents first.' : refusal(preview));
    }
    return result;
    // The preview depends on the World state, which the snapshot key names.
  }, [player, selected, snapshot.key]);

  const shownDetails =
    details === null
      ? undefined
      : (state.agents.find((agent) => agent.id === details) ??
        terminated.find((agent) => agent.id === details));
  usePlaceName(
    shownDetails !== undefined ? shownDetails.name : memorialOpen ? 'Memorial' : equipOpen ? 'Equip' : null,
  );

  const undoRedo = <UndoRedoButtons undoRedo={props.undoRedo} short />;
  if (shownDetails !== undefined) {
    return (
      <DetailView id="agents" title={shownDetails.name} actions={undoRedo} onClose={props.onClose}>
        <AgentDetails
          agent={shownDetails}
          snapshot={snapshot}
          state={state}
          locked={locked}
          onShow={onShow}
        />
      </DetailView>
    );
  }

  // AVIEW, Memorial: one step away, in place of the Agent table; it holds its table alone.
  if (memorialOpen) {
    return (
      <DetailView id="agents" title="Memorial" onClose={props.onClose}>
        <Memorial
          agents={terminated}
          state={state}
          retired={retired}
          ranks={ranks}
          onOpen={openDetails}
          onShow={onShow}
        />
      </DetailView>
    );
  }

  const hideCheck = (key: keyof HideChecks, label: string) => (
    <label
      className="inline hide-check"
      title={key === 'hideExhausted' ? hideExhaustedTooltip(workStartMax) : undefined}
    >
      <input
        type="checkbox"
        data-testid={`hide-${key === 'hideRecovering' ? 'recovering' : 'exhausted'}`}
        checked={hideChecks[key]}
        onChange={() => {
          playSound(SOUND.select);
          setHideCheck(key, !hideChecks[key]);
        }}
      />
      {label}
    </label>
  );
  // AVIEW, Tables of Agents: the four row filters and the two Hide checkboxes, which the Agent table and the Equip table
  // share, so that a change in either holds in the other.
  const rosterFilters = (
    <>
      <div className="chips agents-row-filters control-backdrop" role="group" aria-label="Show agents">
        {ROW_FILTERS.map((filter) => (
          <button
            key={filter.id}
            type="button"
            className={rowFilter === filter.id ? 'chip chip-on' : 'chip'}
            aria-pressed={rowFilter === filter.id}
            data-testid={`filter-${filter.id}`}
            data-sound="select"
            onClick={() => {
              setRowFilter(filter.id);
            }}
          >
            {filter.label} {groupDigits(state.agents.filter(filter.shows).length)}
          </button>
        ))}
      </div>
      <div className="control-backdrop hide-checks stacked-checks">
        {hideCheck('hideExhausted', 'Hide exhausted')}
        {hideCheck('hideRecovering', 'Hide recovering')}
      </div>
    </>
  );

  // AVIEW, Equip table: one step away, in place of the Agent table. The Agents it lists are those of the row filters.
  if (equipOpen) {
    const { equipment } = state.agency;
    const armory = armoryOf(equipment, state.agents);
    // AVIEW, Best kit: from Storage alone, for the Agents shown.
    const bestKit = planBestKit(armory, agents, []);
    return (
      <DetailView
        id="agents"
        title="Equip"
        escapeTaken={gridShown && equipSelected.length > 0}
        lead={
          <>
            {rosterFilters}
            <BuyMissingAmmo state={state} locked={locked} />
          </>
        }
        actions={
          <>
            <Button
              kind="plain"
              testId="best-kit"
              disabledReason={
                locked ??
                (bestKit.changes.length === 0
                  ? 'Storage holds nothing better for the Agents shown that they could carry.'
                  : null)
              }
              tooltip="Give the Agents shown, from the highest Average level down, the best Weapon and Armor in Storage that they can carry without being slowed down, and then share out the Explosives"
              onClick={() => {
                act(() => player.actions.equipAgents(bestKit.changes));
              }}
            >
              Best kit
            </Button>
            {/* AVIEW, Equip table: the Storage button; not shown while the Back control already returns to the Storage
                View. */}
            {place.back?.label === '‹ Storage' ? null : (
              <Button
                kind="plain"
                testId="equip-to-storage"
                onClick={() => {
                  onShow({ kind: 'storage' });
                }}
              >
                Storage
              </Button>
            )}
            {undoRedo}
            <LayoutSwitch layout={layout} gridTooltip="Show the Agents as Equip badges to drag Items onto" />
          </>
        }
        onClose={props.onClose}
      >
        <div className="equip-view" data-testid="equip-view">
          {gridShown ? (
            <EquipGrid
              state={state}
              retired={retired}
              gameData={snapshot.gameData}
              levels={levels}
              locked={locked}
              columns={assignmentColumns(agents, state)}
              racks={itemRacks(equipment, state.agents, null)}
              selected={equipSelected}
              onSelect={setEquipSelected}
              plan={(ids, item) => planEquip(armory, ids, item)}
              moves={assignmentMoves(locked)}
              onOpenDetails={openDetails}
            />
          ) : (
            <AgentTable
              agents={agents}
              columns={[
                atWidth(202, nameColumn({ testId: 'equip-details-', onOpen: openDetails, symbol: true })),
                atWidth(47, combatRatingColumn),
                atWidth(63, healthColumn),
                ...attributeColumns('Mental and sensory'),
                loadColumn,
                equipmentColumn('weapon', { state, locked }),
                equipmentColumn('armor', { state, locked }),
                explosivesColumn({ state, locked }),
                atWidth(149, assignmentColumn({ state, retired, locked, onShow })),
              ]}
              tiers={equipTiers}
              onTiers={setEquipTiers}
              line={(agent) => agentLine(agent, countOf(agents.length))}
              testId="equip-grid"
              rowTestId="equip-"
              sortTestId="equip-sort-"
              empty="No Agents to show."
            />
          )}
        </div>
        {gridShown ? (
          <div className="agent-grid-help">
            <HelpNote
              title="Equip grid"
              parts={EQUIP_HELP_PARTS}
              symbolsTitle="Equip badges"
              symbols={equipHelpSymbols(snapshot.gameData, equipment)}
              testId="equip-grid-help"
            />
          </div>
        ) : null}
      </DetailView>
    );
  }

  const none = selected.length === 0 ? 'Select Agents first.' : null;
  // AVIEW, Ordering Agents: each button is enabled only when pressing it would succeed with the current selection, as PAPI,
  // Action preview reports it.
  const dismissReason =
    locked ??
    none ??
    refusal(player.queries.previewAction({ name: 'dismissAgents', args: { agents: selected } }));
  const hireReason =
    locked ?? refusal(player.queries.previewAction({ name: 'hireAgents', args: { count: 1 } }));
  // AVIEW, Ordering Agents: the Combat rating of the selected Agents taken as one side, as the engine works it out.
  const selectionPreview = selected.length === 0 ? null : player.queries.previewDeployment(null, selected);
  const selectionCombatRating =
    selectionPreview !== null && selectionPreview.ok ? selectionPreview.value.teamCombatRating : null;
  // AVIEW, Ordering Agents: Contracting, its Assignment filter, and its spots are shown only while the Contracting cap is at
  // least 1, i.e. once a Lead has unlocked Contracting.
  const contractingShown = state.agency.contractingCap >= 1;

  return (
    <DetailView
      id="agents"
      title="Agents"
      aside={
        // AVIEW, Title row: the spots, i.e. the places still free under each cap, with its cap bar, and the money,
        // because the Agents View hides the status bar.
        <span className="cap-figures">
          <CapFigure
            label="Agent spots"
            testId="agent-spots"
            model={capBar(state.agency.servingAgents, state.agency.agentCap)}
          />
          <CapFigure
            label="Training spots"
            testId="training-spots"
            model={capBar(state.agency.trainingAgents, state.agency.trainingCap)}
          />
          {contractingShown && (
            <CapFigure
              label="Contracting spots"
              testId="contracting-spots"
              model={capBar(state.agency.contractingAgents, state.agency.contractingCap)}
            />
          )}
          <span className="cap-figure" data-testid="agents-money">
            <span className="label">Money</span>
            <span className="figure">{groupDigits(state.agency.money)}</span>
          </span>
        </span>
      }
      actions={
        <>
          {/* AVIEW, Equip table, and Memorial: each button shows its screen one step away, as a Follow. */}
          <Button
            kind="plain"
            testId="open-equip"
            tooltip="Show the Equip table"
            onClick={() => {
              place.follow();
              setEquipOpen(true);
            }}
          >
            Equip
            <TutorialBubble anchor="agents_view.equip" />
          </Button>
          <Button
            kind="plain"
            testId="open-memorial"
            tooltip="Show the Memorial of former Agents"
            onClick={() => {
              place.follow();
              setMemorialOpen(true);
            }}
          >
            Memorial {groupDigits(terminated.length)}
          </Button>
          {undoRedo}
          <LayoutSwitch
            layout={layout}
            gridTooltip="Show the Agents as Agent badges to drag"
            onChange={() => {
              // The Agent grid shows no Assignment filter, so none stays on in it.
              setAssignmentFilter(null);
            }}
          />
        </>
      }
      // AVIEW, Selecting and dragging: in the Agent grid, Escape clears the selection before it closes the view.
      escapeTaken={gridShown && selected.length > 0}
      onClose={props.onClose}
    >
      <div className="agents-column">
        <div className="agents-orders">
          {rosterFilters}
          <span className="selection-figures">
            <span className="muted" data-testid="agents-selected">
              {groupDigits(selected.length)} selected
            </span>
            {selectionCombatRating === null ? null : (
              <span className="combat-rating" data-testid="selection-combat-rating" title="Combat rating">
                <span className="label">CR</span>
                <span className="figure tone-accent">{groupDigits(selectionCombatRating)}</span>
              </span>
            )}
          </span>
          <div className="agents-order-buttons">
            <div className="agents-order-buttons" role="group" aria-label="Assign to">
              <TutorialBubble anchor="agents_view.assign_to" />
              {ASSIGNMENTS.filter((assignment) => assignment !== 'Contracting' || contractingShown).map(
                (assignment) => {
                  const on = assignmentFilter === assignment;
                  return (
                    <span key={assignment} className="button-pair">
                      <Button
                        shortcut={assignment.charAt(0)}
                        testId={`order-${assignment.toLowerCase()}`}
                        disabledReason={locked ?? orderPreviews.get(assignment) ?? null}
                        onClick={() => {
                          // AVIEW, Ordering Agents: at once and without a confirmation, because Undo Action takes it back; the
                          // assigned Agents are no longer selected, so that the next order starts from no selection.
                          const ordered = [...selected];
                          selectAll.onAll(false);
                          act(() => player.actions.assignAgents(ordered, assignment));
                        }}
                      >
                        {assignment}
                      </Button>
                      {/* AVIEW, Agent grid: it shows no Assignment filter. */}
                      {gridShown ? null : (
                        <button
                          type="button"
                          className={on ? 'btn filter-toggle chip-on' : 'btn filter-toggle'}
                          aria-pressed={on}
                          aria-label={`Allow selecting only the Agents who can be assigned to ${assignment}`}
                          title={`Allow selecting only the Agents who can be assigned to ${assignment}`}
                          data-testid={`filter-to-${assignment.toLowerCase()}`}
                          data-sound="select"
                          onClick={() => {
                            setAssignmentFilter(on ? null : assignment);
                          }}
                        >
                          <FunnelIcon />
                        </button>
                      )}
                    </span>
                  );
                },
              )}
            </div>
            <Button
              kind="danger"
              testId="dismiss"
              disabledReason={dismissReason}
              onClick={() => {
                const names = agentNames(state.agents);
                const named = selected.map((id) => agentNameWithNumber(names, id)).join(', ');
                const ordered = [...selected];
                void askToConfirm({
                  title: `Dismiss ${ordered.length === 1 ? 'an Agent' : `${groupDigits(ordered.length)} Agents`}?`,
                  body: `${named}. A Dismissed Agent never returns.`,
                  confirm: 'Dismiss',
                  irreversible: true,
                }).then((confirmed) => {
                  if (confirmed) {
                    act(() => player.actions.dismissAgents(ordered));
                  }
                });
              }}
            >
              Dismiss
            </Button>
            <Button
              shortcut="H"
              testId="hire"
              disabledReason={hireReason}
              onClick={() => {
                act(() => player.actions.hireAgents(1));
              }}
            >
              Hire · {groupDigits(state.agency.hireCost)}
              <TutorialBubble anchor="agents_view.hire" />
            </Button>
          </div>
        </div>
        {gridShown ? (
          <AgentGrid
            snapshot={snapshot}
            state={state}
            agents={agents}
            levels={levels}
            selected={selected}
            locked={locked}
            onSelect={selectAll.onPick}
            onShow={onShow}
          />
        ) : (
          <AgentTable
            agents={agents}
            columns={[
              nameColumn({ testId: 'agent-details-', onOpen: openDetails }),
              missionsColumn,
              rankColumn(ranks),
              averageLevelColumn,
              combatRatingColumn,
              healthColumn,
              exhaustionColumn(levels, <TutorialBubble anchor="agents_view.exhaustion_column" />),
              ...attributeColumns(),
              assignmentColumn({ state, retired, locked, onShow }),
            ]}
            tiers={tiers}
            onTiers={setTiers}
            // AVIEW, Tables of Agents: while an Assignment filter is on, the Agents who can be selected come first, and the
            // sort tiers order the Agents within each of the two groups.
            before={assignmentFilter === null ? null : (agent) => Number(reasonOf(agent) !== null)}
            muted={(agent) => reasonOf(agent) !== null}
            check={{
              selected,
              blockedBy: reasonOf,
              onChange: selectAll.onPick,
              all: selectAll.all,
              onAll: selectAll.onAll,
              allTooltip: withShortcut('Select all', 'A'),
              allTestId: 'select-all',
              action: 'Select',
              testId: 'select-',
            }}
            testId="agents-grid"
            rowTestId="agent-"
            sortTestId="agents-sort-"
            empty="No Agents to show."
          />
        )}
      </div>
      {/* AVIEW, Agent badges: the "?" of the Agent grid, in the bottom right corner of the Agents View, clear of the
          title row. */}
      {gridShown ? (
        <div className="agent-grid-help">
          <HelpNote
            title="Agent grid"
            parts={GRID_HELP_PARTS}
            symbolsTitle="Agent badges"
            symbols={gridHelpSymbols(levels)}
            testId="agent-grid-help"
          />
        </div>
      ) : null}
    </DetailView>
  );
}

/** "1 Agent", or with more of them "24 Agents". */
export const countOf = (count: number): ReactNode =>
  `${groupDigits(count)} ${count === 1 ? 'Agent' : 'Agents'}`;

/** Why an Action preview refuses its Player action, or null where it accepts it. */
function refusal(
  preview: ReturnType<ReturnType<typeof theEngine>['player']['queries']['previewAction']>,
): string | null {
  return !preview.ok
    ? preview.error.message
    : preview.value.available
      ? null
      : (preview.value.message ?? 'Unavailable.');
}
