/**
 * CRVIEW: has single Rating duels of a run fought again in a Web Worker: one that is watched, and a few that tell whether
 * this Game build fights as the one did that fought the run. None of them counts for anything.
 */
import { deepEqual } from '../../engine/index.ts';
import type { RatingDuelRun } from '../../simulators/rating-duels/rating-duel-run.ts';
import type { PairFight } from '../../simulators/rating-duels/rating-pairs.ts';
import { toFightAgain } from '../../simulators/rating-duels/still-counts.ts';
import type { TacticalRecording } from '../../simulators/recordings/recording.ts';
import { rulesVariantOf } from '../../simulators/variants/variant.ts';
import { workerFailure } from '../worker-failure.ts';
import type { DuelWatched, RatingDuelAnswer, RatingDuelAsk } from './rating-duel-worker.ts';

/** How long, in milliseconds, a Worker is kept that has nothing to do, so that the next fight is watched at once. */
const REST_TIME = 60_000;

/** The Worker of the Variant with which was fought last. */
let open: { readonly variant: string; readonly worker: Worker; last: Promise<unknown> } | null = null;
let rest: ReturnType<typeof setTimeout> | undefined;

function close(): void {
  clearTimeout(rest);
  open?.worker.terminate();
  open = null;
}

/** Asks one thing after the other, since each answer belongs to what was asked last. */
function ask(asked: RatingDuelAsk): Promise<DuelWatched | boolean> {
  clearTimeout(rest);
  const variant = JSON.stringify(asked.variant);
  if (open?.variant !== variant) {
    close();
    open = {
      variant,
      worker: new Worker(new URL('./rating-duel-worker.ts', import.meta.url), { type: 'module' }),
      last: Promise.resolve(),
    };
  }
  const { worker, last } = open;
  const answer = last
    .catch(() => undefined)
    .then(
      () =>
        new Promise<DuelWatched | boolean>((resolve, reject) => {
          worker.onmessage = ({ data }: MessageEvent<RatingDuelAnswer>) => {
            if (data.ok) {
              resolve(data.told);
            } else {
              reject(new Error(data.message));
            }
          };
          worker.onerror = (event) => {
            close();
            reject(new Error(workerFailure(event)));
          };
          worker.postMessage(asked);
        }),
    )
    .finally(() => {
      clearTimeout(rest);
      rest = setTimeout(close, REST_TIME);
    });
  open.last = answer;
  return answer;
}

/** Fights a Rating duel of a run again, and tells whether it went as it did then. */
export async function watchedAgain(
  { head }: Pick<RatingDuelRun, 'head'>,
  { fight, ended }: Pick<PairFight, 'fight' | 'ended'>,
  named: Pick<TacticalRecording, 'id' | 'begun'>,
): Promise<{ readonly recording: TacticalRecording; readonly isAlike: boolean }> {
  const watched = await ask({
    kind: 'watch',
    variant: rulesVariantOf(head.variant) ?? null,
    fight,
    named,
  });
  if (typeof watched === 'boolean') {
    throw new Error('Another Rating duel was asked for meanwhile.');
  }
  return { recording: watched.recording, isAlike: deepEqual(watched.ended, ended) };
}

/** Whether this Game build fights a few Rating duels of a run just as they went. */
export const isFoughtAlike = async (run: RatingDuelRun): Promise<boolean> =>
  (await ask({
    kind: 'alike',
    variant: rulesVariantOf(run.head.variant) ?? null,
    again: toFightAgain(run),
  })) === true;
