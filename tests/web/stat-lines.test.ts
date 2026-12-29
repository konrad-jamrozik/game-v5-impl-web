/**
 * AVIEW, Agent details, Stats, and COMPV, Articles about an Attribute: the number that each Stat reads, by the Fixture
 * values of the Tactical combat tests.
 */
import { describe, expect, it } from 'vite-plus/test';
import { ATTRIBUTES, type Attributes } from '../../src/engine/index.ts';
import { attributeStatsOf } from '../../src/engine/mechanics/tactical-combat/attribute-stats.ts';
import { tacticalRulesOf } from '../../src/engine/mechanics/tactical-combat/tactical-state.ts';
import { statLines } from '../../src/web/stat-lines.ts';
import { AI, DETECTION, PARAMETERS, STRAIN } from '../helpers/tactical-combat.ts';

/** Another level for each Attribute, so that no Stat reads the level of an Attribute that is not its own. */
const LEVELS: Attributes = {
  toughness: 400,
  strength: 650,
  speed: 700,
  endurance: 900,
  shootingAccuracy: 800,
  throwingAccuracy: 300,
  meleeSkill: 720,
  stealth: 850,
  perception: 625,
  composure: 200,
  willpower: 1100,
  reflexes: 1000,
};

describe('AVIEW: Stats', () => {
  it('each reads the number that the level of its Attribute comes to, in whole units, rounded down', () => {
    // An Explosive lands off by up to 0.1 Tiles for each Tile that it is thrown.
    const rules = tacticalRulesOf({ ...PARAMETERS, throwScatter: 10 });
    const stats = attributeStatsOf({ rules, strain: STRAIN, detection: DETECTION, ai: AI }, LEVELS);
    const read = ATTRIBUTES.map((attribute) => [
      attribute,
      ...statLines(attribute, stats).map(({ value }) => value),
    ]);
    expect(read).toEqual([
      // 10 points of Health for each level.
      ['toughness', '40'],
      // 5 kg for each level, and 10 Tiles with 1 more for each level.
      ['strength', '32.5', '16.5'],
      // 0.05 + 0.04 × 7 Tiles for each Time Unit, and 1.82 times that by Sprint steps, i.e. 0.6006.
      ['speed', '0.33', '0.6'],
      // 10 points for each level, and 0.05 points for each level in each Time Unit.
      ['endurance', '90', '0.45'],
      // A Level factor of 5 / 8.
      ['shootingAccuracy', '62.5%'],
      // A Level factor of 1 + 2 × 0.2, of 0.1.
      ['throwingAccuracy', '14%'],
      // 1.2 to the power of 2 × 2.2 is 2.2305, against 1, i.e. 0.6904.
      ['meleeSkill', '69%'],
      // 20 Tiles less 2 for each level above 5, and 5 Tiles less 0.5 for each.
      ['stealth', '13', '3.2'],
      // 20 Tiles and 2 more for each level above 5, 25 Tiles and 1 more for each whole level, and 3 Tiles and 2 more for
      // each level.
      ['perception', '22.5', '31', '15.5'],
      // 5 points for each level.
      ['composure', '10'],
      // 10 points for each level.
      ['willpower', '110'],
      // A Level factor of 5 / 10, of 20 Ticks.
      ['reflexes', '10', '50%'],
    ]);
  });
});
