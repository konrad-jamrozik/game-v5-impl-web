/** AVIEW, Shade by: the one value of its Agent that a badge tells, and how strong the tint for it is. */
import { describe, expect, it } from 'vite-plus/test';
import { allAt } from '../../src/engine/index.ts';
import { badgeValueOf, rangeOf, tintPercent, type Valued } from '../../src/web/badge-value.ts';

const agent: Valued = {
  averageLevel: 318,
  combatRating: 251,
  exhaustion: 12,
  attributes: { ...allAt(300), stealth: 540 },
};

describe('AVIEW: Shade by', () => {
  it('a badge tells the value of its Agent that is chosen, and 0 for who has no Combat rating, i.e. a dead Agent', () => {
    expect(
      (['averageLevel', 'combatRating', 'exhaustion', 'stealth'] as const).map((value) =>
        badgeValueOf(agent, value),
      ),
    ).toEqual([318, 251, 12, 540]);
    expect(badgeValueOf({ ...agent, combatRating: null }, 'combatRating')).toBe(0);
  });

  it('the tint grows in proportion from none at the lowest value of the Agents shown to the strongest at the highest', () => {
    const range = rangeOf([400, 300, 500]);
    expect([300, 350, 400, 500].map((value) => tintPercent(value, range))).toEqual([0, 20.5, 41, 82]);
  });

  it('the tint is the strongest where every Agent shown has the same value', () => {
    expect(tintPercent(300, rangeOf([300, 300]))).toBe(82);
  });
});
