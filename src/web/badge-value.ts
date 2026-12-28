/**
 * AVIEW, Shade by: a badge has no text, so the Player chooses the one value of its Agent that it tells: by its colour in
 * the Agent grid and the Equip grid, and, MVIEW, Deploy grid, by its place and the bar at its left edge. Pure functions,
 * so that they are tested without a browser.
 */
import {
  ATTRIBUTES,
  ATTRIBUTE_ABBREVIATIONS,
  ATTRIBUTE_NAMES,
  type AgentView,
  type Attribute,
} from '../engine/index.ts';

export type BadgeValue = 'averageLevel' | 'combatRating' | 'exhaustion' | Attribute;

/** AVIEW, Shade by: what the Agent grid and the Equip grid can be coloured by. */
export const SHADE_VALUES: readonly BadgeValue[] = ['averageLevel', 'combatRating', ...ATTRIBUTES];
/** MVIEW, Deploy grid, Order by: what the Deploy grid can be ordered by. */
export const ORDER_VALUES: readonly BadgeValue[] = ['combatRating', 'exhaustion', ...ATTRIBUTES];

export function badgeValueName(value: BadgeValue): string {
  switch (value) {
    case 'averageLevel':
      return 'Average level';
    case 'combatRating':
      return 'Combat rating';
    case 'exhaustion':
      return 'Exhaustion';
    default:
      return ATTRIBUTE_NAMES[value];
  }
}

/** The header of the column that shows the value in the tables of Agents, e.g. "SHT". */
export function badgeValueLabel(value: BadgeValue): string {
  switch (value) {
    case 'averageLevel':
      return 'Level';
    case 'combatRating':
      return 'CR';
    case 'exhaustion':
      return 'Exh.';
    default:
      return ATTRIBUTE_ABBREVIATIONS[value];
  }
}

export type Valued = Pick<AgentView, 'averageLevel' | 'combatRating' | 'exhaustion' | 'attributes'>;

export function badgeValueOf(agent: Valued, value: BadgeValue): number {
  switch (value) {
    case 'averageLevel':
      return agent.averageLevel;
    case 'combatRating':
      return agent.combatRating ?? 0;
    case 'exhaustion':
      return agent.exhaustion;
    default:
      return agent.attributes[value];
  }
}

/** Whether a value is the better the lower it is, so that an order by it starts at the lowest. */
export const lowestIsBest = (value: BadgeValue): boolean => value === 'exhaustion';

/** AVIEW, Agent badges, Tint: the lowest and the highest value among the Agents that a grid shows. */
export interface ValueRange {
  readonly lowest: number;
  readonly highest: number;
}

/** The range of the values; 0 to 0 when there are none. */
export function rangeOf(values: readonly number[]): ValueRange {
  return values.length === 0
    ? { lowest: 0, highest: 0 }
    : { lowest: Math.min(...values), highest: Math.max(...values) };
}

/** AVIEW, Agent badges, Tint: how strong the tint is at its strongest. */
export const FULL_TINT_PERCENT = 82;

/**
 * AVIEW, Agent badges, Tint: the percent of Positive mixed into Raised, from 0 at the lowest value of the range up to 82
 * at its highest, in proportion in between; 82 when the range holds one value alone.
 */
export function tintPercent(value: number, range: ValueRange): number {
  const span = range.highest - range.lowest;
  const share = span <= 0 ? 1 : Math.max(0, Math.min(1, (value - range.lowest) / span));
  return Math.round(share * FULL_TINT_PERCENT * 10) / 10;
}
