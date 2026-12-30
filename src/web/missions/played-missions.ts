/**
 * MISSION, Playing a Mission: the Tactical combats that the Player has fought in the Missions dialog, kept over a reload
 * of the page until the Turn ends, so that no reload costs them a fight. Each is kept by the Tactical setup seed that
 * its Mission is auto-resolved from, so that it counts only while nothing of the Mission has changed.
 */
import type { TacticalCombatResult } from '../../engine/index.ts';

const PLAYED_KEY = 'game-v5-impl-web.playedMissions';

/** How a Mission was played. */
interface PlayedFight {
  /** The Tactical setup seed with what the Player ordered. */
  readonly setupSeed: string;
  /** Whether the Player did not play the Mission from the start, so that it can still be redone. */
  readonly redoable: boolean;
}

/** How the Player has decided a Mission. */
export interface DecidedFight extends PlayedFight {
  /** MISSION, Settling a Mission quickly: what it came to, where nobody fights it. */
  readonly settled?: TacticalCombatResult;
}

/**
 * Whether the Player played a Mission, given what it is auto-resolved from and how it was decided. Whoever plays without
 * giving an order leaves the text of an auto-resolved one.
 */
export const isPlayed = (autoResolved: string, { setupSeed, redoable }: PlayedFight): boolean =>
  setupSeed !== autoResolved || !redoable;

const isPlayedFight = (value: unknown): value is PlayedFight =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Partial<PlayedFight>).setupSeed === 'string' &&
  typeof (value as Partial<PlayedFight>).redoable === 'boolean';

/** Those that are kept, by the Tactical setup seeds that their Missions are auto-resolved from. */
export function playedFights(): ReadonlyMap<string, PlayedFight> {
  try {
    const held: unknown = JSON.parse(sessionStorage.getItem(PLAYED_KEY) ?? '[]');
    return new Map(
      (Array.isArray(held) ? held : []).filter(
        (entry): entry is [string, PlayedFight] =>
          Array.isArray(entry) && typeof entry[0] === 'string' && isPlayedFight(entry[1]),
      ),
    );
  } catch {
    return new Map();
  }
}

/** Keeps those given in place of the ones kept before; a browser that refuses loses them only by a reload. */
export function keepPlayedFights(played: ReadonlyMap<string, PlayedFight>): void {
  try {
    if (played.size === 0) {
      sessionStorage.removeItem(PLAYED_KEY);
    } else {
      sessionStorage.setItem(PLAYED_KEY, JSON.stringify([...played]));
    }
  } catch {
    // Nothing else depends on it.
  }
}
