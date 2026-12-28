/**
 * SOUNDS, Tactical combat Sounds: which Sound each Blow of a Tactical combat plays as it runs, or as its replay plays.
 * A Blow is heard as it takes effect. The limits on Quick combat replay Sounds hold here as well, and by the same code:
 * one Sound of a Sound name at one moment, at most 6 at the same time, and the shift in pitch, which follows from the
 * place of the Blow in the Tactical log.
 */
import { TIME_UNIT, type TacticalCombatState } from '../../engine/index.ts';
import { playReplaySound } from '../sound-player.ts';
import { BLOW_SOUND, heardTogether, type SoundMoment } from '../sounds.ts';

/**
 * SOUNDS, Tactical combat Sounds: the Sounds heard of the Blows as the time of a Tactical combat that is played moves
 * on from `from` to `to`, in Time Units, with the place in the Tactical log of the Blow each belongs to: that of each
 * Blow that took effect after `from` and no later than `to`.
 */
export function blowSoundsBetween(state: TacticalCombatState, from: number, to: number): SoundMoment[] {
  const starting: SoundMoment[] = [];
  for (let index = state.log.length - 1; index >= 0; index -= 1) {
    const entry = state.log[index];
    if (entry === undefined || entry.time <= from * TIME_UNIT) {
      break;
    }
    if (entry.kind === 'blow' && entry.time <= to * TIME_UNIT) {
      starting.push({ sound: entry.harm === null ? BLOW_SOUND.miss : BLOW_SOUND.hit, attack: index });
    }
  }
  return heardTogether(starting.reverse());
}

/**
 * SOUNDS, Tactical combat Sounds: plays the Sounds of the Blows of a Tactical combat as its time moves on from `from`
 * to `to` while it runs or its replay plays. Each is played as a Quick combat replay Sound is, so that at most 6 of
 * them and of those play at the same time, each at the pitch of its Blow.
 */
export function playBlowSounds(
  state: TacticalCombatState,
  from: number,
  to: number,
  play: (sound: string, place: number) => void = playReplaySound,
): void {
  for (const heard of blowSoundsBetween(state, from, to)) {
    play(heard.sound, heard.attack);
  }
}
