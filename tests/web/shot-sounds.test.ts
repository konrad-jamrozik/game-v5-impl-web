/**
 * Tests of SOUNDS, Tactical combat Sounds: which Sounds a Fire plays and when, what is heard as the time of a Tactical
 * combat moves on, and that the limits on Combat replay Sounds hold for them.
 */
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { shotFamily, type ShotKind } from '../../src/web/combat-replay.ts';
import { SHOT_KINDS } from '../../src/web/combat-v2/figure-parts.ts';
import { landsAfter, type ShotEffect } from '../../src/web/combat-v2/shot-effects.ts';
import {
  fireMoments,
  playShotSounds,
  shotSoundsBetween,
  type HeardShot,
} from '../../src/web/combat-v2/shot-sounds.ts';
import {
  KINETIC_MISS,
  REPLAY_SOUNDS,
  REPLAY_SOUND_LIMIT,
  replaySoundName,
  replaySoundRate,
} from '../../src/web/sounds.ts';

const SHOTS: readonly ShotKind[] = SHOT_KINDS;
const KINETIC = SHOTS.filter((shot) => shotFamily(shot) === 'kinetic');
const ENERGY = SHOTS.filter((shot) => shotFamily(shot) === 'energy');

/** SOUNDS, Sound set: `shot-` followed by the `shot` with a hyphen for each underscore. */
const shotSound = (shot: ShotKind): string => `shot-${shot.replaceAll('_', '-')}`;

const heardShot = (values: Partial<HeardShot> = {}): HeardShot => ({
  firedAt: 10,
  shot: 'rifle',
  hit: true,
  index: 4,
  ...values,
});

describe('SOUNDS: Tactical combat Sounds, the Sounds of a Fire', () => {
  it('plays the shot Sound of the Weapon once, at the Fire', () => {
    for (const shot of SHOTS) {
      for (const hit of [true, false]) {
        const moments = fireMoments(shot, hit);
        expect(moments[0]).toEqual({ after: 0, sound: shotSound(shot) });
        // Once for each Fire, e.g. also for a machine gun, whose every round is a Fire of its own.
        expect(moments.filter((moment) => moment.sound.startsWith('shot-'))).toHaveLength(1);
      }
    }
  });

  it('plays the hit Sound of a kinetic shot or of an energy shot as the shot lands on the target', () => {
    for (const shot of KINETIC) {
      expect(fireMoments(shot, true).slice(1)).toEqual([{ after: landsAfter(shot), sound: 'hit-kinetic' }]);
      // A round is heard to land later than it is heard to fire.
      expect(landsAfter(shot)).toBeGreaterThan(0);
    }
    for (const shot of ENERGY) {
      expect(fireMoments(shot, true).slice(1)).toEqual([{ after: 0, sound: 'hit-energy' }]);
    }
  });

  it('plays a kinetic miss as a kinetic shot passes the target, and nothing more for an energy shot that misses', () => {
    for (const shot of KINETIC) {
      expect(fireMoments(shot, false).slice(1)).toEqual([{ after: landsAfter(shot), sound: KINETIC_MISS }]);
    }
    for (const shot of ENERGY) {
      expect(fireMoments(shot, false)).toHaveLength(1);
    }
  });

  it('names only Sounds of the Sound set', () => {
    for (const shot of SHOTS) {
      for (const hit of [true, false]) {
        for (const index of [0, 1, 2, 3]) {
          const fired = heardShot({ shot, hit, index });
          for (const heard of shotSoundsBetween([fired], fired.firedAt - 1, fired.firedAt + 20)) {
            expect(REPLAY_SOUNDS.has(heard.sound)).toBe(true);
          }
        }
      }
    }
  });
});

