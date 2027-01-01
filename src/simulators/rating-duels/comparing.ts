/**
 * CREVAL: what came of a run of Rating duels: whether every Attribute matters, whether the Item with the higher Combat rating
 * wins more, and whether the Combatant with the higher one does. The Combat ratings are those of the values that are given.
 * No number in them is ever taken from what this tells. Nothing here reads a browser.
 */
import { ATTRIBUTES, type Attribute, type GdrCatalog } from '../../engine/index.ts';
import { byKey } from '../by-key.ts';
import { luckOfWorst, pricesOf } from '../match-ups/comparing.ts';
import {
  ratedHigher,
  seenFrom,
  shareOf,
  sharesByPair,
  type SeenFight,
  type Share,
  type WhoseWins,
} from './counting.ts';
import type { Both } from './fighting.ts';
import { DUEL_GROUPS, RATING_DUELS, ratingDuelOf, type DuelGroup } from './grounds.ts';
import type { ItemKind, JudgedKind, Meeting } from './rating-duel-run.ts';
import type { RatingPair } from './rating-pairs.ts';
import { ratingsOf } from './ratings.ts';

type ShareOfDuel = Share & { readonly duel: string };

/** The same share in each Rating duel in which there were fights, in the order of the list. */
const byDuelOf = (fights: readonly SeenFight[]): readonly ShareOfDuel[] =>
  RATING_DUELS.flatMap(({ id }) => {
    const share = shareOf(fights.filter(({ fight }) => fight.fight.duel === id));
    return share === null ? [] : [{ duel: id, ...share }];
  });

/** By what a run is judged: the Combat ratings of two who met, and the GDRs for everything else, e.g. the prices. */
export interface JudgedBy {
  readonly gdrs: GdrCatalog;
  readonly ratingsOf: (meeting: Meeting) => Both;
}

/** The Combat ratings by the formula and the values of some GDRs, those of two who met worked out once. */
export function judgedBy(gdrs: GdrCatalog): JudgedBy {
  const known = new WeakMap<Meeting, Both>();
  return {
    gdrs,
    ratingsOf: (meeting) => {
      const ratings = known.get(meeting) ?? ratingsOf(meeting, gdrs);
      known.set(meeting, ratings);
      return ratings;
    },
  };
}

/** CRVIEW, When the game has changed since: the Combat ratings of the day on which the run was fought. */
export const judgedAsReported = (gdrs: GdrCatalog): JudgedBy => ({ gdrs, ratingsOf: ({ rated }) => rated });

/** Which of the two has more of something, by a number of each; null where both have as much or where one has no number. */
export const whoHasMore =
  (measure: (meeting: Meeting, which: 'first' | 'second') => number | undefined): WhoseWins =>
  (meeting) => {
    const [first, second] = [measure(meeting, 'first'), measure(meeting, 'second')];
    return first === undefined || second === undefined || first === second ? null : first > second ? 0 : 1;
  };

/* The check that every Attribute matters */

/** The one of the two who has two levels more in an Attribute. */
export const hasMoreOfIt: WhoseWins = () => 0;
const NO_RATINGS = (): Both => [1, 1];

interface AttributeChecked {
  readonly attribute: Attribute;
  /** How often whoever has two levels more in it won in each Rating duel. */
  readonly byDuel: readonly ShareOfDuel[];
  /** The Rating duels in which they won more often than chance explains for the best of all of them. */
  readonly helpsIn: readonly string[];
}

export function attributesChecked(pairs: readonly RatingPair[]): readonly AttributeChecked[] {
  return ATTRIBUTES.flatMap((attribute) => {
    const own = pairs.filter(
      ({ differs }) => differs.kind === 'attributes' && differs.attribute === attribute,
    );
    const byDuel = byDuelOf(seenFrom(own, NO_RATINGS, hasMoreOfIt));
    const worst = luckOfWorst(byDuel.length);
    return byDuel.length === 0
      ? []
      : [
          {
            attribute,
            byDuel,
            helpsIn: byDuel.filter(({ won, luck }) => won - worst * luck > 0.5).map(({ duel }) => duel),
          },
        ];
  });
}

/** The Attributes of which more helps nowhere, so that no Combatant can be judged. */
export const helpNowhere = (checked: readonly AttributeChecked[]): readonly Attribute[] =>
  checked.filter(({ helpsIn }) => helpsIn.length === 0).map(({ attribute }) => attribute);

/* Equipment */

/** Two Items of a kind, and how often the better of them should have won, and did. */
export interface ItemsCompared {
  /** The number of their Rating pair. */
  readonly n: number;
  readonly kind: ItemKind;
  /** The one of which more is expected, and the other. */
  readonly better: string;
  readonly other: string;
  readonly share: Share;
  /** The same in each Rating duel, so that it is seen where an Item is good. */
  readonly byDuel: readonly ShareOfDuel[];
  /** Whether the better one won at most half, and whether it also does by more than chance explains for the worst of all. */
  readonly fails: boolean;
  readonly isSure: boolean;
  /** Whether it might win at most half, as far as chance goes. */
  readonly mayFail: boolean;
}

