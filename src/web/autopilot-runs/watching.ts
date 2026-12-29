/**
 * ASIM, Watching a Combat: a Combat of a run or of a What-if as the game shows that of a Mission. It is fought again from
 * its Tactical setup seed, so that it goes as it went, or otherwise where it is another kind of Combat or has another seed.
 */
import type { MissionSiteTitle } from '../mission-gains.ts';
import {
  watchedMission,
  type MissionWatched,
  type QuickMissionWatched,
} from '../missions/mission-on-screen.ts';
import { theEngine } from '../store.ts';
import { combatPool } from './launching.ts';
import { endOfResult, sameEnd, type CombatEnd, type CombatKind } from '../../simulators/runs/run.ts';

export type WatchedCombat =
  | { readonly kind: 'tactical'; readonly mission: MissionWatched }
  | { readonly kind: 'quick'; readonly mission: QuickMissionWatched };

export interface ToWatch {
  readonly setupSeed: string;
  readonly kind: CombatKind;
  /** How it ended, where it was fought before; null where that is still to be learned. */
  readonly end: CombatEnd | null;
  readonly title: MissionSiteTitle;
  /** What the user calls it by, e.g. "k3f9-7/12"; null where it is fought only to be watched. */
  readonly shortName: string | null;
}

const CLOSE_TITLE = 'Back to the Autopilot simulator';

/** What is said of a Combat that no longer goes as it did, because the game has changed since. */
export const GOES_OTHERWISE = 'The game has changed since, so this Combat goes otherwise than it did then.';

/** The Combat to be watched, and whether it went otherwise when it was fought before. It fails with what is wrong. */
export async function watchedCombat({
  setupSeed,
  kind,
  end,
  title,
  shortName,
}: ToWatch): Promise<{ readonly watched: WatchedCombat; readonly otherwise: boolean }> {
  const elsewhere = { closeTitle: CLOSE_TITLE, ...(shortName === null ? {} : { shortName }) };
  if (kind === 'quick') {
    const fought = theEngine().session.combatSimulator.fightQuickCombat(setupSeed);
    if (!fought.ok) {
      throw new Error(fought.error.message);
    }
    return {
      watched: { kind, mission: { title, report: fought.value, ...elsewhere } },
      otherwise: end !== null && !sameEnd(endOfResult(fought.value.result), end),
    };
  }
  // The screen shows a Tactical combat from its end back, so one that nobody has fought yet is fought first.
  const { time, outcome } = end ?? (await combatPool().fight({ setupSeed, kind }).fought).result;
  const mission = watchedMission({ setupSeed, time, outcome }, title);
  if (mission === null) {
    throw new Error('Its Tactical setup seed is damaged.');
  }
  // The screen itself tells where it goes otherwise than it did.
  return { watched: { kind, mission: { ...mission, ...elsewhere } }, otherwise: false };
}
