/**
 * COMBAT, Combat rating: what one person counts for in a fight, and what a side of them comes to. It is the one
 * implementation that the Campaign, both kinds of Combat, an Autopilot AI, the Values screen, and the tool that measures
 * its values (`npm run rating:fit`) read, so that all of them rate by the same formula.
 */
import { exp2, log2, must } from '../../../kernel/index.ts';
import {
  ATTRIBUTES,
  type Attribute,
  type CombatRatingParametersGdr,
  type GdrCatalog,
  type RatingForm,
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

/** The values of a Combat rating that belong to no single Weapon and no single Explosive. */
export type RatingParameters = Omit<CombatRatingParametersGdr, 'type' | 'id'>;

/** The values that a Combat rating reads, each part of it held as `heldAs` says. */
export interface RatingRules {
  readonly parameters: Omit<RatingParameters, 'levelGrowth'>;
  /** What each further level of an Attribute counts for. */
  readonly ofLevel: Readonly<Record<Attribute, number>>;
  /** What a Weapon, or one of an Explosive, counts for, by its identifier. */
  readonly ofItem: Pick<ReadonlyMap<string, number>, 'get'>;
}

/**
 * COMBAT, How the parts are put together: how a part is held that alone makes a Combat rating so many times as high.
 * One that multiplies is held as a power of two, so that several of them are added up, and one that adds as the share
 * of `baseRating` that it adds.
 */
const heldAs = (form: RatingForm, times: number): number => (form === 'multiply' ? log2(times) : times - 1);

/** The values of a Combat rating, from its parameters and the Combat rating of each Weapon and each Explosive. */
export function ratingRulesFrom(
  { levelGrowth, ...parameters }: RatingParameters,
  items: Iterable<{ readonly id: string; readonly combatRating: number }>,
): RatingRules {
  const { baseRating, levelForm, itemForm } = parameters;
  return {
    parameters,
    ofLevel: Object.fromEntries(
      ATTRIBUTES.map((attribute) => [attribute, heldAs(levelForm, levelGrowth[attribute] / 100)]),
    ) as Record<Attribute, number>,
    ofItem: new Map(
      [...items].map(({ id, combatRating }) => [id, heldAs(itemForm, combatRating / baseRating)]),
    ),
  };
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
  const { type: _type, id: _id, ...parameters } = gdrs.combatRatingParameters;
  const rules = ratingRulesFrom(parameters, [...gdrs.weapons.values(), ...gdrs.explosives]);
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
  { parameters: { baseRating, baseLevel, levelForm, itemForm }, ofLevel, ofItem }: RatingRules,
): number {
  // What multiplies, as a power of two, and what is added: to the levels, and to all that somebody is.
  let power = 0;
  let levels = 1;
  let added = 0;
  const carry = (item: string, count: number): void => {
    const worth = count * must(ofItem.get(item), `The Combat rating of ${item}`);
    if (itemForm === 'multiply') {
      power += worth;
    } else {
      added += worth;
    }
  };
  carry(weapon, 1);
  for (const attribute of ATTRIBUTES) {
    const worth = (ofLevel[attribute] * (attributes[attribute] - baseLevel)) / 100;
    if (levelForm === 'multiply') {
      power += worth;
    } else {
      levels += worth;
    }
  }
  for (const [explosive, count] of explosives) {
    carry(explosive, count);
  }
  return baseRating * Math.max(0, Math.max(0, levels) * exp2(power) + added);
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

/** COMBAT, Combat rating of a Weapon: that of an Armor, i.e. of the Standard Agent when they wear it. */
export const ratingOfArmor = (armorPoints: number, rules: RatingRules): number =>
  Math.round(
    ratingOfWorth(rules.parameters.baseRating, 100 * rules.parameters.baseHealth, armorPoints, 0, rules),
  );
