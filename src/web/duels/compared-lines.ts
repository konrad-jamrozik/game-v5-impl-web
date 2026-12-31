/**
 * OSIM, Compared Stats: one line for each Stat, with its canonical name, what it counts, the Attribute that it comes from,
 * whether less of it is better, and its value for each of the two as a number and in words. The lines follow the order
 * of the twelve Attributes. Pure presentation; no gameplay rule.
 */
import type { Attribute } from '../../engine/index.ts';
import type { ComparedOf, ComparedStats, DuelSide } from '../../simulators/duels/duels.ts';
import { groupDigits } from '../format.ts';

interface ComparedLine {
  /** The canonical name of the Stat. */
  readonly name: string;
  /** What the value counts, or what it is a share of. */
  readonly unit: string;
  readonly attribute: Attribute;
  readonly lessIsBetter: boolean;
  /** The value of each, by which its bar reaches out; null where they have none, e.g. no Hit chance without a Snap shot. */
  readonly values: Readonly<Record<DuelSide, number | null>>;
  readonly texts: Readonly<Record<DuelSide, string>>;
}

/** A number rounded down to as many decimal places as given, without zeros at its end. */
const downTo = (value: number, places: number): string => {
  const factor = 10 ** places;
  return groupDigits(Math.floor(value * factor + 1e-6) / factor);
};

/** A line before its values: how it reads the Stat of one of the two, in plain numbers, and how it writes one. */
interface LineOf {
  readonly name: string;
  readonly unit: (distance: number) => string;
  readonly attribute: Attribute;
  readonly lessIsBetter?: boolean;
  readonly of: (compared: ComparedOf) => number | null;
  /** In words; a percent sign where it is a share. */
  readonly text: (value: number) => string;
}

const points = (value: number): string => downTo(value, 1);
const share = (value: number): string => `${downTo(value, 1)}%`;

const LINES: readonly LineOf[] = [
  {
    name: 'Health',
    unit: () => 'points left',
    attribute: 'toughness',
    of: ({ stats }) => stats.health / 100,
    text: points,
  },
  {
    name: 'Carrying capacity',
    unit: () => 'kg',
    attribute: 'strength',
    of: ({ strain }) => strain.carryingCapacityHundredths / 100,
    text: points,
  },
  {
    name: 'Throw range',
    unit: () => 'Tiles',
    attribute: 'strength',
    of: ({ stats }) => stats.throwRange / 100,
    text: points,
  },
  {
    name: 'Standard pace',
    unit: () => 'Tiles per Time Unit, with what they carry',
    attribute: 'speed',
    of: ({ stats, strain }) => (stats.standardPace * strain.paceLeft) / 100,
    text: (value) => downTo(value, 3),
  },
  {
    name: 'Energy capacity',
    unit: () => 'points',
    attribute: 'endurance',
    of: ({ strain }) => strain.energyCapacityHundredths / 100,
    text: points,
  },
  {
    name: 'Energy recovery',
    unit: () => 'points per Time Unit, with their exhaustion',
    attribute: 'endurance',
    of: ({ strain }) => strain.energyRecoveryHundredths / 100,
    text: (value) => downTo(value, 2),
  },
  {
    name: 'Hit chance',
    unit: (distance) => `of Snap shots at the other, ${groupDigits(distance)} Tiles away`,
    attribute: 'shootingAccuracy',
    of: ({ hitChance }) => (hitChance === null ? null : hitChance / 10),
    text: share,
  },
  {
    name: 'Throw scatter',
    unit: () => 'of the distance',
    attribute: 'throwingAccuracy',
    lessIsBetter: true,
    of: ({ stats }) => stats.throwScatter,
    text: share,
  },
  {
    name: 'Strike chance',
    unit: () => 'against the other',
    attribute: 'meleeSkill',
    of: ({ stats }) => stats.strikeChance / 10,
    text: share,
  },
  {
    name: 'Noticing distance',
    unit: () => 'Tiles, at which the other notices them',
    attribute: 'stealth',
    lessIsBetter: true,
    of: ({ stats }) => stats.noticedFrom / 100,
    text: points,
  },
  {
    name: 'Noise',
    unit: () => 'Tiles, from which the other hears their steps',
    attribute: 'stealth',
    lessIsBetter: true,
    of: ({ stats }) => stats.heardFrom / 100,
    text: points,
  },
  {
    name: 'Noticing distance',
    unit: () => 'Tiles, at which they notice the other',
    attribute: 'perception',
    of: ({ stats }) => stats.noticesFrom / 100,
    text: points,
  },
  {
    name: 'Sight range',
    unit: () => 'Tiles',
    attribute: 'perception',
    of: ({ stats }) => stats.sightRange,
    text: (value) => groupDigits(value),
  },
  {
    name: 'Ducking threshold',
    unit: () => 'points of Composure damage',
    attribute: 'composure',
    of: ({ strain }) => strain.duckingThresholdHundredths / 100,
    text: points,
  },
  {
    name: 'Nerve threshold',
    unit: () => 'points of Morale damage',
    attribute: 'willpower',
    of: ({ strain }) => strain.nerveThresholdHundredths / 100,
    text: points,
  },
  {
    name: 'Morale damage',
    unit: () => 'points, from their exhaustion',
    attribute: 'willpower',
    lessIsBetter: true,
    of: ({ strain }) => strain.moraleDamageHundredths / 100,
    text: points,
  },
  {
    name: 'Reaction time',
    unit: () => 'Ticks',
    attribute: 'reflexes',
    lessIsBetter: true,
    of: ({ stats }) => stats.reactionTime,
    text: (value) => groupDigits(value),
  },
  {
    name: 'Handling time',
    unit: () => "of the Weapon's times",
    attribute: 'reflexes',
    lessIsBetter: true,
    of: ({ stats }) => stats.handlingTime * 100,
    text: share,
  },
];

/** OSIM, Compared Stats: the lines of the two at the Duel distance. */
export function comparedLines(compared: ComparedStats, distance: number): readonly ComparedLine[] {
  return LINES.map((line) => {
    const first = line.of(compared.first);
    const second = line.of(compared.second);
    const text = (value: number | null): string => (value === null ? 'none' : line.text(value));
    return {
      name: line.name,
      unit: line.unit(distance),
      attribute: line.attribute,
      lessIsBetter: line.lessIsBetter === true,
      values: { first, second },
      texts: { first: text(first), second: text(second) },
    };
  });
}

/** OSIM, Compared Stats: how far the bar of a value reaches, as a share of its half of the line, from 0 to 1. */
export function barShare(line: ComparedLine, side: DuelSide): number {
  const value = line.values[side];
  const most = Math.max(line.values.first ?? 0, line.values.second ?? 0);
  return value === null || most <= 0 ? 0 : Math.max(0, Math.min(1, value / most));
}

/** OSIM, Compared Stats: which of the two is better in a line; null where they are alike or either has none. */
export function betterOf(line: ComparedLine): DuelSide | null {
  const { first, second } = line.values;
  if (first === null || second === null || line.texts.first === line.texts.second) {
    return null;
  }
  return first > second !== line.lessIsBetter ? 'first' : 'second';
}
