/**
 * CSIM, Combatants on the Map view, Fire: what a shot of a Tactical combat looks like on the Map view: the flash at
 * the muzzle and the light it throws, the round with its streak or the beam, the sparks of a hit and the shake of its
 * target, the puff of dust where a Piece or the ground stopped it, and the smoke. Every part is a function of the shot
 * and of the time of the Tactical combat alone, in Time Units, so that a shot always looks the same, a paused Tactical
 * combat holds it still, and the slider of the replay moves it forward and back. Nothing here reads a clock or a
 * browser.
 *
 * Which shot is kinetic and which is an energy shot, and how much each Weapon shows, is what the Quick combat replay
 * holds for the `shot` of a Weapon (CRPLAY, Shots): a cell of its Battlefield counts as a Tile here, which is 1 metre.
 */
import { hash } from '../../simulators/hash.ts';
import { shotGain, shotLook, type ShotLook } from '../shots.ts';
import type { ShotKind } from '../shots.ts';
import type { FloorPoint, ScenePoint } from './combat-view.ts';

/** One shot as the Map view draws it: one shot of a Fire of a Tactical combat. */
export interface ShotEffect {
  /** The time of the Fire, in Time Units of the Tactical combat. */
  readonly firedAt: number;
  /**
   * Where the shot leaves the weapon, and the point at which it ended, e.g. on the Combatant it hit, on the Piece
   * that stopped it, or at the rim of the Combat map.
   */
  readonly muzzle: ScenePoint;
  readonly target: ScenePoint;
  /** PoV view: the Weapon voxel of a Hip shot, which is lower than the eyes of its shooter. Left out for any other. */
  readonly hip?: ScenePoint;
  /** The `shot` of the Weapon of the shooter. */
  readonly shot: ShotKind;
  /** Whether the shot hit a Combatant. */
  readonly hit: boolean;
  /** Whether a Piece or the ground stopped the shot, where it ends in a small puff of dust. */
  readonly stopped: boolean;
  /**
   * Whether it is the first shot of its Fire: the weapon flashes, lights the floor, and smokes once for a Fire,
   * however many shots the Fire makes.
   */
  readonly first: boolean;
  /** The effective weapon damage of the shooter: a streak is the longer and a beam the thicker the higher it is. */
  readonly damage: number;
  /** A number of its own for each shot of the Tactical log, from which what differs from shot to shot follows. */
  readonly index: number;
  /** The Combatant that made the shot; null where no Combatant of a Tactical combat did. */
  readonly shooterId: string | null;
  /** The Combatant the shot hit, whose figure it shakes, or null. */
  readonly targetId: string | null;
  /** What a hit took of the Combatant it hit, by which its figure flashes; null where it took nothing. */
  readonly harm: ShotHarm | null;
  /** How many times as fast as that of any other shot everything of it passes, e.g. of a rail minigun; 1 where left out. */
  readonly pace?: number;
}

/**
 * CSIM, Combatants on the Map view, Fire: what a hit took: health, or armor alone, and the share it took of the
 * health, or of the armor, that its target had before it, from 0 to 1.
 */
export interface ShotHarm {
  readonly took: 'armor' | 'health';
  readonly share: number;
}

/**
 * CSIM, Combatants on the Map view, Fire: how long each part of a shot is seen, in Time Units. The parts up to the
 * landing go by the pace of a Volley: a round lands about one and a half `burst_interval`s after its Fire.
 */
export const SHOT_TIMES = {
  /** The flash at the muzzle, and the light it throws on the floor around it. */
  flash: 2,
  light: 3.2,
  /** A round crosses from the muzzle to the point at which it ends in this time, however far that is. */
  flight: 1.2,
  /** The faint line a round leaves behind, from the Fire on. */
  trail: 1.6,
  /** A beam holds for this long from the Fire, and then fades for this long. */
  beamHold: 1,
  beamFade: 3.6,
  /** From the moment the shot lands: the glow of a hit, its sparks or embers, and the shake of its target. */
  glow: 1.2,
  sparks: 2.6,
  embers: 3.2,
  shake: 2.4,
  /** From the moment the shot lands: the flash of its target. */
  hitFlash: 8,
  /** From the moment the shot lands: the puff of dust where a Piece or the ground stopped it. */
  dust: 4,
  /** The smoke of a muzzle, from the Fire on. */
  smoke: 6,
} as const;

