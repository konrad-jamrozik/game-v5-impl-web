/// <reference types="vite/client" />
/**
 * SOUNDS, Playing a Sound: plays the Sound set in the browser, one new audio element per Sound, so that a Sound plays
 * over the music and over any Sound already playing. Every failure is silent: a missing file, a file that cannot be
 * played, and a Sound the browser withholds before the first interaction, which is never played later.
 */
import {
  BLAST_SOUND_LIMIT,
  buttonSound,
  isBlastSound,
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

/** How loud a Sound is that starts now, from 0 to 1, for one that no file holds; 0 while Sounds are off. */
export const soundLevel = (): number => (soundsOn ? soundGain(soundsVolume) : 0);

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

/**
 * Silence as a file: a WAV file of samples of 8 bits, of which every three silent ones read `gICA`. It is 4 seconds
 * long, since a browser shows its own media controls for a sound of more than 5.
 */
const SILENCE = `data:audio/wav;base64,UklGRiZ9AABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQJ9AACA${'gICA'.repeat(10_667)}`;

let silence: HTMLAudioElement | null = null;

/**
 * SOUNDS, Tactical combat Sounds: the Sound of a Fire starts at the Fire. A browser closes its sound output some
 * seconds after the last sound, and a Sound that has to open it again starts about 0.3 seconds late, e.g. that of the
 * first Fire of a fight in which the sides first walk for 20 seconds. So whoever plays a fight keeps the output open
 * for as long as it is played, by playing silence over and over.
 */
export function keepSoundOutputOpen(open: boolean): void {
  if (!open || !soundsOn || typeof Audio === 'undefined') {
    silence?.pause();
    return;
  }
  if (silence === null) {
    silence = new Audio(SILENCE);
    silence.loop = true;
  }
  silence.play().catch(() => {
    // SOUNDS, Playing a Sound: where the output stays closed, a Sound is late rather than missing.
  });
}

/** The Quick combat replay Sounds that are playing and count among those that may play at the same time. */
const replaySounds = new Set<HTMLAudioElement>();

/** The `blast-` Sounds that are playing, in the order in which they started. */
const blastSounds = new Set<HTMLAudioElement>();

/**
 * SOUNDS, Quick combat replay Sounds: plays one Sound of an attack that the Quick combat replay plays, at the pitch of
 * that attack, unless as many Quick combat replay Sounds as may play at the same time are playing already. Tactical
 * combat Sounds: each is played the same way, e.g. that of an Explosive at the pitch of its Release, and counts among
 * them, but for that of a Blast, which is always played, does not count, and where too many Blasts are playing stops
 * the first.
 */
export function playReplaySound(name: string, attack: number): void {
  const url = REPLAY_SOUNDS.has(name) || TACTICAL_SOUNDS.has(name) ? URLS.get(name) : undefined;
  const blast = isBlastSound(name);
  if (
    !soundsOn ||
    url === undefined ||
    typeof Audio === 'undefined' ||
    (!blast && replaySounds.size >= REPLAY_SOUND_LIMIT)
  ) {
    return;
  }
  const playing = blast ? blastSounds : replaySounds;
  if (blast && blastSounds.size >= BLAST_SOUND_LIMIT) {
    const [first] = blastSounds;
    if (first !== undefined) {
      first.pause();
      blastSounds.delete(first);
    }
  }
  const audio = new Audio(url);
  audio.volume = soundGain(soundsVolume);
  // A changed rate changes the pitch with it, as a Sound played faster on tape would.
  audio.preservesPitch = false;
  audio.playbackRate = replaySoundRate(attack);
  const done = () => {
    playing.delete(audio);
  };
  audio.addEventListener('ended', done);
  audio.addEventListener('error', done);
  playing.add(audio);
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
