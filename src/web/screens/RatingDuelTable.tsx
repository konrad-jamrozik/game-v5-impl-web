/**
 * CRVIEW, Groups: the table of the Combat rating viewer. It begins with a few groups of fights; pressing one opens it into
 * smaller ones, and these into their Rating pairs, each of which is chosen by a press.
 */
import { useMemo, useState } from 'react';
import type { GdrCatalog } from '../../engine/index.ts';
import { countedIn, type Counted, type SeenFight } from '../../simulators/rating-duels/counting.ts';
import { nameOfPair } from '../../simulators/rating-duels/rating-pairs.ts';
import type { AskedOf } from '../rating-duels/options.ts';
import {
  COUNTED_COLUMNS,
  nextSort,
  pairsOf,
  rowsShown,
  type GroupRow,
  type KnownRows,
  type SortedBy,
} from '../rating-duels/rows.ts';
import { wonStyle } from './RatingDuelPlots.tsx';

const Counts = ({ counted }: { counted: Counted }) =>
  COUNTED_COLUMNS.map(({ key, text }) => (
    <td key={key} className="num" style={key === 'won' ? wonStyle(counted.won) : undefined}>
      {text(counted)}
    </td>
  ));

export function RatingDuelTable({
  run,
  asked: { groups },
  fights,
  gdrs,
  chosen,
  onPair,
  onMarked,
}: {
  /** The identifier of the run. */
  run: string;
  asked: AskedOf;
  fights: readonly SeenFight[];
  gdrs: GdrCatalog;
  chosen: number | null;
  onPair: (pair: number) => void;
  /** Hears the Rating pairs of the row that is pointed at, and null once none is. */
  onMarked: (pairs: ReadonlySet<number> | null) => void;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [sorted, setSorted] = useState<SortedBy | null>(null);
  // What was counted once is counted once more only for other fights or other groups.
  const known = useMemo((): KnownRows => new Map(), [fights, groups, gdrs]);
  const all = useMemo(() => countedIn(fights), [fights]);
  const rows = useMemo(
    () => rowsShown(fights, groups, open, sorted, gdrs, known),
    [fights, groups, open, sorted, gdrs, known],
  );
  const only = useMemo(() => pairsOf(fights), [fights]);
  const press = ({ path, pair, opens }: GroupRow) => {
    if (pair !== null) {
      onPair(pair);
    }
    if (!opens) {
      return;
    }
    const next = new Set(open);
    if (!next.delete(path)) {
      next.add(path);
    }
    setOpen(next);
  };
  return (
    <div className="auto-combats crv-table">
      <table
        data-testid="crv-table"
        onPointerLeave={() => {
          onMarked(null);
        }}
      >
        <colgroup>
          <col />
          {COUNTED_COLUMNS.map(({ key }) => (
            <col key={key} className={`crv-col-${key}`} />
          ))}
          <col className="crv-col-name" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">{groups.map(({ name }) => name).join(', ') || 'Rating pair'}</th>
            {COUNTED_COLUMNS.map(({ key, name, help }) => {
              const isBy = sorted?.key === key;
              return (
                <th
                  key={key}
                  scope="col"
                  className="num"
                  aria-sort={isBy ? (sorted.down ? 'descending' : 'ascending') : 'none'}
                >
                  <button
                    type="button"
                    className="auto-recorded-by"
                    title={help}
                    data-testid={`crv-by-${key}`}
                    data-sound="select"
                    onClick={() => {
                      setSorted(nextSort(sorted, key));
                    }}
                  >
                    {name}
                    {isBy ? (sorted.down ? ' ▼' : ' ▲') : ''}
                  </button>
                </th>
              );
            })}
            <th scope="col" title="By this name you tell somebody which Rating pair you mean">
              Name
            </th>
          </tr>
        </thead>
        <tbody>
          {all === null ? null : (
            <tr className="crv-all" data-testid="crv-all">
              <th scope="row">All</th>
              <Counts counted={all} />
              <td className="crv-name">{only.size === 1 ? nameOfPair(run, [...only][0] ?? 0) : null}</td>
            </tr>
          )}
          {rows.map((row) => {
            const { path, depth, name, counted, opens, pair, pairs, isNamed } = row;
            const isChosen = isNamed && pair === chosen;
            const isOpen = opens && open.has(path);
            return (
              <tr
                key={path}
                className={[
                  'auto-row',
                  ...(isChosen ? ['auto-row-selected'] : []),
                  ...(!isChosen && !isOpen && chosen !== null && pairs.has(chosen) ? ['crv-has-chosen'] : []),
                ].join(' ')}
                {...(opens ? { 'aria-expanded': isOpen } : { 'aria-selected': isChosen })}
                data-testid={`crv-row-${path.slice(1)}`}
                onPointerEnter={() => {
                  onMarked(pairs);
                }}
                onClick={() => {
                  press(row);
                }}
              >
                <th scope="row" title={name} style={{ paddingLeft: 6 + 16 * depth }}>
                  <span className="crv-opens">{opens ? (isOpen ? '▾' : '▸') : ''}</span>
                  {name}
                </th>
                <Counts counted={counted} />
                <td className="crv-name">{isNamed && pair !== null ? nameOfPair(run, pair) : null}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