/** Whose wins are counted of two Items: those of the one that costs more; of neither where nobody can buy one of them. */
export function itemThatCostsMore(kind: ItemKind, gdrs: GdrCatalog): WhoseWins {
  const prices = pricesOf(kind, gdrs);
  return whoHasMore(({ differs }, which) => ('first' in differs ? prices.get(differs[which]) : undefined));
}

function itemsCompared(
  pairs: readonly RatingPair[],
  kind: ItemKind,
  ratingsIn: JudgedBy['ratingsOf'],
  whose: WhoseWins,
): readonly ItemsCompared[] {
  const compared = pairs.flatMap((pair) => {
    const { differs } = pair;
    if (differs.kind !== kind) {
      return [];
    }
    const fights = seenFrom([pair], ratingsIn, whose);
    const [first] = fights;
    const share = shareOf(fights);
    return first === undefined || share === null
      ? []
      : [
          {
            n: pair.n,
            kind,
            better: first.of.one === 0 ? differs.first : differs.second,
            other: first.of.one === 0 ? differs.second : differs.first,
            share,
            byDuel: byDuelOf(fights),
          },
        ];
  });
  const worst = luckOfWorst(Math.max(1, compared.length));
  return compared.map((each) => {
    const { won, luck } = each.share;
    return {
      ...each,
      fails: won <= 0.5,
      isSure: won + worst * luck <= 0.5,
      mayFail: won - worst * luck <= 0.5,
    };
  });
}

/** CREVAL: every two Items of a kind with different Combat ratings. */
export const itemsByRating = (
  pairs: readonly RatingPair[],
  kind: ItemKind,
  { ratingsOf: ratingsIn }: JudgedBy,
): readonly ItemsCompared[] => itemsCompared(pairs, kind, ratingsIn, ratedHigher);

/** BPASS, Items that cost more and win less: every two Items of a kind that a Player can buy, with different prices. */
export const itemsByPrice = (
  pairs: readonly RatingPair[],
  kind: ItemKind,
  { gdrs, ratingsOf: ratingsIn }: JudgedBy,
): readonly ItemsCompared[] => itemsCompared(pairs, kind, ratingsIn, itemThatCostsMore(kind, gdrs));

/** Of a fight of two Items: the one whose wins are counted, and the other. */
export function itemsIn({ of: { pair, one } }: Pick<SeenFight, 'of'>): Both<string> {
  const { differs } = pair;
  return 'first' in differs
    ? one === 0
      ? [differs.first, differs.second]
      : [differs.second, differs.first]
    : ['', ''];
}

/** How often each Item of a kind won against all others of its kind. */
export function winsOfItems(pairs: readonly RatingPair[], kind: ItemKind): ReadonlyMap<string, Share> {
  const own = pairs.filter(({ differs }) => differs.kind === kind);
  const byItem = byKey(seenFrom(own, NO_RATINGS, 'each'), (seen) => itemsIn(seen)[0]);
  return new Map([...byItem].map(([item, fights]) => [item, shareOf(fights) as Share]));
}

/** The Combat rating of each Item of a kind that fought, the highest first. */
export function ratingsOfItems(
  pairs: readonly RatingPair[],
  kind: ItemKind,
  { ratingsOf: ratingsIn }: JudgedBy,
): ReadonlyMap<string, number> {
  const ratings = new Map<string, number>();
  for (const { differs, meetings } of pairs) {
    const [meeting] = meetings;
    if (differs.kind === kind && meeting !== undefined) {
      const [first, second] = ratingsIn(meeting);
      ratings.set(differs.first, first).set(differs.second, second);
    }
  }
  return new Map([...ratings].sort(([, a], [, b]) => b - a));
}

/* Combatants */

/** CREVAL: the pairs are divided into so many groups of equal size. */
export const PARTS = 5;

/** Some pairs of Combatants whose Combat ratings are about as far apart. */
export interface PairsCompared {
  /** How many times the higher Combat rating is the lower one: the least and the most of them. */
  readonly from: number;
  readonly to: number;
  /** The numbers of their Rating pairs. */
  readonly pairs: readonly number[];
  readonly share: Share;
  /** The same in each of the six groups of Rating duels. */
  readonly byGroup: readonly (Share & { readonly group: DuelGroup })[];
  /** What it fails: to win more than half, or more than the group below it. */
  readonly fails: boolean;
  readonly isSure: boolean;
  readonly mayFail: boolean;
}

/** Some things in an order, in so many parts of about equal size. */
export const inParts = <T>(all: readonly T[], parts: number): readonly (readonly T[])[] =>
  Array.from({ length: parts }, (_, at) =>
    all.slice(Math.round((at * all.length) / parts), Math.round(((at + 1) * all.length) / parts)),
  );

