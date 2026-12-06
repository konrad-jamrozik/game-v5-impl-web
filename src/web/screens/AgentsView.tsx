/**
 * AVIEW: the Agents View. One table of the Agents the row filter shows, because the Player compares Agents with one
 * another and acts on several at once, with each Agent's details one step away. An Assignment filter decides which
 * shown Agents can be selected, every Agent that cannot is muted with the reason as the tooltip of its checkbox, and
 * those that can come first. The Memorial, one step away, shows the Terminated Agents, with how each one's service ended. It is
 * also where the Player equips Agents: a Weapon or Armor cell opens the Equipment picker. With Details checked, the
 * table shows the numbers behind each Combat rating in place of what each Agent wears.
 */
import { AGENT_COLUMN_WIDTH, ASSIGNMENT_COLUMN_WIDTH, RANK_COLUMN_WIDTH } from '../table-widths.ts';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from '@tanstack/react-table';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import type {
  AgentView,
  CurrentLiveWorldStateView,
  CurrentRetiredWorldStateView,
} from '../../engine/index.ts';
import { Exhaustion, Health, exhaustionLevels } from '../condition.tsx';
import { decimalText, groupDigits, wholeText } from '../format.ts';
import {
  ASSIGNMENTS,
  blockedBy,
  hideExhaustedTooltip,
  hiddenByChecks,
  type HideChecks,
  type OrderAssignment,
  type Selectability,
} from '../agent-selection.ts';
import { agentNameWithNumber, agentNames } from '../agent-names.ts';
import { assignmentText } from '../assignment.ts';
import { AssignmentCell } from '../assignment-cell.tsx';
import { capBar, type CapBarModel } from '../cap-bar.ts';
import { memorialDeath, type MemorialDeath } from '../memorial.ts';
import { fillColour } from '../progress-bar.ts';
import { usePlace, usePlaceName, usePlaceState } from '../place.tsx';
import { useRowSelection } from '../row-selection.ts';
import { askToConfirm } from '../confirm.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { act, settingValue, theEngine, type Snapshot } from '../store.ts';
import { LAYOUT_SETTING, layoutOf } from '../agent-grid.ts';
import { AgentGrid, GRID_HELP_PARTS, LayoutSwitch, gridHelpSymbols } from './AgentGrid.tsx';
import { armoryOf, assignmentColumns, itemRacks, planEquip, type EquipOrder } from '../equip-grid.ts';
import { EQUIP_HELP_PARTS, EquipGrid, EquipViewControls, equipHelpSymbols } from './EquipGrid.tsx';
import { HelpNote } from './HelpNote.tsx';
import {
  compareValues,
  pressHeader,
  pressHeaderUnderLock,
  sortRows,
  withLockedTier,
  type SortTier,
} from '../table-sort.ts';
import { Button, Grid, SortMark, ariaSort, withShortcut } from '../ui.tsx';
import { DetailView } from './DetailView.tsx';
import { EquipmentPicker } from './EquipmentPicker.tsx';
import { EquipTable } from './EquipTable.tsx';
import { BuyMissingAmmo } from './BuyMissingAmmo.tsx';
import { WholeScreen } from './ChartFullScreen.tsx';
import { TutorialBubble } from './TutorialBubble.tsx';
import type { ReportTarget } from './TurnReportView.tsx';
import { rankOf, type RankThreshold } from '../rank.ts';
import { RankText } from '../rank-insignia.tsx';
import { TableLink } from '../table-link.tsx';
import { useHideChecks } from '../hide-checks.ts';

/** A stable empty list of Ranks while the game data is not yet read. */
const NO_RANKS: readonly RankThreshold[] = [];

/** VIS, Tables: a header shortened from the name of what its column shows has that name as its tooltip. */
const HEADER_TOOLTIPS: Readonly<Record<string, string>> = {
  combatRating: 'Combat rating',
  exhaustion: 'Exhaustion',
};

/** VIS, Tables: the columns that hold numbers are right-aligned in the Figure style. */
const NUMERIC = new Set(['combatRating', 'currentHealthHundredths', 'exhaustion']);
/** VIS, Tables: the columns whose header sorts descending first, because they sort by a number. */
const DESCENDING_FIRST = new Set([...NUMERIC, 'rank']);

/**
 * AVIEW, Agent table: the locked first sort tier while an Assignment filter is on. It puts the Agents that can be
 * selected first and is no column of the table.
 */
const SELECTABLE_FIRST = 'selectable';

/**
 * VIS, Tables: the fixed widths of the table of Serving Agents, the checkbox column first. AVIEW, Agent table: the
 * Agent name holds 30 characters, the most an Agent name can hold. CR holds four digits with their comma, e.g.
 * "1,234" (65 px), and Exh. three after the warning triangle, each with its sort arrow; Health holds "123/123"; Rank
 * holds the abbreviation "Hi Cmdr" and three stars; Assignment names no Lead or Mission site and marks In transit with
 * an icon, so it holds "Recovery · 99 T left" and the icon.
 */
const SERVING_WIDTHS = [
  '36px',
  AGENT_COLUMN_WIDTH,
  '72px',
  RANK_COLUMN_WIDTH,
  '84px',
  '72px',
  ASSIGNMENT_COLUMN_WIDTH,
];
/**
 * VIS, Tables: the fixed widths of the Memorial table, 1182 px in all. AVIEW, Memorial: Rank follows the Agent name as
 * in the Agent table, and Cause holds "Killed by" and
 * the longest Enemy label of the GDRs with a two-digit number, e.g. "Killed by high-commander-12" (211 px). Base,
 * Exp., Ended, and Turns hold four digits with their comma, e.g. "1,234", because a base skill, the experience that
 * grows it, and a Turn reach 1,000 in a long Campaign; every header holds its label with its sort arrow, e.g.
 * "Missions▼" (94 px). Mission site is the table's one column of free text: it takes all the width the others leave in
 * the Memorial, which covers the whole screen, at least 114 px, and a longer value ends in "…".
 */
const MEMORIAL_WIDTHS = [
  AGENT_COLUMN_WIDTH,
  RANK_COLUMN_WIDTH,
  '72px',
  '68px',
  '80px',
  '212px',
  '96px',
  '80px',
  '72px',
  'auto',
];

