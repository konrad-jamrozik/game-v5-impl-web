/**
 * CRVIEW, Charts: what the charts of the Combat rating viewer are made of, worked out from the fights that are not left out.
 * Every place on an axis is told from 0 to 1, so that a chart fits whatever room it has. Nothing here reads a browser.
 */
import { ATTRIBUTES, ATTRIBUTE_NAMES, type Attribute } from '../../engine/index.ts';
import { pricesOf } from '../../simulators/match-ups/comparing.ts';
import {
  PARTS,
  hasMoreOfIt,
  inParts,
  itemsIn,
  ratingsOfItems,
  type JudgedBy,
} from '../../simulators/rating-duels/comparing.ts';
import {
  countedIn,
  ratedHigher,
  seenFrom,
  shareOf,
  sharesByPair,
  type Counted,
  type SeenFight,
  type SeenMeeting,
  type Share,
} from '../../simulators/rating-duels/counting.ts';
import { groupsOf, type Dimension } from '../../simulators/rating-duels/dimensions.ts';
import {
  JUDGED_KINDS,
  type ItemKind,
  type JudgedKind,
} from '../../simulators/rating-duels/rating-duel-run.ts';
import type { RatingPair } from '../../simulators/rating-duels/rating-pairs.ts';
import { thingText } from '../match-ups/lines.ts';
import { timesText } from './lines.ts';

/* Axes */

interface Tick {
  /** From 0, the left or the lower end, to 1. */
  readonly at: number;
  readonly text: string;
}
export interface Scale {
  readonly at: (value: number) => number;
  readonly ticks: readonly Tick[];
}

/** The axis of a share of wins. */
export const WON_TICKS: readonly Tick[] = [0, 0.25, 0.5, 0.75, 1].map((at) => ({ at, text: `${100 * at}%` }));

/** How many times as high a Combat rating is, from one tick to the next, where little or much lies on the axis. */
const RATIOS: readonly (readonly number[])[] = [
  [0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2, 1.25, 1.3, 1.35, 1.4],
  [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 2],
  [0.1, 0.2, 0.33, 0.5, 0.67, 1, 1.5, 2, 3, 5, 10, 20],
];
/** So many times as far as its last tick an axis may reach. */
const BEYOND = 1.15;
/** Closer than this two ticks do not stand, or their texts would run into each other. */
const TICKS_APART = 0.07;

/** An axis of how many times as high something is, on which twice as high and half as high lie equally far from 1. */
export function ratioScale(ratios: readonly number[]): Scale {
  const ends = [Math.min(1, ...ratios), Math.max(1, ...ratios)].map(Math.log) as [number, number];
  const room = Math.max(0.01, 0.03 * (ends[1] - ends[0]));
  const from = ends[0] - room;
  const span = ends[1] + room - from;
  const at = (ratio: number): number => (Math.log(ratio) - from) / span;
  const reaches = (steps: readonly number[]): boolean =>
    Math.exp(from) >= Math.min(...steps) / BEYOND && Math.exp(from + span) <= Math.max(...steps) * BEYOND;
  const steps = (RATIOS.find(reaches) ?? RATIOS.at(-1) ?? []).filter(
    (ratio) => at(ratio) >= 0 && at(ratio) <= 1,
  );
  // From 1 outward in both directions, so that 1 itself always has its tick.
  const kept: number[] = [1];
  for (const side of [steps.filter((each) => each > 1), steps.filter((each) => each < 1).toReversed()]) {
    let last = 1;
    for (const ratio of side) {
      if (Math.abs(at(ratio) - at(last)) >= TICKS_APART) {
        kept.push(ratio);
        last = ratio;
      }
    }
  }
  return { at, ticks: kept.map((ratio) => ({ at: at(ratio), text: `${ratio}×` })) };
}

/** An axis of a share of wins that only reaches as far as something lies on it, with a half always among that. */
export function wonScale(shares: readonly number[]): Scale {
  const least = Math.max(0, Math.min(0.5, ...shares) - 0.02);
  const span = Math.min(1, Math.max(0.5, ...shares) + 0.02) - least;
  const step = [0.05, 0.1].find((each) => span / each <= 8) ?? 0.25;
  const first = Math.ceil(least / step - 1e-9);
  const count = Math.floor((least + span) / step + 1e-9) - first + 1;
  const at = (share: number): number => (share - least) / span;
  return {
    at,
    ticks: Array.from({ length: count }, (_, place) => (first + place) * step).map((share) => ({
      at: at(share),
      text: `${Math.round(100 * share)}%`,
    })),
  };
}

