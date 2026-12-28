/**
 * AVIEW, Tables of Agents: the columns that the Agent table, the Equip table, the Memorial, and, MVIEW, the Deploy table
 * choose from, and the line above a table that tells all twelve Attributes of the Agent under the pointer.
 *
 * VIS, Tables: every width holds the widest value of its column in the 13 px of these tables with the 4 px to its sides,
 * and its header with its sort arrow. A whole table is at most 1,352 px wide, which the Reference window leaves beside a
 * scrollbar.
 */
import type { ReactNode } from 'react';
import {
  ATTRIBUTE_ABBREVIATIONS,
  ATTRIBUTE_GROUPS,
  ATTRIBUTE_NAMES,
  type AgentView,
  type CurrentLiveWorldStateView,
  type CurrentRetiredWorldStateView,
} from '../../engine/index.ts';
import { LOAD_NOTE, loadText, missionsOf, missionsText, overloaded } from '../agent-figures.ts';
import { explosivesCarried } from '../explosives.ts';
import { AssignmentCell } from '../assignment-cell.tsx';
import { assignmentText } from '../assignment.ts';
import { AttributeIcon } from '../attribute-icon.tsx';
import { ATTRIBUTE_NOTES, AVERAGE_LEVEL_NOTE, standoutAttribute } from '../attributes.ts';
import { Exhaustion, Health, type ExhaustionLevels } from '../condition.tsx';
import { groupDigits } from '../format.ts';
import { LevelFigure, LevelLine } from '../level-figure.tsx';
import { RankText } from '../rank-insignia.tsx';
import { rankOf, type RankThreshold } from '../rank.ts';
import type { AgentColumn } from './AgentTable.tsx';
import { EquipmentPicker } from './EquipmentPicker.tsx';
import { ExplosivesPicker } from './ExplosivesPicker.tsx';
import type { ReportTarget } from './TurnReportView.tsx';

/** AVIEW, Tables of Agents: the name of an Agent, of which 25 characters show, opens their Agent details. */
const NAME_WIDTH = 206;
/** One of the twelve Attributes: "13.0", and its abbreviation with the sort arrow. */
const LEVEL_WIDTH = 45;

/** VIS, Tables: a column at another width than usual, in a table that has many beside it. */
export const atWidth = (width: number, column: AgentColumn): AgentColumn => ({ ...column, width });

/**
 * The name of an Agent, which opens their Agent details; with `symbol`, after the icon of their Standout Attribute,
 * whose place stays empty for an Agent without one.
 */
export function nameColumn(options: {
  readonly testId: string;
  readonly onOpen: (agent: string) => void;
  readonly symbol?: boolean;
}): AgentColumn {
  return {
    key: 'id',
    label: 'Agent',
    width: NAME_WIDTH,
    value: (agent) => agent.name,
    cell: (agent) => (
      <>
        {options.symbol === true ? <StandoutIcon agent={agent} /> : null}
        <button
          type="button"
          className="id-link"
          data-testid={`${options.testId}${agent.id}`}
          onClick={() => {
            options.onOpen(agent.id);
          }}
        >
          {agent.name}
        </button>
      </>
    ),
  };
}

/** GUI, Attributes, Standout Attribute: its icon, or as much empty room. */
function StandoutIcon(props: { agent: AgentView }) {
  const attribute = standoutAttribute(props.agent);
  return (
    <span className="standout-icon">
      {attribute === null ? null : <AttributeIcon attribute={attribute} />}
    </span>
  );
}

export const missionsColumn: AgentColumn = {
  key: 'missions',
  label: 'Missions',
  tooltip: 'Missions they took part in',
  width: 76,
  numeric: true,
  value: missionsOf,
  cell: (agent) => groupDigits(missionsOf(agent)),
};

/** GUI, Ranks: the `abbreviation` of the Rank and its Rank insignia; sorted by the Average level it is taken from. */
export const rankColumn = (ranks: readonly RankThreshold[]): AgentColumn => ({
  key: 'rank',
  label: 'Rank',
  width: 100,
  highestFirst: true,
  value: (agent) => agent.averageLevel,
  cell: (agent) => {
    const rank = rankOf(agent.averageLevel, ranks);
    return rank === null ? null : <RankText rank={rank} abbreviated />;
  },
});

export const averageLevelColumn: AgentColumn = {
  key: 'averageLevel',
  label: 'Level',
  tooltip: AVERAGE_LEVEL_NOTE,
  width: 56,
  numeric: true,
  value: (agent) => agent.averageLevel,
  cell: (agent) => <LevelFigure level={agent.averageLevel} />,
};

export const combatRatingColumn: AgentColumn = {
  key: 'combatRating',
  label: 'CR',
  tooltip: 'Combat rating',
  width: 54,
  numeric: true,
  value: (agent) => agent.combatRating ?? 0,
  cell: (agent) => groupDigits(agent.combatRating ?? 0),
};

export const healthColumn: AgentColumn = {
  key: 'health',
  label: 'Health',
  width: 66,
  numeric: true,
  value: (agent) => agent.healthHundredths,
  cell: (agent) => (
    <Health leftHundredths={agent.healthHundredths} mostHundredths={agent.mostHealthHundredths} />
  ),
};