describe('SOUNDS: Tactical combat Sounds, as the Tactical combat plays', () => {
  it('is heard as the time passes a moment of a Fire, and not again after it', () => {
    const fired = heardShot();
    const lands = fired.firedAt + landsAfter(fired.shot);
    expect(shotSoundsBetween([fired], 0, 9.9)).toEqual([]);
    expect(shotSoundsBetween([fired], 9.9, 10)).toEqual([{ sound: 'shot-rifle', attack: fired.index }]);
    expect(shotSoundsBetween([fired], 10, lands)).toEqual([{ sound: 'hit-kinetic', attack: fired.index }]);
    expect(shotSoundsBetween([fired], lands, 40)).toEqual([]);
    // Played frame after frame, each of its Sounds is heard once, in its order.
    const heard: string[] = [];
    for (let frame = 0; frame < 80; frame += 1) {
      heard.push(...shotSoundsBetween([fired], frame / 4, (frame + 1) / 4).map((item) => item.sound));
    }
    expect(heard).toEqual(['shot-rifle', 'hit-kinetic']);
    // A step that passes both moments at once hears both.
    expect(shotSoundsBetween([fired], 0, 40).map((item) => item.sound)).toEqual([
      'shot-rifle',
      'hit-kinetic',
    ]);
  });

  it('takes a shot as the Map view draws it', () => {
    const drawn: ShotEffect = {
      firedAt: 3,
      muzzle: { x: 0.5, y: 1.25, z: 0.5 },
      target: { x: 0.5, y: 1, z: 6.5 },
      shot: 'laser_rifle',
      hit: true,
      stopped: false,
      first: true,
      damage: 12,
      index: 9,
      targetId: 'target',
      harm: null,
    };
    // A beam lands at once, so both of its Sounds start at the Fire.
    expect(shotSoundsBetween([drawn], 2.9, 3)).toEqual([
      { sound: 'shot-laser-rifle', attack: 9 },
      { sound: 'hit-energy', attack: 9 },
    ]);
  });

  it('plays no Sound for a Fire that is shown without being played', () => {
    const fired = heardShot();
    // A paused Tactical combat stays at its time, and a slider dragged back moves it the other way.
    expect(shotSoundsBetween([fired], 10, 10)).toEqual([]);
    expect(shotSoundsBetween([fired], 30, 5)).toEqual([]);
  });

  it('plays only one of the Sounds of one Sound name that start at the same moment', () => {
    const volley: HeardShot[] = [
      heardShot({ firedAt: 5, index: 7, hit: true }),
      heardShot({ firedAt: 5, index: 8, hit: false }),
      heardShot({ firedAt: 5, index: 9, hit: false }),
      heardShot({ firedAt: 5, index: 10, shot: 'laser_rifle', hit: true }),
    ];
    // Three rifles and a laser rifle fire together: the rifles are heard as one.
    expect(shotSoundsBetween(volley, 4, 5)).toEqual([
      { sound: 'shot-rifle', attack: 7 },
      { sound: 'shot-laser-rifle', attack: 10 },
      { sound: 'hit-energy', attack: 10 },
    ]);
    // Their rounds land together: one hit, and of the two misses the one of the first Fire that missed.
    expect(shotSoundsBetween(volley, 5, 5 + landsAfter('rifle'))).toEqual([
      { sound: 'hit-kinetic', attack: 7 },
      { sound: replaySoundName(KINETIC_MISS, 8), attack: 8 },
    ]);
  });

  it('chooses among the three Sounds of a kinetic miss by the place of the Fire in the Tactical log', () => {
    const lands = landsAfter('rifle');
    const heard = Array.from({ length: 30 }, (_, index) => {
      const missed = heardShot({ hit: false, index });
      const sounds = shotSoundsBetween([missed], missed.firedAt, missed.firedAt + lands);
      expect(sounds).toEqual([{ sound: replaySoundName(KINETIC_MISS, index), attack: index }]);
      return sounds[0]!.sound;
    });
    expect(new Set(heard)).toEqual(new Set(['miss-kinetic-1', 'miss-kinetic-2', 'miss-kinetic-3']));
  });

  it('plays each Sound it hears with the place of its Fire, which shifts its pitch', () => {
    const shots = [
      heardShot({ firedAt: 5, index: 7 }),
      heardShot({ firedAt: 5.5, index: 8, shot: 'laser_pistol' }),
    ];
    const played: [string, number][] = [];
    playShotSounds(shots, 4, 6, (sound, place) => played.push([sound, place]));
    expect(played).toEqual(shotSoundsBetween(shots, 4, 6).map((heard) => [heard.sound, heard.attack]));
    expect(played).toEqual([
      ['shot-rifle', 7],
      ['hit-kinetic', 7],
      ['shot-laser-pistol', 8],
      ['hit-energy', 8],
    ]);
    // Nothing is played while the time stands still.
    playShotSounds(shots, 6, 6, () => {
      throw new Error('no Sound may play');
    });
  });
});

/** A stand-in for the audio element of the browser, which records each Sound that would play. */
class FakeAudio {
  static made: FakeAudio[] = [];
  volume = 1;
  preservesPitch = true;
  playbackRate = 1;
  readonly url: string;
  private readonly listeners = new Map<string, () => void>();

  constructor(url: string) {
    this.url = url;
    FakeAudio.made.push(this);
  }

  addEventListener(type: string, listener: () => void): void {
    this.listeners.set(type, listener);
  }

  play(): Promise<void> {
    return Promise.resolve();
  }

  /** The Sound has played to its end. */
  end(): void {
    this.listeners.get('ended')?.();
  }
}

describe('SOUNDS: Tactical combat Sounds, the limits on Combat replay Sounds', () => {
  const browser = globalThis as { Audio?: unknown };

  afterEach(() => {
    for (const audio of FakeAudio.made) {
      audio.end();
    }
    FakeAudio.made = [];
    delete browser.Audio;
  });

  it('plays at most 6 Sounds at the same time, each at the pitch of its Fire', () => {
    browser.Audio = FakeAudio;
    // Every Weapon fires at the same moment, each with a Sound name of its own, so that only the limit holds one back.
    const volley = SHOTS.map((shot, place): HeardShot => ({
      firedAt: 5,
      shot,
      hit: false,
      index: place + 20,
    }));
    expect(shotSoundsBetween(volley, 4, 5)).toHaveLength(SHOTS.length);
    expect(SHOTS.length).toBeGreaterThan(REPLAY_SOUND_LIMIT);
    expect(REPLAY_SOUND_LIMIT).toBe(6);

    playShotSounds(volley, 4, 5);
    const first = volley.slice(0, REPLAY_SOUND_LIMIT);
    expect(FakeAudio.made).toHaveLength(REPLAY_SOUND_LIMIT);
    FakeAudio.made.forEach((audio, place) => {
      expect(audio.url).toContain(shotSound(first[place]!.shot));
      // Up to 6% lower or higher than authored, by the place of its Fire in the Tactical log.
      expect(audio.playbackRate).toBe(replaySoundRate(first[place]!.index));
      expect(audio.preservesPitch).toBe(false);
    });

    // While those play no further Sound starts, and one starts once one of them has ended.
    playShotSounds([heardShot({ firedAt: 6 })], 5, 6);
    expect(FakeAudio.made).toHaveLength(REPLAY_SOUND_LIMIT);
    FakeAudio.made[0]!.end();
    playShotSounds([heardShot({ firedAt: 6 })], 5, 6);
    expect(FakeAudio.made).toHaveLength(REPLAY_SOUND_LIMIT + 1);
    expect(FakeAudio.made.at(-1)!.url).toContain('shot-rifle');
  });
});
