/**
 * BPASS, Match-ups, and ODDS, When it has to learn anew: whether the code of this checkout fights the
 * Tactical combats of a Match-up run, or of an Odds sample, as the Game build did that fought them. Where the rules or the
 * values of the game have changed since, a few of them are fought again to find out, so what is kept is judged and not the
 * balance.
 */
import { deepEqual, fightTacticalCombat } from '../src/engine/index.ts';
import { matchUpRunName } from '../src/simulators/match-ups/match-up-files.ts';
import type { MatchUpRun } from '../src/simulators/match-ups/match-up.ts';
import { combatsToFightAgain, endedAlike } from '../src/simulators/match-ups/still-counts.ts';
import { oddsSampleName } from '../src/simulators/odds-sample/odds-sample-files.ts';
import type { OddsSample } from '../src/simulators/odds-sample/odds-sample.ts';
import { ratingDuelRunName } from '../src/simulators/rating-duels/rating-duel-files.ts';
import type { RatingDuelRun } from '../src/simulators/rating-duels/rating-duel-run.ts';
import { areFoughtAlike, toFightAgain } from '../src/simulators/rating-duels/still-counts.ts';
import { answered, openArena } from '../src/simulators/tactics/test-fights.ts';
import { rulesVariantOf } from '../src/simulators/variants/variant.ts';
import { changedSince } from './build-here.ts';
import type { MatchUpDone, TacticalJob } from './match-ups-fight.ts';
import { fightsToFightAgain, missionFightOf } from './odds-fights.ts';
import { FIGHT_THREADS, openThreads } from './side-by-side.ts';

/** What was found out of each run and of each sample, since the code of this checkout stays the same meanwhile. */
const known = new Map<string, boolean>();

const sayAgain = (name: string, gameBuild: string): void => {
  console.log(
    `${name} is of the Game build ${gameBuild}. A few of its Tactical combats are fought again, for up to a minute, to see whether they still end alike.\n`,
  );
};

export function isFoughtAlike(run: MatchUpRun): boolean {
  const { id } = run.head;
  const alike = known.get(id) ?? isRunFoughtAlike(run);
  known.set(id, alike);
  return alike;
}

function isRunFoughtAlike(run: MatchUpRun): boolean {
  const { id, gameBuild } = run.head;
  if (changedSince(gameBuild)?.length === 0) {
    return true;
  }
  const again = combatsToFightAgain(run);
  if (again === null) {
    return false;
  }
  sayAgain(matchUpRunName(id), gameBuild);
  return again.every(({ setupSeed, was }) => endedAlike(answered(fightTacticalCombat(setupSeed)), was));
}

export async function areRatingDuelsFoughtAlike(run: RatingDuelRun): Promise<boolean> {
  const { id, gameBuild, variant } = run.head;
  const before = known.get(id);
  if (before !== undefined) {
    return before;
  }
  let alike = changedSince(gameBuild)?.length === 0;
  if (!alike) {
    sayAgain(ratingDuelRunName(id), gameBuild);
    try {
      alike = areFoughtAlike(await openArena(rulesVariantOf(variant) ?? null), toFightAgain(run));
    } catch {
      // This Game build has a Weapon, an Armor, or an Explosive of the run no longer.
      alike = false;
    }
  }
  known.set(id, alike);
  return alike;
}

export async function isSampleFoughtAlike(sample: OddsSample): Promise<boolean> {
  const { id, gameBuild } = sample.head;
  const alike = known.get(id) ?? (changedSince(gameBuild)?.length === 0 || (await areFightsAlike(sample)));
  known.set(id, alike);
  return alike;
}

async function areFightsAlike(sample: OddsSample): Promise<boolean> {
  const { id, gameBuild } = sample.head;
  sayAgain(oddsSampleName(id), gameBuild);
  const again = fightsToFightAgain(sample);
  const threads = openThreads<MatchUpDone>(new URL('./match-ups-fight.ts', import.meta.url), FIGHT_THREADS);
  try {
    const ended = await threads.run(
      again.map((fight): TacticalJob => ({ fight: missionFightOf(sample.head, fight), until: Infinity })),
      undefined,
      { kind: 'foughtAgain' },
    );
    return ended.every((now, at) => {
      const was = again[at]?.combat;
      return (
        now !== null &&
        'outcome' in now &&
        now.outcome === was?.outcome &&
        now.time === was.time &&
        deepEqual([now.agents, now.enemies], [was.agents, was.enemies])
      );
    });
  } catch {
    // This Game build has a Mission site or an Item of the sample no longer.
    return false;
  } finally {
    await threads.close();
  }
}
