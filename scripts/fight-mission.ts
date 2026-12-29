/**
 * MISSION, Mission resolution: fights a Mission at a Mission site of one MissionSiteArchetype with a made-up team, as a
 * Tactical combat like the game does or as a Quick combat, and tells what became of both sides. The worker threads of the
 * commands that fight many Missions do so with it.
 */
import type { GdrCatalog } from '../src/gdr/index.ts';
import {
  resultOfTacticalCombat,
  type TacticalCombatResult,
} from '../src/engine/mechanics/tactical-combat/combat-result.ts';
import { decodeTacticalSetupSeed, foughtAgain } from '../src/engine/mechanics/tactical-combat/setup-seed.ts';
import { isRejection } from '../src/engine/result.ts';
import {
  fightMission,
  quickBuildOf,
  tacticalBuildOf,
} from '../src/engine/mechanics/missions/mission-fight.ts';
import { foughtQuickly } from '../src/engine/mechanics/quick-combat/quick-combat.ts';
import { courseOfQuickCombat, courseWatcher, type FightCourse } from './fight-course.ts';
import {
  kindsOf,
  lossesOfJob,
  setupSeedOfJob,
  type MissionFightJob,
  type MissionFightResult,
} from './mission-fight-setup.ts';
import { gdrsWith } from './variant-file.ts';

/** What a fight came to, and its course where it was asked for. */
interface Fought {
  readonly result: TacticalCombatResult;
  readonly course?: FightCourse;
}

function foughtAsQuickCombat(job: MissionFightJob, setupSeed: string, gdrs: GdrCatalog): Fought {
  const held = decodeTacticalSetupSeed(setupSeed);
  const fought = isRejection(held) ? held : foughtQuickly(quickBuildOf(gdrs), held, job.withCourse);
  if (isRejection(fought)) {
    throw new Error(fought.message);
  }
  const { result, record } = fought;
  return job.withCourse === true
    ? { result, course: courseOfQuickCombat(record, result, kindsOf(job, gdrs)) }
    : { result };
}

/** Fights the Tactical combat of a job as the game does, and watches what its Combatants do. */
function watched(job: MissionFightJob, setupSeed: string, gdrs: GdrCatalog): Fought {
  const watcher = courseWatcher(kindsOf(job, gdrs));
  const held = decodeTacticalSetupSeed(setupSeed);
  const ended = isRejection(held)
    ? held
    : foughtAgain(tacticalBuildOf(gdrs), held, null, false, watcher.each);
  if (isRejection(ended)) {
    throw new Error(ended.message);
  }
  return { result: resultOfTacticalCombat(ended), course: watcher.course(ended) };
}

export function foughtMission(job: MissionFightJob): MissionFightResult {
  const gdrs = gdrsWith(job.variant);
  const setupSeed = setupSeedOfJob(job, gdrs);
  const began = performance.now();
  const { result, course }: Fought =
    job.quick === true
      ? foughtAsQuickCombat(job, setupSeed, gdrs)
      : job.withCourse === true
        ? watched(job, setupSeed, gdrs)
        : { result: fightMission(setupSeed, gdrs) };
  const took = performance.now() - began;
  return {
    outcome: result.outcome,
    time: result.time,
    ...lossesOfJob(job, result, gdrs),
    took,
    ...(course === undefined ? {} : { course }),
    ...(job.withFates === true ? { fates: { agents: result.agents, enemies: result.enemies } } : {}),
  };
}
