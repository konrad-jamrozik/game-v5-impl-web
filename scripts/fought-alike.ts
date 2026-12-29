/**
 * VALUES, How well the winner is foretold: whether the code of this checkout fights the Tactical combats of a Match-up run as
 * the Game build did that fought them. Where the rules or the values of the game have changed since, a few of them are fought
 * again to find out, so the run is judged and not the balance.
 */
import { fightTacticalCombat } from '../src/engine/index.ts';
import { matchUpRunName } from '../src/simulators/match-ups/match-up-files.ts';
import type { MatchUpRun } from '../src/simulators/match-ups/match-up.ts';
import { combatsToFightAgain, endedAlike } from '../src/simulators/match-ups/still-counts.ts';
import { answered } from '../src/simulators/tactics/test-fights.ts';
import { changedSince } from './build-here.ts';

export function isFoughtAlike(run: MatchUpRun): boolean {
  const { id, gameBuild } = run.head;
  if (changedSince(gameBuild)?.length === 0) {
    return true;
  }
  const again = combatsToFightAgain(run);
  if (again === null) {
    return false;
  }
  console.log(
    `${matchUpRunName(id)} is of the Game build ${gameBuild}. A few of its Tactical combats are fought again, for up to a minute, to see whether they still end alike.\n`,
  );
  return again.every(({ setupSeed, was }) => endedAlike(answered(fightTacticalCombat(setupSeed)), was));
}
