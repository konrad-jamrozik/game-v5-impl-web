/**
 * Text made short without loss, for the setup seeds that somebody copies, pastes, or opens from a link. It is written
 * out because the engine also runs where no `CompressionStream` is defined, and because that one answers only later.
 *
 * A text is told step by step: one character, or a copy of characters that came before, i.e. how many of them and how far
 * back. A step is told in bits, and an arithmetic coder spends the less on a bit the surer it was of it. It learns how
 * sure to be as it goes along, so no table goes with the text, which matters for a text of a few hundred characters.
 * Writer and reader learn alike, so the same functions tell a step to either.
 */
import { fromBase64Url, toBase64Url } from './base64url.ts';

/** The longest text it takes, so that a damaged one keeps nobody waiting. */
export const COMPACT_TEXT_MOST = 2_000_000;

/** Every character of a text lies below this. */
const CHARACTERS = 128;
const CHARACTER_BITS = 7;

/** How sure a coder is that a bit is 1: from 0 to this. */
const CERTAIN = 4096;
/** A bit takes this part of the way that is left to certainty, as a shift. */
const LEARNING = 4;

/** The shortest copy, and the longest. */
const COPY_LEAST = 3;
const COPY_BITS = 8;
const COPY_MOST = COPY_LEAST + (1 << COPY_BITS) - 1;
/** A distance is told by how many bits it has, in so many bits, and then by those bits. */
const DISTANCE_BITS = 5;
const DISTANCE_BITS_MOST = 1 << DISTANCE_BITS;
/** A copy this short pays only when it lies no further back than this. */
const SHORT_COPY_REACH: Readonly<Record<number, number>> = { 3: 300, 4: 6000 };

/** What takes a bit from a writer, or gives one to a reader; `at` is what the bit is about. */
type Bit = (sure: Uint16Array, at: number, bit: number) => number;

/** What a coder has learnt: for each thing that a bit is about, how sure it is that the bit is 1. */
const learner = (size: number): Uint16Array => new Uint16Array(size).fill(CERTAIN / 2);

const learnt = (sure: Uint16Array, at: number, bit: number): void => {
  const now = sure[at] ?? 0;
  sure[at] = bit === 1 ? now + ((CERTAIN - now) >> LEARNING) : now - (now >> LEARNING);
};

/** Where the span from `low` to `high` is cut for a bit: up to there it is 1. A coder is never wholly sure. */
function cutOf(low: number, high: number, sure: number): number {
  const span = high - low;
  const part = Math.min(CERTAIN - 1, Math.max(1, sure));
  return low + Math.floor(span / CERTAIN) * part + Math.floor(((span % CERTAIN) * part) / CERTAIN);
}

const sameTop = (low: number, high: number): boolean => low >>> 24 === high >>> 24;

/** Writes bits as characters below 256. */
function bitWriter(): { readonly bit: Bit; readonly end: () => string } {
  let low = 0;
  let high = 0xffffffff;
  const out: string[] = [];
  return {
    bit: (sure, at, bit) => {
      const cut = cutOf(low, high, sure[at] ?? 0);
      if (bit === 1) {
        high = cut;
      } else {
        low = cut + 1;
      }
      learnt(sure, at, bit);
      while (sameTop(low, high)) {
        out.push(String.fromCharCode(high >>> 24));
        low = (low << 8) >>> 0;
        high = ((high << 8) | 255) >>> 0;
      }
      return bit;
    },
    // Whatever follows, the first character after `low` that is greater than its own lies within the span.
    end: () => `${out.join('')}${String.fromCharCode((low >>> 24) + 1)}`,
  };
}

/** Reads them again; after the last character it reads zeros. */
function bitReader(text: string, from: number): Bit {
  let low = 0;
  let high = 0xffffffff;
  let place = from;
  let held = 0;
  const next = (): number => {
    const code = place < text.length ? text.charCodeAt(place) & 255 : 0;
    place += 1;
    return code;
  };
  for (let count = 0; count < 4; count += 1) {
    held = ((held << 8) | next()) >>> 0;
  }
  return (sure, at) => {
    const cut = cutOf(low, high, sure[at] ?? 0);
    const bit = held <= cut ? 1 : 0;
    if (bit === 1) {
      high = cut;
    } else {
      low = cut + 1;
    }
    learnt(sure, at, bit);
    while (sameTop(low, high)) {
      low = (low << 8) >>> 0;
      high = ((high << 8) | 255) >>> 0;
      held = ((held << 8) | next()) >>> 0;
    }
    return bit;
  };
}

