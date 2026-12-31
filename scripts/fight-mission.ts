/**
 * MISSION, Mission resolution: fights a Mission at a Mission site of one MissionSiteArchetype with a made-up team like the
 * game does, and tells what became of both sides. The worker threads of the commands that fight many Missions do so with it.
 */
import { fightMission } from '../src/engine/mechanics/missions/mission-fight.ts';
import {
  lossesOfJob,
  setupSeedOfJob,
  type MissionFightJob,
  type MissionFightResult,
} from './mission-fight-setup.ts';
import { gdrsWith } from './variant-file.ts';

export function foughtMission(job: MissionFightJob): MissionFightResult {
  const gdrs = gdrsWith(job.variant);
  const setupSeed = setupSeedOfJob(job, gdrs);
  const began = performance.now();
  const result = fightMission(setupSeed, gdrs);
  const took = performance.now() - began;
  return {
    outcome: result.outcome,
    time: result.time,
    ...lossesOfJob(job, result, gdrs),
    took,
    ...(job.withFates === true ? { fates: { agents: result.agents, enemies: result.enemies } } : {}),
  };
}
