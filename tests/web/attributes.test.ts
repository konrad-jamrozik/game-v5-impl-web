/** GUI, Attributes, and VIS, Colours: how a level reads and which colour it has, and the Standout Attribute. */
import { describe, expect, it } from 'vite-plus/test';
import { allAt } from '../../src/engine/index.ts';
import { levelText, levelTone, standoutAttribute } from '../../src/web/attributes.ts';

describe('GUI: Attributes', () => {
  it('a level reads with one decimal place, rounded down', () => {
    expect([0, 300, 527, 599, 1000].map(levelText)).toEqual(['0.0', '3.0', '5.2', '5.9', '10.0']);
  });

  it('VIS, Colours: a level has the colour of its range, which begins at a whole level', () => {
    expect([0, 399, 400, 799, 800, 999, 1000].map(levelTone)).toEqual([
      'level-untrained',
      'level-untrained',
      'level-trained',
      'level-trained',
      'level-elite',
      'level-elite',
      'level-legend',
    ]);
  });

  it('the Standout Attribute is the highest, the first where several are, and at least a whole level above the Average level', () => {
    const standout = (levels: object, averageLevel: number) =>
      standoutAttribute({ attributes: { ...allAt(300), ...levels }, averageLevel });
    expect(standout({ stealth: 440, perception: 450 }, 320)).toBe('perception');
    expect(standout({ stealth: 450, perception: 450 }, 320)).toBe('stealth');
    expect(standout({ stealth: 420 }, 320)).toBe('stealth');
    expect(standout({ stealth: 419 }, 320)).toBeNull();
  });
});
