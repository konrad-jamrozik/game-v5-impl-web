/**
 * CRVIEW, Groups: the rows of the table of the Combat rating viewer. It begins with a few groups of fights, each of which
 * opens into smaller ones, and these into their Rating pairs. Only what is open is ever counted. Nothing here reads a
 * browser.
 */
import { TIME_UNIT, type GdrCatalog } from '../../engine/index.ts';
import { byKey } from '../../simulators/by-key.ts';
import { countedIn, type Counted, type SeenFight } from '../../simulators/rating-duels/counting.ts';
import { groupsOf, type Dimension } from '../../simulators/rating-duels/dimensions.ts';
import { shareText } from '../autopilot-runs/run-lines.ts';
import { groupDigits } from '../format.ts';
import { momentText } from '../recordings/recording-lines.ts';
import { pairText, timesText } from './lines.ts';

/** What is counted of some fights, as a column of the table. */
interface CountedColumn {
  readonly key: string;
  readonly name: string;
  readonly help: string;
  readonly text: (counted: Counted) => string;
  /** By what the rows are put in order; nothing where it is not known. */
  readonly value: (counted: Counted) => number | null;
}

const shareOrNone = (share: number | null): string => (share === null ? '–' : shareText(share));

export const COUNTED_COLUMNS: readonly CountedColumn[] = [
  {
    key: 'won',
    name: 'Wins',
    help: 'How often the one wins whose wins are counted. A fight that nobody won counts as half a win',
    text: ({ won }) => shareText(won),
    value: ({ won }) => won,
  },
  {
    key: 'luck',
    name: '±',
    help: 'How far chance alone may move the wins, in 95 of 100 cases',
    text: ({ luck }) => String(Math.round(100 * luck)),
    value: ({ luck }) => luck,
  },
  {
    key: 'ratio',
    name: 'Combat rating',
    help: 'How many times as high the Combat rating of the one is as that of the other, in the middle of the Rating pairs',
    text: ({ ratio }) => timesText(ratio),
    value: ({ ratio }) => ratio,
  },
  {
    key: 'attacked',
    name: 'Attacks first',
    help: 'How often the one shot, struck, or threw before the other',
    text: ({ attackedFirst }) => shareOrNone(attackedFirst),
    value: ({ attackedFirst }) => attackedFirst,
  },
  {
    key: 'hits',
    name: 'Hits',
    help: 'How many of the shots of the one hit the other',
    text: ({ hit }) => shareOrNone(hit[0]),
    value: ({ hit }) => hit[0],
  },
  {
    key: 'hitsOfOther',
    name: 'Is hit',
    help: 'How many of the shots of the other hit the one',
    text: ({ hit }) => shareOrNone(hit[1]),
    value: ({ hit }) => hit[1],
  },
  {
    key: 'time',
    name: 'Time',
    help: 'How long a fight took on average',
    text: ({ time }) => momentText(TIME_UNIT * Math.round(time / TIME_UNIT)),
    value: ({ time }) => time,
  },
  {
    key: 'pairs',
    name: 'Pairs',
    help: 'How many Rating pairs there are',
    text: ({ pairs }) => groupDigits(pairs),
    value: ({ pairs }) => pairs,
  },
  {
    key: 'fights',
    name: 'Fights',
    help: 'How many Rating duels were fought',
    text: ({ fights }) => groupDigits(fights),
    value: ({ fights }) => fights,
  },
];

export interface SortedBy {
  /** The `key` of a column. */
  readonly key: string;
  readonly down: boolean;
}

/** A press on the head of a column: the most first, then the least first, then as the groups come by themselves. */
export const nextSort = (now: SortedBy | null, key: string): SortedBy | null =>
  now?.key !== key ? { key, down: true } : now.down ? { key, down: false } : null;

