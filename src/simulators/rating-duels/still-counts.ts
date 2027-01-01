/**
 * CREVAL: which Rating duels of a run still tell of the game with the values that are tried now, and which of them are fought
 * again to find out whether this Game build fights them as the one did that fought the run. Nothing here reads a browser.
 */
import { deepEqual } from '../../engine/index.ts';
import type { Arena } from '../tactics/test-fights.ts';
import { valuesReadWith } from '../values/values-read.ts';
import type { Changes } from '../variants/variant.ts';
import { endedOf, foughtRatingDuel, type DuelEnded, type DuelFight } from './fighting.ts';
import { fightsOf, type Meeting, type RatingDuelRun } from './rating-duel-run.ts';

const NOTHING_CHANGED: Changes = { values: {} };

/** Tells of two who met in a run whether their fights would go the same way with the values that are tried. */
export function countingWith(
  { head }: Pick<RatingDuelRun, 'head'>,
  tried: Changes | undefined,
): (meeting: Meeting) => boolean {
  const was = valuesReadWith(head.variant ?? NOTHING_CHANGED);
  const now = valuesReadWith(tried ?? NOTHING_CHANGED);
  return ({ first, second }) => {
    const fighters = { map: '', people: [first, second] };
    return was(fighters) === now(fighters);
  };
}

/** So many meetings are tried again, each by one fight. */
const FOUGHT_AGAIN = 24;

/** A fight that is fought again, and what came of it before. */
export interface FightAgain {
  readonly fight: DuelFight;
  readonly was: DuelEnded;
}

/** A few Rating duels of a run, those of as many different meetings as possible. */
export function toFightAgain({ head, meetings }: RatingDuelRun): readonly FightAgain[] {
  const every = Math.max(1, Math.floor(meetings.length / FOUGHT_AGAIN));
  return meetings
    .filter((_, at) => at % every === 0)
    .flatMap((meeting, place) => {
      const fought = fightsOf(meeting, head.seed).flatMap((fight, at) => {
        const was = meeting.ended[at] ?? null;
        return was === null ? [] : [{ fight, was }];
      });
      // Another kind of ground each time.
      return fought[(place * 7) % Math.max(1, fought.length)] ?? [];
    });
}

/** Whether a Game build fights some Rating duels as they went. */
export const areFoughtAlike = (arena: Arena, again: readonly FightAgain[]): boolean =>
  again.every(({ fight, was }) => deepEqual(endedOf(fight, foughtRatingDuel(arena, fight)), was));
