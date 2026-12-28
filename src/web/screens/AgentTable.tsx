/**
 * AVIEW, Tables of Agents: the one table behind the Agent table, the Equip table, the Memorial, and, MVIEW, the Deploy
 * table. A screen hands it the columns it is made of, one row stands for each Agent, and every header sorts by its column
 * in up to four sort tiers. It may have a column of checkboxes that select Agents, rows on top that sum them up, and a
 * line above it that names the Agent whose row the pointer rests on.
 */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { AgentView } from '../../engine/index.ts';
import { useRowSelection } from '../row-selection.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { pressHeader, sortRows, type SortTier } from '../table-sort.ts';
import { Grid, SortMark, ariaSort } from '../ui.tsx';

export interface AgentColumn {
  /** What the column sorts by, e.g. "combatRating", which its header's test id ends in. */
  readonly key: string;
  readonly label: string;
  /** VIS, Tables: what a shortened label is short for, or what the column tells. */
  readonly tooltip?: string;
  /** VIS, Tables: the fixed width of the column, in px. */
  readonly width: number;
  /** VIS, Tables: whether the column holds numbers, which stand at its right and sort from the highest down first. */
  readonly numeric?: boolean;
  /** Whether a column without numbers sorts from the highest down first too, e.g. the Rank. */
  readonly highestFirst?: boolean;
  /** The name over the headers of this column and of those beside it that share it, e.g. "Physical". */
  readonly group?: string;
  /** What stands in the header after its label, e.g. a Tutorial bubble. */
  readonly after?: ReactNode;
  readonly value: (agent: AgentView) => number | string;
  readonly cell: (agent: AgentView) => ReactNode;
}

/** VIS, Tables: the column of checkboxes, first in the table, with Select all in its header. */
export interface CheckColumn {
  readonly selected: readonly string[];
  /** Why an Agent cannot be selected, or null where they can. */
  readonly blockedBy: (agent: AgentView) => string | null;
  readonly onChange: (ids: readonly string[]) => void;
  /** VIS, Tables: whether Select all is on, and what turns it on and off. */
  readonly all: boolean;
  readonly onAll: (on: boolean) => void;
  readonly allTooltip: string;
  readonly allTestId: string;
  /** What a checkbox does, before the name of its Agent, e.g. "Select". */
  readonly action: string;
  /** The test id of a checkbox, before the Instance ID of its Agent. */
  readonly testId: string;
  /** MVIEW, Deploy table: whether its header puts the selected Agents first. */
  readonly sorts?: boolean;
}

/** A row on top of the table that sums Agents up, e.g. the averages of a team. */
export interface SumRow {
  readonly testId: string;
  /** What stands in the column of the names. */
  readonly label: ReactNode;
  readonly cell: (column: AgentColumn) => ReactNode;
}

/** The key of the sort tier that the header of the checkboxes sets. */
const SELECTED = 'selected';
const CHECK_WIDTH = 30;
/** The checkbox with the sort arrow after it. */
const SORTED_CHECK_WIDTH = 42;

/** The headers over the columns that share a group, each with how many columns it spans. */
function groupsOf(
  columns: readonly AgentColumn[],
): { readonly name: string | null; readonly span: number }[] {
  const groups: { name: string | null; span: number }[] = [];
  for (const column of columns) {
    const name = column.group ?? null;
    const last = groups.at(-1);
    if (last !== undefined && last.name === name) {
      last.span += 1;
    } else {
      groups.push({ name, span: 1 });
    }
  }
  return groups;
}

