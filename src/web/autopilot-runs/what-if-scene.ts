/**
 * ASIM, Comparison: how the Combats of a What-if are laid out in its plots. In the plot of a measure each Combat is a dot
 * at its value: the Tactical combats pile up above the axis and the Quick combats below it, so that both are read off
 * the same scale. In the grid of the Agents each Combat is a column, and the harder it was on the Agents, the further to
 * the right it stands among those of its kind. Nothing here reads a browser.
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
import { COMBAT_KINDS, type CombatEnd, type CombatKind } from '../../simulators/runs/run.ts';
import { combatCalled, type WhatIfCombat } from '../../simulators/runs/what-if.ts';

/* The plot of a measure */

/** How wide a dot is, and how far apart the centres of two dots are that do not touch. */
export const DOT = 8;
const PITCH = 10;
/** How tall the band is that the axis takes between the two kinds. */
export const AXIS_BAND = 22;
/** Into how many cells the scale of a share is divided. */
const SHARE_CELLS = 40;

interface Dot {
  readonly called: string;
  readonly x: number;
  readonly y: number;
}

/** The dots of one kind of Combat, and how their values lie. */
interface DotGroup {
  readonly kind: CombatKind;
  readonly dots: readonly Dot[];
  readonly spread: Spread;
  /** Where the median and the two ends of the middle half lie. */
  readonly median: number;
  readonly half: readonly [from: number, to: number];
}

interface MeasureScene {
  readonly groups: readonly DotGroup[];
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

/** Lays out the plot of a measure at a width; each kind has at most `room` pixels of height for its dots. */
export function measureScene(input: {
  readonly measure: Measure;
  readonly combats: readonly WhatIfCombat[];
  readonly asked: CombatEnd;
  readonly roundTime: number;
  readonly width: number;
  readonly room: number;
}): MeasureScene {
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

  const piles = COMBAT_KINDS.map((kind) => {
    const pile = new Map<number, string[]>();
    const own = combats.filter((combat) => combat.kind === kind);
    for (const combat of own) {
      const at = cellOf(valueOf(combat.end));
      pile.set(at, [...(pile.get(at) ?? []), combatCalled(combat)]);
    }
    return { kind, pile, spread: spreadOf(own.map(({ end }) => valueOf(end))) };
  });
  const rowsOf = (kind: CombatKind): number =>
    Math.max(
      0,
      ...[...(piles.find((each) => each.kind === kind)?.pile.values() ?? [])].map(({ length }) =>
        Math.ceil(length / across),
      ),
    );
  // Both kinds are piled up alike, so that a pile twice as tall has twice as many Combats.
  const rows = Math.max(rowsOf('tactical'), rowsOf('quick'), 1);
  const pitch = Math.min(PITCH, (room - DOT) / Math.max(1, rows - 1));
  const heightOf = (kind: CombatKind): number => {
    const own = rowsOf(kind);
    return own === 0 ? 0 : (own - 1) * pitch + DOT + 2;
  };
  const axis = heightOf('tactical');
  const groups = piles.flatMap(({ kind, pile, spread }): DotGroup[] => {
    if (spread === null) {
      return [];
    }
    const up = kind === 'tactical';
    return [
      {
        kind,
        spread,
        median: xOf(spread.median),
        half: [xOf(spread.lowerQuarter), xOf(spread.upperQuarter)],
        dots: [...pile].flatMap(([at, called]) =>
          called.map((each, place) => {
            const row = Math.floor(place / across);
            const inRow = Math.min(across, called.length - row * across);
            const from = (at + 0.5) * cell - ((inRow - 1) * PITCH) / 2;
            const away = row * pitch + DOT / 2 + 1;
            return {
              called: each,
              x: from + (place % across) * PITCH,
              y: up ? axis - away : axis + AXIS_BAND + away,
            };
          }),
        ),
      },
    ];
  });
  return {
    groups,
    ticks: measure.isShare
      ? [0, 0.25, 0.5, 0.75, 1].map((value) => ({ x: xOf(value), value }))
      : tickValues(most, width).map((value) => ({ x: xOf(value), value })),
    asked: xOf(valueOf(asked)),
    axis,
    height: axis + AXIS_BAND + heightOf('quick'),
  };
}

/* The grid of the Agents */

interface GridRow {
  /** The place of the Agent in the Tactical setup seed. */
  readonly agent: number;
  readonly name: string;
  readonly fates: Readonly<Record<CombatKind, AgentFate | null>>;
}

export interface AgentGrid {
  /** The Combats from left to right: the Tactical combats, then the Quick combats. */
  readonly columns: readonly WhatIfCombat[];
  /** The Agents from the one who lost most of their Health to the one who lost least. */
  readonly rows: readonly GridRow[];
}

/** How hard a Combat was on the Agents. */
const hardness = ({ agents }: CombatEnd): number => agents.length - ableOf(agents) + healthLostOf(agents);

export function agentGrid(combats: readonly WhatIfCombat[], names: readonly string[]): AgentGrid {
  const columns = COMBAT_KINDS.flatMap((kind) =>
    combats
      .filter((combat) => combat.kind === kind)
      .map((combat) => ({ combat, hard: hardness(combat.end) }))
      .sort((a, b) => a.hard - b.hard || a.combat.n - b.combat.n)
      .map(({ combat }) => combat),
  );
  const endsOf = (kind: CombatKind): CombatEnd[] =>
    combats.filter((combat) => combat.kind === kind).map(({ end }) => end);
  const ends = { tactical: endsOf('tactical'), quick: endsOf('quick') };
  const lost = ({ tactical, quick }: GridRow['fates']): number =>
    ((tactical?.healthLost ?? 0) * (tactical?.n ?? 0) + (quick?.healthLost ?? 0) * (quick?.n ?? 0)) /
    Math.max(1, (tactical?.n ?? 0) + (quick?.n ?? 0));
  const rows = names
    .map((name, agent): GridRow => ({
      agent,
      name,
      fates: { tactical: fateOf(ends.tactical, agent), quick: fateOf(ends.quick, agent) },
    }))
    .sort((a, b) => lost(b.fates) - lost(a.fates) || a.agent - b.agent);
  return { columns, rows };
}
