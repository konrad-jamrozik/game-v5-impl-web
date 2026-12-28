/**
 * AVIEW, Agent grid and Equip grid; MVIEW, Deploy grid: what the three grids of badges share, i.e. the bars of a badge,
 * the controls that order a group, the select of the value that the badges tell, the line that tells of the Agent under
 * the pointer, and the switch between table and grid.
 */
import type { ReactNode } from 'react';
import {
  ATTRIBUTE_GROUPS,
  type AgentView,
  type Attribute,
  type CurrentLiveWorldStateView,
  type CurrentRetiredWorldStateView,
} from '../../engine/index.ts';
import { missionsText } from '../agent-figures.ts';
import { exhaustionBar, LAYOUTS, LAYOUT_SETTING, type AgentsViewLayout } from '../agent-grid.ts';
import { assignmentText } from '../assignment.ts';
import { badgeValueName, type BadgeValue } from '../badge-value.ts';
import { exhaustionTone, type ExhaustionLevels } from '../condition-scale.ts';
import { Exhaustion, Health } from '../condition.tsx';
import { explosivesCarried } from '../explosives.ts';
import { groupDigits } from '../format.ts';
import { itemNamesIn } from '../item-names.ts';
import { LevelFigure, LevelLine } from '../level-figure.tsx';
import { setSetting } from '../store.ts';
import { Load } from './agent-columns.tsx';
import { ExplosivesText } from './ExplosivesPicker.tsx';

/** VIS, Agent condition: the colour of an exhaustion value, as the class of its tone names it. */
const TONE_COLOURS: Readonly<Record<string, string>> = {
  'tone-bad': 'var(--danger)',
  'tone-accent': 'var(--accent-text)',
  'tone-warning': 'var(--warning)',
  '': 'var(--text)',
};

/**
 * AVIEW, Agent badges, and MVIEW, Deploy grid: the exhaustion bar along the bottom edge of a badge, its length the
 * exhaustion as a share of 100 in the colour of its Agent condition, and a second layer above 100.
 */
export function ExhaustionBar(props: { exhaustion: number; levels: ExhaustionLevels }) {
  const bar = exhaustionBar(props.exhaustion);
  const colour = TONE_COLOURS[exhaustionTone(props.exhaustion, props.levels).tone] ?? 'var(--text)';
  return (
    <>
      <BottomBar percent={bar.first} colour={colour} />
      {bar.second > 0 ? (
        <span className="agent-badge-bar agent-badge-bar-over" style={{ width: `${bar.second}%` }} />
      ) : null}
    </>
  );
}

/** The bar along the bottom edge of a badge, over its track. */
export function BottomBar(props: { percent: number; colour: string }) {
  return (
    <>
      <span className="agent-badge-track" />
      <span className="agent-badge-bar" style={{ width: `${props.percent}%`, background: props.colour }} />
    </>
  );
}

/**
 * AVIEW, Assignment groups: the arrow after the label of a sort control's order, ▼, or ▲ when reversed. It always takes
 * its place, hidden on the other orders, so that the buttons keep one width.
 */
export function OrderArrow(props: { on: boolean; reversed: boolean }) {
  return (
    <span className={props.on ? 'sort-arrow' : 'sort-arrow sort-arrow-off'} aria-hidden="true">
      {props.on && props.reversed ? '▲' : '▼'}
    </span>
  );
}

/**
 * AVIEW, Assignment groups: the Hold button, the last of a sort control, marked by the no-sort icon of three level bars:
 * pressed, it holds the order the Player last chose, so that no badge moves; pressed again, it orders again.
 */
export function HoldButton(props: { held: boolean; testId: string; onPress: () => void }) {
  return (
    <button
      type="button"
      className={props.held ? 'chip chip-on sort-hold' : 'chip sort-hold'}
      aria-pressed={props.held}
      aria-label="Hold the order"
      title={
        props.held
          ? 'The order is held; press to order again'
          : 'Hold the order, so that no badge moves when Agents change'
      }
      data-testid={props.testId}
      data-sound="select"
      onClick={props.onPress}
    >
      <svg viewBox="0 0 10 10" aria-hidden="true">
        <path d="M1 2.5h8M1 5h8M1 7.5h8" stroke="currentColor" strokeWidth={1.4} />
      </svg>
    </button>
  );
}

