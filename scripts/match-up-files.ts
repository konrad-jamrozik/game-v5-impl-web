/**
 * VALUES, Match-up run: what the commands read of the Match-up runs that the folder of this computer keeps, beside the runs
 * themselves, which `kept-files.ts` reads: their Tactical combats, each by itself, and what the Combatants did in them.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { MATCH_UPS, coursesFileName } from '../src/simulators/match-ups/match-up-files.ts';
import { seedOfCombat } from '../src/simulators/match-ups/match-up.ts';
import { rulesVariantOf } from '../src/simulators/variants/variant.ts';
import type { FightCourse } from './fight-course.ts';
import { writeWhole } from './folder-here.ts';
import { keptRunNamed, textIn } from './kept-files.ts';
import type { MissionFightJob, MissionFightResult } from './mission-fight-setup.ts';

/** The courses of the Tactical combats that have one number in a run, each by its Match-up and the place of its team. */
type Courses = Readonly<Record<string, FightCourse>>;
export const courseKey = (matchUp: number, team: number): string => `${matchUp}/${team}`;

function coursesOf(folder: string, id: string, n: number): Courses {
  const path = join(folder, MATCH_UPS.folder, coursesFileName(id, n));
  return existsSync(path) ? (JSON.parse(textIn(path)) as Courses) : {};
}

/** Keeps some courses beside those of the same number that are there. */
export async function keepCourses(folder: string, id: string, n: number, courses: Courses): Promise<void> {
  const all = { ...coursesOf(folder, id, n), ...courses };
  await writeWhole(join(folder, MATCH_UPS.folder, coursesFileName(id, n)), gzipSync(JSON.stringify(all)));
}

/** A Tactical combat of a Match-up run, as the commands read it that take values from many of them. */
export interface MatchUpFight extends MissionFightJob, MissionFightResult {
  /** Which Match-up of which run it belongs to, e.g. "m-k3f9 12", by which all of its Combats are left out together. */
  readonly matchUp: string;
}

/**
 * The Tactical combats of the runs with some names, or of the one that was begun last where none is named, each with its
 * course where that was kept.
 */
export function fightsOfRuns(names: readonly string[], folder: string): readonly MatchUpFight[] {
  return (names.length === 0 ? [undefined] : names).flatMap((name) => {
    const { head, matchUps } = keptRunNamed(folder, MATCH_UPS, name);
    const variant = rulesVariantOf(head.variant);
    const courses = Array.from({ length: head.combats }, (_, at) => coursesOf(folder, head.id, at + 1));
    return matchUps.flatMap(({ n: matchUp, site, teams }) =>
      teams.flatMap(({ team, combats }, place) =>
        combats.map((combat, at): MatchUpFight => {
          const course = courses[at]?.[courseKey(matchUp, place)];
          return {
            matchUp: `${head.id} ${matchUp}`,
            site,
            team,
            seed: seedOfCombat(head, at + 1),
            ...(variant === undefined ? {} : { variant }),
            ...combat,
            ...(course === undefined ? {} : { course }),
          };
        }),
      ),
    );
  });
}
