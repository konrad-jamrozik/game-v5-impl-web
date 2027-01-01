/**
 * CRVIEW, When the game has changed since: the Rating duel run that a screen shows, with those of its fights that still count
 * with the values that are tried, and with the Combat ratings that these give. So another formula of the Combat rating is
 * judged at once, by the same fights.
 */
import { useEffect, useMemo, useState } from 'react';
import { GAME_BUILD, type GdrCatalog } from '../../engine/index.ts';
import { judgedAsReported, judgedBy, type JudgedBy } from '../../simulators/rating-duels/comparing.ts';
import type { RatingDuelRun } from '../../simulators/rating-duels/rating-duel-run.ts';
import { ratingPairsOf, type RatingPair } from '../../simulators/rating-duels/rating-pairs.ts';
import { countingWith } from '../../simulators/rating-duels/still-counts.ts';
import { several } from '../autopilot-runs/run-lines.ts';
import { groupDigits } from '../format.ts';
import type { KeptShown } from '../recordings/kept-in-folder.ts';
import { useTried } from '../variants/tried.ts';
import { useRatingDuelRuns } from './kept-rating-duels.ts';
import { isFoughtAlike } from './rating-duel-fights.ts';

/* Another Game build */

/** What was found out of each run, by its identifier, until the page is left. */
const checks = new Map<string, Promise<boolean>>();

function checked(run: RatingDuelRun): Promise<boolean> {
  const { id, gameBuild } = run.head;
  // While the game is being changed, its Game build ID says nothing of the code that runs.
  if (gameBuild === GAME_BUILD && !import.meta.env.DEV) {
    return Promise.resolve(true);
  }
  const check = checks.get(id) ?? isFoughtAlike(run);
  checks.set(id, check);
  return check;
}

/** Whether this Game build fights as the one did that fought a run; null until it is known. */
function useFoughtAlike(run: RatingDuelRun | null): boolean | null {
  const [told, setTold] = useState<{ readonly id: string; readonly isAlike: boolean } | null>(null);
  useEffect(() => {
    let isAsked = run !== null;
    if (run !== null) {
      const { id } = run.head;
      checked(run).then(
        (isAlike) => {
          if (isAsked) {
            setTold({ id, isAlike });
          }
        },
        // A fight could not be fought again: it is tried once more when the run is opened the next time.
        () => {
          checks.delete(id);
        },
      );
    }
    return () => {
      isAsked = false;
    };
  }, [run]);
  return told !== null && told.id === run?.head.id ? told.isAlike : null;
}

/* What shows */

export interface RatingDuelsShown {
  readonly kept: KeptShown<RatingDuelRun>;
  /** The run that is chosen; null where there is none. */
  readonly run: RatingDuelRun | null;
  /** All of its Rating pairs, with those of their fights that count. */
  readonly pairs: readonly RatingPair[];
  readonly judged: JudgedBy;
  /** What no longer counts, in words; null where everything does. */
  readonly gone: string | null;
}

const fightsIn = (pairs: readonly RatingPair[]): number =>
  pairs.reduce((sum, { fights }) => sum + fights.length, 0);

/**
 * `chosen` is the identifier of a run; the one that was begun last shows where there is no such run. Where it shows as it
 * was reported, all of its fights count.
 */
export function useRatingDuels(chosen: string, gdrs: GdrCatalog, asReported = false): RatingDuelsShown {
  const tried = useTried().chosen;
  const kept = useRatingDuelRuns();
  const run = kept.runs.find(({ head }) => head.id === chosen) ?? kept.runs[0] ?? null;
  const isAlike = useFoughtAlike(run);
  const all = useMemo(() => (run === null ? [] : ratingPairsOf(run)), [run]);
  const judged = useMemo(() => (asReported ? judgedAsReported(gdrs) : judgedBy(gdrs)), [gdrs, asReported]);
  const counted = useMemo(() => {
    if (run === null || asReported) {
      return { pairs: all, gone: null };
    }
    if (isAlike === false) {
      return {
        pairs: ratingPairsOf(run, () => false),
        gone: `This Game build fights otherwise than ${run.head.gameBuild}, so none of the Rating duels counts any more.`,
      };
    }
    const pairs = ratingPairsOf(run, countingWith(run, tried ?? undefined));
    const [before, now] = [fightsIn(all), fightsIn(pairs)];
    return {
      pairs,
      gone:
        before === now
          ? null
          : `${groupDigits(before - now)} of ${several(before, 'Rating duel')} no longer count: with these values they would go otherwise.`,
    };
  }, [run, all, tried, isAlike, asReported]);
  return { kept, run, judged, ...counted };
}
