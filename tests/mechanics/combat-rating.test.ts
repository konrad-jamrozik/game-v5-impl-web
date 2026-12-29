/** Tests of COMBAT, Combat rating, and of MISSION, Ground factor. */
import { describe, expect, it } from 'vite-plus/test';
import {
  exactRatingOf,
  ratingOfArmor,
  ratingOfPerson,
  ratingOfSide,
  ratingRulesOf,
  type RatedPerson,
  type RatingRulesGdrs,
} from '../../src/engine/mechanics/combat/combat-rating.ts';
import { allAt } from '../../src/engine/mechanics/tactical-combat/attributes.ts';
import { archetypeEnemiesCombatRating } from '../../src/engine/mechanics/missions/missions.ts';
import { ATTRIBUTES, bootstrapGdrCatalog, type Attribute, type RatingForm } from '../../src/gdr/index.ts';

const gdrs = bootstrapGdrCatalog();
const [weapon] = gdrs.weapons.values();
const [explosive] = gdrs.explosives;
if (weapon === undefined || explosive === undefined) {
  throw new Error('The Game build has no Weapon or no Explosive.');
}

/** Fixture values: a Weapon that counts for one and a half, an Explosive, and Attributes that all count differently. */
const GDRS: RatingRulesGdrs = {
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
    levelForm: 'multiply',
    itemForm: 'multiply',
    exhaustionFreePoints: 70,
    exhaustionSpan: 30,
  },
  weapons: new Map([
    ['plain', { ...weapon, id: 'plain', combatRating: 100 }],
    ['better', { ...weapon, id: 'better', combatRating: 150 }],
    ['blade', { ...weapon, id: 'blade', combatRating: 20 }],
  ]),
  explosives: [{ ...explosive, id: 'bomb', combatRating: 120 }],
};
const RULES = ratingRulesOf(GDRS);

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
/** The same with other forms of the formula. */
const formed =
  (levelForm: RatingForm, itemForm: RatingForm) =>
  (changes: Partial<RatedPerson>): number =>
    exactRatingOf(
      { ...PERSON, ...changes },
      ratingRulesOf({
        ...GDRS,
        combatRatingParameters: { ...GDRS.combatRatingParameters, levelForm, itemForm },
      }),
    );

describe('COMBAT: Combat rating', () => {
  it('is base_rating for the Standard Agent', () => {
    expect(rating({})).toBeCloseTo(100, 9);
  });

  it('is multiplied by the level_growth of each Attribute for each further level, and divided for each lower one', () => {
    ATTRIBUTES.forEach((attribute, place) => {
      const at = (level: number) => rating({ attributes: { ...allAt(500), [attribute]: level } });
      expect(at(600), attribute).toBeCloseTo(101 + place, 9);
      expect(at(300), attribute).toBeCloseTo(100 / ((101 + place) / 100) ** 2, 9);
    });
  });

  it('of the Standard Agent is that of the Weapon they have, and each Explosive multiplies it by its own', () => {
    expect(rating({ weapon: 'better' })).toBeCloseTo(150, 9);
    expect(rating({ explosives: { bomb: 2 } })).toBeCloseTo(144, 9);
    expect(ratingOfArmor(150, RULES)).toBe(200);
  });

  describe('How the parts are put together', () => {
    // Two levels above base_level in the first Attribute, one in the second: 1% for each level of the one, 2% of the other.
    const [first, second] = ATTRIBUTES;
    const able = { ...allAt(500), [first]: 700, [second]: 600 };
    const carried = { attributes: able, weapon: 'better', explosives: { bomb: 2 } };

    it('adds the same points for each level, whatever the others are', () => {
      expect(formed('add', 'multiply')({ attributes: able })).toBeCloseTo(104, 9);
      expect(formed('add', 'multiply')(carried)).toBeCloseTo(104 * 1.5 * 1.2 * 1.2, 9);
    });

    it('adds the same points for each thing that somebody carries, whoever has it', () => {
      expect(formed('multiply', 'add')({ weapon: 'better', explosives: { bomb: 2 } })).toBeCloseTo(190, 9);
      expect(formed('multiply', 'add')(carried)).toBeCloseTo(100 * 1.01 ** 2 * 1.02 + 90, 9);
      expect(formed('add', 'add')(carried)).toBeCloseTo(104 + 90, 9);
    });

    it('multiplies by Health, armor, and exhaustion in every form, and never falls below 0', () => {
      const hurt = { healthHundredths: 1250, exactExhaustionHundredths: 8500 };
      expect(formed('add', 'add')({ ...carried, ...hurt })).toBeCloseTo((104 + 90) / 4, 9);
      expect(formed('add', 'add')({ attributes: allAt(100), weapon: 'blade' })).toBe(0);
    });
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
