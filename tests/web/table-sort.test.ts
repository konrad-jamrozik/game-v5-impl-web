/** VIS, Tables: sorting a table by its column headers in up to four sort tiers. */
import { describe, expect, it } from 'vite-plus/test';
import { pressHeader, showsSortArrow, sortRows, type SortTier } from '../../src/web/table-sort.ts';

type Key = 'a' | 'b' | 'c' | 'd' | 'e';

describe('VIS: Tables, sort tiers', () => {
  it('makes a column in no tier the first tier, descending when it holds numbers and ascending otherwise', () => {
    expect(pressHeader<Key>([], 'a', true)).toEqual([{ key: 'a', desc: true }]);
    expect(pressHeader<Key>([{ key: 'a', desc: true }], 'b', false)).toEqual([
      { key: 'b', desc: false },
      { key: 'a', desc: true },
    ]);
  });

  it('drops a tier pushed past the fourth', () => {
    let tiers: SortTier<Key>[] = [];
    for (const key of ['a', 'b', 'c', 'd', 'e'] as const) {
      tiers = pressHeader(tiers, key, false);
    }
    expect(tiers.map((tier) => tier.key)).toEqual(['e', 'd', 'c', 'b']);
  });

  it('flips the direction of the first tier', () => {
    expect(
      pressHeader<Key>(
        [
          { key: 'a', desc: true },
          { key: 'b', desc: false },
        ],
        'a',
        true,
      ),
    ).toEqual([
      { key: 'a', desc: false },
      { key: 'b', desc: false },
    ]);
  });

  it('moves a lower tier to the first with the direction it had, and the tiers above it down one', () => {
    const tiers: SortTier<Key>[] = [
      { key: 'a', desc: false },
      { key: 'b', desc: true },
      { key: 'c', desc: true },
    ];
    expect(pressHeader(tiers, 'c', false)).toEqual([
      { key: 'c', desc: true },
      { key: 'a', desc: false },
      { key: 'b', desc: true },
    ]);
  });

  it('orders by the first tier, then the second, and keeps the default order for rows equal in every tier', () => {
    // E.g., sorting by Average level and then by Blocked by puts the empty ones first, ordered by Average level.
    const rows = [
      { id: 'agent-1', level: 500, reason: 'Already on Contracting' },
      { id: 'agent-2', level: 700, reason: '' },
      { id: 'agent-3', level: 600, reason: '' },
      { id: 'agent-10', level: 700, reason: '' },
    ];
    let tiers: SortTier<'level' | 'reason'>[] = [];
    tiers = pressHeader(tiers, 'level', true);
    tiers = pressHeader(tiers, 'reason', false);
    const sorted = sortRows(rows, tiers, (row, key) => row[key]);
    expect(sorted.map((row) => row.id)).toEqual(['agent-2', 'agent-10', 'agent-3', 'agent-1']);
  });

  it('shows the sort arrow on the column of the first tier only', () => {
    const tiers: SortTier<Key>[] = [
      { key: 'b', desc: true },
      { key: 'c', desc: false },
      { key: 'd', desc: false },
      { key: 'e', desc: false },
    ];
    expect((['a', 'b', 'c', 'd', 'e'] as const).map((key) => showsSortArrow(tiers, key))).toEqual([
      false,
      true,
      false,
      false,
      false,
    ]);
    expect(showsSortArrow([], 'a')).toBe(false);
  });
});
