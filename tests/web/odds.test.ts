/** Tests of QCOMBAT, How exact they are and How they are told: what is said of the Odds of a Mission. */
import { describe, expect, it } from 'vite-plus/test';
import { ODDS_COMBATS } from '../../src/engine/index.ts';
import { toldOdds } from '../../src/web/odds/told.ts';

const told = (won: number) =>
  toldOdds({ fought: ODDS_COMBATS, outcomes: { Won: won, Retreated: ODDS_COMBATS - won, Wiped: 0 } });

describe('QCOMBAT: What is said of the Odds of a Mission', () => {
  it('is certain only of a team that won all of its Quick combats or none', () => {
    expect([0, 1, ODDS_COMBATS - 1, ODDS_COMBATS].map((won) => told(won).percent)).toEqual([0, 1, 99, 100]);
  });

  it('holds the range in which the real odds most likely lie, widest in the middle', () => {
    const ranges = Array.from({ length: ODDS_COMBATS + 1 }, (_, won) => told(won));
    for (const { percent, least, most } of ranges) {
      expect(least).toBeLessThanOrEqual(percent);
      expect(most).toBeGreaterThanOrEqual(percent);
      expect(least).toBeGreaterThanOrEqual(0);
      expect(most).toBeLessThanOrEqual(100);
    }
    // The examples of the specification: about 9 of 100 at odds of 90%, and about 11 at 50%.
    const apart = (won: number) => told(won).percent - told(won).least;
    expect(apart(0.9 * ODDS_COMBATS)).toBeCloseTo(9, -1);
    expect(told(0.87 * ODDS_COMBATS)).toMatchObject({ label: 'Good', percent: 87, least: 78, most: 96 });
    expect(told(0.5 * ODDS_COMBATS)).toMatchObject({ label: 'Reckless', percent: 50, least: 39, most: 61 });
  });
});
