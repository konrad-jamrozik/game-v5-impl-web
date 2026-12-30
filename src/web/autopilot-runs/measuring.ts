/**
 * ASIM, Speed-up: how long the Autopilot runs of a launch take one after the other, each alone on the computer. To play all
 * of them again would take as long as that, so a part of their work is done again with nothing else going on, once the last
 * of them has ended. The work is the same to the last step, so what is measured is only how much slower the computer did
 * it while it had the other runs to play as well.
 */
import type { FightAlone } from './combat-pool.ts';
import type { RunCombat, RunSetup } from '../../simulators/runs/run.ts';
import type { RunAnswer, RunRequest } from './run-worker.ts';

/** How much of the Tactical combats is fought again, by how long it took in the runs, in milliseconds. */
const SAMPLE = 20_000;
/** No single one of them may be longer. */
const LONGEST = 8_000;
/** Into how many parts the Tactical combats are divided by their lengths, so that short and long ones are measured. */
const PARTS = 12;
/** A Worker that has fought fewer Tactical combats than these is still slow, as those of the runs were only at first. */
const WARM = 6;

type Timed = Pick<RunCombat, 'setupSeed'> & { readonly ms: number };

/** Some of the Tactical combats of the runs, from the shortest to the longest that is short enough. */
function sampleOf(combats: readonly Timed[]): readonly Timed[] {
  const short = combats.filter(({ ms }) => ms <= LONGEST).sort((a, b) => a.ms - b.ms);
  const spread = Array.from(
    { length: Math.min(PARTS, short.length) },
    (_, part) => short[Math.floor(((part + 0.5) * short.length) / Math.min(PARTS, short.length))],
  ).filter((combat) => combat !== undefined);
  const sample: Timed[] = [];
  let sum = 0;
  // The longest first: they are most of the work, and what fits beside them is short.
  for (const combat of spread.sort((a, b) => b.ms - a.ms)) {
    if (sample.length === 0 || sum + combat.ms <= SAMPLE) {
      sample.push(combat);
      sum += combat.ms;
    }
  }
  return sample;
}

/** The share of the time that some Tactical combats took in the runs that they take alone; null where there are none. */
export async function shareOfCombats(combats: readonly Timed[], fight: FightAlone): Promise<number | null> {
  const sample = sampleOf(combats);
  const shortest = sample.at(-1);
  if (shortest === undefined) {
    return null;
  }
  const again = ({ setupSeed }: Timed) => fight({ setupSeed, kind: 'tactical' });
  // Where every Worker of the runs was closed as they were stopped, a new one fights a little first.
  for (let fought = 0; fought <= WARM; fought += 1) {
    if ((await again(shortest)).before >= WARM) {
      break;
    }
  }
  let alone = 0;
  for (const combat of sample) {
    alone += (await again(combat)).ms;
  }
  return alone / sample.reduce((sum, { ms }) => sum + ms, 0);
}

/**
 * The share of the time that the Turns of a run whose Missions nobody fought took among the others that they take alone, in
 * a Worker of its own. Its limit in `setup` is how many it had, and `whole` is as it was.
 */
export function shareOfRun(setup: RunSetup, whole: boolean, ms: number): Promise<number | null> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./run-worker.ts', import.meta.url), { type: 'module' });
    const end = (share: number | null) => {
      worker.terminate();
      resolve(share);
    };
    worker.addEventListener('error', () => {
      end(null);
    });
    worker.addEventListener('message', ({ data }: MessageEvent<RunAnswer>) => {
      if (data.kind === 'ready') {
        worker.postMessage({ kind: 'play', run: 'alone', setup, whole } satisfies RunRequest);
      } else if (data.kind === 'over') {
        end(data.over.state !== 'failed' && ms > 0 ? data.over.msOfTurns / ms : null);
      }
    });
  });
}
