/**
 * CREVAL, How the wins are counted: how often one of the two wins over any fights of a Rating duel run, be it all of them or
 * a few. Each Rating duel counts the same within its group, each group within a Rating pair, and each Rating pair among
 * several. So the commands, the Balance targets, and the Combat rating viewer never count in two ways. Nothing here reads
 * a browser.
 */
import { byKey } from '../by-key.ts';
import { luckOf } from '../match-ups/comparing.ts';
import type { Both, Fighter } from './fighting.ts';
import { RATING_DUELS, type DuelGroup } from './grounds.ts';
import type { Meeting } from './rating-duel-run.ts';
import type { PairFight, RatingPair } from './rating-pairs.ts';

/** Which of the two: 0 for the first, and 1 for the second. */
export type OneOfTwo = 0 | 1;

/** Two who met, as seen from the one whose wins are counted. */
export interface SeenMeeting {
  readonly pair: RatingPair;
  readonly meeting: Meeting;
  readonly one: OneOfTwo;
  readonly own: Fighter;
  readonly other: Fighter;
  /** The Combat rating of the one, and that of the other. */
  readonly ratings: Both;
}

/** A fight as seen from the one whose wins are counted. */
export interface SeenFight {
  readonly of: SeenMeeting;
  readonly fight: PairFight;
  /** What the one has of the win: 1, a half, or 0. */
  readonly won: number;
}

/** What is counted of some fights, as a share, and how far chance alone may move it in 95 of 100 cases. */
export interface Share {
  readonly fought: number;
  readonly won: number;
  readonly luck: number;
}

/** The wins of some fights, with what helps to explain them. */
export interface Counted extends Share {
  readonly pairs: number;
  /** How many fights these are, each of them once. */
  readonly fights: number;
  /** How many times the Combat rating of the other that of the one is, in the middle of the Rating pairs. */
  readonly ratio: number;
  /** In which share of the fights in which somebody attacked the one did so first; null without such a fight. */
  readonly attackedFirst: number | null;
  /** Which share of the shots hit, of the one and of the other; null for somebody who made none. */
  readonly hit: Both<number | null>;
  /** How long a fight took on average, in Ticks. */
  readonly time: number;
}

const MOST_LUCK = 1.96;
const GROUPS: ReadonlyMap<string, DuelGroup> = new Map(RATING_DUELS.map(({ id, group }) => [id, group]));

const sum = (all: readonly number[]): number => all.reduce((added, each) => added + each, 0);

/** A share without what the computer adds to it by rounding, so that two who each win exactly half are found to do so. */
const exact = (share: number): number => Math.round(share * 1e12) / 1e12;

/** Several shares of which each counts the same. */
const together = (shares: readonly Share[]): Share => ({
  fought: sum(shares.map(({ fought }) => fought)),
  won: exact(sum(shares.map(({ won }) => won)) / shares.length),
  luck: Math.sqrt(sum(shares.map(({ luck }) => luck ** 2))) / shares.length,
});

/** The wins of one of a Rating pair in each Rating duel in which they fought. */
type Tally = Map<string, { won: number; fought: number }>;

/** The share of one Rating pair in each group of the Rating duels. */
function sharesByGroup(tally: Tally): ReadonlyMap<DuelGroup, Share> {
  const groups = byKey(tally, ([duel]) => GROUPS.get(duel) as DuelGroup);
  return new Map(
    [...groups].map(([group, duels]) => [
      group,
      together(
        duels.map(([, { won, fought }]) => ({ fought, won: won / fought, luck: luckOf(won, fought) })),
      ),
    ]),
  );
}

/** CREVAL: Combatants are drawn, so it is also chance who they are. */
const isDrawn = ({ differs }: RatingPair): boolean => differs.kind === 'combatants';

/** The share of several Rating pairs, each of which counts the same. */
function shareOfPairs(shares: readonly Share[], areDrawn: boolean): Share {
  const all = together(shares);
  if (!areDrawn || shares.length < 2) {
    return all;
  }
  const spread = sum(shares.map(({ won }) => (won - all.won) ** 2)) / (shares.length - 1);
  return { ...all, luck: MOST_LUCK * Math.sqrt(spread / shares.length) };
}

