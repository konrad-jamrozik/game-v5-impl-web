/**
 * ASIM, Launched by a command, and VALUES, Match-up run: what a command writes about itself into the head of whatever it
 * keeps for the Game designer, so that everybody who finds it knows when it was made, by which Game build, and by whom.
 */
import { launchId } from '../src/simulators/runs/run.ts';
import { buildHere } from './build-here.ts';

interface HeadNow {
  readonly id: string;
  readonly begun: string;
  readonly gameBuild: string;
  readonly by: string;
}

/** The head of something that begins now; `by` says whose it is, where that is not to be found out by itself. */
export function headNow(by?: string): HeadNow {
  const { name, changed } = buildHere();
  const now = new Date();
  return {
    id: launchId(now, Math.random()),
    begun: now.toISOString(),
    // What was played with changes that no commit holds yet cannot be played again by the commit alone.
    gameBuild: changed ? `${name} with changes` : name,
    by: by ?? (process.env['CLAUDECODE'] === undefined ? 'Command' : 'Claude'),
  };
}
