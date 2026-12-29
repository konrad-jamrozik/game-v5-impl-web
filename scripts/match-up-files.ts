/**
 * VALUES, Match-up run: the Match-up runs that the folder of this computer holds, and how a command names one: by its short
 * name, e.g. `m-k3f9`, or by its whole identifier. They lie in `match_ups` within the folder of the Tactical recordings;
 * see `recordings-folder.ts`.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  MATCH_UPS_FOLDER,
  coursesFileName,
  idInFileName,
  isMatchUpRunNamed,
  matchUpsFileName,
  matchUpsFileText,
  matchUpsInFile,
} from '../src/simulators/match-ups/match-up-files.ts';
import { seedOfCombat, type MatchUpRun } from '../src/simulators/match-ups/match-up.ts';
import { rulesVariantOf } from '../src/simulators/variants/variant.ts';
import type { FightCourse } from './fight-course.ts';
import { writeWhole } from './folder-here.ts';
import type { MissionFightJob, MissionFightResult } from './mission-fight-setup.ts';

const textIn = (path: string): string => gunzipSync(readFileSync(path)).toString('utf8');

/** The identifiers of the Match-up runs that the folder holds, that of the one that was begun last first. */
export function matchUpRunIds(folder: string): readonly string[] {
  const own = join(folder, MATCH_UPS_FOLDER);
  return (existsSync(own) ? readdirSync(own) : [])
    .flatMap((file) => idInFileName(file) ?? [])
    .sort((a, b) => b.localeCompare(a));
}

/** The Match-up run with an identifier; null where its file is damaged, or of another format. */
export function matchUpRunIn(folder: string, id: string): MatchUpRun | null {
  try {
    return matchUpsInFile(textIn(join(folder, MATCH_UPS_FOLDER, matchUpsFileName(id))));
  } catch {
    return null;
  }
}

/** The Match-up run with a name, or the one that was begun last without one; it fails with what is wrong. */
export function matchUpRunNamed(folder: string, name?: string): MatchUpRun {
  const own = join(folder, MATCH_UPS_FOLDER);
  const ids = matchUpRunIds(folder);
  const found = name === undefined ? ids.slice(0, 1) : ids.filter((id) => isMatchUpRunNamed(id, name));
  const [id] = found;
  if (id === undefined || found.length > 1) {
    throw new Error(
      id === undefined
        ? `${own} holds no Match-up run${name === undefined ? '' : ` named ${name}`}. npm run match-ups:fight makes one.`
        : `${name} may be ${found.join(' or ')}. Name the whole of it.`,
    );
  }
  const run = matchUpRunIn(folder, id);
  if (run === null) {
    throw new Error(
      `${matchUpsFileName(id)} is damaged, or another Game build wrote it in a way that is not read here.`,
    );
  }
  return run;
}

export async function keepMatchUpRun(folder: string, run: MatchUpRun): Promise<void> {
  const own = join(folder, MATCH_UPS_FOLDER);
  await mkdir(own, { recursive: true });
  await writeWhole(join(own, matchUpsFileName(run.head.id)), gzipSync(matchUpsFileText(run)));
}

/** The courses of the Tactical combats that have one number in a run, each by its Match-up and the place of its team. */
type Courses = Readonly<Record<string, FightCourse>>;
export const courseKey = (matchUp: number, team: number): string => `${matchUp}/${team}`;

function coursesOf(folder: string, id: string, n: number): Courses {
  const path = join(folder, MATCH_UPS_FOLDER, coursesFileName(id, n));
  return existsSync(path) ? (JSON.parse(textIn(path)) as Courses) : {};
}

/** Keeps some courses beside those of the same number that are there. */
export async function keepCourses(folder: string, id: string, n: number, courses: Courses): Promise<void> {
  const all = { ...coursesOf(folder, id, n), ...courses };
  await writeWhole(join(folder, MATCH_UPS_FOLDER, coursesFileName(id, n)), gzipSync(JSON.stringify(all)));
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
    const { head, matchUps } = matchUpRunNamed(folder, name);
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