/** One step of a text: a character, or a copy of `length` characters from `distance` characters back. */
type Step =
  | { readonly length: 0; readonly character: number }
  | { readonly length: number; readonly distance: number };

/**
 * Tells the steps of a text to a writer, or has them told by a reader, which takes nothing from the step it is given.
 * `before` is the character before the step.
 */
function stepTeller(bit: Bit): (step: Step, before: number) => Step {
  const copies = learner(4);
  const characters = learner(CHARACTERS * CHARACTERS);
  const lengths = learner(1 << COPY_BITS);
  const again = learner(2);
  const sizes = learner(4 * DISTANCE_BITS_MOST);
  const parts = learner(DISTANCE_BITS_MOST * DISTANCE_BITS_MOST);
  /** Whether each of the last two steps was a copy, and how far back the last copy lay. */
  let last = 0;
  let lastDistance = 0;
  /** A number of so many bits, from its highest bit on, each told by those before it. */
  const number = (sure: Uint16Array, from: number, bits: number, value: number): number => {
    let told = 1;
    for (let shift = bits - 1; shift >= 0; shift -= 1) {
      told = told * 2 + bit(sure, from + told, (value >> shift) & 1);
    }
    return told - (1 << bits);
  };
  const distanceOf = (length: number, distance: number): number => {
    if (bit(again, last & 1, distance === lastDistance ? 1 : 0) === 1) {
      return lastDistance;
    }
    const context = Math.min(3, length - COPY_LEAST) * DISTANCE_BITS_MOST;
    const size = number(sizes, context, DISTANCE_BITS, 31 - Math.clz32(distance | 1));
    let told = 1;
    for (let shift = size - 1; shift >= 0; shift -= 1) {
      told = told * 2 + bit(parts, size * DISTANCE_BITS_MOST + shift, (distance >> shift) & 1);
    }
    return told;
  };
  return (step, before) => {
    const isCopy = bit(copies, last, step.length > 0 ? 1 : 0) === 1;
    if (!isCopy) {
      last = (last << 1) & 3;
      const character = 'character' in step ? step.character : 0;
      return { length: 0, character: number(characters, before * CHARACTERS, CHARACTER_BITS, character) };
    }
    const length = COPY_LEAST + number(lengths, 0, COPY_BITS, step.length - COPY_LEAST);
    const distance = distanceOf(length, 'distance' in step ? step.distance : 0);
    last = ((last << 1) | 1) & 3;
    lastDistance = distance;
    return { length, distance };
  };
}

/** How many places with the same three characters it looks at for the longest copy. */
const PLACES_MOST = 96;

/** The steps of a text: at each place the longest copy that pays, unless the next place has a longer one. */
function stepsOf(text: string): Step[] {
  /** The last place at which each three characters stood, and for each place the one before it. */
  const latest = new Map<string, number>();
  const earlier = new Int32Array(text.length).fill(-1);
  const noted = (place: number): void => {
    const key = text.slice(place, place + COPY_LEAST);
    if (key.length === COPY_LEAST) {
      earlier[place] = latest.get(key) ?? -1;
      latest.set(key, place);
    }
  };
  const longestAt = (place: number): { length: number; distance: number } => {
    let best = { length: 0, distance: 0 };
    let from = latest.get(text.slice(place, place + COPY_LEAST)) ?? -1;
    for (let looked = 0; from >= 0 && looked < PLACES_MOST; looked += 1) {
      let length = 0;
      while (
        length < COPY_MOST &&
        place + length < text.length &&
        text.charCodeAt(from + length) === text.charCodeAt(place + length)
      ) {
        length += 1;
      }
      const distance = place - from;
      if (length > best.length && distance <= (SHORT_COPY_REACH[length] ?? COMPACT_TEXT_MOST)) {
        best = { length, distance };
      }
      from = earlier[from] ?? -1;
    }
    return best.length >= COPY_LEAST ? best : { length: 0, distance: 0 };
  };
  const steps: Step[] = [];
  let place = 0;
  let found = longestAt(0);
  while (place < text.length) {
    noted(place);
    const next = longestAt(place + 1);
    if (found.length === 0 || next.length > found.length) {
      steps.push({ length: 0, character: text.charCodeAt(place) });
      place += 1;
      found = next;
      continue;
    }
    steps.push(found);
    for (let passed = 1; passed < found.length; passed += 1) {
      noted(place + passed);
    }
    place += found.length;
    found = longestAt(place);
  }
  return steps;
}

