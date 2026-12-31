/**
 * ASIM, Watching a Combat: a Combat of a run or of a What-if as the game shows that of a Mission. One that is kept shows as
 * it went, also where the present Game build fights it otherwise, and from when on it does so is told beside it. Any other
 * is fought by the present Game build.
 */
import type { MissionSiteTitle } from '../mission-gains.ts';
import { watchedMission, type MissionWatched } from '../missions/mission-on-screen.ts';
import { momentText } from '../recordings/recording-lines.ts';
import { otherwiseFrom } from '../../simulators/recordings/seen.ts';
import { shortNameOf, wholeNameOf, type Named } from '../../simulators/runs/addresses.ts';
import { tacticalSeen } from '../../simulators/runs/fighting.ts';
import { endOfResult, sameEnd, type CombatEnd } from '../../simulators/runs/run.ts';
import { seenOfCombat } from './combats-seen.ts';
import { combatPool } from './launching.ts';

/** What a Combat is called in its run or in its What-if. */
type KeptAs = Pick<Named, 'id' | 'combat'>;

export interface ToWatch {
  readonly setupSeed: string;
  /** How it ended, where that is known; null where it has to be fought first. */
  readonly end: CombatEnd | null;
  readonly title: MissionSiteTitle;
  /**
   * The Combat that shows as it went, and the Game build that fought it; null for one that the present Game build fights
   * now, which has no name.
   */
  readonly kept: (KeptAs & { readonly gameBuild: string }) | null;
}

const CLOSE_TITLE = 'Back to the Autopilot simulator';

/** The Combat to be watched. It fails with what is wrong. */
export async function watchedCombat({ setupSeed, end, title, kept }: ToWatch): Promise<MissionWatched> {
  // The screen shows a Tactical combat from its end back, so one whose end is not known is fought first.
  const { time, outcome } = end ?? (await combatPool().fight({ setupSeed }).fought).result;
  const combat = kept === null ? null : { name: wholeNameOf(kept), gameBuild: kept.gameBuild };
  const mission = watchedMission({ setupSeed, time, outcome }, title, combat);
  if (mission === null) {
    throw new Error('Its Tactical setup seed is damaged.');
  }
  return {
    ...mission,
    closeTitle: CLOSE_TITLE,
    ...(kept === null ? {} : { shortName: shortNameOf(kept) }),
  };
}

/* How the present Game build fights a Combat that another one fought */

/** A Combat that the present Game build fights otherwise than it went. */
export interface GoesOtherwise {
  /** From when on, e.g. "from 57 TU on"; null where it is not known how it went, but only that it ended otherwise. */
  readonly from: string | null;
  /** How it ends now. */
  readonly end: CombatEnd;
}

/** From when on `now` goes otherwise than `was`, both as they were seen; null where it does not, or cannot be read. */
async function partedText(
  was: Uint8Array<ArrayBuffer>,
  now: Uint8Array<ArrayBuffer>,
): Promise<string | null> {
  const [before, after] = [await tacticalSeen(was), await tacticalSeen(now)];
  const time = before === null || after === null ? null : otherwiseFrom(before, after);
  return time === null ? null : `from ${momentText(time)} on`;
}

/** Has the present Game build fight a Combat that is kept. `told` gives null where it goes just as it went. */
export function fightToday({
  setupSeed,
  end,
  kept,
}: Pick<ToWatch, 'setupSeed'> & { readonly end: CombatEnd; readonly kept: KeptAs }): {
  readonly told: Promise<GoesOtherwise | null>;
  readonly stop: () => void;
} {
  const { fought, stop } = combatPool().fight({ setupSeed });
  const compared = async (): Promise<GoesOtherwise | null> => {
    const { result, seen } = await fought;
    const was = await seenOfCombat(wholeNameOf(kept));
    const from = was === null ? null : await partedText(was, seen);
    const now = endOfResult(result);
    return from === null && sameEnd(now, end) ? null : { from, end: now };
  };
  return { told: compared(), stop };
}