/** How long after its Fire a shot lands where it ends: a round crosses, and a beam is there at once. */
export function landsAfter(shot: ShotKind): number {
  return shotLook(shot).family === 'kinetic' ? SHOT_TIMES.flight : 0;
}

/** CSIM, Combatants on the Map view, Fire: nothing of a shot is drawn this many Time Units after its Fire. */
export const SHOT_EFFECT_TIME = Math.max(
  SHOT_TIMES.flash,
  SHOT_TIMES.light,
  SHOT_TIMES.flight,
  SHOT_TIMES.trail,
  SHOT_TIMES.beamHold + SHOT_TIMES.beamFade,
  SHOT_TIMES.flight +
    Math.max(SHOT_TIMES.glow, SHOT_TIMES.sparks, SHOT_TIMES.shake, SHOT_TIMES.hitFlash, SHOT_TIMES.dust),
  SHOT_TIMES.embers,
  SHOT_TIMES.smoke,
);

/**
 * A hit knocks the figure of its target back about this far, in metres, the farther the higher the effective weapon
 * damage, and the figure sways back and forth once in this many Time Units.
 */
const SHAKE_REACH = 0.07;
const SHAKE_PERIOD = 0.9;

/** VIS, Colours: the Design tokens a shot glows in, as the shots of the Quick combat replay do. */
export type EffectColour = 'muzzle' | 'tracer' | 'tracerRed' | 'beam' | 'beamFringe';

/** Which part of a shot something drawn belongs to. */
type EffectPart = 'flash' | 'round' | 'trail' | 'beam' | 'glow' | 'spark' | 'ember';

/** A glowing line between two points: `glow` is how bright it is, from 0 to 1. */
interface EffectStreak {
  readonly part: EffectPart;
  readonly from: ScenePoint;
  readonly to: ScenePoint;
  readonly width: number;
  readonly colour: EffectColour;
  readonly glow: number;
}

/** A glowing ball. */
interface EffectBall {
  readonly part: EffectPart;
  readonly at: ScenePoint;
  readonly radius: number;
  readonly colour: EffectColour;
  readonly glow: number;
}

/** A light that a shot throws on what is around it: `strength` is from 0 to 1. */
interface EffectLight {
  readonly at: ScenePoint;
  readonly colour: EffectColour;
  readonly strength: number;
}

/** A puff of smoke. */
interface EffectSmoke {
  readonly at: ScenePoint;
  readonly radius: number;
  readonly opacity: number;
}

