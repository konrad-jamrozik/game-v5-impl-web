/**
 * Tests of SOUNDS, Tactical combat Sounds, for Explosives: which Sounds an Explosive plays and when, what is heard as
 * the time of a Tactical combat moves on, and that the limits on Combat replay Sounds hold for them.
 */
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { TICK, TIME_UNIT } from '../../src/engine/index.ts';
import {
  FLAMES_EVERY,
  RUBBLE_AFTER,
  blastSoundsBetween,
  explosiveMoments,
  playBlastSounds,
  type ExplosiveMoment,
  type HeardExplosive,
} from '../../src/web/combat-v2/blast-sounds.ts';
import { blastEffectsOf } from '../../src/web/combat-v2/combat-model.ts';
import { playShotSounds } from '../../src/web/combat-v2/shot-sounds.ts';
import { playReplaySound } from '../../src/web/sound-player.ts';
import {
  EXPLOSIVE_SOUNDS,
  REPLAY_SOUNDS,
  REPLAY_SOUND_LIMIT,
  SOUND,
  replaySoundRate,
} from '../../src/web/sounds.ts';
import {
  PIECES,
  TEST_INCENDIARY,
  after,
  at,
  begunByHand,
  field,
  ordered,
  scene,
} from '../helpers/tactical-combat.ts';

/** A Frag grenade that was thrown at 5 Time Units and burst at 19, and did nothing unless `values` say otherwise. */
const heard = (values: Partial<HeardExplosive> = {}): HeardExplosive => ({
  index: 4,
  delivery: 'thrown',
  look: 'frag',
  releasedAt: 5,
  burstsAt: 19,
  burst: true,
  broke: [],
  fell: false,
  burns: null,
  ...values,
});

const sounds = (explosives: readonly HeardExplosive[], from: number, to: number): string[] =>
  blastSoundsBetween(explosives, from, to).map((moment) => moment.sound);