export interface GroupRow {
  /** Names it among all rows, and its groups with it, e.g. "higher-1/near". */
  readonly path: string;
  /** In how many groups it lies. */
  readonly depth: number;
  readonly name: string;
  readonly counted: Counted;
  /** The numbers of its Rating pairs. */
  readonly pairs: ReadonlySet<number>;
  /** Whether it opens, into smaller groups or into its Rating pairs. */
  readonly opens: boolean;
  /** The number of its only Rating pair, which a press chooses; null where it has several. */
  readonly pair: number | null;
  /** Whether the name of that Rating pair stands in this row, and not in one above or below it. */
  readonly isNamed: boolean;
}

/** The numbers of the Rating pairs of some fights. */
export const pairsOf = (fights: readonly SeenFight[]): ReadonlySet<number> =>
  new Set(fights.map(({ of }) => of.pair.n));

/** Whether the groups say by themselves which Rating pair a group is of, so that it needs no row of its own. */
function sayWhich(groups: readonly Dimension[]): boolean {
  const ids = new Set(groups.map(({ id }) => id));
  return ids.has('attribute') || (ids.has('item') && ids.has('otherItem'));
}

/** Everything that is known of a table so far, so that it is counted only once. */
export type KnownRows = Map<string, { readonly row: GroupRow; readonly fights: readonly SeenFight[] }[]>;

/** The rows within a group, as they come by themselves. */
function rowsWithin(
  path: string,
  depth: number,
  fights: readonly SeenFight[],
  groups: readonly Dimension[],
  gdrs: GdrCatalog,
  known: KnownRows,
): NonNullable<ReturnType<KnownRows['get']>> {
  const before = known.get(path);
  if (before !== undefined) {
    return before;
  }
  const group = groups[depth];
  const keyOf = ({ of }: SeenFight): number => 2 * of.pair.n + of.one;
  const parts =
    group === undefined
      ? [...byKey(fights, keyOf)].map(([key, own]) => {
          const { pair, one } = (own[0] as SeenFight).of;
          return { id: `pair-${key}`, name: pairText(pair, one, gdrs), own };
        })
      : groupsOf(fights, group).map(({ value: { id, name }, fights: own }) => ({ id, name, own }));
  const isOfOne = pairsOf(fights).size === 1;
  const isKnown = sayWhich(groups);
  const isLast = depth === groups.length - 1;
  const rows = parts.flatMap(({ id, name, own }) => {
    const counted = countedIn(own);
    const pairs = pairsOf(own);
    const [pair = null] = pairs.size === 1 ? pairs : [];
    return counted === null
      ? []
      : [
          {
            fights: own,
            row: {
              path: `${path}/${id}`,
              depth,
              name,
              counted,
              pairs,
              // A group that is known to be of one Rating pair would open into the same once more.
              opens:
                group !== undefined &&
                !(isLast && (isOfOne || isKnown) && new Set(own.map(keyOf)).size === 1),
              pair,
              isNamed: pair !== null && (group === undefined || (isKnown && !isOfOne)),
            },
          },
        ];
  });
  known.set(path, rows);
  return rows;
}

/** All rows that show, where the groups of `open` are open, by their paths. */
export function rowsShown(
  fights: readonly SeenFight[],
  groups: readonly Dimension[],
  open: ReadonlySet<string>,
  sorted: SortedBy | null,
  gdrs: GdrCatalog,
  known: KnownRows,
): readonly GroupRow[] {
  const column = COUNTED_COLUMNS.find(({ key }) => key === sorted?.key);
  const valueOf = ({ counted }: GroupRow): number =>
    column?.value(counted) ?? (sorted?.down === true ? -Infinity : Infinity);
  const shown = (path: string, depth: number, own: readonly SeenFight[]): readonly GroupRow[] => {
    const rows = rowsWithin(path, depth, own, groups, gdrs, known);
    const inOrder =
      column === undefined
        ? rows
        : [...rows].sort((a, b) => (sorted?.down === true ? -1 : 1) * (valueOf(a.row) - valueOf(b.row)) || 0);
    return inOrder.flatMap(({ row, fights: within }) => [
      row,
      ...(row.opens && open.has(row.path) ? shown(row.path, depth + 1, within) : []),
    ]);
  };
  return shown('', 0, fights);
}
