/** TRVIEW, New levels: who reached which whole levels in the Turn that a Turn report covers. */
import { describe, expect, it } from 'vite-plus/test';
import { ATTRIBUTES, type GrowthRecord } from '../../src/engine/index.ts';
import { newLevels, reachedText } from '../../src/web/new-levels.ts';

type Reached = GrowthRecord['reached'];

const everyAttributeAt = (level: number): Reached =>
  Object.fromEntries(ATTRIBUTES.map((attribute) => [attribute, level]));

const grown = (agent: string, reached: Reached): GrowthRecord => ({
  agent,
  points: 200,
  averageLevel: 400,
  reached,
});

describe('TRVIEW: New levels', () => {
  it('names one level for all twelve Attributes, and otherwise each Attribute that reached one, in their order', () => {
    expect(reachedText(everyAttributeAt(4))).toBe('Level 4');
    expect(reachedText({ stealth: 5, strength: 4 })).toBe('STR 4, STL 5');
    expect(reachedText({ ...everyAttributeAt(4), toughness: 5 })).toMatch(/^TGH 5, STR 4, .*, RFX 4$/);
    expect(reachedText({})).toBeNull();
  });

  it('joins the Agents who reached the same levels, by a Mission or by Training, with the highest level first', () => {
    const trained = { gained: true, exhaustionAfter: 6 };
    expect(
      newLevels({
        missions: [
          { growth: [grown('agent-1', everyAttributeAt(4)), grown('agent-2', {})] },
          { growth: [grown('agent-3', everyAttributeAt(5)), grown('agent-4', everyAttributeAt(4))] },
        ],
        training: [
          { ...grown('agent-5', everyAttributeAt(4)), ...trained },
          { ...grown('agent-6', { speed: 7 }), ...trained },
        ],
      }),
    ).toEqual([
      { text: 'SPD 7', agents: ['agent-6'] },
      { text: 'Level 5', agents: ['agent-3'] },
      { text: 'Level 4', agents: ['agent-1', 'agent-4', 'agent-5'] },
    ]);
  });
});