/** AVIEW, Row filters: exactly one is on at a time. */
type RowFilter = 'all' | 'rested' | 'inBase' | 'away';

/** AGENT, Glossary: Rested, an Agent whose exhaustion is 0, whatever its current health. */
const rested = (agent: { readonly exhaustion: number }): boolean => agent.exhaustion === 0;

/** AVIEW, Header, and VIS, Cap bars: a Label above the free count against the cap, followed by its cap bar. */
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

/** AVIEW, Memorial, Killed by and Where: the Enemy and Mission site of a Killed Agent; null for a Dismissed one. */
function memorialDeathOf(
  agent: AgentView,
  state: CurrentLiveWorldStateView,
  retired: CurrentRetiredWorldStateView | null,
): MemorialDeath | null {
  return memorialDeath(agent.agentStatus === 'Killed' ? agent.killedBy : null, [
    ...state.missionSites,
    ...(retired?.missionSites ?? []),
  ]);
}

/** AVIEW, Memorial: the number columns of a Terminated Agent. */
export function memorialNumbers(agent: AgentView): { missions: number; turns: number; kills: number } {
  return {
    missions: agent.participationHistory.filter((item) => item.kind === 'Mission').length,
    turns: (agent.turnTerminated ?? agent.turnHired) - agent.turnHired,
    kills: agent.enemiesKilled,
  };
}

const helper = createColumnHelper<AgentView & { blockedBy: string }>();

/**
 * Renders a cell by calling its function. flexRender would render the function as a component, and the columns are
 * made again whenever the state changes, so every cell would mount again: the element under the pointer would be
 * replaced, closing its tooltip, and an open picker would close.
 */