describe('SOUNDS: Tactical combat Sounds, the Sounds of an Explosive', () => {
  it('Release: plays the release Sound of its delivery as its Release takes effect', () => {
    for (const delivery of ['thrown', 'launched', 'set'] as const) {
      expect(explosiveMoments(heard({ delivery, burst: false }))).toEqual([
        { at: 5, sound: `release-${delivery}` },
      ]);
    }
  });

  it('Blast: plays the blast Sound of its blast as it bursts, and none before the Tactical log holds its Blast', () => {
    for (const look of ['frag', 'incendiary', 'rocket', 'charge'] as const) {
      expect(explosiveMoments(heard({ look }))).toEqual([
        { at: 5, sound: 'release-thrown' },
        { at: 19, sound: `blast-${look}` },
      ]);
      expect(explosiveMoments(heard({ look, burst: false, fell: true, burns: 70 }))).toHaveLength(1);
    }
  });

  it('Breaking: plays break-glass as the Blast bursts, and break-wood and break-metal 1 Time Unit after it', () => {
    const breaking = (broke: HeardExplosive['broke']): ExplosiveMoment[] =>
      explosiveMoments(heard({ broke })).filter((moment) => moment.sound.startsWith('break-'));
    expect(breaking([])).toEqual([]);
    // What breaks as masonry, as foliage, or as what is soft has no Sound of its own.
    expect(breaking(['masonry', 'foliage', 'soft'])).toEqual([]);
    expect(breaking(['glass'])).toEqual([{ at: 19, sound: 'break-glass' }]);
    expect(breaking(['metal', 'masonry', 'glass', 'wood'])).toEqual([
      { at: 19, sound: 'break-glass' },
      { at: 20, sound: 'break-wood' },
      { at: 20, sound: 'break-metal' },
    ]);
    // None before the Tactical log holds its Blast.
    expect(explosiveMoments(heard({ burst: false, broke: ['glass'] }))).toEqual([
      { at: 5, sound: 'release-thrown' },
    ]);
  });

  it('Rubble: plays rubble once, 2 Time Units after a Blast that made at least one Piece fall', () => {
    expect(RUBBLE_AFTER).toBe(2);
    expect(explosiveMoments(heard({ fell: true })).slice(2)).toEqual([{ at: 21, sound: 'rubble' }]);
    expect(explosiveMoments(heard({ fell: false })).some((moment) => moment.sound === 'rubble')).toBe(false);
  });

  it('Flames: plays flames once as a Blast leaves Burning Tiles, and again every 15 Time Units while one burns', () => {
    expect(FLAMES_EVERY).toBe(15);
    const flames = (burns: number | null): number[] =>
      explosiveMoments(heard({ look: 'incendiary', burns }))
        .filter((moment) => moment.sound === 'flames')
        .map((moment) => moment.at);
    expect(flames(null)).toEqual([]);
    // Tiles that burn for 70 Time Units: at the Blast, and 15, 30, 45, and 60 Time Units after it.
    expect(flames(70)).toEqual([19, 34, 49, 64, 79]);
    // Not at the moment at which the last of them ends, e.g. 30 Time Units after a Blast whose Tiles burn for 30.
    expect(flames(30)).toEqual([19, 34]);
    expect(flames(1)).toEqual([19]);
  });

  it('names only Sounds of the Sound set, which are played as the Combat replay Sounds are', () => {
    for (const delivery of ['thrown', 'launched', 'set'] as const) {
      for (const look of ['frag', 'incendiary', 'rocket', 'charge'] as const) {
        const all = { delivery, look, broke: ['wood', 'metal', 'glass'], fell: true, burns: 70 } as const;
        for (const moment of explosiveMoments(heard(all))) {
          expect(EXPLOSIVE_SOUNDS.has(moment.sound)).toBe(true);
          expect(REPLAY_SOUNDS.has(moment.sound)).toBe(false);
        }
      }
    }
    expect([...EXPLOSIVE_SOUNDS].sort()).toEqual(
      [
        'release-thrown',
        'release-launched',
        'release-set',
        'blast-frag',
        'blast-incendiary',
        'blast-rocket',
        'blast-charge',
        'break-wood',
        'break-metal',
        'break-glass',
        'rubble',
        'flames',
      ].sort(),
    );
  });
});

