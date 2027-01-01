/**
 * CREVAL: what came of a run of Rating duels: whether every Attribute matters, whether the Item with the higher Combat rating
 * wins more, and whether the Combatant with the higher one does. The Combat ratings are those of the values that are given.
 * No number in them is ever taken from what this tells. Nothing here reads a browser.
 */
import {
  ATTRIBUTES,
  exactRatingOf,
  mostHealthOf,
  ratingRulesOf,
  type Attribute,
  type GdrCatalog,
} from '../../engine/index.ts';
import { luckOf, luckOfWorst, pricesOf, ratingOfItem } from '../match-ups/comparing.ts';
import type { Fighter } from './fighting.ts';
import { DUEL_GROUPS, RATING_DUELS, ratingDuelOf, type DuelGroup } from './grounds.ts';
import { fightsOf, type ItemKind, type Meeting, type RatingDuelRun } from './rating-duel-run.ts';

/** How many of some fights were won, as a share, and how far chance alone may move that in 95 of 100 cases. */
export interface Share {
  readonly fought: number;
  readonly won: number;
  readonly luck: number;
}

/** What the first of two won in each Rating duel: its wins, and how many fights there were. */
type Tally = ReadonlyMap<string, { readonly won: number; readonly fought: number }>;

/** The wins of the first of each of some meetings, or of the second where `isSecond` says so, by Rating duel. */
function tallyOf(meetings: readonly Meeting[], isSecond: (meeting: Meeting) => boolean = () => false): Tally {
  const tally = new Map<string, { won: number; fought: number }>();
  for (const meeting of meetings) {
    const turned = isSecond(meeting);
    for (const [at, { duel }] of fightsOf(meeting, '').entries()) {
      const ended = meeting.ended[at];
      if (ended !== null && ended !== undefined) {
        const of = tally.get(duel) ?? { won: 0, fought: 0 };
        of.won += turned ? 1 - ended.won : ended.won;
        of.fought += 1;
        tally.set(duel, of);
      }
    }
  }
  return tally;
}

/** The share of several Rating duels together, each of which counts the same however often it was fought. */
function shareOf(tally: Tally, duels: readonly string[] = [...tally.keys()]): Share | null {
  const all = duels.flatMap((duel) => tally.get(duel) ?? []);
  return all.length === 0
    ? null
    : {
        fought: all.reduce((sum, { fought }) => sum + fought, 0),
        won: all.reduce((sum, { won, fought }) => sum + won / fought, 0) / all.length,
        luck: Math.sqrt(all.reduce((sum, { won, fought }) => sum + luckOf(won, fought) ** 2, 0)) / all.length,
      };
}

/* The check that every Attribute matters */

interface AttributeChecked {
  readonly attribute: Attribute;
  /** How often whoever has two levels more in it won in each Rating duel. */
  readonly byDuel: readonly (Share & { readonly duel: string })[];
  /** The Rating duels in which they won more often than chance explains for the best of all of them. */
  readonly helpsIn: readonly string[];
}

