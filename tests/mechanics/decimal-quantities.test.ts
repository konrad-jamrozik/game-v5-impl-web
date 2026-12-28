/**
 * Tests, from the former Acceptance examples, of NUMBERS, Decimal quantities, and of the rules that hold the Health an
 * Agent has lost and their Exact exhaustion as Decimal quantities: AGENT, ECON, and GUI, Decimal quantities shown.
 */
import { describe, expect, it } from 'vite-plus/test';
import { exhaustionOf, isFitForWork, workCapacity } from '../../src/engine/mechanics/agents/agents.ts';
import {
  fromHundredths,
  percentOf,
  ratio,
  roundDownToHundredths,
  roundUp,
  roundUpToHundredths,
} from '../../src/kernel/index.ts';
import { decimalText, progressGain, progressPoints, wholeText } from '../../src/web/format.ts';
import { catalogWith, expectDefective, gdrs } from '../helpers/game.ts';

describe('NUMBERS: Decimal quantities', () => {
  it('Rounding to hundredths', () => {
    const xs = [ratio(2, 3), fromHundredths(13299).div(100), ratio(6, 10), 2, ratio(-5, 1000)];
    expect(xs.map(roundDownToHundredths)).toEqual([66, 132, 60, 200, -1]);
    expect(xs.map(roundUpToHundredths)).toEqual([67, 133, 60, 200, 0]);
    // 2.2 percent of 31 is 0.682: 0.69 rounded up and 0.68 rounded down; 2 percent of 30 is exactly 0.60.
    expect(roundUpToHundredths(percentOf(fromHundredths(220), 31))).toBe(69);
    expect(roundDownToHundredths(percentOf(fromHundredths(220), 31))).toBe(68);
    expect(roundUpToHundredths(percentOf(2, 30))).toBe(60);
  });

  it('Exact sums and the shown rate equals the applied rate', () => {
    let total = 0;
    for (let i = 0; i < 49; i += 1) {
      total += 60;
    }
    expect(fromHundredths(total).lt(30)).toBe(true);
    expect(fromHundredths(total + 60).eq(30)).toBe(true);
    // A rate of round up to hundredths(2 / 3) = 0.67, added in three Turns, adds 2.01.
    expect(roundUpToHundredths(ratio(2, 3)) * 3).toBe(201);
    // A Decimal quantity of 3.40 read through round up( … ) is 4, and one of 3.00 is 3.
    expect([roundUp(fromHundredths(340)), roundUp(fromHundredths(300))]).toEqual([4, 3]);
  });
});

describe('AGENT: Decimal quantities', () => {
  it('Exact exhaustion and Health lost just above a threshold', () => {
    // Fixture values of the example: 30 free points of exhaustion, 1% of the Work capacity for each point above them,
    // and work started with exhaustion of at most 30.
    const example = {
      ...gdrs.agentParameters,
      exhaustionFreePoints: 30,
      exhaustionPenaltyPct: 1,
      exhaustionWorkStartMax: 30,
    };
    const values = (exhaustion: number, healthLost: number) => ({
      exactExhaustionHundredths: Math.round(exhaustion * 100),
      healthLostHundredths: Math.round(healthLost * 100),
    });
    // Exact exhaustion 30.40 is exhaustion 31.
    expect(exhaustionOf(values(30.4, 0))).toBe(31);
    expect(workCapacity(exhaustionOf(values(30.4, 0)), example)).toBe(99);
    expect(isFitForWork(values(30, 0), example)).toBe(true);
    expect(isFitForWork(values(30.4, 0), example)).toBe(false);
    expect(isFitForWork(values(30, 0.01), example)).toBe(false);
  });
});

describe('ECON: Decimal increments', () => {
  it('GDR validation', () => {
    expectDefective((raw) => (raw.get('training_cap')['increment'] = { $decimal: '0.5' }));
    // Attribute points are whole numbers.
    expectDefective((raw) => (raw.get('training_gain')['increment'] = { $decimal: '0.5' }));
    expectDefective((raw) => (raw.get('health_recovery')['increment'] = { $decimal: '0.125' }));
    // A decimal increment is accepted where the effect allows it, and held in hundredths.
    for (const id of ['health_recovery', 'exhaustion_recovery']) {
      const catalog = catalogWith((raw) => (raw.get(id)['increment'] = { $decimal: '0.25' }));
      expect(catalog.upgrades.find((u) => u.id === id)!.incrementHundredths).toBe(25);
    }
  });
});

describe('GUI: Decimal quantities shown', () => {
  it('shows a Decimal quantity as a whole number by default, rounded down so it never reads as a threshold reached', () => {
    // E.g. damage dealt of 101.90 reads 101, Health of 29.40 and of 29.99 read 29, and that of 30 reads 30.
    expect([10190, 2940, 2999, 3000, 0].map(wholeText)).toEqual(['101', '29', '29', '30', '0']);
    expect(progressPoints(702)).toBe('7');
  });

  it('shows Investigation progress gains, Upgrade effects, and Agent details with two decimals, never rounded', () => {
    expect([2940, 10110, 100, 220, 702, 3000].map(decimalText)).toEqual([
      '29.40',
      '101.10',
      '1.00',
      '2.20',
      '7.02',
      '30.00',
    ]);
    // A gain below one progress point shows, rather than reading "+0".
    expect([progressGain(104), progressGain(60)]).toEqual(['1.04', '0.60']);
  });
});