export const exhaustionColumn = (levels: ExhaustionLevels, after?: ReactNode): AgentColumn => ({
  key: 'exhaustion',
  label: 'Exh.',
  tooltip: 'Exhaustion',
  width: 56,
  numeric: true,
  value: (agent) => agent.exhaustion,
  cell: (agent) => <Exhaustion value={agent.exhaustion} levels={levels} />,
  ...(after === undefined ? {} : { after }),
});

/**
 * GUI, Attributes: a column for each Attribute, in the order of the Attributes, under the name of its group; those of
 * the group that is `left`, where one is, are left out.
 */
export const attributeColumns = (left: string | null = null): AgentColumn[] =>
  ATTRIBUTE_GROUPS.filter((group) => group.name !== left).flatMap((group) =>
    group.attributes.map((attribute) => ({
      key: attribute,
      label: ATTRIBUTE_ABBREVIATIONS[attribute],
      tooltip: `${ATTRIBUTE_NAMES[attribute]}: ${ATTRIBUTE_NOTES[attribute]}`,
      width: LEVEL_WIDTH,
      numeric: true,
      group: group.name,
      value: (agent: AgentView) => agent.attributes[attribute],
      cell: (agent: AgentView) => (
        <LevelFigure level={agent.attributes[attribute]} averageLevel={agent.averageLevel} />
      ),
    })),
  );

/** AVIEW, Load: the weight an Agent carries and their Carrying capacity, in Warning above it. */
export const loadColumn: AgentColumn = {
  key: 'load',
  label: 'Load, kg',
  tooltip: LOAD_NOTE,
  width: 71,
  numeric: true,
  value: (agent) => agent.loadHundredths,
  cell: (agent) => <Load agent={agent} />,
};

/** AVIEW, Load: what an Agent carries against their Carrying capacity, in Warning above it. */
export function Load(props: { agent: AgentView }) {
  return (
    <span className={`figure${overloaded(props.agent) ? ' tone-warning' : ''}`}>{loadText(props.agent)}</span>
  );
}

/** What the pickers of a table equip its Agents from. */
export interface EquipmentSource {
  readonly state: CurrentLiveWorldStateView;
  readonly locked: string | null;
  /** MVIEW, Deploy table: the Agents it shows; the Items of all others count as available. */
  readonly shown?: readonly string[] | undefined;
}

/** AVIEW, Equip table: the Weapon or the Armor, whose cells open the Equipment picker. */
export const equipmentColumn = (kind: 'weapon' | 'armor', options: EquipmentSource): AgentColumn => ({
  key: kind,
  label: kind === 'weapon' ? 'Weapon' : 'Armor',
  // The Augmented laser rifle with the Ammo short icon; the Reinforced ballistic vest.
  width: kind === 'weapon' ? 180 : 177,
  highestFirst: true,
  value: (agent) => (kind === 'weapon' ? agent.weaponDamage : agent.armorPoints),
  cell: (agent) => (
    <EquipmentPicker
      agent={agent}
      kind={kind}
      state={options.state}
      locked={options.locked}
      shown={options.shown}
      testId={`${kind}-${agent.id}`}
    />
  ),
});

/** AVIEW, Equip table: how many of each Explosive an Agent carries, whose cells open the Explosives picker. */
export const explosivesColumn = (options: EquipmentSource): AgentColumn => ({
  key: 'explosives',
  label: 'Explosives',
  // One each of four kinds, the most that an Agent carries.
  width: 103,
  highestFirst: true,
  value: explosivesCarried,
  cell: (agent) => (
    <ExplosivesPicker
      agent={agent}
      state={options.state}
      locked={options.locked}
      shown={options.shown}
      testId={`explosives-${agent.id}`}
    />
  ),
});

/** AVIEW, Tables of Agents: the Assignment, whose cell opens the Assignment picker. */
export const assignmentColumn = (options: {
  readonly state: CurrentLiveWorldStateView;
  readonly retired: CurrentRetiredWorldStateView | null;
  readonly locked: string | null;
  readonly onShow: (target: ReportTarget) => void;
}): AgentColumn => ({
  key: 'assignment',
  label: 'Assignment',
  width: 160,
  value: (agent) => assignmentText(agent, options.state, options.retired),
  cell: (agent) => (
    <AssignmentCell
      agent={agent}
      state={options.state}
      retired={options.retired}
      onShow={options.onShow}
      picker={{ locked: options.locked }}
    />
  ),
});

/** AVIEW, Tables of Agents: the line above a table, of the Agent under the pointer, or `nobody` while there is none. */
export function agentLine(agent: AgentView | null, nobody: ReactNode): ReactNode {
  if (agent === null) {
    return <span className="muted">{nobody}</span>;
  }
  return (
    <>
      <strong>{agent.name}</strong>
      <span>{missionsText(agent)}</span>
      <span>
        Health <Health leftHundredths={agent.healthHundredths} mostHundredths={agent.mostHealthHundredths} />
      </span>
      <LevelLine person={agent} />
    </>
  );
}