/** An axis of how many more of 100 fights are won, with nothing in its middle. */
export function moreScale(shares: readonly number[]): Scale {
  const most = Math.max(0.05, ...shares.map(Math.abs));
  const step = [0.05, 0.1, 0.2, 0.25].find((each) => most / each <= 3) ?? 0.5;
  const end = 1.05 * most;
  const at = (share: number): number => 0.5 + share / (2 * end);
  const steps = Math.floor(most / step);
  return {
    at,
    ticks: Array.from({ length: 2 * steps + 1 }, (_, place) => (place - steps) * step).map((share) => ({
      at: at(share),
      text: `${share > 0 ? '+' : share < 0 ? '−' : ''}${Math.round(Math.abs(100 * share))}`,
    })),
  };
}

/* What a higher Combat rating is worth */

/** A Rating pair, or one of the two of it, in some of its fights. */
export interface PairDot {
  readonly of: SeenMeeting;
  readonly share: Share;
  /** How many times as high the Combat rating of the one is whose wins are counted. */
  readonly ratio: number;
}

interface WorthLine {
  /** What the fights of this line have in common; empty for the line of all fights. */
  readonly name: string;
  /** Its place among all that there could be, by which it has its colour; null for the line of all fights. */
  readonly slot: number | null;
  readonly dots: readonly PairDot[];
  /** How the wins rise: the middle of each of a few groups of equal size, by how far apart their Combat ratings are. */
  readonly points: readonly { readonly ratio: number; readonly won: number; readonly pairs: number }[];
}

const middleOf = (values: readonly number[]): number =>
  values.reduce((sum, each) => sum + each, 0) / values.length;

function worthLine(name: string, slot: number | null, fights: readonly SeenFight[]): WorthLine {
  const dots = sharesByPair(fights)
    .map(({ of, share }): PairDot => ({ of, share, ratio: of.ratings[0] / of.ratings[1] }))
    .sort((a, b) => a.ratio - b.ratio);
  // At least two in each group, so that no single one of them makes the line.
  const parts = Math.min(PARTS, Math.floor(dots.length / 2));
  return {
    name,
    slot,
    dots,
    points:
      parts < 2
        ? []
        : inParts(dots, parts).map((own) => ({
            ratio: Math.exp(middleOf(own.map(({ ratio }) => Math.log(ratio)))),
            won: middleOf(own.map(({ share }) => share.won)),
            pairs: own.length,
          })),
  };
}

/** One line for all fights, or one for each value of something by which they are told apart. */
export const worthLines = (fights: readonly SeenFight[], by: Dimension | null): readonly WorthLine[] =>
  by === null
    ? [worthLine('', null, fights)]
    : groupsOf(fights, by).map(({ value, fights: own }) =>
        worthLine(value.name, by.values.indexOf(value), own),
      );

/* Tables of shares of wins */

interface Named {
  readonly id: string;
  readonly name: string;
}

interface WonCell {
  readonly share: Share;
  /** The Rating pair that it is about, where it is about one alone. */
  readonly pair: number | null;
}

export interface WonTable {
  readonly rows: readonly Named[];
  readonly columns: readonly Named[];
  /** Nothing where nobody fought. */
  readonly cellOf: (row: string, column: string) => WonCell | undefined;
}

type Told = Pick<Dimension, 'of' | 'values'>;

/** How often the one wins in each row and column, e.g. an Attribute in each Rating duel. */
export function wonTable(fights: readonly SeenFight[], rowsBy: Told, columnsBy: Told): WonTable {
  const cells = new Map<string, WonCell>();
  const used = new Set<string>();
  const rows = groupsOf(fights, rowsBy).map(({ value: row, fights: own }) => {
    for (const { value: column, fights: both } of groupsOf(own, columnsBy)) {
      const numbers = new Set(both.map(({ of }) => of.pair.n));
      used.add(column.id);
      cells.set(`${row.id} ${column.id}`, {
        share: shareOf(both) as Share,
        pair: numbers.size === 1 ? ([...numbers][0] as number) : null,
      });
    }
    return row;
  });
  return {
    rows,
    columns: columnsBy.values.filter(({ id }) => used.has(id)),
    cellOf: (row, column) => cells.get(`${row} ${column}`),
  };
}

