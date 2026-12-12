/// <reference types="vite/client" />
/**
 * SOUNDS, Playing a Sound: plays the Sound set in the browser, one new audio element per Sound, so that a Sound plays
 * over the music and over any Sound already playing. Every failure is silent: a missing file, a file that cannot be
 * played, and a Sound the browser withholds before the first interaction, which is never played later.
 */
import {
  buttonSound,
  REPLAY_SOUND_LIMIT,
  REPLAY_SOUNDS,
  replaySoundRate,
  soundGain,
  soundName,
  TACTICAL_SOUNDS,
  type SoundName,
} from './sounds.ts';

/** PLACE, Sounds in an Implementation: the copy of the Sound set in assets/sounds/, served by the Game build. */
const FILES = import.meta.glob<string>('../../assets/sounds/*.{wav,opus,mp3}', {
  eager: true,
  query: '?url',
  import: 'default',
});

const URLS: ReadonlyMap<string, string> = new Map(
  Object.entries(FILES).map(([path, url]) => [soundName(path), url]),
);

let soundsOn = true;
let soundsVolume = 100;

/** SOUNDS, Sound settings: a change applies to the Sounds that start after it. */
export function configureSounds(on: boolean, volume: number): void {
  soundsOn = on;
  soundsVolume = volume;
}

/**
 * Plays a Sound once, from its beginning to its end, over the music and any Sound already playing. `at` plays it at
 * that Sounds volume whatever Sounds on holds, for a Sound that answers a change of the Sound settings themselves
 * before the stored settings reach this player, under SOUNDS, Main click and Sound settings.
 */
export function playSound(name: SoundName, at?: { readonly volume: number }): void {
  const url = URLS.get(name);
  if ((at === undefined && !soundsOn) || url === undefined || typeof Audio === 'undefined') {
    return;
  }
  const audio = new Audio(url);
  audio.volume = soundGain(at?.volume ?? soundsVolume);
  audio.play().catch(() => {
    // SOUNDS, Playing a Sound: a Sound that cannot play is silent.
  });
}

/** The audio elements by which the files of Sounds are fetched ahead, by the Sound, so that each is fetched once. */
const loadedAhead = new Map<string, HTMLAudioElement>();

/**
 * Has the browser fetch the files of Sounds before they first play, so that the first of them starts on time rather
 * than once its file has come, e.g. the Sounds of the Explosives before the first Blast of a Tactical combat. Nothing
 * is fetched while Sounds are off.
 */
export function loadSoundsAhead(names: Iterable<string>): void {
  if (!soundsOn || typeof Audio === 'undefined') {
    return;
  }
  for (const name of names) {
    const url = URLS.get(name);
    if (url !== undefined && !loadedAhead.has(name)) {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.src = url;
      loadedAhead.set(name, audio);
    }
  }
}

/** The Combat replay Sounds that are playing. */
const replaySounds = new Set<HTMLAudioElement>();

/**
 * SOUNDS, Combat replay Sounds: plays one Sound of an attack that the Combat replay plays, at the pitch of that
 * attack, unless as many Combat replay Sounds as may play at the same time are playing already. Tactical combat
 * Sounds: each is played the same way, e.g. that of an Explosive at the pitch of its Release, and counts among them.
 */
export function playReplaySound(name: string, attack: number): void {
  const url = REPLAY_SOUNDS.has(name) || TACTICAL_SOUNDS.has(name) ? URLS.get(name) : undefined;
  if (
    !soundsOn ||
    url === undefined ||
    typeof Audio === 'undefined' ||
    replaySounds.size >= REPLAY_SOUND_LIMIT
  ) {
    return;
  }
  const audio = new Audio(url);
  audio.volume = soundGain(soundsVolume);
  // A changed rate changes the pitch with it, as a Sound played faster on tape would.
  audio.preservesPitch = false;
  audio.playbackRate = replaySoundRate(attack);
  const done = () => {
    replaySounds.delete(audio);
  };
  audio.addEventListener('ended', done);
  audio.addEventListener('error', done);
  replaySounds.add(audio);
  audio.play().catch(done);
}

/**
 * SOUNDS, Main click and Go back: every enabled button plays the Sound its `data-sound` attribute names, `main-click`
 * when it names none. Listening in the capture phase plays the Sound before the engine answers.
 */
export function installButtonSounds(target: Document): () => void {
  const onClick = (event: MouseEvent) => {
    const button = event.target instanceof Element ? event.target.closest('button') : null;
    if (button === null || button.disabled) {
      return;
    }
    const name = buttonSound(button.getAttribute('data-sound'));
    if (name !== null) {
      playSound(name);
    }
  };
  target.addEventListener('click', onClick, true);
  return () => {
    target.removeEventListener('click', onClick, true);
  };
}