/** AVIEW, Shade by, and MVIEW, Deploy grid, Order by: the select of the one value that the badges tell. */
export function ValueSelect(props: {
  label: string;
  tooltip: string;
  value: BadgeValue;
  options: readonly BadgeValue[];
  testId: string;
  onChange: (value: BadgeValue) => void;
}) {
  const inGroups = new Set<BadgeValue>(ATTRIBUTE_GROUPS.flatMap((group) => group.attributes));
  const option = (value: BadgeValue) => (
    <option key={value} value={value}>
      {badgeValueName(value)}
    </option>
  );
  return (
    <label className="inline badge-value" title={props.tooltip}>
      <span>{props.label}</span>
      <select
        data-testid={props.testId}
        value={props.value}
        onChange={(event) => {
          props.onChange(event.target.value as BadgeValue);
          // The keys of the Campaign screen work again at once.
          event.target.blur();
        }}
      >
        {props.options.filter((value) => !inGroups.has(value)).map(option)}
        {ATTRIBUTE_GROUPS.map((group) => (
          <optgroup key={group.name} label={group.name}>
            {props.options
              .filter((value) => (group.attributes as readonly BadgeValue[]).includes(value as Attribute))
              .map(option)}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

/**
 * AVIEW, Agent grid, Line: what a badge leaves out about its Agent, in two rows: who they are and what they carry, and
 * under it the levels of all twelve Attributes.
 */
export function AgentLines(props: {
  agent: AgentView;
  levels: ExhaustionLevels;
  state: CurrentLiveWorldStateView;
  retired: CurrentRetiredWorldStateView | null;
}) {
  const { agent } = props;
  return (
    <span className="agent-lines">
      <span className="agent-lines-row">
        <strong>{agent.name}</strong>
        <span>{missionsText(agent)}</span>
        <span>
          Level <LevelFigure level={agent.averageLevel} />
        </span>
        <span>
          CR <span className="figure">{groupDigits(agent.combatRating ?? 0)}</span>
        </span>
        <span>
          Health{' '}
          <Health leftHundredths={agent.healthHundredths} mostHundredths={agent.mostHealthHundredths} />
        </span>
        <span>
          Exh. <Exhaustion value={agent.exhaustion} levels={props.levels} />
        </span>
        <span>
          Load, kg <Load agent={agent} />
        </span>
        <span>
          {agent.weaponName} <span className="figure">{groupDigits(agent.weaponDamage)}</span>
          {agent.ammoShort ? <span className="tone-warning"> · Ammo short</span> : null}
        </span>
        <span>
          {agent.armorName} <span className="figure">{groupDigits(agent.armorPoints)}</span>
        </span>
        {explosivesCarried(agent) === 0 ? null : (
          <ExplosivesText agent={agent} nameOf={itemNamesIn(props.state.agency.equipment)} />
        )}
        <span>{assignmentText(agent, props.state, props.retired)}</span>
      </span>
      <span className="agent-lines-row">
        <LevelLine person={agent} />
      </span>
    </span>
  );
}

/** AVIEW, Agent grid: the frame of the line over a grid, with the select of the value at its right end. */
export function GridLine(props: { testId: string; children: ReactNode; select: ReactNode }) {
  return (
    <div className="agent-grid-line">
      <span className="agent-grid-line-text" data-testid={props.testId}>
        {props.children}
      </span>
      {props.select}
    </div>
  );
}

/**
 * AVIEW, Agent grid: the Table and Grid switch, which sets the Global configuration setting Agents View layout; the
 * Agents View, the Equip table and grid, and the Deploy table and grid show it in their title rows.
 */
export function LayoutSwitch(props: {
  layout: AgentsViewLayout;
  /** The tooltip of Grid, naming what the grid shows. */
  gridTooltip: string;
  /** Two small chips one above the other, for a crowded title row. */
  stacked?: boolean;
  onChange?: (layout: AgentsViewLayout) => void;
}) {
  return (
    <div
      className={`chips agents-row-filters agents-layout-switch control-backdrop${props.stacked === true ? ' layout-switch-stacked' : ''}`}
      role="group"
      aria-label="Layout"
    >
      {LAYOUTS.map((which) => (
        <button
          key={which}
          type="button"
          className={props.layout === which ? 'chip chip-on' : 'chip'}
          aria-pressed={props.layout === which}
          data-testid={`layout-${which.toLowerCase()}`}
          data-sound="select"
          title={which === 'Grid' ? props.gridTooltip : 'Show the Agents in a table'}
          onClick={() => {
            props.onChange?.(which);
            void setSetting(LAYOUT_SETTING, which);
          }}
        >
          {which}
        </button>
      ))}
    </div>
  );
}