function renderCell<P>(render: ((props: P) => ReactNode) | ReactNode, props: P): ReactNode {
  return typeof render === 'function' ? (render as (props: P) => ReactNode)(props) : render;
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
  const levels = exhaustionLevels(snapshot.gameData);
  const ranks = snapshot.gameData?.ranks ?? NO_RANKS;
  // VIS, Tables: up to four sort tiers over the default order by Instance ID.
  const [tiers, setTiers] = usePlaceState<SortTier<string>[]>('tiers', []);
  const [rowFilter, setRowFilter] = usePlaceState<RowFilter>('rowFilter', 'all');
  // AVIEW, Row filters: the checkboxes keep what the Player last chose, shared with the Equip table.
  const [hideChecks, setHideCheck] = useHideChecks('agents');
  // AVIEW, Agent grid: the Global configuration setting Agents View layout chooses the Agent table or the Agent grid.
  const layout = layoutOf(settingValue(snapshot.configuration, LAYOUT_SETTING));
  const gridShown = layout === 'Grid';
  // AVIEW, Equip table, and Memorial: each shown one step away, as a Follow.
  const [equipOpen, setEquipOpen] = usePlaceState('equip', false);
  const [memorialOpen, setMemorialOpen] = usePlaceState('memorial', false);
  // AVIEW, Equip grid: its own selection, in which every Agent can be selected, and its order control.
  const [equipSelected, setEquipSelected] = usePlaceState<readonly string[]>('equipSelected', []);
  const [equipOrder, setEquipOrder] = usePlaceState<EquipOrder>('equipOrder', 'combatRating');
  // AVIEW, Row filters: Hide exhausted reads `exhaustion_work_start_max` of AgentParameters.
  const workStartMax = snapshot.gameData?.agentParameters['exhaustionWorkStartMax'] ?? 30;
  // AVIEW, Assignment filters: none is on whenever the Agents View opens.
  const [assignmentFilter, setAssignmentFilter] = usePlaceState<OrderAssignment | null>(
    'assignmentFilter',
    null,
  );
  // AVIEW, Agent table: while an Assignment filter is on, a locked first tier puts the Agents that can be selected
  // first, and the Player's tiers order the Agents within each of the two groups.
  const locksSelectable = assignmentFilter !== null;
  const sortTiers = useMemo(
    () => withLockedTier(locksSelectable ? { key: SELECTABLE_FIRST, desc: false } : null, tiers),
    [locksSelectable, tiers],
  );
  const sorting = useMemo<SortingState>(
    () => sortTiers.map((tier) => ({ id: tier.key, desc: tier.desc })),
    [sortTiers],
  );
  // VIS, Tables: Select all, which keeps the selection equal to the shown rows that can be selected.
  const [selectAll, setSelectAll] = usePlaceState('selectAll', false);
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
      [...(snapshot.retired?.agents ?? [])].sort(
        (a, b) => (b.turnTerminated ?? 0) - (a.turnTerminated ?? 0) || byId(a.id, b.id),
      ),
    [snapshot.retired],
  );

  // AVIEW, Assignment filters: the Agents each button of Assign to would succeed with alone, as PAPI, Action preview
  // reports it, asked again whenever the World state changes.
  const acceptedAlone = useMemo(() => {
    const result: Record<OrderAssignment, string[]> = { Standby: [], Contracting: [], Training: [] };
    for (const agent of state.agents) {
      // An Agent that cannot be assigned is rejected by every Assignment, so it needs no preview.
      if (!agent.canTakeOrders) {
        continue;
      }
      for (const assignment of ASSIGNMENTS) {
        const preview = player.queries.previewAction({
          name: 'assignAgents',
          args: { agents: [agent.id], assignment },
        });
        if (preview.ok && preview.value.available) {
          result[assignment].push(agent.id);
        }
      }
    }
    return result;
    // The preview depends on the World state, which the snapshot key names.
  }, [player, state.agents, snapshot.key]);
  const selectability: Selectability = useMemo(
    () => ({
      acceptedAlone: acceptedAlone ?? { Standby: [], Contracting: [], Training: [] },
      trainingPlacesLeft: actions?.assignAgents.trainingPlacesLeft ?? 0,
      contractingPlacesLeft: actions?.assignAgents.contractingPlacesLeft ?? 0,
      assignmentFilter,
    }),
    [acceptedAlone, actions, assignmentFilter],
  );

  // TanStack Table needs a stable `data` reference: a new array on every render makes it re-render without end.
  const rows = useMemo(() => {
    const shown =
      rowFilter === 'all'
        ? state.agents
        : rowFilter === 'rested'
          ? state.agents.filter(rested)
          : rowFilter === 'inBase'
            ? state.agents.filter((agent) => agent.inBase)
            : rowFilter === 'away'
              ? state.agents.filter((agent) => agent.away)
              : [];
    // AVIEW, Agent table: the default order is by Instance ID, of the Agents the checkboxes do not hide.
    return shown
      .filter((agent) => !hiddenByChecks(agent, hideChecks, workStartMax))
      .sort((x, y) => byId(x.id, y.id))
      .map((agent) => ({
        ...agent,
        blockedBy: blockedBy(agent, selectability, () => {
          const preview = player.queries.previewAction({
            name: 'assignAgents',
            args: { agents: [agent.id], assignment: selectability.assignmentFilter ?? 'Standby' },
          });
          return preview.ok ? (preview.value.message ?? 'Cannot be selected') : preview.error.message;
        }),
      }));
  }, [rowFilter, hideChecks, workStartMax, state.agents, selectability, player]);

  // AVIEW, Selecting and dragging: in the Agent grid, only an Agent that can take orders can be selected.
  const selectableIds = useMemo(
    () => rows.filter((row) => (gridShown ? row.canTakeOrders : row.blockedBy === '')).map((row) => row.id),
    [rows, gridShown],
  );
  const selectableKey = selectableIds.join(',');

  // AVIEW, Assignment filters, and VIS, Tables: whenever what can be selected changes, the selection follows Select all
  // while it is on, and otherwise drops every Agent that can no longer be selected or is no longer shown.
  const latestSelected = useRef(selected);
  latestSelected.current = selected;
  useEffect(() => {
    const current = latestSelected.current;
    if (selectAll) {
      if (current.length !== selectableIds.length || current.some((id) => !selectableIds.includes(id))) {
        onSelect(selectableIds);
      }
      return;
    }
    const kept = current.filter((id) => selectableIds.includes(id));
    if (kept.length !== current.length) {
      onSelect(kept);
    }
    // The selectable set is named by its key.
  }, [selectableKey, selectAll]);

  const columns = useMemo(
    () => [
      // GUI, Agent shown by name: the column shows the Agent name and sorts by it.
      helper.accessor('id', {
        header: 'Agent',
        sortingFn: (a, b) =>
          compareValues(a.original.name, b.original.name) || byId(a.original.id, b.original.id),
        cell: (cell) => (
          <button
            type="button"
            className="id-link"
            data-testid={`agent-details-${cell.getValue()}`}
            onClick={() => {
              openDetails(cell.getValue());
            }}
          >
            {cell.row.original.name}
          </button>
        ),
      }),
      // AVIEW, Agent table: the Combat rating alone.
      helper.accessor((agent) => agent.combatRating ?? 0, {
        id: 'combatRating',
        header: 'CR',
        cell: (cell) => groupDigits(cell.getValue()),
      }),
      // AVIEW, Agent table: the Rank's `name` followed by its Rank insignia; the column sorts by base skill.
      helper.accessor('skillHundredths', {
        id: 'rank',
        header: 'Rank',
        cell: (cell) => {
          const rank = rankOf(cell.getValue(), ranks);
          return rank === null ? null : <RankText rank={rank} abbreviated />;
        },
      }),
      helper.accessor('currentHealthHundredths', {
        header: 'Health',
        cell: (cell) => (
          <Health currentHundredths={cell.getValue()} base={cell.row.original.effectiveMaxHealth} />
        ),
      }),
      helper.accessor('exhaustion', {
        // VIS, Tables: exhaustion is headed Exh.
        header: 'Exh.',
        cell: (cell) => <Exhaustion value={cell.getValue()} levels={levels} />,
      }),
      helper.accessor((agent) => assignmentText(agent, state, snapshot.retired), {
        id: 'assignment',
        header: 'Assignment',
        cell: (cell) => (
          <AssignmentCell
            agent={cell.row.original}
            state={state}
            retired={snapshot.retired}
            onShow={onShow}
            picker={{ locked }}
          />
        ),
      }),
      // AVIEW, Agent table: the locked first sort tier, which is no column: it is never shown, and ascending it puts
      // the Agents that can be selected, whose `blockedBy` is empty, first.
      helper.accessor((agent) => (agent.blockedBy === '' ? 0 : 1), { id: SELECTABLE_FIRST }),
    ],
    [state, snapshot.retired, levels, ranks, onShow, locked],
  );

  const columnVisibility = useMemo(() => ({ [SELECTABLE_FIRST]: false }), []);
  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting, columnVisibility },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId: (agent) => agent.id,
  });

  const canSelect = (id: string) => selectableIds.includes(id);
  const selection = useRowSelection({
    order: table.getRowModel().rows.map((row) => row.id),
    selected,
    selectable: canSelect,
    onChange: (ids) => {
      // VIS, Tables: a manual change to any row turns Select all off and keeps the selection as it then is.
      setSelectAll(false);
      onSelect(ids);
    },
  });

  const previews = useMemo(() => {
    const result = new Map<OrderAssignment, string | null>();
    for (const assignment of ASSIGNMENTS) {
      if (selected.length === 0) {
        result.set(assignment, 'Select Agents first.');
        continue;
      }
      const preview = player.queries.previewAction({
        name: 'assignAgents',
        args: { agents: selected, assignment },
      });
      result.set(
        assignment,
        !preview.ok
          ? preview.error.message
          : preview.value.available
            ? null
            : (preview.value.message ?? 'Unavailable.'),
      );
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
  if (shownDetails !== undefined) {
    return (
      <DetailView id="agents" title={shownDetails.name} onClose={props.onClose}>
        <AgentDetails
          agent={shownDetails}
          snapshot={snapshot}
          state={state}
          locked={locked}
          onShow={props.onShow}
        />
      </DetailView>
    );
  }

  const count = selected.length;
  const none = count === 0 ? 'Select Agents first.' : null;
  // AVIEW, Header: a button is enabled only when pressing it would succeed with the current selection.
  const orderReason = (assignment: OrderAssignment): string | null =>
    locked ?? none ?? previews.get(assignment) ?? null;
  // AVIEW, Header: Hire and Dismiss are enabled as PAPI, Action preview reports their Player actions.
  const reasonOf = (preview: ReturnType<typeof player.queries.previewAction>): string | null =>
    !preview.ok
      ? preview.error.message
      : preview.value.available
        ? null
        : (preview.value.message ?? 'Unavailable.');
  const dismissPreview =
    selected.length === 0
      ? null
      : reasonOf(player.queries.previewAction({ name: 'dismissAgents', args: { agents: selected } }));
  const hirePreview = reasonOf(player.queries.previewAction({ name: 'hireAgents', args: { count: 1 } }));
  const dismissReason = locked ?? none ?? dismissPreview;
  // AVIEW, Header: the Combat rating of the selected Agents taken as one side, as the engine computes it.
  const selectionPreview = count === 0 ? null : player.queries.previewDeployment(null, selected);
  const selectionCombatRating =
    selectionPreview !== null && selectionPreview.ok ? selectionPreview.value.teamCombatRating : null;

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

  const rowFilterButton = (which: RowFilter, label: string, shown: number) => (
    <button
      type="button"
      className={rowFilter === which ? 'chip chip-on' : 'chip'}
      aria-pressed={rowFilter === which}
      data-testid={`filter-${which}`}
      data-sound="select"
      onClick={() => {
        setRowFilter(which);
      }}
    >
      {label} {groupDigits(shown)}
    </button>
  );

  // AVIEW, Row filters: All, Rested, In base, and Away, without a Label, on a Control backdrop; the Agent table and the
  // Equip table both show them, in their title rows.
  const rosterFilters = (
    <div className="chips agents-row-filters control-backdrop" role="group" aria-label="Show agents">
      {rowFilterButton('all', 'All', state.agents.length)}
      {rowFilterButton('rested', 'Rested', state.agents.filter(rested).length)}
      {rowFilterButton('inBase', 'In base', state.agents.filter((agent) => agent.inBase).length)}
      {rowFilterButton('away', 'Away', state.agents.filter((agent) => agent.away).length)}
    </div>
  );
  const hideChecksGroup = (
    <div className="control-row control-backdrop agents-filters hide-checks">
      {hideCheck('hideExhausted', 'Hide exhausted')}
      {hideCheck('hideRecovering', 'Hide recovering')}
    </div>
  );

  // AVIEW, Memorial: one step away, in place of the Agent table, covering the whole screen as the Equip table does,
  // so that Where has room; it holds its table alone, under the Back control and the close control.
  if (memorialOpen) {
    return (
      <WholeScreen active>
        <DetailView id="agents" title="Memorial" onClose={props.onClose}>
          <Memorial
            agents={terminated}
            state={state}
            retired={snapshot.retired}
            ranks={ranks}
            onOpen={(id) => {
              openDetails(id);
            }}
            onShow={onShow}
          />
        </DetailView>
      </WholeScreen>
    );
  }

  // AVIEW, Equip table: one step away, in place of the Agent table, covering the whole screen as the Combat replay
  // does; the Back control and Escape return to the Agent table. AVIEW, Row filters: its title row shows the Agent
  // table's own row filters and, after them, its Hide checkboxes, so a change in either table holds in the other.
  if (equipOpen) {
    // AVIEW, Equip grid: while the Agents View layout is Grid, the Equip table stands as the Equip grid.
    const armory = armoryOf(state.agency.equipment, state.agents);
    return (
      <WholeScreen active>
        <DetailView
          id="agents"
          title="Equip"
          escapeTaken={gridShown && equipSelected.length > 0}
          actions={
            // AVIEW, Equip table: the Storage button, at the right end of the title row, before the Back control;
            // not shown while the Back control already returns to the Storage View.
            place.back?.label === '‹ Storage' ? undefined : (
              <Button
                kind="plain"
                className="title-row-link"
                testId="equip-to-storage"
                onClick={() => {
                  onShow({ kind: 'storage' });
                }}
              >
                Storage
              </Button>
            )
          }
          lead={
            <>
              {rosterFilters}
              {/* AVIEW, Equip grid: the Table and Grid switch of the Agents View, which sets the same setting, stands in
                  the title row of the Equip table and of the Equip grid, so that the Player switches either way from
                  each; in the Equip grid the order control stands beside it, in place of the column headers. */}
              <EquipViewControls
                layout={layout}
                order={gridShown ? equipOrder : null}
                onOrder={setEquipOrder}
              />
              {/* AVIEW, Equip grid: the Hide checkboxes one above the other, so that the title row keeps room for the
                  switch and the order control. */}
              <div className="control-backdrop hide-checks stacked-checks">
                {hideCheck('hideExhausted', 'Hide exhausted')}
                {hideCheck('hideRecovering', 'Hide recovering')}
              </div>
              <BuyMissingAmmo state={state} locked={locked} />
            </>
          }
          onClose={props.onClose}
        >
          <div className="equip-view" data-testid="equip-view">
            {gridShown ? (
              <EquipGrid
                state={state}
                retired={snapshot.retired}
                gameData={snapshot.gameData}
                ranks={ranks}
                levels={levels}
                locked={locked}
                columns={assignmentColumns(rows, state, equipOrder)}
                racks={itemRacks(state.agency.equipment, state.agents, null)}
                selected={equipSelected}
                onSelect={setEquipSelected}
                plan={(agents, item) => planEquip(armory, agents, item)}
              />
            ) : (
              <EquipTable
                agents={rows}
                state={state}
                retired={snapshot.retired}
                ranks={ranks}
                levels={levels}
                locked={locked}
                onOpenDetails={openDetails}
                onShow={onShow}
              />
            )}
          </div>
          {gridShown ? (
            <div className="agent-grid-help">
              <HelpNote
                title="Equip grid"
                parts={EQUIP_HELP_PARTS}
                symbolsTitle="Equip badges"
                symbols={equipHelpSymbols(
                  levels,
                  ranks,
                  snapshot.gameData,
                  state.agency.equipment.fallbackArmor,
                )}
                testId="equip-grid-help"
              />
            </div>
          ) : null}
        </DetailView>
      </WholeScreen>
    );
  }

  // AVIEW, Header: Contracting, its Assignment filter, and its spots are shown only while the Contracting cap is
  // at least 1, i.e. once a Lead has unlocked Contracting.
  const contractingShown = state.agency.contractingCap >= 1;
  const shownAssignments = ASSIGNMENTS.filter(
    (assignment) => assignment !== 'Contracting' || contractingShown,
  );

  return (
    <DetailView
      id="agents"
      title="Agents"
      aside={
        // AVIEW, Header: the spots, i.e. the places still free under the Agent cap, the Training cap, and, while it is at least 1, the
        // Contracting cap, each with its cap bar.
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
        </span>
      }
      // AVIEW, Row filters: the four row filters stand in the title row after the spots, without a Label; AVIEW, Agent
      // grid: the Table and Grid switch follows them.
      lead={
        <>
          {rosterFilters}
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
      {/* AVIEW, Agent table: the controls below the title row stand in one column at the right of the table, top to
          bottom, so that the table takes the whole height under the title row; on a screen wider than the Reference
          window, the table stands centred together with that column. */}
      <div className="agents-column">
        <div className="agents-controls">
          {/* VIS, Detail views and navigation, Rows of controls: the two Hide checkboxes, one above the other, on a
          Control backdrop (VIS, Colours), and under them the Equip and Memorial buttons. */}
          <div className="agents-second-row">
            {hideChecksGroup}
            <div className="chips agents-row-filters control-backdrop">
              {/* AVIEW, Equip table, and Memorial: each button shows its screen one step away, as a Follow. */}
              <button
                type="button"
                className="chip"
                data-testid="open-equip"
                title="Show the Equip table"
                onClick={() => {
                  place.follow();
                  setEquipOpen(true);
                }}
              >
                Equip
                <TutorialBubble anchor="agents_view.equip" />
              </button>
              <button
                type="button"
                className="chip"
                data-testid="open-memorial"
                title="Show the Memorial of former Agents"
                onClick={() => {
                  place.follow();
                  setMemorialOpen(true);
                }}
              >
                Memorial {groupDigits(terminated.length)}
              </button>
            </div>
          </div>
          <div className="toolbar agents-toolbar">
            <Button
              shortcut="H"
              testId="hire"
              disabledReason={locked ?? hirePreview}
              onClick={() => {
                act(() => player.actions.hireAgents(1));
              }}
            >
              Hire · {groupDigits(state.agency.hireCost)}
              <TutorialBubble anchor="agents_view.hire" />
            </Button>
            <div className="control-group control-row" role="group" aria-labelledby="assign-to-label">
              <TutorialBubble anchor="agents_view.assign_to" />
              <span className="label" id="assign-to-label">
                Assign to
              </span>
              <div className="actions">
                {shownAssignments.map((assignment) => {
                  const on = assignmentFilter === assignment;
                  return (
                    <span key={assignment} className="button-pair">
                      <Button
                        shortcut={assignment.charAt(0)}
                        testId={`order-${assignment.toLowerCase()}`}
                        disabledReason={orderReason(assignment)}
                        onClick={() => {
                          // AVIEW, Header: at once and without a confirmation, because Undo Action takes it back; the
                          // assigned Agents are no longer selected, so that the next order starts from no selection.
                          const agents = [...selected];
                          setSelectAll(false);
                          onSelect([]);
                          act(() => player.actions.assignAgents(agents, assignment));
                        }}
                      >
                        {assignment}
                      </Button>
                      {/* AVIEW, Agent grid: the column of controls shows no Assignment filter beside the Agent grid. */}
                      {gridShown ? null : (
                        <button
                          type="button"
                          className={on ? 'btn filter-toggle chip-on' : 'btn filter-toggle'}
                          aria-pressed={on}
                          aria-label={`Allow selecting only the Agents that can be assigned to ${assignment}`}
                          title={`Allow selecting only the Agents that can be assigned to ${assignment}`}
                          data-testid={`filter-to-${assignment.toLowerCase()}`}
                          data-sound="select"
                          onClick={() => {
                            // AVIEW, Agent table: turning one on locks the selectable-first tier above the Player's
                            // tiers; turning it off drops that tier and keeps the tiers the Player chose.
                            setAssignmentFilter(on ? null : assignment);
                          }}
                        >
                          <FunnelIcon />
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
            <Button
              kind="danger"
              testId="dismiss"
              disabledReason={dismissReason}
              onClick={() => {
                const names = agentNames(state.agents);
                const named = selected.map((id) => agentNameWithNumber(names, id)).join(', ');
                const agents = [...selected];
                void askToConfirm({
                  title: `Dismiss ${agents.length === 1 ? 'an Agent' : `${groupDigits(agents.length)} Agents`}?`,
                  body: `${named}. A Dismissed Agent never returns.`,
                  confirm: 'Dismiss',
                  irreversible: true,
                }).then((confirmed) => {
                  if (confirmed) {
                    act(() => player.actions.dismissAgents(agents));
                  }
                });
              }}
            >
              Dismiss
            </Button>
            <span className="selection-figures">
              <span className="muted small" data-testid="agents-selected">
                {groupDigits(count)} selected
              </span>
              {selectionCombatRating === null ? null : (
                <span className="combat-rating" data-testid="selection-combat-rating">
                  <span className="label">Combat rating</span>
                  <span className="figure tone-accent">{groupDigits(selectionCombatRating)}</span>
                </span>
              )}
            </span>
          </div>
        </div>
        {gridShown ? (
          <AgentGrid
            snapshot={snapshot}
            state={state}
            agents={rows}
            ranks={ranks}
            levels={levels}
            selected={selected}
            locked={locked}
            onSelect={(ids) => {
              setSelectAll(false);
              onSelect(ids);
            }}
            onShow={onShow}
          />
        ) : (
          <div className="table-scroll agents-scroll">
            <Grid widths={SERVING_WIDTHS} className="agents-grid" testId="agents-grid" scroll={false}>
              <thead>
                {table.getHeaderGroups().map((group) => (
                  <tr key={group.id}>
                    <th className="check">
                      <input
                        type="checkbox"
                        aria-label="Select all"
                        title={withShortcut('Select all', 'A')}
                        data-testid="select-all"
                        checked={selectAll}
                        disabled={selectableIds.length === 0 && !selectAll}
                        onChange={() => {
                          // SOUNDS, Select click: checking or unchecking Select all.
                          playSound(SOUND.select);
                          if (selectAll) {
                            setSelectAll(false);
                            onSelect([]);
                          } else {
                            setSelectAll(true);
                            onSelect(selectableIds);
                          }
                        }}
                      />
                    </th>
                    {group.headers.map((header) => (
                      <th
                        key={header.id}
                        className={NUMERIC.has(header.column.id) ? 'sortable num' : 'sortable'}
                        title={HEADER_TOOLTIPS[header.column.id]}
                        aria-sort={ariaSort(sortTiers, header.column.id)}
                        data-testid={`agents-sort-${header.column.id}`}
                        onClick={() => {
                          setTiers(
                            pressHeaderUnderLock(
                              tiers,
                              header.column.id,
                              DESCENDING_FIRST.has(header.column.id),
                              locksSelectable ? SELECTABLE_FIRST : null,
                            ),
                          );
                        }}
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        <SortMark tiers={tiers} column={header.column.id} />
                        {header.column.id === 'exhaustion' ? (
                          <TutorialBubble anchor="agents_view.exhaustion_column" />
                        ) : null}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    className={`${selected.includes(row.id) ? 'row-selected' : ''} ${canSelect(row.id) ? '' : 'row-busy'}`}
                    data-testid={`agent-${row.id}`}
                    {...selection.row(row.id)}
                  >
                    {/* AVIEW, Agent table: the tooltip of a disabled checkbox says why its Agent cannot be selected. */}
                    <td
                      className="check"
                      title={row.original.blockedBy === '' ? undefined : row.original.blockedBy}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Select ${row.original.name}`}
                        data-testid={`select-${row.id}`}
                        data-blocked-by={row.original.blockedBy}
                        {...selection.checkbox(row.id)}
                      />
                    </td>
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className={NUMERIC.has(cell.column.id) ? 'num' : undefined}>
                        {renderCell(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </Grid>
            {rows.length === 0 ? <p className="muted pad">No Agents to show.</p> : null}
          </div>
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
            symbols={gridHelpSymbols(levels, ranks)}
            testId="agent-grid-help"
          />
        </div>
      ) : null}
    </DetailView>
  );
}

type MemorialKey =
  | 'id'
  | 'rank'
  | 'skill'
  | 'experience'
  | 'turnTerminated'
  | 'cause'
  | 'missions'
  | 'turns'
  | 'kills'
  | 'missionSite';

/** AVIEW, Memorial, Cause: "Dismissed", or "Killed by" and the Enemy label of the Enemy that killed the Agent. */
function memorialCause(agent: AgentView, death: MemorialDeath | null): string {
  if (agent.agentStatus !== 'Killed') {
    return agent.agentStatus;
  }
  return death === null ? 'Killed' : `Killed by ${death.killedBy}`;
}

/** AVIEW, Memorial: the Rank of an Agent by its base skill, as the Agent table shows it. */
function MemorialRank(props: { skillHundredths: number; ranks: readonly RankThreshold[] }) {
  const rank = rankOf(props.skillHundredths, props.ranks);
  return rank === null ? null : <RankText rank={rank} abbreviated />;
}

/** AVIEW, Memorial: one row per Terminated Agent, newest Turn terminated first, sorted by any column header. */
function Memorial(props: {
  agents: readonly AgentView[];
  state: CurrentLiveWorldStateView;
  retired: CurrentRetiredWorldStateView | null;
  ranks: readonly RankThreshold[];
  onOpen: (id: string) => void;
  /** GUI, Links in tables: opens the Missions View with a Mission site selected, as a Follow. */
  onShow: (target: ReportTarget) => void;
}) {
  // VIS, Tables: up to four sort tiers over the default order, newest Turn terminated first and then by Instance ID.
  const [tiers, setTiers] = usePlaceState<SortTier<MemorialKey>[]>('memorialTiers', []);
  const unsorted = props.agents.map((agent) => ({
    agent,
    death: memorialDeathOf(agent, props.state, props.retired),
    ...memorialNumbers(agent),
  }));
  type Row = (typeof unsorted)[number];
  const value = (row: Row, key: MemorialKey): number | string => {
    switch (key) {
      case 'id':
        return row.agent.name;
      // AVIEW, Agent table: the Rank column sorts by base skill.
      case 'rank':
      case 'skill':
        return row.agent.skillHundredths;
      case 'experience':
        return row.agent.experience;
      case 'turnTerminated':
        return row.agent.turnTerminated ?? 0;
      case 'cause':
        return memorialCause(row.agent, row.death);
      case 'missions':
        return row.missions;
      case 'turns':
        return row.turns;
      case 'kills':
        return row.kills;
      case 'missionSite':
        return row.death === null ? '' : `${row.death.missionSite.name} ${row.death.missionSite.number}`;
    }
  };
  const rows = sortRows(unsorted, tiers, value);
  const header = (key: MemorialKey, label: string, numeric: boolean, title?: string) => (
    <th
      className={numeric ? 'sortable num' : 'sortable'}
      title={title}
      aria-sort={ariaSort(tiers, key)}
      data-testid={`memorial-sort-${key}`}
      onClick={() => {
        // AVIEW, Agent table: Rank sorts by base skill, so it starts descending as a number column does.
        setTiers(pressHeader(tiers, key, numeric || key === 'rank'));
      }}
    >
      {label}
      <SortMark tiers={tiers} column={key} />
    </th>
  );
  return (
    <div className="table-scroll">
      <Grid widths={MEMORIAL_WIDTHS} className="memorial-grid" testId="memorial-grid" scroll={false}>
        <thead>
          <tr>
            {header('id', 'Agent', false)}
            {header('rank', 'Rank', false)}
            {header('skill', 'Base', true, 'Base skill')}
            {header('experience', 'Exp.', true, 'Experience')}
            {header('turnTerminated', 'Ended', true, 'Turn terminated')}
            {header('cause', 'Cause', false)}
            {header('missions', 'Missions', true)}
            {header('turns', 'Turns', true, 'Turns with the Agency')}
            {header('kills', 'Kills', true, 'Enemies killed')}
            {header('missionSite', 'Mission site', false)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.agent.id} data-testid={`memorial-${row.agent.id}`}>
              <td>
                <button
                  type="button"
                  className="id-link"
                  data-testid={`agent-details-${row.agent.id}`}
                  onClick={() => {
                    props.onOpen(row.agent.id);
                  }}
                >
                  {row.agent.name}
                </button>
              </td>
              {/* AVIEW, Memorial: the Rank as the Agent table shows it. */}
              <td data-testid={`memorial-rank-${row.agent.id}`}>
                <MemorialRank skillHundredths={row.agent.skillHundredths} ranks={props.ranks} />
              </td>
              <td className="num">{wholeText(row.agent.skillHundredths)}</td>
              <td className="num">{groupDigits(row.agent.experience)}</td>
              <td className="num">
                T{row.agent.turnTerminated === null ? '-' : groupDigits(row.agent.turnTerminated)}
              </td>
              {/* AVIEW, Memorial, Cause: Dismissed in Text muted; Killed by and the Enemy label in Danger text. */}
              <td
                className={row.agent.agentStatus === 'Killed' ? 'tone-bad' : 'muted'}
                data-testid={`memorial-cause-${row.agent.id}`}
              >
                {row.agent.agentStatus !== 'Killed' || row.death === null ? (
                  row.agent.agentStatus
                ) : (
                  <>
                    Killed by <span className="figure">{row.death.killedBy}</span>
                  </>
                )}
              </td>
              <td className="num">{groupDigits(row.missions)}</td>
              <td className="num">{groupDigits(row.turns)}</td>
              <td className="num">{groupDigits(row.kills)}</td>
              {/* GUI, Links in tables: the Mission site opens in the Missions View, as a Concluded Mission site. */}
              <td data-testid={`memorial-mission-site-${row.agent.id}`}>
                {row.death === null ? null : (
                  <TableLink
                    testId={`memorial-mission-site-link-${row.agent.id}`}
                    target={{ kind: 'missionSite', missionSite: row.death.missionSite.id }}
                    onShow={props.onShow}
                  >
                    {row.death.missionSite.name}{' '}
                    <span className="figure muted">{row.death.missionSite.number}</span>
                  </TableLink>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </Grid>
      {props.agents.length === 0 ? <p className="muted pad">No Agent has left the Agency yet.</p> : null}
    </div>
  );
}

/** AVIEW, Participation history: one row per Investigation or Mission, with where pressing it leads. */
interface ParticipationRow {
  readonly key: string;
  readonly what: string;
  readonly faction: string;
  readonly turn: number | null;
  readonly outcome: string;
  readonly target: ReportTarget | null;
}

/**
 * AVIEW, Participation history: an Investigation by its Lead, the Lead's Faction, and its Turn started; a Mission by
 * its Mission site, the target Faction, and its Turn deployed, the Turn whose Advance turn fought its Combat.
 */
export function participationRows(
  agent: AgentView,
  state: CurrentLiveWorldStateView,
  retired: CurrentRetiredWorldStateView | null,
): ParticipationRow[] {
  const factionName = (id: string | null) =>
    id === null ? '' : (state.factions.find((faction) => faction.id === id)?.name ?? id);
  return agent.participationHistory.map((item) => {
    if (item.kind === 'Investigation') {
      const investigation =
        state.investigations.find((one) => one.id === item.id) ??
        retired?.investigations.find((one) => one.id === item.id);
      // Every discovered Lead is in the Retired world state.
      const lead = retired?.leads.find((one) => one.id === investigation?.lead);
      return {
        key: `i-${item.id}`,
        what: `Investigation · ${investigation?.leadName ?? item.id}`,
        faction: factionName(lead?.faction ?? null),
        turn: investigation?.turnStarted ?? null,
        outcome: investigation?.lifecycle ?? '-',
        target: investigation === undefined ? null : { kind: 'lead', lead: investigation.lead },
      };
    }
    const mission =
      state.missions.find((one) => one.id === item.id) ?? retired?.missions.find((one) => one.id === item.id);
    const site = [...state.missionSites, ...(retired?.missionSites ?? [])].find(
      (one) => one.id === mission?.missionSite,
    );
    return {
      key: `m-${item.id}`,
      what: `Mission · ${site?.name ?? item.id}`,
      faction: factionName(site?.targetFaction ?? null),
      turn: mission?.turnDeployed ?? null,
      outcome: mission?.lifecycle ?? '-',
      target: mission === undefined ? null : { kind: 'missionSite', missionSite: mission.missionSite },
    };
  });
}

/** AVIEW, Participation history: Completed or Won in Positive, Lost in Danger, and Abandoned in Text muted. */
function outcomeTone(outcome: string): string {
  if (outcome === 'Won' || outcome === 'Completed') {
    return 'tone-good';
  }
  if (outcome === 'Lost') {
    return 'tone-bad';
  }
  return outcome === 'Abandoned' ? 'muted' : 'secondary';
}

function AgentDetails(props: {
  agent: AgentView;
  snapshot: Snapshot;
  state: CurrentLiveWorldStateView;
  locked: string | null;
  onShow: (target: ReportTarget) => void;
}) {
  const { agent, snapshot, state, locked } = props;
  /** AVIEW, Agent details: a Terminated Agent shows its Final max health and no exhaustion. */
  const terminated = agent.agentStatus === 'Killed' || agent.agentStatus === 'Dismissed';
  const participation = participationRows(agent, state, snapshot.retired);
  const rank = rankOf(agent.skillHundredths, snapshot.gameData?.ranks ?? NO_RANKS);
  return (
    <div className="stack" data-testid={`agent-details-view-${agent.id}`}>
      <dl className="pairs">
        {/* GUI, Agent shown by name: the one place where the GUI shows an Agent's Instance ID, labelled "ID" (AVIEW,
            Agent details). */}
        <dt>ID</dt>
        <dd className="figure" data-testid="details-instance-id">
          {agent.id}
        </dd>
        {/* AVIEW, Agent details: under the Instance ID, the Rank's `name` followed by its Rank insignia; an Agent
            without a Rank shows nothing in its place (GUI, Ranks). */}
        <dt>Rank</dt>
        <dd data-testid="details-rank">{rank === null ? null : <RankText rank={rank} />}</dd>
        <dt>Archetype</dt>
        <dd>{agent.archetypeName}</dd>
        <dt>Turn hired</dt>
        <dd className="figure">{groupDigits(agent.turnHired)}</dd>
        {/* AVIEW, Agent details: Turns served, the current Turn minus the Turn hired, or for a Terminated Agent its
            Turns with the Agency as the Memorial counts them. */}
        <dt>Turns served</dt>
        <dd className="figure" data-testid="details-turns-served">
          {groupDigits((agent.turnTerminated ?? state.turn) - agent.turnHired)}
        </dd>
        <dt>Weapon</dt>
        <dd>
          {terminated ? (
            <>
              {agent.weaponName}{' '}
              <span className="figure secondary">· damage {groupDigits(agent.effectiveWeaponDamage)}</span>
            </>
          ) : (
            <EquipmentPicker
              agent={agent}
              kind="weapon"
              state={state}
              locked={locked}
              testId="details-weapon"
            />
          )}
        </dd>
        {/* AVIEW, Agent details: the Armor with its effective armor, e.g. "Standard uniform · armor 2"; a Terminated
            Agent's is its Final armor, which the view reports as its effective armor. */}
        <dt>Armor</dt>
        <dd data-testid="details-armor">
          {terminated ? (
            <>
              {agent.armorName}{' '}
              <span className="figure secondary">· armor {groupDigits(agent.effectiveArmor)}</span>
            </>
          ) : (
            <EquipmentPicker
              agent={agent}
              kind="armor"
              state={state}
              locked={locked}
              testId="details-armor-picker"
            />
          )}
        </dd>
        {/* GUI, Decimal quantities shown: the one place that shows these values with two decimals. */}
        <dt>Base skill</dt>
        <dd className="figure" data-testid="details-skill">
          {decimalText(agent.skillHundredths)}
        </dd>
        {/* AVIEW, Agent details: effective skill under base skill, a whole number; a Terminated Agent has none. */}
        {terminated ? null : (
          <>
            <dt>Effective skill</dt>
            <dd className="figure" data-testid="details-effective-skill">
              {groupDigits(agent.effectiveSkill)}
            </dd>
          </>
        )}
        <dt>Experience</dt>
        <dd className="figure" data-testid="details-experience">
          {groupDigits(agent.experience)}
        </dd>
        {/* AVIEW, Agent details: the base skill gained on Training, under Experience, with two decimals. */}
        <dt>Training skill gain</dt>
        <dd className="figure" data-testid="details-training-gain">
          {decimalText(agent.trainingSkillGainHundredths)}
        </dd>
        <dt>Health</dt>
        <dd className="figure" data-testid="details-health">
          {terminated
            ? groupDigits(agent.effectiveMaxHealth)
            : `${decimalText(agent.currentHealthHundredths)}/${groupDigits(agent.effectiveMaxHealth)}`}
        </dd>
        {terminated ? null : (
          <>
            <dt>Exhaustion</dt>
            <dd className="figure" data-testid="details-exhaustion">
              {decimalText(agent.exactExhaustionHundredths)}
            </dd>
          </>
        )}
        <dt>Assignment</dt>
        <dd>
          <AssignmentCell
            agent={agent}
            state={state}
            retired={snapshot.retired}
            onShow={props.onShow}
            picker={terminated ? undefined : { locked: props.locked }}
          />
        </dd>
      </dl>
      {/* AVIEW, Agent details: the Combat rating, its Rested Combat rating, and its Equipment Combat rating, in the
          shared Combat rating style, e.g. "COMBAT RATING 136 · max 149 · equipment +56"; the effective skill, its base
          Combat rating, is shown above instead. A Terminated Agent shows no Combat rating. */}
      {terminated ? null : (
        <span className="combat-rating" data-testid="details-combat-rating">
          <span className="label">Combat rating</span>
          <span className="figure tone-accent">
            {agent.combatRating === null ? null : groupDigits(agent.combatRating)}
          </span>
          <span className="figure secondary">
            · max {agent.restedCombatRating === null ? null : groupDigits(agent.restedCombatRating)} ·
            equipment{' '}
            <span
              className={
                (agent.equipmentCombatRating ?? 0) > 0
                  ? 'tone-good'
                  : (agent.equipmentCombatRating ?? 0) < 0
                    ? 'tone-bad'
                    : undefined
              }
            >
              {(agent.equipmentCombatRating ?? 0) > 0
                ? '+'
                : (agent.equipmentCombatRating ?? 0) < 0
                  ? '−'
                  : ''}
              {groupDigits(Math.abs(agent.equipmentCombatRating ?? 0))}
            </span>
          </span>
        </span>
      )}
      <div className="label">Participation history</div>
      {participation.length === 0 ? (
        <p className="muted">No Investigation or Mission yet.</p>
      ) : (
        // VIS, Tables: Turn holds a Turn of four digits with its comma, "Turn 1,234".
        <Grid widths={['360px', '140px', '112px', '120px']} className="compact" testId="participation-grid">
          <thead>
            <tr>
              <th>Name</th>
              <th>Faction</th>
              <th>Turn</th>
              <th>Outcome</th>
            </tr>
          </thead>
          <tbody>
            {participation.map((item) => {
              const target = item.target;
              // AVIEW, Participation history: each row leads to what it records, as a Follow.
              // SOUNDS, Main click: pressing it opens a view.
              const open =
                target === null
                  ? undefined
                  : () => {
                      playSound(SOUND.main);
                      props.onShow(target);
                    };
              return (
                <tr
                  key={item.key}
                  className={open === undefined ? undefined : 'link-row'}
                  data-testid={`participation-${item.key}`}
                  onClick={open}
                >
                  <td className="link-name">{item.what}</td>
                  <td>{item.faction}</td>
                  <td className="figure">{item.turn === null ? '' : `Turn ${groupDigits(item.turn)}`}</td>
                  <td className={outcomeTone(item.outcome)}>{item.outcome}</td>
                </tr>
              );
            })}
          </tbody>
        </Grid>
      )}
    </div>
  );
}
