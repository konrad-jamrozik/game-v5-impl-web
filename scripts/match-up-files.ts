/**
 * VALUES, Match-up run: the Tactical combats of the Match-up runs that the folder of this computer keeps, each by itself.
 * `kept-files.ts` reads the runs.
 */
import { MATCH_UPS } from '../src/simulators/match-ups/match-up-files.ts';
import { seedOfCombat } from '../src/simulators/match-ups/match-up.ts';
import { rulesVariantOf } from '../src/simulators/variants/variant.ts';
import { keptRunNamed } from './kept-files.ts';
import type { MissionFightJob, MissionFightResult } from './mission-fight-setup.ts';

/** A Tactical combat of a Match-up run, as the commands read it that take values from many of them. */
interface MatchUpFight extends MissionFightJob, MissionFightResult {
  /** Which Match-up of which run it belongs to, e.g. "m-k3f9 12", by which all of its Combats are left out together. */
  readonly matchUp: string;
}

/** The Tactical combats of the runs with some names, or of the one that was begun last where none is named. */
export function fightsOfRuns(names: readonly string[], folder: string): readonly MatchUpFight[] {
  return (names.length === 0 ? [undefined] : names).flatMap((name) => {
    const { head, matchUps } = keptRunNamed(folder, MATCH_UPS, name);
    const variant = rulesVariantOf(head.variant);
    return matchUps.flatMap(({ n: matchUp, site, teams }) =>
      teams.flatMap(({ team, combats }) =>
        combats.map((combat, at): MatchUpFight => ({
          matchUp: `${head.id} ${matchUp}`,
          site,
          team,
          seed: seedOfCombat(head, at + 1),
          ...(variant === undefined ? {} : { variant }),
          ...combat,
        })),
      ),
    );
  });
}