/** The fights of each Rating pair, in the order in which they come, and each of the two apart where both are counted. */
function talliesOf(
  fights: readonly SeenFight[],
): readonly { readonly of: SeenMeeting; readonly tally: Tally }[] {
  type Held = { readonly of: SeenMeeting; readonly tally: Tally };
  const tallies = new Map<number, Held>();
  for (const { of, fight, won } of fights) {
    const key = 2 * of.pair.n + of.one;
    const held: Held = tallies.get(key) ?? { of, tally: new Map() };
    tallies.set(key, held);
    const { duel } = fight.fight;
    const own = held.tally.get(duel) ?? { won: 0, fought: 0 };
    own.won += won;
    own.fought += 1;
    held.tally.set(duel, own);
  }
  return [...tallies.values()];
}

/** The share of each Rating pair in some fights, and each of the two apart where the wins of both are counted. */
export const sharesByPair = (
  fights: readonly SeenFight[],
): readonly { readonly of: SeenMeeting; readonly share: Share }[] =>
  talliesOf(fights).map(({ of, tally }) => ({ of, share: together([...sharesByGroup(tally).values()]) }));

/** How often the one wins over some fights; null where there are none. */
export function shareOf(fights: readonly SeenFight[]): Share | null {
  const [first] = fights;
  return first === undefined
    ? null
    : shareOfPairs(
        sharesByPair(fights).map(({ share }) => share),
        isDrawn(first.of.pair),
      );
}

/** How many fights there are, those once that are seen from each of the two. */
export const fightsIn = (fights: readonly SeenFight[]): number =>
  new Set(fights.map(({ fight }) => fight)).size;

/** The same with what helps to explain it. */
export function countedIn(fights: readonly SeenFight[]): Counted | null {
  const share = shareOf(fights);
  if (share === null) {
    return null;
  }
  const pairs = new Map<number, number>();
  const shots: [number, number] = [0, 0];
  const hits: [number, number] = [0, 0];
  let [attacked, first, time] = [0, 0, 0];
  for (const { of, fight } of fights) {
    const { ended } = fight;
    const other = (1 - of.one) as OneOfTwo;
    pairs.set(2 * of.pair.n + of.one, of.ratings[0] / of.ratings[1]);
    shots[0] += ended.shots[of.one];
    shots[1] += ended.shots[other];
    hits[0] += ended.hits[of.one];
    hits[1] += ended.hits[other];
    attacked += ended.attacked === null ? 0 : 1;
    first += ended.attacked === of.one ? 1 : 0;
    time += ended.time;
  }
  const hitOf = (at: OneOfTwo): number | null => (shots[at] === 0 ? null : hits[at] / shots[at]);
  return {
    ...share,
    pairs: new Set([...pairs.keys()].map((key) => key >> 1)).size,
    fights: fightsIn(fights),
    // The middle of numbers of which twice as high and half as high lie equally far from 1.
    ratio: Math.exp(sum([...pairs.values()].map(Math.log)) / pairs.size),
    attackedFirst: attacked === 0 ? null : first / attacked,
    hit: [hitOf(0), hitOf(1)],
    time: time / fights.length,
  };
}

/** Which of two who met is the one whose wins are counted; null where they are left out. */
export type WhoseWins = (meeting: Meeting, ratings: Both) => OneOfTwo | null;

/** CREVAL: usually whoever is rated higher. */
export const ratedHigher: WhoseWins = (_, [first, second]) =>
  first === second ? null : first > second ? 0 : 1;

/** The fights of some Rating pairs as seen from the one whose wins are counted, or from both, one after the other. */
export function seenFrom(
  pairs: readonly RatingPair[],
  ratingsOf: (meeting: Meeting) => Both,
  whose: WhoseWins | 'each',
): readonly SeenFight[] {
  return pairs.flatMap((pair) => {
    const known = new Map<Meeting, readonly SeenMeeting[]>();
    const seenIn = (meeting: Meeting): readonly SeenMeeting[] => {
      const ratings = ratingsOf(meeting);
      const seen = ([0, 1] as const)
        .filter((one) => whose === 'each' || whose(meeting, ratings) === one)
        .map((one): SeenMeeting => ({
          pair,
          meeting,
          one,
          own: one === 0 ? meeting.first : meeting.second,
          other: one === 0 ? meeting.second : meeting.first,
          ratings: one === 0 ? ratings : [ratings[1], ratings[0]],
        }));
      known.set(meeting, seen);
      return seen;
    };
    return pair.fights.flatMap((fight) =>
      (known.get(fight.meeting) ?? seenIn(fight.meeting)).map((of) => ({
        of,
        fight,
        won: of.one === 0 ? fight.ended.won : 1 - fight.ended.won,
      })),
    );
  });
}
