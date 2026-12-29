/**
 * ASIM, Launched by a command: the worker thread in which `npm run autopilot:run` plays its Autopilot runs, one after the
 * other, each with its Tactical combats. A run is written into the folder as soon as it has ended, after what was seen of
 * its Combats, so that whoever finds the run finds its Combats too.
 */
import './name-build.ts';
import { join } from 'node:path';
import { packed } from '../src/simulators/recordings/seen.ts';
import { foughtWhole } from '../src/simulators/runs/fighting.ts';
import { gameOfRuns, headOfRun, nothingPlayed, playRun, withNews } from '../src/simulators/runs/playing.ts';
import { fileNameOf, fileTextOf } from '../src/simulators/runs/run-files.ts';
import { runId, type LaunchHead, type RunHead, type RunSetup } from '../src/simulators/runs/run.ts';
import { seenFileName, seenFileOf } from '../src/simulators/runs/seen-file.ts';
import { writeWhole } from './folder-here.ts';
import { serveJobs } from './side-by-side.ts';

/** One Autopilot run to be played. */
export interface RunJob {
  /** The folder into which it is written. */
  readonly folder: string;
  readonly launch: Pick<LaunchHead, 'id' | 'gameBuild'>;
  readonly place: number;
  readonly setup: RunSetup;
  /** After how many Turns it is stopped; null where it goes on until its Campaign ending. */
  readonly turns: number | null;
}

serveJobs(async ({ folder, launch, place, setup, turns }: RunJob): Promise<RunHead> => {
  const id = runId(launch.id, place);
  const seen = new Map<string, Uint8Array<ArrayBuffer>>();
  let body = nothingPlayed(await gameOfRuns());
  let msOfCombats = 0;
  const { over } = playRun(
    id,
    setup,
    {
      fight: async (setupSeed) => {
        const fought = await foughtWhole({ setupSeed, kind: 'tactical' });
        msOfCombats += fought.ms;
        return fought;
      },
      hear: (news) => {
        body = withNews(body, news);
        for (const [n, bytes] of news.seen) {
          seen.set(String(n), bytes);
        }
      },
      rest: () => Promise.resolve(),
    },
    ...(turns === null ? [] : [turns]),
  );
  const ended = await over;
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
