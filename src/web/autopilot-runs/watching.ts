/**
 * ASIM, Watching a Combat: a Combat of a run or of a What-if as the game shows that of a Mission. One that is kept shows as
 * it went, also where the present Game build fights it otherwise, and from when on it does so is told beside it. Any other
 * is fought by the present Game build.
 */
import { GAME_BUILD, type QuickCombatReport } from '../../engine/index.ts';
import type { MissionSiteTitle } from '../mission-gains.ts';
import {
  watchedMission,
  type MissionWatched,
  type QuickMissionWatched,
} from '../missions/mission-on-screen.ts';
import { shownReplay } from '../quick-combat/shown-replay.ts';
import { momentText } from '../recordings/recording-lines.ts';
import { otherwiseFrom } from '../../simulators/recordings/seen.ts';
import { shortNameOf, wholeNameOf, type Named } from '../../simulators/runs/addresses.ts';
import {
  foughtQuickly,
  quickOtherwiseFrom,
  quickSeen,
  tacticalSeen,
} from '../../simulators/runs/fighting.ts';
import { endOfResult, sameEnd, type CombatEnd, type CombatKind } from '../../simulators/runs/run.ts';
import { seenOfCombat } from './combats-seen.ts';
import { combatPool } from './launching.ts';

export type WatchedCombat =
  | { readonly kind: 'tactical'; readonly mission: MissionWatched }
  | { readonly kind: 'quick'; readonly mission: QuickMissionWatched };

/** What a Combat is called in its run or in its What-if. */
type KeptAs = Pick<Named, 'id' | 'combat'>;

export interface ToWatch {
  readonly setupSeed: string;
  readonly kind: CombatKind;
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

const failureText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Whether the Quick combat replay can still show a report, which another Game build may have written. */
function isShowable(report: QuickCombatReport): boolean {
  try {
    return shownReplay(report) !== null;
  } catch {
    return false;
  }
}

/** What is said of how the present Game build fights a Quick combat that shows as it was fought; null where it is alike. */
function comparedText(was: QuickCombatReport, fought: string): string | null {
  try {
    const round = quickOtherwiseFrom(was, foughtQuickly(was.setupSeed));
    return round === null
      ? null
      : `${fought} The present one, ${GAME_BUILD}, fights it otherwise from Combat round ${round} on. It shows as it was fought.`;
  } catch (error) {
    return `${fought} The present one cannot fight it again: ${failureText(error)}`;
  }
}

/** A Quick combat as it went, where that is kept and can still be shown, or else as the present Game build fights it. */
async function quickToShow({
  setupSeed,
  end,
  kept,
}: ToWatch): Promise<Pick<QuickMissionWatched, 'report' | 'compared'>> {
  const fought = `Fought by the Game build ${kept?.gameBuild ?? GAME_BUILD}.`;
  const bytes = kept === null ? null : await seenOfCombat(wholeNameOf(kept));
  const was = bytes === null ? null : await quickSeen(bytes);
  if (was !== null && isShowable(was)) {
    const compared = comparedText(was, fought);
    return { report: was, ...(compared === null ? {} : { compared }) };
  }
  const report = foughtQuickly(setupSeed);
  const isOtherwise = kept !== null && end !== null && !sameEnd(endOfResult(report.result), end);
  const compared = `${fought} The present one, ${GAME_BUILD}, fights it otherwise, and that is what shows.`;
  return { report, ...(isOtherwise ? { compared } : {}) };
}

/** The Combat to be watched. It fails with what is wrong. */
export async function watchedCombat(what: ToWatch): Promise<WatchedCombat> {
  const { setupSeed, kind, end, title, kept } = what;
  const elsewhere = { closeTitle: CLOSE_TITLE, ...(kept === null ? {} : { shortName: shortNameOf(kept) }) };
  if (kind === 'quick') {
    return { kind, mission: { title, ...(await quickToShow(what)), ...elsewhere } };
  }
  // The screen shows a Tactical combat from its end back, so one whose end is not known is fought first.
  const { time, outcome } = end ?? (await combatPool().fight({ setupSeed, kind }).fought).result;
  const combat = kept === null ? null : { name: wholeNameOf(kept), gameBuild: kept.gameBuild };
  const mission = watchedMission({ setupSeed, time, outcome }, title, combat);
  if (mission === null) {
    throw new Error('Its Tactical setup seed is damaged.');
  }
  return { kind, mission: { ...mission, ...elsewhere } };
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
  kind: CombatKind,
  was: Uint8Array<ArrayBuffer>,
  now: Uint8Array<ArrayBuffer>,
): Promise<string | null> {
  if (kind === 'quick') {
    const [before, after] = [await quickSeen(was), await quickSeen(now)];
    const round = before === null || after === null ? null : quickOtherwiseFrom(before, after);
    return round === null ? null : `from Combat round ${round} on`;
  }
  const [before, after] = [await tacticalSeen(was), await tacticalSeen(now)];
  const time = before === null || after === null ? null : otherwiseFrom(before, after);
  return time === null ? null : `from ${momentText(time)} on`;
}

/** Has the present Game build fight a Combat that is kept. `told` gives null where it goes just as it went. */
export function fightToday({
  setupSeed,
  kind,
  end,
  kept,
}: Pick<ToWatch, 'setupSeed' | 'kind'> & { readonly end: CombatEnd; readonly kept: KeptAs }): {
  readonly told: Promise<GoesOtherwise | null>;
  readonly stop: () => void;
} {
  const { fought, stop } = combatPool().fight({ setupSeed, kind });
  const compared = async (): Promise<GoesOtherwise | null> => {
    const { result, seen } = await fought;
    const was = await seenOfCombat(wholeNameOf(kept));
    const from = was === null ? null : await partedText(kind, was, seen);
    const now = endOfResult(result);
    return from === null && sameEnd(now, end) ? null : { from, end: now };
  };
  return { told: compared(), stop };
}
