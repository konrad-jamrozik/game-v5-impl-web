/**
 * CSIM2, Mission screen: what the screen of a Tactical combat is given to show that of a Mission of the Campaign, which the
 * Player plays, or watches; and CRPLAY, Whole screen: what the Quick combat replay is given of one fought in its place.
 */
import type { QuickCombatReport, TacticalCombatReport, TacticalCombatState } from '../../engine/index.ts';
import { combatMapCalled } from '../combat-maps.ts';
import type { MissionSiteTitle } from '../mission-gains.ts';
import { watchedFrom, type OpenedRecording } from '../recordings/opening.ts';
import { recordingOfMission } from './watched-fight.ts';

/** MISSION, Playing a Mission: the Player leads their Agents. */
export interface MissionPlayed {
  readonly does: 'play';
  readonly title: MissionSiteTitle;
  /** The Tactical setup seed that the Mission is auto-resolved from. */
  readonly setupSeed: string;
  /** What becomes of the Mission where the Player leaves its Tactical combat before it has ended. */
  readonly leaveNote: string;
  /** Hears the Tactical combat once it has ended. */
  readonly onFought: (fought: TacticalCombatState) => void;
}

/** TRVIEW, Watching the Tactical combat of a Mission. */
export interface MissionWatched {
  readonly does: 'watch';
  readonly title: MissionSiteTitle;
  readonly opened: OpenedRecording;
}

export type MissionOnScreen = MissionPlayed | MissionWatched;

/** TRVIEW, Watching the Quick combat of a Mission, where one was fought in place of its Tactical combat. */
export interface QuickMissionWatched {
  readonly title: MissionSiteTitle;
  readonly report: QuickCombatReport;
}

/** The Tactical combat that a report tells of, to be watched; null where it was never fought, i.e. in the Prologue. */
export function watchedMission(
  report: Pick<TacticalCombatReport, 'setupSeed' | 'time' | 'outcome'>,
  title: MissionSiteTitle,
): MissionWatched | null {
  const recording = recordingOfMission(report, (map) => combatMapCalled(map)?.map.name ?? map, new Date());
  return recording === null ? null : { does: 'watch', title, opened: watchedFrom(recording, null) };
}
