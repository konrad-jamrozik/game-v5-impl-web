/** Tests of NUMBERS, Exact evaluation, for a division that is carried out in whole numbers where they are exact. */
import { describe, expect, it } from 'vite-plus/test';
import { floorDivSafe } from '../../src/kernel/index.ts';
import { exhaustionOf } from '../../src/engine/mechanics/agents/agents.ts';

describe('NUMBERS: a quotient of whole numbers, rounded down', () => {
  it('is exact, and gives way to Rational outside the safe-integer range', () => {
    expect(floorDivSafe(7, 2)).toBe(3);
    expect(floorDivSafe(-7, 2)).toBe(-4);
    expect(floorDivSafe(7, -2)).toBe(-4);
    expect(floorDivSafe(2 ** 52 + 1, 3)).toBe(Number((2n ** 52n + 1n) / 3n));
    expect(floorDivSafe(2 ** 53, 3)).toBeNull();
  });

  it('rounds Exact exhaustion up to a whole number', () => {
    expect(exhaustionOf({ exactExhaustionHundredths: 101 })).toBe(2);
    expect(exhaustionOf({ exactExhaustionHundredths: 100 })).toBe(1);
    expect(exhaustionOf({ exactExhaustionHundredths: 0 })).toBe(0);
  });
});
