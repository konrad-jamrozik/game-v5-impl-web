/**
 * ASIM, Launched by a command: the worker thread in which `npm run autopilot:run` plays its Autopilot runs, one after the
 * other, each with its Tactical combats. A run is written into the folder as soon as it has ended, after what was seen of
 * its Combats, so that whoever finds the run finds its Combats too. Once the time of the command is up, the run that goes
 * on is stopped after its Turn, and no other one begins.
 */
import './name-build.ts';
import { join } from 'node:path';
import { packed } from '../src/simulators/recordings/seen.ts';
import { foughtWhole } from '../src/simulators/runs/fighting.ts';
import { NOTHING_PLAYED, headOfRun, playRun, readyToPlay, withNews } from '../src/simulators/runs/playing.ts';
import { fileNameOf, fileTextOf } from '../src/simulators/runs/run-files.ts';
import {
  WHOLE_RUNS,
  runId,
  type LaunchHead,
  type RunHead,
  type RunSetup,
} from '../src/simulators/runs/run.ts';
import { seenFileName, seenFileOf } from '../src/simulators/runs/seen-file.ts';
import { tellTurns } from '../src/web/autopilot-runs/told-turns.ts';
import { writeWhole } from './folder-here.ts';
import { serveJobs } from './side-by-side.ts';

/** One Autopilot run to be played. */
export interface RunJob {
  /** The folder into which it is written. */
  readonly folder: string;
  readonly launch: Pick<LaunchHead, 'id' | 'gameBuild'>;
  readonly place: number;
  readonly setup: RunSetup;
  /** When the time of the command is up, by `Date.now`. */
  readonly until: number;
}

/** What came of a job: the head of its run, or null for one that never began. */
export type RunDone = RunHead | null;

serveJobs(async ({ folder, launch, place, setup, until }: RunJob): Promise<RunDone> => {
  await readyToPlay(setup.variant);
  if (Date.now() >= until) {
    return null;
  }
  const id = runId(launch.id, place);
  const seen = new Map<string, Uint8Array<ArrayBuffer>>();
  let body = NOTHING_PLAYED;
  let msOfCombats = 0;
  const played = playRun(id, setup, {
    whole: place <= WHOLE_RUNS,
    tellTurns,
    fight: async (setupSeed) => {
      const fought = await foughtWhole({ setupSeed });
      msOfCombats += fought.ms;
      return fought;
    },
    hear: (news) => {
      body = withNews(body, news);
      for (const [n, bytes] of news.seen) {
        seen.set(String(n), bytes);
      }
    },
    rest: () => {
      if (Date.now() >= until) {
        played.stop();
      }
      return Promise.resolve();
    },
  });
  const ended = await played.over;
  const { combats } = body;
  const head = headOfRun({ launch, place, setup, replayOf: null, over: ended, combats, msOfCombats });
  if (seen.size > 0) {
    await writeWhole(join(folder, seenFileName(id)), seenFileOf(seen));
  }
  await writeWhole(
    join(folder, fileNameOf('run', id)),
    await packed(fileTextOf({ kind: 'run', head, body })),
  );
  return head;
});
