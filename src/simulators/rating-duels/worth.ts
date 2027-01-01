/**
 * CREVAL, What each difference is worth: how many more fights somebody wins who is better in one thing alone, e.g. in
 * Stealth, and how much the Combat rating counts that for. Two Combatants who are drawn differ in everything at once, so
 * only all Rating pairs together tell it. None of these numbers may be taken over into the formula. Nothing here reads a
 * browser.
 */
import { ATTRIBUTES, type Attribute, type GdrCatalog } from '../../engine/index.ts';
import { luckOfWorst } from '../match-ups/comparing.ts';
import { sharesByPair, type SeenFight } from './counting.ts';
import type { Both, Fighter } from './fighting.ts';
import { armorPointsOf, explosivesPartOf, weaponPartOf } from './ratings.ts';

export type DifferenceId = Attribute | 'weapon' | 'armor' | 'explosives';

/** How far apart the two are in each difference that is told of, by about as much as two who are drawn differ. */
export const TOLD_OF = {
  /** In hundredths of a level. */
  attribute: 300,
  armorPoints: 25,
  /** So many times as high a part of the Combat rating, for the Weapon and for the Explosives. */
  times: 1.25,
} as const;

export interface DifferenceWorth {
  readonly id: DifferenceId;
  /** How many more of the fights are won with such a difference alone, as a share, and how far chance may move that. */
  readonly fought: number;
  readonly luck: number;
  /** How many more should be won by the Combat rating. */
  readonly rated: number;
  /** Whether the two lie further apart than chance explains for the worst of all differences. */
  readonly isOff: boolean;
}

/** How far the one is from the other in each thing, in multiples of `TOLD_OF`. */
function differencesOf([own, other]: Both<Fighter>, gdrs: GdrCatalog): readonly number[] {
  const ratio = (part: (fighter: Fighter, gdrs: GdrCatalog) => number): number =>
    Math.log(part(own, gdrs) / part(other, gdrs)) / Math.log(TOLD_OF.times);
  return [
    ...ATTRIBUTES.map(
      (attribute) => (own.attributes[attribute] - other.attributes[attribute]) / TOLD_OF.attribute,
    ),
    ratio(weaponPartOf),
    (armorPointsOf(own, gdrs) - armorPointsOf(other, gdrs)) / TOLD_OF.armorPoints,
    ratio(explosivesPartOf),
  ];
}
const DIFFERENCES: readonly DifferenceId[] = [...ATTRIBUTES, 'weapon', 'armor', 'explosives'];

/** Below this share of itself what is left of a column follows from the other columns. */
const NOTHING_LEFT = 1e-9;

/**
 * The inverse of a symmetric matrix by the method of Gauss and Jordan, without those rows and columns that the others tell
 * already, e.g. one in which nobody differs; `told` says which were left.
 */
function inverseOf(matrix: readonly (readonly number[])[]): {
  readonly inverse: readonly (readonly number[])[];
  readonly told: readonly boolean[];
} {
  const size = matrix.length;
  const rows = matrix.map((row, at) => [...row, ...row.map((_, other) => (other === at ? 1 : 0))]);
  const told = matrix.map((row, at) => {
    const own = rows[at] as number[];
    const pivot = own[at] ?? 0;
    if (Math.abs(pivot) <= NOTHING_LEFT * Math.max(1, row[at] ?? 0)) {
      return false;
    }
    for (let place = 0; place < 2 * size; place += 1) {
      own[place] = (own[place] ?? 0) / pivot;
    }
    for (const other of rows) {
      const times = other === own ? 0 : (other[at] ?? 0);
      for (let place = 0; times !== 0 && place < 2 * size; place += 1) {
        other[place] = (other[place] ?? 0) - times * (own[place] ?? 0);
      }
    }
    return true;
  });
  return { inverse: rows.map((row) => row.slice(size)), told };
}

const product = (one: readonly number[], other: readonly number[]): number =>
  one.reduce((sum, each, at) => sum + each * (other[at] ?? 0), 0);

const MOST_LUCK = 1.96;

/** What each difference is worth in some fights of Combatants; none where too few Rating pairs fought to tell. */
export function worthOfDifferences(
  fights: readonly SeenFight[],
  gdrs: GdrCatalog,
): readonly DifferenceWorth[] {
  // Each Rating pair counts once, also where the wins of both are counted.
  const pairs = [...new Map(sharesByPair(fights).map((each) => [each.of.pair.n, each])).values()];
  if (pairs.length <= 2 * DIFFERENCES.length) {
    return [];
  }
  const rows = pairs.map(({ of }) => differencesOf([of.own, of.other], gdrs));
  const columns = DIFFERENCES.map((_, at) => rows.map((row) => row[at] ?? 0));
  const { inverse, told } = inverseOf(columns.map((one) => columns.map((other) => product(one, other))));
  /** The numbers with which the differences come as close as possible to some values of all pairs. */
  const closestTo = (values: readonly number[]): readonly number[] => {
    const held = columns.map((column) => product(column, values));
    return inverse.map((row, at) => (told[at] === true ? product(row, held) : 0));
  };
  const won = pairs.map(({ share }) => share.won - 0.5);
  const fought = closestTo(won);
  // The one number that turns Combat ratings into shares of wins.
  const ratios = pairs.map(({ of: { ratings } }) => Math.log(ratings[0] / ratings[1]));
  const times = product(won, ratios) / product(ratios, ratios);
  const rated = closestTo(ratios.map((ratio) => times * ratio));
  const left = won.map((each, at) => each - product(rows[at] ?? [], fought));
  const free = pairs.length - told.filter(Boolean).length;
  const spread = product(left, left) / free;
  const worst = luckOfWorst(DIFFERENCES.length);
  return DIFFERENCES.flatMap((id, at) => {
    if (told[at] !== true) {
      return [];
    }
    const [one = 0, other = 0] = [fought[at], rated[at]];
    const luck = MOST_LUCK * Math.sqrt(spread * (inverse[at]?.[at] ?? 0));
    return [{ id, fought: one, luck, rated: other, isOff: Math.abs(one - other) > worst * luck }];
  });
}