/** A number that another text hardly ever has: FNV-1a over its characters, of which 24 bits are kept. */
function markOf(text: string): number {
  let mark = 0x811c9dc5;
  for (let place = 0; place < text.length; place += 1) {
    mark = Math.imul(mark ^ text.charCodeAt(place), 0x01000193);
  }
  return (mark ^ (mark >>> 24)) & 0xffffff;
}

const bytesOf = (value: number): string =>
  String.fromCharCode((value >>> 16) & 255, (value >>> 8) & 255, value & 255);

const numberOf = (text: string, at: number): number =>
  (text.charCodeAt(at) << 16) | (text.charCodeAt(at + 1) << 8) | text.charCodeAt(at + 2);

/**
 * A text made short, as characters below 256, which `toBase64Url` takes; null for one that is too long or that holds a
 * character from 128 on, which JSON can write as e.g. `\u0105`.
 */
export function compactText(text: string): string | null {
  if (text.length > COMPACT_TEXT_MOST) {
    return null;
  }
  for (let place = 0; place < text.length; place += 1) {
    if (text.charCodeAt(place) >= CHARACTERS) {
      return null;
    }
  }
  const writer = bitWriter();
  const tell = stepTeller(writer.bit);
  let before = 0;
  let place = 0;
  for (const step of stepsOf(text)) {
    tell(step, before);
    place += Math.max(1, step.length);
    before = text.charCodeAt(place - 1);
  }
  return `${bytesOf(markOf(text))}${bytesOf(text.length)}${writer.end()}`;
}

/** The text that `compactText` made short, or null for one that is damaged or that it did not write. */
export function textOfCompact(compact: string): string | null {
  if (compact.length < 6) {
    return null;
  }
  const length = numberOf(compact, 3);
  if (length > COMPACT_TEXT_MOST) {
    return null;
  }
  const tell = stepTeller(bitReader(compact, 6));
  const codes = new Uint8Array(length);
  let place = 0;
  while (place < length) {
    const step = tell({ length: 0, character: 0 }, place === 0 ? 0 : (codes[place - 1] ?? 0));
    if ('character' in step) {
      codes[place] = step.character;
      place += 1;
      continue;
    }
    if (step.distance < 1 || step.distance > place || place + step.length > length) {
      return null;
    }
    for (let copied = 0; copied < step.length; copied += 1) {
      codes[place] = codes[place - step.distance] ?? 0;
      place += 1;
    }
  }
  const pieces: string[] = [];
  for (let from = 0; from < length; from += 8192) {
    pieces.push(String.fromCharCode(...codes.subarray(from, from + 8192)));
  }
  const text = pieces.join('');
  return markOf(text) === numberOf(compact, 0) ? text : null;
}

/**
 * A value of plain JSON as one line of URL-safe text, made short enough for a link where it is not too long; the empty
 * text for one whose JSON has more than `COMPACT_TEXT_MOST` characters.
 */
export function compactJson(value: unknown): string {
  const json = JSON.stringify(value).replace(
    /[\u0080-\uffff]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  return toBase64Url(compactText(json) ?? '');
}

/** The value that `compactJson` wrote, or undefined for a text that is damaged or that it did not write. */
export function valueOfCompactJson(text: string): unknown {
  try {
    return JSON.parse(textOfCompact(fromBase64Url(text)) ?? '');
  } catch {
    return undefined;
  }
}
