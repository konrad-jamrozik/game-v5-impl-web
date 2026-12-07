/**
 * SOUNDS, Tactical combat Sounds: which Sounds the shots of a Tactical combat play as it runs, or as its replay plays,
 * and when. A Fire is heard at the moments the Map view shows it (CSIM2, Combatants on the Map view): as the weapon
 * fires, and as the shot lands on the Combatant it hits, or ends where it hits none. The limits on Combat replay Sounds hold here as well, and
 * by the same code: one Sound of a Sound name at one moment, at most 6 at the same time, and the shift in pitch.
 */
import { shotFamily, type ShotKind } from '../combat-replay.ts';
import { playReplaySound } from '../sound-player.ts';
import { HIT_SOUNDS, KINETIC_MISS, heardTogether, shotSoundName, type SoundMoment } from '../sounds.ts';
import { landsAfter } from './shot-effects.ts';

/** What is heard of one Fire: when it was, with what, whether it hit a Combatant, and its place in the Tactical log. */
export interface HeardShot {
  /** The time of the Fire, in Time Units of the Tactical combat. */
  readonly firedAt: number;
  /** The `shot` of the Weapon of the shooter. */
  readonly shot: ShotKind;
  /** Whether the shot hit a Combatant, its target or another one. */
  readonly hit: boolean;
  /** The place of the Fire in the Tactical log, which chooses among the Sounds of a kinetic miss and shifts the pitch. */
  readonly index: number;
}

/** One moment of a Fire that is heard: how many Time Units after the Fire, and the Sound name. */
export interface FireMoment {
  readonly after: number;
  readonly sound: string;
}

/**
 * SOUNDS, Tactical combat Sounds: the moments of one Fire and the Sound of each: the `shot-` Sound of the Weapon once,
 * at the Fire; for a kinetic shot or an energy shot that hits a Combatant, its hit Sound as the shot lands on it; and
 * for a kinetic shot that hits no Combatant, a kinetic miss, which stands for its three Sounds, as it ends, e.g. on
 * the Piece that stops it.
 */
export function fireMoments(shot: ShotKind, hit: boolean): readonly FireMoment[] {
  const fired = { after: 0, sound: shotSoundName(shot) };
  const family = shotFamily(shot);
  if (family === 'blade') {
    return [fired];
  }
  if (hit) {
    return [fired, { after: landsAfter(shot), sound: HIT_SOUNDS[family] }];
  }
  return family === 'kinetic' ? [fired, { after: landsAfter(shot), sound: KINETIC_MISS }] : [fired];
}

/**
 * SOUNDS, Tactical combat Sounds: the Sounds heard as the time of a Tactical combat that is played moves on from `from`
 * to `to`, in Time Units, with the place of the Fire each belongs to: each moment after `from` and no later than `to`.
 * Of the Sounds of one Sound name that start together only one is heard, and the Fire that is heard chooses among the
 * three Sounds of a kinetic miss.
 *
 * A Fire that is shown without being played plays no Sound: whoever shows a paused Tactical combat, or one whose
 * slider is dragged, asks for nothing.
 */
export function shotSoundsBetween(shots: readonly HeardShot[], from: number, to: number): SoundMoment[] {
  const starting: SoundMoment[] = [];
  for (const shot of shots) {
    for (const moment of fireMoments(shot.shot, shot.hit)) {
      const at = shot.firedAt + moment.after;
      if (at > from && at <= to) {
        starting.push({ sound: moment.sound, attack: shot.index });
      }
    }
  }
  return heardTogether(starting);
}

/**
 * SOUNDS, Tactical combat Sounds: plays the Sounds of the shots of a Tactical combat as its time moves on from `from`
 * to `to` while it runs or its replay plays. Each is played as a Combat replay Sound is, so that at most 6 of them
 * and of those play at the same time, each at the pitch of its Fire.
 */
export function playShotSounds(
  shots: readonly HeardShot[],
  from: number,
  to: number,
  play: (sound: string, place: number) => void = playReplaySound,
): void {
  for (const heard of shotSoundsBetween(shots, from, to)) {
    play(heard.sound, heard.attack);
  }
}
