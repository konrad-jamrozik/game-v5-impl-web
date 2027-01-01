/**
 * CRVIEW, The whole run: what of a Rating duel run is out of order, the surest first: an Item that should win more and does
 * not, Combatants who are rated higher and do not win more, an Attribute of which more helps nowhere, and one that the
 * Combat rating counts for too much or too little. Nothing here reads a browser.
 */
import type { Attribute } from '../../engine/index.ts';
import { luckOfWorst } from '../match-ups/comparing.ts';
import {
  attributesChecked,
  combatantsCompared,
  itemsByPrice,
  itemsByRating,
  type ItemsCompared,
  type JudgedBy,
  type PairsCompared,
} from './comparing.ts';
import { ratedHigher, seenFrom } from './counting.ts';
import { ITEM_KINDS, type JudgedKind } from './rating-duel-run.ts';
import type { RatingPair } from './rating-pairs.ts';
import { worthOfDifferences, type DifferenceWorth } from './worth.ts';

/** Something that is not as it should be. */
export type OutOfOrder = {
  readonly kind: JudgedKind;
  /** How many times as far as chance explains for the worst of all that were judged like it; from 1 on it is no chance. */
  readonly beyondChance: number;
} & (
  | { readonly what: 'rated' | 'costsMore'; readonly items: ItemsCompared }
  | { readonly what: 'group'; readonly group: PairsCompared; readonly before: PairsCompared }
  | { readonly what: 'helpsNowhere'; readonly attribute: Attribute }
  | { readonly what: 'worth'; readonly worth: DifferenceWorth }
);

/** How far something lies on the wrong side, by how far chance may move the worst of so many. */
const beyond = (by: number, luck: number, count: number): number => by / (luckOfWorst(count) * luck);

export function outOfOrder(pairs: readonly RatingPair[], judged: JudgedBy): readonly OutOfOrder[] {
  const items = ITEM_KINDS.flatMap((kind) =>
    (
      [
        ['rated', itemsByRating(pairs, kind, judged)],
        ['costsMore', itemsByPrice(pairs, kind, judged)],
      ] as const
    ).flatMap(([what, all]) =>
      all
        .filter(({ fails }) => fails)
        .map((each): OutOfOrder => {
          const { won, luck } = each.share;
          return { kind, what, items: each, beyondChance: beyond(0.5 - won, luck, all.length) };
        }),
    ),
  );
  const groups = combatantsCompared(pairs, judged);
  const people = pairs.filter(({ differs }) => differs.kind === 'combatants');
  const worths = worthOfDifferences(seenFrom(people, judged.ratingsOf, ratedHigher), judged.gdrs);
  return [
    ...items,
    ...groups.flatMap((group, at): readonly OutOfOrder[] => {
      const before = groups[at - 1];
      if (before === undefined || !group.fails) {
        return [];
      }
      const both = Math.hypot(group.share.luck, before.share.luck);
      const count = 2 * (groups.length - 1);
      return [
        {
          kind: 'combatants',
          what: 'group',
          group,
          before,
          beyondChance: Math.max(
            beyond(0.5 - group.share.won, group.share.luck, count),
            beyond(before.share.won - group.share.won, both, count),
          ),
        },
      ];
    }),
    ...attributesChecked(pairs)
      .filter(({ helpsIn }) => helpsIn.length === 0)
      .map(({ attribute }): OutOfOrder => ({
        kind: 'attributes',
        what: 'helpsNowhere',
        attribute,
        beyondChance: 1,
      })),
    ...worths
      .filter(({ isOff }) => isOff)
      .map((worth): OutOfOrder => ({
        kind: 'combatants',
        what: 'worth',
        worth,
        beyondChance: beyond(Math.abs(worth.fought - worth.rated), worth.luck, worths.length),
      })),
  ].sort((a, b) => b.beyondChance - a.beyondChance);
}
