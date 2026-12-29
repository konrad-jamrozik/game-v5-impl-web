/**
 * Tests of BALANCE, Balance targets and Limit cases: when one is met, what counts of many Campaigns, and with how few
 * Missions Won a Campaign can still be won. Made-up results serve, since no Balancing run is played for a test.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  farthestOff,
  leastWonOf,
  middleAfter,
  shareOf,
  verdictOf,
  type Verdict,
} from '../../scripts/targets.ts';

describe('BALANCE: a Balance target', () => {
  it.each<readonly [Verdict, number, number]>([
    ['met', 190, 200],
    ['missed', 120, 200],
    ['open', 11, 12],
    ['open', 9, 12],
  ])('is %s with %s of %s where at least 80%% are wanted', (verdict, won, all) => {
    expect(verdictOf({ least: 80 }, shareOf(won, all)!)).toBe(verdict);
  });

  it('is not missed by the worst of many numbers where chance explains it, as it would be by that number alone', () => {
    const off = { gap: 18, luck: 10 };
    const right = Array.from({ length: 44 }, () => ({ gap: 0, luck: 10 }));
    expect(verdictOf({ most: 5 }, farthestOff([off])!)).toBe('missed');
    expect(verdictOf({ most: 5 }, farthestOff([off, ...right])!)).toBe('open');
  });

  it('counts the Campaign in the middle, and one that ended earlier with how it stood at its end', () => {
    const campaigns = [
      [10, 20, 30],
      [10, 90],
      [0, 0, 0],
    ].map((panic) => ({
      overTime: new Map([['panic', Float64Array.from(panic)]]),
    }));
    expect(middleAfter(campaigns, 'panic', 3)?.value).toBe(30);
    expect(middleAfter(campaigns, 'panic', 2)?.value).toBe(20);
  });
});

it('BALANCE, Limit cases: a Campaign can still be won with a share of the Missions with which 1 of 10 are', () => {
  const cases = [
    { won: 100, campaigns: 40, victories: 40 },
    { won: 70, campaigns: 40, victories: 4 },
    { won: 60, campaigns: 40, victories: 3 },
  ];
  expect(leastWonOf(cases)?.value).toBe(70);
  expect(leastWonOf(cases.slice(2))?.value).toBe(Infinity);
});
