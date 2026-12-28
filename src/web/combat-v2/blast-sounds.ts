/**
 * SOUNDS, Tactical combat Sounds: which Sounds the Explosives of a Tactical combat play as it runs, or as its replay
 * plays, and when. An Explosive is heard at the moments the Map view shows it (CSIM2, Blasts on the Map view): as its
 * Release takes effect, as it bursts, as the Pieces its Blast made fall come down, and while the Tiles its Blast set
 * burning burn. The limits on Quick combat replay Sounds hold here as well, and by the same code: one Sound of a Sound
 * name at one moment, at most 6 at the same time, which holds back no Sound of a Blast itself, and the shift in pitch,
 * which follows from the place of the Release in the Tactical log.
 */
import type { BlastLook, Delivery, PieceRubble } from '../../engine/index.ts';
import { playReplaySound } from '../sound-player.ts';
import { heardTogether, type SoundMoment } from '../sounds.ts';

/** What is heard of one Explosive: the `BlastEffect` of the Map view holds all of it. */
export interface HeardExplosive {
  /** The place of its Release in the Tactical log, which shifts the pitch of its Sounds. */
  readonly index: number;
  readonly delivery: Delivery;
  readonly look: BlastLook;
  /** When its Release took effect, and when it bursts, in Time Units of the Tactical combat. */
  readonly releasedAt: number;
  readonly burstsAt: number;
  /** Whether the Tactical log holds its Blast. */
  readonly burst: boolean;
  /**
   * Each `breaks_as` of the PieceMaterials of the Voxels its Blast broke, with `glass` also where it only shattered
   * glass.
   */
  readonly broke: readonly PieceRubble[];
  /** Whether its Blast made at least one Piece fall. */
  readonly fell: boolean;
  /** For how many Time Units the Tiles its Blast set burning burn, or null when it set none burning. */
  readonly burns: number | null;
}

/** SOUNDS, Tactical combat Sounds, Breaking: `break-wood` and `break-metal` are heard this many Time Units after the Blast. */
export const BREAK_AFTER = 1;
/** SOUNDS, Tactical combat Sounds, Rubble: `rubble` is heard this many Time Units after the Blast. */
export const RUBBLE_AFTER = 2;
/** SOUNDS, Tactical combat Sounds, Flames: `flames` is heard again every this many Time Units. */
export const FLAMES_EVERY = 15;

/** One moment of an Explosive that is heard: when, in Time Units of the Tactical combat, and the Sound name. */
export interface ExplosiveMoment {
  readonly at: number;
  readonly sound: string;
}

/**
 * SOUNDS, Tactical combat Sounds: the moments of one Explosive and the Sound of each: the `release-` Sound of its
 * `delivery` as its Release takes effect; and once it has burst, the `blast-` Sound of its `blast` as it bursts,
 * `break-glass` with it where its Blast broke or shattered glass, `break-wood` and `break-metal` 1 Time Unit later
 * where it broke what is made of wood or of metal, `rubble` once 2 Time Units later when its Blast made a Piece fall,
 * and `flames` as its Blast leaves Burning Tiles and again every 15 Time Units while one of them burns.
 */
export function explosiveMoments(explosive: HeardExplosive): ExplosiveMoment[] {
  const moments: ExplosiveMoment[] = [{ at: explosive.releasedAt, sound: `release-${explosive.delivery}` }];
  if (!explosive.burst) {
    return moments;
  }
  moments.push({ at: explosive.burstsAt, sound: `blast-${explosive.look}` });
  if (explosive.broke.includes('glass')) {
    moments.push({ at: explosive.burstsAt, sound: 'break-glass' });
  }
  for (const made of ['wood', 'metal'] as const) {
    if (explosive.broke.includes(made)) {
      moments.push({ at: explosive.burstsAt + BREAK_AFTER, sound: `break-${made}` });
    }
  }
  if (explosive.fell) {
    moments.push({ at: explosive.burstsAt + RUBBLE_AFTER, sound: 'rubble' });
  }
  if (explosive.burns !== null) {
    for (let after = 0; after < explosive.burns; after += FLAMES_EVERY) {
      moments.push({ at: explosive.burstsAt + after, sound: 'flames' });
    }
  }
  return moments;
}

/**
 * SOUNDS, Tactical combat Sounds: the Sounds heard of the Explosives as the time of a Tactical combat that is played
 * moves on from `from` to `to`, in Time Units, with the place of the Release each belongs to: each moment after `from`
 * and no later than `to`. Of the Sounds of one Sound name that start together only one is heard.
 *
 * An Explosive that is shown without being played plays no Sound: whoever shows a paused Tactical combat, or one whose
 * slider is dragged, asks for nothing.
 */
export function blastSoundsBetween(
  explosives: readonly HeardExplosive[],
  from: number,
  to: number,
): SoundMoment[] {
  const starting: SoundMoment[] = [];
  for (const explosive of explosives) {
    // Nothing of an Explosive is heard before its Release takes effect.
    if (explosive.releasedAt > to) {
      continue;
    }
    for (const moment of explosiveMoments(explosive)) {
      if (moment.at > from && moment.at <= to) {
        starting.push({ sound: moment.sound, attack: explosive.index });
      }
    }
  }
  return heardTogether(starting);
}

/**
 * SOUNDS, Tactical combat Sounds: plays the Sounds of the Explosives of a Tactical combat as its time moves on from
 * `from` to `to` while it runs or its replay plays. Each is played as a Quick combat replay Sound is, at the pitch of
 * its Release, so that at most 6 of them and of those play at the same time, beside the `blast-` Sounds, which all
 * play.
 */
export function playBlastSounds(
  explosives: readonly HeardExplosive[],
  from: number,
  to: number,
  play: (sound: string, place: number) => void = playReplaySound,
): void {
  for (const heard of blastSoundsBetween(explosives, from, to)) {
    play(heard.sound, heard.attack);
  }
}
