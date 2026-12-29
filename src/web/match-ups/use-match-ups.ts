/**
 * VALUES, How well the winner is foretold: the Match-up run that the Values screen shows, and what its Tactical combats tell
 * with the values that are tried. A changed formula of the Combat rating is judged at once, by the same Combats.
 */
import { useEffect, useMemo, useState } from 'react';
import { GAME_BUILD, type GdrCatalog } from '../../engine/index.ts';
import {
  comparisonOf,
  goneOf,
  teamsCompared,
  type Comparison,
  type TeamCompared,
} from '../../simulators/match-ups/comparing.ts';
import type { MatchUpRun } from '../../simulators/match-ups/match-up.ts';
import { combatsToFightAgain, countingWith, endedAlike } from '../../simulators/match-ups/still-counts.ts';
import { combatPool } from '../autopilot-runs/launching.ts';
import type { KeptShown } from '../recordings/kept-in-folder.ts';
import { useTried } from '../variants/tried.ts';
import { useMatchUpRuns } from './kept-match-ups.ts';
import { goneLines } from './lines.ts';

/* Another Game build */

/** Whether this Game build fights a few Combats of a run just as they went. */
async function foughtAlike(run: MatchUpRun): Promise<boolean> {
  const again = combatsToFightAgain(run);
  const alike = (again ?? []).map(async ({ setupSeed, was }) => {
    const { result } = await combatPool().fight({ setupSeed, kind: 'tactical' }).fought;
    return endedAlike(result, was);
  });
  return again !== null && (await Promise.all(alike)).every((each) => each);
}

/** What was found out of each run, by its identifier, until the page is left. */
const checks = new Map<string, Promise<boolean>>();

function checked(run: MatchUpRun): Promise<boolean> {
  const { id, gameBuild } = run.head;
  // While the game is being changed, its Game build ID says nothing of the code that runs.
  if (gameBuild === GAME_BUILD && !import.meta.env.DEV) {
    return Promise.resolve(true);
  }
  const check = checks.get(id) ?? foughtAlike(run);
  checks.set(id, check);
  return check;
}

/** Null until it is known. */
function useFoughtAlike(run: MatchUpRun | null): boolean | null {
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
        // The Combats were stopped, e.g. since the screen was closed: next time they are fought again.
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

export interface MatchUpsShown {
  readonly kept: KeptShown<MatchUpRun>;
  /** The run that is chosen; null where there is none. */
  readonly run: MatchUpRun | null;
  readonly teams: readonly TeamCompared[];
  /** Null where no Tactical combat counts. */
  readonly comparison: Comparison | null;
  /** What no longer counts, in words. */
  readonly gone: readonly string[];
}

/** `chosen` is the identifier of a run; the one that was begun last shows where there is no such run. */
export function useMatchUps(chosen: string, gdrs: GdrCatalog): MatchUpsShown {
  const tried = useTried().chosen;
  const kept = useMatchUpRuns();
  const run = kept.runs.find(({ head }) => head.id === chosen) ?? kept.runs[0] ?? null;
  const isAlike = useFoughtAlike(run);
  return useMemo(() => {
    if (run === null) {
      return { kept, run, teams: [], comparison: null, gone: [] };
    }
    const counts = countingWith(run, tried, gdrs);
    const teams = teamsCompared(run, gdrs, (matchUp, team) => {
      const { combats, quick } = counts(matchUp, team);
      return { combats: combats && isAlike !== false, quick };
    });
    const gone =
      isAlike === false
        ? [
            `This Game build fights otherwise than ${run.head.gameBuild}, so the Tactical combats no longer count.`,
          ]
        : goneLines(goneOf(teams));
    return { kept, run, teams, comparison: comparisonOf(teams, gdrs), gone };
  }, [kept, run, tried, gdrs, isAlike]);
}
