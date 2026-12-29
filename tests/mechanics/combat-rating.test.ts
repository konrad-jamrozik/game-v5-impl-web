/** Tests of COMBAT, Combat rating, and of MISSION, Ground factor. */
import { describe, expect, it } from 'vite-plus/test';
import {
  exactRatingOf,
  ratingOfPerson,
  ratingOfSide,
  ratingRulesOf,
  type RatedPerson,
} from '../../src/engine/mechanics/combat/combat-rating.ts';
import { allAt } from '../../src/engine/mechanics/tactical-combat/attributes.ts';
import { archetypeEnemiesCombatRating } from '../../src/engine/mechanics/missions/missions.ts';
import { ATTRIBUTES, bootstrapGdrCatalog, type Attribute } from '../../src/gdr/index.ts';

const gdrs = bootstrapGdrCatalog();
const [weapon] = gdrs.weapons.values();
const [explosive] = gdrs.explosives;
if (weapon === undefined || explosive === undefined) {
  throw new Error('The Game build has no Weapon or no Explosive.');
}

/** Fixture values: a Weapon that counts for one and a half, an Explosive, and Attributes that all count differently. */
const RULES = ratingRulesOf({
  combatRatingParameters: {
    type: 'CombatRatingParameters',
    id: 'fixture',
    baseRating: 100,
    baseLevel: 500,
    baseHealth: 50,
    levelGrowth: Object.fromEntries(ATTRIBUTES.map((attribute, place) => [attribute, 101 + place])) as Record<
      Attribute,
      number
    >,
    exhaustionFreePoints: 70,
    exhaustionSpan: 30,
  },
  weapons: new Map([
    ['plain', { ...weapon, id: 'plain', ratingFactor: 100 }],
    ['better', { ...weapon, id: 'better', ratingFactor: 150 }],
  ]),
  explosives: [{ ...explosive, id: 'bomb', ratingFactor: 120 }],
});

/** A rested person at both bases, with the plain Weapon and without Explosives. */
const PERSON: RatedPerson = {
  attributes: allAt(500),
  healthHundredths: 5000,
  armorPoints: 0,
  exactExhaustionHundredths: 0,
  weapon: 'plain',
  explosives: {},
};
const rating = (changes: Partial<RatedPerson>): number => exactRatingOf({ ...PERSON, ...changes }, RULES);

describe('COMBAT: Combat rating', () => {
  it('is base_rating for a rested person at both bases, whose Weapon has the factor 1', () => {
    expect(rating({})).toBeCloseTo(100, 9);
  });

  it('is multiplied by the level_growth of each Attribute for each further level, and divided for each lower one', () => {
    ATTRIBUTES.forEach((attribute, place) => {
      const at = (level: number) => rating({ attributes: { ...allAt(500), [attribute]: level } });
      expect(at(600), attribute).toBeCloseTo(101 + place, 9);
      expect(at(300), attribute).toBeCloseTo(100 / ((101 + place) / 100) ** 2, 9);
    });
  });

  it('is multiplied by the rating_factor of the Weapon and by that of every Explosive carried', () => {
    expect(rating({ weapon: 'better' })).toBeCloseTo(150, 9);
    expect(rating({ explosives: { bomb: 2 } })).toBeCloseTo(144, 9);
  });

  it('grows with the square root of the Health and the armor left, which count alike', () => {
    expect(rating({ healthHundredths: 1250 })).toBeCloseTo(50, 9);
    expect(rating({ armorPoints: 150 })).toBeCloseTo(200, 9);
    expect(rating({ healthHundredths: 2000, armorPoints: 30 })).toBeCloseTo(100, 9);
  });

  it('is whole up to exhaustion_free_points, and falls to 0 over exhaustion_span', () => {
    expect(rating({ exactExhaustionHundredths: 7000 })).toBeCloseTo(100, 9);
    expect(rating({ exactExhaustionHundredths: 8500 })).toBeCloseTo(50, 9);
    expect(rating({ exactExhaustionHundredths: 12_000 })).toBe(0);
  });

  it('of a side is the sum of the whole ones of its members', () => {
    const better = { ...PERSON, weapon: 'better' };
    const hurt = { ...PERSON, healthHundredths: 2500 };
    expect(ratingOfPerson(hurt, RULES)).toBe(71);
    expect(ratingOfSide([PERSON, better, hurt], RULES)).toBe(100 + 150 + 71);
    expect(ratingOfSide([], RULES)).toBe(0);
  });
});

describe('MISSION: Ground factor', () => {
  it('multiplies the Combat rating of the Enemies of a Mission site', () => {
    const [archetype] = gdrs.missionSiteArchetypes;
    if (archetype === undefined) {
      throw new Error('The Game build has no MissionSiteArchetype.');
    }
    const on = (groundFactor: number) => archetypeEnemiesCombatRating({ ...archetype, groundFactor }, gdrs);
    expect(on(250)).toBe(Math.round(2.5 * on(100)));
  });
});
