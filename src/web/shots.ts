/**
 * CRPLAY, Shots: what tells the `shot` of one Weapon from that of another wherever a shot is drawn: in the replay of a
 * Quick combat, on the Map view of a Tactical combat, and in the Shooting simulator. Nothing here draws.
 */
import type { GameDataView } from '../engine/index.ts';

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** CRPLAY, Shots: the `shot` of a Weapon. */
export type ShotKind = GameDataView['weapons'][number]['shot'];

/** CRPLAY, Shots: the three kinds of shot: a blade, the kinetic shots of guns, and the energy shots of lasers. */
export type ShotFamily = 'blade' | 'kinetic' | 'energy';

export function shotFamily(shot: ShotKind): ShotFamily {
  if (shot === 'blade') {
    return 'blade';
  }
  return shot === 'laser_pistol' || shot === 'laser_rifle' || shot === 'focused_laser_rifle'
    ? 'energy'
    : 'kinetic';
}

/** A value from 0 up to 1 that follows from two numbers alone, e.g. an attack's place and the number of a spark. */
export function hash(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** CRPLAY, Kinetic shots: the values of one kinetic shot; lengths are in 28ths of a cell. */
export interface Kinetic {
  /** When the first round is fired, and how long a round takes to reach the defender, as fractions of the attack. */
  readonly fire: number;
  readonly flight: number;
  /** How many times the Weapon fires, each with its flash and its `shot-` Sound. */
  readonly rounds: number;
  /** The time from one round to the next. */
  readonly lag: number;
  readonly flash: number;
  /** How wide the flame of the flash is beside a plain one, which is 1. */
  readonly flare: number;
  readonly streak: number;
  readonly width: number;
  /** How large the dot of a round is; 0 for a round without a dot. */
  readonly head: number;
  /** How many small rounds each firing throws, and how far they fan out around the aim, in body radii. */
  readonly pellets: number;
  readonly fan: number;
  readonly sparks: number;
  /** How far around where the shot lands the sparks of a hit start, in body radii. */
  readonly scatter: number;
  readonly recoil: number;
  readonly casing: boolean;
  readonly smoke: number;
  readonly trail: boolean;
  readonly spall: number;
  /** Whether every round is in Tracer red. */
  readonly red: boolean;
  readonly reticle: boolean;
  readonly ring: boolean;
  /** How far the rounds spread around the aim, in body radii. */
  readonly spread: number;
  /** The one round that is a tracer round in Tracer red while the others are fainter, or null when all are alike. */
  readonly tracerAt: number | null;
}

const PLAIN = {
  rounds: 1,
  lag: 0,
  flare: 1,
  pellets: 1,
  fan: 0,
  scatter: 0,
  red: false,
  reticle: false,
  ring: false,
  spread: 0,
  tracerAt: null,
} as const;

const RIFLE: Kinetic = {
  ...PLAIN,
  fire: 0.49,
  flight: 0.06,
  flash: 16,
  streak: 46,
  width: 1.2,
  head: 1.6,
  sparks: 6,
  recoil: 4,
  casing: true,
  smoke: 2,
  trail: true,
  spall: 5,
};

const MACHINE_GUN: Kinetic = {
  ...PLAIN,
  fire: 0.43,
  flight: 0.06,
  rounds: 5,
  lag: 0.04,
  flash: 13,
  streak: 34,
  width: 1,
  head: 1.7,
  sparks: 3,
  recoil: 2.2,
  casing: true,
  smoke: 1,
  trail: true,
  spall: 2,
  spread: 0.6,
  tracerAt: 2,
};

/** Three rounds in quick succession, each with a small flash, a casing, and a short streak. */
const SUBMACHINE_GUN: Kinetic = {
  ...PLAIN,
  fire: 0.45,
  flight: 0.07,
  rounds: 3,
  lag: 0.028,
  flash: 8,
  streak: 18,
  width: 1,
  head: 1.3,
  sparks: 2,
  recoil: 0,
  casing: true,
  smoke: 1,
  trail: false,
  spall: 0,
  spread: 0.5,
};

/** One wide flash with a ring, and eight small rounds without a dot that fan out. */
const SHOTGUN: Kinetic = {
  ...PLAIN,
  fire: 0.48,
  flight: 0.07,
  flash: 17,
  flare: 2.4,
  streak: 13,
  width: 0.6,
  head: 0,
  pellets: 8,
  fan: 1.1,
  sparks: 11,
  scatter: 0.9,
  recoil: 7,
  casing: true,
  smoke: 3,
  trail: false,
  spall: 6,
  ring: true,
};

export const KINETIC: Readonly<Record<string, Kinetic>> = {
  light_pistol: {
    ...PLAIN,
    fire: 0.45,
    flight: 0.1,
    flash: 7,
    streak: 14,
    width: 1,
    head: 1.3,
    sparks: 3,
    recoil: 0,
    casing: false,
    smoke: 1,
    trail: false,
    spall: 0,
  },
  heavy_pistol: {
    ...PLAIN,
    fire: 0.46,
    flight: 0.09,
    flash: 10,
    streak: 22,
    width: 1.1,
    head: 1.5,
    sparks: 5,
    recoil: 0,
    casing: true,
    smoke: 2,
    trail: false,
    spall: 0,
  },
  rifle: RIFLE,
  shotgun: SHOTGUN,
  sighted_rifle: {
    ...PLAIN,
    fire: 0.49,
    flight: 0.06,
    flash: 18,
    streak: 56,
    width: 1.3,
    head: 1.9,
    sparks: 7,
    recoil: 4,
    casing: true,
    smoke: 2,
    trail: true,
    spall: 8,
    red: true,
    reticle: true,
    ring: true,
  },
  machine_gun: MACHINE_GUN,
  submachine_gun: SUBMACHINE_GUN,
};

/** CRPLAY, Energy shots: the values of one energy shot; lengths are in 28ths of a cell. */
export interface Energy {
  /** When light starts to gather at the muzzle; the beam fires at `T_HIT`. */
  readonly gather: number;
  /** How long the beam holds and then fades, as fractions of the attack. */
  readonly hold: number;
  readonly fade: number;
  readonly width: number;
  readonly motes: number;
  readonly rings: number;
  /** Whether the beam has a halo, two wound filaments, and a closing ring, all in Beam fringe. */
  readonly fringe: boolean;
  readonly embers: number;
  /** Whether the hit throws a ring and outlines the defender. */
  readonly shock: boolean;
  /** Whether the beam leaves a faint line behind. */
  readonly after: boolean;
  /** How large the glow of the hit is. */
  readonly bloom: number;
}

export const ENERGY: Readonly<Record<string, Energy>> = {
  laser_pistol: {
    gather: 0.45,
    hold: 0.03,
    fade: 0.08,
    width: 1.6,
    motes: 0,
    rings: 0,
    fringe: false,
    embers: 4,
    shock: false,
    after: false,
    bloom: 0.7,
  },
  laser_rifle: {
    gather: 0.32,
    hold: 0.07,
    fade: 0.2,
    width: 2.6,
    motes: 7,
    rings: 0,
    fringe: false,
    embers: 9,
    shock: false,
    after: true,
    bloom: 1,
  },
  focused_laser_rifle: {
    gather: 0.2,
    hold: 0.09,
    fade: 0.28,
    width: 3.6,
    motes: 12,
    rings: 3,
    fringe: true,
    embers: 15,
    shock: true,
    after: true,
    bloom: 1.25,
  },
};

/**
 * CRPLAY, Kinetic shots and Energy shots: what tells one shot from another wherever it is drawn, e.g. on the Map view
 * of the Combat simulator V2 (CSIM2, Combatants on the Map view), so that a stronger Weapon shows more there as it
 * does on the Battlefield. Lengths are in cells.
 */
export type ShotLook =
  | { readonly family: 'blade' }
  | {
      readonly family: 'kinetic';
      /**
       * How large the flash at the muzzle is, how long the streak of a round, and how wide the streak and its head,
       * which is 0 for a round without a dot.
       */
      readonly flash: number;
      readonly streak: number;
      readonly width: number;
      readonly head: number;
      /**
       * How many sparks the hit of one round throws, i.e. of one of the small rounds of a `shotgun`, and how many
       * puffs of smoke the muzzle leaves.
       */
      readonly sparks: number;
      readonly smoke: number;
      /** Whether a round leaves a faint line behind, and whether it is in Tracer red. */
      readonly trail: boolean;
      readonly red: boolean;
    }
  | {
      readonly family: 'energy';
      readonly width: number;
      /** Whether the beam has a halo in Beam fringe. */
      readonly fringe: boolean;
      readonly embers: number;
      /** How large the glow of the hit is. */
      readonly bloom: number;
    };

/** The lengths of a kinetic shot and of an energy shot are held in 28ths of a cell. */
const LOOK_UNITS = 28;

export function shotLook(shot: ShotKind): ShotLook {
  const kinetic = KINETIC[shot];
  if (kinetic !== undefined) {
    return {
      family: 'kinetic',
      flash: kinetic.flash / LOOK_UNITS,
      streak: kinetic.streak / LOOK_UNITS,
      width: kinetic.width / LOOK_UNITS,
      head: kinetic.head / LOOK_UNITS,
      sparks: Math.ceil(kinetic.sparks / kinetic.pellets),
      smoke: kinetic.smoke,
      trail: kinetic.trail,
      red: kinetic.red,
    };
  }
  const energy = ENERGY[shot];
  if (energy !== undefined) {
    return {
      family: 'energy',
      width: energy.width / LOOK_UNITS,
      fringe: energy.fringe,
      embers: energy.embers,
      bloom: energy.bloom,
    };
  }
  return { family: 'blade' };
}

/** Within one shot, a streak is the longer and a beam the thicker the higher the effective weapon damage. */
export const shotGain = (strength: number): number => 0.85 + clamp(strength, 0, 40) / 100;
