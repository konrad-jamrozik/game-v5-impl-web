/**
 * CREVAL: which Rating duels of a run still tell of the game with the values that are tried now, and which of them are fought
 * again to find out whether this Game build fights them as the one did that fought the run. Nothing here reads a browser.
 */
import { deepEqual } from '../../engine/index.ts';
import type { Arena } from '../tactics/test-fights.ts';
import { valuesReadWith } from '../values/values-read.ts';
import type { Changes } from '../variants/variant.ts';
import { endedOf, foughtRatingDuel } from './fighting.ts';
import { fightsOf, type RatingDuelRun } from './rating-duel-run.ts';

const NOTHING_CHANGED: Changes = { values: {} };

/** A run with only those meetings that would go the same way with the values that are tried. */
export function countedOf(run: RatingDuelRun, tried: Changes | undefined): RatingDuelRun {
  const [was, now] = [run.head.variant ?? NOTHING_CHANGED, tried ?? NOTHING_CHANGED].map((changes) =>
    valuesReadWith(changes, true),
  ) as [ReturnType<typeof valuesReadWith>, ReturnType<typeof valuesReadWith>];
  return {
    ...run,
    meetings: run.meetings.filter(({ first, second }) => {
      const fighters = { map: '', people: [first, second] };
      return was(fighters) === now(fighters);
    }),
  };
}

/** So many meetings are tried again, each by one fight. */
const FOUGHT_AGAIN = 24;

/** Whether a Game build fights a few Rating duels of a run as they went, those of as many different meetings as possible. */
export function areFoughtAlike(arena: Arena, run: RatingDuelRun): boolean {
  const every = Math.max(1, Math.floor(run.meetings.length / FOUGHT_AGAIN));
  return run.meetings
    .filter((_, at) => at % every === 0)
    .every((meeting, place) => {
      const fought = fightsOf(meeting, run.head.seed).flatMap((fight, at) => {
        const was = meeting.ended[at] ?? null;
        return was === null ? [] : [{ fight, was }];
      });
      // Another kind of ground each time.
      const one = fought[(place * 7) % Math.max(1, fought.length)];
      return one === undefined || deepEqual(endedOf(one.fight, foughtRatingDuel(arena, one.fight)), one.was);
    });
}
