/** Tests of SOUNDS, Tactical combat Sounds, Blow: which Sound a Blow plays, and when. */
import { describe, expect, it } from 'vite-plus/test';
import type { TacticalCombatState } from '../../src/engine/index.ts';
import { playBlowSounds } from '../../src/web/tactical-combat/blow-sounds.ts';

/** A Tactical log with a Blow that hits at 5 Time Units, and at 8 two that hit and one that hits nobody. */
const STRUCK = {
  log: [
    { time: 50, kind: 'blow', harm: {} },
    { time: 80, kind: 'blow', harm: {} },
    { time: 80, kind: 'blow', harm: null },
    { time: 80, kind: 'blow', harm: {} },
  ],
} as unknown as TacticalCombatState;

/** The Sounds heard as the time moves on from `from` to `to`, each with the place of its Blow in the Tactical log. */
const heard = (from: number, to: number): [string, number][] => {
  const played: [string, number][] = [];
  playBlowSounds(STRUCK, from, to, (sound, place) => played.push([sound, place]));
  return played;
};

describe('SOUNDS: Tactical combat Sounds, Blow', () => {
  it('plays hit-blow as a Blow that hits takes effect, and miss-blow as one that hits nobody does, each once', () => {
    expect(heard(0, 4.9)).toEqual([]);
    expect(heard(4.9, 5)).toEqual([['hit-blow', 0]]);
    expect(heard(5, 7.9)).toEqual([]);
    expect(heard(7.9, 8)).toContainEqual(['miss-blow', 2]);
    expect(heard(8, 20)).toEqual([]);
  });

  it('plays one Sound of a Sound name at one moment', () => {
    expect(heard(7.9, 8)).toEqual([
      ['hit-blow', 1],
      ['miss-blow', 2],
    ]);
  });
});