describe('SOUNDS: Tactical combat Sounds, Explosives as the Tactical combat plays', () => {
  it('is heard as the time passes a moment of an Explosive, and not again after it', () => {
    const thrown = heard({ fell: true });
    expect(sounds([thrown], 0, 4.9)).toEqual([]);
    expect(sounds([thrown], 4.9, 5)).toEqual(['release-thrown']);
    expect(sounds([thrown], 5, 18.9)).toEqual([]);
    expect(sounds([thrown], 18.9, 19)).toEqual(['blast-frag']);
    expect(sounds([thrown], 19, 21)).toEqual(['rubble']);
    expect(sounds([thrown], 21, 400)).toEqual([]);
    // Played frame after frame, each of its Sounds is heard once, in its order.
    const frames: string[] = [];
    for (let frame = 0; frame < 200; frame += 1) {
      frames.push(...sounds([thrown], frame / 4, (frame + 1) / 4));
    }
    expect(frames).toEqual(['release-thrown', 'blast-frag', 'rubble']);
  });

  it('plays flames again and again while the Tiles a Blast left burning burn', () => {
    const can = heard({ look: 'incendiary', burns: 70 });
    const frames: [number, string][] = [];
    for (let frame = 0; frame < 480; frame += 1) {
      for (const sound of sounds([can], frame / 4, (frame + 1) / 4)) {
        frames.push([(frame + 1) / 4, sound]);
      }
    }
    expect(frames).toEqual([
      [5, 'release-thrown'],
      [19, 'blast-incendiary'],
      [19, 'flames'],
      [34, 'flames'],
      [49, 'flames'],
      [64, 'flames'],
      [79, 'flames'],
    ]);
  });

  it('plays no Sound for an Explosive that is shown without being played', () => {
    const thrown = heard({ fell: true, burns: 70 });
    // A paused Tactical combat stays at its time, and a slider dragged back moves it the other way.
    for (const time of [5, 19, 21, 34]) {
      expect(sounds([thrown], time, time)).toEqual([]);
    }
    expect(sounds([thrown], 60, 2)).toEqual([]);
  });

  it('plays only one of the Sounds of one Sound name that start at the same moment', () => {
    const together = [
      heard({ index: 7, look: 'incendiary', burns: 70 }),
      heard({ index: 9, look: 'incendiary', burns: 70 }),
      heard({ index: 11, look: 'frag', fell: true }),
      heard({ index: 12, look: 'rocket', delivery: 'launched', fell: true }),
    ];
    expect(blastSoundsBetween(together, 4, 5)).toEqual([
      { sound: 'release-thrown', attack: 7 },
      { sound: 'release-launched', attack: 12 },
    ]);
    expect(blastSoundsBetween(together, 18, 19)).toEqual([
      { sound: 'blast-incendiary', attack: 7 },
      { sound: 'flames', attack: 7 },
      { sound: 'blast-frag', attack: 11 },
      { sound: 'blast-rocket', attack: 12 },
    ]);
    expect(blastSoundsBetween(together, 20, 21)).toEqual([{ sound: 'rubble', attack: 11 }]);
  });

  it('plays each Sound it hears with the place of its Release in the Tactical log, which shifts its pitch', () => {
    const explosives = [
      heard({ index: 7, fell: true }),
      heard({ index: 30, delivery: 'launched', look: 'rocket', releasedAt: 6, burstsAt: 20 }),
    ];
    const played: [string, number][] = [];
    playBlastSounds(explosives, 4, 21, (sound, place) => played.push([sound, place]));
    expect(played).toEqual(
      blastSoundsBetween(explosives, 4, 21).map((moment) => [moment.sound, moment.attack]),
    );
    expect(played).toEqual([
      ['release-thrown', 7],
      ['blast-frag', 7],
      ['rubble', 7],
      ['release-launched', 30],
      ['blast-rocket', 30],
    ]);
    // Nothing is played while the time stands still.
    playBlastSounds(explosives, 19, 19, () => {
      throw new Error('no Sound may play');
    });
  });

  it('hears the Explosives of a Tactical log as the Map view shows them', () => {
    // Agent 1 throws the Explosive that leaves flames at a Tile 6 Tiles east of it, in the open.
    const fight = begunByHand(
      scene(
        field(),
        [
          {
            tile: at(2, 2),
            setup: { name: 'Agent 1', explosives: { [TEST_INCENDIARY.id]: 1 } },
            values: { facing: 'east' },
          },
        ],
        [{ tile: at(11, 7), setup: { name: 'Soldier 1' }, values: { facing: 'west' } }],
      ),
    );
    const sent = ordered(fight, 'agents-1', { kind: 'bomb', explosive: TEST_INCENDIARY.id, tile: at(8, 2) });
    const bursts = TEST_INCENDIARY.releaseTime + TEST_INCENDIARY.flightTime! * 6;
    const releasedAt = TEST_INCENDIARY.releaseTime / TIME_UNIT;
    const burstsAt = bursts / TIME_UNIT;
    // Before its Release takes effect the Tactical log holds nothing of it, and nothing is heard.
    expect(blastEffectsOf(after(sent, TEST_INCENDIARY.releaseTime - TICK), PIECES)).toEqual([]);
    const underWay = blastEffectsOf(after(sent, TEST_INCENDIARY.releaseTime), PIECES);
    expect(sounds(underWay, 0, 400)).toEqual(['release-thrown']);
    const burst = blastEffectsOf(after(sent, bursts), PIECES);
    expect(burst).toHaveLength(1);
    expect(burst[0]).toMatchObject({
      delivery: 'thrown',
      look: 'incendiary',
      releasedAt,
      burstsAt,
      burst: true,
      burns: TEST_INCENDIARY.burnTime! / TIME_UNIT,
    });
    expect(blastSoundsBetween(burst, 0, burstsAt)).toEqual([
      { sound: 'release-thrown', attack: burst[0]!.index },
      { sound: 'blast-incendiary', attack: burst[0]!.index },
      { sound: 'flames', attack: burst[0]!.index },
    ]);
    // It is heard again every 15 Time Units while the Tiles burn: for 70 Time Units, 4 times more.
    const again: number[] = [];
    for (let step = 0; step < 200; step += 1) {
      for (const sound of sounds(burst, burstsAt + step, burstsAt + step + 1)) {
        expect(sound).toBe('flames');
        again.push(step + 1);
      }
    }
    expect(again).toEqual([15, 30, 45, 60]);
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

describe('SOUNDS: Tactical combat Sounds, Explosives under the limits on Combat replay Sounds', () => {
  const browser = globalThis as { Audio?: unknown };

  afterEach(() => {
    for (const audio of FakeAudio.made) {
      audio.end();
    }
    FakeAudio.made = [];
    delete browser.Audio;
  });

  it('plays the Sounds of an Explosive, each at the pitch of its Release', () => {
    browser.Audio = FakeAudio;
    playBlastSounds([heard({ index: 9, fell: true })], 4, 21);
    const names = ['release-thrown', 'blast-frag', 'rubble'];
    expect(FakeAudio.made).toHaveLength(names.length);
    FakeAudio.made.forEach((audio, place) => expect(audio.url).toContain(names[place]));
    for (const audio of FakeAudio.made) {
      // Up to 6% lower or higher than authored, by the place of its Release in the Tactical log.
      expect(audio.playbackRate).toBe(replaySoundRate(9));
      expect(audio.preservesPitch).toBe(false);
    }
  });

  it('plays at most 6 Sounds at the same time, those of Explosives and of Fires together', () => {
    browser.Audio = FakeAudio;
    expect(REPLAY_SOUND_LIMIT).toBe(6);
    // Four Explosives of four kinds burst at the same moment: four Sounds, each of a Sound name of its own.
    const blasts = (['frag', 'incendiary', 'rocket', 'charge'] as const).map((look, place) =>
      heard({ look, index: 40 + place }),
    );
    playBlastSounds(blasts, 18, 19);
    expect(FakeAudio.made).toHaveLength(4);
    // Two Fires are heard beside them, and no Sound more: neither a third Fire nor the rubble of a Blast.
    playShotSounds(
      [
        { firedAt: 19, shot: 'laser_rifle', hit: false, index: 50 },
        { firedAt: 19, shot: 'laser_pistol', hit: false, index: 51 },
        { firedAt: 19, shot: 'rifle', hit: false, index: 52 },
      ],
      18,
      19,
    );
    expect(FakeAudio.made).toHaveLength(REPLAY_SOUND_LIMIT);
    playBlastSounds([heard({ index: 44, fell: true })], 20, 21);
    expect(FakeAudio.made).toHaveLength(REPLAY_SOUND_LIMIT);
    // Once one of them has ended, the next Sound starts.
    FakeAudio.made[0]!.end();
    playBlastSounds([heard({ index: 44, fell: true })], 20, 21);
    expect(FakeAudio.made).toHaveLength(REPLAY_SOUND_LIMIT + 1);
    expect(FakeAudio.made.at(-1)!.url).toContain('rubble');
  });

  it('plays no Sound that is neither a Combat replay Sound nor a Sound of an Explosive', () => {
    browser.Audio = FakeAudio;
    // E.g. a Sound of a button, and a name that no Sound has.
    playReplaySound(SOUND.main, 0);
    playReplaySound('blast-none', 0);
    expect(FakeAudio.made).toEqual([]);
  });
});
