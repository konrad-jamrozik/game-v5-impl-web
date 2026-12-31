/**
 * ASIM, Comparison: how the Combats of a What-if are laid out in its plots. In the plot of a measure each Combat is a dot
 * at its value, and those with the same value pile up over the axis. In the grid of the Agents each Combat is a column, and
 * the harder it was on the Agents, the further to the right it stands. Nothing here reads a browser.
 */
import {
  ableOf,
  fateOf,
  healthLostOf,
  spreadOf,
  type AgentFate,
  type Measure,
  type Spread,
} from '../../simulators/runs/comparing.ts';
import type { CombatEnd } from '../../simulators/runs/run.ts';
import { combatCalled, type WhatIfCombat } from '../../simulators/runs/what-if.ts';

/* The plot of a measure */

/** How wide a dot is, and how far apart the centres of two dots are that do not touch. */
export const DOT = 8;
const PITCH = 10;
/** How tall the band is that the axis takes under the dots. */
export const AXIS_BAND = 22;
/** Into how many cells the scale of a share is divided. */
const SHARE_CELLS = 40;

interface Dot {
  readonly called: string;
  readonly x: number;
  readonly y: number;
}

interface MeasureScene {
  readonly dots: readonly Dot[];
  /** How the values of the Combats lie. */
  readonly spread: Spread;
  /** Where the median and the two ends of the middle half lie. */
  readonly median: number;
  readonly half: readonly [from: number, to: number];
  readonly ticks: readonly { readonly x: number; readonly value: number }[];
  /** Where the Combat of the run lies. */
  readonly asked: number;
  /** The top of the band of the axis. */
  readonly axis: number;
  readonly height: number;
}

/** The highest value on the scale of a measure: a whole side for a count of it, all for a share, and what came about else. */
function mostOf({ id, isShare }: Measure, ends: readonly CombatEnd[], values: readonly number[]): number {
  const [first] = ends;
  if (isShare) {
    return 1;
  }
  if (id === 'agentsOut' || id === 'agentsDead') {
    return first?.agents.length ?? 1;
  }
  return id === 'enemiesAble' ? (first?.enemies.length ?? 1) : Math.max(1, ...values);
}

/** The whole numbers that are labelled on a scale up to `most`, so far apart that no two labels touch. */
function tickValues(most: number, width: number): readonly number[] {
  const step = [1, 2, 5, 10, 20, 25, 50].find((each) => (each / (most + 1)) * width >= 34) ?? 100;
  return Array.from({ length: Math.floor(most / step) + 1 }, (_, place) => place * step);
}

/** Lays out the plot of a measure at a width, with at most `room` pixels of height for its dots; null without a Combat. */
export function measureScene(input: {
  readonly measure: Measure;
  readonly combats: readonly WhatIfCombat[];
  readonly asked: CombatEnd;
  readonly roundTime: number;
  readonly width: number;
  readonly room: number;
}): MeasureScene | null {
  const { measure, combats, asked, roundTime, width, room } = input;
  const valueOf = (end: CombatEnd): number => measure.of(end, roundTime);
  const ends = [asked, ...combats.map(({ end }) => end)];
  const most = mostOf(measure, ends, ends.map(valueOf));
  const cells = measure.isShare ? SHARE_CELLS : most + 1;
  const cell = width / cells;
  const cellOf = (value: number): number =>
    measure.isShare ? Math.min(cells - 1, Math.floor(value * cells)) : Math.round(value);
  /** Where a value lies on the scale: a share where it is, and a count in the middle of its cell. */
  const xOf = (value: number): number => (measure.isShare ? value * width : (value + 0.5) * cell);
  const across = Math.max(1, Math.floor(cell / PITCH));

  const spread = spreadOf(combats.map(({ end }) => valueOf(end)));
  if (spread === null) {
    return null;
  }
  const pile = new Map<number, string[]>();
  for (const combat of combats) {
    const at = cellOf(valueOf(combat.end));
    pile.set(at, [...(pile.get(at) ?? []), combatCalled(combat)]);
  }
  const rows = Math.max(...[...pile.values()].map(({ length }) => Math.ceil(length / across)));
  const pitch = Math.min(PITCH, (room - DOT) / Math.max(1, rows - 1));
  const axis = (rows - 1) * pitch + DOT + 2;
  return {
    spread,
    median: xOf(spread.median),
    half: [xOf(spread.lowerQuarter), xOf(spread.upperQuarter)],
    dots: [...pile].flatMap(([at, called]) =>
      called.map((each, place) => {
        const row = Math.floor(place / across);
        const inRow = Math.min(across, called.length - row * across);
        const from = (at + 0.5) * cell - ((inRow - 1) * PITCH) / 2;
        return {
          called: each,
          x: from + (place % across) * PITCH,
          y: axis - (row * pitch + DOT / 2 + 1),
        };
      }),
    ),
    ticks: measure.isShare
      ? [0, 0.25, 0.5, 0.75, 1].map((value) => ({ x: xOf(value), value }))
      : tickValues(most, width).map((value) => ({ x: xOf(value), value })),
    asked: xOf(valueOf(asked)),
    axis,
    height: axis + AXIS_BAND,
  };
}

/* The grid of the Agents */

interface GridRow {
  /** The place of the Agent in the Tactical setup seed. */
  readonly agent: number;
  readonly name: string;
  readonly fate: AgentFate | null;
}

export interface AgentGrid {
  /** The Combats from left to right. */
  readonly columns: readonly WhatIfCombat[];
  /** The Agents from the one who lost most of their Health to the one who lost least. */
  readonly rows: readonly GridRow[];
}

/** How hard a Combat was on the Agents. */
const hardness = ({ agents }: CombatEnd): number => agents.length - ableOf(agents) + healthLostOf(agents);

export function agentGrid(combats: readonly WhatIfCombat[], names: readonly string[]): AgentGrid {
  const columns = combats
    .map((combat) => ({ combat, hard: hardness(combat.end) }))
    .sort((a, b) => a.hard - b.hard || a.combat.n - b.combat.n)
    .map(({ combat }) => combat);
  const ends = combats.map(({ end }) => end);
  const rows = names
    .map((name, agent): GridRow => ({ agent, name, fate: fateOf(ends, agent) }))
    .sort((a, b) => (b.fate?.healthLost ?? 0) - (a.fate?.healthLost ?? 0) || a.agent - b.agent);
  return { columns, rows };
}
