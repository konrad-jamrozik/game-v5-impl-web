/**
 * COMBAT, Combat rating: what one person counts for in a fight, and what a side of them comes to. It is the one
 * implementation that the Campaign, a Tactical combat, and the tool that measures its values (`npm run rating:fit`)
 * read, so that the values fit the formula of the game.
 */
import { exp2, log2, must } from '../../../kernel/index.ts';
import {
  ATTRIBUTES,
  type Attribute,
  type CombatRatingParametersGdr,
  type GdrCatalog,
} from '../../../gdr/index.ts';

/** COMBAT, Combat rating: what is read of a person who is Able to fight, as they are. */
export interface RatedPerson {
  /** Their level in each Attribute, in hundredths. */
  readonly attributes: Readonly<Record<Attribute, number>>;
  readonly healthHundredths: number;
  /** The points of armor that they have left. */
  readonly armorPoints: number;
  readonly exactExhaustionHundredths: number;
  readonly weapon: string;
  /** How many of which Explosives they have left. */
  readonly explosives: Readonly<Record<string, number>>;
}

/**
 * The values that a Combat rating reads. What multiplies a Combat rating is held as a power of two, so that it can be
 * added up.
 */
export interface RatingRules {
  readonly parameters: Omit<CombatRatingParametersGdr, 'type' | 'id' | 'levelGrowth'>;
  /** The power of two that each further level of an Attribute multiplies by. */
  readonly ofLevel: Readonly<Record<Attribute, number>>;
  /** The power of two that a Weapon, or one of an Explosive, multiplies by, by its identifier. */
  readonly ofItem: Pick<ReadonlyMap<string, number>, 'get'>;
}

/** The GDRs that hold the values of a Combat rating. */
export type RatingRulesGdrs = Pick<GdrCatalog, 'combatRatingParameters' | 'weapons' | 'explosives'>;

const known = new WeakMap<object, RatingRules>();

/** The values of the Combat rating that some GDRs hold, worked out once for each of them. */
export function ratingRulesOf(gdrs: RatingRulesGdrs): RatingRules {
  const held = known.get(gdrs);
  if (held !== undefined) {
    return held;
  }
  const { combatRatingParameters: parameters, weapons, explosives } = gdrs;
  const powerOf = (hundredths: number): number => log2(hundredths / 100);
  const rules: RatingRules = {
    parameters,
    ofLevel: Object.fromEntries(
      ATTRIBUTES.map((attribute) => [attribute, powerOf(parameters.levelGrowth[attribute])]),
    ) as Record<Attribute, number>,
    ofItem: new Map(
      [...weapons.values(), ...explosives].map(({ id, ratingFactor }) => [id, powerOf(ratingFactor)]),
    ),
  };
  known.set(gdrs, rules);
  return rules;
}

/**
 * COMBAT, Combat rating: what somebody with these Attributes, this Weapon, and these Explosives counts for, before
 * `ratingOfWorth` takes in the harm they can still bear and how tired they are.
 */
export function worthOf(
  attributes: RatedPerson['attributes'],
  weapon: string,
  explosives: readonly (readonly [string, number])[],
  { parameters, ofLevel, ofItem }: RatingRules,
): number {
  const powerOf = (item: string): number => must(ofItem.get(item), `The rating factor of ${item}`);
  let power = powerOf(weapon);
  for (const attribute of ATTRIBUTES) {
    power += (ofLevel[attribute] * (attributes[attribute] - parameters.baseLevel)) / 100;
  }
  for (const [explosive, count] of explosives) {
    power += count * powerOf(explosive);
  }
  return parameters.baseRating * exp2(power);
}

/** COMBAT, Combat rating: what one person counts for by their worth, before it is rounded to a whole number. */
export function ratingOfWorth(
  worth: number,
  healthHundredths: number,
  armorPoints: number,
  exhaustionHundredths: number,
  { parameters: { baseHealth, exhaustionFreePoints, exhaustionSpan } }: RatingRules,
): number {
  const harmBorne = (healthHundredths / 100 + armorPoints) / baseHealth;
  const tired = Math.max(0, exhaustionHundredths / 100 - exhaustionFreePoints);
  return worth * Math.sqrt(harmBorne) * Math.max(0, 1 - tired / exhaustionSpan);
}

/** COMBAT, Combat rating: what one person counts for, before it is rounded to a whole number. */
export const exactRatingOf = (person: RatedPerson, rules: RatingRules): number =>
  ratingOfWorth(
    worthOf(person.attributes, person.weapon, Object.entries(person.explosives), rules),
    person.healthHundredths,
    person.armorPoints,
    person.exactExhaustionHundredths,
    rules,
  );

/** COMBAT, Combat rating: that of one person, a whole number. */
export const ratingOfPerson = (person: RatedPerson, rules: RatingRules): number =>
  Math.round(exactRatingOf(person, rules));

/** COMBAT, Combat rating: that of a side, the sum of those of its members who are Able to fight, given here. */
export const ratingOfSide = (members: readonly RatedPerson[], rules: RatingRules): number =>
  members.reduce((sum, member) => sum + ratingOfPerson(member, rules), 0);