/** The Items of a kind that fought, in the order of their Combat ratings, and the one whose wins are counted in a fight. */
const itemsToldApart = (pairs: readonly RatingPair[], kind: ItemKind, judged: JudgedBy, at: 0 | 1): Told => ({
  of: (seen) => itemsIn(seen)[at],
  values: [...ratingsOfItems(pairs, kind, judged).keys()].map((id) => ({
    id,
    name: thingText(kind, id, judged.gdrs),
  })),
});

/** CRVIEW, Each against each. */
export const eachAgainstEach = (
  fights: readonly SeenFight[],
  pairs: readonly RatingPair[],
  kind: ItemKind,
  judged: JudgedBy,
): WonTable =>
  wonTable(fights, itemsToldApart(pairs, kind, judged, 0), itemsToldApart(pairs, kind, judged, 1));

/* Where each one is good */

interface GoodWhere extends Named {
  readonly rating: number;
  /** Nothing for one that nobody can buy. */
  readonly price: number | undefined;
  readonly dots: readonly { readonly name: string; readonly slot: number | null; readonly share: Share }[];
}

export function whereGood(
  fights: readonly SeenFight[],
  pairs: readonly RatingPair[],
  kind: ItemKind,
  by: Dimension | null,
  judged: JudgedBy,
): readonly GoodWhere[] {
  const ratings = ratingsOfItems(pairs, kind, judged);
  const prices = pricesOf(kind, judged.gdrs);
  return groupsOf(fights, itemsToldApart(pairs, kind, judged, 0)).map(
    ({ value: { id, name }, fights: own }) => ({
      id,
      name,
      rating: ratings.get(id) ?? 0,
      price: prices.get(id),
      dots:
        by === null
          ? [{ name: 'All fights', slot: null, share: shareOf(own) as Share }]
          : groupsOf(own, by).map(({ value, fights: there }) => ({
              name: value.name,
              slot: by.values.indexOf(value),
              share: shareOf(there) as Share,
            })),
    }),
  );
}

/* What two levels more are worth */

export interface AttributeWorth {
  readonly attribute: Attribute;
  readonly name: string;
  /** The number of its Rating pair. */
  readonly pair: number;
  readonly counted: Counted;
}

/** The Attributes that were fought, that of which two levels more raise the Combat rating the most first. */
export const attributesWorth = (fights: readonly SeenFight[]): readonly AttributeWorth[] =>
  ATTRIBUTES.flatMap((attribute) => {
    const own = fights.filter(
      ({ of: { pair } }) => pair.differs.kind === 'attributes' && pair.differs.attribute === attribute,
    );
    const counted = countedIn(own);
    const [first] = own;
    return counted === null || first === undefined
      ? []
      : [{ attribute, name: ATTRIBUTE_NAMES[attribute], pair: first.of.pair.n, counted }];
  }).sort((a, b) => b.counted.ratio - a.counted.ratio || b.counted.won - a.counted.won);

/* The whole run */

export interface StripDot {
  readonly of: SeenMeeting;
  readonly share: Share;
  /** How many dots away from the middle of its line it stands, since others have about the same share. */
  readonly away: number;
}

/** The Rating pairs of a kind, each by how often the one wins who should. */
interface Strip {
  readonly kind: JudgedKind;
  readonly dots: readonly StripDot[];
  /** How many of them won at most half of their fights. */
  readonly atMostHalf: number;
}

/** Shares of wins that lie closer than this stand one above the other. */
const STRIP_STEP = 0.0125;

export const stripsOf = (pairs: readonly RatingPair[], { ratingsOf }: JudgedBy): readonly Strip[] =>
  JUDGED_KINDS.flatMap((kind) => {
    const own = pairs.filter(({ differs }) => differs.kind === kind);
    const whose = kind === 'attributes' ? hasMoreOfIt : ratedHigher;
    const shares = sharesByPair(seenFrom(own, ratingsOf, whose));
    const stacked = new Map<number, number>();
    const dots = shares.map(({ of, share }): StripDot => {
      const step = Math.round(share.won / STRIP_STEP);
      const before = stacked.get(step) ?? 0;
      stacked.set(step, before + 1);
      // One above the middle and one below it, by turns.
      return { of, share, away: (before % 2 === 0 ? 1 : -1) * Math.ceil(before / 2) };
    });
    return dots.length === 0
      ? []
      : [{ kind, dots, atMostHalf: dots.filter(({ share }) => share.won <= 0.5).length }];
  });

/** How many times as high, for a line that tells of a dot; nothing where the Combat ratings say nothing. */
export const ratioText = (ratio: number): string =>
  Math.abs(ratio - 1) < 0.005 ? 'about the same Combat rating' : `${timesText(ratio)} the Combat rating`;
