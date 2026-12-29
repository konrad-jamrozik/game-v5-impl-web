/**
 * VALUES, The formula of the Combat rating: what each part of it makes of the Standard Agent, which Combat rating it gives
 * an Agent of each level with each Weapon, and the formula itself, written out as it stands. Whoever is rated here is rated
 * by the function with which the game rates everybody. Nothing here reads a browser.
 */
import {
  ATTRIBUTES,
  ATTRIBUTE_NAMES,
  allAt,
  exactRatingOf,
  mostHealthOf,
  ratingRulesOf,
  type GdrCatalog,
  type RatedPerson,
  type RatingRules,
} from '../../engine/index.ts';
import type { TestTeam } from './combat.ts';

/** What the Standard Agent has in their hands: a Weapon that neither raises nor lowers their Combat rating. */
const STANDARD_WEAPON = '';

/** The Standard Agent, whose Combat rating is `base_rating`, and the rules with which they are rated. */
function standardAgent(gdrs: GdrCatalog): { readonly person: RatedPerson; readonly rules: RatingRules } {
  const rules = ratingRulesOf(gdrs);
  const { baseLevel, baseHealth } = rules.parameters;
  return {
    person: {
      attributes: allAt(baseLevel),
      healthHundredths: 100 * baseHealth,
      armorPoints: 0,
      exactExhaustionHundredths: 0,
      weapon: STANDARD_WEAPON,
      explosives: {},
    },
    // Nothing, where it is multiplied as well as where it is added.
    rules: { ...rules, ofItem: { get: (id) => (id === STANDARD_WEAPON ? 0 : rules.ofItem.get(id)) } },
  };
}

/** The Combat rating that the Standard Agent has once a single part of somebody is theirs, for each such part. */
interface RatingParts {
  readonly standard: number;
  readonly level: number;
  readonly weapon: number;
  readonly explosives: number;
  readonly healthAndArmor: number;
  readonly exhaustion: number;
}

export function ratingParts(
  { level, weapon, armor, explosives, exhaustion }: Omit<TestTeam, 'agents'>,
  gdrs: GdrCatalog,
): RatingParts {
  const { person, rules } = standardAgent(gdrs);
  const withPart = (part: Partial<RatedPerson>): number => exactRatingOf({ ...person, ...part }, rules);
  return {
    standard: withPart({}),
    level: withPart({ attributes: allAt(level) }),
    weapon: withPart({ weapon }),
    explosives: withPart({ explosives }),
    healthAndArmor: withPart({
      healthHundredths: mostHealthOf(gdrs.tacticalCombatParameters, level),
      armorPoints: gdrs.armors.get(armor)?.armor ?? 0,
    }),
    exhaustion: withPart({ exactExhaustionHundredths: 100 * exhaustion }),
  };
}

/** The levels, in hundredths, for which the Combat rating is told: from 1 to 13, the last one with a word of its own. */
export const LEVELS_RATED: readonly number[] = Array.from({ length: 13 }, (_, at) => 100 * (at + 1));

/** The Combat rating of an Agent of each of `LEVELS_RATED` with each Weapon, unhurt and rested, without any armor. */
export function ratingsByWeapon(
  gdrs: GdrCatalog,
): readonly { readonly weapon: string; readonly ratings: readonly number[] }[] {
  const rules = ratingRulesOf(gdrs);
  return [...gdrs.weapons.keys()].map((weapon) => ({
    weapon,
    ratings: LEVELS_RATED.map((level) =>
      Math.round(
        exactRatingOf(
          {
            attributes: allAt(level),
            healthHundredths: mostHealthOf(gdrs.tacticalCombatParameters, level),
            armorPoints: 0,
            exactExhaustionHundredths: 0,
            weapon,
            explosives: {},
          },
          rules,
        ),
      ),
    ),
  }));
}

/** A part of the formula, under the letter that stands for it. */
interface FormulaPart {
  readonly letter: string;
  readonly formula: string;
  /** What it is, for a reader. */
  readonly what: string;
}

interface WrittenFormula {
  /** What a Combat rating is, by the letters of its parts. */
  readonly rating: string;
  readonly parts: readonly FormulaPart[];
}

const minus = (value: number): string => (value === 0 ? '' : ` − ${value}`);

/** The formula of the Combat rating with its numbers, as somebody can work it out by hand. */
export function writtenFormula({ combatRatingParameters }: GdrCatalog): WrittenFormula {
  const { baseRating, baseLevel, baseHealth, levelGrowth, exhaustionFreePoints, exhaustionSpan } =
    combatRatingParameters;
  const { levelForm, itemForm } = combatRatingParameters;
  // The Attributes that count for the same stand together, those that count for the most first.
  const growths = [...new Set(ATTRIBUTES.map((attribute) => levelGrowth[attribute]))]
    .filter((growth) => growth !== 100)
    .sort((a, b) => b - a);
  const levels = growths.map((growth) => {
    const attributes = ATTRIBUTES.filter((attribute) => levelGrowth[attribute] === growth);
    const above = `(${attributes.map((attribute) => ATTRIBUTE_NAMES[attribute]).join(' + ')}${minus((attributes.length * baseLevel) / 100)})`;
    return levelForm === 'multiply' ? `${growth / 100}^${above}` : `${(growth - 100) / 100} × ${above}`;
  });
  const isMultiplied = itemForm === 'multiply';
  return {
    rating: isMultiplied ? 'W × A × E × H × T' : `(${baseRating} × A + W${minus(baseRating)} + E) × H × T`,
    parts: [
      { letter: 'W', formula: 'the Combat rating of the Weapon', what: 'The Weapon' },
      {
        letter: 'A',
        formula:
          levels.length === 0
            ? '1'
            : levelForm === 'multiply'
              ? levels.join(' × ')
              : `1 + ${levels.join(' + ')}, at least 0`,
        what: 'The level in each Attribute',
      },
      {
        letter: 'E',
        formula: isMultiplied
          ? `the Combat rating of each Explosive ÷ ${baseRating}, multiplied`
          : `the Combat rating of each Explosive${minus(baseRating)}, added up`,
        what: 'The Explosives',
      },
      { letter: 'H', formula: `√((Health + armor) ÷ ${baseHealth})`, what: 'What they can still bear' },
      {
        letter: 'T',
        formula: `1 − (exhaustion${minus(exhaustionFreePoints)}) ÷ ${exhaustionSpan}, from 0 to 1`,
        what: 'How tired they are',
      },
    ],
  };
}