export function attributesChecked({ meetings }: RatingDuelRun): readonly AttributeChecked[] {
  return ATTRIBUTES.flatMap((attribute) => {
    const own = meetings.filter(
      ({ differs }) => differs.kind === 'attributes' && differs.attribute === attribute,
    );
    const tally = tallyOf(own);
    const byDuel = RATING_DUELS.flatMap(({ id }) => {
      const share = shareOf(tally, [id]);
      return share === null ? [] : [{ duel: id, ...share }];
    });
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

/* Equipment */

/** Two Items of a kind, and how often the better of them should have won, and did. */
export interface ItemsCompared {
  readonly kind: ItemKind;
  /** The one of which more is expected, and the other. */
  readonly better: string;
  readonly other: string;
  readonly share: Share;
  /** The same in each Rating duel, so that it is seen where an Item is good. */
  readonly byDuel: readonly (Share & { readonly duel: string })[];
  /** Whether the better one won at most half, and whether it also does by more than chance explains for the worst of all. */
  readonly fails: boolean;
  readonly isSure: boolean;
  /** Whether it might win at most half, as far as chance goes. */
  readonly mayFail: boolean;
}

/** By what one Item is taken to be better than another: a number of each, or nothing for one that is not judged by it. */
type Measure = (item: string) => number | undefined;

function itemsCompared(
  { meetings }: RatingDuelRun,
  kind: ItemKind,
  measure: Measure,
): readonly ItemsCompared[] {
  const pairs = new Map<string, Meeting[]>();
  for (const meeting of meetings) {
    const { differs } = meeting;
    if (differs.kind === kind) {
      const key = `${differs.first} ${differs.second}`;
      pairs.set(key, [...(pairs.get(key) ?? []), meeting]);
    }
  }
  const compared = [...pairs.values()].flatMap((own) => {
    const { first, second } = (own[0] as Meeting).differs as {
      readonly first: string;
      readonly second: string;
    };
    const [one, two] = [measure(first), measure(second)];
    if (one === undefined || two === undefined || one === two) {
      return [];
    }
    const tally = tallyOf(own, () => two > one);
    const share = shareOf(tally);
    return share === null
      ? []
      : [
          {
            kind,
            better: one > two ? first : second,
            other: one > two ? second : first,
            share,
            byDuel: [...tally.keys()].flatMap((duel) => {
              const of = shareOf(tally, [duel]);
              return of === null ? [] : [{ duel, ...of }];
            }),
          },
        ];
  });
  const worst = luckOfWorst(Math.max(1, compared.length));
  return compared.map((pair) => {
    const { won, luck } = pair.share;
    return {
      ...pair,
      fails: won <= 0.5,
      isSure: won + worst * luck <= 0.5,
      mayFail: won - worst * luck <= 0.5,
    };
  });
}

/** CREVAL: every two Items of a kind with different Combat ratings. */
export const itemsByRating = (
  run: RatingDuelRun,
  kind: ItemKind,
  gdrs: GdrCatalog,
): readonly ItemsCompared[] => itemsCompared(run, kind, (item) => ratingOfItem(kind, item, gdrs));

/** BPASS, Items that cost more and win less: every two Items of a kind that a Player can buy, with different prices. */
export function itemsByPrice(run: RatingDuelRun, kind: ItemKind, gdrs: GdrCatalog): readonly ItemsCompared[] {
  const prices = pricesOf(kind, gdrs);
  return itemsCompared(run, kind, (item) => prices.get(item));
}

/* Combatants */

/** The Combat rating of somebody who begins a Rating duel, unhurt and rested. */
function ratingOfFighter({ attributes, weapon, armor, explosives }: Fighter, gdrs: GdrCatalog): number {
  const health = mostHealthOf(gdrs.tacticalCombatParameters, attributes.toughness);
  return exactRatingOf(
    {
      attributes,
      weapon,
      explosives,
      armorPoints: gdrs.armors.get(armor)?.armor ?? 0,
      healthHundredths: health,
      exactExhaustionHundredths: 0,
    },
    ratingRulesOf(gdrs),
  );
}

/** CREVAL: the pairs are divided into so many groups of equal size. */
const PARTS = 5;
const MOST_LUCK = 1.96;

/** Some pairs of Combatants whose Combat ratings are about as far apart. */
interface PairsCompared {
  /** How many times the higher Combat rating is the lower one: the least and the most of them. */
  readonly from: number;
  readonly to: number;
  readonly pairs: number;
  readonly share: Share;
  /** The same in each of the six groups of Rating duels. */
  readonly byGroup: readonly (Share & { readonly group: DuelGroup })[];
  /** What it fails: to win more than half, or more than the group below it. */
  readonly fails: boolean;
  readonly isSure: boolean;
  readonly mayFail: boolean;
}

/** How often the first of two won, where each group of the list counts the same and each Rating duel within its group too. */
function shareByGroups(tally: Tally): {
  readonly won: number;
  readonly groups: ReadonlyMap<DuelGroup, number>;
} {
  const groups = new Map<DuelGroup, number>();
  for (const group of Object.keys(DUEL_GROUPS) as DuelGroup[]) {
    const own = shareOf(
      tally,
      [...tally.keys()].filter((duel) => ratingDuelOf(duel).group === group),
    );
    if (own !== null) {
      groups.set(group, own.won);
    }
  }
  const all = [...groups.values()];
  return { won: all.reduce((sum, won) => sum + won, 0) / all.length, groups };
}

/** The middle of some numbers, each of one pair, and how far chance may move it, by how much the pairs differ. */
function shareOfPairs(won: readonly number[], fought: number): Share {
  const middle = won.reduce((sum, each) => sum + each, 0) / won.length;
  const spread = won.reduce((sum, each) => sum + (each - middle) ** 2, 0) / Math.max(1, won.length - 1);
  return { fought, won: middle, luck: MOST_LUCK * Math.sqrt(spread / won.length) };
}

export function combatantsCompared({ meetings }: RatingDuelRun, gdrs: GdrCatalog): readonly PairsCompared[] {
  const pairs = meetings
    .filter(({ differs, ended }) => differs.kind === 'combatants' && ended.some((each) => each !== null))
    .map((meeting) => {
      const [one, two] = [meeting.first, meeting.second].map((each) => ratingOfFighter(each, gdrs)) as [
        number,
        number,
      ];
      const fought = meeting.ended.filter((each) => each !== null).length;
      return {
        ratio: Math.max(one, two) / Math.min(one, two),
        fought,
        ...shareByGroups(tallyOf([meeting], () => two > one)),
      };
    })
    .sort((a, b) => a.ratio - b.ratio);
  if (pairs.length < PARTS) {
    return [];
  }
  const parts = Array.from({ length: PARTS }, (_, at) => {
    const own = pairs.slice(
      Math.round((at * pairs.length) / PARTS),
      Math.round(((at + 1) * pairs.length) / PARTS),
    );
    const fought = own.reduce((sum, each) => sum + each.fought, 0);
    return {
      from: own[0]?.ratio ?? 1,
      to: own.at(-1)?.ratio ?? 1,
      pairs: own.length,
      share: shareOfPairs(
        own.map(({ won }) => won),
        fought,
      ),
      byGroup: (Object.keys(DUEL_GROUPS) as DuelGroup[]).flatMap((group) => {
        const won = own.flatMap(({ groups }) => groups.get(group) ?? []);
        return won.length === 0 ? [] : [{ group, ...shareOfPairs(won, won.length) }];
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
