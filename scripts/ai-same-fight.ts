/**
 * TAITEST, Working on the Tactical AI: the worker thread that `ai-same.ts` hands each fight to. It returns a hash of how the
 * fight went, i.e. of its Tactical log and of what became of its Combatants, without what the Tactical AI keeps in mind, so
 * that two versions of the code whose states have another shape can be compared.
 */
import { createHash } from 'node:crypto';
import { openArena, playFight, type Arena, type TestFight } from '../src/simulators/tactics/test-fights.ts';
import { serveJobs } from './side-by-side.ts';

let opened: Promise<Arena> | null = null;

serveJobs(async (fight: TestFight): Promise<string> => {
  const { state } = playFight(await (opened ??= openArena()), fight);
  const ends = state.combatants.map((c) => [
    c.condition,
    c.healthHundredths,
    c.energyHundredths,
    c.composureDamageHundredths,
    c.moraleDamageHundredths,
    c.tile,
    c.facing,
    c.kneeling,
    c.magazine,
  ]);
  return createHash('sha1')
    .update(JSON.stringify([state.time, state.outcome, state.log, ends, state.shots]))
    .digest('hex');
});
