/**
 * CREVAL, Rating pair: the Rating pairs of a Rating duel run with all of their fights, and the names by which somebody tells
 * somebody else which of them they mean, e.g. "r-k3f9/12" for the twelfth Rating pair and "r-k3f9/12/3" for its third
 * fight. The address at which the Combat rating viewer shows one has the same name after its "#", which a browser never
 * sends to the server. Nothing here reads a browser.
 */
import { SIMULATOR_QUERIES } from '../addresses.ts';
import { byKey } from '../by-key.ts';
import type { DuelEnded, DuelFight } from './fighting.ts';
import { ratingDuelRunName } from './rating-duel-files.ts';
import { fightsOf, type Differs, type Meeting, type RatingDuelRun } from './rating-duel-run.ts';

/** One fight of a Rating pair. */
export interface PairFight {
  /** Its number among all of its Rating pair, from 1 on, also of those that were not fought or no longer count. */
  readonly n: number;
  readonly meeting: Meeting;
  readonly fight: DuelFight;
  readonly ended: DuelEnded;
}

export interface RatingPair {
  /** Its number in the run, from 1 on. */
  readonly n: number;
  readonly differs: Differs;
  /** In how many ways they met, e.g. at which levels. */
  readonly meetings: readonly Meeting[];
  /** Those that were fought. */
  readonly fights: readonly PairFight[];
}

/** The Rating pairs of a run in the order of their numbers, with those fights whose meeting counts. */
export function ratingPairsOf(
  { head: { seed }, meetings }: Pick<RatingDuelRun, 'head' | 'meetings'>,
  counts: (meeting: Meeting) => boolean = () => true,
): readonly RatingPair[] {
  return [...byKey(meetings, ({ pair }) => pair)]
    .sort(([a], [b]) => a - b)
    .map(([n, own]) => {
      let before = 0;
      const fights = own.flatMap((meeting) => {
        const from = before;
        before += meeting.ended.length;
        return counts(meeting)
          ? fightsOf(meeting, seed).flatMap((fight, at) => {
              const ended = meeting.ended[at] ?? null;
              return ended === null ? [] : [{ n: from + at + 1, meeting, fight, ended }];
            })
          : [];
      });
      return { n, differs: (own[0] as Meeting).differs, meetings: own, fights };
    });
}

/* Names and addresses */

/** What a name or an address names: a Rating duel run, one of its Rating pairs, or one of the fights of that. */
export interface NamedDuels {
  /** As it was given, e.g. "r-k3f9" or the whole identifier of the run. */
  readonly run: string;
  readonly pair: number | null;
  readonly fight: number | null;
}

/** What is named by a text such as "r-k3f9/12/3"; null where it is no such name. */
export function duelsNamed(text: string): NamedDuels | null {
  const [, run, pair, fight] = /^([\w-]+)(?:\/(\d+))?(?:\/(\d+))?$/.exec(text.trim()) ?? [];
  return run === undefined
    ? null
    : {
        run,
        pair: pair === undefined ? null : Number(pair),
        fight: fight === undefined ? null : Number(fight),
      };
}

/** What a Rating pair of a run, or a fight of it, is called. */
export const nameOfPair = (id: string, pair: number, fight?: number): string =>
  `${ratingDuelRunName(id)}/${pair}${fight === undefined ? '' : `/${fight}`}`;

/** The key after the "#" of an address. */
const KEY = 'duels';

/** The end of the address at which the Combat rating viewer shows what a name names. */
export const addressOfDuels = (name: string): string =>
  `?${SIMULATOR_QUERIES.combatRatingViewer}#${KEY}=${name}`;

/** What the part of an address after its "#" names; null where it names no Rating duel run. */
export const duelsByAddress = (hash: string): NamedDuels | null =>
  duelsNamed(new URLSearchParams(hash.replace(/^#/, '')).get(KEY) ?? '');
