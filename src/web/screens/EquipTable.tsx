/**
 * AVIEW, Equip table: what each Agent wears and every number behind how well it fights, one press away from the Agents
 * View, over the whole screen. It lists the Agents the Agent table shows, sorted on its own, without selection
 * checkboxes, because the Player equips one Agent at a time; a Weapon or Armor cell opens the Equipment picker. Until
 * it is fitted it may scroll sideways in the Reference window (AVIEW, TODOs). MVIEW, Deploy table: with `pick`, each
 * row has a selection checkbox, which picks the team.
 */
import { useEffect, useState } from 'react';
import type {
  AgentView,
  CurrentLiveWorldStateView,
  CurrentRetiredWorldStateView,
} from '../../engine/index.ts';
import { assignmentText } from '../assignment.ts';
import { AssignmentCell } from '../assignment-cell.tsx';
import { Exhaustion, Health, type ExhaustionLevels } from '../condition.tsx';
import { groupDigits, wholeText } from '../format.ts';
import { usePlaceState } from '../place.tsx';
import { rankOf, type RankThreshold } from '../rank.ts';
import { RankText } from '../rank-insignia.tsx';
import { compareValues, pressHeader, sortRows, type SortTier } from '../table-sort.ts';
import { useRowSelection } from '../row-selection.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { Grid, SortMark, ariaSort } from '../ui.tsx';
import { EquipmentPicker } from './EquipmentPicker.tsx';
import type { ReportTarget } from './TurnReportView.tsx';

type EquipKey =
  | 'picked'
  | 'id'
  | 'combatRating'
  | 'equipmentCombatRating'
  | 'rank'
  | 'effectiveSkill'
  | 'baseSkill'
  | 'experience'
  | 'health'
  | 'exhaustion'
  | 'weapon'
  | 'armor'
  | 'assignment';

/**
 * VIS, Tables, and AVIEW, Equip table: the fixed widths of the condensed Equip table, its text 13 px and its cells 6 px
 * from their sides, so that every column fits the Reference window without scrolling sideways. The Agent name holds
 * 30 characters; CR, Skill, Base, and Exp. four digits with their comma, e.g. "1,234", and Equip. four after its
 * sign, each with its sort arrow, e.g. "Equip.▼" (69 px); Health "123/123" and Exh. three digits, each with its sort
 * arrow; Rank "Hi Cmdr" and three stars; Weapon and Armor the longest Item `name` of the GDRs with its number, icon,
 * and caret; and Assignment "Recovery · 99 T left" with the In transit icon.
 */
const EQUIP_WIDTHS = [
  '246px',
  '56px',
  '72px',
  '98px',
  '64px',
  '60px',
  '60px',
  '76px',
  '60px',
  '200px',
  '210px',
  '144px',
];

/**
 * MVIEW, Deploy table: the widths with the selection checkbox and its sort arrow first; the Agent column gives up the
 * checkbox's 30 px and the Armor column the arrow's 12 px, so that the table still fits the Reference window.
 */
const PICK_WIDTHS = ['42px', '216px', ...EQUIP_WIDTHS.slice(1, 10), '198px', ...EQUIP_WIDTHS.slice(11)];

/** VIS, Tables: the columns that sort descending first, because they sort by a number. */
const DESCENDING_FIRST: ReadonlySet<EquipKey> = new Set([
  'picked',
  'combatRating',
  'equipmentCombatRating',
  'rank',
  'effectiveSkill',
  'baseSkill',
  'experience',
  'health',
  'exhaustion',
  'weapon',
  'armor',
]);
/** VIS, Tables: the columns that hold numbers are right-aligned. */
const NUMERIC: ReadonlySet<EquipKey> = new Set([
  'combatRating',
  'equipmentCombatRating',
  'effectiveSkill',
  'baseSkill',
  'experience',
  'health',
  'exhaustion',
]);

/** AVIEW, Equip table: the Equipment Combat rating with its sign, in Positive above 0, Danger below, Text muted at 0. */
function EquipmentCombatRatingCell({ agent }: { agent: AgentView }) {
  const equipment = agent.equipmentCombatRating ?? 0;
  const tone = equipment > 0 ? 'tone-good' : equipment < 0 ? 'tone-bad' : 'muted';
  return (
    <span className={tone} data-testid={`equipment-cr-${agent.id}`}>
      {equipment > 0 ? `+${groupDigits(equipment)}` : equipment < 0 ? `−${groupDigits(-equipment)}` : '0'}
    </span>
  );
}

