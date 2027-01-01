/**
 * CSIM, Demolition simulator, Rail weapons: the Sounds of the rail weapons and of what they break. The Sound set has none of
 * them, since the game has no such weapon, so they are made as they play, out of tones and noise, as "Combat Map Blast Lab"
 * makes them, an Artifact of 2026-12-06. They start with the Sounds volume of the moment, and while Sounds are off none does.
 * Every failure is silent, as that of any other Sound is.
 */
import { soundLevel } from './sound-player.ts';

/** What is heard of a rail weapon: its shot, a hit, what falls, and glass that shatters. */
export type RailSound = 'rail' | 'minigun' | 'hit' | 'crumble' | 'glass';

/** Of one of them the next starts at the earliest so many seconds after the one before, so that they stay apart. */
const APART: Readonly<Record<RailSound, number>> = {
  rail: 0.05,
  minigun: 0.02,
  hit: 0.02,
  crumble: 0.09,
  glass: 0.12,
};

/** How loud everything is together, before the Sounds volume. */
const LOUD = 0.9;

interface Studio {
  readonly context: AudioContext;
  readonly master: GainNode;
  readonly echo: ConvolverNode;
  readonly white: AudioBuffer;
  readonly brown: AudioBuffer;
  readonly last: Map<RailSound, number>;
}

let studio: Studio | null = null;

/** The sound output, made at the first Sound, after the user has done something, as a browser asks for it. */
function opened(): Studio | null {
  const level = soundLevel();
  if (level <= 0 || typeof AudioContext === 'undefined') {
    return null;
  }
  try {
    studio ??= build(new AudioContext());
  } catch {
    return null;
  }
  const { context, master } = studio;
  if (context.state === 'suspended') {
    void context.resume().catch(() => {
      // SOUNDS, Playing a Sound: a Sound that cannot play is silent.
    });
  }
  master.gain.setValueAtTime(LOUD * level, context.currentTime);
  return studio;
}

function build(context: AudioContext): Studio {
  const master = context.createGain();
  const limit = context.createDynamicsCompressor();
  limit.threshold.value = -14;
  limit.ratio.value = 6;
  limit.attack.value = 0.002;
  limit.release.value = 0.25;
  master.connect(limit).connect(context.destination);
  const echo = context.createConvolver();
  echo.buffer = echoOf(context, 2.6);
  const echoed = context.createGain();
  echoed.gain.value = 0.5;
  echo.connect(echoed).connect(master);
  return {
    context,
    master,
    echo,
    white: noiseOf(context, 2, false),
    brown: noiseOf(context, 3, true),
    last: new Map(),
  };
}

/** Noise of some seconds: white, which hisses, or brown, which rumbles. */
function noiseOf(context: AudioContext, seconds: number, rumbles: boolean): AudioBuffer {
  const count = Math.floor(context.sampleRate * seconds);
  const buffer = context.createBuffer(1, count, context.sampleRate);
  const samples = buffer.getChannelData(0);
  let last = 0;
  for (let place = 0; place < count; place += 1) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    samples[place] = rumbles ? last * 3.5 : white;
  }
  return buffer;
}

/** What a clap sounds like between buildings, by which every Sound has its echo. */
function echoOf(context: AudioContext, seconds: number): AudioBuffer {
  const count = Math.floor(context.sampleRate * seconds);
  const buffer = context.createBuffer(2, count, context.sampleRate);
  for (let side = 0; side < 2; side += 1) {
    const samples = buffer.getChannelData(side);
    let low = 0;
    for (let place = 0; place < count; place += 1) {
      const share = place / count;
      low += ((Math.random() * 2 - 1) * (1 - share) ** 2.6 - low) * (0.75 - 0.6 * share);
      samples[place] = low;
    }
  }
  return buffer;
}

/** Where a Sound comes from, from -1, the left, to 1, the right, and how much of it echoes. */
function outOf({ context, master, echo }: Studio, pan: number, echoes: number): AudioNode {
  const out = context.createStereoPanner();
  out.pan.value = Math.max(-1, Math.min(1, pan));
  out.connect(master);
  const send = context.createGain();
  send.gain.value = echoes;
  out.connect(send).connect(echo);
  return out;
}

/** A Sound that swells to `peak` in `rise` seconds and dies away in `fall` more. */
function swell({ context }: Studio, at: number, peak: number, rise: number, fall: number): GainNode {
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), at + rise);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + rise + fall);
  return gain;
}

/** A tone that falls from one pitch to another over `slide` seconds. */
function tone(
  { context }: Studio,
  type: OscillatorType,
  at: number,
  [from, to, slide]: readonly [number, number, number],
  lasts: number,
): OscillatorNode {
  const source = context.createOscillator();
  source.type = type;
  source.frequency.setValueAtTime(from, at);
  if (to !== from) {
    source.frequency.exponentialRampToValueAtTime(to, at + slide);
  }
  source.start(at);
  source.stop(at + lasts);
  return source;
}

/** Noise of which a filter lets through a part. */
function hiss(
  { context }: Studio,
  noise: AudioBuffer,
  at: number,
  lasts: number,
  [type, pitch, narrow]: readonly [BiquadFilterType, number, number?],
): BiquadFilterNode {
  const source = context.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  source.start(at, Math.random() * (noise.duration - 0.2));
  source.stop(at + lasts);
  const filter = context.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = pitch;
  if (narrow !== undefined) {
    filter.Q.value = narrow;
  }
  source.connect(filter);
  return filter;
}