/** Everything drawn of some shots at one time. */
interface EffectParts {
  readonly streaks: EffectStreak[];
  readonly balls: EffectBall[];
  readonly lights: EffectLight[];
  readonly smoke: EffectSmoke[];
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const UP: ScenePoint = { x: 0, y: 1, z: 0 };

const plus = (a: ScenePoint, b: ScenePoint, times = 1): ScenePoint => ({
  x: a.x + b.x * times,
  y: a.y + b.y * times,
  z: a.z + b.z * times,
});

function unit(vector: ScenePoint, otherwise: ScenePoint): ScenePoint {
  const length = Math.hypot(vector.x, vector.y, vector.z);
  return length > 0 ? { x: vector.x / length, y: vector.y / length, z: vector.z / length } : otherwise;
}

/** The straight line a shot is drawn along: from the muzzle toward the point at which it ended, and how far that is. */
interface ShotLine {
  readonly from: ScenePoint;
  readonly toward: ScenePoint;
  /** To its left and right, level with the floor. */
  readonly aside: ScenePoint;
  /** How far the point at which the shot ended is from the muzzle. */
  readonly reach: number;
}

/** The line of a shot, which ends at the point at which the shot ended, whatever it hit there. */
function shotLine(shot: ShotEffect): ShotLine {
  const dx = shot.target.x - shot.muzzle.x;
  const dz = shot.target.z - shot.muzzle.z;
  const flat = Math.hypot(dx, dz);
  const aside: ScenePoint = flat > 0 ? { x: -dz / flat, y: 0, z: dx / flat } : { x: 1, y: 0, z: 0 };
  const way = {
    x: shot.target.x - shot.muzzle.x,
    y: shot.target.y - shot.muzzle.y,
    z: shot.target.z - shot.muzzle.z,
  };
  return {
    from: shot.muzzle,
    toward: unit(way, { x: 0, y: 0, z: 1 }),
    aside,
    reach: Math.hypot(way.x, way.y, way.z),
  };
}

/** How far along its line a round is, this long after its Fire. */
function travelled(line: ShotLine, age: number): number {
  return line.reach * clamp01(age / SHOT_TIMES.flight);
}

/**
 * The streak of a round and its head are at least this wide, in metres, so that they are seen from afar, and the
 * streak of a round without a dot, of which a Fire makes several, at least this share of that.
 */
const ROUND_WIDTH = 0.05;
const SMALL_ROUND = 0.5;
/** A beam is this wide beside the width the Quick combat replay holds for its shot. */
const BEAM_WIDTH = 0.6;
/** A hit shows this far in front of where the shot ended, toward the shooter, so that the figure hit does not hide it. */
const IMPACT_OUT = 0.2;

/** Where a hit shows: on the side of the Combatant it hit that faces the shooter. */
function impactPoint(shot: ShotEffect, line: ShotLine = shotLine(shot)): ScenePoint {
  return plus(shot.target, line.toward, -Math.min(IMPACT_OUT, line.reach));
}

/** Where the light of a muzzle is: ahead of it and above it, so that it lights the floor more than the shooter. */
function lightPoint(muzzle: ScenePoint, line: ShotLine): ScenePoint {
  const ahead = plus(muzzle, line.toward, 0.45);
  return { x: ahead.x, y: ahead.y + 0.25, z: ahead.z };
}

type Kinetic = Extract<ShotLook, { family: 'kinetic' }>;
type Energy = Extract<ShotLook, { family: 'energy' }>;

/** A puff of dust is made of this many puffs, and shows this far in front of where the shot ended. */
const DUST_PUFFS = 3;
const DUST_OUT = 0.06;

/**
 * CSIM, Combatants on the Map view, Fire: the small puff of dust in which a shot ends that a Piece or the ground
 * stopped, this long after it landed: it is thrown back toward the shooter, rises, spreads, and thins.
 */
function dustParts(parts: EffectParts, shot: ShotEffect, line: ShotLine, landed: number): void {
  if (!shot.stopped || landed < 0 || landed >= SHOT_TIMES.dust) {
    return;
  }
  const share = landed / SHOT_TIMES.dust;
  const from = plus(shot.target, line.toward, -Math.min(DUST_OUT, line.reach));
  for (let puff = 0; puff < DUST_PUFFS; puff += 1) {
    const chance = (salt: number): number => hash(shot.index * 13 + puff, salt);
    const drift = plus(
      plus(from, line.toward, -(0.05 + 0.1 * chance(1)) * landed ** 0.5),
      line.aside,
      (chance(2) - 0.5) * 0.14 * landed ** 0.5,
    );
    parts.smoke.push({
      at: { x: drift.x, y: Math.max(0.03, drift.y + 0.03 * landed * (0.4 + chance(3))), z: drift.z },
      radius: 0.045 + 0.05 * share * (1 + 0.5 * chance(4)),
      opacity: 0.6 * clamp01(landed / 0.2) * (1 - share) ** 1.5,
    });
  }
}

function kineticParts(parts: EffectParts, shot: ShotEffect, look: Kinetic, age: number): void {
  const line = shotLine(shot);
  const gain = shotGain(shot.damage);
  const colour: EffectColour = look.red ? 'tracerRed' : 'tracer';
  const { muzzle } = shot;

  // The flash: a white core in a halo, a tongue along the barrel, and a cross through the muzzle.
  if (shot.first && age < SHOT_TIMES.flash) {
    const share = age / SHOT_TIMES.flash;
    const glow = (1 - share) ** 2;
    const size = look.flash * gain;
    parts.balls.push(
      { part: 'flash', at: muzzle, radius: size * 0.2 * (0.7 + 0.6 * share), colour: 'muzzle', glow },
      { part: 'flash', at: muzzle, radius: size * 0.4 * (0.6 + 0.8 * share), colour, glow: glow * 0.35 },
    );
    parts.streaks.push({
      part: 'flash',
      from: muzzle,
      to: plus(muzzle, line.toward, size * (0.8 + 0.6 * share)),
      width: size * 0.18,
      colour,
      glow: glow * 0.9,
    });
    for (const across of [line.aside, UP]) {
      parts.streaks.push({
        part: 'flash',
        from: plus(muzzle, across, -size * 0.5),
        to: plus(muzzle, across, size * 0.5),
        width: size * 0.1,
        colour,
        glow: glow * 0.7,
      });
    }
  }
  if (shot.first && age < SHOT_TIMES.light) {
    parts.lights.push({
      at: lightPoint(muzzle, line),
      colour,
      strength: clamp01(look.flash * gain * 2) * (1 - age / SHOT_TIMES.light) ** 2,
    });
  }

  // The round: a bright head with its streak behind it, as far back as the muzzle at most. A round without a dot is
  // its streak alone.
  const gone = travelled(line, age);
  if (age < SHOT_TIMES.flight) {
    const head = plus(muzzle, line.toward, gone);
    parts.streaks.push({
      part: 'round',
      from: plus(muzzle, line.toward, Math.max(0, gone - look.streak * gain)),
      to: head,
      width: Math.max(ROUND_WIDTH * (look.head > 0 ? 1 : SMALL_ROUND), look.width * 1.3),
      colour,
      glow: 1,
    });
    if (look.head > 0) {
      parts.balls.push({
        part: 'round',
        at: head,
        radius: Math.max(ROUND_WIDTH, look.head),
        colour: 'muzzle',
        glow: 1,
      });
    }
  }
  if (look.trail && age < SHOT_TIMES.trail) {
    parts.streaks.push({
      part: 'trail',
      from: muzzle,
      to: plus(muzzle, line.toward, gone),
      width: 0.03,
      colour,
      glow: 0.3 * (1 - age / SHOT_TIMES.trail),
    });
  }

  // A hit: a glow on the target, and sparks thrown back from it that fall.
  const landed = age - SHOT_TIMES.flight;
  dustParts(parts, shot, line, landed);
  if (shot.hit && landed >= 0) {
    const impact = impactPoint(shot, line);
    if (landed < SHOT_TIMES.glow) {
      const share = landed / SHOT_TIMES.glow;
      parts.balls.push({
        part: 'glow',
        at: impact,
        radius: 0.11 * gain * (1 + share),
        colour,
        glow: (1 - share) ** 2,
      });
    }
    for (let spark = 0; spark < look.sparks; spark += 1) {
      const chance = (salt: number): number => hash(shot.index * 31 + spark, salt);
      const lasts = SHOT_TIMES.sparks * (0.55 + 0.45 * chance(5));
      if (landed >= lasts) {
        continue;
      }
      // Each flies back toward the shooter, up, and to a side, and falls as it goes.
      const flies = unit(
        plus(
          plus({ x: 0, y: 0.2 + chance(2), z: 0 }, line.toward, -(0.4 + 0.6 * chance(1))),
          line.aside,
          (chance(3) * 2 - 1) * 0.9,
        ),
        UP,
      );
      const speed = 0.3 + 0.35 * chance(4);
      const at = (when: number): ScenePoint => {
        const point = plus(impact, flies, speed * when);
        return { x: point.x, y: Math.max(0.02, point.y - 0.06 * when * when), z: point.z };
      };
      parts.streaks.push({
        part: 'spark',
        from: at(Math.max(0, landed - 0.45)),
        to: at(landed),
        width: 0.045,
        colour,
        glow: (1 - landed / lasts) ** 1.5,
      });
    }
  }

  // The smoke of the muzzle, which rises, spreads, and thins.
  if (shot.first && age < SHOT_TIMES.smoke) {
    for (let puff = 0; puff < look.smoke; puff += 1) {
      const chance = hash(shot.index * 17 + puff, 7);
      const drift = plus(
        plus(muzzle, line.toward, 0.08 + 0.02 * age + 0.06 * puff),
        line.aside,
        (chance - 0.5) * 0.04 * age,
      );
      parts.smoke.push({
        at: { x: drift.x, y: drift.y + 0.035 * age * (1 + 0.5 * chance), z: drift.z },
        radius: 0.06 + 0.026 * age * (1 + 0.3 * puff),
        opacity: 0.5 * clamp01(age / 0.6) * (1 - age / SHOT_TIMES.smoke) ** 1.2,
      });
    }
  }
}

function energyParts(parts: EffectParts, shot: ShotEffect, look: Energy, age: number): void {
  const line = shotLine(shot);
  const gain = shotGain(shot.damage);
  const { muzzle } = shot;
  const width = look.width * gain * BEAM_WIDTH;

  // The beam is there at once, from the muzzle to where the shot ends: a white core in Beam, and a halo for the
  // strongest.
  if (age < SHOT_TIMES.beamHold + SHOT_TIMES.beamFade) {
    const glow = age < SHOT_TIMES.beamHold ? 1 : (1 - (age - SHOT_TIMES.beamHold) / SHOT_TIMES.beamFade) ** 2;
    const end = plus(muzzle, line.toward, line.reach);
    if (look.fringe) {
      parts.streaks.push({
        part: 'beam',
        from: muzzle,
        to: end,
        width: width * 2.2,
        colour: 'beamFringe',
        glow: glow * 0.4,
      });
    }
    parts.streaks.push(
      { part: 'beam', from: muzzle, to: end, width, colour: 'beam', glow: glow * 0.7 },
      { part: 'beam', from: muzzle, to: end, width: width * 0.4, colour: 'muzzle', glow },
    );
    if (shot.first) {
      parts.balls.push(
        { part: 'flash', at: muzzle, radius: width * 1.8, colour: 'beam', glow: glow * 0.7 },
        { part: 'flash', at: muzzle, radius: width * 0.9, colour: 'muzzle', glow },
      );
    }
  }
  if (shot.first && age < SHOT_TIMES.light) {
    parts.lights.push({
      at: lightPoint(muzzle, line),
      colour: 'beam',
      strength: clamp01(look.width * gain * 9) * (1 - age / SHOT_TIMES.light) ** 2,
    });
  }

  // A hit: a glow on the target, and embers that drift out from it and rise.
  dustParts(parts, shot, line, age);
  if (shot.hit) {
    const impact = impactPoint(shot, line);
    if (age < SHOT_TIMES.glow) {
      const share = age / SHOT_TIMES.glow;
      parts.balls.push({
        part: 'glow',
        at: impact,
        radius: 0.13 * look.bloom * gain * (1 + 0.8 * share),
        colour: 'beam',
        glow: (1 - share) ** 2,
      });
    }
    for (let ember = 0; ember < look.embers; ember += 1) {
      const chance = (salt: number): number => hash(shot.index * 31 + ember, salt);
      const lasts = SHOT_TIMES.embers * (0.5 + 0.5 * chance(5));
      if (age >= lasts) {
        continue;
      }
      const drifts = unit(
        plus(
          plus({ x: 0, y: chance(2) * 1.4 - 0.2, z: 0 }, line.toward, -(0.2 + 0.8 * chance(1))),
          line.aside,
          chance(3) * 2 - 1,
        ),
        UP,
      );
      const point = plus(impact, drifts, (0.1 + 0.12 * chance(4)) * age);
      parts.balls.push({
        part: 'ember',
        at: { x: point.x, y: Math.max(0.03, point.y + 0.012 * age * age), z: point.z },
        radius: 0.03 + 0.02 * chance(6),
        colour: look.fringe && ember % 2 === 1 ? 'beamFringe' : 'beam',
        glow: (1 - age / lasts) ** 1.5,
      });
    }
  }
}

function addShot(parts: EffectParts, shot: ShotEffect, time: number): void {
  const age = (time - shot.firedAt) * (shot.pace ?? 1);
  if (age < 0 || age >= SHOT_EFFECT_TIME) {
    return;
  }
  const look = shotLook(shot.shot);
  if (look.family === 'kinetic') {
    kineticParts(parts, shot, look, age);
  } else if (look.family === 'energy') {
    energyParts(parts, shot, look, age);
  }
}

const noParts = (): EffectParts => ({ streaks: [], balls: [], lights: [], smoke: [] });

/**
 * CSIM, PoV view: this near to the point from which the view is seen, in metres, nothing of a shot is drawn but the
 * light it throws. There a spark or the smoke of a muzzle would cover what the Combatant aims at.
 */
const CLEAR_OF_EYE = 2;
/**
 * These parts are drawn far thicker than they are, so that they are seen from high above the Combat map. From among the
 * Combatants they look no thicker than they do this far away, in metres, however near they come.
 */
const THICKENED: ReadonlySet<EffectPart> = new Set(['round', 'trail', 'beam', 'spark', 'ember']);
const THICK_FROM = 15;

/** How thick a part is drawn whose nearest point is this far from the eye, as a share of how thick it is from above. */
const thickness = (part: EffectPart, near: number): number =>
  THICKENED.has(part) ? Math.min(1, near / THICK_FROM) : 1;

/** What is drawn of a streak seen from `eye`: what of it lies before it comes near the eye, and what lies after. */
function streakFrom(eye: ScenePoint, streak: EffectStreak): EffectStreak[] {
  const way = plus(streak.to, streak.from, -1);
  const length = Math.hypot(way.x, way.y, way.z);
  const along = unit(way, UP);
  const off = plus(eye, streak.from, -1);
  // How far along its line the streak is nearest to the eye, and how far from the eye its line is there.
  const abeam = off.x * along.x + off.y * along.y + off.z * along.z;
  const aside = Math.sqrt(Math.max(0, off.x ** 2 + off.y ** 2 + off.z ** 2 - abeam ** 2));
  const part = (start: number, end: number): EffectStreak[] => {
    if (start >= end) {
      return [];
    }
    const near = Math.hypot(aside, Math.min(end, Math.max(start, abeam)) - abeam);
    return [
      {
        ...streak,
        from: plus(streak.from, along, start),
        to: plus(streak.from, along, end),
        width: streak.width * thickness(streak.part, near),
      },
    ];
  };
  const half = Math.sqrt(Math.max(0, CLEAR_OF_EYE ** 2 - aside ** 2));
  return half === 0
    ? part(0, length)
    : [...part(0, Math.min(length, abeam - half)), ...part(Math.max(0, abeam + half), length)];
}

/**
 * CSIM, Combatants on the Map view, Fire: everything drawn of some shots at a time of the Tactical combat. PoV view:
 * `eye` is the point among the Combatants from which the view is seen, or null for a view from above.
 */
export function shotEffects(
  shots: readonly ShotEffect[],
  time: number,
  eye: ScenePoint | null = null,
): EffectParts {
  const parts = noParts();
  for (const shot of shots) {
    addShot(parts, shot, time);
  }
  if (eye === null) {
    return parts;
  }
  const away = (at: ScenePoint): number => Math.hypot(at.x - eye.x, at.y - eye.y, at.z - eye.z);
  return {
    lights: parts.lights,
    streaks: parts.streaks.flatMap((streak) => streakFrom(eye, streak)),
    balls: parts.balls
      .filter((ball) => away(ball.at) > CLEAR_OF_EYE)
      .map((ball) => ({ ...ball, radius: ball.radius * thickness(ball.part, away(ball.at)) })),
    smoke: parts.smoke.filter((puff) => away(puff.at) > CLEAR_OF_EYE),
  };
}

/**
 * SSIM, Sights view: how strongly the muzzle of the weapon through whose sights the view is seen flashes, from 0 to 1.
 * Nothing of a shot is drawn right before the camera, so the Sights view shows this at its lower edge.
 */
export function muzzleGlow(shots: readonly ShotEffect[], time: number): number {
  return shots.reduce((glow, shot) => {
    const age = time - shot.firedAt;
    return !shot.first || age < 0 || age >= SHOT_TIMES.light
      ? glow
      : Math.max(glow, (1 - age / SHOT_TIMES.light) ** 2);
  }, 0);
}

/** Fire: the flash of a hit that took next to nothing is this strong, so that it is still seen. */
export const FLASH_LEAST = 0.2;

/**
 * CSIM, Combatants on the Map view, Fire: how the figure of a Combatant flashes at a time of the Tactical combat: in
 * which colour, and how strongly, from 0 to 1. A hit flashes from when it lands, the stronger the greater the share it
 * took, and fades. Of several hits the strongest flash is seen. Null while it does not flash.
 */
export function hitFlash(
  shots: readonly ShotEffect[],
  time: number,
  id: string,
): { readonly took: ShotHarm['took']; readonly strength: number } | null {
  let flash: { took: ShotHarm['took']; strength: number } | null = null;
  for (const shot of shots) {
    const landed = time - shot.firedAt - landsAfter(shot.shot);
    if (
      !shot.hit ||
      shot.harm === null ||
      shot.targetId !== id ||
      landed < 0 ||
      landed >= SHOT_TIMES.hitFlash
    ) {
      continue;
    }
    const share = Math.min(1, Math.max(0, shot.harm.share));
    const strength = (FLASH_LEAST + (1 - FLASH_LEAST) * share) * (1 - landed / SHOT_TIMES.hitFlash) ** 2;
    if (flash === null || strength > flash.strength) {
      flash = { took: shot.harm.took, strength };
    }
  }
  return flash;
}

/**
 * CSIM, Combatants on the Map view, Fire: how far the hits it has taken move the figure of a Combatant over the floor
 * at a time of the Tactical combat: each hit knocks it back along the shot as the shot lands, and it sways back to
 * where it stands.
 */
export function hitShake(shots: readonly ShotEffect[], time: number, id: string): FloorPoint {
  let x = 0;
  let z = 0;
  for (const shot of shots) {
    const landed = time - shot.firedAt - landsAfter(shot.shot);
    if (!shot.hit || shot.targetId !== id || landed < 0 || landed >= SHOT_TIMES.shake) {
      continue;
    }
    const dx = shot.target.x - shot.muzzle.x;
    const dz = shot.target.z - shot.muzzle.z;
    const flat = Math.hypot(dx, dz);
    if (flat <= 0 || shotLook(shot.shot).family === 'blade') {
      continue;
    }
    const sway =
      SHAKE_REACH *
      shotGain(shot.damage) *
      (1 - landed / SHOT_TIMES.shake) ** 2 *
      Math.cos((landed / SHAKE_PERIOD) * Math.PI * 2);
    x += (dx / flat) * sway;
    z += (dz / flat) * sway;
  }
  return { x, z };
}
