/** Tests of MISSION, Loss scaling: Loss severity and the scaled Consequences of a Lost Response Mission. */
import { describe, expect, it } from 'vite-plus/test';
import {
  lossSeverity,
  scaleLossConsequences,
  type ConsequenceAmounts,
} from '../../src/engine/mechanics/missions/missions.ts';
import { ratio, Rational } from '../../src/kernel/index.ts';

const LEVEL_4_LOSS: ConsequenceAmounts = {
  money: 0,
  fundingChange: -50,
  panicIncreaseHundredths: 1000,
  panicReductionHundredths: 0,
  eliminateTargetFaction: false,
  defeat: false,
};

describe('MISSION, Loss severity', () => {
  const enemy = (level: number, healthLeft: number, ableToFight: boolean) => ({
    level: 100 * level,
    healthHundredths: 1000 * healthLeft * level,
    mostHealthHundredths: 1000 * level,
    ableToFight,
  });

  it('is the levels of the Enemies Able to fight, each times the share of their Health left, over the levels of all', () => {
    // Of 10 levels, 6 are dead, 2 are Incapacitated, unhurt, and 2 are Able to fight with 60% of their Health: 1.2.
    const severity = lossSeverity([enemy(6, 0, false), enemy(2, 1, false), enemy(2, 0.6, true)]);
    expect(severity.eq(ratio(12, 100))).toBe(true);
  });

  it('is 1 when every Enemy ends Able to fight and unhurt', () => {
    expect(lossSeverity([enemy(2, 1, true), enemy(5, 1, true)]).eq(Rational.ONE)).toBe(true);
  });
});

describe('MISSION, Loss scaling', () => {
  it('rounds the funding change down and the Panic increase up to tenths', () => {
    expect(scaleLossConsequences(LEVEL_4_LOSS, ratio(35, 100))).toMatchObject({
      fundingChange: -18,
      panicIncreaseHundredths: 350,
    });
    expect(scaleLossConsequences(LEVEL_4_LOSS, ratio(12, 100))).toMatchObject({
      fundingChange: -6,
      panicIncreaseHundredths: 120,
    });
    // 10 × 0.123 = 1.23 rounds up to 1.3.
    expect(scaleLossConsequences(LEVEL_4_LOSS, ratio(123, 1000)).panicIncreaseHundredths).toBe(130);
  });

  it('leaves a defeat Effect unscaled and full Consequences unchanged at a Loss severity of 1', () => {
    expect(scaleLossConsequences({ ...LEVEL_4_LOSS, defeat: true }, ratio(1, 10)).defeat).toBe(true);
    expect(scaleLossConsequences(LEVEL_4_LOSS, Rational.ONE)).toEqual(LEVEL_4_LOSS);
  });
});
