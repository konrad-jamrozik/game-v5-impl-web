/** Tests of ODDS, How the odds are told, and of how a share of won Combats is: what stands on the screen for a number. */
import { describe, expect, it } from 'vite-plus/test';
import { toldOdds } from '../../src/web/odds/told.ts';
import { wonPercent } from '../../src/web/won-share.ts';

describe('ODDS: How the odds are told', () => {
  it.each([
    [0, 'Hopeless', 'under 5%'],
    [0.03, 'Almost hopeless', 'about 5%'],
    [0.5, 'Reckless', 'about 50%'],
    // The label follows the number as it is told, so that 82% and 78% are told alike.
    [0.78, 'Somewhat risky', 'about 80%'],
    [0.82, 'Somewhat risky', 'about 80%'],
    [0.86, 'Good', 'about 85%'],
    [0.96, 'Excellent', 'about 95%'],
    [1, 'Excellent', 'over 95%'],
  ])('are at %f "%s, %s"', (odds, label, number) => {
    expect(toldOdds(odds)).toMatchObject({ label, number });
  });

  it('get a better label only with better odds, and use every label', () => {
    const labels = Array.from({ length: 101 }, (_, percent) => toldOdds(percent / 100).label);
    const each = labels.filter((label, at) => label !== labels[at - 1]);
    expect(each).toHaveLength(13);
    expect(new Set(each).size).toBe(each.length);
  });
});

it('VIS: a share of Combats Won is 0% or 100% only where none of them is Won, or all are', () => {
  expect([0, 1, 199, 200].map((won) => wonPercent(won, 200))).toEqual([0, 1, 99, 100]);
});