/** The line above a table, which keeps the Agent whose row the pointer rests on, so that only it is drawn again. */
function PointedLine(props: {
  table: RefObject<HTMLElement | null>;
  agents: readonly AgentView[];
  line: (agent: AgentView | null) => ReactNode;
}) {
  const { table } = props;
  const [pointed, setPointed] = useState<string | null>(null);
  useEffect(() => {
    const element = table.current;
    if (element === null) {
      return undefined;
    }
    const over = (event: Event) => {
      setPointed((event.target as Element).closest<HTMLElement>('[data-row]')?.dataset['row'] ?? null);
    };
    const leave = () => {
      setPointed(null);
    };
    element.addEventListener('pointerover', over);
    element.addEventListener('focusin', over);
    element.addEventListener('pointerleave', leave);
    return () => {
      element.removeEventListener('pointerover', over);
      element.removeEventListener('focusin', over);
      element.removeEventListener('pointerleave', leave);
    };
  }, [table]);
  return (
    <div className="agent-line" data-testid="agent-line">
      {props.line(props.agents.find((agent) => agent.id === pointed) ?? null)}
    </div>
  );
}

export function AgentTable(props: {
  /** The Agents to list, in the default order, which every sort leaves where its tiers tell none apart. */
  agents: readonly AgentView[];
  columns: readonly AgentColumn[];
  tiers: readonly SortTier<string>[];
  onTiers: (tiers: SortTier<string>[]) => void;
  /** AVIEW, Tables of Agents: what orders the Agents before every sort tier, the lowest first; it is no column. */
  before?: ((agent: AgentView) => number) | null;
  check?: CheckColumn;
  /** Rows that sum Agents up, right under the headers, where they stay while the table scrolls. */
  sums?: readonly SumRow[];
  /** Whether the row of an Agent is muted. */
  muted?: (agent: AgentView) => boolean;
  /** What the line above the table shows of the Agent under the pointer, or of nobody; left out for no line. */
  line?: (agent: AgentView | null) => ReactNode;
  className?: string;
  testId: string;
  /** The test ids of the rows and of the headers, before the Instance ID and before the key. */
  rowTestId: string;
  sortTestId: string;
  /** What stands under the headers when there is nobody to list. */
  empty: string;
}) {
  const { agents, columns, tiers, check, before } = props;
  const box = useRef<HTMLDivElement>(null);
  const value = (agent: AgentView, key: string): number | string =>
    key === SELECTED
      ? Number(check?.selected.includes(agent.id) === true)
      : (columns.find((column) => column.key === key)?.value(agent) ?? 0);
  const sorted = sortRows(agents, tiers, value);
  const rows = before == null ? sorted : [...sorted].sort((a, b) => before(a) - before(b));
  const blocked = new Map(
    check === undefined ? [] : rows.map((agent) => [agent.id, check.blockedBy(agent)] as const),
  );
  const selectable = rows.filter((agent) => blocked.get(agent.id) === null).map((agent) => agent.id);
  const selection = useRowSelection({
    order: rows.map((agent) => agent.id),
    selected: check?.selected ?? [],
    selectable: (id) => blocked.get(id) === null,
    onChange: (ids) => {
      check?.onChange(ids);
    },
  });
  const press = (key: string, highestFirst: boolean) => {
    props.onTiers(pressHeader(tiers, key, highestFirst));
  };
  const groups = groupsOf(columns);
  const grouped = groups.some((group) => group.name !== null);
  const checkWidths = check === undefined ? [] : [check.sorts === true ? SORTED_CHECK_WIDTH : CHECK_WIDTH];
  return (
    <>
      {props.line === undefined ? null : <PointedLine table={box} agents={agents} line={props.line} />}
      <div className="table-scroll agent-table-scroll" ref={box}>
        <Grid
          widths={[...checkWidths, ...columns.map((column) => column.width)].map((width) => `${width}px`)}
          className={`agent-table${check === undefined ? '' : ' pick-grid'}${props.className === undefined ? '' : ` ${props.className}`}`}
          testId={props.testId}
          scroll={false}
        >
          <thead>
            {grouped ? (
              <tr className="agent-table-groups">
                {check === undefined ? null : <th aria-hidden="true" />}
                {groups.map((group, at) =>
                  group.name === null ? (
                    <th key={at} colSpan={group.span} aria-hidden="true" />
                  ) : (
                    <th key={at} colSpan={group.span} scope="colgroup" className="agent-table-group">
                      {group.name}
                    </th>
                  ),
                )}
              </tr>
            ) : null}
            <tr>
              {check === undefined ? null : (
                <th
                  className={check.sorts === true ? 'check sortable' : 'check'}
                  title={check.sorts === true ? 'Order by selected: the selected Agents first' : undefined}
                  aria-sort={check.sorts === true ? ariaSort(tiers, SELECTED) : undefined}
                  data-testid={check.sorts === true ? `${props.sortTestId}${SELECTED}` : undefined}
                  onClick={(event) => {
                    if (check.sorts === true && (event.target as HTMLElement).tagName !== 'INPUT') {
                      press(SELECTED, true);
                    }
                  }}
                >
                  <input
                    type="checkbox"
                    aria-label="Select all"
                    title={check.allTooltip}
                    data-testid={check.allTestId}
                    checked={check.all}
                    disabled={selectable.length === 0 && !check.all}
                    onChange={() => {
                      // SOUNDS, Select click: turning Select all on or off.
                      playSound(SOUND.select);
                      check.onAll(!check.all);
                    }}
                  />
                  <SortMark tiers={tiers} column={SELECTED} />
                </th>
              )}
              {columns.map((column, at) => (
                <th
                  key={column.key}
                  scope="col"
                  className={`sortable${column.numeric === true ? ' num' : ''}${startsGroup(columns, at) ? ' agent-table-start' : ''}`}
                  title={column.tooltip}
                  aria-sort={ariaSort(tiers, column.key)}
                  data-testid={`${props.sortTestId}${column.key}`}
                  onClick={() => {
                    press(column.key, column.numeric === true || column.highestFirst === true);
                  }}
                >
                  {column.label}
                  <SortMark tiers={tiers} column={column.key} />
                  {column.after}
                </th>
              ))}
            </tr>
            {(props.sums ?? []).map((sum) => (
              <tr key={sum.testId} className="agent-table-sum" data-testid={sum.testId}>
                {check === undefined ? null : <td />}
                {columns.map((column, at) => (
                  <td key={column.key} className={column.numeric === true ? 'num' : undefined}>
                    {at === 0 ? sum.label : sum.cell(column)}
                  </td>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {rows.map((agent) => {
              const reason = blocked.get(agent.id) ?? null;
              const selected = check?.selected.includes(agent.id) === true;
              const muted = props.muted?.(agent) === true;
              return (
                <tr
                  key={agent.id}
                  className={`${selected ? 'row-selected' : ''}${muted ? ' row-busy' : ''}`}
                  data-row={agent.id}
                  data-testid={`${props.rowTestId}${agent.id}`}
                  {...(check === undefined ? {} : selection.row(agent.id))}
                >
                  {check === undefined ? null : (
                    // AVIEW, Tables of Agents: the tooltip of a disabled checkbox says why its Agent cannot be selected.
                    <td className="check" title={reason ?? undefined}>
                      <input
                        type="checkbox"
                        aria-label={`${check.action} ${agent.name}`}
                        data-testid={`${check.testId}${agent.id}`}
                        data-blocked-by={reason ?? ''}
                        {...selection.checkbox(agent.id)}
                      />
                    </td>
                  )}
                  {columns.map((column) => (
                    <td key={column.key} className={column.numeric === true ? 'num' : undefined}>
                      {column.cell(agent)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </Grid>
        {rows.length === 0 ? <p className="muted pad">{props.empty}</p> : null}
      </div>
    </>
  );
}

/** Whether a column is the first of its group, so that a gap sets the group apart. */
function startsGroup(columns: readonly AgentColumn[], at: number): boolean {
  const group = columns[at]?.group;
  return group !== undefined && group !== columns[at - 1]?.group;
}