/** One small knock, as of a stone on a floor. */
function knock(on: Studio, at: number, out: AudioNode, peak: number): void {
  hiss(on, on.white, at, 0.12, ['bandpass', 700 + Math.random() * 3500, 3])
    .connect(swell(on, at, peak, 0.002, 0.03 + Math.random() * 0.06))
    .connect(out);
}

const MAKE: Readonly<Record<RailSound, (on: Studio, at: number, pan: number, size: number) => void>> = {
  /** The slug shrieks and growls, with a crack and a thump, and the rails ring after it. */
  rail(on, at, pan) {
    const out = outOf(on, pan, 0.5);
    tone(on, 'sawtooth', at, [2800, 130, 0.24], 0.4)
      .connect(swell(on, at, 0.45, 0.002, 0.3))
      .connect(out);
    hiss(on, on.white, at, 0.2, ['highpass', 2500])
      .connect(swell(on, at, 0.8, 0.001, 0.06))
      .connect(out);
    tone(on, 'sine', at, [150, 40, 0.25], 0.4)
      .connect(swell(on, at, 0.9, 0.004, 0.3))
      .connect(out);
    for (const pitch of [5200, 7300]) {
      tone(on, 'sine', at, [pitch, pitch, 0], 0.8)
        .connect(swell(on, at, 0.035, 0.001, 0.7))
        .connect(out);
    }
  },
  minigun(on, at, pan) {
    const out = outOf(on, pan, 0.2);
    tone(on, 'sawtooth', at, [1100 * (0.9 + Math.random() * 0.2), 260, 0.05], 0.1)
      .connect(swell(on, at, 0.15, 0.001, 0.06))
      .connect(out);
    hiss(on, on.white, at, 0.08, ['highpass', 3000])
      .connect(swell(on, at, 0.13, 0.001, 0.025))
      .connect(out);
  },
  hit(on, at, pan) {
    knock(on, at, outOf(on, pan, 0.3), 0.08 + Math.random() * 0.1);
  },
  /** A rumble and some knocks, the more the more fell: `size` is how many lumps did. */
  crumble(on, at, pan, size) {
    const out = outOf(on, pan, 0.4);
    hiss(on, on.brown, at, 1.2, ['lowpass', 520])
      .connect(swell(on, at, Math.min(0.9, 0.25 + size * 0.04), 0.03, 0.8))
      .connect(out);
    for (let knocks = 0; knocks < Math.min(18, 4 + size); knocks += 1) {
      knock(on, at + Math.random() * 0.8, out, 0.06 + Math.random() * 0.14);
    }
  },
  glass(on, at, pan) {
    const out = outOf(on, pan, 0.3);
    hiss(on, on.white, at, 0.4, ['highpass', 4200])
      .connect(swell(on, at, 0.3, 0.002, 0.25))
      .connect(out);
    for (let shard = 0; shard < 12; shard += 1) {
      const pitch = 2400 + Math.random() * 5200;
      const when = at + Math.random() * 0.5;
      tone(on, 'sine', when, [pitch, pitch, 0], 0.3)
        .connect(swell(on, when, 0.05 + Math.random() * 0.06, 0.001, 0.05 + Math.random() * 0.12))
        .connect(out);
    }
  },
};

/** How long after it is asked for each starts, in seconds, so that a hit is heard after its shot. */
const AFTER: Readonly<Record<RailSound, number>> = {
  rail: 0.005,
  minigun: 0.003,
  hit: 0.01,
  crumble: 0.02,
  glass: 0.03,
};

/** Plays one of them, from -1, the left, to 1, the right; `size` is how much fell. */
export function playRailSound(sound: RailSound, pan: number, size = 1): void {
  const on = opened();
  if (on === null) {
    return;
  }
  const now = on.context.currentTime;
  if (now - (on.last.get(sound) ?? -Infinity) < APART[sound]) {
    return;
  }
  on.last.set(sound, now);
  MAKE[sound](on, now + AFTER[sound], pan, size);
}

/** The motor of the rail minigun: it spins up, hums on, and spins down once what is returned is called. */
export function startRailMotor(): () => void {
  const on = opened();
  if (on === null) {
    return () => {
      // Nothing started.
    };
  }
  const { context } = on;
  const at = context.currentTime;
  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 1100;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.09, at + 0.3);
  filter.connect(gain).connect(outOf(on, 0, 0.1));
  const sources = [1, 2.02].map((times) => {
    const source = context.createOscillator();
    source.type = 'sawtooth';
    source.frequency.setValueAtTime(55 * times, at);
    source.frequency.exponentialRampToValueAtTime(175 * times, at + 0.35);
    source.connect(filter);
    source.start(at);
    return source;
  });
  return () => {
    const end = context.currentTime;
    gain.gain.cancelScheduledValues(end);
    gain.gain.setTargetAtTime(0.0001, end, 0.15);
    for (const source of sources) {
      source.frequency.cancelScheduledValues(end);
      source.frequency.setTargetAtTime(40, end, 0.2);
      source.stop(end + 0.8);
    }
  };
}