export function EquipTable(props: {
  agents: readonly AgentView[];
  state: CurrentLiveWorldStateView;
  retired: CurrentRetiredWorldStateView | null;
  ranks: readonly RankThreshold[];
  levels: ExhaustionLevels;
  locked: string | null;
  /** MVIEW, Deploy table: the Agents it shows, whose pickers count the Items of the Agents it does not show as available. */
  shown?: readonly string[];
  /**
   * MVIEW, Deploy table: the selection checkboxes that pick the team, in the order the Agents were checked; `blockedBy`
   * is why an Agent cannot be checked, or null when it can.
   */
  pick?: {
    readonly selected: readonly string[];
    readonly blockedBy: (agent: AgentView) => string | null;
    readonly onChange: (ids: readonly string[]) => void;
  };
  /** The sort the table opens with, e.g. by Combat rating in the Deploy table (MVIEW). */
  initialTiers?: readonly SortTier<EquipKey>[];
  onOpenDetails: (id: string) => void;
  onShow: (target: ReportTarget) => void;
}) {
  const { state, retired, ranks, levels, locked } = props;
  // VIS, Tables: up to four sort tiers over the default order by Instance ID.
  const [tiers, setTiers] = usePlaceState<SortTier<EquipKey>[]>('equipTiers', [
    ...(props.initialTiers ?? []),
  ]);
  const value = (agent: AgentView, key: EquipKey): number | string => {
    switch (key) {
      case 'picked':
        return props.pick?.selected.includes(agent.id) === true ? 1 : 0;
      case 'id':
        return agent.name;
      case 'combatRating':
        return agent.combatRating ?? 0;
      case 'equipmentCombatRating':
        return agent.equipmentCombatRating ?? 0;
      case 'rank':
      case 'baseSkill':
        return agent.skillHundredths;
      case 'effectiveSkill':
        return agent.effectiveSkill;
      case 'experience':
        return agent.experience;
      case 'health':
        return agent.currentHealthHundredths;
      case 'exhaustion':
        return agent.exhaustion;
      case 'weapon':
        return agent.baseWeaponDamage;
      case 'armor':
        return agent.baseArmor;
      case 'assignment':
        return assignmentText(agent, state, retired);
    }
  };
  const rows = sortRows(
    [...props.agents].sort((a, b) => compareValues(a.id, b.id)),
    tiers,
    value,
  );
  // MVIEW, Deploy table, and VIS, Tables: the rows' selection checkboxes and Select all, which follows the shown rows
  // that can be checked while it is on.
  const pick = props.pick;
  const selectableIds =
    pick === undefined ? [] : rows.filter((agent) => pick.blockedBy(agent) === null).map((a) => a.id);
  const [selectAll, setSelectAll] = useState(false);
  const selectableKey = selectableIds.join(',');
  useEffect(() => {
    if (pick !== undefined && selectAll) {
      const kept = pick.selected.filter((id) => selectableIds.includes(id));
      const next = [...kept, ...selectableIds.filter((id) => !kept.includes(id))];
      if (next.length !== pick.selected.length || next.some((id, at) => pick.selected[at] !== id)) {
        pick.onChange(next);
      }
    }
    // The set of rows that can be checked is named by its key.
  }, [selectableKey, selectAll]);
  const selection = useRowSelection({
    order: rows.map((agent) => agent.id),
    selected: pick?.selected ?? [],
    selectable: (id) => selectableIds.includes(id),
    onChange: (ids) => {
      setSelectAll(false);
      pick?.onChange(ids);
    },
  });
  const header = (key: EquipKey, label: string, title?: string) => (
    <th
      className={NUMERIC.has(key) ? 'sortable num' : 'sortable'}
      title={title}
      aria-sort={ariaSort(tiers, key)}
      data-testid={`equip-sort-${key}`}
      onClick={() => {
        setTiers(pressHeader(tiers, key, DESCENDING_FIRST.has(key)));
      }}
    >
      {label}
      <SortMark tiers={tiers} column={key} />
    </th>
  );
  return (
    <div className="equip-scroll">
      <Grid
        widths={pick === undefined ? EQUIP_WIDTHS : PICK_WIDTHS}
        className="equip-grid"
        testId="equip-grid"
        scroll={false}
      >
        <thead>
          <tr>
            {pick === undefined ? null : (
              // MVIEW, Deploy table: the selection column sorts too, the checked Agents first, by a click beside Select
              // all, so that the team stands together however long the table is.
              <th
                className="check sortable"
                title="Order by checked: the checked Agents first"
                aria-sort={ariaSort(tiers, 'picked')}
                data-testid="equip-sort-picked"
                onClick={(event) => {
                  if ((event.target as HTMLElement).tagName !== 'INPUT') {
                    setTiers(pressHeader(tiers, 'picked', DESCENDING_FIRST.has('picked')));
                  }
                }}
              >
                <input
                  type="checkbox"
                  aria-label="Select all"
                  title="Select all"
                  data-testid="equip-select-all"
                  checked={selectAll}
                  disabled={selectableIds.length === 0 && !selectAll}
                  onChange={() => {
                    // SOUNDS, Select click: checking or unchecking Select all.
                    playSound(SOUND.select);
                    setSelectAll(!selectAll);
                    pick.onChange(selectAll ? [] : selectableIds);
                  }}
                />
                <SortMark tiers={tiers} column="picked" />
              </th>
            )}
            {header('id', 'Agent')}
            {header('combatRating', 'CR', 'Combat rating')}
            {header(
              'equipmentCombatRating',
              'Equip.',
              "Equipment Combat rating: the part of CR that the Agent's Weapon and Armor add over the issued kit. It is already counted in CR, not added to it.",
            )}
            {header('rank', 'Rank')}
            {header('effectiveSkill', 'Skill', 'Effective skill')}
            {header('baseSkill', 'Base', 'Base skill')}
            {header('experience', 'Exp.', 'Experience')}
            {header('health', 'Health')}
            {header('exhaustion', 'Exh.', 'Exhaustion')}
            {header('weapon', 'Weapon')}
            {header('armor', 'Armor')}
            {header('assignment', 'Assignment')}
          </tr>
        </thead>
        <tbody>
          {rows.map((agent) => {
            const rank = rankOf(agent.skillHundredths, ranks);
            return (
              <tr
                key={agent.id}
                data-testid={`equip-${agent.id}`}
                className={pick?.selected.includes(agent.id) === true ? 'row-selected' : undefined}
                {...(pick === undefined ? {} : selection.row(agent.id))}
              >
                {pick === undefined ? null : (
                  <td className="check">
                    <input
                      type="checkbox"
                      aria-label={`Deploy ${agent.name}`}
                      title={pick.blockedBy(agent) ?? undefined}
                      data-testid={`deploy-pick-${agent.id}`}
                      {...selection.checkbox(agent.id)}
                    />
                  </td>
                )}
                <td>
                  {/* AVIEW, Equip table: an Instance ID closes the Equip table and opens the Agent details. */}
                  <button
                    type="button"
                    className="id-link"
                    data-testid={`equip-details-${agent.id}`}
                    onClick={() => {
                      props.onOpenDetails(agent.id);
                    }}
                  >
                    {agent.name}
                  </button>
                </td>
                <td className="num">{groupDigits(agent.combatRating ?? 0)}</td>
                <td className="num">
                  <EquipmentCombatRatingCell agent={agent} />
                </td>
                <td>{rank === null ? null : <RankText rank={rank} abbreviated />}</td>
                <td className="num">{groupDigits(agent.effectiveSkill)}</td>
                <td className="num">{wholeText(agent.skillHundredths)}</td>
                <td className="num">{groupDigits(agent.experience)}</td>
                <td className="num">
                  <Health currentHundredths={agent.currentHealthHundredths} base={agent.effectiveMaxHealth} />
                </td>
                <td className="num">
                  <Exhaustion value={agent.exhaustion} levels={levels} />
                </td>
                {/* AVIEW, Weapon and Armor cells: each opens the Equipment picker. */}
                <td>
                  <EquipmentPicker
                    agent={agent}
                    kind="weapon"
                    state={state}
                    locked={locked}
                    shown={props.shown}
                    testId={`weapon-${agent.id}`}
                  />
                </td>
                <td>
                  <EquipmentPicker
                    agent={agent}
                    kind="armor"
                    state={state}
                    locked={locked}
                    shown={props.shown}
                    testId={`armor-${agent.id}`}
                  />
                </td>
                <td>
                  <AssignmentCell
                    agent={agent}
                    state={state}
                    retired={retired}
                    onShow={props.onShow}
                    picker={{ locked }}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </Grid>
      {rows.length === 0 ? <p className="muted pad">No Agents to show.</p> : null}
    </div>
  );
}
