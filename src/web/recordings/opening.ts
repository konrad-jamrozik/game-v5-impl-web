/**
 * TREC: the ways in which a screen opens with a Tactical recording: to watch it, to fight its Tactical combat again, or
 * with a moment of it as a Drill. Nothing here reads a browser.
 */
import { TIME_UNIT, type CombatMode } from '../../engine/index.ts';
import type { CameraState } from '../tactical-combat/camera.ts';
import type { CutOut } from '../tactics/cut-out.ts';
import {
  recordingOfAddress,
  type Flag,
  type TacticalRecording,
} from '../../simulators/recordings/recording.ts';

export type OpenedRecording =
  | {
      readonly kind: 'watch';
      readonly recording: TacticalRecording;
      /** The time at which it shows, and whether it goes on from there. */
      readonly time: number;
      readonly plays: boolean;
      /** Who is selected, and where the camera stands, as at the Flag; nobody, and the opening view, without one. */
      readonly selected: readonly string[];
      readonly camera: CameraState | null;
    }
  | { readonly kind: 'again'; readonly recording: TacticalRecording }
  | { readonly kind: 'drill'; readonly cutOut: CutOut; readonly mode: CombatMode };

/**
 * TREC, Coming back to a fight: a Tactical recording is watched from so long before a Flag, since it is set after
 * something was seen.
 */
export const BEFORE_FLAG = 30 * TIME_UNIT;

/** The Tactical recording watched from its start, or from shortly before a Flag. */
export const watchedFrom = (recording: TacticalRecording, flag: Flag | null): OpenedRecording => ({
  kind: 'watch',
  recording,
  time: flag === null ? 0 : Math.max(0, flag.time - BEFORE_FLAG),
  plays: true,
  selected: flag?.selected ?? [],
  camera: flag?.camera ?? null,
});

/**
 * TREC, Coming back to a fight: what the part of an address after its "#" opens: the moment that it names, standing
 * still, as whoever set a Flag at that moment saw it. Null where it names none, and a text that says so where what it
 * names is damaged.
 */
export function openedOfAddress(hash: string): OpenedRecording | string | null {
  const link = recordingOfAddress(hash);
  if (link.kind === 'none') {
    return null;
  }
  if (link.kind === 'damaged') {
    return 'The link to a recorded fight is damaged, or a later Game build wrote it.';
  }
  const { recording } = link;
  const time = Math.min(link.time, recording.time);
  const flag = recording.flags.find((each) => each.time === time);
  return {
    kind: 'watch',
    recording,
    time,
    plays: false,
    selected: flag?.selected ?? [],
    camera: flag?.camera ?? null,
  };
}
