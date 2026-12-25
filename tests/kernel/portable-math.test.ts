/**
 * Test of DETERM, Scope of the guarantee: the functions that every machine rounds alike give what those of `Math` give
 * here, but for the last digits. That the engine uses no others is checked in `tests/architecture.test.ts`.
 */
import { describe, expect, it } from 'vite-plus/test';
import { asin, atan, atan2, cos, exp, exp2, hypot, log2, pow, sin, tan } from '../../src/kernel/index.ts';

describe('DETERM: functions that every machine rounds alike', () => {
  it('gives what Math gives, but for the last digits', () => {
    const wrong: string[] = [];
    const compare = (what: string, got: number, right: number): void => {
      if (got !== right && !(Math.abs(got - right) <= 1e-14 * Math.abs(right))) {
        wrong.push(`${what}: ${got} for ${right}`);
      }
    };
    for (let k = -1000; k <= 1000; k += 1) {
      const x = k * 0.0071 + 0.0003;
      const y = ((k * 37) % 101) * 0.13 - 5.2;
      compare(`sin ${x}`, sin(x), Math.sin(x));
      compare(`cos ${x}`, cos(x), Math.cos(x));
      compare(`tan ${x}`, tan(x), Math.tan(x));
      compare(`atan ${x}`, atan(x), Math.atan(x));
      compare(`atan2 ${y} ${x}`, atan2(y, x), Math.atan2(y, x));
      compare(`asin ${k / 1000}`, asin(k / 1000), Math.asin(k / 1000));
      compare(`exp ${x}`, exp(x), Math.exp(x));
      compare(`exp2 ${x}`, exp2(x), 2 ** x);
      compare(`log2 ${Math.abs(x)}`, log2(Math.abs(x)), Math.log2(Math.abs(x)));
      compare(`pow ${Math.abs(x)} ${y}`, pow(Math.abs(x), y), Math.abs(x) ** y);
      compare(`hypot ${x} ${y} ${k}`, hypot(x, y, k), Math.hypot(x, y, k));
    }
    // The directions along the axes, where a quotient has no value, and the ends of the ranges.
    for (const [y, x] of [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0],
      [0, 0],
    ] as const) {
      compare(`atan2 ${y} ${x}`, atan2(y, x), Math.atan2(y, x));
    }
    compare('exp -800', exp(-800), 0);
    compare('exp2 10', exp2(10), 1024);
    compare('log2 1024', log2(1024), 10);
    compare('log2 0', log2(0), -Infinity);
    compare('pow 0 2', pow(0, 2), 0);
    compare('pow 0 0', pow(0, 0), 1);
    expect(wrong).toEqual([]);
  });
});