export function combatantsCompared(
  pairs: readonly RatingPair[],
  { ratingsOf: ratingsIn }: JudgedBy,
): readonly PairsCompared[] {
  const fights = seenFrom(
    pairs.filter(({ differs }) => differs.kind === 'combatants'),
    ratingsIn,
    ratedHigher,
  );
  const ratioOf = ({ of: { ratings } }: Pick<SeenFight, 'of'>): number => ratings[0] / ratings[1];
  const sorted = [...sharesByPair(fights)].sort((a, b) => ratioOf(a) - ratioOf(b));
  if (sorted.length < PARTS) {
    return [];
  }
  const parts = inParts(sorted, PARTS).map((own) => {
    const [least, most] = [own[0], own.at(-1)] as [(typeof own)[number], (typeof own)[number]];
    const numbers = new Set(own.map(({ of }) => of.pair.n));
    const ownFights = fights.filter(({ of }) => numbers.has(of.pair.n));
    return {
      from: ratioOf(least),
      to: ratioOf(most),
      pairs: [...numbers],
      share: shareOf(ownFights) as Share,
      byGroup: (Object.keys(DUEL_GROUPS) as DuelGroup[]).flatMap((group) => {
        const share = shareOf(
          ownFights.filter(({ fight }) => ratingDuelOf(fight.fight.duel).group === group),
        );
        return share === null ? [] : [{ group, ...share }];
      }),
    };
  });
  // Four groups are held against a half, and four against the one below.
  const worst = luckOfWorst(2 * (PARTS - 1));
  return parts.map((part, at) => {
    const before = parts[at - 1];
    if (before === undefined) {
      return { ...part, fails: false, isSure: false, mayFail: false };
    }
    const { won, luck } = part.share;
    const more = won - before.share.won;
    const both = Math.hypot(luck, before.share.luck);
    return {
      ...part,
      fails: won <= 0.5 || more <= 0,
      isSure: won + worst * luck <= 0.5 || more + worst * both <= 0,
      mayFail: won - worst * luck <= 0.5 || more - worst * both <= 0,
    };
  });
}

/* The Balance targets that Rating duels measure */

/** BPASS, Balance targets: those that Rating duels measure, by the name by which a command is told of each. */
export const DUEL_TARGETS = {
  'weapons-win-less': { kind: 'weapons', what: 'Weapons: costs more, but wins less' },
  'armors-win-less': { kind: 'armors', what: 'Armors: costs more, but wins less' },
  'explosives-win-less': { kind: 'explosives', what: 'Explosives: costs more, but wins less' },
  'weapons-rated-wrong': { kind: 'weapons', what: 'Weapons: rated higher, but does not win more' },
  'armors-rated-wrong': { kind: 'armors', what: 'Armors: rated higher, but does not win more' },
  'explosives-rated-wrong': { kind: 'explosives', what: 'Explosives: rated higher, but does not win more' },
  'combatants-rated-wrong': {
    kind: 'combatants',
    what: 'Groups of Combatants: rated higher, but does not win more',
  },
} as const satisfies Readonly<Record<string, { readonly kind: JudgedKind; readonly what: string }>>;
export type DuelTargetId = keyof typeof DUEL_TARGETS;

/** What came out for one of them. */
export interface DuelTargetMeasured {
  readonly id: DuelTargetId;
  readonly kind: JudgedKind;
  readonly what: string;
  /** How many pairs of Items, or groups of pairs of Combatants, were judged; none where nobody fought for it. */
  readonly judged: number;
  /** How many of them are out of order, how many of these chance does not explain, and how many more may be. */
  readonly fails: number;
  readonly sure: number;
  readonly may: number;
  /** The pairs of Items that were judged; none where Combatants were. */
  readonly items: readonly ItemsCompared[];
}

const measured = (
  id: DuelTargetId,
  all: readonly Pick<ItemsCompared, 'fails' | 'isSure' | 'mayFail'>[],
  items: readonly ItemsCompared[] = [],
): DuelTargetMeasured => ({
  id,
  ...DUEL_TARGETS[id],
  judged: all.length,
  fails: all.filter(({ fails }) => fails).length,
  sure: all.filter(({ isSure }) => isSure).length,
  may: all.filter(({ mayFail }) => mayFail).length,
  items,
});

/** One of the Balance targets, by what some Rating pairs tell of it. */
export function duelTarget(
  id: DuelTargetId,
  pairs: readonly RatingPair[],
  judged: JudgedBy,
): DuelTargetMeasured {
  const { kind } = DUEL_TARGETS[id];
  if (kind === 'combatants') {
    return measured(id, combatantsCompared(pairs, judged));
  }
  const items = (id.endsWith('-win-less') ? itemsByPrice : itemsByRating)(pairs, kind, judged);
  return measured(id, items, items);
}
