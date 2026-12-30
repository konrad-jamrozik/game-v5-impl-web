/** Tests of ODDS, How the Odds model works: what the odds of a team do as it gets stronger, whatever its numbers are. */
import { describe, expect, it } from 'vite-plus/test';
import { gdrsOfVariant } from '../../src/engine/index.ts';
import type { RatedPerson } from '../../src/engine/mechanics/combat/combat-rating.ts';
import {
  oddsOfStrength,
  oddsOfTeam,
  oddsRulesOf,
  oddsStrengthOf,
  strengthForOdds,
} from '../../src/engine/mechanics/missions/mission-odds.ts';
import { personOf, type AlikeAgent } from '../../src/simulators/teams.ts';
import { ok } from '../helpers/engine.ts';
import { expectDefective } from '../helpers/game.ts';

const GAME = ok(gdrsOfVariant(null));
const RULES = oddsRulesOf(GAME);
const RECRUIT: AlikeAgent = {
  level: 300,
  weapon: GAME.combatParameters.fallbackWeapon,
  armor: GAME.equipment.fallbackArmor,
  explosives: {},
  exhaustion: 90,
};
const person = (changes: Partial<AlikeAgent> = {}, armorPoints = 0): RatedPerson => ({
  ...personOf({ ...RECRUIT, ...changes }, GAME),
  armorPoints,
});

describe('ODDS: the odds of a team', () => {
  const team = Array.from({ length: 6 }, () => person({ level: 500, weapon: 'rifle', exhaustion: 0 }));

  it('rise with every Agent who joins it, however weak they are', () => {
    for (const { id } of GAME.missionSiteArchetypes) {
      const odds = oddsOfTeam(id, team, RULES);
      expect(oddsOfTeam(id, [...team, person()], RULES), id).toBeGreaterThan(odds);
      expect(odds).toBeGreaterThan(0);
      expect(odds).toBeLessThan(1);
    }
    expect(oddsOfTeam('raid_hq', [], RULES)).toBe(0);
  });

  it('never fall with a better Agent', () => {
    const worse = oddsStrengthOf(person(), RULES);
    const [explosive] = Object.keys(GAME.oddsModel.explosives);
    const better: readonly RatedPerson[] = [
      person({ level: 400 }),
      person({}, 40),
      person({ exhaustion: 0 }),
      person({ explosives: { [explosive as string]: 1 } }),
      person({ explosives: { [explosive as string]: 3 } }),
    ];
    for (const agent of better) {
      expect(oddsStrengthOf(agent, RULES)).toBeGreaterThanOrEqual(worse);
    }
  });

  it('are those for which a strength was asked', () => {
    for (const odds of [0.1, 0.5, 0.8, 0.95]) {
      expect(oddsOfStrength('raid_hq', strengthForOdds('raid_hq', odds, RULES), RULES)).toBeCloseTo(odds, 10);
    }
    // Nobody has to be strong to have no odds at all, and nobody is strong enough to win for certain.
    expect(strengthForOdds('raid_hq', 0, RULES)).toBe(0);
    expect(strengthForOdds('raid_hq', 1, RULES)).toBe(Infinity);
  });
});

describe('ODDS: OddsModel', () => {
  it('has numbers for every Mission site, and for every Weapon and Explosive that an Agent can have', () => {
    const without = (property: string) =>
      expectDefective((raw) => {
        const { $entries: entries } = raw.get('odds_model')[property];
        entries.pop();
      });
    ['weapons', 'explosives', 'mission_sites'].forEach(without);
    expectDefective((raw) => {
      const { $entries: sites } = raw.get('odds_model')['mission_sites'];
      sites.push(['nowhere', sites[0][1]]);
    });
  });

  it('never makes an Agent weaker for something good', () => {
    expectDefective((raw) => (raw.get('odds_model')['level'] = { $decimal: '0.9' }));
    expectDefective((raw) => (raw.get('odds_model')['exhaustion'] = { $decimal: '1.1' }));
    expectDefective((raw) => {
      const { $entries: explosives } = raw.get('odds_model')['explosives'];
      explosives[0][1]['first'] = { $decimal: '-0.1' };
    });
  });

  it('never makes an Agent weaker for a Weapon than for having none', () => {
    const { fallbackWeapon } = GAME.combatParameters;
    expectDefective((raw) => {
      const { $entries: weapons } = raw.get('odds_model')['weapons'];
      weapons.find(([id]: [string]) => id === fallbackWeapon)[1] = 9;
    });
  });
});
